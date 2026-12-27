const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const loadBuilder = () => import("../scripts/build-dashboard.mjs");

test("the dashboard window loads one bundle instead of the sources", async () => {
  const { DASHBOARD_MODULES } = await loadBuilder();
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.match(xhtml, /content\/dashboard\.bundle\.js\?v=__buildVersion__/);
  // Gecko can keep the previous chrome stylesheet across same-version reloads.
  assert.match(
    xhtml,
    /content\/dashboard\.css\?v=__buildVersion__-__buildTime__/,
  );
  const files = fs
    .readdirSync("addon/content")
    .filter(
      (name) => /^dashboard-.*\.js$/.test(name) || name === "activityLog.js",
    );
  assert.deepEqual(files, [], "no dashboard script ships separately");
  assert.doesNotMatch(
    xhtml,
    /content\/dashboard-[a-z-]+\.js/,
    "no dashboard source script is loaded separately",
  );
});

test("the bundle keeps load order and runs in a window context", async () => {
  const { DASHBOARD_MODULES, buildDashboardBundle } = await loadBuilder();
  const outfile = path.join(os.tmpdir(), `zt-dashboard-${process.pid}.js`);
  const { code } = await buildDashboardBundle({ outfile });
  try {
    const ui = fs.readFileSync("src/modules/ui.ts", "utf8");
    assert.match(
      ui,
      /readingHistory\.css\?v=\$\{encodeURIComponent\(version\)\}/,
    );
    assert.match(
      ui,
      /statusWidget\.css\?v=\$\{encodeURIComponent\(version\)\}/,
    );
    assert.match(ui, /v=\$\{encodeURIComponent\(version\)\}/);
    assert.match(ui, /activityLog\.xhtml\$\{query/);
    assert.ok(code.includes("ZoTracerActivityLog"));
    assert.equal(DASHBOARD_MODULES.at(-1), "src/dashboard/onboarding.mjs");
    assert.deepEqual(DASHBOARD_MODULES, [
      "src/dashboard/l10n.mjs",
      "src/dashboard/model.mjs",
      "src/dashboard/report-model.mjs",
      "src/dashboard/activity-log.mjs",
      "src/dashboard/interactions.mjs",
      "src/dashboard/sidebar.mjs",
      "src/dashboard/insights.mjs",
      "src/dashboard/ai-client.mjs",
      "src/dashboard/ai-config.mjs",
      "src/dashboard/radar.mjs",
      "src/dashboard/telemetry.mjs",
      "src/dashboard/settings.mjs",
      "src/dashboard/feedback.mjs",
      "src/dashboard/share.mjs",
      "src/dashboard/reports.mjs",
      "src/dashboard/page-help.mjs",
      "src/dashboard/page-tour.mjs",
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
    const windowEvents = [];
    const window = {
      document,
      addEventListener(name) {
        windowEvents.push(name);
      },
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
    assert.ok(windowEvents.includes("load"), "controller start() ran");
  } finally {
    fs.rmSync(outfile, { force: true });
  }
});
