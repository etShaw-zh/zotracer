import type { Connection } from "./types";
import { timestampText } from "./model";

export interface DashboardRange {
  /** Inclusive epoch-ms lower bound. */
  from?: number;
  /** Inclusive epoch-ms upper bound. */
  to?: number;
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
  /** Ascending by date; days without activity are omitted. */
  daily: DashboardBucket[];
}

/**
 * Category expression mirroring `category()` in dashboard-model.js. The
 * projection in ActivityRepository derives `activityType` from source type and
 * event, while legacy rows keep it in `event_type`/details; both are covered.
 */
const CATEGORY_SQL = `(CASE
  WHEN COALESCE(json_extract(a.details_json,'$.itemType'),s.item_type)='annotation'
    OR instr(lower(COALESCE(a.event_type,'')),'annotation')>0 THEN 'annotations'
  WHEN COALESCE(json_extract(a.details_json,'$.itemType'),s.item_type)='note'
    OR instr(lower(COALESCE(a.event_type,'')),'note')>0 THEN 'notes'
  WHEN a.source_type='chartero'
    OR (a.source_type='tab' AND a.source_event IN ('select','open','close'))
    OR (a.source_type='file' AND a.source_event IN ('open','close','pageChange'))
    THEN 'reading'
  ELSE 'library'
END)`;

function count(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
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

/**
 * First-screen aggregate: totals and per-day buckets without transferring the
 * matching activity rows. Callers that need the non-period filters (tags,
 * colours, free text) still filter the bounded row page themselves.
 */
export async function readDashboardSummary(
  db: Connection,
  range: DashboardRange = {},
): Promise<DashboardSummary> {
  const { where, params } = rangeWhere(range);
  const totals =
    (
      await db.queryAsync(
        `SELECT count(*) total,
          min(a.timestamp) first,
          max(a.timestamp) last,
          count(DISTINCT a.article_id) articles,
          count(DISTINCT date(a.timestamp)) activeDays,
          sum(CASE WHEN ${CATEGORY_SQL}='annotations' THEN 1 ELSE 0 END) annotations,
          sum(CASE WHEN ${CATEGORY_SQL}='notes' THEN 1 ELSE 0 END) notes,
          sum(CASE WHEN ${CATEGORY_SQL}='reading' THEN 1 ELSE 0 END) reading,
          sum(CASE WHEN ${CATEGORY_SQL}='library' THEN 1 ELSE 0 END) library
        FROM activities a LEFT JOIN items s ON s.id=a.subject_item_id ${where}`,
        params,
      )
    )[0] || {};
  const daily = await db.queryAsync(
    `SELECT date(a.timestamp) date,
      count(*) total,
      count(DISTINCT a.article_id) articles,
      sum(CASE WHEN ${CATEGORY_SQL}='annotations' THEN 1 ELSE 0 END) annotations,
      sum(CASE WHEN ${CATEGORY_SQL}='notes' THEN 1 ELSE 0 END) notes,
      sum(CASE WHEN ${CATEGORY_SQL}='reading' THEN 1 ELSE 0 END) reading,
      sum(CASE WHEN ${CATEGORY_SQL}='library' THEN 1 ELSE 0 END) library
    FROM activities a LEFT JOIN items s ON s.id=a.subject_item_id ${where}
    GROUP BY date(a.timestamp) ORDER BY date(a.timestamp)`,
    params,
  );
  return {
    total: count(totals.total),
    first: totals.first ? String(totals.first) : null,
    last: totals.last ? String(totals.last) : null,
    articles: count(totals.articles),
    activeDays: count(totals.activeDays),
    reading: count(totals.reading),
    annotations: count(totals.annotations),
    notes: count(totals.notes),
    library: count(totals.library),
    daily: daily.map((row: any) => ({
      date: String(row.date),
      total: count(row.total),
      articles: count(row.articles),
      reading: count(row.reading),
      annotations: count(row.annotations),
      notes: count(row.notes),
      library: count(row.library),
    })),
  };
}
