import {
  HISTORY_RULE_VERSION,
  type HistoryState,
  type HistoryEntry,
} from "./db/history-backfill";
import { snapshotItem } from "./itemSnapshot";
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
  const stopped = options.isStopped || (() => false);
  const pause =
    options.yield ||
    (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  let state = await store.read();
  if (stopped()) return state;
  if (
    !options.force &&
    state?.ruleVersion === HISTORY_RULE_VERSION &&
    state.sourceKey === source.sourceKey &&
    state.status === "complete"
  )
    return state;
  try {
    if (
      options.force ||
      !state ||
      state.ruleVersion !== HISTORY_RULE_VERSION ||
      state.sourceKey !== source.sourceKey
    ) {
      const bounds = await source.describe();
      if (stopped()) return state;
      state = await store.save({
        ruleVersion: HISTORY_RULE_VERSION,
        sourceKey: source.sourceKey,
        status: "running",
        cursor: 0,
        ...bounds,
        imported: 0,
        skipped: 0,
        startedAt: Date.now(),
        updatedAt: Date.now(),
        completedAt: null,
        error: "",
      });
    } else
      state = await store.save({
        ...state,
        status: "running",
        error: "",
        updatedAt: Date.now(),
      });
    while (!stopped()) {
      const rows = await source.read(state.cursor, state.upperBound, 25);
      if (stopped()) return state;
      if (!rows.length)
        return store.save({
          ...state,
          status: "complete",
          completedAt: Date.now(),
          updatedAt: Date.now(),
        });
      const entries: HistoryEntry[] = [];
      let cursor = state.cursor;
      for (const row of rows) {
        if (
          row.id <= cursor ||
          row.id > state.upperBound ||
          !Number.isSafeInteger(row.id)
        )
          throw new Error("Invalid history recovery cursor");
        const item = await source.snapshot(row);
        if (stopped()) return state;
        entries.push({ cursor: row.id, item, dateAdded: row.dateAdded });
        cursor = row.id;
      }
      if (stopped()) return state;
      state = await store.commit(entries);
      await pause();
    }
    return state;
  } catch (error) {
    if (stopped()) return state;
    // A failed transaction leaves its cursor unchanged. Resume from durable state.
    const saved = (await store.read()) || {
      ruleVersion: 0,
      sourceKey: source.sourceKey,
      status: "failed" as const,
      cursor: 0,
      upperBound: 0,
      total: 0,
      imported: 0,
      skipped: 0,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null,
      error: "",
    };
    if (saved)
      await store.save({
        ...saved,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        updatedAt: Date.now(),
      });
    throw error;
  }
}

/** Read-only Zotero source; no feed scan and no native database writes. */
export class ZoteroHistorySource implements HistorySource {
  private libraries: number[];
  sourceKey: string;
  constructor() {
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
