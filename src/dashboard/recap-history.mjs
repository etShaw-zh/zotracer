// Shared order for the reader, movie, interactive chart and static exports.
const labels = {
  activeDays: "report-kpi-active-days",
  articles: "report-kpi-articles",
  annotations: "category-annotations",
  notes: "category-notes",
  addedArticles: "recap-rings-added",
};
export const historyMetrics = Object.freeze(Object.keys(labels));

export function historyLabel(key, tr) {
  return tr(labels[key]);
}

const achievements = {
  activeDays: "recap-milestone-days",
  articles: "recap-milestone-articles",
  annotations: "recap-milestone-annotations",
  notes: "recap-milestone-notes",
  addedArticles: "recap-milestone-added",
};

export function historyMilestone(key, value, tr, locale) {
  return tr(achievements[key], { count: value.toLocaleString(locale) });
}
