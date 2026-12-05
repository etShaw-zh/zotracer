import { parseCharteroNote, charteroDays } from "./charteroData";
import type { CharteroEntry } from "./db/chartero-import";
import { snapshotItem } from "./itemSnapshot";
import { isPluginDataContainer, isPluginDataItem } from "./pluginData";
import type { ImportSource } from "./importJob";
import type { ItemData } from "./db/types";
export const CHARTERO_RULE_VERSION = 1;
interface NoteCandidate {
  id: number;
  libraryID: number;
  note: string;
}
export class ZoteroCharteroSource
  implements ImportSource<Omit<CharteroEntry, "cursor">, NoteCandidate>
{
  private containers: number[] = [];
  sourceKey = "";
  private constructor(
    private stopped: () => boolean,
    private onExcluded?: (item: ItemData) => Promise<void>,
  ) {}
  static async create(
    stopped: () => boolean = () => false,
    onExcluded?: (item: ItemData) => Promise<void>,
  ) {
    const source = new ZoteroCharteroSource(stopped, onExcluded);
    const libraries = Zotero.Libraries.getAll()
      .filter((library: any) => ["user", "group"].includes(library.libraryType))
      .map((library: any) => Number(library.libraryID))
      .sort((a: number, b: number) => a - b);
    source.sourceKey =
      String(Zotero.DataDirectory?.dir || "local") + ":" + libraries.join(",");
    if (!libraries.length || stopped()) return source;
    // Narrow to Chartero containers before inspecting notes. Never call plugin APIs
    // that initialize, create, hide or rewrite native items.
    const rows = await Zotero.DB.queryAsync(
      `SELECT DISTINCT i.itemID id FROM items i JOIN itemTypes t ON t.itemTypeID=i.itemTypeID JOIN itemData d ON d.itemID=i.itemID JOIN fields f ON f.fieldID=d.fieldID JOIN itemDataValues v ON v.valueID=d.valueID LEFT JOIN deletedItems x ON x.itemID=i.itemID WHERE t.typeName='computerProgram' AND f.fieldName='shortTitle' AND v.value='chartero' AND x.itemID IS NULL AND i.libraryID IN (${libraries.map(() => "?").join(",")})`,
      libraries,
    );
    if (!Array.isArray(rows))
      throw Error("Unable to discover Chartero containers");
    for (const row of rows) {
      if (stopped()) return source;
      const item = await Zotero.Items.getAsync(row.id);
      if (!item) continue;
      await item.loadAllData?.();
      if (stopped()) return source;
      if (
        isPluginDataContainer(item) &&
        item.getField("shortTitle") === "chartero"
      ) {
        source.containers.push(item.id);
        await onExcluded?.(snapshotItem(item, false));
      }
    }
    // Note modification metadata invalidates completion when Chartero has new data.
    if (source.containers.length) {
      const revision = await Zotero.DB.queryAsync(
        `SELECT i.itemID id,i.dateModified FROM items i JOIN itemNotes n ON n.itemID=i.itemID LEFT JOIN deletedItems x ON x.itemID=i.itemID WHERE n.parentItemID IN (${source.containers.map(() => "?").join(",")}) AND x.itemID IS NULL ORDER BY i.itemID`,
        source.containers,
      );
      if (!Array.isArray(revision))
        throw Error("Unable to read Chartero source revisions");
      source.sourceKey +=
        ":" +
        Zotero.Utilities.Internal.md5(
          JSON.stringify(
            revision.map((row) => [Number(row.id), String(row.dateModified)]),
          ),
        );
    }
    return source;
  }
  private where() {
    return `FROM items i JOIN itemNotes n ON n.itemID=i.itemID LEFT JOIN deletedItems x ON x.itemID=i.itemID WHERE n.parentItemID IN (${this.containers.map(() => "?").join(",")}) AND x.itemID IS NULL`;
  }
  async describe() {
    if (!this.containers.length) return { upperBound: 0, total: 0 };
    const rows = await Zotero.DB.queryAsync(
      `SELECT COALESCE(MAX(i.itemID),0) upperBound,COUNT(*) total ${this.where()}`,
      this.containers,
    );
    if (!Array.isArray(rows) || !rows[0])
      throw Error("Unable to read Chartero bounds");
    return {
      upperBound: Number(rows[0].upperBound),
      total: Number(rows[0].total),
    };
  }
  async read(
    cursor: number,
    upperBound: number,
    limit: number,
  ): Promise<NoteCandidate[]> {
    if (!this.containers.length) return [];
    const rows = await Zotero.DB.queryAsync(
      `SELECT i.itemID id,i.libraryID,n.note ${this.where()} AND i.itemID>? AND i.itemID<=? ORDER BY i.itemID LIMIT ?`,
      [...this.containers, cursor, upperBound, limit],
    );
    if (!Array.isArray(rows)) throw Error("Unable to read Chartero notes");
    return rows.map((row) => ({
      id: Number(row.id),
      libraryID: Number(row.libraryID),
      note: String(row.note || ""),
    }));
  }
  async prepare(row: NoteCandidate): Promise<Omit<CharteroEntry, "cursor">> {
    const empty: Omit<CharteroEntry, "cursor"> = {
      article: null,
      attachment: null,
      days: [],
      attribution: "shared-unattributed",
    };
    if (this.stopped()) return empty;
    const note = await Zotero.Items.getAsync(row.id);
    if (note) await this.onExcluded?.(snapshotItem(note, false));
    const parsed = parseCharteroNote(row.note);
    if (!parsed) return empty;
    const days = charteroDays(parsed);
    if (!days.length) return empty;
    const attachment = await Zotero.Items.getByLibraryAndKeyAsync(
      row.libraryID,
      parsed.attachmentKey,
    );
    if (
      !attachment ||
      attachment.libraryID !== row.libraryID ||
      attachment.deleted ||
      String(attachment.itemType) !== "attachment" ||
      !attachment.parentID
    )
      return empty;
    await attachment.loadAllData?.();
    if (this.stopped()) return empty;
    const parent = await Zotero.Items.getAsync(attachment.parentID);
    if (
      !parent ||
      parent.deleted ||
      parent.isFeedItem ||
      parent.libraryID !== row.libraryID ||
      parent.parentID ||
      !parent.isRegularItem?.()
    )
      return empty;
    await parent.loadAllData?.();
    if (this.stopped() || (await isPluginDataItem(parent))) return empty;
    return {
      article: snapshotItem(parent, false),
      attachment: snapshotItem(attachment, false),
      days,
      attribution:
        row.libraryID === Zotero.Libraries.userLibraryID
          ? "personal"
          : "shared-unattributed",
    };
  }
}
