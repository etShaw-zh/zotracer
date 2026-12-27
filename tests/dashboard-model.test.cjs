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

const aiRows = [
  "search",
  "metadata",
  "fulltext",
  "pages",
  "annotations",
  "notes",
  "write",
].map((action, i) => ({
  id: -(i + 1),
  timestamp:
    "2026-01-" + ["05", "06", "07", "12", "13", "14", "15"][i] + " 10:00:00",
  actor: "ai",
  type: "mcp",
  activityType: "mcp_" + action,
  event: action,
  client: action === "search" ? "codex" : "claude-code",
  tool: [
    "search_by_topic",
    "get_item_details",
    "zotero_get_item_fulltext",
    "read_attachment",
    "find_annotations",
    "read_note",
    "create_note",
  ][i],
  ...(i
    ? {
        libraryId: 1,
        articleId: 10,
        articleKey: "SAMEKEY1",
        articleTitle: "Networks",
        topicTags: ["biology"],
      }
    : {}),
}));

test("actor and action filters compose with tag, client and tool search", () => {
  const mixed = [...rows, ...aiRows];
  assert.deepEqual(model.filterActor(mixed), mixed);
  assert.deepEqual(model.filterActor(mixed, "all"), mixed);
  assert.deepEqual(model.filterActor(mixed, "human"), rows);
  assert.deepEqual(model.filterActor(mixed, "ai"), aiRows);
  assert.equal(model.filterActivities(mixed, { type: "ai" }).length, 7);
  assert.equal(
    model.filterActivities(mixed, { actor: "human", type: "ai" }).length,
    0,
  );
  for (const row of aiRows) {
    assert.equal(model.category(row), "ai");
    assert.deepEqual(
      model.filterActivities(mixed, { type: row.activityType }),
      [row],
    );
  }
  assert.deepEqual(model.filterActivities(mixed, { search: "CoDeX" }), [
    aiRows[0],
  ]);
  assert.deepEqual(
    model.filterActivities(mixed, {
      actor: "ai",
      search: "Read_Note",
      tags: ["biology"],
    }),
    [aiRows[5]],
  );
  assert.equal(model.tagActivityCounts(mixed).get("biology"), 6);
  assert.deepEqual(model.filterActivities(mixed, { type: "annotations" }), [
    rows[1],
  ]);
  assert.deepEqual(model.filterActivities(mixed, { type: "notes" }), [rows[2]]);
});

test("client filters select any chosen AI client and compose with other filters", () => {
  const human = { ...rows[0], client: "codex" };
  const other = { ...aiRows[2], client: "cursor" };
  const mixed = [human, aiRows[0], aiRows[1], other];
  const clients = ["codex", "claude-code"];
  assert.deepEqual(
    model.filterActivities(mixed, { clients: [] }),
    model.filterActivities(mixed),
  );
  assert.deepEqual(model.filterActivities(mixed, { clients }), [
    aiRows[1],
    aiRows[0],
  ]);
  assert.deepEqual(
    model.filterActivities(mixed, { actor: "human", clients }),
    [],
  );
  assert.deepEqual(model.filterActivities(mixed, { clients: ["code"] }), []);
  assert.deepEqual(
    model.filterActivities(mixed, {
      clients,
      actor: "ai",
      type: "mcp_metadata",
      tags: ["biology"],
      search: "Networks",
    }),
    [aiRows[1]],
  );
});

test("client counts rank AI calls once per row with ties ordered by client ID", async () => {
  const { clientActivityCounts } = await import("../src/dashboard/model.mjs");
  assert.equal(clientActivityCounts, model.clientActivityCounts);
  const calls = [
    { ...rows[0], client: "codex" },
    {
      ...aiRows[0],
      linkedArticles: [rows[0], rows[1], rows[0]],
      resultCount: 100,
    },
    { ...aiRows[1], client: "cursor" },
    aiRows[2],
    { type: "mcp", client: "cursor" },
    { actor: "ai" },
    { actor: "ai", client: " " },
  ];
  assert.deepEqual(
    [...model.clientActivityCounts(calls)],
    [
      ["cursor", 2],
      ["claude-code", 1],
      ["codex", 1],
    ],
  );
  assert.equal(model.clientActivityCounts(rows).size, 0);
});

test("AI visits stay separate from reading sessions and contribute once to every time bucket", () => {
  const first = {
    ...rows[0],
    type: "file",
    event: "open",
    activityType: "open_file",
    timestamp: "2026-01-06 09:55:00",
  };
  const last = {
    ...first,
    id: 4,
    actor: "human",
    event: "pageChange",
    activityType: "pageChange_file",
    timestamp: "2026-01-06 10:05:00",
  };
  const timeline = [first, aiRows[1], last];
  assert.equal(model.groupActivities(timeline).length, 3);
  assert.equal(model.groupActivities([first, last]).length, 1);
  const mixed = [...aiRows, first, last];
  const summary = model.summarize(mixed);
  assert.equal(summary.total, 8);
  assert.equal(summary.ai, 7);
  assert.equal(summary.reading, 1);
  assert.equal(summary.notes + summary.annotations, 0);
  assert.equal(summary.activeDays, 7);
  assert.equal(summary.articles, 1);
  assert.equal(summary.categories.length, 6);
  assert.equal(summary.categories.find((c) => c.id === "ai").percent, 87.5);
  assert.equal(model.summarize(rows).categories.length, 5);
  assert.equal(model.categoriesFor({}).length, 5);
  assert.equal(model.categoriesFor(summary).length, 6);
  assert.ok(model.daily(mixed).every((day) => day.ai === 1));
  const now = new Date(2026, 0, 31);
  const start = new Date(2026, 0, 5);
  for (const unit of ["day", "week", "month", "hour"]) {
    const buckets = model.trendBuckets(mixed, { start, end: now }, unit, {
      now,
    });
    assert.equal(
      buckets.reduce((n, b) => n + b.ai, 0),
      unit === "hour" ? 1 : 7,
    );
  }
});

test("only targeted calls count toward article, author and collection totals", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [{ id: 1, name: "Smith" }],
      collectionIDs: [1],
    },
  ];
  const mixed = [rows[0], ...aiRows];
  for (const ranks of [
    model.rankArticles(mixed),
    model.rankEntities(mixed, relations, "authors"),
  ]) {
    assert.equal(ranks.length, 1);
    assert.equal(ranks[0].count, 7);
    assert.equal(ranks[0].ai, 6);
    assert.equal(ranks[0].mcp_fulltext, 1);
    assert.equal(ranks[0].mcp_pages, 1);
    assert.equal(ranks[0].notes + ranks[0].annotations, 0);
  }
  const groups = model.collectionBreakdown(mixed, relations, [
    { id: 1, libraryId: 1, name: "Research" },
  ]);
  assert.equal(groups.find((g) => g.id === "1:1").ai, 6);
  assert.deepEqual(groups.find((g) => g.id === "other").activityIDs, [-1]);
});

test("rankings sort reading and AI calls separately, including AI note and annotation tools", () => {
  const hits = [rows[0], rows[1], rows[0]];
  const activity = [
    ...rows,
    { ...aiRows[0], linkedArticles: hits },
    ...aiRows.slice(4, 6).map((row) => ({ ...row, linkedArticles: [rows[1]] })),
  ];
  const ranks = model.rankArticles(activity).map((rank) => ({
    ...rank,
    share: rank.count / activity.length,
  }));
  assert.deepEqual(
    ranks.map((r) => [r.id, r.count, r.reading, r.annotations, r.notes, r.ai]),
    [
      ["2:20", 4, 0, 1, 0, 3],
      ["1:10", 3, 1, 0, 1, 1],
    ],
  );
  for (const key of ["reading", "notes", "lastSeen"]) {
    assert.equal(model.sortRows(ranks, key)[0].id, "1:10", key);
    assert.equal(model.sortRows(ranks, key, "ascending")[0].id, "2:20", key);
  }
  for (const key of ["count", "annotations", "ai", "share"]) {
    assert.equal(model.sortRows(ranks, key)[0].id, "2:20", key);
    assert.equal(model.sortRows(ranks, key, "ascending")[0].id, "1:10", key);
  }
});

test("top coverage follows the first three displayed ranks and counts overlapping hits once", () => {
  const search = { ...aiRows[0], id: -8, linkedArticles: rows.slice(0, 2) };
  const activity = [
    ...rows,
    search,
    aiRows[0], // No target.
    { ...rows[0], id: 4, articleId: 30, articleKey: "EXTRA030" },
    { ...rows[0], id: 5, articleId: 40, articleKey: "EXTRA040" },
  ];
  const ranks = model.rankArticles(activity);
  assert.equal(model.topActivityCoverage(activity, ranks), 5 / 7);
  assert.equal(
    model.topActivityCoverage(
      activity,
      model.sortRows(ranks, "count", "ascending"),
    ),
    4 / 7,
  );
  assert.equal(model.topActivityCoverage([], ranks), 0);
  assert.equal(model.topActivityCoverage(activity, []), 0);
  const shared = { id: 1, name: "Smith" };
  const relations = [
    { ...rows[0], authors: [shared, { id: 2, name: "Lee" }] },
    { ...rows[1], authors: [shared] },
  ];
  const authors = model.rankEntities(activity, relations, "authors");
  assert.deepEqual(
    model.sortRows(authors, "articles").map((r) => [r.articles, r.count, r.ai]),
    [
      [2, 4, 1],
      [1, 3, 1],
    ],
  );
  assert.equal(model.topActivityCoverage(activity, authors), 4 / 7);
});

test("a search or batch contributes one call and one hit per distinct library article", () => {
  const a = {
    libraryId: 1,
    articleId: 10,
    articleKey: "SAMEKEY1",
    articleTitle: "Networks",
    topicTags: ["graph"],
  };
  const b = {
    libraryId: 1,
    articleId: 11,
    articleKey: "UNIQUE02",
    articleTitle: "Methods",
    topicTags: ["graph", "new"],
  };
  const c = { libraryId: 2, articleKey: "SAMEKEY1", articleTitle: "Learning" };
  const search = { ...aiRows[0], linkedArticles: [a, b, a, c], resultCount: 4 };
  const batch = { ...aiRows[1], linkedArticles: [b, c] };
  const calls = [search, batch];
  const stats = model.summarize([...calls, rows[0]], "ai");
  assert.equal(stats.total, 2);
  assert.equal(stats.ai, 2);
  assert.equal(stats.articles, 3);
  assert.equal(stats.mcp_search, 1);
  assert.equal(stats.mcp_metadata, 1);
  assert.equal(model.summarize([...calls, rows[0]], "human").total, 1);
  assert.deepEqual(
    model.daily(calls).map((day) => [day.ai, day.articles]),
    [
      [1, 2],
      [1, 3],
    ],
  );
  const ranks = model.rankArticles(calls);
  assert.deepEqual(
    ranks.map((r) => [r.id, r.ai, r.mcp_search, r.mcp_metadata]),
    [
      ["1:11", 2, 1, 1],
      ["2:SAMEKEY1", 2, 1, 1],
      ["1:10", 1, 1, 0],
    ],
  );
  assert.equal(
    model.rankArticles([...calls, rows[0]]).find((r) => r.id === "1:10").count,
    2,
  );
  assert.equal(model.tagActivityCounts(calls).get("graph"), 2);
  const [byTitle] = model.filterActivities(calls, { search: "NETWORKS" });
  assert.deepEqual(byTitle.linkedArticles, [a]);
  assert.deepEqual(
    model.filterActivities([search], { tags: ["new"] })[0].linkedArticles,
    [b],
  );
  assert.deepEqual(
    model.filterActivities([search], { tags: ["new"], search: "Networks" }),
    [],
  );
  const libraries = [
    { id: 1, type: "user" },
    { id: 2, type: "group" },
  ];
  assert.deepEqual(
    model.scopeActivities([search], libraries, "personal")[0].linkedArticles,
    [a, b],
  );
  assert.deepEqual(
    model.scopeActivities([search], libraries, "collaborative", "2")[0]
      .linkedArticles,
    [c],
  );
  assert.equal(search.linkedArticles.length, 4);

  const relations = [a, b].map((article) => ({
    ...article,
    authors: [{ id: 1, name: "Smith" }],
    journal: { id: 2, name: "Methods" },
    collectionIDs: [1],
  }));
  for (const kind of ["authors", "journals"]) {
    const [entity] = model.rankEntities(calls, relations, kind);
    assert.equal(entity.articles, 2);
    assert.equal(entity.ai, 2);
    assert.equal(entity.mcp_search, 1);
  }
  const groups = model.collectionBreakdown(calls, relations, [
    { id: 1, libraryId: 1, name: "Research" },
  ]);
  const group = groups.find((g) => g.id === "1:1");
  assert.equal(group.articles, 2);
  assert.equal(group.total, 2);
  assert.deepEqual(group.activityIDs, [-1, -2]);
  const badges = model.milestones(
    [...calls, { ...aiRows[2], linkedArticles: [c] }],
    { now: new Date(2026, 0, 31) },
  );
  assert.equal(badges.find((b) => b.id === "papers").metric, 3);
  const revisited = badges.find((b) => b.id === "return");
  assert.equal(revisited.metric, 1);
  assert.deepEqual(revisited.evidenceIDs, [-1, -2, -3]);
});

test("AI-only views break down all seven actions without counting them twice", () => {
  const ids = aiRows.map((row) => row.activityType);
  assert.deepEqual(
    model.aiCategoryDefinitions.map((c) => c.id),
    ids,
  );
  assert.ok(
    model.aiCategoryDefinitions.every((c) => /^#[0-9a-f]{6}$/i.test(c.color)),
  );
  assert.deepEqual(
    model.categoryDefinitions.map((c) => c.id),
    ["reading", "annotations", "notes", "attachments", "library", "ai"],
  );
  const empty = model.summarize([], "ai");
  assert.deepEqual(
    empty.categories.map((c) => c.id),
    ids,
  );
  assert.ok(empty.categories.every((c) => c.count === 0 && c.percent === 0));
  const summary = model.summarize([...aiRows, ...rows], "ai");
  assert.equal(summary.total, 7);
  assert.deepEqual(
    summary.categories.map((c) => c.id),
    ids,
  );
  assert.deepEqual(
    summary.categories.map((c) => c.labelId),
    ids.map((id) => id.replace("_", "-")),
  );
  assert.ok(summary.categories.every((c) => c.count === 1));
  assert.equal(model.summarize(aiRows).categories.length, 6);
  assert.equal(model.summarize([...aiRows, ...rows], "human").total, 3);
  const now = new Date(2026, 0, 31);
  const start = new Date(2026, 0, 5);
  const groups = [
    [summary],
    model.daily(aiRows),
    model.collectionBreakdown(aiRows, [], []),
  ];
  for (const unit of ["day", "week", "month", "hour"])
    groups.push(model.trendBuckets(aiRows, { start, end: now }, unit, { now }));
  for (const buckets of groups) {
    for (const bucket of buckets) {
      assert.equal(
        bucket.ai,
        ids.reduce((n, id) => n + bucket[id], 0),
      );
      assert.equal(bucket.ai, bucket.total);
      assert.deepEqual(
        model.categoriesFor(bucket, "ai").map((c) => c.id),
        ids,
      );
      if (bucket.total > 0) assert.equal(model.categoriesFor(bucket).length, 6);
    }
  }
});

test("AI calls advance general milestones without claiming human notes or annotations", () => {
  const badges = new Map(
    model
      .milestones(aiRows, { now: new Date(2026, 0, 31) })
      .map((b) => [b.id, b]),
  );
  assert.equal(badges.get("rhythm").metric, 7);
  assert.equal(badges.get("practice").metric, 2);
  assert.equal(badges.get("papers").metric, 1);
  assert.equal(badges.get("return").metric, 1);
  assert.deepEqual(badges.get("papers").evidenceIDs, [-2, -3, -4, -5, -6, -7]);
  assert.equal(badges.get("reading").metric, 0);
  assert.equal(badges.get("ink").metric, 0);
  assert.equal(
    model.milestoneEvidence(aiRows, badges.get("rhythm")).evidence.length,
    7,
  );
});

test("monthly and annual reports and covers keep only human activity and badge dates", async () => {
  const reports = (await import("../src/dashboard/report-model.mjs")).default;
  const human = { ...rows[0], timestamp: "2026-01-05 09:55:00" };
  const allRows = [human, ...aiRows];
  const now = new Date(2026, 0, 31);
  const options = {
    now,
    allRows,
    milestones: model.milestones(allRows, { now }),
  };
  for (const kind of ["month", "year"]) {
    for (const extra of [{}, { scopedRows: allRows }]) {
      const report = reports.buildPeriodicReport({
        ...options,
        ...extra,
        kind,
      });
      assert.equal(report.metrics.total, 1);
      assert.equal(report.metrics.activeDays, 1);
      assert.equal(report.metrics.categories.length, 5);
      assert.deepEqual(report.periodMilestones, []);
      assert.equal(
        reports.reportCovers({ ...options, ...extra })[kind + "s"][0].total,
        1,
      );
    }
  }
});

test("auxiliary receipts remain filterable without contributing to research, ranks, hours, milestones or agent shares", async () => {
  const { agentBreakdown } = await import("../src/dashboard/overview.mjs");
  const lookup = {
    id: -1,
    client: "codex",
    type: "mcp",
    actor: "ai",
    tool: "get_item_details",
    activityType: "mcp_metadata",
    timestamp: "2026-12-01 09:00:00",
    libraryId: 1,
    articleKey: "PAPER001",
  };
  // Even a stale projection with an item key cannot grant focus credit.
  const review = {
    ...lookup,
    id: -2,
    client: "cursor",
    activityType: "mcp_auxiliary",
    action: "auxiliary",
    tool: "get_file_url",
    timestamp: "2026-12-02 10:00:00",
  };
  const mixed = [lookup, review];
  assert.equal(model.filterActivities(mixed, { type: "mcp_calls" }).length, 2);
  assert.deepEqual(model.filterActivities(mixed, { type: "ai" }), [lookup]);
  assert.deepEqual(
    model.filterActivities(mixed, {
      type: "mcp_auxiliary",
      clients: ["cursor"],
    }),
    [review],
  );
  assert.deepEqual(model.summarize(mixed), model.summarize([lookup]));
  assert.deepEqual(model.daily(mixed), model.daily([lookup]));
  assert.deepEqual(model.rankArticles(mixed), model.rankArticles([lookup]));
  assert.equal(model.topActivityCoverage(mixed, model.rankArticles(mixed)), 1);
  assert.deepEqual(
    model.collectionBreakdown(mixed, [], []),
    model.collectionBreakdown([lookup], [], []),
  );
  const now = new Date(2026, 11, 3);
  assert.deepEqual(
    model.milestones(mixed, { now }),
    model.milestones([lookup], { now }),
  );
  const period = {
    start: new Date(2026, 11, 2),
    end: new Date(2026, 11, 2, 23, 59, 59),
  };
  assert.ok(
    model
      .trendBuckets([review], period, "hour", { now })
      .every((hour) => hour.total === 0),
  );
  assert.deepEqual(agentBreakdown(mixed), agentBreakdown([lookup]));
});
