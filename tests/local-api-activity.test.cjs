const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");

const base = "/api/users/:userID/";
const group = "/api/groups/:groupID/";
const tick = () => new Promise(setImmediate);
const auxiliaryReads = [
  ["items/trash", "list_trash"],
  ["items/trash/top", "list_trash"],
  ["items/tags", "list_item_tags"],
  ["items/top/tags", "list_item_tags"],
  ["items/trash/tags", "list_item_tags"],
  ["items/trash/top/tags", "list_item_tags"],
  ["collections/:collectionKey/items/tags", "list_item_tags"],
  ["collections/:collectionKey/items/top/tags", "list_item_tags"],
  ["publications/items/tags", "list_item_tags"],
  ["items/:itemKey/file/view/url", "get_file_url"],
  ["collections", "list_collections"],
  ["collections/top", "list_collections"],
  ["groups", "list_groups"],
  ["groups/:groupID", "get_group"],
  ["collections/:collectionKey", "get_collection"],
  ["collections/:collectionKey/collections", "list_subcollections"],
  ["searches", "manage_searches"],
  ["searches/:searchKey", "manage_searches"],
  ["tags", "list_tags"],
  ["tags/:tag", "manage_tags"],
];

function setup(record) {
  const prefs = new Map([["httpServer.localAPI.enabled", true]]);
  const events = [];
  const endpoints = {};
  const items = new Map();
  class Original {
    supportedMethods = ["GET", "POST"];
    init(request) {
      assert.ok(this instanceof Original);
      request.libraryID = request.pathParams.groupID ? 6 : 5;
      request.headers = new global.Headers(request.headers);
      return request.response;
    }
  }
  for (const prefix of [base, group])
    for (const path of [
      "items",
      "items/top",
      "items/:itemKey",
      "items/:itemKey/children",
      "items/:itemKey/fulltext",
      "items/:itemKey/file",
      "items/:itemKey/file/view",
      "collections/:collectionKey/items/top",
      "searches/:searchKey/items",
      ...auxiliaryReads.map(([path]) => path),
      "fulltext",
      "settings",
    ])
      endpoints[prefix + path] = Original;
  for (const path of [
    "/api/",
    "/api/schema",
    "/api/groups/:groupID",
    "/connector/ping",
    "/connector/import",
    "/beaver/mcp",
  ])
    endpoints[path] = Original;

  const Zotero = {
    getMainWindow: () => ({
      crypto: webcrypto,
      TextEncoder: global.TextEncoder,
    }),
    Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    Server: { Endpoints: endpoints, port: 23124 },
    Libraries: { userLibraryID: 5 },
    Groups: { getLibraryIDFromGroupID: (id) => (id === 123 ? 6 : false) },
    Items: {
      getByLibraryAndKeyAsync: async (id, key) => items.get(id + ":" + key),
      getAsync: async (id) => items.get(id),
    },
  };
  const { McpReceiver, validMcpActivity } = loadTS(
    "src/modules/mcpReceiver.ts",
    { Zotero },
  );
  const create = () =>
    new McpReceiver(
      async (event) => {
        if (record && !(await record(event))) return false;
        events.push({ ...event });
        return true;
      },
      { getMcpToken: async () => "", saveMcpToken: async () => {} },
    );
  const receiver = create();
  function request(path, options = {}) {
    const init = new endpoints[path]();
    assert.equal(init.init.length, 1);
    assert.deepEqual(init.supportedMethods, ["GET", "POST"]);
    const response = options.response ?? [
      200,
      { "Total-Results": 99 },
      "PRIVATE BODY",
    ];
    const result = init.init({
      method: "GET",
      headers: {
        "user-agent": "Python-urllib/3.12",
        "zotero-api-version": "3",
      },
      pathParams: path.startsWith(group) ? { groupID: "123" } : { userID: "0" },
      searchParams: new global.URLSearchParams("q=PRIVATE&start=1&limit=5"),
      ...options,
      response,
    });
    assert.equal(result, response, "preserves original response/promise");
    return result;
  }
  return {
    receiver,
    create,
    endpoints,
    events,
    request,
    prefs,
    items,
    Original,
    Zotero,
    validMcpActivity,
  };
}

test("local API observation is an independent opt-in with reversible endpoint ownership", async () => {
  const {
    receiver,
    create,
    endpoints,
    request,
    events,
    Original,
    prefs,
    Zotero,
  } = setup();
  assert.equal(receiver.diagnostics().port, 23124);
  assert.equal(receiver.diagnostics().listening, true);
  assert.equal(receiver.diagnostics().localEnabled, false);
  assert.equal(endpoints[base + "items"], Original);
  await receiver.setLocalEnabled(true);
  assert.equal(receiver.diagnostics().observing, true);
  assert.equal(receiver.isEnabled(), false);
  assert.equal(endpoints["/zotracer/mcp"], undefined);
  const installed = endpoints[base + "items"];
  await receiver.setLocalEnabled(true);
  assert.equal(endpoints[base + "items"], installed);
  assert.notEqual(installed, Original);
  for (const path of [
    "/api/",
    "/api/schema",
    "/connector/ping",
    "/beaver/mcp",
    base + "settings",
    base + "fulltext",
    base + "items/:itemKey/file",
    base + "items/:itemKey/file/view",
  ])
    assert.equal(endpoints[path], Original);
  const replacement = class extends installed {};
  endpoints[base + "items"] = replacement;
  receiver.stop();
  assert.equal(endpoints[base + "items/top"], Original);
  assert.equal(endpoints[base + "items"], replacement);
  request(base + "items");
  await tick();
  assert.deepEqual(events, []);
  const next = create();
  assert.equal(next.diagnostics().observing, true);
  prefs.set("httpServer.localAPI.enabled", false);
  assert.equal(next.diagnostics().apiEnabled, false);
  Object.defineProperty(Zotero.Server, "port", {
    get() {
      throw new Error("offline");
    },
  });
  assert.equal(next.diagnostics().listening, false);
  await next.setLocalEnabled(false);
  assert.equal(endpoints[base + "items/top"], Original);
  next.stop();
  assert.equal(create().diagnostics().localEnabled, false);
  await assert.rejects(next.setLocalEnabled(true));
});

test("Skill and direct API requests count once per successful page and retain no inputs or content", async () => {
  const { receiver, events, request, validMcpActivity } = setup();
  await receiver.setLocalEnabled(true);
  let count = 0;
  receiver.onReceipt(() => count++);
  request(base + "items/top", {
    response: Promise.resolve([200, { "Total-Results": "18" }, "PRIVATE"]),
  });
  request(group + "collections/:collectionKey/items/top", {
    headers: { "user-agent": "curl" },
    searchParams: new global.URLSearchParams("start=98&limit=5"),
  });
  request(base + "items", { response: [200, { "Total-Results": "0" }] });
  await tick();
  assert.equal(events.length, 3);
  assert.equal(count, 3);
  assert.deepEqual(events.map((e) => e.resultCount).sort(), [0, 1, 5]);
  assert.equal(events.find((e) => e.libraryId === 6).resultCount, 1);
  assert.equal(new Set(events.map((e) => e.callId)).size, 3);
  for (const event of events) {
    assert.equal(event.client, "local-api");
    assert.equal(event.action, "search");
    assert.match(event.callId, /^[a-f0-9]{32}$/);
    assert.equal(
      validMcpActivity({
        client: event.client,
        action: "search",
        tool: "zotero_search_items",
        callId: event.callId,
      }),
      false,
    );
  }
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE|Python|curl|headers|q=/);
});

test("observes item metadata and full text against the parent without recording probes, failures or background sync", async () => {
  const { receiver, events, request, items } = setup();
  await receiver.setLocalEnabled(true);
  items.set("6:PDF12345", { libraryID: 6, parentID: 10 });
  items.set(10, { libraryID: 6, key: "PAPER123", isRegularItem: () => true });
  const pathParams = { groupID: "123", itemKey: "PDF12345" };
  for (const suffix of ["", "/children", "/fulltext", "/file/view/url"])
    request(group + "items/:itemKey" + suffix, { pathParams });
  request("/connector/import", {
    method: "POST",
    searchParams: new global.URLSearchParams("session=codex-PRIVATE"),
    response: [201, "application/json", "PRIVATE"],
  });
  request(base + "items", { response: [403, "text/plain", "denied"] });
  request(base + "items", { response: [304] });
  request(base + "items", { headers: { origin: "https://example.com" } });
  request(base + "items", { headers: { "user-agent": "Zotero-MCP/1.0" } });
  request(base + "items", {
    searchParams: new global.URLSearchParams("since=0&format=versions"),
  });
  request(base + "items", {
    searchParams: new global.URLSearchParams("format=keys"),
  });
  request("/api/");
  request("/connector/ping");
  await assert.rejects(
    request(base + "items", {
      response: Promise.reject(new Error("original failure")),
    }),
  );
  await tick();
  assert.equal(events.length, 5);
  assert.deepEqual(events.map((e) => e.action).sort(), [
    "auxiliary",
    "fulltext",
    "metadata",
    "metadata",
    "write",
  ]);
  for (const event of events.filter((e) => e.action !== "write")) {
    assert.equal(
      event.itemKey,
      event.tool === "get_file_url" ? undefined : "PAPER123",
    );
    assert.equal(event.libraryId, 6);
  }
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
});

test("navigation and file URLs are auxiliary with library scope, without touching returned articles", async () => {
  const { receiver, events, request, Zotero } = setup();
  let lookups = 0;
  Zotero.Items.getByLibraryAndKeyAsync = () => {
    lookups++;
  };
  await receiver.setLocalEnabled(true);
  const options = {
    pathParams: { groupID: "123", itemKey: "PAPER001", tag: "PRIVATE" },
    headers: { "X-ZoTracer-Agent": "codex" },
    response: [
      200,
      { "Total-Results": 1 },
      JSON.stringify([{ key: "PAPER001", name: "PRIVATE" }]),
    ],
  };
  for (const [path] of auxiliaryReads) request(base + path, options);
  request("/api/groups/:groupID", options);
  await tick();
  assert.equal(lookups, 0);
  assert.equal(events.length, auxiliaryReads.length + 1);
  assert.deepEqual(
    events.map((event) => event.tool),
    [...auxiliaryReads.map(([, tool]) => tool), "get_group"],
  );
  for (const e of events)
    assert.deepEqual(e, {
      agent: "codex",
      action: "auxiliary",
      tool: e.tool,
      client: "local-api",
      callId: e.callId,
      libraryId: e.tool === "list_groups" ? null : 6,
    });
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE|PAPER001/);
});

test("only successful collection, tag and saved search operations count as auxiliary", async () => {
  const { receiver, events, request } = setup();
  await receiver.setLocalEnabled(true);
  for (const [path, key] of [
    ["collections", "collection"],
    ["searches", "search"],
  ]) {
    request(group + path, {
      method: "POST",
      response: [
        200,
        {},
        JSON.stringify({
          successful: { 0: { key: "PAPER001", title: "PRIVATE" } },
          failed: { 1: "PRIVATE" },
        }),
      ],
    });
    request(group + path, {
      method: "POST",
      response: [200, {}, { success: { 0: "PAPER002" } }],
    });
    request(group + path, { method: "DELETE", response: 204 });
    for (const method of ["PUT", "PATCH", "DELETE"])
      request(group + path + "/:" + key + "Key", { method, response: 204 });
    for (const response of [
      [200, {}, { successful: {}, failed: { 0: "PRIVATE" } }],
      [200, {}, { successful: { 0: null, 1: { error: "PRIVATE" } } }],
      [200, {}, { unchanged: { 0: "PAPER001" } }],
      [200, {}, "malformed"],
      [403],
    ])
      request(group + path, { method: "POST", response });
  }
  request(group + "tags", { method: "DELETE", response: 204 });
  request(group + "collections/top", {
    method: "POST",
    response: [200, {}, { successful: { 0: "PAPER001" } }],
  });
  request(group + "tags/:tag", { method: "DELETE", response: 204 });
  request(group + "tags", { method: "POST", response: 204 });
  request(group + "items/:itemKey/fulltext", { method: "PUT", response: 204 });
  for (const q of ["since=0", "format=versions", "format=keys"])
    request(group + "collections", {
      searchParams: new global.URLSearchParams(q),
    });
  request(group + "tags", { headers: { "X-ZoTracer-Skip": "1" } });
  request(group + "collections", { headers: { "user-agent": "Beaver/1.0" } });
  request(group + "searches", { response: 401 });
  await tick();
  assert.deepEqual(
    events.map((event) => event.tool),
    [
      ...Array(6).fill("manage_collections"),
      ...Array(6).fill("manage_searches"),
      "manage_tags",
    ],
  );
  assert.ok(
    events.every(
      (event) => event.action === "auxiliary" && event.libraryId === 6,
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(events),
    /PRIVATE|PAPER00|itemKey|articles|resultCount/,
  );
});

test("disabling cancels in-flight requests and database failures cannot break Zotero responses", async () => {
  let fail = true;
  const { receiver, events, request } = setup(() => {
    if (fail) throw new Error("PRIVATE");
    return true;
  });
  await receiver.setLocalEnabled(true);
  const errors = [];
  let receipts = 0;
  receiver.onReceipt(() => receipts++);
  const unsubscribe = receiver.onLocalErrorChange(() =>
    errors.push(receiver.diagnostics().localError),
  );
  let finish;
  const pending = request(base + "items", {
    response: new Promise((resolve) => {
      finish = resolve;
    }),
  });
  await receiver.setLocalEnabled(false);
  await receiver.setLocalEnabled(true);
  finish([200]);
  await pending;
  await tick();
  assert.equal(receiver.diagnostics().localError, undefined);
  assert.deepEqual(errors, []);
  request(base + "items");
  await tick();
  assert.equal(receiver.diagnostics().localError, "storage");
  assert.deepEqual(errors, ["storage"]);
  assert.doesNotMatch(JSON.stringify(receiver.diagnostics()), /PRIVATE/);
  request(base + "items");
  await tick();
  assert.deepEqual(errors, ["storage"]);
  assert.equal(receipts, 0);
  assert.equal(events.length, 0);
  fail = false;
  request(base + "items");
  await tick();
  assert.equal(events.length, 1);
  assert.equal(receiver.diagnostics().localError, undefined);
  assert.deepEqual(errors, ["storage", undefined]);
  assert.equal(receipts, 1);
  unsubscribe();
  fail = true;
  request(base + "items");
  await tick();
  assert.deepEqual(errors, ["storage", undefined]);
  assert.equal(receipts, 1);
});

test("local API events are visible through the real SQLite activity and connector queries", async (t) => {
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: Connection,
      Libraries: { getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
    },
  });
  const manager = DatabaseManager.getInstance();
  t.after(() => manager.cleanup());
  await manager.init();
  const { receiver, request } = setup((event) =>
    manager.recordMcpActivity(event),
  );
  await receiver.setLocalEnabled(true);
  const received = new Promise((resolve) => receiver.onReceipt(resolve));
  request(base + "items/top");
  await received;
  const rows = await manager.getDashboardActivitiesPage({ actor: "ai" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].client, "local-api");
  assert.equal(rows[0].resultCount, 5);
  assert.equal((await manager.getMcpConnectorStatus())[0].client, "local-api");
  assert.equal((await manager.getDashboardSummary()).total, 0);
});

test("imports respect Zotero's API switch and cannot mask unavailable search endpoints", async () => {
  const { receiver, endpoints, prefs, Original, events, request } = setup();
  for (const path of Object.keys(endpoints)) {
    if (path.includes("/items")) delete endpoints[path];
  }
  await receiver.setLocalEnabled(true);
  assert.equal(receiver.diagnostics().observing, false);
  assert.equal(receiver.diagnostics().localError, "unsupported");
  assert.equal(endpoints["/connector/import"], Original);
  endpoints[base + "items/top"] = Original;
  await receiver.clientStates().catch(() => {}); // This mock has no platform I/O.
  assert.equal(receiver.diagnostics().observing, true);
  prefs.set("httpServer.localAPI.enabled", false);
  request("/connector/import", { method: "POST", response: [201] });
  await tick();
  assert.deepEqual(events, []);
});

test("record successful item writes without exposing submitted fields or counting failed batches", async () => {
  const { receiver, events, request, items } = setup();
  await receiver.setLocalEnabled(true);
  const pathParams = { itemKey: "PAPER123" };
  items.set("5:PAPER123", {
    libraryID: 5,
    key: "PAPER123",
    isRegularItem: () => true,
  });
  for (const method of ["PATCH", "PUT", "DELETE"])
    request(base + "items/:itemKey", {
      method,
      pathParams,
      data: { title: "PRIVATE" },
      response: 204,
    });
  request(base + "items", {
    method: "POST",
    response: [
      200,
      {},
      JSON.stringify({ successful: { 0: { title: "PRIVATE" } }, failed: {} }),
    ],
  });
  request(base + "items", {
    method: "POST",
    response: [
      200,
      {},
      JSON.stringify({ successful: {}, failed: { 0: "failure" } }),
    ],
  });
  request(base + "items", { method: "POST", response: [401] });
  request(base + "items", { method: "DELETE", response: [204] });
  request(base + "items", { headers: { "x-zotracer-skip": "1" } });
  request(base + "items", { headers: { "user-agent": "Beaver/1.0" } });
  await tick();
  assert.equal(events.length, 5);
  assert.equal(events.filter((e) => e.itemKey === "PAPER123").length, 2);
  assert.equal(events.filter((e) => e.action === "write").length, 5);
  assert.equal(events.find((e) => e.tool === "write_items").resultCount, 1);
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
});

test("one local search links every distinct returned parent in page order, even for a single hit", async () => {
  const { receiver, events, items, request } = setup();
  await receiver.setLocalEnabled(true);
  const article = (key) => ({ libraryID: 5, key, isRegularItem: () => true });
  items.set("5:PAPER001", article("PAPER001"));
  items.set("5:PAPER002", article("PAPER002"));
  items.set("5:FILE0001", { libraryID: 5, parentID: 24 });
  items.set(24, items.get("5:PAPER001"));
  items.set("5:MISSING1", Promise.resolve(false));
  items.set("5:DELETED1", { ...article("DELETED1"), deleted: true });
  items.set("5:STAND001", { libraryID: 5, isRegularItem: () => false });
  const page = [
    { key: "FILE0001", data: { title: "PRIVATE PDF" } },
    { key: "PAPER002" },
    { data: { key: "PAPER001" } },
    { key: "STAND001" },
    { key: "DELETED1" },
    { key: "MISSING1" },
  ];
  request(base + "items/top", {
    response: [200, { "Total-Results": 99 }, JSON.stringify(page)],
    searchParams: new global.URLSearchParams("q=PRIVATE&limit=6&start=9"),
  });
  await tick();
  assert.equal(events.length, 1);
  assert.equal(events[0].resultCount, 6);
  assert.deepEqual(JSON.parse(JSON.stringify(events[0].articles)), [
    { libraryId: 5, itemKey: "PAPER001" },
    { libraryId: 5, itemKey: "PAPER002" },
  ]);
  assert.equal(events[0].itemKey, undefined);
  assert.doesNotMatch(
    JSON.stringify(events),
    /PRIVATE|FILE0001|DELETED1|MISSING1|STAND001|itemKeys/,
  );
  request(base + "items", { response: [200, {}, JSON.stringify([page[2]])] });
  await tick();
  assert.equal(events[1].articles[0].itemKey, "PAPER001");
  assert.equal(events[1].resultCount, 1);
  request(base + "collections", { response: [200, {}, JSON.stringify(page)] });
  await tick();
  assert.equal(events[2].articles, undefined);
});

test("Zotero's paged bibliography formatter preserves the response and records an auxiliary export without article links", async () => {
  const { receiver, events, items, Original, endpoints } = setup();
  const page = [{ key: "PAPER001" }, { key: "PAPER002" }];
  for (const { key } of page)
    items.set("5:" + key, { key, libraryID: 5, isRegularItem: () => true });
  let formatted = 0;
  class Export extends Original {
    init(request) {
      request.libraryID = 5;
      return this.makeDataObjectResponse(request, page, {
        "Total-Results": 14,
      });
    }
    async makeDataObjectResponse(req, items, headers) {
      assert.equal(items, page);
      formatted++;
      return [
        200,
        headers,
        req.searchParams.get("format") === "bibtex" ? "PRIVATE BIBTEX" : "[]",
      ];
    }
  }
  endpoints[base + "items"] = Export;
  await receiver.setLocalEnabled(true);
  const response = await new endpoints[base + "items"]().init({
    method: "GET",
    headers: {},
    pathParams: {},
    searchParams: new global.URLSearchParams("format=bibtex&limit=2"),
  });
  assert.equal(response[2], "PRIVATE BIBTEX");
  await tick();
  assert.equal(formatted, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].tool, "export_bibliography");
  assert.equal(events[0].action, "auxiliary");
  assert.doesNotMatch(
    JSON.stringify(events),
    /PRIVATE|PAPER|articles|resultCount/,
  );
  await new endpoints[base + "items"]().init({
    method: "GET",
    headers: {},
    pathParams: {},
    searchParams: new global.URLSearchParams("limit=2"),
  });
  await tick();
  assert.equal(formatted, 2);
  assert.equal(events.length, 2);
  assert.equal(events[1].action, "search");
  assert.deepEqual(
    Array.from(events[1].articles, (a) => a.itemKey),
    ["PAPER001", "PAPER002"],
  );
});

test("explicit exports stay separate from JSON searches, citation lookup and filtered keys", async () => {
  const { receiver, request, events, items } = setup();
  await receiver.setLocalEnabled(true);
  const pathParams = { itemKey: "PAPER001" };
  items.set("5:PAPER001", {
    key: "PAPER001",
    libraryID: 5,
    isRegularItem: () => true,
  });
  for (const query of [
    "format=bib",
    "format=ris",
    "format=bibtex",
    "include=bib",
    "format=json&include=csv,biblatex",
  ]) {
    const searchParams = new global.URLSearchParams(query);
    request(base + "items", { searchParams });
    request(base + "items/:itemKey", { pathParams, searchParams });
  }
  request(base + "items", {
    searchParams: new global.URLSearchParams("format=json&include=data,bib"),
  });
  request(base + "items/:itemKey", {
    pathParams,
    searchParams: new global.URLSearchParams("include=citation"),
  });
  request(base + "items", {
    searchParams: new global.URLSearchParams("format=keys&q=test&include=bib"),
  });
  await tick();
  assert.equal(events.length, 13);
  assert.equal(
    events.filter(
      (e) =>
        e.action === "auxiliary" &&
        e.tool === "export_bibliography" &&
        !e.itemKey,
    ).length,
    10,
  );
  assert.equal(events.filter((e) => e.action === "search").length, 2);
  assert.equal(
    events.filter((e) => e.action === "metadata" && e.itemKey === "PAPER001")
      .length,
    1,
  );
});

test("batch writes link successful entries only and preserve ordinary call totals", async () => {
  const { receiver, events, items, request } = setup();
  await receiver.setLocalEnabled(true);
  for (const key of ["PAPER001", "PAPER002", "PAPER003"])
    items.set("5:" + key, { libraryID: 5, key, isRegularItem: () => true });
  request(base + "items", {
    method: "POST",
    response: [
      200,
      {},
      JSON.stringify({
        successful: {
          0: { key: "PAPER002", data: { title: "PRIVATE" } },
          2: { key: "PAPER001" },
        },
        success: { 0: "PAPER002", 2: "PAPER001" },
        failed: { 1: { key: "PAPER003" } },
      }),
    ],
  });
  await tick();
  assert.equal(events.length, 1);
  assert.equal(events[0].resultCount, 2);
  assert.deepEqual(
    Array.from(events[0].articles, (a) => a.itemKey),
    ["PAPER002", "PAPER001"],
  );
  assert.doesNotMatch(JSON.stringify(events), /PAPER003|PRIVATE/);
});

test("malformed or failed rows in local batch success maps never count or resolve as papers", async () => {
  const { receiver, events, request, items } = setup();
  await receiver.setLocalEnabled(true);
  for (const key of ["FAILED01", "PAPER001"])
    items.set("5:" + key, { libraryID: 5, key, isRegularItem: () => true });
  const invalid = {
    0: null,
    1: { error: "PRIVATE" },
    2: {},
    3: [],
    4: false,
    5: "",
    6: { key: "FAILED01", error: "PRIVATE" },
    7: { key: "FAILED01", failed: true },
    8: { key: "FAILED01", success: false },
    9: { key: "FAILED01", status: "failed" },
    10: { key: "FAILED01", ok: false },
  };
  for (const route of ["items", "collections", "searches"])
    for (const field of ["successful", "success"])
      request(base + route, {
        method: "POST",
        response: [200, {}, { [field]: invalid }],
      });
  await tick();
  assert.deepEqual(events, []);
  request(base + "items", {
    method: "POST",
    response: [
      200,
      {},
      JSON.stringify({
        successful: {
          ...invalid,
          11: { title: "PRIVATE" },
          12: { key: "PAPER001" },
        },
      }),
    ],
  });
  await tick();
  assert.equal(events.length, 1);
  assert.equal(events[0].resultCount, 2);
  assert.deepEqual(
    Array.from(events[0].articles, (a) => a.itemKey),
    ["PAPER001"],
  );
  assert.doesNotMatch(JSON.stringify(events), /FAILED01|PRIVATE/);
});

test("the Skill can link unambiguous Connector imports and filtered key-only searches", async () => {
  const { receiver, events, items, request, Zotero } = setup();
  Zotero.Libraries.getAll = () => [{ libraryID: 5 }, { libraryID: 6 }];
  Zotero.Items.getIDFromLibraryAndKey = (id, key) => items.has(id + ":" + key);
  await receiver.setLocalEnabled(true);
  for (const [libraryID, key] of [
    [5, "PAPER001"],
    [6, "PAPER002"],
    [5, "PAPER002"],
  ])
    items.set(libraryID + ":" + key, {
      key,
      libraryID,
      isRegularItem: () => true,
    });
  const results = [{ key: "PAPER001" }, { key: "PAPER002" }];
  request("/connector/import", {
    method: "POST",
    response: [201, "application/json", JSON.stringify(results)],
  });
  request(base + "items/top", {
    searchParams: new global.URLSearchParams("format=keys&q=PRIVATE"),
    response: [200, "text/plain", "PAPER001\nPAPER002\n"],
  });
  await tick();
  assert.equal(events.length, 2);
  const imported = events.find((e) => e.tool === "import_items");
  assert.equal(imported.resultCount, 2);
  assert.deepEqual(
    Array.from(imported.articles, (a) => a.itemKey),
    ["PAPER001"],
  );
  assert.deepEqual(
    Array.from(
      events.find((e) => e.action === "search").articles,
      (a) => a.itemKey,
    ),
    ["PAPER001", "PAPER002"],
  );
});

test("agent hints survive Zotero replacing the headers and cannot impersonate a signed receipt", async () => {
  const { receiver, request, events } = setup();
  await receiver.setLocalEnabled(true);
  const path = base + "items/top";
  for (const agent of [
    "codex",
    "claude-code",
    "cursor",
    "antigravity",
    "deepseek-harness",
    "grok-build",
    "gemini-cli",
  ]) {
    request(path, {
      headers: {
        "x-zotracer-agent": agent,
        "user-agent": "Python-urllib/3.14",
      },
    });
  }
  request(path, { headers: { "user-agent": "Codex/1.0" } });
  request(path, {
    headers: {
      "user-agent": "Cursor/2.0",
      "x-zotracer-agent": " Claude-Code ",
    },
  });
  request(path, {
    headers: {
      "user-agent": "Python-urllib/3.14",
      "x-zotracer-agent": "PRIVATE",
    },
  });
  request(path, { headers: { "user-agent": "Python-urllib/3.14" } });
  request(path, { headers: { "user-agent": "not-codex/1.2" } });
  request(path, { headers: { "x-zotracer-agent": "proxy" } });
  request(path, {
    headers: { "x-zotracer-agent": "codex", "x-zotracer-skip": "1" },
  });
  request(path, {
    headers: { "x-zotracer-agent": "codex", "user-agent": "Beaver-Zotero/1.0" },
  });
  request(path, {
    headers: { "x-zotracer-agent": "codex", origin: "https://example.org" },
  });
  request("/connector/import", {
    method: "POST",
    searchParams: new global.URLSearchParams("session=codex-PRIVATE"),
    response: [201],
  });
  request("/connector/import", {
    method: "POST",
    searchParams: new global.URLSearchParams("session=codex-PRIVATE"),
    headers: { "x-zotracer-agent": "cursor" },
    response: [201],
  });
  await tick();
  assert.deepEqual(
    events.map((e) => e.agent),
    [
      "codex",
      "claude-code",
      "cursor",
      "antigravity",
      "deepseek-harness",
      "grok-build",
      "gemini-cli",
      "codex",
      "claude-code",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined, // The stock Skill always generates codex- sessions, regardless of caller.
      "cursor",
    ],
  );
  assert.ok(events.every((e) => e.client === "local-api"));
  assert.doesNotMatch(
    JSON.stringify(events),
    /PRIVATE|urllib|user-agent|x-zotracer/i,
  );
});

test("MiniMax, WorkBuddy and TRAE use canonical agent IDs on the local API", async () => {
  const { receiver, request, events } = setup();
  await receiver.setLocalEnabled(true);
  for (const id of [
    "minimax-code",
    "MiniMax Code",
    "WorkBd",
    "WorkBuddy",
    "trae",
    "TRAE-CN",
    "TRAE AI",
    "trae-unrelated",
  ]) {
    request(base + "items/top", { headers: { "x-zotracer-agent": id } });
  }
  request(base + "items/top", { headers: { "user-agent": "WorkBd/1.0" } });
  request(base + "items/top", {
    headers: { "user-agent": "TRAE/2.0", "x-zotracer-agent": "workbd" },
  });
  await tick();
  assert.deepEqual(
    events.map((e) => e.agent),
    [
      "minimax-code",
      "minimax-code",
      "workbuddy",
      "workbuddy",
      "trae",
      "trae",
      "trae",
      undefined,
      "workbuddy",
      "workbuddy",
    ],
  );
  assert.ok(events.every((e) => e.client === "local-api" && !e.service));
});

test("case variants preserve explicit local labels, duplicate protection and unknown sources", async () => {
  const { receiver, events, request } = setup();
  await receiver.setLocalEnabled(true);
  for (const headers of [
    { "X-ZoTracer-Agent": "Codex", "User-Agent": "curl/8.7.1" },
    { "X-ZoTracer-Agent": "codex", "X-ZoTracer-Skip": "1" },
    { "X-ZOTRACER-AGENT": "codex", "User-Agent": "Beaver-Zotero/1.0" },
    { "X-ZoTracer-Agent": "codex", Origin: "http://localhost" },
    { "x-zotracer-agent": "codex", "X-ZoTracer-Agent": "cursor" },
    { "X-ZoTracer-Agent": "codex-unrelated", "user-agent": "Cursor/1.0" },
    { "User-Agent": "Python-urllib/3.14" },
  ])
    request(base + "items", { headers });
  await tick();
  assert.deepEqual(
    events.map((e) => e.agent),
    ["codex", undefined, undefined, undefined],
  );
  assert.ok(events.every((e) => e.client === "local-api" && !e.service));
});

test("explicit import sources work without a session prefix and marked MCP requests stay out", async () => {
  const { receiver, request, events } = setup();
  await receiver.setLocalEnabled(true);
  const headers = {
    "user-agent": "local-client/1",
    "x-zotracer-agent": "claude-code",
  };
  const submit = (extra) =>
    request("/connector/import", {
      method: "POST",
      headers: { ...headers, ...extra },
      response: [201],
    });
  submit({});
  submit({ "x-zotracer-agent": "unsupported" });
  submit({ "x-zotracer-skip": " 1 " });
  submit({ "user-agent": "Mozilla/5.0" });
  submit({ origin: "https://example.org" });
  for (const agent of [
    "MCP-Zotero/2",
    "Zotero_MCP/2",
    "Beaver-Zotero/1",
    "ZotSeek/1",
    "kujenga-zotero/1",
    "cookjohn-zotero/1",
  ]) {
    request(base + "items", { headers: { ...headers, "user-agent": agent } });
  }
  await tick();
  assert.deepEqual(
    events.map((e) => [e.tool, e.agent]),
    [["import_items", "claude-code"]],
  );
});

const managedKujenga = {
  "user-agent": "Pyzotero/1.18.0",
  "x-zotracer-mcp": "kujenga",
  "x-zotracer-skip": "1",
};
const pairedCodex = "extensions.zotero.zotracer.mcp.connected.codex";

async function verifyCodexTarget(receiver, issue) {
  receiver.connectors = () => ({
    states: async () => [{ client: "codex", managed: true, issue }],
  });
  await receiver.inspectTracking();
}

test("kujenga resumes local recording when an old pairing points to a different profile", async () => {
  const { receiver, request, events, prefs } = setup();
  await receiver.setLocalEnabled(true);
  await receiver.setEnabled(true);
  prefs.set(pairedCodex, "1");
  const emit = () => request(base + "items", { headers: managedKujenga });
  await verifyCodexTarget(receiver);
  emit();
  await verifyCodexTarget(receiver, "other-profile");
  emit();
  await verifyCodexTarget(receiver);
  emit();
  await tick();
  assert.deepEqual(
    events.map((e) => e.tool),
    ["list_items"],
  );
});

test("managed kujenga reads do not suppress concurrent independent Python requests, even with the legacy exclusion", async () => {
  const { receiver, request, events, prefs } = setup();
  prefs.set("extensions.zotero.zotracer.localAPI.skipPyzotero", true);
  await receiver.setLocalEnabled(true);
  await receiver.setEnabled(true);
  prefs.set(pairedCodex, "1");
  await verifyCodexTarget(receiver);
  const python = { "user-agent": managedKujenga["user-agent"] };
  const response = Promise.resolve([200, { "Total-Results": "3" }]);
  for (const headers of [
    managedKujenga,
    python,
    { ...python, "x-zotracer-agent": "codex" },
    { ...python, "x-zotracer-mcp": "other" },
    { ...python, "x-zotracer-mcp": "kujenga" },
    { "user-agent": "Python-urllib/3.14" },
    { ...managedKujenga, "x-zotracer-agent": "codex" },
  ])
    request(base + "items", { headers, response });
  await tick();
  assert.deepEqual(
    events.map((e) => e.agent),
    [undefined, "codex", undefined, undefined, undefined],
  );
  assert.ok(
    events.every((e) => e.client === "local-api" && e.resultCount === 2),
  );
  assert.doesNotMatch(JSON.stringify(events), /kujenga|pyzotero|x-zotracer/i);
});

test("an explicit kujenga opt-out prevents local fallback without filtering direct API users", async () => {
  const { receiver, request, events, prefs } = setup();
  await receiver.setLocalEnabled(true);
  await receiver.setEnabled(true);
  prefs.set(pairedCodex, "1");
  await verifyCodexTarget(receiver);
  await receiver.setServiceEnabled("kujenga", false);
  await receiver.setServiceEnabled("beaver", false);
  const managed = () => request(base + "items", { headers: managedKujenga });
  managed();
  prefs.set(pairedCodex, "0");
  managed();
  await receiver.setEnabled(false);
  managed();
  request(base + "items", {
    headers: { "user-agent": managedKujenga["user-agent"] },
  });
  request(base + "items", { headers: { "x-zotracer-agent": "codex" } });
  await tick();
  assert.deepEqual(
    events.map(({ client, tool, agent }) => [client, tool, agent]),
    [
      ["local-api", "list_items", undefined],
      ["local-api", "list_items", "codex"],
    ],
  );
  await receiver.setServiceEnabled("kujenga", true);
  managed();
  await tick();
  assert.equal(events.length, 3);
  assert.equal(events.at(-1).client, "local-api");
});

test("only managed kujenga GETs fall back to the local API if MCP is paused or Codex disconnects", async () => {
  const { receiver, request, events, prefs } = setup();
  await receiver.setLocalEnabled(true);
  await receiver.setEnabled(true);
  const emit = () => {
    request(base + "items", { headers: managedKujenga });
    request(base + "items", { headers: { "x-zotracer-skip": "1" } });
    request(base + "items", {
      headers: { ...managedKujenga, "x-zotracer-mcp": "unknown" },
    });
    request(base + "items", { headers: managedKujenga, method: "DELETE" });
  };
  prefs.set(pairedCodex, "1");
  await verifyCodexTarget(receiver);
  emit();
  await tick();
  assert.equal(events.length, 0);
  prefs.set(pairedCodex, "0");
  emit();
  await tick();
  assert.equal(events.length, 1);
  prefs.set(pairedCodex, "2");
  await receiver.setEnabled(false);
  emit();
  await tick();
  assert.deepEqual(
    events.map((e) => e.tool),
    ["list_items", "list_items"],
  );
});

test("the local Skill and signed MCP calls share a Codex filter, with independent connector status", async (t) => {
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: Connection,
      Libraries: { getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
    },
  });
  const manager = DatabaseManager.getInstance();
  t.after(() => manager.cleanup());
  const { receiver, request } = setup((event) =>
    manager.recordMcpActivity(event),
  );
  await receiver.setLocalEnabled(true);
  const got = new Promise((resolve) => receiver.onReceipt(resolve));
  request(base + "items/top", { headers: { "x-zotracer-agent": "codex" } });
  await got;
  assert.deepEqual(
    Array.from(await manager.getMcpConnectorStatus(), (r) => r.client),
    ["local-api"],
  );
  await manager.recordMcpActivity({
    client: "codex",
    callId: "a".repeat(32),
    action: "search",
    tool: "zotero_search_items",
    libraryId: null,
  });
  const model = (await import("../src/dashboard/model.mjs")).default;
  const rows = await manager.getDashboardActivitiesPage({ actor: "ai" });
  assert.deepEqual([...model.clientActivityCounts(rows)], [["codex", 2]]);
  assert.equal(model.filterActivities(rows, { clients: ["codex"] }).length, 2);
  assert.equal((await manager.getMcpConnectorStatus()).length, 2);
});

test("the launcher labels a single Skill invocation without altering the installed helper", (t) => {
  const { spawnSync } = require("node:child_process");
  const fs = require("node:fs");
  const path = require("node:path");
  const os = require("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zo-skill-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const helper = path.join(dir, "zotero.py");
  const source = `import json
API_VERSION_HEADERS = {"Zotero-API-Version": "3"}
CONNECTOR_HEADERS = {"X-Zotero-Connector-API-Version": "3"}
def main(args):
    print(json.dumps([args, API_VERSION_HEADERS, CONNECTOR_HEADERS]))
    return 0
`;
  fs.writeFileSync(helper, source);
  const launch = (agent, base = "http://127.0.0.1:23124") =>
    spawnSync(
      "python3",
      [
        "-B",
        "scripts/zotero_skill.py",
        ...(agent ? ["--agent", agent] : []),
        helper,
        "search",
        "two words",
        "--json",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          ZOTERO_LOCAL_BASE_URL: base,
          CODEX_SHELL: undefined,
          CODEX_THREAD_ID: undefined,
          DSH_SHELL: "1",
          DSH_SESSION_ID: "private-dsh",
        },
      },
    );
  const run = launch("codex");
  if (run.error?.code === "ENOENT")
    return t.skip("Python 3 is required for the optional Skill launcher");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), [
    ["search", "two words", "--json"],
    { "Zotero-API-Version": "3", "X-ZoTracer-Agent": "codex" },
    { "X-Zotero-Connector-API-Version": "3", "X-ZoTracer-Agent": "codex" },
  ]);
  const automatic = launch();
  assert.equal(automatic.status, 0, automatic.stderr);
  assert.deepEqual(JSON.parse(automatic.stdout), [
    ["search", "two words", "--json"],
    { "Zotero-API-Version": "3", "X-ZoTracer-Agent": "deepseek-harness" },
    {
      "X-Zotero-Connector-API-Version": "3",
      "X-ZoTracer-Agent": "deepseek-harness",
    },
  ]);
  for (const id of ["minimax-code", "workbuddy", "workbd", "trae"]) {
    const result = launch(id);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      JSON.parse(result.stdout)[1]["X-ZoTracer-Agent"],
      id === "workbd" ? "workbuddy" : id,
    );
  }
  assert.notEqual(launch("proxy").status, 0);
  for (const url of [
    "https://example.org",
    "http://user@127.0.0.1:23124",
    "http://127.0.0.1:23124/other",
  ]) {
    assert.notEqual(launch("codex", url).status, 0);
  }
  assert.equal(fs.readFileSync(helper, "utf8"), source);
});

test("automatic local API attribution needs one unambiguous agent shell and sends no session IDs", async (t) => {
  const { spawnSync } = require("node:child_process");
  // Exercise the direct CLI without querying or incrementing a real library.
  const script = `
import io, json, os, sys
from unittest.mock import patch
from scripts import zotero_skill as launcher
endpoint="/api/users/0/items?limit=3"
codex={"CODEX_SHELL":"1","CODEX_THREAD_ID":"private-codex"}
deepseek={"DSH_SHELL":"1","DSH_SESSION_ID":"private-dsh"}
cases=[codex, deepseek, {}, {**codex,**deepseek}, {"CODEX_SHELL":"1"},
       {"DSH_SESSION_ID":"private-dsh"}, {"DSH_SHELL":"0","DSH_SESSION_ID":"private-dsh"}]
results=[]
with patch("http.client.HTTPConnection") as factory:
    connection=factory.return_value
    response=connection.getresponse.return_value
    response.status=200
    response.read.return_value=b"[]"
    for env in cases:
        env["ZOTERO_LOCAL_BASE_URL"]="http://127.0.0.1:23124"
        with patch.dict(os.environ,env,clear=True), patch.object(sys,"argv",["launcher","--get",endpoint]), patch.object(sys,"stdout",io.TextIOWrapper(io.BytesIO())):
            launcher.main()
            factory.assert_called_once_with("127.0.0.1",23124,timeout=30)
            connection.request.assert_called_once()
            args,kwargs=connection.request.call_args
            assert args==("GET",endpoint)
            results.append(kwargs["headers"])
            connection.close.assert_called_once()
            factory.reset_mock()
    with patch.dict(os.environ,deepseek,clear=True):
        assert launcher.agent_headers("codex")=={"X-ZoTracer-Agent":"codex"}
    for path in ["http://example.org/api/items","//example.org/api/", "/connector/import", "/api/../other", "/api/%2e%2e/external", "/api/x\\r\\nBad: 1"]:
        try: launcher.local_get(path)
        except ValueError: pass
        else: raise AssertionError(path)
    factory.assert_not_called()
    response.status=302
    with patch.dict(os.environ,{"ZOTERO_LOCAL_BASE_URL":"http://127.0.0.1:23124"},clear=True):
        try: launcher.local_get(endpoint)
        except ValueError: pass
        else: raise AssertionError("redirect must fail")
    connection.request.assert_called_once()
    connection.close.assert_called_once()
print(json.dumps(results))
`;
  const run = spawnSync("python3", ["-B", "-c", script], { encoding: "utf8" });
  if (run.error?.code === "ENOENT")
    return t.skip("Python 3 is required for the optional Skill launcher");
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stdout, /private-|SESSION|THREAD/);
  const requests = JSON.parse(run.stdout);
  const { receiver, request, events } = setup();
  await receiver.setLocalEnabled(true);
  for (const headers of requests) {
    assert.equal(headers["Zotero-API-Version"], "3");
    request(base + "items", {
      headers: Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    });
  }
  await tick();
  assert.deepEqual(
    events.map((e) => e.agent),
    [
      "codex",
      "deepseek-harness",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ],
  );
  assert.ok(events.every((e) => e.client === "local-api"));
});
