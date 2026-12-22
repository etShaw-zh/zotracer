import { isPluginDataContainer } from "./pluginData";
import { doiValue } from "./radarEngine";
import type { createJournalSources } from "./journalSources";
import type { RadarCursors, RadarPaper, RadarScan } from "./radarTypes";
import type { SubscriptionSources } from "./subscriptions";

type Source = SubscriptionSources["sources"][number];
type Cancelled = () => boolean;
const PAGE = 400;
const HOUR = 3600000;

function check(cancelled: Cancelled) {
  if (cancelled()) throw new Error("Radar scan cancelled");
}

async function rows(
  cancelled: Cancelled,
  sql: string,
  params: (number | string)[],
) {
  check(cancelled);
  const result = await Zotero.DB.queryAsync(sql, params);
  check(cancelled);
  if (!Array.isArray(result)) throw new Error("Zotero metadata unavailable");
  return result;
}

/** Only offer a web link. A feed URL, local file or Zotero URI is never a fallback. */
export function safeRadarURL(url: string, doi: string): string {
  const value = String(url || "").trim();
  if (
    value.length <= 4096 &&
    /^https?:\/\/[^/\\\s]/i.test(value) &&
    !/[\\\r\n\t]/.test(value)
  ) {
    try {
      const parsed = new URL(value);
      if (!parsed.username && !parsed.password) return parsed.href;
    } catch {
      // A DOI may still identify the publication.
    }
  }
  const id = doiValue(doi);
  return id
    ? "https://doi.org/" + id.split("/").map(encodeURIComponent).join("/")
    : "";
}

// Extract plain text without creating a DOM or loading resources linked from RSS.
function clean(value: unknown, limit: number): string {
  const entities: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  return String(value ?? "")
    .slice(0, limit * 5)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi,
      (_, code: string) => {
        if (code[0] !== "#") return entities[code.toLowerCase()];
        const n = Number(code.slice(1).replace(/^x/i, "0x"));
        return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff)
          ? String.fromCodePoint(n)
          : " ";
      },
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function abstract(value: unknown) {
  const text = clean(value, 4000);
  if (
    text.length < 40 ||
    !/\p{L}/u.test(text) ||
    (text.length < 160 &&
      /^(?:vol(?:ume)?\.?\s*\d+[, ]+issue\b|pages?\s+\d+|doi:)/i.test(text))
  )
    return "";
  return text;
}

function sqlDate(ms: number) {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

// Zotero stores dates as an optional sortable prefix plus the original text.
function published(value: string) {
  const prefix = /^(\d{4}-\d{2}-\d{2})(?: |$)/.exec(value);
  if (!prefix) return value;
  if (prefix[1].startsWith("0000-")) return value.slice(10).trim();
  return prefix[1].replace(/(-00){1,2}$/, "");
}

async function metadata(
  page: Map<number, RadarPaper>,
  feed: boolean,
  cancelled: Cancelled,
) {
  const ids = Array.from(page.keys());
  const list = ids.map(() => "?").join(",");
  // Personal abstracts, links and private content are not part of the profile.
  const fields = await rows(
    cancelled,
    `SELECT d.itemID,f.fieldName,v.value
     FROM itemData d JOIN fields f ON d.fieldID=f.fieldID
     JOIN itemDataValues v ON d.valueID=v.valueID
     WHERE d.itemID IN (${list})
       AND f.fieldName IN ('title','publicationTitle','proceedingsTitle','bookTitle','date','DOI'${feed ? ",'abstractNote','url','ISSN'" : ""})`,
    ids,
  );
  for (const field of fields) {
    const paper = page.get(field.itemID)!;
    switch (field.fieldName) {
      case "title":
        paper.title = clean(field.value, 1000);
        break;
      case "abstractNote":
        paper.abstract = abstract(field.value);
        break;
      case "ISSN":
        paper.issn = clean(field.value, 32);
        break;
      case "date":
        paper.date = published(clean(field.value, 80));
        break;
      case "DOI":
        paper.doi = doiValue(field.value);
        break;
      case "url":
        paper.url = String(field.value || "");
        break;
      case "publicationTitle":
        paper.journal = clean(field.value, 300);
        break;
      default:
        paper.journal ||= clean(field.value, 300);
    }
  }
  const creators = await rows(
    cancelled,
    `SELECT ic.itemID,c.firstName,c.lastName
     FROM itemCreators ic JOIN creators c ON ic.creatorID=c.creatorID
     JOIN creatorTypes t ON ic.creatorTypeID=t.creatorTypeID
     WHERE ic.itemID IN (${list}) AND t.creatorType='author' AND ic.orderIndex < 8
     ORDER BY ic.itemID,ic.orderIndex`,
    ids,
  );
  for (const creator of creators) {
    const author = clean([creator.firstName, creator.lastName].join(" "), 200);
    if (author) page.get(creator.itemID)!.authors.push(author);
  }
  if (feed) return;
  const labels = await rows(
    cancelled,
    `SELECT it.itemID,t.name AS label,'tags' AS kind
     FROM itemTags it JOIN tags t ON it.tagID=t.tagID
     WHERE it.itemID IN (${list})
     UNION ALL
     SELECT ci.itemID,c.collectionName AS label,'collections' AS kind
     FROM collectionItems ci JOIN collections c ON c.collectionID=ci.collectionID
     LEFT JOIN deletedCollections dc ON dc.collectionID=c.collectionID
     WHERE ci.itemID IN (${list}) AND c.libraryID=? AND dc.collectionID IS NULL`,
    [...ids, ...ids, Zotero.Libraries.userLibraryID],
  );
  for (const row of labels) {
    const paper = page.get(row.itemID)!;
    const tags = row.kind === "tags";
    const names = tags ? paper.tags : paper.collections;
    const name = clean(row.label, 120);
    if (name && names.length < (tags ? 20 : 10)) names.push(name);
  }
}

async function readPapers(
  libraryId: number,
  cancelled: Cancelled,
  feed?: {
    name: string;
    start: number;
    end: number;
    guids?: Map<number, string>;
  },
) {
  const papers: RadarPaper[] = [];
  let after = "";
  for (;;) {
    // Native items has a unique (libraryID,key) index. A keyset also covers
    // multiple pages of papers added in one second, without OFFSET scans.
    const batch = await rows(
      cancelled,
      `SELECT i.itemID,i.key,i.dateAdded,t.typeName${feed ? ",fi.guid" : ""}
       FROM items i JOIN itemTypes t ON i.itemTypeID=t.itemTypeID
       ${feed ? "JOIN feedItems fi ON fi.itemID=i.itemID" : ""}
       LEFT JOIN deletedItems d ON d.itemID=i.itemID
       WHERE i.libraryID=? AND i.key>? AND d.itemID IS NULL
         AND t.typeName NOT IN ('attachment','note','annotation')
         ${feed ? "AND i.dateAdded>=? AND i.dateAdded<=?" : ""}
       ORDER BY i.key LIMIT ?`,
      [
        libraryId,
        after,
        ...(feed ? [sqlDate(feed.start), sqlDate(feed.end)] : []),
        PAGE,
      ],
    );
    if (!batch.length) break;
    const page = new Map<number, RadarPaper>();
    for (const row of batch) {
      if (!feed && row.typeName === "computerProgram") {
        const item = await Zotero.Items.getAsync(row.itemID);
        if (!item || isPluginDataContainer(item)) continue;
      }
      if (feed?.guids && typeof row.guid === "string")
        feed.guids.set(row.itemID, row.guid);
      page.set(row.itemID, {
        libraryId,
        key: row.key,
        itemId: row.itemID,
        title: "",
        authors: [],
        journal: "",
        doi: "",
        url: feed ? String(row.guid || "") : "",
        date: "",
        addedAt: Date.parse(String(row.dateAdded).replace(" ", "T") + "Z") || 0,
        abstract: "",
        tags: [],
        collections: [],
        sources: feed ? [feed.name] : [],
      });
    }
    if (page.size) await metadata(page, !!feed, cancelled);
    for (const paper of page.values()) {
      if (feed) {
        if (!paper.title) continue;
        if (!paper.doi && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(paper.url))
          paper.doi = doiValue(paper.url);
        paper.url = safeRadarURL(paper.url, paper.doi);
      }
      if (paper.title || paper.doi) papers.push(paper);
    }
    if (batch.length < PAGE) break;
    after = batch[batch.length - 1].key;
  }
  return papers;
}

/** Native results define membership and cursors. Optional enrichment is read-only. */
export async function scanRadarSources(
  sources: Source[],
  cursors: RadarCursors,
  now: number,
  cancelled: Cancelled,
  windowOpenedAt = now,
  journals?: Pick<ReturnType<typeof createJournalSources>, "supplement">,
  cachedOnly = false,
): Promise<RadarScan> {
  const guids = journals ? new Map<number, string>() : undefined;
  const result: RadarScan = {
    candidates: [],
    library: [],
    cursors: {},
    failed: [],
    scanned: 0,
  };
  const userID = Zotero.Libraries.userLibraryID;
  if (!Number.isSafeInteger(userID) || userID <= 0)
    throw new Error("Personal library unavailable");
  result.library = await readPapers(userID, cancelled);
  for (const { libraryId, name } of sources) {
    check(cancelled);
    try {
      const [feed] = await rows(
        cancelled,
        "SELECT lastCheckError FROM feeds WHERE libraryID=?",
        [libraryId],
      );
      if (!feed || feed.lastCheckError) throw new Error("Feed unavailable");
      const cutoff = cursors[libraryId];
      // A short overlap covers in-flight syncs. Deduplication happens against
      // the personal library and past recommendations after the whole scan.
      const start =
        Number.isSafeInteger(cutoff) && cutoff > 0
          ? Math.min(now, cutoff) - 2 * HOUR
          : Math.min(now, windowOpenedAt) - 7 * 24 * HOUR;
      const papers = await readPapers(libraryId, cancelled, {
        name: clean(name, 200),
        guids,
        start,
        end: now,
      });
      for (const paper of papers) result.candidates.push(paper);
      result.cursors[libraryId] = now;
      result.scanned++;
    } catch {
      check(cancelled);
      result.failed.push(libraryId);
    }
  }
  check(cancelled);
  if (journals && guids && result.candidates.length) {
    try {
      result.candidates = await journals.supplement(
        sources,
        result.candidates,
        guids,
        cancelled,
        cachedOnly,
      );
    } catch {
      // A failed supplement is independent of native feed availability.
    }
    check(cancelled);
  }
  return result;
}
