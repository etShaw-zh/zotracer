const { test } = require("node:test");
const assert = require("node:assert/strict");
const model = require("../addon/content/dashboard-model.js");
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
