import { runImportJob } from "./importJob";
import {
  HISTORY_RULE_VERSION,
  type HistoryAttribution,
  type HistoryState,
  type HistoryEntry,
} from "./db/history-backfill";
import { snapshotItem } from "./itemSnapshot";
import { createPluginDataClassifier } from "./pluginData";
import { isImportedMetadataNote } from "./importedNoteFilter";
import type { ItemData } from "./db/types";
interface Candidate {
  id: number;
  dateAdded: string;
}
export interface HistorySnapshot {
  item: ItemData | null;
  article?: ItemData | null;
  attachment?: ItemData | null;
  attribution?: HistoryAttribution;
  excludeRecovered?: ItemData | null;
}
export interface HistorySource {
  sourceKey: string;
  describe(): Promise<{ upperBound: number; total: number }>;
  read(cursor: number, upperBound: number, limit: number): Promise<Candidate[]>;
  snapshot(row: Candidate): Promise<ItemData | HistorySnapshot | null>;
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
  return runImportJob<
    Pick<
      HistoryEntry,
      | "item"
      | "article"
      | "attachment"
      | "attribution"
      | "excludeRecovered"
      | "dateAdded"
    >,
    Candidate
  >(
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
      prepare: async (row) => {
        const snapped = await source.snapshot(row);
        if (snapped && "item" in snapped)
          return { ...snapped, dateAdded: row.dateAdded };
        return { item: snapped, dateAdded: row.dateAdded };
      },
    },
    { ...options, ruleVersion: HISTORY_RULE_VERSION },
  );
}

interface ResolvedAncestry {
  valid: boolean;
  parentKey: string | null;
  article: ItemData | null;
  articleDateAdded: string | null;
  attachment: ItemData | null;
}

/** Read-only Zotero source; no feed scan and no native database writes. */
export class ZoteroHistorySource implements HistorySource {
  private libraries: number[];
  private libraryTypes = new Map<number, string>();
  private ancestryCache = new Map<string, ResolvedAncestry>();
  private isPluginData = createPluginDataClassifier();
  sourceKey: string;
  constructor(private onExcluded?: (item: ItemData) => Promise<void>) {
    const eligible = Zotero.Libraries.getAll()
      .filter((library: any) => ["user", "group"].includes(library.libraryType))
      .sort((a: any, b: any) => a.libraryID - b.libraryID);
    for (const library of eligible)
      this.libraryTypes.set(library.libraryID, library.libraryType);
    this.libraries = eligible.map((library: any) => library.libraryID);
    if (!this.libraries.length)
      throw new Error("No personal or group libraries available");
    this.sourceKey =
      String(Zotero.DataDirectory?.dir || "local") +
      ":" +
      this.libraries.join(",");
  }
  // `NOT INDEXED` keeps keyset pagination on the items rowid order. A libraryID
  // index would break itemID ordering and force a temp B-tree sort over the whole
  // remaining range on every page, which is quadratic across a full library scan.
  private where(rowidOrder = false) {
    return `FROM items i${rowidOrder ? " NOT INDEXED" : ""} JOIN itemTypes t ON t.itemTypeID=i.itemTypeID LEFT JOIN deletedItems d ON d.itemID=i.itemID
      WHERE i.libraryID IN (${this.libraries.map(() => "?").join(",")}) AND d.itemID IS NULL
      AND t.typeName NOT IN ('attachment','feedItem')`;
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
      `SELECT i.itemID id,i.dateAdded ${this.where(true)} AND i.itemID>? AND i.itemID<=? ORDER BY i.itemID LIMIT ?`,
      [...this.libraries, cursor, upperBound, limit],
    );
    if (!Array.isArray(rows))
      throw new Error("Unable to read Zotero history candidates");
    return rows.map((row) => ({
      id: Number(row.id),
      dateAdded: String(row.dateAdded || ""),
    }));
  }
  private async resolveAncestry(
    parentID: number,
    libraryID: number,
  ): Promise<ResolvedAncestry> {
    const cacheKey = `${libraryID}:${parentID}`;
    const cached = this.ancestryCache.get(cacheKey);
    if (cached) return cached;
    if (this.ancestryCache.size >= 500) this.ancestryCache.clear();
    let article: ItemData | null = null;
    let articleDateAdded: string | null = null;
    let attachment: ItemData | null = null;
    let parentKey: string | null = null;
    const visited = new Set<number>();
    let currentID: number | null | undefined = parentID;
    while (currentID) {
      if (visited.has(currentID)) {
        const invalid: ResolvedAncestry = {
          valid: false,
          parentKey: null,
          article: null,
          articleDateAdded: null,
          attachment: null,
        };
        this.ancestryCache.set(cacheKey, invalid);
        return invalid;
      }
      visited.add(currentID);
      const ancestor: any = await Zotero.Items.getAsync(currentID);
      if (!ancestor) {
        const invalid: ResolvedAncestry = {
          valid: false,
          parentKey: null,
          article: null,
          articleDateAdded: null,
          attachment: null,
        };
        this.ancestryCache.set(cacheKey, invalid);
        return invalid;
      }
      await ancestor.loadAllData?.();
      if (
        ancestor.libraryID !== libraryID ||
        ancestor.deleted ||
        ancestor.isFeedItem
      ) {
        const invalid: ResolvedAncestry = {
          valid: false,
          parentKey: null,
          article: null,
          articleDateAdded: null,
          attachment: null,
        };
        this.ancestryCache.set(cacheKey, invalid);
        return invalid;
      }
      if (!parentKey) parentKey = ancestor.key || null;
      const snap = snapshotItem(ancestor, false);
      if (snap.itemType === "attachment" && !attachment) attachment = snap;
      if (snap.article && !article) {
        article = snap;
        articleDateAdded = ancestor.dateAdded
          ? String(ancestor.dateAdded)
          : null;
      }
      currentID = ancestor.parentID || ancestor.parentItemID;
    }
    if (attachment && article)
      attachment = { ...attachment, parentKey: article.key };
    const resolved: ResolvedAncestry = {
      valid: true,
      parentKey,
      article,
      articleDateAdded,
      attachment,
    };
    this.ancestryCache.set(cacheKey, resolved);
    return resolved;
  }
  async snapshot(row: Candidate): Promise<HistorySnapshot | null> {
    const item = await Zotero.Items.getAsync(row.id);
    if (!item) return null;
    await item.loadAllData?.();
    if (await this.isPluginData(item)) {
      await this.onExcluded?.(snapshotItem(item, false));
      return null;
    }
    if (
      !this.libraries.includes(item.libraryID) ||
      item.deleted ||
      item.isFeedItem
    )
      return null;
    const attribution: HistoryAttribution =
      this.libraryTypes.get(item.libraryID) === "user"
        ? "personal"
        : "shared-unattributed";
    const itemType = String(item.itemType);
    if (itemType === "annotation" || itemType === "note") {
      const parentID = item.parentID || item.parentItemID;
      let ancestry: ResolvedAncestry = {
        valid: true,
        parentKey: null,
        article: null,
        articleDateAdded: null,
        attachment: null,
      };
      if (parentID) {
        ancestry = await this.resolveAncestry(parentID, item.libraryID);
        if (!ancestry.valid) return null;
      } else if (itemType === "annotation") {
        // Annotations must belong to an undeleted parent attachment.
        return null;
      }
      const subject = snapshotItem(item, true);
      subject.parentKey = ancestry.parentKey;
      if (
        itemType === "note" &&
        ancestry.parentKey !== null &&
        isImportedMetadataNote(subject.body, {
          hasParent: true,
          noteDateAdded: row.dateAdded,
          parentDateAdded: ancestry.articleDateAdded,
        })
      ) {
        return { item: null, excludeRecovered: snapshotItem(item, false) };
      }
      return {
        item: subject,
        article: ancestry.article,
        attachment: ancestry.attachment,
        attribution,
      };
    }
    if (item.parentID || !item.isRegularItem?.()) return null;
    return { item: snapshotItem(item, false), attribution };
  }
}
