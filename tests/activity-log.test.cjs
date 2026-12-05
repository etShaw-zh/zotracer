const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
function item(id, type, parentID = null) {
  return {
    id,
    key: `KEY0000${id}`,
    libraryID: 1,
    itemType: type,
    parentID,
    deleted: false,
    getField(name) {
      return (
        { title: `Item ${id}`, publicationTitle: "Journal", ISSN: "1234-5679" }[
          name
        ] || ""
      );
    },
    getTags: () => [],
    getCollections: () => [],
    getCreators: () => [],
    getNote: () => "<p>note</p>",
    annotationText: "quote",
    annotationComment: "comment",
    annotationColor: "#ffff00",
    annotationType: "highlight",
  };
}
function setup(items) {
  const records = [],
    sync = [];
  const manager = {
    async logActivity(v) {
      records.push(v);
    },
    async syncItem(v) {
      sync.push(v);
    },
    async findItemByLocalID(id) {
      return id === 9
        ? {
            key: "DELETED9",
            localID: 9,
            libraryID: 1,
            itemType: "note",
            parentKey: null,
          }
        : undefined;
    },
  };
  const Zotero = {
    Items: { getAsync: async (id) => items.get(id) },
    Reader: {
      getByTabID: (id) => (id === "tab-one" ? { itemID: 2 } : undefined),
    },
  };
  const { ActivityLog } = loadTS("src/modules/activitiesLog.ts", {
    Zotero,
    __imports: {
      "./database": { DatabaseManager: { getInstance: () => manager } },
    },
  });
  return { ActivityLog, Zotero, records, sync, manager };
}
test("every batch item is resolved with its own ancestry", async () => {
  const env = setup(
    new Map([
      [1, item(1, "journalArticle")],
      [2, item(2, "attachment", 1)],
      [3, item(3, "annotation", 2)],
      [4, item(4, "journalArticle")],
      [5, item(5, "note", 4)],
    ]),
  );
  await env.ActivityLog.logActivity({
    event: "add",
    type: "item",
    ids: [3, 5],
  });
  assert.equal(env.records.length, 2);
  assert.equal(env.records[0].article.localID, 1);
  assert.equal(env.records[1].article.localID, 4);
  assert.equal(env.records[0].subject.body, "quote");
  assert.equal(env.records[1].subject.body, "<p>note</p>");
  assert.equal(env.Zotero.CURRENT_ARTICLE, undefined);
});
test("tab IDs resolve through reader and background notifications are ignored", async () => {
  const env = setup(
    new Map([
      [1, item(1, "journalArticle")],
      [2, item(2, "attachment", 1)],
    ]),
  );
  await env.ActivityLog.logActivity({
    event: "select",
    type: "tab",
    ids: ["tab-one"],
  });
  assert.equal(env.records[0].subject.localID, 2);
  for (const event of ["download", "redraw", "index", "refresh"])
    await env.ActivityLog.logActivity({ event, type: "item", ids: [1] });
  assert.equal(env.records.length, 1);
});
test("deleted subjects use cached identity rather than dereferencing missing Zotero items", async () => {
  const env = setup(new Map());
  await env.ActivityLog.logActivity({
    event: "delete",
    type: "item",
    ids: [9],
  });
  assert.equal(env.records[0].subject.key, "DELETED9");
  assert.equal(env.records[0].subject.deleted, true);
});
test("stop waits for notifications still resolving their subjects", async () => {
  const env = setup(new Map([[1, item(1, "journalArticle")]]));
  let finish;
  const gate = new Promise((resolve) => (finish = resolve));
  env.Zotero.Items.getAsync = async () => {
    await gate;
    return item(1, "journalArticle");
  };
  const pending = env.ActivityLog.logActivity({
    event: "add",
    type: "item",
    ids: [1],
  });
  let stopped = false;
  const closing = env.ActivityLog.stop().then(() => (stopped = true));
  await new Promise(setImmediate);
  assert.equal(stopped, false);
  finish();
  await Promise.all([pending, closing]);
  assert.equal(env.records.length, 1);
  await env.ActivityLog.logActivity({ event: "add", type: "item", ids: [1] });
  assert.equal(env.records.length, 1);
});

test("data is loaded before snapshotting and creator roles remain intact", async () => {
  const paper = item(1, "journalArticle");
  let loaded = false;
  paper.loadAllData = async () => {
    loaded = true;
  };
  paper.getTags = () => {
    assert.ok(loaded);
    return [];
  };
  paper.getCreatorsJSON = () => [
    { firstName: "A", lastName: "Editor", creatorType: "editor" },
  ];
  const env = setup(new Map([[1, paper]]));
  await env.ActivityLog.logActivity({ event: "add", type: "item", ids: [1] });
  assert.equal(
    env.records[0].article.article.creators[0].creatorType,
    "editor",
  );
});

test("raw relation notifications and received time survive asynchronous processing", async () => {
  const env = setup(new Map([[1, item(1, "journalArticle")]]));
  await env.ActivityLog.logActivity({
    event: "remove",
    type: "item-tag",
    ids: ["1-2"],
    timestamp: 1234,
  });
  assert.equal(env.records[0].event, "modify");
  assert.equal(env.records[0].sourceEvent, "remove");
  assert.equal(env.records[0].timestamp, 1234);
});

test("background synchronization yields to newly received user activities", async () => {
  const env = setup(
    new Map([
      [1, item(1, "journalArticle")],
      [2, item(2, "journalArticle")],
      [3, item(3, "journalArticle")],
    ]),
  );
  env.manager.getTrackedItemIDs = async () => [1, 2, 3];
  const get = env.Zotero.Items.getAsync;
  let finish;
  const gate = new Promise((resolve) => (finish = resolve));
  let first = true;
  env.Zotero.Items.getAsync = async (id) => {
    if (id === 1 && first) {
      first = false;
      await gate;
    }
    return get(id);
  };
  const synchronizing = env.ActivityLog.synchronize();
  await new Promise(setImmediate);
  const user = env.ActivityLog.logActivity({
    event: "add",
    type: "item",
    ids: [3],
  });
  finish();
  await Promise.all([synchronizing, user]);
  const userIndex = env.records.findIndex((r) => r.record === true);
  const secondSync = env.records.findIndex(
    (r) => r.record === false && r.subject.localID === 2,
  );
  assert.ok(
    userIndex >= 0 && userIndex < secondSync,
    "user actions must not wait behind the whole metadata scan",
  );
});

test("shutdown cancels the remaining background synchronization", async () => {
  const env = setup(
    new Map([
      [1, item(1, "journalArticle")],
      [2, item(2, "journalArticle")],
      [3, item(3, "journalArticle")],
    ]),
  );
  env.manager.getTrackedItemIDs = async () => [1, 2, 3];
  const get = env.Zotero.Items.getAsync;
  let finish;
  const gate = new Promise((resolve) => (finish = resolve));
  env.Zotero.Items.getAsync = async (id) => {
    if (id === 1) await gate;
    return get(id);
  };
  const synchronizing = env.ActivityLog.synchronize();
  await new Promise(setImmediate);
  const closing = env.ActivityLog.stop();
  finish();
  await Promise.all([synchronizing, closing]);
  assert.ok(
    env.records.every((r) => r.subject.localID === 1),
    "shutdown must not scan the remaining items",
  );
});

test("plugin storage descendants are excluded before their text is read", async () => {
  const container = item(1, "computerProgram");
  container.key = "STYLE001";
  container.getField = (name) => (name === "title" ? "Addon Item" : "");
  const storage = item(2, "note", 1);
  storage.getNote = () => {
    throw new Error("storage contents must not be captured");
  };
  const env = setup(
    new Map([
      [1, container],
      [2, storage],
    ]),
  );
  env.Zotero.Prefs = { get: () => "STYLE001" };
  const ignored = [];
  env.manager.ignorePluginData = async (snapshot) => ignored.push(snapshot);
  await env.ActivityLog.logActivity({
    event: "modify",
    type: "item",
    ids: [1, 2],
  });
  assert.equal(env.records.length, 0);
  assert.equal(ignored.length, 2);
  assert.equal(ignored[1].body, undefined);
});
