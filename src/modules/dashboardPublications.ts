export interface PublicationCreator {
  firstName: string;
  lastName: string;
  fieldMode: number;
  creatorType: string;
}

export interface DashboardPublication {
  id: number;
  key: string;
  libraryId: number;
  itemType: string;
  title: string;
  date: string;
  dateAdded: string;
  timestamp: string | null;
  dateSource: "publication" | "dateAdded" | null;
  creators: PublicationCreator[];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function parseZoteroDateString(raw: string): string | null {
  const value = String(raw || "").trim();
  if (!value) return null;
  // A bare year is a calendar value. Date.parse treats it as UTC midnight.
  if (/^\d{4}$/.test(value)) return `${value}-01-01 00:00:00`;
  const isoTime = value.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/,
  );
  if (isoTime) {
    const year = Number(isoTime[1]);
    const month = clamp(Number(isoTime[2]) || 1, 1, 12);
    const day = clamp(Number(isoTime[3]) || 1, 1, 31);
    return `${year}-${pad2(month)}-${pad2(day)} ${isoTime[4]}:${isoTime[5]}:${isoTime[6]}`;
  }

  const normalized = value.replace(/\//g, "-");
  const ymd = normalized.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = clamp(Number(ymd[2]) || 1, 1, 12);
    const day = clamp(Number(ymd[3]) || 1, 1, 31);
    return `${year}-${pad2(month)}-${pad2(day)} 00:00:00`;
  }

  const ym = normalized.match(/(\d{4})-(\d{1,2})/);
  if (ym) {
    const year = Number(ym[1]);
    const month = clamp(Number(ym[2]) || 1, 1, 12);
    return `${year}-${pad2(month)}-01 00:00:00`;
  }

  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime()) && /\b\d{4}\b/.test(value)) {
    return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())} 00:00:00`;
  }

  const y = normalized.match(/\b(\d{4})\b/) || normalized.match(/(\d{4})/);
  if (y) {
    return `${y[1]}-01-01 00:00:00`;
  }

  return null;
}

function publicationDate(
  rawDate: string,
  dateAdded: string,
): Pick<DashboardPublication, "timestamp" | "dateSource"> {
  const published = parseZoteroDateString(rawDate);
  if (published) return { timestamp: published, dateSource: "publication" };
  // Keep undated works in all-time badges, but don't infer a publication year
  // from the date a work was imported into the library.
  const added = parseZoteroDateString(dateAdded);
  return { timestamp: added, dateSource: added ? "dateAdded" : null };
}

export function normalizePublicationTimestamp(
  rawDate: string,
  dateAdded: string,
): string | null {
  return publicationDate(rawDate, dateAdded).timestamp;
}

/** Read current Zotero "My Publications" items without persisting separate snapshots. */
export async function readDashboardPublications(): Promise<
  DashboardPublication[]
> {
  const userLibraryID = Zotero?.Libraries?.userLibraryID;
  const queryAsync = Zotero?.DB?.queryAsync;
  if (!Number.isInteger(userLibraryID) || typeof queryAsync !== "function") {
    return [];
  }

  // Start immediately with "SELECT " so Zotero.DB.queryAsync's /^[^a-z]*[^ ]+/i
  // command classifier recognizes the statement as "select".
  const sql = `SELECT i.itemID AS id,
      i.key AS key,
      i.libraryID AS libraryId,
      it.typeName AS itemType,
      i.dateAdded AS dateAdded,
      v_title.value AS title,
      v_date.value AS date
    FROM publicationsItems pi
    JOIN items i ON i.itemID = pi.itemID
    JOIN itemTypes it ON it.itemTypeID = i.itemTypeID
    LEFT JOIN deletedItems di ON di.itemID = i.itemID
    LEFT JOIN fields f_title ON f_title.fieldName = 'title'
    LEFT JOIN itemData d_title
      ON d_title.itemID = i.itemID AND d_title.fieldID = f_title.fieldID
    LEFT JOIN itemDataValues v_title ON v_title.valueID = d_title.valueID
    LEFT JOIN fields f_date ON f_date.fieldName = 'date'
    LEFT JOIN itemData d_date
      ON d_date.itemID = i.itemID AND d_date.fieldID = f_date.fieldID
    LEFT JOIN itemDataValues v_date ON v_date.valueID = d_date.valueID
    WHERE i.libraryID = ?
      AND di.itemID IS NULL
      AND it.typeName NOT IN ('attachment', 'note', 'annotation')
    ORDER BY i.dateAdded ASC, i.itemID ASC
  `;

  try {
    const rows = (await queryAsync.call(Zotero.DB, sql, [userLibraryID])) || [];
    if (!Array.isArray(rows)) return [];

    const seen = new Set<string>();
    const publications: DashboardPublication[] = [];

    for (const row of rows) {
      const id = Number(row?.id);
      const key = String(row?.key || "");
      const dedupeKey = Number.isInteger(id) && id > 0 ? `id:${id}` : key;
      if (!dedupeKey || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const date = String(row?.date || "");
      const dateAdded = String(row?.dateAdded || "");
      publications.push({
        id,
        key,
        libraryId: Number(row?.libraryId) || userLibraryID,
        itemType: String(row?.itemType || ""),
        title: String(row?.title || ""),
        date,
        dateAdded,
        ...publicationDate(date, dateAdded),
        creators: [],
      });
    }

    const creatorsByItemId = new Map<number, PublicationCreator[]>();
    const creatorSql = `SELECT ic.itemID AS itemId,
        c.firstName AS firstName,
        c.lastName AS lastName,
        c.fieldMode AS fieldMode,
        ct.creatorType AS creatorType
      FROM publicationsItems pi
      JOIN items i ON i.itemID = pi.itemID
      JOIN itemTypes it ON it.itemTypeID = i.itemTypeID
      LEFT JOIN deletedItems di ON di.itemID = i.itemID
      JOIN itemCreators ic ON ic.itemID = i.itemID
      JOIN creators c ON c.creatorID = ic.creatorID
      JOIN creatorTypes ct ON ct.creatorTypeID = ic.creatorTypeID
      WHERE i.libraryID = ?
        AND di.itemID IS NULL
        AND it.typeName NOT IN ('attachment', 'note', 'annotation')
      ORDER BY ic.itemID ASC, ic.orderIndex ASC
    `;
    try {
      const creatorRows =
        (await queryAsync.call(Zotero.DB, creatorSql, [userLibraryID])) || [];
      if (Array.isArray(creatorRows)) {
        for (const cRow of creatorRows) {
          const itemId = Number(cRow?.itemId);
          if (!Number.isInteger(itemId) || itemId <= 0) continue;
          let list = creatorsByItemId.get(itemId);
          if (!list) {
            list = [];
            creatorsByItemId.set(itemId, list);
          }
          list.push({
            firstName: String(cRow?.firstName || ""),
            lastName: String(cRow?.lastName || ""),
            fieldMode: Number(cRow?.fieldMode) || 0,
            creatorType: String(cRow?.creatorType || "author"),
          });
        }
      }
    } catch (error) {
      ztoolkit.log("[ZoTracer] Publication creators unavailable", error);
    }

    for (const pub of publications) {
      if (pub.id > 0 && creatorsByItemId.has(pub.id)) {
        pub.creators = creatorsByItemId.get(pub.id) || [];
      }
    }

    publications.sort((a, b) => {
      const ta = a.timestamp || a.dateAdded || "";
      const tb = b.timestamp || b.dateAdded || "";
      if (ta !== tb) return ta.localeCompare(tb);
      if (a.dateAdded !== b.dateAdded) {
        return a.dateAdded.localeCompare(b.dateAdded);
      }
      return (a.id || 0) - (b.id || 0);
    });

    return publications;
  } catch (error) {
    ztoolkit.log("[ZoTracer] Publications metadata unavailable", error);
    return [];
  }
}
