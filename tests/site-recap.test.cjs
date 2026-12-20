const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { sampleYear } = require("../site/scripts/sample-year.mjs");
const { medalThresholds } = require("../src/dashboard/report-model.mjs");
const { movieFor, publicRecap } = require("../src/dashboard/recap-movie.mjs");

// Only the totals, span and milestones belong in the public demo.
const years = [
  [2021, 165, 82, 263, 35, 237],
  [2022, 396, 197, 677, 99, 501],
  [2023, 628, 309, 1092, 163, 827],
  [2024, 846, 425, 1566, 232, 1180],
  [2025, 1067, 541, 2052, 315, 1506],
].map(([year, activeDays, articles, annotations, notes, addedArticles]) => ({
  year,
  activeDays,
  articles,
  annotations,
  notes,
  addedArticles,
}));

test("the site's calendar produces the same monthly and annual totals as the shared movie", () => {
  const { values, movie } = sampleYear();
  const dayKeys = [];
  const date = new Date(Date.UTC(movie.year, 0, 1));
  let index = 0;
  while (date.getUTCFullYear() === movie.year) {
    const count = values[index++];
    assert.ok(Number.isSafeInteger(count) && count >= 0);
    if (count > 0) dayKeys.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  assert.equal(index, values.length);

  // Let the plugin aggregate dates and enforce the public field allowlist.
  const shared = publicRecap({
    kind: "year",
    scope: "personal",
    range: { start: new Date(movie.year, 0, 1) },
    coverage: {},
    story: {
      dayKeys,
      identity: { id: movie.emblem },
      libraryGrowth: {
        ...movie.libraryGrowth,
        titles: ["Private paper"],
        filenames: ["Private attachment.pdf"],
      },
      curation: {
        ...movie.curation,
        tags: ["Private tag"],
        collections: ["Private collection"],
      },
      timePreference: movie.timePreference,
      crossYear: {
        ...movie.crossYear,
        article: { title: "Private return" },
        firstDate: "2023-09-07",
        lastDate: "2025-07-21",
      },
      companion: {
        spanDays: movie.companion.spanDays,
        activeDays: movie.companion.activeDays,
        years: [2022, 2023, 2024, 2025],
        article: { title: "Private companion" },
        firstDate: "2022-06-04",
        lastDate: "2025-12-11",
      },
      history: {
        years,
        milestones: { activeDays: 1000, articles: 500, annotations: 2000 },
      },
    },
    metrics: {
      activeDays: dayKeys.length,
      positiveArticles: movie.articles,
      authors: movie.authors,
      journals: movie.journals,
      annotations: movie.annotations,
      notes: movie.notes,
      revisitedArticles: movie.revisits,
    },
  });
  assert.deepEqual({ through: null, partialCoverage: false, ...movie }, shared);
});

test("sample rings count new papers once and celebrate only thresholds crossed in the sample year", () => {
  const { movie } = sampleYear();
  const before = years.at(-2);
  const { totals, milestones, count } = movie.rings;
  assert.equal(count, years.length);
  assert.equal(totals.activeDays - before.activeDays, movie.days);
  assert.equal(
    totals.articles - before.articles,
    movie.articles - movie.crossYear.count,
  );
  assert.equal(totals.annotations - before.annotations, movie.annotations);
  assert.equal(totals.notes - before.notes, movie.notes);
  assert.equal(
    totals.addedArticles - before.addedArticles,
    movie.libraryGrowth.added,
  );
  for (const [key, mark] of Object.entries(milestones))
    assert.ok(before[key] < mark && totals[key] >= mark, key);
});

test("the sample library counts respect distinct papers and overlapping edits", () => {
  const { libraryGrowth, curation, articles } = sampleYear().movie;
  for (const count of [
    ...Object.values(libraryGrowth),
    ...Object.values(curation),
  ])
    assert.ok(Number.isSafeInteger(count) && count > 0);
  assert.ok(libraryGrowth.engaged <= Math.min(libraryGrowth.added, articles));
  const edits = [curation.tagged, curation.filed, curation.updated];
  assert.ok(curation.articles >= Math.max(...edits));
  assert.ok(curation.articles <= edits.reduce((sum, n) => sum + n, 0));
});

test("the sample dial and both reading spans agree with the annual totals", () => {
  const { movie } = sampleYear();
  const { timePreference, crossYear, companion } = movie;
  const { hour, days, daysByHour } = timePreference;
  assert.equal(daysByHour.length, 24);
  for (const n of daysByHour)
    assert.ok(Number.isSafeInteger(n) && n >= 0 && n <= movie.days);
  assert.equal(days, Math.max(...daysByHour));
  assert.equal(daysByHour[hour], days);
  assert.ok(crossYear.count > 0 && crossYear.count <= movie.articles);
  assert.ok(crossYear.spanDays > 0 && crossYear.spanDays <= companion.spanDays);
  assert.ok(
    companion.yearCount > 1 && companion.yearCount <= companion.activeDays,
  );
});

test("sample counts support the return medal under the plugin's annual rules", () => {
  const { movie } = sampleYear();
  assert.equal(movie.emblem, "return");
  assert.ok(movie.days >= medalThresholds.activeDays);
  assert.ok(movie.days >= medalThresholds.returnDays);
  assert.ok(movie.revisits >= medalThresholds.returnArticles);
  assert.ok(movie.revisits <= movie.articles);
  for (const key of [
    "articles",
    "authors",
    "journals",
    "revisits",
    "annotations",
    "notes",
  ])
    assert.ok(Number.isSafeInteger(movie[key]) && movie[key] > 0, key);
});

test("the sample movie matches the bundled 28-second score", () => {
  const { movie } = sampleYear();
  const canvas = { getContext: () => ({}) };
  const { durationMs } = movieFor(movie, canvas, null, (key) => key, "en-US");
  const audio = readFileSync(
    join(__dirname, "../addon/content/audio/recap-28.ogg"),
  );
  // Opus times are in 48 kHz samples, including the encoder's start delay.
  const end = Number(audio.readBigUInt64LE(audio.lastIndexOf("OggS") + 6));
  const skip = audio.readUInt16LE(audio.indexOf("OpusHead") + 10);
  assert.equal(durationMs, 28000);
  assert.equal((end - skip) / 48, durationMs);
});
