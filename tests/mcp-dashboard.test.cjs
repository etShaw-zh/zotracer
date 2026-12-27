const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

async function setup(receiver = { isEnabled: () => false }) {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const controller = (await import("../src/dashboard/activity-log.mjs"))
    .default;
  const node = (tag, className, textContent = "") => ({
    tag,
    className,
    textContent,
    children: [],
    attrs: {},
    listeners: {},
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    addEventListener(name, fn) {
      this.listeners[name] = fn;
    },
    classList: { toggle() {} },
  });
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, node("div"));
    return nodes.get(id);
  };
  const ui = {
    ...controller,
    byId,
    node,
    icon: () => node("svg"),
    manager: {},
    view: "connectors",
  };
  ui.refreshConnectors = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  return { ui, byId };
}

test("MCP settings await the receiver, keep opt-in explicit and never display credentials on failure", async () => {
  let enabled = false,
    copies = 0;
  const { byId } = await setup({
    isEnabled: () => enabled,
    async setEnabled(value) {
      enabled = value;
    },
    async copyToken() {
      copies++;
      throw new Error("PRIVATE");
    },
  });
  const toggle = byId("mcp-enabled"),
    copy = byId("mcp-copy");
  assert.equal(toggle.checked, false);
  assert.equal(copy.disabled, true);
  toggle.checked = true;
  await toggle.listeners.change();
  assert.equal(enabled, true);
  assert.equal(copy.disabled, false);
  await copy.listeners.click();
  assert.equal(copies, 1);
  assert.ok(byId("mcp-feedback").textContent);
  assert.doesNotMatch(byId("mcp-feedback").textContent, /PRIVATE/);
  toggle.checked = false;
  await toggle.listeners.change();
  assert.equal(enabled, false);
  assert.equal(copy.disabled, true);
});

test("an unavailable receiver leaves stored history accessible", async () => {
  const { ui, byId } = await setup(null);
  assert.equal(byId("mcp-enabled").disabled, true);
  assert.equal(byId("mcp-copy").disabled, true);
  const visits = [];
  ui.switchView = (name) => visits.push(name);
  ui.selectedClients.add("cursor");
  ui.colors.add("#ffd400");
  byId("mcp-history").listeners.click();
  assert.deepEqual(visits, ["activity"]);
  assert.equal(byId("filter-type").value, "ai");
  assert.equal(ui.selectedClients.size, 0);
  assert.equal(ui.colors.size, 0);
});

test("Tools shows the connector controls without a placeholder Skills page", async () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const sequence = [
    'data-view="insights"',
    'data-l10n-id="nav-caption-tools"',
    'data-view="connectors"',
    'class="account-block"',
  ];
  let previous = -1;
  for (const key of sequence) {
    assert.ok(xhtml.indexOf(key) > previous, key);
    previous = xhtml.indexOf(key);
  }
  const controller = (await import("../src/dashboard/activity-log.mjs"))
    .default;
  assert.ok(controller.isStaticView("connectors"));
  assert.ok(!controller.isDiscoveryView("connectors"));
  assert.match(xhtml, /id="view-connectors"[^>]+hidden="hidden"/);
  assert.match(xhtml, /id="mcp-local-enabled"/);
  assert.doesNotMatch(xhtml, /data-view="skills"|id="view-skills"|nav-skills/);
  assert.equal(controller.isStaticView("skills"), false);
  assert.ok(
    xhtml.indexOf('id="mcp-enabled"') > xhtml.indexOf('id="view-connectors"'),
  );
  assert.equal(xhtml.match(/\sid="mcp-enabled"/g).length, 1);
  assert.match(xhtml, /id="mcp-history"/);
});

test("an old Skills link cannot replace the current dashboard view", async () => {
  const { ui } = await setup();
  ui.switchView("skills");
  assert.equal(ui.view, "connectors");
});

test("connector status never claims live presence or old pairing and stale loads cannot overwrite it", async () => {
  let enabled = true;
  const { ui, byId } = await setup({
    isEnabled: () => enabled,
    enabledSince: () => 200,
  });
  const pending = [];
  ui.manager.getMcpConnectorStatus = () =>
    new Promise((resolve) => pending.push(resolve));
  const first = ui.refreshConnectors();
  const last = ui.refreshConnectors();
  pending[1]([
    { client: "cursor", lastReceived: 100 },
    { client: "gemini-cli", lastReceived: 300 },
  ]);
  await last;
  pending[0]([]);
  await first;
  const rows = byId("mcp-clients").children;
  const { agentClients, clientName } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  assert.deepEqual(
    rows.map((row) => row.children[0].textContent).sort(),
    [...agentClients, "proxy"].map(clientName).sort(),
  );
  const state = (name) =>
    rows.find((r) => r.children[0].textContent === name).children[1]
      .textContent;
  for (const name of ["Cursor", "MiniMax Code", "WorkBuddy", "TRAE AI"])
    assert.equal(state(name), "Waiting for a call");
  assert.equal(state("Gemini CLI"), "Activity received");
  enabled = false;
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "cursor", lastReceived: 900 },
  ];
  await ui.refreshConnectors();
  assert.equal(byId("mcp-clients").children[0].children[1].textContent, "Off");
  ui.manager.getMcpConnectorStatus = async () => {
    throw new Error("private");
  };
  await ui.refreshConnectors();
  assert.doesNotMatch(
    JSON.stringify(byId("mcp-clients")),
    /private|Activity received/,
  );
});

test("receipts invalidate the shared snapshot while viewing human or AI activities", async () => {
  let notify;
  const { ui } = await setup({
    isEnabled: () => true,
    onReceipt(callback) {
      notify = callback;
    },
  });
  let changes = 0;
  ui.invalidateActivities = () => changes++;
  ui.view = "overview";
  notify();
  ui.view = "activity";
  notify();
  assert.equal(changes, 2);
});

test("connector activity opens only the chosen Agent and the header returns to all AI sources", async () => {
  const { ui, byId } = await setup({
    isEnabled: () => true,
    inspectTracking: async () => [
      { client: "codex", detected: true, managed: true },
    ],
  });
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "codex", lastReceived: 100 },
  ];
  await ui.refreshConnectors();
  ui.switchView = (view) => {
    ui.view = view;
  };
  ui.selectedClients.add("cursor");
  ui.colors.add("#ffd400");
  ui.period = "month";
  ui.scope = "personal";
  const row = byId("mcp-clients").children[0];
  const view = row.children[3].children.find(
    (b) => b.textContent === "View activity",
  );
  assert.ok(view);
  view.listeners.click();
  assert.equal(ui.view, "activity");
  assert.equal(byId("filter-type").value, "ai");
  assert.deepEqual([...ui.selectedClients], ["codex"]);
  assert.equal(ui.colors.size, 0);
  assert.equal(ui.period, "month");
  assert.equal(ui.scope, "personal");
  ui.view = "connectors";
  byId("mcp-history").listeners.click();
  assert.equal(ui.selectedClients.size, 0);
});
