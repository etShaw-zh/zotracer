const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { URLSearchParams } = require("node:url");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");
test("dashboard pages keep help in the header and metrics next to their content", () => {
  const markup = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const header = markup.match(
    /<html:header class="page-header"[\s\S]+?<\/html:header>/,
  )[0];
  assert.match(
    header,
    /id="page-title"[\s\S]*id="page-subtitle"[\s\S]*id="page-tour-button"[\s\S]*id="page-manual-button"/,
  );
  assert.doesNotMatch(
    header,
    /eyebrow|summary|recap-actions|header-status|settings-header-version/,
  );
  assert.doesNotMatch(
    markup,
    /id="(?:updated-at|header-status|settings-header-version|nav-activity-count)"/,
  );
  const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  const before = (id, next) =>
    assert.ok(
      ids.includes(id) && ids.indexOf(id) < ids.indexOf(next),
      id + " before " + next,
    );
  for (const id of [
    "milestones-toolbar",
    "recap-actions",
    "reports-toolbar",
    "connectors-toolbar",
    "skills-toolbar",
    "settings-toolbar",
    "discovery-toolbar",
  ])
    before(id, "workspace-scroll");
  before("mcp-tracking", "mcp-refresh");
  before("view-rankings", "ranking-summary");
  before("ranking-summary", "ranking-rows");
  before("view-milestones", "milestone-summary");
  before("milestone-summary", "milestone-grid");
  assert.match(markup, /id="dashboard-version"\s+hidden="hidden"/);
});

test("Discovery offers independent Literature and Journal Radar destinations", () => {
  const s = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const at = (x) => s.indexOf(x);
  assert.ok(at('data-view="rankings"') < at("nav-caption-discovery"));
  assert.ok(at("nav-caption-discovery") < at('data-view="insights"'));
  assert.ok(at('data-view="insights"') < at('data-view="journal-radar"'));
  assert.ok(at('data-view="journal-radar"') < at("nav-caption-tools"));
  assert.match(s, /id="view-insights"/);
  assert.match(s, /data-l10n-id="nav-journal-radar"/);
  assert.match(
    s,
    /id="view-journal-radar"[^>]*hidden="hidden"[^>]*data-l10n-aria-label="view-journal-radar-title"[^>]*>\s*<html:div id="journal-radar"/,
  );
  assert.doesNotMatch(s, /rediscover|wander/i);
  assert.equal(at('data-view="subscriptions"'), -1);
  assert.equal(at('id="view-subscriptions"'), -1);
  assert.equal(at("nav-caption-subscriptions"), -1);
  assert.equal(at("dashboard-subscriptions.js"), -1);
});

test("retired links leave the dashboard in place and Radar links still select an issue", async () => {
  const context = {
    URLSearchParams,
    location: { search: "?view=rediscover&rediscoverArticle=OLD" },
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
  assert.equal(ui.view, "overview");
  assert.equal(ui.rediscoverFocus, undefined);
  context.ZoTracerDashboardView({
    view: "insights",
    radarRun: "daily-2026-12-01",
  });
  assert.equal(ui.view, "insights");
  assert.equal(ui.radarFocus, "daily-2026-12-01");
  for (const view of ["wander", "rediscover", "subscriptions"]) {
    context.ZoTracerDashboardView({ view });
    assert.equal(ui.view, "insights");
    assert.equal(ui.isDiscoveryView(view), false);
  }
});

test("Journal Radar owns its render and cleanup during startup, navigation and unload", async () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, { setAttribute() {} });
    return nodes.get(id);
  };
  const listeners = {};
  const context = {
    URLSearchParams,
    Zotero: { ZoTracer: { DatabaseManager: { getInstance: () => ({}) } } },
    window: {
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
    },
    document: {
      querySelector: byId,
      querySelectorAll: () => [],
    },
  };
  require("node:vm").runInNewContext(await controllerScript(), context);
  context.ZoTracerActivityModule.start();
  const ui = context.ZoTracerActivityModule.default;
  const events = [];
  Object.assign(ui, {
    byId,
    bound: true,
    renderScopeControls() {},
    async loadData() {
      this.ready = true;
    },
    renderRadar: () => events.push(ui.radarFocus ?? "latest"),
    suspendRadar: () => events.push("suspend"),
    resetRadar: () => events.push("reset"),
    renderJournalRadar: () => events.push("journals"),
    closeJournalRadar: () => events.push("close"),
  });
  ui.switchView("journal-radar");
  await ui.init();
  assert.equal(ui.isDiscoveryView(), true);
  assert.deepEqual(events, ["journals"]);
  assert.equal(byId("view-journal-radar").hidden, false);
  for (const id of [
    ".toolbar",
    "discovery-toolbar",
    "view-insights",
    "filter-panel",
    "period-navigation",
  ])
    assert.equal(byId(id).hidden, true, id);
  context.ZoTracerDashboardView({
    view: "insights",
    radarRun: "daily-2026-12-01",
  });
  assert.deepEqual(events, ["journals", "close", "daily-2026-12-01"]);
  assert.equal(byId("view-journal-radar").hidden, true);
  assert.equal(byId("discovery-toolbar").hidden, false);
  context.ZoTracerDashboardView({ view: "journal-radar" });
  assert.equal(byId("discovery-toolbar").hidden, true);
  assert.equal(ui.view, "journal-radar");
  listeners.unload();
  assert.deepEqual(events.slice(3), ["suspend", "journals", "close"]);
});
