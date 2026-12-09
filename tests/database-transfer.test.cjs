const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");

function globals() {
  return {
    Zotero: {
      Utilities: { Internal: { md5: hash } },
      File: {
        pathToFile(target) {
          return {
            path: path.resolve(target),
            exists: () => fs.existsSync(target),
            fileSize: fs.existsSync(target) ? fs.statSync(target).size : 0,
          };
        },
        async removeIfExists(target) {
          fs.rmSync(target, { force: true });
        },
      },
    },
  };
}

function modules() {
  const scope = globals();
  return {
    ...loadTS("src/modules/db/schema.ts", scope),
    ...loadTS("src/modules/db/migration.ts", scope),
    ...loadTS("src/modules/db/repository.ts", scope),
    ...loadTS("src/modules/db/transfer.ts", scope),
  };
}

class FileConnection {
  constructor(file) {
    this.sqlite = new DatabaseSync(file);
  }
  async queryAsync(sql, params = []) {
    const statement = this.sqlite.prepare(sql);
    return statement.columns().length
      ? statement.all(...params)
      : (statement.run(...params), []);
  }
  async executeTransaction(fn) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const result = await fn();
      this.sqlite.exec("COMMIT");
      return result;
    } catch (e) {
      this.sqlite.exec("ROLLBACK");
      throw e;
    }
  }
  async closeDatabase() {
    this.sqlite.close();
  }
}

const localPaper = {
  key: "PAPER001",
  libraryID: 1,
  localID: 10,
  itemType: "journalArticle",
  title: "Local paper",
  tags: [{ tag: "networks", type: 0 }],
  collectionIDs: [3],
  article: {
    doi: "10.1/local",
    publicationDate: "2024-01-01",
    journal: { name: "Journal A", issn: "1234-5679" },
    creators: [
      {
        firstName: "A",
        lastName: "Smith",
        creatorType: "author",
        orcid: "0000-0001-5109-3700",
      },
    ],
  },
};
const localAnnotation = {
  key: "ANNO001",
  libraryID: 1,
  localID: 13,
  itemType: "annotation",
  body: "local quote",
  comment: "local comment",
  color: "#ffff00",
  annotationType: "highlight",
  tags: [{ tag: "networks", type: 0 }],
};

async function setup() {
  const db = new Connection();
  const scope = modules();
  await scope.initializeDatabase(db);
  const repo = new scope.ActivityRepository(db, hash);
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "13",
    subject: localAnnotation,
    article: localPaper,
    timestamp: 1700000000000,
  });
  return { db, repo, ...scope };
}

async function count(db, table) {
  return (await db.queryAsync(`SELECT count(*) AS n FROM ${table}`))[0].n;
}

// The imported result is created in another realm, so the fields are
// compared one by one.
function assertResult(actual, expected) {
  for (const [key, value] of Object.entries(expected))
    assert.equal(actual[key], value, key);
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-transfer-"));
}

/**
 * A database of another machine: its own items, an own journal, an own
 * author, a tag that also exists locally and a journal that is identified by
 * the ISSN of the local journal.
 */
async function buildSource(file, version = 3) {
  const db = new FileConnection(file);
  const { createSchema } = modules();
  await createSchema(db);
  await db.queryAsync(`INSERT INTO items (id,identity_key,library_id,zotero_key,local_item_id,item_type,parent_item_id,title,collection_ids,state_json,trashed_at,deleted_at) VALUES
    (1,'library:1:key:SRC0001',1,'SRC0001',100,'journalArticle',NULL,'Source paper','[1]','{}',NULL,NULL),
    (2,'library:1:key:SRC0002',1,'SRC0002',101,'note',1,'Source note',NULL,NULL,NULL,NULL),
    (3,'library:1:key:SRC0003',1,'SRC0003',102,'annotation',1,'Source annotation',NULL,NULL,NULL,NULL),
    (4,'library:1:key:SRC0004',1,'SRC0004',103,'journalArticle',NULL,'Source paper two',NULL,NULL,NULL,NULL),
    (5,'library:1:key:SRC0005',1,'SRC0005',10,'journalArticle',NULL,'Source paper three',NULL,NULL,NULL,NULL)`);
  await db.queryAsync(`INSERT INTO journals (id,identity_key,name,abbreviation,identity_status) VALUES
    (1,'src:journal:B','Journal B',NULL,'identified'),
    (2,'src:journal:A','Journal A',NULL,'identified')`);
  await db.queryAsync(`INSERT INTO journal_identifiers (journal_id,scheme,value) VALUES
    (1,'issn','20493630'),
    (2,'issn','12345679')`);
  await db.queryAsync(`INSERT INTO authors (id,identity_key,display_name,given_name,family_name,name_type,orcid) VALUES
    (1,'orcid:0000-0002-1825-0097','B Jones','B','Jones','person','0000-0002-1825-0097'),
    (2,'src:author:C','C Roe','C','Roe','person',NULL),
    (3,'src:author:A','A Smith','A','Smith','person','0000-0001-5109-3700')`);
  await db.queryAsync(`INSERT INTO articles (item_id,journal_id,doi,publication_date,volume,issue,pages,source_journal_name,source_issn,source_eissn) VALUES
    (1,1,'10.1/source','2025-01-01','1','2','3-9','Journal B','2049-3630',NULL),
    (4,2,'10.1/source2',NULL,NULL,NULL,NULL,'Journal A','1234-5679',NULL)`);
  await db.queryAsync(`INSERT INTO article_authors (article_id,author_id,position,creator_type,source_name_json) VALUES
    (1,1,0,'author','{"lastName":"Jones"}'),
    (1,2,1,'editor','{"lastName":"Roe"}')`);
  await db.queryAsync(`INSERT INTO tags (id,library_identity,library_id,name) VALUES
    (1,'1',1,'graphs'),
    (2,'1',1,'networks')`);
  await db.queryAsync(
    "INSERT INTO item_tags (item_id,tag_id,tag_type) VALUES (1,1,0),(1,2,0),(3,1,0)",
  );
  await db.queryAsync(
    "INSERT INTO contents (id,content_hash,format,body) VALUES (1,'srchash1','text','source comment')",
  );
  await db.queryAsync(`INSERT INTO activities (id,occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,attachment_id,source_type,source_event,source_id,details_json,content_id,comment_content_id,legacy_id,visible) VALUES
    (1,1746084000000,'2025-05-01 10:00:00',1746084000000,'annotation_created',3,1,NULL,'item','add','102','{"itemType":"annotation"}',1,1,NULL,1)`);
  await db.queryAsync(
    "INSERT INTO schema_migrations (version,applied_at) VALUES (?,?)",
    [version, 1746084000000],
  );
  await db.closeDatabase();
  return file;
}

test("statistics report row counts, the schema version and the database size", async () => {
  const { db, readStatistics, SCHEMA_VERSION } = await setup();
  const stats = await readStatistics(db);
  assert.equal(stats.items, 2);
  assert.equal(stats.articles, 1);
  assert.equal(stats.journals, 1);
  assert.equal(stats.authors, 1);
  assert.equal(stats.contents, 2);
  assert.equal(stats.activities, 1);
  assert.equal(stats.schemaVersion, SCHEMA_VERSION);
  assert.equal(stats.path, "");
  assert.ok(stats.bytes > 0);
});

test("statistics resolve the absolute database path when the driver exposes one", async () => {
  const { db, readStatistics } = await setup();
  const file = path.join(tempDir(), "zotracer.sqlite");
  fs.writeFileSync(file, "");
  db.path = file;
  const stats = await readStatistics(db);
  assert.equal(stats.path, path.resolve(file));
  assert.equal(stats.bytes, 0);
});

test("export writes an independent copy without changing the current database", async () => {
  const { db, exportDatabase } = await setup();
  const target = path.join(tempDir(), "export.sqlite");
  const before = {
    items: await count(db, "items"),
    activities: await count(db, "activities"),
  };
  const result = await exportDatabase(db, target);
  assert.equal(result.path, path.resolve(target));
  assert.ok(result.bytes > 0);
  assert.equal(fs.statSync(target).size, result.bytes);
  assert.equal(await count(db, "items"), before.items);
  assert.equal(await count(db, "activities"), before.activities);
  const copy = new DatabaseSync(target);
  const rows = (table) =>
    copy.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  assert.equal(rows("items"), before.items);
  assert.equal(rows("activities"), before.activities);
  assert.equal(rows("articles"), 1);
  assert.equal(rows("journals"), 1);
  copy.close();
});

test("export replaces an existing target file", async () => {
  const { db, exportDatabase } = await setup();
  const target = path.join(tempDir(), "export.sqlite");
  fs.writeFileSync(target, "stale content");
  const result = await exportDatabase(db, target);
  assert.ok(result.bytes > 0);
  const copy = new DatabaseSync(target);
  assert.equal(copy.prepare("SELECT count(*) AS n FROM items").get().n, 2);
  copy.close();
});

test("import merges a foreign database and reports the inserted and skipped rows", async () => {
  const { db, importDatabase } = await setup();
  const source = await buildSource(path.join(tempDir(), "source.sqlite"));
  const result = await importDatabase(db, source);
  assertResult(result, {
    items: 5,
    articles: 2,
    journals: 1,
    authors: 2,
    contents: 1,
    activities: 1,
    skipped: 4,
  });
  assert.equal(await count(db, "items"), 7);
  assert.equal(await count(db, "articles"), 3);
  assert.equal(await count(db, "journals"), 2);
  assert.equal(await count(db, "authors"), 3);
  assert.equal(await count(db, "contents"), 3);
  assert.equal(await count(db, "activities"), 2);
  assert.equal(await count(db, "tags"), 2);
  assert.equal(await count(db, "item_tags"), 5);
});

test("import remaps foreign keys onto the local rows", async () => {
  const { db, importDatabase } = await setup();
  const source = await buildSource(path.join(tempDir(), "source.sqlite"));
  await importDatabase(db, source);
  const item = async (key) =>
    (await db.queryAsync("SELECT * FROM items WHERE zotero_key=?", [key]))[0];
  const source1 = await item("SRC0001");
  const source2 = await item("SRC0002");
  const source3 = await item("SRC0003");
  const source5 = await item("SRC0005");
  // The parent link points at the local copy of the parent item.
  assert.notEqual(source2.id, 2);
  assert.equal(source2.parent_item_id, source1.id);
  assert.equal(source3.parent_item_id, source1.id);
  // A local item id of the other machine would address a different item.
  assert.equal(source5.local_item_id, null);
  assert.equal(source1.local_item_id, 100);
  // The article keeps the local journal.
  const article = (
    await db.queryAsync("SELECT * FROM articles WHERE item_id=?", [source1.id])
  )[0];
  const journal = (
    await db.queryAsync("SELECT * FROM journals WHERE id=?", [
      article.journal_id,
    ])
  )[0];
  assert.equal(journal.name, "Journal B");
  // The journal of the source that is identified by the local ISSN is reused.
  const shared = (
    await db.queryAsync("SELECT * FROM articles WHERE item_id=?", [
      (await item("SRC0004")).id,
    ])
  )[0];
  const sharedJournal = (
    await db.queryAsync("SELECT * FROM journals WHERE id=?", [
      shared.journal_id,
    ])
  )[0];
  assert.equal(sharedJournal.name, "Journal A");
  assert.equal(await count(db, "journals"), 2);
  // The authors keep their local rows.
  const creators = await db.queryAsync(
    "SELECT a.display_name FROM article_authors aa JOIN authors a ON a.id=aa.author_id WHERE aa.article_id=? ORDER BY aa.position",
    [source1.id],
  );
  assert.deepEqual(
    creators.map((row) => row.display_name),
    ["B Jones", "C Roe"],
  );
  // The author of the source that carries the local ORCID is reused.
  assert.equal(await count(db, "authors"), 3);
  // The annotation keeps the local content.
  const activity = (
    await db.queryAsync("SELECT * FROM activities WHERE source_id='102'")
  )[0];
  assert.equal(activity.subject_item_id, source3.id);
  assert.equal(activity.article_id, source1.id);
  const content = (
    await db.queryAsync("SELECT * FROM contents WHERE id=?", [
      activity.content_id,
    ])
  )[0];
  assert.equal(content.body, "source comment");
  assert.equal(activity.comment_content_id, content.id);
});

test("importing the same file twice does not add any row", async () => {
  const { db, importDatabase } = await setup();
  const source = await buildSource(path.join(tempDir(), "source.sqlite"));
  await importDatabase(db, source);
  const counts = {
    items: await count(db, "items"),
    articles: await count(db, "articles"),
    journals: await count(db, "journals"),
    authors: await count(db, "authors"),
    contents: await count(db, "contents"),
    activities: await count(db, "activities"),
    tags: await count(db, "tags"),
    item_tags: await count(db, "item_tags"),
  };
  const result = await importDatabase(db, source);
  assertResult(result, {
    items: 0,
    articles: 0,
    journals: 0,
    authors: 0,
    contents: 0,
    activities: 0,
    skipped: 23,
  });
  for (const [table, value] of Object.entries(counts))
    assert.equal(await count(db, table), value, table);
});

test("an exported copy can be imported back without duplicating rows", async () => {
  const { db, exportDatabase, importDatabase } = await setup();
  const target = path.join(tempDir(), "export.sqlite");
  await exportDatabase(db, target);
  const result = await importDatabase(db, target);
  assert.equal(result.items, 0);
  assert.equal(result.articles, 0);
  assert.equal(result.activities, 0);
  assert.ok(result.skipped > 0);
  assert.equal(await count(db, "items"), 2);
  assert.equal(await count(db, "activities"), 1);
});

test("an invalid source is rejected and the database stays unchanged", async () => {
  const { db, importDatabase } = await setup();
  const dir = tempDir();
  const before = await count(db, "items");
  const garbage = path.join(dir, "garbage.sqlite");
  fs.writeFileSync(garbage, "this is not a database");
  await assert.rejects(
    importDatabase(db, garbage),
    /not a readable SQLite database/,
  );
  const foreign = path.join(dir, "foreign.sqlite");
  const other = new DatabaseSync(foreign);
  other.exec("CREATE TABLE unrelated (a INTEGER)");
  other.close();
  await assert.rejects(importDatabase(db, foreign), /not a ZoTracer database/);
  const newer = await buildSource(path.join(dir, "newer.sqlite"), 99);
  await assert.rejects(importDatabase(db, newer), /newer than the supported/);
  await assert.rejects(
    importDatabase(db, path.join(dir, "missing.sqlite")),
    /does not exist/,
  );
  assert.equal(await count(db, "items"), before);
});

test("a failing merge rolls back and keeps the current rows", async () => {
  const { db, importDatabase } = await setup();
  const source = await buildSource(path.join(tempDir(), "source.sqlite"));
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    if (/INSERT INTO contents/.test(sql)) throw new Error("disk failure");
    return query(sql, params);
  };
  await assert.rejects(importDatabase(db, source), /disk failure/);
  assert.equal(await count(db, "items"), 2);
  assert.equal(await count(db, "contents"), 2);
  assert.equal(await count(db, "activities"), 1);
});

test("statistics preserve real counts under Zotero SQL command classification", async () => {
  const { db, readStatistics } = await setup();
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    const rows = await query(sql, params);
    const command = sql
      .match(/^[^a-z]*[^ ]+/i)
      ?.toString()
      .toLowerCase();
    return ["select", "pragma"].includes(command) ? rows : undefined;
  };
  const stats = await readStatistics(db);
  assert.equal(stats.activities, 1);
  assert.equal(stats.items, 2);
  assert.equal(stats.contents, 2);
});
test("statistics surface query errors rather than substituting zero counts", async () => {
  const { db, readStatistics } = await setup();
  const query = db.queryAsync.bind(db);
  db.queryAsync = (sql, params) =>
    sql.includes("(SELECT count(*) FROM items)")
      ? Promise.reject(Error("count query failed"))
      : query(sql, params);
  await assert.rejects(readStatistics(db), /count query failed/);
});

test("statistics do not present missing driver result rows as an empty database", async () => {
  const { db, readStatistics } = await setup();
  const query = db.queryAsync.bind(db);
  db.queryAsync = (sql, params) =>
    sql.includes("(SELECT count(*) FROM items)")
      ? Promise.resolve(undefined)
      : query(sql, params);
  await assert.rejects(readStatistics(db), /returned no result/);
});

test("merging recovered additions preserves local progress and skips an already observed add", async () => {
  const dir = tempDir(),
    sourcePath = path.join(dir, "recovered.sqlite");
  const source = new FileConnection(sourcePath);
  const scope = modules();
  await scope.initializeDatabase(source);
  const { HistoryBackfillRepository } = loadTS(
    "src/modules/db/history-backfill.ts",
  );
  const state = {
    ruleVersion: 1,
    sourceKey: "other-machine",
    status: "running",
    cursor: 0,
    upperBound: 10,
    total: 1,
    imported: 0,
    skipped: 0,
    startedAt: 1,
    updatedAt: 1,
    completedAt: null,
    error: "",
  };
  const sourceHistory = new HistoryBackfillRepository(source);
  await sourceHistory.save(state);
  await sourceHistory.commit([
    { cursor: 10, item: localPaper, dateAdded: "2020-01-01 00:00:00" },
  ]);
  const { db, repo, importDatabase } = await setup();
  const localHistory = new HistoryBackfillRepository(db);
  await localHistory.save({ ...state, sourceKey: "this-machine" });
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "10",
    subject: localPaper,
    article: localPaper,
    timestamp: Date.now(),
  });
  await importDatabase(db, sourcePath);
  const additions = await db.queryAsync(
    "SELECT id FROM activities WHERE source_type='item' AND source_event='add' AND article_id=subject_item_id",
  );
  assert.equal(additions.length, 1);
  assert.equal((await localHistory.read()).sourceKey, "this-machine");
  assert.equal((await localHistory.read()).cursor, 0);
});

test("backup merge unions Chartero day evidence and remains idempotent", async () => {
  const { db, repo, importDatabase, createSchema } = await setup();
  const file = path.join(tempDir(), "chartero.sqlite");
  const source = new FileConnection(file);
  await createSchema(source);
  const { ActivityRepository } = modules();
  const sourceRepo = new ActivityRepository(source, hash);
  await sourceRepo.syncItem(localPaper);
  const localID = (
    await db.queryAsync("SELECT id FROM items WHERE zotero_key='PAPER001'")
  )[0].id;
  const foreignID = (
    await source.queryAsync("SELECT id FROM items WHERE zotero_key='PAPER001'")
  )[0].id;
  const start = 1700000000000;
  const details = (offset) =>
    JSON.stringify({
      origin: "chartero",
      day: "2023-11-14",
      itemType: "attachment",
      attribution: "personal",
      readingSegments: [
        {
          attachmentKey: "ATTACH01",
          page: 0,
          start: start + offset,
          end: start + offset + 60000,
        },
      ],
    });
  for (const [conn, id, offset] of [
    [db, localID, 0],
    [source, foreignID, 30000],
  ]) {
    await conn.queryAsync(
      "INSERT INTO activities (occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,source_type,source_event,source_id,details_json,visible) VALUES (?,?,?,?,?,?,?,?,?,?,1)",
      [
        start,
        new Date(start).toISOString(),
        start,
        "reading_imported",
        id,
        id,
        "chartero",
        "import",
        "chartero:1:PAPER001:2023-11-14",
        details(offset),
      ],
    );
  }
  await source.closeDatabase();
  assert.equal((await importDatabase(db, file)).activities, 1);
  const rows = await db.queryAsync(
    "SELECT details_json FROM activities WHERE source_type='chartero'",
  );
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0].details_json).readingSeconds, 90);
  assert.equal((await importDatabase(db, file)).activities, 0);
  await db.closeDatabase();
});

test("merge import deduplicates recovered annotations/notes and prefers live adds", async () => {
  const { initializeDatabase, ActivityRepository, importDatabase } = modules();
  const { HistoryBackfillRepository } = loadTS(
    "src/modules/db/history-backfill.ts",
    globals(),
  );
  const db = new Connection();
  await initializeDatabase(db);
  const localBackfill = new HistoryBackfillRepository(db);
  await localBackfill.save({
    ruleVersion: 3,
    sourceKey: "local",
    status: "running",
    cursor: 0,
    upperBound: 10,
    total: 10,
    imported: 0,
    skipped: 0,
    startedAt: 1,
    updatedAt: 1,
    completedAt: null,
    error: "",
  });
  const article = {
    localID: 1,
    key: "PAPER1",
    libraryID: 1,
    itemType: "journalArticle",
    title: "Paper 1",
    article: { creators: [] },
    tags: [],
  };
  const note = {
    localID: 2,
    key: "NOTE1",
    libraryID: 1,
    itemType: "note",
    parentKey: "PAPER1",
    body: "<p>Recovered note</p>",
    tags: [],
  };
  await localBackfill.commit([
    {
      cursor: 1,
      item: note,
      article,
      attribution: "personal",
      dateAdded: "2025-01-10 08:00:00",
    },
  ]);

  const file = path.join(
    os.tmpdir(),
    `zotracer-note-merge-${Date.now()}.sqlite`,
  );
  const source = new FileConnection(file);
  await initializeDatabase(source);
  const sourceActivities = new ActivityRepository(source);
  await sourceActivities.record({
    event: "add",
    sourceType: "item",
    sourceID: "2",
    article,
    subject: { ...note, body: "<p>Observed note</p>" },
    timestamp: Date.UTC(2025, 0, 10, 8, 0, 1),
  });
  await source.closeDatabase();

  const merged = await importDatabase(db, file);
  assert.equal(merged.activities, 1);
  const rows = await new ActivityRepository(db).getActivities();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].origin, undefined);
  assert.equal(rows[0].noteText, "<p>Observed note</p>");

  // Re-importing a recovered backup does not duplicate the live observation.
  const file2 = path.join(
    os.tmpdir(),
    `zotracer-note-merge2-${Date.now()}.sqlite`,
  );
  const source2 = new FileConnection(file2);
  await initializeDatabase(source2);
  const sourceBackfill = new HistoryBackfillRepository(source2);
  await sourceBackfill.save({
    ruleVersion: 3,
    sourceKey: "other",
    status: "running",
    cursor: 0,
    upperBound: 10,
    total: 10,
    imported: 0,
    skipped: 0,
    startedAt: 1,
    updatedAt: 1,
    completedAt: null,
    error: "",
  });
  await sourceBackfill.commit([
    {
      cursor: 1,
      item: note,
      article,
      attribution: "personal",
      dateAdded: "2025-01-10 08:00:00",
    },
  ]);
  await source2.closeDatabase();

  assert.equal((await importDatabase(db, file2)).activities, 0);
  await db.closeDatabase();
  fs.rmSync(file, { force: true });
  fs.rmSync(file2, { force: true });
});
