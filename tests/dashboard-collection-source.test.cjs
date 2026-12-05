const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
test("current collection source batches membership loads and rejects recycled identities", async () => {
  let batches = 0,
    loaded = 0;
  const relations = [
    { articleId: 10, articleKey: "A", libraryId: 1, collectionIDs: [99] },
    { articleId: 11, articleKey: "B", libraryId: 1, collectionIDs: [99] },
    { articleId: 12, articleKey: "OLD", libraryId: 1, collectionIDs: [99] },
  ];
  const api = {
    Collections: {
      getByLibrary: () => [
        { id: 1, libraryID: 1, parentID: false, name: "Research" },
      ],
    },
    Libraries: { getName: () => "Personal" },
    Items: {
      getAsync: async () => {
        batches++;
        return [
          { id: 10, key: "A", libraryID: 1, getCollections: () => [1] },
          { id: 11, key: "B", libraryID: 1, getCollections: () => [] },
          { id: 12, key: "NEW", libraryID: 1, getCollections: () => [1] },
        ];
      },
      loadDataTypes: async (_items, types) => {
        loaded++;
        assert.equal(types[0], "collections");
      },
    },
  };
  const { readDashboardCollections } = loadTS(
    "src/modules/dashboardCollections.ts",
    { Zotero: api },
  );
  const data = await readDashboardCollections(relations);
  assert.equal(batches, 1);
  assert.equal(loaded, 1);
  assert.equal(data.collections[0].name, "Research");
  assert.equal(data.relations[0].collectionIDs[0], 1);
  assert.equal(data.relations[1].collectionIDs.length, 0);
  assert.equal(data.relations[2].collectionIDs, null);
  assert.equal(relations[0].collectionIDs[0], 99);
});
test("unavailable Zotero data remains explicitly unknown rather than using stale memberships", async () => {
  const { readDashboardCollections } = loadTS(
    "src/modules/dashboardCollections.ts",
    {
      Zotero: {
        Collections: {
          getByLibrary: () => {
            throw Error("missing library");
          },
        },
        Libraries: { getName: () => "Missing" },
        Items: {
          getAsync: async () => {
            throw Error("missing items");
          },
        },
      },
    },
  );
  const data = await readDashboardCollections([
    { articleId: 10, articleKey: "A", libraryId: 1, collectionIDs: [99] },
  ]);
  assert.equal(data.collections.length, 0);
  assert.equal(data.relations[0].collectionIDs, null);
});
test("large libraries use bounded batches and a failed batch does not discard other memberships", async () => {
  const sizes = [];
  let load = 0;
  const relations = Array.from({ length: 450 }, (_, i) => ({
    articleId: i + 1,
    articleKey: "K" + (i + 1),
    libraryId: 1,
  }));
  const { readDashboardCollections } = loadTS(
    "src/modules/dashboardCollections.ts",
    {
      Zotero: {
        Libraries: { getName: () => "Personal" },
        Collections: { getByLibrary: () => [] },
        Items: {
          getAsync: async (ids) => {
            sizes.push(ids.length);
            return ids.map((id) => ({
              id,
              key: "K" + id,
              libraryID: 1,
              getCollections: () => [],
            }));
          },
          loadDataTypes: async () => {
            if (++load === 2) throw Error("batch failed");
          },
        },
      },
    },
  );
  const result = await readDashboardCollections(relations);
  assert.deepEqual(sizes, [200, 200, 50]);
  assert.equal(
    result.relations.filter((r) => r.collectionIDs === null).length,
    200,
  );
  assert.equal(
    result.relations.filter((r) => Array.isArray(r.collectionIDs)).length,
    250,
  );
});
test("collection source includes empty group libraries and RSS feeds with distinct native types", async () => {
  const api = {
    Libraries: {
      getAll: () => [
        { libraryID: 1, name: "My Library", libraryType: "user" },
        { libraryID: 2, name: "Empty Group", libraryType: "group" },
        { libraryID: 3, name: "RSS Feed", libraryType: "feed" },
      ],
      getName: (id) => ["", "My Library", "Empty Group", "RSS Feed"][id],
    },
    Collections: { getByLibrary: () => [] },
    Items: { getAsync: async () => [], loadDataTypes: async () => {} },
  };
  const { readDashboardCollections } = loadTS(
    "src/modules/dashboardCollections.ts",
    { Zotero: api },
  );
  const result = await readDashboardCollections([]);
  assert.deepEqual(
    Array.from(result.libraries, (l) => l.id),
    [1, 2, 3],
  );
  assert.equal(result.libraries[1].name, "Empty Group");
  assert.equal(result.libraries[1].type, "group");
  assert.equal(result.libraries[2].type, "feed");
});
test("many empty group libraries need no item or collection-content loads", async () => {
  let contentLoads = 0;
  const groups = Array.from({ length: 300 }, (_, i) => ({
    libraryID: i + 1,
    name: "Library " + i,
    libraryType: i ? "group" : "user",
  }));
  const { readDashboardCollections } = loadTS(
    "src/modules/dashboardCollections.ts",
    {
      Zotero: {
        Libraries: { getAll: () => groups, getName: (id) => "Library " + id },
        Collections: {
          getByLibrary: () => {
            contentLoads++;
            return [];
          },
        },
        Items: {
          getAsync: async () => {
            contentLoads++;
            return [];
          },
          loadDataTypes: async () => {
            contentLoads++;
          },
        },
      },
    },
  );
  const result = await readDashboardCollections([]);
  assert.equal(result.libraries.length, 300);
  assert.equal(contentLoads, 0);
});

test("dashboard collection metadata never loads RSS article contents or memberships", async () => {
  let reads = 0;
  const { readDashboardCollections } = loadTS(
    "src/modules/dashboardCollections.ts",
    {
      Zotero: {
        Libraries: {
          getAll: () => [{ libraryID: 3, libraryType: "feed", name: "Feed" }],
          getName: () => "Feed",
        },
        Collections: {
          getByLibrary: () => {
            reads++;
            return [];
          },
        },
        Items: {
          getAsync: async () => {
            reads++;
            return [];
          },
          loadDataTypes: async () => {
            reads++;
          },
        },
      },
    },
  );
  const result = await readDashboardCollections([
    { libraryId: 3, articleId: 42, articleKey: "FEED001" },
  ]);
  assert.equal(reads, 0);
  assert.equal(result.libraries[0].type, "feed");
  assert.equal(result.relations[0].collectionIDs, null);
});
