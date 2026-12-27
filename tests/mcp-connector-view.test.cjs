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

function agentIcon(ui, prefix, name, missing = false) {
  const details = missing
    ? "missing-list"
    : prefix === "research"
      ? "agents"
      : "clients";
  const cards = ui.byId(prefix + "-" + details).children;
  const icons = ui.byId(
    prefix + (missing ? "-missing-icons" : "-icons"),
  ).children;
  assert.equal(icons.length, cards.length);
  const index = cards.findIndex(
    (card) => card.children[0].textContent === name,
  );
  assert.notEqual(index, -1, name);
  const icon = icons[index];
  assert.equal(icon.tag, "button");
  assert.ok(icon.attrs["aria-label"].includes(name));
  assert.equal(icon.attrs["aria-controls"], cards[index].id);
  return icon;
}

test("built-in permissions share the MCP header without a disclosure", () => {
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const card = html.slice(
    html.indexOf('id="research-card"'),
    html.indexOf('id="research-agents-card"'),
  );
  assert.doesNotMatch(card, /research-(?:options|permissions|access)\b/);
  assert.doesNotMatch(card, /<html:details\b|aria-expanded=/);
  assert.match(
    card,
    /class="mcp-controls">\s*<html:div class="research-service">[\s\S]*?id="research-enabled"[\s\S]*?<\/html:div>\s*<html:div class="research-switches">/,
  );
  const switches = card.match(
    /class="research-switches">([\s\S]*?)<\/html:div>/,
  );
  const labels = [
    ...switches[1].matchAll(/<html:label\b[\s\S]*?<\/html:label>/g),
  ];
  const ids = labels.map(([label]) => {
    const id = label.match(/\sid="research-(tracking|context|write)"/)?.[1];
    assert.match(label, /role="switch"/);
    assert.doesNotMatch(label, /\shidden\b/);
    if (id !== "tracking")
      assert.match(label, /aria-describedby="research-scope"/);
    return id;
  });
  assert.deepEqual(ids, ["context", "write", "tracking"]);
});

test("built-in and third-party MCP keep setup and service controls outside help disclosures", () => {
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.doesNotMatch(html, /\sid="research-(?:client|pair|revoke|last)"/);
  assert.doesNotMatch(html, /id="mcp-(?:coverage-panel|scope-toggle)"/);
  for (const [id, prefix, fields] of [
    [
      "research-card",
      "research",
      ["agents-card", "agents", "actions", "history"],
    ],
    ["mcp-third-party", "mcp", ["clients", "services", "services-count"]],
  ]) {
    const card = html.match(
      new RegExp(
        '<html:section\\b[^>]*id="' +
          id +
          '"[^>]*>([\\s\\S]*?)<\\/html:section>',
      ),
    );
    assert.ok(card, id);
    assert.match(card[0], /class="[^"]*\bcard\b/);
    assert.doesNotMatch(card[1], /<html:table\b/);
    const controls = card[1].split("<html:details")[0];
    assert.match(
      card[1],
      new RegExp(
        'class="mcp-controls[^"]*">[\\s\\S]*?id="' + prefix + '-enabled"',
      ),
    );
    for (const field of [
      "icons",
      "missing-icons",
      "missing-list",
      "show-missing",
      ...fields,
    ]) {
      const key = prefix + "-" + field;
      assert.ok(controls.includes('id="' + key + '"'), key);
    }
  }
  for (const id of ["mcp-local", "mcp-advanced"]) {
    const detail = html.match(
      new RegExp('<html:details\\b[^>]*id="' + id + '"[^>]*>'),
    );
    assert.ok(detail, id);
    assert.doesNotMatch(detail[0], /\sopen\b/);
  }
});

test("each agent copies its own guide prompt offline, even with receiving off or the client missing", async () => {
  const { agentClients, bindConnectors, clientName } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { agentPrompts } = await import("../site/scripts/guide.mjs");
  const expected = agentPrompts(fs.readFileSync("doc/mcp.md", "utf8"), "en");
  const ui = fixture();
  const changes = [],
    writes = [];
  class Clipboard {
    addText(text) {
      writes.push(text);
      return this;
    }
    copy() {}
  }
  const receiver = {
    isEnabled: () => false,
    inspectTracking: async () =>
      agentClients.map((client, i) => ({
        client,
        detected: i !== 0,
        managed: i === 2,
        issue: i === 1 ? "manual" : i === 2 ? "repair" : undefined,
      })),
    copyToken: () => changes.push("token"),
    connect: () => changes.push("connect"),
    setEnabled: () => changes.push("enable"),
  };
  await bindConnectors(ui, {
    ZoTracer: { Mcp: receiver, data: { ztoolkit: { Clipboard } } },
  })();
  ui.byId("mcp-show-missing").click();
  const rows = [
    ...ui.byId("mcp-clients").children,
    ...ui.byId("mcp-missing-list").children,
  ];
  const copyButtons = (row) =>
    row.children[3].children.filter(
      (b) => b.textContent === "Copy tracking prompt",
    );
  assert.equal(rows.flatMap(copyButtons).length, agentClients.length);
  for (const row of rows) {
    assert.equal(row.tag, "div");
    assert.equal(row.children.length, 4);
    assert.equal(row.children[1].attrs["data-label"], "Third-party tracking");
    assert.equal(
      row.children[2].hidden,
      row.children[0].textContent !== "Cursor",
    );
  }
  for (const { id, text } of expected) {
    const name = clientName(id);
    const row = rows.find((r) => r.children[0].textContent === name);
    const icon = agentIcon(
      ui,
      "mcp",
      name,
      ui.byId("mcp-missing-list").children.includes(row),
    );
    const before = writes.length;
    icon.click();
    assert.equal(writes.length, before);
    assert.equal(icon.attrs["aria-pressed"], "true");
    assert.deepEqual(
      rows.filter((detail) => !detail.hidden),
      [row],
    );
    const [copy] = copyButtons(row);
    assert.equal(copy.attrs["aria-label"], name + " · Copy tracking prompt");
    await copy.click();
    assert.equal(writes.at(-1), text);
    assert.match(ui.byId("mcp-prompt-status").textContent, /Copied/);
    assert.ok(ui.byId("mcp-prompt-status").textContent.includes(name));
  }
  assert.equal(writes.length, agentClients.length);
  assert.deepEqual(changes, []);
  assert.equal(ui.byId("mcp-enabled").checked, false);
});

async function researchFixture({ clipboard = true, enabled = true } = {}) {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const state = {
    enabled,
    listening: true,
    url: "http://127.0.0.1:23124/zotracer/research/mcp",
    tracking: true,
    context: false,
    write: false,
    paired: [],
    last: {},
    skillVersion: "1.0.0",
  };
  const changes = [],
    copies = [];
  const ui = fixture();
  const Research = {
    status: () => ({ ...state, paired: [...state.paired] }),
    async setEnabled(value) {
      changes.push(["enabled", value]);
      state.enabled = value;
    },
    async setPermission(key, value) {
      changes.push([key, value]);
      state[key] = value;
    },
    async pair(client) {
      changes.push(["pair", client]);
      state.paired.push(client);
      return "Setup " + client;
    },
    async instructions(client) {
      return "Setup " + client;
    },
    async revoke(client) {
      changes.push(["revoke", client]);
      state.paired = state.paired.filter((id) => id !== client);
    },
  };
  const Mcp = {
    isEnabled: () => false,
    async inspectTracking() {
      return [{ client: "codex", detected: true }];
    },
    async connect() {
      changes.push("installed external hook");
    },
    async setEnabled() {
      changes.push("changed external receiver");
    },
  };
  class Clipboard {
    addText(value) {
      if (!clipboard) throw new Error("PRIVATE");
      copies.push(value);
      return this;
    }
    copy() {}
  }
  const refresh = bindConnectors(ui, {
    ZoTracer: { Research, Mcp, data: { ztoolkit: { Clipboard } } },
  });
  await refresh();
  const field = (name) => ui.byId("research-" + name);
  const row = (name = "Codex") =>
    field("agents").children.find((r) => r.children[0].textContent === name);
  const external = (name = "Codex") =>
    ui
      .byId("mcp-clients")
      .children.find((r) => r.children[0].textContent === name);
  const actions = (name) => row(name).children[3].children;
  const primary = (name) => actions(name)[0];
  const menu = (label, name) =>
    actions(name)
      .at(-1)
      .children[1].children.find((b) => b.textContent === label);
  const copy = () => {
    const label = state.paired.includes("codex")
      ? "Copy setup prompt"
      : "Pair and copy setup prompt";
    assert.equal(primary().textContent, label);
    assert.equal(primary().attrs["aria-label"], "Codex · " + label);
    return primary().click();
  };
  return {
    state,
    ui,
    changes,
    copies,
    field,
    refresh,
    Research,
    Mcp,
    row,
    external,
    actions,
    primary,
    menu,
    copy,
  };
}

test("selecting an Agent only switches that card's details, and a refresh keeps both selections by client", async () => {
  const { ui, field, state, refresh, row, external, changes, copies } =
    await researchFixture();
  const cursor = agentIcon(ui, "research", "Cursor");
  const codex = agentIcon(ui, "research", "Codex");
  const thirdParty = agentIcon(ui, "mcp", "TRAE AI");
  assert.equal(codex.attrs["aria-pressed"], "true");
  assert.equal(cursor.attrs["aria-pressed"], "false");
  cursor.click();
  assert.equal(codex.attrs["aria-pressed"], "false");
  assert.equal(cursor.attrs["aria-pressed"], "true");
  assert.equal(external().hidden, false);
  thirdParty.click();
  assert.equal(thirdParty.attrs["aria-pressed"], "true");
  assert.equal(external().hidden, true);
  assert.equal(row("Cursor").tag, "div");
  assert.equal(row("Cursor").hidden, false);
  assert.equal(row().hidden, true);
  state.paired.push("cursor");
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "trae", lastReceived: 10 },
  ];
  await refresh(false);
  for (const [prefix, details, name] of [
    ["research", field("agents"), "Cursor"],
    ["mcp", ui.byId("mcp-clients"), "TRAE AI"],
  ]) {
    assert.equal(agentIcon(ui, prefix, name).attrs["aria-pressed"], "true");
    assert.deepEqual(
      details.children
        .filter((item) => !item.hidden)
        .map((item) => item.children[0].textContent),
      [name],
    );
  }
  assert.deepEqual(changes, []);
  assert.deepEqual(copies, []);
});

test("the selected agent pairs on request, copies without re-pairing and can revoke while off", async () => {
  const {
    field,
    ui,
    changes,
    copies,
    state,
    refresh,
    actions,
    primary,
    menu,
    copy,
    row,
    external,
  } = await researchFixture({ enabled: false });
  assert.equal(field("card").hidden, false);
  assert.doesNotMatch(
    fs.readFileSync("addon/content/activityLog.xhtml", "utf8"),
    /\sid="research-(?:updates|version)"/,
  );
  assert.equal(field("agents").children.length, 10);
  assert.equal(row("MCP proxy"), undefined);
  assert.ok(external("MCP proxy"));
  assert.equal(primary().disabled, true);
  assert.equal(menu("Revoke access"), undefined);
  for (const name of ["context", "write", "tracking"]) {
    assert.notEqual(field(name).hidden, true);
    assert.equal(field(name).disabled, true);
    await field(name).events.change();
  }
  assert.notEqual(field("tracking-label").hidden, true);
  assert.match(field("hint").textContent, /Enable ZoTracer MCP/);
  assert.equal(row().children[1].textContent, "Not paired");
  assert.equal(row().children[2].textContent, "—");
  assert.equal(row().children[1].attrs["data-label"], "Built-in MCP");
  assert.equal(row().children[2].hidden, true);
  assert.deepEqual(changes, []);
  field("enabled").checked = true;
  await field("enabled").events.change();
  assert.equal(primary().disabled, false);
  assert.equal(field("url").textContent, state.url);
  assert.equal(field("tracking").checked, true);
  assert.equal(field("tracking").disabled, false);
  assert.equal(field("hint").hidden, true);
  assert.equal(field("context").disabled, false);
  assert.equal(field("write").disabled, false);
  assert.equal(field("write").checked, false);
  assert.equal(field("context").checked, false);
  await copy();
  assert.deepEqual(changes, [
    ["enabled", true],
    ["pair", "codex"],
  ]);
  assert.deepEqual(copies, ["Setup codex"]);
  assert.equal(row().children[1].textContent, "Paired");
  assert.equal(row().children[2].textContent, "Waiting for first call");
  assert.equal(external().children[1].textContent, "Not connected");
  assert.equal(external().children[2].textContent, "—");
  assert.ok(menu("Revoke access"));
  assert.ok(ui.byId("mcp-prompt-status").textContent.includes("Codex"));
  await copy();
  assert.equal(copies[1], "Setup codex");
  assert.equal(changes.length, 2);
  const [more, panel] = actions().at(-1).children;
  more.click();
  assert.equal(panel.hidden, false);
  await menu("Copy third-party setup prompt").click();
  const { agentPrompt } = await import("../src/dashboard/agent-prompts.mjs");
  assert.equal(copies[2], agentPrompt("codex", "en"));
  state.last.codex = new Date(2026, 9, 25, 15, 26, 42).getTime();
  await refresh(false);
  assert.match(row().children[2].textContent, /:26/);
  assert.match(row().children[2].title, /:26:42/);
  assert.ok(menu("View activity"));
  assert.equal(ui.byId("mcp-enabled").checked, false);
  assert.equal(ui.byId("mcp-count").textContent, "0");
  assert.equal(row("TRAE AI").children[2].textContent, "—");
  assert.equal(menu("Revoke access", "TRAE AI"), undefined);
  field("enabled").checked = false;
  await field("enabled").events.change();
  assert.equal(menu("Revoke access").disabled, false);
  assert.equal(row().children[1].textContent, "Paired");
  assert.equal(primary().disabled, true);
  await primary().click();
  assert.equal(copies.length, 3);
  await menu("Revoke access").click();
  assert.equal(menu("Revoke access"), undefined);
  assert.equal(row().children[1].textContent, "Not paired");
  assert.equal(row().children[2].textContent, "—");
  assert.deepEqual(changes.slice(2), [
    ["enabled", false],
    ["revoke", "codex"],
  ]);
});

test("an incomplete revocation points to the saved pairing and local files without exposing errors", async () => {
  const { state, refresh, Research, field, menu } = await researchFixture();
  state.paired.push("codex");
  await refresh();
  Research.revoke = async () => {
    state.paired = [];
    throw Error("PRIVATE");
  };
  await menu("Revoke access").click();
  assert.equal(menu("Revoke access"), undefined);
  assert.match(field("error").textContent, /pairing.*local files/i);
  assert.doesNotMatch(field("error").textContent, /PRIVATE/);
});

test("paired agents sort by built-in calls independently of missing devices, old hooks and third-party receipts", async () => {
  const {
    field,
    ui,
    state,
    Mcp,
    row,
    external,
    menu,
    refresh,
    copy,
    copies,
    changes,
  } = await researchFixture();
  state.paired.push("codex", "trae", "cursor");
  state.last.codex = new Date(2026, 1, 1, 16, 35).getTime();
  state.last.cursor = state.last.codex + 60000;
  Mcp.isEnabled = () => true;
  Mcp.inspectTracking = async () => [
    { client: "codex", detected: true, managed: true, issue: "other-profile" },
    { client: "trae", detected: false },
    { client: "workbuddy", detected: false },
    { client: "cursor", detected: true },
    { client: "claude-code", detected: true, managed: true },
  ];
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "claude-code", lastReceived: state.last.cursor + 60000 },
  ];
  await refresh();
  const names = () =>
    field("agents").children.map((r) => r.children[0].textContent);
  assert.deepEqual(names().slice(0, 3), ["Cursor", "Codex", "TRAE AI"]);
  assert.equal(row().children[1].textContent, "Paired");
  assert.match(row().children[2].textContent, /:35/);
  assert.equal(external().children[1].textContent, "Other Zotero instance");
  assert.equal(external().children[2].hidden, true);
  assert.doesNotMatch(
    agentIcon(ui, "mcp", "Codex").title,
    /Previous connection/,
  );
  assert.equal(menu("Connect third-party tracking"), undefined);
  assert.equal(row("Claude Code").children[2].textContent, "—");
  assert.equal(
    external("Claude Code").children[1].textContent,
    "Activity received",
  );
  assert.equal(ui.byId("mcp-reported").textContent, "Reporting clients · 1");
  agentIcon(ui, "research", "Codex").click();
  await copy();
  assert.deepEqual(copies, ["Setup codex"]);
  assert.deepEqual(changes, []);
  const trae = row("TRAE AI");
  assert.equal(trae.children[1].textContent, "Paired");
  assert.equal(trae.children[2].textContent, "Waiting for first call");
  assert.ok(!trae.children[2].title);
  assert.equal(row("WorkBuddy"), undefined);
  const missing = field("missing-list");
  assert.equal(missing.hidden, true);
  assert.equal(field("missing-icons").hidden, true);
  assert.equal(field("missing-count").textContent, "1");
  assert.equal(missing.children[0].children[0].textContent, "WorkBuddy");
  field("show-missing").click();
  assert.equal(missing.hidden, false);
  assert.equal(field("missing-icons").hidden, false);
  assert.equal(ui.byId("mcp-missing-list").hidden, true);
  agentIcon(ui, "research", "WorkBuddy", true).click();
  assert.equal(missing.children[0].hidden, false);
  assert.equal(row().hidden, true);
  assert.deepEqual(changes, []);
  assert.deepEqual(copies, ["Setup codex"]);
  await missing.children[0].children[3].children[0].click();
  assert.deepEqual(changes, [["pair", "workbuddy"]]);
  assert.deepEqual(copies, ["Setup codex", "Setup workbuddy"]);
  assert.equal(row("WorkBuddy").children[1].textContent, "Paired");
  assert.equal(row("WorkBuddy").hidden, false);
  assert.equal(
    agentIcon(ui, "research", "WorkBuddy").attrs["aria-pressed"],
    "true",
  );
  assert.equal(field("missing-row").hidden, true);
  state.last.trae = state.last.cursor + 120000;
  await refresh(false);
  assert.equal(names()[0], "TRAE AI");
  const hidden = ui.byId("mcp-missing-list");
  const target = hidden.children.find(
    (r) => r.children[0].textContent === "TRAE AI",
  );
  let focused = false;
  target.focus = () => {
    focused = true;
  };
  agentIcon(ui, "research", "TRAE AI").click();
  menu("Manage third-party tracking", "TRAE AI").click();
  assert.equal(hidden.hidden, false);
  assert.equal(target.hidden, false);
  assert.equal(
    agentIcon(ui, "mcp", "TRAE AI", true).attrs["aria-pressed"],
    "true",
  );
  assert.equal(focused, true);
  assert.equal(field("missing-list").hidden, true);
});

test("the built-in menu selects the matching third-party Agent and connects only on explicit request", async () => {
  const { ui, external, actions, menu, changes, copies } =
    await researchFixture();
  const cursor = agentIcon(ui, "mcp", "Cursor");
  cursor.click();
  assert.equal(external().hidden, true);
  const [toggle] = actions().at(-1).children;
  const [other] = external().children[3].children.at(-1).children;
  assert.notEqual(toggle.attrs["aria-controls"], other.attrs["aria-controls"]);
  toggle.click();
  menu("Manage third-party tracking").click();
  assert.equal(cursor.attrs["aria-pressed"], "false");
  assert.equal(agentIcon(ui, "mcp", "Codex").attrs["aria-pressed"], "true");
  assert.equal(external().hidden, false);
  assert.deepEqual(changes, []);
  assert.deepEqual(copies, []);
  await menu("Connect third-party tracking").click();
  assert.deepEqual(changes, ["installed external hook"]);
  assert.deepEqual(copies, []);
});

test("a stale setup button cannot silently replace a revoked pairing", async () => {
  const { state, refresh, primary, copies, changes } = await researchFixture();
  state.paired.push("codex");
  await refresh();
  const stale = primary();
  assert.equal(stale.textContent, "Copy setup prompt");
  state.paired = [];
  await stale.click();
  assert.deepEqual(copies, []);
  assert.deepEqual(changes, []);
  assert.equal(primary().textContent, "Pair and copy setup prompt");
});

test("a failed third-party scan or history load leaves built-in setup and revocation available", async () => {
  for (const failScan of [true, false]) {
    const { ui, Mcp, refresh, copy, copies, menu, changes, row } =
      await researchFixture();
    const fail = async () => {
      throw new Error("PRIVATE");
    };
    if (failScan) Mcp.inspectTracking = fail;
    else ui.manager.getMcpConnectorStatus = fail;
    await refresh();
    assert.equal(ui.byId("mcp-count").textContent, "—");
    assert.equal(ui.byId("mcp-clients").children.length, 0);
    assert.equal(ui.byId("mcp-icons").children.length, 0);
    assert.equal(ui.byId("mcp-missing-icons").children.length, 0);
    assert.ok(agentIcon(ui, "research", "Codex"));
    assert.doesNotMatch(JSON.stringify(row()), /PRIVATE/);
    await copy();
    assert.deepEqual(copies, ["Setup codex"]);
    assert.equal(row().children[1].textContent, "Paired");
    await menu("Revoke access").click();
    assert.deepEqual(changes, [
      ["pair", "codex"],
      ["revoke", "codex"],
    ]);
  }
});

test("built-in permissions are explicit, independent and restored on errors", async () => {
  const {
    field,
    state,
    changes,
    refresh,
    Research,
    ui,
    copies,
    primary,
    menu,
    copy,
  } = await researchFixture({ clipboard: false });
  for (const name of ["tracking", "context", "write"]) {
    field(name).checked = !state[name];
    await field(name).events.change();
  }
  assert.deepEqual(changes, [
    ["tracking", false],
    ["context", true],
    ["write", true],
  ]);
  await copy();
  assert.equal(ui.byId("mcp-prompt-text").value, "Setup codex");
  assert.equal(ui.byId("mcp-prompt-text").hidden, false);
  assert.deepEqual(copies, []);
  Research.setPermission = async () => {
    throw new Error("PRIVATE");
  };
  field("write").checked = false;
  await field("write").events.change();
  assert.equal(field("write").checked, true);
  assert.equal(field("write").disabled, false);
  assert.ok(field("error").textContent);
  assert.doesNotMatch(field("error").textContent, /PRIVATE/);
  state.listening = false;
  await refresh();
  assert.equal(field("hint").hidden, false);
  assert.ok(field("hint").textContent);
  assert.equal(primary().disabled, true);
  assert.equal(menu("Revoke access").disabled, false);
  await menu("Revoke access").click();
  assert.equal(ui.byId("mcp-prompt-text").value, "");
  assert.equal(ui.byId("mcp-prompt-text").hidden, true);
});

test("built-in setup ignores stale results and never substitutes a third-party prompt after failure", async () => {
  const { ui, field, state, copies, Research, refresh, copy, primary, menu } =
    await researchFixture();
  const pending = Promise.withResolvers();
  state.paired.push("trae");
  await refresh();
  let calls = 0;
  Research.pair = () => {
    calls++;
    return pending.promise;
  };
  const pair = copy();
  assert.equal(primary().disabled, true);
  assert.equal(primary("TRAE AI").disabled, true);
  assert.equal(menu("Revoke access", "TRAE AI").disabled, true);
  await primary().click();
  assert.equal(calls, 1);
  ui.view = "overview";
  pending.resolve("Delayed prompt");
  await pair;
  assert.deepEqual(copies, []);
  assert.equal(ui.byId("mcp-prompt-text").value, "");
  ui.view = "connectors";
  state.paired.push("codex");
  await refresh();
  Research.instructions = async () => {
    throw new Error("PRIVATE");
  };
  await copy();
  assert.ok(field("error").textContent);
  assert.doesNotMatch(field("error").textContent, /PRIVATE/);
  assert.deepEqual(copies, []);
  assert.equal(ui.byId("mcp-prompt-text").value, "");
  assert.equal(primary().disabled, false);
});

test("clipboard failure offers the exact prompt for manual copy without exposing errors", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { agentPrompt } = await import("../src/dashboard/agent-prompts.mjs");
  const ui = fixture();
  const input = ui.byId("mcp-prompt-text");
  let selected = false;
  input.select = () => {
    selected = true;
  };
  class Clipboard {
    addText() {
      throw new Error("PRIVATE");
    }
  }
  const Mcp = { isEnabled: () => true, inspectTracking: async () => [] };
  const refresh = bindConnectors(ui, {
    ZoTracer: { Mcp, data: { ztoolkit: { Clipboard } } },
  });
  await refresh();
  const row = ui
    .byId("mcp-clients")
    .children.find((r) => r.children[0].textContent === "DeepSeek Harness");
  await row.children[3].children
    .find((b) => b.textContent === "Copy tracking prompt")
    .click();
  assert.equal(input.hidden, false);
  assert.equal(input.value, agentPrompt("deepseek-harness", "en"));
  assert.equal(selected, true);
  assert.match(ui.byId("mcp-prompt-status").textContent, /manually/);
  assert.doesNotMatch(ui.byId("mcp-prompt-status").textContent, /PRIVATE/);
});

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
  agentIcon(ui, "mcp", "Cursor").click();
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
  assert.equal(agentIcon(ui, "mcp", "Cursor").attrs["aria-pressed"], "true");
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
    /<html:details\b[^>]*id="mcp-advanced"[^>]*>([\s\S]*?)<\/html:details>/,
  );
  assert.ok(details);
  for (const id of [
    "mcp-copy",
    "mcp-guide",
    "mcp-manual-links",
    "mcp-kujenga",
    "mcp-kujenga-copy",
    "research-url",
  ])
    assert.ok(details[1].includes('id="' + id + '"'));
  assert.equal(html.match(/id="mcp-kujenga"/g).length, 1);
  assert.ok(
    html.indexOf('id="mcp-services"') < html.indexOf('id="mcp-advanced"'),
  );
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
  const menu = () =>
    ui.byId("mcp-clients").children[0].children[3].children.at(-1);
  const rename = () =>
    menu().children[1].children.find((b) => b.textContent === "Update name");
  assert.equal(updates, 0);
  assert.equal(menu().children[1].hidden, true);
  menu().children[0].click();
  assert.equal(menu().children[1].hidden, false);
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
    html.indexOf('id="mcp-advanced"'),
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
  const logo = agentIcon(ui, "mcp", "Codex");
  assert.match(logo.children[0].attrs.src, /codex\.svg$/);
  assert.equal(logo.attrs["aria-pressed"], "true");
  assert.equal(row.hidden, false);
  assert.match(row.children[2].textContent, /:35/);
  assert.doesNotMatch(row.children[2].textContent, /:42/);
  assert.equal(row.children[2].hidden, false);
  assert.equal(row.children[2].attrs["data-label"], undefined);
  assert.match(row.children[2].title, /Last third-party report.*:35:42/);
  assert.match(logo.attrs["aria-label"], /Last third-party report.*:35:42/);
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

function trackingRow(ui, id) {
  const item = ui
    .byId("mcp-services")
    .children.find((row) => row.id === "mcp-service-" + id);
  if (!item) return;
  const [label, installation, state, history, actions] = item.children;
  const [input, name] = label.children;
  return { item, input, name, installation, state, history, actions };
}

test("only detected active installations count toward tracking and scans never change saved switches", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { ui, receiver } = kujengaFixture();
  let enabled = true,
    scans = 0,
    receipt;
  const found = {
    beaver: "installed",
    cookjohn: "disabled",
    zotseek: "undetected",
    "54yyyu": "unknown",
    kujenga: "installed",
  };
  receiver.onReceipt = (fn) => {
    receipt = fn;
  };
  receiver.isEnabled = () => enabled;
  receiver.isServiceEnabled = (id) => id !== "kujenga";
  receiver.setServiceEnabled = () => assert.fail("unexpected preference write");
  receiver.inspectServices = async () => {
    scans++;
    return { ...found };
  };
  ui.manager.getMcpServiceStats = async () => [
    { service: "zotseek", calls: 12 },
  ];
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const count = () => ui.byId("mcp-services-count").textContent;
  const row = (id) => trackingRow(ui, id);
  await refresh();
  assert.equal(count(), "Detected 3 · Tracking 1");
  assert.equal(
    row("cookjohn").installation.textContent,
    "Installed, add-on disabled",
  );
  assert.equal(row("beaver").installation.textContent, "Installed");
  assert.equal(row("54yyyu").installation.textContent, "Installation unknown");
  assert.equal(row("zotseek").installation.textContent, "Not detected");
  assert.equal(row("zotseek").history.children[0].textContent, "12 calls");
  assert.equal(row("zotseek").input.checked, true);
  assert.equal(row("zotseek").input.disabled, false);
  assert.equal(row("kujenga").input.checked, false);
  assert.match(row("kujenga").state.textContent, /paused/i);
  assert.ok(
    row("beaver")
      .input.attrs["aria-describedby"].split(" ")
      .includes(row("beaver").installation.id),
  );

  const control = row("beaver").input;
  found.beaver = "undetected";
  receipt();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scans, 1);
  assert.equal(count(), "Detected 3 · Tracking 1");
  await refresh();
  assert.equal(scans, 2);
  assert.equal(count(), "Detected 2 · Tracking 0");
  assert.equal(row("beaver").input, control);
  assert.equal(control.checked, true);
  found.beaver = "installed";
  enabled = false;
  await refresh();
  assert.equal(count(), "Detected 3 · Tracking 0");
  assert.equal(control.checked, true);
  assert.equal(control.disabled, true);
  assert.equal(row("kujenga").input.checked, false);
});

test("installation checks handle failures and overlapping refreshes independently of history", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { ui, receiver } = kujengaFixture();
  receiver.isServiceEnabled = () => true;
  let resolveFirst;
  receiver.inspectServices = () =>
    new Promise((resolve) => {
      resolveFirst = resolve;
    });
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const count = () => ui.byId("mcp-services-count").textContent;
  const beaver = trackingRow(ui, "beaver");
  const old = refresh();
  assert.equal(beaver.installation.textContent, "Checking…");
  receiver.inspectServices = async () => ({
    beaver: "undetected",
    cookjohn: "PRIVATE",
  });
  await refresh();
  resolveFirst({ beaver: "installed" });
  await old;
  assert.equal(count(), "Detected 0 · Tracking 0");
  assert.equal(beaver.installation.textContent, "Not detected");
  assert.equal(
    trackingRow(ui, "cookjohn").installation.textContent,
    "Installation unknown",
  );
  ui.manager.getMcpConnectorStatus = async () => {
    throw Error("PRIVATE");
  };
  receiver.inspectServices = async () => ({ beaver: "installed" });
  await refresh();
  assert.equal(count(), "Detected 1 · Tracking 1");
  ui.manager.getMcpConnectorStatus = async () => [];
  ui.manager.getMcpServiceStats = async () => [{ service: "beaver", calls: 1 }];
  receiver.inspectServices = () => {
    throw Error("PRIVATE");
  };
  await refresh();
  assert.equal(count(), "Installation unknown");
  assert.equal(beaver.installation.textContent, "Installation unknown");
  assert.equal(beaver.history.children[0].textContent, "1 call");
  assert.doesNotMatch(JSON.stringify(ui.byId("mcp-services")), /PRIVATE/);
});

test("each third-party switch only saves that service and live receipts preserve its controls and history", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const { ui, receiver, copy } = kujengaFixture();
  const changed = [];
  const settings = new Map();
  let master = true,
    receipt,
    inspections = 0;
  receiver.isEnabled = () => master;
  receiver.inspectServices = async () => ({
    beaver: "installed",
    kujenga: "installed",
    cookjohn: "undetected",
    zotseek: "undetected",
    "54yyyu": "undetected",
  });
  receiver.isServiceEnabled = (id) => settings.get(id) ?? true;
  receiver.setServiceEnabled = async (id, enabled) => {
    settings.set(id, enabled);
    changed.push([id, enabled]);
  };
  receiver.setEnabled = async (value) => {
    master = value;
  };
  receiver.onReceipt = (fn) => {
    receipt = fn;
  };
  const inspect = receiver.inspectTracking;
  receiver.inspectTracking = () => {
    inspections++;
    return inspect();
  };
  const stats = [{ service: "kujenga", calls: 7, lastAt: Date.now() }];
  ui.manager.getMcpServiceStats = async () => stats;
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  for (const id of ["beaver", "54yyyu", "cookjohn", "kujenga", "zotseek"]) {
    const { input, name, actions } = trackingRow(ui, id);
    assert.equal(input.type, "checkbox");
    assert.equal(input.attrs.role, "switch");
    assert.ok(input.attrs["aria-label"].includes(name.textContent));
    assert.ok(input.attrs["aria-describedby"].split(" ").includes(actions.id));
    assert.equal(input.checked, true);
    assert.equal(input.disabled, false);
  }
  assert.equal(trackingRow(ui, "zotracer"), undefined);
  assert.deepEqual(changed, []);
  const { input, history, state } = trackingRow(ui, "kujenga");
  assert.equal(copy.disabled, false);
  input.checked = false;
  await input.events.change();
  assert.equal(input.checked, false);
  assert.equal(state.hidden, false);
  assert.match(state.textContent, /paused/i);
  assert.equal(
    ui.byId("mcp-services-count").textContent,
    "Detected 2 · Tracking 1",
  );
  assert.equal(history.children[0].textContent, "7 calls");
  assert.equal(copy.disabled, true);
  assert.equal(trackingRow(ui, "beaver").input.checked, true);
  assert.equal(master, true);
  assert.equal(ui.byId("mcp-local-enabled").checked, true);
  assert.equal(inspections, 1);
  assert.deepEqual(changed, [["kujenga", false]]);
  stats.push({ service: "beaver", calls: 1, lastAt: Date.now() });
  receipt();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(trackingRow(ui, "kujenga").input, input);
  assert.equal(input.checked, false);
  assert.equal(
    trackingRow(ui, "beaver").history.children[0].textContent,
    "1 call",
  );

  const toggle = ui.byId("mcp-enabled");
  toggle.checked = false;
  await toggle.events.change();
  assert.equal(input.disabled, true);
  assert.equal(trackingRow(ui, "beaver").input.disabled, true);
  assert.equal(ui.byId("mcp-service-master-off").hidden, false);
  input.checked = true;
  await input.events.change();
  assert.deepEqual(changed, [["kujenga", false]]);
  toggle.checked = true;
  await toggle.events.change();
  assert.equal(input.checked, false);
  assert.equal(input.disabled, false);
  assert.equal(trackingRow(ui, "beaver").input.checked, true);
  input.checked = true;
  await input.events.change();
  assert.equal(state.hidden, true);
  assert.equal(copy.disabled, false);
  assert.deepEqual(changed, [
    ["kujenga", false],
    ["kujenga", true],
  ]);
});

test("a failed per-service save rolls back, never exposes errors and cannot race a second write", async () => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  let reject,
    writes = 0;
  const receiver = {
    isEnabled: () => true,
    isServiceEnabled: () => true,
    setServiceEnabled: () =>
      new Promise((_, fail) => {
        reject = fail;
        writes++;
      }),
  };
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  await refresh();
  const { input, state } = trackingRow(ui, "beaver");
  input.checked = false;
  const save = input.events.change();
  await input.events.change();
  assert.equal(writes, 1);
  reject(new Error("PRIVATE"));
  await save;
  assert.equal(input.disabled, false);
  assert.equal(input.checked, true);
  assert.equal(state.hidden, false);
  assert.match(state.textContent, /Beaver/);
  assert.doesNotMatch(state.textContent, /PRIVATE/);
  assert.equal(trackingRow(ui, "cookjohn").state.hidden, true);
  assert.equal(ui.byId("mcp-enabled").checked, true);
  await refresh();
  assert.equal(writes, 1);
});

test("each card shows its own supported actions and service history regardless of pairing or receiver state", async () => {
  const { features } = await import("../src/dashboard/connector-features.mjs");
  const { serviceName } = await import("../src/dashboard/model.mjs");
  const { default: l10n } = await import("../src/dashboard/l10n.mjs");
  const { SERVICE_TOOLS } = require("../scripts/mcp-activity.cjs");
  const { ui, field, refresh } = await researchFixture({ enabled: false });
  const history = ui.byId("mcp-services");
  const builtin = field("history");
  const text = (node) =>
    [node.textContent, ...node.children.map(text)].join(" ");
  const lastAt = new Date(2026, 11, 22, 12, 35, 42).getTime();
  const rows = [{ service: "zotseek", calls: 2, lastAt }];
  ui.manager.getMcpServiceStats = async () => rows;
  await refresh();
  assert.equal(history.children.length, 5);
  assert.equal(
    ui.byId("mcp-services-count").textContent,
    "Installation unknown",
  );
  assert.equal(ui.byId("mcp-count").textContent, "0");
  assert.match(text(builtin), /No reports yet/);
  assert.match(text(history), /ZotSeek\s+Installation unknown\s+2 calls/);
  assert.equal(text(history).match(/No reports yet/g).length, 4);
  const service = (id) => trackingRow(ui, id)?.item;
  assert.equal(service("zotracer"), undefined);
  assert.match(
    trackingRow(ui, "zotseek").history.children.at(-1).title,
    /Last MCP report.*:35:42/,
  );
  assert.deepEqual(
    Object.keys(features).sort(),
    ["zotracer", "local", ...Object.keys(SERVICE_TOOLS)].sort(),
  );
  for (const [id, groups] of Object.entries(features)) {
    const container =
      id === "zotracer"
        ? field("actions")
        : id === "local"
          ? ui.byId("mcp-local-actions")
          : service(id);
    const [button, panel] = container.children.slice(-2);
    const tools = Object.values(groups).flat();
    const total = tools.length;
    const name = id === "local" ? l10n.t("mcp-local-title") : serviceName(id);
    if (service(id)) assert.equal(trackingRow(ui, id).name.textContent, name);
    assert.equal(button.textContent, l10n.t("mcp-feature-summary", { total }));
    assert.ok(button.attrs["aria-label"].includes(name));
    assert.equal(button.attrs["aria-expanded"], "false");
    assert.equal(button.attrs["aria-controls"], panel.id);
    assert.equal(panel.hidden, true);
    assert.equal(panel.children.length, 0);
    button.click();
    assert.equal(button.attrs["aria-expanded"], "true");
    assert.equal(panel.hidden, false);
    for (const { id: tool, route } of tools)
      assert.ok(text(panel).includes(route ?? tool), tool);
    for (const tier of ["research", "auxiliary", "none"]) {
      const count = tools.filter((tool) => tool.tier === tier).length;
      const label = l10n.t("mcp-feature-" + tier) + " " + count;
      assert.equal(button.title.includes(label), count > 0, id + " " + tier);
      assert.equal(
        text(panel.children[0]).includes(label),
        count > 0,
        id + " " + tier,
      );
    }
    button.click();
    assert.equal(panel.hidden, true);
  }
  rows.push({ service: "cookjohn", calls: 1, lastAt });
  rows.push({ service: "zotracer", calls: 3, lastAt: lastAt + 60000 });
  await refresh(false);
  assert.match(text(history), /cookjohn\s+Installation unknown\s+1 call/);
  assert.doesNotMatch(text(history), /ZoTracer|3 calls/);
  assert.match(text(builtin), /3 calls/);
  assert.match(builtin.children.at(-1).title, /:36:42/);
  assert.doesNotMatch(text(builtin), /No reports|1 call|2 calls/);
  ui.manager.getMcpServiceStats = async () => {
    throw new Error("PRIVATE");
  };
  await refresh();
  assert.match(ui.byId("mcp-services-caption").textContent, /unavailable/);
  assert.doesNotMatch(text(history), /PRIVATE|No reports|[123] calls?/);
  assert.equal(text(builtin).trim(), "—");
  assert.match(text(field("actions")), /Search/);
  assert.match(text(service("zotseek")), /Semantic search/);
  assert.equal(ui.byId("mcp-count").textContent, "0");
});

test("research and auxiliary history share a total but stay separate by connector", async () => {
  const { ui, field, refresh } = await researchFixture({ enabled: false });
  const lastAt = new Date(2026, 11, 22, 12, 35, 42).getTime();
  const rows = [
    { service: "beaver", calls: 6, auxiliary: 2, lastAt },
    { service: "zotracer", calls: 3, auxiliary: 3, lastAt },
    { service: "local-api", calls: 9, auxiliary: 1, lastAt },
    { service: "kujenga", calls: 1, lastAt },
  ];
  let options;
  ui.manager.getMcpServiceStats = async (args) => {
    options = args;
    return rows;
  };
  await refresh();
  assert.equal(options.includeLocal, true);
  const local = ui.byId("mcp-local-actions").children[0];
  const beaver = trackingRow(ui, "beaver").history;
  const history = (node) => node.children.map((child) => child.textContent);
  assert.deepEqual(history(local), ["9 calls", "Research 8 · Auxiliary 1"]);
  assert.deepEqual(history(beaver).slice(0, 2), [
    "6 calls",
    "Research 4 · Auxiliary 2",
  ]);
  assert.deepEqual(history(field("history")).slice(0, 2), [
    "3 calls",
    "Research 0 · Auxiliary 3",
  ]);
  assert.equal(
    trackingRow(ui, "kujenga").history.children[0].title,
    "Research 1 · Auxiliary 0",
  );
  rows[0].calls++;
  rows[0].auxiliary++;
  await refresh(false);
  assert.deepEqual(history(beaver).slice(0, 2), [
    "7 calls",
    "Research 4 · Auxiliary 3",
  ]);
  ui.manager.getMcpServiceStats = async () => [];
  await refresh(false);
  for (const node of [beaver, local, field("history")])
    assert.deepEqual(history(node), ["No reports yet"]);
});

test("the unrecorded filter shows system operations without changing preferences", async () => {
  const { ui, changes } = await researchFixture({ enabled: false });
  const { item, actions } = trackingRow(ui, "54yyyu");
  actions.click();
  const [bar, ...body] = item.children.at(-1).children;
  const [all, research, auxiliary, none, names] = bar.children;
  assert.equal(none.children.at(-1).textContent, "Not recorded 5");
  none.click();
  assert.equal(none.attrs["aria-pressed"], "true");
  assert.match(body.at(-1).textContent, /System checks/);
  for (const other of [all, research, auxiliary, names])
    assert.equal(other.attrs["aria-pressed"], "false");
  const rows = body
    .filter((n) => n.className === "mcp-feature-group")
    .flatMap((group) => group.children[1].children)
    .filter((row) => !row.hidden);
  assert.equal(rows.length, 5);
  assert.ok(rows.every((row) => row.children[0].className === "feature-none"));
  assert.ok(
    rows.some((row) => row.title.includes("zotero_update_search_database")),
  );
  assert.deepEqual(changes, []);
});

test("feature filters, identifiers and expansion survive receipts without touching agent access", async () => {
  const { ui, changes, copies, refresh } = await researchFixture({
    enabled: false,
  });
  const { item, actions: button } = trackingRow(ui, "beaver");
  const panel = item.children.at(-1);
  button.click();
  const [bar, ...body] = panel.children;
  const [all, research, auxiliary, names] = bar.children.filter(
    (n) => n.tag === "button",
  );
  const groups = body.filter((n) => n.className === "mcp-feature-group");
  const rows = groups.flatMap((g) => g.children[1].children);
  const codes = rows.map((r) => r.children[1].children.at(-1));
  assert.equal(rows.length, 13);
  assert.ok(codes.every((c) => c.hidden));
  assert.match(rows.at(-1).title, /Auxiliary.*list_tags/);
  assert.match(rows.at(-1).title, /research statistics/);
  assert.equal(all.attrs["aria-pressed"], "true");
  research.click();
  names.click();
  assert.match(body.at(-1).textContent, /Counts toward research statistics/);
  assert.equal(research.attrs["aria-pressed"], "true");
  assert.equal(all.attrs["aria-pressed"], "false");
  assert.ok(groups.at(-1).hidden);
  assert.equal(rows.filter((r) => !r.hidden).length, 10);
  assert.ok(codes.every((c) => !c.hidden));
  assert.equal(codes[0].textContent, "search_by_topic");
  await refresh(false);
  await refresh();
  assert.equal(trackingRow(ui, "beaver").item.children.at(-1), panel);
  assert.equal(panel.hidden, false);
  assert.equal(research.attrs["aria-pressed"], "true");
  assert.equal(rows.filter((r) => !r.hidden).length, 10);
  assert.equal(names.attrs["aria-pressed"], "true");
  assert.equal(trackingRow(ui, "cookjohn").item.children.at(-1).hidden, true);
  button.click();
  button.click();
  auxiliary.click();
  assert.equal(auxiliary.attrs["aria-pressed"], "true");
  assert.match(body.at(-1).textContent, /without affecting research/);
  assert.equal(research.attrs["aria-pressed"], "false");
  assert.equal(groups.at(-1).hidden, false);
  assert.deepEqual(
    rows
      .filter((r) => !r.hidden)
      .map((r) => r.children[1].children.at(-1).textContent),
    ["list_libraries", "list_collections", "list_tags"],
  );
  all.click();
  assert.match(body.at(-1).textContent, /optional and legacy tools/);
  assert.ok(groups.every((g) => !g.hidden));
  assert.equal(rows.filter((r) => !r.hidden).length, 13);
  assert.deepEqual(changes, []);
  assert.deepEqual(copies, []);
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
  let disconnected, url;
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
  actions.children[0].click();
  assert.match(url, /mcp\.md#minimax-code$/);
  assert.equal(disconnected, undefined);
  const [toggle, panel] = actions.children.at(-1).children;
  toggle.click();
  await panel.children.find((b) => b.textContent === "Disconnect").click();
  assert.equal(disconnected, "minimax-code");
});

test("a stale managed hook needs explicit confirmation to move third-party reporting", async (t) => {
  const { bindConnectors } = await import(
    "../src/dashboard/mcp-connectors.mjs"
  );
  const ui = fixture();
  const changes = [],
    prompts = [];
  let accepted = false;
  const original = globalThis.window;
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  });
  globalThis.window = {
    confirm(text) {
      prompts.push(text);
      return accepted;
    },
  };
  const receiver = {
    isEnabled: () => true,
    inspectTracking: async () => [
      {
        client: "codex",
        detected: true,
        managed: true,
        matcherUpdate: true,
        nameUpdate: true,
        issue: "other-profile",
        delivery: { at: 30, error: "token" },
      },
    ],
    switchProfile: async (id) => changes.push(id),
  };
  ui.manager.getMcpConnectorStatus = async () => [
    {
      client: "codex",
      lastReceived: new Date(2026, 11, 27, 15, 18, 42).getTime(),
    },
  ];
  const refresh = bindConnectors(ui, { ZoTracer: { Mcp: receiver } });
  const row = () => ui.byId("mcp-clients").children[0].children;
  const action = () => row()[3].children[0];
  await refresh();
  assert.equal(row()[1].textContent, "Other Zotero instance");
  assert.equal(ui.byId("mcp-count").textContent, "0");
  assert.equal(row()[2].hidden, true);
  assert.match(row()[1].title, /Previous connection.*:18:42/);
  const logo = agentIcon(ui, "mcp", "Codex");
  assert.match(
    logo.title,
    /Other Zotero instance.*Previous connection.*:18:42/,
  );
  assert.equal(logo.attrs["aria-label"], logo.title);
  assert.equal(action().textContent, "Track here");
  assert.equal(row()[3].children[1].textContent, "Copy tracking prompt");
  const menu = row()[3].children.at(-1).children[1].children;
  assert.ok(menu.some((button) => button.textContent === "View activity"));
  assert.ok(!menu.some((button) => button.textContent === "Disconnect"));
  assert.deepEqual(prompts, []);
  await action().click();
  assert.match(prompts[0], /Codex.*previous instance.*trust/);
  assert.deepEqual(changes, []);
  accepted = true;
  await action().click();
  assert.deepEqual(changes, ["codex"]);
  receiver.switchProfile = async () => {
    throw new Error("private");
  };
  await action().click();
  assert.match(row()[1].children.at(-1).textContent, /Couldn’t complete/);
  delete receiver.switchProfile;
  await refresh();
  assert.equal(action().textContent, "Setup");
});

test("native setup previews conflicts without installing hooks or copying secrets, offers separate verification and guarded undo", async (t) => {
  const {
    Research,
    state,
    primary,
    actions,
    refresh,
    menu,
    copies,
    changes,
    field,
  } = await researchFixture();
  const win = global.window;
  t.after(() => {
    global.window = win;
  });
  const dialogs = [];
  let allow = false;
  global.window = {
    confirm: (message) => {
      dialogs.push(message);
      return allow;
    },
  };
  state.configurable = ["codex", "workbuddy"];
  state.undoable = [];
  Research.configure = async (client, confirm) => {
    if (
      !confirm({
        client,
        port: 23124,
        previousPort: 23119,
        previousTransport: "http",
        conflict: true,
        fields: ["url", "http_headers"],
        queryPorts: [23124],
        hookPort: 23119,
        dynamic: true,
        checkedAt: Date.now(),
        raw: "PRIVATE",
      })
    )
      return "cancelled";
    changes.push(["configure", client]);
    state.paired.push(client);
    state.undoable.push(client);
    return "applied";
  };
  Research.verification = () => "Verification only";
  Research.undoConfiguration = async (client) => {
    changes.push(["undo", client]);
    state.paired = [];
    state.undoable = [];
  };
  await refresh();
  assert.equal(primary().textContent, "Preview setup");
  assert.equal(primary("WorkBuddy").textContent, "Preview setup");
  assert.equal(primary("Cursor").textContent, "Pair and copy setup prompt");
  assert.equal(actions().length, 2);
  assert.ok(menu("Copy manual setup prompt"));
  await primary().click();
  assert.deepEqual(changes, []);
  assert.deepEqual(copies, []);
  assert.match(dialogs[0], /23124/);
  assert.match(dialogs[0], /23119/);
  assert.match(dialogs[0], /Replace.*zotracer/);
  assert.match(dialogs[0], /Routed at call time/);
  assert.match(dialogs[0], /Different ports/);
  assert.match(dialogs[0], /http_headers/);
  assert.doesNotMatch(dialogs[0], /PRIVATE/);
  allow = true;
  await primary().click();
  assert.deepEqual(changes, [["configure", "codex"]]);
  assert.deepEqual(copies, []);
  assert.match(field("feedback").textContent, /Reopen/);
  assert.match(field("feedback").textContent, /MCP settings.*trust/i);
  const [preview, verify, more] = actions();
  assert.equal(preview.textContent, "Preview setup");
  assert.equal(verify.textContent, "Copy verification prompt");
  assert.equal(verify.attrs["aria-label"], "Codex · Copy verification prompt");
  assert.equal(more.className, "mcp-more");
  assert.equal(menu("Copy verification prompt"), undefined);
  await verify.click();
  assert.deepEqual(copies, ["Verification only"]);
  allow = false;
  await menu("Undo setup").click();
  assert.equal(changes.length, 1);
  allow = true;
  await menu("Undo setup").click();
  assert.match(dialogs.at(-1), /revoked/);
  assert.deepEqual(changes.at(-1), ["undo", "codex"]);
  assert.equal(menu("Undo setup"), undefined);
  assert.equal(actions().length, 2);
  Research.configure = async () => {
    throw Error("PRIVATE");
  };
  await primary().click();
  assert.match(field("error").textContent, /Setup stopped/);
  assert.doesNotMatch(field("error").textContent, /PRIVATE/);
});

test("WorkBuddy verification stays separate from setup and follows service availability", async () => {
  const { Research, state, actions, refresh, menu, copies, changes, ui } =
    await researchFixture();
  state.configurable = ["codex", "workbuddy"];
  state.paired = ["workbuddy", "cursor"];
  Research.configure = () => assert.fail("verification must not configure");
  Research.verification = (client) => "Verify " + client;
  await refresh();
  const verify = () => actions("WorkBuddy")[1];
  assert.equal(
    verify().attrs["aria-label"],
    "WorkBuddy · Copy verification prompt",
  );
  assert.equal(menu("Copy verification prompt", "WorkBuddy"), undefined);
  assert.ok(menu("Copy manual setup prompt", "WorkBuddy"));
  assert.equal(actions("Cursor").length, 2);
  assert.equal(actions("Codex").length, 2);
  await verify().click();
  assert.deepEqual(copies, ["Verify workbuddy"]);
  assert.match(ui.byId("mcp-prompt-status").textContent, /WorkBuddy/);
  for (const key of ["listening", "enabled"]) {
    state[key] = false;
    await refresh();
    assert.equal(verify().disabled, true);
    await verify().click();
    state[key] = true;
  }
  assert.deepEqual(copies, ["Verify workbuddy"]);
  assert.deepEqual(changes, []);
});

test("built-in activity stays visible without a diagnostics panel", async () => {
  const { state, Research, refresh, row, actions } = await researchFixture();
  state.paired.push("codex");
  state.configurable = ["codex"];
  Research.configure = async () => {};
  state.tracking = false;
  state.diagnostics = {
    codex: { authenticatedAt: 123456, listedAt: 123457, calledAt: 123458 },
  };
  await refresh();
  const hasPanel = () => row().children.some((node) => node.tag === "details");
  assert.equal(hasPanel(), false);
  assert.equal(row().children[1].textContent, "Paired");
  assert.equal(row().children[2].textContent, "No recorded activity");
  assert.equal(actions()[0].textContent, "Preview setup");
  assert.equal(actions()[1].textContent, "Copy verification prompt");
  state.last.codex = 123459;
  await refresh();
  assert.equal(hasPanel(), false);
  assert.match(row().children[2].title, /^Last activity recorded · /);
});

test("a recent WorkBuddy skip remains distinct from both recovery and last delivery failure", async () => {
  const { Mcp, ui, external, refresh } = await researchFixture();
  Mcp.isEnabled = () => true;
  Mcp.inspectTracking = async () => [
    {
      client: "workbuddy",
      managed: true,
      detected: true,
      since: 10,
      delivery: { at: 30, error: "network", port: 23124 },
      skip: { at: 40, reason: "oversize" },
    },
  ];
  ui.manager.getMcpConnectorStatus = async () => [
    { client: "workbuddy", lastReceived: 50 },
  ];
  await refresh();
  const status = external("WorkBuddy").children[1];
  assert.equal(status.textContent, "Activity received");
  const notes = status.children.map((node) => node.textContent).join(" ");
  assert.match(notes, /Last delivery failure.*23124/);
  assert.match(notes, /Last skip.*Oversized/);
});

test("a Beaver login skip explains why the connector is still waiting for a successful call", async () => {
  const { Mcp, external, refresh } = await researchFixture();
  const device = {
    client: "codex",
    managed: true,
    detected: true,
    since: 10,
    skip: { at: 20, reason: "beaver-login", content: "PRIVATE" },
  };
  Mcp.isEnabled = () => true;
  Mcp.inspectTracking = async () => [device];
  await refresh();
  const status = external().children[1];
  assert.equal(status.textContent, "Waiting for a call");
  assert.equal(external().children[2].textContent, "—");
  const notes = status.children.map((node) => node.textContent).join(" ");
  assert.match(
    notes,
    /Last skip.*Beaver requires sign-in.*not recorded as successful/,
  );
  assert.doesNotMatch(notes, /PRIVATE/);
  device.since = 21;
  await refresh();
  assert.equal(external().children[1].children.length, 0);
});
