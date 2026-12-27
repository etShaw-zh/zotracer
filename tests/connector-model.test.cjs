const { test } = require("node:test");
const assert = require("node:assert/strict");
const { connectorRows } = require("../src/dashboard/connector-model.mjs");

function clientRow(device, time, { since = 10, enabled = true } = {}) {
  return connectorRows({
    clients: ["codex"],
    devices: new Map([["codex", { detected: true, managed: true, ...device }]]),
    last: new Map([["codex", time]]),
    since,
    enabled,
  })[0];
}

test("problems lead, current receipts sort newest first and undetected clients come last", () => {
  const devices = new Map([
    ["cursor", { detected: true, issue: "manual" }],
    ["grok-build", { detected: true }],
    ["gemini-cli", { detected: false }],
    ["codex", { detected: true, managed: true }],
    ["antigravity", { detected: true, managed: true }],
    ["claude-code", { detected: true, issue: "node" }],
    ["deepseek-harness", { detected: true, managed: true, since: 70 }],
  ]);
  const clients = Object.freeze([...devices.keys(), "proxy"]);
  const last = new Map([
    ["codex", 30],
    ["antigravity", 40],
    ["local-api", 50],
    ["deepseek-harness", 60],
  ]);
  const rows = connectorRows({
    clients,
    devices,
    last,
    since: 20,
    enabled: true,
  });
  assert.deepEqual(
    rows.map(({ client, status }) => [client, status]),
    [
      ["claude-code", "node"],
      ["antigravity", "received"],
      ["codex", "received"],
      ["deepseek-harness", "waiting"],
      ["cursor", "manual"],
      ["grok-build", "unpaired"],
      ["proxy", "waiting"],
      ["gemini-cli", "missing"],
    ],
  );
  assert.deepEqual(
    rows.filter((row) => row.missing).map((row) => row.client),
    ["gemini-cli"],
  );
  assert.equal(rows[2].device, devices.get("codex"));
  assert.equal(rows[3].time, 60);
  assert.equal(rows[3].previous, true);
});

test("manual and proxy reports require a receipt since enabling and preserve ties", () => {
  const clients = ["cursor", "proxy", "codex"];
  const devices = new Map([
    ["cursor", { detected: true, issue: "manual" }],
    ["codex", { detected: true, managed: true }],
  ]);
  const last = new Map(clients.map((client) => [client, 25]));
  const options = { clients, devices, last, enabled: true, since: 25 };
  const rows = connectorRows(options);
  assert.deepEqual(
    rows.map((row) => row.client),
    clients,
  );
  assert.ok(rows.every((row) => row.status === "received" && !row.previous));
  const previous = connectorRows({ ...options, since: 26 });
  assert.deepEqual(
    previous.map((row) => row.status),
    ["waiting", "manual", "waiting"],
  );
  assert.ok(previous.every((row) => row.previous && !row.missing));
  assert.deepEqual(
    previous.map((row) => row.client),
    ["codex", "cursor", "proxy"],
  );
});

test("only a newer managed delivery failure can override a receipt", () => {
  for (const error of [
    "auth",
    "port",
    "token",
    "timeout",
    "network",
    "rejected",
    "unavailable",
  ]) {
    const device = { since: 20, delivery: { at: 30, error } };
    const failed = clientRow(device, 25);
    assert.equal(failed.failed, true);
    assert.equal(failed.repair, ["auth", "port", "token"].includes(error));
    assert.equal(failed.status, "delivery-error");
    assert.equal(clientRow(device, 30).status, "received");
    assert.equal(clientRow(device, 25, { enabled: false }).status, "off");
    assert.equal(clientRow(device, 25, { since: 31 }).status, "waiting");
    assert.equal(clientRow({ ...device, since: 31 }, 25).failed, false);
    assert.equal(
      clientRow({ ...device, managed: false }, 25).status,
      "unpaired",
    );
  }
});

test("configuration errors remain actionable alongside delivery failures", () => {
  const delivery = { at: 15, error: "token" };
  for (const issue of ["conflict", "repair", "node"]) {
    const row = clientRow({ issue, delivery, detected: false });
    assert.equal(row.status, issue);
    assert.equal(row.missing, false);
    assert.equal(row.failed, true);
    assert.equal(row.repair, issue === "repair");
    assert.equal(row.previous, false);
  }
  const manual = clientRow({
    detected: false,
    managed: false,
    issue: "manual",
  });
  assert.equal(manual.missing, false);
  assert.equal(manual.status, "manual");
});
