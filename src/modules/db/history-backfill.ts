import { EntityStore } from "./entities";
import {
  identity,
  stableJSON,
  state as itemState,
  tagsJSON,
  timestampText,
} from "./model";
import type { ItemData } from "./types";

export const HISTORY_RULE_VERSION = 4;
export type HistoryAttribution = "personal" | "shared-unattributed";
export interface HistoryState {
  ruleVersion: number;
  sourceKey: string;
  status: "running" | "complete" | "failed";
  cursor: number;
  upperBound: number;
  total: number;
  processed?: number;
  imported: number;
  skipped: number;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
  error: string;
}
export interface HistoryEntry {
  cursor: number;
  item: ItemData | null;
  article?: ItemData | null;
  attachment?: ItemData | null;
  attribution?: HistoryAttribution;
  excludeRecovered?: ItemData | null;
  dateAdded: string;
}
export function dateAddedTime(value: string): number | null {
  // Zotero stores SQL dates in UTC, while activities.timestamp is local time.
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value.replace(" ", "T") + "Z");
  const time = date.getTime();
  return Number.isFinite(time) &&
    date.toISOString().slice(0, 19).replace("T", " ") === value &&
    time <= Date.now()
    ? time
    : null;
}
export class HistoryBackfillRepository extends EntityStore {
  async read(): Promise<HistoryState | null> {
    const row = await this.one(
      "SELECT state_json FROM history_backfill WHERE id=1",
    );
    return row ? JSON.parse(row.state_json) : null;
  }
  async save(state: HistoryState): Promise<HistoryState> {
    await this.db.queryAsync(
      "INSERT INTO history_backfill (id,state_json) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET state_json=excluded.state_json",
      [stableJSON(state)],
    );
    return state;
  }
  private async ensureItem(
    item: ItemData,
    parentID?: number | null,
  ): Promise<{ id: number; stateJson: string | null }> {
    const existing = await this.one(
      "SELECT id,state_json FROM items WHERE identity_key=?",
      [identity(item)],
    );
    if (existing)
      return { id: existing.id, stateJson: existing.state_json ?? null };
    const id = await this.syncItem(item, parentID);
    return { id, stateJson: null };
  }
  async commit(entries: HistoryEntry[]): Promise<HistoryState> {
    return this.db.executeTransaction(() =>
      this.withIdCache(async () => {
        const state = await this.read();
        if (!state || state.status !== "running")
          throw new Error("History recovery is not running");
        for (const entry of entries) {
          if (
            entry.excludeRecovered &&
            entry.excludeRecovered.libraryID != null &&
            entry.excludeRecovered.key
          ) {
            await this.db.queryAsync(
              "DELETE FROM activities WHERE subject_item_id=(SELECT id FROM items WHERE identity_key=?) AND json_extract(details_json,'$.origin')='zotero-date-added'",
              [identity(entry.excludeRecovered)],
            );
            state.skipped++;
            state.cursor = entry.cursor;
            continue;
          }
          const item = entry.item;
          const time = dateAddedTime(entry.dateAdded);
          const isAnnotation = item?.itemType === "annotation";
          const isNote = item?.itemType === "note";
          const isTextItem = isAnnotation || isNote;
          if (
            item &&
            item.libraryID != null &&
            item.key &&
            time !== null &&
            !item.deleted &&
            !item.trashed &&
            !["attachment", "feedItem"].includes(item.itemType) &&
            (isTextItem || !item.parentKey)
          ) {
            // Never replace newer metadata/state observed by the live notifier.
            let subjectID: number;
            let subjectStateJson: string | null = null;
            let articleID: number | null = null;
            let attachmentID: number | null = null;
            if (isTextItem) {
              if (
                entry.article &&
                entry.article.libraryID === item.libraryID &&
                entry.article.key &&
                !entry.article.deleted &&
                !entry.article.trashed
              ) {
                const ensuredArticle = await this.ensureItem({
                  ...entry.article,
                  article: entry.article.article || {},
                });
                articleID = ensuredArticle.id;
                await this.db.queryAsync(
                  "INSERT OR IGNORE INTO articles (item_id) VALUES (?)",
                  [articleID],
                );
              }
              if (
                entry.attachment &&
                entry.attachment.libraryID === item.libraryID &&
                entry.attachment.key &&
                !entry.attachment.deleted &&
                !entry.attachment.trashed
              ) {
                const ensuredAttachment = await this.ensureItem(
                  entry.attachment,
                  articleID ?? undefined,
                );
                attachmentID = ensuredAttachment.id;
              }
              const parentDBID = isAnnotation
                ? (attachmentID ?? undefined)
                : (articleID ?? attachmentID ?? undefined);
              const ensuredSubject = await this.ensureItem(item, parentDBID);
              subjectID = ensuredSubject.id;
              subjectStateJson = ensuredSubject.stateJson;
            } else {
              const ensured = await this.ensureItem(item);
              subjectID = ensured.id;
              articleID = subjectID;
              await this.db.queryAsync(
                "INSERT OR IGNORE INTO articles (item_id) VALUES (?)",
                [subjectID],
              );
            }
            const added = await this.one(
              "SELECT id FROM activities WHERE subject_item_id=? AND ((source_type='item' AND source_event='add') OR event_type='add_item' OR json_extract(details_json,'$.legacyActivityType') IN ('add_item','add_annotation','highlight_annotation','image_annotation','underline_annotation','add_note')) LIMIT 1",
              [subjectID],
            );
            if (!added) {
              let contentID: number | null = null;
              let commentID: number | null = null;
              if (isTextItem) {
                if (item.body !== undefined)
                  contentID = await this.putContent(
                    item.body,
                    isNote ? "html" : "text",
                  );
                if (item.comment !== undefined)
                  commentID = await this.putContent(item.comment, "text");
                if (subjectStateJson == null) {
                  const observed = JSON.parse(stableJSON(itemState(item)));
                  if (contentID !== null) observed.bodyRef = contentID;
                  if (commentID !== null) observed.commentRef = commentID;
                  await this.db.queryAsync(
                    "UPDATE items SET state_json=? WHERE id=?",
                    [stableJSON(observed), subjectID],
                  );
                }
              }
              const details: Record<string, any> = {
                itemType: item.itemType,
                origin: "zotero-date-added",
                dateAdded: entry.dateAdded,
                ruleVersion: HISTORY_RULE_VERSION,
              };
              if (isTextItem) {
                details.attribution = entry.attribution ?? "personal";
              }
              if (isAnnotation) {
                details.annotationType = item.annotationType;
                details.annotationColor = item.color;
                details.annotationTags =
                  item.tags === undefined ? undefined : tagsJSON(item.tags);
              }
              await this.db.queryAsync(
                "INSERT INTO activities (occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,attachment_id,source_type,source_event,source_id,details_json,content_id,comment_content_id,visible) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
                [
                  time,
                  timestampText(time),
                  Date.now(),
                  isTextItem
                    ? `${item.itemType}_created`
                    : `${item.itemType}_added`,
                  subjectID,
                  articleID,
                  attachmentID,
                  "item",
                  "add",
                  `history:${item.libraryID}:${item.key}`,
                  stableJSON(details),
                  contentID,
                  commentID,
                ],
              );
              state.imported++;
            } else state.skipped++;
          } else state.skipped++;
          state.cursor = entry.cursor;
        }
        state.updatedAt = Date.now();
        return this.save(state);
      }),
    );
  }
}
