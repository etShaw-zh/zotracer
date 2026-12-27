const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, createHash } = require("node:crypto");
const { TextEncoder, TextDecoder, AbortController, structuredClone } = global;
const { join } = require("node:path").posix;
const { loadTS } = require("./helpers/sqlite.cjs");
const { researchSkill } = require("../scripts/build-research.mjs");
const base = require("../components/skill.json");
const id = "zotracer-research";
const second = "zotracer-example";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const target = (client, version = base.version, skill = id) => ({
  client,
  id: skill,
  version,
});
const results = async (manager, action, ...targets) =>
  Array.from(await manager.apply(action, targets), (x) => x.result);
const file = (dir, skill = id, name = "SKILL.md") =>
  join("/home", dir, "skills", skill, name);

// Integrate real client detection, the catalog updater and per-client file
// management. The simulated release branch and user home stay in memory.
async function fixture(previous = {}) {
  const disk = previous.disk ?? new Map(),
    prefs = previous.prefs ?? new Map(),
    feed = new Map(),
    requests = [];
  const detected = new Set(["/home/.codex", "/home/.claude", "/home/.cursor"]);
  const files = {
    profile: "/profile",
    home: "/home",
    join,
    env: () => "",
    win: false,
    mac: false,
    exists: async (p) => disk.has(p) || detected.has(p),
    read: async (p) => disk.get(p),
    async write(p, text, old) {
      assert.equal(disk.get(p), old);
      if (text === undefined) disk.delete(p);
      else disk.set(p, text);
    },
  };
  const context = {
    Zotero: {
      Prefs: {
        get: (key) => prefs.get(key),
        set: (key, value) => prefs.set(key, value),
      },
      File: {
        pathToFile: (p) => ({
          exists: () => disk.has(p) || detected.has(p),
          isSymlink: () => false,
        }),
      },
      getMainWindow: () => ({
        TextEncoder,
        TextDecoder,
        AbortController,
        crypto: webcrypto,
      }),
    },
    setTimeout,
    clearTimeout,
  };
  const { ResearchUpdates } = loadTS("src/modules/researchUpdates.ts", context);
  const { SkillManager } = loadTS("src/modules/skillManager.ts", context);
  const skill = await researchSkill();
  const index = { schema: 1, components: {}, skills: {} };
  function publish(name, version) {
    const copy = structuredClone(skill);
    copy.frontmatter.name = name;
    for (const f of copy.files) {
      f.uri = "skill://" + name + "/" + f.path;
      f.text = f.text.replaceAll(id, name) + "\n# " + version + "\n";
      f.size = Buffer.byteLength(f.text);
      f.digest = "sha256:" + sha(f.text);
    }
    const payload = JSON.stringify({
      kind: "skill",
      api: 1,
      version,
      skill: copy,
    });
    const meta = { version, api: 1, sha256: sha(payload) };
    if (name === id) index.components.skill = meta;
    else
      index.skills[name] = {
        ...meta,
        name: { zh: "测试技能", en: "Example" },
        description: { zh: "测试说明", en: "Example description" },
      };
    const path =
      (name === id ? "skill/" : "skills/" + name + "/") + version + ".json";
    feed.set(path, payload);
    feed.set("manifest.json", JSON.stringify(index));
    return path;
  }
  publish(id, base.version);
  let manager;
  const updates = new ResearchUpdates({
    files: () => files,
    builtinSkill: async () => skill,
    clients: () => ["codex"],
    active: () => false,
    pairing: () => manager.synchronizing,
    onSkillChanged: (name, bundle) => manager.synchronize(name, bundle),
    fetch: async (path) => {
      requests.push(path);
      return feed.get(path) ?? null;
    },
  });
  manager = new SkillManager({
    updates,
    files: () => files,
    builtin: async () => skill,
    stopped: () => false,
  });
  function seed(dir) {
    for (const f of skill.files) disk.set(file(dir, id, f.path), f.text);
  }
  return {
    manager,
    updates,
    disk,
    prefs,
    files,
    detected,
    requests,
    feed,
    seed,
    publish,
    skill,
  };
}

test("detection needs no configured hook or enabled MCP, and listing never writes or downloads", async () => {
  const { manager, detected, disk, requests } = await fixture();
  const data = await manager.list();
  assert.deepEqual(Array.from(data.clients), [
    "codex",
    "claude-code",
    "cursor",
  ]);
  assert.deepEqual(
    Array.from(data.skills, (s) => s.id),
    [id],
  );
  assert.equal(data.skills[0].agents[0].path, join("/home/.codex/skills", id));
  assert.ok(data.skills[0].agents.every((a) => a.status === "available"));
  detected.clear();
  detected.add("/home/.trae-cn");
  detected.add("/home/.gemini/antigravity");
  detected.add("/home/.gemini/settings.json");
  const changed = await manager.list();
  assert.deepEqual(Array.from(changed.clients), [
    "antigravity",
    "gemini-cli",
    "trae",
  ]);
  assert.equal(
    changed.skills[0].agents.at(-1).path,
    join("/home/.trae-cn/skills", id),
  );
  assert.equal(disk.size, 0);
  assert.deepEqual(requests, []);
});

test("batch install and removal respect current detection and keep existing manual copies opt-in", async () => {
  const { manager, disk, detected, seed } = await fixture();
  seed(".codex");
  const codex = target("codex"),
    cursor = target("cursor");
  assert.equal((await manager.list()).skills[0].agents[0].status, "existing");
  assert.deepEqual(
    await results(manager, "install", codex, cursor, target("gemini-cli")),
    ["skipped", "done", "skipped"],
  );
  assert.deepEqual(await results(manager, "remove", codex), ["skipped"]);
  assert.deepEqual(
    await results(manager, "adopt", codex, target("claude-code")),
    ["done", "skipped"],
  );
  detected.delete("/home/.cursor");
  assert.deepEqual(await results(manager, "remove", codex, cursor), [
    "done",
    "skipped",
  ]);
  assert.equal(disk.has(file(".codex")), false);
  assert.equal(disk.has(file(".cursor")), true);
  detected.add("/home/.cursor");
  await results(manager, "remove", cursor);
  assert.equal(disk.size, 0);
});

test("a matching receipt for unknown content never grants permission to update or remove it", async () => {
  const { manager, disk, seed } = await fixture();
  seed(".codex");
  const md = disk.get(file(".codex")) + "\nPersonal notes\n";
  const yaml = disk.get(file(".codex", id, "agents/openai.yaml"));
  disk.set(file(".codex"), md);
  const sha256 = sha(JSON.stringify([md, yaml]));
  disk.set(
    file(".codex", id, ".zotracer-managed.json"),
    JSON.stringify({ schema: 1, client: "codex", id, sha256 }) + "\n",
  );
  const before = new Map(disk);
  assert.equal((await manager.list()).skills[0].agents[0].status, "modified");
  for (const action of ["adopt", "update", "remove"]) {
    const [result] = await manager.apply(action, [target("codex")]);
    assert.equal(result.reason, "modified");
  }
  assert.deepEqual(disk, before);
});

test("a remote second skill is discovered without download, fetched once per batch and updated only on checked agents", async () => {
  const { manager, updates, disk, publish, requests } = await fixture();
  const path = publish(second, "1.0.0");
  await updates.checkSkills();
  const { skills } = await manager.list();
  assert.deepEqual(
    Array.from(skills, (row) => row.id),
    [id, second],
  );
  assert.equal(skills[1].target, "1.0.0");
  assert.equal((await updates.skillVersions(second)).size, 0);
  assert.equal(skills[1].name.zh, "测试技能");
  assert.ok(skills[1].agents.every((a) => a.status === "available"));
  assert.deepEqual(requests, ["manifest.json"]);
  const chosen = (client, v = "1.0.0") => target(client, v, second);
  assert.deepEqual(
    await results(
      manager,
      "install",
      chosen("cursor"),
      chosen("codex"),
      target("cursor"),
    ),
    ["done", "done", "done"],
  );
  assert.equal(requests.filter((p) => p === path).length, 1);
  assert.equal(disk.has(file(".claude", second)), false);
  const original = disk.get(file(".cursor", second));
  assert.ok(original);
  const nextPath = publish(second, "1.0.1");
  await updates.checkSkills();
  assert.deepEqual(await results(manager, "update", chosen("codex", "1.0.1")), [
    "done",
  ]);
  assert.equal(requests.filter((p) => p === nextPath).length, 1);
  assert.notEqual(disk.get(file(".codex", second)), original);
  assert.equal(disk.get(file(".cursor", second)), original);
  const states = (await manager.list()).skills[1].agents;
  assert.deepEqual(
    Array.from(states, (r) => r.status),
    ["installed", "available", "update"],
  );
  assert.deepEqual(
    await results(manager, "update", chosen("cursor", "1.0.1")),
    ["done"],
  );
  assert.equal(requests.filter((p) => p === nextPath).length, 1);
  assert.deepEqual(
    await results(
      manager,
      "remove",
      chosen("cursor", "1.0.1"),
      chosen("codex", "1.0.1"),
    ),
    ["done", "done"],
  );
  assert.equal(disk.has(file(".cursor")), true);
  assert.equal(disk.has(file(".cursor", second)), false);
  assert.equal(disk.has(file(".codex", second)), false);
});

test("vanished agents cannot trigger a new skill download", async () => {
  const { manager, updates, requests, publish, detected } = await fixture();
  publish(second, "1.0.0");
  await updates.checkSkills();
  detected.delete("/home/.codex");
  assert.deepEqual(
    await results(manager, "install", target("codex", "1.0.0", second)),
    ["skipped"],
  );
  assert.deepEqual(requests, ["manifest.json"]);
});

test("stale intent, duplicates, client errors and user edits never broaden a batch", async () => {
  const { manager, disk, files, publish, updates, requests } = await fixture();
  const cursor = target("cursor"),
    codex = target("codex");
  await assert.rejects(manager.apply("install", [cursor, cursor]));
  await assert.rejects(manager.apply("install", [target("proxy")]));
  await assert.rejects(manager.apply("delete", [cursor]));
  assert.deepEqual(
    await results(manager, "install", target("codex", "1.0.0", "../other")),
    ["skipped"],
  );
  assert.equal(disk.size, 0);
  const write = files.write;
  files.write = async (p, ...args) => {
    if (p === file(".codex")) throw new Error("PRIVATE");
    return write(p, ...args);
  };
  assert.deepEqual(await results(manager, "install", codex, cursor), [
    "failed",
    "done",
  ]);
  assert.equal(disk.has(file(".codex", id, "agents/openai.yaml")), false);
  disk.set(file(".cursor"), "local edits");
  assert.deepEqual(await results(manager, "remove", cursor), ["skipped"]);
  const status = (await manager.list()).skills[0].agents.find(
    (a) => a.client === "cursor",
  ).status;
  assert.equal(status, "modified");
  publish(id, "9.0.0");
  await updates.checkSkills();
  assert.deepEqual(await results(manager, "install", target("claude-code")), [
    "skipped",
  ]);
  assert.deepEqual(requests, ["manifest.json"]);
  assert.equal(disk.get(file(".cursor")), "local edits");
  assert.equal(disk.has(file(".claude")), false);
});

test("auto update synchronizes only managed, unedited installations, even with a legacy Codex pairing", async () => {
  const { manager, disk, seed, publish, updates } = await fixture();
  seed(".codex");
  const manual = disk.get(file(".codex"));
  await results(manager, "install", target("cursor"), target("claude-code"));
  disk.set(file(".claude"), "personal change");
  publish(id, "9.0.0");
  await updates.setMode("skill", "auto");
  assert.equal(updates.getState().skill.version, "9.0.0");
  assert.notEqual(disk.get(file(".cursor")), manual);
  assert.equal(disk.get(file(".codex")), manual);
  assert.equal(disk.get(file(".claude")), "personal change");
  assert.equal(updates.getState().skill.modified, true);
  await updates.revert("skill");
  assert.equal(disk.get(file(".cursor")), manual);
  assert.equal(disk.get(file(".codex")), manual);
  assert.equal(disk.get(file(".claude")), "personal change");
});

test("a bad release leaves every selected client untouched, and simultaneous batches cannot both run", async () => {
  const { manager, disk, publish, updates, feed } = await fixture();
  const bad = publish(second, "1.0.0");
  await updates.checkSkills();
  feed.set(bad, feed.get(bad) + " ");
  const goals = ["cursor", "codex"].map((c) => target(c, "1.0.0", second));
  const pending = results(manager, "install", ...goals);
  await assert.rejects(manager.apply("install", goals));
  assert.deepEqual(await pending, ["failed", "failed"]);
  assert.equal(disk.size, 0);
});

test("a previous hand-installed version can be adopted without rewriting it, even after restart", async () => {
  const f = await fixture();
  const { manager, updates, disk, publish, seed } = f;
  seed(".codex");
  const original = disk.get(file(".codex"));
  publish(id, "2.0.0");
  await updates.checkSkills();
  await results(manager, "install", target("cursor", "2.0.0"));
  for (const name of ["SKILL.md", "agents/openai.yaml"])
    disk.set(file(".claude", id, name), disk.get(file(".cursor", id, name)));
  const older = disk.get(file(".claude"));
  publish(id, "3.0.0");
  await updates.checkSkills();
  await results(manager, "update", target("cursor", "3.0.0"));
  const { manager: reboot, requests } = await fixture(f);
  const view = async () =>
    Array.from((await reboot.list()).skills[0].agents, (a) => [
      a.status,
      a.version,
    ]);
  assert.deepEqual(await view(), [
    ["existing", base.version],
    ["existing", "2.0.0"],
    ["installed", "3.0.0"],
  ]);
  const codex = { ...target("codex", "3.0.0"), installedVersion: base.version };
  const claude = {
    ...target("claude-code", "3.0.0"),
    installedVersion: "2.0.0",
  };
  const stale = await reboot.apply("adopt", [
    { ...claude, installedVersion: base.version },
  ]);
  assert.equal(stale[0].reason, "changed");
  assert.equal(disk.has(file(".claude", id, ".zotracer-managed.json")), false);
  assert.deepEqual(await results(reboot, "adopt", codex, claude), [
    "done",
    "done",
  ]);
  assert.equal(disk.get(file(".codex")), original);
  assert.equal(disk.get(file(".claude")), older);
  assert.deepEqual(await view(), [
    ["update", base.version],
    ["update", "2.0.0"],
    ["installed", "3.0.0"],
  ]);
  assert.deepEqual(await results(reboot, "update", claude), ["done"]);
  assert.equal(disk.get(file(".claude")), disk.get(file(".cursor")));
  assert.equal((await reboot.apply("remove", [claude]))[0].reason, "changed");
  disk.set(file(".codex"), original + " local change");
  assert.deepEqual((await view())[0], ["modified", undefined]);
  for (const action of ["adopt", "update", "remove", "installLocal"])
    assert.equal((await reboot.apply(action, [codex]))[0].reason, "modified");
  assert.equal(disk.get(file(".codex")), original + " local change");
  assert.deepEqual(requests, []);
});

test("a failed download offers a separate local install without changing installed copies", async () => {
  const { manager, updates, disk, publish, feed, requests, seed, detected } =
    await fixture();
  seed(".claude");
  const missing = publish(id, "2.0.0");
  await updates.checkSkills();
  feed.delete(missing);
  detected.delete("/home/.cursor");
  const failure = await manager.apply("install", [
    target("codex", "2.0.0"),
    target("cursor", "2.0.0"),
  ]);
  assert.deepEqual(
    Array.from(failure, (r) => r.reason),
    ["download", "missing"],
  );
  assert.equal(disk.has(file(".codex")), false);
  const count = requests.length;
  const stale = await manager.apply("installLocal", [target("codex", "2.0.0")]);
  assert.equal(stale[0].reason, "changed");
  assert.deepEqual(
    await results(
      manager,
      "installLocal",
      target("codex"),
      target("claude-code"),
    ),
    ["done", "skipped"],
  );
  assert.equal(disk.get(file(".codex")), disk.get(file(".claude")));
  assert.equal(disk.has(file(".claude", id, ".zotracer-managed.json")), false);
  const codex = (await manager.list()).skills[0].agents[0];
  assert.equal(codex.version, base.version);
  assert.equal(codex.status, "update");
  assert.deepEqual(await results(manager, "installLocal", target("codex")), [
    "skipped",
  ]);
  assert.equal(requests.length, count);
});

test("a cached remote skill is usable offline, unverified packages are never trusted", async () => {
  const f = await fixture();
  const { manager, publish, updates, disk, requests, feed } = f;
  publish(second, "1.0.0");
  await updates.checkSkills();
  await results(manager, "install", target("cursor", "1.0.0", second));
  const badPath = publish(second, "2.0.0");
  await updates.checkSkills();
  const bad = feed.get(badPath);
  feed.set(badPath, bad + " ");
  const rejected = await manager.apply("install", [
    target("codex", "2.0.0", second),
  ]);
  assert.equal(rejected[0].result, "failed");
  assert.equal(disk.has(file(".codex", second)), false);
  const count = requests.length;
  assert.deepEqual(
    await results(manager, "installLocal", target("codex", "1.0.0", second)),
    ["done"],
  );
  assert.equal(
    disk.get(file(".codex", second)),
    disk.get(file(".cursor", second)),
  );
  for (const item of JSON.parse(bad).skill.files)
    disk.set(file(".claude", second, item.path), item.text);
  const reboot = await fixture(f);
  const row = (await reboot.manager.list()).skills[1].agents[1];
  assert.equal(row.status, "modified");
  assert.equal(row.version, undefined);
  assert.equal(
    (
      await reboot.manager.apply("adopt", [
        target("claude-code", "1.0.0", second),
      ])
    )[0].reason,
    "modified",
  );
  assert.equal(requests.length, count);
});

test("a settings restore preserves verified history, hand-installed files and future manual updates", async () => {
  const f = await fixture();
  const { manager, updates, disk, publish } = f;
  publish(id, "1.2.0");
  await updates.checkSkills();
  await results(manager, "install", target("cursor", "1.2.0"));
  for (const name of ["SKILL.md", "agents/openai.yaml"])
    disk.set(file(".codex", id, name), disk.get(file(".cursor", id, name)));
  const manual = disk.get(file(".codex"));
  publish(id, "1.3.0");
  await updates.checkSkills();
  await updates.install("skill");
  assert.equal(updates.getState().skill.modified, false);
  assert.equal(disk.get(file(".codex")), manual);
  assert.notEqual(disk.get(file(".cursor")), manual);
  await updates.revert("skill");
  assert.equal(disk.get(file(".codex")), manual);
  assert.equal(updates.getState().skill.mode, "manual");
  const { manager: reboot } = await fixture(f);
  const agents = (await reboot.list()).skills[0].agents;
  assert.equal(agents[0].version, "1.2.0");
  assert.equal(agents[0].status, "existing");
  assert.equal(agents[2].version, base.version);
  assert.equal(agents[2].status, "update");
});

test("a local I/O failure is distinct from a failed download and does not reveal filesystem errors", async () => {
  const { manager, updates, files, publish, disk } = await fixture();
  publish(id, "2.0.0");
  await updates.checkSkills();
  files.write = async () => {
    throw new Error("private path");
  };
  const failure = await manager.apply("install", [target("codex", "2.0.0")]);
  assert.equal(failure[0].reason, "io");
  assert.doesNotMatch(JSON.stringify(failure), /private path/);
  assert.equal(disk.size, 0);
  assert.equal(updates.getState().skill.version, base.version);
});
