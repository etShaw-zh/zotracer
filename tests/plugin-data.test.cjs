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
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        title: "ZoteroStyle",
        archive: "ZoteroStyle",
        programmingLanguage: "JSON",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        programmingLanguage: "JSON",
        url: "https://github.com/MuiseDestiny/ZoteroStyle",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        title: "Addon Item",
        citationKey: "AddonItem",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        title: "Addon Item",
        extra: "Citation Key: AddonItem",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        shortTitle: "careertracker-readlog",
        archiveLocation: "https://zotero.org/groups/1",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        shortTitle: "careertracker-readlog",
        programmingLanguage: "JSON",
      }),
    ),
    true,
  );
  assert.equal(
    e.isPluginDataContainer(
      item(1, "computerProgram", {
        title: "Awesome WordPress",
      }),
    ),
    false,
  );
  // Missing citationKey field throws on older Zotero 7 builds; helper safely falls back.
  assert.equal(
    e.isPluginDataContainer({
      ...item(1, "computerProgram", {
        title: "Addon Item",
        extra: "Citation Key: AddonItem",
      }),
      getField: (name) => {
        if (name === "citationKey") throw new Error("Invalid field");
        return name === "title"
          ? "Addon Item"
          : name === "extra"
            ? "Citation Key: AddonItem"
            : "";
      },
    }),
    true,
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
  // Legacy uninstalled Zotero Style Addon Item without pref or citationKey still catches readingTime notes
  e.items.set(8, item(8, "computerProgram", { title: "Addon Item" }));
  assert.equal(
    await e.isPluginDataItem({
      ...item(9, "note", {}, 8),
      getNote: () =>
        '<p>24DAHNB4 {"readingTime":{"page":16,"data":{"0":60}}}</p>',
    }),
    true,
  );
  // Ordinary note under a normal item is not excluded even with readingTime text
  e.items.set(10, item(10, "journalArticle", { title: "Normal Paper" }));
  assert.equal(
    await e.isPluginDataItem({
      ...item(11, "note", {}, 10),
      getNote: () =>
        '<p>24DAHNB4 {"readingTime":{"page":16,"data":{"0":60}}}</p>',
    }),
    false,
  );
  e.items.set(5, item(5, "note", {}, 6));
  e.items.set(6, item(6, "note", {}, 5));
  assert.equal(await e.isPluginDataItem(e.items.get(5)), false);
  assert.equal(await e.isPluginDataItem(item(7, "note", {}, 999)), false);
});
test("a scan reuses ancestry verdicts instead of reloading shared ancestors", async () => {
  const items = new Map();
  let loads = 0;
  const Zotero = {
    URI: { getLibraryURI: (id) => `https://zotero.org/groups/${id}` },
    Prefs: { get: () => undefined },
    Items: {
      getAsync: async (id) => {
        const found = items.get(id);
        if (found) loads++;
        return found;
      },
    },
    Libraries: { getAll: () => [{ libraryID: 1, libraryType: "user" }] },
  };
  const { createPluginDataClassifier, isPluginDataItem } = loadTS(
    "src/modules/pluginData.ts",
    { Zotero },
  );
  const classify = createPluginDataClassifier();
  items.set(1, item(1, "journalArticle", { title: "Paper" }));
  items.set(2, item(2, "attachment", { title: "p.pdf" }, 1));
  items.set(3, item(3, "annotation", {}, 2));
  items.set(4, item(4, "annotation", {}, 2));

  assert.equal(await classify(items.get(3)), false);
  assert.equal(loads, 2, "the first annotation walks attachment and article");
  assert.equal(await classify(items.get(4)), false);
  assert.equal(loads, 2, "a sibling annotation reuses the cached verdict");
  assert.equal(await isPluginDataItem(items.get(4)), false);

  items.set(
    5,
    item(5, "computerProgram", {
      shortTitle: "chartero",
      archiveLocation: "https://zotero.org/groups/1",
    }),
  );
  items.set(6, item(6, "note", {}, 5));
  assert.equal(await classify(items.get(6)), true);

  // A legacy reading note is still detected through a cached parent verdict without reloading the parent.
  items.set(8, item(8, "computerProgram", { title: "Addon Item" }));
  items.set(9, item(9, "note", {}, 8));
  assert.equal(await classify(items.get(9)), false);
  const loadsBeforeCachedNote = loads;
  assert.equal(
    await classify({
      ...items.get(9),
      getNote: () =>
        '<p>24DAHNB4 {"readingTime":{"page":16,"data":{"0":60}}}</p>',
    }),
    true,
  );
  assert.equal(
    loads,
    loadsBeforeCachedNote,
    "a note under a cached parent reuses the cached metadata without reloading",
  );
  // Ordinary notes also avoid reloading their cached parent article.
  items.set(10, item(10, "note", {}, 1));
  const loadsBeforeOrdinaryNote = loads;
  assert.equal(await classify(items.get(10)), false);
  assert.equal(loads, loadsBeforeOrdinaryNote);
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
