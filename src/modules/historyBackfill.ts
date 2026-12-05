import { runImportJob } from "./importJob";
import {
  HISTORY_RULE_VERSION,
  type HistoryState,
  type HistoryEntry,
} from "./db/history-backfill";
import { snapshotItem } from "./itemSnapshot";
import { isPluginDataItem } from "./pluginData";
import type { ItemData } from "./db/types";
interface Candidate {
  id: number;
  dateAdded: string;
}
export interface HistorySource {
  sourceKey: string;
  describe(): Promise<{ upperBound: number; total: number }>;
  read(cursor: number, upperBound: number, limit: number): Promise<Candidate[]>;
  snapshot(row: Candidate): Promise<ItemData | null>;
}
interface HistoryStore {
  read(): Promise<HistoryState | null>;
  save(state: HistoryState): Promise<HistoryState>;
  commit(entries: HistoryEntry[]): Promise<HistoryState>;
}
export async function runHistoryBackfill(
  store: HistoryStore,
  source: HistorySource,
  options: {
    force?: boolean;
    isStopped?: () => boolean;
    yield?: () => Promise<void>;
  } = {},
): Promise<HistoryState | null> {
  return runImportJob<Pick<HistoryEntry, "item" | "dateAdded">, Candidate>(
    {
      ...store,
      read: () => store.read(),
      save: (state) => store.save(state),
      commit: (entries) =>
        store.commit(
          entries.map((entry) => ({ cursor: entry.cursor, ...entry.value })),
        ),
    },
    {
      ...source,
      sourceKey: source.sourceKey,
      describe: () => source.describe(),
      read: (cursor, upper, limit) => source.read(cursor, upper, limit),
      prepare: async (row) => ({
        item: await source.snapshot(row),
        dateAdded: row.dateAdded,
      }),
    },
    { ...options, ruleVersion: HISTORY_RULE_VERSION },
  );
}

/** Read-only Zotero source; no feed scan and no native database writes. */
export class ZoteroHistorySource implements HistorySource {
  private libraries: number[];
  sourceKey: string;
  constructor(private onExcluded?: (item: ItemData) => Promise<void>) {
    this.libraries = Zotero.Libraries.getAll()
      .filter((library: any) => ["user", "group"].includes(library.libraryType))
      .map((library: any) => library.libraryID)
      .sort((a: number, b: number) => a - b);
    if (!this.libraries.length)
      throw new Error("No personal or group libraries available");
    this.sourceKey =
      String(Zotero.DataDirectory?.dir || "local") +
      ":" +
      this.libraries.join(",");
  }
  private where() {
    return `FROM items i JOIN itemTypes t ON t.itemTypeID=i.itemTypeID LEFT JOIN deletedItems d ON d.itemID=i.itemID
      WHERE i.libraryID IN (${this.libraries.map(() => "?").join(",")}) AND d.itemID IS NULL
      AND t.typeName NOT IN ('attachment','annotation','note')`;
  }
  async describe() {
    const rows = await Zotero.DB.queryAsync(
      `SELECT COALESCE(MAX(i.itemID),0) upperBound,COUNT(*) total ${this.where()}`,
      this.libraries,
    );
    if (!Array.isArray(rows) || !rows[0])
      throw new Error("Unable to read Zotero history bounds");
    const upperBound = Number(rows[0].upperBound),
      total = Number(rows[0].total);
    if (
      !Number.isSafeInteger(upperBound) ||
      upperBound < 0 ||
      !Number.isSafeInteger(total) ||
      total < 0
    )
      throw new Error("Invalid Zotero history bounds");
    return { upperBound, total };
  }
  async read(
    cursor: number,
    upperBound: number,
    limit: number,
  ): Promise<Candidate[]> {
    const rows = await Zotero.DB.queryAsync(
      `SELECT i.itemID id,i.dateAdded ${this.where()} AND i.itemID>? AND i.itemID<=? ORDER BY i.itemID LIMIT ?`,
      [...this.libraries, cursor, upperBound, limit],
    );
    if (!Array.isArray(rows))
      throw new Error("Unable to read Zotero history candidates");
    return rows.map((row) => ({
      id: Number(row.id),
      dateAdded: String(row.dateAdded || ""),
    }));
  }
  async snapshot(row: Candidate): Promise<ItemData | null> {
    const item = await Zotero.Items.getAsync(row.id);
    if (!item) return null;
    await item.loadAllData?.();
    if (await isPluginDataItem(item)) {
      await this.onExcluded?.(snapshotItem(item, false));
      return null;
    }
    if (
      !this.libraries.includes(item.libraryID) ||
      item.deleted ||
      item.parentID ||
      !item.isRegularItem?.() ||
      item.isFeedItem
    )
      return null;
    return snapshotItem(item, false);
  }
}
