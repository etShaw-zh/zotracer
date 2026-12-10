const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const loadBuilder = () => import("../scripts/build-dashboard.mjs");

test("the dashboard window loads one bundle instead of the sources", async () => {
  const { DASHBOARD_SCRIPTS, DASHBOARD_MODULES } = await loadBuilder();
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.match(xhtml, /content\/dashboard\.bundle\.js/);
  const files = fs
    .readdirSync("addon/content")
    .filter(
      (name) => /^dashboard-.*\.js$/.test(name) || name === "activityLog.js",
    );
  assert.deepEqual(files.sort(), [...DASHBOARD_SCRIPTS].sort());
  for (const name of DASHBOARD_SCRIPTS)
    assert.doesNotMatch(
      xhtml,
      new RegExp(name.replace(/\./g, "\\.")),
      `${name} must not be loaded separately`,
    );
});

test("the bundle keeps load order and runs in a window context", async () => {
  const { DASHBOARD_SCRIPTS, DASHBOARD_MODULES, buildDashboardBundle } =
    await loadBuilder();
  const outfile = path.join(os.tmpdir(), `zt-dashboard-${process.pid}.js`);
  const { source, code } = await buildDashboardBundle({ outfile });
  try {
    assert.ok(source.includes("ZoTracerActivityLog"));
    assert.ok(
      DASHBOARD_SCRIPTS.indexOf("dashboard-l10n.js") <
        DASHBOARD_SCRIPTS.indexOf("activityLog.js"),
    );
    assert.equal(DASHBOARD_SCRIPTS.at(-1), "dashboard-interactions.js");
    assert.equal(DASHBOARD_MODULES.at(-1), "src/dashboard/onboarding.mjs");
    assert.deepEqual(DASHBOARD_MODULES, [
      "src/dashboard/report-model.mjs",
      "src/dashboard/sidebar.mjs",
      "src/dashboard/discovery-model.mjs",
      "src/dashboard/insights.mjs",
      "src/dashboard/ai-client.mjs",
      "src/dashboard/ai-config.mjs",
      "src/dashboard/discovery.mjs",
      "src/dashboard/telemetry.mjs",
      "src/dashboard/settings.mjs",
      "src/dashboard/feedback.mjs",
      "src/dashboard/share.mjs",
      "src/dashboard/reports.mjs",
      "src/dashboard/onboarding.mjs",
    ]);

    const element = new Proxy(function () {}, {
      get(target, prop) {
        if (prop === "classList") return { add() {}, remove() {}, toggle() {} };
        if (prop === "style" || prop === "dataset") return {};
        if (prop === "children") return [];
        if (prop === "value" || prop === "textContent") return "";
        if (prop === "hidden" || prop === "disabled") return false;
        if (prop === "parentNode") return null;
        return element;
      },
      apply() {
        return element;
      },
      set() {
        return true;
      },
    });
    const document = {
      getElementById: () => element,
      createElement: () => element,
      createElementNS: () => element,
      querySelector: () => element,
      querySelectorAll: () => [],
      documentElement: element,
      body: element,
      title: "",
      activeElement: element,
    };
    const window = {
      document,
      addEventListener() {},
      setTimeout,
      clearTimeout,
      location: { reload() {} },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
    };
    const Zotero = {
      Prefs: {
        get: () => undefined,
        set: () => {},
        registerObserver: () => Symbol("observer"),
        unregisterObserver: () => {},
      },
      locale: "en-US",
      version: "7.0",
      initializationPromise: Promise.resolve(),
      unlockPromise: Promise.resolve(),
      uiReadyPromise: Promise.resolve(),
    };
    const context = {
      console,
      document,
      window,
      Zotero,
      globalThis: null,
      setTimeout,
      clearTimeout,
      Intl,
      Date,
      JSON,
      Math,
    };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(code).runInContext(context);
    assert.equal(typeof context.ZoTracerL10n, "object");
    assert.equal(typeof context.ZoTracerDashboard, "object");
    assert.equal(typeof context.ZoTracerAIClient, "object");
    assert.equal(typeof context.ZoTracerAIClient.modelsURL, "function");
    assert.equal(typeof context.ZoTracerReportModel, "object");
    assert.equal(
      typeof context.ZoTracerReportModel.buildPeriodicReport,
      "function",
    );
    assert.equal(typeof context.ZoTracerDiscoveryModel, "object");
    assert.equal(typeof context.ZoTracerActivityLog, "object");
    assert.equal(typeof context.ZoTracerActivityLog.openFeedback, "function");
    assert.equal(
      typeof context.ZoTracerDiscoveryModel.buildEvidence,
      "function",
    );
  } finally {
    fs.rmSync(outfile, { force: true });
  }
});
