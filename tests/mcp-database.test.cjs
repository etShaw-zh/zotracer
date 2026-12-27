const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");

const at = +new Date(2026, 0, 15, 9, 30, 5, 100);
const search = {
  client: "codex",
  callId: "a".repeat(32),
  action: "search",
  tool: "search_items",
  resultCount: 100,
  libraryId: 1,
};
const fulltext = {
  client: "codex",
  callId: "b".repeat(32),
  action: "fulltext",
  tool: "get_item_fulltext",
  libraryId: 1,
  itemKey: "PAPER001",
};

async function setup(t, excluded = "") {
  const db = new Connection();
  let now = at;
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Date: class extends Date {
      constructor(...args) {
        super(...(args.length ? args : [now]));
      }
      static now() {
        return now;
      }
    },
    Zotero: {
      DBConnection: function () {
        return db;
      },
      Libraries: {
        userLibraryID: 1,
        getAll: () => [
          { libraryType: "user", libraryID: 1 },
          { libraryType: "group", libraryID: 2 },
          { libraryType: "feed", libraryID: 3 },
        ],
      },
      Utilities: { Internal: { md5: hash } },
    },
    __imports: {
      "./collectionScope": {
        ...loadTS("src/modules/collectionScope.ts"),
        excludedItemKeys: async () => excluded,
      },
    },
  });
  const manager = DatabaseManager.getInstance();
  await manager.init();
  t.after(() => manager.cleanup());
  return {
    db,
    manager,
    tick: (ms) => (now += ms),
    setExcluded: (keys) => (excluded = keys),
  };
}

test("MCP calls deduplicate by client and call ID without creating research events", async (t) => {
  const { db, manager, tick } = await setup(t);
  const summary = await manager.getDashboardSummary();
  assert.equal(
    await manager.recordMcpActivity({
      ...search,
      timestamp: 0,
      query: "secret",
    }),
    true,
  );
  tick(10);
  assert.equal(
    await manager.recordMcpActivity({ ...search, resultCount: 0 }),
    false,
  );
  assert.equal(
    await manager.recordMcpActivity({
      ...search,
      client: "claude-code",
      resultCount: 0,
    }),
    true,
  );
  const rows = await manager.getMcpActivities();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].client, "claude-code");
  assert.equal(rows[0].resultCount, 0);
  assert.deepEqual(
    { ...rows[1] },
    {
      id: 1,
      timestamp: "2026-01-15 09:30:05",
      client: "codex",
      tool: "search_items",
      action: "search",
      resultCount: 100,
      libraryId: 1,
      itemKey: null,
      articleId: null,
      articleTitle: null,
      openedAfter: false,
    },
  );
  assert.equal((await manager.getMcpActivities({ from: at + 1 })).length, 1);
  assert.equal(
    (await manager.getMcpActivities({ from: at, to: at })).length,
    1,
  );
  assert.equal((await manager.getMcpActivities({ to: at - 1 })).length, 0);
  assert.doesNotMatch(
    JSON.stringify(await db.queryAsync("SELECT * FROM mcp_activities")),
    /secret/,
  );
  assert.deepEqual(await manager.getDashboardSummary(), summary);
  assert.equal(await manager.hasStoredHistory(), false);
  assert.equal((await manager.getTrackedItemIDs()).length, 0);
});

test("only local API calls can declare an exact supported agent, without changing connector receipts", async (t) => {
  const { db, manager, tick } = await setup(t);
  const { readMetricRows } = loadTS("src/modules/db/dashboard.ts");
  const { MCP_CLIENTS, isMcpAgent } = loadTS("src/modules/db/mcp.ts");
  for (const id of MCP_CLIENTS) assert.equal(isMcpAgent(id), id !== "proxy");
  for (const id of ["local-api", "Codex", "codex ", "PRIVATE", null, ["codex"]])
    assert.equal(isMcpAgent(id), false);

  await manager.recordMcpActivity({ ...search, agent: "cursor" });
  tick(1000);
  const local = {
    ...search,
    client: "local-api",
    tool: "list_items",
    agent: "codex",
    articles: [{ libraryId: 1, itemKey: "PAPER001" }],
  };
  await manager.recordMcpActivity(local);
  assert.equal(
    await manager.recordMcpActivity({ ...local, agent: "cursor" }),
    false,
  );
  for (const [index, agent] of ["proxy", "PRIVATE", undefined].entries()) {
    await manager.recordMcpActivity({
      ...local,
      callId: String(index).repeat(32),
      agent,
    });
  }
  assert.deepEqual(
    Array.from(await manager.getMcpConnectorStatus(), (r) => ({ ...r })),
    [
      { client: "codex", lastReceived: at },
      { client: "local-api", lastReceived: at + 1000 },
    ],
  );
  assert.deepEqual(
    (await db.queryAsync("SELECT agent FROM mcp_activities ORDER BY id")).map(
      (r) => r.agent,
    ),
    [null, "codex", null, null, null],
  );
  for (const rows of [
    await manager.getMcpActivities(),
    await manager.getDashboardActivitiesPage({ actor: "all" }),
    await manager.getDashboardDetails([-1, -2, -3, -4, -5]),
    await readMetricRows(db, { actor: "ai", to: at + 1000 }),
  ]) {
    assert.equal(rows.length, 5);
    const tagged = rows.filter((row) => Object.hasOwn(row, "agent"));
    assert.equal(tagged.length, 1);
    assert.equal(tagged[0].client, "local-api");
    assert.equal(tagged[0].agent, "codex");
    assert.equal(tagged[0].linkedArticles[0].articleKey, "PAPER001");
  }
});

test("only later visible opens of the same article in the same library count, with millisecond bounds", async (t) => {
  const { db, manager, tick } = await setup(t);
  await manager.recordMcpActivity(fulltext);
  const [unresolved] = await manager.getMcpActivities();
  assert.equal(unresolved.articleId, null);
  assert.equal(unresolved.articleTitle, null);
  assert.equal(unresolved.resultCount, null);
  assert.equal(unresolved.openedAfter, false);

  async function observe(type, event, offset, libraryID = 1) {
    const article = {
      libraryID,
      localID: 40 + libraryID,
      key: fulltext.itemKey,
      itemType: "journalArticle",
      article: {},
      title: "Paper " + libraryID,
    };
    await manager.logActivity({
      subject: article,
      article,
      sourceType: type,
      event,
      sourceID: "reader",
      timestamp: at + offset,
    });
  }
  await observe("file", "open", -1);
  await observe("file", "open", 0);
  await observe("file", "open", 1);
  await db.queryAsync("UPDATE activities SET visible=0 WHERE occurred_at=?", [
    at + 1,
  ]);
  await observe("file", "open", 2, 2);
  await observe("chartero", "import", 3);
  await observe("file", "pageChange", 4);
  await observe("tab", "close", 5);
  await observe("tab", "select", 7);
  tick(6);
  const [before] = await manager.getMcpActivities();
  assert.equal(before.articleId, 41);
  assert.equal(before.articleTitle, "Paper 1");
  assert.equal(before.openedAfter, false);
  tick(1);
  assert.equal((await manager.getMcpActivities())[0].openedAfter, true);
  tick(1);
  await manager.recordMcpActivity({ ...fulltext, callId: "c".repeat(32) });
  await observe("file", "open", 9);
  tick(1);
  assert.equal(
    (await manager.getMcpActivities({ to: at + 6 }))[0].openedAfter,
    false,
  );
  assert.equal(
    (await manager.getMcpActivities({ to: at + 7 }))[0].openedAfter,
    true,
  );
  assert.equal(
    (await manager.getMcpActivities({ to: at + 8 }))[0].openedAfter,
    false,
  );
  assert.equal(
    (await manager.getMcpActivities({ to: at + 9 }))[0].openedAfter,
    true,
  );
});

test("MCP queries exclude feed libraries and current collection members, even before local tracking", async (t) => {
  const { manager, setExcluded } = await setup(t, '["library:1:key:PAPER001"]');
  await manager.recordMcpActivity(search);
  await manager.recordMcpActivity(fulltext);
  await manager.recordMcpActivity({
    ...fulltext,
    libraryId: 2,
    callId: "c".repeat(32),
  });
  await manager.recordMcpActivity({
    ...fulltext,
    libraryId: 3,
    callId: "d".repeat(32),
  });
  assert.deepEqual(
    Array.from(await manager.getMcpActivities(), (r) => [
      r.libraryId,
      r.itemKey,
    ]),
    [
      [2, fulltext.itemKey],
      [1, null],
    ],
  );
  assert.equal((await manager.getActivitySummary()).today, 2);
  setExcluded("");
  assert.equal((await manager.getActivitySummary()).today, 3);
  setExcluded('["library:1:key:PAPER001","library:2:key:PAPER001"]');
  assert.equal((await manager.getActivitySummary()).today, 1);
});

test("cross-library calls survive scope exclusions without exposing or matching an ambiguous item key", async (t) => {
  const { db, manager, tick } = await setup(t, '["library:1:key:PAPER001"]');
  await manager.recordMcpActivity({ ...search, libraryId: null });
  await manager.recordMcpActivity({ ...fulltext, libraryId: null });
  const article = {
    libraryID: 1,
    localID: 41,
    key: fulltext.itemKey,
    itemType: "journalArticle",
    article: {},
    title: "Excluded paper",
  };
  await manager.logActivity({
    subject: article,
    article,
    sourceType: "file",
    event: "open",
    sourceID: "reader",
    timestamp: tick(1),
  });
  const rows = await manager.getMcpActivities();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].resultCount, 100);
  for (const row of rows) {
    assert.equal(row.libraryId, null);
    assert.equal(row.itemKey, null);
    assert.equal(row.articleId, null);
    assert.equal(row.articleTitle, null);
    assert.equal(row.openedAfter, false);
  }
  assert.equal(
    (await db.queryAsync("SELECT count(item_key) AS n FROM mcp_activities"))[0]
      .n,
    0,
  );
});

test("connector status exposes only the last receipt per client, independent of timeline dates", async (t) => {
  const { manager, tick } = await setup(t);
  assert.equal((await manager.getMcpConnectorStatus()).length, 0);
  await manager.recordMcpActivity(search);
  tick(500);
  await manager.recordMcpActivity({ ...search, client: "cursor" });
  tick(500);
  await manager.recordMcpActivity(fulltext);
  tick(500);
  await manager.recordMcpActivity({ ...search, client: "cursor" });
  const status = await manager.getMcpConnectorStatus();
  assert.deepEqual(
    Array.from(status, (r) => ({ ...r })),
    [
      { client: "codex", lastReceived: at + 1000 },
      { client: "cursor", lastReceived: at + 500 },
    ],
  );
});

function openPaper(manager, timestamp, libraryID = 1, event = "open") {
  const article = {
    key: fulltext.itemKey,
    libraryID,
    localID: 40 + libraryID,
    title: "Paper " + libraryID,
    itemType: "journalArticle",
    collectionIDs: [8],
    tags: [{ tag: "research", type: 1 }],
    article: {},
  };
  return manager.logActivity({
    article,
    subject: article,
    sourceType: "file",
    event,
    sourceID: "reader",
    timestamp,
  });
}

test("same-second MCP calls keep their receipt order through paging, session collapse and research history", async (t) => {
  const { manager, tick } = await setup(t);
  const model = (await import("../src/dashboard/model.mjs")).default;
  await openPaper(manager, at);
  await manager.recordMcpActivity(search);
  tick(300);
  await manager.recordMcpActivity(fulltext);
  await manager.recordMcpActivity({ ...fulltext, client: "cursor" });
  // A later insert can have an earlier receipt time, e.g. after a clock adjustment.
  tick(-100);
  await manager.recordMcpActivity({ ...search, client: "cursor" });
  tick(200);
  const ids = (rows) => Array.from(rows, (row) => row.id);
  assert.deepEqual(ids(await manager.getMcpActivities()), [3, 2, 4, 1]);
  for (const actor of ["ai", "all"]) {
    const expected = actor === "ai" ? [-3, -2, -4, -1] : [1, -3, -2, -4, -1];
    const rows = await manager.getDashboardActivitiesPage({ actor });
    assert.deepEqual(ids(rows), expected);
    assert.deepEqual(
      ids(
        await manager.getDashboardActivitiesPage({
          actor,
          offset: 1,
          limit: 2,
        }),
      ),
      expected.slice(1, 3),
    );
    const effective = model.effectiveRows(rows);
    assert.deepEqual(ids(effective).reverse(), expected);
    assert.deepEqual(ids(model.filterActivities(effective)), expected);
    assert.deepEqual(
      ids(await manager.getResearchMetrics({ actor })).reverse(),
      expected,
    );
  }
});

test("dashboard actors share pagination, stable IDs, details, tags and the first later open", async (t) => {
  const { manager, tick } = await setup(t);
  await openPaper(manager, at - 1000);
  await manager.recordMcpActivity(search);
  tick(1000);
  await manager.recordMcpActivity(fulltext);
  await openPaper(manager, tick(1000));
  await openPaper(manager, tick(1000));
  const ids = (rows) => Array.from(rows, (row) => row.id);
  assert.deepEqual(ids(await manager.getDashboardActivities()), [3, 2, 1]);
  const all = await manager.getDashboardActivities({ actor: "all" });
  assert.deepEqual(ids(all), [3, 2, -2, -1, 1]);
  assert.equal(all[0].actor, "human");
  assert.equal(await manager.countDashboardActivities({ actor: "all" }), 5);
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 2);
  assert.equal(await manager.countDashboardActivities(), 3);
  const range = { from: at, to: at + 2000, actor: "all" };
  assert.equal(await manager.countDashboardActivities(range), 3);
  assert.deepEqual(
    ids(
      await manager.getDashboardActivitiesPage({
        ...range,
        offset: 1,
        limit: 2,
      }),
    ),
    [-2, -1],
  );
  const [row, lookup] = await manager.getDashboardActivitiesPage({
    actor: "ai",
  });
  assert.equal(row.actor, "ai");
  assert.equal(row.type, "mcp");
  assert.equal(row.event, "fulltext");
  assert.equal(row.activityType, "mcp_fulltext");
  assert.equal(row.client, fulltext.client);
  assert.equal(row.tool, fulltext.tool);
  assert.equal(row.articleKey, fulltext.itemKey);
  assert.equal(row.articleId, 41);
  assert.equal(row.articleTitle, "Paper 1");
  assert.equal(row.openedAfter, true);
  assert.equal(row.firstOpenedAt, at + 2000);
  assert.equal(row.collectionIds, "[8]");
  assert.equal(
    JSON.stringify(row.subjectTags),
    '[{"tag":"research","type":1}]',
  );
  assert.equal(lookup.resultCount, 100);
  assert.equal(lookup.firstOpenedAt, null);
  assert.equal(lookup.articleKey, null);
  const [beforeOpen] = await manager.getDashboardActivitiesPage({
    actor: "ai",
    to: at + 1999,
    limit: 1,
  });
  assert.equal(beforeOpen.openedAfter, false);
  assert.equal(beforeOpen.firstOpenedAt, null);
  const details = await manager.getDashboardDetails([-2, 1, 3, -800]);
  assert.deepEqual(ids(details), [3, -2, 1]);
  assert.deepEqual(details[1], row);
  assert.ok(!("firstOpenedAt" in (await manager.getMcpActivities())[0]));
  await assert.rejects(manager.getDashboardDetails([0]), /IDs/);
  await assert.rejects(
    manager.getDashboardActivitiesPage({ actor: "ai", limit: -1 }),
    /pagination/,
  );
});

test("actor history unions distinct effective days and applies library, feed and collection scope before pagination", async (t) => {
  const { manager, tick } = await setup(t, '["library:1:key:PAPER001"]');
  const day = 86400000;
  await openPaper(manager, at - 2 * day, 2);
  await openPaper(manager, at - day);
  await manager.recordMcpActivity(fulltext);
  await manager.recordMcpActivity({
    ...fulltext,
    client: "cursor",
    libraryId: 3,
  });
  tick(day);
  await manager.recordMcpActivity({
    ...fulltext,
    client: "proxy",
    libraryId: 2,
  });
  await openPaper(manager, tick(1000), 2);
  tick(day);
  await manager.recordMcpActivity(search);
  tick(day);
  await manager.recordMcpActivity({
    ...search,
    client: "cursor",
    libraryId: null,
  });
  const history = async (actor, scope = "all", group = null) => ({
    ...(await manager.getActivityHistory(scope, group, actor)),
  });
  assert.deepEqual(await history("human"), {
    activeDays: 2,
    first: "2026-01-13",
  });
  assert.deepEqual(await history("ai"), { activeDays: 3, first: "2026-01-16" });
  assert.deepEqual(await history("all"), {
    activeDays: 4,
    first: "2026-01-13",
  });
  assert.deepEqual(await history("ai", "personal"), {
    activeDays: 1,
    first: "2026-01-17",
  });
  assert.deepEqual(await history("all", "collaborative", "2"), {
    activeDays: 2,
    first: "2026-01-13",
  });
  assert.deepEqual(await history("ai", "collaborative", 3), {
    activeDays: 0,
    first: null,
  });
  assert.equal(await manager.countDashboardActivities({ actor: "all" }), 5);
  assert.equal((await manager.getDashboardDetails([-1, -2, 2])).length, 0);
  assert.equal(
    (
      await manager.getDashboardActivitiesPage({
        actor: "ai",
        offset: 2,
        limit: 1,
      })
    )[0].id,
    -3,
  );
  const widget = await manager.getActivitySummary(new Date(at + 4 * day));
  assert.equal(widget.days, 4);
  assert.equal(widget.total, 5);
  assert.equal(widget.today, 0);
  assert.equal(widget.streak, 3);
  assert.equal((await history("human")).activeDays, 2);
});

test("title-bar counts update on AI receipts, including same-millisecond writes, without changing human history", async (t) => {
  const { manager, tick } = await setup(t);
  const day = 86400000;
  assert.equal((await manager.getActivitySummary()).total, 0);
  await manager.recordMcpActivity(search);
  assert.equal((await manager.getActivitySummary()).today, 1);
  assert.equal(await manager.recordMcpActivity(search), false);
  assert.equal((await manager.getActivitySummary()).today, 1);
  tick(day);
  await manager.recordMcpActivity({
    ...search,
    client: "local-api",
    libraryId: null,
  });
  const callsOnly = await manager.getActivitySummary();
  assert.equal(callsOnly.total, 2);
  assert.equal(callsOnly.streak, 2);
  assert.equal((await manager.getActivityHistory()).activeDays, 0);
  await openPaper(manager, tick(1000));
  const summary = await manager.getActivitySummary();
  assert.equal(summary.today, 2);
  assert.equal(summary.week, 3);
  assert.equal(summary.month, 3);
  assert.equal(summary.total, 3);
  assert.equal(summary.streak, 2);
  assert.equal(summary.days, 2);
  assert.equal(summary.lastDay, "2026-01-16");
  assert.deepEqual(
    Array.from(summary.days7, (d) => d.count),
    [0, 0, 0, 0, 0, 1, 2],
  );
  assert.equal((await manager.getActivityHistory()).activeDays, 1);
  assert.equal((await manager.getActivitySummary(new Date(at - 1))).total, 0);
  assert.equal((await manager.getActivitySummary(new Date(at))).total, 1);
  assert.equal((await manager.getActivitySummary()).total, 3);
  tick(6 * day);
  assert.equal((await manager.getActivitySummary()).week, 2);
  tick(23 * day);
  assert.equal((await manager.getActivitySummary()).month, 2);
});

test("actor metrics preserve human reading sessions and the widget matches All without changing reports", async (t) => {
  const { db, manager, tick } = await setup(t);
  const { readMetricRows } = loadTS("src/modules/db/dashboard.ts");
  let invalidations = 0;
  manager.badgeCache.invalidate = () => invalidations++;
  await manager.recordMcpActivity(fulltext);
  await manager.recordMcpActivity(fulltext);
  assert.equal(invalidations, 1);
  await openPaper(manager, tick(1000));
  await openPaper(manager, tick(1000), 1, "pageChange");
  tick(1000);
  await manager.recordMcpActivity({ ...search, libraryId: null });
  const rows = await readMetricRows(db, { actor: "all", to: at + 3000 });
  assert.deepEqual(
    Array.from(rows, (r) => [r.id, r.actor, r.activityType]),
    [
      [-1, "ai", "mcp_fulltext"],
      [1, "human", "open_file"],
      [-2, "ai", "mcp_search"],
    ],
  );
  assert.equal(rows[0].articleId, rows[1].articleId);
  assert.equal(rows[0].articleKey, fulltext.itemKey);
  assert.equal(rows[1].articleKey, fulltext.itemKey);
  assert.equal(
    (await readMetricRows(db, { actor: "ai", libraryId: 1 })).length,
    1,
  );
  assert.equal(
    (await readMetricRows(db, { actor: "ai", libraryId: 2 })).length,
    0,
  );
  assert.equal(
    (await readMetricRows(db, { actor: "ai", from: at + 1 })).length,
    1,
  );
  assert.equal((await readMetricRows(db, { actor: "ai" }, [1])).length, 1);
  assert.equal(
    (
      await readMetricRows(db, {
        actor: "all",
        excludedItems: '["library:1:key:PAPER001"]',
      })
    ).length,
    1,
  );
  const summary = await manager.getDashboardSummary({ actor: "all" });
  assert.equal(summary.total, 3);
  assert.equal(summary.articles, 1);
  assert.equal(summary.daily[0].ai, 2);
  assert.equal(summary.ai, 2);
  assert.equal(summary.reading, 1);
  assert.equal((await manager.getDashboardSummary()).total, 1);
  assert.equal(
    (await manager.getActivitySummary(new Date(at + 3000))).total,
    summary.total,
  );
});

test("one call links each paper once, keeps return order and cannot be extended by replay", async (t) => {
  const { manager, db, tick } = await setup(t);
  const paper = { libraryId: 1, itemKey: "PAPER001" };
  const other = { libraryId: 2, itemKey: "PAPER001" };
  const missing = { libraryId: 1, itemKey: "PAPER002" };
  const input = {
    ...search,
    libraryId: null,
    resultCount: 4,
    articles: [other, missing, paper, { ...other, title: "secret" }],
  };
  await openPaper(manager, at - 1000, 2);
  assert.equal(await manager.recordMcpActivity(input), true);
  assert.equal(
    await manager.recordMcpActivity({
      ...input,
      articles: [{ ...paper, itemKey: "DIFFER01" }],
    }),
    false,
  );
  const [first] = await manager.getMcpActivities();
  assert.equal(first.itemKey, null);
  assert.equal(first.resultCount, 4);
  const keys = (row) =>
    Array.from(row.linkedArticles, (a) => [a.libraryId, a.articleKey]);
  assert.deepEqual(keys(first), [
    [2, "PAPER001"],
    [1, "PAPER002"],
    [1, "PAPER001"],
  ]);
  assert.equal(first.linkedArticles[0].articleTitle, "Paper 2");
  assert.equal(first.linkedArticles[1].articleTitle, null);
  assert.equal(first.linkedArticles[2].articleId, null);
  assert.equal(first.linkedArticles[0].collectionIds, "[8]");
  assert.equal(
    JSON.stringify(first.linkedArticles[0].subjectTags),
    '[{"tag":"research","type":1}]',
  );
  assert.doesNotMatch(JSON.stringify(first), /secret/);
  await openPaper(manager, tick(1000));
  assert.equal((await manager.getActivitySummary()).total, 3);
  assert.equal(await manager.countDashboardActivities({ actor: "all" }), 3);
  const [paged] = await manager.getDashboardActivitiesPage({
    actor: "all",
    offset: 1,
    limit: 1,
  });
  assert.equal(paged.id, -1);
  assert.deepEqual(keys(paged), keys(first));
  assert.equal(paged.linkedArticles[2].articleId, 41);
  assert.equal(paged.linkedArticles[2].firstOpenedAt, at + 1000);
  assert.equal(paged.linkedArticles[0].firstOpenedAt, null);
  const [older] = await manager.getDashboardActivitiesPage({
    actor: "ai",
    to: at + 999,
  });
  assert.equal(older.linkedArticles[2].firstOpenedAt, null);
  assert.deepEqual((await manager.getDashboardDetails([-1]))[0], paged);
  const { readMetricRows } = loadTS("src/modules/db/dashboard.ts");
  const rows = await readMetricRows(db, { actor: "all" });
  assert.equal(rows.length, 3);
  assert.deepEqual(keys(rows[1]), keys(first));
  assert.equal(rows[1].linkedArticles[2].articleId, rows[2].articleId);
  const summary = await manager.getDashboardSummary({ actor: "all" });
  assert.equal(summary.total, 3);
  assert.equal(summary.ai, 1);
  assert.equal(summary.articles, 3);
  assert.equal(summary.daily[0].articles, 3);
  assert.equal(
    (await manager.getDashboardSummary({ actor: "ai" })).articles,
    3,
  );
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM mcp_activity_articles"))[0].n,
    3,
  );
  await db.queryAsync("DELETE FROM mcp_activities");
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM mcp_activity_articles"))[0].n,
    0,
  );
});

test("multi-paper exclusions trim matches before paging and hide calls with no visible links", async (t) => {
  const { manager, setExcluded, tick, db } = await setup(t);
  const excluded = JSON.stringify(["library:1:key:PAPER001"]);
  const personal = { libraryId: 1, itemKey: "PAPER001" };
  const group = { libraryId: 2, itemKey: "PAPER001" };
  const feed = { libraryId: 3, itemKey: "PAPER002" };
  await manager.recordMcpActivity({ ...search, resultCount: 0 });
  tick(1000);
  await manager.recordMcpActivity({
    ...fulltext,
    libraryId: null,
    itemKey: undefined,
    articles: [personal, group, feed],
  });
  tick(1000);
  await manager.recordMcpActivity({
    ...search,
    callId: "c".repeat(32),
    articles: [personal, feed],
  });
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 3);
  setExcluded(excluded);
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 2);
  assert.equal((await manager.getActivitySummary()).total, 2);
  const [row] = await manager.getDashboardActivitiesPage({
    actor: "ai",
    limit: 1,
  });
  assert.equal(row.id, -2);
  assert.equal(row.linkedArticles.length, 1);
  assert.equal(row.linkedArticles[0].libraryId, 2);
  assert.equal((await manager.getMcpActivities())[0].linkedArticles.length, 1);
  assert.equal((await manager.getDashboardDetails([-3])).length, 0);
  const { readMetricRows } = loadTS("src/modules/db/dashboard.ts");
  const scoped = await readMetricRows(db, { actor: "ai", libraryId: 2 });
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].linkedArticles.length, 1);
  assert.equal(scoped[0].linkedArticles[0].libraryId, 2);
  assert.equal(
    (await manager.getActivityHistory("collaborative", 2, "ai")).activeDays,
    1,
  );
  setExcluded(
    JSON.stringify(["library:1:key:PAPER001", "library:2:key:PAPER001"]),
  );
  assert.equal(
    (await manager.getActivityHistory("collaborative", 2, "ai")).activeDays,
    0,
  );
  assert.equal((await manager.getMcpActivities()).length, 1);
  assert.equal((await manager.getMcpActivities())[0].resultCount, 0);
});

test("batch persistence is atomic and does not exceed SQLite's parameter limit", async (t) => {
  const { db, manager } = await setup(t);
  const articles = Array.from({ length: 1200 }, (_, i) => ({
    libraryId: 1,
    itemKey: String(i).padStart(8, "0"),
  }));
  await db.queryAsync(
    "CREATE TRIGGER fail_link BEFORE INSERT ON mcp_activity_articles WHEN NEW.position=2 BEGIN SELECT RAISE(ABORT,'write failed'); END",
  );
  await assert.rejects(
    manager.recordMcpActivity({ ...search, articles }),
    /write failed/,
  );
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 0);
  await db.queryAsync("DROP TRIGGER fail_link");
  assert.equal(await manager.recordMcpActivity({ ...search, articles }), true);
  const [row] = await manager.getDashboardActivitiesPage({ actor: "ai" });
  assert.equal(row.linkedArticles.length, 1200);
  assert.equal(row.linkedArticles[1199].articleKey, "00001199");
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 1);
});

test("adding multi-paper storage retains old unlinked searches and single-paper calls", async (t) => {
  const { db, manager } = await setup(t);
  await manager.recordMcpActivity(search);
  await manager.recordMcpActivity(fulltext);
  const before = await manager.getMcpActivities();
  await db.queryAsync("DROP TABLE mcp_activity_articles");
  await db.queryAsync(
    "DELETE FROM feature_migrations WHERE id='2026-12-mcp-activity-articles'",
  );
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  assert.deepEqual(await manager.getMcpActivities(), before);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM mcp_activity_articles"))[0].n,
    0,
  );
});

test("adding the optional local agent preserves historical calls and links and can safely reapply", async (t) => {
  const { db, manager } = await setup(t);
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await manager.recordMcpActivity({
    ...search,
    client: "local-api",
    articles: [{ libraryId: 1, itemKey: "PAPER001" }],
  });
  await manager.recordMcpActivity(fulltext);
  const before = await manager.getMcpActivities();
  await db.queryAsync("ALTER TABLE mcp_activities DROP COLUMN agent");
  const removeMarker = () =>
    db.queryAsync(
      "DELETE FROM feature_migrations WHERE id='2026-12-mcp-local-agent'",
    );
  await removeMarker();
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  assert.deepEqual(await manager.getMcpActivities(), before);
  assert.equal(
    (await db.queryAsync("SELECT count(agent) n FROM mcp_activities"))[0].n,
    0,
  );
  await manager.recordMcpActivity({
    ...fulltext,
    client: "local-api",
    agent: "cursor",
  });
  await removeMarker();
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.equal(db.backups, 2);
  assert.equal((await manager.getMcpActivities())[0].agent, "cursor");
});

test("MCP service receipts, dashboard calls and article attention stay distinct across agents", async (t) => {
  const { db, manager, tick, setExcluded } = await setup(t);
  const { readMetricRows } = loadTS("src/modules/db/dashboard.ts");
  const model = (await import("../src/dashboard/model.mjs")).default;
  const first = { libraryId: 1, itemKey: "PAPER001" };
  const second = { libraryId: 2, itemKey: "PAPER001" };
  const lookup = {
    ...search,
    service: "zotseek",
    tool: "search",
    resultCount: 4,
    libraryId: null,
    articles: [first, first, second, first],
  };
  assert.equal(await manager.recordMcpActivity(lookup), true);
  tick(1000);
  assert.equal(
    await manager.recordMcpActivity({
      ...fulltext,
      service: "cookjohn",
      tool: "get_content",
    }),
    true,
  );
  tick(1000);
  assert.equal(
    await manager.recordMcpActivity({
      ...lookup,
      client: "cursor",
      articles: [second],
      resultCount: 1,
    }),
    true,
  );
  tick(1000);
  assert.equal(
    await manager.recordMcpActivity({
      ...lookup,
      service: "cookjohn",
    }),
    false,
    "A changed service cannot bypass a repeated call ID",
  );
  const expected = [
    { service: "cookjohn", calls: 1, lastAt: at + 1000 },
    { service: "zotseek", calls: 2, lastAt: at + 2000 },
  ];
  const serviceStats = async () =>
    Array.from(await manager.getMcpServiceStats(), (row) => ({ ...row }));
  assert.deepEqual(await serviceStats(), expected);
  const summary = await manager.getDashboardSummary({ actor: "all" });
  assert.equal(summary.total, 3);
  assert.equal(summary.ai, 3);
  assert.equal(summary.articles, 2);
  assert.equal(summary.daily[0].ai, 3);
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 3);
  const page = await manager.getDashboardActivitiesPage({ actor: "all" });
  for (const rows of [
    await manager.getMcpActivities(),
    page,
    await manager.getDashboardDetails([-1, -2, -3]),
    await readMetricRows(db, { actor: "ai", to: at + 3000 }),
  ]) {
    assert.deepEqual(
      Array.from(rows, (row) => [
        Math.abs(row.id),
        row.client,
        row.service,
      ]).sort(),
      [
        [1, "codex", "zotseek"],
        [2, "codex", "cookjohn"],
        [3, "cursor", "zotseek"],
      ],
    );
  }
  assert.deepEqual(
    [...model.clientActivityCounts(page)],
    [
      ["codex", 2],
      ["cursor", 1],
    ],
  );
  assert.deepEqual(
    model
      .rankArticles(page)
      .map((r) => [r.id, r.count, r.ai])
      .sort(),
    [
      ["1:PAPER001", 2, 2],
      ["2:PAPER001", 2, 2],
    ],
  );
  setExcluded(JSON.stringify(["library:1:key:PAPER001"]));
  assert.equal(await manager.countDashboardActivities({ actor: "ai" }), 2);
  assert.deepEqual(
    await serviceStats(),
    expected,
    "connector history is independent of the dashboard filters",
  );
});

test("MCP service migration leaves historical calls unlabelled and tolerates retries", async (t) => {
  const { db, manager, tick } = await setup(t);
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  const { MCP_SERVICES, isMcpService } = loadTS("src/modules/db/mcp.ts");
  for (const service of MCP_SERVICES) assert.equal(isMcpService(service), true);
  for (const service of [null, "zotero", "ZotSeek", ["beaver"], "PRIVATE"])
    assert.equal(isMcpService(service), false);
  await manager.recordMcpActivity({
    ...search,
    tool: "zotero_search_items",
    articles: [{ libraryId: 1, itemKey: "PAPER001" }],
  });
  await manager.recordMcpActivity({
    ...fulltext,
    client: "local-api",
    agent: "codex",
  });
  const before = await manager.getMcpActivities();
  await db.queryAsync("DROP INDEX mcp_activities_service_time");
  await db.queryAsync("ALTER TABLE mcp_activities DROP COLUMN service");
  const removeMarker = () =>
    db.queryAsync(
      "DELETE FROM feature_migrations WHERE id='2026-12-mcp-service'",
    );
  await removeMarker();
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  assert.deepEqual(await manager.getMcpActivities(), before);
  assert.equal((await manager.getMcpServiceStats()).length, 0);
  tick(1000);
  await manager.recordMcpActivity({
    ...search,
    client: "local-api",
    agent: "codex",
    service: "beaver",
  });
  await manager.recordMcpActivity({ ...fulltext, service: "PRIVATE" });
  await manager.recordMcpActivity({
    ...search,
    client: "proxy",
    service: "beaver",
    tool: "list_items",
  });
  await removeMarker();
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.equal(db.backups, 2);
  assert.deepEqual(
    (await db.queryAsync("SELECT service FROM mcp_activities ORDER BY id")).map(
      (r) => r.service,
    ),
    [null, null, null, null, "beaver"],
  );
  assert.deepEqual(
    Array.from(await manager.getMcpServiceStats(), (r) => ({ ...r })),
    [{ service: "beaver", calls: 1, lastAt: at + 1000 }],
  );
});

test("built-in calls count once per returned paper without marking third-party pairing healthy", async (t) => {
  const { manager, tick } = await setup(t);
  const native = {
    ...search,
    service: "zotracer",
    tool: "search_papers",
    resultCount: 3,
    articles: ["PAPER001", "PAPER001", "PAPER002"].map((itemKey) => ({
      itemKey,
      libraryId: 1,
    })),
  };
  assert.equal(await manager.recordMcpActivity(native), true);
  assert.equal(await manager.recordMcpActivity(native), false);
  assert.equal((await manager.getMcpConnectorStatus()).length, 0);
  const summary = await manager.getDashboardSummary({ actor: "all" });
  assert.equal(summary.ai, 1);
  assert.equal(summary.articles, 2);
  const [row] = await manager.getDashboardActivitiesPage({ actor: "all" });
  assert.equal(row.service, "zotracer");
  assert.equal(row.linkedArticles.length, 2);
  tick(1000);
  await manager.recordMcpActivity({
    ...fulltext,
    service: "beaver",
    tool: "read_attachment",
    action: "pages",
  });
  const [recent] = await manager.getMcpConnectorStatus();
  tick(1000);
  await manager.recordMcpActivity({ ...native, callId: "c".repeat(32) });
  assert.equal(
    (await manager.getMcpConnectorStatus())[0].lastReceived,
    recent.lastReceived,
  );
  assert.deepEqual(
    Array.from(await manager.getMcpServiceStats(), (r) => [r.service, r.calls]),
    [
      ["beaver", 1],
      ["zotracer", 2],
    ],
  );
});

test("auxiliary calls stay in the timeline and connector totals without affecting research metrics", async (t) => {
  const { manager, db, tick } = await setup(t);
  const auxiliary = {
    ...search,
    action: "auxiliary",
    service: "beaver",
    tool: "list_tags",
    itemKey: "PAPER001",
    articles: [{ libraryId: 1, itemKey: "PAPER001" }],
  };
  const options = { actor: "all" };
  assert.equal(await manager.recordMcpActivity(auxiliary), true);
  assert.equal(await manager.recordMcpActivity(auxiliary), false);
  assert.equal((await manager.getDashboardSummary(options)).total, 0);
  assert.equal((await manager.getActivitySummary()).today, 0);
  assert.equal(
    (await manager.getActivityHistory("all", null, "ai")).activeDays,
    0,
  );
  assert.equal(await manager.countDashboardActivities(options), 1);
  const [row] = await manager.getDashboardActivitiesPage(options);
  assert.equal(row.activityType, "mcp_auxiliary");
  assert.equal(row.itemKey, null);
  assert.equal(row.articleId, null);
  assert.equal(row.resultCount, null);
  assert.equal(row.linkedArticles, undefined);
  assert.equal(
    (await manager.getDashboardDetails([row.id]))[0].tool,
    "list_tags",
  );
  assert.equal(
    (await db.queryAsync("SELECT * FROM mcp_activity_articles")).length,
    0,
  );
  assert.equal((await manager.getMcpConnectorStatus())[0].lastReceived, at);
  tick(86400000);
  await manager.recordMcpActivity({
    ...fulltext,
    service: "beaver",
    tool: "read_attachment",
    action: "pages",
  });
  const stats = await manager.getMcpServiceStats();
  assert.deepEqual(
    { ...stats[0] },
    { service: "beaver", calls: 2, auxiliary: 1, lastAt: at + 86400000 },
  );
  assert.equal((await manager.getActivitySummary()).total, 1);
  assert.equal(
    (await manager.getActivityHistory("all", null, "all")).activeDays,
    1,
  );
  const summary = await manager.getDashboardSummary(options);
  assert.equal(summary.total, 1);
  assert.equal(summary.ai, 1);
  assert.equal(summary.daily.length, 1);
  assert.equal(await manager.countDashboardActivities(options), 2);
  assert.equal(
    (
      await manager.getDashboardActivitiesPage({
        ...options,
        offset: 1,
        limit: 1,
      })
    )[0].id,
    row.id,
  );
});

test("legacy local navigation and file URLs are reclassified on read without rewriting history or attributing papers", async (t) => {
  const { manager, db } = await setup(t);
  const { readMetricRows } = loadTS("src/modules/db/dashboard.ts");
  for (const tool of [
    "list_tags",
    "list_collections",
    "list_groups",
    "get_file_url",
  ]) {
    await db.queryAsync(
      "INSERT INTO mcp_activities(occurred_at,timestamp,client,agent,call_id,tool,action,library_id,item_key,result_count) VALUES(?,?,'local-api','codex',?,?,?,1,?,9)",
      [
        at,
        "2026-01-15 09:30:05",
        tool,
        tool,
        tool === "get_file_url" ? "metadata" : "search",
        tool === "get_file_url" ? "PAPER001" : null,
      ],
    );
  }
  assert.equal((await manager.getActivitySummary()).total, 0);
  assert.equal((await readMetricRows(db, { actor: "ai", to: at })).length, 0);
  for (const rows of [
    await manager.getDashboardActivitiesPage({ actor: "all" }),
    await manager.getMcpActivities(),
  ]) {
    assert.equal(rows.length, 4);
    for (const row of rows) {
      assert.equal(row.action, "auxiliary");
      assert.equal(row.itemKey, null);
      assert.equal(row.resultCount, null);
      assert.equal(row.articleId, null);
      assert.equal(row.agent, "codex");
    }
  }
  assert.equal(
    (
      await db.queryAsync(
        "SELECT COUNT(*) AS n FROM mcp_activities WHERE action='auxiliary'",
      )
    )[0].n,
    0,
  );
  await manager.recordMcpActivity({
    ...search,
    client: "local-api",
    tool: "list_collection_items",
  });
  assert.equal((await manager.getActivitySummary()).total, 1);
});

test("local connector totals include auxiliary calls only on request", async (t) => {
  const { manager } = await setup(t);
  await manager.recordMcpActivity({
    ...search,
    client: "local-api",
    tool: "list_items",
  });
  await manager.recordMcpActivity({
    ...fulltext,
    client: "local-api",
    tool: "list_tags",
    action: "auxiliary",
  });
  assert.equal((await manager.getMcpServiceStats()).length, 0);
  assert.deepEqual(
    Array.from(
      await manager.getMcpServiceStats({ includeLocal: true }),
      (s) => ({ ...s }),
    ),
    [{ service: "local-api", calls: 2, auxiliary: 1, lastAt: at }],
  );
});
