const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
test("Literature Radar is the only Discovery destination", () => {
  const s = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const at = (x) => s.indexOf(x);
  assert.ok(at('data-view="rankings"') < at("nav-caption-discovery"));
  assert.ok(at("nav-caption-discovery") < at('data-view="insights"'));
  assert.ok(at('data-view="insights"') < at("nav-caption-tools"));
  assert.match(s, /id="view-insights"/);
  assert.doesNotMatch(s, /rediscover|wander/i);
  assert.equal(at('data-view="subscriptions"'), -1);
  assert.equal(at('id="view-subscriptions"'), -1);
  assert.equal(at("nav-caption-subscriptions"), -1);
  assert.equal(at("dashboard-subscriptions.js"), -1);
});

test("retired links leave the dashboard in place and Radar links still select an issue", async () => {
  const { controllerScript } = require("./helpers/dashboard-controller.cjs");
  const context = {
    URLSearchParams: require("node:url").URLSearchParams,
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
  for (const view of ["wander", "rediscover"]) {
    context.ZoTracerDashboardView({ view });
    assert.equal(ui.view, "insights");
    assert.equal(ui.isDiscoveryView(view), false);
  }
});
