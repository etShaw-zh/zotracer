const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");
const article = (key = "PAPER001") => ({
  key,
  localID: 1,
  libraryID: 1,
  itemType: "journalArticle",
  title: "Paper",
  article: { creators: [] },
});
const attachment = (key = "ATTACH01") => ({
  key,
  localID: 2,
  libraryID: 1,
  itemType: "attachment",
  title: "PDF",
  parentKey: "PAPER001",
});
const begin = () => ({
  ruleVersion: 1,
  sourceKey: "test",
  status: "running",
  cursor: 0,
  upperBound: 5,
  total: 5,
  processed: 0,
  imported: 0,
  skipped: 0,
  startedAt: 1,
  updatedAt: 1,
  completedAt: null,
  error: "",
});
const day = (start = Date.UTC(2020, 0, 1, 10), seconds = 60, page = 0) => ({
  day: "2020-01-01",
  start,
  end: start + seconds * 1000,
  seconds,
  pages: [page],
  segments: [{ start, end: start + seconds * 1000, page }],
});
async function setup() {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { CharteroImportRepository } = loadTS(
    "src/modules/db/chartero-import.ts",
  );
  const repo = new CharteroImportRepository(db);
  await repo.save(begin());
  return { db, repo };
}
test("Chartero evidence upserts one article/day across attachments and unions overlapping time", async () => {
  const { db, repo } = await setup();
  await repo.commit([
    {
      cursor: 1,
      article: article(),
      attachment: attachment(),
      days: [day()],
      attribution: "personal",
    },
  ]);
  await repo.commit([
    {
      cursor: 2,
      article: article(),
      attachment: attachment("ATTACH02"),
      days: [day(Date.UTC(2020, 0, 1, 10, 0, 30), 60, 2)],
      attribution: "personal",
    },
  ]);
  let rows = await db.queryAsync(
    "SELECT * FROM activities WHERE source_type='chartero'",
  );
  assert.equal(rows.length, 1);
  let details = JSON.parse(rows[0].details_json);
  assert.equal(details.readingSeconds, 90);
  assert.equal(details.readingPages.length, 2);
  const stored = rows[0].details_json;
  await repo.commit([
    {
      cursor: 3,
      article: article(),
      attachment: attachment(),
      days: [day()],
      attribution: "personal",
    },
  ]);
  assert.equal(
    (
      await db.queryAsync(
        "SELECT details_json FROM activities WHERE source_type='chartero'",
      )
    )[0].details_json,
    stored,
  );
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const read = await new ActivityRepository(db).getActivities();
  assert.equal(read[0].activityType, "import_reading");
  assert.equal(read[0].origin, "chartero");
  assert.equal(read[0].readingSeconds, 90);
  const model = require("../addon/content/dashboard-model.js");
  assert.equal(model.category(read[0]), "reading");
  assert.equal(model.positiveActivity(read[0]), true);
});
test("shared reading is labelled and never counts as personal milestone evidence", async () => {
  const { db, repo } = await setup();
  await repo.commit([
    {
      cursor: 1,
      article: { ...article(), libraryID: 2 },
      attachment: { ...attachment(), libraryID: 2 },
      days: [day()],
      attribution: "shared-unattributed",
    },
  ]);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const row = (await new ActivityRepository(db).getActivities())[0];
  assert.equal(row.attribution, "shared-unattributed");
  assert.equal(
    require("../addon/content/dashboard-model.js").positiveActivity(row),
    false,
  );
});
test("failed Chartero batch rolls back evidence and cursor together", async () => {
  const { db, repo } = await setup();
  db.sqlite.exec(
    "CREATE TRIGGER fail_chartero BEFORE INSERT ON activities WHEN NEW.article_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'fail'); END",
  );
  await assert.rejects(
    () =>
      repo.commit([
        {
          cursor: 1,
          article: article(),
          attachment: attachment(),
          days: [day()],
          attribution: "personal",
        },
      ]),
    /fail/,
  );
  assert.equal((await repo.read()).cursor, 0);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    0,
  );
});
test("existing helper activities and descendants are hidden without removing source data", async () => {
  const { db } = await setup();
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db);
  const helper = { ...article("HELPER01"), itemType: "computerProgram" };
  await repo.record({
    sourceType: "item",
    sourceID: "1",
    event: "add",
    subject: helper,
    article: helper,
  });
  const note = {
    key: "NOTE0001",
    libraryID: 1,
    itemType: "note",
    parentKey: helper.key,
    body: "storage",
  };
  await repo.record({
    sourceType: "item",
    sourceID: "3",
    event: "add",
    subject: note,
    article: helper,
  });
  await repo.ignorePluginData(helper);
  assert.equal(
    (await repo.getActivities(undefined, 0, false, { visibleOnly: true }))
      .length,
    0,
  );
  assert.equal((await repo.getActivities()).length, 2);
});

test("native Chartero source discovers only structurally valid containers and resolves attachments in the same library", async () => {
  const native = new Connection();
  native.sqlite.exec(
    "CREATE TABLE items(itemID INTEGER,libraryID INTEGER,itemTypeID INTEGER,dateModified TEXT); CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT); CREATE TABLE fields(fieldID INTEGER,fieldName TEXT); CREATE TABLE itemData(itemID INTEGER,fieldID INTEGER,valueID INTEGER); CREATE TABLE itemDataValues(valueID INTEGER,value TEXT); CREATE TABLE deletedItems(itemID INTEGER); CREATE TABLE itemNotes(itemID INTEGER,parentItemID INTEGER,note TEXT); INSERT INTO itemTypes VALUES(1,'computerProgram'),(2,'note'); INSERT INTO fields VALUES(1,'shortTitle'); INSERT INTO itemDataValues VALUES(1,'chartero'); INSERT INTO items VALUES(10,1,1,'2020-01-01'),(11,1,2,'2020-01-02'); INSERT INTO itemData VALUES(10,1,1)",
  );
  const stamp = Date.UTC(2020, 0, 1, 10) / 1000;
  await native.queryAsync("INSERT INTO itemNotes VALUES (11,10,?)", [
    `chartero#ATTACH01\n${JSON.stringify({ pages: { 0: { p: { [stamp]: 30 } } } })}`,
  ]);
  const items = new Map();
  items.set(10, {
    id: 10,
    key: "STORE001",
    libraryID: 1,
    itemType: "computerProgram",
    getField: (k) =>
      ({
        shortTitle: "chartero",
        archiveLocation: "library:1",
        title: "Storage",
      })[k] || "",
  });
  items.set(11, {
    id: 11,
    key: "NOTE0001",
    libraryID: 1,
    itemType: "note",
    parentID: 10,
    getField: () => "",
  });
  items.set(2, {
    id: 2,
    key: "ATTACH01",
    libraryID: 1,
    itemType: "attachment",
    parentID: 1,
    getField: () => "",
  });
  items.set(1, {
    id: 1,
    key: "PAPER001",
    libraryID: 1,
    itemType: "journalArticle",
    isRegularItem: () => true,
    getField: (k) => (k === "title" ? "Paper" : ""),
  });
  let excluded = 0;
  const { ZoteroCharteroSource } = loadTS("src/modules/charteroImport.ts", {
    Zotero: {
      DB: {
        async queryAsync(sql, params) {
          const rows = await native.queryAsync(sql, params);
          // Zotero rows throw on accesses to absent columns, including toJSON.
          return rows.map(
            (row) =>
              new Proxy(row, {
                get(target, key) {
                  if (typeof key === "string" && !(key in target))
                    throw new Error(`DB column '${key}' not found`);
                  return target[key];
                },
              }),
          );
        },
      },
      Libraries: {
        userLibraryID: 1,
        getAll: () => [{ libraryID: 1, libraryType: "user" }],
      },
      URI: { getLibraryURI: (id) => `library:${id}` },
      Utilities: { Internal: { md5: require("./helpers/sqlite.cjs").hash } },
      Items: {
        getAsync: async (id) => items.get(id),
        getByLibraryAndKeyAsync: async (lib, key) =>
          [...items.values()].find(
            (item) => item.libraryID === lib && item.key === key,
          ),
      },
    },
  });
  const source = await ZoteroCharteroSource.create(
    () => false,
    async () => excluded++,
  );
  assert.equal((await source.describe()).total, 1);
  const rows = await source.read(0, 11, 25);
  assert.equal(rows.length, 1);
  const data = await source.prepare(rows[0]);
  assert.equal(data.attribution, "personal");
  assert.equal(data.days[0].seconds, 30);
  assert.equal(data.article.key, "PAPER001");
  assert.equal(excluded, 2);
  items.get(2).libraryID = 2;
  assert.equal((await source.prepare(rows[0])).article, null);
});
