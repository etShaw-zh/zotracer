const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
async function tools() {
  assert.ok(fs.existsSync("src/dashboard/tool-list.mjs"), "Missing tool list");
  return import("../src/dashboard/tool-list.mjs");
}
const clients = [
  { client: "codex", detected: true, issues: [] },
  { client: "claude-code", detected: true, issues: ["permission"] },
];
const local = [
  {
    id: "one",
    name: "Index",
    description: "Search papers",
    classification: "academic",
    instances: [
      { client: "codex", name: "papers", scope: "user" },
      {
        client: "claude-code",
        name: "books",
        scope: "project",
        disabled: true,
      },
    ],
  },
  {
    id: "two",
    name: "Index",
    classification: "other",
    instances: [{ client: "codex", name: "music", scope: "user" }],
  },
  {
    id: "three",
    name: "Notes",
    classification: "excluded",
    instances: [{ client: "claude-code", name: "notes", scope: "extra" }],
  },
  {
    id: "four",
    name: "Testing",
    classification: "included",
    instances: [{ client: "claude-code", name: "test", scope: "plugin" }],
  },
];
const catalog = [
  {
    id: "catalog:new",
    name: "Scholar search",
    tasks: [{ id: "Research", label: "Research" }],
    reason: "Curated index",
    clients: ["codex"],
    instances: [],
  },
];
const data = {
  local,
  catalog,
  clients,
  canRefresh: true,
  scannedAt: 1700000000000,
};
test("filters intersect without pruning the other instances of a matched row", async () => {
  const { filterTools } = await tools();
  const find = (options) => filterTools(data, { kind: "skills", ...options });
  assert.deepEqual(find({}).rows, [local[0], local[3]]);
  assert.deepEqual(find({ agent: "codex", search: " BOOKS " }).rows, [
    local[0],
  ]);
  assert.equal(find({ agent: "codex", search: "testing" }).rows.length, 0);
  assert.equal(find({ search: "paper" }).total, 2);
  assert.deepEqual(find({ manage: true, category: "excluded" }).rows, [
    local[2],
  ]);
  assert.equal(find({ manage: true }).total, 4);
  assert.deepEqual(
    find({
      discover: true,
      agent: "codex",
      search: "index",
      category: "Research",
    }).rows,
    catalog,
  );
  assert.equal(find({ discover: true, agent: "claude-code" }).rows.length, 0);
});
test("agent statuses report local evidence and read errors independently from tracking", async () => {
  const { agentStatus } = await tools();
  assert.equal(agentStatus("skills", local[0], clients[0]), "found");
  assert.equal(agentStatus("connectors", local[0], clients[0]), "configured");
  assert.equal(agentStatus("connectors", local[0], clients[1]), "disabled");
  assert.equal(agentStatus("skills", catalog[0], clients[1]), "permission");
  assert.equal(
    agentStatus("connectors", catalog[0], { ...clients[0], skipped: true }),
    "skipped",
  );
  assert.equal(
    agentStatus("skills", { ...local[0], shared: true }, clients[0]),
    "shared",
  );
  assert.equal(
    agentStatus(
      "connectors",
      { instances: [{ client: "codex", runtimeMissing: true }] },
      clients[0],
    ),
    "runtime",
  );
});
