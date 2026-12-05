import { EntityStore } from "./entities";
import { identity, stableJSON, timestampText } from "./model";
import type { HistoryState } from "./history-backfill";
import type { ItemData } from "./types";
import { mergeCharteroSegments, type CharteroDay } from "../charteroData";
export interface CharteroEntry {
  cursor: number;
  article: ItemData | null;
  attachment: ItemData | null;
  days: CharteroDay[];
  attribution: "personal" | "shared-unattributed";
}
export class CharteroImportRepository extends EntityStore {
  async read(): Promise<HistoryState | null> {
    const row = await this.one(
      "SELECT state_json FROM import_jobs WHERE name='chartero'",
    );
    return row ? JSON.parse(row.state_json) : null;
  }
  async save(state: HistoryState): Promise<HistoryState> {
    await this.db.queryAsync(
      "INSERT INTO import_jobs (name,state_json) VALUES ('chartero',?) ON CONFLICT(name) DO UPDATE SET state_json=excluded.state_json",
      [stableJSON(state)],
    );
    return state;
  }
  async commit(entries: CharteroEntry[]): Promise<HistoryState> {
    return this.db.executeTransaction(async () => {
      const state = await this.read();
      if (!state || state.status !== "running")
        throw Error("Chartero import is not running");
      for (const entry of entries) {
        let changed = false;
        if (entry.article && entry.attachment && entry.days.length) {
          const article = entry.article,
            attachment = entry.attachment;
          const existing = await this.one(
            "SELECT id FROM items WHERE identity_key=?",
            [identity(article)],
          );
          const articleID = existing?.id ?? (await this.syncItem(article));
          await this.db.queryAsync(
            "INSERT OR IGNORE INTO articles (item_id) VALUES (?)",
            [articleID],
          );
          const knownAttachment = await this.one(
            "SELECT id FROM items WHERE identity_key=?",
            [identity(attachment)],
          );
          const attachmentID =
            knownAttachment?.id ?? (await this.syncItem(attachment, articleID));
          for (const day of entry.days) {
            const sourceID = `chartero:${article.libraryID}:${article.key}:${day.day}`;
            const old = await this.one(
              "SELECT id,details_json FROM activities WHERE source_type='chartero' AND source_id=?",
              [sourceID],
            );
            const previous = old ? JSON.parse(old.details_json) : {};
            const merged = mergeCharteroSegments([
              ...(previous.readingSegments || []),
              ...day.segments.map((segment) => ({
                ...segment,
                attachmentKey: attachment.key,
              })),
            ]);
            if (!merged.segments.length) continue;
            const start = merged.segments[0].start,
              end = Math.max(...merged.segments.map((s) => s.end));
            const details = stableJSON({
              origin: "chartero",
              itemType: "attachment",
              day: day.day,
              readingSeconds: merged.seconds,
              readingPages: merged.pages,
              readingSegments: merged.segments,
              readingEnd: end,
              attribution:
                entry.attribution === "personal" &&
                previous.attribution !== "shared-unattributed"
                  ? "personal"
                  : "shared-unattributed",
            });
            if (old?.details_json === details) continue;
            if (old)
              await this.db.queryAsync(
                "UPDATE activities SET occurred_at=?,timestamp=?,details_json=? WHERE id=?",
                [start, timestampText(start), details, old.id],
              );
            else
              await this.db.queryAsync(
                "INSERT INTO activities (occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,attachment_id,source_type,source_event,source_id,details_json,visible) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)",
                [
                  start,
                  timestampText(start),
                  Date.now(),
                  "reading_imported",
                  attachmentID,
                  articleID,
                  attachmentID,
                  "chartero",
                  "import",
                  sourceID,
                  details,
                ],
              );
            changed = true;
            state.imported++;
          }
        }
        if (!changed) state.skipped++;
        state.processed = (state.processed || 0) + 1;
        state.cursor = entry.cursor;
      }
      state.updatedAt = Date.now();
      return this.save(state);
    });
  }
}
