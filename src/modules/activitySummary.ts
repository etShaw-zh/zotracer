import { timestampText } from "./db/model";
import type { McpRepository } from "./db/mcp";
import { collectionClause } from "./collectionScope";
/**
 * Compact activity totals for the title-bar status widget.
 *
 * The dashboard derives everything from the full activity rows. The widget
 * only needs a handful of numbers, so it aggregates per calendar day in SQL
 * and keeps the day arithmetic in one place. `timestamp` is written by
 * `timestampText()` as a local `YYYY-MM-DD HH:MM:SS` string, so the first ten
 * characters are the local calendar day the dashboard displays.
 */

/** Metrics the title-bar pill can show in either slot. */
import {
  effectiveOrderedReadingRows,
  SESSION_FIELDS_SQL,
  unpackSessions,
} from "./readingSessions";

export type MetricId = "today" | "week" | "month" | "streak" | "total" | "days";

export const METRIC_IDS: readonly MetricId[] = [
  "today",
  "week",
  "month",
  "streak",
  "total",
  "days",
];

export interface DayCount {
  day: string;
  count: number;
}

export interface ActivitySummary {
  /** Recorded activities for today. */
  today: number;
  /** Recorded activities across today and the six preceding days. */
  week: number;
  /** Recorded activities across today and the 29 preceding days. */
  month: number;
  /** The last seven days, oldest first, including days without activity. */
  days7: Array<{ day: string; count: number }>;
  /** Consecutive days with at least one activity, ending today or yesterday. */
  streak: number;
  /** Every recorded activity in the retained history. */
  total: number;
  /** Distinct calendar days with at least one recorded activity. */
  days: number;
  /** Most recent day with an activity, or null when nothing is recorded. */
  lastDay: string | null;
}

export interface Queryable {
  queryAsync(
    sql: string,
    params?: unknown[],
  ): Promise<Array<Record<string, unknown>>>;
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_STREAK_DAYS = 4000;

export function dayKey(value: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** Calendar-day arithmetic that stays correct across daylight-saving shifts. */
export function shiftDay(value: Date, days: number): Date {
  return new Date(
    value.getFullYear(),
    value.getMonth(),
    value.getDate() + days,
  );
}

function summarizeDays(days: DayCount[], now: Date): ActivitySummary {
  const todayKey = dayKey(now);
  const counts = new Map<string, number>();
  let total = 0;
  let lastDay: string | null = null;
  for (const entry of days) {
    if (!entry || typeof entry.day !== "string") continue;
    if (!DAY_PATTERN.test(entry.day)) continue;
    // A future-dated row (a clock that was wrong) is not activity that happened.
    if (entry.day > todayKey) continue;
    const count = Number(entry.count);
    if (!Number.isFinite(count) || count <= 0) continue;
    counts.set(entry.day, (counts.get(entry.day) ?? 0) + count);
    total += count;
    if (!lastDay || entry.day > lastDay) lastDay = entry.day;
  }

  let week = 0;
  for (let offset = 0; offset < 7; offset++) {
    week += counts.get(dayKey(shiftDay(now, -offset))) ?? 0;
  }

  let month = 0;
  for (let offset = 0; offset < 30; offset++) {
    month += counts.get(dayKey(shiftDay(now, -offset))) ?? 0;
  }

  const days7: Array<{ day: string; count: number }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const key = dayKey(shiftDay(now, -offset));
    days7.push({ day: key, count: counts.get(key) ?? 0 });
  }

  let cursor = now;
  if (!counts.has(todayKey)) cursor = shiftDay(now, -1);
  let streak = 0;
  while (streak < MAX_STREAK_DAYS && counts.has(dayKey(cursor))) {
    streak++;
    cursor = shiftDay(cursor, -1);
  }

  return {
    today: counts.get(todayKey) ?? 0,
    week,
    month,
    days7,
    streak,
    total,
    days: counts.size,
    lastDay,
  };
}

const READING_SQL = `(a.source_type='chartero' OR
  (a.source_type='tab' AND a.source_event IN ('select','close')) OR
  (a.source_type='file' AND a.source_event IN ('open','close','pageChange')))`;

function feedFilter(excludedLibraryIDs: number[]): {
  sql: string;
  params: number[];
} {
  const excluded = [
    ...new Set(
      excludedLibraryIDs.filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
  if (!excluded.length) return { sql: "", params: [] };
  return {
    sql: ` AND (
      COALESCE(p.library_id, s.library_id) IS NULL
      OR COALESCE(p.library_id, s.library_id) NOT IN (${excluded.map(() => "?").join(",")})
    )`,
    params: excluded,
  };
}

export async function readEffectiveActivitySummary(
  db: Queryable,
  now: Date = new Date(),
  excludedLibraryIDs: number[] = [],
): Promise<ActivitySummary> {
  return summarizeDays(
    (await readEffectiveDays(db, now, excludedLibraryIDs)).days,
    now,
  );
}

/** The dashboard counts a date shared by manual and tool activity only once. */
export function historyOfDays(days: Iterable<string>) {
  const unique = new Set(days);
  let first: string | null = null;
  for (const day of unique) if (first === null || day < first) first = day;
  return { first, activeDays: unique.size };
}

export class ActivitySummaryCache {
  private next = "";
  private asOf = "";
  private days?: DayCount[];
  private scope = "";
  private dirtyFrom?: string;
  // Calls are append-only and independent of human reading sessions. Polls
  // need only the indexed interval since the last summary, even after idle time.
  private calls?: { through: number; counts: Map<string, number> };
  invalidateCalls(at: number) {
    // A delayed write can fall inside an interval we already counted.
    if (this.calls && at <= this.calls.through) this.calls = undefined;
  }
  invalidate(from?: Date) {
    if (from && this.days && Number.isFinite(+from)) {
      const day = dayKey(from);
      if (!this.dirtyFrom || day < this.dirtyFrom) this.dirtyFrom = day;
      return;
    }
    this.dirtyFrom = undefined;
    this.days = undefined;
    this.calls = undefined;
  }
  async read(
    db: Queryable,
    now: Date,
    excluded: number[],
    excludedItems = "",
    mcp?: McpRepository,
  ) {
    const days = await this.workspaceDays(db, now, excluded, excludedItems);
    if (!mcp) return summarizeDays(days, now);

    const to = +now;
    if (!this.calls || this.calls.through > to)
      this.calls = { through: -1, counts: new Map() };
    const { counts, through } = this.calls;
    if (through < to) {
      const calls = await mcp.dayCounts({
        from: through + 1,
        to,
        excludedLibraryIDs: excluded,
        excludedItems,
      });
      for (const { day, count } of calls)
        counts.set(day, (counts.get(day) ?? 0) + count);
      this.calls.through = to;
    }
    // Keep the human cache intact for the dashboard's source-specific history.
    return summarizeDays(
      days.concat(Array.from(counts, ([day, count]) => ({ day, count }))),
      now,
    );
  }

  /** Use the widget cache for All. A scoped footer must not evict it. */
  async history(
    db: Queryable,
    now: Date,
    excluded: number[],
    excludedItems = "",
    included?: number[],
    additionalDays: string[] = [],
  ) {
    const days = included
      ? (
          await readEffectiveDays(
            db,
            now,
            excluded,
            undefined,
            excludedItems,
            included,
          )
        ).days
      : await this.workspaceDays(db, now, excluded, excludedItems);
    return historyOfDays(days.map(({ day }) => day).concat(additionalDays));
  }

  private async workspaceDays(
    db: Queryable,
    now: Date,
    excluded: number[],
    excludedItems: string,
  ) {
    const scope = [...excluded].sort().join(",") + ":" + excludedItems;
    const cutoff = timestampText(+now);
    if (scope !== this.scope || cutoff < this.asOf) this.invalidate();
    if (this.next && cutoff >= this.next)
      this.invalidate(new Date(this.next.replace(" ", "T")));
    if (!this.days || this.dirtyFrom) {
      const start = this.dirtyFrom;
      const { days, next } = await readEffectiveDays(
        db,
        now,
        excluded,
        start,
        excludedItems,
      );
      this.days =
        start && this.days
          ? this.days.filter((entry) => entry.day < start).concat(days)
          : days;
      if (!start || !this.next || this.next >= start) this.next = next;
      this.scope = scope;
      this.dirtyFrom = undefined;
    }
    this.asOf = cutoff;
    return this.days;
  }
}

async function readEffectiveDays(
  db: Queryable,
  now: Date,
  excludedLibraryIDs: number[],
  start?: string,
  excludedItems = "",
  included?: number[],
) {
  if (included?.length === 0) return { days: [], next: "" };
  const cutoff = timestampText(+now);
  // Include the prior day for sessions continuing across local midnight.
  const since = start ? " AND a.timestamp>=?" : "";
  const prior = start
    ? dayKey(shiftDay(new Date(start + "T12:00:00"), -1))
    : "";
  const filter = feedFilter(excludedLibraryIDs);
  if (included) {
    filter.sql +=
      " AND COALESCE(p.library_id,s.library_id) IN (" +
      included.map(() => "?").join(",") +
      ")";
    filter.params.push(...included);
  }
  const params: unknown[] = [...filter.params];
  const collections = collectionClause(excludedItems, params);
  const joins = !filter.sql
    ? ""
    : `LEFT JOIN items s ON s.id=a.subject_item_id
    LEFT JOIN items p ON p.id=a.article_id`;
  const nonReading = await db.queryAsync(
    `SELECT substr(a.timestamp, 1, 10) AS day,
        COUNT(CASE WHEN a.timestamp<=? THEN 1 END) AS count,
        MIN(CASE WHEN a.timestamp>? THEN a.timestamp END) AS pending
      FROM activities a ${joins}
      WHERE a.visible = 1 AND NOT ${READING_SQL}${filter.sql}${collections}${since}
      GROUP BY day ORDER BY day DESC`,
    [cutoff, cutoff, ...params, ...(start ? [start] : [])],
  );
  const reading = await db.queryAsync(
    `SELECT json_object(${SESSION_FIELDS_SQL}) AS packed
    FROM activities a ${joins}
    WHERE a.visible = 1 AND ${READING_SQL}${filter.sql}${collections}${since}
    ORDER BY a.timestamp ASC, a.id ASC`,
    [...params, ...(start ? [prior] : [])],
  );
  const byDay = new Map<string, number>();
  // Keep the first future timestamp so an idle cache becomes current
  // even without a database write or a date change.
  let next = "";
  for (const row of nonReading) {
    if (typeof row.pending === "string" && (!next || row.pending < next))
      next = row.pending;
    const day = String(row.day || "");
    if (DAY_PATTERN.test(day) && Number(row.count) > 0)
      byDay.set(day, Number(row.count));
  }
  for (const row of effectiveOrderedReadingRows(unpackSessions(reading))) {
    if (row.timestamp > cutoff) {
      if (!next || row.timestamp < next) next = row.timestamp;
      break;
    }
    const day = String(row.timestamp || "").slice(0, 10);
    if (DAY_PATTERN.test(day) && (!start || day >= start))
      byDay.set(day, (byDay.get(day) || 0) + 1);
  }
  return { days: [...byDay].map(([day, count]) => ({ day, count })), next };
}

export { summarizeDays };

/** Limit by effective days only after collapsing reading sessions. */
export async function readDayCounts(
  db: Queryable,
  limit = MAX_STREAK_DAYS,
  excludedLibraryIDs: number[] = [],
  now = new Date(),
): Promise<DayCount[]> {
  const { days } = await readEffectiveDays(db, now, excludedLibraryIDs);
  return days.sort((a, b) => b.day.localeCompare(a.day)).slice(0, limit);
}

export { readEffectiveActivitySummary as readActivitySummary };

/** Heat level 0-4 for a day bucket, scaled against the busiest day shown. */
export function heatLevel(count: number, max: number) {
  if (!(count > 0)) return 0;
  if (!(max > 0)) return 1;
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4)));
}

/** Compact counts, matching the dashboard's `compact()` helper. */
export function compactNumber(value: number, locale?: string) {
  const count = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  try {
    return new Intl.NumberFormat(locale || undefined, {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(count);
  } catch {
    return String(count);
  }
}

/** Grouped full precision, for tooltips where the exact value matters. */
export function exactNumber(value: number, locale?: string) {
  const count = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  try {
    return new Intl.NumberFormat(locale || undefined).format(count);
  } catch {
    return String(count);
  }
}

/** The raw count behind one metric, without computed member access. */
export function metricNumber(summary: ActivitySummary, metric: MetricId) {
  switch (metric) {
    case "today":
      return summary.today;
    case "week":
      return summary.week;
    case "month":
      return summary.month;
    case "streak":
      return summary.streak;
    case "total":
      return summary.total;
    case "days":
      return summary.days;
  }
}

/** The number a title-bar slot shows for the selected metric. */
export function formatMetric(
  summary: ActivitySummary,
  metric: MetricId,
  locale?: string,
) {
  return compactNumber(metricNumber(summary, metric), locale);
}

export function isMetric(value: unknown): value is MetricId {
  return typeof value === "string" && METRIC_IDS.includes(value as MetricId);
}

/** Trend bucket sizes offered by the popover. */
export type TrendMode = "day" | "week" | "month" | "year" | "total";

export interface TrendPoint {
  key: string;
  count: number;
}

function isoWeekStart(value: Date): Date {
  const day = (value.getDay() + 6) % 7; // Monday = 0
  return shiftDay(value, -day);
}

function bucketKey(day: string, mode: TrendMode): string {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(year, month - 1, date);
  switch (mode) {
    case "day":
      return day;
    case "week": {
      const start = isoWeekStart(value);
      return dayKey(start);
    }
    case "month":
      return `${year}-${String(month).padStart(2, "0")}`;
    case "year":
      return String(year);
    default:
      return "total";
  }
}

/** Windows shown per mode; the reference chart keeps roughly a screenful. */
const TREND_WINDOW: Record<Exclude<TrendMode, "total">, number> = {
  day: 14,
  week: 12,
  month: 12,
  year: 5,
};

/**
 * Bucket the day rows for the trend chart. Empty buckets are kept so the
 * line has a stable shape instead of collapsing a quiet stretch.
 */
export function buildTrend(
  days: DayCount[],
  mode: TrendMode,
  now: Date,
): TrendPoint[] {
  const counts = new Map<string, number>();
  let total = 0;
  for (const entry of days) {
    if (!entry || !DAY_PATTERN.test(entry.day || "")) continue;
    if (entry.day > dayKey(now)) continue;
    const count = Number(entry.count);
    if (!Number.isFinite(count) || count <= 0) continue;
    total += count;
    const key = bucketKey(entry.day, mode);
    counts.set(key, (counts.get(key) ?? 0) + count);
  }
  if (mode === "total") return [{ key: "total", count: total }];

  const window =
    mode === "day"
      ? TREND_WINDOW.day
      : mode === "week"
        ? TREND_WINDOW.week
        : mode === "month"
          ? TREND_WINDOW.month
          : TREND_WINDOW.year;
  const points: TrendPoint[] = [];
  for (let offset = window - 1; offset >= 0; offset--) {
    let key: string;
    if (mode === "day") key = dayKey(shiftDay(now, -offset));
    else if (mode === "week")
      key = dayKey(shiftDay(isoWeekStart(now), -offset * 7));
    else if (mode === "month") {
      const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
    } else key = String(now.getFullYear() - offset);
    points.push({ key, count: counts.get(key) ?? 0 });
  }
  return points;
}
