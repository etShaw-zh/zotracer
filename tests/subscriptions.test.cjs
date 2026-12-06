const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");
const migration = () => loadTS("src/modules/db/migration.ts");
for (const version of [1, 2])
  test(`v${version} upgrade preserves normalized records and removes only known archive tables`, async () => {
    const db = new Connection();
    await loadTS("src/modules/db/schema.ts").createSchema(db);
    for (const name of [
      "subscription_aliases",
      "subscription_identities",
      "subscription_provenance",
      "subscription_articles",
      "subscription_sources",
      "subscription_state",
    ])
      await db.queryAsync("DROP TABLE IF EXISTS " + name);
    await db.queryAsync("INSERT INTO schema_migrations VALUES (?,1)", [
      version,
    ]);
    await db.queryAsync(
      "INSERT INTO items(id,identity_key,zotero_key,item_type) VALUES (1,'old','OLD','journalArticle')",
    );
    await db.queryAsync("INSERT INTO articles(item_id,doi) VALUES (1,?)", [
      "10/old",
    ]);
    await db.queryAsync(
      "INSERT INTO contents VALUES (1,'hash','text','retained')",
    );
    await db.queryAsync(
      "INSERT INTO activities(timestamp,recorded_at,event_type,article_id,source_type,source_event,source_id,details_json,content_id) VALUES ('2026',1,'add_item',1,'item','add','1','{}',1)",
    );
    await db.queryAsync("CREATE TABLE subscription_custom(value TEXT)");
    if (version === 2) {
      await db.queryAsync(
        "CREATE TABLE subscription_sources(id INTEGER PRIMARY KEY)",
      );
      await db.queryAsync(
        "CREATE TABLE subscription_articles(id INTEGER PRIMARY KEY)",
      );
      for (const name of [
        "subscription_aliases",
        "subscription_identities",
        "subscription_provenance",
      ])
        await db.queryAsync(
          `CREATE TABLE ${name}(article_id INTEGER REFERENCES subscription_articles(id))`,
        );
      await db.queryAsync("CREATE TABLE subscription_state(id INTEGER)");
    }
    await migration().initializeDatabase(db);
    await migration().initializeDatabase(db);
    assert.equal(
      (await db.queryAsync("SELECT MAX(version) v FROM schema_migrations"))[0]
        .v,
      loadTS("src/modules/db/schema.ts").SCHEMA_VERSION,
    );
    assert.equal(
      (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
      1,
    );
    assert.equal(
      (await db.queryAsync("SELECT body FROM contents"))[0].body,
      "retained",
    );
    assert.equal(
      (await db.queryAsync("SELECT doi FROM articles"))[0].doi,
      "10/old",
    );
    const names = (
      await db.queryAsync(
        "SELECT name FROM sqlite_master WHERE name LIKE 'subscription_%'",
      )
    ).map((r) => r.name);
    assert.deepEqual(names, ["subscription_custom"]);
  });
test("activity projection counts distinct feed items and uses normalized metadata without writes", async () => {
  const db = new Connection();
  await migration().initializeDatabase(db);
  for (const [id, lib] of [
    [1, 7],
    [2, 7],
    [3, 8],
    [4, 9],
    [5, 7],
  ]) {
    await db.queryAsync(
      "INSERT INTO items(id,identity_key,library_id,zotero_key,local_item_id,item_type,title) VALUES (?,?,?,?,?,'journalArticle',?)",
      [id, String(id), lib, String(id), id + 100, "Paper " + id],
    );
    await db.queryAsync(
      "INSERT INTO articles(item_id,doi,publication_date) VALUES (?,?,?)",
      [
        id,
        id === 3
          ? "https://doi.org/10.1234/shared"
          : id === 1
            ? "10.1234/shared"
            : "",
        "2026",
      ],
    );
  }
  await db.queryAsync(
    "INSERT INTO journals(id,identity_key,name) VALUES (1,'j','Real Journal')",
  );
  await db.queryAsync("UPDATE articles SET journal_id=1 WHERE item_id=1");
  await db.queryAsync(
    "INSERT INTO authors VALUES (1,'a','A Smith','A','Smith','person',NULL)",
  );
  await db.queryAsync(
    "INSERT INTO article_authors VALUES (1,1,0,'author','{}')",
  );
  for (const id of [1, 1, 2, 3, 4])
    await db.queryAsync(
      "INSERT INTO activities(timestamp,recorded_at,event_type,article_id,source_type,source_event,source_id,details_json,visible) VALUES ('2026-01-01',1,'add_item',?,'item','add','1','{}',0)",
      [id],
    );
  const before = db.sqlite.prepare("SELECT total_changes() n").get().n;
  const repo = new (loadTS(
    "src/modules/db/subscriptions.ts",
  ).SubscriptionsRepository)(db);
  const data = await repo.read({
    sources: [
      { libraryId: 7, name: "News", url: "feed" },
      { libraryId: 8, name: "Other", url: "" },
      { libraryId: 10, name: "Empty", url: "" },
    ],
    issues: [],
  });
  assert.equal(data.sources[0].articleCount, 2);
  assert.equal(data.sources[2].articleCount, 0);
  assert.equal(data.articles.length, 2);
  const paper = data.articles.find((a) => a.id === 1);
  assert.deepEqual(Array.from(paper.sourceIds), [7, 8]);
  assert.equal(paper.journal, "Real Journal");
  assert.equal(paper.authors, "A Smith");
  assert.equal(paper.url, "");
  assert.equal(paper.localItemId, 101);
  assert.equal(db.sqlite.prepare("SELECT total_changes() n").get().n, before);
});
test("native source metadata uses authoritative feed types and never scans Items", async () => {
  const { readSubscriptionSources } = loadTS("src/modules/subscriptions.ts", {
    Zotero: {
      Libraries: {
        getAll: () => [
          { libraryID: 7, libraryType: "feed", name: "News" },
          { libraryID: 9, libraryType: "user", name: "Feed impostor" },
        ],
      },
      Feeds: {
        getAll: () => [
          { libraryID: 7, name: "News", url: "feed" },
          { libraryID: 9, name: "Feed impostor" },
        ],
      },
      Items: new Proxy(
        {},
        {
          get() {
            throw Error("Items must never be accessed");
          },
        },
      ),
    },
  });
  const data = await readSubscriptionSources();
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0].libraryId, 7);
});
test("metadata failures are explicit", async () => {
  const { readSubscriptionSources } = loadTS("src/modules/subscriptions.ts", {
    Zotero: {
      Libraries: {
        getAll: () => {
          throw Error("unavailable");
        },
      },
      Feeds: { getAll: () => [] },
    },
  });
  const data = await readSubscriptionSources();
  assert.equal(data.sources.length, 0);
  assert.match(data.issues.join(" "), /unavailable/);
});
test("shutdown during metadata enumeration never opens database", async () => {
  let finish;
  const pending = new Promise((resolve) => (finish = resolve));
  let opened = 0;
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: class {
        constructor() {
          opened++;
        }
      },
      Libraries: { getAll: () => pending },
      Feeds: { getAll: () => pending },
    },
  });
  const manager = DatabaseManager.getInstance();
  const read = manager.getSubscriptions();
  await manager.cleanup();
  finish([]);
  await assert.rejects(read, /shutting down|cancelled/);
  assert.equal(opened, 0);
});
test("fresh schema contains no standalone subscription archive", async () => {
  const db = new Connection();
  await migration().initializeDatabase(db);
  assert.equal(
    (
      await db.queryAsync(
        "SELECT name FROM sqlite_master WHERE name LIKE 'subscription_%'",
      )
    ).length,
    0,
  );
});
test("getSubscriptions reads existing activity without writes or native item scans", async () => {
  let db;
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: class extends Connection {
        constructor() {
          super();
          db = this;
        }
      },
      Libraries: {
        getAll: () => [{ libraryID: 7, libraryType: "feed", name: "Feed" }],
      },
      Feeds: { getAll: () => [{ libraryID: 7, name: "Feed", url: "feed" }] },
      Items: new Proxy(
        {},
        {
          get() {
            throw Error("Native item scanning is forbidden");
          },
        },
      ),
    },
  });
  const manager = DatabaseManager.getInstance();
  await manager.init();
  await db.queryAsync(
    "INSERT INTO items(id,identity_key,library_id,zotero_key,item_type,title) VALUES (1,'one',7,'ONE','journalArticle','Known entity without activity')",
  );
  await db.queryAsync("INSERT INTO articles(item_id) VALUES (1)");
  const before = db.sqlite.prepare("SELECT total_changes() n").get().n;
  const data = await manager.getSubscriptions();
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0].articleCount, 0);
  assert.equal(data.articles.length, 0);
  assert.equal(db.sqlite.prepare("SELECT total_changes() n").get().n, before);
  await manager.cleanup();
  await assert.rejects(manager.getSubscriptions(), /shutting down/);
});
test("source counts match DOI-deduplicated rows while invalid DOI values stay separate", async () => {
  const db = new Connection();
  await migration().initializeDatabase(db);
  for (const [id, doi] of [
    [1, "10.1234/shared"],
    [2, "10.1234/shared"],
    [3, "N/A"],
    [4, "N/A"],
  ]) {
    await db.queryAsync(
      "INSERT INTO items(id,identity_key,library_id,zotero_key,item_type) VALUES (?,?,7,?,'journalArticle')",
      [id, String(id), String(id)],
    );
    await db.queryAsync("INSERT INTO articles(item_id,doi) VALUES (?,?)", [
      id,
      doi,
    ]);
    await db.queryAsync(
      "INSERT INTO activities(timestamp,recorded_at,event_type,article_id,source_type,source_event,source_id,details_json) VALUES ('2026',1,'modify_item',?,'item','modify','1','{}')",
      [id],
    );
  }
  const repo = new (loadTS(
    "src/modules/db/subscriptions.ts",
  ).SubscriptionsRepository)(db);
  const data = await repo.read({
    sources: [{ libraryId: 7, name: "Feed", url: "" }],
    issues: [],
  });
  assert.equal(data.articles.length, 3);
  assert.equal(data.sources[0].articleCount, 3);
});
test("feed API failure retains authoritative library feed sources with an explicit issue", async () => {
  const { readSubscriptionSources } = loadTS("src/modules/subscriptions.ts", {
    Zotero: {
      Libraries: {
        getAll: () => [{ libraryID: 7, libraryType: "feed", name: "Feed" }],
      },
      Feeds: {
        getAll: () => {
          throw Error("feeds unavailable");
        },
      },
    },
  });
  const data = await readSubscriptionSources();
  assert.equal(data.sources[0]?.libraryId, 7);
  assert.match(data.issues.join(" "), /feeds unavailable/);
});

test("subscription SELECT returns recorded rows with Zotero command classification", async () => {
  // Zotero 10.0.9 DBConnection.queryAsync classifies using this exact regex;
  // leading whitespace is included in the command and suppresses returned rows.
  class NativeStyleConnection extends Connection {
    async queryAsync(sql, params) {
      const rows = await super.queryAsync(sql, params);
      const command = sql
        .match(/^[^a-z]*[^ ]+/i)
        ?.toString()
        .toLowerCase();
      return ["select", "pragma"].includes(command) ? rows : undefined;
    }
  }
  const db = new NativeStyleConnection();
  await migration().initializeDatabase(db);
  await db.queryAsync(
    "INSERT INTO items(id,identity_key,library_id,zotero_key,local_item_id,item_type,title) VALUES (1,'rss',7,'RSSKEY',42,'journalArticle','Recorded RSS title')",
  );
  await db.queryAsync("INSERT INTO articles(item_id) VALUES (1)");
  await db.queryAsync(
    "INSERT INTO activities(timestamp,recorded_at,event_type,article_id,source_type,source_event,source_id,details_json) VALUES ('2026-12-05 12:00:00',1,'created',1,'item','add','42','{}')",
  );
  const repo = new (loadTS(
    "src/modules/db/subscriptions.ts",
  ).SubscriptionsRepository)(db);
  const data = await repo.read({
    sources: [{ libraryId: 7, name: "Feed", url: "" }],
    issues: [],
  });
  assert.equal(data.articles.length, 1);
  assert.equal(data.articles[0].title, "Recorded RSS title");
  assert.equal(data.sources[0].articleCount, 1);
});

test("Discovery subscriptions filters authoritative feed IDs before a global newest article cap", async () => {
  const db = new Connection();
  await migration().initializeDatabase(db);
  db.sqlite
    .exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<2102)
    INSERT INTO items(id,identity_key,library_id,zotero_key,item_type,title)
    SELECT x,'discovery-'||x,CASE WHEN x=2102 THEN 99 WHEN x%2=0 THEN 7 ELSE 8 END,'key-'||x,'journalArticle','Title '||x FROM n;
    INSERT INTO articles(item_id) SELECT id FROM items;
    INSERT INTO activities(timestamp,recorded_at,event_type,article_id,source_type,source_event,source_id,details_json)
    SELECT printf('2026-%04d',id),id,'add_item',id,'item','add',id,'{}' FROM items;`);
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
    return query(sql, params);
  };
  const repo = new (loadTS(
    "src/modules/db/subscriptions.ts",
  ).SubscriptionsRepository)(db);
  const metadata = {
    sources: [7, 8].map((libraryId) => ({
      libraryId,
      name: String(libraryId),
      url: "",
    })),
    issues: [],
  };
  const all = await repo.readDiscovery(metadata);
  assert.equal(all.limit, 2000);
  assert.equal(all.capReached, true);
  assert.equal(all.articles.length, 2000);
  assert.equal(all.articles[0].id, 2101);
  assert.equal(all.articles.at(-1).id, 102);
  const selected = await repo.readDiscovery(metadata, "7");
  assert.ok(selected.articles.every((article) => article.libraryId === 7));
  assert.equal(selected.sources.length, 2);
  assert.equal(selected.capReached, false);
  assert.equal((await repo.readDiscovery(metadata, [])).articles.length, 0);
  assert.equal(
    (await repo.readDiscovery(metadata, [7, 8])).articles.length,
    2000,
  );
  await assert.rejects(repo.readDiscovery(metadata, [7, 99]), /source/i);
  await assert.rejects(repo.readDiscovery(metadata, 99), /source/i);
  db.queryAsync = async () => {
    throw Error("empty feeds queried");
  };
  assert.equal(
    (await repo.readDiscovery({ sources: [], issues: [] })).articles.length,
    0,
  );
});

test("Discovery subscriptions shutdown during metadata enumeration never opens database", async () => {
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  let opened = 0;
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: class {
        constructor() {
          opened++;
        }
      },
      Libraries: { getAll: () => pending },
      Feeds: { getAll: () => [] },
    },
  });
  const manager = DatabaseManager.getInstance();
  const read = manager.getDiscoverySubscriptions();
  await manager.cleanup();
  finish([]);
  await assert.rejects(read, /shutting down|cancelled/);
  assert.equal(opened, 0);
  await assert.rejects(manager.getDiscoverySubscriptions(), /shutting down/);
});
