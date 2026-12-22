const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadTS } = require("./helpers/sqlite.cjs");

const { scanSkills, academicScope } = loadTS("src/modules/agents/skills.ts");

function fixture(t, env = {}) {
  const home = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-skills-")),
  );
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const reads = [];
  const visits = [];
  const files = {
    home,
    win: process.platform === "win32",
    mac: process.platform === "darwin",
    env: (key) => env[key] || "",
    join: path.join,
    exists: async (file) => fs.existsSync(file),
    realPath: async (file) =>
      fs.existsSync(file) ? fs.realpathSync(file) : file,
    digest: async (key) => createHash("sha256").update(key).digest("hex"),
    async children(dir) {
      visits.push(dir);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
      return fs.readdirSync(dir).map((name) => path.join(dir, name));
    },
    async read(file) {
      reads.push(file);
      if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
    },
  };
  const put = (
    dir,
    content = "---\nname: zotero\ndescription: Search papers\n---\n",
  ) => {
    const folder = path.join(home, dir);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "SKILL.md"), content);
    return folder;
  };
  const scan = (
    client,
    extras = [],
    cancelled = () => false,
    detected = true,
  ) => scanSkills(files, client, extras, cancelled, detected);
  return { files, home, put, reads, visits, scan };
}

test("academic scope uses names and descriptions, distinguishing unclear and unrelated skills", () => {
  for (const [name, description] of [
    ["zotero", ""],
    ["local", "Support a systematic literature review"],
    ["peer-review", ""],
    ["analysis", "Scientific research and scholarly publication"],
    ["scientific-publishing", ""],
    ["paper-analysis", ""],
    ["literatur", "Wissenschaftliche Publikationen"],
    ["literatura", "Revisión de literatura científica"],
    ["citation-check", ""],
    ["chinese-academic-writing", ""],
    ["前沿", "科研分析与论文写作"],
    ["references", "整理文献、核对引文"],
    ["références", "Recherche bibliographique"],
    ["study", "Wissenschaftliches Schreiben"],
    ["focus", "Escritura académica"],
    ["write", "Escrita acadêmica"],
    ["search", "学術論文を検索"],
    ["draft", "학술 논문 작성"],
  ])
    assert.equal(academicScope(name, description), "academic", name);
  assert.equal(academicScope("research", "Organize notes"), "pending");
  assert.equal(academicScope("pdf", "Extract text"), "pending");
  assert.equal(academicScope("data-analysis", ""), "pending");
  assert.equal(academicScope("git", "Review code and fix CI"), "other");
  assert.equal(academicScope("play", "Games and movies"), "other");
  assert.equal(academicScope("slides", "Create presentations"), "other");
});

test("Codex and Claude read bounded metadata only, respecting home overrides and extra roots", async (t) => {
  const env = {};
  const { put, home, reads, visits, scan } = fixture(t, env);
  env.CODEX_HOME = path.join(home, "custom");
  env.CLAUDE_CONFIG_DIR = path.join(home, "another");
  const skill = put(
    "custom/skills/synced/local/draft",
    [
      "\uFEFF---",
      "name: writing",
      "description: >-",
      "  Academic writing",
      "  for research",
      "metadata:",
      "  source: https://github.com/demo/academic",
      "  path: skills/writing",
      "  version: '1.4'",
      "  token: PRIVATE",
      "---",
      "PRIVATE BODY",
    ].join("\r\n"),
  );
  fs.writeFileSync(path.join(skill, ".env"), "PRIVATE");
  put("custom/skills/synced/local/draft/assets/example");
  put(".codex/skills/ignored");
  put(".claude/skills/ignored");
  put("another/skills/draft");
  const extra = put("manual/draft");
  put("elsewhere/unknown");
  const codex = await scan("codex", [extra]);
  const claude = await scan("claude-code");
  assert.equal(codex.issues.length + claude.issues.length, 0);
  assert.equal(codex.instances.length, 2);
  assert.equal(claude.instances.length, 1);
  const item = codex.instances.find((row) => row.scope === "user");
  assert.equal(item.name, "writing");
  assert.equal(item.description, "Academic writing for research");
  assert.match(item.source, /github.com\/demo\/academic/);
  assert.equal(item.resourcePath, "skills/writing");
  assert.equal(item.version, "1.4");
  assert.ok(codex.instances.some((row) => row.scope === "extra"));
  assert.equal(claude.instances[0].client, "claude-code");
  assert.equal(claude.instances[0].name, "zotero");
  assert.ok(reads.every((file) => path.basename(file) === "SKILL.md"));
  assert.ok(!visits.includes(home));
  assert.doesNotMatch(
    JSON.stringify([codex, claude, reads, visits]),
    /PRIVATE|elsewhere|ignored|assets/,
  );
  assert.ok(!JSON.stringify([codex, claude]).includes(home));
  const repeat = await scan("codex", [extra]);
  assert.equal(JSON.stringify(codex), JSON.stringify(repeat));
});

test("shared skills keep per-client identities without inventing absent clients", async (t) => {
  const { home, put, scan } = fixture(t);
  const skill = put(".agents/skills/draft");
  for (const client of [
    "codex",
    "cursor",
    "antigravity",
    "deepseek-harness",
    "grok-build",
    "gemini-cli",
  ]) {
    assert.equal(
      (await scan(client, [], undefined, false)).instances.length,
      0,
      client,
    );
    const result = await scan(client);
    assert.equal(result.instances.length, 1, client);
    assert.equal(result.instances[0].scope, "shared");
  }
  assert.equal((await scan("claude-code")).instances.length, 0);
  const root = path.join(home, ".claude/skills");
  fs.mkdirSync(root, { recursive: true });
  fs.symlinkSync(skill, path.join(root, "draft"), "junction");
  const codex = (await scan("codex")).instances[0];
  const claude = (await scan("claude-code")).instances[0];
  assert.ok(codex.physicalId);
  assert.equal(codex.physicalId, claude.physicalId);
  assert.notEqual(codex.id, claude.id);
  put(".codex/skills/different");
  assert.equal((await scan("codex", [], undefined, false)).instances.length, 2);
});

test("cache probes are limited to the newest plugin directory per package and stop at SKILL.md", async (t) => {
  const { home, put, reads, scan } = fixture(t);
  for (const [dir, client] of [
    [".codex", "codex"],
    [".claude", "claude-code"],
  ]) {
    const folder = dir + "/plugins/cache/store/plugin";
    put(folder + "/2.0/skills/old");
    put(folder + "/10.0/skills/zotero");
    put(folder + "/10.0/node_modules/private");
    fs.writeFileSync(path.join(home, folder, "README.md"), "PRIVATE");
    const result = await scan(client);
    assert.equal(result.instances.length, 1);
    assert.equal(result.instances[0].scope, "plugin");
  }
  assert.doesNotMatch(JSON.stringify(reads), /private\/SKILL|\/old\/SKILL/);
});

test("malformed, unreadable and oversized metadata are isolated without exposing credentials or scanning links to arbitrary trees", async (t) => {
  const { files, put, home, reads, visits, scan } = fixture(t);
  const root = ".codex/skills/";
  put(root + "broken", "---\nname: [PRIVATE\n---\n");
  put(root + "large", "---\nname: " + "x".repeat(50000) + "\n---");
  put(root + "access");
  put(
    root + "valid",
    [
      "---",
      "name: bibliography",
      "description: 'API_KEY=PRIVATE'",
      "source: https://user:PRIVATE@github.com/demo/research",
      "metadata:",
      "  version: 'Bearer PRIVATE'",
      "  path: ../../PRIVATE",
      "---",
      "PRIVATE",
    ].join("\n"),
  );
  const read = files.read;
  files.read = async (file) => {
    if (file.split(path.sep).includes("access"))
      throw Object.assign(new Error("PRIVATE"), { code: "EACCES" });
    return read(file);
  };
  put("unrelated/private");
  fs.symlinkSync(home, path.join(home, root, "escape"), "junction");
  const result = await scan("codex");
  assert.equal(result.instances.length, 1);
  assert.equal(result.instances[0].name, "bibliography");
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  assert.ok(result.issues.includes("invalid"));
  assert.ok(result.issues.includes("limit"));
  assert.ok(result.issues.includes("permission"));
  assert.doesNotMatch(JSON.stringify([reads, visits]), /unrelated/);
});

test("cancellation avoids probing unvisited directories", async (t) => {
  const { put, visits, scan } = fixture(t);
  put(".codex/skills/a");
  put(".codex/skills/b");
  await scan("codex", [], () => true);
  assert.equal(visits.length, 0);
  await scan("codex", [], () => visits.length >= 1);
  assert.equal(visits.length, 1);
});

test("a denied extra folder does not hide other user skills or block the next choice", async (t) => {
  const { home, files, put, scan } = fixture(t);
  put(".codex/skills/local");
  put("extra/a");
  const denied = path.join(home, "private");
  const exists = files.exists;
  files.exists = async (dir) => {
    if (dir === denied)
      throw Object.assign(new Error("PRIVATE"), { code: "EPERM" });
    return exists(dir);
  };
  const result = await scan("codex", [
    denied,
    path.join(home, "extra"),
    "relative",
    path.join(home, "missing"),
  ]);
  assert.equal(result.instances.length, 2);
  assert.ok(result.issues.includes("permission"));
  assert.ok(result.issues.includes("path"));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test("deep or linked trees do not suppress a valid shared root or read out-of-scope files", async (t) => {
  const { home, put, reads, visits, scan } = fixture(t);
  put(".codex/skills/a/b/c/d/e");
  put(".agents/skills/real");
  const local = path.join(home, ".codex/skills");
  fs.symlinkSync(
    path.join(home, ".agents/skills"),
    path.join(local, "alias"),
    "junction",
  );
  const outside = path.join(home, "PRIVATE");
  fs.writeFileSync(outside, "---\nname: leaked\n---");
  fs.mkdirSync(path.join(local, "untrusted"));
  fs.symlinkSync(outside, path.join(local, "untrusted/SKILL.md"));
  const result = await scan("codex");
  assert.equal(result.instances.length, 1);
  assert.equal(result.instances[0].scope, "shared");
  assert.ok(result.issues.includes("limit"));
  assert.ok(result.issues.includes("path"));
  assert.doesNotMatch(
    JSON.stringify([reads, visits]),
    /\/e\/SKILL|PRIVATE|untrusted\/SKILL/,
  );
});

test("client-specific roots work without inventing source identity for identical names", async (t) => {
  const env = {};
  const { home, put, scan } = fixture(t, env);
  env.GROK_HOME = path.join(home, "custom-grok");
  env.DSH_HOME = path.join(home, "custom-dsh");
  for (const [client, dir] of Object.entries({
    "deepseek-harness": "custom-dsh",
    "grok-build": "custom-grok",
    cursor: ".cursor",
    antigravity: ".gemini/config",
    "gemini-cli": ".gemini",
  })) {
    put(
      dir + "/skills/a",
      "---\nname: zotero\ndescription: Citation editing\n---\n",
    );
    put(dir + "/skills/b", "A PRIVATE body must never become a description.\n");
    const { instances } = await scan(client);
    assert.equal(instances.length, 2);
    assert.notEqual(instances[0].physicalId, instances[1].physicalId);
    assert.ok(
      instances.every(
        (item) => !item.source && !item.resourcePath && !item.identity,
      ),
    );
    assert.doesNotMatch(JSON.stringify(instances), /PRIVATE/);
  }
});

test("default scan parameters load user skills while keeping diagnostics and requests empty", async (t) => {
  const { files, put } = fixture(t);
  put(
    ".codex/skills/draft",
    "---\nname: zotero\nmetadata:\n  api_key: PRIVATE\n---\nPRIVATE",
  );
  const events = [];
  const record = (...args) => events.push(args);
  const scanner = loadTS("src/modules/agents/skills.ts", {
    console: { log: record, warn: record, error: record },
    fetch: record,
  });
  const result = await scanner.scanSkills(files, "codex");
  assert.equal(result.instances.length, 1);
  assert.deepEqual(events, []);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test("plugin versions, skill roots and individual cache entries cannot link to unrelated trees", async (t) => {
  const { home, put, reads, visits, scan } = fixture(t);
  const cache = ".codex/plugins/cache/store/";
  put(cache + "valid/1.0/skills/ref");
  put("outside/version/skills/paper");
  put("outside/root/paper");
  put("outside/skill");
  for (const [name, target] of [
    ["linked-version/1.0", "outside/version"],
    ["linked-root/1.0/skills", "outside/root"],
    ["linked-entry/1.0/skills/paper", "outside/skill"],
  ]) {
    const alias = path.join(home, cache, name);
    fs.mkdirSync(path.dirname(alias), { recursive: true });
    fs.symlinkSync(path.join(home, target), alias, "junction");
  }
  const result = await scan("codex");
  assert.equal(result.instances.length, 1);
  assert.equal(result.instances[0].scope, "plugin");
  assert.ok(result.issues.includes("path"));
  assert.doesNotMatch(JSON.stringify([reads, visits]), /outside/);
});
