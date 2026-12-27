import {
  ResearchError,
  type ResearchContext,
  type ResearchResult,
} from "./researchTool";
import { doiValue } from "./radarIdentity";
import { safeRadarURL } from "./radarSources";
import {
  duplicates,
  itemsById,
  key,
  link,
  load,
  paper,
  rows,
  text,
  visible,
} from "./researchLibraryData";

type Args = Record<string, unknown>;

// Serialize the duplicate check and insert across all connected clients.
// Each insert is transactional. Never retry a failed or ambiguous save.
let lastSave = Promise.resolve();
export function serializeSave(fn: () => Promise<ResearchResult>) {
  const pending = lastSave.then(fn);
  lastSave = pending.then(
    () => {},
    () => {},
  );
  return pending;
}

function plain(value: string) {
  if (/<\/?[a-z!][^>]*>/i.test(value) || value.includes("\0"))
    throw new ResearchError("Supply plain bibliographic text without markup.");
  return value;
}

async function insert(
  ctx: ResearchContext,
  item: Zotero.Item,
  sources: Zotero.Item[],
) {
  ctx.check();
  if (
    ctx.libraryID !== Zotero.Libraries.userLibraryID ||
    !sources.every((source) => visible(ctx, source))
  )
    throw new ResearchError("The library or item is no longer available.");
  await item.saveTx();
  if (!item.id || !item.key)
    throw new ResearchError(
      "Save unconfirmed. Check the library before retrying.",
    );
}

export async function savePaper(
  args: Args,
  ctx: ResearchContext,
): Promise<ResearchResult> {
  const title = plain(text(args.title, 1500, true));
  const itemType = args.itemType ?? "journalArticle";
  if (
    itemType !== "journalArticle" &&
    itemType !== "conferencePaper" &&
    itemType !== "preprint"
  )
    throw new ResearchError("Unsupported paper type.");
  const matches = await duplicates(args, ctx);
  if (matches.resultCount) {
    const existing = matches.data.items.find((m) => m.matchedBy === "doi");
    return {
      ...matches,
      data: {
        status: existing ? "existing" : "review",
        itemKey: existing?.itemKey,
        matches: matches.data.items,
        created: false,
      },
    };
  }
  const url = safeRadarURL(text(args.url, 4096), "");
  if (args.url !== undefined && !url)
    throw new ResearchError(
      "Expected a public HTTP or HTTPS link without credentials.",
    );
  const entry = new Zotero.Item(itemType);
  const venue =
    itemType === "conferencePaper"
      ? "proceedingsTitle"
      : itemType === "preprint"
        ? "repository"
        : "publicationTitle";
  entry.libraryID = ctx.libraryID;
  entry.setField("title", title);
  for (const [field, value] of Object.entries({
    DOI: doiValue(text(args.doi, 550)),
    [venue]: text(args.publicationTitle, 500),
    date: text(args.date, 80),
    abstractNote: text(args.abstract, 16000),
    url,
  }))
    if (value) entry.setField(field, plain(value));
  if (args.authors !== undefined) {
    if (!Array.isArray(args.authors) || args.authors.length > 100)
      throw new ResearchError("Invalid author list.");
    entry.setCreators(
      args.authors.map((value) => {
        const name = plain(text(value, 300, true));
        const parts = name.split(",").map((part) => part.trim());
        const author =
          parts.length === 2 && parts.every(Boolean)
            ? { lastName: parts[0], firstName: parts[1] }
            : { name };
        return { ...author, creatorType: "author" as const };
      }),
    );
  }
  await insert(ctx, entry, []);
  return {
    data: {
      status: "created",
      created: true,
      itemKey: entry.key,
      zoteroUrl: link(entry),
    },
    itemKeys: [entry.key],
    resultCount: 1,
  };
}

function escapeText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function saveNote(
  args: Args,
  ctx: ResearchContext,
  category?: string,
): Promise<ResearchResult> {
  const title = text(args.title, 200, true);
  const body = text(args.content, 32000, true);
  const parent =
    args.itemKey === undefined ? undefined : await paper(ctx, args.itemKey);
  const keys = args.sourceKeys ?? [];
  if (!Array.isArray(keys) || keys.length > 12)
    throw new ResearchError("Expected at most 12 source keys.");
  const sources: Zotero.Item[] = [];
  for (const itemKey of new Set(keys.map(key))) {
    if (itemKey !== parent?.key) sources.push(await paper(ctx, itemKey));
  }
  const links = sources.map((source) => {
    const label = escapeText(
      source.getField("title", false, true).slice(0, 1500) || source.key,
    );
    return '<p><a href="' + link(source) + '">' + label + "</a></p>";
  });
  // Treat all model input as text. Only verified library keys can create
  // active links. Never render user-controlled Markdown/HTML in Zotero.
  const html =
    "<h2>" +
    escapeText(title) +
    "</h2><p>" +
    escapeText(body).replace(/\r\n?|\n/g, "<br>") +
    "</p>" +
    links.join("");
  const item = new Zotero.Item("note");
  item.libraryID = ctx.libraryID;
  if (parent) item.parentID = parent.id;
  item.setNote(html);
  if (category) item.addTag(category);
  const ids = await rows(
    `SELECT i.itemID FROM itemNotes n JOIN items i USING(itemID)
     WHERE i.libraryID=? AND COALESCE(n.parentItemID,0)=? AND n.title=?
     AND i.itemID NOT IN (SELECT itemID FROM deletedItems)`,
    [ctx.libraryID, parent?.id || 0, item.getNoteTitle()],
  );
  for (const candidate of await itemsById(
    ctx,
    ids.map((row) => Number(row.itemID)),
  )) {
    if (!candidate.isNote() || (candidate.parentID || 0) !== (parent?.id || 0))
      continue;
    await load([candidate], "note");
    // A title collision is not permission to overwrite an existing note.
    if (candidate.getNote() !== item.getNote())
      throw new ResearchError(
        "A note with this title already exists. Review it or choose a distinct title.",
      );
    return {
      data: {
        status: "existing",
        created: false,
        noteKey: candidate.key,
        zoteroUrl: link(candidate),
      },
      itemKeys: parent ? [parent.key] : [],
      resultCount: 1,
    };
  }
  await insert(ctx, item, parent ? [parent, ...sources] : sources);
  return {
    data: {
      status: "created",
      created: true,
      noteKey: item.key,
      parentKey: parent?.key,
      sourceKeys: sources.map((source) => source.key),
      zoteroUrl: link(item),
    },
    itemKeys: parent ? [parent.key] : [],
    resultCount: 1,
  };
}
