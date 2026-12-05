const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Connection, loadTS } = require("./helpers/sqlite.cjs");
const paper = (id = 1, libraryID = 1) => ({
  localID: id,
  key: `PAPER${id}`,
  libraryID,
  itemType: "journalArticle",
  title: `Paper ${id}`,
  article: { creators: [] },
  tags: [],
});
async function setup() {
  const db = new Connection();
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  const { HistoryBackfillRepository } = loadTS(
    "src/modules/db/history-backfill.ts",
  );
  return { db, repo: new HistoryBackfillRepository(db) };
}
const state = () => ({
  ruleVersion: 1,
  sourceKey: "test",
  status: "running",
  cursor: 0,
  upperBound: 10,
  total: 10,
  imported: 0,
  skipped: 0,
  startedAt: Date.now(),
  updatedAt: Date.now(),
  completedAt: null,
  error: "",
});
test("historical add activities retain UTC-derived time, provenance and durable progress without duplicating existing identities", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const activities = new ActivityRepository(db);
  await activities.record({
    event: "add",
    sourceType: "item",
    sourceID: "1",
    article: paper(1),
    subject: paper(1),
    timestamp: 1000,
  });
  let result = await repo.commit([
    { cursor: 1, item: paper(1), dateAdded: "2020-01-02 03:04:05" },
    { cursor: 2, item: paper(2), dateAdded: "2020-01-02 03:04:05" },
  ]);
  assert.equal(result.cursor, 2);
  assert.equal(result.imported, 1);
  assert.equal(result.skipped, 1);
  result = await repo.commit([
    { cursor: 3, item: paper(2), dateAdded: "2020-01-02 03:04:05" },
  ]);
  assert.equal(result.imported, 1);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    2,
  );
  const recovered = (await activities.getActivities()).find(
    (r) => r.articleKey === "PAPER2",
  );
  assert.equal(recovered.activityType, "add_item");
  assert.equal(recovered.origin, "zotero-date-added");
  const saved = (
    await db.queryAsync(
      "SELECT occurred_at,recorded_at FROM activities WHERE source_id='history:1:PAPER2'",
    )
  )[0];
  assert.equal(saved.occurred_at, Date.UTC(2020, 0, 2, 3, 4, 5));
  assert.ok(saved.recorded_at > saved.occurred_at);
  assert.equal((await repo.read()).cursor, 3);
});
test("checkpoint and historical events roll back together on a failed batch", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  db.sqlite.exec(
    "CREATE TRIGGER fail_second BEFORE INSERT ON activities WHEN NEW.source_id='history:1:PAPER2' BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  await assert.rejects(
    () =>
      repo.commit(
        [1, 2].map((id) => ({
          cursor: id,
          item: paper(id),
          dateAdded: "2020-01-02 03:04:05",
        })),
      ),
    /test failure/,
  );
  assert.equal((await repo.read()).cursor, 0);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    0,
  );
});
test("a native add arriving after historical recovery replaces its inferred provenance instead of duplicating it", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  await repo.commit([
    { cursor: 1, item: paper(), dateAdded: "2020-01-02 03:04:05" },
  ]);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const records = new ActivityRepository(db);
  await records.record({
    event: "add",
    sourceType: "item",
    sourceID: "1",
    article: paper(),
    subject: paper(),
    timestamp: Date.now(),
  });
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    1,
  );
  assert.equal((await records.getActivities())[0].origin, undefined);
});
test("invalid dates and missing or ineligible items are skipped without inventing history", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  await repo.commit([
    { cursor: 1, item: paper(), dateAdded: "2020-02-31 00:00:00" },
    { cursor: 2, item: null, dateAdded: "2020-01-01 00:00:00" },
    {
      cursor: 3,
      item: { ...paper(3), itemType: "note" },
      dateAdded: "2020-01-01 00:00:00",
    },
  ]);
  assert.equal((await repo.read()).skipped, 3);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    0,
  );
});
test("schema 3 upgrades without rewriting activities or losing history", async () => {
  const { db } = await setup();
  await db.queryAsync("DROP TABLE history_backfill");
  await db.queryAsync("DELETE FROM schema_migrations WHERE version>3");
  await db.queryAsync("INSERT OR IGNORE INTO schema_migrations VALUES (3,0)");
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  assert.equal(
    (
      await db.queryAsync("SELECT max(version) version FROM schema_migrations")
    )[0].version,
    loadTS("src/modules/db/schema.ts").SCHEMA_VERSION,
  );
  assert.ok(
    (
      await db.queryAsync(
        "SELECT name FROM sqlite_master WHERE name='history_backfill'",
      )
    ).length,
  );
});
test("background worker resumes a saved cursor, skips completed runs and supports an idempotent manual recheck", async () => {
  const { repo } = await setup();
  const { runHistoryBackfill } = loadTS("src/modules/historyBackfill.ts");
  let stopped = false,
    reads = 0;
  const source = {
    sourceKey: "test",
    describe: async () => ({ upperBound: 3, total: 3 }),
    read: async (cursor) => {
      reads++;
      return [1, 2, 3]
        .filter((id) => id > cursor)
        .slice(0, 1)
        .map((id) => ({ id, dateAdded: "2020-01-01 00:00:00" }));
    },
    snapshot: async (row) => paper(row.id),
  };
  const store = {
    read: () => repo.read(),
    save: (value) => repo.save(value),
    commit: (rows) => repo.commit(rows),
  };
  await runHistoryBackfill(store, source, {
    isStopped: () => stopped,
    yield: async () => {
      stopped = true;
    },
  });
  assert.equal((await repo.read()).cursor, 1);
  assert.equal((await repo.read()).status, "running");
  stopped = false;
  await runHistoryBackfill(store, source, {
    isStopped: () => false,
    yield: async () => {},
  });
  assert.equal((await repo.read()).status, "complete");
  assert.equal((await repo.read()).imported, 3);
  const oldReads = reads;
  await runHistoryBackfill(store, source);
  assert.equal(reads, oldReads);
  await runHistoryBackfill(store, source, { force: true });
  assert.equal((await repo.read()).imported, 0);
  assert.equal((await repo.read()).skipped, 3);
});

test("native source reads only undeleted personal/group document items and treats dates as UTC", async () => {
  const native = new Connection();
  native.sqlite.exec(
    "CREATE TABLE items(itemID INTEGER,libraryID INTEGER,itemTypeID INTEGER,dateAdded TEXT); CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT); CREATE TABLE deletedItems(itemID INTEGER); INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'note'),(3,'attachment'),(4,'annotation'); INSERT INTO items VALUES(1,1,1,'2020-01-01 00:00:00'),(2,2,1,'2020-01-02 00:00:00'),(3,3,1,'2020-01-03 00:00:00'),(4,1,2,'2020-01-04 00:00:00'),(5,1,3,'2020-01-05 00:00:00'),(6,1,4,'2020-01-06 00:00:00'),(7,1,1,'2020-01-07 00:00:00'); INSERT INTO deletedItems VALUES(7)",
  );
  const { ZoteroHistorySource } = loadTS("src/modules/historyBackfill.ts", {
    Zotero: {
      Libraries: {
        getAll: () => [
          { libraryID: 1, libraryType: "user" },
          { libraryID: 2, libraryType: "group" },
          { libraryID: 3, libraryType: "feed" },
        ],
      },
      DataDirectory: { dir: "/mock" },
      DB: native,
    },
  });
  const source = new ZoteroHistorySource();
  assert.deepEqual(JSON.parse(JSON.stringify(await source.describe())), {
    upperBound: 2,
    total: 2,
  });
  assert.deepEqual(
    (await source.read(0, 2, 25)).map((r) => r.id),
    [1, 2],
  );
});
test("a failed source can resume from the last committed batch", async () => {
  const { repo } = await setup();
  const { runHistoryBackfill } = loadTS("src/modules/historyBackfill.ts");
  let fail = true;
  const source = {
    sourceKey: "test",
    describe: async () => ({ upperBound: 2, total: 2 }),
    read: async (cursor) =>
      cursor < 2 ? [{ id: cursor + 1, dateAdded: "2020-01-01 00:00:00" }] : [],
    snapshot: async (row) => {
      if (row.id === 2 && fail) throw Error("source unavailable");
      return paper(row.id);
    },
  };
  await assert.rejects(
    () => runHistoryBackfill(repo, source),
    /source unavailable/,
  );
  assert.equal((await repo.read()).status, "failed");
  assert.equal((await repo.read()).cursor, 1);
  fail = false;
  await runHistoryBackfill(repo, source);
  assert.equal((await repo.read()).status, "complete");
  assert.equal((await repo.read()).imported, 2);
});

test("failure before the first batch leaves a retryable failure marker", async () => {
  const { repo } = await setup();
  const { runHistoryBackfill } = loadTS("src/modules/historyBackfill.ts");
  const source = {
    sourceKey: "test",
    describe: async () => {
      throw Error("native query failed");
    },
    read: async () => [],
    snapshot: async () => null,
  };
  await assert.rejects(
    () => runHistoryBackfill(repo, source),
    /native query failed/,
  );
  assert.equal((await repo.read()).status, "failed");
  source.describe = async () => ({ upperBound: 0, total: 0 });
  await runHistoryBackfill(repo, source);
  assert.equal((await repo.read()).status, "complete");
});
