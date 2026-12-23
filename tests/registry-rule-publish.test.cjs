const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const {
  buildPilotRules,
  buildRegistry,
  bundledRegistry,
} = require("../scripts/build-registry.mjs");

const sha = (data) => createHash("sha256").update(data).digest("hex");
const read = (path) => JSON.parse(fs.readFileSync(path, "utf8"));
const write = (path, value) =>
  fs.writeFileSync(path, JSON.stringify(value) + "\n");

function site(t) {
  const temp = fs.mkdtempSync(join(os.tmpdir(), "zt-rss-pages-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "registry");
  const outDir = join(temp, "site/registry");
  const history = join(temp, "history.json");
  fs.cpSync("registry", root, { recursive: true });
  const file = join(root, "adapters/frontiers-rss.json");
  const rule = read(file);
  const update = (patch) => write(file, { ...rule, ...patch });
  const run = (day = 1, options = {}) => {
    const now = new Date(Date.UTC(2026, 11, day));
    const catalog = buildRegistry({
      root,
      outDir,
      history,
      now,
      previous: fs.existsSync(history) ? history : undefined,
      ...options,
    });
    const rss = read(join(outDir, "rss/manifest.json"));
    const bytes = fs.readFileSync(join(outDir, rss.file.path));
    const data = JSON.parse(bytes);
    assert.equal(rss.file.path, "rss/rules." + sha(bytes) + ".json");
    assert.equal(bytes.length, rss.file.bytes);
    assert.equal(sha(bytes), rss.file.sha256);
    assert.equal(rss.journalsSha256, catalog.files.journals.sha256);
    assert.equal(data.journalsSha256, rss.journalsSha256);
    assert.deepEqual(
      rss.versions,
      Object.fromEntries(data.rules.map((r) => [r.id, r.version])),
    );
    return { catalog, rss, data };
  };
  const release = join(root, "rss-release.json");
  return { root, outDir, history, file, rule, run, update, release };
}

test("the pilot can exercise all reviewed rules without publishing held feeds", (t) => {
  const { root, outDir, history, run, rule, release } = site(t);
  const { shards, manifest } = bundledRegistry(root);
  const journals = JSON.parse(shards.journals);
  const hash = manifest.files.journals.sha256;
  const pilot = buildPilotRules(root, journals, hash);
  assert.equal(pilot.manifest.journalsSha256, hash);
  assert.equal(sha(pilot.text), pilot.manifest.file.sha256);
  assert.deepEqual(JSON.parse(pilot.text).rules, [
    rule,
    read(join(root, "adapters/springer-rss.json")),
  ]);
  assert.equal(fs.existsSync(outDir), false);
  assert.equal(fs.existsSync(history), false);
  assert.throws(() => buildPilotRules(root, journals, "0".repeat(64)));

  const { data } = run();
  const ids = data.rules.flatMap((r) => r.bindings.map((b) => b.sourceId));
  assert.deepEqual(ids.sort(), read(release).sort());
  assert.deepEqual(ids, [
    "frontiers-in-artificial-intelligence-all",
    "frontiers-in-computer-science-all",
    "frontiers-in-psychology-all",
    "frontiers-in-robotics-and-ai-all",
    "frontiers-in-virtual-reality-all",
  ]);
  assert.ok(journals.some((j) => j.journalId === "springer-10639"));
});

test("Pages rejects missing, malformed, duplicate and unbound release entries before writing", (t) => {
  const { release, run, history, outDir } = site(t);
  const [id] = read(release);
  fs.unlinkSync(release);
  assert.throws(() => run(), /rss-release/);
  for (const value of [
    null,
    {},
    [id, id],
    [id, 1],
    ["npj-science-of-learning-all"],
  ]) {
    write(release, value);
    assert.throws(() => run(), /rss-release/);
  }
  assert.equal(fs.existsSync(outDir), false);
  assert.equal(fs.existsSync(history), false);
});

test("both PR and deployment history require versioned binding changes and explicit retirement", (t) => {
  const { root, release, rule, update, run } = site(t);
  const baseRoot = root + "-base";
  fs.cpSync(root, baseRoot, { recursive: true });
  const pr = { previous: undefined, baseRoot };
  const ids = read(release);
  run();
  write(release, ids.slice(1));
  assert.throws(() => run(2), /version/);
  assert.throws(() => run(2, pr), /version/);
  update({ version: rule.version + 1 });
  const { data } = run(2, { baseRoot });
  assert.deepEqual(
    data.rules[0].bindings,
    rule.bindings.filter((b) => b.sourceId !== ids[0]),
  );
  write(release, ids);
  assert.throws(() => run(3), /version/);
  write(release, []);
  assert.throws(() => run(3), /removed without withdrawal/);
  assert.throws(() => run(3, pr), /removed without withdrawal/);
});

test("a legacy PR base still protects every template, including unpublished bindings and examples", (t) => {
  const { root, run, release } = site(t);
  const baseRoot = root + "-base";
  fs.cpSync(root, baseRoot, { recursive: true });
  fs.unlinkSync(join(baseRoot, "rss-release.json"));
  const pr = { previous: undefined, baseRoot };
  const [hidden, ...ids] = read(release);
  write(release, ids);
  run(1, pr);
  const other = join(root, "adapters/springer-rss.json");
  const springer = read(other);
  write(other, { ...springer, maintainer: "another" });
  assert.throws(() => run(2, pr), /version/);
  assert.throws(() => run(2), /version/);
  write(other, springer);
  const codes = join(root, "fixtures/adapters/frontiers-codes.json");
  write(codes, { ...read(codes), [hidden]: "wrong" });
  assert.throws(() => run(2), /reviewed DOI/);
});

test("a pre-list RSS deployment cannot silently lose a published template", (t) => {
  const { release, history, run } = site(t);
  const ids = read(release);
  write(release, [...ids, "springer-10639-all"]);
  run();
  const { checksum, ...legacy } = read(history);
  delete legacy.rss.reviewed;
  write(history, { ...legacy, checksum: sha(JSON.stringify(legacy) + "\n") });
  write(release, ids);
  assert.throws(() => run(2), /springer-rss removed without withdrawal/);
});

test("RSS updates are independent of v1 and tools, but change with the journals digest", (t) => {
  const { root, outDir, run, rule, update } = site(t);
  const a = run();
  assert.deepEqual(
    a.catalog,
    bundledRegistry(root, new Date(a.catalog.generatedAt)).manifest,
  );
  assert.deepEqual(a.data.rules, [rule]);
  assert.deepEqual(fs.readdirSync(join(outDir, "rss")).sort(), [
    "manifest.json",
    a.rss.file.path.slice(4),
    "v2",
  ]);
  assert.doesNotMatch(JSON.stringify(a.data), /https?:|<rss|\.xml|discovery/);
  const fields = { ...rule.fields };
  delete fields.abstract;
  update({ version: rule.version + 1, fields });
  const b = run(2);
  assert.deepEqual(b.catalog, a.catalog);
  assert.notEqual(b.rss.file.sha256, a.rss.file.sha256);
  const skill = fs
    .readFileSync(join(root, "fixtures/skill.yaml"), "utf8")
    .replaceAll(".example/", ".test/");
  fs.writeFileSync(
    join(root, "skills", require("yaml").parse(skill).id + ".yaml"),
    skill,
  );
  const c = run(3);
  assert.deepEqual(c.rss, b.rss);
  assert.notEqual(c.catalog.revision, b.catalog.revision);
  const journal = join(
    root,
    "journals/frontiers/frontiers-in-computer-science.yaml",
  );
  fs.appendFileSync(journal, "\naliases: [New alias]\n");
  const d = run(4);
  assert.notEqual(d.rss.file.sha256, c.rss.file.sha256);
  assert.deepEqual(d.rss.versions, c.rss.versions);
});

test("a previous v1 deployment upgrades without resetting history and retains RSS shards for seven days", (t) => {
  const { outDir, history, rule, update, run } = site(t);
  const a = run();
  const { manifest, catalog, retained } = read(history);
  const legacy = { manifest, catalog, retained };
  write(history, { ...legacy, checksum: sha(JSON.stringify(legacy) + "\n") });
  assert.deepEqual(run(2).catalog, a.catalog);
  update({ version: rule.version + 1 });
  fs.rmSync(outDir, { recursive: true });
  const b = run(3);
  const old = join(outDir, a.rss.file.path);
  assert.deepEqual(read(old), a.data);
  fs.rmSync(outDir, { recursive: true });
  assert.deepEqual(run(9).rss, b.rss);
  assert.deepEqual(read(old), a.data);
  assert.deepEqual(run(10).rss, b.rss);
  assert.equal(fs.existsSync(old), false);
  const { checksum, ...bad } = read(history);
  const missing = { ...bad };
  delete missing.rss;
  write(history, { ...missing, checksum });
  assert.throws(() => run(11), /history/);
  // Even with a consistent outer checksum, a mixed RSS index and payload
  // must not become the reference point for the next upload.
  bad.rss.payload = a.data;
  write(history, { ...bad, checksum: sha(JSON.stringify(bad) + "\n") });
  assert.throws(() => run(11), /RSS rules do not match/);
});

test("PR and Pages checks keep withdrawals permanent and omit withdrawn bodies from the active RSS shard", (t) => {
  const { root, outDir, run, rule, update, file, release } = site(t);
  const a = run();
  update({ status: "withdrawn", version: rule.version + 1 });
  assert.throws(() => run(2), /rss-release/);
  write(release, []);
  const b = run(2);
  assert.deepEqual(b.rss.withdrawn, [rule.id]);
  assert.deepEqual(b.catalog, a.catalog);
  assert.equal(b.rss.versions[rule.id], undefined);
  assert.equal(
    b.data.rules.some((r) => r.id === rule.id),
    false,
  );
  const baseRoot = root + "-base";
  fs.cpSync(root, baseRoot, { recursive: true });
  update({ version: rule.version + 2 });
  assert.throws(() => run(3), /withdrawn|retired/);
  assert.throws(
    () => run(3, { previous: undefined, baseRoot }),
    /withdrawn|retired/,
  );
  fs.unlinkSync(file);
  assert.throws(() => run(3), /withdrawn|retired|removed/);
  assert.deepEqual(read(join(outDir, "rss/manifest.json")), b.rss);
});

test("invalid template changes, missed version bumps, missing evidence and broken examples fail before publishing", (t) => {
  const { outDir, history, run, rule, update, file } = site(t);
  const a = run();
  const saved = read(history);
  fs.unlinkSync(file);
  assert.throws(() => run(2), /removed|withdrawn/);
  fs.writeFileSync(file, Buffer.alloc(8 * 1024 * 1024 + 1));
  assert.throws(() => run(2), /bounded regular file/);
  update({ fields: { date: rule.fields.date } });
  assert.throws(() => run(2), /version/);
  const binding = rule.bindings[0];
  for (const patch of [
    { minEngineVersion: 2 },
    { evidence: "missing" },
    { bindings: [binding, binding] },
    { bindings: [{ ...binding, parameters: { journalCode: "fother" } }] },
    { bindings: [{ ...binding, sourceId: "frontiers-in-unknown-all" }] },
    {
      bindings: [
        {
          ...binding,
          exception: {
            example: "frontiers-issue",
            date: {
              from: "item.pubDate",
              meaning: "issue",
              transform: "publication-day",
            },
          },
        },
      ],
    },
    { script: "no" },
  ]) {
    update({ version: rule.version + 1, ...patch });
    assert.throws(() => run(2));
  }
  assert.deepEqual(read(join(outDir, "rss/manifest.json")), a.rss);
  assert.deepEqual(read(history), saved);
  update({ version: rule.version + 1 });
  run(2);
  update({});
  assert.throws(() => run(3), /version/);
  assert.deepEqual(read(join(outDir, "manifest.json")), a.catalog);
  assert.deepEqual(read(history).catalog, saved.catalog);
});
