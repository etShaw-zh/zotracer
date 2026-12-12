const assert = require("node:assert/strict");
const { test, before } = require("node:test");
let model;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
});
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
test("author rankings merge matching names across IDs without counting duplicate creator links", () => {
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
  assert.equal(ranks.length, 1);
  assert.equal(ranks[0].count, 3);
  assert.equal(ranks[0].articles, 2);
  assert.equal(ranks[0].annotations, 1);
  assert.equal(ranks[0].notes, 1);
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

test("author rankings normalize Unicode, case and whitespace but preserve distinct ORCIDs", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [
        { id: 1, name: " Alice  Smith " },
        { id: 2, name: "Ａｌｉｃｅ Smith" },
      ],
    },
    { libraryId: 2, articleId: 20, authors: [{ id: 3, name: "alice smith" }] },
  ];
  const ranks = model.rankEntities(rows, relations, "authors");
  assert.equal(ranks.length, 1);
  assert.equal(ranks[0].count, 3);
  assert.equal(ranks[0].articles, 2);
  relations[0].authors = [{ id: 1, name: "Alice Smith", orcid: "0000-0001" }];
  relations[1].authors = [{ id: 3, name: "Alice Smith", orcid: "0000-0002" }];
  assert.equal(model.rankEntities(rows, relations, "authors").length, 2);
});

test("author rankings combine legacy name records with a unique known ORCID", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [{ id: 1, name: "Alice Smith", orcid: "0000-0001" }],
    },
    { libraryId: 2, articleId: 20, authors: [{ id: 3, name: "Alice Smith" }] },
  ];
  const ranks = model.rankEntities(rows, relations, "authors");
  assert.equal(ranks.length, 1);
  assert.equal(ranks[0].count, 3);
});

test("Chinese author names merge single-field, family-only and split-name records", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [
        { id: 192, name: "陈丽", nameType: "organization" },
        {
          id: 5392,
          name: "陈丽",
          givenName: "",
          familyName: "陈丽",
          nameType: "person",
        },
      ],
    },
    {
      libraryId: 2,
      articleId: 20,
      authors: [
        {
          id: 1402,
          name: "丽 陈",
          givenName: "丽",
          familyName: "陈",
          nameType: "person",
        },
      ],
    },
  ];
  const ranks = model.rankEntities(rows, relations, "authors");
  assert.equal(ranks.length, 1);
  assert.equal(ranks[0].title, "陈丽");
  assert.equal(ranks[0].count, 3);
  assert.equal(ranks[0].articles, 2);
});

test("excerpt drops truncated tags and decodes entities", () => {
  const citation =
    '<div data-schema-version="9" data-citation-items="%5B%7B%22uris%22%3A%5B%22http%3A%2F%2Fzotero.org%22%5D%7D%5D"';
  assert.equal(model.excerpt(citation), "");
  assert.equal(
    model.excerpt(
      citation + "><h1>Chapter</h1><p>About &quot;dialogue&quot;</p>",
    ),
    'Chapter About "dialogue"',
  );
  assert.equal(model.excerpt("<p>a &lt; b &amp; c &#65;</p>"), "a < b & c A");
  assert.equal(model.excerpt("p < 0.05 and x > y"), "p < 0.05 and x > y");
  assert.equal(model.excerpt("<script>bad()</script><p>ok</p>"), "ok");
});

test("the loaded window covers the heatmap, period and ranking ranges", () => {
  const now = new Date(2026, 5, 15, 12, 0, 0);
  const heat = new Date(now);
  heat.setHours(0, 0, 0, 0);
  heat.setDate(heat.getDate() - 190);

  assert.equal(model.activityWindow(now), +heat, "defaults to the heatmap");
  assert.equal(model.activityWindow(now, { allTime: true }), 0);

  const recentPeriod = +new Date(2026, 5, 1);
  assert.equal(
    model.activityWindow(now, { periodStart: recentPeriod }),
    +heat,
    "a recent period stays inside the heatmap window",
  );

  const older = +new Date(2025, 0, 1);
  assert.equal(
    model.activityWindow(now, { periodStart: older }),
    older,
    "an older period widens the window",
  );
  assert.equal(
    model.activityWindow(now, {
      periodStart: recentPeriod,
      rankingStart: older,
    }),
    older,
    "the ranking range widens it too",
  );
  assert.equal(
    model.activityWindow(now, { periodStart: Number.NaN }),
    +heat,
    "an unknown period falls back to the heatmap window",
  );
});

test("reading sessions use library-scoped keys when local IDs are missing", () => {
  const open = { ...rows[0], articleId: null, type: "file", event: "open" };
  const events = [
    open,
    { ...open, id: 2, type: "tab", event: "select" },
    { ...open, id: 3, libraryId: 2 },
    { ...open, id: 4, attachmentKey: "PDF00001" },
    { ...open, id: 5, attachmentKey: "PDF00002" },
    { ...open, id: 6, attachmentKey: "PDF00002" },
  ];
  assert.equal(model.effectiveRows(events).length, 4);
});

test("summarizing already collapsed sessions preserves a fast reopen", () => {
  const events = ["open", "close", "open"].map((event, id) => ({
    ...rows[0],
    id,
    type: "file",
    event,
    timestamp: "2026-12-01 09:0" + id + ":00",
  }));
  const sessions = model.effectiveRows(events).map((row) => ({ ...row }));
  assert.equal(sessions.length, 2);
  assert.equal(model.summarize(sessions).total, 2);
  assert.equal(model.daily(sessions)[0].total, 2);
});
