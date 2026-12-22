const test = require("node:test");
const assert = require("node:assert/strict");
const { Connection, loadTS } = require("./helpers/sqlite.cjs");

const file = "src/modules/journalRecommendations.ts";
const pref = "extensions.zotero.zotracer.dashboard.journalRecommendations";
const excluded = "extensions.zotero.zotracer.dashboard.excludedCollections";
const journal = {
  journalId: "a",
  title: "Journal A",
  aliases: ["Verified Alias"],
  issn: "0000-0019",
  eissn: "0000-0027",
};
const snapshot = (entries = [journal]) => ({
  origin: "bundled",
  entries,
  revision: "1",
  checkedAt: null,
});
const plain = (result) =>
  JSON.parse(JSON.stringify(Object.fromEntries(result.counts)));

async function setup(t) {
  const library = new Connection(),
    history = new Connection();
  library.sqlite.exec(
    "CREATE TABLE items(itemID INTEGER PRIMARY KEY,libraryID INTEGER,key TEXT,itemTypeID INTEGER);" +
      "CREATE TABLE itemTypes(itemTypeID,typeName);" +
      "INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'attachment'),(3,'note'),(4,'book');" +
      "CREATE TABLE fields(fieldID,fieldName);" +
      "INSERT INTO fields VALUES(1,'publicationTitle'),(2,'ISSN'),(3,'DOI'),(4,'eISSN');" +
      "CREATE TABLE itemData(itemID,fieldID,valueID);" +
      "CREATE TABLE itemDataValues(valueID INTEGER PRIMARY KEY,value);" +
      "CREATE TABLE deletedItems(itemID); CREATE TABLE feedItems(itemID);" +
      "CREATE TABLE collections(collectionID,libraryID,key,parentCollectionID);" +
      "CREATE TABLE deletedCollections(collectionID);" +
      "CREATE TABLE collectionItems(collectionID,itemID);" +
      "INSERT INTO collections VALUES(1,7,'HIDDEN',NULL),(2,7,'CHILD',1);",
  );
  await loadTS("src/modules/db/schema.ts").createSchema(history);
  const listeners = new Map(),
    prefs = new Map(),
    network = [],
    statements = [];
  const env = {
    now: +new Date(2026, 11, 22, 12),
    prefs,
    listeners,
    network,
    statements,
  };
  function reader(connection) {
    return {
      async queryAsync(sql, args) {
        statements.push(sql);
        assert.equal(sql.match(/^[^a-z]*[^ ]+/i)?.[0].toLowerCase(), "select");
        return connection.queryAsync(sql, args);
      },
    };
  }
  const external = (...args) => network.push(args);
  const Zotero = {
    Libraries: { userLibraryID: 7 },
    DB: reader(library),
    HTTP: { request: external },
    Prefs: {
      get: (name) => prefs.get(name),
      set: external,
      registerObserver(name, fn) {
        listeners.set(name, fn);
        return name;
      },
      unregisterObserver(name) {
        listeners.delete(name);
      },
    },
  };
  const { createJournalRecommendations, readJournalKeys } = loadTS(file, {
    Zotero,
    fetch: external,
    URL,
    ztoolkit: { log: external },
  });
  env.service = createJournalRecommendations(
    (...args) => readJournalKeys(reader(history), ...args),
    () => env.now,
  );
  t.after(() => {
    env.service.stop();
    assert.equal(listeners.size, 0);
    assert.deepEqual(network, []);
    library.sqlite.close();
    history.sqlite.close();
  });
  env.read = (catalog = snapshot()) => env.service.read(catalog);
  env.set = (name, value) => {
    prefs.set(name, value);
    listeners.get(name)?.();
  };
  let next = 0;
  env.add = (
    key,
    {
      title = "Journal A",
      issn,
      doi,
      eissn,
      lib = 7,
      type = 1,
      trashed,
      feed,
      hidden,
    } = {},
  ) => {
    const db = library.sqlite,
      id = ++next;
    db.prepare("INSERT INTO items VALUES(?,?,?,?)").run(id, lib, key, type);
    [title, issn, doi, eissn].forEach((value, i) => {
      if (!value) return;
      const row = db
        .prepare("INSERT INTO itemDataValues(value) VALUES(?)")
        .run(value);
      db.prepare("INSERT INTO itemData VALUES(?,?,?)").run(
        id,
        i + 1,
        row.lastInsertRowid,
      );
    });
    if (trashed) db.prepare("INSERT INTO deletedItems VALUES(?)").run(id);
    if (feed) db.prepare("INSERT INTO feedItems VALUES(?)").run(id);
    if (hidden) db.prepare("INSERT INTO collectionItems VALUES(2,?)").run(id);
  };
  env.event = (
    key,
    source = "file",
    action = "open",
    { lib = 7, at = "2026-12-01 00:00:00", visible = 1, details = {} } = {},
  ) => {
    const db = history.sqlite,
      identity = "library:" + lib + ":key:" + key;
    db.prepare(
      "INSERT OR IGNORE INTO items(identity_key,library_id,zotero_key,item_type) VALUES(?,?,?,'journalArticle')",
    ).run(identity, lib, key);
    const { id } = db
      .prepare("SELECT id FROM items WHERE identity_key=?")
      .get(identity);
    db.prepare("INSERT OR IGNORE INTO articles(item_id) VALUES(?)").run(id);
    db.prepare(
      "INSERT INTO activities(timestamp,recorded_at,event_type,subject_item_id,article_id,source_type,source_event,source_id,details_json,visible) VALUES(?,0,?,?,?,?,?,?,?,?)",
    ).run(
      at,
      action + "_" + source,
      id,
      id,
      source,
      action,
      "private-event-" + key,
      JSON.stringify(details),
      visible,
    );
  };
  env.db = Zotero.DB;
  env.Zotero = Zotero;
  return env;
}

test("empty library and a single unobserved article do not qualify, two do without history", async (t) => {
  const e = await setup(t);
  assert.equal((await e.read()).state, "empty");
  e.add("A");
  e.service.invalidate();
  assert.equal((await e.read()).state, "empty");
  e.add("B");
  e.service.invalidate();
  const result = await e.read();
  assert.equal(result.state, "ready");
  assert.deepEqual(plain(result), { a: { collected: 2, read: 0 } });
});

test("personal articles respect nested exclusions, trash, Feed membership, type and library before matching reading", async (t) => {
  const e = await setup(t);
  e.set(excluded, '["7:HIDDEN"]');
  e.add("KEEP");
  for (const [key, options] of Object.entries({
    HIDDEN: { hidden: true },
    TRASH: { trashed: true },
    FEED: { feed: true },
    GROUP: { lib: 8 },
    FILE: { type: 2 },
    NOTE: { type: 3 },
    BOOK: { type: 4 },
  })) {
    e.add(key, options);
    e.event(key);
  }
  e.event("NOTINTHELIBRARY");
  e.event("KEEP", "file", "open", { lib: 8 });
  assert.equal((await e.read()).state, "empty");
  e.set(excluded, "[]");
  assert.deepEqual(plain(await e.read()), { a: { collected: 2, read: 1 } });
});

test("active reading uses 90 local calendar days inclusive and ignores agents, imports, closes and hidden activity", async (t) => {
  const e = await setup(t);
  const first = new Date(e.now);
  first.setDate(first.getDate() - 89);
  first.setHours(0, 0, 0, 0);
  const { timestampText } = loadTS("src/modules/db/model.ts");
  e.add("TODAY");
  e.event("TODAY", "file", "open", { at: timestampText(+first) });
  e.event("TODAY", "tab", "select", { at: timestampText(+first) });
  const cases = [
    ["file", "open", { at: timestampText(+first - 1000) }],
    ["file", "open", { at: timestampText(e.now + 1000) }],
    ["mcp", "open"],
    ["item", "add"],
    ["tab", "close"],
    ["file", "close"],
    ["file", "open", { visible: 0 }],
    ["tab", "select", { details: { excludedReason: "hidden" } }],
    ["chartero", "import", { details: { attribution: "shared-unattributed" } }],
    ["file", "open", { details: { attribution: "agent" } }],
    ["file", "pageChange"],
    ["tab", "select"],
    ["chartero", "import", { details: { attribution: "personal" } }],
  ];
  cases.forEach((args, i) => {
    e.add("X" + i);
    e.event("X" + i, ...args);
  });
  assert.deepEqual(plain(await e.read()), { a: { collected: 14, read: 4 } });
  e.now += 86400000;
  assert.deepEqual(plain(await e.read()), { a: { collected: 14, read: 4 } });
  e.now += 86400000 * 90;
  assert.deepEqual(plain(await e.read()), { a: { collected: 14, read: 0 } });
});

test("DOI duplicates merge actual reads without leaking metadata, invalid DOIs fall back to item keys", async (t) => {
  const e = await setup(t);
  e.add("PRIVATE1", {
    doi: "10.1234/Private",
    issn: "00000019",
    title: "Secret",
  });
  e.add("PRIVATE2", { doi: "https://doi.org/10.1234/private" });
  e.add("PRIVATE3", { doi: "doi:10.1234/PRIVATE", issn: "0000-0027" });
  e.event("PRIVATE2");
  e.event("PRIVATE3");
  e.add("PRIVATE4", { doi: "bad DOI" });
  e.add("PRIVATE5", { doi: "bad DOI" });
  const result = await e.read();
  assert.deepEqual(plain(result), { a: { collected: 3, read: 1 } });
  assert.deepEqual(Object.keys(result).sort(), ["counts", "state"]);
  assert.doesNotMatch(
    JSON.stringify([result, [...result.counts]]),
    /private|Secret|Journal A|0000|2026|10\.1234/i,
  );
});

test("only validated catalog identities or unique normalized full names qualify, conflicting observations are skipped", async (t) => {
  const e = await setup(t);
  const b = { journalId: "b", title: journal.title, issn: "0000-0035" };
  const c = {
    journalId: "c",
    title: "Third",
    aliases: ["Shared"],
    eissn: "2434-561X",
  };
  const catalog = snapshot([
    { ...journal, aliases: [...journal.aliases, "Shared"] },
    b,
    c,
  ]);
  e.add("AMBIGUOUS");
  e.add("SHARED", { title: "Shared" });
  e.add("FUZZY", { title: "Verified Alia" });
  e.add("UNKNOWN", { title: "Verified Alias", issn: "0000-0043" });
  e.add("CONFLICT", { issn: "0000-0019 0000-0035" });
  e.add("OTHER", { issn: "0000-0019", eissn: "0000-0035" });
  e.add("DOI1", { doi: "10.1000/dup", issn: "0000-0019" });
  e.add("DOI2", { doi: "10.1000/dup", issn: "0000-0035" });
  assert.equal((await e.read(catalog)).state, "empty");
  e.add("VALID", { issn: "0000-0019, 00000027" });
  e.add("NAME", { title: "  Ｖerified   ALIAS ", issn: "0000-0018" });
  e.add("B", { issn: "0000-0035" });
  e.event("B");
  e.add("C", { title: "", issn: "2434-561x" });
  e.event("C");
  e.service.invalidate();
  assert.deepEqual(plain(await e.read(catalog)), {
    a: { collected: 2, read: 0 },
    b: { collected: 1, read: 1 },
    c: { collected: 1, read: 1 },
  });
  const collision = snapshot([journal, { ...b, eissn: journal.eissn }]);
  assert.equal((await e.read(collision)).state, "ready");
  assert.equal(plain(await e.read(collision)).a?.collected ?? 0, 1);
});

test("concurrent opens reuse counts across tool revisions, calendar changes expire reads, disabling drops derived results", async (t) => {
  const e = await setup(t);
  e.add("A");
  e.event("A", "file", "open", { at: "2026-09-24 00:00:00" });
  const [first, second] = await Promise.all([e.read(), e.read()]);
  assert.equal(first.state, "ready");
  assert.equal(first, second);
  const scans = e.statements.length;
  assert.equal(await e.read({ ...snapshot(), revision: "tools-only" }), first);
  assert.equal(e.statements.length, scans);
  e.now += 86400000;
  assert.equal((await e.read()).state, "empty");
  e.event("A");
  e.service.invalidate();
  assert.equal((await e.read()).state, "ready");
  assert.equal(
    (await e.read(snapshot([{ ...journal, title: "New" }]))).state,
    "empty",
  );
  let updates = 0;
  const off = e.service.onChange(() => updates++);
  e.set(pref, false);
  const before = e.statements.length;
  assert.equal((await e.read()).state, "disabled");
  assert.equal(e.statements.length, before);
  assert.equal(updates, 1);
  e.set(pref, true);
  assert.equal((await e.read()).state, "ready");
  assert.ok(e.statements.length > before);
  off();
});

test("a failed or superseded scan cannot publish private data or poison later reads", async (t) => {
  const e = await setup(t);
  e.add("A");
  e.add("B");
  const original = e.db.queryAsync;
  e.db.queryAsync = async () => {
    throw Error("private-title and 10.1234/private");
  };
  const failed = await e.read();
  assert.equal(failed.state, "error");
  assert.deepEqual(plain(failed), {});
  assert.doesNotMatch(JSON.stringify(failed), /private/);
  let release;
  const waiting = new Promise((resolve) => {
    e.db.queryAsync = (...args) =>
      new Promise((done) => {
        release = () => done(original(...args));
        resolve();
      });
  });
  const stale = e.read();
  await waiting;
  e.set(pref, false);
  release();
  assert.equal((await stale).state, "disabled");
  e.db.queryAsync = original;
  e.set(pref, true);
  assert.equal((await e.read()).state, "ready");
});

test("the manager invalidates cached counts after real reading writes without changing the radar profile", async (t) => {
  const e = await setup(t);
  const { Zotero } = e;
  Zotero.DBConnection = Connection;
  Zotero.Utilities = {
    Internal: { md5: require("./helpers/sqlite.cjs").hash },
  };
  const manager = loadTS("src/modules/database.ts", {
    Zotero,
    URL,
  }).DatabaseManager.getInstance();
  await manager.init();
  const service = manager.journalRecommendations;
  assert.ok(service);
  e.add("READ");
  const initial = await service.read(snapshot());
  assert.equal(initial.state, "empty");
  const unrelated = {
    libraryID: 8,
    key: "READ",
    itemType: "journalArticle",
    article: {},
  };
  await manager.logActivity({
    sourceType: "tab",
    event: "select",
    sourceID: "group",
    subject: unrelated,
    article: unrelated,
  });
  assert.equal(await service.read(snapshot()), initial);
  const article = {
    libraryID: 7,
    key: "READ",
    itemType: "journalArticle",
    article: {},
  };
  const attachment = {
    libraryID: 7,
    key: "PDF",
    itemType: "attachment",
    parentKey: article.key,
  };
  await manager.logActivity({
    sourceType: "file",
    event: "open",
    sourceID: "pdf",
    subject: attachment,
    article,
    attachment,
  });
  assert.deepEqual(plain(await service.read(snapshot())), {
    a: { collected: 1, read: 1 },
  });
  assert.equal(
    manager.db.sqlite.prepare("SELECT count(*) AS n FROM radar_profiles").get()
      .n,
    0,
  );
  assert.equal(e.prefs.size, 0);
  await manager.cleanup();
});

test("an unavailable SELECT can recover and an invalidated read never impersonates a disabled preference", async (t) => {
  const e = await setup(t);
  e.add("ONE");
  e.add("TWO");
  const query = e.db.queryAsync;
  e.db.queryAsync = async () => undefined;
  assert.equal((await e.read()).state, "error");
  e.db.queryAsync = query;
  assert.equal((await e.read()).state, "ready");
  e.service.invalidate();
  e.db.queryAsync = (...args) => {
    e.service.invalidate();
    e.db.queryAsync = query;
    return query(...args);
  };
  const cancelled = await e.read();
  assert.notEqual(cancelled.state, "disabled");
  assert.notEqual(cancelled.state, "error");
  assert.equal((await e.read()).state, "ready");
});

test("an ambiguous title on a duplicate cannot erase a verified identifier on the other copy", async (t) => {
  const e = await setup(t);
  e.add("IDENTIFIED", { doi: "10.1234/test", issn: journal.issn });
  e.add("DUP", { doi: "10.1234/test" });
  e.event("DUP");
  const b = { journalId: "b", title: journal.title, issn: "0000-0035" };
  assert.deepEqual(plain(await e.read(snapshot([journal, b]))), {
    a: { collected: 1, read: 1 },
  });
});

test("a read on a duplicate in a later SQL batch counts once across the whole library", async (t) => {
  const e = await setup(t);
  e.add("A", { doi: "10.1234/test", issn: "ISSN-L 0000-0019" });
  for (let i = 0; i < 1000; i++)
    e.add("B" + i, { title: "Outside the catalog" });
  e.add("C", { doi: "10.1234/test", title: "" });
  e.event("C");
  const result = await e.read();
  assert.equal(result.state, "ready");
  assert.deepEqual(plain(result), { a: { collected: 1, read: 1 } });
  assert.ok(
    e.statements.filter((sql) => sql.includes("itemDataValues")).length > 1,
  );
});
