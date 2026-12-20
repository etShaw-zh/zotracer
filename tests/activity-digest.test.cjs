const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");
const {
  readActivityDigest,
  categoryOf,
  parseCollectionIds,
  rankCollections,
  rollupByRoot,
} = loadTS("src/modules/activityDigest.ts");

test("the five categories match the dashboard buckets", () => {
  assert.equal(categoryOf({ subjectType: "annotation" }), "annotations");
  assert.equal(categoryOf({ subjectType: "note" }), "notes");
  assert.equal(categoryOf({ sourceType: "file" }), "reading");
  assert.equal(categoryOf({ sourceType: "tab" }), "reading");
  assert.equal(
    categoryOf({ sourceType: "chartero", subjectType: "attachment" }),
    "reading",
  );
  assert.equal(
    categoryOf({
      sourceType: "file",
      sourceEvent: "rename",
      subjectType: "attachment",
    }),
    "attachments",
  );
  assert.equal(categoryOf({ subjectType: "attachment" }), "attachments");
  assert.equal(categoryOf({ subjectType: "journalArticle" }), "library");
  assert.equal(categoryOf({}), "library");
});

test("collection ids survive the JSON snapshot and reject junk", () => {
  assert.equal(JSON.stringify(parseCollectionIds("[3,5,7]")), '["3","5","7"]');
  assert.equal(JSON.stringify(parseCollectionIds('["a",null]')), '["a"]');
  assert.equal(parseCollectionIds("not json").length, 0);
  assert.equal(parseCollectionIds(null).length, 0);
  assert.equal(parseCollectionIds("{}").length, 0);
});

test("the collection ranking sums per-article counts and keeps the busiest", () => {
  const ranked = rankCollections(
    [
      { ids: "[1,2]", count: 10 },
      { ids: "[1]", count: 5 },
      { ids: "[3]", count: 2 },
      { ids: null, count: 4 },
    ],
    2,
  );
  assert.equal(
    JSON.stringify(ranked.collections.map((row) => [row.id, row.count])),
    '[["1",15],["2",10]]',
  );
  assert.equal(ranked.total, 21);
});

test("collections roll up to their top-level ancestor", () => {
  const root = (id) => ({ 3: "3", 4: "3", 5: "5" })[id] || id;
  const rolled = rollupByRoot(
    [
      { id: "3", count: 10 },
      { id: "4", count: 6 },
      { id: "5", count: 2 },
    ],
    root,
    4,
  );
  assert.equal(
    JSON.stringify(rolled.map((row) => [row.id, row.count])),
    '[["3",16],["5",2]]',
  );
});

test("each article contributes only once per root, even across sibling collections", () => {
  const rows = [
    { ids: "[11,12,12,21]", count: 5 },
    { ids: "[11]", count: 4 },
    { ids: "[12]", count: 4 },
    { ids: "[21]", count: 6 },
  ];
  const rootOf = (id) => id[0];
  const ranked = rankCollections(rows, 10);
  assert.equal(ranked.total, 19);
  assert.deepEqual(
    Array.from(rollupByRoot(ranked.collections, rootOf, 10), (r) => [
      r.id,
      r.count,
    ]),
    [
      ["1", 13],
      ["2", 11],
    ],
  );
  const folded = rankCollections(rows, 1, rootOf);
  assert.deepEqual(
    Array.from(folded.collections, (r) => [r.id, r.count]),
    [["1", 13]],
  );
});

test("a collection that no longer resolves keeps its own id", () => {
  const rolled = rollupByRoot([{ id: "9", count: 4 }], () => "", 4);
  assert.equal(rolled.length, 1);
  assert.equal(rolled[0].id, "9");
  assert.equal(rolled[0].count, 4);
});

test("the rollup keeps only the busiest roots", () => {
  const root = (id) => (id === "a" || id === "b" ? "a" : "c");
  const rolled = rollupByRoot(
    [
      { id: "a", count: 1 },
      { id: "b", count: 1 },
      { id: "c", count: 9 },
    ],
    root,
    1,
  );
  assert.equal(rolled.length, 1);
  assert.equal(rolled[0].id, "c");
  assert.equal(rolled[0].count, 9);
});

function fakeDb(events) {
  const calls = [];
  return {
    calls,
    async queryAsync(sql, params = []) {
      calls.push({ sql, params });
      const token = sql.match(/^[^a-z]*[^ ]+/i)?.[0].toLowerCase();
      if (!["select", "pragma"].includes(token)) return undefined;
      return events;
    },
  };
}

function event(overrides) {
  return {
    id: 1,
    timestamp: "2026-05-10 10:00:00",
    sourceType: "item",
    sourceEvent: "add",
    attachmentId: null,
    articleId: 1,
    subject_type: "annotation",
    title: "Attention is all you need",
    ids: "[3]",
    ...overrides,
  };
}

test("the digest maps recent articles with their activity mix", async () => {
  const events = [];
  for (let i = 0; i < 17; i++)
    events.push(
      event({
        id: i + 1,
        timestamp: `2026-05-10 09:${String(i).padStart(2, "0")}:00`,
      }),
    );
  for (let i = 0; i < 3; i++)
    events.push(
      event({
        id: 30 + i,
        timestamp: `2026-05-10 11:0${i}:00`,
        sourceType: "file",
        sourceEvent: "open",
        attachmentId: 100 + i,
        subject_type: "journalArticle",
      }),
    );
  for (let i = 0; i < 4; i++)
    events.push(
      event({
        id: 40 + i,
        timestamp: `2026-05-10 08:0${i}:00`,
        sourceType: "file",
        sourceEvent: "open",
        attachmentId: 200 + i,
        articleId: 2,
        subject_type: "journalArticle",
        title: null,
        ids: null,
      }),
    );
  const db = fakeDb(events);
  const digest = await readActivityDigest(db, new Date("2026-05-10T22:00:00"));
  assert.equal(digest.recent.length, 2);
  assert.equal(digest.recent[0].title, "Attention is all you need");
  assert.equal(digest.recent[0].total, 20);
  assert.equal(
    JSON.stringify(
      digest.recent[0].types.map((type) => [type.category, type.count]),
    ),
    '[["annotations",17],["reading",3]]',
  );
  assert.equal(digest.recent[1].title, null);
  assert.equal(digest.collectionTotal, 24);
  assert.equal(digest.days.length, 1);
  assert.equal(digest.days[0].count, 24);
});

test("the digest collapses a reading session to one activity", async () => {
  const events = [
    event({
      id: 1,
      timestamp: "2026-05-10 10:00:00",
      sourceType: "tab",
      sourceEvent: "select",
      attachmentId: 7,
      subject_type: "journalArticle",
    }),
    event({
      id: 2,
      timestamp: "2026-05-10 10:00:01",
      sourceType: "file",
      sourceEvent: "open",
      attachmentId: 7,
      subject_type: "journalArticle",
    }),
    event({
      id: 3,
      timestamp: "2026-05-10 10:05:00",
      sourceType: "file",
      sourceEvent: "pageChange",
      attachmentId: 7,
      subject_type: "journalArticle",
    }),
    event({
      id: 4,
      timestamp: "2026-05-10 10:10:00",
      sourceType: "tab",
      sourceEvent: "close",
      attachmentId: 7,
      subject_type: "journalArticle",
    }),
  ];
  const digest = await readActivityDigest(
    fakeDb(events),
    new Date("2026-05-10T22:00:00"),
  );
  assert.equal(digest.recent[0].total, 1);
  assert.equal(digest.days[0].count, 1);
});

test("an empty database produces empty sections instead of throwing", async () => {
  const digest = await readActivityDigest(fakeDb([]), new Date());
  assert.equal(digest.recent.length, 0);
  assert.equal(digest.collections.length, 0);
  assert.equal(digest.collectionTotal, 0);
  assert.equal(digest.days.length, 0);
});

test("the digest handles continuing sessions, local cutoffs and independent history and collection windows", async () => {
  const db = new Connection();
  try {
    await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
    await db.queryAsync(
      "INSERT INTO items (id,identity_key,zotero_key,library_id,item_type,collection_ids) VALUES (1,'paper','PAPER',1,'journalArticle','[11,12]'),(2,'pdf','PDF',1,'attachment',NULL)",
    );
    await db.queryAsync("INSERT INTO articles (item_id) VALUES (1)");
    for (const [index, [timestamp, source, event, details]] of [
      ["2026-05-09 23:30:00", "file", "open"],
      ["2026-05-10 00:00:00", "file", "pageChange"],
      ["2026-05-10 00:10:00", "tab", "close"],
      ["2026-05-10 00:11:00", "tab", "select"],
      ["2026-05-10 10:45:00", "chartero", "import"],
      ["2026-05-10 12:00:00", "item", "add", { itemType: "annotation" }],
      ["2026-05-10 12:00:01", "file", "open"],
    ].entries()) {
      await db.queryAsync(
        "INSERT INTO activities (timestamp,recorded_at,event_type,subject_item_id,article_id,attachment_id,source_type,source_event,source_id,details_json) VALUES (?,0,'test',2,1,2,?,?,?,?)",
        [
          timestamp,
          source,
          event,
          String(index),
          JSON.stringify(details || {}),
        ],
      );
    }
    const now = new Date(2026, 4, 10, 12);
    for (const collectionDays of [1, 2]) {
      const digest = await readActivityDigest(db, now, {
        historyDays: 1,
        collectionDays,
      });
      const expected = collectionDays === 1 ? 3 : 4;
      assert.deepEqual(
        Array.from(digest.days, (d) => [d.day, d.count]),
        [["2026-05-10", 3]],
      );
      assert.equal(digest.recent[0].total, 3);
      assert.deepEqual(
        Array.from(digest.recent[0].types, (t) => [t.category, t.count]),
        [
          ["reading", 2],
          ["annotations", 1],
        ],
      );
      assert.equal(digest.collectionTotal, expected);
      assert.equal(
        rollupByRoot(digest.collections, () => "1", 1)[0].count,
        expected,
      );
    }
  } finally {
    await db.closeDatabase();
  }
});

test("the digest reads only visible, windowed rows and excludes feeds", async () => {
  const db = fakeDb([]);
  await readActivityDigest(db, new Date("2026-05-10T12:00:00"), {
    recentLimit: 3,
    collectionDays: 30,
    excludeLibraryIDs: [4, 5, 4],
  });
  assert.equal(db.calls.length, 1);
  const sql = db.calls[0].sql;
  assert.match(sql, /a\.visible=1/);
  assert.match(sql, /a\.timestamp>=\?/);
  assert.match(sql, /NOT IN \(\?,\?\)/);
  assert.match(sql, /a\.timestamp<=\?/);
  assert.deepEqual(Array.from(db.calls[0].params), [
    "2020-11-17 23:30:00",
    "2026-05-10 12:00:00",
    4,
    5,
  ]);
});
