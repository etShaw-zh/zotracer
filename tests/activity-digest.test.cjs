const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const {
  readActivityDigest,
  categoryOf,
  parseCollectionIds,
  rankCollections,
  rollupByRoot,
} = loadTS("src/modules/activityDigest.ts");

test("the four categories match the dashboard buckets", () => {
  assert.equal(categoryOf({ subjectType: "annotation" }), "annotations");
  assert.equal(categoryOf({ subjectType: "note" }), "notes");
  assert.equal(categoryOf({ sourceType: "file" }), "reading");
  assert.equal(categoryOf({ sourceType: "tab" }), "reading");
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

function fakeDb(rows) {
  const calls = [];
  return {
    calls,
    async queryAsync(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("substr(timestamp, 1, 10)")) return rows.days ?? [];
      if (sql.includes("p.collection_ids AS ids"))
        return rows.collections ?? [];
      if (sql.includes("a.article_id IN")) return rows.types ?? [];
      if (sql.includes("GROUP BY a.article_id")) return rows.recent ?? [];
      return [];
    },
  };
}

test("the digest maps recent articles with their activity mix", async () => {
  const db = fakeDb({
    recent: [
      { id: 1, title: "Attention is all you need", count: 20 },
      { id: 2, title: null, count: 4 },
    ],
    types: [
      { id: 1, source_type: "item", subject_type: "annotation", count: 17 },
      { id: 1, source_type: "file", subject_type: "journalArticle", count: 3 },
      { id: 2, source_type: "file", subject_type: "journalArticle", count: 4 },
    ],
    collections: [{ ids: "[3]", count: 20 }],
    days: [{ day: "2026-05-10", count: 7 }],
  });
  const digest = await readActivityDigest(db, new Date("2026-05-10T12:00:00"));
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
  assert.equal(digest.collectionTotal, 20);
  assert.equal(digest.days.length, 1);
});

test("an empty database produces empty sections instead of throwing", async () => {
  const digest = await readActivityDigest(fakeDb({}), new Date());
  assert.equal(digest.recent.length, 0);
  assert.equal(digest.collections.length, 0);
  assert.equal(digest.collectionTotal, 0);
  assert.equal(digest.days.length, 0);
});

test("queries only read visible activities and window the collections", async () => {
  const db = fakeDb({ recent: [], collections: [], types: [], days: [] });
  await readActivityDigest(db, new Date("2026-05-10T12:00:00"), {
    recentLimit: 3,
    collectionDays: 30,
  });
  const recent = db.calls.find((call) =>
    call.sql.includes("GROUP BY a.article_id"),
  ).sql;
  assert.match(recent, /a\.visible=1/);
  assert.match(recent, /LIMIT \?/);
  const collections = db.calls.find((call) =>
    call.sql.includes("p.collection_ids AS ids"),
  );
  assert.match(collections.sql, /a\.visible=1/);
  assert.equal(collections.params[0], "2026-04-11 00:00:00");
});

test("the per-article detail query binds each article id", async () => {
  const db = fakeDb({
    recent: [
      { id: 1, title: "A", count: 2 },
      { id: 2, title: "B", count: 1 },
    ],
    types: [],
  });
  await readActivityDigest(db, new Date("2026-05-10T12:00:00"));
  const detail = db.calls.find((call) => call.sql.includes("a.article_id IN"));
  assert.match(detail.sql, /IN \(\?,\?\)/);
  assert.equal(JSON.stringify(detail.params), "[1,2]");
  assert.match(detail.sql, /a\.visible=1/);
});
