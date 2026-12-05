const { test } = require("node:test");
const assert = require("node:assert/strict");
const model = require("../addon/content/dashboard-model.js");
test("table sorting is stable, handles numbers and does not mutate input", () => {
  const rows = [
    { title: "Beta", count: 2 },
    { title: "Alpha", count: 10 },
    { title: "Gamma", count: 2 },
  ];
  assert.deepEqual(
    model.sortRows(rows, "count", "descending").map((r) => r.title),
    ["Alpha", "Beta", "Gamma"],
  );
  assert.deepEqual(
    model.sortRows(rows, "title", "ascending").map((r) => r.title),
    ["Alpha", "Beta", "Gamma"],
  );
  assert.equal(rows[0].title, "Beta");
});
test("trend includes inactive days and combines calendar weeks without losing events", () => {
  const rows = [
    { timestamp: "2026-12-01 12:00:00", type: "open_file" },
    { timestamp: "2026-12-03 12:00:00", type: "open_file" },
  ];
  const range = {
    start: new Date(2026, 11, 1),
    end: new Date(2026, 11, 3, 23, 59),
  };
  const days = model.trendBuckets(rows, range, "day");
  assert.deepEqual(
    days.map((r) => r.total),
    [1, 0, 1],
  );
  assert.equal(
    model.trendBuckets(rows, range, "week").reduce((n, r) => n + r.total, 0),
    2,
  );
});
test("trend preserves leading empty dates and all-time starts at recorded history", () => {
  const rows = [
    { timestamp: "2026-12-03 12:00:00", activityType: "open_file" },
  ];
  assert.deepEqual(
    model
      .trendBuckets(
        rows,
        { start: new Date(2026, 11, 1), end: new Date(2026, 11, 3) },
        "day",
      )
      .map((d) => d.total),
    [0, 0, 1],
  );
  assert.equal(
    model.trendBuckets(
      rows,
      { start: new Date(0), end: new Date(2026, 11, 3) },
      "day",
    ).length,
    1,
  );
});
test("milestone evidence excludes deletion and derives the Bronze threshold date", () => {
  const rows = [
    {
      id: 1,
      articleId: 1,
      timestamp: "2026-12-01 10:00:00",
      activityType: "delete_annotation",
    },
    ...Array.from({ length: 5 }, (_, i) => ({
      id: i + 2,
      articleId: i + 1,
      timestamp: `2026-12-02 10:0${i}:00`,
      activityType: "highlight_annotation",
    })),
    {
      id: 7,
      articleId: 1,
      timestamp: "2026-12-03 10:00:00",
      activityType: "modify_annotation",
    },
  ];
  const result = model.milestoneEvidence(rows, { id: "reading" });
  assert.equal(result.reached, rows[5].timestamp);
  assert.deepEqual(
    result.evidence.map((r) => r.id),
    [2, 3, 4, 5, 6, 7],
  );
  assert.equal(model.milestoneEvidence(rows, { id: "papers" }).reached, null);
});
test("an empty all-time trend has no invented dates", () => {
  assert.deepEqual(
    model.trendBuckets([], { start: new Date(0), end: new Date() }, "month"),
    [],
  );
});
test("last-activity sorting compares mixed SQLite and ISO timestamps chronologically", () => {
  const rows = [
    { lastSeen: "2026-12-01T08:00:00" },
    { lastSeen: "2026-12-01 12:00:00" },
  ];
  assert.equal(
    model.sortRows(rows, "lastSeen", "descending")[0].lastSeen,
    rows[1].lastSeen,
  );
});
