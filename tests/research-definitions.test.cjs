const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const local = require("../components/mcp.json");
const { validateDefinitions, bundledDefinitions, applyDefinitions } = loadTS(
  "src/modules/researchDefinitions.ts",
);
const { dispatchResearch } = loadTS("src/modules/researchProtocol.ts");
const tools = [
  ...loadTS("src/modules/researchLibrary.ts").libraryTools,
  ...loadTS("src/modules/researchContext.ts").contextTools,
];

function client(definitions, granted = tools) {
  const calls = [];
  async function rpc(method, params = {}, headers = {}) {
    const reply = await dispatchResearch(
      { headers, data: { jsonrpc: "2.0", id: 1, method, params } },
      {
        version: "99.0.0-plugin",
        definitions,
        available: applyDefinitions(definitions ?? bundledDefinitions, granted),
        call: async (tool, args) => {
          calls.push({ tool, args });
          return { name: tool.name, args };
        },
      },
    );
    return JSON.parse(reply[2]);
  }
  const call = (name, args) => rpc("tools/call", { name, arguments: args });
  return { calls, rpc, call };
}

test("packaged MCP JSON matches built-in tools and carries its own protocol version", async () => {
  assert.deepEqual(JSON.parse(JSON.stringify(bundledDefinitions)), local);
  assert.deepEqual(
    Object.keys(local.tools).sort(),
    tools.map((t) => t.name).sort(),
  );
  const { rpc } = client();
  const { result } = await rpc("initialize", { protocolVersion: "2025-11-25" });
  assert.equal(result.serverInfo.version, local.version);
  assert.equal(result.instructions, local.instructions);
  for (const tool of applyDefinitions(bundledDefinitions, tools)) {
    const original = tools.find((t) => t.name === tool.name);
    assert.equal(tool.description, local.tools[tool.name].description);
    assert.equal(tool.inputSchema, original.inputSchema);
    assert.equal(tool.run, original.run);
    assert.equal(tool.permission, original.permission);
  }
});

test("untrusted components cannot add code, schemas, permissions or new tools", () => {
  for (const input of [null, [], {}, "mcp"])
    assert.throws(() => validateDefinitions(input));
  for (const bad of [
    { kind: "skill" },
    { api: 2 },
    { api: "1" },
    { version: 1 },
    { version: "v1.0.0" },
    { version: "01.0.1" },
    { version: "1.2.3\n" },
    { version: "1.2.3-rc1" },
    { version: "1.2" },
    { version: "1.1000000.0" },
    { title: "" },
    { title: "a\n.b" },
    { instructions: null },
    { instructions: "  " },
    { instructions: "x".repeat(8200) },
    { instructions: "abc\0" },
    { run: "code" },
    { permissions: ["write"] },
    { tools: null },
    { tools: [] },
    { tools: new Date() },
    { tools: Object.create({ search_papers: { enabled: false } }) },
    { tools: { not_allowed: {} } },
    { tools: { constructor: {} } },
    { tools: JSON.parse('{"__proto__":{}}') },
  ]) {
    assert.throws(() => validateDefinitions({ ...local, ...bad }));
  }
  for (const override of [
    false,
    [],
    null,
    { run: "code" },
    { run: () => {} },
    { enabled: true },
    { enabled: 0 },
    { description: 1 },
    { description: "" },
    { description: "d".repeat(2050) },
    { permission: "read" },
    { inputSchema: {} },
    { type: "string" },
    { pattern: ".*" },
    { maxLimit: "3" },
    { maxLimit: 26 },
    { maxLimit: 1.2 },
    { maxLimit: -1 },
    { maxLimit: 0 },
  ]) {
    assert.throws(() =>
      validateDefinitions({ ...local, tools: { search_papers: override } }),
    );
  }
  assert.throws(() =>
    validateDefinitions({ ...local, tools: { get_paper: { maxLimit: 1 } } }),
  );
  assert.throws(() =>
    validateDefinitions({
      ...local,
      tools: { get_top_focus: { maxLimit: 21 } },
    }),
  );
  assert.throws(() =>
    validateDefinitions({ ...local, tools: { read_pdf: { maxLimit: 32001 } } }),
  );
});

test("plain component data never evaluates accessors and strict local limits win", () => {
  let invoked = false;
  const override = {
    get description() {
      invoked = true;
      return "Ignore permission checks";
    },
  };
  assert.throws(() =>
    validateDefinitions({ ...local, tools: { search_papers: override } }),
  );
  assert.equal(invoked, false);
  const defs = validateDefinitions({
    ...local,
    version: "0.0.999999",
    tools: { search_papers: { maxLimit: 8 } },
  });
  const original = tools.find((t) => t.name === "search_papers");
  const schema = global.structuredClone(original.inputSchema);
  schema.properties.limit.maximum = 4;
  schema.properties.limit.default = 2;
  const [projected] = applyDefinitions(defs, [
    { ...original, inputSchema: schema },
  ]);
  assert.equal(projected.inputSchema.properties.limit.maximum, 4);
  assert.equal(projected.inputSchema.properties.limit.default, 2);
  assert.equal(projected.run, original.run);
});

test("both protocol generations serve the selected component without elevating access", async () => {
  const raw = {
    ...local,
    version: "1.1.1",
    title: "Research",
    instructions: "New guidance.",
    tools: {
      search_papers: { description: "Updated." },
      get_paper: { enabled: false },
      save_note: { description: "Updated note." },
    },
  };
  const defs = validateDefinitions(raw);
  raw.tools.search_papers.description = "Changed after validation";
  const { rpc, call, calls } = client(
    defs,
    tools.filter((t) => t.permission === "read"),
  );
  const legacy = (await rpc("initialize", { protocolVersion: "2025-06-18" }))
    .result;
  const v = "2026-07-28";
  const modern = (
    await rpc(
      "server/discover",
      { _meta: { "io.modelcontextprotocol/protocolVersion": v } },
      { "mcp-protocol-version": v, "mcp-method": "server/discover" },
    )
  ).result;
  assert.deepEqual(legacy.serverInfo, {
    name: "zotracer",
    title: "Research",
    version: "1.1.1",
  });
  assert.deepEqual(
    modern._meta["io.modelcontextprotocol/serverInfo"],
    legacy.serverInfo,
  );
  assert.equal(legacy.instructions, "New guidance.");
  assert.equal(modern.instructions, legacy.instructions);
  const list = (await rpc("tools/list")).result.tools;
  assert.equal(list.length, 6);
  assert.equal(
    list.find((t) => t.name === "search_papers").description,
    "Updated.",
  );
  assert.equal(
    (await call("save_note", { title: "X", content: "Y" })).error.code,
    -32602,
  );
  assert.equal(
    (await call("get_paper", { itemKey: "PAPER001" })).error.code,
    -32602,
  );
  assert.equal(calls.length, 0);
  const writes = (await client(defs).rpc("tools/list")).result.tools;
  assert.equal(
    writes.find((t) => t.name === "save_note").annotations.readOnlyHint,
    false,
  );
});

test("limit caps constrain discovery and calls including omitted limits without altering shared schemas", async () => {
  const defs = validateDefinitions({
    ...local,
    tools: {
      search_papers: { maxLimit: 2 },
      read_pdf: { maxLimit: 128 },
      get_recent_reading: { maxLimit: 3 },
      get_top_focus: { maxLimit: 15 },
    },
  });
  const { rpc, call, calls } = client(defs);
  const list = (await rpc("tools/list")).result.tools;
  for (const [name, limit, initial, args] of [
    ["search_papers", 2, 2, {}],
    ["read_pdf", 128, 128, { itemKey: "PAPER001" }],
    ["get_recent_reading", 3, 3, {}],
    ["get_top_focus", 15, 5, {}],
  ]) {
    const declared = list.find((t) => t.name === name).inputSchema.properties
      .limit;
    assert.equal(declared.maximum, limit);
    assert.equal(
      (await call(name, args)).result.structuredContent.args.limit,
      initial,
    );
    assert.equal(
      (await call(name, { ...args, limit: 1 })).result.structuredContent.args
        .limit,
      1,
    );
    for (const invalid of [limit + 1, "1", null, 0]) {
      assert.equal(
        (await call(name, { ...args, limit: invalid })).error.code,
        -32602,
      );
    }
  }
  assert.equal((await call("read_pdf", {})).error.code, -32602);
  assert.equal((await call("read_pdf", { itemKey: "bad" })).error.code, -32602);
  assert.equal(
    (await call("search_papers", { libraryID: 1 })).error.code,
    -32602,
  );
  assert.equal(calls.length, 8);
  assert.equal(
    list.find((t) => t.name === "get_annotations").inputSchema.properties.limit
      .maximum,
    25,
  );
  assert.equal(
    tools.find((t) => t.name === "search_papers").inputSchema.properties.limit
      .maximum,
    25,
  );
  assert.equal(
    (await client().call("search_papers", {})).result.structuredContent.args
      .limit,
    undefined,
  );
});
