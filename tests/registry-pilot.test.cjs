const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const YAML = require("yaml");
const esbuild = require("esbuild");

async function publish(t) {
  const { buildRegistry, bundledRegistry } = await import(
    "../scripts/build-registry.mjs"
  );
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "zt-registry-pilot-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "registry");
  const outDir = path.join(base, "site/registry");
  const history = path.join(base, "history.json");
  const read = (name) => fs.readFileSync(path.join(outDir, name));
  fs.cpSync("registry/taxonomy", path.join(root, "taxonomy"), {
    recursive: true,
  });
  for (const kind of ["journals", "connectors", "skills"])
    fs.mkdirSync(path.join(root, kind));
  const now = new Date("2026-12-23T00:00:00Z");
  const bundled = JSON.stringify(bundledRegistry(root, now));
  const journal = YAML.parse(
    fs
      .readFileSync("registry/fixtures/journals/example-education.yaml", "utf8")
      .replaceAll(".example/", ".test/"),
  );
  const folder = path.join(root, "journals", journal.publisher);
  fs.mkdirSync(folder);
  const save = () =>
    fs.writeFileSync(
      path.join(folder, journal.journalId + ".yaml"),
      YAML.stringify(journal),
    );
  save();
  const a = buildRegistry({ root, outDir, history, now });
  const oldIndex = read("manifest.json");
  const online = journal.sources[0];
  const oldURL = online.officialUrl;
  online.aliases.push(oldURL);
  online.officialUrl = "https://publisher.test/new.xml";
  save();
  for (const part of [
    "journals",
    "adapters",
    "rss-release.json",
    "fixtures/adapters",
    "adapter-pilot.md",
  ])
    fs.cpSync(path.join("registry", part), path.join(root, part), {
      recursive: true,
    });
  const b = buildRegistry({
    root,
    outDir,
    history,
    previous: history,
    now: new Date("2026-12-24T00:00:00Z"),
  });
  return { bundled, a, b, read, oldIndex, online, oldURL };
}

async function consumer(url) {
  const { registryValidatorPlugin } = await import(
    "../scripts/registry/plugin.mjs"
  );
  const result = await esbuild.build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        export { createRegistry } from "./src/modules/registry";
        export { createJournalSources } from "./src/modules/journalSources";
      `,
    },
    bundle: true,
    write: false,
    format: "cjs",
    platform: "browser",
    target: "firefox115",
    plugins: [registryValidatorPlugin],
    logLevel: "silent",
  });
  const feed = Object.freeze({ libraryID: 41, name: "Private name", url });
  const holder = { exports: {} };
  new Function("module", "Zotero", result.outputFiles[0].text)(holder, {
    Libraries: { getAll: () => [{ libraryID: 41, libraryType: "feed" }] },
    Feeds: { getAll: () => [feed] },
  });
  return holder.exports;
}

async function checkDetails(view, online, official, via) {
  const { journalDetails } = await import(
    "../src/dashboard/journal-details.mjs"
  );
  const { rows } = view.filter({
    disciplines: ["education"],
    topics: ["learning-analytics"],
    search: "00000019",
    status: "subscribed",
  });
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.source.sourceId, online.sourceId);
  assert.equal(row.status, via === "official" ? "official-only" : "subscribed");
  assert.deepEqual(row.matches, [{ libraryId: 41, via, updateFailed: false }]);
  assert.doesNotMatch(JSON.stringify(row), /Private name/);

  const actions = [],
    copies = [],
    links = [];
  const node = () => ({
    children: [],
    append(...items) {
      this.children.push(...items);
    },
    setAttribute() {},
  });
  journalDetails({
    node,
    button(_text, click, classes) {
      actions.push({ click, classes });
      return node();
    },
    win: {
      navigator: { clipboard: { writeText: (value) => copies.push(value) } },
    },
    zotero: { launchURL: (url) => links.push(url) },
  }).render(row);
  for (const action of actions.filter((a) =>
    a.classes.includes("journal-copy"),
  ))
    await action.click();
  assert.deepEqual(copies, [official, online.adaptedUrl]);
  await actions.find((a) => a.classes.includes("journal-feedback")).click();
  assert.deepEqual(links, [
    "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-problem.yml&resource=" +
      online.sourceId,
  ]);
}

test("a retained v1 catalog survives corrupt B and only admits B's RSS rules after a successful retry", async (t) => {
  const { bundled, a, b, read, oldIndex, online, oldURL } = await publish(t);
  const rss = JSON.parse(read("rss/manifest.json"));
  const v2 = JSON.parse(read("rss/v2/manifest.json"));
  const platformFile = v2.platforms.frontiers.file.path;
  const sourceId = "frontiers-in-psychology-all";
  const address = "https://www.frontiersin.org/journals/psychology/rss";
  assert.equal(rss.journalsSha256, b.files.journals.sha256);
  const { createRegistry, createJournalSources } = await consumer(oldURL);
  const base = "https://zotracer.xiaojianjun.cn/registry/";
  const files = { bundled };
  const requests = [];
  let stale = true,
    corrupt = false;
  const platform = {
    version: "2.3.0",
    locale: () => "zh-CN",
    now: () => Date.parse("2026-12-25T00:00:00Z"),
    autoUpdate: () => false,
    cancel() {},
    read: async (key) => files[key],
    async write(key, data, active) {
      if (active()) files[key] = data;
    },
    encode: (text) => Buffer.from(text),
    decode: (bytes) => bytes.toString("utf8"),
    digest: async (bytes) => createHash("sha256").update(bytes).digest("hex"),
    async fetch(url) {
      requests.push(url);
      if (url === base + "manifest.json")
        return stale ? oldIndex : read("manifest.json");
      // The independent RSS index has already switched to B.
      if (url === base + "rss/manifest.json") return read("rss/manifest.json");
      if (url === base + rss.file.path) return read(rss.file.path);
      if (url === base + "rss/v2/manifest.json")
        return read("rss/v2/manifest.json");
      if (url === base + platformFile) return read(platformFile);
      const file = Object.values((stale ? a : b).files).find(
        (f) => base + f.path === url,
      );
      const bytes = read(file.path);
      if (corrupt && file === b.files.journals)
        return Buffer.from(bytes.toString().replace("new.xml", "bad.xml"));
      return bytes;
    },
  };
  // An old index may arrive from a CDN after Pages already switched to B.
  const client = createRegistry(platform);
  await client.refresh("manual");
  assert.equal((await client.snapshot("journals")).revision, a.revision);
  assert.equal(await client.feedRule(sourceId, address), null);
  await checkDetails(
    await createJournalSources(client).read(),
    online,
    oldURL,
    "official",
  );
  const saved = files.cache;
  stale = false;
  corrupt = true;
  await client.refresh("manual");
  const failed = await client.snapshot("journals");
  assert.equal(failed.issue, "invalid");
  assert.equal(failed.revision, a.revision);
  assert.equal(files.cache, saved);
  assert.equal(await client.feedRule(sourceId, address), null);
  client.stop();

  const restart = createRegistry(platform);
  const cached = await restart.snapshot("journals");
  assert.equal(cached.origin, "cache");
  assert.equal(cached.revision, a.revision);
  const sources = createJournalSources(restart);
  await checkDetails(await sources.read(), online, oldURL, "official");
  corrupt = false;
  await restart.refresh("manual");
  const updated = await sources.read();
  assert.equal(updated.revision, b.revision);
  const applied = await restart.feedRule(sourceId, address);
  assert.equal(applied.adapterId, "frontiers-rss");
  assert.equal(applied.version, rss.versions[applied.adapterId]);
  assert.equal(applied.source.code, "fpsyg");
  assert.equal(await restart.feedRule(online.sourceId, oldURL), null);
  await checkDetails(updated, online, online.officialUrl, "alias");
  // Exercise compatible pilot sources alongside the synthetic URL migration.
  const visible = new Set(
    updated.filter().rows.map((row) => row.source.sourceId),
  );
  for (const journal of JSON.parse(read(b.files.journals.path))) {
    if (journal.minPluginVersion !== platform.version) continue;
    for (const source of journal.sources)
      if (["active", "degraded"].includes(source.status))
        assert(visible.has(source.sourceId), source.sourceId);
  }
  for (const kind of ["skills", "connectors"])
    assert.deepEqual((await restart.snapshot(kind)).entries, []);
  assert.deepEqual(requests, [
    ...[a, b, b].flatMap(({ files }, i) => [
      base + "manifest.json",
      base + files.journals.path,
      base + "rss/manifest.json",
      ...(i === 2 ? [base + rss.file.path] : []),
      base + "rss/v2/manifest.json",
    ]),
    base + platformFile,
  ]);
  restart.stop();
});
