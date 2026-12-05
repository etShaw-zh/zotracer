import { EntityStore } from "./entities";
import { identity, stableJSON, timestampText } from "./model";
import type { ItemData } from "./types";

export const HISTORY_RULE_VERSION = 2;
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
  async commit(entries: HistoryEntry[]): Promise<HistoryState> {
    return this.db.executeTransaction(async () => {
      const state = await this.read();
      if (!state || state.status !== "running")
        throw new Error("History recovery is not running");
      for (const entry of entries) {
        const item = entry.item;
        const time = dateAddedTime(entry.dateAdded);
        if (
          item &&
          item.libraryID != null &&
          item.key &&
          time !== null &&
          !item.parentKey &&
          !item.deleted &&
          !item.trashed &&
          !["note", "attachment", "annotation", "feedItem"].includes(
            item.itemType,
          )
        ) {
          // Never replace newer metadata/state observed by the live notifier.
          const existing = await this.one(
            "SELECT id FROM items WHERE identity_key=?",
            [identity(item)],
          );
          const id = existing?.id ?? (await this.syncItem(item));
          await this.db.queryAsync(
            "INSERT OR IGNORE INTO articles (item_id) VALUES (?)",
            [id],
          );
          const added = await this.one(
            "SELECT id FROM activities WHERE subject_item_id=? AND ((source_type='item' AND source_event='add') OR event_type='add_item' OR json_extract(details_json,'$.legacyActivityType')='add_item') LIMIT 1",
            [id],
          );
          if (!added) {
            await this.db.queryAsync(
              "INSERT INTO activities (occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,source_type,source_event,source_id,details_json,visible) VALUES (?,?,?,?,?,?,?,?,?,?,1)",
              [
                time,
                timestampText(time),
                Date.now(),
                `${item.itemType}_added`,
                id,
                id,
                "item",
                "add",
                `history:${item.libraryID}:${item.key}`,
                stableJSON({
                  itemType: item.itemType,
                  origin: "zotero-date-added",
                  dateAdded: entry.dateAdded,
                  ruleVersion: HISTORY_RULE_VERSION,
                }),
              ],
            );
            state.imported++;
          } else state.skipped++;
        } else state.skipped++;
        state.cursor = entry.cursor;
      }
      state.updatedAt = Date.now();
      return this.save(state);
    });
  }
}
