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
const unlisted = (result) => JSON.parse(JSON.stringify(result.unlisted ?? []));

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

test("unlisted journals qualify by unique collections or recent reads without exposing article metadata", async (t) => {
  const e = await setup(t);
  e.add("PERSONAL1", { title: " New   Journal ", doi: "10.1234/paper" });
  e.add("PERSONAL2", {
    title: "New Journal",
    doi: "https://doi.org/10.1234/PAPER",
    issn: "eISSN：２４３４－５６１ｘ",
  });
  e.add("PERSONAL3", { title: "new JOURNAL", issn: "2434561X" });
  e.add("NOTREAD", { title: "One Paper" });
  e.add("RECENT", { title: "中文期刊", issn: "0000-0018" });
  e.event("RECENT");
  e.event("RECENT", "tab", "select");
  const result = await e.read();
  assert.equal(result.state, "ready");
  assert.deepEqual(plain(result), {});
  assert.deepEqual(unlisted(result), [
    { title: "New Journal", issn: "2434-561X", collected: 2, read: 0 },
    { title: "中文期刊", collected: 1, read: 1 },
  ]);
  assert.doesNotMatch(
    JSON.stringify(result),
    /PERSONAL|NOTREAD|RECENT|One Paper|10\.1234|2026/,
  );
});

test("an empty catalog can show local suggestions, but an unavailable catalog, exclusions and opt-out never do", async (t) => {
  const e = await setup(t);
  e.set(excluded, '["7:HIDDEN"]');
  for (const [key, options] of Object.entries({
    HIDDEN: { hidden: true },
    GROUP: { lib: 8 },
    FEED: { feed: true },
    TRASH: { trashed: true },
    NOTE: { type: 3 },
  })) {
    e.add(key, { title: "Hidden", ...options });
    e.event(key);
  }
  e.add("A", { title: "  Ｎew    Journal " });
  e.add("B", { title: "new journal" });
  assert.equal((await e.read({ origin: "none" })).state, "empty");
  assert.equal(nativeQueries(e), 0);
  const catalog = snapshot([]);
  const first = await e.read(catalog);
  assert.equal(first.state, "ready");
  assert.deepEqual(unlisted(first), [
    { title: "New Journal", collected: 2, read: 0 },
  ]);
  e.set(pref, false);
  const disabled = await e.read(catalog);
  assert.equal(disabled.state, "disabled");
  assert.equal(disabled.unlisted, undefined);
  assert.equal(nativeQueries(e), 1);
});

test("unlisted signals keep same-name ISSNs separate and never bypass known or contradictory identities", async (t) => {
  const e = await setup(t);
  const catalog = snapshot([
    { ...journal, sources: [{ status: "withdrawn" }] },
    { journalId: "b", title: journal.title, eissn: "0000-0035" },
  ]);
  for (const [key, options] of Object.entries({
    ONE: { title: "Same", issn: "0000-0043" },
    TWO: { title: "Same", issn: "2434-561X" },
    NONUMBER: { title: "Same" },
    EMPTY: { title: "   ", issn: "0000-0043" },
    AMBIGUOUS: { title: "Journal A" },
    RETIRED: { title: "Verified Alias", issn: "0000-0043" },
    MIXED: { title: "Mixed", issn: "0000-0019 0000-0043" },
    COPY: { title: "Conflict", doi: "10.1000/a", issn: "0000-0043" },
    CONFLICT: { title: "Conflict", doi: "10.1000/a", issn: "2434-561X" },
  })) {
    e.add(key, options);
    e.event(key);
  }
  const result = await e.read(catalog);
  assert.deepEqual(plain(result), {});
  assert.deepEqual(unlisted(result), [
    { title: "Same", issn: "0000-0043", collected: 1, read: 1 },
    { title: "Same", issn: "2434-561X", collected: 1, read: 1 },
  ]);
});

test("an unambiguous name joins a numbered local journal until the catalog supplies a real ID", async (t) => {
  const e = await setup(t);
  e.add("A", { title: "Another" });
  e.add("B", { title: "Another", issn: "0000-0035", eissn: "0000-0035" });
  e.add("C");
  const result = await e.read();
  assert.deepEqual(plain(result), { a: { collected: 1, read: 0 } });
  assert.deepEqual(unlisted(result), [
    { title: "Another", issn: "0000-0035", collected: 2, read: 0 },
  ]);
  const listed = await e.read(
    snapshot([
      journal,
      { journalId: "b", title: "Another", issn: "0000-0035" },
    ]),
  );
  assert.deepEqual(plain(listed), {
    a: { collected: 1, read: 0 },
    b: { collected: 2, read: 0 },
  });
  assert.equal(listed.unlisted, undefined);
});

test("unreviewed pairs of print and electronic identifiers suggest only a unique normalized title", async (t) => {
  const e = await setup(t);
  const issn = "0000-0035";
  const eissn = "2434-561X";
  e.add("A", { title: "Two ISSNs", issn, eissn });
  e.add("B", { title: " TWO   issns ", issn: "2434-561x / 00000035" });
  e.add("C", { title: "Two ISSNs" });
  e.add("D", { title: "Other", issn });
  e.add("E", { title: "Mixed", issn, eissn: journal.eissn });
  e.add("F", { title: "Verified Alias", issn, eissn });
  e.add("G", { title: "Another", issn: "0000-0043", eissn });
  e.add("H", { title: "another", issn: "0000-0043" });
  for (const key of ["C", "E", "F"]) e.event(key);
  const result = await e.read();
  assert.deepEqual(unlisted(result), [
    { title: "Two ISSNs", collected: 3, read: 1 },
    { title: "another", collected: 2, read: 0 },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /2434|0000/);
});

test("an ambiguous pair cannot merge conflicting single-ISSN journals or disjoint pairs under a common name", async (t) => {
  const e = await setup(t);
  const issn = "0000-0035";
  const eissn = "2434-561X";
  e.add("A", { title: "Same", issn });
  e.add("B", { title: "Same", eissn });
  e.add("C", { title: "Same", issn, eissn });
  e.add("D", { title: "Multiple", issn, eissn });
  e.add("E", { title: "Multiple", issn: "0000-0043", eissn: "0000-0051" });
  for (const key of ["A", "B", "C", "D", "E"]) e.event(key);
  assert.deepEqual(unlisted(await e.read()), [
    { title: "Same", issn, collected: 1, read: 1 },
    { title: "Same", issn: eissn, collected: 1, read: 1 },
  ]);
});

test("a local name already associated with a catalog ISSN cannot generate or inflate an unlisted suggestion", async (t) => {
  const e = await setup(t);
  e.add("KNOWN", { title: "J A", issn: journal.issn });
  e.add("NAME", { title: "j a" });
  e.event("NAME");
  e.add("SECOND", { title: "J A.", issn: journal.eissn });
  e.add("AMBIGUOUS", { title: "J A." });
  e.add("LOCAL", { title: "J A.", issn: "0000-0035" });
  e.event("LOCAL");
  const result = await e.read();
  assert.deepEqual(plain(result), { a: { collected: 2, read: 0 } });
  assert.deepEqual(unlisted(result), [
    { title: "J A.", issn: "0000-0035", collected: 1, read: 1 },
  ]);
});

test("a unique catalog title on a DOI copy still wins over unrecognized names in either order", async (t) => {
  const e = await setup(t);
  for (const [key, title, doi] of [
    ["A", "Journal A", "10.1000/abc"],
    ["B", "J. A.", "10.1000/abc"],
    ["C", "J. A.", "10.1000/def"],
    ["D", "J A", "10.1000/def"],
    ["E", "Verified Alias", "10.1000/def"],
  ])
    e.add(key, { title, doi });
  e.event("B");
  e.event("C");
  const result = await e.read();
  assert.deepEqual(plain(result), { a: { collected: 2, read: 2 } });
  assert.deepEqual(unlisted(result), []);
});

test("missing titles and pasted addresses, identifiers or credentials never become journal suggestions", async (t) => {
  const e = await setup(t);
  const values = [
    "",
    "   ",
    "https://example.org/feed",
    "https：//example.org",
    "example.org/feed",
    "Journal /Users/author/private",
    "Journal 10.1234/private",
    "Journal private.mail.edu/data?key=secret",
    "/Users/test/library.xml",
    "Journal at www.example.org",
    "10.1234/paper",
    "person@example.org",
    "Feed?access_token=private",
    "Bearer abcdef",
    "API-Key: private",
    "ghp_abcdefghijklmno",
    "file:///Users/person/library.xml",
  ];
  for (const [i, title] of values.entries()) {
    const key = "BAD" + i;
    e.add(key, { title, issn: "0000-0035" });
    e.event(key);
  }
  e.add("VALID", { title: "Learning & 思考 #1?x=2" });
  e.event("VALID");
  e.add("SLASH", { title: "Journal / Revue" });
  e.event("SLASH");
  assert.deepEqual(unlisted(await e.read()), [
    { title: "Journal / Revue", collected: 1, read: 1 },
    { title: "Learning & 思考 #1?x=2", collected: 1, read: 1 },
  ]);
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
  const renamed = await e.read(snapshot([{ ...journal, title: "New" }]));
  assert.deepEqual(plain(renamed), {});
  assert.deepEqual(unlisted(renamed), [
    { title: "Journal A", collected: 1, read: 1 },
  ]);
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
  await manager.logActivity({
    sourceType: "file",
    event: "pageChange",
    sourceID: "pdf",
    subject: attachment,
    article,
    attachment,
  });
  assert.equal((await service.read(snapshot())).counts.get("a").read, 1);
  for (const trashed of [true, false]) {
    // The notifier may have fired before the queued activity transaction.
    service.invalidateReading();
    await service.read(snapshot());
    const subject = { ...attachment, trashed };
    await manager.logActivity({
      sourceType: "item",
      event: trashed ? "trash" : "restore",
      sourceID: "pdf",
      subject,
      article,
      attachment: subject,
    });
    assert.equal(
      (await service.read(snapshot())).counts.get("a").read,
      trashed ? 0 : 1,
    );
  }
  assert.equal(nativeQueries(e), 1);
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

test("all validated numbers in a labeled ISSN field participate in disambiguation", async (t) => {
  const e = await setup(t);
  const b = { journalId: "b", title: "Journal B", eissn: "0000-0035" };
  e.add("MIXED", {
    issn: "ISSN: 0000-0019 (print)；eISSN：００００－００３５",
  });
  e.add("DASH", { issn: "0000-0019 / 0000\u20110035" });
  e.add("UNKNOWN", { issn: "ISSN：００００－００４３" });
  for (const key of ["MIXED", "DASH", "UNKNOWN"]) e.event(key);
  const result = await e.read(snapshot([journal, b]));
  assert.equal(result.state, "empty");
  assert.deepEqual(plain(result), {});
});

test("a valid full-width ISSN disambiguates an otherwise ambiguous journal name", async (t) => {
  const e = await setup(t);
  const b = { journalId: "b", title: journal.title, eissn: "2434-561X" };
  e.add("FULL", { issn: "eISSN：２４３４－５６１Ｘ" });
  e.event("FULL");
  assert.deepEqual(plain(await e.read(snapshot([journal, b]))), {
    b: { collected: 1, read: 1 },
  });
});

test("a DOI group uses title fallback only when no copy has a valid ISSN", async (t) => {
  const e = await setup(t);
  const b = { journalId: "b", title: "Journal B", issn: "0000-0035" };
  // The name-only copy supplies the read regardless of SQL key order.
  for (const [nameKey, idKey] of [
    ["A", "B"],
    ["D", "C"],
  ]) {
    const doi = "10.1000/" + nameKey;
    e.add(nameKey, { doi, title: b.title });
    e.add(idKey, { doi, issn: journal.issn });
    e.event(nameKey);
  }
  // Conflicting identifiers still disqualify the whole paper.
  e.add("E", { doi: "10.1000/conflict", issn: journal.issn });
  e.add("F", { doi: "10.1000/conflict", issn: b.issn });
  e.event("F");
  assert.deepEqual(plain(await e.read(snapshot([journal, b]))), {
    a: { collected: 2, read: 2 },
  });
});

test("DOI resolver URLs deduplicate by decoded path while bare DOI suffixes stay intact", async (t) => {
  const e = await setup(t);
  e.add("A", { doi: "10.1000/ab" });
  e.add("B", { doi: "https://doi.org/10.1000/AB?source=library#abstract" });
  // This is the encoded resolver URL produced by safeRadarURL.
  e.add("C", { doi: "10.1000/ab?x#y" });
  e.add("D", { doi: "https://doi.org/10.1000/ab%3Fx%23y" });
  for (const key of ["A", "B", "C", "D"]) e.event(key);
  assert.deepEqual(plain(await e.read()), { a: { collected: 2, read: 2 } });
});

const nativeQueries = (e) =>
  e.statements.filter((sql) => sql.includes("itemDataValues")).length;

test("new reads, duplicate page turns and midnight never rescan holdings, even across two windows", async (t) => {
  const e = await setup(t);
  e.add("A", { doi: "10.1234/test" });
  e.add("COPY", { doi: "10.1234/TEST" });
  e.add("B");
  e.add("OTHER", { title: "Elsewhere" });
  await e.read();
  e.event("COPY");
  e.service.invalidateReading("COPY");
  const [first, second] = await Promise.all([e.read(), e.read()]);
  assert.equal(first, second);
  assert.deepEqual(plain(first), { a: { collected: 2, read: 1 } });
  const before = e.statements.length;
  for (const key of ["COPY", "A", "NOTINDEXED"]) {
    e.event(key);
    e.service.invalidateReading(key);
    assert.equal(await e.read(), first);
  }
  assert.equal(e.statements.length, before);
  e.event("OTHER");
  e.service.invalidateReading("OTHER");
  assert.deepEqual(unlisted(await e.read()), [
    { title: "Elsewhere", collected: 1, read: 1 },
  ]);
  e.event("B");
  e.service.invalidateReading("B");
  assert.equal((await e.read()).counts.get("a").read, 2);
  assert.equal(
    e.statements.filter(
      (sql) =>
        sql.includes("FROM activities") && sql.includes("p.identity_key"),
    ).length,
    3,
  );
  e.now += 90 * 86400000;
  assert.equal((await e.read()).counts.get("a").read, 0);
  assert.equal((await e.read()).unlisted, undefined);
  assert.equal(nativeQueries(e), 1);
  e.set(pref, false);
  e.set(pref, true);
  await e.read();
  assert.equal(nativeQueries(e), 2);
});

test("item notifications skip unrelated libraries and annotations but invalidate membership and changed articles", async (t) => {
  const e = await setup(t);
  e.add("A");
  const initial = await e.read();
  const items = {
    1: { libraryID: 7, itemType: "journalArticle" },
    2: { libraryID: 8, itemType: "journalArticle" },
    3: { libraryID: 7, itemType: "annotation" },
    4: { libraryID: 7, itemType: "attachment" },
  };
  e.Zotero.Items = {
    get(id) {
      const item = items[id];
      return (
        item && {
          libraryID: item.libraryID,
          isAnnotation: () => item.itemType === "annotation",
          isNote: () => item.itemType === "note",
          isAttachment: () => item.itemType === "attachment",
        }
      );
    },
  };
  const change = e.service.libraryChanged;
  change("modify", "item", [2, 3]);
  change("add", "item", [4]);
  change("add", "collection-item", ["1-1"]);
  assert.equal(await e.read(), initial);
  e.add("B", { hidden: true });
  change("add", "item", [2, 1]);
  assert.equal((await e.read()).state, "ready");
  e.set(excluded, '["7:HIDDEN"]');
  assert.equal((await e.read()).state, "empty");
  change("modify", "collection", [2]);
  await e.read();
  change("delete", "item", [999]);
  await e.read();
  assert.equal(nativeQueries(e), 5);
});

test("an in-flight failure after opt-out cannot override the disabled state", async (t) => {
  const e = await setup(t);
  let fail, notify;
  e.service.onChange((state) => {
    notify = state;
  });
  const waiting = new Promise((start) => {
    e.db.queryAsync = () =>
      new Promise((resolve, reject) => {
        fail = reject;
        start();
      });
  });
  const pending = e.read();
  await waiting;
  e.set(pref, false);
  fail(Error("private"));
  assert.equal((await pending).state, "disabled");
  assert.equal(notify, "disabled");
});

test("malformed escape sequences in resolver URLs fall back to item keys", async (t) => {
  const e = await setup(t);
  e.add("A", { doi: "https://doi.org/10.1234/%ZZ" });
  e.add("B", { doi: "https://doi.org/10.1234/%ZZ" });
  assert.equal((await e.read()).state, "ready");
});

test("a reading write during a history query supersedes that query without replacing the library scan", async (t) => {
  const e = await setup(t);
  e.add("A");
  let release,
    reads = 0;
  const waiting = new Promise((start) => {
    const { createJournalRecommendations } = loadTS(file, {
      Zotero: e.Zotero,
      URL,
    });
    e.service = createJournalRecommendations(async () => {
      if (++reads > 1) return new Set(["A"]);
      return new Promise((done) => {
        release = () => done(new Set());
        start();
      });
    });
  });
  const pending = e.read();
  await waiting;
  e.service.invalidateReading("A");
  const latest = await e.read();
  release();
  assert.equal((await pending).state, "ready");
  assert.equal(latest.state, "ready");
  assert.equal(reads, 2);
  assert.equal(nativeQueries(e), 1);
});

test("batched new keys use the activity predicate, preserve prior reads and drop incremental state on a full history change", async (t) => {
  const e = await setup(t);
  for (const k of ["A", "B", "C", "D"]) e.add(k);
  e.event("A");
  await e.read();
  e.event("B");
  e.event("C", "file", "open", { details: { attribution: "agent" } });
  e.event("D");
  e.service.invalidateReading("B");
  e.service.invalidateReading("C");
  assert.equal((await e.read()).counts.get("a").read, 2);
  e.service.invalidateReading();
  assert.equal((await e.read()).counts.get("a").read, 3);
  assert.equal(nativeQueries(e), 1);
});

test("two windows share one failure and can retry without treating errors as empty holdings", async (t) => {
  const e = await setup(t);
  e.add("A");
  const query = e.db.queryAsync;
  e.db.queryAsync = async () => {
    throw Error("private");
  };
  const failures = async (service) => {
    const pair = await Promise.all([
      service.read(snapshot()),
      service.read(snapshot()),
    ]);
    assert.deepEqual(
      pair.map((result) => result.state),
      ["error", "error"],
    );
  };
  await failures(e.service);
  e.db.queryAsync = query;
  assert.equal((await e.read()).state, "empty");
  const { createJournalRecommendations } = loadTS(file, {
    Zotero: e.Zotero,
    URL,
  });
  let n = 0;
  const service = createJournalRecommendations(async () => {
    if (++n === 1) throw Error("private");
    return new Set(["A"]);
  });
  t.after(() => service.stop());
  await failures(service);
  assert.equal(n, 1);
  assert.equal((await service.read(snapshot())).state, "ready");
  assert.equal(nativeQueries(e), 2);
});
