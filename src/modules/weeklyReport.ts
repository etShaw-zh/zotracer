export const WEEKLY_REVIEW_PREF = "updates.weeklyReview";
export const MONTHLY_REVIEW_PREF = "updates.monthlyReview";
export const ANNUAL_REVIEW_PREF = "updates.annualReview";

export type ReportKind = "week" | "month" | "year";

export interface ReportPeriod {
  kind: ReportKind;
  /** Stable period key, e.g. 2026-W49, 2026-11 or 2025. */
  key: string;
  /** Local start 00:00. */
  start: number;
  /** Following period start, exclusive. */
  end: number;
  /** Inclusive local calendar dates. */
  startKey: string;
  endKey: string;
}

function localKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isoWeek(date: Date): string {
  const value = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
  const day = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(value.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((value.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );
  return `${value.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function period(
  kind: ReportKind,
  start: Date,
  end: Date,
  key: string,
): ReportPeriod {
  const endKey = new Date(end);
  endKey.setDate(end.getDate() - 1);
  return {
    kind,
    key,
    start: +start,
    end: +end,
    startKey: localKey(start),
    endKey: localKey(endKey),
  };
}

/** The last complete Monday–Sunday week before `now`. */
export function previousWeek(now = new Date()): ReportPeriod {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const start = new Date(monday);
  start.setDate(monday.getDate() - 7);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return period("week", start, end, isoWeek(start));
}

/** The last complete calendar month before `now`. */
export function previousMonth(now = new Date()): ReportPeriod {
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 1);
  const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
  return period("month", start, end, key);
}

/** The last complete calendar year before `now`. */
export function previousYear(now = new Date()): ReportPeriod {
  const start = new Date(now.getFullYear() - 1, 0, 1);
  const end = new Date(now.getFullYear(), 0, 1);
  return period("year", start, end, String(start.getFullYear()));
}

export function previousPeriod(
  kind: ReportKind,
  now = new Date(),
): ReportPeriod {
  if (kind === "month") return previousMonth(now);
  if (kind === "year") return previousYear(now);
  return previousWeek(now);
}

export interface ReportSummary {
  total: number;
  activeDays: number;
  articles: number;
}

export interface ReportDeps {
  enabled: () => boolean;
  summary: (
    from: number,
    to: number,
  ) => Promise<ReportSummary | null | undefined>;
  add: (input: {
    id: string;
    kind: "report";
    periodStart: string;
    periodEnd: string;
    payload: Record<string, unknown>;
  }) => Promise<boolean>;
  now?: Date;
}

/** Create one period issue; empty periods are skipped. */
export async function ensureReport(
  kind: ReportKind,
  deps: ReportDeps,
): Promise<boolean> {
  if (!deps.enabled()) return false;
  const range = previousPeriod(kind, deps.now);
  let summary: ReportSummary | null | undefined;
  try {
    summary = await deps.summary(range.start, range.end - 1);
  } catch {
    return false;
  }
  if (!summary || !(summary.total > 0)) return false;
  return deps.add({
    id: `report:${kind}:${range.key}`,
    kind: "report",
    periodStart: range.startKey,
    periodEnd: range.endKey,
    payload: {
      kind,
      count: summary.total,
      activeDays: summary.activeDays,
      articles: summary.articles,
    },
  });
}

export function ensureWeeklyReport(deps: ReportDeps): Promise<boolean> {
  return ensureReport("week", deps);
}
