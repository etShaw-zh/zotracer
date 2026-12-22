const { test, before } = require("node:test");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");
let CONTROLLER;
before(async () => {
  CONTROLLER = await controllerScript();
});
let api;
before(async () => {
  api = (await import("../src/dashboard/settings.mjs")).default;
});
const assert = require("node:assert/strict");

const flush = async () => {
  for (let index = 0; index < 4; index++)
    await new Promise((resolve) => setTimeout(resolve, 0));
};

class Element {
  constructor(tag, text) {
    this.tag = tag;
    this.textContent = text ?? "";
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.dataset = {};
    this.hidden = false;
  }
  append(...nodes) {
    for (const node of nodes) {
      // Mirrors the DOM: strings become text, elements become children.
      if (typeof node === "string") this.textContent += node;
      else this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  getAttribute(key) {
    return this.attributes[key];
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  focus() {}
  all() {
    return [
      this,
      ...this.children
        .filter((node) => typeof node?.all === "function")
        .flatMap((node) => node.all()),
    ];
  }
}

function frontend(options = {}) {
  const prefs = new Map(options.prefs || []);
  const launched = [];
  const debugged = [];
  const loaded = [];
  const host = new Element("div");
  const version = new Element("small", options.version ?? "v1.0.6");
  const themeCalls = [];
  let theme = "system";
  let nextFile = options.file ?? null;
  const manager = {
    reportKinds: [],
    init: async () => {},
    getHistoryBackfillStatus: async () => null,
    getCharteroImportStatus: async () => null,
    startCharteroImport: async () => null,
    startHistoryBackfill: async () => ({
      status: "complete",
      imported: 4,
      skipped: 2,
      cursor: 6,
      total: 6,
    }),
    ensureReportNotification: async (kind) => {
      manager.reportKinds.push(kind);
      return true;
    },
    markAllNotificationsRead: async () => {
      manager.markedAll = true;
    },
    getStatistics: async () =>
      options.statistics ?? {
        activities: 10,
        items: 5,
        articles: 3,
        journals: 2,
        authors: 4,
        contents: 6,
        schemaVersion: 3,
        path: "/tmp/zotracer.sqlite",
        bytes: 2097152,
      },
    exportDatabase: async (path) => {
      manager.exported = path;
      return { path, bytes: options.exportBytes ?? 1048576 };
    },
    importDatabase: async (path) => {
      manager.imported = path;
      return (
        options.imported ?? {
          activities: 3,
          items: 2,
          articles: 1,
          journals: 0,
          authors: 0,
          contents: 0,
          skipped: 7,
        }
      );
    },
  };
  class FilePicker {
    constructor() {
      this.modeOpen = 0;
      this.modeSave = 1;
    }
    init(parent) {
      if (options.checkParent) options.checkParent(parent);
    }
    appendFilter() {}
    pick() {
      return Promise.resolve(nextFile);
    }
  }
  const zotero = {
    Libraries: options.libraries,
    Collections: options.collections,
    Prefs: {
      get: (key) => prefs.get(key),
      set: options.setPref ?? ((key, value) => prefs.set(key, value)),
    },
    HTTP: {
      request: async () => {
        if (typeof options.release === "function") return options.release();
        return (
          options.release ?? {
            response: { tag_name: "v1.0.6", html_url: "https://example.org" },
          }
        );
      },
    },
    launchURL: (url) => launched.push(url),
    debug: (...args) => debugged.push(args),
    FilePicker: options.native ? undefined : FilePicker,
    ZoTracer: {
      DatabaseManager: { getInstance: () => manager },
      Updater: options.updater,
    },
  };
  const ui = {
    view: "settings",
    bind() {},
    byId: (id) => {
      if (id === "settings-view") return host;
      if (id === "dashboard-version") return version;
      return host.all().find((node) => node.id === id) || null;
    },
    node: (tag, cls, text) => {
      const element = new Element(tag, text);
      element.className = cls;
      return element;
    },
    number: (value) => String(value),
    compact: (value) => String(value),
    getTheme: () => theme,
    setTheme: (choice) => {
      theme = choice;
      themeCalls.push(choice);
    },
    notice: (message, kind) => loaded.push(["notice", message, kind]),
    loadData: async () => loaded.push(["load"]),
  };
  if (options.onboardingGate) ui.onboardingGate = options.onboardingGate;
  const win = {
    browsingContext: { id: "dashboard-context" },
    document: { activeElement: { id: "" } },
    location: {
      reload: () => loaded.push(["reload"]),
    },
  };
  api.attach(ui, zotero, win);
  return {
    ui,
    host,
    prefs,
    launched,
    debugged,
    loaded,
    manager,
    themeCalls,
    setFile: (file) => (nextFile = file),
    find: (id) => host.all().find((node) => node.id === id),
    texts: () => host.all().map((node) => String(node.textContent)),
  };
}

test("version comparison only reports strictly newer releases", () => {
  assert.equal(api.isNewer("v1.2.0", "1.1.9"), true);
  assert.equal(api.isNewer("1.0.6", "v1.0.6"), false);
  assert.equal(api.isNewer("1.0", "1.0.0"), false);
  assert.equal(api.isNewer("1.0.1", "1.0"), true);
  assert.equal(api.isNewer("not-a-version", "1.0.0"), false);
  assert.deepEqual(api.parseVersion("v2.3.4"), [2, 3, 4]);
});

test("byte sizes use the closest unit", () => {
  assert.equal(api.formatBytes(512), "512 B");
  assert.equal(api.formatBytes(2048), "2 KB");
  assert.equal(api.formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(api.formatBytes(0), "0 B");
});

test("settings render five category tabs and show one panel at a time", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const tabs = f.host.all().filter((node) => node.className === "settings-tab");
  assert.deepEqual(
    tabs.map((node) => node.attributes.role),
    ["tab", "tab", "tab", "tab", "tab"],
  );
  assert.equal(tabs[0].attributes["aria-selected"], "true");
  const panels = f.host
    .all()
    .filter((node) => node.className === "settings-panel");
  assert.deepEqual(
    panels.map((node) => node.hidden),
    [false, true, true, true, true],
  );
  tabs[1].listeners.click();
  await flush();
  const after = f.host
    .all()
    .filter((node) => node.className === "settings-panel");
  assert.deepEqual(
    after.map((node) => node.hidden),
    [true, false, true, true, true],
  );
});

test("the appearance control reuses the shared theme state", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const dark = f.host.all().find((node) => node.dataset.themeChoice === "dark");
  assert.equal(dark.attributes["aria-pressed"], "false");
  dark.listeners.click();
  await flush();
  assert.deepEqual(f.themeCalls, ["dark"]);
  const pressed = f.host
    .all()
    .find((node) => node.dataset.themeChoice === "dark");
  assert.equal(pressed.attributes["aria-pressed"], "true");
});

test("choosing a language stores the override and asks for a reload", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const select = f.find("settings-language");
  select.value = "zh-CN";
  select.listeners.change();
  await flush();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.dashboard.language"),
    "zh-CN",
  );
  assert.ok(f.texts().some((text) => text.includes("Reload the dashboard")));
  f.find("settings-language-reload").listeners.click();
  assert.deepEqual(f.loaded, [["reload"]]);
});

test("the status bar section stores the pill preferences", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();

  const toggle = f.find("settings-status-enabled");
  assert.equal(toggle.checked, true, "the pill is on by default");
  toggle.checked = false;
  toggle.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.statusWidget.enabled"),
    false,
  );

  const primary = f.find("settings-status-primary");
  assert.equal(primary.value, "today");
  primary.value = "streak";
  primary.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.statusWidget.primary"),
    "streak",
  );

  const secondary = f.find("settings-status-secondary");
  assert.equal(secondary.value, "streak");
  assert.ok(
    secondary.children.some((option) => option.value === "none"),
    "the secondary slot can be hidden",
  );
  secondary.value = "none";
  secondary.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.statusWidget.secondary"),
    "none",
  );
});

test("the status bar section honours preferences that are already stored", async () => {
  const f = frontend({
    prefs: [
      ["extensions.zotero.zotracer.statusWidget.enabled", false],
      ["extensions.zotero.zotracer.statusWidget.primary", "days"],
      ["extensions.zotero.zotracer.statusWidget.secondary", "none"],
    ],
  });
  f.ui.renderSettings();
  await flush();
  assert.equal(f.find("settings-status-enabled").checked, false);
  assert.equal(f.find("settings-status-primary").value, "days");
  assert.equal(f.find("settings-status-secondary").value, "none");
});

test("the updates section stores notification preferences", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();

  const badges = f.find("settings-updates-badges");
  assert.equal(badges.checked, true);
  badges.checked = false;
  badges.listeners.change();
  assert.equal(f.prefs.get("extensions.zotero.zotracer.updates.badges"), false);

  assert.equal(f.find("settings-updates-weekly"), undefined);

  const monthly = f.find("settings-updates-monthly");
  assert.equal(monthly.checked, true);
  monthly.checked = true;
  monthly.listeners.change();
  await flush();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.updates.monthlyReview"),
    true,
  );
  assert.deepEqual(f.ui.manager.reportKinds, ["month"]);

  const annual = f.find("settings-updates-annual");
  assert.equal(annual.checked, true);
  annual.checked = false;
  annual.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.updates.annualReview"),
    false,
  );
  annual.checked = true;
  annual.listeners.change();
  await flush();
  assert.deepEqual(f.ui.manager.reportKinds, ["month", "year"]);

  const rediscover = f.find("settings-updates-rediscover");
  assert.equal(rediscover.checked, true);
  rediscover.checked = false;
  rediscover.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.updates.rediscover"),
    false,
  );
});

test("the updates section honours stored notification preferences", async () => {
  const f = frontend({
    prefs: [
      ["extensions.zotero.zotracer.updates.badges", false],
      ["extensions.zotero.zotracer.updates.weeklyReview", true],
      ["extensions.zotero.zotracer.updates.monthlyReview", false],
    ],
  });
  f.ui.renderSettings();
  await flush();
  assert.equal(f.find("settings-updates-badges").checked, false);
  assert.equal(f.find("settings-updates-weekly"), undefined);
  assert.equal(f.find("settings-updates-annual").checked, true);
  assert.equal(f.find("settings-updates-monthly").checked, false);
  assert.equal(f.find("settings-updates-related").checked, false);
});

test("community updates default on and remain independent of plugin updates", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const toggle = f.find("settings-registry-auto");
  assert.equal(toggle.checked, true);
  assert.equal(toggle.attributes.role, "switch");
  toggle.checked = false;
  toggle.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.dashboard.registryAutoUpdate"),
    false,
  );
  assert.equal(f.find("settings-auto-update").checked, false);
  f.ui.renderSettings();
  await flush();
  assert.equal(f.find("settings-registry-auto").checked, false);
});

test("library recommendations default on and only change their own preference", async () => {
  const key = "extensions.zotero.zotracer.dashboard.journalRecommendations";
  const f = frontend({
    prefs: [
      ["extensions.zotero.zotracer.dashboard.registryAutoUpdate", false],
      ["extensions.zotero.zotracer.dashboard.excludedCollections", '["1:ABC"]'],
    ],
  });
  f.ui.renderSettings();
  await flush();
  const before = [...f.prefs];
  const toggle = f.find("settings-journal-recommendations");
  assert.ok(toggle);
  assert.equal(toggle.attributes.role, "switch");
  assert.equal(toggle.checked, true);
  toggle.checked = false;
  toggle.listeners.change();
  assert.deepEqual([...f.prefs], [...before, [key, false]]);

  f.ui.renderSettings();
  await flush();
  const restored = f.find("settings-journal-recommendations");
  assert.equal(restored.checked, false);
  restored.checked = true;
  restored.listeners.change();
  assert.deepEqual([...f.prefs], [...before, [key, true]]);
  assert.deepEqual(f.loaded, []);
});

test("a failed preference write does not claim recommendations are off", async () => {
  const f = frontend({
    setPref() {
      throw Error("Preferences unavailable");
    },
  });
  f.ui.renderSettings();
  await flush();
  const toggle = f.find("settings-journal-recommendations");
  assert.ok(toggle);
  toggle.checked = false;
  toggle.listeners.change();
  assert.equal(toggle.checked, true);
  assert.deepEqual(f.loaded, [["notice", "Could not update", "error"]]);
});

test("toggles persist the automatic update and debug preferences", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const auto = f.find("settings-auto-update");
  auto.checked = true;
  auto.listeners.change();
  const debug = f.find("settings-debug-logging");
  f.ui.debug("before");
  assert.deepEqual(f.debugged, []);
  debug.checked = true;
  debug.listeners.change();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.dashboard.autoUpdate"),
    true,
  );
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.dashboard.debugLogging"),
    true,
  );
  f.ui.debug("visible");
  assert.ok(
    f.debugged.some((args) => args[0] === "[ZoTracer] visible"),
    "debug output is written once logging is enabled",
  );
});

test("a newer release is reported with a download link", async () => {
  const f = frontend({
    release: () => ({
      response: {
        tag_name: "v9.9.9",
        html_url: "https://example.org/release",
      },
    }),
  });
  f.ui.renderSettings();
  await flush();
  f.find("settings-check-update").listeners.click();
  await flush();
  assert.ok(f.texts().some((text) => text.includes("9.9.9")));
  f.find("settings-update-download").listeners.click();
  assert.deepEqual(f.launched, ["https://example.org/release"]);
});

test("an up-to-date install and a failed check report their own state", async () => {
  const current = frontend();
  current.ui.renderSettings();
  await flush();
  current.find("settings-check-update").listeners.click();
  await flush();
  assert.ok(current.texts().some((text) => text.includes("up to date")));

  const failing = frontend({
    release: () => {
      throw new Error("offline");
    },
  });
  failing.ui.renderSettings();
  await flush();
  failing.find("settings-check-update").listeners.click();
  await flush();
  assert.ok(failing.texts().some((text) => text.includes("offline")));
});

test("database statistics list counts, size and file path", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const rows = f.host
    .all()
    .filter((node) => node.className === "settings-stat");
  assert.equal(rows.length, 9);
  const values = rows.map((row) => row.children[1].textContent);
  assert.ok(values.includes("10"));
  assert.ok(values.includes("3"));
  assert.ok(values.includes("2.0 MB"));
  assert.ok(values.includes("/tmp/zotracer.sqlite"));
});

test("export writes the chosen path and reports the file size", async () => {
  const f = frontend({ file: { path: "/tmp/out.sqlite" } });
  f.ui.renderSettings();
  await flush();
  f.find("settings-data-export").listeners.click();
  await flush();
  assert.equal(f.manager.exported, "/tmp/out.sqlite");
  assert.ok(f.texts().some((text) => text.includes("/tmp/out.sqlite")));
  assert.ok(f.texts().some((text) => text.includes("1.0 MB")));
});

test("import merges and reloads the dashboard data", async () => {
  const f = frontend({ file: { path: "/tmp/in.sqlite" } });
  f.ui.renderSettings();
  await flush();
  f.find("settings-data-import").listeners.click();
  await flush();
  assert.equal(f.manager.imported, "/tmp/in.sqlite");
  assert.ok(f.texts().some((text) => text.includes("3")));
  assert.ok(f.texts().some((text) => text.includes("7")));
  assert.ok(f.loaded.some((entry) => entry[0] === "load"));
});

test("a cancelled picker imports nothing", async () => {
  const f = frontend({ file: null });
  f.ui.renderSettings();
  await flush();
  f.find("settings-data-import").listeners.click();
  await flush();
  assert.equal(f.manager.imported, undefined);
  assert.ok(f.texts().some((text) => text.includes("Cancelled")));
});

test("native picker uses browsing context and accepts overwrite confirmation", async () => {
  global.Ci = {
    nsIFilePicker: { modeSave: 1, modeOpen: 0, returnOK: 0, returnReplace: 2 },
  };
  global.Cc = {
    "@mozilla.org/filepicker;1": {
      createInstance: () => ({
        init(parent) {
          assert.equal(parent.id, "dashboard-context");
        },
        appendFilter() {},
        file: { path: "/tmp/replaced.sqlite" },
        open(callback) {
          callback.done(2);
        },
      }),
    },
  };
  try {
    const f = frontend({ native: true });
    f.ui.renderSettings();
    await flush();
    f.find("settings-data-export").listeners.click();
    await flush();
    assert.equal(f.manager.exported, "/tmp/replaced.sqlite");
    f.find("settings-data-import").listeners.click();
    await flush();
    assert.equal(f.manager.imported, "/tmp/replaced.sqlite");
  } finally {
    delete global.Ci;
    delete global.Cc;
  }
});

test("update timestamps are stored as strings to avoid 32-bit preference overflow", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  f.find("settings-check-update").listeners.click();
  await flush();
  const value = f.prefs.get(
    "extensions.zotero.zotracer.dashboard.lastUpdateCheck",
  );
  assert.equal(typeof value, "string");
  assert.ok(Math.abs(Number(value) - Date.now()) < 10000);
});

test("legacy overflowed update timestamps are not displayed as dates in 1970", async () => {
  const f = frontend({
    prefs: [
      ["extensions.zotero.zotracer.dashboard.lastUpdateCheck", 1200000000],
    ],
  });
  f.ui.renderSettings();
  await flush();
  assert.equal(
    f.texts().some((text) => text.includes("1970")),
    false,
  );
});

test("history recovery can be rechecked from settings and refreshes dashboard data", async () => {
  const f = frontend();
  let forced = null;
  f.manager.startHistoryBackfill = async (force) => {
    forced = force;
    return { status: "complete", imported: 4, skipped: 2 };
  };
  f.ui.renderSettings();
  await flush();
  const button = f.find("settings-history-check");
  assert.ok(button);
  button.listeners.click();
  await flush();
  assert.equal(forced, true);
  assert.ok(f.loaded.some((entry) => entry[0] === "load"));
});

test("Chartero import can be rechecked and reports imported reading separately", async () => {
  const f = frontend();
  let forced;
  f.manager.getCharteroImportStatus = async () => ({
    status: "complete",
    imported: 3,
    skipped: 1,
  });
  f.manager.startCharteroImport = async (force) => {
    forced = force;
    return { status: "complete", imported: 3, skipped: 1 };
  };
  f.ui.renderSettings();
  await flush();
  const button = f.find("settings-chartero-check");
  assert.ok(button);
  button.listeners.click();
  await flush();
  assert.equal(forced, true);
  assert.ok(f.loaded.some((entry) => entry[0] === "load"));
  assert.ok(f.texts().some((text) => text.includes("3 reading records")));
});

test("background refresh waits for automatic Chartero import", async () => {
  const f = frontend();
  let finish;
  f.manager.getCharteroImportStatus = async () => null;
  f.manager.startCharteroImport = () =>
    new Promise((resolve) => (finish = resolve));
  f.ui.bind();
  await flush();
  assert.equal(f.loaded.length, 0);
  assert.equal(typeof finish, "function");
  finish({ status: "complete", imported: 2, skipped: 0 });
  await flush();
  assert.ok(f.loaded.some((entry) => entry[0] === "load"));
});

test("Chartero reading labels preserve shared attribution and reading detail", () => {
  const fs = require("node:fs"),
    vm = require("node:vm");
  const context = {
    window: { addEventListener() {} },
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.ui=ZoTracerActivityModule.default;",
    context,
  );
  assert.equal(
    context.ui.actionLabel({ activityType: "import_reading" }),
    "Imported Chartero reading",
  );
  const label = context.ui.originLabel({
    origin: "chartero",
    attribution: "shared-unattributed",
    readingSeconds: 120,
    readingPages: [
      { attachmentKey: "ATT001", page: 1 },
      { attachmentKey: "ATT001", page: 2 },
      { attachmentKey: "ATT002", page: 1 },
    ],
  });
  assert.match(label, /group shared.*not attributed to you/);
  assert.match(label, /120 s/);
  assert.match(label, /3 pages/);
});

test("a requested settings tab opens directly", async () => {
  const f = frontend();
  f.ui.settingsTab = "status";
  f.ui.renderSettings();
  await flush();
  assert.equal(
    f.find("settings-panel-status").hidden,
    false,
    "the status panel opens",
  );
  assert.equal(f.find("settings-panel-personal").hidden, true);
});

test("status settings use full-width rows with per-item help only", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const page = f.find("settings-panel-status");
  const rows = page
    .all()
    .filter((node) => node.className === "settings-setting");
  assert.equal(rows.length, 9, "three status rows and six update rows");
  assert.ok(
    rows.every((row) =>
      row.children[0]?.children?.some((child) => child.tag === "h3"),
    ),
    "every row has the standard left-hand label",
  );
  assert.equal(
    page.all().filter((node) => node.className === "settings-subhead").length,
    0,
    "message and notification categories are not used",
  );
  const notes = page
    .all()
    .filter((node) => node.className === "settings-setting-note");
  assert.equal(
    notes.length,
    2,
    "only the two settings that need help carry it",
  );
  assert.ok(
    rows.some((row) =>
      row.children[1]?.children?.some(
        (child) => child.id === "settings-status-primary",
      ),
    ),
    "the primary metric sits in a standard control column",
  );
});

test("status bar and updates live in their own category, not General", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const personal = f.find("settings-panel-personal").all();
  assert.equal(f.ui.currentSettingsTab(), "personal");
  assert.ok(personal.some((n) => n.textContent === "ZoTracer v1.0.6"));
  const status = f.find("settings-panel-status").all();
  assert.ok(!personal.some((n) => n.id === "settings-status-enabled"));
  assert.ok(!personal.some((n) => n.id === "settings-updates-badges"));
  assert.ok(status.some((n) => n.id === "settings-status-enabled"));
  assert.ok(status.some((n) => n.id === "settings-updates-badges"));
  assert.ok(status.some((n) => n.id === "settings-updates-monthly"));
  assert.ok(status.some((n) => n.id === "settings-updates-annual"));
  assert.equal(
    status.some((n) => n.id === "settings-updates-mark-all"),
    false,
    "the settings page does not duplicate the inbox mark-all action",
  );
});

test("settings group updates with appearance and keep database statistics under Data", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  const personal = f.find("settings-panel-personal").all();
  const data = f.find("settings-panel-app").all();
  const advanced = f.find("settings-panel-developer").all();
  assert.ok(personal.some((n) => n.id === "settings-check-update"));
  assert.ok(!data.some((n) => n.id === "settings-check-update"));
  assert.ok(data.some((n) => n.id === "settings-stats-refresh"));
  assert.ok(!advanced.some((n) => n.id === "settings-stats-refresh"));
  assert.equal(f.find("settings-language-reload").hidden, true);
  assert.equal(f.find("settings-auto-update").attributes.role, "switch");
  assert.ok(data.some((n) => n.tag === "details"));
});

test("settings preserve the active panel scroll position during asynchronous refresh", async () => {
  const f = frontend();
  f.host.querySelectorAll = () =>
    f.host.all().filter((n) => n.className === "settings-panel");
  f.ui.renderSettings();
  await flush();
  f.find("settings-tab-app").listeners.click();
  f.find("settings-panel-app").scrollTop = 250;
  f.ui.renderSettings();
  await flush();
  assert.equal(f.find("settings-panel-app").scrollTop, 250);
});

test("update button uses native installer, renders progress and offers retry after failure", async () => {
  let observer,
    installs = 0;
  const updater = {
    getState: () => ({ status: "idle" }),
    subscribe(fn) {
      observer = fn;
      return () => {};
    },
    install() {
      installs++;
      observer({ status: "downloading", version: "1.0.7", percent: 42 });
    },
  };
  const f = frontend({
    updater,
    release: {
      response: { tag_name: "v1.0.7", html_url: "https://example.org/release" },
    },
  });
  f.ui.renderSettings();
  await flush();
  f.find("settings-check-update").listeners.click();
  await flush();
  f.find("settings-update-download").listeners.click();
  assert.equal(installs, 1);
  assert.deepEqual(f.launched, []);
  assert.equal(f.find("settings-update-progress").value, 42);
  assert.equal(f.find("settings-check-update").disabled, true);
  observer({ status: "installing", version: "1.0.7", percent: null });
  assert.ok(f.texts().some((text) => /Installing/.test(text)));
  observer({ status: "failed", error: "offline" });
  assert.ok(f.find("settings-update-download"));
  assert.ok(f.find("settings-update-manual"));
  f.find("settings-update-download").listeners.click();
  assert.equal(installs, 2);
});

test("a restored dashboard can discover and install another update", async () => {
  let installs = 0;
  const updater = {
    getState: () => ({ status: "complete", version: "1.0.6" }),
    subscribe() {
      return () => {};
    },
    install() {
      installs++;
    },
  };
  const f = frontend({
    updater,
    release: { response: { tag_name: "v1.0.7" } },
  });
  f.ui.renderSettings();
  f.find("settings-check-update").listeners.click();
  await flush();
  assert.ok(f.find("settings-update-download"));
  f.find("settings-update-download").listeners.click();
  assert.equal(installs, 1);
});

test("the setup guide can be reopened from the developer panel", async () => {
  const f = frontend({
    prefs: [["extensions.zotero.zotracer.dashboard.onboardingCompleted", true]],
  });
  f.ui.renderSettings();
  await flush();
  const advanced = f.find("settings-panel-developer").all();
  assert.ok(
    advanced.some((node) => node.id === "settings-onboarding-reopen"),
    "the advanced panel offers the setup guide again",
  );

  f.find("settings-onboarding-reopen").listeners.click();
  await flush();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.dashboard.onboardingCompleted"),
    false,
  );
  const status = f
    .find("settings-panel-developer")
    .all()
    .filter((node) => node.className === "settings-status" && !node.hidden);
  assert.ok(
    status.some((node) => node.textContent.length > 0),
    "reopening confirms what happens next",
  );
});

test("reopening the setup guide opens it in place when the gate is present", async () => {
  let opened = 0;
  const f = frontend({
    prefs: [["extensions.zotero.zotracer.dashboard.onboardingCompleted", true]],
    onboardingGate: {
      open: async () => {
        opened++;
      },
    },
  });
  f.ui.renderSettings();
  await flush();
  f.find("settings-onboarding-reopen").listeners.click();
  await flush();

  assert.equal(opened, 1, "the gate is asked to open immediately");
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.dashboard.onboardingCompleted"),
    false,
  );
  assert.equal(
    f.find("settings-onboarding-status").hidden,
    true,
    "no status line is needed when the guide is already open",
  );
});

test("collection picker shows nested paths and applies or clears exclusions", async () => {
  const f = frontend({
    libraries: {
      getAll: () => [
        { libraryID: 1, name: "Mine", libraryType: "user" },
        { libraryID: 2, name: "Team", libraryType: "group" },
      ],
    },
    collections: {
      getByLibrary: (id) =>
        id === 1
          ? [
              { id: 1, key: "PARENT", name: "Parent" },
              { id: 2, key: "ART", parentID: 1, name: "Reading" },
            ]
          : [{ id: 3, key: "ART", name: "Reading" }],
    },
  });
  f.ui.renderSettings();
  await flush();
  const details = f.find("settings-collections");
  details.open = true;
  details.listeners.toggle();
  assert.ok(f.texts().includes("Mine / Parent / Reading"));
  const parent = details.all().find((n) => n.value === "1:PARENT");
  const child = details.all().find((n) => n.value === "1:ART");
  parent.checked = true;
  parent.listeners.change();
  assert.ok(child.disabled && child.checked);
  parent.checked = false;
  parent.listeners.change();
  assert.ok(!child.disabled && !child.checked);
  const search = f.find("settings-collections-search");
  search.value = "Team";
  search.listeners.input();
  const check = details.all().find((n) => n.type === "checkbox");
  assert.equal(check.value, "2:ART");
  check.checked = true;
  check.listeners.change();
  await f.find("settings-collections-apply").listeners.click();
  const pref = "extensions.zotero.zotracer.dashboard.excludedCollections";
  assert.equal(f.prefs.get(pref), '["2:ART"]');
  assert.ok(f.loaded.some((entry) => entry[0] === "load"));
  f.find("settings-collections-clear").listeners.click();
  await f.find("settings-collections-apply").listeners.click();
  assert.equal(f.prefs.get(pref), "[]");
});
