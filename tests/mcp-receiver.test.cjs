const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac, webcrypto } = require("node:crypto");
const { loadTS } = require("./helpers/sqlite.cjs");

const route = "/zotracer/mcp";
const search = {
  client: "codex",
  callId: "b".repeat(32),
  tool: "zotero_search_items",
  action: "search",
  resultCount: 25,
};
function request(data, token) {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-zotracer-signature": createHmac("sha256", token)
        .update(JSON.stringify(data))
        .digest("hex"),
    },
    data,
  };
}
function setup(onRecord) {
  const prefs = new Map();
  const events = [];
  const items = new Map();
  const endpoints = {};
  const Zotero = {
    Prefs: {
      get: (key) => prefs.get(key),
      set: (key, value) => prefs.set(key, value),
    },
    getMainWindow: () => ({
      crypto: webcrypto,
      TextEncoder: global.TextEncoder,
    }),
    Server: { Endpoints: endpoints },
    Libraries: {
      userLibraryID: 5,
      getAll: () => [
        { libraryID: 5, libraryType: "user" },
        { libraryID: 6, libraryType: "group" },
      ],
    },
    Groups: { getLibraryIDFromGroupID: (id) => (id === 123 ? 6 : false) },
    Items: {
      getIDFromLibraryAndKey: (id, key) =>
        items.has(id + ":" + key) ? 1 : false,
      getByLibraryAndKeyAsync: async (id, key) => items.get(id + ":" + key),
      getAsync: async (id) => items.get(id),
    },
  };
  let clipboard, secret;
  const vault = {
    getMcpToken: async () => secret,
    saveMcpToken: async (token) => {
      secret = token;
    },
  };
  const { McpReceiver } = loadTS("src/modules/mcpReceiver.ts", {
    Zotero,
    TextEncoder: global.TextEncoder,
    ztoolkit: {
      Clipboard: class {
        addText(text) {
          clipboard = text;
          return this;
        }
        copy() {}
      },
    },
  });
  const create = () =>
    new McpReceiver(async (data) => {
      events.push({ ...data });
      return onRecord ? onRecord(data) : true;
    }, vault);
  const receiver = create();
  return {
    receiver,
    endpoints,
    Zotero,
    prefs,
    events,
    items,
    vault,
    create,
    endpoint: () => new endpoints[route](),
    async enable() {
      await receiver.setEnabled(true);
      await receiver.copyToken();
      return clipboard;
    },
  };
}

test("MCP endpoint is opt-in, survives restarts, rotates on re-enable and unregisters on shutdown", async () => {
  const env = setup();
  const { receiver, endpoints, prefs } = env;
  assert.equal(receiver.isEnabled(), false);
  assert.equal(endpoints[route], undefined);
  await assert.rejects(receiver.copyToken());
  const token = await env.enable();
  assert.match(token, /^[a-f0-9]{32}$/);
  assert.equal(JSON.stringify([...prefs]).includes(token), false);
  const endpoint = env.endpoint();
  assert.deepEqual([...endpoint.supportedMethods], ["POST"]);
  assert.deepEqual([...endpoint.supportedDataTypes], ["application/json"]);
  assert.equal(endpoint.init.length, 1);
  assert.equal(await endpoint.init(request(search, token)), 204);
  assert.deepEqual(env.events, [{ ...search, libraryId: null }]);
  await receiver.setEnabled(false);
  assert.equal(endpoints[route], undefined);
  const fresh = await env.enable();
  assert.notEqual(fresh, token);
  assert.equal(await env.endpoint().init(request(search, token)), 403);
  receiver.stop();
  assert.equal(endpoints[route], undefined);
  assert.equal(await endpoint.init(request(search, fresh)), 403);
  const next = env.create();
  assert.equal(next.isEnabled(), true);
  assert.equal(await env.endpoint().init(request(search, fresh)), 204);
  class Other {}
  endpoints[route] = Other;
  next.stop();
  assert.equal(endpoints[route], Other);
});

// Each pair here also occurs without a service name on older signed hooks.
// Use shared aliases so a service preference cannot become a tool-name ban.
const serviceCalls = [
  ["54yyyu", "zotero_search_items", "search"],
  ["kujenga", "zotero_search_items", "search"],
  ["beaver", "get_item_details", "metadata"],
  ["cookjohn", "get_item_details", "metadata"],
  ["zotseek", "find_similar", "search"],
];

test("each third-party switch filters only that service and fails closed for ambiguous legacy tools", async () => {
  const env = setup();
  const { receiver, events } = env;
  const token = await env.enable();
  let refreshes = 0,
    sequence = 0;
  receiver.onReceipt(() => refreshes++);
  const send = async (fields) => {
    const callId = (++sequence).toString(16).padStart(32, "0");
    const data = { ...search, ...fields, callId };
    assert.equal(await env.endpoint().init(request(data, token)), 204);
  };
  for (const [off, tool, action] of serviceCalls) {
    const start = events.length;
    await receiver.setServiceEnabled(off, false);
    await send({ tool, action });
    if (off === "beaver") await send({ tool: "list_items" });
    assert.equal(events.length, start, off);
    const expected = [];
    for (const [service, tool, action] of serviceCalls) {
      assert.equal(receiver.isServiceEnabled(service), service !== off);
      await send({ service, tool, action });
      if (service !== off) expected.push(service);
    }
    assert.deepEqual(
      events.slice(start).map((e) => e.service),
      expected,
    );
    // Disabling an unrelated adapter must not suppress legacy hooks.
    await send({ tool: off === "beaver" ? "search" : "list_items" });
    assert.equal(events.length, start + expected.length + 1);
    assert.equal(events.at(-1).service, undefined);
    await receiver.setServiceEnabled(off, true);
    await send({ tool, action });
    assert.equal(events.length, start + expected.length + 2);
    assert.equal(events.at(-1).service, undefined);
    assert.equal(refreshes, events.length);
  }
});

test("service preferences persist without enabling the endpoint, rotating its token or changing native tracking", async () => {
  const env = setup();
  const { receiver, prefs, events } = env;
  for (const [id] of serviceCalls)
    assert.equal(receiver.isServiceEnabled(id), true);
  assert.equal(prefs.size, 0);
  for (const [id] of serviceCalls) await receiver.setServiceEnabled(id, false);
  assert.equal(receiver.isEnabled(), false);
  await env.enable();
  await receiver.setEnabled(false);
  const token = await env.enable();
  const since = receiver.enabledSince();
  receiver.stop();
  const next = env.create();
  for (const [id] of serviceCalls)
    assert.equal(next.isServiceEnabled(id), false);
  const send = () =>
    env.endpoint().init(request({ ...search, service: "kujenga" }, token));
  assert.equal(await send(), 204);
  assert.equal(events.length, 0);
  const native = {
    ...search,
    service: "zotracer",
    tool: "search_papers",
    libraryId: null,
  };
  assert.equal(await next.recordNative(native), true);
  assert.deepEqual(events, [native]);
  await next.setServiceEnabled("kujenga", true);
  assert.equal(await send(), 204);
  assert.equal(events[1].service, "kujenga");
  assert.equal(next.enabledSince(), since);
  assert.equal(next.isServiceEnabled("54yyyu"), false);
  next.stop();
});

test("invalid service identifiers, non-boolean values and stopped receivers cannot change preferences", async () => {
  const { receiver, prefs } = setup();
  for (const id of [
    "zotracer",
    "local-api",
    "proxy",
    "unknown",
    "__proto__",
    "toString",
    "beaver.enabled",
    null,
    ["beaver"],
  ]) {
    assert.equal(receiver.isServiceEnabled(id), false);
    await assert.rejects(async () => receiver.setServiceEnabled(id, false));
  }
  for (const value of [0, 1, null, undefined, "false", {}])
    await assert.rejects(async () =>
      receiver.setServiceEnabled("beaver", value),
    );
  receiver.stop();
  await assert.rejects(async () => receiver.setServiceEnabled("beaver", false));
  assert.equal(prefs.size, 0);
});

test("a disabled service still validates the receipt and pairing before skipping all library lookups", async () => {
  const env = setup();
  const { receiver, Zotero, events, prefs } = env;
  const token = await env.enable();
  await receiver.setServiceEnabled("beaver", false);
  let lookups = 0;
  Zotero.Groups.getLibraryIDFromGroupID = () => {
    lookups++;
    return 6;
  };
  Zotero.Items.getByLibraryAndKeyAsync = async () => {
    lookups++;
  };
  const data = {
    ...search,
    service: "beaver",
    tool: "list_items",
    groupId: 123,
    targets: [{ itemKey: "PAPER001" }],
  };
  const send = (message) => env.endpoint().init(message);
  const signed = request(data, token);
  assert.equal(
    await send({ ...signed, data: { ...data, resultCount: 2 } }),
    403,
  );
  assert.equal(await send(request({ ...data, query: "PRIVATE" }, token)), 400);
  assert.equal(await send(request({ ...data, tool: "search" }, token)), 400);
  assert.equal(await send(signed), 204);
  signed.headers["x-zotracer-managed"] = "1";
  assert.equal(await send(signed), 403);
  prefs.set("extensions.zotero.zotracer.mcp.connected.codex", "1");
  assert.equal(await send(signed), 204);
  assert.equal(lookups, 0);
  assert.deepEqual(events, []);
});

test("signed Beaver annotation batches with explicit zero additions never count as writes", async () => {
  const env = setup();
  const token = await env.enable();
  let lookups = 0,
    notifications = 0;
  env.receiver.onReceipt(() => notifications++);
  env.Zotero.Items.getByLibraryAndKeyAsync = async () => {
    lookups++;
    return { libraryID: 5, key: "PAPER001", isRegularItem: () => true };
  };
  const send = (data, key = token) => env.endpoint().init(request(data, key));
  for (const tool of [
    "create_highlight_annotations",
    "create_note_annotations",
  ]) {
    const batch = {
      ...search,
      tool,
      action: "write",
      itemKey: "PAPER001",
      resultCount: 0,
    };
    assert.equal(await send(batch, "invalid"), 403);
    assert.equal(await send(batch), 204);
    assert.equal(await send({ ...batch, service: "beaver" }), 204);
  }
  assert.equal(lookups, 0);
  assert.equal(notifications, 0);
  assert.deepEqual(env.events, []);
  const legacy = {
    ...search,
    service: "beaver",
    action: "write",
    tool: "create_note_annotations",
  };
  delete legacy.resultCount;
  assert.equal(await send(legacy), 204);
  assert.equal(
    await send({
      ...search,
      service: "beaver",
      tool: "list_items",
      resultCount: 0,
    }),
    204,
  );
  assert.equal(env.events.length, 2);
  assert.equal(notifications, 2);
});

test("turning off a service while resolving a paper prevents a later write and notification", async () => {
  const env = setup();
  const token = await env.enable();
  const started = Promise.withResolvers(),
    pending = Promise.withResolvers();
  let refreshes = 0;
  env.receiver.onReceipt(() => refreshes++);
  env.Zotero.Items.getByLibraryAndKeyAsync = async () => {
    started.resolve();
    return pending.promise;
  };
  const receipt = env.endpoint().init(
    request(
      {
        ...search,
        service: "beaver",
        tool: "read_attachment",
        action: "pages",
        itemKey: "PDF12345",
      },
      token,
    ),
  );
  await started.promise;
  await env.receiver.setServiceEnabled("beaver", false);
  pending.resolve({ libraryID: 5, key: "PAPER123", isRegularItem: () => true });
  assert.equal(await receipt, 204);
  assert.equal(refreshes, 0);
  assert.deepEqual(env.events, []);
});

test("kujenga setup requires an active MCP receiver and a listening local API, and serializes configuration changes", async () => {
  const { receiver, prefs, Zotero } = setup();
  let prepared = 0;
  receiver.connectors = () => ({
    async prepareKujenga() {
      prepared++;
      return "codex-config";
    },
  });
  await assert.rejects(receiver.prepareKujenga());
  await receiver.setEnabled(true);
  await assert.rejects(receiver.prepareKujenga());
  prefs.set("httpServer.localAPI.enabled", true);
  await assert.rejects(receiver.prepareKujenga());
  Zotero.Server.port = 23124;
  prefs.set("httpServer.localAPI.enabled", false);
  await assert.rejects(receiver.prepareKujenga());
  assert.equal(prepared, 0);
  prefs.set("httpServer.localAPI.enabled", true);
  await receiver.setServiceEnabled("kujenga", false);
  await assert.rejects(receiver.prepareKujenga());
  assert.equal(prepared, 0);
  await receiver.setServiceEnabled("kujenga", true);
  const preparing = receiver.prepareKujenga();
  await assert.rejects(receiver.prepareKujenga());
  assert.equal(await preparing, "codex-config");
  assert.equal(prepared, 1);
  await receiver.setEnabled(false);
  await assert.rejects(receiver.prepareKujenga());
  assert.equal(prepared, 1);
});

test("pairing time persists on restart and only newly stored calls notify the dashboard", async () => {
  const env = setup((data) => data.callId !== search.callId);
  const token = await env.enable();
  const pairedAt = env.receiver.enabledSince();
  assert.ok(pairedAt > 0 && pairedAt <= Date.now());
  env.receiver.stop();
  const current = env.create();
  assert.equal(current.enabledSince(), pairedAt);
  let refreshes = 0;
  const remove = current.onReceipt(() => refreshes++);
  const endpoint = env.endpoint();
  assert.equal(await endpoint.init(request(search, token)), 204);
  assert.equal(refreshes, 0);
  const record = (id) =>
    endpoint.init(
      request({ ...search, client: "cursor", callId: id.repeat(32) }, token),
    );
  assert.equal(await record("c"), 204);
  assert.equal(refreshes, 1);
  remove();
  assert.equal(await record("d"), 204);
  assert.equal(refreshes, 1);
  current.stop();
});

test("receiver refuses browsers, missing or invalid signatures and sensitive or inconsistent fields", async () => {
  const env = setup();
  const token = await env.enable();
  const endpoint = env.endpoint();
  const valid = request(search, token);
  for (const input of [
    { ...valid, method: "GET" },
    { ...valid, headers: {} },
    { ...valid, headers: { ...valid.headers, origin: "null" } },
    { ...valid, data: { ...search, resultCount: 24 } },
    request(search, "0".repeat(32)),
    request({ ...search, query: "private" }, token),
    request({ ...search, tool: "zotero_index" }, token),
    request({ ...search, action: "fulltext" }, token),
    request({ ...search, itemKey: "ABCDEFGH" }, token),
    request({ ...search, callId: "raw prompt" }, token),
    request({ ...search, resultCount: -1 }, token),
    request({ ...search, client: "unknown" }, token),
    request({ ...search, agent: "cursor" }, token),
    request({ ...search, groupId: 0 }, token),
    request({ ...search, groupId: 900 }, token),
    request(null, token),
  ])
    assert.ok([400, 403].includes(await endpoint.init(input)));
  assert.deepEqual(env.events, []);
});

test("a signed attachment lookup resolves the group parent, without leaking local metadata", async () => {
  const env = setup();
  const token = await env.enable();
  const call = {
    client: "claude-code",
    callId: search.callId,
    tool: "read_attachment",
    action: "pages",
    groupId: 123,
    itemKey: "PDF12345",
  };
  env.items.set("6:PDF12345", { libraryID: 6, parentID: 4 });
  env.items.set(4, {
    libraryID: 6,
    key: "PAPER123",
    title: "private",
    isRegularItem: () => true,
  });
  const endpoint = env.endpoint();
  assert.equal(await endpoint.init(request(call, token)), 204);
  const { groupId, ...rest } = call;
  assert.deepEqual(env.events, [
    { ...rest, libraryId: 6, itemKey: "PAPER123" },
  ]);
  env.items.get(4).libraryID = 5;
  assert.equal(await endpoint.init(request(call, token)), 400);
  assert.equal(env.events.length, 1);
});

test("disabling the receiver cancels requests still resolving a local item", async () => {
  const env = setup();
  const token = await env.enable();
  let complete, started;
  const waiting = new Promise((resolve) => {
    started = resolve;
  });
  env.items.set(
    "5:PDF12345",
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const get = env.items.get.bind(env.items);
  env.items.get = (id) => {
    started();
    return get(id);
  };
  const pending = env.endpoint().init(
    request(
      {
        ...search,
        tool: "read_attachment",
        action: "pages",
        itemKey: "PDF12345",
      },
      token,
    ),
  );
  await waiting;
  await env.receiver.setEnabled(false);
  complete({ libraryID: 5, key: "PDF12345", isRegularItem: () => true });
  assert.equal(await pending, 403);
  assert.deepEqual(env.events, []);
});

test("the standalone hook and receiver agree on the accepted actions", () => {
  const { TOOL_ACTIONS } = require("../scripts/mcp-activity.cjs");
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  for (const [tool, action] of Object.entries(TOOL_ACTIONS))
    assert.ok(
      validMcpActivity({
        ...search,
        tool,
        action,
        resultCount: action === "auxiliary" ? undefined : search.resultCount,
      }),
      tool,
    );
});

test("auxiliary deliveries are signed, filtered per service and never resolve targets", async () => {
  const { activityForHook } = require("../scripts/mcp-activity.cjs");
  const env = setup();
  const token = await env.enable();
  const send = (data, signature = token) =>
    env.endpoint().init(request(data, signature));
  const data = activityForHook("codex", {
    session_id: "private",
    tool_use_id: "private",
    hook_event_name: "PostToolUse",
    tool_name: "mcp__beaver__list_tags",
    tool_input: { library: "g123" },
    tool_response: {
      structuredContent: {
        items: [{ item_id: "g123-PAPER001" }],
        tags: ["private"],
      },
    },
  });
  assert.equal(data.action, "auxiliary");
  for (const extra of [
    { action: "search" },
    { service: "zotracer" },
    { tool: "search_by_topic" },
    { tool: "index_status" },
    { itemKey: "PAPER001" },
    { targets: [{ itemKey: "PAPER001", personal: true }] },
    { groupId: 123 },
    { resultCount: 1 },
  ]) {
    assert.equal(await send({ ...data, ...extra }), 400);
  }
  assert.equal(await send(data, "wrong"), 403);
  await env.receiver.setServiceEnabled("beaver", false);
  assert.equal(await send(data), 204);
  assert.deepEqual(env.events, []);
  await env.receiver.setServiceEnabled("beaver", true);
  assert.equal(await send(data), 204);
  assert.deepEqual(env.events, [{ ...data, libraryId: null }]);
});

test("an unscoped search has no personal library attribution", async () => {
  const env = setup();
  const token = await env.enable();
  assert.equal(
    await env
      .endpoint()
      .init(request({ ...search, tool: "search_by_topic" }, token)),
    204,
  );
  assert.equal(env.events[0].libraryId, null);
});

test("bare Zotero MCP keys resolve only when unique across local libraries", async () => {
  const env = setup();
  const token = await env.enable();
  const paper = { libraryID: 6, key: "PAPER123", isRegularItem: () => true };
  env.items.set("6:PAPER123", paper);
  const payload = {
    client: "codex",
    tool: "zotero_get_item_fulltext",
    action: "fulltext",
    callId: search.callId,
    itemKey: "PAPER123",
  };
  const endpoint = env.endpoint();
  assert.equal(await endpoint.init(request(payload, token)), 204);
  assert.equal(env.events[0].libraryId, 6);
  assert.equal(env.events[0].itemKey, "PAPER123");
  env.items.set("5:PAPER123", { ...paper, libraryID: 5 });
  assert.equal(
    await endpoint.init(request({ ...payload, callId: "c".repeat(32) }, token)),
    204,
  );
  assert.equal(env.events[1].libraryId, null);
  assert.equal(env.events[1].itemKey, undefined);
});

test("signed deletes count trashed and missing targets but still validate explicit groups", async () => {
  const env = setup();
  const token = await env.enable();
  const send = (data) => env.endpoint().init(request(data, token));
  const removed = {
    client: "codex",
    tool: "zotero_delete_item",
    action: "write",
    callId: search.callId,
  };
  env.items.set("5:PAPER123", { libraryID: 5, deleted: true });
  assert.equal(await send({ ...removed, itemKey: "PAPER123" }), 204);
  const annotation = {
    ...removed,
    tool: "zotero_delete_annotation",
    callId: "c".repeat(32),
  };
  assert.equal(
    await send({ ...annotation, groupId: 123, itemKey: "GONE1234" }),
    204,
  );
  assert.equal(
    await send({ ...annotation, groupId: 999, itemKey: "GONE1234" }),
    400,
  );
  assert.deepEqual(env.events, [
    { ...removed, libraryId: null },
    { ...annotation, libraryId: 6 },
  ]);
});

async function memoryRepository(t) {
  const { Connection } = require("./helpers/sqlite.cjs");
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  const { McpRepository } = loadTS("src/modules/db/mcp.ts");
  const db = new Connection();
  t.after(() => db.closeDatabase());
  await initializeDatabase(db);
  return new McpRepository(db);
}

// Simulate Zotero's HTTP parser without opening a socket on the user's port.
function mockPdfDeliveries(t, env) {
  const { EventEmitter } = require("node:events");
  env.items.set("5:PDF12345", { libraryID: 5, parentID: 17 });
  env.items.set(17, {
    libraryID: 5,
    key: "PAPER123",
    isRegularItem: () => true,
  });
  const attempts = [];
  t.mock.method(
    require("node:http"),
    "request",
    ({ method, path, headers }) => {
      const req = new EventEmitter();
      req.end = (body) => {
        const response = new env.endpoints[path]().init({
          method,
          data: JSON.parse(body),
          headers: Object.fromEntries(
            Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
          ),
        });
        attempts.push({ req, response, body, headers });
      };
      return req;
    },
  );
  return attempts;
}

test("six client envelopes preserve one highlight per call through replay and parent resolution", async (t) => {
  const { runHook } = require("../scripts/mcp-activity.cjs");
  const { Readable } = require("node:stream");
  const repo = await memoryRepository(t);
  const env = setup((event) => repo.record(event, Date.now()));
  const token = await env.enable();
  const attempts = mockPdfDeliveries(t, env);
  let recorded = 0;
  env.receiver.onReceipt(() => recorded++);

  const tool = "create_highlight_annotations";
  const args = { attachment_id: "u-PDF12345", items: [{ text: "PRIVATE" }] };
  const text = JSON.stringify({
    attachment_id: args.attachment_id,
    total_created: 1,
    total_failed: 0,
    created: [{ annotation_id: "u-SECRET11", zotero_key: "SECRET11" }],
  });
  const content = [{ type: "text", text }];
  const result = { isError: false, content };
  const hook = {
    hook_event_name: "PostToolUse",
    session_id: "shared-session",
    tool_use_id: "shared-call",
    tool_name: "mcp__beaver-zotero__" + tool,
    tool_input: args,
    tool_response: result,
  };
  // Deliberately reuse the same IDs across clients. A retransmission is
  // local to one client, even when another client saw the same payload.
  const cases = {
    codex: hook,
    workbuddy: { ...hook, tool_response: content },
    "deepseek-harness": {
      ...hook,
      tool_response: { ...result, value: { content } },
    },
    "minimax-code": {
      ...hook,
      tool_name: "mcp__beaver_zotero__" + tool,
      tool_response: { details: { mcp: result } },
    },
    cursor: {
      hook_event_name: "afterMCPExecution",
      conversation_id: hook.session_id,
      tool_call_id: hook.tool_use_id,
      mcp_server_name: "beaver-zotero",
      tool_name: tool,
      tool_input: JSON.stringify(args),
      result_json: text,
    },
    antigravity: {
      hookEventName: "PostToolUse",
      conversationId: hook.session_id,
      toolCall: {
        id: hook.tool_use_id,
        name: "call_mcp_tool",
        args: { ServerName: "beaver-zotero", ToolName: tool, Arguments: args },
      },
      result: text,
    },
  };
  for (const [client, payload] of Object.entries(cases)) {
    const input = Buffer.from(JSON.stringify(payload));
    for (let i = 0; i < 2; i++) {
      await runHook(client, Readable.from([input]), {
        ZOTRACER_MCP_TOKEN: token,
      });
      const attempt = attempts.shift();
      assert.ok(attempt, client);
      assert.doesNotMatch(attempt.body, /PRIVATE|SECRET|shared-/);
      assert.equal(await attempt.response, 204, client);
      attempt.req.emit("response", { statusCode: 204, resume() {} });
    }
  }
  const rows = await repo.metrics({});
  assert.equal(recorded, 6);
  assert.deepEqual(
    Array.from(rows, (row) => row.client).sort(),
    Object.keys(cases).sort(),
  );
  for (const row of rows) {
    assert.equal(row.articleKey, "PAPER123");
    assert.equal(row.resultCount, 1);
    assert.equal(row.service, "beaver");
    assert.equal(row.tool, tool);
  }
});

test("Antigravity retries a lost acknowledgement and a 503 without double counting either batch", async (t) => {
  const { runHook } = require("../scripts/mcp-activity.cjs");
  const { Readable } = require("node:stream");
  const repo = await memoryRepository(t);
  let failNext = false;
  const env = setup((event) => {
    if (failNext) {
      failNext = false;
      throw new Error("Temporary database failure");
    }
    return repo.record(event, Date.now());
  });
  const token = await env.enable();
  let receipts = 0;
  env.receiver.onReceipt(() => receipts++);
  const attempts = mockPdfDeliveries(t, env);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [id, status, total] of [
    ["first", 204, 1],
    ["second", 503, 2],
  ]) {
    failNext = status === 503;
    const hook = {
      hookEventName: "PostToolUse",
      conversationId: "session",
      toolCall: {
        id,
        name: "call_mcp_tool",
        args: {
          ServerName: "beaver-zotero",
          ToolName: "create_highlight_annotations",
          Arguments: { attachment_id: "u-PDF12345" },
        },
      },
      result: JSON.stringify({ total_created: 9 }),
    };
    const input = Readable.from([Buffer.from(JSON.stringify(hook))]);
    await runHook("antigravity", input, { ZOTRACER_MCP_TOKEN: token });
    const first = attempts.at(-1);
    assert.equal(await first.response, status);
    // The first batch committed before the socket reset. The next batch
    // failed before insertion, so both scenarios have exactly one row here.
    assert.equal((await repo.metrics({})).length, 1);
    if (status === 204) first.req.emit("error", { code: "ECONNRESET" });
    else first.req.emit("response", { statusCode: status, resume() {} });
    t.mock.timers.tick(3000);
    assert.equal(attempts.length, total * 2);
    const retry = attempts.at(-1);
    assert.equal(retry.body, first.body);
    assert.deepEqual(retry.headers, first.headers);
    assert.equal(await retry.response, 204);
    retry.req.emit("response", { statusCode: 204, resume() {} });
    t.mock.timers.tick(3000);
    assert.equal(attempts.length, total * 2);
    assert.equal(receipts, total);
    const rows = await repo.metrics({});
    assert.equal(rows.length, total);
    assert.ok(
      rows.every(
        (row) =>
          row.client === "antigravity" &&
          row.resultCount === 9 &&
          row.articleKey === "PAPER123",
      ),
    );
  }
  assert.notEqual(
    JSON.parse(attempts[0].body).callId,
    JSON.parse(attempts[2].body).callId,
  );
});

test("delete retries count once and never credit surviving same-key papers", async (t) => {
  const repo = await memoryRepository(t);
  const env = setup((event) => repo.record(event, Date.now()));
  const token = await env.enable();
  // A deletion in the personal library leaves one matching key in a group.
  env.items.set("6:PAPER123", {
    libraryID: 6,
    key: "PAPER123",
    isRegularItem: () => true,
  });
  const deletion = {
    client: "codex",
    action: "write",
    tool: "zotero_delete_item",
    callId: search.callId,
  };
  const call = { ...deletion, itemKey: "PAPER123" };
  const batch = {
    ...deletion,
    targets: [{ itemKey: "PAPER123" }, { itemKey: "GONE1234" }],
    callId: "d".repeat(32),
  };
  for (const data of [call, call, batch])
    assert.equal(await env.endpoint().init(request(data, token)), 204);
  const rows = await repo.metrics({});
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.libraryId, null);
    assert.equal(row.articleKey, null);
    assert.equal(row.linkedArticles, undefined);
  }
});

test("a standalone PDF is a tool call without a bibliographic paper", async () => {
  const env = setup();
  const token = await env.enable();
  env.items.set("5:PDF12345", {
    libraryID: 5,
    key: "PDF12345",
    isRegularItem: () => false,
  });
  const payload = {
    client: "codex",
    tool: "read_attachment",
    action: "pages",
    callId: search.callId,
    itemKey: "PDF12345",
  };
  assert.equal(await env.endpoint().init(request(payload, token)), 204);
  assert.equal(env.events[0].libraryId, 5);
  assert.equal(env.events[0].itemKey, undefined);
});

test("PostToolUse through a signed request and SQLite to the later-open metric", async (t) => {
  const { runHook } = require("../scripts/mcp-activity.cjs");
  const { Readable } = require("node:stream");
  const { Connection, hash } = require("./helpers/sqlite.cjs");
  const model = (await import("../src/dashboard/model.mjs")).default;
  let instant = Date.now() - 1000;
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Date: class extends Date {
      static now() {
        return instant;
      }
    },
    Zotero: {
      DBConnection: Connection,
      Libraries: { getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
    },
  });
  const manager = DatabaseManager.getInstance();
  t.after(() => manager.cleanup());
  const env = setup((data) => manager.recordMcpActivity(data));
  const token = await env.enable();
  const attempts = mockPdfDeliveries(t, env);
  const hook = {
    hook_event_name: "PostToolUse",
    session_id: "s",
    tool_name: "mcp__beaver_zotero__read_attachment",
    tool_input: { attachment_id: "u-PDF12345" },
    tool_response: { content: [{ type: "text", text: "PRIVATE PDF" }] },
  };
  let receipts = 0;
  env.receiver.onReceipt(() => receipts++);
  for (const field of ["tool_use_id", "tool_use_id", "tool_call_id"]) {
    const input = Buffer.from(JSON.stringify({ ...hook, [field]: "tool-1" }));
    await runHook("codex", Readable.from([input]), {
      ZOTRACER_MCP_TOKEN: token,
    });
    assert.equal(await attempts.shift().response, 204);
  }
  assert.equal(receipts, 1);
  assert.equal((await manager.getDashboardSummary()).total, 0);
  assert.equal((await manager.getMcpActivities()).length, 1);
  const calls = await manager.getDashboardActivitiesPage({ actor: "all" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].openedAfter, false);
  assert.equal(model.summarize(calls).articles, 1);
  const article = {
    libraryID: 5,
    key: "PAPER123",
    localID: 17,
    itemType: "journalArticle",
    article: {},
    title: "Local title",
  };
  instant += 500;
  await manager.logActivity({
    article,
    subject: article,
    sourceType: "tab",
    event: "select",
    sourceID: "tab",
    timestamp: instant,
  });
  const rows = await manager.getMcpActivities();
  assert.equal(rows[0].articleTitle, "Local title");
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE/);
  const history = await manager.getDashboardActivitiesPage({ actor: "all" });
  assert.equal(history.find((r) => r.actor === "ai").openedAfter, true);
  const counts = model.summarize(history);
  assert.equal(counts.total, 2);
  assert.equal(counts.ai, 1);
  assert.equal(counts.reading, 1);
  assert.equal(counts.articles, 1);
  assert.equal(model.rankArticles(history)[0].count, 2);
  assert.equal(
    model.milestones(history).find((b) => b.id === "papers").metric,
    1,
  );
  assert.equal((await manager.getDashboardSummary()).reading, 1);

  // Replaying a delivered receipt must not inflate the batch size or the
  // paper's attention score. Only the compact receipt may cross the hook.
  for (const count of [13, 13, 12]) {
    const input = Buffer.from(
      JSON.stringify({
        ...hook,
        tool_use_id: "batch-" + count,
        tool_name: "mcp__beaver_zotero__create_highlight_annotations",
        tool_response: {
          structuredContent: {
            created: Array.from({ length: count }, (_, i) => ({
              annotation_id: "u-TEST" + count + String(i).padStart(2, "0"),
              text: "PRIVATE",
            })),
            total_created: count,
            total_failed: 0,
          },
        },
      }),
    );
    await runHook("codex", Readable.from([input]), {
      ZOTRACER_MCP_TOKEN: token,
    });
    assert.equal(await attempts.shift().response, 204);
  }
  assert.equal(receipts, 3);
  const updated = await manager.getDashboardActivitiesPage({ actor: "ai" });
  const writes = updated.filter((row) => row.event === "write");
  assert.deepEqual(Array.from(writes, (r) => r.resultCount).sort(), [12, 13]);
  assert.ok(writes.every((r) => r.articleKey === "PAPER123"));
  assert.doesNotMatch(JSON.stringify(updated), /PRIVATE|u-TEST/);
  assert.equal(model.summarize(updated).ai, 3);
  assert.equal(model.rankArticles(updated)[0].count, 3);
});

test("signed result refs deduplicate across child items and preserve distinct libraries", async () => {
  const env = setup(),
    token = await env.enable();
  const item = (libraryID, key) => ({
    key,
    libraryID,
    isRegularItem: () => true,
  });
  env.items.set("5:PAPER001", item(5, "PAPER001"));
  env.items.set("6:PAPER001", item(6, "PAPER001"));
  env.items.set(11, env.items.get("6:PAPER001"));
  env.items.set("6:FILE0001", { libraryID: 6, parentID: 11 });
  env.items.set("5:PAPER002", item(5, "PAPER002"));
  const data = {
    ...search,
    targets: [
      { itemKey: "PAPER001" },
      { itemKey: "FILE0001", groupId: 123 },
      { itemKey: "PAPER001", groupId: 123 },
      { itemKey: "PAPER001", personal: true },
      { itemKey: "PAPER002" },
      { itemKey: "UNKNOWN1" },
      { itemKey: "PAPER002", groupId: 300 },
    ],
  };
  assert.equal(await env.endpoint().init(request(data, token)), 204);
  assert.equal(env.events.length, 1);
  assert.equal(env.events[0].libraryId, null);
  assert.deepEqual(JSON.parse(JSON.stringify(env.events[0].articles)), [
    { libraryId: 6, itemKey: "PAPER001" },
    { libraryId: 5, itemKey: "PAPER001" },
    { libraryId: 5, itemKey: "PAPER002" },
  ]);
  assert.doesNotMatch(JSON.stringify(env.events), /targets|UNKNOWN1|FILE0001/);
  const batch = { ...data, tool: "get_item_details", action: "metadata" };
  assert.equal(await env.endpoint().init(request(batch, token)), 204);
  assert.equal(env.events[1].articles.length, 3);
  for (const bad of [
    { targets: [{ itemKey: "PAPER001", title: "PRIVATE" }] },
    { targets: [{ itemKey: "PAPER001", personal: true, groupId: 123 }] },
    { targets: [{ itemKey: "PAPER001", groupId: -1 }] },
    { targets: [{ itemKey: "PAPER001", personal: "PRIVATE" }] },
    { targets: ["PAPER001"] },
    { targets: [{ itemKey: "not a key" }] },
    { targets: null },
    {
      targets: [{ itemKey: "PAPER001" }],
      action: "metadata",
      tool: "get_item_details",
      itemKey: "PAPER001",
    },
    { articles: [{ itemKey: "PAPER001", libraryId: 5 }] },
  ])
    assert.equal(
      await env.endpoint().init(request({ ...search, ...bad }, token)),
      400,
    );
  assert.equal(env.events.length, 2);
});

test("a signed search and batch retain separate calls and resolve unseen paper titles from Zotero", async (t) => {
  const { activityForHook } = require("../scripts/mcp-activity.cjs");
  const { Connection, hash } = require("./helpers/sqlite.cjs");
  const model = (await import("../src/dashboard/model.mjs")).default;
  const items = new Map();
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: Connection,
      Libraries: { getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
      Items: {
        getIDFromLibraryAndKey: (libraryId, key) =>
          items.get(libraryId + ":" + key)?.id,
        getAsync: async (ids) => ids.map((id) => items.get(id)),
      },
    },
  });
  const manager = DatabaseManager.getInstance();
  t.after(() => manager.cleanup());
  const env = setup((event) => manager.recordMcpActivity(event));
  const token = await env.enable();
  for (const [id, key] of [
    [11, "PAPER001"],
    [12, "PAPER002"],
  ]) {
    const item = {
      libraryID: 5,
      key,
      id,
      isRegularItem: () => true,
      getField: () => "Local title " + id,
    };
    env.items.set("5:" + key, item);
    items.set("5:" + key, item);
    items.set(id, item);
  }
  const hook = (tool, input, ids) =>
    activityForHook("codex", {
      hook_event_name: "PostToolUse",
      session_id: "session",
      tool_use_id: tool,
      tool_name: "mcp__beaver-zotero__" + tool,
      tool_input: input,
      tool_response: {
        structuredContent: {
          items: ids.map((item_id) => ({ item_id, title: "PRIVATE" })),
        },
      },
    });
  const ids = ["u-PAPER002", "u-PAPER001"];
  const query = hook("list_items", { library: "u" }, [...ids, ids[0]]);
  const batch = hook("get_item_details", { item_ids: ids }, ids);
  for (const data of [query, query, batch]) {
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE/);
    assert.equal(await env.endpoint().init(request(data, token)), 204);
  }
  const rows = await manager.getDashboardActivitiesPage({ actor: "ai" });
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.event === "search").resultCount, 3);
  assert.equal(model.summarize(rows).ai, 2);
  assert.equal(
    (await manager.getDashboardSummary({ actor: "ai" })).articles,
    2,
  );
  assert.deepEqual(
    Array.from(model.rankArticles(rows), (r) => r.ai),
    [2, 2],
  );
  for (const row of [
    ...rows,
    ...(await manager.getMcpActivities()),
    ...(await manager.getDashboardDetails([-1, -2])),
  ]) {
    assert.deepEqual(
      Array.from(row.linkedArticles, (a) => [a.articleId, a.articleTitle]),
      [
        [12, "Local title 12"],
        [11, "Local title 11"],
      ],
    );
  }
  assert.equal((await manager.getDashboardSummary()).total, 0);
  // A recycled ID cannot attach an unrelated title to a historical hit.
  items.set(11, { ...items.get(11), key: "OTHER001" });
  const [detail] = await manager.getDashboardDetails([-1]);
  assert.equal(detail.linkedArticles[1].articleTitle, null);
  assert.equal(detail.linkedArticles[1].articleKey, "PAPER001");
});

test("signed submissions only allow declared service, tool and action combinations", () => {
  const { SERVICE_TOOLS } = require("../scripts/mcp-activity.cjs");
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  const { MCP_SERVICES } = loadTS("src/modules/db/mcp.ts");
  assert.deepEqual([...MCP_SERVICES].sort(), Object.keys(SERVICE_TOOLS).sort());
  for (const service of MCP_SERVICES) {
    for (const [tool, action] of Object.entries(SERVICE_TOOLS[service])) {
      assert.equal(
        validMcpActivity({
          ...search,
          tool,
          action,
          service,
          resultCount: action === "auxiliary" ? undefined : search.resultCount,
        }),
        true,
        service + " " + tool,
      );
    }
  }
  for (const [tool, action] of [
    ["get_content", "pages"],
    ["get_content", "notes"],
    ["get_content", "metadata"],
    ["search_annotations", "notes"],
    ["get_annotations", "notes"],
    ["fulltext_database", "fulltext"],
  ]) {
    assert.ok(
      validMcpActivity({ ...search, tool, action, service: "cookjohn" }),
    );
  }
  for (const service of [
    "cookjohn",
    "zotseek",
    "beaver",
    "PRIVATE",
    "toString",
    null,
    [],
  ]) {
    assert.equal(validMcpActivity({ ...search, service }), false);
  }
  assert.equal(
    validMcpActivity({ ...search, tool: "search", service: "cookjohn" }),
    false,
  );
  assert.equal(
    validMcpActivity({
      ...search,
      tool: "search",
      service: "zotseek",
      action: "toString",
    }),
    false,
  );
});

test("service distinguishes a cookjohn bare key from a Beaver personal reference and protects deleted items", async () => {
  const env = setup();
  const token = await env.enable();
  const send = async (
    service,
    tool = "get_item_details",
    action = "metadata",
  ) =>
    env
      .endpoint()
      .init(
        request(
          { ...search, itemKey: "PAPER001", service, tool, action },
          token,
        ),
      );
  const item = { key: "PAPER001", isRegularItem: () => true };
  env.items.set("6:PAPER001", { ...item, libraryID: 6 });
  assert.equal(await send("cookjohn"), 204);
  assert.equal(env.events[0].libraryId, 6);
  assert.equal(await send("cookjohn", "trash_item", "write"), 204);
  assert.equal(env.events[1].itemKey, undefined);
  env.items.set("5:PAPER001", { ...item, libraryID: 5 });
  assert.equal(await send("cookjohn"), 204);
  assert.equal(env.events[2].libraryId, null);
  assert.equal(env.events[2].itemKey, undefined);
  assert.equal(await send("beaver"), 204);
  assert.equal(env.events[3].libraryId, 5);
});

test("all five services agree on signed calls, overview, timeline and unique paper attention", async (t) => {
  const { activityForHook } = require("../scripts/mcp-activity.cjs");
  const { Connection, hash } = require("./helpers/sqlite.cjs");
  const model = await import("../src/dashboard/model.mjs");
  const { agentBreakdown } = await import("../src/dashboard/overview.mjs");
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: Connection,
      Libraries: { getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
      Items: { getIDFromLibraryAndKey: () => false },
    },
  });
  const manager = DatabaseManager.getInstance();
  t.after(() => manager.cleanup());
  const env = setup((event) => manager.recordMcpActivity(event));
  const token = await env.enable();
  for (const key of ["PAPER001", "PAPER002"])
    env.items.set("5:" + key, { key, libraryID: 5, isRegularItem: () => true });
  env.items.set("5:FILE0001", { libraryID: 5, parentID: 11 });
  env.items.set(11, env.items.get("5:PAPER001"));
  const calls = [
    [
      "beaver",
      "beaver-zotero",
      "list_items",
      { library: "u" },
      { items: [{ item_id: "u-PAPER001" }] },
    ],
    [
      "54yyyu",
      "zotero",
      "zotero_get_item_related",
      { item_key: "PAPER001" },
      "Related items",
    ],
    [
      "cookjohn",
      "zotero",
      "get_content",
      { attachmentKey: "FILE0001", pages: "1-3" },
      "PDF content",
    ],
    [
      "kujenga",
      "zotero",
      "zotero_search_items",
      { query: "PRIVATE" },
      "## 1. Research\n**Type**: journalArticle | **Date**: 2026 | **Key**: `PAPER002`",
    ],
    [
      "zotseek",
      "zotseek",
      "search",
      { query: "PRIVATE" },
      {
        results: ["PAPER001", "PAPER002", "PAPER001"].map((itemKey) => ({
          itemKey,
          libraryKey: "user",
        })),
      },
    ],
  ];
  for (const [service, server, tool, tool_input, result] of calls) {
    const data = activityForHook("codex", {
      hook_event_name: "PostToolUse",
      session_id: "offline",
      tool_use_id: tool,
      tool_name: "mcp__" + server + "__" + tool,
      tool_input,
      tool_response: {
        content: [
          {
            type: "text",
            text: typeof result === "string" ? result : JSON.stringify(result),
          },
        ],
      },
    });
    assert.equal(data?.service, service);
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE|PDF content/);
    for (let delivery = 0; delivery < 2; delivery++)
      assert.equal(await env.endpoint().init(request(data, token)), 204);
  }
  const rows = await manager.getDashboardActivitiesPage({ actor: "ai" });
  const stats = await manager.getMcpServiceStats();
  assert.deepEqual(
    Array.from(stats, (r) => [r.service, r.calls]).sort(),
    calls.map(([s]) => [s, 1]).sort(),
  );
  assert.equal(rows.length, 5);
  assert.equal((await manager.getDashboardSummary({ actor: "ai" })).total, 5);
  assert.equal(model.summarize(rows).ai, 5);
  const { sources } = agentBreakdown(rows);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].calls, 5);
  assert.equal(sources[0].services.length, 5);
  assert.deepEqual(
    Array.from(model.rankArticles(rows), (r) => r.ai),
    [4, 2],
  );
});
