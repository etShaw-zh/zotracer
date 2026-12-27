import { collectionClause } from "../collectionScope";
import { DiscoveryRepository } from "./discovery";
import type {
  ActivityActor,
  ActivityData,
  Connection,
  Hash,
  ItemData,
} from "./types";
import { mcpSourceFields, mcpDashboardQuery, McpRepository } from "./mcp";
import { EntityStore } from "./entities";
import {
  activityTypeFor,
  previewBody,
  identity,
  isIgnored,
  stableJSON,
  state,
  tagsJSON,
  timestampText,
  operationNames,
} from "./model";
export { identity, isIgnored, stableJSON, previewBody } from "./model";

export interface ActivitiesQueryOptions {
  actor?: ActivityActor;
  excludedLibraryIDs?: number[];
  excludedItems?: string;
  summary?: boolean;
  visibleOnly?: boolean;
  ids?: number[];
  /** Inclusive epoch-ms bounds against the stored local timestamp text. */
  from?: number;
  to?: number;
}

/**
 * Shared WHERE clause for activity reads. The timestamp column is stored as
 * local `YYYY-MM-DD HH:MM:SS` text, so bounds are formatted the same way and
 * compare with the `activities_visible_time` index instead of a per-row date
 * conversion.
 */
function activityFilters(
  onlyArticles: boolean,
  options: ActivitiesQueryOptions,
) {
  const conditions: string[] = [];
  const params: any[] = [];
  if (onlyArticles) conditions.push("a.article_id IS NOT NULL");
  if (onlyArticles || options.visibleOnly) conditions.push("a.visible=1");
  if (options.ids?.some((id) => !Number.isInteger(id) || id <= 0))
    throw new Error("Invalid activity IDs");
  if (options.ids?.length) {
    conditions.push(`a.id IN (${options.ids.map(() => "?").join(",")})`);
    params.push(...options.ids);
  }
  for (const [bound, operator] of [
    [options.from, ">="],
    [options.to, "<="],
  ] as const) {
    if (bound === undefined) continue;
    if (!Number.isFinite(bound)) throw new Error("Invalid activity range");
    conditions.push(`a.timestamp${operator}?`);
    params.push(timestampText(bound));
  }
  const blocked = collectionClause(options.excludedItems, params);
  return {
    where: conditions.length
      ? "WHERE " + conditions.join(" AND ") + blocked
      : blocked
        ? "WHERE 1=1" + blocked
        : "",
    params,
  };
}

export class ActivityRepository extends EntityStore {
  constructor(
    db: Connection,
    hash: Hash = (text) => Zotero.Utilities.Internal.md5(text),
  ) {
    super(db, hash);
  }
  async record(data: ActivityData): Promise<void> {
    if (isIgnored(data.event, data.sourceType)) return;
    await this.db.executeTransaction(async () => {
      const articleID = data.article
        ? await this.syncItem({
            ...data.article,
            article: data.article.article || {},
          })
        : null;
      const attachmentID = data.attachment
        ? await this.syncItem(data.attachment, articleID ?? undefined)
        : null;
      const subjectID =
        data.subject === data.article && articleID !== null
          ? articleID
          : data.subject === data.attachment && attachmentID !== null
            ? attachmentID
            : data.subject
              ? await this.syncItem(
                  data.subject,
                  (data.subject.itemType === "annotation"
                    ? attachmentID
                    : data.subject.itemType === "attachment" ||
                        data.subject.itemType === "note"
                      ? articleID
                      : undefined) ?? undefined,
                )
              : null;
      const old =
        subjectID === null
          ? undefined
          : await this.one("SELECT state_json FROM items WHERE id=?", [
              subjectID,
            ]);
      const previous = JSON.parse(old?.state_json || "{}");
      const observed = JSON.parse(
        stableJSON(state(data.subject || { key: "", itemType: "" })),
      );
      const captureText =
        data.record !== false &&
        data.sourceType === "item" &&
        ["add", "modify"].includes(data.event);
      if (captureText && data.subject?.body !== undefined)
        observed.bodyRef = await this.putContent(
          data.subject.body,
          data.subject.itemType === "note" ? "html" : "text",
        );
      if (captureText && data.subject?.comment !== undefined)
        observed.commentRef = await this.putContent(
          data.subject.comment,
          "text",
        );
      const next = { ...previous, ...observed };
      const changed = stableJSON(previous) !== stableJSON(next);
      if (subjectID !== null && (changed || old?.state_json == null))
        await this.db.queryAsync("UPDATE items SET state_json=? WHERE id=?", [
          stableJSON(next),
          subjectID,
        ]);
      // Prefer a real observed add over an inferred historical add if they race.
      // Metadata/state above is still synchronized, but the event remains unique.
      if (
        data.record !== false &&
        data.event === "add" &&
        data.sourceType === "item" &&
        subjectID !== null &&
        (data.subject?.article ||
          data.subject?.itemType === "annotation" ||
          data.subject?.itemType === "note")
      ) {
        const inferred = await this.one(
          "SELECT id FROM activities WHERE subject_item_id=? AND json_extract(details_json,'$.origin')='zotero-date-added' LIMIT 1",
          [subjectID],
        );
        if (inferred) {
          const ms = data.timestamp ?? Date.now();
          const itemType = data.subject.itemType;
          const includesText = ["annotation", "note"].includes(itemType);
          const contentID = includesText ? (next.bodyRef ?? null) : null;
          const commentID = includesText ? (next.commentRef ?? null) : null;
          const details: any = { itemType };
          if (itemType === "annotation") {
            details.annotationType = data.subject.annotationType;
            details.annotationColor = data.subject.color;
            details.annotationTags =
              data.subject.tags === undefined
                ? undefined
                : tagsJSON(data.subject.tags);
          }
          await this.db.queryAsync(
            "UPDATE activities SET occurred_at=?,timestamp=?,recorded_at=?,event_type=?,article_id=?,attachment_id=?,source_id=?,details_json=?,content_id=?,comment_content_id=? WHERE id=?",
            [
              ms,
              timestampText(ms),
              Date.now(),
              `${itemType}_${operationNames[data.event] || data.event}`,
              articleID,
              attachmentID ?? (itemType === "attachment" ? subjectID : null),
              data.sourceID,
              stableJSON(details),
              contentID,
              commentID,
              inferred.id,
            ],
          );
          return;
        }
      }
      if (
        data.record === false ||
        ([
          "add",
          "modify",
          "move",
          "remove",
          "trash",
          "restore",
          "delete",
        ].includes(data.event) &&
          old?.state_json != null &&
          !changed)
      )
        return;
      const itemType = data.subject?.itemType;
      const includesText =
        ["annotation", "note"].includes(itemType || "") &&
        ["add", "modify"].includes(data.event);
      const contentID =
        includesText &&
        (data.event === "add" || previous.bodyRef !== next.bodyRef)
          ? (next.bodyRef ?? null)
          : null;
      const commentID =
        includesText &&
        (data.event === "add" || previous.commentRef !== next.commentRef)
          ? (next.commentRef ?? null)
          : null;
      const details: any = {
        itemType,
        changedFields: Object.keys(next).filter(
          (k) =>
            stableJSON(previous[k] ?? null) !== stableJSON(next[k] ?? null),
        ),
      };
      if (itemType === "annotation") {
        details.annotationType = data.subject?.annotationType;
        details.annotationColor = data.subject?.color;
        details.annotationTags =
          data.subject?.tags === undefined
            ? undefined
            : tagsJSON(data.subject.tags);
      }
      if (
        data.subject?.tags !== undefined &&
        stableJSON(previous.tags ?? []) !== stableJSON(next.tags)
      ) {
        details.tagsAdded = next.tags.filter(
          (t: any) => !(previous.tags || []).some((v: any) => v.tag === t.tag),
        );
        details.tagsRemoved = (previous.tags || []).filter(
          (t: any) => !next.tags.some((v: any) => v.tag === t.tag),
        );
      }
      if (previous.parentKey !== next.parentKey) {
        details.oldParentKey = previous.parentKey;
        details.newParentKey = next.parentKey;
      }
      const ms = data.timestamp ?? Date.now();
      await this.db.queryAsync(
        `INSERT INTO activities (occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,attachment_id,source_type,source_event,source_id,details_json,content_id,comment_content_id,visible)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          ms,
          timestampText(ms),
          Date.now(),
          `${itemType || data.sourceType}_${operationNames[data.event] || data.event}`,
          subjectID,
          articleID,
          attachmentID ?? (itemType === "attachment" ? subjectID : null),
          data.sourceType,
          data.sourceEvent ?? data.event,
          data.sourceID,
          stableJSON(details),
          contentID,
          commentID,
          itemType &&
          !["note", "annotation", "attachment"].includes(itemType) &&
          data.event === "modify" &&
          data.sourceType === "item"
            ? 0
            : 1,
        ],
      );
    });
  }
  async ignorePluginData(item: ItemData) {
    const row = await this.one(
      "SELECT id FROM items WHERE identity_key=? OR (zotero_key=? AND library_id IS NULL AND local_item_id=?)",
      [identity(item), item.key, item.localID ?? null],
    );
    if (!row) return;
    await this.db.queryAsync(
      "WITH RECURSIVE excluded(id) AS (SELECT ? UNION SELECT i.id FROM items i JOIN excluded e ON i.parent_item_id=e.id) UPDATE activities SET visible=0,details_json=json_set(details_json,'$.excludedReason','plugin-storage') WHERE subject_item_id IN (SELECT id FROM excluded) OR article_id IN (SELECT id FROM excluded)",
      [row.id],
    );
  }
  async reviewRows(
    now: number,
    limit: number,
    excludedItems = "",
    libraryID = 1,
  ) {
    // Apply the inactivity filter before the limit, including in busy libraries.
    const data = await new DiscoveryRepository(this.db, this).read(libraryID, {
      excludedItems,
      limit,
      reviewCutoff: now - 30 * 86400000,
    });
    return data.rows;
  }

  async relatedArticleKeys(
    now: number,
    excludedItems = "",
  ): Promise<Set<string>> {
    const params: unknown[] = [timestampText(now - 30 * 86400000)];
    const rows = await this.db.queryAsync(
      `SELECT DISTINCT p.zotero_key AS article_key FROM item_tags candidate
       JOIN items p ON p.id=candidate.item_id
       WHERE p.library_id=1 AND candidate.tag_id IN (
         SELECT t.tag_id FROM activities a JOIN item_tags t ON t.item_id=a.article_id
         JOIN items recent ON recent.id=a.article_id
         WHERE a.visible=1 AND recent.library_id=1 AND a.timestamp>=?
         AND a.source_type IN ('file','tab','chartero')${collectionClause(excludedItems, params)})`,
      params,
    );
    return new Set(rows.map((row) => String(row.article_key)));
  }

  /**
   * Zotero may notify item/modify before the matching tag or collection
   * event. In that case the unchanged second snapshot isn't recorded.
   * Recover just the categories from the hidden edit. Skip initial snapshots
   * (which initialize both deletion flags) and trash/restore transitions.
   */
  async getAnnualItemUpdates(
    excludedItems?: string,
    period?: { from: number; to: number; libraryId: number },
  ) {
    const params: unknown[] = [timestampText(period?.to ?? Date.now())];
    const range = period ? " AND a.timestamp>=? AND i.library_id=?" : "";
    if (period) params.push(timestampText(period.from), period.libraryId);
    const rows = await this.db.queryAsync(
      `SELECT DISTINCT substr(a.timestamp,1,10) AS day, i.library_id, i.zotero_key, i.local_item_id,
        CASE f.value WHEN 'tags' THEN 'modify_tags'
          WHEN 'collectionIDs' THEN 'modify_collections' ELSE 'modify_item' END AS activity_type
      FROM activities a JOIN items i ON i.id=a.article_id
      JOIN json_each(a.details_json,'$.changedFields') f
      WHERE a.visible=0 AND a.source_type='item' AND a.source_event='modify'
        AND a.timestamp<=?${range}
        AND a.subject_item_id=a.article_id AND a.attachment_id IS NULL
        AND i.parent_item_id IS NULL AND i.library_id IS NOT NULL
        AND i.item_type NOT IN ('note','annotation','attachment','feedItem')
        AND json_type(a.details_json,'$.excludedReason') IS NULL
        AND coalesce(json_extract(a.details_json,'$.attribution'),'personal')='personal'
        AND json_type(a.details_json,'$.changedFields')='array'
        AND f.value IN ('title','article','tags','collectionIDs')
        AND NOT EXISTS (SELECT 1 FROM json_each(a.details_json,'$.changedFields')
                        WHERE value IN ('deleted','trashed'))${collectionClause(excludedItems, params)}
      ORDER BY day DESC,i.library_id,i.zotero_key,activity_type`,
      params,
    );
    return rows.map((row) => ({
      timestamp: row.day,
      libraryId: row.library_id,
      articleKey: row.zotero_key,
      articleId: row.local_item_id,
      activityType: row.activity_type,
    }));
  }

  /** Walk visible history in descending order until we have distinct reader
   * targets. Allow spare candidates for unsupported attachments and stale IDs. */
  async recentNavigationItems(
    excludedItems = "",
    excludedLibraryIDs: number[] = [],
  ): Promise<{ id: number | null; libraryId: number | null; key: string }[]> {
    const params: unknown[] = [];
    const scope = collectionClause(excludedItems, params);
    const libraries = excludedLibraryIDs.length
      ? " AND COALESCE(f.library_id,p.library_id,-1) NOT IN (SELECT value FROM json_each(?))"
      : "";
    if (libraries) params.push(JSON.stringify(excludedLibraryIDs));
    return this.db.queryAsync(
      `SELECT DISTINCT f.local_item_id AS id,f.library_id AS libraryId,f.zotero_key AS key
       FROM activities a
       LEFT JOIN items s ON s.id=a.subject_item_id
       JOIN items f ON f.id=COALESCE(a.attachment_id,CASE
          WHEN s.item_type='attachment' THEN s.id
          WHEN s.item_type='annotation' THEN s.parent_item_id
          WHEN a.source_type IN ('file','tab','chartero') THEN a.article_id END)
       LEFT JOIN items p ON p.id=COALESCE(f.parent_item_id,a.article_id)
       WHERE a.visible=1 AND f.deleted_at IS NULL AND f.trashed_at IS NULL
         AND p.deleted_at IS NULL AND p.trashed_at IS NULL${scope}${libraries}
       ORDER BY a.timestamp DESC,a.id DESC LIMIT 25`,
      params,
    );
  }

  async getActivities(
    limit?: number,
    offset = 0,
    onlyArticles = false,
    options: ActivitiesQueryOptions = {},
  ) {
    if (
      (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) ||
      !Number.isInteger(offset) ||
      offset < 0
    )
      throw new Error("Invalid activity pagination");
    if (options.ids && !options.ids.length) return [];
    const { where, params } = activityFilters(onlyArticles, options);
    // A single packed column avoids repeated native row-property access in Zotero.
    const projection = options.summary
      ? `json_object(
    'id',a.id,'timestamp',a.timestamp,'source_id',a.source_id,'source_type',a.source_type,
    'source_event',a.source_event,'details_json',json(a.details_json),
    'item_type',s.item_type,'subject_key',s.zotero_key,'subject_local_id',s.local_item_id,
    'subject_library_id',s.library_id,
    'subject_tags',json((SELECT json_group_array(json_object('tag',t.name,'type',it.tag_type)) FROM item_tags it JOIN tags t ON t.id=it.tag_id WHERE it.item_id=s.id)),
    'article_key',p.zotero_key,'article_local_id',p.local_item_id,'article_title',p.title,
    'library_id',p.library_id,'collection_ids',p.collection_ids,
    'attachment_key',f.zotero_key,'attachment_local_id',f.local_item_id,
    'ai_title',atitle.title,'ai_comment',json_extract(atitle.source_json,'$.aiComment'),
    'content_body',${previewBody("c.body", 280)},'comment_body',${previewBody("cc.body", 280)}) AS packed`
      : `a.*,s.item_type,s.zotero_key subject_key,s.local_item_id subject_local_id,s.library_id subject_library_id,
      p.zotero_key article_key,p.local_item_id article_local_id,p.title article_title,p.library_id,p.collection_ids,
      f.zotero_key attachment_key,f.local_item_id attachment_local_id,atitle.title ai_title,json_extract(atitle.source_json,'$.aiComment') ai_comment,c.body content_body,cc.body comment_body`;
    const sortKeys =
      options.actor === "all"
        ? ",a.timestamp AS sort_time,a.id AS sort_id,NULL AS sort_call_time,NULL AS sort_call_id"
        : "";
    let sql = `SELECT ${projection}${sortKeys}
      FROM activities a LEFT JOIN items s ON s.id=a.subject_item_id LEFT JOIN items p ON p.id=a.article_id
      LEFT JOIN items f ON f.id=a.attachment_id LEFT JOIN contents c ON c.id=a.content_id LEFT JOIN contents cc ON cc.id=a.comment_content_id
      LEFT JOIN annotation_titles atitle ON s.item_type='annotation'
        AND atitle.library_id=s.library_id AND atitle.annotation_key=s.zotero_key AND atitle.title<>''
        AND json_extract(atitle.source_json,'$.text')=coalesce(c.body,'')
        AND json_extract(atitle.source_json,'$.comment')=coalesce(cc.body,'')
      ${where}`;
    // A direct target and a batch target share the same first-open cutoff.
    const mcpOptions =
      options.actor === "all" || options.actor === "ai"
        ? { ...options, to: options.to ?? Date.now() }
        : undefined;
    if (mcpOptions) {
      if (!options.summary || onlyArticles)
        throw new Error("MCP rows require a dashboard projection");
      // Put ORDER BY and LIMIT inside the compound query so SQLite can
      // merge the indexed activity stream without sorting every preview.
      const mcp = mcpDashboardQuery(mcpOptions);
      if (options.actor === "ai") {
        sql = mcp.sql;
        params.length = 0;
      } else sql += " UNION ALL " + mcp.sql;
      params.push(...mcp.params);
      // Keep human rows first within a second. Negative dashboard IDs are
      // identities only, so sort MCP receipts by milliseconds and original ID.
      sql +=
        " ORDER BY sort_time DESC,sort_id DESC,sort_call_time DESC,sort_call_id DESC";
    } else sql += " ORDER BY a.timestamp DESC,a.id DESC";
    if (limit !== undefined || offset) {
      sql += " LIMIT ? OFFSET ?";
      params.push(limit ?? -1, offset);
    }
    if (mcpOptions) sql = `SELECT packed FROM (${sql})`;
    const rows = (await this.db.queryAsync(sql, params)).map((row) => {
      const r = options.summary ? JSON.parse(row.packed) : row;
      const ai = r.source_type === "mcp";
      const d = options.summary
          ? (r.details_json ?? {})
          : JSON.parse(r.details_json),
        content = { body: r.content_body, comment: r.comment_body };
      const kind = d.itemType || r.item_type;
      const activityType = ai
        ? "mcp_" + r.source_event
        : activityTypeFor(r.source_type, r.source_event, kind, d);
      return {
        id: r.id,
        actor: ai ? "ai" : "human",
        ...(ai
          ? {
              action: r.source_event,
              occurredAt: r.occurred_at,
              itemKey: r.article_key,
              client: r.client,
              ...mcpSourceFields(r),
              tool: r.tool,
              resultCount: r.result_count,
              firstOpenedAt: r.first_opened_at,
              openedAfter: r.first_opened_at != null,
            }
          : {}),
        timestamp: r.timestamp,
        activityId: r.source_id,
        activityType,
        origin: d.origin,
        readingSeconds: d.readingSeconds,
        readingPages: d.readingPages,
        readingSegments: d.readingSegments,
        readingEnd: d.readingEnd,
        attribution: d.attribution,
        event: r.source_event,
        type: r.source_type,
        itemType: kind,
        libraryId: ai ? r.library_id : (r.library_id ?? r.subject_library_id),
        subjectTags: options.summary ? r.subject_tags : [],
        articleId: r.article_local_id,
        articleKey: r.article_key,
        articleTitle: r.article_title,
        collectionIds: d.collectionIds ?? r.collection_ids,
        attachmentId: r.attachment_local_id,
        attachmentKey: r.attachment_key,
        annotationId: kind === "annotation" ? r.subject_local_id : null,
        annotationKey: kind === "annotation" ? r.subject_key : null,
        ...(kind === "annotation" && r.ai_title
          ? {
              annotationTitle: r.ai_title,
              annotationAIComment: r.ai_comment || "",
            }
          : {}),
        annotationText: kind === "annotation" ? (content.body ?? null) : null,
        annotationComment:
          kind === "annotation" ? (content.comment ?? null) : null,
        annotationColor: d.annotationColor ?? null,
        annotationTags:
          d.annotationTags === undefined
            ? null
            : JSON.stringify(d.annotationTags),
        noteId: kind === "note" ? r.subject_local_id : null,
        noteKey: kind === "note" ? r.subject_key : null,
        noteText: kind === "note" ? (content.body ?? null) : null,
      };
    });
    if (!mcpOptions) return rows;
    return new McpRepository(this.db).withArticles(
      rows,
      mcpOptions,
      "dashboard",
    );
  }
  /** Number of rows a matching `getActivities` call would page through. */
  async countActivities(
    onlyArticles = false,
    options: ActivitiesQueryOptions = {},
  ) {
    if (options.ids && !options.ids.length) return 0;
    const { where, params } = activityFilters(onlyArticles, options);
    const calls =
      options.actor === "ai" || options.actor === "all"
        ? await new McpRepository(this.db).count(options)
        : 0;
    if (options.actor === "ai") return calls;
    const row = (
      await this.db.queryAsync(
        `SELECT count(*) n FROM activities a ${where}`,
        params,
      )
    )[0];
    return (Number(row?.n) || 0) + calls;
  }
}
