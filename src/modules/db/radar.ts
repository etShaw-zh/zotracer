import { radarFeedAliases, radarTitleAlias } from "../radarEngine";
import {
  effectiveOrderedReadingRows,
  READING_SESSION_GAP_MS,
  SESSION_FIELDS_SQL,
  unpackSessions,
  type ReadingSessionRow,
} from "../readingSessions";
import { collectionClause } from "../collectionScope";
import {
  radarDefaults,
  type RadarCursors,
  type RadarEntry,
  type RadarFeedback,
  type RadarPaper,
  type RadarRun,
  type RadarSettings,
  type RadarSignal,
  type RadarSummary,
} from "../radarTypes";
import { timestampText } from "./model";
import { NotificationRepository } from "./notifications";
import type { Connection } from "./types";

// Only persist known choices. Credentials belong to the local AI key vault.
function preferences(input: Partial<RadarSettings>): RadarSettings {
  const settings: RadarSettings = {
    ...radarDefaults,
    pinned: [],
    muted: [],
    profileEdits: {},
  };
  for (const key of Object.keys(settings) as (keyof RadarSettings)[]) {
    const value = input[key];
    if (value != null) Object.assign(settings, { [key]: value });
  }
  // Older issues used one model pass on up to 20 locally ranked papers.
  // Keep the user's schedule and selection, but never widen that consent.
  if (settings.aiLimit < 20) settings.aiLimit = radarDefaults.aiLimit;
  settings.limit = Math.min(5, settings.limit);
  return settings;
}

function delivery(run: RadarRun) {
  return {
    id: "radar:" + run.id,
    kind: "radar" as const,
    createdAt: run.createdAt,
    payload: { runId: run.id, count: run.items.length },
  };
}

function feedAliases(entry: RadarEntry) {
  return /^(doi|title|year|rss):/.test(entry.id)
    ? radarFeedAliases(entry.paper)
    : [];
}

function dismissalHint(entry: RadarEntry) {
  const titleAlias = radarTitleAlias(entry.paper);
  const aliases = feedAliases(entry);
  return aliases.length || titleAlias
    ? JSON.stringify({
        titleAlias: titleAlias || undefined,
        feedAliases: aliases,
      })
    : null;
}

/** All operations here are local. The service does feed/model work outside
 * the serialized plugin database queue. */
export class RadarRepository {
  constructor(private db: Connection) {}

  async settings(): Promise<RadarSettings> {
    const [row] = await this.db.queryAsync(
      "SELECT settings_json FROM radar_profiles WHERE id=1",
    );
    return preferences(JSON.parse(row?.settings_json ?? "{}"));
  }

  async saveSettings(settings: RadarSettings) {
    await this.db.queryAsync(
      "INSERT INTO radar_profiles (id,settings_json) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET settings_json=excluded.settings_json",
      [JSON.stringify(preferences(settings))],
    );
  }

  // Keep the scheduled slot independent of editable preferences and removable
  // history. Deleting an issue must never trigger another automatic request.
  async lastScheduled(): Promise<string> {
    const [row] = await this.db.queryAsync(
      "SELECT last_scheduled FROM radar_profiles WHERE id=1",
    );
    return row?.last_scheduled ?? "";
  }

  /** Aggregate engagement by article in local calendar time. Reading days
   * use session starts, including sessions that cross local midnight. Revisions count once per subject, with a comment
   * taking precedence over a plain highlight. No note or comment text leaves SQL. */
  async signals(
    libraryId: number,
    excluded: string,
    now: number,
  ): Promise<RadarSignal[]> {
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0)
      throw new Error("Invalid radar library");
    const first = new Date(now);
    first.setHours(0, 0, 0, 0);
    first.setDate(first.getDate() - 364);
    const params: unknown[] = [
      libraryId,
      timestampText(+first - READING_SESSION_GAP_MS),
      timestampText(now),
    ];
    const blocked = collectionClause(excluded, params);
    const rows = await this.db.queryAsync(
      `SELECT json_object(${SESSION_FIELDS_SQL},'key',p.zotero_key,
        'subject',s.id,'kind',s.item_type,'comment',trim(c.body)<>'',
        'reading',a.source_type IN ('file','tab','chartero') OR
          a.event_type IN ('open_file','select_tab','pageChange_file')) AS packed
      FROM activities a JOIN items p ON p.id=a.article_id
      JOIN items s ON s.id=a.subject_item_id
      LEFT JOIN contents c ON c.id=a.comment_content_id
      WHERE p.library_id=? AND a.visible=1 AND a.timestamp>=? AND a.timestamp<=?
        AND s.library_id=p.library_id AND p.item_type<>'feedItem'
        AND p.trashed_at IS NULL AND p.deleted_at IS NULL
        AND s.trashed_at IS NULL AND s.deleted_at IS NULL
        AND json_extract(a.details_json,'$.excludedReason') IS NULL
        AND coalesce(json_extract(a.details_json,'$.attribution'),'personal')='personal'
        AND (
          (a.source_type='file' AND a.source_event IN ('open','pageChange','close'))
          OR (a.source_type='tab' AND a.source_event IN ('select','close'))
          OR (a.source_type='chartero' AND json_extract(a.details_json,'$.attribution')='personal')
          OR (a.source_type='item' AND s.item_type IN ('note','annotation')
            AND (a.source_event='add' OR (a.source_event='modify'
              AND (a.content_id IS NOT NULL OR a.comment_content_id IS NOT NULL))))
          OR (a.legacy_id IS NOT NULL AND a.event_type IN
            ('open_file','select_tab','pageChange_file','add_note','modify_note',
             'add_annotation','modify_annotation','highlight_annotation','image_annotation',
             'underline_annotation','note_annotation','text_annotation','ink_annotation'))
        )${blocked}
        AND NOT EXISTS (
          SELECT 1 FROM items f WHERE f.id IN (s.parent_item_id,a.attachment_id)
          AND (f.deleted_at IS NOT NULL OR f.trashed_at IS NOT NULL OR f.library_id IS NOT p.library_id)
        )
      ORDER BY a.timestamp,a.id`,
      params,
    );
    type Observation = ReadingSessionRow & {
      key: string;
      subject: number;
      kind: string;
      comment: number;
      reading: number;
    };
    const groups = new Map<
      string,
      {
        days: Set<string>;
        opens: Set<string>;
        notes: Set<number>;
        annotations: Set<number>;
        comments: Set<number>;
        lastAt: number;
      }
    >();
    const lower = timestampText(+first);
    for (const row of effectiveOrderedReadingRows(
      unpackSessions<Observation>(rows),
    )) {
      if (row.timestamp < lower) continue;
      const lastAt = Date.parse(row.timestamp.replace(" ", "T"));
      if (!Number.isFinite(lastAt)) continue;
      const day = row.timestamp.slice(0, 10);
      const group = groups.get(row.key) ?? {
        days: new Set<string>(),
        opens: new Set<string>(),
        notes: new Set<number>(),
        annotations: new Set<number>(),
        comments: new Set<number>(),
        lastAt,
      };
      group.days.add(day);
      group.lastAt = lastAt;
      if (row.reading) group.opens.add(day);
      if (row.kind === "note") group.notes.add(row.subject);
      if (row.kind === "annotation") {
        group.annotations.add(row.subject);
        if (row.comment) group.comments.add(row.subject);
      }
      groups.set(row.key, group);
    }
    return [...groups]
      .map(([key, g]) => ({
        libraryId,
        key,
        lastAt: g.lastAt,
        days: g.days.size,
        notes: g.notes.size,
        comments: g.comments.size,
        highlights: g.annotations.size - g.comments.size,
        opens: g.opens.size,
      }))
      .sort((a, b) => b.lastAt - a.lastAt || a.key.localeCompare(b.key));
  }

  async feedbackMap(): Promise<Record<string, RadarFeedback>> {
    const rows = await this.db.queryAsync(
      "SELECT entry_id,value FROM radar_feedback",
    );
    return Object.fromEntries(rows.map((row) => [row.entry_id, row.value]));
  }

  // A same-day regeneration can replace every field used to identify a pick.
  // Ignore that issue's entire recommendation history, but retain feedback.
  async context(regenerating = "") {
    const sources = await this.db.queryAsync(
      "SELECT library_id,scanned_at FROM radar_sources",
    );
    const cursors: RadarCursors = Object.fromEntries(
      sources.map((row) => [row.library_id, row.scanned_at]),
    );
    const feedback = await this.feedbackMap();
    const seen = await this.db.queryAsync(
      `SELECT entry_id FROM radar_recommendations WHERE run_id<>? UNION SELECT entry_id FROM radar_feedback
        UNION SELECT json_extract(paper_json,'$.titleAlias') FROM radar_feedback
          WHERE value='dismiss' AND json_type(paper_json,'$.titleAlias')='text'
        UNION SELECT json_extract(paper_json,'$.feedAlias') FROM radar_feedback
          WHERE value='dismiss' AND json_type(paper_json,'$.feedAlias')='text'
        UNION SELECT alias.value FROM radar_feedback f, json_each(f.paper_json,'$.feedAliases') alias
          WHERE f.value='dismiss' AND alias.type='text'`,
      [regenerating],
    );
    const identities = new Set<string>(seen.map((row) => row.entry_id));
    // Recover missing secondary identities from retained issues without
    // transferring their abstracts, profiles or full snapshots.
    const legacy = await this.db.queryAsync(
      `SELECT json_extract(item.value,'$.paper.title') AS title,
        json_extract(item.value,'$.paper.doi') AS doi,
        json_extract(item.value,'$.paper.authors[0]') AS author,
        json_extract(item.value,'$.paper.date') AS date,
        json_extract(item.value,'$.paper.libraryId') AS libraryId,
        json_extract(item.value,'$.paper.key') AS key,
        json_extract(item.value,'$.paper.feedKeys') AS feedKeys
      FROM radar_runs r, json_each(r.snapshot_json,'$.items') item
      WHERE r.id<>? AND EXISTS (SELECT 1 FROM radar_recommendations rec WHERE rec.run_id=r.id AND rec.entry_id GLOB 'doi:*')
        AND (NOT EXISTS (SELECT 1 FROM radar_recommendations rec WHERE rec.run_id=r.id AND rec.entry_id GLOB 'fallback:feed:*')
          OR NOT EXISTS (SELECT 1 FROM radar_recommendations rec WHERE rec.run_id=r.id
            AND (rec.entry_id GLOB 'fallback:title:*' OR rec.entry_id GLOB 'fallback:year:*')))
        AND json_extract(item.value,'$.id') GLOB 'doi:*'`,
      [regenerating],
    );
    for (const row of legacy) {
      const alias = radarTitleAlias({
        title: row.title || "",
        authors: [row.author || ""],
        doi: row.doi,
        date: row.date || "",
      });
      if (alias) identities.add(alias);
    }
    // Useful feedback outlives its issue. Read every native key for matching,
    // while only the latest 200 full papers contribute to the profile.
    const local = await this.db.queryAsync(
      `SELECT json_extract(item.value,'$.paper.libraryId') AS libraryId,
        json_extract(item.value,'$.paper.key') AS key, NULL AS doi,
        json_extract(item.value,'$.paper.feedKeys') AS feedKeys
      FROM radar_runs r, json_each(r.snapshot_json,'$.items') item
      WHERE r.id<>? AND NOT EXISTS (SELECT 1 FROM radar_recommendations rec WHERE rec.run_id=r.id AND rec.entry_id GLOB 'feed:*')
        AND EXISTS (SELECT 1 FROM radar_recommendations rec WHERE rec.run_id=r.id
          AND (rec.entry_id GLOB 'title:*' OR rec.entry_id GLOB 'year:*' OR rec.entry_id GLOB 'rss:*'))
        AND json_extract(item.value,'$.id') NOT GLOB 'doi:*'
      UNION ALL
      SELECT json_extract(paper_json,'$.libraryId'),json_extract(paper_json,'$.key'),
        json_extract(paper_json,'$.doi'),json_extract(paper_json,'$.feedKeys')
      FROM radar_feedback WHERE value='useful'
        AND (entry_id GLOB 'doi:*' OR entry_id GLOB 'title:*' OR entry_id GLOB 'year:*' OR entry_id GLOB 'rss:*')`,
      [regenerating],
    );
    for (const { libraryId, key, doi, feedKeys } of [...legacy, ...local]) {
      if (!libraryId || !key) continue;
      const aliases = radarFeedAliases({
        libraryId,
        key,
        doi,
        feedKeys: feedKeys ? JSON.parse(feedKeys) : undefined,
      });
      for (const alias of aliases) identities.add(alias);
    }
    const useful = await this.db.queryAsync(
      "SELECT paper_json FROM radar_feedback WHERE value='useful' ORDER BY updated_at DESC LIMIT 200",
    );
    return {
      cursors,
      seen: [...identities],
      feedback,
      useful: useful.map((row): RadarPaper => JSON.parse(row.paper_json)),
      lastScheduled: await this.lastScheduled(),
    };
  }

  async list(limit = 30, offset = 0): Promise<RadarSummary[]> {
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new Error("Invalid radar history pagination");
    // IDs are daily-YYYY-MM-DD. A catch-up run for yesterday can be written
    // after today's manual report. Keep date pagination independent of that.
    const rows = await this.db.queryAsync(
      `SELECT r.id,r.created_at,json_extract(r.snapshot_json,'$.day') day,
        json_extract(r.snapshot_json,'$.total') total,json_extract(r.snapshot_json,'$.aiStatus') status,
        json_array_length(r.snapshot_json,'$.items') n,
        CASE WHEN n.id IS NULL THEN r.unread_without_notification ELSE n.read_at IS NULL END unread
        FROM radar_runs r LEFT JOIN notifications n ON n.id='radar:'||r.id AND n.kind='radar'
        ORDER BY r.id DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      day: r.day,
      total: r.total,
      aiStatus: r.status,
      count: r.n,
      unread: Boolean(r.unread),
    }));
  }

  // Use inbox read state whenever a notification was sent. Only quiet issues
  // need a private flag, so pruning old read notifications cannot revive them.
  async markRead(id?: string) {
    return this.db.executeTransaction(async () => {
      if (id === undefined || id === "all") {
        await this.db.queryAsync(
          "UPDATE radar_runs SET unread_without_notification=0 WHERE unread_without_notification=1",
        );
        await this.db.queryAsync(
          "UPDATE notifications SET read_at=? WHERE kind='radar' AND read_at IS NULL",
          [Date.now()],
        );
        return;
      }
      await this.db.queryAsync(
        "UPDATE radar_runs SET unread_without_notification=0 WHERE id=?",
        [id],
      );
      await new NotificationRepository(this.db).markRead("radar:" + id);
    });
  }

  async get(id: string): Promise<RadarRun | null> {
    const [row] = await this.db.queryAsync(
      "SELECT snapshot_json FROM radar_runs WHERE id=?",
      [id],
    );
    return row ? JSON.parse(row.snapshot_json) : null;
  }

  // Keep every choice shown before a same-day rescan or AI re-ranking.
  private async remember(run: RadarRun) {
    await this.db.queryAsync(
      "INSERT OR IGNORE INTO radar_recommendations (run_id,entry_id) SELECT ?,value FROM json_each(?)",
      [
        run.id,
        JSON.stringify(
          run.items.flatMap((e) =>
            [e.id, radarTitleAlias(e.paper), ...feedAliases(e)].filter(Boolean),
          ),
        ),
      ],
    );
  }

  async save(run: RadarRun, cursors: RadarCursors, notify: boolean) {
    return this.db.executeTransaction(async () => {
      if (run.scheduled && run.day <= (await this.lastScheduled())) return;
      const scheduled = run.scheduled && run.items.length > 0;
      await this.db.queryAsync(
        `INSERT INTO radar_runs (id,created_at,snapshot_json,unread_without_notification)
          VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET
            created_at=excluded.created_at, snapshot_json=excluded.snapshot_json,
            unread_without_notification=MAX(radar_runs.unread_without_notification,excluded.unread_without_notification)`,
        [
          run.id,
          run.createdAt,
          JSON.stringify(run),
          scheduled && !notify ? 1 : 0,
        ],
      );
      await this.remember(run);
      const advanced: RadarCursors = {};
      for (const [source, at] of Object.entries(cursors)) {
        const id = Number(source);
        if (
          !Number.isSafeInteger(id) ||
          id <= 0 ||
          !Number.isSafeInteger(at) ||
          at < 0
        )
          throw new Error("Invalid radar cursor");
        if (!run.failed.includes(id)) advanced[id] = at;
      }
      await this.db.queryAsync(
        `INSERT INTO radar_sources (library_id,scanned_at)
          SELECT CAST(key AS INTEGER),value FROM json_each(?) WHERE 1
          ON CONFLICT(library_id) DO UPDATE SET scanned_at=excluded.scanned_at
          WHERE excluded.scanned_at>radar_sources.scanned_at`,
        [JSON.stringify(advanced)],
      );
      if (run.scheduled)
        await this.db.queryAsync(
          "INSERT INTO radar_profiles (id,last_scheduled) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET last_scheduled=excluded.last_scheduled",
          [run.day],
        );
      const notifications = new NotificationRepository(this.db);
      const message = delivery(run);
      if (notify && scheduled && (await notifications.add(message))) return;
      await notifications.updatePayload(message.id, message.payload);
    });
  }

  async update(run: RadarRun) {
    return this.db.executeTransaction(async () => {
      const old = await this.get(run.id);
      if (
        !old ||
        old.createdAt !== run.createdAt ||
        old.day !== run.day ||
        old.scheduled !== run.scheduled
      )
        throw new Error("Unknown radar issue");
      await this.db.queryAsync(
        "UPDATE radar_runs SET snapshot_json=? WHERE id=?",
        [JSON.stringify(run), run.id],
      );
      await this.remember(run);
      const { id, payload } = delivery(run);
      await new NotificationRepository(this.db).updatePayload(id, payload);
    });
  }

  async feedback(runId: string, id: string, value: RadarFeedback | null) {
    return this.db.executeTransaction(async () => {
      const run = await this.get(runId);
      const entry =
        run?.items.find((item) => item.id === id) ??
        run?.shortlist.find((item) => item.id === id);
      if (
        !entry ||
        (value !== null && value !== "dismiss" && value !== "useful")
      )
        throw new Error("Invalid radar feedback");
      if (value === null) {
        await this.db.queryAsync(
          "DELETE FROM radar_feedback WHERE entry_id=?",
          [id],
        );
        return;
      }
      await this.db.queryAsync(
        `INSERT INTO radar_feedback (entry_id,value,paper_json,updated_at) VALUES (?,?,?,?)
          ON CONFLICT(entry_id) DO UPDATE SET value=excluded.value,paper_json=excluded.paper_json,updated_at=excluded.updated_at`,
        [
          id,
          value,
          value === "useful"
            ? JSON.stringify(entry.paper)
            : dismissalHint(entry),
          Date.now(),
        ],
      );
    });
  }

  async remove(id: string) {
    return this.db.executeTransaction(async () => {
      await this.db.queryAsync(
        "DELETE FROM notifications WHERE kind='radar' AND id=?",
        ["radar:" + id],
      );
      await this.db.queryAsync("DELETE FROM radar_runs WHERE id=?", [id]);
    });
  }
}
