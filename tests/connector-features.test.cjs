const { test } = require("node:test");
const assert = require("node:assert/strict");
const { URLSearchParams } = require("node:url");
const { loadTS } = require("./helpers/sqlite.cjs");
const { SERVICE_TOOLS } = require("../scripts/mcp-activity.cjs");
const { features } = require("../src/dashboard/connector-features.mjs");
const { default: l10n } = require("../src/dashboard/l10n.mjs");

const entries = (id) => Object.values(features[id]).flat();
const tracked = (id) =>
  entries(id)
    .filter((tool) => tool.tracked)
    .map((tool) => tool.id)
    .sort();

test("all connector catalogs have unique, labeled tools, including non-recorded tools", () => {
  const totals = {
    zotracer: 19,
    beaver: 13,
    "54yyyu": 57,
    cookjohn: 32,
    kujenga: 3,
    zotseek: 3,
  };
  assert.deepEqual(
    Object.keys(features).sort(),
    [...Object.keys(totals), "local"].sort(),
  );
  for (const [id, groups] of Object.entries(features)) {
    const tools = entries(id);
    if (id !== "local") assert.equal(tools.length, totals[id], id);
    assert.equal(new Set(tools.map((t) => t.id)).size, tools.length);
    for (const key of [...Object.keys(groups), ...tools.map((t) => t.label)]) {
      assert.ok(l10n.fallback["mcp-feature-" + key], id + " " + key);
    }
  }
});

test("third-party tracking badges exactly match the standalone hook for each provider", () => {
  const { matchingServices } = loadTS("src/modules/mcpReceiver.ts");
  for (const [id, tools] of Object.entries(SERVICE_TOOLS)) {
    assert.deepEqual(tracked(id), Object.keys(tools).sort(), id);
    for (const [tool, action] of Object.entries(tools))
      assert.ok(
        matchingServices(id, action, tool).includes(id),
        id + " " + tool,
      );
  }
  assert.ok(!tracked("beaver").includes("list_tags"));
  assert.ok(!tracked("54yyyu").includes("search"));
  assert.ok(tracked("zotseek").includes("search"));
});

test("local API badges agree with the observer for successful requests, including writes", async () => {
  // Exercise the first method and route shown for each group of aliases.
  const routes = {};
  class Endpoint {
    init(request) {
      return [
        200,
        {},
        { successful: { 0: { key: request.pathParams.itemKey } } },
      ];
    }
  }
  const examples = entries("local").map(({ id, tracked }) => {
    const [, method, route] = /^([A-Z]+)(?:, [A-Z]+)* ([^, ]+)/.exec(id);
    const path = route.startsWith("/") ? route : "/api/users/:userID/" + route;
    routes[path] = Endpoint;
    return { method, path, tracked };
  });
  const { observeLocalApi } = loadTS("src/modules/localApiActivity.ts", {
    Zotero: { Prefs: { get: () => true }, Server: { Endpoints: routes } },
  });
  const calls = [];
  const stop = observeLocalApi((event) => calls.push(event));
  for (const { method, path, tracked } of examples) {
    calls.length = 0;
    await new routes[path]().init({
      method,
      pathParams: { itemKey: "EXAMPLE1" },
      searchParams: new URLSearchParams(),
      headers: { "X-ZoTracer-Agent": "codex" },
      libraryID: 1,
    });
    assert.equal(calls.length, Number(tracked), method + " " + path);
  }
  stop();
});

test("native catalog includes all context reads without marking them trackable", () => {
  const { libraryTools } = loadTS("src/modules/researchLibrary.ts");
  const { contextTools } = loadTS("src/modules/researchContext.ts");
  const tools = [...libraryTools, ...contextTools];
  assert.deepEqual(
    entries("zotracer")
      .map((t) => t.id)
      .sort(),
    tools.map((t) => t.name).sort(),
  );
  assert.deepEqual(
    tracked("zotracer"),
    tools
      .filter((t) => t.permission !== "context")
      .map((t) => t.name)
      .sort(),
  );
});
