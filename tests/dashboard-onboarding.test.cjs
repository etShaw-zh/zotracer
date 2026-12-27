const { test, before } = require("node:test");
let api;
before(async () => {
  api = (await import("../src/dashboard/onboarding.mjs")).default;
});
const assert = require("node:assert/strict");

const flush = async () => {
  for (let index = 0; index < 6; index++)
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
    this.disabled = false;
    this.checked = false;
    this.value = "";
    this.max = 0;
    this.removed = false;
  }
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === "string") this.textContent += node;
      else this.children.push(node);
    }
  }
  remove() {
    this.removed = true;
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  getAttribute(key) {
    return this.attributes[key];
  }
  removeAttribute(key) {
    delete this.attributes[key];
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  focus() {
    this.focused = true;
  }
  all() {
    return [
      this,
      ...this.children
        .filter((node) => node && typeof node.all === "function")
        .flatMap((node) => node.all()),
    ];
  }
  find(id) {
    return this.all().find((node) => node.id === id);
  }
}

function frontend(options = {}) {
  const prefs = new Map(options.prefs || []);
  const timers = new Map();
  let nextTimer = 1;
  const started = [];
  const telemetryCalls = [];
  let telemetryEnabled = options.telemetryEnabled === true;
  const background = [];
  const previewCalls = [];
  const themeCalls = [];
  const loaded = [];
  const inits = [];
  const binds = [];
  const notices = [];
  const app = new Element("div");
  app.id = "dashboard-app";
  const documentElement = new Element("html");
  let reloaded = false;
  let currentTheme = options.theme || "system";

  let historyIndex = 0;
  let charteroIndex = 0;
  const pick = (list, index) => list[Math.min(index, list.length - 1)] ?? null;
  const manager = {
    startHistoryBackfill: async () => {
      started.push("history");
      return null;
    },
    startCharteroImport: async () => {
      started.push("chartero");
      return null;
    },
    getHistoryBackfillStatus: async () =>
      pick(options.history || [], historyIndex++),
    getCharteroImportStatus: async () =>
      pick(options.chartero || [], charteroIndex++),
    getStatistics: async () =>
      options.stats || { schemaVersion: 6, activities: 12, articles: 4 },
  };

  const win = {
    document: { documentElement },
    setTimeout: (fn) => {
      const id = nextTimer++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    addEventListener: () => {},
    location: {
      reload: () => {
        reloaded = true;
      },
    },
    runTimers: async () => {
      const pending = [...timers.values()];
      timers.clear();
      for (const fn of pending) {
        fn();
        await flush();
      }
    },
  };

  const ui = {
    manager: null,
    watchBackgroundRecovery: (jobs) => background.push(jobs),
    bound: false,
    bind: () => {
      ui.bound = true;
      binds.push(ui.onboardingActive === true);
    },
    node: (tag, cls, text) => {
      const element = new Element(tag, text);
      element.className = cls || "";
      return element;
    },
    byId: (id) => (id === "dashboard-app" ? app : null),
    number: (value) => String(value),
    icon: () => new Element("svg"),
    getTheme: () => currentTheme,
    setTheme: (choice) => {
      currentTheme = choice;
      themeCalls.push(choice);
    },
    telemetry: {
      isEnabled: () => telemetryEnabled,
      setEnabled: (value) => {
        telemetryCalls.push(value);
        telemetryEnabled = value;
        return value;
      },
      getEndpoint: () => "https://example.invalid/anonymous",
      previewSnapshot: async () => {
        const opts = {
          stats: await manager.getStatistics(),
          historyStatus: await manager.getHistoryBackfillStatus(),
        };
        previewCalls.push(opts);
        return {
          schema: 1,
          pluginVersion: "2.0.8",
          theme: currentTheme,
          dbSchemaVersion: opts.stats ? opts.stats.schemaVersion : 0,
          hasHistory: !!opts.historyStatus,
        };
      },
    },
    loadData: async () => {
      loaded.push("load");
    },
    notice: (message, kind) => notices.push({ message, kind }),
    init:
      options.init ||
      (async () => {
        inits.push("init");
        await ui.loadData();
      }),
    debug: () => {},
  };

  const zotero = {
    initializationPromise: options.initializationPromise,
    unlockPromise: options.unlockPromise,
    uiReadyPromise: options.uiReadyPromise,
    Prefs: {
      get: (key) => prefs.get(key),
      set: (key, value) => prefs.set(key, value),
    },
    ZoTracer: { DatabaseManager: { getInstance: () => manager } },
  };

  const gate = api.attach(ui, zotero, win);
  return {
    ui,
    zotero,
    gate,
    win,
    app,
    documentElement,
    prefs,
    started,
    background,
    manager,
    telemetryCalls,
    previewCalls,
    themeCalls,
    loaded,
    inits,
    binds,
    notices,
    isReloaded: () => reloaded,
    backdrop: () =>
      documentElement.children[documentElement.children.length - 1],
  };
}

function next(overlay) {
  const button = overlay.find("onboarding-next");
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  button.listeners.click();
}
function showPreview(overlay) {
  const details = overlay.find("onboarding-details");
  details.open = true;
  details.listeners.toggle();
}
function toPrivacy(overlay) {
  next(overlay);
  next(overlay);
}

const COMPLETE = { status: "complete", total: 10, imported: 8, skipped: 2 };
const IDLE_CHARTERO = { status: "complete", total: 0, imported: 0, skipped: 0 };

test("each step explains its own controls and uses current dashboard labels", async () => {
  const { t } = (await import("../src/dashboard/l10n.mjs")).default;
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const backdrop = env.backdrop();
  const subtitle = backdrop.find("onboarding-subtitle");
  assert.equal(subtitle.textContent, t("onboarding-subtitle"));
  assert.equal(backdrop.find("onboarding-chartero-progress").hidden, true);
  next(backdrop);
  assert.equal(subtitle.textContent, t("onboarding-settings-subtitle"));
  assert.ok(
    backdrop.all().some((node) => node.htmlFor === "onboarding-language"),
  );
  backdrop.find("onboarding-back").listeners.click();
  assert.equal(subtitle.textContent, t("onboarding-subtitle"));
  for (const source of ["history", "chartero"]) {
    const progress = backdrop.find("onboarding-" + source + "-progress");
    const label = backdrop.find(progress.getAttribute("aria-labelledby"));
    assert.ok(label.textContent);
  }
  backdrop.find("onboarding-next").listeners.click();
  backdrop.find("onboarding-next").listeners.click();
  assert.equal(subtitle.textContent, t("onboarding-telemetry-subtitle"));
  const privacy = backdrop.find("onboarding-panel-3").all();
  for (const name of ["nav-profile", "nav-insights", "nav-connectors"]) {
    assert.ok(
      privacy.some((node) => node.textContent === t(name)),
      name,
    );
  }
  for (const id of [
    "settings-telemetry-description",
    "settings-telemetry-enable",
  ]) {
    assert.ok(
      privacy.some((node) => node.textContent === t(id)),
      id,
    );
  }
  assert.ok(
    backdrop
      .find("onboarding-footnote")
      .textContent.includes(t("page-tour-button")),
  );
  assert.deepEqual(env.telemetryCalls, []);
});

test("an unavailable telemetry preview gives guidance instead of an empty object", async () => {
  const { t } = (await import("../src/dashboard/l10n.mjs")).default;
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  delete env.ui.telemetry.previewSnapshot;
  await env.ui.init();
  const backdrop = env.backdrop();
  toPrivacy(backdrop);
  showPreview(backdrop);
  await flush();
  assert.equal(
    backdrop.find("onboarding-telemetry-preview").textContent,
    t("onboarding-telemetry-preview-failed"),
  );
});

test("recovery reports its result and stays on the welcome step until the user continues", async () => {
  const env = frontend({
    history: [
      { status: "running", total: 10, imported: 2, skipped: 1 },
      { status: "running", total: 10, imported: 6, skipped: 2 },
      COMPLETE,
    ],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  await flush();

  const backdrop = env.backdrop();
  assert.ok(backdrop, "the gate must render");
  assert.equal(env.app.getAttribute("inert"), "");
  assert.deepEqual(env.started, ["history", "chartero"]);
  assert.deepEqual(
    env.binds,
    [true],
    "binds UI while marking onboarding active",
  );
  assert.deepEqual(
    env.inits,
    [],
    "defers initial dashboard loadData until the gate closes",
  );

  assert.equal(
    backdrop.find("onboarding-step-1").getAttribute("data-state"),
    "current",
  );
  assert.equal(backdrop.find("onboarding-panel-2").hidden, true);
  assert.equal(backdrop.find("onboarding-next").disabled, false);
  assert.equal(
    backdrop.find("onboarding-back").hidden,
    true,
    "the first step has nowhere to go back to",
  );
  assert.match(backdrop.find("onboarding-history-status").textContent, /3/);
  assert.match(backdrop.find("onboarding-next").textContent, /background/i);

  for (
    let round = 0;
    round < 4 && backdrop.find("onboarding-panel-2").hidden;
    round++
  )
    await env.win.runTimers();

  assert.equal(backdrop.find("onboarding-panel-1").hidden, false);
  assert.match(backdrop.find("onboarding-history-status").textContent, /8/);
  assert.doesNotMatch(
    backdrop.find("onboarding-next").textContent,
    /background/i,
  );
  next(backdrop);
  assert.equal(
    backdrop.find("onboarding-step-1").getAttribute("data-state"),
    "done",
  );
  assert.equal(
    backdrop.find("onboarding-step-2").getAttribute("data-state"),
    "current",
  );

  const toggle = backdrop.find("onboarding-telemetry");
  assert.equal(toggle.checked, false, "telemetry defaults to off");

  backdrop.find("onboarding-next").listeners.click();
  await flush();
  assert.equal(backdrop.find("onboarding-panel-3").hidden, false);
  assert.equal(backdrop.find("onboarding-next").hidden, true);
  assert.equal(backdrop.find("onboarding-finish").hidden, false);
  assert.equal(backdrop.find("onboarding-finish").disabled, false);
  assert.equal(env.previewCalls.length, 0);
  showPreview(backdrop);
  await flush();
  assert.match(
    backdrop.find("onboarding-telemetry-preview").textContent,
    /"dbSchemaVersion": 6/,
    "step 3 builds a fresh telemetry preview with database stats",
  );

  backdrop.find("onboarding-finish").listeners.click();
  await flush();
  assert.deepEqual(env.telemetryCalls, []);
  assert.equal(env.app.getAttribute("inert"), undefined);
  assert.equal(backdrop.removed, true);
  assert.deepEqual(env.loaded, ["load"]);
  assert.equal(
    env.prefs.get("extensions.zotero.zotracer.dashboard.onboardingCompleted"),
    true,
    "finishing records that the setup ran",
  );
});

test("telemetry is only enabled when the user turns it on", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const backdrop = env.backdrop();
  toPrivacy(backdrop);
  backdrop.find("onboarding-telemetry").checked = true;
  backdrop.find("onboarding-finish").listeners.click();
  await flush();
  assert.deepEqual(env.telemetryCalls, [true]);
});

test("only failed jobs restart and finishing a retry leaves the summary visible", async () => {
  const env = frontend({
    history: [{ status: "failed", error: "busy" }, COMPLETE],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  const overlay = env.backdrop(),
    retry = overlay.find("onboarding-retry");
  assert.equal(retry.hidden, false);
  assert.match(overlay.find("onboarding-next").textContent, /later/i);
  retry.listeners.click();
  await flush();
  assert.deepEqual(env.started, ["history", "chartero", "history"]);
  assert.equal(retry.hidden, true);
  assert.equal(overlay.find("onboarding-panel-1").hidden, false);
});

test("deferring a failure still presents preferences and privacy, and reports incomplete totals", async () => {
  const env = frontend({
    history: [{ status: "failed", error: "busy" }],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  const overlay = env.backdrop();
  next(overlay);
  assert.equal(overlay.find("onboarding-panel-2").hidden, false);
  next(overlay);
  assert.equal(overlay.find("onboarding-panel-3").hidden, false);
  overlay.find("onboarding-finish").listeners.click();
  await flush();
  assert.equal(overlay.removed, true);
  assert.equal(env.notices[0].kind, "error");
  assert.match(env.notices[0].message, /Data/);
  assert.deepEqual(env.telemetryCalls, []);
});

test("an unfinished recovery can continue after setup and passes the same tasks to the dashboard", async () => {
  const env = frontend({
    history: [{ status: "running", total: 99, processed: 26 }],
    chartero: [IDLE_CHARTERO],
  });
  let resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  env.manager.startHistoryBackfill = () => pending;
  await env.ui.init();
  const overlay = env.backdrop();
  toPrivacy(overlay);
  overlay.find("onboarding-finish").listeners.click();
  await flush();
  assert.equal(overlay.removed, true);
  assert.equal(env.background[0][0], pending);
  assert.equal(env.loaded.length, 1);
  resolve(COMPLETE);
});

test("the wizard steps back and forward without losing the gate", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const backdrop = env.backdrop();
  next(backdrop);
  const back = backdrop.find("onboarding-back");
  assert.equal(backdrop.find("onboarding-panel-2").hidden, false);
  assert.equal(back.hidden, false, "the second step can go back");

  back.listeners.click();
  assert.equal(backdrop.find("onboarding-panel-1").hidden, false);
  assert.equal(back.hidden, true, "the first step hides the back button");
  assert.equal(
    backdrop.find("onboarding-step-2").getAttribute("data-state"),
    "todo",
  );

  backdrop.find("onboarding-next").listeners.click();
  backdrop.find("onboarding-next").listeners.click();
  assert.equal(backdrop.find("onboarding-panel-3").hidden, false);
  assert.equal(
    backdrop.find("onboarding-step-3").getAttribute("data-state"),
    "current",
  );
  assert.equal(env.app.getAttribute("inert"), "", "the gate never opens early");
});

test("settings choices are written before the dashboard opens", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const backdrop = env.backdrop();
  next(backdrop);
  const autoUpdate = backdrop.find("onboarding-auto-update");
  autoUpdate.checked = true;
  autoUpdate.listeners.change();
  const themeButtons = backdrop
    .all()
    .filter((node) => node.dataset && node.dataset.themeChoice);
  const dark = themeButtons.find((node) => node.dataset.themeChoice === "dark");
  dark.listeners.click();
  assert.equal(dark.className, "selected");
  const statusBar = backdrop.find("onboarding-status-bar");
  assert.equal(statusBar.checked, true, "the title-bar summary is on");
  statusBar.checked = false;
  statusBar.listeners.change();
  const language = backdrop.find("onboarding-language");
  language.value = "zh-CN";
  language.listeners.change();
  assert.equal(env.isReloaded(), false);
  assert.equal(backdrop.find("onboarding-panel-2").hidden, false);
  backdrop.find("onboarding-next").listeners.click();
  backdrop.find("onboarding-finish").listeners.click();
  await flush();

  assert.equal(
    env.prefs.get("extensions.zotero.zotracer.dashboard.autoUpdate"),
    true,
  );
  assert.equal(
    env.prefs.get("extensions.zotero.zotracer.dashboard.language"),
    "zh-CN",
  );
  assert.equal(
    env.prefs.get("extensions.zotero.zotracer.statusWidget.enabled"),
    false,
  );
  assert.deepEqual(env.themeCalls, ["dark"]);
});

test("the status-bar switch starts from the stored preference", async () => {
  const env = frontend({
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
    prefs: [["extensions.zotero.zotracer.statusWidget.enabled", false]],
  });
  await env.ui.init();
  await flush();
  const statusBar = env.backdrop().find("onboarding-status-bar");
  assert.equal(statusBar.checked, false);
});

async function firstRunReport() {
  const { controllerScript } = require("./helpers/dashboard-controller.cjs");
  const context = {
    URLSearchParams: require("node:url").URLSearchParams,
    location: {
      search: "?view=reports&reportKind=year&reportAnchor=2024-01-01",
    },
  };
  require("node:vm").runInNewContext(await controllerScript(), context);
  const controller = context.ZoTracerActivityModule.default;
  const env = frontend({
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
    init: controller.init,
  });
  context.Zotero = env.zotero;
  const ui = env.ui;
  Object.setPrototypeOf(ui, controller);
  const visits = [];
  ui.switchView = (view) =>
    visits.push([view, ui.reportKind, ui.model.dayKey(ui.reportAnchor)]);
  const loads = [];
  ui.loadData = async ({ allTime }) => {
    loads.push(allTime);
    ui.ready = true;
  };
  await ui.init();
  await flush();
  assert.deepEqual(visits, []);
  return { context, visits, loads, guide: env.backdrop() };
}

test("a first-run guide resumes the report link and keeps live navigation working", async () => {
  const { context, visits, loads, guide } = await firstRunReport();
  toPrivacy(guide);
  guide.find("onboarding-finish").listeners.click();
  await flush();
  assert.deepEqual(loads, [true]);
  assert.deepEqual(visits, [["reports", "year", "2024-01-01"]]);
  context.ZoTracerDashboardView({
    view: "reports",
    reportKind: "month",
    reportAnchor: "2025-08-01",
  });
  assert.deepEqual(visits.at(-1), ["reports", "month", "2025-08-01"]);
});

test("a notification during first-run recovery supersedes the original launch link", async () => {
  const { context, visits, loads, guide } = await firstRunReport();
  context.ZoTracerDashboardView({
    view: "reports",
    reportKind: "month",
    reportAnchor: "2025-08-01",
  });
  assert.deepEqual(visits, []);
  toPrivacy(guide);
  guide.find("onboarding-finish").listeners.click();
  await flush();
  assert.deepEqual(visits, [["reports", "month", "2025-08-01"]]);
  assert.deepEqual(loads, [true]);
});

test("a finished setup does not interrupt the dashboard again", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const first = env.backdrop();
  toPrivacy(first);
  first.find("onboarding-finish").listeners.click();
  await flush();

  await env.ui.init();
  await flush();
  const live = env.documentElement.children.filter((node) => !node.removed);
  assert.equal(live.length, 0, "the second open shows no gate");
  assert.equal(env.app.getAttribute("inert"), undefined);
  assert.deepEqual(env.inits, ["init", "init"]);
});

test("the gate can be reopened from Settings without reloading the window", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const first = env.backdrop();
  toPrivacy(first);
  first.find("onboarding-finish").listeners.click();
  await flush();
  assert.equal(env.ui.onboardingActive, false);
  assert.equal(typeof env.ui.onboardingGate.open, "function");

  await env.ui.onboardingGate.open();
  await flush();
  assert.equal(env.ui.onboardingActive, true);
  const reopened = env.documentElement.children.filter((node) => !node.removed);
  assert.equal(reopened.length, 1, "a fresh dialog covers the dashboard");
  assert.notEqual(reopened[0], first);
  assert.equal(env.app.getAttribute("inert"), "");
  toPrivacy(reopened[0]);
  reopened[0].find("onboarding-finish").listeners.click();
  await flush();
  assert.deepEqual(
    env.inits,
    ["init"],
    "settings must not replay launch links",
  );
  assert.deepEqual(env.loaded, ["load", "load"]);
});

test("unfinished data never reopens a completed guide", async () => {
  const env = frontend({
    prefs: [["extensions.zotero.zotracer.dashboard.onboardingCompleted", true]],
    history: [{ status: "failed" }],
  });
  await env.ui.init();
  assert.equal(env.backdrop(), undefined);
  assert.equal(env.app.getAttribute("inert"), undefined);
  assert.deepEqual(env.loaded, ["load"]);
});

test("a cleared flag brings the gate back for a finished library", async () => {
  const env = frontend({
    prefs: [
      ["extensions.zotero.zotracer.dashboard.onboardingCompleted", false],
    ],
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  await flush();
  assert.ok(env.backdrop(), "reopening the guide from settings works");
  assert.equal(env.app.getAttribute("inert"), "");
});

test("chartero progress uses processed candidates rather than imported days", async () => {
  const env = frontend({
    history: [COMPLETE],
    chartero: [
      { status: "running", total: 30, processed: 5, imported: 42, skipped: 1 },
    ],
  });
  await env.ui.init();
  await flush();
  const backdrop = env.backdrop();
  const bar = backdrop.find("onboarding-chartero-progress");
  assert.equal(bar.max, 30);
  assert.equal(bar.value, 5);
  assert.match(backdrop.find("onboarding-chartero-status").textContent, /5/);
  assert.match(backdrop.find("onboarding-chartero-status").textContent, /42/);
});

test("step 3 telemetry preview reflects choices made in step 2", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  await flush();
  const backdrop = env.backdrop();
  next(backdrop);
  const dark = backdrop
    .all()
    .find((node) => node.dataset && node.dataset.themeChoice === "dark");
  dark.listeners.click();
  backdrop.find("onboarding-next").listeners.click();
  await flush();
  assert.equal(env.previewCalls.length, 0);
  showPreview(backdrop);
  await flush();
  assert.match(
    backdrop.find("onboarding-telemetry-preview").textContent,
    /"theme": "dark"/,
  );
});

test("waits for Zotero readiness before opening the gate", async () => {
  let release;
  const ready = new Promise((resolve) => {
    release = resolve;
  });
  const env = frontend({
    initializationPromise: ready,
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
  });
  const pending = env.ui.init();
  await flush();
  assert.equal(env.documentElement.children.length, 0);
  assert.deepEqual(env.started, []);
  release();
  await pending;
  await flush();
  assert.ok(env.backdrop());
  assert.deepEqual(env.started, ["history", "chartero"]);
});

test("reopening the gate resets wizard state", async () => {
  const env = frontend({
    history: [
      COMPLETE,
      { status: "running", total: 10, imported: 1, skipped: 0 },
    ],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  await flush();
  const first = env.backdrop();
  toPrivacy(first);
  first.find("onboarding-finish").listeners.click();
  await flush();

  await env.gate.open();
  await flush();
  const second = env.backdrop();
  assert.equal(second.find("onboarding-panel-1").hidden, false);
  assert.equal(second.find("onboarding-next").disabled, false);
});

test("review can close without writes, re-importing or a new first-run flag", async () => {
  const key = "extensions.zotero.zotracer.dashboard.onboardingCompleted";
  const env = frontend({
    prefs: [[key, true]],
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  const writes = [];
  env.zotero.Prefs.set = (k) => writes.push(k);
  await env.gate.open();
  const overlay = env.backdrop();
  overlay.find("onboarding-close").listeners.click();
  assert.equal(overlay.removed, true);
  assert.equal(env.ui.onboardingActive, false);
  assert.equal(env.app.getAttribute("inert"), undefined);
  assert.deepEqual(writes, []);
  assert.deepEqual(env.started, []);
  assert.equal(env.prefs.get(key), true);
  await env.ui.init();
  assert.equal(env.backdrop(), overlay);
});

test("preview uses the user's selected metrics and updates with the status bar", async () => {
  const env = frontend({
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
    prefs: [["extensions.zotero.zotracer.statusWidget.secondary", "total"]],
  });
  env.manager.getActivitySummary = async () => ({
    today: 6,
    total: 342,
    streak: 9,
  });
  await env.ui.init();
  const overlay = env.backdrop();
  next(overlay);
  await flush();
  const preview = overlay.find("onboarding-status-preview");
  assert.deepEqual(
    preview
      .all()
      .filter((el) => el.tag === "strong")
      .map((el) => el.textContent),
    ["6", "342"],
  );
  const sample = overlay.all().find((el) => el.children.includes(preview));
  const toggle = overlay.find("onboarding-status-bar");
  toggle.checked = false;
  toggle.listeners.change();
  assert.equal(sample.hidden, true);
  toggle.checked = true;
  toggle.listeners.change();
  assert.equal(sample.hidden, false);
});

test("failed setting writes restore the controls and give inline feedback", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  await env.ui.init();
  const overlay = env.backdrop();
  next(overlay);
  env.zotero.Prefs.set = () => {};
  const failure = overlay.find("onboarding-error");
  const status = overlay.find("onboarding-status-bar");
  status.checked = false;
  status.listeners.change();
  assert.equal(status.checked, true);
  assert.equal(failure.hidden, false);
  env.zotero.Prefs.set = () => {
    throw Error("write failure");
  };
  const language = overlay.find("onboarding-language");
  language.value = "fr-FR";
  language.listeners.change();
  assert.equal(language.value, "auto");
  assert.equal(failure.hidden, false);
  const auto = overlay.find("onboarding-auto-update");
  auto.checked = true;
  auto.listeners.change();
  assert.equal(auto.checked, false);
  env.ui.setTheme = () => false;
  const dark = overlay.all().find((el) => el.dataset.themeChoice === "dark");
  dark.listeners.click();
  assert.equal(dark.getAttribute("aria-pressed"), "false");
  assert.equal(failure.hidden, false);
});

test("failed opt-out or completion cannot silently dismiss the last step", async () => {
  const env = frontend({
    history: [COMPLETE],
    chartero: [IDLE_CHARTERO],
    telemetryEnabled: true,
  });
  await env.ui.init();
  const overlay = env.backdrop();
  toPrivacy(overlay);
  const toggle = overlay.find("onboarding-telemetry"),
    finish = overlay.find("onboarding-finish");
  const setter = env.ui.telemetry.setEnabled;
  for (const failedWrite of [
    () => false,
    () => {
      throw new Error("failed");
    },
  ]) {
    env.ui.telemetry.setEnabled = failedWrite;
    toggle.checked = false;
    finish.listeners.click();
    await flush();
    assert.equal(overlay.removed, false);
    assert.equal(toggle.checked, true);
    assert.equal(overlay.find("onboarding-error").hidden, false);
    assert.deepEqual(env.loaded, []);
  }
  env.ui.telemetry.setEnabled = setter;
  toggle.checked = false;
  const set = env.zotero.Prefs.set;
  env.zotero.Prefs.set = () => {};
  finish.listeners.click();
  assert.equal(overlay.removed, false);
  assert.equal(overlay.find("onboarding-error").hidden, false);
  assert.equal(env.ui.telemetry.isEnabled(), false);
  env.zotero.Prefs.set = set;
  finish.listeners.click();
  await flush();
  assert.equal(overlay.removed, true);
  assert.deepEqual(env.telemetryCalls, [false]);
  assert.deepEqual(env.loaded, ["load"]);
});

test("a stale failed row cannot stop monitoring a retry in progress", async () => {
  const failure = { status: "failed", error: "busy" };
  const env = frontend({
    history: [failure, failure, COMPLETE],
    chartero: [IDLE_CHARTERO],
  });
  await env.ui.init();
  const overlay = env.backdrop();
  let resolve;
  env.manager.startHistoryBackfill = () =>
    new Promise((done) => {
      resolve = done;
    });
  await overlay.find("onboarding-retry").listeners.click();
  assert.equal(overlay.find("onboarding-retry").hidden, true);
  next(overlay);
  assert.equal(
    overlay.find("onboarding-step-1").getAttribute("data-state"),
    "pending",
  );
  resolve(COMPLETE);
  await env.win.runTimers();
  assert.equal(
    overlay.find("onboarding-step-1").getAttribute("data-state"),
    "done",
  );
  assert.equal(overlay.find("onboarding-panel-2").hidden, false);
});

test("switching language updates the current step and the destination without reloading the wizard", async () => {
  const env = frontend({ history: [COMPLETE], chartero: [IDLE_CHARTERO] });
  const original = globalThis.Zotero;
  globalThis.Zotero = env.zotero;
  try {
    await env.ui.init();
    const overlay = env.backdrop();
    next(overlay);
    const language = overlay.find("onboarding-language");
    language.value = "zh-CN";
    language.listeners.change();
    assert.equal(overlay.find("onboarding-title").textContent, "个性化设置");
    assert.equal(overlay.find("onboarding-panel-2").hidden, false);
    next(overlay);
    assert.equal(
      overlay.find("onboarding-title").textContent,
      "隐私与开始使用",
    );
    assert.deepEqual(env.previewCalls, []);
    showPreview(overlay);
    await flush();
    assert.equal(
      overlay.find("onboarding-endpoint").textContent,
      "https://example.invalid/anonymous",
    );
    assert.equal(env.previewCalls.length, 1);
    assert.equal(env.isReloaded(), false);
    assert.deepEqual(env.started, ["history", "chartero"]);
  } finally {
    globalThis.Zotero = original;
  }
});
