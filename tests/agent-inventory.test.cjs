const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { loadTS } = require("./helpers/sqlite.cjs");

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agent-home-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const at = (...parts) => path.join(home, ...parts);
  const put = (name, value = "") => {
    fs.mkdirSync(path.dirname(at(name)), { recursive: true });
    fs.writeFileSync(at(name), value);
    return at(name);
  };
  const reads = [],
    probes = [],
    logs = [],
    env = { PATH: at("bin") };
  const files = {
    home,
    join: path.join,
    win: false,
    mac: false,
    env: (name) => env[name] ?? "",
    exists: async (p) => p.startsWith(home + "/") && fs.existsSync(p),
    executable: async (p) => {
      probes.push(p);
      return files.exists(p);
    },
    read: async (p) => {
      reads.push(p);
      return (await files.exists(p)) ? fs.readFileSync(p, "utf8") : undefined;
    },
    digest: async (text) => createHash("sha256").update(text).digest("hex"),
  };
  const load = (name) => {
    const file = "src/modules/agents/" + name + ".ts";
    assert.ok(fs.existsSync(file), "Missing agent inventory module " + name);
    const record = (...args) => logs.push(args);
    return loadTS(file, {
      console: { log: record, warn: record, error: record },
      fetch: record,
    });
  };
  return { home, at, put, files, env, reads, probes, logs, load };
}

test("all seven client capabilities are separate from detection and proxy receipt", async (t) => {
  const { load, files, reads } = fixture(t);
  const { agentClients, detectClient } = load("clients");
  const { MCP_CLIENTS } = loadTS("src/modules/db/mcp.ts");
  assert.deepEqual(
    Array.from(agentClients),
    Array.from(MCP_CLIENTS).filter((c) => c !== "proxy"),
  );
  for (const client of agentClients) {
    const state = await detectClient(files, client);
    assert.equal(state.client, client);
    assert.equal(state.detected, false);
    assert.deepEqual(
      { ...state.capabilities },
      {
        detection: true,
        mcpRead: true,
        mcpWrite: false,
        probe: false,
        skillRead: true,
        skillWrite: false,
        tracking: true,
      },
    );
    assert.equal(state.verified.length, 0);
  }
  assert.deepEqual(reads, []);
});

test("client detection shares the tracking roots, respects absolute overrides and tolerates remnants", async (t) => {
  const { load, files, reads, at, put, env } = fixture(t);
  const { clientPaths, detectClient } = load("clients");
  env.CODEX_HOME = at("custom codex");
  env.CLAUDE_CONFIG_DIR = at("custom claude");
  env.DSH_HOME = "ignored/relative";
  env.GROK_HOME = at("custom grok");
  put("custom codex/config.toml");
  put("custom claude/.claude.json");
  put(".gemini/config/mcp_config.json");
  put("bin/cursor");
  const paths = clientPaths(files);
  assert.equal(paths.roots.codex, env.CODEX_HOME);
  assert.equal(
    (await paths.locate("claude-code")).path,
    at("custom claude/settings.json"),
  );
  assert.equal(paths.roots["grok-build"], env.GROK_HOME);
  assert.equal(paths.serverFile("grok-build"), at("custom grok/config.toml"));
  assert.equal(
    (await paths.locate("grok-build")).path,
    at(".grok/hooks/zotracer.json"),
  );
  assert.equal(paths.roots["deepseek-harness"], at(".dsh"));
  for (const client of ["codex", "claude-code", "antigravity", "cursor"]) {
    const state = await detectClient(files, client);
    assert.equal(state.detected, true, client);
    assert.ok(!JSON.stringify(state).includes(files.home));
  }
  assert.equal((await detectClient(files, "gemini-cli")).detected, false);
  assert.deepEqual(reads, []);
});

test("separate Gemini and Antigravity skill markers do not imply both clients", async (t) => {
  const { files, load, put } = fixture(t);
  const { detectClient } = load("clients");
  put(".agents/skills/common/SKILL.md");
  assert.equal((await detectClient(files, "gemini-cli")).detected, false);
  put(".gemini/config/skills/reading/SKILL.md");
  assert.equal((await detectClient(files, "antigravity")).detected, true);
  assert.equal((await detectClient(files, "gemini-cli")).detected, false);
  put(".gemini/skills/literature/SKILL.md");
  assert.equal((await detectClient(files, "gemini-cli")).detected, true);
});

test("Codex and Claude keep aliases and scopes but no command, credentials, URL, header, or project path", async (t) => {
  const { files, load, put, env, at, reads, probes, logs } = fixture(t);
  const { scanServers, serverIdentity } = load("mcpServers");
  env.CODEX_HOME = at("codex profile");
  env.CLAUDE_CONFIG_DIR = at("claude profile");
  const codex = put(
    "codex profile/config.toml",
    `
# ignore aliases embedded in other settings
prompt = """
[mcp_servers.fake]
command = 'PRIVATE'
"""
[mcp_servers."my.custom"]
url = "https://Papers.example:443/mcp"
http_headers = { Authorization = "Bearer PRIVATE" }
[mcp_servers.my-other]
url = "https://papers.example/mcp"
enabled = false
[mcp_servers.npm]
command = "npx"
args = [
  "-y", "@org/tool@1.2.3",
]
[mcp_servers.npm.env]
API_KEY = "PRIVATE"
[mcp_servers.local]
command = "/PRIVATE/custom"
args = ["--password", "PRIVATE"]
[mcp_servers.with-token]
url = "https://PRIVATE:PRIVATE@example.com/mcp?token=PRIVATE"
`,
  );
  const claude = put(
    "claude profile/.claude.json",
    JSON.stringify({
      oauthAccount: { emailAddress: "PRIVATE@mail.example" },
      mcpServers: {
        papers: {
          type: "http",
          url: "https://papers.example/mcp",
          headers: { key: "PRIVATE" },
        },
        other: { type: "stdio", command: "npx", args: ["--yes", "@org/tool"] },
        local: {
          command: "node",
          args: ["/PRIVATE/custom"],
          env: { KEY: "PRIVATE" },
        },
      },
      projects: {
        "/PRIVATE/project-a": {
          mcpServers: {
            papers: { type: "sse", url: "https://papers.example/sse" },
          },
        },
        "/PRIVATE/project-b": {
          mcpServers: {
            papers: { type: "http", url: "https://papers.example/mcp" },
          },
          disabledMcpServers: ["papers"],
        },
      },
    }),
  );
  const custom = put(
    "extra/.mcp.json",
    '{"mcpServers":{"papers":{"command":"node"}}}',
  );
  put("bin/npx");
  const snapshot = () =>
    [codex, claude, custom].map((p) => [
      fs.readFileSync(p, "utf8"),
      fs.statSync(p).mtimeMs,
    ]);
  const before = snapshot();
  const c = await scanServers(files, "codex", [], () => false);
  const a = await scanServers(
    files,
    "claude-code",
    [custom, custom],
    () => false,
  );
  assert.deepEqual([Array.from(c.issues), Array.from(a.issues)], [[], []]);
  assert.deepEqual(
    Array.from(c.instances, (s) => s.name),
    ["my.custom", "my-other", "npm", "local", "with-token"],
  );
  assert.deepEqual(
    Array.from(a.instances, (s) => s.scope),
    ["user", "user", "user", "project", "project", "extra"],
  );
  const [one, two, npm, own, privateUrl] = c.instances;
  const [papers, other, local, projectA, projectB] = a.instances;
  const endpoint = await serverIdentity(files, "https://papers.example/mcp");
  assert.ok(endpoint);
  assert.equal(one.identity, endpoint);
  assert.equal(two.identity, endpoint);
  assert.equal(papers.identity, endpoint);
  assert.equal(projectA.transport, "sse");
  assert.notEqual(projectA.identity, endpoint);
  assert.equal(projectB.identity, endpoint);
  assert.equal(projectB.disabled, true);
  assert.equal(two.disabled, true);
  assert.ok(!npm.runtimeMissing);
  assert.equal(npm.transport, "stdio");
  assert.equal(npm.version, "1.2.3");
  assert.ok(npm.identity);
  assert.equal(npm.identity, await serverIdentity(files, "npm:@org/tool"));
  assert.equal(other.identity, npm.identity);
  assert.equal(local.runtimeMissing, true);
  assert.equal(local.identity, undefined);
  assert.equal(own.identity, undefined);
  assert.equal(privateUrl.identity, undefined);
  const all = [...c.instances, ...a.instances];
  assert.equal(new Set(all.map(({ id }) => id)).size, all.length);
  assert.doesNotMatch(
    JSON.stringify([c, a, logs, probes]),
    /PRIVATE|papers\.example|@org/,
  );
  assert.ok(!JSON.stringify([c, a]).includes(files.home));
  assert.deepEqual(reads, [codex, claude, custom]);
  assert.deepEqual(logs, []);
  const again = await scanServers(files, "codex", [], () => false);
  assert.deepEqual(again, c);
  assert.deepEqual(snapshot(), before);
});

test("other clients read only their native user-level declarations", async (t) => {
  const { files, load, put, logs } = fixture(t);
  const { scanServers } = load("mcpServers");
  put(
    ".cursor/mcp.json",
    `{
    // Local comment
    "mcpServers":{"cursor-mcp":{"command":"uvx","args":["paper-tool==0.2.0"]},},
  }`,
  );
  put(
    ".gemini/antigravity/mcp_config.json",
    '{"mcpServers":{"legacy":{"serverUrl":"https://host/mcp"}}}',
  );
  put(
    ".gemini/settings.json",
    JSON.stringify({
      mcp: { excluded: ["gemini-http"] },
      mcpServers: {
        "gemini-sse": { url: "http://host/sse" },
        "gemini-http": { httpUrl: "https://host/http" },
      },
    }),
  );
  put(
    ".grok/config.toml",
    '[mcp_servers.grok]\ncommand="uvx"\nargs=["paper_tool"]',
  );
  put(
    ".dsh/cordis.patch.yml",
    `
- insert:
    - name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: dsh-http
        transport: streamable-http
        url: https://host/http
        headers:
          Authorization: !!js process.env.PRIVATE
    - name: "@deepseek-ai/dsh-hooks-claude-code"
      config:
        configPath: "/PRIVATE"
`,
  );
  const scan = async (client) => {
    const { instances, issues } = await scanServers(
      files,
      client,
      [],
      () => false,
    );
    assert.equal(issues.length, 0, client);
    assert.doesNotMatch(JSON.stringify(instances), /PRIVATE|host/);
    return instances;
  };
  const [cursor] = await scan("cursor");
  assert.equal(cursor.version, "0.2.0");
  assert.ok(cursor.identity);
  assert.equal(cursor.identity, (await scan("grok-build"))[0].identity);
  assert.equal((await scan("antigravity"))[0].name, "legacy");
  put(
    ".gemini/config/mcp_config.json",
    '{"mcpServers":{"new":{"serverUrl":"https://host/mcp"}}}',
  );
  assert.deepEqual(
    Array.from(await scan("antigravity"), (s) => s.name),
    ["new"],
  );
  const [sse, http] = await scan("gemini-cli");
  assert.equal(sse.transport, "sse");
  assert.equal(http.transport, "http");
  assert.equal(http.disabled, true);
  const [dsh] = await scan("deepseek-harness");
  assert.equal(dsh.name, "dsh-http");
  assert.equal(dsh.identity, http.identity);
  assert.deepEqual(logs, []);
});

test("bad configs, unsupported transports and permissions are isolated, with bounded cancellation", async (t) => {
  const { files, put, load, reads, logs } = fixture(t);
  const { scanServers } = load("mcpServers");
  put(".codex/config.toml", "[broken\nPRIVATE");
  const valid = put(
    "private/config.toml",
    '[mcp_servers.mine]\ncommand = "local"',
  );
  put(
    ".claude.json",
    '{"mcpServers":{"broken":null,"sdk":{"type":"sdk"},"ok":{"command":"node"}}}',
  );
  const duplicate = put("bad/.mcp.json", '{"mcpServers":{"one":{},"one":{}}}');
  const more = put(
    "valid/.mcp.json",
    '{"mcpServers":{"two":{"command":"local"}}}',
  );
  const denied = put("denied/.mcp.json");
  const original = files.read;
  files.read = async (path) => {
    if (path === denied)
      throw Object.assign(new Error("PRIVATE"), { code: "EACCES" });
    return original(path);
  };
  const c = await scanServers(files, "codex", [valid], () => false);
  assert.deepEqual(Array.from(c.issues), ["invalid"]);
  assert.equal(c.instances[0].name, "mine");
  const a = await scanServers(
    files,
    "claude-code",
    [denied, duplicate, "../wrong.json", more],
    () => false,
  );
  assert.deepEqual(
    new Set(a.issues),
    new Set(["invalid", "permission", "unsupported", "path"]),
  );
  assert.deepEqual(
    Array.from(a.instances, (s) => s.name),
    ["ok", "two"],
  );
  assert.doesNotMatch(JSON.stringify([c, a, logs]), /PRIVATE/);
  assert.ok(!reads.includes("../wrong.json"));
  reads.length = 0;
  await scanServers(files, "claude-code", [more], () => reads.length > 0);
  assert.equal(reads.length, 1);
  assert.deepEqual(logs, []);
});

test("opaque or parameterized targets and wrapper commands never imply a shared project", async (t) => {
  const { load, files, put } = fixture(t);
  const { scanServers, serverIdentity } = load("mcpServers");
  for (const value of [
    "",
    "https://foo/x?key=PRIVATE",
    "https://user:PRIVATE@foo/mcp",
    "http://host/path#PRIVATE",
    "https://${DOMAIN}/mcp",
    "/PRIVATE",
    "npx hello",
    "npm:../local",
    "pypi:-f",
    "file://root",
  ]) {
    assert.equal(await serverIdentity(files, value), undefined, value);
  }
  put(
    ".claude.json",
    JSON.stringify({
      mcpServers: {
        wrapper: {
          command: "npx",
          args: ["mcp-remote", "https://example.com/PRIVATE"],
        },
        script: { command: "node", args: ["/path/script.js"] },
        dynamic: { command: "uvx", args: ["${PACKAGE}"] },
      },
    }),
  );
  const { instances } = await scanServers(
    files,
    "claude-code",
    [],
    () => false,
  );
  assert.equal(instances.length, 3);
  assert.ok(instances.every((s) => !s.identity));
});

test("an unusable override in another client's path cannot block the selected client", async (t) => {
  const { files, env, load, put, at } = fixture(t);
  const { detectClient } = load("clients");
  const { scanServers } = load("mcpServers");
  env.CODEX_HOME = at("denied");
  files.join = (...parts) => {
    if (parts[0] === env.CODEX_HOME) throw new Error("PRIVATE");
    return path.join(...parts);
  };
  put(".claude.json", '{"mcpServers":{"mine":{"command":"node"}}}');
  assert.equal((await detectClient(files, "claude-code")).detected, true);
  const scan = await scanServers(files, "claude-code");
  assert.equal(scan.instances[0].name, "mine");
  assert.equal(scan.issues.length, 0);
});

test("malformed entries never cause later projects to vanish or become false matches", async (t) => {
  const { files, load, put } = fixture(t);
  const { scanServers } = load("mcpServers");
  put(
    ".claude.json",
    JSON.stringify({
      mcpServers: {
        web: { url: "https://example.org" },
        missing: { type: "http", url: "not-an-endpoint" },
        broken: { type: ["http"], url: "https://example.org" },
        invalidArgs: { command: "node", args: "PRIVATE" },
        "Bearer PRIVATE": { command: "node" },
      },
      projects: {
        "/home/bad": { mcpServers: [] },
        "/home/good": { mcpServers: { one: { command: "node" } } },
      },
    }),
  );
  const scan = await scanServers(files, "claude-code");
  assert.deepEqual(
    Array.from(scan.instances, (s) => s.name),
    ["one"],
  );
  assert.ok(scan.issues.includes("invalid"));
  assert.doesNotMatch(JSON.stringify(scan), /PRIVATE/);
});

test("Cordis skips dynamic aliases without leaking expressions and keeps distinct stable IDs", async (t) => {
  const { files, load, put } = fixture(t);
  const { scanServers } = load("mcpServers");
  const patch = (prefix) =>
    put(
      ".dsh/cordis.patch.yml",
      `- insert:
${prefix}
    - name: "@deepseek-ai/dsh-mcp-client"
      config: {serverName: !!js process.env.PRIVATE, transport: stdio, command: node}
    - name: "@deepseek-ai/dsh-mcp-client"
      config: {serverName: shared, transport: stdio, command: node}
    - name: "@deepseek-ai/dsh-mcp-client"
      config: {serverName: shared, transport: stdio, command: node}
`,
    );
  patch("");
  const a = await scanServers(files, "deepseek-harness");
  assert.doesNotMatch(JSON.stringify(a), /PRIVATE/);
  assert.equal(a.instances.length, 2);
  assert.notEqual(a.instances[0].id, a.instances[1].id);
  patch(`    - name: "@deepseek-ai/dsh-mcp-client"
      config: {serverName: extra, transport: stdio, command: node}`);
  const b = await scanServers(files, "deepseek-harness");
  assert.deepEqual(b.instances.slice(1), a.instances);
});

test("plugin cache metadata and explicitly declared MCP files are read exactly once", async (t) => {
  const { files, load, put, reads, logs } = fixture(t);
  const { scanServers } = load("mcpServers");
  files.children = async (p) =>
    fs.readdirSync(p).map((name) => path.join(p, name));
  files.realPath = async (p) =>
    fs.lstatSync(p).isSymbolicLink() ? fs.realpathSync(p) : p;
  for (const client of ["codex", "claude-code"]) {
    const codex = client === "codex";
    const root = codex ? ".codex" : ".claude";
    const primary = codex
      ? put(".codex/config.toml", '[plugins."library@lab"]\nenabled=false')
      : put(
          ".claude.json",
          '{"projects":{"/PRIVATE":{"mcpServers":{"project":{"command":"local"}}}}}',
        );
    const expected = [primary];
    if (!codex)
      expected.push(
        put(".claude/settings.json", '{"enabledPlugins":{"library@lab":true}}'),
      );
    const folder = root + "/plugins/cache/lab/library/1.0";
    const meta = codex ? ".codex-plugin" : ".claude-plugin";
    expected.push(
      put(
        folder + "/" + meta + "/plugin.json",
        JSON.stringify({ mcpServers: "./tools/mcp.json" }),
      ),
    );
    expected.push(
      put(
        folder + "/tools/mcp.json",
        JSON.stringify({
          mcpServers: {
            papers: {
              url: "https://mcp.example/PRIVATE",
              headers: { Authorization: "Bearer PRIVATE" },
            },
          },
        }),
      ),
    );
    put(folder + "/.mcp.json", "PRIVATE");
    const before = expected.map((p) => fs.statSync(p).mtimeMs);
    reads.length = 0;
    const result = await scanServers(files, client);
    assert.deepEqual(Array.from(result.issues), []);
    assert.deepEqual(reads, expected);
    assert.deepEqual(
      expected.map((p) => fs.statSync(p).mtimeMs),
      before,
    );
    assert.deepEqual(
      Array.from(result.instances, (i) => i.scope),
      codex ? ["plugin"] : ["project", "plugin"],
    );
    const item = result.instances.at(-1);
    assert.equal(item.name, "papers");
    assert.deepEqual(
      { ...item.plugin },
      {
        name: "library",
        marketplace: "lab",
        version: "1.0",
        state: codex ? "disabled" : "enabled",
      },
    );
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|mcp\.example|Bearer/);
    assert.deepEqual(logs, []);
  }
});
