const { TextEncoder, TextDecoder } = require("node:util");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const fs = require("node:fs");
const source = "src/modules/agents/";
function moduleUnderTest(name, globals) {
  const path = source + name + ".ts";
  assert.ok(fs.existsSync(path), "Expected inventory module " + name);
  return loadTS(path, globals);
}

test("only credential-free labels, public project references and relative resource paths reach the inventory", () => {
  const { safeText, projectSource, resourcePath, scanIssue } =
    moduleUnderTest("types");
  assert.equal(safeText(" Literature\n Review  "), "Literature Review");
  for (const value of [
    "api_key = SECRET",
    "Bearer SECRET",
    "password: SECRET",
    "https://example.org?token=SECRET",
    "https://u:SECRET@example.org/a",
    "/Users/SECRET/Documents",
    "sk-SECRETNOTAREALKEY",
  ])
    assert.equal(safeText(value), "", value);
  assert.equal(
    projectSource("https://GitHub.com/Team/Writing.git/"),
    "https://github.com/team/writing",
  );
  for (const value of [
    "https://key:x@github.com/a/b",
    "file:///home/x",
    "https://host/a?x=y",
    "https://github.com/foo/../bar",
  ])
    assert.equal(projectSource(value), "");
  assert.equal(resourcePath("./skills/writing/"), "skills/writing");
  for (const value of [
    "/secret",
    "../secret",
    "dir/../secret",
    "C:\\secret",
    "dir/%2e%2e/data",
  ])
    assert.equal(resourcePath(value), "");
  assert.equal(
    scanIssue(Object.assign(new Error("SECRET"), { code: "EACCES" })),
    "permission",
  );
  assert.equal(scanIssue(new Error("SECRET")), "path");
});

const path = require("node:path");
const { createHash, webcrypto } = require("node:crypto");
const digest = async (s) => createHash("sha256").update(s).digest("hex");
function fixture() {
  const disk = new Map();
  const effects = [],
    reads = [],
    calls = [];
  const forbidden = (...args) => effects.push(args);
  const files = {
    home: "/privateUser",
    win: false,
    mac: true,
    join: path.posix.join,
    env: () => "",
    exists: async (file) =>
      disk.has(file) || [...disk.keys()].some((x) => x.startsWith(file + "/")),
    realPath: async (file) =>
      file.replace("/.claude/skills/ref", "/.codex/skills/ref"),
    children: async (dir) => {
      reads.push(dir);
      return [
        ...new Set(
          [...disk.keys()]
            .filter((file) => file.startsWith(dir + "/"))
            .map(
              (file) => dir + "/" + file.slice(dir.length + 1).split("/")[0],
            ),
        ),
      ];
    },
    read: async (file) => {
      reads.push(file);
      const data = disk.get(file);
      if (data instanceof Error) throw data;
      return data;
    },
    write: forbidden,
    script: forbidden,
    getMcpToken: forbidden,
    digest,
  };
  const stored = new Map();
  const prefs = { get: (k) => stored.get(k), set: (k, v) => stored.set(k, v) };
  const catalog = {
    entries: () => [],
    async snapshot(...args) {
      calls.push(args);
      const entries = this.entries().map((entry) => ({
        status: "active",
        source: "",
        description: "",
        maintainer: "",
        homepage: "",
        agents: entry.clients ?? [],
        tasks: [],
        recommendation: entry.reason ?? "",
        permissions: [],
        dependencies: [],
        verification: "",
        verifiedAt: "",
        ...entry,
      }));
      return {
        origin: "bundled",
        revision: "fixture",
        checkedAt: null,
        entries,
      };
    },
    onChange: () => () => {},
  };
  const load = () => {
    const { ToolInventory } = moduleUnderTest("inventory", {
      URL,
      fetch: forbidden,
      console: { log: forbidden, error: forbidden, warn: forbidden },
      ztoolkit: { log: forbidden },
    });
    return new ToolInventory(files, catalog, prefs);
  };
  const write = (name, data) => disk.set(files.join(files.home, name), data);
  const skill = (folder, name, project = "", desc = "General") =>
    write(
      folder + "/SKILL.md",
      [
        "---",
        "name: " + name,
        "description: " + desc,
        ...(project
          ? [
              "metadata:",
              "  source: https://github.com/" + project,
              "  path: skills/check",
            ]
          : []),
        "---",
        "PRIVATE BODY",
      ].join("\n"),
    );
  return {
    load,
    write,
    skill,
    stored,
    effects,
    reads,
    disk,
    catalog,
    calls,
    files,
  };
}

test("two scans retain aliases, isolate unreadable clients and pass no local information to the catalog", async () => {
  const { load, write, disk, stored, effects, calls, catalog } = fixture();
  write(
    ".codex/config.toml",
    '[mcp_servers.a]\nurl="https://example.com/a"\n[mcp_servers.a.http_headers]\nAuthorization="Bearer PRIVATE"\n[mcp_servers.b]\nurl="https://example.com/a"',
  );
  write(
    ".claude.json",
    JSON.stringify({
      mcpServers: {
        local: { command: "private-program", args: ["PRIVATE"] },
        second: { type: "http", url: "https://example.com/a" },
      },
    }),
  );
  write(
    ".cursor/mcp.json",
    Object.assign(new Error("PRIVATE"), { code: "EACCES" }),
  );
  const original = new Map(disk);
  const service = load();
  const first = await service.scan("connectors");
  const match = first.local.find((r) => r.instances.length === 3);
  assert.ok(match);
  assert.deepEqual(Array.from(match.instances, (x) => x.name).sort(), [
    "a",
    "b",
    "second",
  ]);
  assert.equal(new Set(match.instances.map((x) => x.instanceId)).size, 3);
  assert.equal(first.local.length, 2);
  assert.ok(
    first.clients
      .find((c) => c.client === "cursor")
      .issues.includes("permission"),
  );
  assert.equal(first.catalog.length, 0);
  assert.equal(first.clients.length, 7);
  assert.deepEqual(calls, [["connectors"]]);
  catalog.entries = () => [
    {
      id: "paper",
      name: "Index",
      target: "https://example.com/a",
      reason: "Published method",
      clients: ["codex"],
    },
  ];
  const second = await service.scan("connectors");
  assert.equal(second.catalog[0].instances.length, 3);
  assert.equal(second.catalog[0].communityId, "paper");
  assert.equal(
    second.local.find((r) => r.communityId === "paper").id,
    match.id,
  );
  assert.notEqual(second.catalog[0].id, match.id);
  assert.doesNotMatch(
    JSON.stringify([first, second]),
    /PRIVATE|privateUser|private-program|Authorization|http_headers/,
  );
  assert.deepEqual(effects, []);
  assert.deepEqual(stored, new Map());
  assert.deepEqual(disk, original);
});

test("skill scope survives inventory rebuilds, uses provenance before keywords, and restores previously hidden items", async () => {
  const { load, skill, catalog, stored } = fixture();
  skill(".codex/skills/ref", "Zotero");
  skill(".claude/skills/ref", "Zotero");
  skill(".codex/skills/a", "check", "Team/One");
  skill(".claude/skills/a", "check", "Team/Two");
  skill(".codex/skills/b", "check");
  skill(".claude/skills/b", "check");
  skill(".claude/skills/c", "Research");
  const service = load();
  catalog.entries = () => [
    {
      id: "c",
      name: "check",
      source: "https://github.com/team/one.git",
      resourcePath: "skills/check",
      reason: "A review tool",
    },
  ];
  const first = await service.scan("skills");
  assert.equal(first.local.length, 6);
  assert.equal(first.catalog[0].instances.length, 1);
  const shared = first.local.find((r) => r.shared);
  assert.equal(shared.instances.length, 2);
  const match = first.local.find((r) => r.communityId);
  assert.equal(match.classification, "academic");
  assert.equal(
    first.local.filter((r) => r.classification === "other").length,
    3,
  );
  const pending = first.local.find((r) => r.classification === "pending");
  assert.ok(pending);
  service.setChoice(pending.id, "include");
  service.setChoice(match.id, "exclude");
  assert.doesNotMatch(
    JSON.stringify([...stored]),
    /team|privateUser|PRIVATE|check/i,
  );
  const rebuilt = load();
  const next = await rebuilt.scan("skills");
  assert.equal(
    next.local.find((r) => r.id === match.id).classification,
    "excluded",
  );
  assert.equal(
    next.local.find((r) => r.id === pending.id).classification,
    "included",
  );
  rebuilt.setChoice(match.id, "auto");
  assert.equal(
    (await rebuilt.scan("skills")).local.find((r) => r.id === match.id)
      .classification,
    "academic",
  );
});

test("scope is opt-in for extra locations, suppresses probes for excluded clients and rejects unsafe paths", async () => {
  const { load, reads, skill, files, stored } = fixture();
  const service = load();
  skill(".claude/skills/ref", "Zotero");
  skill("manual/extra", "Zotero");
  const scope = service.scope("skills");
  assert.equal(scope.length, 7);
  assert.equal(stored.size, 0);
  const configured = scope.map((x) => ({
    ...x,
    enabled: x.client === "codex",
    extra: x.client === "codex" ? [files.home + "/manual"] : [],
  }));
  for (const invalid of [
    "relative",
    files.home,
    "/",
    files.home + "/manual/..",
    "//server/dir",
    "file:///tmp/test",
  ])
    assert.throws(() =>
      service.saveScope("skills", [
        { ...configured[0], extra: [invalid] },
        ...configured.slice(1),
      ]),
    );
  assert.equal(stored.size, 0);
  service.saveScope("skills", configured);
  const next = await load().scan("skills");
  assert.equal(next.local.length, 1);
  assert.equal(next.local[0].instances[0].scope, "extra");
  assert.ok(next.clients.find((x) => x.client === "claude-code").skipped);
  assert.ok(!reads.some((file) => file.includes(".claude")));
  assert.equal(load().scope("connectors")[0].extra.length, 0);
});

test("offline and cancelled catalog reads leave the last good catalog and local results intact", async () => {
  const { load, catalog, skill, reads, effects } = fixture();
  const service = load();
  skill(".codex/skills/ref", "Zotero");
  catalog.entries = () => [
    { id: "r", name: "Reference", clients: ["codex"], reason: "Literature" },
  ];
  const good = await service.scan("skills");
  assert.equal(good.catalog.length, 1);
  catalog.entries = () => {
    throw new Error("PRIVATE");
  };
  const bad = await service.scan("skills");
  assert.equal(bad.offline, true);
  assert.deepEqual(bad.local, good.local);
  assert.deepEqual(bad.catalog, good.catalog);
  const count = reads.length;
  assert.equal(await service.scan("skills", () => true), undefined);
  assert.equal(reads.length, count);
  assert.doesNotMatch(JSON.stringify(bad), /PRIVATE/);
  assert.deepEqual(effects, []);
});

test("Zotero adapter exposes read methods only and bounds skill reads to metadata size", async () => {
  const requests = [];
  const io = {
    exists: async (p) => p !== "/missing",
    stat: async (p) => ({ type: p === "/dir" ? "directory" : "regular" }),
    getChildren: async (p) => [p + "/SKILL.md"],
    read: async (p, options) => {
      requests.push([p, options.maxBytes]);
      return new TextEncoder().encode(
        p.includes("bom") ? "\uFEFFtitle" : "title",
      );
    },
  };
  const Zotero = {
    getMainWindow: () => ({
      IOUtils: io,
      TextEncoder,
      TextDecoder,
      crypto: webcrypto,
    }),
    File: {
      pathToFile: (path) => ({
        path,
        isSymlink: () => false,
        normalize() {
          this.path = this.path.replace("alias", "target");
        },
      }),
    },
  };
  const { inventoryFiles } = moduleUnderTest("files", { Zotero });
  const files = inventoryFiles({
    join: path.join,
    exists: io.exists,
    write() {},
    script() {},
  });
  assert.equal(files.write, undefined);
  assert.equal(files.script, undefined);
  assert.equal(await files.realPath("/alias"), "/target");
  assert.equal(await files.realPath("/missing"), "/missing");
  assert.equal(await files.isDirectory("/dir"), true);
  assert.equal(await files.isDirectory("/file"), false);
  assert.deepEqual(await files.children("/dir"), ["/dir/SKILL.md"]);
  assert.equal((await files.children("/missing")).length, 0);
  assert.equal((await files.children("/file")).length, 0);
  assert.equal(await files.read("/dir/SKILL.md"), "title");
  assert.equal(requests[0][1], 16385);
  assert.equal(await files.read("/bom/SKILL.md"), "\uFEFFtitle");
  assert.equal(await files.digest("private"), await digest("private"));
});

test("source and resource path stay distinct and conflicting catalog identities remain unresolved", async () => {
  const { load, write, catalog } = fixture();
  for (const [name, source, location] of [
    ["A", "lab/docs", "sub/title"],
    ["B", "lab/docs/sub", "title"],
  ]) {
    write(
      ".codex/skills/" + name + "/SKILL.md",
      [
        "---",
        "name: writing",
        "source: https://git.example/" + source,
        "path: " + location,
        "---",
      ].join("\n"),
    );
  }
  catalog.entries = () =>
    ["one", "two"].map((id) => ({
      id,
      name: "writing",
      source: "https://git.example/lab/docs",
      resourcePath: "sub/title",
    }));
  const result = await load().scan("skills");
  assert.equal(result.local.length, 2);
  assert.ok(result.local.every((row) => !row.communityId));
  assert.ok(result.catalog.every((row) => row.instances.length === 0));
});

test("refreshing Discover does not rescan local files or pass private data to the provider", async () => {
  const { load, write, catalog, calls, reads } = fixture();
  write(
    ".codex/config.toml",
    '[mcp_servers.mine]\nurl="https://example.com/a"',
  );
  const service = load();
  const first = await service.scan("connectors");
  const count = reads.length;
  catalog.refresh = async (...args) => {
    calls.push(args);
    catalog.entries = () => [
      {
        id: "official",
        name: "Index",
        target: "https://example.com/a",
        raw: "PRIVATE",
      },
    ];
  };
  const second = await service.view("connectors", true);
  assert.deepEqual(calls, [["connectors"], ["manual"], ["connectors"]]);
  assert.equal(reads.length, count);
  assert.equal(second.scannedAt, first.scannedAt);
  assert.equal(second.catalog[0].instances[0].name, "mine");
  assert.doesNotMatch(JSON.stringify(second), /PRIVATE/);
});

test("skill labels exclude command-line credentials, embedded URLs and paths, and opaque keys", async () => {
  const { safeText, projectSource } = moduleUnderTest("types");
  const { skill, load, effects } = fixture();
  const descriptions = [
    "Search papers with --api-key FAKE_PRIVATE",
    "Use --token FAKE_PRIVATE with Zotero",
    "Review --password FAKE_PRIVATE",
    "Load --access-token FAKE_PRIVATE",
    "Open [the article](https://example.com/PRIVATE)",
    "Scan (/Users/PRIVATE/foo)",
    "Read C:\\Users\\PRIVATE\\Documents",
    "Search abcdef0123456789abcdef0123456789abcdef0123456789",
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij1234567890_abc",
    "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz",
  ];
  for (const [index, description] of descriptions.entries()) {
    skill(
      ".codex/skills/item" + index,
      "Zotero",
      "",
      JSON.stringify(description),
    );
  }
  const result = await load().scan("skills");
  assert.equal(result.local.length, descriptions.length);
  for (const row of result.local) {
    assert.ok(!row.description);
    assert.ok(!row.instances[0].description);
  }
  assert.doesNotMatch(JSON.stringify([result, effects]), /PRIVATE/);
  assert.equal(
    projectSource("https://sk-privateexample.example.com/owner/repo"),
    "",
  );
  for (const value of descriptions) assert.equal(safeText(value), "", value);
});

test("ordinary long skill slugs and slash-separated descriptions survive catalog and local parsing", async () => {
  const { skill, load, catalog } = fixture();
  const slug = "zotero-reference-manuscript-verification-skill";
  const label = "Bibliography / citation review";
  skill(".codex/skills/check", slug, "Team/" + slug, label);
  catalog.entries = () => [
    { id: "other", name: "Review" },
    {
      id: slug,
      name: slug,
      source: "https://github.com/team/" + slug,
      resourcePath: "skills/check",
    },
  ];
  const result = await load().scan("skills");
  assert.equal(result.offline, false);
  assert.equal(result.catalog.length, 2);
  assert.equal(result.local[0].name, slug);
  assert.equal(result.local[0].description, label);
  assert.equal(result.local[0].communityId, slug);
});

test("academic evidence from any instance outranks ambiguity unless the user overrides it", async () => {
  const { skill, load } = fixture();
  skill(".codex/skills/a", "ref", "Team/One", "General");
  skill(".claude/skills/a", "ref", "Team/One", "Review literature with Zotero");
  skill(".gemini/skills/a", "ref", "Team/One", "Research");
  skill(".codex/skills/b", "ref", "Team/Two", "General");
  skill(".claude/skills/b", "ref", "Team/Two", "Research");
  const service = load();
  const first = await service.scan("skills");
  assert.equal(first.local.length, 2);
  const a = first.local.find((row) => row.instances.length === 3);
  const b = first.local.find((row) => row.instances.length === 2);
  assert.equal(a.classification, "academic");
  assert.equal(b.classification, "pending");
  service.setChoice(a.id, "exclude");
  assert.equal(
    (await service.view("skills")).local.find((row) => row.id === a.id)
      .classification,
    "excluded",
  );
});

test("a separately copied skill in a shared project retains distinct physical status", async () => {
  const { skill, load } = fixture();
  for (const dir of [".codex", ".claude", ".cursor"])
    skill(dir + "/skills/ref", "Zotero", "Team/ref");
  const { local } = await load().scan("skills");
  assert.equal(local.length, 1);
  assert.equal(local[0].shared, true);
  const copies = local[0].instances;
  assert.equal(copies.find((item) => item.client === "cursor").shared, false);
  assert.equal(copies.find((item) => item.client === "codex").shared, true);
  assert.ok(copies.every((item) => !("physicalId" in item)));
});

test("a cancelled replacement scan cannot publish a stale scope or supersede a later scan", async () => {
  const { load, skill, catalog } = fixture();
  skill(".codex/skills/one", "Zotero");
  const service = load();
  const first = await service.scan("skills");
  assert.equal(first.local.length, 1);
  let stopped = false;
  skill(".codex/skills/two", "Zotero bibliography");
  catalog.entries = () => {
    stopped = true;
    return [];
  };
  assert.equal(await service.scan("skills", () => stopped), undefined);
  assert.equal((await service.view("skills")).local.length, 1);
});

test("invalid stored scope does not silently expand the scan to every client", async () => {
  const { load, reads, stored } = fixture();
  stored.set("extensions.zotero.zotracer.tools.scope", "{INVALID");
  const service = load();
  await assert.rejects(service.scan("skills"), /scope/i);
  assert.deepEqual(reads, []);
  assert.ok(service.scope("skills").every((row) => !row.enabled));
});

test("root skills survive withdrawal and stale snapshots without becoming recommendations", async () => {
  const { load, catalog, reads, write } = fixture();
  const source = "https://github.com/team/papers";
  write(
    ".codex/skills/one/SKILL.md",
    "---\nname: index\nsource: " + source + "\nresourcePath: .\n---",
  );
  const key = { id: "public-1", source, resourcePath: "." };
  catalog.entries = () => [
    {
      ...key,
      name: "index",
      status: "degraded",
      affected: ["Claude Code"],
      statusReason: "Requires a new version",
      tasks: [{ id: "bib", label: "Bibliography" }],
    },
  ];
  const service = load();
  const first = await service.open("skills");
  const row = first.local[0];
  assert.equal(row.communityId, key.id);
  assert.equal(row.status, "degraded");
  assert.equal(
    first.catalog[0].instances[0].instanceId,
    row.instances[0].instanceId,
  );
  assert.ok(row.instances[0].instanceId);
  assert.equal(row.classification, "academic");
  const count = reads.length;
  for (const status of ["deprecated", "withdrawn"]) {
    catalog.snapshot = async () => ({
      origin: "cache",
      revision: "new",
      checkedAt: null,
      issue: "offline",
      entries: [{ ...key, status, statusReason: "No longer maintained" }],
    });
    const next = await service.open("skills");
    assert.equal(next.local[0].id, row.id);
    assert.equal(next.local[0].status, status);
    assert.equal(next.local[0].statusReason, "No longer maintained");
    assert.equal(next.catalog.length, 0);
    assert.equal(next.offline, true);
    assert.equal(reads.length, count);
  }
  catalog.snapshot = async () => ({ origin: "none", issue: "unavailable" });
  const missing = await service.view("skills");
  assert.equal(missing.unavailable, true);
  assert.equal(missing.catalog.length, 0);
  assert.equal(missing.local.length, 1);
  catalog.snapshot = async () => ({
    origin: "bundled",
    revision: "empty",
    entries: [],
    checkedAt: null,
  });
  const empty = await service.view("skills");
  assert.equal(empty.unavailable, false);
  assert.equal(empty.offline, false);
  assert.equal(empty.catalog.length, 0);
});

test("only Discover can check the catalog, and a scope change invalidates cached scans", async () => {
  const { load, reads, catalog, skill } = fixture();
  const events = [];
  catalog.refresh = async (...args) => events.push(args);
  catalog.onChange = (listener) => {
    events.push("listen");
    listener();
    return () => events.push("off");
  };
  skill(".codex/skills/one", "Zotero");
  const service = load();
  await service.open("skills");
  await service.open("connectors");
  const count = reads.length;
  await service.open("skills");
  assert.equal(reads.length, count);
  assert.deepEqual(events, []);
  const off = service.onChange(() => events.push("change"));
  await service.checkCatalog();
  off();
  assert.deepEqual(events, ["listen", "change", ["enter"], "off"]);
  assert.equal(reads.length, count);
  service.saveScope("connectors", [
    { client: "codex", enabled: false, extra: [] },
  ]);
  assert.equal((await service.open("skills")).local.length, 0);
  assert.ok(reads.length > count);
});

test("minimal MCP retirements retain only unambiguous, previously verified local associations", async () => {
  const { load, write, catalog, stored } = fixture();
  write(
    ".codex/config.toml",
    '[mcp_servers.same]\ncommand="npx"\nargs=["preview"]',
  );
  const key = { id: "paper", source: "https://code.example/lab/preview" };
  const active = { ...key, target: "npm:preview", name: "same" };
  const retired = {
    ...key,
    status: "withdrawn",
    statusReason: "Verification revoked",
  };
  catalog.entries = () => [retired];
  assert.equal(
    (await load().scan("connectors")).local[0].communityId,
    undefined,
  );
  for (const status of ["withdrawn", "deprecated"]) {
    const service = load();
    catalog.entries = () => [active];
    const before = await service.scan("connectors");
    assert.equal(before.local[0].communityId, key.id);
    catalog.entries = () => [{ ...retired, status }];
    const next = await service.view("connectors");
    assert.equal(next.catalog.length, 0);
    assert.equal(next.local[0].statusReason, retired.statusReason);
    assert.deepEqual(next.local[0].instances, before.local[0].instances);
    assert.equal((await service.scan("connectors")).local[0].status, status);
  }
  for (const [initial, replacement] of [
    [[active], { ...retired, source: "https://code.example/other/preview" }],
    [[active], { ...retired, id: "other" }],
    [[active], { ...retired, target: "npm:different" }],
    [[active], { ...retired, target: "untrusted" }],
    [[active], { ...retired, resourcePath: "other" }],
    [[active, { ...active, id: "alias" }], retired],
    [[{ ...active, source: "" }], { ...retired, source: "" }],
  ]) {
    const service = load();
    catalog.entries = () => initial;
    await service.scan("connectors");
    catalog.entries = () => [replacement];
    assert.equal(
      (await service.view("connectors")).local[0].communityId,
      undefined,
    );
  }
  assert.equal(stored.size, 0);
});

test("matching skill texts keep independent choices and safe plugin provenance", async () => {
  const { skill, write, load, stored } = fixture();
  write(".codex/config.toml", '[plugins."writing@market"]\nenabled=true');
  for (const market of ["market", "cache"])
    skill(
      ".codex/plugins/cache/" + market + "/writing/1.1/skills/reference",
      "zotero",
    );
  skill(".claude/skills/other", "zotero", "", "Different copy");
  skill(".codex/skills/ref", "shared");
  skill(".claude/skills/ref", "shared");
  const service = load();
  const { local } = await service.scan("skills");
  assert.equal(local.length, 4);
  const matches = local.filter((row) => row.duplicate);
  assert.equal(matches.length, 2);
  assert.equal(new Set(matches.map((row) => row.id)).size, 2);
  assert.ok(matches.every((row) => !row.shared && row.instances[0].duplicate));
  assert.deepEqual(
    Array.from(matches, (row) => row.instances[0].plugin.state).sort(),
    ["enabled", "unknown"],
  );
  assert.ok(matches.every((row) => row.instances[0].plugin.name === "writing"));
  assert.equal(local.find((x) => x.shared).duplicate, false);
  assert.doesNotMatch(
    JSON.stringify(local),
    /contentId|physicalId|PRIVATE|privateUser/,
  );
  assert.equal(stored.size, 0);
  service.setChoice(matches[0].id, "exclude");
  const changed = (await service.view("skills")).local;
  assert.equal(
    changed.find((row) => row.id === matches[1].id).classification,
    "academic",
  );
  assert.equal(
    changed.find((row) => row.id === matches[0].id).classification,
    "excluded",
  );
});

test("a local service and a disabled plugin declaration keep their distinct provenance", async () => {
  const { load, write } = fixture();
  write(
    ".claude.json",
    '{"mcpServers":{"local":{"command":"npx","args":["papers"]}}}',
  );
  write(".claude/settings.json", '{"enabledPlugins":{"research@store":false}}');
  write(
    ".claude/plugins/cache/store/research/2/.mcp.json",
    '{"mcpServers":{"copy":{"command":"npx","args":["papers"]}}}',
  );
  const { local } = await load().scan("connectors");
  assert.equal(local.length, 1);
  assert.equal(local[0].instances.length, 2);
  const plugin = local[0].instances.find((x) => x.scope === "plugin");
  assert.equal(plugin.plugin.state, "disabled");
  assert.equal(plugin.plugin.marketplace, "store");
  assert.equal(plugin.disabled, false);
  assert.equal(
    local[0].instances.find((x) => x.scope === "user").plugin,
    undefined,
  );
});
