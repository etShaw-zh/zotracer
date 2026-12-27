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
      set: (key, value) => prefs.set(key, value),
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
      Research: options.research,
    },
  };
  const ui = {
    view: "settings",
    init() {
      if (!this.bound) this.bind();
      return options.initialLoad || Promise.resolve();
    },
    bind() {
      this.bound = true;
    },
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
    addEventListener: options.addEventListener,
    confirm: options.confirm,
    browsingContext: { id: "dashboard-context" },
    document: { activeElement: { id: "" } },
    location: {
      reload: () => loaded.push(["reload"]),
    },
  };
  api.attach(ui, zotero, win);
  return {
    ui,
    win,
    host,
    prefs,
    launched,
    debugged,
    loaded,
    manager,
    themeCalls,
    zotero,
    setFile: (file) => (nextFile = file),
    find: (id) => host.all().find((node) => node.id === id),
    texts: () => host.all().map((node) => String(node.textContent)),
  };
}

test("opening an old update expands its notes but marks the installed version as current", () => {
  const { version } = require("../package.json");
  const {
    releaseNotesVersions,
  } = require("../src/dashboard/release-notes.mjs");
  const previous = releaseNotesVersions().find((v) => v !== version);
  const body = new Element("body");
  const view = require("node:vm").runInNewContext(
    CONTROLLER + "\nZoTracerActivityModule.default",
    {
      Zotero: { ZoTracer: { version } },
      window: { addEventListener() {} },
      document: { body, addEventListener() {} },
    },
  );
  const { ui } = frontend();
  view.node = ui.node;
  view.byId = ui.byId;
  view.openRelease(previous);
  const entries = body.all().filter((node) => node.tag === "details");
  const heading = (node) => node.children[0].textContent;
  assert.deepEqual(entries.filter((node) => node.open).map(heading), [
    "ZoTracer v" + previous,
  ]);
  assert.deepEqual(
    entries.map(heading).filter((text) => text.includes("Current")),
    ["ZoTracer v" + version + " · Current"],
  );
});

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

  assert.equal(f.find("settings-status-primary").disabled, true);
  toggle.checked = true;
  toggle.listeners.change();
  const primary = f.find("settings-status-primary");
  assert.equal(primary.disabled, false);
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
  assert.ok(current.texts().some((text) => /up to date/i.test(text)));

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
  await f.ui.init();
  await flush();
  assert.equal(f.loaded.filter(([name]) => name === "load").length, 0);
  assert.equal(typeof finish, "function");
  finish({ status: "complete", imported: 2, skipped: 0 });
  await flush();
  assert.ok(f.loaded.some((entry) => entry[0] === "load"));
});

test("background recovery preserves the first dashboard route and never competes with the wizard", async () => {
  let ready;
  const f = frontend({
    initialLoad: new Promise((resolve) => (ready = resolve)),
  });
  const pending = f.ui.init();
  await flush();
  assert.deepEqual(f.loaded, []);
  ready();
  await pending;
  await flush();
  assert.deepEqual(f.loaded, [["load"]]);

  const firstRun = frontend();
  firstRun.ui.onboardingActive = true;
  firstRun.ui.bind();
  firstRun.ui.onboardingActive = false;
  await firstRun.ui.init();
  await flush();
  assert.deepEqual(firstRun.loaded, []);
});

test("leaving setup reuses pending work and refreshes once, even after a partial failure", async () => {
  const f = frontend();
  f.ui.view = "activity";
  f.ui.loadData = async (options) => f.loaded.push(["load", options]);
  let starts = 0,
    finish;
  f.manager.startHistoryBackfill = f.manager.startCharteroImport = async () => {
    starts++;
  };
  const jobs = [
    Promise.reject(new Error("private storage error")),
    new Promise((resolve) => (finish = resolve)),
  ];
  const watching = f.ui.watchBackgroundRecovery(jobs);
  f.ui.watchBackgroundRecovery(jobs);
  await flush();
  assert.equal(f.loaded.filter(([name]) => name === "load").length, 0);
  assert.equal(f.loaded.filter(([, , kind]) => kind === "loading").length, 1);
  finish({ status: "complete", imported: 5 });
  await watching;
  assert.equal(starts, 0);
  assert.deepEqual(
    f.loaded.filter(([name]) => name === "load"),
    [["load", { keepPage: true }]],
  );
  const [, message, kind] = f.loaded.at(-1);
  assert.equal(kind, "error");
  assert.match(message, /Settings .* Data/);
  assert.doesNotMatch(message, /private storage/);
});

test("background recovery stays quiet for a completed library or a closed dashboard", async () => {
  const f = frontend();
  const complete = async () => ({ status: "complete" });
  f.manager.getHistoryBackfillStatus = f.manager.getCharteroImportStatus =
    complete;
  let finish;
  f.manager.startHistoryBackfill = complete;
  f.manager.startCharteroImport = () =>
    new Promise((resolve) => (finish = resolve));
  const watch = f.ui.watchBackgroundRecovery();
  await flush();
  assert.deepEqual(f.loaded, []);
  finish(await complete());
  await watch;
  assert.deepEqual(f.loaded, []);
  const pending = f.ui.watchBackgroundRecovery([complete(), complete()]);
  f.win.closed = true;
  await pending;
  assert.deepEqual(f.loaded, []);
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

test("an unavailable setup guide reports a problem and leaves completion intact", async () => {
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
    true,
  );
  const status = f.find("settings-onboarding-status");
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /try again/i);
});

test("a failed guide launch releases its overlay without scheduling a new first run", async () => {
  let closed = false;
  const completed = "extensions.zotero.zotracer.dashboard.onboardingCompleted";
  const f = frontend({
    prefs: [[completed, true]],
    onboardingGate: {
      async open() {
        throw new Error("failed to open guide");
      },
      close() {
        closed = true;
      },
    },
  });
  f.ui.renderSettings();
  await flush();
  await f.find("settings-onboarding-reopen").listeners.click();
  assert.equal(closed, true);
  assert.equal(f.prefs.get(completed), true);
  assert.equal(f.find("settings-onboarding-status").hidden, false);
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
    true,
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

test("settings tabs keep related controls together, with a scoped data summary and diagnostics", async () => {
  const f = frontend({
    prefs: [
      [
        "extensions.zotero.zotracer.dashboard.lastUpdateCheck",
        String(Date.now()),
      ],
    ],
  });
  f.ui.renderSettings();
  await flush();
  const groups = (name) =>
    f.find("settings-panel-" + name).children.map((g) => g.id);
  assert.deepEqual(groups("personal"), [
    "settings-group-interface",
    "settings-group-scope",
    "settings-group-update",
  ]);
  assert.deepEqual(groups("developer"), [
    "settings-group-diagnostics",
    "settings-group-help",
  ]);
  assert.equal(
    f.find("settings-check-update").textContent,
    "Check for updates",
  );
  assert.match(
    f
      .find("settings-group-update")
      .all()
      .map((e) => e.textContent)
      .join(" "),
    /Last checked/,
  );
  const top = f.find("settings-data-overview");
  assert.deepEqual(
    top.children.map((n) => n.children[1].textContent),
    ["10", "3", "4", "2"],
  );
  assert.equal(top.children[0].children[0].textContent, "Raw activity records");
  assert.equal(top.children[0].children[1].title, "10");
  assert.equal(
    f
      .find("settings-statistics-details")
      .all()
      .filter((n) => n.className === "settings-stat").length,
    3,
  );
  assert.ok(
    f
      .find("settings-group-diagnostics")
      .all()
      .some((n) => n.id === "settings-technical-details"),
  );
});

test("the status pill previews real values and the disabled state preserves both choices", async () => {
  const f = frontend();
  f.manager.getActivitySummary = async () => ({
    today: 0,
    streak: 4,
    total: 17000,
  });
  f.ui.renderSettings();
  await flush();
  f.find("settings-tab-status").listeners.click();
  await flush();
  const pill = f.find("settings-preview");
  const values = () =>
    pill
      .all()
      .filter((n) => n.tag === "strong")
      .map((n) => n.textContent);
  assert.deepEqual(values(), ["0", "4"]);
  const first = f.find("settings-status-primary"),
    second = f.find("settings-status-secondary");
  first.value = "total";
  first.listeners.change();
  second.value = "none";
  second.listeners.change();
  assert.deepEqual(values(), ["17000"]);
  const toggle = f.find("settings-status-enabled");
  toggle.checked = false;
  toggle.listeners.change();
  assert.equal(first.disabled, true);
  assert.equal(second.disabled, true);
  assert.equal(pill.getAttribute("aria-disabled"), "true");
  assert.equal(first.value, "total");
  toggle.checked = true;
  toggle.listeners.change();
  assert.equal(second.disabled, false);
  assert.equal(second.value, "none");
  assert.equal(pill.getAttribute("aria-disabled"), "false");
});

test("review preferences keep the related-tag choice when the reminder is off", async () => {
  const f = frontend({
    prefs: [
      ["extensions.zotero.zotracer.updates.related", true],
      ["extensions.zotero.zotracer.updates.rediscover", false],
    ],
  });
  f.ui.renderSettings();
  await flush();
  const child = f.find("settings-updates-related");
  const parent = f.find("settings-updates-rediscover");
  assert.equal(child.disabled, true);
  assert.equal(child.checked, true);
  parent.checked = true;
  parent.listeners.change();
  assert.equal(child.disabled, false);
  parent.checked = false;
  parent.listeners.change();
  await flush();
  assert.equal(child.disabled, true);
  assert.equal(child.checked, true);
  assert.equal(f.find("settings-updates-rediscover-feedback").textContent, "");
});

test("failed preferences roll back without showing success or requesting a reload", async () => {
  const f = frontend();
  f.ui.renderSettings();
  await flush();
  f.zotero.Prefs.set = () => {
    throw new Error("private");
  };
  const language = f.find("settings-language");
  language.value = "zh-CN";
  language.listeners.change();
  assert.equal(f.find("settings-language").value, "auto");
  assert.equal(f.find("settings-language-reload").hidden, true);
  const select = f.find("settings-status-secondary");
  select.value = "none";
  select.listeners.change();
  assert.equal(select.value, "streak");
  for (const id of [
    "settings-status-enabled",
    "settings-updates-monthly",
    "settings-debug-logging",
    "settings-auto-update",
  ]) {
    const el = f.find(id);
    const prev = el.checked;
    el.checked = !prev;
    el.listeners.change();
    assert.equal(f.find(id).checked, prev);
    assert.match(f.find(id + "-feedback").textContent, /Could not save/);
  }
  for (const id of ["settings-language", "settings-status-secondary"])
    assert.match(f.find(id + "-feedback").textContent, /Could not save/);
  assert.doesNotMatch(f.texts().join(" "), /private/);
  assert.equal(f.manager.reportKinds.length, 0);
});

test("the affected reminder distinguishes saved preferences from notification creation errors", async () => {
  const f = frontend();
  f.manager.ensureReportNotification = async () => {
    throw new Error("private");
  };
  f.ui.renderSettings();
  await flush();
  const toggle = f.find("settings-updates-monthly");
  toggle.checked = true;
  toggle.listeners.change();
  await flush();
  assert.equal(
    f.prefs.get("extensions.zotero.zotracer.updates.monthlyReview"),
    true,
  );
  assert.match(
    f.find("settings-updates-monthly-feedback").textContent,
    /Settings saved.*reminder/,
  );
  assert.equal(f.find("settings-updates-annual-feedback").textContent, "");
});

test("a completed empty history check is clear and still exposes its exact skipped count", async () => {
  const f = frontend();
  f.manager.getHistoryBackfillStatus = async () => ({
    status: "complete",
    imported: 0,
    skipped: 12015,
  });
  f.manager.getCharteroImportStatus = async () => ({
    status: "complete",
    imported: 0,
    skipped: 569,
  });
  f.ui.renderSettings();
  await flush();
  for (const [source, n] of [
    ["history", 12015],
    ["chartero", 569],
  ]) {
    const line = f.find("settings-" + source + "-result");
    assert.match(line.textContent, /No new records/);
    assert.match(line.title, new RegExp(String(n)));
    const control = f.find("settings-" + source + "-check");
    assert.equal(control.textContent, "Recheck");
    assert.match(control.attributes["aria-label"], /history/);
  }
});

const flomoPref = "extensions.zotero.zotracer.flomo.webhook.url";
const exampleWebhook = "https://flomoapp.com/iwh/example/not-a-real-key";

function flomoSettings(initial, confirm = () => false) {
  const f = frontend({ prefs: initial ? [[flomoPref, initial]] : [], confirm });
  f.zotero.Prefs.clear = (key, global) => {
    assert.equal(global, true);
    f.prefs.delete(key);
  };
  f.ui.settingsTab = "app";
  f.ui.renderSettings();
  f.edit = (value) => {
    const input = f.find("settings-flomo-webhook");
    input.value = value;
    input.listeners.input();
  };
  f.click = (suffix) => f.find("settings-flomo-" + suffix).listeners.click();
  return f;
}

test("Flomo uses the existing pref, masks its value and keeps unsaved edits across settings redraws", async () => {
  const f = flomoSettings(exampleWebhook);
  const input = f.find("settings-flomo-webhook");
  assert.equal(f.ui.currentSettingsTab(), "app");
  assert.ok(f.find("settings-panel-app").all().includes(input));
  assert.equal(input.type, "password");
  assert.equal(input.value, exampleWebhook);
  assert.equal(f.find("settings-flomo-save").disabled, true);
  assert.ok(!f.texts().join(" ").includes(exampleWebhook));
  f.click("visibility");
  assert.equal(input.type, "text");
  f.edit("  " + exampleWebhook + "2  ");
  assert.equal(f.prefs.get(flomoPref), exampleWebhook);
  await flush();
  f.find("settings-tab-personal").listeners.click();
  f.find("settings-tab-app").listeners.click();
  assert.equal(f.find("settings-flomo-webhook").type, "password");
  assert.equal(
    f.find("settings-flomo-webhook").value.trim(),
    exampleWebhook + "2",
  );
  assert.equal(f.find("settings-flomo-save").disabled, false);
  f.click("save");
  assert.equal(f.prefs.get(flomoPref), exampleWebhook + "2");
  assert.equal(
    f.prefs.has("extensions.zotero.zotracer.dashboard.flomo.webhook.url"),
    false,
  );
  assert.equal(f.find("settings-flomo-save").disabled, true);
  assert.equal(f.find("settings-flomo-webhook").type, "password");
  assert.deepEqual(f.launched, []);
  f.click("help");
  assert.deepEqual(f.launched, [
    "https://flomoapp.com/mine?source=incoming_webhook",
  ]);
});

test("Flomo never overwrites a working URL on invalid input, failed writes or cancelled removal", () => {
  let accepted = false;
  const f = flomoSettings(exampleWebhook, () => accepted);
  for (const bad of [
    "http://example.org/secret",
    "https://example.org",
    "not a URL",
    "https://name:password@example.org/secret",
    "https://example.org/not valid",
  ]) {
    f.edit(bad);
    f.click("save");
    assert.equal(f.prefs.get(flomoPref), exampleWebhook);
    assert.match(f.find("settings-flomo-status").textContent, /HTTPS/);
  }
  f.edit(exampleWebhook + "2");
  f.zotero.Prefs.set = () => {
    throw new Error(exampleWebhook);
  };
  f.click("save");
  assert.equal(f.prefs.get(flomoPref), exampleWebhook);
  assert.doesNotMatch(f.texts().join(" "), /not-a-real-key/);
  assert.match(f.find("settings-flomo-status").textContent, /save/i);
  f.click("clear");
  assert.equal(f.prefs.get(flomoPref), exampleWebhook);
  accepted = true;
  f.click("clear");
  assert.equal(f.prefs.has(flomoPref), false);
  assert.equal(f.find("settings-flomo-webhook").value, "");
  assert.equal(f.find("settings-flomo-clear").disabled, true);
});

test("the Flomo shortcut opens Data and prompts for configuration without sending", () => {
  const f = frontend();
  f.ui.switchView = (view) => {
    assert.equal(view, "settings");
    f.ui.renderSettings();
  };
  f.ui.openFlomoSettings();
  assert.equal(f.ui.currentSettingsTab(), "app");
  assert.match(f.find("settings-flomo-status").textContent, /save.*first/i);
  assert.equal(f.prefs.has(flomoPref), false);
  assert.deepEqual(f.launched, []);
});

async function updateFixture() {
  const row = (version) => ({
    version,
    bundled: version,
    latest: "",
    mode: "notify",
    status: "idle",
    external: false,
    canRevert: false,
  });
  const state = {
    checking: false,
    checkedAt: 0,
    error: "",
    mcp: row("2.0.0"),
    skill: row("1.1.0"),
  };
  const calls = [],
    stops = [];
  let listener,
    subscriptions = 0;
  const data = (id) =>
    state[id] || state.skills.find((skill) => skill.id === id);
  const publish = () => listener(state);
  const updates = {
    getState: () => state,
    subscribe(fn) {
      subscriptions++;
      listener = fn;
      return () => {
        calls.push("off");
      };
    },
    async check() {
      calls.push("check");
      state.checkedAt = Date.now();
      state.skill.latest = "1.2.0";
      state.skill.status = "available";
      publish();
    },
    async setMode(id, mode) {
      calls.push([id, mode]);
      data(id).mode = mode;
      publish();
    },
    async install(id) {
      calls.push(["install", id]);
      Object.assign(data(id), {
        version: data(id).latest,
        status: "installed",
        external: true,
        canRevert: ["mcp", "skill"].includes(id),
      });
      publish();
    },
    async revert(id) {
      calls.push(["revert", id]);
      Object.assign(data(id), {
        version: data(id).bundled,
        status: "restored",
        external: false,
        canRevert: false,
        mode: "manual",
      });
      publish();
    },
  };
  const changes = [];
  const f = frontend({
    research: { updates, setEnabled: (value) => changes.push(value) },
    addEventListener(event, fn) {
      if (event === "unload") stops.push(fn);
    },
  });
  const refresh = async () => {
    f.ui.renderSettings();
    await flush();
  };
  await refresh();
  const field = (name) => f.find("research-" + name);
  const [mcp, skill] = field("update-list").children.map((node) => {
    const [name, status, controls] = node.children;
    const [select, install, revert] = controls.children;
    return { name, status, select, install, revert };
  });
  return {
    f,
    field,
    changes,
    refresh,
    updates,
    state,
    publish,
    calls,
    mcp,
    skill,
    unload: () => stops.forEach((fn) => fn()),
    subscriptions: () => subscriptions,
  };
}

test("component updates live beside plugin updates with help independently collapsed", async () => {
  const { f, field, subscriptions, refresh, calls } = await updateFixture();
  const group = f.find("settings-group-update");
  assert.ok(group.all().includes(field("updates")));
  assert.equal(field("updates").tag, "details");
  const help = field("update-help");
  assert.equal(help.tag, "details");
  assert.ok(help.all().includes(field("update-sync")));
  assert.ok(help.all().includes(field("update-scope")));
  assert.ok(!help.all().includes(field("update-check")));
  assert.ok(!help.all().includes(field("update-list")));
  assert.equal(subscriptions(), 1);
  f.find("settings-tab-ai").listeners.click();
  f.ui.switchView = (view) => {
    assert.equal(view, "settings");
    f.ui.view = view;
    f.ui.renderSettings();
  };
  f.ui.view = "skills";
  f.ui.openComponentUpdates();
  assert.equal(f.ui.currentSettingsTab(), "personal");
  assert.equal(field("updates").open, true);
  help.open = true;
  await refresh();
  assert.equal(field("update-help"), help);
  assert.equal(field("update-help").open, true);
  assert.equal(subscriptions(), 1);
  assert.deepEqual(calls, []);
});

test("installed extra skills appear dynamically, with independent update modes and no built-in restore", async () => {
  const { field, state, publish, calls, skill } = await updateFixture();
  const extra = {
    id: "zotracer-demo",
    name: { zh: "示例", en: "Paper Checklist" },
    version: "1.0.0",
    latest: "1.1.0",
    mode: "manual",
    status: "available",
    canRevert: false,
  };
  state.skills = [{ ...extra, id: "zotracer-uninstalled", version: "" }, extra];
  publish();
  const rows = field("update-list").children;
  assert.equal(rows.length, 3);
  const [name, status, controls] = rows[2].children;
  assert.equal(name.textContent, "Paper Checklist v1.0.0");
  assert.match(status.textContent, /1\.1\.0/);
  const [select, install, revert] = controls.children;
  assert.equal(select.value, "manual");
  assert.equal(install.hidden, false);
  assert.equal(revert.hidden, true);
  select.value = "auto";
  await select.listeners.change();
  assert.equal(skill.select.value, "notify");
  await install.listeners.click();
  assert.equal(name.textContent, "Paper Checklist v1.1.0");
  assert.equal(revert.hidden, true);
  assert.equal(field("update-indicator").textContent, "");
  assert.deepEqual(calls, [
    ["zotracer-demo", "auto"],
    ["install", "zotracer-demo"],
  ]);
  extra.modified = true;
  publish();
  assert.match(field("update-indicator").textContent, /needs sync/);
  state.skills = [];
  publish();
  assert.equal(field("update-list").children.length, 2);
  await select.listeners.change();
  assert.equal(calls.length, 2);
});

test("component updates work independently with the service off and no checks on refresh", async () => {
  const { field, changes, refresh, skill, mcp, calls } = await updateFixture();
  assert.equal(field("updates").hidden, false);
  assert.equal(mcp.name.textContent, "ZoTracer MCP v2.0.0");
  assert.equal(skill.name.textContent, "Research Notes Skill v1.1.0");
  assert.deepEqual(
    skill.select.children.map((n) => n.value),
    ["manual", "notify", "auto"],
  );
  assert.equal(skill.select.value, "notify");
  assert.equal(skill.install.hidden, true);
  assert.equal(mcp.revert.hidden, true);
  field("updates").open = true;
  await refresh();
  assert.deepEqual(calls, []);
  skill.select.value = "auto";
  await skill.select.listeners.change();
  assert.equal(mcp.select.value, "notify");
  assert.equal(skill.select.value, "auto");
  await field("update-check").listeners.click();
  assert.match(field("update-last").textContent, /Last checked/);
  assert.match(field("update-indicator").textContent, /Update available/);
  assert.match(skill.status.textContent, /1\.2\.0/);
  assert.equal(mcp.install.hidden, true);
  assert.equal(skill.install.hidden, false);
  await skill.install.listeners.click();
  assert.equal(skill.name.textContent, "Research Notes Skill v1.2.0");
  assert.equal(skill.status.textContent, "Updated");
  assert.equal(skill.revert.hidden, false);
  assert.match(skill.revert.title, /1\.1\.0/);
  await skill.revert.listeners.click();
  assert.equal(skill.name.textContent, "Research Notes Skill v1.1.0");
  assert.equal(skill.status.textContent, "Built-in version restored");
  assert.equal(skill.revert.hidden, true);
  assert.equal(field("update-indicator").textContent, "");
  assert.equal(skill.select.value, "manual");
  assert.equal(field("updates").open, true);
  assert.deepEqual(calls, [
    ["skill", "auto"],
    "check",
    ["install", "skill"],
    ["revert", "skill"],
  ]);
  assert.deepEqual(changes, []);
});

test("collapsed component updates surface actionable states and clear resolved warnings", async () => {
  const { field, state, publish, calls } = await updateFixture();
  field("updates").open = false;
  const check = (message) => {
    publish();
    assert.equal(field("update-indicator").textContent, message);
    assert.equal(field("updates").open, false);
  };
  state.mcp.status = "available";
  check("Update available");
  for (const status of ["incompatible", "failed"]) {
    state.mcp.status = status;
    check("Needs attention");
  }
  state.mcp.status = "current";
  state.skill.modified = true;
  state.skill.status = "restored";
  check("Skill needs sync");
  assert.equal(field("update-indicator").attributes["data-warning"], "true");
  state.skill.modified = false;
  check("");
  assert.equal(field("update-indicator").attributes["data-warning"], "false");
  for (const error of ["network", "invalid"]) {
    state.error = error;
    check("Check failed");
  }
  state.error = "";
  check("");
  assert.deepEqual(calls, []);
});

test("Chinese restore confirmation stays visible alongside the local Skill warning", async (t) => {
  const original = globalThis.Zotero;
  t.after(() => {
    if (original === undefined) delete globalThis.Zotero;
    else globalThis.Zotero = original;
  });
  const { default: l10n } = await import("../src/dashboard/l10n.mjs");
  globalThis.Zotero = {
    Prefs: { get: (key) => (key === l10n.languagePref ? "zh-CN" : undefined) },
  };
  const { field, skill, state } = await updateFixture();
  await field("update-check").listeners.click();
  await skill.install.listeners.click();
  assert.equal(skill.status.textContent, "已更新");
  state.skill.modified = true;
  await skill.revert.listeners.click();
  assert.equal(
    skill.status.textContent,
    "已恢复内置版 · 本地修改已保留，请手动同步。",
  );
  await field("update-check").listeners.click();
  assert.match(skill.status.textContent, /^有新版本 v1\.2\.0/);
});

test("component updates report incompatible releases, preserve modified copies and redact failures", async () => {
  const { field, state, publish, updates, skill, mcp, calls } =
    await updateFixture();
  Object.assign(state.mcp, { status: "incompatible", latest: "2.1.0" });
  state.skill.status = "modified";
  publish();
  assert.match(mcp.status.textContent, /Incompatible/);
  await mcp.install.listeners.click();
  assert.deepEqual(calls, []);
  assert.match(skill.status.textContent, /Local edits kept/);
  Object.assign(state.skill, { status: "current", modified: true });
  state.mcp.status = "available";
  publish();
  assert.match(skill.status.textContent, /Sync manually/);
  assert.match(field("update-indicator").textContent, /Update available/);
  assert.match(field("update-indicator").textContent, /Skill needs sync/);
  await mcp.install.listeners.click();
  assert.equal(mcp.name.textContent, "ZoTracer MCP v2.1.0");
  await mcp.revert.listeners.click();
  assert.equal(mcp.name.textContent, "ZoTracer MCP v2.0.0");
  assert.equal(mcp.status.textContent, "Built-in version restored");
  assert.deepEqual(calls, [
    ["install", "mcp"],
    ["revert", "mcp"],
  ]);
  for (const [error, detail] of [
    ["network", /connection/],
    ["invalid", /verify/],
    ["unpublished", /No release/],
  ]) {
    state.error = error;
    publish();
    assert.match(field("update-error").textContent, detail);
  }
  state.error = "";
  state.mcp.status = "available";
  publish();
  updates.install = async () => {
    throw new Error("private");
  };
  await mcp.install.listeners.click();
  assert.match(field("update-error").textContent, /failed/);
  assert.doesNotMatch(field("update-error").textContent, /private/);
  assert.equal(mcp.install.disabled, false);
  assert.equal(mcp.name.textContent, "ZoTracer MCP v2.0.0");
});

test("component checks block duplicate clicks and detach before late updates", async () => {
  const { field, state, publish, updates, skill, mcp, calls, unload, refresh } =
    await updateFixture();
  const deferred = Promise.withResolvers();
  updates.check = () => {
    calls.push("check");
    return deferred.promise;
  };
  const check = field("update-check");
  const pending = check.listeners.click();
  await refresh();
  assert.equal(check, field("update-check"));
  assert.equal(check.disabled, true);
  assert.equal(skill.select.disabled, true);
  assert.equal(mcp.select.disabled, true);
  await check.listeners.click();
  unload();
  state.skill.version = "9.9.9";
  publish();
  deferred.resolve();
  await pending;
  assert.equal(skill.name.textContent, "Research Notes Skill v1.1.0");
  assert.deepEqual(calls, ["check", "off"]);
});
