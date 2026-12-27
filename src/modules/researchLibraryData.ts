import { isPluginDataContainer } from "./pluginData";
import { doiValue } from "./radarIdentity";
import { safeRadarURL } from "./radarSources";
import { ResearchError, type ResearchContext } from "./researchTool";

type Args = Record<string, unknown>;
const unavailable = "Item unavailable in the allowed personal library.";

export function text(value: unknown, max: number, required = false) {
  if (value === undefined && !required) return "";
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new ResearchError(
      "Expected a non-empty string within the field limit.",
    );
  return value.trim();
}

export function key(value: unknown) {
  if (typeof value !== "string" || !/^[A-Z0-9]{8}$/.test(value))
    throw new ResearchError("Expected a Zotero item key.");
  return value;
}

export function page(args: Args, max = 25, initial = 10) {
  function integer(value: unknown, min: number, maximum: number) {
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < min ||
      value > maximum
    )
      throw new ResearchError("Invalid page range.");
    return value;
  }
  return {
    offset: integer(args.offset ?? 0, 0, 100_000_000),
    limit: integer(args.limit ?? initial, 1, max),
  };
}

export function link(item: Zotero.Item) {
  return "zotero://select/library/items/" + key(item.key);
}

// Never return data for a different library, a deleted item, or a
// plugin-owned data container. Callers verify each child and its parent.
export function visible(
  ctx: ResearchContext,
  item: Zotero.Item | false | undefined,
): item is Zotero.Item {
  return (
    !!item &&
    item.libraryID === ctx.libraryID &&
    !item.deleted &&
    !item.isFeedItem &&
    ctx.allowed(item) &&
    !isPluginDataContainer(item)
  );
}

export async function load(items: Zotero.Item[], ...fields: string[]) {
  if (items.length) await Zotero.Items.loadDataTypes(items, fields);
}

export async function lookup(ctx: ResearchContext, itemKey: unknown) {
  const item = await Zotero.Items.getByLibraryAndKeyAsync(
    ctx.libraryID,
    key(itemKey),
  );
  if (!item || item.libraryID !== ctx.libraryID)
    throw new ResearchError(unavailable);
  await load([item], "itemData", "collections");
  if (!visible(ctx, item)) throw new ResearchError(unavailable);
  return item;
}

export async function paper(ctx: ResearchContext, itemKey: unknown) {
  const item = await lookup(ctx, itemKey);
  if (item.parentID || !item.isRegularItem())
    throw new ResearchError(unavailable);
  return item;
}

export async function itemsById(ctx: ResearchContext, ids: number[]) {
  if (!ids.length) return [];
  const items = (await Zotero.Items.getAsync(ids)).filter(
    (item) => item && item.libraryID === ctx.libraryID,
  );
  await load(items, "itemData", "collections");
  const map = new Map(
    items.filter((item) => visible(ctx, item)).map((item) => [item.id, item]),
  );
  return ids.flatMap((id) => map.get(id) || []);
}

export function summary(item: Zotero.Item) {
  return {
    itemKey: item.key,
    itemType: item.itemType,
    title: item.getField("title", false, true).slice(0, 1500),
    firstCreator: (item.firstCreator || "").slice(0, 400),
    date: item.getField("date", false, true),
    dateAdded: item.dateAdded,
    doi: doiValue(item.getField("DOI")),
    zoteroUrl: link(item),
  };
}

export async function details(item: Zotero.Item) {
  await load([item], "creators");
  return {
    ...summary(item),
    creators: item.getCreatorsJSON().slice(0, 100),
    publicationTitle:
      item.itemType === "preprint"
        ? item.getField("repository")
        : item.getField("publicationTitle", false, true),
    abstract: item.getField("abstractNote").slice(0, 16000),
    url: safeRadarURL(item.getField("url"), item.getField("DOI")),
  };
}

export async function rows(sql: string, params: (string | number)[]) {
  const result = await Zotero.DB.queryAsync(sql, params);
  if (!Array.isArray(result))
    throw new ResearchError("Unable to check the library.");
  return result;
}

export async function search(
  ctx: ResearchContext,
  field: string,
  query: string,
) {
  const s = new Zotero.Search({ libraryID: ctx.libraryID });
  if (field === "note") s.addCondition("itemType", "is", "note");
  else s.addCondition("noChildren", "true");
  s.addCondition(field, field === "title" ? "is" : "contains", query);
  return s.search();
}

// Resolve only small batches. The cursor counts visible matches so excluded
// collections do not leak through totals or cause gaps in a user's page.
export async function visiblePage<T>(
  ctx: ResearchContext,
  args: Args,
  ids: number[] | undefined,
  project: (item: Zotero.Item) => Promise<T | undefined>,
) {
  const { offset, limit } = page(args);
  const items: T[] = [];
  let skipped = 0;
  const batch = 64;
  for (let i = 0; ; i += batch) {
    ctx.check();
    const slice = ids
      ? ids.slice(i, i + batch)
      : (
          await rows(
            `SELECT i.itemID FROM items i JOIN itemTypes t ON t.itemTypeID=i.itemTypeID
       LEFT JOIN deletedItems d ON d.itemID=i.itemID
       WHERE i.libraryID=? AND d.itemID IS NULL AND t.typeName NOT IN ('note','attachment','annotation')
       ORDER BY i.dateAdded DESC, i.itemID DESC LIMIT ? OFFSET ?`,
            [ctx.libraryID, batch, i],
          )
        ).map((row) => Number(row.itemID));
    for (const item of await itemsById(ctx, slice)) {
      const result = await project(item);
      if (result === undefined || skipped++ < offset) continue;
      if (items.length === limit) return { items, nextOffset: offset + limit };
      items.push(result);
    }
    if (slice.length < batch) return { items, nextOffset: null };
  }
}

export async function duplicates(args: Args, ctx: ResearchContext) {
  const title = text(args.title, 1500);
  const doi = doiValue(text(args.doi, 550));
  if (args.doi !== undefined && !doi) throw new ResearchError("Invalid DOI.");
  if (!doi && !title) throw new ResearchError("Supply a DOI or a paper title.");
  const exact = doi ? await search(ctx, "DOI", doi) : [];
  const sameTitle = title ? await search(ctx, "title", title) : [];
  const titles = new Set(sameTitle);
  const found = await visiblePage(
    ctx,
    { limit: 25 },
    [...new Set([...exact, ...sameTitle])],
    async (item) => {
      if (!item.isRegularItem() || item.parentID) return;
      const entry = summary(item);
      if (doi && entry.doi === doi) return { ...entry, matchedBy: "doi" };
      if (titles.has(item.id)) return { ...entry, matchedBy: "title" };
    },
  );
  return {
    data: found,
    itemKeys: found.items.map((item) => item.itemKey),
    resultCount: found.items.length,
  };
}
