const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { loadTS } = require("./helpers/sqlite.cjs");

function project(snapshot) {
  const path = "src/modules/agents/catalog.ts";
  assert.ok(existsSync(path), "Missing S4 snapshot projection");
  const { projectCatalog } = loadTS(path);
  return projectCatalog(snapshot);
}

const recommendation = {
  id: "paper",
  source: "https://github.com/lab/index",
  resourcePath: ".",
  status: "active",
  name: "Paper",
  description: "Read papers",
  maintainer: "Lab",
  version: "2.1",
  agents: Object.freeze(["codex", "claude-code"]),
  tasks: Object.freeze([
    Object.freeze({ id: "read", label: "阅读" }),
    Object.freeze({ id: "cite", label: "引文" }),
  ]),
  recommendation: "Reviewed workflow",
  verifiedAt: "2026-12-21T13:00:00Z",
  verification: "Two clients",
  permissions: ["Files", "Network"],
  dependencies: ["Node", "Zotero"],
};

test("a valid empty catalog differs from an unavailable snapshot", () => {
  const empty = project({
    origin: "bundled",
    revision: "1",
    checkedAt: null,
    entries: [],
  });
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.offline, false);
  assert.equal(empty.unavailable, false);
  const missing = project({ origin: "none", issue: "offline" });
  assert.equal(missing.entries.length, 0);
  assert.equal(missing.offline, false);
  assert.equal(missing.unavailable, true);
});

test("cached recommendations retain localized tasks and evidence after a failed refresh", () => {
  const snapshot = Object.freeze({
    origin: "cache",
    issue: "invalid",
    revision: "2",
    checkedAt: "2026-12-22T13:00:00Z",
    entries: Object.freeze([
      Object.freeze({ ...recommendation, command: "PRIVATE" }),
      Object.freeze({
        ...recommendation,
        id: "restricted",
        status: "degraded",
        statusReason: "API limit",
        affected: ["Imports", "Search"],
        source: "npm:@lab/index",
      }),
    ]),
  });
  const result = project(snapshot);
  assert.equal(result.unavailable, false);
  assert.equal(result.offline, true);
  const [item, limited] = result.entries;
  assert.equal(item.resourcePath, ".");
  assert.equal(item.source, recommendation.source);
  assert.equal(item.target, undefined);
  assert.equal(item.reason, recommendation.recommendation);
  assert.equal(item.verified, "2026-12-21T13:00:00Z · Two clients");
  assert.equal(item.permissions, "Files · Network");
  assert.equal(item.dependencies, "Node · Zotero");
  assert.deepEqual(Array.from(item.clients), recommendation.agents);
  assert.deepEqual(
    Array.from(item.tasks, (task) => ({ ...task })),
    recommendation.tasks,
  );
  assert.equal(limited.status, "degraded");
  assert.equal(limited.statusReason, "API limit");
  assert.equal(limited.affected, "Imports · Search");
  assert.equal(limited.target, "npm:@lab/index");
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  item.clients.pop();
  item.tasks[0].label = "Edited";
  assert.equal(recommendation.tasks[0].label, "阅读");
  assert.equal(recommendation.agents.length, 2);
});

test("deprecated and withdrawn entries require only identity and a warning", () => {
  const entries = ["deprecated", "withdrawn"].map((status) =>
    Object.freeze({
      id: status,
      source: "pypi:paper",
      status,
      statusReason: "Retired",
      get name() {
        throw new Error("No recommendation");
      },
      get agents() {
        throw new Error("No recommendation");
      },
    }),
  );
  const current = project({
    origin: "remote",
    revision: "3",
    checkedAt: "2026-12-22T14:00:00Z",
    entries,
  });
  assert.equal(current.offline, false);
  assert.equal(current.entries.length, 2);
  for (const row of current.entries) {
    assert.equal(row.name, row.id);
    assert.equal(row.status, row.id);
    assert.equal(row.source, "pypi:paper");
    assert.equal(row.target, row.source);
    assert.equal(row.statusReason, "Retired");
    assert.equal(row.reason, undefined);
    assert.equal(row.tasks, undefined);
  }
});

test("only a dedicated connector target represents a static endpoint", () => {
  const target = "https://api.example.com/mcp";
  const result = project({
    origin: "bundled",
    revision: "1",
    checkedAt: null,
    entries: [{ ...recommendation, target }],
  });
  assert.equal(result.entries[0].source, recommendation.source);
  assert.equal(result.entries[0].target, target);
});
