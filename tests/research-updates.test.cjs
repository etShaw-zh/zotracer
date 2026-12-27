const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, createHash } = require("node:crypto");
const { TextEncoder, TextDecoder } = require("node:util");
const { AbortController, Response, structuredClone } = global;
const { join } = require("node:path").posix;
const { loadTS } = require("./helpers/sqlite.cjs");
const { researchSkill } = require("../scripts/build-research.mjs");
const bundled = require("../components/mcp.json");
const baseSkill = require("../components/skill.json");
const sha = (text) => createHash("sha256").update(text).digest("hex");
const key = "extensions.zotero.zotracer.research.updates.";
const day = 86400000;
const wait = () => new Promise((resolve) => setImmediate(resolve));

async function fixture() {
  const prefs = new Map(),
    disk = new Map(),
    timers = new Map(),
    requests = [];
  const clock = { now: day * 50 };
  let next = 0;
  const files = {
    profile: "/profile",
    home: "/user",
    join,
    env: () => "",
    win: false,
    exists: async (p) => disk.has(p),
    read: async (p) => disk.get(p),
    write: async (p, data, old) => {
      assert.equal(old, disk.get(p));
      if (data === undefined) disk.delete(p);
      else disk.set(p, data);
    },
  };
  const win = { crypto: webcrypto, TextEncoder, TextDecoder, AbortController };
  const Zotero = {
    Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    File: { pathToFile: () => ({ exists: () => false }) },
    getMainWindow: () => win,
  };
  const { ResearchUpdates } = loadTS("src/modules/researchUpdates.ts", {
    Zotero,
    setTimeout: (fn, ms) => {
      timers.set(++next, { fn, ms });
      return next;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  const skill = await researchSkill();
  const feed = new Map();
  const index = { schema: 1, components: {} };
  function publish(kind, pack) {
    const value = JSON.stringify(pack) + "\n";
    const path = kind + "/" + pack.version + ".json";
    feed.set(path, value);
    index.components[kind] = {
      version: pack.version,
      api: pack.api,
      sha256: sha(value),
    };
    feed.set("manifest.json", JSON.stringify(index));
    return path;
  }
  const mcpPath = publish("mcp", {
    ...bundled,
    version: "1.10.0",
    instructions: "Updated protocol",
  });
  const updated = structuredClone(skill);
  const md = updated.files[0];
  md.text += "\nA new rule.\n";
  md.size = Buffer.byteLength(md.text);
  md.digest = "sha256:" + sha(md.text);
  const skillPath = publish("skill", {
    ...baseSkill,
    version: "1.2.0",
    skill: updated,
  });
  const options = {
    files: () => files,
    clients: () => ["codex"],
    active: () => true,
    pairing: () => false,
    builtinSkill: async () => skill,
    now: () => clock.now,
    fetch: async (path) => {
      requests.push(path);
      return feed.get(path) ?? null;
    },
  };
  const create = () => new ResearchUpdates(options);
  const service = create();
  await service.ready;
  return {
    prefs,
    files,
    win,
    skill,
    updated,
    feed,
    index,
    options,
    create,
    service,
    clock,
    timers,
    disk,
    publish,
    mcpPath,
    skillPath,
    requests,
  };
}

test("a fresh profile recognizes the previous built-in Research Notes without learning it from disk", async () => {
  const { service, prefs, requests } = await fixture();
  // SHA-256 of JSON.stringify([SKILL.md, agents/openai.yaml]) at 33880ae.
  const previous =
    "aa207193c3fc501b8c602a90c3a9cf99597dc00d4536023d0ef3ba0ee3ae71e8";
  const id = "zotracer-research";
  const before = new Map(prefs);
  assert.equal((await service.skillVersions(id)).get(previous), "1.1.0");
  assert.deepEqual(prefs, before);
  assert.deepEqual(requests, []);

  // Package history is not part of the bounded per-profile download cache.
  const saved = await service.skillVersions(id, true);
  assert.equal(saved.get(previous), "1.1.0");
  assert.ok(!prefs.get(key + id + ".versions").includes(previous));
});

test("each built-in Research Notes release records its exact file pair for future upgrades", async () => {
  const fingerprints = require("../components/skill-fingerprints.json");
  const skill = await researchSkill();
  const pair = ["SKILL.md", "agents/openai.yaml"].map(
    (name) => skill.files.find((f) => f.path === name).text,
  );
  assert.equal(fingerprints[baseSkill.version], sha(JSON.stringify(pair)));
});

test("manual check only fetches the index, installs one verified component and survives restart offline", async () => {
  const { service, create, requests, mcpPath, options } = await fixture();
  const seen = [];
  const off = service.subscribe((s) => seen.push(s));
  await service.check();
  assert.deepEqual(requests, ["manifest.json"]);
  assert.equal(service.getState().mcp.status, "available");
  assert.equal(service.getState().skill.status, "available");
  await service.install("mcp");
  assert.deepEqual(requests, ["manifest.json", mcpPath]);
  assert.equal(service.definitions.instructions, "Updated protocol");
  assert.equal(service.getState().skill.version, baseSkill.version);
  assert.ok(seen.some((s) => s.checking));
  assert.ok(seen.some((s) => s.mcp.status === "updating"));
  off();
  options.fetch = async () => {
    throw Error("offline");
  };
  const reboot = create();
  await reboot.ready;
  assert.equal(reboot.getState().mcp.version, "1.10.0");
  await reboot.check();
  assert.equal(reboot.getState().error, "network");
  assert.equal(reboot.definitions.instructions, "Updated protocol");
  await reboot.revert("mcp");
  assert.equal(reboot.definitions.version, bundled.version);
  assert.equal(reboot.getState().mcp.status, "restored");
  assert.equal(reboot.getState().mcp.mode, "manual");
  const next = create();
  await next.ready;
  assert.equal(next.getState().mcp.canRevert, false);
  assert.equal(next.getState().mcp.mode, "manual");
});

test("a failed revert keeps the installed version and never reports a successful restore", async () => {
  const { service, files } = await fixture();
  await service.check();
  await service.install("mcp");
  const before = service.getState().mcp;
  files.write = async () => {
    throw new Error("Cannot remove cache");
  };
  await service.revert("mcp");
  assert.deepEqual(
    { ...service.getState().mcp },
    { ...before, status: "failed" },
  );
  assert.equal(service.definitions.version, before.version);
});

test("daily scheduler excludes manual components, remains active in long sessions, and stops without a leaked timer", async () => {
  const {
    service,
    clock,
    timers,
    requests,
    create,
    skillPath,
    publish,
    updated,
  } = await fixture();
  await service.setMode("mcp", "manual");
  service.start();
  await wait();
  assert.equal([...timers.values()][0].ms, 15000);
  const tick = async () => {
    const [[id, { fn, ms }]] = timers;
    timers.delete(id);
    clock.now += ms;
    const done = new Promise((resolve) => {
      const off = service.subscribe((s) => {
        if (!s.checking) {
          off();
          resolve();
        }
      });
    });
    fn();
    await done;
    await wait();
  };
  await tick();
  assert.equal(service.getState().mcp.status, "idle");
  assert.equal(service.getState().skill.status, "available");
  assert.deepEqual(requests, ["manifest.json"]);
  assert.equal([...timers.values()][0].ms, day);
  await service.setMode("skill", "auto");
  assert.equal(requests.at(-1), skillPath);
  assert.equal(service.getState().skill.version, "1.2.0");
  publish("skill", { ...baseSkill, version: "1.3.0", skill: updated });
  await tick();
  assert.equal(service.getState().skill.version, "1.3.0");
  assert.equal(service.getState().mcp.version, bundled.version);
  service.stop();
  assert.equal(timers.size, 0);
  const boot = create();
  await boot.ready;
  assert.equal(boot.getState().mcp.status, "idle");
  boot.start();
  await wait();
  assert.equal([...timers.values()][0].ms, day);
  await boot.setMode("skill", "manual");
  assert.equal(timers.size, 0);
  boot.stop();
});

test("inactive connector stays offline unless a mode is explicitly selected, and an empty feed is remembered", async () => {
  const { service, options, timers, requests, feed, create } = await fixture();
  options.active = () => false;
  service.start();
  await wait();
  assert.equal(timers.size, 0);
  feed.clear();
  await service.setMode("skill", "notify");
  assert.deepEqual(requests, ["manifest.json"]);
  assert.equal(service.getState().error, "unpublished");
  assert.equal(service.getState().mcp.status, "idle");
  assert.equal(timers.size, 1);
  service.stop();
  const boot = create();
  await boot.ready;
  assert.equal(boot.getState().error, "unpublished");
  assert.equal(boot.getState().skill.status, "unpublished");
  assert.equal(boot.getState().mcp.status, "idle");
  assert.equal(requests.length, 1);
});

test("update and revert preserve personal installations and user-edited staged copies", async () => {
  const { service, disk, skill, updated } = await fixture();
  const staged = "/profile/zotracer-research/codex/zotracer-research/";
  const personal = "/user/.codex/skills/zotracer-research/";
  for (const f of skill.files) {
    disk.set(staged + f.path, f.text);
    disk.set(personal + f.path, f.text);
  }
  disk.set(staged + "SKILL.md", "edited by user");
  await service.check();
  await service.install("skill");
  assert.equal(service.getState().skill.modified, true);
  assert.equal(service.skill.files[0].text, updated.files[0].text);
  assert.equal(disk.get(personal + "SKILL.md"), skill.files[0].text);
  assert.equal(disk.get(staged + "SKILL.md"), "edited by user");
  await service.revert("skill");
  assert.equal(service.getState().skill.status, "restored");
  assert.equal(service.getState().skill.modified, true);
  assert.equal(disk.get(personal + "SKILL.md"), skill.files[0].text);
  assert.equal(disk.get(staged + "SKILL.md"), "edited by user");
  assert.equal(service.skill, undefined);
});

test("tampered downloads, unsupported API, invalid definitions and rollbacks never replace the working version", async () => {
  const { service, feed, publish, requests, mcpPath } = await fixture();
  await service.check();
  const original = feed.get(mcpPath);
  feed.set(mcpPath, original + " ");
  await service.install("mcp");
  assert.equal(service.getState().mcp.status, "failed");
  assert.equal(service.definitions.version, bundled.version);
  feed.set(mcpPath, original);
  await service.install("mcp");
  await service.setMode("mcp", "auto");
  publish("mcp", { ...bundled, version: "1.11.0", api: 2 });
  await service.check();
  assert.equal(service.getState().mcp.status, "incompatible");
  assert.equal(requests.at(-1), "manifest.json");
  publish("mcp", { ...bundled, version: "1.11.0", script: "do not load" });
  await service.check();
  assert.equal(service.getState().mcp.status, "failed");
  publish("mcp", { ...bundled, version: "1.9.9" });
  await service.check();
  assert.equal(service.getState().mcp.status, "current");
  assert.equal(service.definitions.version, "1.10.0");
  await assert.rejects(service.install("mcp"));
  feed.delete("manifest.json");
  await service.check();
  assert.equal(service.getState().error, "unpublished");
  feed.set(
    "manifest.json",
    JSON.stringify({
      schema: 1,
      components: {
        skill: { version: "../../elsewhere", api: 1, sha256: "0".repeat(64) },
      },
    }),
  );
  await service.check();
  assert.equal(service.getState().error, "invalid");
  assert.equal(service.definitions.version, "1.10.0");
});

test("storage failure rolls back skill copies; corrupted local data falls back to built-in", async () => {
  const { service, files, disk, skill, create } = await fixture();
  const root = "/profile/zotracer-research/codex/zotracer-research/";
  for (const f of skill.files) disk.set(root + f.path, f.text);
  const original = new Map(disk),
    write = files.write;
  files.write = async (p, ...args) => {
    if (p.endsWith("updates/skill.json")) throw Error("disk full");
    return write(p, ...args);
  };
  await service.check();
  await service.install("skill");
  assert.equal(service.getState().skill.status, "failed");
  assert.deepEqual(disk, original);
  files.write = write;
  await service.install("skill");
  const cache = "/profile/zotracer-research/updates/skill.json";
  disk.set(cache, disk.get(cache).replace("new rule", "bad rule"));
  const boot = create();
  await boot.ready;
  assert.equal(boot.getState().skill.version, baseSkill.version);
  assert.equal(boot.skill, undefined);
});

test("trusted transport omits credentials, rejects redirects and limits response size", async () => {
  const { win } = await fixture();
  const { download, source, InvalidDownload } = loadTS(
    "src/modules/researchUpdateFeed.ts",
    { Zotero: { getMainWindow: () => win } },
  );
  const ac = new AbortController();
  win.fetch = async (url, options) => {
    assert.equal(url, source + "manifest.json");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.referrerPolicy, "no-referrer");
    const response = new Response("1234");
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  assert.equal(await download("manifest.json", 4, ac.signal), "1234");
  await assert.rejects(
    download("manifest.json", 3, ac.signal),
    InvalidDownload,
  );
  win.fetch = async () => new Response("fake");
  await assert.rejects(download("manifest.json", 20, ac.signal));
});

test("GitHub Raw outages use the same branch through the GitHub API, never an arbitrary URL or a second request after cancellation", async () => {
  const { win } = await fixture();
  const { download, source } = loadTS("src/modules/researchUpdateFeed.ts", {
    Zotero: { getMainWindow: () => win },
  });
  const ac = new AbortController();
  const calls = [];
  let outage = 503;
  win.fetch = async (url, init) => {
    calls.push(url);
    if (url.startsWith(source)) {
      if (!outage) throw new TypeError("offline");
      return new Response("unavailable", { status: outage });
    }
    assert.equal(init.headers.Accept, "application/vnd.github.raw+json");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.referrerPolicy, "no-referrer");
    const response = new Response("data");
    return Object.defineProperty(response, "url", { value: url });
  };
  for (const path of ["manifest.json", "mcp/1.2.3.json"]) {
    assert.equal(await download(path, 4, ac.signal), "data");
    assert.deepEqual(calls.splice(0), [
      source + path,
      "https://api.github.com/repos/etShaw-zh/zotracer/contents/" +
        path +
        "?ref=component-updates",
    ]);
    outage = 0;
  }
  outage = 404;
  assert.equal(await download("manifest.json", 4, ac.signal), null);
  assert.equal(calls.length, 1);
  await assert.rejects(download("../other", 4, ac.signal));
  ac.abort();
  await assert.rejects(download("manifest.json", 4, ac.signal));
  assert.equal(calls.length, 1);
});

test("shutdown aborts pending requests without overwriting files and mutations cannot overlap", async () => {
  const { service, options, disk } = await fixture();
  await service.check();
  let wake;
  const started = new Promise((r) => (wake = r));
  options.fetch = (path, limit, signal) =>
    new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(Error("stopped")));
      wake();
    });
  const update = service.install("mcp");
  await started;
  await assert.rejects(service.check());
  await assert.rejects(service.setMode("mcp", "auto"));
  service.stop();
  await update;
  assert.equal(disk.size, 0);
  await assert.rejects(service.install("skill"));
});

function extra(env, id, version = "1.0.0", { api = 1, actual = id } = {}) {
  const skill = structuredClone(env.skill);
  skill.frontmatter.name = actual;
  for (const file of skill.files) {
    file.uri = "skill://" + actual + "/" + file.path;
    file.text =
      file.text.replaceAll("zotracer-research", actual) +
      "\n# " +
      version +
      "\n";
    file.digest = "sha256:" + sha(file.text);
    file.size = Buffer.byteLength(file.text);
  }
  const pack = JSON.stringify({ kind: "skill", api, version, skill });
  const path = "skills/" + id + "/" + version + ".json";
  (env.index.skills ??= {})[id] = {
    name: { en: "Test " + id, zh: "测试 " + id },
    description: { en: "A test skill", zh: "用于测试" },
    version,
    api,
    sha256: sha(pack),
  };
  env.feed.set("manifest.json", JSON.stringify(env.index));
  env.feed.set(path, pack);
  return path;
}

test("catalog refresh is read-only and independent, and verified downloads survive an offline restart and delisting", async () => {
  const f = await fixture();
  const { service, requests, disk, feed, create, options } = f;
  const id = "zotracer-first",
    other = "zotracer-second";
  const path = extra(f, id);
  extra(f, other);
  const syncs = [];
  options.onSkillChanged = async (name) => syncs.push(name);
  await service.checkSkills();
  const state = service.getState();
  assert.deepEqual(requests, ["manifest.json"]);
  assert.equal(disk.size, 0);
  assert.equal(state.mcp.status, "idle");
  assert.equal(state.skill.status, "available");
  assert.deepEqual(
    Array.from(state.skills, (s) => s.id),
    [id, other],
  );
  const [row] = state.skills;
  assert.equal(row.status, "available");
  assert.equal(row.version, "");
  assert.equal(row.latest, "1.0.0");
  assert.equal(row.mode, "notify");
  assert.equal(row.canRevert, false);
  row.name.en = "changed";
  assert.equal(service.getState().skills[0].name.en, "Test " + id);
  await assert.rejects(service.setMode(id, "auto"));
  assert.throws(() => service.install("zotracer-forged"));
  assert.throws(() => service.revert(id));
  await service.install(id, { syncClients: false });
  assert.deepEqual(requests, ["manifest.json", path]);
  assert.deepEqual(syncs, []);
  assert.equal(service.getSkill(id).frontmatter.name, id);
  assert.equal(service.getSkill(other), undefined);
  assert.equal(service.getState().skills[0].version, "1.0.0");
  assert.equal(service.getState().skills[0].canRevert, false);
  assert.equal(service.skill, undefined);
  const reboot = create();
  await reboot.ready;
  assert.deepEqual(requests, ["manifest.json", path]);
  assert.equal(reboot.getSkill(id).frontmatter.name, id);
  assert.equal(
    reboot.getState().skills.find((s) => s.id === id).status,
    "current",
  );
  feed.clear();
  await reboot.checkSkills();
  const offline = create();
  await offline.ready;
  assert.equal(offline.getState().skills.length, 1);
  assert.equal(offline.getState().skills[0].status, "unpublished");
  assert.equal(offline.getSkill(id).frontmatter.name, id);
  assert.deepEqual(syncs, []);
});

test("each downloaded skill can notify or update independently, and failed packages cannot block other upgrades", async () => {
  const f = await fixture();
  const { service, options, requests, disk, feed } = f;
  const one = "zotracer-alpha",
    two = "zotracer-beta";
  extra(f, one);
  extra(f, two);
  await service.check();
  await service.install(one, { syncClients: false });
  await service.install(two, { syncClients: false });
  await service.setMode(one, "auto");
  await service.setMode(two, "manual");
  const first = extra(f, one, "1.1.0");
  const second = extra(f, two, "1.3.0");
  extra(f, "zotracer-third");
  const syncs = [];
  options.onSkillChanged = async (id, bundle) => {
    syncs.push([
      id,
      bundle.frontmatter.name,
      disk.get("/profile/zotracer-research/updates/" + id + ".json"),
    ]);
    return false;
  };
  requests.length = 0;
  await service.checkSkills();
  assert.deepEqual(requests, ["manifest.json"]);
  await service.check();
  assert.deepEqual(requests, ["manifest.json", "manifest.json", first]);
  assert.equal(syncs.length, 1);
  assert.equal(syncs[0][0], one);
  assert.equal(syncs[0][1], one);
  assert.equal(JSON.parse(syncs[0][2]).release.version, "1.1.0");
  const find = (id) => service.getState().skills.find((item) => item.id === id);
  assert.equal(find(two).version, "1.0.0");
  assert.equal(find(two).status, "available");
  assert.equal(find("zotracer-third").version, "");
  const poisoned = extra(f, one, "1.2.0");
  feed.set(poisoned, feed.get(poisoned) + " ");
  await service.setMode(two, "auto");
  assert.equal(find(one).status, "failed");
  assert.equal(find(one).version, "1.1.0");
  assert.equal(find(two).version, "1.3.0");
  assert.equal(requests.at(-1), second);
  extra(f, one, "1.3.0", { actual: two });
  extra(f, two, "1.4.0", { api: 2 });
  await service.check();
  assert.equal(find(one).status, "failed");
  assert.equal(find(two).status, "incompatible");
  assert.equal(find(two).version, "1.3.0");
  assert.equal(syncs.length, 2);
  extra(f, one, "1.4.0");
  options.onSkillChanged = async () => {
    throw new Error("failed personal install");
  };
  await service.check();
  assert.equal(find(one).version, "1.4.0");
  assert.equal(find(one).modified, true);
  assert.equal(find(one).status, "modified");
  const restored = f.create();
  await restored.ready;
  assert.equal(
    restored.getState().skills.find((item) => item.id === one).mode,
    "auto",
  );
});

test("selective refresh leaves personal installs untouched while staging follows the new version", async () => {
  const f = await fixture();
  const { service, options, skill, updated, disk, publish } = f;
  const staged = "/profile/zotracer-research/codex/zotracer-research/";
  const personal = "/user/.codex/skills/zotracer-research/";
  for (const file of skill.files) {
    disk.set(staged + file.path, file.text);
    disk.set(personal + file.path, file.text);
  }
  const seen = [];
  options.onSkillChanged = async (id, bundle) => {
    seen.push([
      id,
      bundle.files[0].text,
      disk.has("/profile/zotracer-research/updates/skill.json"),
    ]);
    return true;
  };
  await service.checkSkills();
  await service.install("skill", { syncClients: false });
  assert.equal(disk.get(staged + "SKILL.md"), updated.files[0].text);
  assert.equal(disk.get(personal + "SKILL.md"), skill.files[0].text);
  assert.deepEqual(seen, []);
  publish("skill", { ...baseSkill, version: "1.3.0", skill: updated });
  await service.checkSkills();
  await service.install("skill");
  assert.equal(service.getState().skill.modified, true);
  await service.revert("skill");
  assert.equal(service.getState().skill.status, "restored");
  assert.deepEqual(seen, [
    ["zotracer-research", updated.files[0].text, true],
    ["zotracer-research", skill.files[0].text, false],
  ]);
});

test("catalog names, paths and metadata cannot escape the fixed skill feed", async () => {
  const f = await fixture();
  const id = "zotracer-sample";
  const goodPath = extra(f, id);
  const { manifest, download, source } = loadTS(
    "src/modules/researchUpdateFeed.ts",
    {
      Zotero: { getMainWindow: () => f.win },
    },
  );
  const meta = f.index.skills[id];
  for (const bad of [
    "zotracer-research",
    "zotracer-..",
    "zotracer-a--b",
    "zotracer-x/y",
    "zotracer-" + "u".repeat(70),
    "mcp",
    "__proto__",
    "constructor",
  ])
    assert.throws(() =>
      manifest(JSON.stringify({ ...f.index, skills: { [bad]: meta } })),
    );
  for (const suspect of [
    { ...meta, url: "https://example.com" },
    { ...meta, name: { zh: "\n", en: "A" } },
    { ...meta, description: { zh: "测试" } },
    { ...meta, sha256: "untrusted" },
  ])
    assert.throws(() =>
      manifest(JSON.stringify({ ...f.index, skills: { [id]: suspect } })),
    );
  const calls = [];
  f.win.fetch = async (url) => {
    calls.push(url);
    return Object.defineProperty(new Response("ok"), "url", { value: url });
  };
  const ac = new AbortController();
  for (const bad of [
    "skills/zotracer-research/1.0.0.json",
    "skills/../1.0.0.json",
    "skills/zotracer-x/01.0.0.json",
    "skills/zotracer-x/sub/1.0.0.json",
  ]) {
    await assert.rejects(download(bad, 10, ac.signal));
  }
  assert.equal(await download(goodPath, 10, ac.signal), "ok");
  assert.deepEqual(calls, [source + goodPath]);
});

test("refreshing the skill catalog preserves an earlier, separate MCP check after restart", async () => {
  const { service, create, clock, feed, index } = await fixture();
  await service.check();
  const first = service.getState();
  clock.now += 2000;
  delete index.components.mcp;
  feed.set("manifest.json", JSON.stringify(index));
  await service.checkSkills();
  assert.equal(service.getState().checkedAt, first.checkedAt);
  assert.equal(service.getState().mcp.latest, first.mcp.latest);
  const restored = create();
  await restored.ready;
  assert.equal(restored.getState().checkedAt, first.checkedAt);
  assert.equal(restored.getState().mcp.status, "available");
  await restored.install("mcp");
  assert.equal(restored.getState().mcp.version, first.mcp.latest);
});
