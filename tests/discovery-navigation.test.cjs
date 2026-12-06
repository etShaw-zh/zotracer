const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
test("navigation keeps discovery pages and removes the duplicate subscription browser", () => {
  const s = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const at = (x) => s.indexOf(x);
  assert.ok(at('data-view="rankings"') < at("nav-caption-discovery"));
  assert.ok(at("nav-caption-discovery") < at('data-view="rediscover"'));
  assert.ok(at('data-view="wander"') < at("nav-caption-account"));
  assert.equal(at('data-view="subscriptions"'), -1);
  assert.equal(at('id="view-subscriptions"'), -1);
  assert.equal(at("nav-caption-subscriptions"), -1);
  assert.equal(at("dashboard-subscriptions.js"), -1);
});
