const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
function env() {
  const items = new Map();
  const Zotero = {
    URI: { getLibraryURI: (id) => `https://zotero.org/groups/${id}` },
    Prefs: {
      get: (key) => (key === "Zotero.AddonItem.key" ? "STYLE001" : undefined),
    },
    Items: { getAsync: async (id) => items.get(id) },
    Libraries: { getAll: () => [{ libraryID: 1, libraryType: "user" }] },
  };
  return { items, Zotero, ...loadTS("src/modules/pluginData.ts", { Zotero }) };
}
function item(id, type, fields = {}, parentID = null) {
  return {
    id,
    key: `KEY0000${id}`,
    libraryID: 1,
    itemType: type,
    parentID,
    getField: (name) => fields[name] || "",
    isRegularItem: () => !["note", "attachment"].includes(type),
  };
}
test("containers require native structural markers, not mentions or titles alone", () => {
  const e = env();
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        shortTitle: "chartero",
        archiveLocation: "https://zotero.org/groups/1",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", { shortTitle: "chartero" }),
    ),
    false,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "journalArticle", {
        title: "Addon Item",
        shortTitle: "chartero",
      }),
    ),
    false,
  );
  assert.equal(
    e.isPluginDataContainer({
      ...item(1, "computerProgram", { title: "Addon Item" }),
      key: "STYLE001",
    }),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", { title: "Addon Item" }),
    ),
    false,
  );
});
test("descendants resolve parent ancestry read-only and do not classify ordinary note text", async () => {
  const e = env();
  const container = {
    ...item(1, "computerProgram", { title: "Addon Item" }),
    key: "STYLE001",
  };
  e.items.set(1, container);
  e.items.set(2, item(2, "note", {}, 1));
  assert.equal(await e.isPluginDataItem(item(3, "note", {}, 2)), true);
  assert.equal(
    await e.isPluginDataItem({
      ...item(4, "note"),
      getNote: () => 'Addon Item chartero#ABCDEFGH {"data":{}}',
    }),
    false,
  );
  e.items.set(5, item(5, "note", {}, 6));
  e.items.set(6, item(6, "note", {}, 5));
  assert.equal(await e.isPluginDataItem(e.items.get(5)), false);
  assert.equal(await e.isPluginDataItem(item(7, "note", {}, 999)), false);
});
test("native history excludes containers and reports identity without note content", async () => {
  const e = env();
  const container = {
    ...item(1, "computerProgram", { title: "Addon Item" }),
    key: "STYLE001",
  };
  e.items.set(1, container);
  const excluded = [];
  const { ZoteroHistorySource } = loadTS("src/modules/historyBackfill.ts", {
    Zotero: e.Zotero,
  });
  const source = new ZoteroHistorySource(async (item) => excluded.push(item));
  assert.equal(await source.snapshot({ id: 1, dateAdded: "" }), null);
  assert.equal(excluded.length, 1);
  assert.equal(excluded[0].key, "STYLE001");
  assert.equal(excluded[0].body, undefined);
});
