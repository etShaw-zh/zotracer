import { collectionClause } from "../collectionScope";
import {
  effectiveOrderedReadingRows,
  SESSION_FIELDS_SQL,
  unpackSessions,
  type ReadingSessionRow,
  READING_SESSION_GAP_MS,
} from "../readingSessions";
// @ts-ignore - shared dashboard ESM
import { category, positiveActivity } from "../../dashboard/model.mjs";
import type { Connection } from "./types";
import { activityTypeFor, timestampText } from "./model";

export interface DashboardRange {
  /** Inclusive epoch-ms lower bound. */
  from?: number;
  /** Inclusive epoch-ms upper bound. */
  to?: number;
  libraryId?: number;
  excludedItems?: string;
}

export interface DashboardBucket {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  total: number;
  articles: number;
  reading: number;
  annotations: number;
  notes: number;
  library: number;
  attachments: number;
}

export interface DashboardSummary {
  total: number;
  /** Stored local timestamp text of the earliest and latest visible row. */
  first: string | null;
  last: string | null;
  articles: number;
  activeDays: number;
  reading: number;
  annotations: number;
  notes: number;
  library: number;
  attachments: number;
  /** Ascending by date; days without activity are omitted. */
  daily: DashboardBucket[];
}

function rangeWhere(range: DashboardRange) {
  const conditions = ["a.visible=1"];
  const params: any[] = [];
  for (const [bound, operator] of [
    [range.from, ">="],
    [range.to, "<="],
  ] as const) {
    if (bound === undefined) continue;
    if (!Number.isFinite(bound))
      throw new Error("Invalid dashboard activity range");
    conditions.push(`a.timestamp${operator}?`);
    params.push(timestampText(bound));
  }
  return { where: "WHERE " + conditions.join(" AND "), params };
}

/** Include enough prior events to distinguish a continuing session from a new one. */
export async function readMetricRows(
  db: Connection,
  range: DashboardRange = {},
  excludedLibraryIDs: number[] = [],
) {
  const { where, params } = rangeWhere({
    ...range,
    from:
      range.from === undefined
        ? undefined
        : range.from - READING_SESSION_GAP_MS,
  });
  const start = range.from === undefined ? "" : timestampText(range.from);
  const library = "COALESCE(p.library_id,s.library_id)";
  let filter = collectionClause(range.excludedItems, params);
  if (range.libraryId !== undefined) {
    filter += " AND " + library + "=?";
    params.push(range.libraryId);
  }
  if (excludedLibraryIDs.length) {
    filter +=
      " AND (" +
      library +
      " IS NULL OR " +
      library +
      " NOT IN (" +
      excludedLibraryIDs.map(() => "?").join(",") +
      "))";
    params.push(...excludedLibraryIDs);
  }
  const rows = await db.queryAsync(
    `SELECT json_object(${SESSION_FIELDS_SQL},'libraryId',${library},
 'item_type',s.item_type,'details',json(a.details_json)) AS packed
 FROM activities a LEFT JOIN items s ON s.id=a.subject_item_id LEFT JOIN items p ON p.id=a.article_id
 ${where}${filter} ORDER BY a.timestamp,a.id`,
    params,
  );
  type MetricEvent = ReadingSessionRow & {
    sourceType: string;
    sourceEvent: string;
    item_type: string;
    details: Record<string, any>;
  };
  return effectiveOrderedReadingRows(unpackSessions<MetricEvent>(rows))
    .filter((r) => r.timestamp >= start)
    .map((r) => {
      const d = r.details;
      const kind = d.itemType || r.item_type;
      return {
        id: r.id,
        timestamp: r.timestamp,
        articleId: r.articleId,
        libraryId: r.libraryId,
        attribution: d.attribution,
        itemType: kind,
        activityType: activityTypeFor(r.sourceType, r.sourceEvent, kind, d),
      };
    });
}

/** Personal report snapshots distinguish all visible events from research engagement. */
export async function readPersonalReportSummary(
  db: Connection,
  range: DashboardRange & { libraryId: number },
) {
  const rows = await readMetricRows(db, range);
  let total = 0;
  const days = new Set<string>();
  const articles = new Set<number>();
  for (const row of rows) {
    if (row.attribution === "shared-unattributed") continue;
    total++;
    if (!positiveActivity(row)) continue;
    days.add(row.timestamp.slice(0, 10));
    if (row.articleId != null) articles.add(row.articleId);
  }
  return { total, activeDays: days.size, articles: articles.size };
}

export async function readDashboardSummary(
  db: Connection,
  range: DashboardRange = {},
  excludedLibraryIDs: number[] = [],
): Promise<DashboardSummary> {
  const now = Date.now();
  const to =
    range.to === undefined || (Number.isFinite(range.to) && range.to > now)
      ? now
      : range.to;
  const rows = await readMetricRows(db, { ...range, to }, excludedLibraryIDs);
  const empty = () => ({
    reading: 0,
    annotations: 0,
    notes: 0,
    library: 0,
    attachments: 0,
  });
  const counts = empty();
  const daily: DashboardBucket[] = [];
  const articles = new Set<number>(),
    dayArticles = new Set<number>();
  let bucket: DashboardBucket | undefined;
  for (const row of rows) {
    const date = row.timestamp.slice(0, 10);
    if (!bucket || bucket.date !== date) {
      bucket = { date, total: 0, articles: 0, ...empty() };
      daily.push(bucket);
      dayArticles.clear();
    }
    if (row.articleId != null) {
      articles.add(row.articleId);
      dayArticles.add(row.articleId);
    }
    bucket.articles = dayArticles.size;
    const key = category(row) as keyof typeof counts;
    bucket.total++;
    bucket[key]++;
    counts[key]++;
  }
  return {
    ...counts,
    total: rows.length,
    first: rows[0]?.timestamp ?? null,
    last: rows[rows.length - 1]?.timestamp ?? null,
    articles: articles.size,
    activeDays: daily.length,
    daily,
  };
}

/** Telemetry describes stored rows, including individual page changes. */
export async function readTelemetrySummary(db: Connection) {
  const [row] = await db.queryAsync(
    "SELECT COUNT(*) AS total,MIN(timestamp) AS first,COUNT(DISTINCT article_id) AS articles,COUNT(DISTINCT substr(timestamp,1,10)) AS activeDays FROM activities WHERE visible=1",
  );
  return {
    total: row.total,
    first: row.first,
    articles: row.articles,
    activeDays: row.activeDays,
  };
}
