/**
 * Collapse raw tab/file reading events into one row per reading session.
 * Raw activities stay untouched for the timeline and evidence views.
 */
import {
  collapseReadingSessions,
  pageTurnBonus,
  READING_SESSION_GAP_MS,
} from "../dashboard/reading-sessions.mjs";
export { pageTurnBonus, READING_SESSION_GAP_MS };
export interface ReadingSessionRow {
  id?: number | string;
  timestamp: string;
  sourceType?: string | null;
  sourceEvent?: string | null;
  activityType?: string | null;
  attachmentId?: number | null;
  articleId?: number | null;
  libraryId?: number | null;
  pageTurnUnits?: number;
}

function eventTime(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(
    String(value || ""),
  );
  if (match)
    return +new Date(
      +match[1],
      +match[2] - 1,
      +match[3],
      +match[4],
      +match[5],
      +match[6],
    );
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : NaN;
}

/** One row per open/switch session; page turns and closes do not add rows. */
export function effectiveReadingRows<T extends ReadingSessionRow>(
  rows: T[],
  gapMs = READING_SESSION_GAP_MS,
): T[] {
  const sorted = [...rows].sort((a, b) => {
    const delta = eventTime(a.timestamp) - eventTime(b.timestamp);
    if (Number.isFinite(delta) && delta !== 0) return delta;
    return Number(a.id || 0) - Number(b.id || 0);
  });
  return effectiveOrderedReadingRows(sorted, gapMs);
}

/** The database already orders these rows by timestamp and id. */
export function effectiveOrderedReadingRows<T extends ReadingSessionRow>(
  sorted: Iterable<T>,
  gapMs = READING_SESSION_GAP_MS,
): T[] {
  return collapseReadingSessions(sorted, eventTime, gapMs);
}

// Transfer one column per event across Zotero's native SQLite boundary.
// Decode lazily so discarded page turns do not accumulate as JS objects.
export const SESSION_FIELDS_SQL = `'id',a.id,'timestamp',a.timestamp,
 'sourceType',a.source_type,'sourceEvent',a.source_event,
 'articleId',a.article_id,'attachmentId',a.attachment_id`;
export function* unpackSessions<
  T extends ReadingSessionRow = ReadingSessionRow,
>(rows: Record<string, unknown>[]): Generator<T> {
  for (const row of rows) yield JSON.parse(String(row.packed));
}
