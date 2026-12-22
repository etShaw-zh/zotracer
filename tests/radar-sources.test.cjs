const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");

const now = Date.parse("2026-09-12T08:30:00Z");
const feed = (libraryId) => ({
  libraryId,
  name: "Journal " + libraryId,
  url: "",
});
const scanTime = (hours) =>
  new Date(now - hours * 3600000).toISOString().slice(0, 19).replace("T", " ");
const active = () => false;

function fixture() {
  // Connection enforces Zotero's leading statement token check. The fixtures
  // have a non-default user library ID and feed items share the regular item type.
  const db = new Connection();
  db.sqlite.exec(`
    CREATE TABLE feeds(libraryID INTEGER PRIMARY KEY, lastCheckError TEXT);
    CREATE TABLE feedItems(itemID INTEGER PRIMARY KEY, guid TEXT UNIQUE, readTime TEXT);
    CREATE TABLE items(itemID INTEGER PRIMARY KEY, libraryID INT, key TEXT, itemTypeID INT, dateAdded TEXT, UNIQUE(libraryID,key));
    CREATE TABLE deletedItems(itemID INTEGER PRIMARY KEY);
    CREATE TABLE itemTypes(itemTypeID INTEGER PRIMARY KEY,typeName TEXT);
    CREATE TABLE itemData(itemID INT,fieldID INT,valueID INT, PRIMARY KEY(itemID,fieldID));
    CREATE TABLE fields(fieldID INTEGER PRIMARY KEY,fieldName TEXT);
    CREATE TABLE itemDataValues(valueID INTEGER PRIMARY KEY,value TEXT);
    CREATE TABLE itemCreators(itemID INT,creatorID INT,creatorTypeID INT,orderIndex INT,PRIMARY KEY(itemID,creatorID,creatorTypeID,orderIndex));
    CREATE TABLE creators(creatorID INTEGER PRIMARY KEY,firstName TEXT,lastName TEXT);
    CREATE TABLE creatorTypes(creatorTypeID INTEGER PRIMARY KEY,creatorType TEXT);
    CREATE TABLE tags(tagID INTEGER PRIMARY KEY,name TEXT);
    CREATE TABLE itemTags(itemID INT,tagID INT,type INT);
    CREATE TABLE collections(collectionID INTEGER PRIMARY KEY,collectionName TEXT,libraryID INT);
    CREATE TABLE collectionItems(collectionID INT,itemID INT);
    CREATE TABLE deletedCollections(collectionID INTEGER PRIMARY KEY);
    INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'attachment'),(3,'note'),(4,'annotation'),(5,'computerProgram');
    INSERT INTO feeds VALUES(21,NULL),(22,NULL),(23,'Failed to refresh'),(24,NULL);
    INSERT INTO fields VALUES(1,'title'),(2,'abstractNote'),(3,'publicationTitle'),(4,'date'),(5,'url'),(6,'DOI');
    INSERT INTO creators VALUES (1,'Yu','Wang'),(2,'Lu','Chen'),(3,'Ann','King');
    INSERT INTO creatorTypes VALUES(1,'author'),(2,'translator');
    INSERT INTO itemCreators VALUES(101,1,1,1),(101,2,1,0),(101,3,2,2),(102,3,1,0);
    INSERT INTO tags VALUES(1,'Learning');
    INSERT INTO itemTags VALUES(102,1,0);
    INSERT INTO collections VALUES(1,'Dialogue',7),(2,'Deleted',7);
    INSERT INTO deletedCollections VALUES(2);
    INSERT INTO collectionItems VALUES(1,102),(2,102);
  `);
  const addItem = db.sqlite.prepare("INSERT INTO items VALUES(?,?,?,?,?)");
  const addField = db.sqlite.prepare("INSERT INTO itemData VALUES(?,?,?)");
  const addValue = db.sqlite.prepare(
    "INSERT INTO itemDataValues(value) VALUES(?)",
  );
  const addFeed = db.sqlite.prepare("INSERT INTO feedItems VALUES(?,?,NULL)");
  function item(id, library, hours, fields = {}, type = 1) {
    addItem.run(id, library, "KEY" + id, type, scanTime(hours));
    if (library >= 21 && type === 1) addFeed.run(id, "urn:" + id);
    for (const [key, text] of Object.entries({ 1: "Paper " + id, ...fields })) {
      addField.run(id, Number(key), addValue.run(text).lastInsertRowid);
    }
  }
  const api = loadTS("src/modules/radarSources.ts", {
    URL,
    Zotero: { DB: db, Libraries: { userLibraryID: 7 } },
  });
  return { ...api, db, item };
}

test("radar reads only selected native feed entries and genuine personal papers without changing either", async () => {
  const { db, item, scanRadarSources } = fixture();
  item(101, 21, 2, {
    1: "<em>Data</em> &amp; Dialogue",
    2: "<script>ignore</script><p>We compared three discussion designs across 150 classrooms using two distinct protocols and a shared set of annotations.</p>",
    3: "The Researcher",
    4: "2020-01-01 2020",
    5: "javascript:alert(1)",
    6: "https://doi.org/10.1234/TEST",
  });
  item(102, 7, 60000, {
    2: "Private abstract",
    5: "https://example.org/private",
    6: "10.1234/HISTORY",
  });
  item(103, 1, 1); // Group
  item(104, 7, 1, {}, 2);
  item(105, 7, 1, {}, 3);
  item(106, 7, 1, {}, 4);
  item(107, 21, 1, {}, 2);
  item(108, 22, 1);
  item(109, 21, 1);
  item(110, 7, 1);
  db.sqlite.exec("INSERT INTO deletedItems VALUES(109),(110)");
  const before = db.sqlite.prepare("SELECT total_changes() AS n").get().n;
  const result = await scanRadarSources([feed(21)], {}, now, active);
  assert.equal(result.scanned, 1);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.library.length, 1);
  const [candidate] = result.candidates;
  assert.equal(candidate.itemId, 101);
  assert.equal(candidate.libraryId, 21);
  assert.equal(candidate.key, "KEY101");
  assert.equal(candidate.title, "Data & Dialogue");
  assert.match(candidate.abstract, /^We compared/);
  assert.equal(candidate.journal, "The Researcher");
  assert.equal(candidate.date, "2020-01-01");
  assert.equal(candidate.addedAt, now - 2 * 3600000);
  assert.equal(candidate.doi, "10.1234/test");
  assert.equal(candidate.url, "https://doi.org/10.1234/test");
  assert.deepEqual([...candidate.authors], ["Lu Chen", "Yu Wang"]);
  assert.deepEqual([...candidate.sources], ["Journal 21"]);
  const [personal] = result.library;
  assert.equal(personal.itemId, 102);
  assert.equal(personal.doi, "10.1234/history");
  assert.deepEqual([...personal.tags], ["Learning"]);
  assert.deepEqual([...personal.collections], ["Dialogue"]);
  assert.deepEqual([...personal.authors], ["Ann King"]);
  assert.doesNotMatch(JSON.stringify(result), /private/i);
  assert.equal(
    db.sqlite.prepare("SELECT total_changes() AS n").get().n,
    before,
  );
});

test("feed cursors use arrival in UTC with an overlap, never publication time or read state", async () => {
  const { db, item, scanRadarSources } = fixture();
  item(1, 21, 169);
  item(2, 21, 168);
  item(3, 22, 6);
  item(4, 22, 7);
  item(5, 22, -1);
  item(6, 22, 2, { 2: "Volume 47, Issue 3, Page 458-491" });
  item(7, 23, 3);
  item(8, 21, 0, { 1: "  " });
  db.sqlite.exec(
    "UPDATE feedItems SET readTime='2026-09-12 07:15:00' WHERE itemID=6",
  );
  const cutoff = now - 4 * 3600000;
  const result = await scanRadarSources(
    [21, 22, 23, 24, 25].map(feed),
    { 22: cutoff },
    now,
    active,
  );
  assert.deepEqual(
    Array.from(result.candidates, (x) => x.itemId).sort(),
    [2, 3, 6],
  );
  assert.equal(result.candidates.find((x) => x.itemId === 6).abstract, "");
  assert.deepEqual({ ...result.cursors }, { 21: now, 22: now, 24: now });
  assert.deepEqual([...result.failed], [23, 25]);
  assert.equal(result.scanned, 3);
  const later = await scanRadarSources(
    [feed(21)],
    {},
    now + 3600000,
    active,
    now,
  );
  assert.deepEqual(
    Array.from(later.candidates, (x) => x.itemId),
    [2],
  );
});

test("radar pages through large same-second batches, discards incomplete feeds and stops on cancellation", async () => {
  const { db, item, scanRadarSources } = fixture();
  for (let n = 1; n <= 2050; n++) item(n, 21, 3);
  item(2100, 22, 1);
  const read = db.queryAsync.bind(db);
  let pages = 0,
    fail = false;
  db.queryAsync = async (sql, params) => {
    assert.match(sql, /^SELECT /);
    if (sql.includes("feedItems") && params[0] === 21 && ++pages === 2 && fail)
      throw Error("Interrupted");
    return read(sql, params);
  };
  const complete = await scanRadarSources([feed(21)], {}, now, active);
  assert.equal(new Set(complete.candidates.map((x) => x.key)).size, 2050);
  assert.ok(pages > 1);
  fail = true;
  pages = 0;
  const partial = await scanRadarSources([feed(21), feed(22)], {}, now, active);
  assert.deepEqual(
    Array.from(partial.candidates, (x) => x.itemId),
    [2100],
  );
  assert.deepEqual({ ...partial.cursors }, { 22: now });
  assert.deepEqual([...partial.failed], [21]);
  pages = 0;
  await assert.rejects(
    scanRadarSources([feed(21)], {}, now, () => pages > 0),
    /cancel/i,
  );
  db.sqlite.exec("DROP TABLE collectionItems");
  item(3000, 7, 20);
  await assert.rejects(scanRadarSources([feed(22)], {}, now, active));
});

test("radar links reject unsafe targets and safely encode a DOI fallback", () => {
  const { safeRadarURL } = fixture();
  for (const raw of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "data:text/html,Hello",
    "https://user:secret@example.com",
    "zotero://select/items/1",
    "//example.org",
    "not url",
  ]) {
    assert.equal(safeRadarURL(raw, ""), "");
    assert.equal(
      safeRadarURL(raw, "10.1000/ab?x#y"),
      "https://doi.org/10.1000/ab%3Fx%23y",
    );
  }
  assert.equal(
    safeRadarURL("https://example.com/p?a=b&c=d", ""),
    "https://example.com/p?a=b&c=d",
  );
  assert.equal(
    safeRadarURL("http://example.org/text", ""),
    "http://example.org/text",
  );
  assert.equal(safeRadarURL("", "invalid"), "");
});

test("supplementation gets only successful native candidates with detached GUIDs and keeps the native cursor on failure", async () => {
  const { db, item, scanRadarSources } = fixture();
  item(101, 21, 1, { 5: "https://example.org/article", 7: "1234-5678" });
  item(102, 7, 1);
  item(103, 23, 1);
  db.sqlite.exec("INSERT INTO fields VALUES(7,'ISSN')");
  const selected = [feed(21), feed(23)];
  let calls = 0;
  const service = {
    supplement(sources, papers, ids, cancelled, cachedOnly) {
      calls++;
      assert.equal(papers.length, 1);
      assert.equal(papers[0].issn, "1234-5678");
      assert.equal(papers[0].url, "https://example.org/article");
      assert.equal(ids.get(101), "urn:101");
      assert.ok(!ids.has(102));
      assert.equal(cancelled(), false);
      return papers.map((p) => ({
        ...p,
        journal: cachedOnly ? "Cached" : "Supplemented",
      }));
    },
  };
  const run = (adapter, cached = false) =>
    scanRadarSources(selected, {}, now, active, now, adapter, cached);
  const native = await run();
  const result = await run(service);
  assert.equal(calls, 1);
  assert.equal(result.candidates[0].journal, "Supplemented");
  assert.equal((await run(service, true)).candidates[0].journal, "Cached");
  assert.equal(result.library[0].journal, "");
  assert.doesNotMatch(JSON.stringify(result), /urn:101/);
  assert.deepEqual(
    await run({
      supplement() {
        throw Error("offline");
      },
    }),
    native,
  );
  assert.deepEqual(await run(), native);
});

// Share only profile files, preferences and the synthetic native database
// between starts. Each start gets new registry, adapter and library services.
async function radarPilot(t) {
  const { readFileSync } = require("node:fs");
  const {
    loadRegistry,
    pack,
    rulePack,
    setup,
  } = require("./helpers/registry-platform.cjs");
  const { digest } = require("./helpers/tool-files.cjs");
  const {
    createLocalAdapter,
  } = require("../src/modules/feeds/localAdapter.ts");
  const {
    createLocalFeedCache,
  } = require("../src/modules/feeds/localFeedCache.ts");
  const rule = require("../registry/adapters/frontiers-rss.json");
  const { journals } = require("../scripts/registry/catalog.mjs").readCatalog();
  const journal = journals.find(
    (j) => j.journalId === "frontiers-in-computer-science",
  );
  const {
    sourceId,
    officialUrl: url,
    scope,
  } = journal.sources.find((s) => s.scope === "all");
  const xml = readFileSync("services/feeds/fixtures/frontiers.xml", "utf8");
  const guid =
    "https://www.frontiersin.org/articles/10.3389/fcomp.2026.example";
  const { db, item, scanRadarSources } = fixture();
  t.after(() => db.closeDatabase());
  item(201, 7, 1, { 3: journal.title });
  item(202, 7, 2, { 3: journal.title });
  const subscriptions = [],
    downloads = [];
  const preferences = new Map(),
    snapshots = new Map();
  const Zotero = {
    DB: db,
    Prefs: preferences,
    Libraries: {
      userLibraryID: 7,
      getAll: () =>
        subscriptions.map(({ libraryID }) => ({
          libraryID,
          libraryType: "feed",
        })),
    },
    Feeds: { getAll: () => subscriptions },
  };
  const modules = new Map();
  const load = (name) =>
    loadTS("src/modules/" + name + ".ts", { URL, Zotero }, modules);
  const { createJournalSources } = load("journalSources");
  const { createJournalRecommendations } = load("journalRecommendations");
  const { readSubscriptionSources } = load("subscriptions");
  await loadRegistry();
  const catalog = pack({ journals });
  let current;
  t.after(() => current?.stop());
  async function boot() {
    current?.stop();
    const env = setup({ files: current?.env.files, auto: false });
    env.remote = catalog;
    env.offline = !!current;
    env.rss = rulePack(catalog, [rule]);
    const clock = () => now;
    const cache = createLocalFeedCache({
      now: clock,
      digest,
      read: (id) => snapshots.get(id),
      write: (id, text, active) => active() && snapshots.set(id, text),
      download(binding) {
        downloads.push([binding.source.url, binding.version]);
        return env.offline ? { error: "network" } : { xml };
      },
      stop() {},
    });
    const adapter = createLocalAdapter(env.registry, cache, preferences, clock);
    const recommendations = createJournalRecommendations(
      async () => new Set(),
      clock,
    );
    const service = createJournalSources(env.registry, {
      adapter,
      recommendations,
      selectedFeedIds: async () => [21],
    });
    current = {
      env,
      service,
      stop() {
        recommendations.stop();
        adapter.stop();
        env.registry.stop();
      },
      async publish(template) {
        env.rss = rulePack(catalog, [template]);
        await env.registry.refresh("manual");
      },
      async scan(cached = false) {
        const { sources } = await readSubscriptionSources();
        return scanRadarSources(sources, {}, now, active, now, service, cached);
      },
    };
    await env.registry.refresh("manual");
    return current;
  }

  function retireSource() {
    journal.sources = [
      { sourceId, scope, status: "withdrawn", statusReason: "Retired" },
    ];
    current.env.remote = pack({ journals }, 2);
    current.env.rulesOffline = true;
  }

  function subscribe() {
    subscriptions.push({ libraryID: 21, name: "Private title", url });
    item(101, 21, 1, { 5: guid });
    db.sqlite
      .prepare("UPDATE feedItems SET guid=?,readTime=? WHERE itemID=101")
      .run(guid, scanTime(0));
    const changes = () =>
      db.sqlite.prepare("SELECT total_changes() AS n").get().n;
    const before = changes();
    return () => assert.equal(changes(), before);
  }
  return { boot, subscribe, retireSource, sourceId, url, downloads, rule };
}

test("two journal readers see a local recommendation yield to an official subscription during tool scans", async (t) => {
  const { toolFiles } = require("./helpers/tool-files.cjs");
  const { boot, subscribe, retireSource, sourceId, url, downloads, rule } =
    await radarPilot(t);
  const first = await boot();
  const { env, service } = first;
  const readers = () => Promise.all([service.read(), service.read()]);
  for (const view of await readers()) {
    const { rows } = view.filter({ recommendedOnly: true });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source.sourceId, sourceId);
    assert.equal(rows[0].recommendation.collected, 2);
  }
  await service.adaptation(sourceId, url, "enable");
  assert.deepEqual(downloads, []);

  // A native subscription appears while both readers are open.
  const verifyReadOnly = subscribe();
  const native = await first.scan(true);
  assert.equal(native.candidates[0].doi, "");
  const files = toolFiles();
  const { registry } = env;
  const tools = files.load({
    snapshot: registry.snapshot,
    onChange: registry.onChange,
    refresh: (trigger) => registry.refresh(trigger, "catalog"),
  });
  const changes = [0, 0];
  const watchers = changes.map((_, i) =>
    registry.onFeedRuleChange(sourceId, url, () => changes[i]++),
  );
  assert.equal((await tools.scan("skills")).local.length, 0);
  files.write(
    ".claude/skills/writing/SKILL.md",
    "---\nname: Academic writing\n---",
  );
  const [a, b, views, skills] = await Promise.all([
    first.scan(),
    first.scan(),
    readers(),
    tools.scan("skills"),
  ]);
  for (const view of views) {
    assert.equal(view.filter({ recommendedOnly: true }).rows.length, 0);
    assert.equal(
      view.filter({ status: "subscribed" }).rows[0].matches[0].libraryId,
      21,
    );
  }
  assert.equal(skills.local.length, 1);
  assert.deepEqual(files.effects, []);
  assert.deepEqual(a, b);
  assert.equal(a.candidates[0].doi, "10.3389/fcomp.2026.example");
  assert.deepEqual(a.library, native.library);
  assert.deepEqual(a.cursors, native.cursors);
  assert.deepEqual(changes, [0, 0]);
  // A catalog retirement arriving via the tools view vetoes a warm RSS cache.
  retireSource();
  assert.equal((await tools.view("skills", true)).local.length, 1);
  assert.deepEqual(changes, [1, 1]);
  for (const off of watchers) off();
  assert.equal(await service.adaptation(sourceId, url), null);
  assert.deepEqual(await first.scan(), native);
  assert.deepEqual(downloads, [[url, rule.version]]);
  verifyReadOnly();
});

test("rule upgrades and rollback replace fresh Radar fields, withdrawal blocks reuse across offline restarts", async (t) => {
  const { rulePack } = require("./helpers/registry-platform.cjs");
  const { boot, subscribe, sourceId, url, downloads, rule } =
    await radarPilot(t);
  const first = await boot();
  const verifyReadOnly = subscribe();
  const native = await first.scan();
  await first.service.adaptation(sourceId, url, "enable");
  const full = await first.scan();
  assert.ok(full.candidates[0].doi);
  // A compatible new template drops DOI output. The previous fresh snapshot
  // cannot be reused, even when Radar explicitly asks for cached results.
  await first.publish({
    ...rule,
    version: rule.version + 1,
    fields: { date: rule.fields.date },
  });
  assert.deepEqual(await first.scan(true), native);
  const upgraded = await first.scan();
  assert.deepEqual(upgraded.candidates[0].supplement.fields, ["date"]);
  assert.equal(upgraded.candidates[0].doi, "");
  const restored = await boot();
  assert.equal((await restored.service.read()).issue, "offline");
  assert.deepEqual(await restored.scan(), upgraded);
  const { env } = restored;
  env.offline = false;
  await restored.publish({ ...rule, version: rule.version + 2 });
  assert.deepEqual(await restored.scan(), full);
  // The withdrawal must survive even a broken replacement payload.
  env.rss = rulePack(env.remote, [], [rule.id]);
  env.rss.text = "damaged";
  await env.registry.refresh("manual");
  assert.equal(await restored.service.adaptation(sourceId, url), null);
  assert.deepEqual(await restored.scan(), native);
  const retired = await boot();
  assert.deepEqual(await retired.scan(), native);
  assert.equal(
    (await retired.service.read()).filter({ status: "subscribed" }).rows.length,
    1,
  );
  assert.deepEqual(downloads, [
    [url, rule.version],
    [url, rule.version + 1],
    [url, rule.version + 2],
  ]);
  verifyReadOnly();
});
