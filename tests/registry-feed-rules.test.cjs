const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { readCatalog } = require("../scripts/registry/catalog.mjs");
const { normalizeFeed } = require("../src/modules/feeds/normalize.ts");
const {
  data,
  json,
  loadRegistry,
  pack,
  rulePack,
  setup,
  url,
} = require("./helpers/registry-platform.cjs");

const { journals } = readCatalog();
const catalog = pack({ journals });
const frontiers = require("../registry/adapters/frontiers-rss.json");
const springer = require("../registry/adapters/springer-rss.json");
const templates = [frontiers, springer];
const sourceId = frontiers.bindings[0].sourceId;
const official = (id) =>
  journals.flatMap((j) => j.sources).find((s) => s.sourceId === id).officialUrl;
const address = official(sourceId);
const front = (env) => env.registry.feedRule(sourceId, address);
const check = (env) => env.registry.refresh("manual");
const hour = 3600_000;
const copy = globalThis.structuredClone;
test.before(loadRegistry);

function retirement() {
  const changed = copy(journals);
  const journal = changed.find((j) =>
    j.sources.some((s) => s.sourceId === sourceId),
  );
  journal.sources = [
    { sourceId, scope: "all", status: "withdrawn", statusReason: "Retired" },
  ];
  return pack({ journals: changed }, 2);
}

function client(files, auto = true) {
  const env = setup({ files: { bundled: json(catalog), ...files }, auto });
  env.remote = copy(catalog);
  env.rss = rulePack(catalog, templates);
  return env;
}

test("the new client consumes the generated RSS release while v1 stays independent", async (t) => {
  const { mkdtempSync, rmSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const { buildRegistry } = require("../scripts/build-registry.mjs");
  const outDir = mkdtempSync(join(tmpdir(), "registry-client-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const manifest = buildRegistry({
    outDir,
    history: join(outDir, "history.json"),
  });
  assert.deepEqual(Object.keys(manifest.files).sort(), [
    "connectors",
    "journals",
    "skills",
    "taxonomy",
  ]);
  const read = (path) => readFileSync(join(outDir, path), "utf8");
  const env = client();
  env.remote = {
    manifest,
    shards: Object.fromEntries(
      Object.entries(manifest.files).map(([k, f]) => [k, read(f.path)]),
    ),
  };
  const index = JSON.parse(read("rss/manifest.json"));
  env.rss = { manifest: index, text: read(index.file.path) };
  await check(env);
  assert.equal((await env.registry.snapshot("journals")).issue, undefined);
  const selected = await front(env);
  const xml = readFileSync("services/feeds/fixtures/frontiers.xml", "utf8");
  assert.ok(normalizeFeed(selected.source, xml, selected.rule));
  assert.equal(await env.registry.feedRule(sourceId, address + "?query"), null);
  assert.equal(await env.registry.feedRule("unknown", address), null);
  selected.rule.fields.date.from = "altered";
  selected.source.url = "changed";
  assert.equal((await front(env)).source.url, address);
  assert.equal((await front(env)).rule.fields.date.from, "item.pubdate");
});

test("only an effective rule change notifies the open source, including withdrawal before a broken download", async () => {
  const env = client();
  await env.registry.start();
  let called = 0;
  const off = env.registry.onFeedRuleChange(sourceId, address, () => called++);
  const wrong = env.registry.onFeedRuleChange(
    sourceId,
    address + "?other",
    () => (called += 100),
  );
  await check(env);
  assert.equal(called, 1);
  await check(env);
  const springer2 = { ...springer, version: 2 };
  env.rss = rulePack(catalog, [frontiers, springer2]);
  await check(env);
  assert.equal(called, 1);
  env.rss = rulePack(catalog, [{ ...frontiers, version: 2 }, springer]);
  await check(env);
  assert.equal(
    called,
    1,
    "a v1 batch containing a rollback is rejected as a whole",
  );
  env.rss = rulePack(catalog, [{ ...frontiers, version: 2 }, springer2]);
  await check(env);
  assert.equal(called, 2);
  env.rss = rulePack(catalog, [springer2], [frontiers.id]);
  env.rss.text = "broken";
  let atDownload;
  env.pauseRules = async (url) => {
    if (url.endsWith(env.rss.manifest.file.path)) atDownload = called;
  };
  await check(env);
  assert.equal(atDownload, 3);
  assert.equal(called, 3);
  assert.equal(await front(env), null);
  off();
  wrong();
  env.registry.stop();
});

test("rules follow manual and automatic checks, coalesce, and reuse bytes on tool-only changes", async () => {
  const env = client(undefined, false);
  const r = env.registry;
  await r.start();
  await r.refresh("enter");
  assert.equal(await front(env), null);
  assert.deepEqual(env.ruleCalls, []);
  await Promise.all([check(env), check(env)]);
  const file = env.rss.manifest.file;
  assert.deepEqual(env.ruleCalls, [
    { address: url + "rss/manifest.json", limit: 65536 },
    { address: url + file.path, limit: file.bytes },
  ]);
  assert.equal((await front(env)).version, 1);
  env.setAuto(true);
  env.advance(24 * hour - 1);
  await r.refresh("enter");
  assert.equal(env.ruleCalls.length, 2);
  env.advance(1);
  env.rss = rulePack(catalog, [{ ...frontiers, version: 2 }, springer]);
  await r.refresh("enter");
  assert.equal((await front(env)).version, 2);
  assert.equal(env.calls.length, 2);
  env.remote = pack(
    { journals, skills: [{ ...data.skills[0], version: "4.1.0" }] },
    2,
  );
  await check(env);
  assert.equal(env.ruleCalls.length, 5);
  assert.equal((await front(env)).version, 2);
  const offline = client(env.files);
  offline.advance(24 * hour);
  assert.equal((await front(offline)).version, 2);
  await offline.registry.refresh("enter");
  assert.deepEqual(offline.ruleCalls, []);
  // The default test clock predates the cache. A clock rollback must not
  // leave an indefinitely fresh snapshot.
  const earlier = client(env.files);
  earlier.rss = env.rss;
  earlier.remote = env.remote;
  await earlier.registry.refresh("enter");
  assert.equal(earlier.ruleCalls.length, 1);
  r.stop();
  assert.equal(await front(env), null);
});

test("neither arrival order mixes journals with a rule for another digest", async () => {
  const changed = copy(journals);
  changed[0].classificationBasis += " Updated.";
  const next = pack({ journals: changed }, 2);
  const newer = rulePack(next, [{ ...frontiers, version: 2 }, springer]);
  for (const rulesFirst of [true, false]) {
    const env = client();
    await check(env);
    const previous = env.files.rules;
    if (rulesFirst) env.rss = newer;
    else env.remote = next;
    await check(env);
    assert.equal((await front(env))?.version, rulesFirst ? 1 : undefined);
    assert.equal(env.files.rules, previous);
    assert.equal(
      (await client(env.files).registry.feedRule(sourceId, address))?.version,
      rulesFirst ? 1 : undefined,
    );
    assert.equal((await env.registry.snapshot("journals")).issue, undefined);
    env.remote = next;
    env.rss = newer;
    env.advance(hour);
    await env.registry.refresh("enter");
    assert.equal((await front(env)).version, 2);
  }
});

test("invalid releases never replace a compatible copy or contaminate catalog issues", async () => {
  const env = client();
  await check(env);
  const previous = env.files.rules;
  for (const mutate of [
    (p) => (p.manifest.schemaVersion = 2),
    (p) => (p.manifest.versions[frontiers.id] = 1),
    (p) => (p.manifest.file.path = "rss/../untrusted.json"),
    (p) => (p.manifest.file.bytes = 8388609),
    (p) => p.manifest.file.bytes++,
    (p) => (p.manifest.withdrawn = [frontiers.id]),
    (p) => (p.manifest.generatedAt = "not a time"),
    (p) => (p.manifest.extra = "a".repeat(65536)),
    (p) => (p.text = p.text.replace("fcomp", "wrong")),
  ]) {
    env.rss = rulePack(catalog, [{ ...frontiers, version: 2 }, springer]);
    mutate(env.rss);
    await check(env);
    assert.equal(env.files.rules, previous);
    assert.equal((await front(env)).version, 1);
  }
  for (const mutate of [
    (r) => (r.minEngineVersion = 2),
    (r) => (r.bindings[0].parameters.journalId = "10640"),
    (r) => (r.bindings[0].sourceId = sourceId),
    (r) => (r.bindings[0].url = address),
    (r) => (r.fields.date.transform = "script"),
    (r) => (r.bindings = []),
  ]) {
    const bad = copy(springer);
    mutate(bad);
    env.rss = rulePack(catalog, [{ ...frontiers, version: 2 }, bad]);
    await check(env);
    assert.equal(env.files.rules, previous);
    assert.equal((await front(env)).version, 1);
  }
  assert.equal((await env.registry.snapshot("skills")).issue, undefined);
  assert.equal((await env.registry.snapshot("journals")).issue, undefined);
  assert.equal(
    await front(
      client({ ...env.files, rules: previous.replace("fcomp", "other") }),
    ),
    null,
  );
});

test("a failed rule write preserves the old batch, retries hourly and never blocks catalog access", async () => {
  const env = client();
  await env.registry.start();
  await check(env);
  env.rss = rulePack(catalog, [{ ...frontiers, version: 2 }, springer]);
  env.failWrite = "rules";
  await check(env);
  assert.equal((await front(env)).version, 1);
  assert.equal((await front(client(env.files))).version, 1);
  assert.equal([...env.timers][0].delay, hour);
  env.failWrite = undefined;
  env.advance(hour);
  await env.registry.refresh("enter");
  assert.equal((await front(env)).version, 2);
  env.rulesOffline = true;
  env.remote = pack({ journals, skills: [] }, 2);
  await check(env);
  assert.deepEqual((await env.registry.snapshot("skills")).entries, []);
  assert.equal((await front(env)).version, 2);
  env.registry.stop();
});

test("a validated withdrawal precedes payload failures, catalog skew, offline fallback and rollback", async () => {
  for (const skew of [false, true]) {
    const env = client();
    await check(env);
    const old = env.files.rules;
    env.rss = rulePack(skew ? pack() : catalog, [springer], [frontiers.id]);
    env.rss.text = "broken";
    await check(env);
    assert.equal(await front(env), null);
    const restored = client({ ...env.files, rules: old, cache: "corrupt" });
    assert.equal(await front(restored), null);
    const otherId = springer.bindings[0].sourceId;
    assert.equal(
      (await restored.registry.feedRule(otherId, official(otherId))).version,
      1,
    );
    await check(restored);
    assert.equal(await front(restored), null);
    const damaged = client({ ...env.files, "rule-withdrawals": "unreadable" });
    await check(damaged);
    assert.equal(await front(damaged), null);
    assert.equal((await damaged.registry.snapshot("skills")).issue, undefined);
  }
});

test("a retired v1 source always vetoes an older cached binding", async () => {
  const env = client();
  await check(env);
  env.remote = retirement();
  env.rulesOffline = true;
  await check(env);
  assert.equal(await front(env), null);
  assert.ok(env.files.withdrawals);
  const restored = client({ ...env.files, cache: "corrupt" });
  assert.equal(await front(restored), null);
  await check(restored);
  assert.equal(await front(restored), null);
});

test("shutdown or disabling automatic checks stops an unfinished rule download", async () => {
  for (const stop of [true, false]) {
    const env = client();
    env.pauseRules = async (path) => {
      if (path.endsWith(env.rss.manifest.file.path)) {
        if (stop) env.registry.stop();
        else env.setAuto(false);
      }
    };
    await env.registry.refresh("enter");
    assert.equal(env.files.rules, undefined);
    assert.equal(await front(env), null);
    assert.equal((await env.registry.snapshot("journals")).origin, "remote");
  }
});

test("catalog clients can finish while a coalesced RSS check is still pending", async () => {
  const env = client();
  const blocked = Promise.withResolvers();
  env.pauseRules = () => blocked.promise;
  let catalogDone = false,
    rulesDone = false;
  const catalogOnly = env.registry.refresh("manual", "catalog").then(() => {
    catalogDone = true;
  });
  const full = check(env).then(() => {
    rulesDone = true;
  });
  try {
    await new Promise(setImmediate);
    assert.equal(catalogDone, true);
    assert.equal(rulesDone, false);
    assert.equal((await env.registry.snapshot("skills")).origin, "remote");
    assert.equal(env.ruleCalls.length, 1);
  } finally {
    blocked.resolve();
    await Promise.all([catalogOnly, full]);
  }
  assert.equal(env.calls.length, 1);
  assert.ok(await front(env));
});

test("a failed v1 ledger write still prevents offline reuse of a withdrawn source", async () => {
  const env = client();
  await check(env);
  env.remote = retirement();
  env.rulesOffline = true;
  env.failWrite = "withdrawals";
  await check(env);
  assert.equal(await front(env), null);
  const restored = client(env.files, false);
  assert.equal(await front(restored), null);
  await check(restored);
  assert.equal(await front(restored), null);
});

test("a failed template ledger write leaves a recoverable veto, even on first check", async () => {
  for (const fresh of [true, false]) {
    const env = client();
    if (!fresh) await check(env);
    env.rss = rulePack(catalog, [springer], [frontiers.id]);
    env.failWrite = "rule-withdrawals";
    await check(env);
    assert.equal(await front(env), null);
    const restored = client(env.files);
    assert.equal(await front(restored), null);
    await check(restored);
    assert.equal(await front(restored), null);
    const id = springer.bindings[0].sourceId;
    assert.ok(await restored.registry.feedRule(id, official(id)));
  }
});

test("a damaged local batch is repairable, but a missing or damaged safety file fails closed", async () => {
  const env = client();
  await check(env);
  const repair = client({ ...env.files, rules: "corrupt" });
  assert.equal(await front(repair), null);
  await check(repair);
  assert.ok(await front(repair));
  for (const record of [
    undefined,
    "invalid",
    "{}",
    '{"adapters":[],"sources":[null]}',
  ]) {
    const blocked = client({ ...env.files, "rule-withdrawals": record });
    await check(blocked);
    assert.equal(await front(blocked), null);
    assert.equal((await blocked.registry.snapshot("skills")).issue, undefined);
  }
});

test("a restored journal digest can reuse its verified cache during an RSS outage", async () => {
  const env = client();
  await check(env);
  const changed = copy(journals);
  changed[0].classificationBasis += " Updated.";
  env.remote = pack({ journals: changed }, 2);
  env.rulesOffline = true;
  await check(env);
  const restart = client(env.files);
  assert.equal(await front(restart), null);
  restart.remote = pack({ journals }, 3);
  restart.rulesOffline = true;
  await check(restart);
  assert.ok(await front(restart));
});

test("a later v1 check can finish during a paused RSS download and veto that download", async () => {
  const env = client();
  const started = Promise.withResolvers(),
    finish = Promise.withResolvers();
  env.pauseRules = async (url) => {
    if (url.endsWith(env.rss.manifest.file.path)) {
      started.resolve();
      await finish.promise;
    }
  };
  const work = check(env);
  await started.promise;
  const changed = copy(journals);
  changed[0].classificationBasis += " Changed during download.";
  env.remote = pack({ journals: changed }, 2);
  try {
    await env.registry.refresh("manual", "catalog");
    assert.equal(
      (await env.registry.snapshot("journals")).revision,
      env.remote.manifest.revision,
    );
  } finally {
    finish.resolve();
    await work;
  }
  assert.equal(await front(env), null);
  assert.equal(env.files.rules, undefined);
});

test("shutdown during an accepted withdrawal finishes the safety record only", async () => {
  for (const key of ["withdrawals", "rule-withdrawals"]) {
    const env = client();
    await check(env);
    const { cache, rules } = env.files;
    if (key === "withdrawals") env.remote = retirement();
    else env.rss = rulePack(catalog, [springer], [frontiers.id]);
    env.beforeMove = (name) => {
      if (name === key) env.registry.stop();
    };
    await check(env);
    assert.ok(env.cancelled);
    assert.equal(env.files.cache, cache);
    assert.equal(env.files.rules, rules);
    assert.equal(await front(client(env.files, false)), null);
  }
});
