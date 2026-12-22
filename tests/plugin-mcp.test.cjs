const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const path = require("node:path").posix;
const { loadTS } = require("./helpers/sqlite.cjs");

function fixture(client) {
  const home = "/fixture/PRIVATE";
  const base = path.join(home, client === "codex" ? ".codex" : ".claude");
  const primary =
    client === "codex"
      ? path.join(base, "config.toml")
      : path.join(home, ".claude.json");
  const disk = new Map();
  const links = new Map();
  const reads = [],
    resolved = [],
    logs = [],
    calls = [],
    plugins = [];
  const record = (...args) => logs.push(args);
  const files = {
    home,
    win: false,
    mac: false,
    env: () => "",
    join: path.join,
    exists: async (p) =>
      disk.has(p) || [...disk.keys()].some((k) => k.startsWith(p + "/")),
    executable: async () => false,
    realPath: async (p) => {
      resolved.push(p);
      return links.get(p) ?? p;
    },
    read: async (p) => {
      reads.push(p);
      return disk.get(p);
    },
    digest: async (s) => createHash("sha256").update(s).digest("hex"),
    write: record,
    script: record,
  };
  function plugin(name, mcp, state = "enabled") {
    const root = path.join(base, "plugins/cache/lab", name, "1.0");
    plugins.push({
      root,
      info: { name, marketplace: "lab", version: "1.0", state },
      mcp,
    });
    return (file, value) => {
      const location = path.join(root, file);
      disk.set(
        location,
        typeof value === "string" ? value : JSON.stringify(value),
      );
      return location;
    };
  }
  async function scanPlugins(_files, id, stopped, _issues, visit, settings) {
    calls.push({ id, settings });
    for (const plugin of plugins) {
      if (stopped()) break;
      await visit(plugin);
    }
  }
  const { scanServers } = loadTS("src/modules/agents/mcpServers.ts", {
    __imports: { "./plugins": { scanPlugins } },
    fetch: record,
    console: { warn: record, error: record, log: record },
    ztoolkit: { log: record },
  });
  const scan = async (cancelled = () => false, extra = []) => {
    const before = [...disk];
    const result = await scanServers(files, client, extra, cancelled);
    assert.deepEqual([...disk], before);
    assert.deepEqual(logs, []);
    assert.doesNotMatch(
      JSON.stringify(result),
      /PRIVATE|Bearer|mcp\.example|\.json|auth_header|apiKey|oauth/,
    );
    return result;
  };
  return { disk, primary, plugin, reads, links, resolved, calls, scan };
}

for (const client of ["codex", "claude-code"]) {
  test(
    client +
      " keeps user and plugin MCP instances distinct, and passes plugin state independently of server flags",
    async () => {
      const { disk, primary, plugin, reads, calls, scan } = fixture(client);
      disk.set(
        primary,
        client === "codex"
          ? '[mcp_servers.papers]\nurl="https://mcp.example/api"\n[plugins."library@lab"]\nenabled=false'
          : JSON.stringify({
              mcpServers: {
                papers: { type: "http", url: "https://mcp.example/api" },
              },
            }),
      );
      const put = plugin("library", undefined, "disabled");
      const fallback = put(".mcp.json", {
        mcpServers: {
          papers: {
            url: "https://mcp.example/api",
            headers: { Authorization: "Bearer PRIVATE" },
            oauth: { clientId: "PRIVATE" },
          },
          tokenized: { url: "https://mcp.example/api?apiKey=PRIVATE" },
          local: {
            command: "node",
            args: ["PRIVATE"],
            env: { auth_header: "PRIVATE" },
            enabled: false,
          },
        },
        projects: {
          PRIVATE: { mcpServers: { injected: { command: "node" } } },
        },
      });
      plugin(
        "inline",
        { papers: { url: "https://mcp.example/api", disabled: true } },
        "unknown",
      )(".mcp.json", { mcpServers: { ignored: { command: "node" } } });
      const first = await scan();
      assert.deepEqual(Array.from(first.issues), []);
      assert.deepEqual(
        Array.from(first.instances, (x) => x.name),
        ["papers", "papers", "tokenized", "local", "papers"],
      );
      const [user, library, tokenized, local, inline] = first.instances;
      assert.equal(user.scope, "user");
      assert.equal(user.plugin, undefined);
      assert.ok(user.identity);
      assert.equal(library.identity, user.identity);
      assert.equal(library.transport, "http");
      assert.equal(library.scope, "plugin");
      assert.equal(library.plugin.name, "library");
      assert.equal(library.plugin.state, "disabled");
      assert.equal(library.disabled, false);
      assert.equal(tokenized.identity, undefined);
      assert.equal(local.runtimeMissing, true);
      assert.equal(local.disabled, true);
      assert.equal(inline.disabled, true);
      assert.equal(inline.plugin.state, "unknown");
      assert.equal(inline.identity, user.identity);
      assert.equal(new Set(first.instances.map((i) => i.id)).size, 5);
      assert.deepEqual(reads, [primary, fallback]);
      assert.equal(calls[0].id, client);
      if (client === "codex")
        assert.equal(calls[0].settings.plugins["library@lab"].enabled, false);
      else assert.equal(calls[0].settings, undefined);
      assert.deepEqual(await scan(), first);
    },
  );
}

test("plugin references are bounded local JSON files, deduplicated and never recursively followed", async () => {
  const { plugin, primary, reads, scan } = fixture("codex");
  const put = plugin("library", [
    "./config/mcp.json",
    "config/mcp.json",
    "./extra.json",
  ]);
  const first = put("config/mcp.json", {
    mcpServers: { papers: { command: "npx", args: ["@org/tool"] } },
  });
  const second = put("extra.json", {
    mcpServers: { more: { type: "sse", url: "https://mcp.example/api" } },
  });
  const third = plugin("extra", "./redirect.json")("redirect.json", {
    mcpServers: "./PRIVATE.json",
  });
  plugin("none");
  const result = await scan();
  assert.deepEqual(
    Array.from(result.instances, (x) => x.name),
    ["papers", "more"],
  );
  assert.deepEqual(
    reads.filter((p) => !p.endsWith("/.mcp.json")),
    [primary, first, second, third],
  );
  assert.ok(result.issues.includes("invalid"));
});

test("absolute, dynamic, non-JSON, parent and linked references never reach a file read", async () => {
  const { plugin, links, primary, reads, resolved, scan } =
    fixture("claude-code");
  const refs = [
    "../PRIVATE.json",
    "/PRIVATE.json",
    "file:///PRIVATE.json",
    "https://host/PRIVATE.json",
    "C:\\PRIVATE.json",
    "./dir/../PRIVATE.json",
    "./${PRIVATE}.json",
    "./PRIVATE.js",
    "%2fPRIVATE.json",
    "./.hidden/PRIVATE.json",
  ];
  for (const [i, ref] of refs.entries()) plugin("unsafe-" + i, ref);
  const parent = plugin("linked", "./config/mcp.json")("config/mcp.json", {});
  links.set(path.dirname(parent), "/PRIVATE/elsewhere");
  const file = plugin("linked-leaf", undefined)(".mcp.json", {});
  links.set(file, "/PRIVATE/file");
  const broken = plugin("broken", "./data.json")("data.json", '{"PRIVATE":');
  plugin("valid", {
    good: { command: "local" },
    "Bearer PRIVATE": { command: "local" },
  });
  const result = await scan();
  assert.deepEqual(reads, [primary, broken]);
  assert.ok(!resolved.includes(parent));
  assert.ok(!resolved.some((p) => p.endsWith("PRIVATE.json")));
  assert.deepEqual(
    Array.from(result.instances, (x) => x.name),
    ["good"],
  );
  assert.deepEqual(new Set(result.issues), new Set(["path", "invalid"]));
});

test("a failed Codex primary parse stays isolated and plugin scans respect cancellation", async () => {
  const { primary, disk, plugin, scan, reads, calls } = fixture("codex");
  disk.set(primary, "[PRIVATE");
  const first = plugin("one", undefined)(".mcp.json", {
    mcpServers: { ok: { command: "local" } },
  });
  plugin("two", { another: { command: "local" } });
  const result = await scan(() => reads.includes(first));
  assert.deepEqual(reads, [primary, first]);
  assert.equal(result.instances.length, 0);
  assert.equal(calls[0].settings, null);
  assert.ok(result.issues.includes("invalid"));
  assert.equal((await scan()).instances.length, 2);
});

test("plugin and ordinary MCP declarations share one scan budget", async () => {
  const { primary, disk, plugin, scan, reads } = fixture("codex");
  disk.set(primary, '[mcp_servers.local]\ncommand="local"');
  plugin(
    "large",
    Object.fromEntries(
      Array.from({ length: 513 }, (_, i) => [
        "item-" + i,
        { command: "local" },
      ]),
    ),
  );
  plugin("skipped", undefined)(".mcp.json", {});
  const result = await scan();
  assert.equal(result.instances.length, 512);
  assert.equal(result.instances[0].scope, "user");
  assert.ok(result.issues.includes("limit"));
  assert.deepEqual(reads, [primary]);
});

test("one oversized manifest cannot suppress the next plugin", async () => {
  const { plugin, reads, scan } = fixture("codex");
  const refs = Array.from({ length: 9 }, (_, i) => "config/" + i + ".json");
  const put = plugin("many", refs);
  for (const ref of refs) put(ref, { mcpServers: {} });
  plugin("last", { intact: { command: "local" } });
  const result = await scan();
  assert.equal(reads.filter((x) => x.endsWith(".json")).length, 8);
  assert.ok(result.issues.includes("limit"));
  assert.deepEqual(
    Array.from(result.instances, (i) => i.name),
    ["intact"],
  );
});

for (const client of ["codex", "claude-code"]) {
  test(
    client +
      " scans an explicitly selected plugin file once and preserves its owner",
    async () => {
      const { primary, plugin, disk, scan, reads } = fixture(client);
      const codex = client === "codex";
      const extra = codex ? "/other/config.toml" : "/other/.mcp.json";
      disk.set(
        primary,
        codex
          ? '[mcp_servers.ordinary]\ncommand="local"'
          : '{"mcpServers":{"ordinary":{"command":"local"}}}',
      );
      disk.set(
        extra,
        codex
          ? '[mcp_servers.more]\ncommand="local"'
          : '{"mcpServers":{"more":{"command":"local"}}}',
      );
      const file = plugin(
        "library",
        undefined,
        "disabled",
      )(".mcp.json", {
        mcpServers: {
          papers: { type: "http", url: "https://mcp.example/api" },
        },
      });
      const result = await scan(undefined, [file, primary, extra, file, extra]);
      assert.deepEqual(Array.from(result.issues), []);
      assert.deepEqual(reads, [primary, file, extra]);
      assert.deepEqual(
        Array.from(result.instances, (i) => [i.name, i.scope]),
        [
          ["ordinary", "user"],
          ["papers", "plugin"],
          ["more", "extra"],
        ],
      );
      assert.equal(result.instances[1].plugin.state, "disabled");
    },
  );
}

test("inline aliases named mcpServers never swallow their siblings", async () => {
  const { plugin, scan } = fixture("codex");
  plugin("inline", {
    mcpServers: { command: "local" },
    papers: { url: "https://mcp.example/api" },
  });
  const result = await scan();
  assert.deepEqual(
    Array.from(result.instances, (i) => i.name),
    ["mcpServers", "papers"],
  );
  assert.deepEqual(Array.from(result.issues), []);
});
