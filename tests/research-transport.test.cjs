const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { loadTS } = require("./helpers/sqlite.cjs");

const run = promisify(execFile);
const { dispatchResearch } = loadTS("src/modules/researchProtocol.ts");
const { contextTools } = loadTS("src/modules/researchContext.ts");
const { route } = loadTS("src/modules/researchSetup.ts");
const secret = "0123456789abcdef".repeat(2);
const token = "Bearer zt3.codex." + secret;
const prefix = "io.modelcontextprotocol/";
const version = "2026-07-28";
const file = {
  uri: "skill://zotracer-research/SKILL.md",
  mimeType: "text/markdown",
  text: "文献随记",
  size: 12,
  digest: "fixture",
};
const rpc = (id, method, params = {}) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
});
const modern = (id, method, params = {}) =>
  rpc(id, method, {
    ...params,
    _meta: {
      [prefix + "protocolVersion"]: version,
      [prefix + "clientInfo"]: { name: "fixture", version: "1" },
      [prefix + "clientCapabilities"]: {},
    },
  });

const operations = (calls) => ({
  version: "3.0.0-test",
  available: contextTools,
  call: async (tool, args) => {
    calls.push({ name: tool.name, args });
    return { items: [{ title: "教学与学习" }] };
  },
  skill: async () => ({
    frontmatter: { name: "zotracer-research", description: "Research" },
    files: [file],
  }),
});

async function dispatch(data) {
  const headers = data.params._meta
    ? { "mcp-protocol-version": version, "mcp-method": data.method }
    : {};
  if (data.method === "tools/call") headers["mcp-name"] = data.params.name;
  if (data.method === "resources/read") headers["mcp-name"] = data.params.uri;
  const [status, responseHeaders, body] = await dispatchResearch(
    { method: "POST", headers, data },
    operations([]),
  );
  assert.equal(status, 200);
  assert.equal(responseHeaders["Cache-Control"], "no-store");
  return JSON.parse(body);
}

function assertPrivateResult(result) {
  assert.equal(result.resultType, "complete");
  assert.equal(result.ttlMs, 0);
  assert.equal(result.cacheScope, "private");
  assert.equal(result._meta[prefix + "serverInfo"].name, "zotracer");
}

function assertNoCacheFields(result) {
  assert.ok(!Object.hasOwn(result, "ttlMs"));
  assert.ok(!Object.hasOwn(result, "cacheScope"));
}

for (const method of [
  "server/discover",
  "tools/list",
  "resources/list",
  "resources/templates/list",
  "resources/read",
]) {
  test(`${method} returns private zero-TTL results only for modern MCP`, async () => {
    const params = method === "resources/read" ? { uri: file.uri } : {};
    const { result } = await dispatch(modern(1, method, params));
    assertPrivateResult(result);
    if (method !== "server/discover") {
      const legacy = await dispatch(rpc(2, method, params));
      assertNoCacheFields(legacy.result);
    }
  });
}

test("cache fields stay off other methods and failed resource reads", async () => {
  for (const data of [
    rpc(1, "initialize", { protocolVersion: "2025-11-25" }),
    modern(2, "ping"),
    modern(3, "tools/call", { name: "get_top_focus", arguments: { limit: 2 } }),
    modern(4, "skills/list"),
    modern(5, "skills/get", { uri: file.uri }),
  ]) {
    const { result } = await dispatch(data);
    assertNoCacheFields(result);
  }
  const failed = await dispatch(
    modern(6, "resources/read", { uri: "missing" }),
  );
  assert.equal(failed.error.code, -32002);
  assertNoCacheFields(failed.error);
  assert.ok(!Object.hasOwn(failed, "result"));
});

test("malformed explicit protocol versions cannot silently downgrade a tool call to legacy MCP", async () => {
  const calls = [];
  for (const value of [null, "", false, 0]) {
    const data = rpc(1, "tools/call", {
      name: "get_top_focus",
      _meta: { [prefix + "protocolVersion"]: value },
    });
    const [status] = await dispatchResearch(
      { method: "POST", headers: {}, data },
      operations(calls),
    );
    assert.equal(status, 400);
  }
  assert.equal(calls.length, 0);
});

test("a diagnostic failure cannot turn a successful call or tool list into an error", async () => {
  const calls = [];
  const ops = {
    ...operations(calls),
    onToolsSuccess() {
      throw Error("PRIVATE");
    },
  };
  for (const data of [
    rpc(1, "tools/call", { name: "get_top_focus" }),
    rpc(2, "tools/list"),
  ]) {
    const [status, , body] = await dispatchResearch(
      { method: "POST", headers: {}, data },
      ops,
    );
    assert.equal(status, 200);
    assert.ok(JSON.parse(body).result);
    assert.doesNotMatch(body, /PRIVATE|isError/);
  }
  assert.equal(calls.length, 1);
});

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zt-stdio-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const script = path.join(root, "zotracer-stdio.py");
  fs.copyFileSync(
    path.join(__dirname, "../addon/content/zotracer-stdio.py"),
    script,
  );
  const calls = [],
    requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const { method, headers } = req;
    requests.push({
      method,
      path: req.url,
      authenticated: headers.authorization === token,
      rpc: data.method,
      version: headers["mcp-protocol-version"],
      name: headers["mcp-name"],
      methodHeader: headers["mcp-method"],
    });
    if (data.method === "fixture/redirect") {
      res.writeHead(302, { Location: "/wrong-route" }).end();
      return;
    }
    const response = await dispatchResearch(
      { method, headers, data },
      operations(calls),
    );
    if (typeof response === "number") res.writeHead(response).end();
    else res.writeHead(response[0], response[1]).end(response[2]);
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  } catch (error) {
    if (["EACCES", "EPERM"].includes(error.code)) {
      t.skip("Local loopback sockets unavailable");
      return;
    }
    throw error;
  }
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  async function send(messages, url = base + route, authorization = token) {
    fs.writeFileSync(
      path.join(root, "connection.json"),
      JSON.stringify({ url, headers: { Authorization: authorization } }),
    );
    const pending = run("python3", ["-IB", script], {
      cwd: root,
      timeout: 15000,
    });
    pending.child.stdin.end(
      messages.map((m) => JSON.stringify(m) + "\n").join(""),
    );
    const { stdout, stderr } = await pending;
    assert.equal(stderr, "");
    assert.ok(!stdout.includes(secret));
    return stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }
  return { requests, calls, send, base };
}

test("Python stdio bridge runs legacy and modern RPC through ZoTracer dispatch on an ephemeral loopback port", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const params = {
    name: "get_top_focus",
    arguments: { query: "学习", limit: 2 },
  };
  const input = [
    rpc(0, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "fixture", version: "1" },
    }),
    rpc(undefined, "notifications/initialized"),
    rpc(1, "tools/list"),
    rpc("first", "tools/call", params),
    modern(2, "server/discover"),
    modern("catalog", "tools/list"),
    modern(3, "tools/call", params),
    modern(4, "skills/list"),
    modern(5, "resources/read", { uri: file.uri }),
    modern(6, "tools/call", { ...params, arguments: { limit: 99 } }),
  ];
  let output;
  try {
    output = await f.send(input);
  } catch (error) {
    if (error.code === "ENOENT") return t.skip("Python 3 unavailable");
    throw error;
  }
  assert.deepEqual(
    output.map((r) => r.id),
    [0, 1, "first", 2, "catalog", 3, 4, 5, 6],
  );
  assert.deepEqual(
    f.requests.map((r) => r.rpc),
    input.map((m) => m.method),
  );
  assert.ok(
    f.requests.every(
      (r) => r.authenticated && r.method === "POST" && r.path === route,
    ),
  );
  const [
    init,
    list,
    legacy,
    discover,
    catalog,
    call,
    skills,
    resource,
    invalid,
  ] = output;
  assert.equal(init.result.protocolVersion, "2025-11-25");
  assert.equal(init.result.serverInfo.name, "zotracer");
  assert.deepEqual(
    list.result.tools.map((tool) => tool.name),
    Array.from(contextTools, (tool) => tool.name),
  );
  assert.ok(list.result.tools.every((tool) => tool.annotations.readOnlyHint));
  assert.deepEqual(
    f.calls,
    [params, params].map((p) => ({ name: p.name, args: p.arguments })),
  );
  assert.deepEqual(legacy.result.structuredContent, {
    items: [{ title: "教学与学习" }],
  });
  assert.deepEqual(
    JSON.parse(call.result.content[0].text),
    legacy.result.structuredContent,
  );
  assertPrivateResult(discover.result);
  assertPrivateResult(catalog.result);
  assertPrivateResult(resource.result);
  assert.deepEqual(catalog.result.tools, list.result.tools);
  assertNoCacheFields(list.result);
  assert.ok(discover.result.capabilities.extensions[prefix + "skills"]);
  assert.equal(skills.result.skills[0].uri, file.uri);
  assert.equal(resource.result.contents[0].text, file.text);
  assert.equal(invalid.error.code, -32602);
  assert.ok(
    f.requests
      .slice(4)
      .every((r) => r.version === version && r.methodHeader === r.rpc),
  );
  assert.equal(f.requests[6].name, params.name);
  assert.equal(f.requests[8].name, file.uri);
});

test("Python stdio bridge rejects misdirected pairings and never follows redirects or prints credentials", async (t) => {
  const f = await fixture(t);
  if (!f) return;
  const valid = f.base + route;
  for (const [url, auth] of [
    [f.base + "/zotracer/mcp"],
    [valid + "?secret=" + secret],
    [valid.replace("http://", "http://user:" + secret + "@")],
    [valid + "#" + secret],
    [valid, "Bearer " + secret],
  ]) {
    let output;
    try {
      output = await f.send([rpc(1, "ping")], url, auth);
    } catch (error) {
      if (error.code === "ENOENT") return t.skip("Python 3 unavailable");
      throw error;
    }
    assert.equal(output[0].error.code, -32603);
  }
  assert.equal(f.requests.length, 0);
  const [redirect, ping] = await f.send([
    rpc(2, "fixture/redirect"),
    rpc(3, "ping"),
  ]);
  assert.equal(redirect.error.code, -32603);
  assert.deepEqual(ping.result, {});
  assert.deepEqual(
    f.requests.map((r) => r.path),
    [route, route],
  );
});
