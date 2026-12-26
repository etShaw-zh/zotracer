const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("all recognized AI sources have packaged logos and unknown sources use the generic MCP icon", async () => {
  const { clientIcon } = await import("../src/dashboard/mcp-connectors.mjs");
  for (const client of [
    "codex",
    "claude-code",
    "cursor",
    "antigravity",
    "gemini-cli",
    "deepseek-harness",
    "grok-build",
    "local-api",
    "proxy",
  ]) {
    const path = "content/icons/clients/" + client + ".svg";
    assert.equal(clientIcon(client), "chrome://zotracer/" + path);
    assert.match(fs.readFileSync("addon/" + path, "utf8"), /<svg\b/);
  }
  assert.equal(clientIcon("../other"), clientIcon("proxy"));
});

function fixture() {
  const elements = new Map();
  const ui = {
    view: "connectors",
    node(tag, className, textContent = "") {
      return {
        tag,
        className,
        textContent,
        children: [],
        events: {},
        attrs: {},
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        append(...nodes) {
          this.children.push(...nodes);
        },
        replaceChildren(...nodes) {
          this.children = nodes;
        },
        addEventListener(k, fn) {
          this.events[k] = fn;
        },
        click() {
          return this.events.click();
        },
      };
    },
    byId(id) {
      if (!elements.has(id)) elements.set(id, this.node("div"));
      return elements.get(id);
    },
    text(id, value) {
      this.byId(id).textContent = value;
    },
    manager: {
      getMcpConnectorStatus: async () => [
        { client: "cursor", lastReceived: 5 },
      ],
    },
  };
  return ui;
}

test("connector refresh announces only the last successful, current update", async (t) => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const reload = ui.byId("mcp-refresh");
  const receiver = { isEnabled: () => true, inspectTracking: async () => [] };
  bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  let time = "10:15";
  t.mock.method(Date.prototype, "toLocaleTimeString", () => time);
  const check = (expected) => {
    assert.equal(reload.title, "Refresh · Updated " + expected);
    assert.equal(reload.attrs["aria-label"], reload.title);
  };
  await reload.click();
  check("10:15");

  time = "10:16";
  receiver.inspectTracking = async () => {
    throw new Error("scan failed");
  };
  await reload.click();
  check("10:15");
  receiver.inspectTracking = async () => [];
  ui.manager.getMcpConnectorStatus = async () => {
    throw new Error("status failed");
  };
  await reload.click();
  check("10:15");

  const pending = Promise.withResolvers();
  ui.manager.getMcpConnectorStatus = () => pending.promise;
  const stale = reload.click();
  ui.manager.getMcpConnectorStatus = async () => [];
  await reload.click();
  check("10:16");
  time = "10:17";
  pending.resolve([]);
  await stale;
  check("10:16");
});

test("one-click setup sorts detected clients first, shows trust and isolates earlier receipts", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  let enabled = false,
    managed = false,
    scans = 0,
    notify;
  const receiver = {
    isEnabled: () => enabled,
    enabledSince: () => 10,
    onReceipt(fn) {
      notify = fn;
    },
    async inspectTracking() {
      scans++;
      return [
        { client: "cursor", detected: true, managed, since: 20 },
        { client: "codex", detected: false },
        { client: "gemini-cli", detected: true, issue: "node" },
      ];
    },
    async connect(id) {
      assert.equal(id, "cursor");
      enabled = managed = true;
    },
    async disconnect(id) {
      assert.equal(id, "cursor");
      managed = false;
    },
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const rows = () => ui.byId("mcp-clients").children;
  const cell = (index) => rows()[0].children[index];
  await refresh();
  assert.equal(cell(0).textContent, "Cursor");
  assert.equal(cell(1).textContent, "Not connected");
  assert.equal(rows()[1].children[1].textContent, "Node.js required");
  assert.equal(rows()[2].children[1].textContent, "Not detected");
  assert.equal(cell(3).children[0].textContent, "Connect");
  await cell(3).children[0].click();
  assert.equal(cell(1).textContent, "Waiting for a call");
  assert.equal(ui.byId("mcp-enabled").checked, true);
  const before = scans;
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "cursor", lastReceived: 30 },
  ];
  notify();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scans, before);
  assert.equal(cell(1).textContent, "Activity received");
  assert.equal(cell(3).children[0].textContent, "Disconnect");
  await cell(3).children[0].click();
  assert.equal(cell(1).textContent, "Not connected");
  assert.notEqual(cell(2).textContent, "—");
  assert.equal(ui.byId("mcp-manual-links").children.length, 8);
});

test("manual pairing is collapsed and failed setup does not expose the error or a credential", async () => {
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const details = html.match(
    /<html:details id="mcp-advanced">([\s\S]*?)<\/html:details>/,
  );
  assert.ok(details);
  for (const id of ["mcp-copy", "mcp-guide", "mcp-manual-links"])
    assert.ok(details[1].includes('id="' + id + '"'));
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const receiver = {
    isEnabled: () => false,
    inspectTracking: async () => [{ client: "codex", detected: true }],
    connect: async () => {
      throw new Error("private password");
    },
  };
  await bindConnectors(ui, { ZoTracer: { Mcp: receiver } })();
  await ui.byId("mcp-clients").children[0].children[3].children[0].click();
  assert.doesNotMatch(ui.byId("mcp-feedback").textContent, /private/);
  assert.equal(ui.byId("mcp-copy").disabled, true);
  assert.equal(ui.byId("mcp-enabled").checked, false);
});

test("Codex name migration is explicit and disappears after completion", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  let updates = 0;
  const receiver = {
    isEnabled: () => false,
    inspectTracking: async () => [
      { client: "codex", detected: true, managed: true, nameUpdate: !updates },
    ],
    async updateCodexName() {
      updates++;
    },
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  const buttons = () => ui.byId("mcp-clients").children[0].children[3].children;
  const rename = () => buttons().find((b) => b.textContent === "Update name");
  assert.equal(updates, 0);
  assert.ok(rename());
  await rename().click();
  assert.equal(updates, 1);
  assert.equal(rename(), undefined);
  assert.match(ui.byId("mcp-feedback").textContent, /Codex/);
  assert.equal(ui.byId("mcp-enabled").checked, false);
});

test("local API recording is independent of MCP and uses the active Zotero port", async () => {
  const { bindConnectors, clientName } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const diagnostics = {
    port: 23124,
    listening: true,
    apiEnabled: true,
    localEnabled: false,
    observing: false,
  };
  let notify;
  const receiver = {
    isEnabled: () => false,
    diagnostics: () => diagnostics,
    async setLocalEnabled(enabled) {
      diagnostics.localEnabled = diagnostics.observing = enabled;
    },
    onReceipt(fn) {
      notify = fn;
    },
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  const text = (id) => ui.byId(id).textContent;
  const local = ui.byId("mcp-local-enabled");
  assert.equal(clientName("local-api"), "Zotero Skill / Local API");
  assert.match(text("mcp-endpoint"), /listening.*127\.0\.0\.1:23124/);
  assert.equal(
    text("mcp-skill-url"),
    "ZOTERO_LOCAL_BASE_URL=http://127.0.0.1:23124",
  );
  assert.equal(local.checked, false);
  assert.equal(local.disabled, false);
  local.checked = true;
  await local.events.change();
  assert.ok(diagnostics.localEnabled);
  assert.equal(ui.byId("mcp-enabled").checked, false);
  assert.equal(ui.byId("mcp-copy").disabled, true);
  assert.equal(text("mcp-local-state"), "Recording");
  assert.match(text("mcp-local-last"), /—/);
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "local-api", lastReceived: Date.UTC(2026, 10, 5) },
  ];
  notify();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(text("mcp-local-last"), /2026/);
  local.checked = false;
  await local.events.change();
  assert.equal(diagnostics.localEnabled, false);
  assert.equal(text("mcp-local-state"), "Off");
  assert.match(text("mcp-local-last"), /2026/);
});

test("local recording errors update immediately without a receipt or a rescan", async (t) => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  globalThis.window = new globalThis.EventTarget();
  t.after(() => delete globalThis.window);
  const ui = fixture();
  const info = {
    port: 23124,
    listening: true,
    apiEnabled: true,
    localEnabled: true,
    observing: true,
  };
  const listeners = new Set();
  const receiver = {
    isEnabled: () => false,
    diagnostics: () => info,
    onLocalErrorChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    inspectTracking: t.mock.fn(async () => []),
  };
  ui.invalidateActivities = t.mock.fn();
  const reads = t.mock.method(ui.manager, "getMcpConnectorStatus");
  await bindConnectors(ui, { ZoTracer: { Mcp: receiver } })();
  const status = () => ui.byId("mcp-local-state").textContent;
  assert.equal(status(), "Recording");
  info.localError = "storage";
  listeners.forEach((notify) => notify());
  assert.match(status(), /save/);
  info.localError = undefined;
  listeners.forEach((notify) => notify());
  assert.equal(status(), "Recording");
  assert.equal(ui.invalidateActivities.mock.callCount(), 0);
  assert.equal(reads.mock.callCount(), 1);
  assert.equal(receiver.inspectTracking.mock.callCount(), 1);
  globalThis.window.dispatchEvent(new globalThis.Event("unload"));
  assert.equal(listeners.size, 0);
});

test("diagnostics distinguish a configured port from a listener and explain local failures", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const diagnostics = {
    port: 23119,
    listening: false,
    apiEnabled: false,
    localEnabled: true,
    observing: true,
    syncFailed: false,
  };
  let syncFailed = true;
  const receiver = {
    isEnabled: () => true,
    diagnostics: () => diagnostics,
    async inspectTracking() {
      diagnostics.syncFailed = syncFailed;
      return [];
    },
    async setLocalEnabled() {
      throw new Error("PRIVATE");
    },
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const text = (id) => ui.byId(id).textContent;
  await refresh();
  assert.match(text("mcp-endpoint"), /configured.*23119/i);
  assert.equal(text("mcp-local-state"), "Recording paused");
  assert.match(text("mcp-api-state"), /disabled/);
  assert.match(text("mcp-sync-error"), /hook/);
  syncFailed = false;
  Object.assign(diagnostics, {
    port: 23124,
    listening: true,
    apiEnabled: true,
    observing: false,
    localError: "unsupported",
  });
  await refresh();
  assert.match(text("mcp-skill-url"), /23124/);
  assert.equal(text("mcp-sync-error"), "");
  assert.match(text("mcp-local-state"), /unavailable/);
  diagnostics.localError = "storage";
  diagnostics.observing = true;
  await refresh();
  assert.match(text("mcp-local-state"), /save/);
  const local = ui.byId("mcp-local-enabled");
  local.checked = false;
  await local.events.change();
  assert.equal(local.checked, true);
  assert.doesNotMatch(text("mcp-feedback"), /PRIVATE/);
});

test("managed delivery failures identify the attempted port and expire on receipt or pairing", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const client = {
    client: "codex",
    detected: true,
    managed: true,
    since: 20,
    delivery: { at: 30, port: 23119, error: "network" },
  };
  let enabled = true,
    time = 25;
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "codex", lastReceived: time },
  ];
  const receiver = {
    isEnabled: () => enabled,
    enabledSince: () => 10,
    inspectTracking: async () => [client],
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const cell = () => ui.byId("mcp-clients").children[0].children[1];
  for (const [error, reason] of Object.entries({
    network: /reach/i,
    timeout: /timed out/i,
    auth: /authentication/i,
    rejected: /rejected/i,
    unavailable: /unavailable/i,
    token: /token/i,
    port: /port/i,
  })) {
    client.delivery = { at: 30, port: error === "port" ? 0 : 23119, error };
    await refresh();
    assert.match(cell().textContent, reason);
    const actions = ui.byId("mcp-clients").children[0].children[3].children;
    assert.equal(
      actions.some((action) => action.textContent === "Repair"),
      ["auth", "token", "port"].includes(error),
    );
    const details = cell().children[0].textContent;
    if (error === "port") assert.doesNotMatch(details, /127\.0\.0\.1:0/);
    else assert.match(details, /127\.0\.0\.1:23119/);
  }
  time = 31;
  await refresh();
  assert.equal(cell().textContent, "Activity received");
  client.since = 35;
  await refresh();
  assert.equal(cell().textContent, "Waiting for a call");
  client.delivery.at = 36;
  enabled = false;
  await refresh();
  assert.equal(cell().textContent, "Off");
});

test("opening and refreshing connectors never use the receiver synchronization path", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const actions = [];
  const receiver = {
    isEnabled: () => true,
    clientStates: async () => actions.push("sync"),
    inspectTracking: async () => {
      actions.push("inspect");
      return [];
    },
  };
  const enter = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await enter();
  await ui.byId("mcp-refresh").click();
  assert.deepEqual(actions, ["inspect", "inspect"]);
});
