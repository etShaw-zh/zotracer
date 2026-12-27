const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, createHmac } = require("node:crypto");
const path = require("node:path");
const { loadTS } = require("./helpers/sqlite.cjs");

const cases = [
  ["codex", ".codex", ".codex/hooks.json", "PostToolUse"],
  ["claude-code", ".claude", ".claude/settings.json", "PostToolUse"],
  ["cursor", ".cursor", ".cursor/hooks.json", "afterMCPExecution"],
  [
    "antigravity",
    ".gemini/antigravity",
    ".gemini/config/hooks.json",
    "PostToolUse",
  ],
  ["deepseek-harness", ".dsh", ".dsh/cordis.patch.yml", "PostToolUse"],
  ["grok-build", ".grok", ".grok/hooks/zotracer.json", "PostToolUse"],
  ["gemini-cli", ".gemini/settings.json", ".gemini/settings.json", "AfterTool"],
  ["minimax-code", ".minimax", ".minimax/hooks.json", "PostToolUse"],
  ["workbuddy", ".workbuddy", ".workbuddy/settings.json", "PostToolUse"],
  ["trae", ".trae-cn", ".trae-cn/hooks.json", "PostToolUse"],
];

const oldAliases = "(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)";
function legacyMatcher(client) {
  if (client === "antigravity")
    return "^(call_mcp_tool|mcp_" + oldAliases + "_.*)$";
  if (client === "gemini-cli") return "^mcp_" + oldAliases + "_.*$";
  return (client === "grok-build" ? "^" : "^mcp__") + oldAliases + "__.*$";
}

test("generated hooks match the supported server aliases in each client's naming convention", () => {
  const { hookConfig } = loadTS("src/modules/mcpConfig.ts");
  for (const [client, , , event] of cases) {
    const text = hookConfig(client, undefined, "/hook.cjs").change(
      true,
      "/node",
    );
    const config = JSON.parse(text);
    const [rule] = (config.hooks ?? config.zotracer)[event];
    if (client === "cursor") {
      assert.equal(rule.matcher, undefined);
      continue;
    }
    const matcher = new RegExp(rule.matcher);
    const name = (server) =>
      ["antigravity", "gemini-cli"].includes(client)
        ? "mcp_" + server + "_search"
        : (client === "grok-build" ? "" : "mcp__") + server + "__search";
    for (const server of [
      "zotero",
      "zotero-mcp",
      "zotero_mcp",
      "beaver",
      "beaver-zotero",
      "beaver_zotero",
      "zotseek",
      "54yyyu-zotero",
      "cookjohn_zotero-mcp",
      "kujenga-zotero_mcp",
    ])
      assert.match(name(server), matcher, client);
    for (const server of ["other", "zotseek2", "cookjohn-zotero2", "my-zotero"])
      assert.doesNotMatch(name(server), matcher, client);
    assert.equal(matcher.test("call_mcp_tool"), client === "antigravity");
  }
});

function setup(win = false) {
  const api = win ? path.win32 : path.posix;
  const home = win ? "C:\\Users\\Test User" : "/home/Test User";
  const join = api.join;
  const root = join(home, "Zotero profile", "zotracer-mcp");
  const node = win ? "C:\\Program Files\\nodejs\\node.exe" : "/usr/bin/node";
  const disk = new Map([[node, "executable"]]);
  const prefs = new Map(),
    secrets = new Map(),
    endpoints = {},
    vars = {};
  const vault = {
    getMcpToken: async (id = "manual") => secrets.get(id) || "",
    saveMcpToken: async (value, id = "manual") =>
      value ? secrets.set(id, value) : secrets.delete(id),
  };
  const Zotero = {
    Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    getMainWindow: () => ({
      crypto: webcrypto,
      TextEncoder: global.TextEncoder,
    }),
    Server: { Endpoints: endpoints },
  };
  const files = {
    home,
    root,
    profile: api.dirname(root),
    join,
    parent: api.dirname,
    win,
    mac: false,
    env: (key) => vars[key] ?? { PATH: api.dirname(node) }[key] ?? "",
    exists: async (p) => disk.has(p),
    read: async (p) => disk.get(p),
    script: async (name) =>
      name === "kujenga-mcp.py" ? "# launcher" : "// bundled script",
    write: async (p, value, expected) => {
      assert.equal(disk.get(p), expected);
      if (value === undefined) disk.delete(p);
      else disk.set(p, value);
    },
  };
  const { McpReceiver } = loadTS("src/modules/mcpReceiver.ts", { Zotero });
  const create = () => new McpReceiver(async () => true, vault, files);
  const r = create();
  const at = (file) => join(home, file);
  const info = async (id, receiver = r) =>
    (await receiver.clientStates()).find((state) => state.client === id);
  const post = async (client, token) => {
    const data = {
      client,
      callId: "a".repeat(32),
      tool: "zotero_search_items",
      action: "search",
    };
    const headers = {
      "content-type": "application/json",
      "x-zotracer-managed": "1",
      "x-zotracer-signature": createHmac("sha256", token)
        .update(JSON.stringify(data))
        .digest("hex"),
    };
    return new endpoints["/zotracer/mcp"]().init({
      method: "POST",
      data,
      headers,
    });
  };
  return {
    r,
    Zotero,
    vault,
    at,
    info,
    files,
    node,
    root,
    disk,
    secrets,
    vars,
    create,
    post,
    prefs,
  };
}

for (const [client, signal, configuration, event] of cases) {
  test(
    client +
      " detection is read-only and one click installs a removable, scoped hook",
    async () => {
      const { r, at, info, files, root, disk, secrets, create, post } = setup();
      assert.equal((await info(client)).detected, false);
      disk.set(at(signal), signal.endsWith("json") ? "{}" : "directory");
      const original = new Map(disk);
      assert.equal((await info(client)).detected, true);
      assert.deepEqual(disk, original);
      assert.equal(r.isEnabled(), false);
      await r.connect(client);
      const token = secrets.get(client);
      assert.match(token, /^[0-9a-f]{32}$/);
      assert.equal(disk.get(files.join(root, client + ".token")), token);
      assert.notEqual(token, secrets.get("manual"));
      assert.ok(r.isEnabled());
      const config = at(configuration);
      const contents = disk.get(config);
      assert.ok(!contents.includes(token));
      let json;
      if (client === "deepseek-harness") {
        const patch = require("yaml").parse(contents);
        const plugin = patch[0].insert[0];
        assert.equal(plugin.name, "@deepseek-ai/dsh-hooks-claude-code");
        json = JSON.parse(disk.get(plugin.config.configPath));
      } else json = JSON.parse(contents);
      if (client === "minimax-code") assert.equal(json.enabled, true);
      if (client === "trae") assert.equal(json.version, 1);
      const rules = (json.hooks ?? json.zotracer)[event];
      assert.equal(rules.length, 1);
      const command = (rules[0].hooks?.[0] ?? rules[0]).command;
      assert.ok(command.endsWith(" " + client + " --managed"));
      assert.ok(command.includes(files.join(root, "mcp-activity.cjs")));
      assert.equal(
        disk.get(files.join(root, "mcp-activity.cjs")),
        "// bundled script",
      );
      const state = await info(client);
      assert.ok(state.managed && state.since > 0 && !state.issue);
      assert.ok(!JSON.stringify(state).includes(token));
      await r.connect(client);
      assert.equal(disk.get(config), contents);
      assert.equal(await post(client, secrets.get(client)), 204);
      r.stop();
      const next = create();
      assert.equal((await info(client, next)).managed, true);
      await next.disconnect(client);
      assert.equal((await info(client, next)).managed, false);
      assert.ok(!disk.has(files.join(root, client + ".token")));
      assert.ok(!secrets.has(client));
      assert.doesNotMatch(disk.get(config) ?? "", /zotracer|mcp-activity/i);
    },
  );
}

test("legacy managed matchers update only on demand and keep existing pairings and user comments", async () => {
  const { r, at, vault, info, files, disk, prefs, secrets, root, Zotero } =
    setup();
  const { McpConnectors } = loadTS("src/modules/mcpConnectors.ts", { Zotero });
  const connectors = new McpConnectors(files, vault);
  for (const [client, signal, config, event] of cases) {
    // Only pre-existing clients have a legacy alias rule to upgrade.
    if (["cursor", "minimax-code", "workbuddy", "trae"].includes(client))
      continue;
    if (!disk.has(at(signal)))
      disk.set(at(signal), signal === config ? "{}" : "directory");
    await r.connect(client);
    await r.setEnabled(false);
    const file =
      client === "deepseek-harness"
        ? path.join(root, "deepseek-hooks.json")
        : at(config);
    const current = disk.get(file).replace('"matcher"', '/* keep */ "matcher"');
    const json = JSON.parse(disk.get(file));
    const [rule] = (json.hooks ?? json.zotracer)[event];
    const before = current.replace(rule.matcher, legacyMatcher(client));
    disk.set(file, before);
    const snapshot = new Map(disk);
    const tokens = new Map(secrets);
    const settings = new Map(prefs);
    await connectors.syncManaged();
    const state = await info(client);
    assert.equal(state.issue, undefined);
    assert.equal(state.managed, true);
    assert.equal(state.matcherUpdate, true, client);
    assert.deepEqual(disk, snapshot);
    await r.updateMatcher(client);
    await r.updateMatcher(client);
    snapshot.set(file, current);
    assert.deepEqual(disk, snapshot);
    assert.deepEqual(secrets, tokens);
    assert.deepEqual(prefs, settings);
    assert.equal(r.isEnabled(), false);
    assert.ok(!(await info(client)).matcherUpdate);
    await r.disconnect(client);
  }
});

test("a stale update cannot rewrite a manual hook or an edited managed rule", async () => {
  const { r, disk, at, info, root } = setup();
  const file = at(".codex/hooks.json");
  disk.set(file, "{}");
  await r.connect("codex");
  const settings = JSON.parse(disk.get(file));
  const rule = settings.hooks.PostToolUse[0];
  rule.matcher = legacyMatcher("codex");
  disk.set(file, JSON.stringify(settings));
  assert.equal((await info("codex")).matcherUpdate, true);
  const initial = JSON.stringify(settings);
  const script = path.join(root, "mcp-activity.cjs");
  disk.set(script, "// user edits");
  await assert.rejects(r.updateMatcher("codex"));
  assert.equal(disk.get(file), initial);
  disk.set(script, "// bundled script");
  const base = rule.hooks[0].command;
  for (const [command, expected] of [
    [base.replace(" --managed", ""), "manual"],
    ["echo test && " + base, "conflict"],
    ["node /other/mcp-activity.cjs codex", "manual"],
  ]) {
    rule.hooks[0].command = command;
    const text = JSON.stringify(settings);
    disk.set(file, text);
    const state = await info("codex");
    assert.equal(state.issue, expected);
    assert.ok(!state.matcherUpdate);
    await assert.rejects(r.updateMatcher("codex"));
    await assert.rejects(r.connect("codex"));
    assert.equal(disk.get(file), text);
  }
  rule.hooks[0].command = base;
  rule.matcher += "|custom";
  const custom = JSON.stringify(settings);
  disk.set(file, custom);
  await assert.rejects(r.updateMatcher("codex"));
  await assert.rejects(r.connect("codex"));
  assert.equal((await info("codex")).issue, "conflict");
  assert.equal(await r.disconnect("codex"), "revoked");
  assert.equal(disk.get(file), custom);
});

function alternateProfile(client = "codex", win = false) {
  const env = setup(win);
  const { at, files, node, disk, vault, Zotero } = env;
  const [, signal, config] = cases.find(([id]) => id === client);
  const file = at(config);
  const otherRoot = at("Another Zotero profile/zotracer-mcp");
  const { hookConfig } = loadTS("src/modules/mcpConfig.ts");
  const { McpConnectors } = loadTS("src/modules/mcpConnectors.ts", { Zotero });
  const connectors = new McpConnectors(files, vault);
  const script = files.join(otherRoot, "mcp-activity.cjs");
  const original = hookConfig(client, undefined, script, "zh").change(
    true,
    node,
  );
  disk.set(at(signal), "directory");
  disk.set(file, original);
  const move = () => connectors.change(client, true, async () => {}, true);
  return { ...env, file, otherRoot, original, connectors, move };
}

test("switching profiles is explicit, scoped and keeps the previous profile private", async () => {
  for (const [client] of cases) {
    if (client === "deepseek-harness") continue;
    for (const win of [false, true]) {
      const {
        r,
        info,
        root,
        files,
        disk,
        prefs,
        secrets,
        file,
        otherRoot,
        original,
        move,
      } = alternateProfile(client, win);
      const reads = [];
      for (const op of ["read", "exists", "write"]) {
        const existing = files[op];
        files[op] = async (p, ...args) => {
          reads.push(p);
          return existing(p, ...args);
        };
      }
      const before = new Map(disk);
      const state = await info(client);
      assert.equal(state.issue, "other-profile", client);
      assert.equal(state.managed, false);
      assert.equal(state.detected, true);
      assert.ok(!JSON.stringify(state).includes("Another Zotero profile"));
      await assert.rejects(r.connect(client));
      await assert.rejects(r.disconnect(client));
      assert.deepEqual(disk, before);
      assert.equal(prefs.size, 0);
      assert.equal(secrets.size, 0);
      await move();
      assert.equal(
        disk.get(file),
        original.replace("Another Zotero profile", "Zotero profile"),
      );
      assert.equal((await info(client)).issue, undefined);
      assert.match(secrets.get(client), /^[0-9a-f]{32}$/);
      assert.equal(
        disk.get(files.join(root, client + ".token")),
        secrets.get(client),
      );
      assert.equal(
        reads.some((p) => p.startsWith(otherRoot)),
        false,
      );
      await assert.rejects(move());
    }
  }
});

test("profile switch edits only the command and preserves localized labels, JSONC and unrelated commands", async () => {
  const { disk, file, original, move, info } = alternateProfile();
  const before = original
    .replace('"command":', '/* user comment */ "command":')
    .replace(
      '"PostToolUse": [',
      '"PostToolUse": [\n// keep my hook\n{"hooks":[{"command":"echo mine"}]},',
    );
  disk.set(file, before);
  await move();
  assert.equal(
    disk.get(file),
    before.replace("Another Zotero profile", "Zotero profile"),
  );
  assert.equal((await info("codex")).nameUpdate, true);
});

test("profile switching leaves the DeepSeek bridge and disabled MiniMax handlers alone", async () => {
  const { deepSeekPatch } = loadTS("src/modules/mcpConfig.ts");
  const deep = alternateProfile("deepseek-harness");
  const foreignBridge = deepSeekPatch(
    undefined,
    deep.files.join(deep.otherRoot, "deepseek-hooks.json"),
  ).change(true);
  deep.disk.set(deep.file, foreignBridge);
  assert.equal((await deep.info("deepseek-harness")).issue, "manual");
  await assert.rejects(deep.move());
  assert.equal(deep.disk.get(deep.file), foreignBridge);

  const mini = alternateProfile("minimax-code");
  const disabled = mini.original.replace('"enabled": true', '"enabled": false');
  mini.disk.set(mini.file, disabled);
  assert.equal((await mini.info("minimax-code")).issue, "hooks-disabled");
  await assert.rejects(mini.move());
  assert.equal(mini.disk.get(mini.file), disabled);
});

test("a profile switch cannot disconnect or install when the managed command has disappeared", async () => {
  const { disk, file, original, move, connectors, secrets } =
    alternateProfile();
  await assert.rejects(connectors.change("codex", false, async () => {}, true));
  assert.equal(disk.get(file), original);
  disk.delete(file);
  await assert.rejects(move());
  assert.equal(disk.has(file), false);
  assert.equal(secrets.size, 0);
});

test("foreign scripts require one exact managed rule for this client, never manual, legacy or conflicting rules", async () => {
  const { r, disk, file, original, info, move, secrets } = alternateProfile();
  const doc = JSON.parse(original);
  const entry = doc.hooks.PostToolUse[0];
  const extra = (rule) =>
    JSON.stringify({ hooks: { PostToolUse: [entry, rule] } });
  for (const text of [
    original.replace(" --managed", ""),
    original.replace("codex --managed", "cursor --managed"),
    original.replace("zotracer-mcp/", "manual/"),
    original.replace("Another Zotero profile", "an/../other"),
    original.replace("/usr/bin/node", "/usr/bin/other"),
    original.replace("/usr/bin/node", "./node"),
    original.replace("Another Zotero profile", "$HOME"),
    original.replace(entry.matcher, legacyMatcher("codex")),
    original.replace("ZoTracer · 记录 Zotero 文献操作", "User label"),
    original.replace('"timeout": 3', '"timeout": 30'),
    extra(entry),
    extra({ hooks: [{ command: "node /tmp/mcp-activity.cjs" }] }),
    extra(
      JSON.parse(original.replace("Another Zotero profile", "Zotero profile"))
        .hooks.PostToolUse[0],
    ),
  ]) {
    assert.notEqual(text, original);
    disk.set(file, text);
    const state = await info("codex");
    assert.ok(["manual", "conflict"].includes(state.issue), state.issue);
    await assert.rejects(move());
    await assert.rejects(r.connect("codex"));
    assert.equal(disk.get(file), text);
    assert.equal(secrets.size, 0);
  }
  disk.set(file, "{}");
  await assert.rejects(move());
  assert.equal(disk.get(file), "{}");
});

test("profile switch rolls back on concurrent edits and on a failed enable", async () => {
  const { connectors, disk, file, original, move, secrets, files } =
    alternateProfile();
  const snapshot = new Map(disk);
  await assert.rejects(
    connectors.change(
      "codex",
      true,
      async () => {
        throw new Error("busy");
      },
      true,
    ),
  );
  assert.deepEqual(disk, snapshot);
  assert.equal(secrets.size, 0);
  const previous = files.write;
  files.write = async (p, ...args) => {
    if (p === file) disk.set(file, original + "\n// concurrent edit");
    await previous(p, ...args);
  };
  await assert.rejects(move());
  snapshot.set(file, original + "\n// concurrent edit");
  assert.deepEqual(disk, snapshot);
  assert.equal(secrets.size, 0);
});

test("a leftover local pairing cannot opt another profile into repair, and may be revoked separately", async () => {
  const { r, info, disk, file, original, secrets, connectors } =
    alternateProfile();
  disk.set(file, "{}");
  await r.connect("codex");
  const previous = secrets.get("codex");
  disk.set(file, original);
  const state = await info("codex");
  assert.equal(state.managed, true);
  assert.equal(state.issue, "other-profile");
  assert.equal(await connectors.codexHookHere(), false);
  await assert.rejects(r.connect("codex"));
  await assert.rejects(r.updateCodexName());
  assert.equal(disk.get(file), original);
  await r.switchProfile("codex");
  assert.equal(await connectors.codexHookHere(), true);
  await assert.rejects(r.switchProfile("codex"));
  assert.notEqual(previous, secrets.get("codex"));
  disk.set(file, original);
  assert.equal(await r.disconnect("codex"), "revoked");
  assert.equal(disk.get(file), original);
  assert.ok(!secrets.has("codex"));
});

test("repair and disconnect recognize legacy rules before a matcher upgrade", async () => {
  const { r, disk, at, root, info } = setup();
  const file = at(".codex/hooks.json");
  disk.set(file, "{}");
  await r.connect("codex");
  const settings = JSON.parse(disk.get(file));
  const rule = settings.hooks.PostToolUse[0];
  rule.matcher = legacyMatcher("codex");
  const legacy = JSON.stringify(settings);
  disk.set(file, legacy);
  disk.delete(path.join(root, "codex.token"));
  const state = await info("codex");
  assert.equal(state.issue, "repair");
  assert.ok(!state.matcherUpdate);
  await r.connect("codex");
  assert.match(disk.get(file), /zotseek/);
  disk.set(file, legacy);
  await r.disconnect("codex");
  assert.doesNotMatch(disk.get(file), /mcp-activity/);
});

test("existing JSONC settings, user hooks and subsequent edits survive disconnect", async () => {
  const { r, disk, at } = setup();
  const file = at(".claude/settings.json");
  disk.set(
    file,
    '{\n// custom\n"hooks":{"PostToolUse":[{"hooks":[{"command":"echo my-hook"}]}]}, "theme":"light",\n}',
  );
  await r.connect("claude-code");
  assert.match(disk.get(file), /my-hook/);
  disk.set(file, disk.get(file).replace('"light"', '"dark"'));
  await r.disconnect("claude-code");
  assert.match(disk.get(file), /my-hook/);
  assert.match(disk.get(file), /custom/);
  assert.match(disk.get(file), /dark/);
  assert.doesNotMatch(disk.get(file), /mcp-activity/);
});

test("invalid configs, manual installs and missing Node stay untouched, no automatic opt-in", async () => {
  for (const [source, issue] of [
    ['{"hooks":false}', "conflict"],
    ["{broken", "conflict"],
    [
      '{"hooks":{"PostToolUse":[{"command":"node /mine/mcp-activity.cjs codex"}]}}',
      "manual",
    ],
    ["{}", "node"],
  ]) {
    const { r, info, at, disk, node, secrets } = setup();
    disk.set(at(".codex/hooks.json"), source);
    if (issue === "node") disk.delete(node);
    const snapshot = new Map(disk);
    assert.equal((await info("codex")).issue, issue);
    await assert.rejects(r.connect("codex"));
    await assert.rejects(r.connect("proxy"));
    await assert.rejects(r.connect("../../other"));
    assert.deepEqual(disk, snapshot);
    assert.equal(r.isEnabled(), false);
    assert.equal(secrets.size, 0);
  }
});

test("failure during installation rolls back script, pairing and receiver", async () => {
  const { r, disk, files, at, secrets } = setup();
  disk.set(at(".cursor"), "directory");
  const snapshot = new Map(disk);
  const write = files.write;
  files.write = async (p, ...args) => {
    if (p === at(".cursor/hooks.json")) throw new Error("denied");
    await write(p, ...args);
  };
  await assert.rejects(r.connect("cursor"));
  assert.deepEqual(disk, snapshot);
  assert.equal(secrets.size, 0);
  assert.equal(r.isEnabled(), false);
});

test("separate clients, receipt signatures, pause and selective revocation", async () => {
  const { r, disk, at, secrets, post } = setup();
  for (const id of ["cursor", "codex"]) {
    disk.set(at("." + id), "directory");
    await r.connect(id);
  }
  const token = secrets.get("cursor");
  const other = secrets.get("codex");
  assert.equal(await post("cursor", other), 403);
  await r.setEnabled(false);
  await r.setEnabled(true);
  assert.equal(await post("cursor", token), 204);
  await r.disconnect("cursor");
  assert.equal(await post("cursor", token), 403);
  assert.equal(await post("codex", other), 204);
});

test("platform and home overrides and shared Gemini directories are handled independently", async () => {
  const { r, disk, at, vars, info } = setup(true);
  vars.CODEX_HOME = at("Other Codex");
  disk.set(vars.CODEX_HOME, "directory");
  disk.set(at(".gemini/antigravity"), "directory");
  assert.ok((await info("antigravity")).detected);
  assert.equal((await info("gemini-cli")).detected, false);
  await r.connect("codex");
  const config = JSON.parse(disk.get(at("Other Codex/hooks.json")));
  assert.ok(
    config.hooks.PostToolUse[0].hooks[0].command.startsWith(
      '"C:\\Program Files\\nodejs\\node.exe"',
    ),
  );
});

test("installed hook ignores the environment token and sends only a managed signature", async (t) => {
  const { runHook } = require("../scripts/mcp-activity.cjs");
  const { Readable } = require("node:stream");
  const fs = require("node:fs");
  const http = require("node:http");
  const { r, disk, at, secrets, post, Zotero, root } = setup();
  Zotero.Server.port = 23124;
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const token = secrets.get("codex");
  const fakeManual = "0".repeat(32);
  const event = {
    hook_event_name: "PostToolUse",
    session_id: "private",
    tool_use_id: "1",
    tool_name: "mcp__zotero__zotero_search_items",
    tool_input: { query: "private" },
    tool_response: { items: [] },
  };
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (p, ...args) => {
    const dir = path.dirname(require.resolve("../scripts/mcp-activity.cjs"));
    if (
      path.dirname(p) === dir &&
      ["codex.token", "port"].includes(path.basename(p))
    )
      return disk.get(path.join(root, path.basename(p)));
    return read(p, ...args);
  });
  let sent;
  t.mock.method(http, "request", (options) => ({
    on() {},
    end(body) {
      sent = { body, headers: options.headers, port: options.port };
    },
  }));
  await runHook(
    "codex",
    Readable.from([Buffer.from(JSON.stringify(event))]),
    { ZOTRACER_MCP_TOKEN: fakeManual, ZOTRACER_MCP_PORT: "23199" },
    true,
  );
  assert.equal(sent.headers["X-ZoTracer-Managed"], "1");
  assert.equal(sent.port, 23124);
  assert.equal(
    sent.headers["X-ZoTracer-Signature"],
    createHmac("sha256", token).update(sent.body).digest("hex"),
  );
  assert.ok(!JSON.stringify(sent).includes(token));
  assert.doesNotMatch(sent.body, /private/);
  assert.equal(await post("codex", token), 204);
});

test("a broken or missing hook can be repaired and customized commands are protected", async () => {
  const { r, info, disk, at, root, secrets } = setup();
  disk.set(at(".cursor"), "directory");
  await r.connect("cursor");
  const before = secrets.get("cursor");
  disk.delete(path.join(root, "cursor.token"));
  assert.equal((await info("cursor")).issue, "repair");
  await r.connect("cursor");
  assert.notEqual(before, secrets.get("cursor"));
  const file = at(".cursor/hooks.json");
  const settings = JSON.parse(disk.get(file));
  assert.equal(settings.hooks.afterMCPExecution.length, 1);
  settings.hooks.afterMCPExecution[0].custom = true;
  disk.set(file, JSON.stringify(settings));
  assert.equal((await info("cursor")).issue, "conflict");
  await assert.rejects(r.connect("cursor"));
  assert.equal(disk.get(file), JSON.stringify(settings));
  assert.equal(await r.disconnect("cursor"), "revoked");
  assert.equal(disk.get(file), JSON.stringify(settings));
  assert.ok(!secrets.has("cursor"));
  assert.ok(!disk.has(path.join(root, "cursor.token")));
});

test("Cordis preserves existing patch rows and comments, then removes only its own insert", async () => {
  const { r, disk, at, info } = setup();
  const file = at(".dsh/cordis.patch.yml");
  const source = "# My patch\n- insert:\n    - name: user-package\n";
  disk.set(file, source);
  await r.connect("deepseek-harness");
  assert.ok(disk.get(file).startsWith(source));
  await r.disconnect("deepseek-harness");
  assert.equal(disk.get(file), source);
  disk.set(
    file,
    source.replace("user-package", "'@deepseek-ai/dsh-hooks-claude-code'"),
  );
  assert.equal((await info("deepseek-harness")).issue, "manual");
  await assert.rejects(r.connect("deepseek-harness"));
});

test("managed tracking never creates a token inside a Git project but still permits revocation", async () => {
  for (const win of [true, false]) {
    const { r, at, files, root, disk, secrets } = setup(win);
    disk.set(at(".codex"), "folder");
    const marker = files.join(files.profile, ".git");
    disk.set(marker, "worktree");
    const before = new Map(disk);
    await assert.rejects(r.connect("codex"));
    assert.deepEqual(disk, before);
    assert.equal(secrets.size, 0);
    disk.delete(marker);
    await r.connect("codex");
    disk.set(marker, "worktree");
    await r.disconnect("codex");
    assert.equal(secrets.has("codex"), false);
    assert.equal(disk.has(files.join(root, "codex.token")), false);
  }
});

test("Zotero I/O stages private files and refuses linked or concurrently changed settings", async () => {
  const disk = new Map(),
    linked = new Set();
  const io = {
    exists: async (p) => disk.has(p),
    stat: async (p) => ({ type: "regular", size: disk.get(p).length }),
    readUTF8: async (p) => disk.get(p),
    makeDirectory: async (dir, opts) => {
      assert.equal(opts.permissions, 0o700);
      disk.set(dir, "folder");
    },
    setPermissions: async (dir, mode) => assert.equal(mode, 0o700),
    createUniqueFile: async (dir, label, mode) => {
      assert.equal(mode, 0o600);
      const file = path.posix.join(dir, label);
      disk.set(file, "");
      return file;
    },
    writeUTF8: async (file, value) => {
      disk.set(file, value);
    },
    move: async (file, to, opts) => {
      assert.equal(opts.noOverwrite, !disk.has(to));
      disk.set(to, disk.get(file));
      disk.delete(file);
    },
    remove: async (p) => {
      disk.delete(p);
    },
  };
  const PathUtils = {
    join: path.posix.join,
    parent: path.posix.dirname,
    filename: path.posix.basename,
  };
  const Zotero = {
    getMainWindow: () => ({ IOUtils: io, PathUtils }),
    File: {
      pathToFile: (p) => ({
        exists: () => disk.has(p),
        isSymlink: () => linked.has(p),
        get parent() {
          const parent = path.posix.dirname(p);
          return parent === p ? null : Zotero.File.pathToFile(parent);
        },
      }),
      getContentsFromURLAsync: async (uri) => {
        assert.equal(uri, "chrome://zotracer/content/mcp-activity.cjs");
        return "bundled";
      },
    },
  };
  const Components = {
    interfaces: {},
    classes: {
      "@mozilla.org/file/directory_service;1": {
        getService: () => ({
          get: (key) => ({ path: key === "Home" ? "/demo" : "/profile" }),
        }),
      },
      "@mozilla.org/process/environment;1": {
        getService: () => ({ get: () => "" }),
      },
    },
  };
  const { localConnectorFiles } = loadTS("src/modules/mcpFiles.ts", {
    Zotero,
    Components,
  });
  const files = localConnectorFiles();
  const file = files.join(files.root, "codex.token");
  assert.equal(await files.script(), "bundled");
  // A dangling link may have exists() === false. Neither the target nor an
  // ancestor is safe for a secret even when the leaf does not exist yet.
  for (const link of [file, files.root, "/profile"]) {
    linked.add(link);
    assert.throws(() => files.checkPath(file), /Linked/);
    await assert.rejects(files.write(file, "private", undefined), /Linked/);
    assert.equal(disk.size, 0);
    linked.clear();
  }
  await files.write(file, "one", undefined);
  await files.write(file, "two", "one");
  await assert.rejects(files.write(file, "three", "one"));
  assert.equal(disk.get(file), "two");
  linked.add(file);
  await assert.rejects(files.write(file, undefined, "two"));
  linked.clear();
  await files.write(file, undefined, "two");
  assert.deepEqual(Array.from(disk.keys()), ["/profile/zotracer-mcp"]);
});

test("Codex displays a localized ZoTracer label and upgrades only the unnamed managed hook", async () => {
  const { r, disk, at, info, secrets, prefs } = setup();
  const path = at(".codex/hooks.json");
  const others = {
    hooks: [
      { type: "command", command: "echo other", statusMessage: "Other hook" },
    ],
  };
  disk.set(path, JSON.stringify({ hooks: { PostToolUse: [others] } }));
  const language = "extensions.zotero.zotracer.dashboard.language";
  prefs.set(language, "zh-CN");
  await r.connect("codex");
  const original = JSON.parse(disk.get(path));
  const rules = original.hooks.PostToolUse;
  assert.equal(rules.length, 2);
  assert.equal(
    rules[1].hooks[0].statusMessage,
    "ZoTracer · 记录 Zotero 文献操作",
  );
  assert.deepEqual(rules[0], others);
  const start = (await info("codex")).since;
  await r.setEnabled(false);
  delete rules[1].hooks[0].statusMessage;
  const legacy = JSON.stringify(original);
  disk.set(path, legacy);
  const snapshot = new Map(disk);
  const savedTokens = new Map(secrets);
  assert.equal((await info("codex")).nameUpdate, true);
  assert.deepEqual(disk, snapshot);
  await r.updateCodexName();
  assert.equal(r.isEnabled(), false);
  assert.deepEqual(secrets, savedTokens);
  assert.equal((await info("codex")).since, start);
  assert.equal((await info("codex")).nameUpdate, false);
  const updated = JSON.parse(disk.get(path));
  const hook = updated.hooks.PostToolUse[1].hooks[0];
  assert.equal(hook.statusMessage, "ZoTracer · 记录 Zotero 文献操作");
  delete hook.statusMessage;
  assert.deepEqual(updated, original);
  prefs.set(language, "en-US");
  assert.equal((await info("codex")).nameUpdate, true);
  await r.updateCodexName();
  assert.match(
    JSON.parse(disk.get(path)).hooks.PostToolUse[1].hooks[0].statusMessage,
    /ZoTracer.*Zotero/,
  );
  await r.disconnect("codex");
  assert.deepEqual(JSON.parse(disk.get(path)).hooks.PostToolUse, [others]);
});

test("Codex leaves a user-customized hook label untouched", async () => {
  const { r, disk, at, info } = setup();
  const path = at(".codex/hooks.json");
  disk.set(path, "{}");
  await r.connect("codex");
  const config = JSON.parse(disk.get(path));
  config.hooks.PostToolUse[0].hooks[0].statusMessage = "My custom label";
  const text = JSON.stringify(config);
  disk.set(path, text);
  assert.equal((await info("codex")).issue, "conflict");
  await assert.rejects(r.updateCodexName());
  assert.equal(disk.get(path), text);
});

test("the live Zotero server takes precedence over configured and default ports", () => {
  const { Zotero, prefs } = setup();
  const { mcpPort, listeningPort } = loadTS("src/modules/mcpPort.ts", {
    Zotero,
  });
  assert.equal(mcpPort(), 23119);
  prefs.set("httpServer.port", 23124);
  assert.equal(mcpPort(), 23124);
  Zotero.Server.port = 23123;
  assert.equal(listeningPort(), 23123);
  assert.equal(mcpPort(), 23123);
  for (const value of [-1, 0, 65536, 1.5, "23123/text", null, true]) {
    Zotero.Server.port = value;
    assert.equal(listeningPort(), undefined);
    assert.equal(mcpPort(), 23124);
  }
  Object.defineProperty(Zotero.Server, "port", {
    get() {
      throw new Error("Server not initialized");
    },
  });
  assert.equal(mcpPort(), 23124);
  prefs.set("httpServer.port", -1);
  assert.equal(mcpPort(), 23119);
});

test("startup updates the profile port without changing client config, pairing or custom scripts", async () => {
  const { Zotero, files, vault, at, disk, root, secrets, prefs, info, r } =
    setup();
  const { McpConnectors } = loadTS("src/modules/mcpConnectors.ts", { Zotero });
  const connectors = new McpConnectors(files, vault);
  const port = files.join(root, "port");
  const script = files.join(root, "mcp-activity.cjs");
  await connectors.syncManaged();
  assert.equal(disk.has(port), false);
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  assert.equal(disk.get(port), "23119");
  const expected = new Map(disk);
  const labels = new Map(prefs);
  const tokens = new Map(secrets);
  Zotero.Server.port = 23124;
  assert.equal(
    (await connectors.states()).find((s) => s.client === "codex").issue,
    "repair",
  );
  const writes = [];
  const write = files.write;
  files.write = async (file, ...args) => {
    writes.push(file);
    return write(file, ...args);
  };
  assert.equal((await info("codex")).issue, undefined);
  await connectors.syncManaged();
  expected.set(port, "23124");
  assert.deepEqual(writes, [port]);
  assert.deepEqual(disk, expected);
  assert.deepEqual(prefs, labels);
  assert.deepEqual(secrets, tokens);
  assert.equal((await info("codex")).issue, undefined);
  disk.set(script, "// user's script");
  const customized = new Map(disk);
  await assert.rejects(connectors.syncManaged());
  assert.equal((await info("codex")).issue, "conflict");
  await assert.rejects(r.connect("codex"));
  assert.deepEqual(disk, customized);
  assert.deepEqual(secrets, tokens);
});

test("successive restarts upgrade only an unchanged managed bundle and keep its pairing", async () => {
  const { at, disk, files, root, r, create, info, secrets, prefs } = setup();
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const labels = new Map(prefs);
  const tokens = new Map(secrets);
  const settings = disk.get(at(".codex/hooks.json"));
  const script = files.join(root, "mcp-activity.cjs");
  const fingerprint = files.join(root, "mcp-activity.sha256");
  let current = r;
  for (const version of ["// release two", "// release three"]) {
    current.stop();
    files.script = async () => version;
    current = create();
    assert.equal((await info("codex", current)).issue, undefined);
    assert.equal(disk.get(script), version);
    assert.equal(
      disk.get(fingerprint),
      require("node:crypto").createHash("sha256").update(version).digest("hex"),
    );
    assert.equal(disk.get(at(".codex/hooks.json")), settings);
    assert.deepEqual(prefs, labels);
    assert.deepEqual(secrets, tokens);
  }
  current.stop();
  disk.set(script, "// customized locally");
  const before = new Map(disk);
  files.script = async () => "// release four";
  current = create();
  assert.equal((await info("codex", current)).issue, "conflict");
  assert.equal(current.diagnostics().syncFailed, true);
  assert.deepEqual(disk, before);
});

test("managed client diagnostics only expose valid failure fields from the current pairing", async () => {
  const { at, disk, root, r, info } = setup();
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const file = path.join(root, "codex.failure.json");
  const failure = { at: Date.now(), port: 23124, error: "network" };
  const check = async (value) => {
    disk.set(file, JSON.stringify(value));
    return (await info("codex")).delivery;
  };
  const detail = await check({ ...failure, content: "private" });
  assert.deepEqual({ ...detail }, failure);
  for (const bad of [
    { at: 0 },
    { at: 0.5 },
    { port: 99999 },
    { error: "private" },
  ]) {
    assert.equal(await check({ ...failure, ...bad }), undefined);
  }
  disk.set(file, "bad json");
  assert.equal((await info("codex")).delivery, undefined);
  assert.equal((await info("codex")).issue, undefined);
  await r.disconnect("codex");
  assert.equal((await info("codex")).delivery, undefined);
});

test("WorkBuddy skip diagnostics preserve earlier delivery failures and never expose tool output", async () => {
  const { at, disk, root, r, info, files, prefs } = setup();
  disk.set(at(".workbuddy"), "directory");
  await r.connect("workbuddy");
  const file = path.join(root, "workbuddy.skip.json");
  const sinceKey = "extensions.zotero.zotracer.mcp.connected.workbuddy";
  const since = Date.now() - 1000;
  prefs.set(sinceKey, String(since));
  const failure = { at: since, port: 23119, error: "network" };
  disk.set(path.join(root, "workbuddy.failure.json"), JSON.stringify(failure));
  for (const reason of ["oversize", "validation"]) {
    const skip = { at: since + 1, reason };
    disk.set(
      file,
      JSON.stringify({ ...skip, content: "PRIVATE", port: 23124 }),
    );
    const before = new Map(disk);
    const state = await info("workbuddy");
    assert.deepEqual({ ...state.skip }, skip);
    assert.deepEqual({ ...state.delivery }, failure);
    assert.equal(state.issue, undefined);
    assert.deepEqual(disk, before);
  }
  for (const invalid of [
    { at: since - 1 },
    { at: since + 0.5 },
    { at: String(since) },
    { at: Date.now() + 60000 },
    { reason: "network" },
    { reason: ["oversize"] },
  ]) {
    disk.set(
      file,
      JSON.stringify({ at: since, reason: "oversize", ...invalid }),
    );
    assert.equal((await info("workbuddy")).skip, undefined);
  }
  const read = files.read;
  for (const raw of ["bad json", "null", undefined]) {
    files.read = async (p) => {
      if (p !== file) return read(p);
      if (raw === undefined) throw new Error("PRIVATE");
      return raw;
    };
    const state = await info("workbuddy");
    assert.equal(state.skip, undefined);
    assert.deepEqual({ ...state.delivery }, failure);
    assert.equal(state.issue, undefined);
  }
});

test("Beaver login skips expose only the time and reason for six managed clients in the current pairing", async () => {
  const { at, disk, root, r, prefs } = setup();
  const supported = [
    "codex",
    "workbuddy",
    "deepseek-harness",
    "cursor",
    "antigravity",
    "minimax-code",
  ];
  const since = Date.now() - 1000;
  for (const [client, signal] of cases) {
    disk.set(at(signal), signal.endsWith(".json") ? "{}" : "directory");
    await r.connect(client);
    prefs.set(
      "extensions.zotero.zotracer.mcp.connected." + client,
      String(since),
    );
  }
  for (const notice of [
    { at: since, reason: "beaver-login" },
    { at: since - 1, reason: "beaver-login" },
    { at: since, reason: "oversize" },
    { at: since, reason: "validation" },
  ]) {
    for (const [client] of cases)
      disk.set(
        path.join(root, client + ".skip.json"),
        JSON.stringify({
          ...notice,
          content: "PRIVATE",
          tool: "read_attachment",
        }),
      );
    const states = await r.inspectTracking();
    assert.doesNotMatch(JSON.stringify(states), /PRIVATE|read_attachment/);
    for (const { client, skip } of states) {
      const allowed =
        notice.reason === "beaver-login"
          ? supported.includes(client)
          : client === "workbuddy";
      if (allowed && notice.at >= since)
        assert.deepEqual({ ...skip }, notice, client);
      else assert.equal(skip, undefined, client);
    }
  }
});

test("skip notices are read only for the current managed pairing of a supported client", async () => {
  const { at, disk, files, root, r, info, prefs } = setup();
  disk.set(at(".claude"), "directory");
  disk.set(at(".workbuddy"), "directory");
  await r.connect("claude-code");
  const file = path.join(root, "workbuddy.skip.json");
  const reads = [];
  const read = files.read;
  files.read = async (p) => {
    if (p.endsWith(".skip.json")) reads.push(p);
    return read(p);
  };
  disk.set(file, JSON.stringify({ at: Date.now(), reason: "beaver-login" }));
  assert.equal((await info("workbuddy")).skip, undefined);
  assert.deepEqual(reads, []);
  await r.connect("workbuddy");
  const sinceKey = "extensions.zotero.zotracer.mcp.connected.workbuddy";
  const since = Number(prefs.get(sinceKey));
  disk.set(file, JSON.stringify({ at: since, reason: "beaver-login" }));
  const states = await r.inspectTracking();
  assert.deepEqual(reads, [file]);
  assert.equal(states.find((s) => s.client === "claude-code").skip, undefined);
  assert.equal(states.find((s) => s.client === "workbuddy").skip.at, since);
  reads.length = 0;
  const config = at(".workbuddy/settings.json");
  const owned = disk.get(config);
  disk.set(config, owned.replace("Zotero profile", "Another Zotero profile"));
  assert.equal((await info("workbuddy")).skip, undefined);
  disk.set(config, owned);
  prefs.delete(sinceKey);
  assert.equal((await info("workbuddy")).skip, undefined);
  prefs.set(sinceKey, String(since));
  await r.disconnect("workbuddy");
  assert.equal((await info("workbuddy")).skip, undefined);
  assert.deepEqual(reads, []);
  assert.ok(disk.has(file));
});

test("repair refreshes a rejected token and clears the failed delivery notice", async () => {
  const { at, disk, root, r, info, secrets, post } = setup();
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const old = secrets.get("codex");
  const file = path.join(root, "codex.failure.json");
  disk.set(
    file,
    JSON.stringify({ at: Date.now(), port: 23119, error: "auth" }),
  );
  assert.equal((await info("codex")).delivery.error, "auth");
  await r.connect("codex");
  assert.equal(disk.has(file), false);
  assert.notEqual(secrets.get("codex"), old);
  assert.equal(await post("codex", old), 403);
  assert.equal(await post("codex", secrets.get("codex")), 204);
});

test("a failed startup upgrade restores the previous script and port", async () => {
  const { at, disk, files, root, r, Zotero, vault } = setup();
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const snapshot = new Map(disk);
  Zotero.Server.port = 23124;
  files.script = async () => "// new managed build";
  const write = files.write;
  files.write = async (p, ...args) => {
    if (p === files.join(root, "mcp-activity.sha256"))
      throw new Error("read-only");
    await write(p, ...args);
  };
  const { McpConnectors } = loadTS("src/modules/mcpConnectors.ts", { Zotero });
  await assert.rejects(new McpConnectors(files, vault).syncManaged());
  assert.deepEqual(disk, snapshot);
});

test("opening and refreshing tracking after a port change only inspects the pairing", async () => {
  const { r, at, disk, Zotero, files, vault, prefs } = setup();
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const original = new Map(disk);
  const previous = new Map(prefs);
  Zotero.Server.port = 23124;
  const effects = [];
  const read = files.read;
  files.read = async (path) => {
    if (path.endsWith(".token")) effects.push("token file");
    if (path.endsWith("settings.json")) throw new Error("PRIVATE");
    return read(path);
  };
  files.write = async () => effects.push("file");
  vault.getMcpToken = vault.saveMcpToken = async () => effects.push("vault");
  for (let i = 0; i < 2; ++i) {
    const states = await r.inspectTracking();
    assert.deepEqual(effects, []);
    assert.equal(states.find((x) => x.client === "codex").issue, "repair");
    assert.equal(
      states.find((x) => x.client === "claude-code").issue,
      "conflict",
    );
    assert.doesNotMatch(JSON.stringify([states, r.diagnostics()]), /PRIVATE/);
  }
  assert.deepEqual(prefs, previous);
  assert.deepEqual(disk, original);
});

test("kujenga setup pairs only with a current Codex hook and never writes Codex settings", async () => {
  for (const win of [false, true]) {
    const { r, Zotero, files, prefs, disk, at, root, secrets } = setup(win);
    const join = files.join;
    const launcher = join(root, "kujenga-mcp.py");
    const interpreter = join(
      files.profile,
      "kujenga-mcp",
      "venv",
      ...(win ? ["Scripts", "python.exe"] : ["bin", "python"]),
    );
    Zotero.Server.port = 23124;
    prefs.set("httpServer.localAPI.enabled", true);
    disk.set(at(".codex"), "directory");
    disk.set(interpreter, "executable");
    disk.set(at(".codex/config.toml"), "# personal settings");
    disk.set(at(".cursor"), "directory");
    await r.connect("cursor");
    await assert.rejects(r.prepareKujenga());
    await r.connect("codex");
    const hook = at(".codex/hooks.json");
    const original = disk.get(hook);
    const token = secrets.get("codex");
    const rules = JSON.parse(original);
    rules.hooks.PostToolUse[0].matcher = legacyMatcher("codex");
    disk.set(hook, JSON.stringify(rules));
    await assert.rejects(r.prepareKujenga());
    assert.ok(!disk.has(launcher));
    disk.set(hook, original);
    const before = new Map(disk);
    const config = await r.prepareKujenga();
    assert.equal(disk.get(launcher), "# launcher");
    assert.match(config, /^\[mcp_servers\.kujenga-zotero\]/);
    assert.ok(config.includes("command = " + JSON.stringify(interpreter)));
    assert.ok(config.includes(JSON.stringify(launcher)));
    assert.ok(config.includes('"-IB"'));
    assert.ok(!config.includes(token));
    assert.ok(!config.includes("23124"));
    for (const [file, value] of before) assert.equal(disk.get(file), value);
    assert.equal(await r.prepareKujenga(), config);
    disk.set(launcher, "# personal edit");
    await assert.rejects(r.prepareKujenga());
    assert.equal(disk.get(launcher), "# personal edit");
    assert.equal(disk.get(hook), original);
  }
});

test("kujenga launcher installation rolls back partial writes and accepts bundled upgrades", async () => {
  const { r, Zotero, prefs, files, at, disk, root } = setup();
  Zotero.Server.port = 23124;
  prefs.set("httpServer.localAPI.enabled", true);
  disk.set(at(".codex"), "directory");
  await r.connect("codex");
  const launcher = files.join(root, "kujenga-mcp.py");
  const save = files.write;
  files.write = async (...args) => {
    if (args[0].endsWith("kujenga-mcp.sha256")) throw new Error("disk full");
    return save(...args);
  };
  await assert.rejects(r.prepareKujenga(), /disk full/);
  assert.ok(!disk.has(launcher));
  files.write = save;
  assert.match(await r.prepareKujenga(), /command = "python3"/);
  const read = files.script;
  files.script = async (name) =>
    name === "kujenga-mcp.py" ? "# updated launcher" : read(name);
  await r.prepareKujenga();
  assert.equal(disk.get(launcher), "# updated launcher");
});

test("MiniMax uses a compatible matcher and does not activate disabled user hooks", async () => {
  const { r, disk, at, info, vars } = setup();
  vars.MINIMAX_DATA_DIR = at("Custom MiniMax");
  const file = at("Custom MiniMax/hooks.json");
  const unrelated = { hooks: [{ type: "command", command: "custom" }] };
  for (const enabled of [false, undefined]) {
    const before = JSON.stringify({ enabled, hooks: { Stop: [unrelated] } });
    disk.set(file, before);
    assert.equal((await info("minimax-code")).issue, "hooks-disabled");
    await assert.rejects(r.connect("minimax-code"));
    assert.equal(disk.get(file), before);
  }
  disk.set(
    file,
    JSON.stringify({ enabled: true, hooks: { Stop: [unrelated] } }),
  );
  await r.connect("minimax-code");
  const doc = JSON.parse(disk.get(file));
  const entry = doc.hooks.PostToolUse[0];
  assert.doesNotMatch(entry.matcher, /\)[?*+]/);
  assert.deepEqual(doc.hooks.Stop, [unrelated]);
  entry.hooks[0].enabled = false;
  disk.set(file, JSON.stringify(doc));
  assert.equal((await info("minimax-code")).issue, "hooks-disabled");
  await assert.rejects(r.connect("minimax-code"));
  await r.disconnect("minimax-code");
  assert.deepEqual(JSON.parse(disk.get(file)), {
    enabled: true,
    hooks: { Stop: [unrelated] },
  });
  assert.ok(!disk.has(at(".minimax/hooks.json")));
});

test("MiniMax rejects malformed and oversized hook documents without modifying them", async () => {
  const { r, disk, at } = setup();
  const file = at(".minimax/hooks.json");
  const handler = { hooks: [{ type: "command", command: "custom" }] };
  for (const value of [
    '{"enabled":true,"hooks":{},}',
    JSON.stringify({ enabled: true, hooks: { Stop: {} } }),
    JSON.stringify({ enabled: true, hooks: { Stop: Array(64).fill(handler) } }),
    JSON.stringify({ enabled: true, hooks: {}, notes: "测".repeat(87340) }),
  ]) {
    disk.set(file, value);
    await assert.rejects(r.connect("minimax-code"));
    assert.equal(disk.get(file), value);
  }
});

test("WorkBuddy uses desktop settings, keeps unrelated rules and honors custom config directory", async () => {
  const { r, disk, at, info, vars, files } = setup(true);
  disk.set(at(".codebuddy/settings.json"), "{}");
  assert.equal((await info("workbuddy")).detected, false);
  vars.WORKBUDDY_CONFIG_DIR = at("Other WorkBuddy");
  const file = files.join(vars.WORKBUDDY_CONFIG_DIR, "settings.json");
  const original = {
    theme: "dark",
    hooks: {
      PostToolUse: [
        { matcher: "Bash", hooks: [{ type: "command", command: "custom" }] },
      ],
    },
  };
  disk.set(file, JSON.stringify(original));
  await r.connect("workbuddy");
  assert.equal(JSON.parse(disk.get(file)).hooks.PostToolUse.length, 2);
  await r.disconnect("workbuddy");
  assert.deepEqual(JSON.parse(disk.get(file)), original);
  assert.equal(disk.get(at(".codebuddy/settings.json")), "{}");
});

test("TRAE keeps one IDE target across installs, preserving Claude and CLI settings", async () => {
  const { disk, r, at, info, files } = setup();
  files.mac = true;
  const intl = at(".trae/hooks.json"),
    cn = at(".trae-cn/hooks.json");
  disk.set(at(".trae/cli/hooks.json"), "{}");
  disk.set(at(".claude/settings.json"), "{}");
  disk.set(at(".trae"), "directory");
  assert.equal((await info("trae")).detected, false);
  disk.set("/Applications/Trae.app", "directory");
  await r.connect("trae");
  assert.equal(JSON.parse(disk.get(intl)).version, 1);
  disk.set("/Applications/Trae CN.app", "directory");
  disk.set(cn, '{"version":1,"hooks":{}}');
  assert.equal((await info("trae")).issue, undefined);
  await r.disconnect("trae");
  assert.doesNotMatch(disk.get(intl) ?? "", /mcp-activity/);
  assert.equal(disk.get(cn), '{"version":1,"hooks":{}}');
  assert.equal(disk.get(at(".claude/settings.json")), "{}");
  assert.equal(disk.get(at(".trae/cli/hooks.json")), "{}");
});

test("macOS application detection works before first launch, TRAE CN wins a fresh install", async () => {
  const { disk, r, files, info, at } = setup();
  files.mac = true;
  for (const [app, client] of [
    ["Trae CN", "trae"],
    ["MiniMax Code", "minimax-code"],
    ["WorkBuddy", "workbuddy"],
  ]) {
    disk.set("/Applications/" + app + ".app", "directory");
    assert.equal((await info(client)).detected, true);
  }
  disk.set(at(".trae"), "directory");
  const cn = at(".trae-cn/hooks.json");
  await r.connect("trae");
  assert.equal(JSON.parse(disk.get(cn)).version, 1);
  assert.ok(!disk.has(at(".trae/hooks.json")));
  await r.disconnect("trae");
  disk.set(cn, '{"version":2,"hooks":{}}');
  await assert.rejects(r.connect("trae"));
  assert.equal(disk.get(cn), '{"version":2,"hooks":{}}');
});
