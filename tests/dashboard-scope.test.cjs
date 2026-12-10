const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
});
const libraries = [
  { id: 1, type: "user", name: "Shared ideas" },
  { id: 2, type: "group", name: "My Library" },
  { id: 3, type: "feed", name: "Team research" },
  { id: 4, type: "library" },
];
const rows = [1, 2, 3, 4, 99].map((libraryId) => ({
  id: libraryId,
  libraryId,
}));
test("workspace scopes use authoritative native types; All preserves unresolved history and excludes RSS", () => {
  assert.deepEqual(
    model.scopeActivities(rows, libraries).map((r) => r.id),
    [1, 2, 4, 99],
  );
  assert.deepEqual(
    model.scopeActivities(rows, libraries, "personal").map((r) => r.id),
    [1],
  );
  assert.deepEqual(
    model.scopeActivities(rows, libraries, "collaborative").map((r) => r.id),
    [2],
  );
  assert.deepEqual(
    model.scopeActivities(rows, libraries, "collaborative", 2).map((r) => r.id),
    [2],
  );
  assert.deepEqual(
    model.scopeActivities(rows, libraries, "collaborative", 3),
    [],
  );
});

test("tag choices keep selected tags separate and search remaining tags without case sensitivity", () => {
  assert.deepEqual(
    model.tagChoices(
      ["Beta", "Alpha", "Long research tag", "Beta"],
      new Set(["Alpha"]),
      "RESEARCH",
    ),
    ["Long research tag"],
  );
  assert.deepEqual(
    model.tagChoices(["Beta", "Alpha"], new Set(["Alpha"]), ""),
    ["Beta"],
  );
  assert.deepEqual(model.tagChoices(["Beta"], new Set(), "missing"), []);
});

test("filter tag counts merge repeated tags and count each activity only once", () => {
  const rows = [
    {
      annotationTags: [{ tag: "AI" }, { tag: "AI" }],
      subjectTags: ["AI"],
      topicTags: ["AI", "Research"],
    },
    { subjectTags: ["AI"] },
    { topicTags: ["Research"] },
  ];
  assert.deepEqual(
    [...model.tagActivityCounts(rows)],
    [
      ["AI", 2],
      ["Research", 2],
    ],
  );
});

test("filter tags sort by descending activity count with alphabetical ties", () => {
  const counts = new Map([
    ["Alpha", 1],
    ["Beta", 5],
    ["Gamma", 5],
  ]);
  assert.deepEqual(
    model.tagChoices(["Alpha", "Gamma", "Beta"], new Set(), "", counts),
    ["Beta", "Gamma", "Alpha"],
  );
  assert.deepEqual(
    model.tagChoices(
      ["Alpha", "Gamma", "Beta"],
      new Set(["Beta"]),
      "a",
      counts,
    ),
    ["Gamma", "Alpha"],
  );
});
