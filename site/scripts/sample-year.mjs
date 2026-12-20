// The heatmap and both players tell the same fictional reading year.
// Only the day counts and the shareable, numeric movie input leave the build.
export function sampleYear() {
  const year = 2025;
  const months = Array(12).fill(0);
  const values = Array.from({ length: 365 }, (_, i) => {
    const date = new Date(year, 0, i + 1);
    const noise = Math.sin((i + 1) * 78.233) * 43758.5453;
    const intensity = noise - Math.floor(noise);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const count = Math.round(
      Math.max(0, intensity - (weekend ? 0.62 : 0.24)) * 34,
    );
    if (count) months[date.getMonth()]++;
    return count;
  });
  // A date can contribute to several hours. The dial and its caption use
  // the same 24 counts, with no individual visit times in the site payload.
  const daysByHour = [
    14, 6, 2, 1, 1, 4, 8, 18, 39, 57, 65, 46, 23, 38, 61, 73, 62, 51, 26, 39,
    67, 98, 76, 43,
  ];
  const peak = Math.max(...daysByHour);
  const movie = {
    year,
    month: 0,
    months,
    days: months.reduce((sum, count) => sum + count, 0),
    libraryGrowth: { added: 326, attachments: 248, engaged: 89 },
    curation: { articles: 174, tagged: 96, filed: 128, updated: 42 },
    articles: 128,
    authors: 362,
    journals: 47,
    revisits: 19,
    annotations: 486,
    notes: 83,
    timePreference: { hour: daysByHour.indexOf(peak), days: peak, daysByHour },
    crossYear: { count: 12, spanDays: 683 },
    companion: { spanDays: 1286, activeDays: 18, yearCount: 4 },
    rings: {
      count: 5,
      totals: {
        activeDays: 1067,
        articles: 541,
        annotations: 2052,
        notes: 315,
        addedArticles: 1506,
      },
      milestones: { activeDays: 1000, articles: 500, annotations: 2000 },
    },
    emblem: "return",
  };
  return { values, movie };
}
