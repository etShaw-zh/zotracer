// Shared by dashboard activities and the database's ordered event stream.
export const READING_SESSION_GAP_MS = 30 * 60 * 1000;
const TURN_INTERVAL_MS = 60 * 1000;
const MAX_TURN_UNITS = 5;
const sessionStart = Symbol("sessionStart");

// Sum integer units before converting to points, including across sessions.
export function pageTurnBonus(units) {
  return units / 10;
}

function sessionKey(row) {
  if (row.attachmentId != null) return `a:${row.attachmentId}`;
  if (row.attachmentKey)
    return `ak:${row.libraryId ?? "legacy"}:${row.attachmentKey}`;
  if (row.articleId != null) return `r:${row.articleId}`;
  if (row.articleKey)
    return `rk:${row.libraryId ?? "legacy"}:${row.articleKey}`;
  return `s:${row.id ?? ""}`;
}

/** Keep one row per session. Its bonus is derived, never a new activity. */
export function collapseReadingSessions(
  sorted,
  timeOf,
  gapMs = READING_SESSION_GAP_MS,
  markStarts = false,
) {
  const active = new Map();
  const result = [];
  for (const row of sorted) {
    const type = row.sourceType ?? row.type;
    const event = row.sourceEvent ?? row.event;
    if (
      !(type === "tab" && (event === "select" || event === "close")) &&
      !(type === "file" && ["open", "close", "pageChange"].includes(event))
    ) {
      // Includes Chartero imports, already aggregated per article and day.
      result.push(row);
      continue;
    }
    const key = sessionKey(row);
    if (event === "close") {
      active.delete(key);
      continue;
    }
    const at = timeOf(row.timestamp);
    const session = active.get(key);
    if (
      !session ||
      row[sessionStart] ||
      !Number.isFinite(at) ||
      at - session.lastAt > gapMs
    ) {
      // Enriching dashboard rows with object spread must preserve fast reopens
      // even when a second pass no longer has the intervening close event.
      const start =
        markStarts && !row[sessionStart]
          ? { ...row, [sessionStart]: true }
          : row;
      result.push(start);
      if (Number.isFinite(at)) {
        active.set(key, {
          index: result.length - 1,
          lastAt: at,
          creditedAt: at,
          units: 0,
        });
      } else active.delete(key);
      continue;
    }
    // All reader events keep the session alive. Only spaced page changes
    // advance the bonus clock, never tab switches or rapid scrolling.
    session.lastAt = at;
    if (
      event === "pageChange" &&
      session.units < MAX_TURN_UNITS &&
      at - session.creditedAt >= TURN_INTERVAL_MS
    ) {
      session.creditedAt = at;
      result[session.index] = {
        ...result[session.index],
        pageTurnUnits: ++session.units,
      };
    }
  }
  return result;
}
