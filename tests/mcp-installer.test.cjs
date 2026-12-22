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
];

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
    join,
    win,
    mac: false,
    env: (key) => vars[key] ?? { PATH: api.dirname(node) }[key] ?? "",
    exists: async (p) => disk.has(p),
    read: async (p) => disk.get(p),
    script: async () => "// bundled script",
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
