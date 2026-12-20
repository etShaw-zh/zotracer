const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildPeriodicReport } = require("../src/dashboard/report-model.mjs");

function row(timestamp, activityType, articleKey, extra = {}) {
  return { timestamp, activityType, articleKey, libraryId: 1, ...extra };
}

function report(allRows, options) {
  return buildPeriodicReport({
    kind: "year",
    now: new Date(2026, 5, 15, 12),
    allRows,
    milestones: [],
    ...options,
  });
}

function totals(year, activeDays, articles, annotations, notes, addedArticles) {
  return { year, activeDays, articles, annotations, notes, addedArticles };
}

test("annual rings follow the first year of each distinct creation and research visit, including gaps", () => {
  const rows = [
    row("2017-01-01", "add_item", "A", {
      itemType: "attachment",
      attachmentKey: "file",
    }),
    row("2018-01-01", "modify_tags", "A"),
    row("2019-01-01", "add_item", "A", { origin: "zotero-date-added" }),
    row("2020-02-29", "open_file", "A"),
    row("2020-02-29", "add_note", null, { noteId: 10, noteText: "Private" }),
    row("2020-02-29", "highlight_annotation", "A", { annotationKey: "X" }),
    row("2022-01-01", "add_item", "A"),
    row("2022-01-01", "add_item", "B"),
    row(new Date(2022, 0, 1), "add_annotation", "A", { annotationKey: "X" }),
    row("2022-01-02", "modify_note", null, { noteId: 22 }),
    row("2022-01-02", "add_note", null, { noteId: 10 }),
    row("2022-01-02", "add_note", null),
    row("2023-02-03", "open_file", "B"),
    row("2023-02-03", "image_annotation", "B", {
      event: "modify",
      annotationKey: "Y",
    }),
    row("2023-02-03", "highlight_annotation", "A", { annotationKey: "X" }),
    row("2023-02-04", "add_note", null, { noteId: 10 }),
    row("2023-12-31 23:59:59", "add_note", null, { noteKey: "X" }),
    row("2024-01-01 00:00:00", "add_annotation", "C", { annotationKey: "Z" }),
  ];
  const expected = {
    years: [
      totals(2019, 0, 0, 0, 0, 1),
      totals(2020, 1, 1, 1, 1, 1),
      totals(2021, 1, 1, 1, 1, 1),
      totals(2022, 3, 1, 1, 1, 2),
      totals(2023, 6, 2, 1, 2, 2),
    ],
    milestones: {},
    hasBackfill: true,
  };
  for (const order of [rows, rows.toReversed()]) {
    const year = report(order, { anchor: "2023-01-01" });
    assert.deepEqual(year.story.history, expected);
    assert.equal(year.metrics.annotations, 1);
    assert.equal(year.metrics.notes, 2);
    assert.equal(year.metrics.activeDays, 3);
    assert.equal(year.story.hasBackfill, false);
  }
});

test("a return-only year still adds days, with local cutoffs and no previous-year comparison truncation", () => {
  const rows = [
    row("2025-12-31 23:59", "open_file", "A"),
    row("2026-06-15 12:00", "open_file", "A"),
    row("2026-06-15 12:01", "add_item", "FUTURE", {
      origin: "zotero-date-added",
    }),
    row("not a date", "open_file", "INVALID"),
  ];
  const year = report(rows);
  assert.equal(year.previousMetrics.activeDays, 0);
  assert.deepEqual(year.story.history, {
    years: [totals(2025, 1, 1, 0, 0, 0), totals(2026, 2, 1, 0, 0, 0)],
    milestones: {},
    hasBackfill: false,
  });
});

test("annual rings respect library scope, feed exclusion, attributed imports and standalone work", () => {
  const rows = [
    row("2023-12-31", "add_item", "FEED", { libraryId: 3 }),
    row("2024-01-01", "import_reading", "Z", {
      attribution: "shared-unattributed",
    }),
    row("2025-01-01", "add_note", null, { noteKey: "X" }),
    row("2025-01-01", "add_note", "B", { libraryId: 2, noteKey: "X" }),
    row("2026-01-01", "import_reading", "B", { attribution: "personal" }),
    row("2026-01-02", "open_file", "B", { libraryId: 2 }),
    row("2026-01-03", "add_note", null, { libraryId: 4, noteKey: "X" }),
  ];
  const libraries = [null, "user", "group", "feed", "group"].map(
    (type, id) => ({ type, id }),
  );
  const history = (scope, groupId) =>
    report(rows, { libraries, scope, groupId }).story.history.years;
  assert.deepEqual(history("personal"), [
    totals(2025, 1, 0, 0, 1, 0),
    totals(2026, 2, 1, 0, 1, 0),
  ]);
  assert.deepEqual(history("collaborative", 2), [
    totals(2025, 1, 1, 0, 1, 0),
    totals(2026, 2, 1, 0, 1, 0),
  ]);
  assert.deepEqual(history("all"), [
    totals(2024, 1, 1, 0, 0, 0),
    totals(2025, 2, 2, 0, 2, 0),
    totals(2026, 5, 3, 0, 3, 0),
  ]);
});

test("only the highest new cumulative milestone per field appears, even after a large import", () => {
  const rows = [
    row("2024-01-01", "add_item", "A"),
    ...Array.from({ length: 100 }, (_, i) =>
      row(new Date(2025, 0, i + 1), "add_annotation", String(i), {
        annotationId: i + 1,
      }),
    ),
    ...Array.from({ length: 510 }, (_, i) =>
      row("2025-04-30", "add_item", String(i)),
    ),
    ...Array.from({ length: 20 }, (_, i) =>
      row("2025-04-30", "add_note", null, { noteId: i + 1 }),
    ),
    row("2026-01-01", "add_note", null, { noteId: 21 }),
    row("2026-01-02", "add_item", "NEW"),
  ];
  const at = (anchor) => report(rows, { anchor }).story.history;
  assert.deepEqual(at("2025-01-01").milestones, {
    activeDays: 100,
    articles: 100,
    annotations: 100,
    notes: 20,
    addedArticles: 500,
  });
  assert.deepEqual(at("2026-01-01").milestones, {});
  assert.deepEqual(
    at("2026-01-01").years.at(-1),
    totals(2026, 102, 100, 100, 21, 512),
  );
});

test("no rings for months, single years, empty years or only attachment and curation records", () => {
  const old = row("2025-06-01", "add_item", "A");
  const current = row("2026-06-01", "add_item", "B", {
    origin: "zotero-date-added",
  });
  const file = row("2026-02-01", "attachment_created", "A", {
    attachmentKey: "PDF",
  });
  const edit = row("2026-03-01", "modify_collections", "A");
  for (const year of [
    report([old, current], { kind: "month" }),
    report([old, current], { anchor: "2025-01-01" }),
    report([old]),
    report([current]),
    report([old, file, edit]),
  ])
    assert.ok(!("history" in year.story));
  assert.deepEqual(report([old, current]).story.history, {
    years: [totals(2025, 0, 0, 0, 0, 1), totals(2026, 0, 0, 0, 0, 2)],
    milestones: {},
    hasBackfill: true,
  });
});

test("a third year can connect different works by the same author without inflating paper returns", () => {
  const rows = [
    row("2022-01-01", "open_file", "A"),
    row("2022-06-01", "open_file", "A"),
    row("2024-06-01", "add_item", "A"),
    row("2024-06-02", "open_file", "B"),
    row("2025-06-02", "open_file", "C"),
    row("2026-01-01", "open_file", "A"),
    row("2026-01-02", "open_file", "B"),
  ];
  const relations = ["A", "B", "C"].map((articleKey) => ({
    articleKey,
    libraryId: 1,
    authors: [
      { name: "Lin", orcid: articleKey === "C" ? "other" : "same" },
      { name: "Smith", role: "editor" },
    ],
  }));
  assert.equal(
    report(
      rows.filter((r) => r.articleKey !== "B"),
      { relations },
    ).story.recurringAuthors,
    0,
  );
  const initial = report(rows, { relations }).story;
  assert.equal(initial.recurringAuthors, 1);
  assert.equal(initial.crossYear.threeYears, 0);
  rows.push(row("2023-12-31", "open_file", "A"));
  const { story } = report(rows, { relations });
  assert.equal(story.recurringAuthors, 1);
  assert.equal(story.crossYear.count, 2);
  assert.equal(story.crossYear.threeYears, 1);
  assert.equal(
    report(rows, { relations, anchor: "2024-12-01" }).story.recurringAuthors,
    1,
  );
  assert.equal(
    report(rows, { relations, kind: "month" }).story.recurringAuthors,
    undefined,
  );
});
