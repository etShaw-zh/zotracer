const assert = require("node:assert/strict");
const { test, before } = require("node:test");
let model;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
});
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");

function modules() {
  return {
    ...loadTS("src/modules/db/migration.ts"),
    ...loadTS("src/modules/db/repository.ts"),
    ...loadTS("src/modules/db/dashboard.ts"),
  };
}

const ITEMS = [
  [1, "ART00001", "ART00001", 1, "journalArticle", null, "First article"],
  [2, "ANN00001", "ANN00001", 1, "annotation", 1, null],
  [3, "NOTE0001", "NOTE0001", 1, "note", 1, null],
  [4, "ART00002", "ART00002", 1, "journalArticle", null, "Second article"],
];

const ACTIVITIES = [
  // day one: annotation, note, reading, library
  [
    1,
    "2026-01-01 08:00:00",
    "annotation_add",
    2,
    1,
    "item",
    "add",
    "annotation",
  ],
  [2, "2026-01-01 09:00:00", "note_add", 3, 1, "item", "add", "note"],
  [3, "2026-01-01 10:00:00", "tab_select", null, 1, "tab", "select", null],
  [
    4,
    "2026-01-01 11:00:00",
    "collection-item_add",
    null,
    1,
    "collection-item",
    "add",
    null,
  ],
  // day two: annotation, note, reading
  [
    5,
    "2026-01-02 08:00:00",
    "annotation_add",
    2,
    4,
    "item",
    "add",
    "annotation",
  ],
  [6, "2026-01-02 09:00:00", "note_add", 3, 4, "item", "add", "note"],
  [
    7,
    "2026-01-02 10:00:00",
    "file_pageChange",
    null,
    4,
    "file",
    "pageChange",
    null,
  ],
  // outside the requested range
  [
    8,
    "2026-01-03 08:00:00",
    "annotation_add",
    2,
    1,
    "item",
    "add",
    "annotation",
  ],
  [
    9,
    "2025-12-31 08:00:00",
    "annotation_add",
    2,
    1,
    "item",
    "add",
    "annotation",
  ],
];

const INSERT = `INSERT INTO activities (id,timestamp,recorded_at,event_type,subject_item_id,article_id,source_type,source_event,source_id,details_json,visible)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`;

async function seed(db) {
  for (const item of ITEMS)
    await db.queryAsync(
      "INSERT INTO items (id,identity_key,zotero_key,library_id,item_type,parent_item_id,title) VALUES (?,?,?,?,?,?,?)",
      item,
    );
  // activities.article_id references articles(item_id), not items(id).
  await db.queryAsync("INSERT INTO articles (item_id,doi) VALUES (1,?)", [
    "10.1/first",
  ]);
  await db.queryAsync("INSERT INTO articles (item_id,doi) VALUES (4,?)", [
    "10.1/second",
  ]);
  for (const [
    id,
    timestamp,
    eventType,
    subject,
    article,
    sourceType,
    sourceEvent,
    itemType,
  ] of ACTIVITIES)
    await db.queryAsync(INSERT, [
      id,
      timestamp,
      Date.parse(timestamp.replace(" ", "T")),
      eventType,
      subject,
      article,
      sourceType,
      sourceEvent,
      `source-${id}`,
      JSON.stringify(itemType ? { itemType } : {}),
      1,
    ]);
}

async function setup() {
  const { initializeDatabase, ActivityRepository, readDashboardSummary } =
    modules();
  const db = new Connection();
  await initializeDatabase(db);
  await seed(db);
  return { db, repo: new ActivityRepository(db, hash), readDashboardSummary };
}

const rangeStart = new Date(2026, 0, 1, 0, 0, 0, 0);
const rangeEnd = new Date(2026, 0, 2, 23, 59, 59, 999);
const from = +rangeStart;
const to = +rangeEnd;

test("the first-screen summary matches the dashboard model", async () => {
  const { db, repo, readDashboardSummary } = await setup();
  const summary = await readDashboardSummary(db, { from, to });

  const rows = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
    from,
    to,
  });
  const filtered = model.filterActivities(rows, {
    start: rangeStart,
    end: rangeEnd,
  });
  const expected = model.summarize(filtered);
  const daily = model
    .daily(filtered)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  assert.equal(summary.total, expected.total);
  assert.equal(summary.articles, expected.articles);
  assert.equal(summary.activeDays, expected.activeDays);
  assert.equal(summary.first, "2026-01-01 08:00:00");
  assert.equal(summary.last, "2026-01-02 10:00:00");
  assert.equal(summary.annotations, expected.annotations);
  assert.equal(summary.notes, expected.notes);
  assert.equal(summary.reading, expected.reading);
  assert.equal(
    summary.library,
    expected.categories.find((category) => category.id === "library").count,
  );
  assert.deepEqual(
    Array.from(summary.daily, ({ date, total }) => ({ date, total })),
    daily.map(({ date, total }) => ({ date, total })),
  );
});

test("range queries page in SQL and count only matching visible rows", async () => {
  const { repo } = await setup();
  const options = { visibleOnly: true, from, to };

  assert.equal(await repo.countActivities(false, options), 7);
  assert.deepEqual(
    (await repo.getActivities(2, 0, false, options)).map((row) => row.id),
    [7, 6],
  );
  assert.deepEqual(
    (await repo.getActivities(2, 2, false, options)).map((row) => row.id),
    [5, 4],
  );
  assert.equal(
    await repo.countActivities(false, {
      ...options,
      to: +new Date(2026, 0, 1, 23, 59, 59, 999),
    }),
    4,
    "a single-day range is inclusive and bounded",
  );
});

test("hidden activities stay out of pages and counts", async () => {
  const { db, repo } = await setup();
  await db.queryAsync(INSERT, [
    100,
    "2026-01-02 23:00:00",
    Date.parse("2026-01-02T23:00:00"),
    "annotation_add",
    2,
    1,
    "item",
    "add",
    "source-100",
    JSON.stringify({ itemType: "annotation" }),
    0,
  ]);
  const rows = await repo.getActivities(undefined, 0, false, {
    visibleOnly: true,
    from,
    to,
  });
  assert.ok(!rows.some((row) => row.id === 100));
  assert.equal(
    await repo.countActivities(false, { visibleOnly: true, from, to }),
    7,
  );
});

test("range scans use the additive visible-time index", async () => {
  const { db } = await setup();
  // EXPLAIN is a SQLite diagnostic, outside Zotero queryAsync.
  const plan = db.sqlite
    .prepare(
      `EXPLAIN QUERY PLAN SELECT a.id FROM activities a
     WHERE a.visible=1 AND a.timestamp>=? AND a.timestamp<=?
     ORDER BY a.timestamp DESC,a.id DESC LIMIT 10`,
    )
    .all("2026-01-01 00:00:00", "2026-01-02 23:59:59");
  assert.ok(
    plan.some((row) => /activities_visible_time/.test(row.detail)),
    JSON.stringify(plan),
  );
});

test("dashboard summary avoids unbound LIKE clauses rejected by Zotero", async () => {
  const { db, readDashboardSummary } = await setup();
  const strict = {
    queryAsync(sql, params) {
      assert.doesNotMatch(sql, /\bLIKE\b/i);
      return db.queryAsync(sql, params);
    },
  };
  const summary = await readDashboardSummary(strict, {
    from: Date.UTC(2026, 0, 1),
    to: Date.UTC(2026, 11, 31),
  });
  assert.equal(typeof summary.total, "number");
});

test("invalid ranges are rejected", async () => {
  const { db, repo, readDashboardSummary } = await setup();
  await assert.rejects(
    repo.getActivities(10, 0, false, {
      visibleOnly: true,
      from: Number.NaN,
    }),
    /range/i,
  );
  await assert.rejects(readDashboardSummary(db, { to: Infinity }), /range/i);
});

test("summary respects sessions across midnight, closing and reopening, without loading note bodies", async () => {
  const { db, readDashboardSummary } = await setup();
  for (const [id, time, action] of [
    [10, "2025-12-31 23:55:00", "open"],
    [11, "2026-01-01 00:02:00", "pageChange"],
    [12, "2026-01-01 00:04:00", "close"],
    [13, "2026-01-01 00:06:00", "open"],
    [14, "2026-01-01 00:07:00", "pageChange"],
  ]) {
    await db.queryAsync(INSERT, [
      id,
      time,
      1,
      "attachment_opened",
      null,
      1,
      "file",
      action,
      String(id),
      "{}",
      1,
    ]);
  }
  const summary = await readDashboardSummary(db, { from, to });
  assert.equal(summary.total, 8);
  assert.equal(summary.reading, 3);
  assert.equal(summary.first, "2026-01-01 00:06:00");
  assert.equal(summary.daily[0].total, 5);
  const { readMetricRows } = modules();
  const rows = await readMetricRows(db, { from, to }, [1]);
  assert.equal(rows.length, 0);
  // Session aggregation leaves the original reading events intact.
  const [stored] = await db.queryAsync(
    "SELECT COUNT(*) AS total,COUNT(DISTINCT article_id) AS articles FROM activities WHERE visible=1",
  );
  assert.equal(stored.total, 14);
  assert.equal(stored.articles, 2);
});

test("incremental status refresh preserves prior days and a session spanning midnight", async () => {
  const { db } = await setup();
  const { ActivitySummaryCache, readEffectiveActivitySummary } = loadTS(
    "src/modules/activitySummary.ts",
  );
  const cache = new ActivitySummaryCache();
  const now = new Date(2026, 0, 3, 12);
  const insert = (id, time, event) =>
    db.queryAsync(INSERT, [
      id,
      time,
      1,
      "attachment_opened",
      null,
      1,
      "file",
      event,
      String(id),
      "{}",
      1,
    ]);
  await insert(10, "2026-01-02 23:55:00", "open");
  await cache.read(db, now, []);
  await insert(11, "2026-01-03 00:03:00", "pageChange");
  cache.invalidate(now);
  const actual = await cache.read(db, now, []);
  assert.deepEqual(actual, await readEffectiveActivitySummary(db, now));
});

test("badge checks reuse activity metrics, refresh publications and rebuild for late events", async () => {
  const { db } = await setup();
  const { BadgeProgressCache, badgeStates } = loadTS(
    "src/modules/badgeProgress.ts",
  );
  const { readMetricRows } = modules();
  const cache = new BadgeProgressCache();
  let scans = 0;
  const query = db.queryAsync.bind(db);
  db.queryAsync = (sql, ...args) => {
    if (sql.includes("ORDER BY a.timestamp,a.id")) scans++;
    return query(sql, ...args);
  };
  const pubs = Array.from({ length: 10 }, (_, id) => ({
    id,
    timestamp: "2026-01-01",
  }));
  await cache.read(db, [], []);
  const refreshed = await cache.read(db, [], pubs);
  assert.equal(scans, 1);
  assert.ok(refreshed.some((b) => b.id === "publications"));
  for (const time of [
    "2026-02-01 09:00:00",
    "2026-02-01 09:05:00",
    "2026-02-02 10:00:00",
    "2026-02-03 11:00:00",
    "2026-01-15 08:00:00",
  ]) {
    const id = 100 + scans;
    await db.queryAsync(INSERT, [
      id,
      time,
      1,
      "attachment_opened",
      null,
      1,
      "file",
      "open",
      String(id),
      "{}",
      1,
    ]);
    cache.invalidate(new Date(time.replace(" ", "T")));
    assert.deepEqual(
      await cache.read(db, [], pubs),
      badgeStates(await readMetricRows(db), pubs),
    );
  }
  assert.ok((await cache.read(db, [], pubs)).some((b) => b.id === "rhythm"));
  assert.equal((await cache.read(db, [1], [])).length, 0);
  cache.invalidate();
  assert.deepEqual(
    await cache.read(db, [], []),
    badgeStates(await readMetricRows(db), []),
  );
});

test("packed previews preserve structured fields, tags and Unicode", async () => {
  const { db, repo } = await setup();
  await db.queryAsync("INSERT INTO tags VALUES(1,'1',1,?)", ['方法 "β"']);
  await db.queryAsync("INSERT INTO item_tags VALUES(2,1,1)");
  await db.queryAsync("UPDATE activities SET details_json=? WHERE id=1", [
    JSON.stringify({
      itemType: "annotation",
      annotationTags: ["甲"],
      collectionIds: [1, 2],
      annotationColor: "#ffffff",
    }),
  ]);
  const raw = await repo.getActivities();
  const preview = await repo.getActivities(undefined, 0, false, {
    summary: true,
  });
  for (const [i, row] of preview.entries()) {
    assert.deepEqual(
      { ...row, subjectTags: null },
      { ...raw[i], subjectTags: null },
    );
  }
  assert.equal(
    JSON.stringify(preview.find((row) => row.id === 1).subjectTags),
    JSON.stringify([{ tag: '方法 "β"', type: 1 }]),
  );
});

test("current collection membership filters dashboard pages, status, reports and digest before pagination", async () => {
  const { db, repo, readDashboardSummary } = await setup();
  await db.queryAsync(
    "UPDATE items SET identity_key='library:1:key:' || zotero_key",
  );
  const native = new Connection();
  native.sqlite.exec(`
 CREATE TABLE collections(collectionID INTEGER,libraryID INTEGER,key TEXT,parentCollectionID INTEGER);
 CREATE TABLE deletedCollections(collectionID INTEGER);
 CREATE TABLE items(itemID INTEGER,libraryID INTEGER,key TEXT);
 CREATE TABLE collectionItems(collectionID INTEGER,itemID INTEGER);
 INSERT INTO collections VALUES(1,1,'ROOT',NULL),(2,1,'CHILD',1),(3,2,'ROOT',NULL),(4,1,'OTHER',NULL),(5,1,'TRASH',1);
 INSERT INTO deletedCollections VALUES(5);
 INSERT INTO items VALUES(11,1,'ART00001'),(12,1,'ART00002'),(13,2,'ART00001');
 INSERT INTO collectionItems VALUES(2,11),(4,11),(5,12),(3,13);`);
  let setting = '["1:ROOT"]';
  const { excludedItemKeys, filterMembers } = loadTS(
    "src/modules/collectionScope.ts",
    { Zotero: { Prefs: { get: () => setting }, DB: native } },
  );
  const excludedItems = await excludedItemKeys();
  assert.equal(excludedItems, '["library:1:key:ART00001"]');
  const options = { from, to, excludedItems, visibleOnly: true };
  assert.equal(await repo.countActivities(false, options), 3);
  assert.deepEqual(
    (await repo.getActivities(2, 0, false, options)).map((r) => r.id),
    [7, 6],
  );
  assert.equal((await readDashboardSummary(db, options)).total, 3);
  assert.equal(
    filterMembers(await repo.getDashboardRelations(), excludedItems).length,
    1,
  );
  const { ActivitySummaryCache } = loadTS("src/modules/activitySummary.ts");
  const cache = new ActivitySummaryCache();
  assert.equal((await cache.read(db, rangeEnd, [], excludedItems)).total, 3);
  const { readActivityDigest } = loadTS("src/modules/activityDigest.ts");
  const digest = await readActivityDigest(db, rangeEnd, { excludedItems });
  assert.equal(
    digest.days.reduce((n, x) => n + x.count, 0),
    3,
  );
  await native.queryAsync("DELETE FROM collectionItems WHERE collectionID=2");
  assert.equal(await excludedItemKeys(), "");
  assert.equal(
    (await cache.read(db, rangeEnd, [], await excludedItemKeys())).total,
    8,
  );
  setting = '["2:ROOT"]';
  assert.equal(await excludedItemKeys(), '["library:2:key:ART00001"]');
  setting = "[]";
  assert.equal(await excludedItemKeys(), "");
  assert.equal(
    await repo.countActivities(false, { from, to, visibleOnly: true }),
    7,
  );
});
