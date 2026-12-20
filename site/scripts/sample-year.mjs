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
  const movie = {
    year,
    month: 0,
    months,
    days: months.reduce((sum, count) => sum + count, 0),
    articles: 128,
    authors: 362,
    journals: 47,
    revisits: 19,
    annotations: 486,
    notes: 83,
    emblem: "return",
  };
  return { values, movie };
}
