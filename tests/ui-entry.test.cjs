const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
function setup() {
  const bindings = [],
    events = [];
  const api = {
    Libraries: { userLibraryID: 1 },
    CollectionTreeRow: class {},
    ZoTracer: { DatabaseManager: {} },
  };
  const { UIManager } = loadTS("src/modules/ui.ts", {
    Zotero: api,
    __imports: {
      "../../package.json": { config: { addonRef: "zotracer" } },
      "./readingHistoryEntry": {
        installReadingHistoryEntry: (options) => {
          bindings.push(options);
          return () => events.push("disposed");
        },
      },
    },
  });
  const manager = UIManager.getInstance();
  let windows = 0;
  const dashboard = {
    closed: false,
    focus() {
      events.push("focused");
    },
    close() {
      this.closed = true;
      events.push("closed");
    },
  };
  function main(ready = Promise.resolve()) {
    const handlers = new Map();
    return {
      closed: false,
      document: {
        getElementById: (id) => (id === "zotero-collections-tree" ? {} : null),
      },
      ZoteroPane: { collectionsView: { waitForLoad: () => ready } },
      setTimeout,
      clearTimeout,
      addEventListener: (name, fn) => handlers.set(name, fn),
      removeEventListener: (name) => handlers.delete(name),
      open() {
        windows++;
        return dashboard;
      },
      handlers,
    };
  }
  return { manager, main, bindings, events, dashboard, windows: () => windows };
}
test("per-window registration is idempotent and unload removes only that window", async () => {
  const e = setup(),
    one = e.main(),
    two = e.main();
  await Promise.all([
    e.manager.registerReadingHistory(one),
    e.manager.registerReadingHistory(one),
    e.manager.registerReadingHistory(two),
  ]);
  assert.equal(e.bindings.length, 2);
  await e.manager.unregisterUI(one);
  assert.deepEqual(e.events, ["disposed"]);
  await e.manager.unregisterUI();
  assert.deepEqual(e.events, ["disposed", "disposed"]);
});
test("unload cancels a registration waiting for native collection-tree readiness", async () => {
  const e = setup(),
    win = e.main(new Promise(() => {}));
  const pending = e.manager.registerReadingHistory(win);
  await e.manager.unregisterUI(win);
  await pending;
  assert.equal(e.bindings.length, 0);
});
test("repeated entry activation focuses a single dashboard and a closed dashboard can reopen", async () => {
  const e = setup(),
    win = e.main();
  await e.manager.registerReadingHistory(win);
  await e.manager.openActivityLogWindow(win);
  await e.manager.openActivityLogWindow(win);
  assert.equal(e.windows(), 1);
  assert.deepEqual(e.events, ["focused", "focused"]);
  e.dashboard.closed = true;
  await e.manager.openActivityLogWindow(win);
  assert.equal(e.windows(), 2);
  await e.manager.unregisterUI();
});
