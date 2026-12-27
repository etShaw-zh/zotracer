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
    "minimax-code",
    "workbuddy",
    "trae",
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
    icon: () => ui.node("svg"),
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

test("setup puts errors first, folds missing clients and isolates earlier receipts", async () => {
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
  const cell = (index) =>
    rows().find((row) => row.children[0].textContent === "Cursor").children[
      index
    ];
  await refresh();
  assert.equal(cell(0).textContent, "Cursor");
  assert.equal(cell(1).textContent, "Not connected");
  assert.equal(rows()[0].children[1].textContent, "Node.js required");
  assert.equal(
    rows().some((row) => row.children[1].textContent === "Not detected"),
    false,
  );
  const missing = ui.byId("mcp-missing-list");
  const expand = ui.byId("mcp-show-missing");
  assert.equal(missing.hidden, true);
  assert.equal(missing.children[0].children[0].textContent, "Codex");
  expand.click();
  assert.equal(missing.hidden, false);
  assert.equal(expand.attrs["aria-expanded"], "true");
  assert.equal(cell(3).children[0].textContent, "Enable and connect");
  await cell(3).children[0].click();
  assert.equal(cell(1).textContent, "Waiting for a call");
  assert.equal(ui.byId("mcp-enabled").checked, true);
  assert.equal(cell(2).children[0].textContent, "Previous connection");
  assert.equal(missing.hidden, false);
  assert.match(cell(1).children.at(-1).textContent, /configured/i);
  const before = scans;
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "cursor", lastReceived: 30 },
  ];
  notify();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scans, before);
  assert.equal(cell(1).textContent, "Activity received");
  assert.equal(cell(1).children.length, 0);
  const more = cell(3).children.at(-1);
  const [toggle, panel] = more.children;
  assert.equal(toggle.attrs["aria-expanded"], "false");
  assert.equal(panel.hidden, true);
  toggle.click();
  assert.equal(panel.hidden, false);
  assert.equal(toggle.attrs["aria-expanded"], "true");
  const disconnect = panel.children.find((b) => b.textContent === "Disconnect");
  await disconnect.click();
  assert.equal(panel.hidden, true);
  assert.equal(cell(1).textContent, "Not connected");
  assert.notEqual(cell(2).textContent, "—");
  assert.equal(ui.byId("mcp-manual-links").children.length, 11);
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
  const row = ui.byId("mcp-clients").children[0];
  assert.ok(row.children[1].children.at(-1).textContent);
  assert.doesNotMatch(JSON.stringify(row), /private/);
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
  assert.match(
    ui.byId("mcp-clients").children[0].children[1].children.at(-1).textContent,
    /Codex/,
  );
  assert.equal(ui.byId("mcp-feedback").textContent, "");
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
  assert.equal(ui.byId("mcp-curl").hidden, true);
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
  assert.match(ui.byId("mcp-local-last").title, /2026/);
  local.checked = false;
  await local.events.change();
  assert.equal(diagnostics.localEnabled, false);
  assert.equal(text("mcp-local-state"), "Off");
  assert.match(ui.byId("mcp-local-last").title, /2026/);
});

test("curl identification is optional and requires support and local recording", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const info = {
    localEnabled: false,
    curlSupported: false,
    curlEnabled: false,
  };
  const changes = [];
  const save = Promise.withResolvers();
  const receiver = {
    isEnabled: () => false,
    diagnostics: () => info,
    async setLocalEnabled(enabled) {
      info.localEnabled = enabled;
    },
    async setCurlEnabled(enabled) {
      changes.push(enabled);
      await save.promise;
      info.curlEnabled = enabled;
    },
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const section = ui.byId("mcp-curl");
  const curl = ui.byId("mcp-curl-enabled");
  const local = ui.byId("mcp-local-enabled");
  assert.equal(section.hidden, true);
  info.curlSupported = true;
  await refresh();
  assert.equal(section.hidden, false);
  assert.equal(curl.disabled, true);
  local.checked = true;
  await local.events.change();
  assert.equal(curl.disabled, false);
  assert.equal(curl.checked, false);
  assert.deepEqual(changes, []);
  curl.checked = true;
  const pending = curl.events.change();
  assert.equal(curl.disabled, true);
  assert.equal(local.disabled, true);
  save.resolve();
  await pending;
  assert.equal(curl.checked, true);
  assert.equal(curl.disabled, false);
  assert.equal(ui.byId("mcp-enabled").checked, false);
  local.checked = false;
  await local.events.change();
  assert.equal(curl.disabled, true);
  assert.equal(curl.checked, true);
  local.checked = true;
  await local.events.change();
  curl.checked = false;
  await curl.events.change();
  assert.equal(curl.checked, false);
  assert.deepEqual(changes, [true, false]);
  receiver.setCurlEnabled = async () => {
    throw new Error("PRIVATE");
  };
  curl.checked = true;
  await curl.events.change();
  assert.equal(curl.checked, false);
  assert.equal(curl.disabled, false);
  const feedback = ui.byId("mcp-feedback").textContent;
  assert.ok(feedback);
  assert.doesNotMatch(feedback, /PRIVATE/);
});

test("the curl control starts hidden and its privacy notice describes the checkbox", () => {
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const local = html.slice(
    html.indexOf('id="mcp-local"'),
    html.indexOf('id="mcp-enabled"'),
  );
  assert.match(local, /id="mcp-curl"[^>]*hidden="hidden"/);
  assert.match(
    local,
    /id="mcp-curl-enabled"[^>]*aria-describedby="mcp-curl-info"/,
  );
  assert.match(local, /id="mcp-curl-info"[^>]*data-l10n-id="mcp-curl-info"/);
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

test("summary counts current client reports only and keeps local calls separate", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const time = new Date(2026, 11, 22, 12, 35, 42).getTime();
  let enabled = true;
  const receiver = {
    isEnabled: () => enabled,
    enabledSince: () => time - 500,
    inspectTracking: async () => [
      { client: "codex", managed: true, detected: true },
      { client: "cursor", managed: true, detected: true, since: time + 1 },
    ],
  };
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "local-api", lastReceived: time + 60000 },
    { client: "proxy", lastReceived: time },
    { client: "codex", lastReceived: time },
    { client: "cursor", lastReceived: time },
  ];
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  assert.equal(ui.byId("mcp-count").textContent, "1");
  assert.equal(ui.byId("mcp-receiving").textContent, "On");
  assert.equal(ui.byId("mcp-show-missing").hidden, true);
  assert.match(ui.byId("mcp-local-last").textContent, /Last local call.*:36/);
  const row = ui.byId("mcp-clients").children[0];
  assert.match(row.children[0].children[0].attrs.src, /codex\.svg$/);
  assert.match(row.children[2].textContent, /:35/);
  assert.doesNotMatch(row.children[2].textContent, /:42/);
  assert.match(row.children[2].title, /:35:42/);
  enabled = false;
  await refresh();
  assert.equal(ui.byId("mcp-count").textContent, "0");
  assert.equal(ui.byId("mcp-receiving").textContent, "Off");
  ui.manager.getMcpConnectorStatus = async () => {
    throw new Error("unavailable");
  };
  await refresh();
  assert.equal(ui.byId("mcp-count").textContent, "—");
  assert.equal(ui.byId("mcp-local-last").title, "");
});

test("setup actions copy only the current port or Skill variable, never a token", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const writes = [];
  let port = 23124;
  const receiver = {
    isEnabled: () => false,
    diagnostics: () => ({ port, listening: true, apiEnabled: true }),
    copyToken() {
      assert.fail("no token requested");
    },
  };
  class Clipboard {
    addText(value) {
      writes.push(value);
      return this;
    }
    copy() {}
  }
  const refresh = bindConnectors(ui, {
    ZoTracer: { Mcp: receiver, data: { ztoolkit: { Clipboard } } },
  });
  await refresh();
  await ui.byId("mcp-copy-url").click();
  port = 23119;
  await refresh();
  await ui.byId("mcp-copy-env").click();
  assert.deepEqual(writes, [
    "http://127.0.0.1:23124",
    "ZOTERO_LOCAL_BASE_URL=http://127.0.0.1:23119",
  ]);
  assert.equal(ui.byId("mcp-copy").disabled, true);
});

test("a failed inspection never turns old reports into confirmed clients on local receipts", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  let fail = false,
    notify;
  const receiver = {
    isEnabled: () => true,
    onReceipt: (listener) => {
      notify = listener;
    },
    inspectTracking: async () => {
      if (fail) throw new Error("PRIVATE");
      return [{ client: "cursor", detected: true, managed: true, since: 10 }];
    },
  };
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "cursor", lastReceived: 5 },
    { client: "local-api", lastReceived: 20 },
  ];
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  assert.equal(ui.byId("mcp-count").textContent, "0");
  fail = true;
  await refresh();
  const checkUnavailable = () => {
    assert.equal(ui.byId("mcp-count").textContent, "—");
    assert.ok(ui.byId("mcp-health").textContent);
    assert.doesNotMatch(ui.byId("mcp-health").textContent, /PRIVATE/);
    assert.match(ui.byId("mcp-local-last").textContent, /Last local call/);
    assert.doesNotMatch(
      JSON.stringify(ui.byId("mcp-clients")),
      /Activity received/,
    );
  };
  checkUnavailable();
  notify();
  await new Promise((resolve) => setImmediate(resolve));
  checkUnavailable();
  fail = false;
  await refresh();
  assert.equal(ui.byId("mcp-count").textContent, "0");
  assert.equal(ui.byId("mcp-health").textContent, "");
});

test("supported MCP services show identified call history, independently of paired clients and current receiver state", async () => {
  const { bindConnectors, serviceActions } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { SERVICE_TOOLS } = require("../scripts/mcp-activity.cjs");
  const ui = fixture();
  const refresh = bindConnectors(ui, {
    ZoTracer: {
      Mcp: { isEnabled: () => false, inspectTracking: async () => [] },
    },
  });
  const history = ui.byId("mcp-services");
  const text = (node) =>
    [node.textContent, ...node.children.map(text)].join(" ");
  const toggle = ui.byId("mcp-scope-toggle");
  const rows = [{ service: "zotseek", calls: 2, lastAt: Date.now() }];
  ui.manager.getMcpServiceStats = async () => rows;
  await refresh();
  assert.equal(history.children.length, 5);
  assert.equal(ui.byId("mcp-count").textContent, "0");
  assert.match(text(history), /ZotSeek 2 calls/);
  assert.equal(text(history).match(/No reports yet/g).length, 4);
  assert.equal(
    history.children.at(-1).children[2].title.startsWith("Last MCP report"),
    true,
  );
  assert.deepEqual(
    [...serviceActions.keys()].sort(),
    Object.keys(SERVICE_TOOLS).sort(),
  );
  for (const [id, actions] of serviceActions) {
    const actionSet = new Set(Object.values(SERVICE_TOOLS[id]));
    if (id === "cookjohn") {
      actionSet.add("pages");
      actionSet.add("notes");
    }
    assert.deepEqual(
      [...actions].sort(),
      [...actionSet].map((a) => "mcp-" + a).sort(),
    );
  }
  toggle.click();
  assert.equal(toggle.attrs["aria-expanded"], "true");
  rows.push({ service: "cookjohn", calls: 1, lastAt: Date.now() });
  await refresh(false);
  assert.match(text(history), /cookjohn 1 call/);
  assert.equal(history.attrs["data-expanded"], "true");
  toggle.click();
  assert.equal(history.attrs["data-expanded"], "false");
  ui.manager.getMcpServiceStats = async () => {
    throw new Error("PRIVATE");
  };
  await refresh();
  assert.match(ui.byId("mcp-services-caption").textContent, /unavailable/);
  assert.doesNotMatch(text(history), /PRIVATE|No reports|2 calls/);
  assert.equal(ui.byId("mcp-count").textContent, "0");
});

test("old managed matchers are updated explicitly, without changing receiver settings", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const updated = [];
  const receiver = {
    isEnabled: () => false,
    inspectTracking: async () => [
      {
        client: "codex",
        detected: true,
        managed: true,
        matcherUpdate: !updated.length,
      },
    ],
    updateMatcher: async (id) => updated.push(id),
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  const update = () =>
    ui
      .byId("mcp-clients")
      .children[0].children[3].children.find(
        (b) => b.textContent === "Update rules",
      );
  assert.deepEqual(updated, []);
  await update().click();
  assert.deepEqual(updated, ["codex"]);
  assert.equal(update(), undefined);
  assert.equal(ui.byId("mcp-enabled").checked, false);
});

function kujengaFixture() {
  const ui = fixture();
  const info = {
    localEnabled: true,
    observing: true,
    listening: true,
    apiEnabled: true,
  };
  const codex = { client: "codex", detected: true, managed: true };
  const receiver = {
    isEnabled: () => true,
    inspectTracking: async () => [codex],
    diagnostics: () => info,
    prepareKujenga: async () => "[mcp_servers.kujenga-zotero]",
  };
  return {
    ui,
    info,
    codex,
    receiver,
    section: ui.byId("mcp-kujenga"),
    copy: ui.byId("mcp-kujenga-copy"),
    status: () => ui.byId("mcp-kujenga-info").textContent,
  };
}

test("kujenga setup replaces blanket Pyzotero exclusion and requires both channels and a current Codex hook", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.doesNotMatch(html, /mcp-skip-pyzotero/);
  assert.match(
    html,
    /id="mcp-kujenga-copy"[^>]*aria-describedby="mcp-kujenga-info"/,
  );
  const { ui, info, codex, receiver, section, copy, status } = kujengaFixture();
  let enabled = false;
  receiver.isEnabled = () => enabled;
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  assert.equal(section.hidden, true);
  enabled = true;
  info.localEnabled = false;
  await refresh();
  assert.equal(section.hidden, true);
  info.localEnabled = true;
  codex.managed = false;
  await refresh();
  assert.equal(section.hidden, false);
  assert.equal(copy.disabled, true);
  assert.match(status(), /Codex/);
  codex.managed = codex.matcherUpdate = true;
  await refresh();
  assert.equal(copy.disabled, true);
  codex.matcherUpdate = false;
  info.apiEnabled = false;
  await refresh();
  assert.equal(copy.disabled, true);
  assert.match(status(), /paused/);
  info.apiEnabled = true;
  await refresh();
  assert.equal(copy.disabled, false);
  assert.match(status(), /Python/);
  receiver.inspectTracking = async () => {
    throw new Error("private");
  };
  await refresh();
  assert.equal(copy.disabled, true);
});

test("kujenga copies only on request and keeps feedback across receipt refreshes", async (t) => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { ui, receiver, copy, status } = kujengaFixture();
  const writes = [];
  class Clipboard {
    addText(value) {
      writes.push(value);
      return this;
    }
    copy() {}
  }
  const pending = Promise.withResolvers();
  receiver.prepareKujenga = t.mock.fn(() => pending.promise);
  const refresh = bindConnectors(ui, {
    ZoTracer: { Mcp: receiver, data: { ztoolkit: { Clipboard } } },
  });
  await refresh();
  assert.equal(receiver.prepareKujenga.mock.callCount(), 0);
  const action = copy.click();
  await refresh(false);
  assert.equal(copy.disabled, true);
  await copy.click();
  assert.equal(receiver.prepareKujenga.mock.callCount(), 1);
  const config = '[mcp_servers.kujenga-zotero]\ncommand = "python"';
  pending.resolve(config);
  await action;
  await refresh(false);
  assert.deepEqual(writes, [config]);
  assert.equal(copy.disabled, false);
  assert.match(status(), /Copied.*kujenga-zotero.*restart/i);
  assert.doesNotMatch(status(), /command/);
  receiver.prepareKujenga = async () => {
    throw new Error("PRIVATE");
  };
  await copy.click();
  assert.deepEqual(writes, [config]);
  assert.doesNotMatch(status(), /PRIVATE|Copied/);
  assert.equal(copy.disabled, false);
});

test("kujenga never claims success when the host clipboard is unavailable", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { ui, receiver, copy, status } = kujengaFixture();
  await bindConnectors(ui, { ZoTracer: { Mcp: receiver } })();
  await copy.click();
  assert.match(status(), /try again/);
  assert.equal(copy.disabled, false);
});

test("disabled MiniMax hooks offer setup without enabling commands and still allow disconnect", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  let disconnected, focused, url;
  const clients = ["workbuddy", "trae", "minimax-code"];
  ui.manager.getMcpConnectorStatus = async () =>
    clients.map((client) => ({ client, lastReceived: 42 }));
  const receiver = {
    isEnabled: () => true,
    inspectTracking: async () =>
      clients.map((client) => ({
        client,
        detected: true,
        managed: true,
        issue: client === "minimax-code" ? "hooks-disabled" : undefined,
      })),
    disconnect: async (client) => {
      disconnected = client;
    },
  };
  const refresh = bindConnectors(ui, {
    ZoTracer: { Mcp: receiver },
    launchURL: (href) => {
      url = href;
    },
  });
  await refresh();
  const rows = ui.byId("mcp-clients").children;
  assert.deepEqual(
    rows.slice(0, 3).map((r) => r.children[0].textContent),
    ["MiniMax Code", "WorkBuddy", "TRAE AI"],
  );
  const [, state, , actions] = rows[0].children;
  assert.match(state.className, /mcp-hooks-disabled/);
  assert.equal(ui.byId("mcp-count").textContent, "2");
  assert.equal(actions.children[0].textContent, "Setup");
  const help = ui
    .byId("mcp-manual-links")
    .children.find((b) => b.textContent === "MiniMax Code");
  help.focus = () => {
    focused = true;
  };
  actions.children[0].click();
  assert.equal(ui.byId("mcp-advanced").open, true);
  assert.equal(focused, true);
  help.click();
  assert.match(url, /mcp\.md#minimax-code$/);
  const [toggle, panel] = actions.children.at(-1).children;
  toggle.click();
  await panel.children.find((b) => b.textContent === "Disconnect").click();
  assert.equal(disconnected, "minimax-code");
});
