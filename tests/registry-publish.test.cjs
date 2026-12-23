const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const YAML = require("yaml");

const source = path.resolve(__dirname, "../registry");
const pipeline = () => import("../scripts/build-registry.mjs");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const start = Date.parse("2026-12-01T00:00:00Z");
const day = 86400000;

function repo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "zt-registry-"));
  t.after(() => fs.rmSync(base, { force: true, recursive: true }));
  const root = path.join(base, "registry");
  const outDir = path.join(base, "site/registry");
  const history = path.join(base, "registry-history.json");
  fs.cpSync(source, root, { recursive: true });
  // The isolated v1 fixture has no reviewed RSS bindings.
  fs.rmSync(path.join(root, "adapters"), { recursive: true });
  fs.unlinkSync(path.join(root, "rss-release.json"));
  for (const name of ["journals", "connectors", "skills"]) {
    fs.rmSync(path.join(root, name), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, name));
  }
  const item = YAML.parse(
    fs
      .readFileSync(
        path.join(source, "fixtures/journals/example-education.yaml"),
        "utf8",
      )
      .replaceAll(".example/", ".test/"),
  );
  const file = path.join(
    root,
    "journals",
    item.publisher,
    item.journalId + ".yaml",
  );
  fs.mkdirSync(path.dirname(file));
  const save = () => fs.writeFileSync(file, YAML.stringify(item));
  const run = async (days = 0, previous = undefined) => {
    const { buildRegistry } = await pipeline();
    const manifest = buildRegistry({
      root,
      outDir,
      history,
      previous,
      now: new Date(start + day * days),
    });
    assert.deepEqual(read(path.join(outDir, "manifest.json")), manifest);
    return manifest;
  };
  return { root, outDir, history, item, save, run, file };
}

function verify(outDir, manifest) {
  const data = {};
  assert.equal(manifest.schemaVersion, 1);
  assert.deepEqual(Object.keys(manifest.files).sort(), [
    "connectors",
    "journals",
    "skills",
    "taxonomy",
  ]);
  for (const [name, descriptor] of Object.entries(manifest.files)) {
    const bytes = fs.readFileSync(path.join(outDir, descriptor.path));
    assert.equal(descriptor.bytes, bytes.length);
    assert.equal(descriptor.sha256, digest(bytes));
    assert.equal(
      descriptor.path,
      "v1/" + name + "." + descriptor.sha256 + ".json",
    );
    data[name] = JSON.parse(bytes.toString());
  }
  return data;
}

test("v1 shards remain readable before and after the addition of OpenAlex evidence and two-part Zotero versions", async (t) => {
  const { run, item, save, outDir, root } = repo(t);
  const { readCatalog } = await import("../scripts/registry/catalog.mjs");
  const { checkCatalog } = await import("../scripts/registry/wire.mjs");
  const evidence = item.sources[0].verification;
  evidence.official.zoteroVersion = "11.0";
  evidence.adapted.zoteroVersion = "10.0.11";
  save();
  const original = readCatalog(root);
  checkCatalog(original);
  const old = global.structuredClone(original);
  for (const term of old.taxonomy.disciplines.entries) {
    delete term.openalexBasis;
    delete term.openalexScope;
  }
  old.journals[0].sources[0].verification.official.zoteroVersion = "10.0.11";
  assert.doesNotThrow(() => checkCatalog(old));
  const partial = global.structuredClone(original);
  delete partial.taxonomy.disciplines.entries.find((t) => t.openalex)
    .openalexBasis;
  assert.throws(() => checkCatalog(partial), /openalexBasis/);
  const wire = verify(outDir, await run());
  checkCatalog(wire);
  for (const term of wire.taxonomy.disciplines.entries) {
    assert.equal(term.openalexBasis, undefined);
    assert.equal(term.openalexScope, undefined);
    assert.equal(term.openalex, undefined);
  }
  const published = wire.journals[0].sources[0].verification;
  assert.equal(published.official.zoteroVersion, "11.0.0");
  assert.equal(published.adapted.zoteroVersion, "10.0.11");
  assert.deepEqual(readCatalog(root), original);
});

test("the plugin embeds exactly the verified live shards without Pages history", async (t) => {
  const { run, item, save, outDir, root } = repo(t);
  save();
  const manifest = await run();
  const { bundledRegistry } = await pipeline();
  const payload = bundledRegistry(root, new Date(start));
  assert.deepEqual(payload.manifest, manifest);
  assert.deepEqual(Object.keys(payload).sort(), ["manifest", "shards"]);
  for (const [key, file] of Object.entries(manifest.files)) {
    assert.equal(
      payload.shards[key],
      fs.readFileSync(path.join(outDir, file.path), "utf8"),
    );
  }
  assert.equal(
    JSON.parse(payload.shards.journals)[0].journalId,
    item.journalId,
  );
});

test("empty registry publishes real vocabulary and three empty arrays, no fixtures or staging files", async (t) => {
  const { run, outDir } = repo(t);
  const first = await run();
  const data = verify(outDir, first);
  assert.deepEqual([data.journals, data.skills, data.connectors], [[], [], []]);
  assert.equal(data.taxonomy.disciplines.entries.length, 49);
  assert.deepEqual(fs.readdirSync(outDir).sort(), [
    "manifest.json",
    "rss",
    "v1",
  ]);
  assert.deepEqual(read(path.join(outDir, "rss/manifest.json")).versions, {});
  assert.equal(fs.readdirSync(path.join(outDir, "v1")).length, 4);
  assert.doesNotMatch(
    JSON.stringify(data),
    /publisher\.example|example-library/,
  );
  const second = await run(1);
  assert.equal(first.revision, second.revision);
  assert.deepEqual(first.files, second.files);
});

test("A → B retains old indexes across site cleanup, unchanged redeploys and expiry", async (t) => {
  const { run, outDir, history, item, save } = repo(t);
  save();
  const a = await run();
  const previous = verify(outDir, a);
  assert.equal(previous.journals[0].title, item.title);
  fs.rmSync(outDir, { recursive: true });
  item.title = "Renamed journal";
  save();
  const b = await run(1, history);
  assert.notEqual(b.revision, a.revision);
  assert.equal(verify(outDir, a).journals[0].title, previous.journals[0].title);
  assert.equal(verify(outDir, b).journals[0].title, item.title);
  for (const kind of ["taxonomy", "connectors", "skills"])
    assert.deepEqual(a.files[kind], b.files[kind]);
  assert.equal(fs.readdirSync(path.join(outDir, "v1")).length, 5);
  fs.rmSync(outDir, { recursive: true });
  const again = await run(3, history);
  assert.deepEqual(again, b);
  verify(outDir, a);
  await run(9, history);
  verify(outDir, b);
  assert(!fs.existsSync(path.join(outDir, a.files.journals.path)));
});

test("a withdrawal survives an intentional rollback and blocks a stale source tree", async (t) => {
  const { run, outDir, history, item, save } = repo(t);
  const oldTitle = item.title;
  const original = item.sources[0];
  save();
  const a = await run();
  item.title = "Updated";
  item.sources[0] = {
    sourceId: original.sourceId,
    scope: original.scope,
    status: "withdrawn",
    statusReason: "Removed by maintainer",
  };
  save();
  const b = await run(1, history);
  const withdrawn = verify(outDir, b).journals[0].sources[0];
  assert.deepEqual(withdrawn, item.sources[0]);
  item.title = oldTitle;
  item.sources[0] = original;
  save();
  await assert.rejects(run(2, history), /sourceId/);
  assert.deepEqual(read(path.join(outDir, "manifest.json")), b);
  item.sources[0] = withdrawn;
  save();
  const rollback = await run(2, history);
  assert.notEqual(rollback.revision, a.revision);
  const restored = verify(outDir, rollback).journals[0];
  assert.equal(restored.title, oldTitle);
  assert.deepEqual(restored.sources[0], withdrawn);
});

test("missing, corrupted or tampered history aborts before changing the published index", async (t) => {
  const { run, outDir, history, item, save } = repo(t);
  save();
  await run();
  item.title = "Second";
  save();
  const second = await run(1, history);
  await assert.rejects(run(2, history + ".missing"), /ENOENT|missing/);
  const snapshot = read(history);
  for (const bad of [
    {},
    { ...snapshot, retained: [] },
    { ...snapshot, manifest: { ...snapshot.manifest, schemaVersion: 5 } },
  ]) {
    fs.writeFileSync(history, JSON.stringify(bad));
    await assert.rejects(run(2, history));
    assert.deepEqual(read(path.join(outDir, "manifest.json")), second);
  }
});

test("publication blocks synthetic hosts, invalid ISSNs, missing folders and incompatible versions", async (t) => {
  const { run, item, root, outDir, save } = repo(t);
  item.issn = "1234-5678";
  save();
  await assert.rejects(run(), /issn/i);
  item.issn = "0000-0019";
  item.minPluginVersion = "999.0.0";
  save();
  await assert.rejects(run(), /minPluginVersion/);
  item.minPluginVersion = "2.3.0";
  item.sources[1].officialUrl = "https://publisher.example/archive";
  save();
  await assert.rejects(run(), /example|reserved/i);
  item.sources[1].status = "pending";
  save();
  assert.equal(verify(outDir, await run()).journals[0].sources.length, 1);
  fs.rmSync(path.join(root, "skills"), { recursive: true });
  await assert.rejects(run(), /skills/);
});

test("a PR cannot reclaim a withdrawn source ID from the reviewed base", async (t) => {
  const base = repo(t);
  const proposal = repo(t);
  proposal.save();
  const old = base.item.sources[0];
  base.item.sources[0] = {
    sourceId: old.sourceId,
    scope: old.scope,
    status: "withdrawn",
    statusReason: "Retired",
  };
  base.save();
  const { buildRegistry } = await pipeline();
  const settings = {
    root: proposal.root,
    baseRoot: base.root,
    outDir: proposal.outDir,
    history: proposal.history,
  };
  assert.throws(() => buildRegistry(settings), /sourceId/);
  assert(!fs.existsSync(proposal.history));
  await base.run();
  // Comparing an older base must never override a more recent withdrawal.
  assert.throws(
    () =>
      buildRegistry({
        ...settings,
        baseRoot: proposal.root,
        previous: base.history,
      }),
    /sourceId/,
  );
});
