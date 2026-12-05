const assert = require("node:assert/strict");
const { test } = require("node:test");
const model = require("../addon/content/dashboard-model.js");
const rows = [
  {
    id: 1,
    timestamp: "2026-12-01 09:00:00",
    libraryId: 1,
    articleId: 10,
    articleKey: "SAMEKEY1",
    articleTitle: "Networks",
    activityType: "select_tab",
    itemType: "attachment",
  },
  {
    id: 2,
    timestamp: "2026-12-01 09:30:00",
    libraryId: 2,
    articleId: 20,
    articleKey: "SAMEKEY1",
    articleTitle: "Learning",
    activityType: "highlight_annotation",
    itemType: "annotation",
    annotationTags: '[{"tag":"networks"}]',
  },
  {
    id: 3,
    timestamp: "2026-12-02 12:00:00",
    libraryId: 1,
    articleId: 10,
    articleKey: "SAMEKEY1",
    articleTitle: "Networks",
    activityType: "modify_note",
    itemType: "note",
    noteText: "<p>Thoughts</p>",
  },
];
test("dashboard counts actual operations and separates same-key articles across libraries", () => {
  const stats = model.summarize(rows);
  assert.equal(stats.total, 3);
  assert.equal(stats.articles, 2);
  assert.equal(stats.activeDays, 2);
  assert.equal(
    stats.categories.reduce((n, c) => n + c.count, 0),
    3,
  );
  assert.equal(model.rankArticles(rows)[0].count, 2);
});
test("filters match exact tags, literal search, and whole local calendar days", () => {
  const options = {
    start: new Date(2026, 11, 1),
    end: new Date(2026, 11, 1, 23, 59, 59, 999),
    type: "all",
    tags: ["net"],
    colors: [],
    search: "",
  };
  assert.equal(model.filterActivities(rows, options).length, 0);
  assert.equal(
    model.filterActivities(rows, { ...options, tags: ["networks"] }).length,
    1,
  );
  assert.equal(
    model.filterActivities(rows, { ...options, tags: [], search: "[" }).length,
    0,
  );
  assert.equal(model.dayKey(new Date(2026, 11, 1, 0, 5)), "2026-12-01");
});
test("author rankings use stored identities and avoid double-counting a repeated creator link", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [
        { id: 1, name: "Smith" },
        { id: 1, name: "Smith" },
      ],
      journal: { id: 1, name: "Journal" },
    },
    {
      libraryId: 2,
      articleId: 20,
      authors: [{ id: 2, name: "Smith" }],
      journal: null,
    },
  ];
  const ranks = model.rankEntities(rows, relations, "authors");
  assert.equal(ranks.length, 2);
  assert.equal(ranks[0].count, 2);
  assert.equal(model.rankEntities(rows, relations, "journals")[0].count, 2);
});
test("empty histories have no invented milestones, activity, or chart values", () => {
  const stats = model.summarize([]);
  assert.equal(stats.total, 0);
  assert.ok(model.milestones([]).every((m) => m.progress === 0 && !m.unlocked));
  assert.deepEqual(model.rankArticles([]), []);
});

test("creation milestones cannot be unlocked by deleting or retagging old content", () => {
  const data = [
    {
      activityType: "delete_annotation",
      itemType: "annotation",
      timestamp: "2026-12-01 09:00:00",
    },
    {
      activityType: "trash_note",
      itemType: "note",
      timestamp: "2026-12-01 09:01:00",
    },
    {
      activityType: "modify_tags",
      itemType: "annotation",
      timestamp: "2026-12-01 09:02:00",
    },
  ];
  const milestones = model.milestones(data);
  assert.equal(milestones.find((m) => m.id === "reading").unlocked, false);
  assert.equal(milestones.find((m) => m.id === "ink").unlocked, false);
});

test("tag matching includes a standalone subject current tags", () => {
  const row = {
    timestamp: "2026-12-01 09:00:00",
    activityType: "modify_note",
    itemType: "note",
    subjectTags: [{ tag: "inquiry" }],
  };
  assert.equal(model.filterActivities([row], { tags: ["inquiry"] }).length, 1);
});
