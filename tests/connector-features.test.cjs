const { test } = require("node:test");
const assert = require("node:assert/strict");
const { URLSearchParams } = require("node:url");
const { loadTS } = require("./helpers/sqlite.cjs");
const { SERVICE_TOOLS } = require("../scripts/mcp-activity.cjs");
const {
  features,
  featureLabelKey,
} = require("../src/dashboard/connector-features.mjs");
const { default: l10n } = require("../src/dashboard/l10n.mjs");

const entries = (id) => Object.values(features[id]).flat();
const toolsIn = (id, tier) =>
  entries(id)
    .filter((tool) => tool.tier === tier)
    .map((tool) => tool.id)
    .sort();

test("connector catalogs distinguish research, auxiliary and unrecorded tools", () => {
  const totals = {
    zotracer: [12, 7, 0],
    beaver: [10, 3, 0],
    "54yyyu": [40, 12, 5],
    cookjohn: [20, 11, 1],
    kujenga: [3, 0, 0],
    zotseek: [2, 0, 1],
    local: [15, 0, 14],
  };
  assert.deepEqual(Object.keys(features).sort(), Object.keys(totals).sort());
  for (const [id, groups] of Object.entries(features)) {
    const tools = entries(id);
    const tiers = ["research", "auxiliary", "none"];
    assert.deepEqual(
      tiers.map((tier) => toolsIn(id, tier).length),
      totals[id],
      id,
    );
    assert.equal(new Set(tools.map((t) => t.id)).size, tools.length);
    for (const tool of tools) {
      assert.ok(tiers.includes(tool.tier), id + " " + tool.id);
      assert.equal(
        featureLabelKey(id, tool.id),
        tool.tier === "none" ? undefined : "mcp-feature-" + tool.label,
      );
    }
    for (const key of [
      ...Object.keys(groups),
      ...tools.map((t) => t.label),
      ...tiers,
      ...tiers.map((tier) => tier + "-hint"),
    ]) {
      for (const [locale, table] of Object.entries(l10n.tables))
        assert.ok(table["mcp-feature-" + key], locale + " " + id + " " + key);
    }
  }
});

test("activity labels respect provider-specific aliases and never guess ambiguous tools", () => {
  assert.equal(
    featureLabelKey("local-api", "get_item"),
    "mcp-feature-get-item-details",
  );
  assert.equal(
    featureLabelKey("zotracer", "get_research_activity"),
    "mcp-feature-get-research-activity",
  );
  assert.equal(featureLabelKey("beaver", "list_tags"), "mcp-feature-list-tags");
  assert.equal(featureLabelKey("54yyyu", "search"), "mcp-feature-chat-search");
  assert.equal(
    featureLabelKey("zotseek", "search"),
    "mcp-feature-semantic-search",
  );
  assert.equal(featureLabelKey(undefined, "search"), undefined);
  assert.equal(
    featureLabelKey(undefined, "zotero_search_items"),
    "mcp-feature-search-papers",
  );
  assert.equal(featureLabelKey("zotseek", "list_tags"), undefined);
  assert.equal(featureLabelKey("unknown", "get_paper"), undefined);
  assert.equal(featureLabelKey("constructor", "toString"), undefined);
});

test("third-party tiers match the hook allowlist and receiver by service and action", () => {
  const { matchingServices } = loadTS("src/modules/mcpReceiver.ts");
  for (const [id, tools] of Object.entries(SERVICE_TOOLS)) {
    const allowed = entries(id).filter((tool) => tool.tier !== "none");
    assert.deepEqual(
      allowed.map((t) => t.id).sort(),
      Object.keys(tools).sort(),
      id,
    );
    for (const { id: tool, tier } of allowed) {
      const action = tools[tool];
      assert.equal(
        tier,
        action === "auxiliary" ? "auxiliary" : "research",
        id + " " + tool,
      );
      assert.ok(
        matchingServices(id, action, tool).includes(id),
        id + " " + tool,
      );
    }
  }
});

test("local API badges agree with successful observations including management and export", async () => {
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
  const examples = entries("local").map(({ id, route, tier }) => {
    const [, method, endpoint] = /^([A-Z]+)(?:, [A-Z]+)* ([^, ]+)/.exec(route);
    const [name, query] = endpoint.split("?");
    const path = name.startsWith("/") ? name : "/api/users/:userID/" + name;
    routes[path] = Endpoint;
    return { method, path, query, tier, id };
  });
  const { observeLocalApi } = loadTS("src/modules/localApiActivity.ts", {
    Zotero: { Prefs: { get: () => true }, Server: { Endpoints: routes } },
  });
  const calls = [];
  const stop = observeLocalApi((event) => calls.push(event));
  for (const { method, path, query, tier, id } of examples) {
    calls.length = 0;
    await new routes[path]().init({
      method,
      pathParams: { itemKey: "EXAMPLE1" },
      searchParams: new URLSearchParams(query),
      headers: { "X-ZoTracer-Agent": "codex" },
      libraryID: 1,
    });
    assert.equal(calls.length, Number(tier !== "none"), id);
    if (calls.length) {
      assert.equal(calls[0].tool, id);
      assert.equal(calls[0].action === "auxiliary", tier === "auxiliary", id);
      if (tier === "auxiliary") {
        assert.equal(calls[0].itemKey, undefined, id);
        assert.equal(calls[0].itemKeys, undefined, id);
      }
    }
  }
  stop();
});

test("the native catalog separates library operations from auxiliary research reviews", () => {
  const { libraryTools } = loadTS("src/modules/researchLibrary.ts");
  const { contextTools } = loadTS("src/modules/researchContext.ts");
  assert.deepEqual(
    toolsIn("zotracer", "research"),
    Array.from(libraryTools, (t) => t.name).sort(),
  );
  assert.deepEqual(
    toolsIn("zotracer", "auxiliary"),
    Array.from(contextTools, (t) => t.name).sort(),
  );
});
