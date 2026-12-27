// A given daily count keeps the same color across libraries and share cards.
const thresholds = [0, 1, 2, 5, 20];
export const heatmapLabels = thresholds.map((min, index) => {
  const next = thresholds[index + 1];
  if (next == null) return min + "+";
  return next === min + 1 ? String(min) : min + "–" + (next - 1);
});

export function heatmapLevel(count) {
  return thresholds.findLastIndex((min) => count >= min);
}

export function heatmapWeekdays(locale) {
  const format = new Intl.DateTimeFormat(locale, { weekday: "short" });
  // Jan 4, 2026 was a Sunday. Leave alternate rows clear on compact charts.
  return [1, 3, 5].map((row) => ({
    row,
    label: format.format(new Date(2026, 0, 4 + row)),
  }));
}

export function buildDailyHeatmap(model, daily, endDate, weeks = 26) {
  const days = weeks * 7;
  const cursor = new Date(endDate);
  cursor.setHours(12, 0, 0, 0);
  cursor.setDate(cursor.getDate() - days + 1);
  // Sunday starts each column. Alignment gaps never represent inactive days.
  const offset = cursor.getDay();
  const columns = Math.ceil((offset + days) / 7);
  const counts = new Map(daily.map(({ date, total }) => [date, total]));
  const cells = [];
  const months = [];
  let maxCount = 0;
  for (let i = 0; i < days; i++) {
    const date = model.dayKey(cursor);
    const count = counts.get(date) || 0;
    const level = heatmapLevel(count);
    const col = Math.floor((offset + i) / 7);
    cells.push({ col, row: cursor.getDay(), date, count, level });
    maxCount = Math.max(maxCount, count);
    if (!i || cursor.getDate() === 1) {
      // Drop a short leading fragment if its label would cover the next one.
      if (months.length && col - months.at(-1).col < 3) months.pop();
      months.push({ col, month: cursor.getMonth(), date: new Date(cursor) });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return { columns, months, cells, maxCount };
}
