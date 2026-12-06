const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
test("navigation separates workspace tasks, discovery tasks and subscriptions", () => {
  const s = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const at = (x) => s.indexOf(x);
  assert.ok(at('data-view="rankings"') < at("nav-caption-discovery"));
  assert.ok(at("nav-caption-discovery") < at('data-view="rediscover"'));
  assert.ok(at('data-view="wander"') < at("nav-caption-subscriptions"));
  assert.ok(at("nav-caption-subscriptions") < at('data-view="subscriptions"'));
});
