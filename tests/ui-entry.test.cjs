const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const CATALOG = {
  "reading-history-label": "阅读历史",
  "reading-history-tooltip": "打开 ZoTracer 阅读历史",
};
function setup(getString = (id) => `zotracer-${id}`, language) {
  const bindings = [],
    hints = [],
    events = [];
  const api = {
    Prefs: {
      get: (key) =>
        key === "extensions.zotero.zotracer.statusWidgetHint.seenVersion"
          ? "2.0.7"
          : language,
      set: () => {},
    },
    Libraries: { userLibraryID: 1 },
    CollectionTreeRow: class {},
    ZoTracer: { DatabaseManager: {} },
  };
  const { UIManager } = loadTS("src/modules/ui.ts", {
    Zotero: api,
    __imports: {
      "../../package.json": {
        config: { addonRef: "zotracer" },
        version: "2.0.7",
      },
      "../utils/locale": { getString },
      "./readingHistoryHint": {
        installReadingHistoryHint: (options) => {
          hints.push(options);
          return () => events.push("hint-disposed");
        },
      },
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
  const opened = [];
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
      open(url) {
        windows++;
        opened.push(url);
        return dashboard;
      },
      handlers,
    };
  }
  return {
    manager,
    main,
    bindings,
    hints,
    events,
    dashboard,
    opened,
    windows: () => windows,
  };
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
  assert.deepEqual(e.events, ["hint-disposed", "disposed"]);
  await e.manager.unregisterUI();
  assert.deepEqual(e.events, [
    "hint-disposed",
    "disposed",
    "hint-disposed",
    "disposed",
  ]);
});
test("unload cancels a registration waiting for native collection-tree readiness", async () => {
  const e = setup(),
    win = e.main(new Promise(() => {}));
  const pending = e.manager.registerReadingHistory(win);
  await e.manager.unregisterUI(win);
  await pending;
  assert.equal(e.bindings.length, 0);
});
test("Zotero 11 binds loaded library views independently and handles tab reloads", async () => {
  const e = setup();
  const win = e.main();
  const view = () => ({
    loaded: true,
    collectionsView: { tree: {} },
    tree: {},
    getElement(id) {
      return id === "zotero-collections-tree" ? this.tree : null;
    },
  });
  const first = view(),
    second = view(),
    loading = view();
  loading.loaded = false;
  win.ZoteroPane.libraryViews = [];
  await e.manager.registerReadingHistory(win);
  assert.equal(e.bindings.length, 0);
  win.ZoteroPane.libraryViews = [first, second, loading];
  await e.manager.registerReadingHistory(win);
  await e.manager.registerReadingHistory(win, second);
  assert.equal(e.bindings.length, 2);
  assert.equal(e.bindings[0].container, first.tree);
  assert.equal(e.bindings[1].container, second.tree);
  assert.equal(e.bindings[1].view, second.collectionsView);
  await e.manager.unregisterReadingHistory(win, first);
  await e.manager.registerReadingHistory(win, second);
  assert.equal(e.bindings.length, 2);
  assert.deepEqual(e.events, ["hint-disposed", "disposed"]);
  loading.loaded = true;
  await e.manager.registerReadingHistory(win, loading);
  assert.equal(e.bindings[2].container, loading.tree);
  await e.manager.unregisterUI(win);
  assert.equal(e.events.filter((event) => event === "disposed").length, 3);
});
test("the entry is installed with the localized collection-tree strings", async () => {
  const e = setup((id) => CATALOG[id] ?? `zotracer-${id}`);
  const win = e.main();
  await e.manager.registerReadingHistory(win);
  assert.equal(e.bindings.length, 1);
  assert.equal(e.bindings[0].label, "阅读历史");
  assert.equal(e.bindings[0].tooltip, "打开 ZoTracer 阅读历史");
  await e.manager.unregisterUI(win);
});
test("missing or unavailable catalogs fall back to English instead of a raw message id", async () => {
  for (const getString of [
    (id) => `zotracer-${id}`,
    () => {
      throw new Error("locale not initialized");
    },
  ]) {
    const e = setup(getString);
    const win = e.main();
    await e.manager.registerReadingHistory(win);
    assert.equal(e.bindings[0].label, "Reading History");
    assert.equal(e.bindings[0].tooltip, "Open ZoTracer reading history");
    await e.manager.unregisterUI(win);
  }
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

test("a new dashboard receives the view, report period and settings tab", async () => {
  const e = setup(),
    win = e.main();
  await e.manager.openActivityLogWindow(win, {
    view: "reports",
    reportKind: "year",
    reportAnchor: "2025-01-01",
    settingsTab: "status",
  });
  assert.equal(e.opened.length, 1);
  const url = new URL(e.opened[0]);
  assert.equal(url.searchParams.get("view"), "reports");
  assert.equal(url.searchParams.get("reportKind"), "year");
  assert.equal(url.searchParams.get("reportAnchor"), "2025-01-01");
  assert.equal(url.searchParams.get("settingsTab"), "status");
});

test("retired weekly links open the corresponding month in new and existing windows", async () => {
  const { controllerScript } = require("./helpers/dashboard-controller.cjs");
  const context = {
    URLSearchParams: require("node:url").URLSearchParams,
    location: {
      search: "?view=reports&reportKind=week&reportAnchor=2025-12-29",
    },
    Zotero: { ZoTracer: { DatabaseManager: { getInstance: () => ({}) } } },
  };
  require("node:vm").runInNewContext(await controllerScript(), context);
  const ui = context.ZoTracerActivityModule.default;
  ui.bound = true;
  ui.loadData = async () => {
    ui.ready = true;
  };
  ui.switchView = (view) => {
    ui.view = view;
  };
  await ui.init();
  assert.equal(ui.view, "reports");
  assert.equal(ui.reportKind, "month");
  assert.equal(ui.model.dayKey(ui.reportAnchor), "2025-12-29");
  ui.reportArchive = true;
  ui.reportKind = "year";
  context.ZoTracerDashboardView({
    view: "reports",
    reportKind: "week",
    reportAnchor: "2026-11-30",
  });
  assert.equal(ui.reportArchive, false);
  assert.equal(ui.reportKind, "month");
  assert.equal(ui.model.dayKey(ui.reportAnchor), "2026-11-30");
});

test("entry guidance shares a window claim, follows the plugin version, and opens the dashboard", async () => {
  const e = setup();
  const one = e.main(),
    two = e.main();
  await e.manager.registerReadingHistory(one);
  await e.manager.registerReadingHistory(two);
  assert.equal(e.hints.length, 2);
  assert.equal(e.hints[0].version, "2.0.7");
  assert.equal(e.hints[0].shared, e.hints[1].shared);
  assert.equal(e.hints[0].strings.never, "Don't show again");
  e.hints[0].open();
  assert.equal(e.windows(), 1);
  await e.manager.unregisterUI();
});

test("entry guidance language overrides mirror the native Fluent catalogs", async () => {
  const fs = require("node:fs");
  const locales = fs
    .readdirSync("addon/locale")
    .filter((locale) => fs.existsSync(`addon/locale/${locale}/addon.ftl`))
    .sort();
  for (const locale of locales) {
    const e = setup(undefined, locale);
    const win = e.main();
    await e.manager.registerReadingHistory(win);
    const source = require("node:fs").readFileSync(
      `addon/locale/${locale}/addon.ftl`,
      "utf8",
    );
    for (const [field, suffix] of Object.entries({
      title: "title",
      description: "description",
      open: "open",
      dismiss: "dismiss",
      never: "never",
    })) {
      const line = source
        .split("\n")
        .find((line) => line.startsWith(`reading-history-hint-${suffix} = `));
      assert.equal(e.hints[0].strings[field], line.split(" = ")[1]);
    }
    await e.manager.unregisterUI();
  }
});
