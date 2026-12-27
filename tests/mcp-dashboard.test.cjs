const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function connectorCell(row, name) {
  return row.children.find((cell) =>
    cell.className?.split(" ").includes("mcp-" + name),
  );
}

async function setup(receiver = { isEnabled: () => false }, research) {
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
  ui.refreshConnectors = bindConnectors(ui, {
    ZoTracer: { Mcp: receiver, Research: research },
  });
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
  assert.equal(byId("filter-type").value, "mcp_calls");
  assert.equal(ui.selectedClients.size, 0);
  assert.equal(ui.colors.size, 0);
});

test("Tools shows independent MCP and Skill pages", async () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const sequence = [
    'data-view="insights"',
    'data-l10n-id="nav-caption-tools"',
    'data-view="connectors"',
    'data-view="skills"',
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
  assert.match(xhtml, /id="view-skills"[^>]+hidden="hidden"/);
  assert.equal(controller.isStaticView("skills"), true);
  assert.equal(controller.isDiscoveryView("skills"), false);
  for (const id of ["list", "mode", "selection", "feedback"])
    assert.match(xhtml, new RegExp('id="skills-' + id + '"'));
  assert.doesNotMatch(xhtml, /id="skills-(?:agents|targets|rows)"/);
  assert.ok(
    xhtml.indexOf('id="mcp-enabled"') > xhtml.indexOf('id="view-connectors"'),
  );
  assert.equal(xhtml.match(/\sid="mcp-enabled"/g).length, 1);
  assert.match(xhtml, /id="mcp-history"/);
});

test("unknown links cannot replace the current dashboard view", async () => {
  const { ui } = await setup();
  ui.switchView("unknown-route");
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
  const icons = byId("mcp-icons").children;
  const { agentClients, clientName } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  assert.deepEqual(
    rows.map((row) => row.children[0].textContent).sort(),
    [...agentClients, "proxy"].map(clientName).sort(),
  );
  assert.deepEqual(
    icons.map((icon) => icon.attrs["aria-controls"]),
    rows.map((row) => row.id),
  );
  assert.deepEqual(
    rows.filter((row) => !row.hidden).map((row) => row.children[0].textContent),
    ["Gemini CLI"],
  );
  assert.match(icons[0].attrs["aria-label"], /Gemini CLI.*Activity received/);
  assert.equal(icons[0].attrs["aria-pressed"], "true");
  const state = (name) =>
    connectorCell(
      rows.find((r) => r.children[0].textContent === name),
      "state",
    ).textContent;
  assert.equal(connectorCell(rows[0], "builtin"), undefined);
  for (const name of ["Cursor", "MiniMax Code", "WorkBuddy", "TRAE AI"])
    assert.equal(state(name), "Waiting for a call");
  assert.equal(state("Gemini CLI"), "Activity received");
  enabled = false;
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "cursor", lastReceived: 900 },
  ];
  await ui.refreshConnectors();
  assert.equal(
    connectorCell(byId("mcp-clients").children[0], "state").textContent,
    "Off",
  );
  ui.manager.getMcpConnectorStatus = async () => {
    throw new Error("private");
  };
  await ui.refreshConnectors();
  assert.doesNotMatch(
    JSON.stringify(byId("mcp-clients")),
    /private|Activity received/,
  );
  assert.equal(byId("mcp-icons").children.length, 0);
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
      { client: "cursor", detected: true, managed: true },
    ],
  });
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "cursor", lastReceived: 200 },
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
  const [first, row] = byId("mcp-clients").children;
  assert.equal(first.children[0].textContent, "Cursor");
  assert.equal(row.children[0].textContent, "Codex");
  assert.equal(row.hidden, true);
  byId("mcp-icons").children[1].listeners.click();
  assert.equal(first.hidden, true);
  assert.equal(row.hidden, false);
  assert.equal(ui.view, "connectors");
  assert.deepEqual([...ui.selectedClients], ["cursor"]);
  assert.equal(ui.colors.size, 1);
  const view = connectorCell(row, "actions").children.find(
    (b) => b.textContent === "View activity",
  );
  assert.ok(view);
  view.listeners.click();
  assert.equal(ui.view, "activity");
  assert.equal(byId("filter-type").value, "mcp_calls");
  assert.deepEqual([...ui.selectedClients], ["codex"]);
  assert.equal(ui.colors.size, 0);
  assert.equal(ui.period, "month");
  assert.equal(ui.scope, "personal");
  ui.view = "connectors";
  byId("mcp-history").listeners.click();
  assert.equal(ui.selectedClients.size, 0);
});

test("built-in activity opens from the chosen logo's details even without a third-party receiver", async () => {
  const now = Date.now();
  const { ui, byId } = await setup(null, {
    status: () => ({
      enabled: true,
      listening: true,
      tracking: true,
      paired: ["codex", "trae"],
      last: { codex: now, trae: now - 1000 },
    }),
  });
  ui.manager.getMcpConnectorStatus = async () => [];
  await ui.refreshConnectors();
  assert.equal(byId("research-agents-card").hidden, false);
  assert.equal(byId("mcp-enabled").disabled, true);
  const [first, row] = byId("research-agents").children;
  assert.equal(first.children[0].textContent, "Codex");
  assert.equal(row.children[0].textContent, "TRAE AI");
  assert.equal(row.hidden, true);
  byId("research-icons").children[1].listeners.click();
  assert.equal(row.hidden, false);
  assert.equal(first.hidden, true);
  assert.equal(ui.view, "connectors");
  const [toggle, panel] = connectorCell(row, "actions").children.at(
    -1,
  ).children;
  toggle.listeners.click();
  assert.equal(panel.hidden, false);
  ui.switchView = (view) => {
    ui.view = view;
  };
  ui.selectedClients.add("codex");
  const view = panel.children.find(
    (button) => button.textContent === "View activity",
  );
  assert.ok(view);
  view.listeners.click();
  assert.equal(ui.view, "activity");
  assert.equal(byId("filter-type").value, "mcp_calls");
  assert.deepEqual([...ui.selectedClients], ["trae"]);
  ui.selectedClients.clear();
});
