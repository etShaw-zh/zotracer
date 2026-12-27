const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");

const CATALOG = {
  "status-widget-label": "ZoTracer records summary",
  "status-widget-preparing": "Preparing your records…",
  "status-widget-metric-today": "Today",
  "status-widget-metric-week": "7 days",
  "status-widget-metric-streak": "Streak",
  "status-widget-metric-total": "Total",
  "status-widget-metric-days": "Days recorded",
  "status-widget-menu-primary": "Primary metric",
  "status-widget-menu-secondary": "Secondary metric",
  "status-widget-menu-none": "None",
  "status-widget-menu-open": "Open dashboard",
  "status-widget-panel-month": "30 days",
  "status-widget-panel-recent": "Recent records",
  "status-widget-panel-heat": "Record heat",
  "status-widget-panel-collections": "Frequent collections",
  "status-widget-panel-untitled": "Untitled",
  "status-widget-panel-empty": "No activity recorded yet",
  "status-widget-panel-open": "Open dashboard",
  "status-widget-category-reading": "Reading",
  "status-widget-category-annotations": "Annotations",
  "status-widget-category-notes": "Notes",
  "status-widget-category-attachments": "Attachments",
  "status-widget-category-library": "Library changes",
  "updates-report-monthly": "Catalog monthly",
  "updates-report-annual": "Catalog annual",
  "updates-hint": "Catalog hint",
  "updates-empty-title": "Catalog empty",
  "updates-why-comment": "Catalog comment",
  "updates-why-annotations":
    "{ $count } Catalog highlights over { $days } days",
  "updates-why-notes": "{ $count } Catalog notes over { $days } days",
  "updates-why-fallback": "Catalog fallback reason",
  "updates-why-recorded": "Excerpt recorded on { $date }",
};

function setup({
  language,
  prefs = new Map(),
  catalog = true,
  notifications = [],
  database = {},
} = {}) {
  let currentLanguage = language;
  const captured = [],
    writes = [],
    marked = [],
    events = [],
    activityListeners = new Set(),
    observers = new Map();
  const getString = catalog
    ? (id) => CATALOG[id] ?? `zotracer-${id}`
    : (id) => `zotracer-${id}`;
  const Zotero = {
    Prefs: {
      get: (key) => {
        if (key === "extensions.zotero.zotracer.dashboard.language")
          return currentLanguage;
        return prefs.get(key);
      },
      set: (key, value) => {
        writes.push([key, value]);
        prefs.set(key, value);
      },
      registerObserver: (key, handler) => {
        observers.set(key, handler);
        return Symbol(key);
      },
      unregisterObserver: (symbol) =>
        observers.delete(String(symbol.description)),
    },
    Libraries: { userLibraryID: 1 },
    ZoTracer: {
      DatabaseManager: {
        getInstance: () => ({
          getActivitySummary: async () => ({
            today: 1,
            week: 1,
            streak: 1,
            total: 1,
            days: 1,
            lastDay: null,
          }),
          listNotifications: async ({
            limit = 50,
            offset = 0,
            unreadOnly = false,
          } = {}) =>
            notifications
              .filter((item) => !unreadOnly || item.readAt === null)
              .slice(offset, offset + limit),
          countUnreadNotifications: async () =>
            notifications.filter((row) => row.readAt === null).length,
          markNotificationRead: async (id) => {
            marked.push(id);
            return true;
          },
          markAllNotificationsRead: async () => {},
          ...database,
        }),
      },
    },
  };
  const { UIManager, ensureStatusWidgetDefaults } = loadTS(
    "src/modules/ui.ts",
    {
      Zotero,
      __imports: {
        "../../package.json": {
          config: {
            addonRef: "zotracer",
            addonInstance: "ZoTracer",
            prefsPrefix: "extensions.zotero.zotracer",
          },
          version: "2.1.0",
        },
        "../utils/locale": { getString, initLocale() {} },
        "./readingHistoryEntry": {
          installReadingHistoryEntry: () => () => events.push("entry-disposed"),
        },
        "./readingHistoryHint": {
          installReadingHistoryHint: () => () => events.push("hint-disposed"),
        },
        "./statusWidget": {
          STATUS_WIDGET_ENABLED_PREF: "statusWidget.enabled",
          STATUS_WIDGET_PRIMARY_PREF: "statusWidget.primary",
          STATUS_WIDGET_SECONDARY_PREF: "statusWidget.secondary",
          installStatusWidget: (options) => {
            captured.push(options);
            const unsubscribe = options.subscribe(() =>
              events.push("scheduled"),
            );
            return {
              refresh: async () => {},
              render: () => renders++,
              dispose() {
                unsubscribe();
                disposed++;
              },
            };
          },
        },
        "./activitiesLog": {
          ActivityLog: {
            onChange(listener) {
              activityListeners.add(listener);
              return () => activityListeners.delete(listener);
            },
          },
        },
      },
    },
  );
  const container = { id: "zotero-tabs-toolbar" };
  let renders = 0,
    disposed = 0;
  void disposed;
  const anchor = { id: "zotero-tb-sync" };
  function window() {
    return {
      closed: false,
      document: {
        getElementById: (id) =>
          id === "zotero-tabs-toolbar"
            ? container
            : id === "zotero-tb-sync"
              ? anchor
              : null,
      },
    };
  }
  return {
    Zotero,
    manager: UIManager.getInstance(),
    captured,
    marked,
    writes,
    events,
    activityListeners,
    window,
    observers,
    ensureStatusWidgetDefaults,
    renders: () => renders,
    disposed: () => disposed,
    notify: (key, value) => observers.get(key)?.(value),
    setLanguage: (value) => {
      currentLanguage = value;
    },
  };
}

test("the sidebar follows the active library view and uses the window for reader tabs", async () => {
  const ui = setup();
  const win = ui.window();
  await ui.manager.registerStatusWidget(win);
  const { getTarget } = ui.captured[0].sharedSidebar;
  win.document.getElementById = (id) => ({ id });
  win.Zotero_Tabs = { selectedType: "library" };
  assert.equal(getTarget().host.id, "zotero-item-pane");
  win.Zotero_Tabs.selectedIsLibrary = true;
  win.ZoteroPane = {
    libraryView: { getElement: (id) => ({ id: id + "-tab2" }) },
  };
  assert.equal(getTarget().host.id, "zotero-item-pane-tab2");
  assert.equal(getTarget().splitter.id, "zotero-items-splitter-tab2");
  win.ZoteroPane.libraryView.getElement = () => null;
  assert.equal(getTarget(), undefined);
  win.Zotero_Tabs.selectedIsLibrary = false;
  win.Zotero_Tabs.selectedType = "reader";
  assert.equal(getTarget().host.id, "zotero-context-pane");
  await ui.manager.unregisterUI();
});

test("every metric slot gets a real caption, never undefined", async () => {
  const ui = setup();
  await ui.manager.registerStatusWidget(ui.window());
  assert.equal(ui.captured.length, 1);
  const { strings } = ui.captured[0];
  assert.deepEqual(Object.keys(strings.metrics).sort(), [
    "days",
    "month",
    "streak",
    "today",
    "total",
    "week",
  ]);
  for (const [metric, caption] of Object.entries(strings.metrics)) {
    assert.equal(
      typeof caption,
      "string",
      `${metric} caption must be a string`,
    );
    assert.notEqual(caption, "undefined", `${metric} caption is undefined`);
    assert.ok(caption.length > 0, `${metric} caption must not be empty`);
    assert.ok(
      !caption.startsWith("zotracer-"),
      `${metric} caption leaked a key`,
    );
  }
  for (const key of [
    "label",
    "preparing",
    "menuPrimary",
    "menuSecondary",
    "menuNone",
    "menuOpen",
  ]) {
    assert.equal(typeof strings[key], "string", `${key} must be a string`);
    assert.notEqual(strings[key], "undefined", `${key} is undefined`);
    assert.ok(strings[key].length > 0, `${key} must not be empty`);
  }
});

test("the popover strings are wired for the updates inbox", async () => {
  const ui = setup();
  await ui.manager.registerStatusWidget(ui.window());
  const { strings } = ui.captured[0];
  assert.equal(ui.captured[0].getDigest, undefined);
  for (const key of ["open"]) {
    assert.equal(typeof strings.panel[key], "string", `panel.${key}`);
    assert.ok(strings.panel[key].length > 0, `panel.${key} must not be empty`);
  }
  assert.equal(typeof strings.updates.settings, "string");
  assert.ok(strings.updates.settings.length > 0);
  assert.equal(strings.updates.emptyTitle, "Catalog empty");
});

test("report updates take their title from the catalog cadence keys", async () => {
  const report = (kind, id, periodStart, periodEnd) => ({
    id,
    kind: "report",
    createdAt: 1,
    readAt: null,
    periodStart,
    periodEnd,
    payload: { kind, count: 3 },
  });
  const ui = setup({
    notifications: [
      report("month", "report:month:2026-11", "2026-11-01", "2026-11-30"),
      report("year", "report:year:2025", "2025-01-01", "2025-12-31"),
    ],
  });
  await ui.manager.registerStatusWidget(ui.window());
  const { items } = await ui.captured[0].getUpdates();
  assert.deepEqual(
    items.map((item) => item.title),
    ["Catalog monthly", "Catalog annual"],
  );
  assert.deepEqual(
    items.map((item) => [item.reportKind, item.periodStart]),
    [
      ["month", "2026-11-01"],
      ["year", "2025-01-01"],
    ],
  );
});

test("dashboard language overrides stored report text and compacts counts", async () => {
  const report = {
    id: "report:month:2026-11",
    kind: "report",
    createdAt: 1,
    readAt: null,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    payload: {
      kind: "month",
      count: 16446,
      title: "每月回顾",
      summary: "2026-11-01 – 2026-11-30 · 16446 条活动",
    },
  };
  const english = setup({ language: "en-US", notifications: [report] });
  await english.manager.registerStatusWidget(english.window());
  let item = (await english.captured[0].getUpdates()).items[0];
  assert.equal(item.title, "Monthly report");
  assert.equal(
    item.summary,
    "2026-11-01 – 2026-11-30 · 16.4K activities when generated",
  );

  const chinese = setup({ language: "zh-CN", notifications: [report] });
  await chinese.manager.registerStatusWidget(chinese.window());
  item = (await chinese.captured[0].getUpdates()).items[0];
  assert.equal(item.title, "每月回顾");
  assert.equal(
    item.summary,
    "2026-11-01 – 2026-11-30 · 生成时记录了 1.6万 条活动",
  );
});

test("annual curation, report snapshots, badge batches and review dates match all Fluent catalogs", async () => {
  const fs = require("node:fs");
  const periodStart = "2025-01-01",
    periodEnd = "2025-12-31";
  for (const language of fs.readdirSync("addon/locale")) {
    const path = `addon/locale/${language}/addon.ftl`;
    if (!fs.existsSync(path)) continue;
    const catalog = fs.readFileSync(path, "utf8");
    const ui = setup({
      language,
      notifications: [
        ...[0, 3].map((count) => ({
          id: "report:year:2025",
          kind: "report",
          periodStart,
          periodEnd,
          createdAt: 1,
          readAt: null,
          payload: { kind: "year", count },
        })),
        {
          id: "badge:batch:1",
          kind: "badge",
          createdAt: 1,
          readAt: null,
          payload: { batch: true, count: 4 },
        },
        {
          id: "rediscover:PAPER001:1",
          kind: "rediscover",
          createdAt: 1,
          readAt: null,
          payload: { reason: { kind: "comment", recordedDate: periodEnd } },
        },
      ],
    });
    await ui.manager.registerStatusWidget(ui.window());
    const [curation, normal, batch, review] = (
      await ui.captured[0].getUpdates()
    ).items;
    const period = `${periodStart} – ${periodEnd}`;
    assert.equal(
      curation.summary,
      catalog
        .match(/^updates-report-library-only = (.+)$/m)[1]
        .replace("{ $period }", period),
    );
    assert.equal(
      normal.summary,
      catalog
        .match(/^updates-report-summary = (.+)$/m)[1]
        .replace("{ $period }", period)
        .replace("{ $count }", "3"),
    );
    assert.equal(
      batch.summary,
      catalog
        .match(/^updates-batch-summary = (.+)$/m)[1]
        .replace("{ $count }", "4"),
    );
    assert.ok(
      review.summary.endsWith(
        catalog
          .match(/^updates-why-recorded = (.+)$/m)[1]
          .replace("{ $date }", periodEnd),
      ),
    );
  }
});

async function reviewFixture(payload, database) {
  const ui = setup({
    notifications: [
      {
        id: "rediscover:PAPER001:100",
        kind: "rediscover",
        createdAt: 100,
        readAt: null,
        payload: { articleKey: "PAPER001", libraryID: 1, ...payload },
      },
    ],
    database,
  });
  const calls = [];
  const best = { id: 11, parentID: 1, isAttachment: () => true };
  const article = {
    id: 1,
    key: "PAPER001",
    getBestAttachment: async () => best,
  };
  const attachment = { id: 12, parentID: 1, isAttachment: () => true };
  const annotation = { key: "ANN1", parentID: 12, isAnnotation: () => true };
  ui.Zotero.Items = {
    getByLibraryAndKeyAsync: async (library, key) => {
      calls.push(["item", library, key]);
      return { PAPER001: article, ANN1: annotation }[key] || false;
    },
    getAsync: async (id) => id === 12 && attachment,
  };
  const win = ui.window();
  win.open = () => calls.push("dashboard");
  win.ZoteroPane = {
    viewAttachment: async (id, event, noLocate, options) =>
      calls.push(["open", id, options?.location?.annotationID]),
    selectItem: async (id) => calls.push(["select", id]),
  };
  await ui.manager.registerStatusWidget(win);
  const { getUpdates, openUpdate } = ui.captured[0];
  const { items } = await getUpdates();
  return {
    ui,
    calls,
    article,
    annotation,
    attachment,
    open: () => openUpdate(items[0]),
  };
}

test("clicking a review marks it read and opens the actual annotated attachment directly", async () => {
  const f = await reviewFixture({ annotationKey: "ANN1" });
  await f.open();
  assert.deepEqual(f.ui.marked, ["rediscover:PAPER001:100"]);
  assert.deepEqual(f.calls, [
    ["item", 1, "PAPER001"],
    ["item", 1, "ANN1"],
    ["open", 12, "ANN1"],
  ]);
});

test("reviews never resolve an unavailable paper in a different library", async () => {
  const foreign = await reviewFixture({ libraryID: 7, annotationKey: "ANN1" });
  await assert.rejects(foreign.open(), /unavailable/);
  assert.deepEqual(foreign.calls, []);
  const deleted = await reviewFixture({ annotationKey: "ANN1" });
  deleted.article.deleted = true;
  await assert.rejects(deleted.open(), /unavailable/);
  assert.deepEqual(deleted.calls, [["item", 1, "PAPER001"]]);
});

test("a missing, deleted or reparented annotation opens the paper instead", async () => {
  for (const key of ["MISSING", "deleted", "moved", "trashed"]) {
    const f = await reviewFixture({
      annotationKey: key === "MISSING" ? key : "ANN1",
    });
    if (key === "deleted") f.annotation.deleted = true;
    if (key === "moved") f.attachment.parentID = 99;
    if (key === "trashed") f.attachment.deleted = true;
    await f.open();
    assert.deepEqual(f.calls.at(-1), ["open", 11, undefined]);
    assert.equal(f.calls.includes("dashboard"), false);
  }
});

test("a note review opens the preferred attachment or selects an item without attachments", async () => {
  const f = await reviewFixture({ annotationKey: null, summary: "A note" });
  await f.open();
  assert.deepEqual(f.calls, [
    ["item", 1, "PAPER001"],
    ["open", 11, undefined],
  ]);
  f.article.getBestAttachment = async () => false;
  await f.open();
  assert.deepEqual(f.calls.at(-1), ["select", 1]);
});

test("older reviews resolve their own excerpt only on click, even if marking read fails", async () => {
  const f = await reviewFixture(
    { summary: "Earlier quote", libraryID: undefined, articleKey: undefined },
    {
      markNotificationRead: async () => {
        throw Error("read failed");
      },
      findReviewAnnotation: async (key, excerpt) => {
        f.calls.push(["lookup", key, excerpt]);
        return "ANN1";
      },
    },
  );
  assert.deepEqual(f.calls, []);
  await f.open();
  assert.ok(
    f.calls.some(
      (c) =>
        c[0] === "lookup" && c[1] === "PAPER001" && c[2] === "Earlier quote",
    ),
  );
  assert.deepEqual(f.calls.at(-1), ["open", 12, "ANN1"]);
});

const radarUpdate = {
  id: "radar:daily-2026-11-30",
  kind: "radar",
  createdAt: 1,
  readAt: null,
  payload: { count: 3 },
};

test("a radar notification opens its own digest in new and existing windows", async () => {
  const ui = setup({ language: "zh-CN", notifications: [radarUpdate] });
  const win = ui.window();
  const opened = [],
    requests = [];
  win.open = (url) => {
    opened.push(new URL(url));
    return {
      closed: false,
      focus() {},
      ZoTracerDashboardView: (options) => requests.push({ ...options }),
    };
  };
  await ui.manager.registerStatusWidget(win);
  const { getUpdates, openUpdate } = ui.captured[0];
  const { items, unread } = await getUpdates();
  assert.equal(unread, 1);
  assert.equal(items[0].title, "文献雷达");
  assert.match(items[0].summary, /推荐 3 篇文献/);
  await openUpdate(items[0]);
  assert.deepEqual(ui.marked, [radarUpdate.id]);
  assert.equal(opened[0].searchParams.get("view"), "insights");
  assert.equal(opened[0].searchParams.get("radarRun"), "daily-2026-11-30");
  await openUpdate({ ...items[0], id: "radar:daily-2026-10-01" });
  assert.equal(opened.length, 1);
  assert.deepEqual(requests, [
    { view: "insights", radarRun: "daily-2026-10-01" },
  ]);
});

test("radar titles and counts match the native Fluent catalogs in all supported languages", async () => {
  const fs = require("node:fs");
  for (const language of fs.readdirSync("addon/locale")) {
    const path = `addon/locale/${language}/addon.ftl`;
    if (!fs.existsSync(path)) continue;
    const catalog = fs.readFileSync(path, "utf8");
    const ui = setup({ language, notifications: [radarUpdate] });
    await ui.manager.registerStatusWidget(ui.window());
    const { strings, getUpdates } = ui.captured[0];
    const [item] = (await getUpdates()).items;
    assert.equal(item.title, strings.updates.kinds.radar);
    assert.equal(item.title, catalog.match(/^updates-kind-radar = (.+)$/m)[1]);
    assert.equal(
      item.summary,
      catalog
        .match(/^updates-radar-summary = (.+)$/m)[1]
        .replace("{ $count }", "3"),
    );
    assert.match(item.summary, /3/);
  }
});

test("older reviews explain the recommendation without treating fragment age as a reading date", async () => {
  const ui = setup({
    notifications: [
      {
        id: "rediscover:PAPER001:2026-W49",
        kind: "rediscover",
        createdAt: 1,
        readAt: null,
        periodStart: null,
        periodEnd: null,
        payload: {
          title: "Attention",
          summary: "An excerpt",
          reason: {
            kind: "annotations",
            comments: 0,
            annotations: 6,
            notes: 0,
            days: 3,
            lastDays: 100,
          },
        },
      },
      {
        id: "rediscover:PAPER002:2026-W49",
        kind: "rediscover",
        createdAt: 2,
        readAt: null,
        payload: {
          reason: {
            kind: "annotations",
            annotations: 1,
            notes: 1,
            days: 2,
            lastDays: 100,
          },
        },
      },
    ],
  });
  await ui.manager.registerStatusWidget(ui.window());
  const { items } = await ui.captured[0].getUpdates();
  assert.equal(items[0].summary, "6 Catalog highlights over 3 days");
  assert.equal(items[1].summary, "Catalog fallback reason");
});

test("review dates and badge counts describe the excerpt and the promoted badges", async () => {
  const ui = setup({
    language: "zh-CN",
    notifications: [
      {
        id: "rediscover:PAPER001:1",
        kind: "rediscover",
        createdAt: 1,
        readAt: null,
        payload: {
          articleKey: "PAPER001",
          reason: {
            kind: "annotations",
            annotations: 1,
            notes: 1,
            days: 1,
            lastDays: 100,
            recordedDate: "2026-06-17",
          },
        },
      },
      {
        id: "badge:batch:1",
        kind: "badge",
        createdAt: 2,
        readAt: null,
        payload: { batch: true, count: 4 },
      },
    ],
  });
  await ui.manager.registerStatusWidget(ui.window());
  const { items } = await ui.captured[0].getUpdates();
  assert.equal(
    items[0].summary,
    "1 处标记，分布在 1 天里。 · 片段记录于 2026-06-17",
  );
  assert.equal(items[1].summary, "4 枚徽章升级");
});

test("an older review without structured signals still explains itself", async () => {
  const ui = setup({
    notifications: [
      {
        id: "rediscover:PAPER001:2026-W48",
        kind: "rediscover",
        createdAt: 1,
        readAt: null,
        periodStart: null,
        periodEnd: null,
        payload: { title: "Older review", summary: "An old excerpt" },
      },
    ],
  });
  await ui.manager.registerStatusWidget(ui.window());
  const { items } = await ui.captured[0].getUpdates();
  assert.equal(items[0].summary, "Catalog fallback reason");
});

test("English fallbacks are used when the Fluent catalog is unavailable", async () => {
  const ui = setup({ catalog: false });
  await ui.manager.registerStatusWidget(ui.window());
  const { strings } = ui.captured[0];
  assert.equal(strings.metrics.today, "Today");
  assert.equal(strings.metrics.days, "Days recorded");
  assert.equal(strings.menuNone, "None");
});

test("the dashboard language override reaches every caption", async () => {
  const ui = setup({ language: "zh-CN" });
  await ui.manager.registerStatusWidget(ui.window());
  const { strings } = ui.captured[0];
  assert.equal(strings.metrics.today, "今日");
  assert.equal(strings.metrics.week, "近7天");
  assert.equal(strings.metrics.streak, "连续天数");
  assert.equal(strings.metrics.total, "累计");
  assert.equal(strings.metrics.days, "记录天数");
  assert.equal(strings.preparing, "正在整理你的记录…");
  assert.equal(strings.menuPrimary, "第一个指标");
  assert.equal(strings.menuNone, "不显示");
  assert.equal(strings.metrics.month, "近30天");
});

test("changing the dashboard language rebuilds the pill with the new captions", async () => {
  const ui = setup({ language: "en-US" });
  await ui.manager.registerStatusWidget(ui.window());
  assert.equal(ui.captured[0].strings.metrics.today, "Today");

  ui.setLanguage("zh-CN");
  ui.notify("extensions.zotero.zotracer.dashboard.language", "zh-CN");
  assert.equal(ui.disposed(), 1, "the old captions must be removed");
  assert.equal(ui.captured.length, 2);
  assert.equal(ui.captured[1].strings.metrics.today, "今日");
  assert.equal(ui.captured[1].strings.preparing, "正在整理你的记录…");
});

test("slots fall back to today and streak when nothing is stored", async () => {
  const ui = setup();
  await ui.manager.registerStatusWidget(ui.window());
  const slots = ui.captured[0].getSlots();
  assert.equal(slots.primary, "today");
  assert.equal(slots.secondary, "streak");
});

test("stored slots are honoured, including a hidden secondary slot", async () => {
  const prefs = new Map([
    ["extensions.zotero.zotracer.statusWidget.primary", "streak"],
    ["extensions.zotero.zotracer.statusWidget.secondary", "none"],
  ]);
  const ui = setup({ prefs });
  await ui.manager.registerStatusWidget(ui.window());
  const slots = ui.captured[0].getSlots();
  assert.equal(slots.primary, "streak");
  assert.equal(slots.secondary, null);
});

test("unknown stored values fall back instead of blanking the pill", async () => {
  const prefs = new Map([
    ["extensions.zotero.zotracer.statusWidget.primary", "bogus"],
    ["extensions.zotero.zotracer.statusWidget.secondary", 42],
  ]);
  const ui = setup({ prefs });
  await ui.manager.registerStatusWidget(ui.window());
  const slots = ui.captured[0].getSlots();
  assert.equal(slots.primary, "today");
  assert.equal(slots.secondary, "streak");
});

test("slot changes are written to the matching preference", async () => {
  const ui = setup();
  await ui.manager.registerStatusWidget(ui.window());
  const { setSlot } = ui.captured[0];
  setSlot("primary", "week");
  setSlot("secondary", null);
  setSlot("secondary", "days");
  assert.deepEqual(ui.writes, [
    ["extensions.zotero.zotracer.statusWidget.primary", "week"],
    ["extensions.zotero.zotracer.statusWidget.secondary", "none"],
    ["extensions.zotero.zotracer.statusWidget.secondary", "days"],
  ]);
});

test("the widget still follows native activity when no MCP receiver is installed", async () => {
  const ui = setup();
  const win = ui.window();
  await ui.manager.registerStatusWidget(win);
  await ui.manager.registerStatusWidget(win);
  assert.equal(ui.captured.length, 1);
  assert.equal(ui.activityListeners.size, 1);
  for (const listener of ui.activityListeners) listener();
  assert.deepEqual(ui.events, ["scheduled"]);
  await ui.manager.unregisterUI(win);
  assert.equal(ui.activityListeners.size, 0);
});

test("MCP receipts use the same debounced refresh as native activity and unsubscribe with the widget", async () => {
  const ui = setup();
  const receipts = new Set();
  ui.Zotero.ZoTracer.Mcp = {
    onReceipt(listener) {
      receipts.add(listener);
      return () => receipts.delete(listener);
    },
  };
  const win = ui.window();
  await ui.manager.registerStatusWidget(win);
  assert.equal(receipts.size, 1);
  const [listener] = receipts;
  assert.ok(ui.activityListeners.has(listener));
  listener();
  assert.deepEqual(ui.events, ["scheduled"]);
  await ui.manager.unregisterUI(win);
  assert.equal(receipts.size, 0);
  assert.equal(ui.activityListeners.size, 0);
});

test("turning the summary off removes the pill and turning it back on restores it", async () => {
  const key = "extensions.zotero.zotracer.statusWidget.enabled";
  const prefs = new Map([[key, false]]);
  const ui = setup({ prefs });
  await ui.manager.registerStatusWidget(ui.window());
  assert.equal(ui.captured.length, 0, "a disabled summary must not mount");

  prefs.set(key, true);
  ui.notify(key, true);
  assert.equal(ui.captured.length, 1);

  prefs.set(key, false);
  ui.notify(key, false);
  assert.equal(ui.disposed(), 1, "disabling must remove the mounted pill");
  assert.equal(ui.renders(), 0);
});

test("changing a metric re-renders the mounted pill without another query", async () => {
  const ui = setup();
  await ui.manager.registerStatusWidget(ui.window());
  ui.notify("extensions.zotero.zotracer.statusWidget.primary", "streak");
  assert.equal(ui.renders(), 1);
  ui.notify("extensions.zotero.zotracer.statusWidget.secondary", "none");
  assert.equal(ui.renders(), 2);
});

test("missing preferences are seeded so the pane starts checked", () => {
  const ui = setup();
  ui.ensureStatusWidgetDefaults();
  assert.equal(
    JSON.stringify(ui.writes),
    JSON.stringify([
      ["extensions.zotero.zotracer.statusWidget.enabled", true],
      ["extensions.zotero.zotracer.statusWidget.primary", "today"],
      ["extensions.zotero.zotracer.statusWidget.secondary", "streak"],
    ]),
  );
  // A second run must not overwrite a user's choice.
  ui.ensureStatusWidgetDefaults();
  assert.equal(ui.writes.length, 3);
});

test("upgrade messages retain their target version for the release history", async () => {
  const ui = setup({
    notifications: [
      {
        id: "system:release:2_1_0",
        kind: "system",
        createdAt: 1,
        readAt: null,
        payload: { releaseVersion: "2.1.0" },
      },
    ],
  });
  await ui.manager.registerStatusWidget(ui.window());
  const { items } = await ui.captured[0].getUpdates();
  assert.equal(items[0].releaseVersion, "2.1.0");
  assert.equal(items[0].title, "ZoTracer v2.1.0");
});

test("the inbox can reach older unread entries and load additional date groups", async () => {
  const notifications = Array.from({ length: 67 }, (_, i) => ({
    ...radarUpdate,
    id: "radar:" + i,
    createdAt: +new Date(2026, 10, i < 50 ? 30 : 29, 7, 15),
    readAt: i >= 50 ? null : 1,
  }));
  const ui = setup({ language: "zh-CN", notifications });
  await ui.manager.registerStatusWidget(ui.window());
  const { getUpdates } = ui.captured[0];
  const initial = await getUpdates({ limit: 25 });
  assert.equal(initial.items.length, 25);
  assert.equal(initial.hasMore, true);
  assert.equal(initial.unread, 17);
  const older = await getUpdates({ limit: 75 });
  assert.equal(older.items.length, 67);
  assert.equal(older.hasMore, false);
  assert.equal(new Set(older.items.map((r) => r.id)).size, 67);
  assert.notEqual(older.items[0].day, older.items[52].day);
  assert.match(older.items[52].time, /7:15/);
  const filtered = await getUpdates({ unreadOnly: true, limit: 25 });
  assert.equal(filtered.items.length, 17);
  assert.equal(filtered.items[0].id, "radar:50");
  assert.equal(filtered.items[0].recommendationCount, "3");
  assert.equal(filtered.hasMore, false);
});
