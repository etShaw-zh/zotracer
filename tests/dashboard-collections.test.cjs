const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
});
const collections = [
  {
    id: 1,
    libraryId: 1,
    name: "Learning",
    parentId: null,
    libraryName: "Personal",
  },
  {
    id: 2,
    libraryId: 1,
    name: "Networks",
    parentId: 1,
    libraryName: "Personal",
  },
  {
    id: 3,
    libraryId: 1,
    name: "Methods",
    parentId: null,
    libraryName: "Personal",
  },
  {
    id: 1,
    libraryId: 2,
    name: "Group research",
    parentId: null,
    libraryName: "Team",
  },
];
const relations = [
  { articleId: 10, libraryId: 1, collectionIDs: [1, 2, 3] },
  { articleId: 11, libraryId: 1, collectionIDs: [2] },
  { articleId: 12, libraryId: 1, collectionIDs: [] },
  { articleId: 10, libraryId: 2, collectionIDs: [1] },
];
const rows = [
  { id: 1, articleId: 10, libraryId: 1, activityType: "select_tab" },
  { id: 2, articleId: 11, libraryId: 1, activityType: "highlight_annotation" },
  { id: 3, articleId: 12, libraryId: 1, activityType: "modify_note" },
  { id: 4, articleId: null, libraryId: 1, activityType: "modify_note" },
  { id: 5, articleId: 10, libraryId: 2, activityType: "add_item" },
];
test("root collection rollup deduplicates parent+child memberships but retains overlap across roots and libraries", () => {
  const groups = model.collectionBreakdown(rows, relations, collections);
  const learning = groups.find((g) => g.id === "1:1");
  assert.equal(learning.total, 2);
  assert.equal(learning.articles, 2);
  assert.equal(learning.reading, 1);
  assert.equal(learning.annotations, 1);
  assert.deepEqual(learning.activityIDs, [1, 2]);
  assert.equal(groups.find((g) => g.id === "1:3").total, 1);
  assert.equal(groups.find((g) => g.id === "2:1").total, 1);
  assert.equal(groups.find((g) => g.id === "unfiled").total, 1);
  assert.equal(groups.find((g) => g.id === "other").total, 1);
});
test("collection drilldown includes nested branches and separately counts directly filed articles", () => {
  const groups = model.collectionBreakdown(
    [
      ...rows,
      { id: 6, articleId: 14, libraryId: 1, activityType: "open_file" },
    ],
    [...relations, { articleId: 14, libraryId: 1, collectionIDs: [1] }],
    collections,
    "1:1",
  );
  assert.equal(groups.find((g) => g.id === "1:2").total, 2);
  assert.equal(groups.find((g) => g.id === "direct:1:1").total, 1);
  assert.equal(
    groups.some((g) => g.id === "unfiled" || g.id === "other"),
    false,
  );
  assert.equal(
    groups.find((g) => g.id === "1:2").path,
    "Personal / Learning / Networks",
  );
});
test("missing membership and missing collection metadata cannot silently become Unfiled", () => {
  const groups = model.collectionBreakdown(
    [
      { id: 8, articleId: 99, libraryId: 1 },
      { id: 9, articleId: 13, libraryId: 1 },
    ],
    [{ articleId: 13, libraryId: 1, collectionIDs: [999] }],
    collections,
  );
  assert.equal(groups.find((g) => g.id === "unavailable").total, 2);
  assert.equal(
    groups.some((g) => g.id === "unfiled"),
    false,
  );
});
test("empty and cyclic hierarchies are bounded and preserve unavailable evidence", () => {
  assert.deepEqual(model.collectionBreakdown([], relations, collections), []);
  const cycle = [
    { id: 1, libraryId: 1, name: "A", parentId: 2 },
    { id: 2, libraryId: 1, name: "B", parentId: 1 },
  ];
  const groups = model.collectionBreakdown([rows[1]], relations, cycle);
  assert.equal(groups.find((g) => g.id === "unavailable").total, 1);
});
