export function hourRange(hour) {
  const label = (h) => String(h % 24).padStart(2, "0") + ":00";
  return label(hour) + "–" + label(hour + 1);
}

// Private to the reader and its detailed reports. The movie only uses the
// hour range formatter, never the titles, dates or article references here.
export function annualInsights(report, tr, locale) {
  if (report.kind !== "year" || !report.story) return [];
  const { timePreference, crossYear, companion } = report.story;
  const nf = new Intl.NumberFormat(locale);
  const counted = (key, count) =>
    tr(count === 1 ? key + "-one" : key, { count: nf.format(count) });
  const rows = [];
  if (timePreference) {
    const { hour, days } = timePreference;
    rows.push({
      ...timePreference,
      id: "hours",
      label: tr("recap-hours-label"),
      headline: hourRange(hour),
      copy: tr("recap-hours-copy", { count: nf.format(days) }),
    });
  }
  for (const [id, item] of [
    ["cross-year", crossYear],
    ["companion", companion],
  ]) {
    if (!item) continue;
    rows.push({
      ...item,
      article: item.article.untitled
        ? { ...item.article, title: tr("article-untitled") }
        : item.article,
      id,
      label: tr(`recap-${id}-label`),
      headline: counted(`recap-${id}-span`, item.spanDays),
      copy:
        id === "cross-year"
          ? counted("recap-cross-year-copy", item.count)
          : tr("recap-companion-copy", { count: nf.format(item.activeDays) }),
      dates: item.firstDate + " → " + item.lastDate,
    });
  }
  return rows;
}
