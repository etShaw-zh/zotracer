const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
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
    "mcp-refresh",
    "settings-toolbar",
    "profile-toolbar",
    "discovery-toolbar",
  ])
    before(id, "workspace-scroll");
  before("view-rankings", "ranking-summary");
  before("ranking-summary", "ranking-rows");
  before("view-milestones", "milestone-summary");
  before("milestone-summary", "milestone-grid");
  assert.match(markup, /id="dashboard-version"\s+hidden="hidden"/);
});

test("Discovery presents a standalone research profile immediately before Literature Radar", () => {
  const s = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const at = (x) => s.indexOf(x);
  assert.ok(at('data-view="rankings"') < at("nav-caption-discovery"));
  assert.ok(at("nav-caption-discovery") < at('data-view="profile"'));
  assert.ok(at('data-view="profile"') < at('data-view="insights"'));
  assert.match(
    s,
    /id="view-profile"[^>]+data-l10n-aria-label="view-profile-title"/,
  );
  assert.match(s, /id="profile-open-radar"[^>]*data-go="insights"/);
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
  context.ZoTracerDashboardView({ view: "profile" });
  assert.equal(ui.view, "profile");
  assert.equal(ui.isDiscoveryView(), true);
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
