const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");

const now = +new Date(2026, 4, 6, 17);
const plain = (data) => JSON.parse(JSON.stringify(data));

async function fixture(t) {
  const store = new Connection();
  const titles = [
    "Peer groups",
    "Teaching teams",
    "PRIVATE excluded",
    "PRIVATE removed",
    "PRIVATE hidden",
    "Seminar participation",
    "Review methods",
  ];
  const papers = titles.map((title, index) => ({
    libraryID: 1,
    id: index + 1,
    key: "PAPER00" + (index + 1),
    deleted: index === 3,
    isRegularItem: () => true,
    getField: (name) => (name === "title" ? title : ""),
  }));
  let excluded = "";
  const globals = {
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
        return store;
      },
      Libraries: { userLibraryID: 1, getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
      Items: {
        getIDFromLibraryAndKey: (id, key) =>
          papers.find((p) => p.libraryID === id && p.key === key)?.id,
        getAsync: async (ids) => ids.map((id) => papers[id - 1]),
        loadDataTypes: async () => {},
      },
    },
    __imports: {
      "./collectionScope": {
        ...loadTS("src/modules/collectionScope.ts"),
        excludedItemKeys: async () => excluded,
      },
    },
  };
  const cache = new Map();
  const { DatabaseManager } = loadTS("src/modules/database.ts", globals, cache);
  const { contextTools } = loadTS(
    "src/modules/researchContext.ts",
    globals,
    cache,
  );
  const db = DatabaseManager.getInstance();
  await db.init();
  t.after(() => db.cleanup());
  const ctx = {
    libraryID: 1,
    db,
    radar: db.radar,
    allowed: (p) => p.key !== "PAPER003",
    check() {},
  };
  let call = 0;
  async function record(fields) {
    await db.recordMcpActivity({
      client: "codex",
      callId: (++call).toString(16).padStart(32, "0"),
      libraryId: 1,
      ...fields,
    });
  }
  async function run(name, args = {}) {
    const tool = contextTools.find((t) => t.name === name);
    assert.equal(tool.permission, "context");
    const result = await tool.run(args, ctx);
    assert.deepEqual(Object.keys(result), ["data"]);
    assert.doesNotMatch(JSON.stringify(result.data), /PRIVATE/);
    return plain(result.data);
  }
  return {
    store,
    db,
    ctx,
    run,
    record,
    papers,
    exclude(value) {
      excluded = value;
    },
  };
}

async function seed({ store, db, papers }) {
  for (const p of papers) {
    await store.queryAsync(
      "INSERT INTO items (id,identity_key,zotero_key,library_id,item_type,title) VALUES (?,?,?,1,'journalArticle','PRIVATE old title')",
      [p.id, "library:1:key:" + p.key, p.key],
    );
    await store.queryAsync("INSERT INTO articles (item_id) VALUES (?)", [p.id]);
  }
  let id = 0;
  async function event(item, time, kind = "open", visible = 1) {
    id++;
    const stamp = "2026-05-" + time + ":00";
    await store.queryAsync(
      "INSERT INTO activities (id,timestamp,recorded_at,event_type,article_id,source_type,source_event,source_id,details_json,visible) VALUES (?,?,?,'file_open',?,'file',?,?,'{}',?)",
      [
        id,
        stamp,
        +new Date(stamp.replace(" ", "T")),
        item,
        kind,
        String(id),
        visible,
      ],
    );
  }
  await event(1, "05 10:00");
  await event(1, "05 10:01", "pageChange");
  await event(1, "05 10:02", "pageChange");
  await event(2, "06 09:30");
  await event(5, "06 10:00", "open", 0);
  await event(3, "06 11:00");
  await event(4, "06 12:00");
  await db.recordMcpActivity({
    client: "codex",
    callId: "a".repeat(32),
    tool: "search_items",
    action: "search",
    libraryId: null,
    articles: [
      ...papers.slice(0, 4).map((p) => ({ libraryId: 1, itemKey: p.key })),
      { libraryId: 1, itemKey: "PAPER001" },
      { libraryId: 2, itemKey: "PAPER005" },
    ],
  });
}

test("research tools use dashboard focus and session rules while filtering live identities and mixed-library batches", async (t) => {
  const f = await fixture(t);
  const { run, store, exclude } = f;
  await seed(f);
  const writes = () =>
    store.sqlite.prepare("SELECT total_changes() AS n").get().n;
  const before = writes();
  const focus = await run("get_top_focus");
  assert.equal(
    focus.items[0].zoteroUrl,
    "zotero://select/library/items/PAPER001",
  );
  assert.deepEqual(
    focus.items.map((p) => [
      p.itemKey,
      p.title,
      p.count,
      p.focusScore,
      p.reading,
      p.ai,
    ]),
    [
      ["PAPER001", "Peer groups", 2, 2.2, 1, 1],
      ["PAPER002", "Teaching teams", 2, 2, 1, 1],
    ],
  );
  assert.equal(
    (await run("get_top_focus", { actor: "human", query: "PEER" })).items[0]
      .focusScore,
    1.2,
  );
  const timeline = await run("get_research_activity", { actor: "ai" });
  assert.equal(timeline.total, 1);
  assert.equal(timeline.items[0].agent, "codex");
  assert.equal(timeline.items[0].paperCount, 2);
  const recent = await run("get_recent_reading", { limit: 1 });
  assert.equal(recent.total, 2);
  assert.equal(recent.nextOffset, 1);
  assert.equal(recent.items[0].itemKey, "PAPER002");
  const next = await run("get_recent_reading", { offset: 1, limit: 1 });
  assert.equal(next.items[0].itemKey, "PAPER001");
  assert.equal(next.nextOffset, null);
  const history = await run("get_reading_history", {
    itemKey: "PAPER001",
    days: 1,
    endDate: "2026-05-05",
  });
  assert.equal(history.total, 1);
  assert.equal(history.items[0].timestamp, "2026-05-05 10:00:00");
  assert.equal(
    (await run("get_reading_history", { itemKey: "PAPER001", days: 1 })).total,
    0,
  );
  exclude('["library:1:key:PAPER001"]');
  const combined = await run("get_research_context");
  assert.equal(combined.topFocus.total, 1);
  assert.equal(combined.recentReading.total, 1);
  assert.equal(combined.topFocus.items[0].itemKey, "PAPER002");
  assert.equal(combined.profile.cached, false);
  assert.equal(combined.radar.day, null);
  assert.equal(writes(), before);
});

test("auxiliary history reads and library navigation do not feed research history or rankings", async (t) => {
  const { run, record } = await fixture(t);
  await record({
    service: "zotracer",
    tool: "get_paper",
    action: "metadata",
    itemKey: "PAPER001",
  });
  const before = await run("get_research_context");
  const history = await run("get_research_activity", { actor: "ai" });
  assert.equal(history.total, 1);
  await record({
    service: "zotracer",
    tool: "get_research_activity",
    action: "auxiliary",
  });
  await record({
    service: "beaver",
    tool: "list_collections",
    action: "auxiliary",
  });
  assert.deepEqual(
    await run("get_research_activity", { actor: "ai" }),
    history,
  );
  assert.deepEqual(await run("get_research_context"), before);
});

test("AI activity returns only scoped paper counts and known MCP labels", async (t) => {
  const { record, run, exclude, papers } = await fixture(t);
  exclude('["library:1:key:PAPER005"]');
  await record({
    service: "beaver",
    tool: "list_items",
    action: "search",
    libraryId: null,
    articles: [
      ...papers.map((p) => ({ libraryId: 1, itemKey: p.key })),
      { libraryId: 2, itemKey: "PAPER001" },
    ],
    resultCount: 957,
  });
  await record({
    service: "zotracer",
    tool: "get_paper",
    action: "metadata",
    itemKey: "PAPER002",
    resultCount: 1,
  });
  const history = await run("get_research_activity", { actor: "ai" });
  assert.equal(history.total, 2);
  assert.doesNotMatch(JSON.stringify(history), /957|resultCount|callId/);
  const search = history.items.find((row) => row.activityType === "mcp_search");
  assert.equal(search.service, "beaver");
  assert.equal(search.tool, "list_items");
  assert.equal(search.paperCount, 4);
  assert.equal(search.papers.length, 3);
  const detail = history.items.find(
    (row) => row.activityType === "mcp_metadata",
  );
  assert.equal(detail.service, "zotracer");
  assert.equal(detail.tool, "get_paper");
  assert.ok(!("createdCount" in detail));
  const filtered = await run("get_research_activity", { query: "peer" });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].paperCount, 1);
  assert.equal(filtered.items[0].papers[0].itemKey, "PAPER001");
});

test("activity hides unrecognized historical actions and contradictory tool labels", async (t) => {
  const { record, run } = await fixture(t);
  for (const fields of [
    { service: "beaver", tool: "list_items", action: "PRIVATE query" },
    { service: "zotracer", tool: "save_note", action: "search" },
    { service: "zotracer", tool: "get_paper", action: "write" },
    { service: "zotracer", tool: "get_paper", action: "fulltext" },
    { service: "zotracer", tool: "search_papers", action: "metadata" },
  ])
    await record({ ...fields, itemKey: "PAPER001" });
  const history = await run("get_research_activity", { actor: "ai" });
  assert.equal(history.total, 5);
  assert.ok(history.items.some((row) => row.activityType === "mcp_unknown"));
  assert.ok(history.items.every((row) => !row.tool));
});

test("annotation receipts count new annotations separately from calls and papers", async (t) => {
  const { record, run, store } = await fixture(t);
  for (const [tool, resultCount] of [
    ["create_highlight_annotations", 13],
    ["create_note_annotations", 12],
  ]) {
    await record({
      service: "beaver",
      tool,
      action: "write",
      itemKey: "PAPER001",
      resultCount,
    });
  }
  const changes = () =>
    store.sqlite.prepare("SELECT total_changes() AS n").get().n;
  const before = changes();
  const result = await run("get_research_activity");
  assert.equal(result.total, 2);
  // Both calls share a millisecond. The later receipt still comes first.
  assert.deepEqual(
    result.items.map((r) => r.createdCount),
    [12, 13],
  );
  assert.ok(
    result.items.every((r) => r.paperCount === 1 && !("resultCount" in r)),
  );
  const focus = await run("get_top_focus", { actor: "ai" });
  assert.equal(focus.items[0].ai, 2);
  assert.equal(focus.items[0].count, 2);
  assert.equal(changes(), before);
});

test("activity omits unknown, unsafe and out-of-scope annotation counts", async (t) => {
  const { record, run } = await fixture(t);
  const unconfirmed = [
    { resultCount: undefined },
    { resultCount: 0 },
    { resultCount: 1.5 },
    { service: undefined },
    {
      client: "local-api",
      agent: "cursor",
      tool: "list_items",
      action: "search",
    },
    { client: "PRIVATE client", service: undefined, tool: "PRIVATE" },
    { tool: "create_note" },
    { itemKey: undefined },
    { action: "search" },
    { tool: "PRIVATE input" },
    { service: "zotracer", tool: "save_note" },
    { service: "zotracer", tool: "PRIVATE query" },
    { service: "PRIVATE service", tool: "PRIVATE token" },
    {
      articles: [
        { libraryId: 1, itemKey: "PAPER001" },
        { libraryId: 2, itemKey: "PAPER002" },
      ],
    },
  ];
  for (const fields of [
    ...unconfirmed,
    { itemKey: "PAPER003" },
    { itemKey: "PAPER004" },
    { libraryId: 2 },
  ]) {
    await record({
      service: "beaver",
      tool: "create_highlight_annotations",
      action: "write",
      itemKey: "PAPER001",
      resultCount: 47,
      ...fields,
    });
  }
  const history = await run("get_research_activity", {
    actor: "ai",
    limit: 20,
  });
  assert.equal(history.total, unconfirmed.length);
  assert.doesNotMatch(JSON.stringify(history), /createdCount|resultCount/);
  const local = history.items.find((row) => row.agent === "cursor");
  assert.ok(local && !local.service && !local.tool);
  assert.ok(history.items.some((row) => row.agent === "unknown"));
  assert.ok(history.items.some((row) => row.agent === "codex" && !row.service));
  assert.ok(history.items.some((r) => r.service === "zotracer" && !r.tool));
  assert.ok(history.items.some((r) => r.service === "beaver" && !r.tool));
});

test("profile snapshots obey the live collection scope and overrides, and saved radar excludes rejected papers without marking anything read", async (t) => {
  const { run, store, exclude } = await fixture(t);
  const scope = hash(JSON.stringify(["shared-profile-v1", 1, "", 30, [], []]));
  const settings = {
    approvedEndpoint: "PRIVATE credentials",
    profileEdits: { core: ["Peer learning"] },
    profileCache: {
      scope,
      profile: {
        updatedAt: now - 1000,
        core: ["PRIVATE replaced"],
        methods: ["Panel study"],
        notes: "PRIVATE",
      },
    },
  };
  await store.queryAsync(
    "INSERT OR REPLACE INTO radar_profiles (id,settings_json) VALUES (1,?)",
    [JSON.stringify(settings)],
  );
  const profile = await run("get_research_profile");
  assert.equal(profile.cached, true);
  assert.deepEqual(profile.methods, ["Panel study"]);
  assert.deepEqual(profile.core, ["Peer learning"]);
  exclude('["library:1:key:PAPER001"]');
  const after = await run("get_research_profile");
  assert.equal(after.cached, false);
  assert.deepEqual(after.methods, []);
  assert.deepEqual(after.core, ["Peer learning"]);
  for (const day of ["2026-05-05", "2026-05-06"]) {
    const issue = {
      day,
      items: ["useful", "dismiss", "less"].map((id) => ({
        id,
        tier: "priority",
        paper: {
          title: id === "useful" ? "Learning networks" : "PRIVATE rejected",
          authors: ["Lin"],
          journal: "Journal",
          date: "2025",
          doi: "10.1234/TEST",
          url: "PRIVATE URL",
          abstract: "PRIVATE abstract",
        },
        references: [{ title: "PRIVATE source" }],
      })),
      model: "PRIVATE model",
    };
    await store.queryAsync(
      "INSERT INTO radar_runs(id,created_at,snapshot_json,unread_without_notification) VALUES (?,?,?,1)",
      ["daily-" + day, now, JSON.stringify(issue)],
    );
  }
  await store.queryAsync(
    "INSERT INTO radar_feedback(entry_id,value,paper_json,updated_at) VALUES ('dismiss','dismiss',NULL,1),('less','dismiss',?,1)",
    [JSON.stringify({ _radarSimilar: true })],
  );
  const radar = await run("get_radar_recommendations");
  assert.equal(radar.day, "2026-05-06");
  assert.equal(radar.items.length, 1);
  assert.equal(radar.items[0].doi, "10.1234/test");
  assert.equal(
    (await run("get_radar_recommendations", { issueOffset: 1 })).day,
    "2026-05-05",
  );
  assert.equal(
    (await run("get_radar_recommendations", { query: "different" })).total,
    0,
  );
  const [r] = await store.queryAsync(
    "SELECT SUM(unread_without_notification) AS unread FROM radar_runs",
  );
  assert.equal(r.unread, 2);
});
test("context parameters fail closed and authorization is rechecked after reads", async (t) => {
  const { run, ctx } = await fixture(t);
  for (const args of [
    { limit: 21 },
    { days: 0 },
    { days: 1.5 },
    { offset: -1 },
    { query: [] },
    { actor: "external" },
    { libraryID: 2 },
    { endDate: "2026-02-30" },
    { endDate: "2026-05-07" },
  ])
    await assert.rejects(run("get_top_focus", args), /Invalid/);
  await assert.rejects(run("get_reading_history", {}), /Invalid/);
  let checks = 0;
  ctx.check = () => {
    if (++checks === 2) throw Error("revoked");
  };
  await assert.rejects(run("get_research_profile"), /revoked/);
});
