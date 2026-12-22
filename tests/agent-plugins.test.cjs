const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path").posix;
const { loadTS } = require("./helpers/sqlite.cjs");

function fixture() {
  const { scanPlugins } = loadTS("src/modules/agents/plugins.ts");
  const disk = new Map(),
    links = new Map(),
    reads = [],
    visits = [];
  const files = {
    home: "/fixture",
    win: false,
    mac: false,
    env: (key) => ({ CODEX_HOME: "/a", CLAUDE_CONFIG_DIR: "/b" })[key] ?? "",
    join: path.join,
    realPath: async (p) => links.get(p) ?? p,
    exists: async (p) =>
      disk.has(p) || [...disk.keys()].some((f) => f.startsWith(p + "/")),
    children: async (p) => {
      visits.push(p);
      return [
        ...new Set(
          [...disk.keys()]
            .filter((f) => f.startsWith(p + "/"))
            .map((f) => p + "/" + f.slice(p.length + 1).split("/")[0]),
        ),
      ];
    },
    read: async (p) => {
      reads.push(p);
      const s = disk.get(p);
      if (s instanceof Error) throw s;
      return s;
    },
  };
  const put = (dir, src = "{}") => disk.set(dir, src);
  async function run(client, settings, stopped = () => false) {
    const issues = new Set(),
      found = [];
    await scanPlugins(
      files,
      client,
      stopped,
      issues,
      async (x) => {
        found.push(x);
      },
      settings,
    );
    return { found, issues: [...issues] };
  }
  return { files, reads, put, run, visits, links };
}
test("plugin discovery respects client-specific activation and marketplace identity", async () => {
  for (const [client, dir] of [
    ["codex", "/a"],
    ["claude-code", "/b"],
  ]) {
    const { put, run, reads } = fixture();
    const codex = client === "codex";
    const file = codex ? "/a/config.toml" : "/b/settings.json";
    put(
      file,
      codex
        ? '[plugins."reader@first"]\nenabled=true\n[plugins."reader@second"]\nenabled=false'
        : '{"enabledPlugins":{"reader@first":true,"reader@second":false,"reader@third":"true"}}',
    );
    for (const store of ["first", "second", "third"])
      for (const v of ["1.2", "1.10"]) {
        put(
          dir +
            "/plugins/cache/" +
            store +
            "/reader/" +
            v +
            "/." +
            (codex ? "codex" : "claude") +
            "-plugin/plugin.json",
          JSON.stringify({
            name: "spoofed",
            mcpServers: "./.mcp.json",
            secret: "PRIVATE",
          }),
        );
      }
    const { found, issues } = await run(client);
    assert.deepEqual(issues, []);
    assert.equal(reads.filter((f) => f === file).length, 1);
    assert.equal(found.length, 3);
    for (const [i, state] of ["enabled", "disabled", "unknown"].entries()) {
      const plugin = found[i];
      assert.equal(plugin.info.state, state);
      assert.equal(plugin.info.name, "reader");
      assert.equal(plugin.info.marketplace, ["first", "second", "third"][i]);
      assert.equal(plugin.info.version, "1.10");
      assert.equal(plugin.mcp, "./.mcp.json");
    }
    assert.doesNotMatch(JSON.stringify(found), /PRIVATE|spoofed/);
  }
});
test("activation failures do not hide files, skill passes avoid MCP manifests and cached TOML is reused", async () => {
  const { put, run, reads } = fixture();
  put("/a/config.toml", "[bad PRIVATE");
  put(
    "/a/plugins/cache/store/review/1/.codex-plugin/plugin.json",
    '{"mcpServers":"extra.json"}',
  );
  const res = await run("codex", false);
  assert.deepEqual(reads, ["/a/config.toml"]);
  assert.deepEqual(res.issues, ["invalid"]);
  assert.equal(res.found[0].info.state, "unknown");
  reads.length = 0;
  const next = await run("codex", {
    plugins: { "review@store": { enabled: true } },
  });
  assert.equal(next.found[0].info.state, "enabled");
  assert.equal(reads.length, 1);
  assert.ok(reads[0].endsWith("plugin.json"));
  assert.deepEqual((await run("cursor")).found, []);
});
test("link redirects, bad manifests and invalid package names never escape plugin roots", async () => {
  const { put, run, reads, links, visits } = fixture();
  const cache = "/a/plugins/cache/store/";
  for (const [name, sub] of [
    ["first", ""],
    ["second", "/1"],
    ["third", "/1/.codex-plugin"],
    ["fourth", "/1/.codex-plugin/plugin.json"],
  ]) {
    put(
      cache + name + "/1/.codex-plugin/plugin.json",
      '{"mcpServers":"PRIVATE"}',
    );
    links.set(cache + name + sub, "/unrelated");
  }
  put(cache + "bad/1/.codex-plugin/plugin.json", '{"PRIVATE":');
  put(cache + "sk-123456789abcdef/1/skills/item/SKILL.md");
  put(cache + "good/1/skills/item/SKILL.md");
  const result = await run("codex");
  assert.deepEqual(
    result.found.map((x) => x.info.name),
    ["good"],
  );
  assert.ok(
    result.issues.includes("invalid") && result.issues.includes("path"),
  );
  assert.doesNotMatch(
    JSON.stringify([result, reads, visits]),
    /PRIVATE|unrelated|sk-123456789abcdef/,
  );
  const count = visits.length;
  await run("codex", undefined, () => true);
  assert.equal(visits.length, count);
});

test("a numeric filename cannot hide a cached version directory", async () => {
  const { files, put, run, reads } = fixture();
  const pkg = "/a/plugins/cache/store/review/";
  put(pkg + "1.0/.codex-plugin/plugin.json");
  put(pkg + "9.0.json", "PRIVATE");
  files.isDirectory = async (path) => !path.endsWith(".json");
  const { found, issues } = await run("codex");
  assert.deepEqual(issues, []);
  assert.equal(found.length, 1);
  assert.equal(found[0].info.version, "1.0");
  assert.deepEqual(reads, [pkg + "1.0/.codex-plugin/plugin.json"]);
});
