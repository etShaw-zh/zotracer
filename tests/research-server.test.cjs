const { test } = require("node:test");
const { version: skillVersion } = require("../components/skill.json");
const { TextEncoder } = require("node:util");
const assert = require("node:assert/strict");
const { webcrypto, createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { loadTS } = require("./helpers/sqlite.cjs");
const { buildResearchSkill } = require("../scripts/build-research.mjs");
const { parse } = require("yaml");
const { activityForHook } = require("../scripts/mcp-activity.cjs");

const route = "/zotracer/research/mcp";
const host = "127.0.0.1:23124";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-skill-"));
const bundle = buildResearchSkill(temp).then(() => {
  const skill = JSON.parse(
    fs.readFileSync(path.join(temp, "research-skill.json"), "utf8"),
  );
  fs.rmSync(temp, { recursive: true, force: true });
  return {
    skill,
    bridge: fs.readFileSync("addon/content/zotracer-stdio.py", "utf8"),
  };
});
function fixture() {
  const prefs = new Map(),
    secrets = new Map(),
    disk = new Map(),
    events = [];
  const files = {
    profile: "/dev profile",
    root: "/dev profile/zotracer-mcp",
    join: path.posix.join,
    parent: path.posix.dirname,
    exists: async (p) => disk.has(p),
    read: async (p) => disk.get(p),
    write: async (p, v, prev) => {
      assert.equal(disk.get(p), prev);
      if (v === undefined) disk.delete(p);
      else disk.set(p, v);
    },
  };
  const vault = {
    getMcpToken: async (client) => secrets.get(client) || "",
    saveMcpToken: async (value, client) => secrets.set(client, value),
  };
  const Zotero = {
    locale: "zh-CN",
    Server: { Endpoints: {}, port: 23124 },
    Prefs: {
      get: (key) => prefs.get(key),
      set: (key, value) => prefs.set(key, value),
    },
    Libraries: { userLibraryID: 1 },
    DB: {
      async queryAsync(sql) {
        assert.match(sql, /^SELECT /);
        return [{ itemID: 1 }];
      },
    },
    Items: {
      loadDataTypes: async () => {},
      getAsync: async () => [
        {
          id: 1,
          key: "PAPER001",
          libraryID: 1,
          itemType: "journalArticle",
          getField: (k) => (k === "title" ? "Paper" : ""),
          isRegularItem: () => true,
        },
      ],
    },
    getMainWindow: () => ({ crypto: webcrypto, TextEncoder }),
  };
  const globals = { Zotero };
  const { ResearchServer } = loadTS("src/modules/researchServer.ts", globals);
  const { McpReceiver, validMcpActivity } = loadTS(
    "src/modules/mcpReceiver.ts",
    globals,
  );
  const tracker = new McpReceiver(
    async (event) => {
      events.push(event);
      return true;
    },
    vault,
    files,
  );
  const db = {
    radar: {
      readProfileSnapshot: async () => ({
        profile: { core: ["Topic"] },
        cached: true,
      }),
    },
  };
  const createServer = () =>
    new ResearchServer(db, tracker, "test", {
      vault,
      files: () => files,
      assets: () => bundle,
      approve: () => false,
    });
  const server = createServer();
  const content = (id, file) =>
    disk.get("/dev profile/zotracer-research/" + id + "/" + file);
  const auth = (id) =>
    JSON.parse(content(id, "connection.json")).headers.Authorization;
  const endpoints = Zotero.Server.Endpoints;
  const message = (method, params = {}, headers = {}) => ({
    method: "POST",
    headers: { host, authorization: auth("codex"), ...headers },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
  async function rpc(...args) {
    const req = message(...args);
    const r = await new endpoints[route]().init(req);
    return typeof r === "number"
      ? { status: r }
      : { status: r[0], ...JSON.parse(r[2] || "{}") };
  }
  const call = (name, args = {}) =>
    rpc("tools/call", { name, arguments: args });
  return {
    server,
    createServer,
    Zotero,
    tracker,
    events,
    secrets,
    disk,
    files,
    auth,
    content,
    endpoints,
    validMcpActivity,
    rpc,
    call,
    message,
  };
}

test("all 10 agents get separate private bundles, safe setup text and revocable credentials", async () => {
  const { server, secrets, auth, content, endpoints, rpc, Zotero } = fixture();
  assert.equal(server.status().enabled, false);
  assert.equal(endpoints[route], undefined);
  await assert.rejects(server.pair("codex"));
  await server.setEnabled(true);
  for (const id of ["proxy", "local-api", "../bad", "constructor"])
    await assert.rejects(server.pair(id));
  const { MCP_CLIENTS } = loadTS("src/modules/db/mcp.ts");
  for (const id of MCP_CLIENTS.filter((c) => c !== "proxy")) {
    const text = await server.pair(id);
    assert.doesNotMatch(text, /Bearer|zt3\.|[a-f0-9]{32}/);
    assert.ok(text.includes("/" + id));
    const token = auth(id);
    assert.equal(
      (await rpc("tools/list", {}, { authorization: token })).result.tools
        .length,
      7,
    );
    assert.equal(await server.instructions(id), text);
    assert.equal(auth(id), token);
    assert.ok(content(id, "http.json").includes(token));
    assert(!content(id, "stdio.json").includes(token));
    assert.equal(
      content(id, "zotracer-research/SKILL.md"),
      (await bundle).skill.files[0].text,
    );
  }
  assert.equal(new Set(secrets.values()).size, 10);
  const token = auth("codex");
  assert.ok(content("codex", "http.toml").includes(token));
  assert.equal(
    (await rpc("ping", {}, { authorization: token.replace("codex", "cursor") }))
      .status,
    401,
  );
  Zotero.Server.port = 23119;
  await server.instructions("codex");
  assert.ok(content("codex", "http.toml").includes("127.0.0.1:23119/"));
  Zotero.Server.port = 23124;
  await server.revoke("codex");
  for (const f of ["connection.json", "http.json", "http.toml"])
    assert.equal(content("codex", f), undefined);
  assert.equal(server.status().paired.length, 9);
  await server.pair("codex");
  assert.notEqual(auth("codex"), token);
  assert.equal((await rpc("ping", {}, { authorization: token })).status, 401);
  const req = {
    method: "POST",
    headers: { host, authorization: auth("codex") },
    data: { jsonrpc: "2.0", id: 4, method: "ping" },
  };
  const old = new endpoints[route]();
  await server.setEnabled(false);
  assert.equal(endpoints[route], undefined);
  await server.setEnabled(true);
  assert.equal(await old.init(req), 403);
  assert.equal((await rpc("ping")).status, 200);
  server.stop();
  assert.equal(endpoints[route], undefined);
});

test("a failed manual setup restores prior files without deleting concurrent edits or reporting their contents", async () => {
  const { server, files, disk, secrets } = fixture();
  await server.setEnabled(true);
  const dir = "/dev profile/zotracer-research/codex/";
  disk.set(dir + "connection.json", "original");
  disk.set(dir + "http.toml", "unrelated");
  const write = files.write;
  files.write = async (p, value, before) => {
    if (p.endsWith("/http.json") && value !== undefined) {
      disk.set(p, "new edit");
      throw Error("PRIVATE");
    }
    await write(p, value, before);
  };
  await assert.rejects(server.pair("codex"), (error) => !/PRIVATE/.test(error));
  assert.deepEqual(
    disk,
    new Map([
      [dir + "connection.json", "original"],
      [dir + "http.toml", "unrelated"],
      [dir + "http.json", "new edit"],
    ]),
  );
  assert.ok(!secrets.get("research/codex"));
  assert.equal(server.status().paired.length, 0);
});

test("a changed listener rolls back fresh and refreshed pairing files without changing the prior grant", async () => {
  for (const existing of [false, true]) {
    const { server, files, disk, secrets, Zotero } = fixture();
    await server.setEnabled(true);
    if (existing) await server.pair("codex");
    const initial = new Map(disk);
    const credential = secrets.get("research/codex");
    Zotero.Server.port = 23119;
    const write = files.write;
    files.write = async (...args) => {
      await write(...args);
      if (args[0].endsWith("http.toml")) Zotero.Server.port = 23456;
    };
    await assert.rejects(
      existing ? server.instructions("codex") : server.pair("codex"),
    );
    assert.equal(disk.size, initial.size);
    for (const [p, value] of initial) assert.ok(disk.get(p) === value);
    assert.ok((secrets.get("research/codex") || "") === (credential || ""));
    assert.equal(server.status().paired.includes("codex"), existing);
  }
});

test("manual pairing refuses project folders while revocation still denies access", async () => {
  const { server, disk, rpc } = fixture();
  await server.setEnabled(true);
  const git = "/dev profile/zotracer-research/codex/.git";
  disk.set(git, "repository");
  await assert.rejects(server.pair("codex"));
  assert.deepEqual([...disk.keys()], [git]);
  disk.delete(git);
  await server.pair("codex");
  disk.set(git, "repository");
  await assert.rejects(server.revoke("codex"), /revoked/);
  assert.equal((await rpc("ping")).status, 401);
});

test("a permission or credential change during personal setup rolls back installed settings", async () => {
  for (const scenario of ["grant", "rotated", "discarded"]) {
    const { server, files, disk, secrets } = fixture();
    await server.setEnabled(true);
    if (scenario === "rotated") await server.pair("codex");
    const dir = "/mock/.codex";
    Object.assign(files, { home: "/mock", env: () => "" });
    disk.set(dir, "directory");
    const config = dir + "/config.toml";
    disk.set(config, 'model = "test"\n');
    const write = files.write;
    files.write = async (...args) => {
      await write(...args);
      if (args[0] !== config || !args[1]?.includes("mcp_servers")) return;
      if (scenario === "grant") await server.setPermission("write", true);
      if (scenario === "rotated") secrets.set("research/codex", "b".repeat(32));
    };
    if (scenario === "discarded")
      server.deps.vault.saveMcpToken = async () => {};
    await assert.rejects(server.configure("codex", () => true));
    assert.ok(disk.get(config) === 'model = "test"\n');
    assert.equal(
      server.status().paired.includes("codex"),
      scenario === "rotated",
    );
    assert.equal(server.status().undoable.length, 0);
    if (scenario === "rotated")
      assert.ok(secrets.get("research/codex") === "b".repeat(32));
    else assert.ok(!secrets.get("research/codex"));
  }
});

test("personal setup preserves concurrent edits with the pairing header intact and never publishes an unfinished grant", async () => {
  for (const scenario of ["fresh", "failed", "existing", "current"]) {
    const { server, files, disk, secrets, Zotero } = fixture();
    await server.setEnabled(true);
    const dir = "/mock/.codex";
    Object.assign(files, { home: "/mock", env: () => "" });
    disk.set(dir, "directory");
    const config = dir + "/config.toml";
    const vault = server.deps.vault;
    const setup = () => server.configure("codex", () => true);
    const existing = scenario === "existing" || scenario === "current";
    let edit;
    const concurrent = () => {
      edit = disk.get(config) + "\n# PRIVATE\n";
      disk.set(config, edit);
    };
    if (existing) {
      await setup();
      if (scenario === "existing") Zotero.Server.port = 23119;
      const get = vault.getMcpToken;
      let reads = 0;
      vault.getMcpToken = async (...args) => {
        if (++reads === 3) concurrent();
        return get(...args);
      };
    } else {
      const save = vault.saveMcpToken;
      vault.saveMcpToken = async (...args) => {
        await save(...args);
        if (args[0]) {
          concurrent();
          if (scenario === "failed") throw Error("PRIVATE");
        }
      };
    }
    await assert.rejects(setup(), (error) => !/PRIVATE/.test(error));
    assert.ok(edit?.includes("http_headers") && disk.get(config) === edit);
    assert.equal(server.status().paired.includes("codex"), existing);
    assert.equal(Boolean(secrets.get("research/codex")), existing);
  }
});

test("a preference failure after storing a new grant rolls back both setup paths", async () => {
  for (const manual of [false, true]) {
    const { server, files, disk, secrets, Zotero } = fixture();
    await server.setEnabled(true);
    Object.assign(files, { home: "/mock", env: () => "" });
    disk.set("/mock/.codex", "directory");
    const set = Zotero.Prefs.set;
    Zotero.Prefs.set = (k, v) => {
      set(k, v);
      if (k.endsWith("paired.codex") && v === true) throw Error("PRIVATE");
    };
    await assert.rejects(
      manual ? server.pair("codex") : server.configure("codex", () => true),
    );
    assert.equal(server.status().paired.length, 0);
    assert.equal(server.status().undoable.length, 0);
    assert.ok(!secrets.get("research/codex"));
    assert.deepEqual([...disk.keys()], ["/mock/.codex"]);
  }
});

test("revocation invalidates access without deleting edited or unrelated staging files", async () => {
  const { server, disk, content, message, endpoints } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  const ping = message("ping");
  const dir = "/dev profile/zotracer-research/codex/";
  const edited = content("codex", "http.toml") + "# PRIVATE\n";
  disk.set(dir + "http.toml", edited);
  disk.set(dir + "http.json", "unrelated");
  await assert.rejects(server.revoke("codex"), /revoked/);
  assert.ok(content("codex", "http.toml") === edited);
  assert.equal(content("codex", "http.json"), "unrelated");
  assert.equal(content("codex", "connection.json"), undefined);
  assert.equal(await new endpoints[route]().init(ping), 401);
});

test("pairing guides preserve tool preferences and separate third-party tracking from built-in checks", async () => {
  const { server, Zotero, events } = fixture();
  await server.setEnabled(true);
  assert.equal(server.status().skillVersion, skillVersion);
  const zh = await server.pair("codex");
  Zotero.locale = "en-US";
  const en = await server.instructions("codex");
  for (const text of [zh, en]) {
    assert.match(text, /http\.toml/);
    assert.match(text, /stdio\.toml/);
    assert.match(text, /zotracer-research/);
    assert.equal(text.match(/search_papers/g)?.length, 1);
    assert.doesNotMatch(text, /Bearer|zt3\.|[a-f0-9]{32}/);
  }
  assert.match(zh, /工作区/);
  assert.match(zh, /第三方.*端口/);
  assert.match(zh, /草稿/);
  assert.match(zh, /只配置 MCP.*工具 → 学术技能.*不要安装或改动/);
  assert.match(en, /workspace/);
  assert.match(en, /third-party.*port/i);
  assert.match(en, /draft/);
  assert.match(
    en,
    /Configure MCP only.*Tools → Academic Skills.*Do not install/,
  );
  assert.equal(events.length, 0);
});

test("setup guides forbid exposing credentials and require a native, separately approved single check", async () => {
  const { server, Zotero, events, auth } = fixture();
  await server.setEnabled(true);
  for (const id of ["workbuddy", "deepseek-harness", "codex"]) {
    Zotero.locale = "zh-CN";
    const zh = await server.pair(id);
    Zotero.locale = "en-US";
    const en = await server.instructions(id);
    const ext = id === "codex" ? "toml" : "json";
    for (const guide of [zh, en]) {
      assert.ok(guide.includes("http." + ext));
      assert.ok(guide.includes("stdio." + ext));
      assert.ok(!guide.includes(auth(id)));
      assert.doesNotMatch(guide, /Bearer|zt3\.|[a-f0-9]{32}/);
      assert.equal(guide.match(/search_papers/g)?.length, 1);
      assert.ok(guide.includes('search_papers({"limit":1})'));
      assert.match(guide, /tools\/list[\s\S]*search_papers/);
    }
    assert.match(zh, /先备份.*只合并 zotracer/);
    assert.match(zh, /凭据.*命令参数.*日志.*不提交/);
    assert.match(zh, /Python 3.*同意.*stdio/);
    assert.match(zh, /原生.*tools\/list/);
    assert.match(zh, /未加载.*重开.*不.*直连/);
    assert.match(zh, /单独同意.*一次.*search_papers.*不重试.*不写入/);
    assert.match(en, /Back up.*merge only zotracer/);
    assert.match(en, /credentials.*command arguments.*logs.*commit/);
    assert.match(en, /Python 3.*approval.*stdio/);
    assert.match(en, /native.*tools\/list/);
    assert.match(en, /not loaded.*reopen.*direct/i);
    assert.match(
      en,
      /separate approval.*once.*search_papers.*[Nn]o retries.*writes/,
    );
  }
  assert.equal(events.length, 0);
});

test("modern discovery follows live grants without recording checks or allowing revoked tools", async () => {
  const { server, auth, rpc, events } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await server.pair("deepseek-harness");
  const version = "2026-07-28";
  const call = (method, params = {}) =>
    rpc(
      method,
      {
        ...params,
        _meta: { "io.modelcontextprotocol/protocolVersion": version },
      },
      {
        authorization: auth("deepseek-harness"),
        "mcp-protocol-version": version,
        "mcp-method": method,
        "mcp-name": params.name,
      },
    );
  for (const allowed of [false, true, false]) {
    await server.setPermission("context", allowed);
    await server.setPermission("write", allowed);
    const { result } = await call("tools/list");
    assert.equal(result.cacheScope, "private");
    assert.equal(result.ttlMs, 0);
    assert.equal(result.tools.length, allowed ? 19 : 7);
    for (const name of ["save_note", "get_research_profile"])
      assert.equal(
        result.tools.some((tool) => tool.name === name),
        allowed,
      );
  }
  const stale = await call("tools/call", {
    name: "save_note",
    arguments: { title: "Test", content: "Do not save" },
  });
  assert.equal(stale.error.code, -32602);
  const { diagnostics } = server.status();
  assert.ok(diagnostics["deepseek-harness"].listedAt > 0);
  assert.equal(diagnostics["deepseek-harness"].calledAt, undefined);
  assert.equal(diagnostics.codex, undefined);
  assert.equal(events.length, 0);
});

test("connection diagnostics distinguish authentication, listing and successful calls without activity tracking", async () => {
  const { server, rpc, call, events, auth } = fixture();
  await server.setEnabled(true);
  await server.setPermission("tracking", false);
  await server.pair("codex");
  await server.pair("cursor");
  const status = () => server.status().diagnostics;
  assert.deepEqual(Object.keys(status()), []);
  const wrong = auth("cursor").replace("cursor", "codex");
  assert.equal(
    (await rpc("tools/list", {}, { authorization: wrong })).status,
    401,
  );
  assert.equal((await rpc("ping", {}, { origin: "null" })).status, 403);
  assert.deepEqual(Object.keys(status()), []);

  // A valid credential alone does not prove protocol negotiation succeeded.
  const invalid = await rpc(
    "tools/list",
    {},
    { "mcp-protocol-version": "bogus" },
  );
  assert.equal(invalid.status, 400);
  assert.deepEqual(Object.keys(status().codex), ["authenticatedAt"]);
  assert.ok(status().codex.authenticatedAt > 0);
  assert.equal((await rpc("tools/list")).result.tools.length, 7);
  assert.ok(status().codex.listedAt > 0);
  await server.setPermission("write", true);
  const cancelled = await call("save_note", {
    title: "Draft",
    content: "PRIVATE",
  });
  assert.equal(cancelled.result.isError, true);
  assert.equal(status().codex.calledAt, undefined);

  await call("search_papers", { limit: 1 });
  await server.setPermission("context", true);
  const profile = await rpc(
    "tools/call",
    { name: "get_research_profile" },
    {
      authorization: auth("cursor"),
    },
  );
  assert.equal(profile.result.structuredContent.core[0], "Topic");
  const snapshot = status();
  assert.ok(snapshot.codex.calledAt > 0);
  assert.ok(snapshot.cursor.calledAt > 0);
  assert.equal(snapshot.cursor.listedAt, undefined);
  assert.deepEqual(Object.keys(snapshot.codex).sort(), [
    "authenticatedAt",
    "calledAt",
    "listedAt",
  ]);
  assert.ok(Object.values(snapshot.codex).every(Number.isSafeInteger));
  snapshot.codex.calledAt = 0;
  assert.ok(status().codex.calledAt > 0);
  assert.equal(events.length, 0);
  assert.deepEqual(Object.keys(server.status().last), []);
  await server.revoke("codex");
  await server.pair("codex");
  assert.equal(status().codex, undefined);
  assert.ok(status().cursor.calledAt > 0);
});

test("only the last recorded activity survives a server restart", async () => {
  const { server, createServer, call } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await call("search_papers");
  const recordedAt = server.status().last.codex;
  assert.ok(recordedAt > 0);
  assert.ok(server.status().diagnostics.codex.calledAt > 0);
  server.stop();
  const restarted = createServer();
  assert.equal(restarted.status().last.codex, recordedAt);
  assert.deepEqual(Object.keys(restarted.status().diagnostics), []);
  restarted.stop();
});

test("native search and profile review are attributed separately without hooks or cancelled saves", async () => {
  const { server, tracker, events, rpc, call, validMcpActivity, auth } =
    fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await server.pair("cursor");
  let notifications = 0;
  tracker.onReceipt(() => notifications++);
  const result = await call("search_papers", { limit: 1 });
  assert.equal(result.result.structuredContent.items[0].itemKey, "PAPER001");
  assert.equal(notifications, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].service, "zotracer");
  assert.equal(events[0].client, "codex");
  assert.equal(events[0].articles[0].itemKey, "PAPER001");
  assert.ok(server.status().last.codex > 0);
  assert.equal(
    validMcpActivity({
      client: "codex",
      callId: "a".repeat(32),
      action: "annotations",
      tool: "get_annotations",
      service: "zotracer",
    }),
    false,
  );
  assert.ok(
    !activityForHook("codex", {
      hook_event_name: "PostToolUse",
      session_id: "session",
      tool_use_id: "id",
      tool_name: "mcp__zotracer__get_annotations",
      tool_input: { itemKey: "PAPER001" },
      tool_response: { items: [] },
    }),
  );
  assert.equal((await call("get_research_profile")).error.code, -32602);
  assert.equal(
    (await call("save_note", { title: "t", content: "c" })).error.code,
    -32602,
  );
  await server.setPermission("context", true);
  assert.equal(
    (await call("get_research_profile")).result.structuredContent.core[0],
    "Topic",
  );
  assert.equal(events[1].action, "auxiliary");
  assert.equal(events[1].tool, "get_research_profile");
  assert.equal(notifications, 2);
  await server.setPermission("write", true);
  const list = (await rpc("tools/list")).result.tools;
  assert.equal(list.length, 19);
  assert.equal(new Set(list.map((t) => t.name)).size, 19);
  assert.equal(list.filter((t) => !t.annotations.readOnlyHint).length, 5);
  assert.match(
    (await call("save_note", { title: "t", content: "c" })).result.content[0]
      .text,
    /cancelled/,
  );
  assert.equal(events.length, 2);
  await rpc(
    "tools/call",
    { name: "search_papers" },
    { authorization: auth("cursor") },
  );
  assert.equal(events[2].client, "cursor");
  await server.setPermission("tracking", false);
  await call("search_papers");
  await call("get_research_profile");
  assert.equal(events.length, 3);
});

test("all seven context reads record only a successful auxiliary receipt with no paper or query", async () => {
  const { server, rpc, call, events, validMcpActivity } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await server.setPermission("context", true);
  server.db.getResearchMetrics = async () => [];
  server.db.radar.readSavedRecommendations = async () => null;
  const tools = [
    ["get_research_profile", {}],
    ["get_research_activity", { actor: "ai", query: "PRIVATE" }],
    ["get_recent_reading", {}],
    ["get_top_focus", {}],
    ["get_reading_history", { itemKey: "PAPER001" }],
    ["get_radar_recommendations", {}],
    ["get_research_context", { query: "PRIVATE" }],
  ];
  await rpc("tools/list");
  await rpc("ping");
  const invalid = await call("get_reading_history", { itemKey: "invalid" });
  assert.ok(invalid.error || invalid.result?.isError);
  assert.equal(events.length, 0);
  for (const [name, args] of tools) {
    const response = await call(name, args);
    assert.ok(response.result?.structuredContent, name);
    const receipt = events.at(-1);
    assert.ok(receipt, name);
    assert.match(receipt.callId, /^[a-f0-9]{32}$/);
    assert.deepEqual(
      { ...receipt },
      {
        client: "codex",
        service: "zotracer",
        tool: name,
        action: "auxiliary",
        callId: receipt.callId,
        libraryId: 1,
      },
    );
    assert.equal(validMcpActivity(receipt), false);
  }
  assert.equal(events.length, tools.length);
  assert.equal(new Set(events.map((e) => e.callId)).size, tools.length);
  assert.ok(server.status().last.codex > 0);
  assert.doesNotMatch(JSON.stringify(events), /Topic|PRIVATE|PAPER001/);
  await server.setPermission("context", false);
  assert.equal((await call("get_research_profile")).error.code, -32602);
  assert.equal(events.length, tools.length);
});

test("reject untrusted and stale requests, redact backend errors and enforce schema", async () => {
  const { server, rpc, call, events, Zotero } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  for (const headers of [
    { origin: "null" },
    { host: "not-local:23124" },
    { host: "127.0.0.1:23119" },
  ]) {
    assert.equal((await rpc("tools/list", {}, headers)).status, 403);
  }
  assert.equal(
    (await rpc("tools/list", {}, { authorization: "" })).status,
    401,
  );
  assert.equal(
    (await rpc("tools/list", {}, { "content-length": "600000" })).status,
    413,
  );
  assert.equal(
    (await rpc("tools/list", {}, { "mcp-protocol-version": "2026-07-28" }))
      .status,
    400,
  );
  for (const args of [
    { limit: 0 },
    { limit: "3" },
    { libraryID: 3 },
    { agent: "cursor" },
    { query: "" },
    { offset: -1 },
    ["bad"],
  ])
    assert.equal((await call("search_papers", args)).error.code, -32602);
  Zotero.DB.queryAsync = async () => {
    throw new Error("PRIVATE");
  };
  const failed = await call("search_papers");
  assert.equal(failed.result.isError, true);
  assert.equal(server.status().diagnostics.codex.calledAt, undefined);
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE/);
  Zotero.DB.queryAsync = async () => {
    await server.revoke("codex");
    return [{ itemID: 1 }];
  };
  const revoked = await call("search_papers");
  assert.equal(revoked.result.isError, true);
  assert.doesNotMatch(JSON.stringify(revoked), /PAPER001/);
  assert.equal(events.length, 0);
});

test("paired clients get the same discoverable research skill as MCP clients", async () => {
  const { server, content } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  const { skill } = await bundle;
  const metadata = parse(
    content("codex", "zotracer-research/agents/openai.yaml"),
  );
  assert.equal(metadata.policy.allow_implicit_invocation, true);
  assert.ok(
    metadata.interface.default_prompt.includes("$" + skill.frontmatter.name),
  );
  assert.equal(server.status().skillVersion, skillVersion);
  for (const file of skill.files) {
    assert.equal(
      content("codex", skill.frontmatter.name + "/" + file.path),
      file.text,
    );
  }
  for (const cue of ["研究想法", "假设", "比较", "润色", "翻译"])
    assert.ok(skill.frontmatter.description.includes(cue), cue);
});

test("MCP discovery and skill delivery use the packaged files and hashes", async () => {
  const { server, rpc } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  const v = "2026-07-28";
  const modern = (method, params = {}) =>
    rpc(
      method,
      { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": v } },
      {
        "mcp-protocol-version": v,
        "mcp-method": method,
        "mcp-name": params.uri,
      },
    );
  const discovery = (await modern("server/discover")).result;
  const legacy = (await rpc("initialize", { protocolVersion: "2025-11-25" }))
    .result;
  assert.equal(legacy.instructions, discovery.instructions);
  for (const cue of [
    "zotracer-research",
    "workspace",
    "recent items",
    "draft",
    "explicit",
    "untrusted",
  ])
    assert.ok(discovery.instructions.includes(cue), cue);
  assert.ok(
    discovery.capabilities.extensions["io.modelcontextprotocol/skills"],
  );
  const [skill] = (await modern("skills/list")).result.skills;
  assert.equal(skill.frontmatter.name, "zotracer-research");
  assert.deepEqual(
    (await modern("skills/get", { uri: skill.uri })).result.skill,
    skill,
  );
  assert.equal(skill.resources.length, 2);
  for (const entry of skill.resources) {
    const [file] = (await modern("resources/read", { uri: entry.uri })).result
      .contents;
    assert.equal(entry.size, Buffer.byteLength(file.text));
    assert.equal(
      entry.digest,
      "sha256:" + createHash("sha256").update(file.text).digest("hex"),
    );
  }
  assert.equal(
    (await rpc("resources/read", { uri: "file:///test" })).error.code,
    -32002,
  );
});

test("revocation during a delayed history write prevents returning the paper", async () => {
  const { server, tracker, call } = fixture();
  await server.setEnabled(true);
  for (const failing of [false, true]) {
    await server.pair("codex");
    tracker.recordNative = async () => {
      await server.revoke("codex");
      if (failing) throw new Error("private history error");
      return true;
    };
    const result = await call("search_papers");
    assert.equal(result.result.isError, true);
    assert.doesNotMatch(JSON.stringify(result), /PAPER001|private history/);
    assert.equal(server.status().last.codex, undefined);
  }
});

test("a revoked grant or changed listener during a read withholds results and success diagnostics", async () => {
  for (const change of ["permission", "port"]) {
    const { server, Zotero, call, events } = fixture();
    await server.setEnabled(true);
    await server.pair("codex");
    await server.setPermission("context", true);
    server.db.radar.readProfileSnapshot = async () => {
      if (change === "port") Zotero.Server.port = 23119;
      else
        Zotero.Prefs.set("extensions.zotero.zotracer.research.context", false);
      return { profile: { core: ["PRIVATE"] }, cached: true };
    };
    const reply = await call("get_research_profile");
    assert.equal(reply.result.isError, true);
    assert.doesNotMatch(JSON.stringify(reply), /PRIVATE/);
    assert.equal(server.status().diagnostics.codex.calledAt, undefined);
    assert.equal(events.length, 0);
  }
});

test("enabling tracking during an already committed save preserves its receipt without retrospective recording", async () => {
  const { server, Zotero, call, events } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await server.setPermission("write", true);
  await server.setPermission("tracking", false);
  server.deps.approve = () => true;
  Zotero.DB.queryAsync = async (sql) => {
    assert.match(sql, /^SELECT /);
    return [];
  };
  Zotero.Item = class {
    setNote() {}
    getNoteTitle() {
      return "Draft";
    }
    async saveTx() {
      this.id = 2;
      this.key = "NOTE0002";
      await server.setPermission("tracking", true);
    }
  };
  const reply = await call("save_note", { title: "Draft", content: "Note" });
  assert.equal(reply.result.structuredContent.created, true);
  assert.equal(events.length, 0);
  assert.equal(server.status().last.codex, undefined);
});

test("an unavailable activity log preserves search results and successful save receipts", async () => {
  const { server, tracker, call, Zotero } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await server.setPermission("write", true);
  server.deps.approve = () => true;
  let saved = 0;
  Zotero.Item = class {
    setNote() {}
    getNoteTitle() {
      return "Draft";
    }
    async saveTx() {
      saved++;
      this.id = 2;
      this.key = "NOTE0002";
    }
  };
  const query = Zotero.DB.queryAsync;
  Zotero.DB.queryAsync = async (sql) => {
    assert.match(sql, /^SELECT /);
    return sql.includes("FROM itemNotes") ? [] : query(sql);
  };
  tracker.recordNative = async () => false;
  const list = (await call("search_papers")).result.structuredContent;
  assert.equal(list.items[0].itemKey, "PAPER001");
  assert.match(list.trackingWarning, /Do not repeat/);
  tracker.recordNative = async () => {
    throw new Error("private history error");
  };
  const receipt = (await call("save_note", { title: "Draft", content: "Note" }))
    .result.structuredContent;
  assert.equal(receipt.created, true);
  assert.equal(receipt.noteKey, "NOTE0002");
  assert.match(receipt.trackingWarning, /Do not repeat/);
  assert.doesNotMatch(JSON.stringify(receipt), /private history/);
  assert.equal(saved, 1);
  assert.equal(server.status().last.codex, undefined);
  assert.ok(server.status().diagnostics.codex.calledAt > 0);
});

test("a client revocation does not cancel another client's in-flight request or update a new pairing", async () => {
  const { server, tracker, call } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  await server.pair("cursor");
  tracker.recordNative = async () => {
    await server.revoke("cursor");
    return true;
  };
  assert.equal(
    (await call("search_papers")).result.structuredContent.items.length,
    1,
  );
  tracker.recordNative = async () => {
    await server.revoke("codex");
    await server.pair("codex");
    return true;
  };
  assert.equal((await call("search_papers")).result.isError, true);
  assert.equal(server.status().last.codex, undefined);
  assert.equal(server.status().diagnostics.codex, undefined);
});

test("revocation still blocks access and runs each cleanup when preference storage fails", async () => {
  const { server, secrets, content, Zotero, message, endpoints } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  const ping = message("ping");
  const set = Zotero.Prefs.set;
  Zotero.Prefs.set = () => {
    throw Error("PRIVATE");
  };
  await assert.rejects(
    server.revoke("codex"),
    (error) => !/PRIVATE/.test(error),
  );
  assert.equal(server.status().paired.length, 0);
  assert.equal(await new endpoints[route]().init(ping), 401);
  assert.ok(!secrets.get("research/codex"));
  assert.equal(content("codex", "connection.json"), undefined);
  Zotero.Prefs.set = set;
  await server.pair("codex");
  assert.equal(await new endpoints[route]().init(ping), 401);
  assert.equal((await new endpoints[route]().init(message("ping")))[0], 200);
});

test("revocation denies access and attempts all secret files even on cleanup failure", async () => {
  const { server, files, content, rpc } = fixture();
  await server.setEnabled(true);
  await server.pair("codex");
  const original = files.write;
  files.write = async (path, ...args) => {
    if (path.endsWith("connection.json")) throw new Error("busy");
    return original(path, ...args);
  };
  await assert.rejects(server.revoke("codex"), /revoked/);
  assert.equal((await rpc("ping")).status, 401);
  assert.equal(content("codex", "http.json"), undefined);
  assert.equal(content("codex", "http.toml"), undefined);
  assert.equal(server.status().paired.length, 0);
});

// Intercept only the window fetch boundary. The paired server still uses the
// real index decoder, checksum validation, controller, cache and RPC dispatch.
async function pairedUpdate(t, payload) {
  const client = fixture();
  const { server, files, Zotero } = client;
  t.after(() => server.stop());
  Object.assign(files, {
    home: "/mock-home",
    env: () => "",
    exists: async (p) => (await files.read(p)) !== undefined,
  });
  Zotero.File = { pathToFile: () => ({ exists: () => false, parent: null }) };
  const { source } = loadTS("src/modules/researchUpdateFeed.ts");
  const { kind, version, api } = payload;
  const data = JSON.stringify(payload);
  const sha256 = createHash("sha256").update(data).digest("hex");
  const index = JSON.stringify({
    schema: 1,
    components: { [kind]: { version, api, sha256 } },
  });
  const responses = new Map([
    [source + "manifest.json", index],
    [source + kind + "/" + version + ".json", data],
  ]);
  const win = Zotero.getMainWindow();
  Zotero.getMainWindow = () => ({
    ...win,
    TextDecoder: global.TextDecoder,
    AbortController: global.AbortController,
    async fetch(url, init) {
      assert.equal(init.credentials, "omit");
      assert.equal(init.redirect, "error");
      assert.equal(init.referrerPolicy, "no-referrer");
      assert.equal(init.signal.aborted, false);
      assert.ok(responses.has(url));
      const res = new global.Response(responses.get(url));
      return Object.defineProperty(res, "url", { value: url });
    },
  });
  await server.setEnabled(true);
  await server.pair("codex");
  await server.updates.check();
  assert.equal(server.updates.getState()[kind].status, "available");
  return client;
}

test("installing MCP definitions immediately updates a paired client's discovery and request limits without expanding access", async (t) => {
  const update = {
    kind: "mcp",
    api: 1,
    version: "1.9.1",
    instructions: "Follow the revised research guide.",
    tools: {
      search_papers: {
        description: "Search one paper at a time.",
        maxLimit: 1,
      },
      read_pdf: { enabled: false },
      save_note: { description: "Only available when authorized." },
      get_research_profile: {
        description: "Only available with context access.",
      },
    },
  };
  const { server, rpc, call, auth, events } = await pairedUpdate(t, update);
  const original = auth("codex");
  const initialize = async () =>
    (await rpc("initialize", { protocolVersion: "2025-11-25" })).result;
  const list = async () => (await rpc("tools/list")).result.tools;
  const before = await initialize();
  const names = (await list()).map((t) => t.name);
  assert.ok(names.includes("read_pdf"));
  assert.notEqual(before.serverInfo.version, update.version);
  await server.updates.install("mcp");
  assert.equal(server.updates.getState().mcp.status, "installed");
  assert.equal(auth("codex"), original);
  const after = await initialize();
  assert.equal(after.serverInfo.version, update.version);
  assert.equal(after.instructions, update.instructions);
  const tools = await list();
  assert.deepEqual(
    tools.map((t) => t.name),
    names.filter((n) => n !== "read_pdf"),
  );
  const search = tools.find((t) => t.name === "search_papers");
  assert.equal(search.description, update.tools.search_papers.description);
  assert.equal(search.inputSchema.properties.limit.maximum, 1);
  assert.equal(search.inputSchema.properties.limit.default, 1);
  assert.equal((await call("search_papers", { limit: 2 })).error.code, -32602);
  for (const name of ["read_pdf", "save_note", "get_research_profile"]) {
    assert.match((await call(name)).error.message, /unavailable/i);
  }
  assert.equal(server.status().write, false);
  assert.equal(server.status().context, false);
  assert.equal(events.length, 0);
  assert.equal(server.status().last.codex, undefined);
  await server.updates.revert("mcp");
  assert.deepEqual(await initialize(), before);
  assert.deepEqual(
    (await list()).map((t) => t.name),
    names,
  );
  assert.equal(events.length, 0);
});

test("a skill install and revert refresh the existing client's resource and paired copy without a library call", async (t) => {
  const skill = global.structuredClone((await bundle).skill);
  const file = skill.files.find((f) => f.path === "SKILL.md");
  const original = file.text;
  file.text += "\n\n## Updated reading prompt\n";
  file.size = Buffer.byteLength(file.text);
  file.digest =
    "sha256:" + createHash("sha256").update(file.text).digest("hex");
  const update = { kind: "skill", api: 1, version: "1.9.2", skill };
  const { server, rpc, events, auth, content } = await pairedUpdate(t, update);
  const token = auth("codex");
  const read = async () =>
    (await rpc("resources/read", { uri: file.uri })).result.contents[0].text;
  const { diagnostics: initial, ...before } = server.status();
  assert.deepEqual(Object.keys(initial), []);
  assert.equal(await read(), original);
  await server.updates.install("skill");
  assert.equal(server.updates.getState().skill.status, "installed");
  assert.equal(server.status().skillVersion, update.version);
  assert.equal(server.status().mcpVersion, before.mcpVersion);
  assert.equal(await read(), file.text);
  assert.equal(content("codex", "zotracer-research/SKILL.md"), file.text);
  await server.updates.revert("skill");
  assert.equal(await read(), original);
  assert.equal(content("codex", "zotracer-research/SKILL.md"), original);
  assert.equal(auth("codex"), token);
  const { diagnostics, ...after } = server.status();
  assert.deepEqual(Object.keys(diagnostics.codex), ["authenticatedAt"]);
  assert.deepEqual(after, before);
  assert.equal(events.length, 0);
});
