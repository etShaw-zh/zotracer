const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { parse } = require("yaml");
const esbuild = require("esbuild");
const { structuredClone, TextEncoder, TextDecoder } = globalThis;
const day = 86400000;
const url = "https://zotracer.xiaojianjun.cn/registry/";
const json = (value) => JSON.stringify(value) + "\n";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fixture = (file) =>
  parse(
    fs
      .readFileSync("registry/fixtures/" + file + ".yaml", "utf8")
      .replaceAll(".example/", ".test/"),
  );
const data = {
  taxonomy: Object.fromEntries(
    ["disciplines", "topics", "tasks", "agents"].map((key) => [
      key,
      parse(fs.readFileSync("registry/taxonomy/" + key + ".yaml", "utf8")),
    ]),
  ),
  journals: [fixture("journals/example-education")],
  connectors: [fixture("connector")],
  skills: [fixture("skill")],
};
function pack(patch = {}, dayNumber = 1) {
  const shards = {},
    files = {};
  for (const [kind, items] of Object.entries({ ...data, ...patch })) {
    const text = (shards[kind] = json(items)),
      sha256 = sha(text);
    files[kind] = {
      path: "v1/" + kind + "." + sha256 + ".json",
      sha256,
      bytes: Buffer.byteLength(text),
    };
  }
  const identity = { schemaVersion: 1, minPluginVersion: "2.3.0", files };
  const generatedAt = new Date(Date.UTC(2026, 10, dayNumber)).toISOString();
  return {
    manifest: { ...identity, revision: sha(json(identity)), generatedAt },
    shards,
  };
}
const first = pack();
const next = pack({ skills: [{ ...data.skills[0], version: "2.0.0" }] }, 2);
const copy = structuredClone;
let createRegistry;
test.before(async () => {
  const { registryValidatorPlugin } = await import(
    "../scripts/registry/plugin.mjs"
  );
  const result = await esbuild.build({
    entryPoints: ["src/modules/registry.ts"],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "browser",
    target: "firefox115",
    plugins: [registryValidatorPlugin],
    logLevel: "silent",
  });
  const code = result.outputFiles[0].text;
  assert.doesNotMatch(code, /new Function\(|node:fs|publisher\.example/);
  const holder = { exports: {} };
  new Function("module", code)(holder);
  createRegistry = holder.exports.createRegistry;
});
function setup(options = {}) {
  const timers = new Set(),
    calls = [],
    files = { bundled: json(first), ...options.files };
  let now = Date.UTC(2026, 11, 1),
    auto = options.auto ?? true,
    changed;
  const env = {
    files,
    timers,
    calls,
    remote: copy(next),
    cancelled: false,
    advance: (ms) => {
      now += ms;
    },
    setAuto: (value) => {
      auto = value;
      changed?.();
    },
  };
  const platform = {
    version: "2.3.0",
    locale: () => "zh-CN",
    now: () => now,
    autoUpdate: () => auto,
    setTimer(fn, delay) {
      const timer = {
        delay,
        fire() {
          timers.delete(timer);
          fn();
        },
      };
      timers.add(timer);
      return () => timers.delete(timer);
    },
    observeAutoUpdate(fn) {
      changed = fn;
      return () => {
        changed = undefined;
      };
    },
    async read(key) {
      return files[key];
    },
    async write(key, value, active) {
      if (env.failWrite === key) throw Error("disk");
      if (active()) files[key] = value;
    },
    async fetch(address) {
      calls.push(address);
      if (env.offline) throw Error("private path /Users/example");
      await env.pause?.(address);
      const { manifest, shards } = env.remote;
      if (address === url + "manifest.json") return Buffer.from(json(manifest));
      const kind = Object.keys(manifest.files).find(
        (k) => address === url + manifest.files[k].path,
      );
      if (!kind) throw Error("unknown file");
      return Buffer.from(shards[kind]);
    },
    cancel() {
      env.cancelled = true;
    },
    digest: async (b) => sha(b),
    encode: (t) => new TextEncoder().encode(t),
    decode: (b) => new TextDecoder("utf8", { fatal: true }).decode(b),
  };
  env.registry = createRegistry(platform);
  return env;
}

test("local snapshots prefer validated cache then bundle, and hide installation metadata", async () => {
  const { registry: r, calls, files } = setup();
  const s = await r.snapshot("skills");
  assert.equal(s.origin, "bundled");
  assert.equal(s.checkedAt, null);
  assert.equal(s.entries[0].tasks[0].label, "学术写作");
  for (const field of ["license", "artifact", "minPluginVersion"])
    assert(!(field in s.entries[0]));
  assert.equal((await r.snapshot("journals")).entries[0].sources.length, 2);
  assert.deepEqual(calls, []);
  await r.refresh("manual");
  assert.equal(
    (await setup({ files }).registry.snapshot("skills")).origin,
    "cache",
  );
  const invalid = JSON.parse(files.cache);
  invalid.shards.skills = "[]";
  assert.equal(
    (
      await setup({ files: { cache: json(invalid) } }).registry.snapshot(
        "skills",
      )
    ).origin,
    "bundled",
  );
  const none = await setup({ files: { bundled: undefined } }).registry.snapshot(
    "skills",
  );
  assert.equal(none.origin, "none");
  const empty = await setup({
    files: { bundled: json(pack({ skills: [] })) },
  }).registry.snapshot("skills");
  assert.deepEqual(empty.entries, []);
});

test("a verified alias in a new catalog resolves a local subscription on recheck", async () => {
  const env = setup({ auto: false });
  const oldUrl = "https://publisher.test/earlier.xml";
  const Zotero = {
    Libraries: { getAll: () => [{ libraryID: 45, libraryType: "feed" }] },
    Feeds: { getAll: () => [{ libraryID: 45, url: oldUrl }] },
  };
  const { createJournalSources } = require("./helpers/sqlite.cjs").loadTS(
    "src/modules/journalSources.ts",
    { URL, Zotero },
  );
  const service = createJournalSources(env.registry);
  const view = await service.read();
  const filters = {
    disciplines: ["computer-science"],
    search: "教育技术学",
    status: "subscribed",
  };
  assert.equal(view.filter(filters).rows.length, 0);
  assert.equal(view.filter().counts.unsubscribed, 2);
  assert.deepEqual(env.calls, []);

  const updated = copy(data.journals[0]);
  updated.sources[0].aliases.push(oldUrl);
  env.remote = pack({ journals: [updated] }, 2);
  await env.registry.refresh("manual");
  const fresh = await service.read();
  const { rows } = fresh.filter(filters);
  assert.equal(fresh.origin, "remote");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].matches[0].libraryId, 45);
  assert.equal(rows[0].matches[0].via, "alias");
  assert.deepEqual(env.calls, [
    url + "manifest.json",
    url + env.remote.manifest.files.journals.path,
  ]);
  assert.equal(view.filter(filters).counts.unsubscribed, 2);
  env.registry.stop();
});

test("coalesced refresh, delta fetch, daily interval, manual checks and isolated listeners", async () => {
  const { registry: r, calls, advance } = setup();
  let count = 0;
  r.onChange(() => {
    throw Error("closed window");
  });
  const off = r.onChange(() => count++);
  await Promise.all([
    r.refresh("enter"),
    r.refresh("manual"),
    r.refresh("enter"),
  ]);
  assert.deepEqual(calls, [
    url + "manifest.json",
    url + next.manifest.files.skills.path,
  ]);
  const fresh = await r.snapshot("skills");
  assert.equal(fresh.origin, "remote");
  assert.equal(fresh.entries[0].version, "2.0.0");
  assert.equal(count, 1);
  off();
  advance(day - 1);
  await r.refresh("enter");
  assert.equal(calls.length, 2);
  advance(1);
  await r.refresh("enter");
  await r.refresh("manual");
  assert.deepEqual(calls.slice(2), [
    url + "manifest.json",
    url + "manifest.json",
  ]);
  assert.equal(count, 1);
  assert.notEqual((await r.snapshot("skills")).checkedAt, fresh.checkedAt);
});

test("automatic checks obey the preference, first due timer and teardown", async () => {
  const env = setup({ auto: false });
  const { registry: r, calls, timers } = env;
  await r.start();
  await r.refresh("enter");
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0);
  await r.refresh("manual");
  assert.equal(calls.length, 2);
  env.setAuto(true);
  await new Promise(setImmediate);
  assert.equal(timers.size, 1);
  assert.equal([...timers][0].delay, day);
  env.advance(day);
  [...timers][0].fire();
  await r.refresh("enter");
  assert.equal(calls.length, 3);
  env.setAuto(false);
  assert.equal(timers.size, 0);
  r.stop();
  env.setAuto(true);
  assert.equal(timers.size, 0);
  const fresh = setup();
  await fresh.registry.start();
  assert.equal(fresh.timers.size, 1);
  assert([...fresh.timers][0].delay < day);
  fresh.registry.stop();
});

test("failed checks preserve the last complete copy and notify without leaking exception text", async () => {
  const env = setup();
  const { registry: r, files } = env;
  await r.refresh("enter");
  const before = await r.snapshot("skills"),
    cache = files.cache;
  let changes = 0;
  r.onChange(() => changes++);
  env.offline = true;
  await r.refresh("manual");
  assert.deepEqual(await r.snapshot("skills"), { ...before, issue: "offline" });
  assert.equal(changes, 1);
  env.offline = false;
  env.remote = pack({ journals: [], skills: [] }, 3);
  env.remote.shards.skills = "{}";
  await r.refresh("manual");
  assert.deepEqual(await r.snapshot("skills"), { ...before, issue: "invalid" });
  assert.equal((await r.snapshot("journals")).entries.length, 1);
  env.remote = pack({ skills: [{ ...data.skills[0], version: "3.0.0" }] }, 3);
  env.failWrite = "cache";
  await r.refresh("manual");
  assert.equal(files.cache, cache);
  assert.deepEqual(await r.snapshot("skills"), {
    ...before,
    issue: "unavailable",
  });
  env.failWrite = null;
  await r.refresh("manual");
  assert.equal((await r.snapshot("skills")).issue, undefined);
});

test("incompatible indexes, foreign URLs, stale versions, malformed and inconsistent shards are rejected", async () => {
  const environment = setup(),
    { registry: r, calls } = environment;
  await r.refresh("enter");
  const before = await r.snapshot("skills");
  for (const [issue, mutate] of [
    ["incompatible", (m) => (m.schemaVersion = 2)],
    ["incompatible", (m) => (m.minPluginVersion = "2.10.0")],
    [
      "invalid",
      (m) => (m.files.skills.path = "https://elsewhere.test/payload"),
    ],
    ["invalid", (m) => (m.files.skills.path = "../skills.json")],
    ["invalid", (m) => (m.files.skills.bytes = 1)],
    ["invalid", (m) => delete m.files.taxonomy],
  ]) {
    environment.remote = copy(next);
    mutate(environment.remote.manifest);
    const count = calls.length;
    await r.refresh("manual");
    assert.equal(calls.length, count + 1);
    assert.deepEqual(await r.snapshot("skills"), { ...before, issue });
  }
  const skill = data.skills[0];
  for (const bad of [
    first,
    pack({ skills: [{ ...skill, tasks: ["unknown"] }] }, 3),
    pack({ skills: [{ ...skill, status: "pending" }] }, 3),
    pack({ skills: [{ ...skill, command: "no" }] }, 3),
    pack({ skills: [skill, skill] }, 3),
    pack({ skills: [{ ...skill, resourcePath: "../escape" }] }, 3),
    pack({ journals: [...data.journals, ...data.journals] }, 3),
  ]) {
    environment.remote = bad;
    await r.refresh("manual");
    assert.deepEqual(await r.snapshot("skills"), {
      ...before,
      issue: "invalid",
    });
  }
});

test("withdrawals survive bundle fallback and a newer release of older content", async () => {
  const env = setup(),
    { registry: r, files } = env;
  const { id, source, resourcePath } = data.skills[0];
  const withdrawn = {
    id,
    source,
    resourcePath,
    status: "withdrawn",
    statusReason: "Retired",
  };
  const journal = copy(data.journals[0]);
  const { sourceId, scope } = journal.sources[0];
  journal.sources[0] = {
    sourceId,
    scope,
    status: "withdrawn",
    statusReason: "Retired",
  };
  env.remote = pack({ skills: [withdrawn], journals: [journal] }, 2);
  await r.refresh("manual");
  assert(files.withdrawals);
  const fallback = setup({ files: { ...files, cache: "corrupt" } }).registry;
  for (const registry of [r, fallback]) {
    assert.deepEqual((await registry.snapshot("skills")).entries, [withdrawn]);
    assert.deepEqual(
      (await registry.snapshot("journals")).entries[0].sources[0],
      journal.sources[0],
    );
  }
  env.remote = pack({}, 3);
  await r.refresh("manual");
  assert.deepEqual((await r.snapshot("skills")).entries, [withdrawn]);
  assert.equal(
    (await r.snapshot("journals")).entries[0].sources[0].officialUrl,
    undefined,
  );
});

test("a late response after shutdown cannot write or notify", async () => {
  const env = setup(),
    { registry: r, files } = env;
  let released, started;
  const pending = new Promise((resolve) => (started = resolve));
  env.pause = async () => {
    started();
    await new Promise((resolve) => (released = resolve));
  };
  let changes = 0;
  r.onChange(() => changes++);
  const work = r.refresh("manual");
  await pending;
  r.stop();
  released();
  await work;
  assert(env.cancelled);
  assert.equal(changes, 0);
  assert.equal(files.cache, undefined);
  assert.equal(env.calls.length, 1);
});

test("a corrupt withdrawal record cannot be silently discarded by a refresh", async () => {
  const env = setup({ files: { withdrawals: "corrupt" } });
  await env.registry.refresh("manual");
  assert.equal((await env.registry.snapshot("skills")).origin, "none");
  assert.equal(env.files.withdrawals, "corrupt");
  assert.equal(env.files.cache, undefined);
});

test("a bundled withdrawal survives a plugin downgrade without a network check", async () => {
  const { id, source, resourcePath } = data.skills[0];
  const retired = {
    id,
    source,
    resourcePath,
    status: "withdrawn",
    statusReason: "Removed",
  };
  const env = setup({
    auto: false,
    files: { bundled: json(pack({ skills: [retired] }, 3)) },
  });
  await env.registry.start();
  assert.deepEqual(env.calls, []);
  env.registry.stop();
  const old = setup({
    auto: false,
    files: { ...env.files, bundled: json(first) },
  });
  assert.deepEqual((await old.registry.snapshot("skills")).entries, [retired]);
});

test("disabling automatic checks during a request prevents the next automatic download", async () => {
  const env = setup();
  await env.registry.start();
  env.pause = async () => env.setAuto(false);
  await env.registry.refresh("enter");
  assert.equal(env.calls.length, 1);
  assert.equal(env.files.cache, undefined);
  assert.equal((await env.registry.snapshot("skills")).issue, undefined);
  await env.registry.refresh("manual");
  assert.equal((await env.registry.snapshot("skills")).origin, "remote");
});

test("a failed safety record write still hides the withdrawn recommendation in memory", async () => {
  const env = setup();
  const { id, source, resourcePath } = data.skills[0];
  const withdrawn = {
    id,
    source,
    resourcePath,
    status: "withdrawn",
    statusReason: "Retired",
  };
  env.remote = pack({ skills: [withdrawn] }, 2);
  env.failWrite = "withdrawals";
  await env.registry.refresh("manual");
  const state = await env.registry.snapshot("skills");
  assert.equal(state.issue, "unavailable");
  assert.equal(state.revision, first.manifest.revision);
  assert.deepEqual(state.entries, [withdrawn]);
  assert.equal(env.files.cache, undefined);
});

test("a first-time download verifies every byte and preserves data across a partial outage", async () => {
  const env = setup({ files: { bundled: undefined } });
  await env.registry.refresh("manual");
  assert.equal(env.calls.length, 5);
  const old = await env.registry.snapshot("skills");
  const oldCache = env.files.cache;
  env.remote = pack(
    { journals: [], skills: [{ ...data.skills[0], version: "3.0.0" }] },
    4,
  );
  env.remote.shards.skills = env.remote.shards.skills.replace("3.0.0", "4.0.0");
  await env.registry.refresh("manual");
  assert.deepEqual(await env.registry.snapshot("skills"), {
    ...old,
    issue: "invalid",
  });
  assert.equal(env.files.cache, oldCache);
  assert.equal((await env.registry.snapshot("journals")).entries.length, 1);
  const other = await env.registry.snapshot("skills");
  other.entries[0].tasks[0].label = "local edit";
  assert.deepEqual(
    (await env.registry.snapshot("skills")).entries,
    old.entries,
  );
});
