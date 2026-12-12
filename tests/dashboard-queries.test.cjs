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
    summary.daily.map(({ date, total }) => ({ date, total })),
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
