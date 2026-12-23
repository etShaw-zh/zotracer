const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");
const { buildRegistry } = require("../scripts/build-registry.mjs");
const { readCatalog } = require("../scripts/registry/catalog.mjs");
const {
  json,
  loadRegistry,
  pack,
  rulePack,
  rulePackV2,
  setup,
} = require("./helpers/registry-platform.cjs");

const journals = readCatalog().journals;
const catalog = pack({ journals });
const frontiers = JSON.parse(
  readFileSync("registry/adapters/frontiers-rss.json", "utf8"),
);
const springer = JSON.parse(
  readFileSync("registry/adapters/springer-rss.json", "utf8"),
);
const frontiersV2 = {
  ...frontiers,
  schemaVersion: 2,
  minEngineVersion: 2,
  version: 2,
};
const official = (id) =>
  journals.flatMap((j) => j.sources).find((s) => s.sourceId === id).officialUrl;
const frontierId = frontiers.bindings[0].sourceId;
const frontierUrl = official(frontierId);
const springerUrl = official("springer-10639-all");
const copy = globalThis.structuredClone;
test.before(loadRegistry);

function client() {
  const env = setup({ files: { bundled: json(catalog) } });
  env.remote = copy(catalog);
  env.rss = rulePack(catalog, [frontiers]);
  env.rssV2 = rulePackV2(catalog, [frontiersV2, springer]);
  return env;
}

test("publisher emits both independent indexes and keeps v2 templates out of v1", (t) => {
  const temp = fs.mkdtempSync(join(os.tmpdir(), "zotracer-v2-publish-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "registry");
  fs.cpSync("registry", root, { recursive: true });
  const file = join(root, "adapters/frontiers-rss.json");
  fs.writeFileSync(file, JSON.stringify(frontiersV2) + "\n");
  const outDir = join(temp, "site/registry");
  const history = join(temp, "history.json");
  buildRegistry({ root, outDir, history });
  const read = (path) =>
    JSON.parse(fs.readFileSync(join(outDir, path), "utf8"));
  const v1 = read("rss/manifest.json");
  const v1Payload = read(v1.file.path);
  assert.deepEqual(v1.versions, {});
  assert.deepEqual(v1Payload.rules, []);
  const v2 = read("rss/v2/manifest.json");
  assert.equal(v2.schemaVersion, 2);
  assert.equal(v2.minEngineVersion, 2);
  assert.equal(v2.journalsSha256, v1.journalsSha256);
  assert.deepEqual(Object.keys(v2.platforms), ["frontiers"]);
  const platform = v2.platforms.frontiers;
  assert.equal(platform.platform, "frontiers");
  assert.deepEqual(Object.keys(platform.versions), ["frontiers-rss"]);
  assert.equal(
    platform.file.path,
    "rss/v2/frontiers." + platform.file.sha256 + ".json",
  );
  const bytes = fs.readFileSync(join(outDir, platform.file.path));
  assert.equal(bytes.length, platform.file.bytes);
  const payload = JSON.parse(bytes.toString("utf8"));
  assert.equal(payload.platform, "frontiers");
  assert.equal(payload.journalsSha256, v1.journalsSha256);
  assert.equal(payload.rules.length, 1);
  assert.equal(payload.rules[0].schemaVersion, 2);
  assert.equal(payload.rules[0].minEngineVersion, 2);
  assert.equal(
    v1.versions["frontiers-rss"],
    undefined,
    "v1 must not expose a v2-only template",
  );

  const before = fs.readFileSync(join(outDir, "rss/v2/manifest.json"), "utf8");
  buildRegistry({ root, outDir, history, previous: history });
  assert.equal(
    fs.readFileSync(join(outDir, "rss/v2/manifest.json"), "utf8"),
    before,
  );
});

test("a v2 client validates per platform, caches records and keeps fallback withdrawals", async () => {
  const env = client();
  await env.registry.refresh("manual");
  assert.ok(env.files["rules-v2"]);
  const frontier = await env.registry.feedRule(frontierId, frontierUrl);
  assert.equal(frontier.version, 2);
  assert.equal(frontier.rule.schemaVersion, 2);
  const spring = await env.registry.feedRule("springer-10639-all", springerUrl);
  assert.equal(spring.version, 1);
  assert.equal(spring.adapterId, "springer-rss");
  assert.equal(
    await env.registry.feedRule(frontierId, frontierUrl + "?x=1"),
    null,
  );

  const broken = rulePackV2(catalog, [
    { ...frontiersV2, version: 3 },
    { ...springer, version: 2 },
  ]);
  broken.shards.springer = broken.shards.springer.replace(
    '"rules":',
    '"rules": ',
  );
  env.rssV2 = broken;
  env.advance(3600_000);
  await env.registry.refresh("manual");
  assert.equal(
    (await env.registry.feedRule(frontierId, frontierUrl)).version,
    3,
  );
  const retained = await env.registry.feedRule(
    "springer-10639-all",
    springerUrl,
  );
  assert.equal(retained.version, 1, "failed platform keeps its verified copy");

  const withdrawn = rulePackV2(
    catalog,
    [{ ...frontiersV2, version: 4 }],
    ["springer-rss"],
  );
  env.rssV2 = withdrawn;
  env.advance(3600_000);
  await env.registry.refresh("manual");
  assert.equal(
    (await env.registry.feedRule(frontierId, frontierUrl)).version,
    4,
  );
  assert.equal(
    await env.registry.feedRule("springer-10639-all", springerUrl),
    null,
    "merged withdrawal beats the retained platform copy",
  );

  const rollback = rulePackV2(catalog, [{ ...frontiersV2, version: 2 }]);
  env.rssV2 = rollback;
  env.advance(3600_000);
  await env.registry.refresh("manual");
  assert.equal(
    (await env.registry.feedRule(frontierId, frontierUrl)).version,
    4,
    "version regression is rejected",
  );
});

test("an invalid v2 index never disturbs v1 rules or the catalog snapshot", async () => {
  const env = client();
  env.rssV2 = { manifest: { broken: true }, shards: {} };
  await env.registry.refresh("manual");
  const frontier = await env.registry.feedRule(frontierId, frontierUrl);
  assert.equal(frontier.version, 1);
  assert.equal((await env.registry.snapshot("journals")).issue, undefined);
  env.v2Offline = true;
  env.rssV2 = rulePackV2(catalog, [frontiersV2]);
  env.advance(3600_000);
  await env.registry.refresh("manual");
  assert.equal(
    (await env.registry.feedRule(frontierId, frontierUrl)).version,
    1,
  );
});

const firstRule = ({ registry }) => registry.feedRule(frontierId, frontierUrl);
const otherRule = ({ registry }) => {
  const id = frontiers.bindings[1].sourceId;
  return registry.feedRule(id, official(id));
};
const springRule = ({ registry }) =>
  registry.feedRule("springer-10639-all", springerUrl);
const removed = {
  ...frontiers,
  version: 2,
  bindings: frontiers.bindings.slice(1),
};

test("a newer template vetoes stale bindings across protocols, restarts and rollback", async () => {
  for (const fromV2 of [false, true]) {
    const env = client();
    env.rssV2 = rulePackV2(catalog, [frontiers, springer]);
    await env.registry.refresh("manual");
    assert.equal((await firstRule(env)).version, 1);
    let notifications = 0;
    env.registry.onFeedRuleChange(
      frontierId,
      frontierUrl,
      () => notifications++,
    );
    if (fromV2) env.rssV2 = rulePackV2(catalog, [removed, springer]);
    else {
      env.rss = rulePack(catalog, [removed]);
      env.v2Offline = true;
    }
    await env.registry.refresh("manual");
    assert.equal(await firstRule(env), null);
    assert.equal(notifications, 1);
    assert.equal((await otherRule(env)).version, 2);
    assert.equal((await springRule(env)).version, 1);
    const restarted = setup({ files: env.files });
    assert.equal(await firstRule(restarted), null);
    assert.equal((await otherRule(restarted)).version, 2);
    const legacy = setup({
      files: { ...env.files, "rule-versions": undefined },
    });
    assert.equal(
      await firstRule(legacy),
      null,
      "derive the version from older cache envelopes",
    );
    assert.equal((await otherRule(legacy)).version, 2);
    const damaged = setup({
      files: { ...env.files, [fromV2 ? "rules-v2" : "rules"]: "broken" },
    });
    assert.equal(
      await firstRule(damaged),
      null,
      "the old protocol cannot revive a removed source after cache damage",
    );

    env.v2Offline = false;
    env.rss = rulePack(catalog, [frontiers]);
    env.rssV2 = rulePackV2(catalog, [frontiers, springer]);
    await env.registry.refresh("manual");
    assert.equal(await firstRule(env), null);
    assert.equal((await otherRule(env)).version, 2);
    const sameVersion = { ...frontiers, version: 2 };
    env.rss = rulePack(catalog, [sameVersion]);
    env.rssV2 = rulePackV2(catalog, [sameVersion, springer]);
    await env.registry.refresh("manual");
    assert.equal(
      await firstRule(env),
      null,
      "reinstating a binding requires a higher version",
    );
    const restored = { ...frontiers, version: 3 };
    if (fromV2) env.rss = rulePack(catalog, [restored]);
    else env.rssV2 = rulePackV2(catalog, [restored, springer]);
    await env.registry.refresh("manual");
    assert.equal((await firstRule(env)).version, 3);
    assert.equal(notifications, 2);
  }
});

test("a failed version write is recoverable from a verified cache and an invalid version record disables rules only", async () => {
  const env = client();
  env.rssV2 = rulePackV2(catalog, [frontiers, springer]);
  await env.registry.refresh("manual");
  const versions = env.files["rule-versions"];
  env.failWrite = "rule-versions";
  env.rssV2 = rulePackV2(catalog, [removed, springer]);
  await env.registry.refresh("manual");
  assert.equal(env.files["rule-versions"], versions);
  const offline = setup({ files: env.files });
  assert.equal(await firstRule(offline), null);
  assert.equal((await otherRule(offline)).version, 2);
  env.failWrite = undefined;
  env.rss = { manifest: {} };
  await env.registry.refresh("manual");
  assert.equal(JSON.parse(env.files["rule-versions"])[frontiers.id], 2);
  const broken = setup({
    files: { ...env.files, "rule-versions": json({ [frontiers.id]: -1 }) },
  });
  assert.equal(await firstRule(broken), null);
  assert.equal(await otherRule(broken), null);
  assert.equal((await broken.registry.snapshot("journals")).issue, undefined);
});

test("neither cache is usable without a valid withdrawal ledger, even if only v2 remains", async () => {
  const env = client();
  await env.registry.refresh("manual");
  for (const rules of [undefined, env.files.rules]) {
    const offline = setup({
      files: { ...env.files, rules, "rule-withdrawals": undefined },
    });
    assert.equal(await firstRule(offline), null);
    assert.equal(await springRule(offline), null);
    offline.remote = env.remote;
    offline.rss = env.rss;
    offline.rssV2 = env.rssV2;
    await offline.registry.refresh("manual");
    assert.equal(await firstRule(offline), null);
    assert.equal(offline.v2Calls.length, 0);
  }
});

test("unreadable v1 or one damaged v2 platform cannot disable independent cached platforms", async () => {
  const env = client();
  await env.registry.refresh("manual");
  const badV1 = setup({ files: { ...env.files, rules: "invalid" } });
  assert.equal((await firstRule(badV1)).version, 2);
  assert.equal((await springRule(badV1)).version, 1);
  for (const damage of [
    (r) => (r.text += "x"),
    (r) => (r.file.bytes = 0),
    (r) => (r.platform = "other"),
  ]) {
    const v2 = JSON.parse(env.files["rules-v2"]);
    damage(v2.records.frontiers);
    const offline = setup({
      files: { ...env.files, "rules-v2": json(v2) },
    });
    assert.equal((await springRule(offline)).version, 1);
    assert.equal(
      await firstRule(offline),
      null,
      "no fallback to a superseded template",
    );
  }
});

test("a failed v1 update does not block v2 downloads, withdrawals or offline use", async () => {
  const env = client();
  env.rss.text = "invalid";
  await env.registry.refresh("manual");
  assert.equal(env.files.rules, undefined);
  assert.equal((await firstRule(env)).version, 2);
  assert.equal((await springRule(setup({ files: env.files }))).version, 1);
  env.rss.manifest = { broken: true };
  env.rssV2 = rulePackV2(catalog, [springer], [frontiers.id]);
  await env.registry.refresh("manual");
  assert.equal(await firstRule(env), null);
  assert.equal(await firstRule(setup({ files: env.files })), null);
  assert.equal((await springRule(env)).version, 1);
});

test("v2 follows single-source removal and higher-version restoration with permanent withdrawals", (t) => {
  const temp = fs.mkdtempSync(join(os.tmpdir(), "zotracer-v2-release-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "registry");
  fs.cpSync("registry", root, { recursive: true });
  const outDir = join(temp, "site/registry");
  const history = join(temp, "history.json");
  const ruleFile = join(root, "adapters/frontiers-rss.json");
  const releaseFile = join(root, "rss-release.json");
  const release = JSON.parse(fs.readFileSync(releaseFile, "utf8"));
  const readV2 = () => {
    const index = JSON.parse(
      fs.readFileSync(join(outDir, "rss/v2/manifest.json"), "utf8"),
    );
    const entries = Object.fromEntries(
      Object.entries(index.platforms).map(([name, entry]) => [
        name,
        JSON.parse(fs.readFileSync(join(outDir, entry.file.path), "utf8")),
      ]),
    );
    return { index, entries };
  };
  buildRegistry({ root, outDir, history });
  let v2 = readV2();
  assert.equal(v2.entries.frontiers.rules[0].bindings.length, 5);

  fs.writeFileSync(releaseFile, JSON.stringify(release.slice(1)));
  assert.throws(
    () => buildRegistry({ root, outDir, history, previous: history }),
    /version/,
  );
  const rule = JSON.parse(fs.readFileSync(ruleFile, "utf8"));
  fs.writeFileSync(
    ruleFile,
    JSON.stringify({ ...rule, version: rule.version + 1 }) + "\n",
  );
  buildRegistry({ root, outDir, history, previous: history });
  v2 = readV2();
  assert.equal(v2.entries.frontiers.rules[0].version, 2);
  assert.equal(v2.entries.frontiers.rules[0].bindings.length, 4);

  fs.writeFileSync(releaseFile, JSON.stringify(release));
  assert.throws(
    () => buildRegistry({ root, outDir, history, previous: history }),
    /version/,
  );
  fs.writeFileSync(
    ruleFile,
    JSON.stringify({ ...rule, version: rule.version + 2 }) + "\n",
  );
  buildRegistry({ root, outDir, history, previous: history });
  v2 = readV2();
  assert.equal(v2.entries.frontiers.rules[0].version, 3);
  assert.equal(v2.entries.frontiers.rules[0].bindings.length, 5);

  fs.writeFileSync(releaseFile, JSON.stringify([]));
  fs.writeFileSync(
    ruleFile,
    JSON.stringify({
      ...rule,
      version: rule.version + 3,
      status: "withdrawn",
    }) + "\n",
  );
  buildRegistry({ root, outDir, history, previous: history });
  v2 = readV2();
  assert.deepEqual(Object.keys(v2.entries), []);
  assert.deepEqual(v2.index.withdrawn, ["frontiers-rss"]);
  const v1 = JSON.parse(
    fs.readFileSync(join(outDir, "rss/manifest.json"), "utf8"),
  );
  assert.deepEqual(v1.versions, {});
  assert.deepEqual(v1.withdrawn, ["frontiers-rss"]);
});
