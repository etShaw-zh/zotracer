export function hourRange(hour) {
  const label = (h) => String(h % 24).padStart(2, "0") + ":00";
  return label(hour) + "–" + label(hour + 1);
}

// These two chapters need only totals, including when rendered from the
// movie's public data. A missing breakdown is not evidence of zero activity.
export function libraryInsights({ libraryGrowth, curation }, tr, locale) {
  const nf = new Intl.NumberFormat(locale);
  const rows = [];
  const figures = (id, data, keys) =>
    keys
      .filter((key) => data[key] > 0)
      .map((key) => ({
        label: tr(`recap-${id}-${key}`),
        total: data[key],
      }));
  const line = (items) =>
    items.map(({ label, total }) => label + " " + nf.format(total)).join(" · ");
  if (libraryGrowth) {
    const { added, engaged } = libraryGrowth;
    const main = figures("library", libraryGrowth, ["added", "attachments"]);
    const percent = added
      ? new Intl.NumberFormat(locale, {
          style: "percent",
          maximumFractionDigits: 1,
        }).format(engaged / added)
      : null;
    rows.push({
      id: "library",
      label: tr("recap-library"),
      main,
      headline: line(main),
      copy: percent
        ? tr("recap-library-copy", { count: nf.format(engaged), percent })
        : tr("recap-library-files"),
      percent,
    });
  }
  if (curation) {
    const main = figures("curation", curation, ["articles"]);
    const breakdown = figures("curation", curation, [
      "tagged",
      "filed",
      "updated",
    ]);
    rows.push({
      id: "curation",
      label: tr("recap-curation"),
      main,
      headline: line(main),
      copy: line(breakdown),
      breakdown,
    });
  }
  return rows;
}

// The rest of the reader's insights may include private article references.
export function annualInsights(report, tr, locale) {
  if (report.kind !== "year" || !report.story) return [];
  const { timePreference, crossYear, companion } = report.story;
  const nf = new Intl.NumberFormat(locale);
  const counted = (key, count) =>
    tr(count === 1 ? key + "-one" : key, { count: nf.format(count) });
  const rows = libraryInsights(report.story, tr, locale);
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
