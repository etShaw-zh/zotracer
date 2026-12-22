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
function panel(view) {
  const nodes = new Map(),
    actions = [];
  const make = (tag, className = "", text = "") => ({
    tag,
    className,
    children: [],
    attrs: {},
    textContent: text,
    value: "",
    events: {},
    hidden: false,
    dataset: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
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
      return this.events.click?.();
    },
    focus() {
      ui.focused = this;
    },
  });
  const ui = {
    view,
    node: make,
    icon: () => make("svg"),
    number: String,
    byId(id) {
      if (!nodes.has(id)) nodes.set(id, make("div"));
      return nodes.get(id);
    },
  };
  const walk = (node) =>
    node.hidden ? [] : [node, ...node.children.flatMap(walk)];
  const visible = () =>
    [ui.byId(view + "-toolbar"), ui.byId(view + "-inventory")].flatMap(walk);
  const find = (cls) =>
    visible().find((n) => n.className.split(" ").includes(cls));
  const text = () =>
    visible()
      .map((n) => [n.textContent, n.title, n.attrs["aria-label"]].join(" "))
      .join(" ");
  const api = {
    scan: async (kind) => {
      actions.push(kind);
      return data;
    },
    view: async (kind, refresh) => {
      actions.push(refresh ? "refresh" : "view");
      return data;
    },
    setChoice: (...args) => actions.push(args),
    scope: () =>
      clients.map((c) => ({ client: c.client, enabled: true, extra: [] })),
    saveScope: (...args) => actions.push(args),
  };
  return { ui, api, find, actions, text, visible };
}
test("opening, filtering, expanding, rescanning and browsing never save scope or start a hook", async () => {
  const { bindToolList } = await tools();
  for (const kind of ["skills", "connectors"]) {
    const { ui, api, actions, text, find } = panel(kind);
    const list = bindToolList(ui, api, kind);
    await list.enter();
    assert.match(text(), /Access denied/);
    assert.equal(
      find("tool-agent").attrs["aria-label"].includes("Index"),
      true,
    );
    find("tool-agent").click();
    assert.match(text(), /Project/);
    const input = find("tool-search-input");
    input.value = "absent on every agent";
    input.events.input();
    assert.match(text(), /No matches/);
    assert.match(text(), /Access denied/);
    input.value = "papers";
    input.events.input();
    await find("tool-rescan").click();
    assert.match(text(), /Project/);
    assert.equal(input.value, "papers");
    assert.deepEqual(actions, [kind, kind]);
    find("tool-discover").click();
    assert.match(text(), /Curated index/);
    await find("tool-rescan").click();
    assert.deepEqual(actions, [kind, kind, "refresh"]);
    find("tool-mine").click();
    assert.equal(input.value, "papers");
    find("tool-manage").click();
    assert.deepEqual(actions, [kind, kind, "refresh"]);
    if (kind === "skills") {
      await find("tool-exclude").click();
      assert.deepEqual(actions.at(-2), ["one", "exclude"]);
    }
  }
});
test("failed and cancelled scans suppress stale data and raw errors", async () => {
  const { bindToolList } = await tools();
  const { ui, api, text, find } = panel("skills");
  const pending = Promise.withResolvers();
  api.scan = () => pending.promise;
  const list = bindToolList(ui, api, "skills");
  const first = list.enter();
  assert.equal(find("tool-rescan").disabled, true);
  list.leave();
  api.scan = async () => ({ ...data, local: [] });
  await list.enter();
  pending.resolve(data);
  await first;
  assert.doesNotMatch(text(), /Search papers/);
  api.scan = async () => {
    throw new Error("PRIVATE");
  };
  await find("tool-rescan").click();
  assert.doesNotMatch(text(), /PRIVATE/);
  assert.match(text(), /Scan failed/);
});

test("dashboard wires a passive inventory above independent, collapsed tracking controls", async () => {
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  for (const kind of ["connectors", "skills"]) {
    assert.ok(html.includes('id="' + kind + '-toolbar"'));
    assert.ok(html.includes('id="' + kind + '-inventory"'));
  }
  assert.doesNotMatch(html, /skills-empty/);
  assert.match(
    html,
    /<html:details id="mcp-tracking"[^>]*>[\s\S]*id="mcp-refresh"[\s\S]*id="mcp-local-enabled"[\s\S]*id="mcp-enabled"/,
  );
  assert.ok(
    fs
      .readFileSync("src/hooks.ts", "utf8")
      .includes("plugin.Tools = new ToolInventory("),
  );
  assert.ok(
    fs
      .readFileSync("src/styles/dashboard.css", "utf8")
      .includes("tool-list.css"),
  );
  const { attach } = await import("../src/dashboard/skills.mjs");
  const { ui, api, actions } = panel("skills");
  const events = {};
  attach(
    ui,
    { ZoTracer: { Tools: api } },
    {
      addEventListener: (k, v) => {
        events[k] = v;
      },
    },
  );
  await ui.activateTools("skills");
  ui.view = "connectors";
  await ui.activateTools("connectors");
  assert.deepEqual(actions, ["skills", "connectors"]);
  assert.equal(ui.toolTab(), "mine");
  events.unload();
});

test("row disclosure works independently of icon color, hover or an agent selection", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, visible, text } = panel("connectors");
  const list = bindToolList(ui, api, "connectors");
  await list.enter();
  assert.match(text(), /Configured · untested/);
  const arrow = find("tool-arrow");
  assert.equal(arrow.tag, "button");
  arrow.click();
  assert.match(text(), /Project/);
  find("tool-agent").click();
  find("tool-main").click();
  assert.equal(find("tool-main").attrs["aria-expanded"], "false");
  assert.equal(
    visible().some((el) => el.className === "tool-details"),
    false,
  );
});

test("re-entering a tool uses the latest shared agent switches without losing an extra folder draft", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, visible } = panel("skills");
  let enabled = true;
  api.scope = () => [{ client: "codex", enabled, extra: [] }];
  const list = bindToolList(ui, api, "skills");
  await list.enter();
  find("tool-manage").click();
  const field = (tag) =>
    visible().find((el) => el.tag === tag && el !== find("tool-search-input"));
  field("textarea").value = "/draft";
  list.leave();
  enabled = false;
  await list.enter();
  assert.equal(field("input").checked, false);
  assert.equal(field("textarea").disabled, true);
  assert.equal(field("textarea").value, "/draft");
});
test("saving a narrower scope cannot race with a scan of the previous scope", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, actions } = panel("connectors");
  const list = bindToolList(ui, api, "connectors");
  await list.enter();
  find("tool-manage").click();
  const pending = Promise.withResolvers();
  api.scan = () => pending.promise;
  const work = find("tool-rescan").click();
  assert.equal(find("primary").disabled, true);
  await find("primary").click();
  assert.deepEqual(actions, ["connectors"]);
  pending.resolve(data);
  await work;
  assert.equal(find("primary").disabled, false);
});
test("a slow catalog refresh never blocks a local rescan", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, actions } = panel("skills");
  const list = bindToolList(ui, api, "skills");
  await list.enter();
  const pending = Promise.withResolvers();
  api.view = () => pending.promise;
  find("tool-discover").click();
  const work = find("tool-rescan").click();
  find("tool-mine").click();
  assert.equal(find("tool-rescan").disabled, false);
  await find("tool-rescan").click();
  assert.deepEqual(actions, ["skills", "skills"]);
  pending.resolve(data);
  await work;
});

test("keyboard scope edits restore focus to a row or to scope when filtered out", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find } = panel("skills");
  const list = bindToolList(ui, api, "skills");
  await list.enter();
  find("tool-manage").click();
  find("tool-exclude").focus();
  await find("tool-exclude").click();
  assert.equal(ui.focused === find("tool-main"), true);
  api.view = async () => ({ ...data, local: [] });
  find("tool-exclude").focus();
  await find("tool-exclude").click();
  assert.equal(ui.focused === find("tool-manage"), true);
});

test("large inventories render in batches and search still reaches the last record", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, text, visible } = panel("skills");
  api.scan = async () => ({
    ...data,
    local: Array.from({ length: 140 }, (_, i) => ({
      ...local[0],
      id: String(i),
      name: "Topic " + i,
    })),
  });
  await bindToolList(ui, api, "skills").enter();
  const size = () =>
    visible().filter((el) => el.className === "tool-main").length;
  const first = size();
  assert.ok(first > 0 && first < 140);
  find("tool-more").click();
  assert.ok(size() > first);
  const input = find("tool-search-input");
  input.value = "topic 139";
  input.events.input();
  assert.match(text(), /Topic 139/);
  assert.equal(size(), 1);
});

test("both pages inspect real temporary files twice without writes, secrets, logs or network activity", async (t) => {
  const { attach } = await import("../src/dashboard/skills.mjs");
  const { loadTS } = require("./helpers/sqlite.cjs");
  const path = require("node:path");
  const { webcrypto } = require("node:crypto");
  const { TextEncoder, TextDecoder } = require("node:util");
  const home = fs.realpathSync(
    fs.mkdtempSync(path.join(require("node:os").tmpdir(), "zt-s4-")),
  );
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const at = (name) => path.join(home, name);
  function put(file, value) {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), value);
  }
  put(
    ".codex/config.toml",
    '[mcp_servers.local]\ncommand="PRIVATE"\nargs=["--token","PRIVATE"]\n[mcp_servers.local.env]\nAPI_KEY="PRIVATE"',
  );
  put(
    ".claude.json",
    '{"mcpServers":{"paper":{"type":"http","url":"https://PRIVATE:PRIVATE@example.com"}}}',
  );
  put(
    ".codex/skills/references/SKILL.md",
    "---\nname: citations\ndescription: Zotero library\n---\nPRIVATE",
  );
  put(
    ".claude/skills/music/SKILL.md",
    "---\nname: music\ndescription: concert\n---",
  );
  fs.symlinkSync(
    at(".codex/skills/references"),
    at(".claude/skills/ref"),
    "junction",
  );
  const snapshot = () =>
    fs.readdirSync(home, { recursive: true }).map((name) => {
      const stat = fs.lstatSync(at(name));
      return [
        name,
        stat.mtimeMs,
        stat.isFile() ? fs.readFileSync(at(name), "utf8") : "",
      ];
    });
  const before = snapshot();
  const effects = [];
  const record = (...args) => effects.push(args);
  const allowed = (file) => file.startsWith(home + path.sep);
  const io = {
    exists: async (file) => allowed(file) && fs.existsSync(file),
    read: async (file, { maxBytes }) =>
      fs.readFileSync(file).subarray(0, maxBytes),
    stat: async (file) => ({
      type: fs.statSync(file).isDirectory() ? "directory" : "regular",
      size: fs.statSync(file).size,
    }),
    readUTF8: async (file) => fs.readFileSync(file, "utf8"),
    getChildren: async (file) =>
      fs.readdirSync(file).map((name) => path.join(file, name)),
    writeUTF8: record,
    move: record,
    makeDirectory: record,
    remove: record,
  };
  const Zotero = {
    getMainWindow: () => ({
      IOUtils: io,
      PathUtils: path,
      TextEncoder,
      TextDecoder,
      crypto: webcrypto,
    }),
    File: {
      pathToFile: (file) => ({
        path: file,
        normalize() {
          this.path = fs.realpathSync(file);
        },
        exists: () => fs.existsSync(file),
        isSymlink: () => fs.lstatSync(file).isSymbolicLink(),
      }),
    },
    Prefs: { get: () => undefined, set: record },
    ZoTracer: {
      Mcp: { clientStates: record, connect: record, copyToken: record },
    },
  };
  const getService = () => ({
    get: (key) => ({ path: key === "Home" ? home : at("profile") }),
  });
  const Components = {
    classes: {
      "@mozilla.org/file/directory_service;1": { getService },
      "@mozilla.org/process/environment;1": {
        getService: () => ({ get: () => "" }),
      },
    },
    interfaces: {},
  };
  const { ToolInventory } = loadTS("src/modules/agents/inventory.ts", {
    Zotero,
    Components,
    console: { log: record, warn: record, error: record },
    ztoolkit: { log: record },
    fetch: record,
  });
  Zotero.ZoTracer.Tools = new ToolInventory();
  for (const kind of ["connectors", "skills"]) {
    const { ui, find, text } = panel(kind);
    ui.refreshConnectors = record;
    attach(ui, Zotero, { addEventListener() {} });
    await ui.activateTools(kind);
    for (let i = 0; i < 2; i++) {
      if (i) await find("tool-rescan").click();
      assert.match(text(), kind === "skills" ? /citations/ : /paper/);
      assert.match(text(), kind === "skills" ? /Shared/ : /Configured/);
      assert.doesNotMatch(text(), /PRIVATE|music|API_KEY|example.com|zt-s4-/);
      assert.deepEqual(effects, []);
      assert.deepEqual(snapshot(), before);
    }
  }
});

test("Discover distinguishes missing and empty snapshots, task IDs and status warnings", async () => {
  const { bindToolList, filterTools } = await tools();
  const { ui, api, find, text } = panel("skills");
  const list = bindToolList(ui, api, "skills");
  let snapshot = {
    ...data,
    unavailable: true,
    catalog: [],
    local: [
      { ...local[0], status: "withdrawn", statusReason: "Owner request" },
    ],
  };
  api.scan = api.view = async () => snapshot;
  await list.enter();
  assert.match(text(), /Withdrawn/);
  assert.match(text(), /Owner request/);
  find("tool-discover").click();
  assert.match(text(), /no local copy/);
  snapshot = { ...snapshot, unavailable: false };
  await find("tool-rescan").click();
  assert.match(text(), /No recommendations yet/);
  snapshot = {
    ...data,
    catalog: [
      {
        ...catalog[0],
        status: "degraded",
        statusReason: "API restrictions",
        affected: "Search",
        tasks: [
          { id: "review", label: "Reading" },
          { id: "ref", label: "Bibliography" },
        ],
      },
    ],
  };
  await find("tool-rescan").click();
  assert.match(text(), /Partially restricted/);
  assert.match(text(), /API restrictions/);
  assert.equal(
    filterTools(snapshot, { discover: true, category: "ref" }).rows.length,
    1,
  );
  assert.equal(
    filterTools(snapshot, { discover: true, category: "missing" }).rows.length,
    0,
  );
  assert.equal(find("tool-category").children.length, 3);
  find("tool-main").click();
  assert.match(text(), /Affected scope · Search/);
});

test("Discover listens only while visible and reprojects updates without a rescan", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, actions } = panel("connectors");
  const list = bindToolList(ui, api, "connectors");
  const callbacks = [];
  api.checkCatalog = async () => {
    actions.push("enter");
  };
  api.onChange = (cb) => {
    callbacks.push(cb);
    return () => actions.push("off");
  };
  await list.enter();
  assert.deepEqual(actions, ["connectors"]);
  find("tool-discover").click();
  assert.deepEqual(actions, ["connectors", "enter"]);
  await callbacks[0]();
  assert.deepEqual(actions, ["connectors", "enter", "view"]);
  find("tool-mine").click();
  await callbacks[0]();
  assert.equal(actions.at(-1), "off");
  find("tool-discover").click();
  await callbacks[0]();
  assert.equal(actions.at(-1), "enter");
  list.leave();
  await callbacks[1]();
  assert.equal(actions.at(-1), "off");
  assert.equal(actions.filter((x) => x === "connectors").length, 1);
});

test("plugin switches and instance health stay distinct on both pages and in search", async () => {
  const { agentStatus, bindToolList, filterTools } = await tools();
  for (const kind of ["connectors", "skills"]) {
    const { ui, api, find, text } = panel(kind);
    const plugin = {
      name: "citation-pack",
      marketplace: "academic-market",
      version: "2.4.1",
      state: "disabled",
    };
    const copy = { client: "codex", scope: "plugin", name: "Review", plugin };
    const row = {
      ...local[0],
      instances: [copy],
      duplicate: kind === "skills",
    };
    const result = { ...data, local: [row] };
    assert.equal(agentStatus(kind, row, clients[0]), "plugin-disabled");
    assert.equal(
      agentStatus(
        kind,
        { ...row, instances: [copy, local[0].instances[0]] },
        clients[0],
      ),
      kind === "skills" ? "found" : "configured",
    );
    assert.equal(
      filterTools(result, { kind, search: "academic-market" }).rows.length,
      1,
    );
    api.scan = async () => result;
    await bindToolList(ui, api, kind).enter();
    assert.match(text(), /Plugin disabled/);
    assert.match(text(), /academic-market/);
    assert.equal(find("tool-marker").textContent, "–");
    assert.doesNotMatch(text(), /Configured/);
    find("tool-main").click();
    assert.match(text(), /citation-pack/);
    assert.match(text(), /2\.4\.1/);
    if (kind === "skills") {
      assert.match(text(), /Matching SKILL.md/);
      assert.match(text(), /Other files may differ/);
    }
    plugin.state = "unknown";
    await find("tool-rescan").click();
    assert.equal(find("tool-marker").textContent, "?");
    assert.match(text(), /Plugin status unknown/);
    plugin.state = "enabled";
    await find("tool-rescan").click();
    assert.equal(find("tool-marker").textContent, "✓");
    assert.match(text(), /Plugin enabled/);
    if (kind === "connectors") assert.match(text(), /Configured/);
    copy.disabled = true;
    await find("tool-rescan").click();
    assert.match(text(), /Plugin enabled/);
    assert.match(text(), /Disabled/);
    assert.equal(find("tool-marker").textContent, "–");
  }
});

test("an empty skills filter links to pending items without changing scope or losing filters", async () => {
  const { bindToolList } = await tools();
  const { ui, api, find, actions, text } = panel("skills");
  api.scan = async (kind) => {
    actions.push(kind);
    return {
      ...data,
      local: [
        { ...local[0], instances: [local[0].instances[0]] },
        { ...local[3], classification: "pending" },
      ],
    };
  };
  await bindToolList(ui, api, "skills").enter();
  assert.equal(find("tool-pending"), undefined);
  const agent = find("tool-filter");
  agent.value = "claude-code";
  agent.events.change();
  const input = find("tool-search-input");
  input.value = "absent";
  input.events.input();
  assert.equal(find("tool-pending"), undefined);
  input.value = "test";
  input.events.input();
  assert.match(text(), /View items needing review \(1\)/);
  find("tool-pending").click();
  assert.equal(find("tool-category").value, "pending");
  assert.equal(agent.value, "claude-code");
  assert.equal(input.value, "test");
  assert.ok(find("tool-include"));
  assert.equal(ui.focused, find("tool-main"));
  assert.deepEqual(actions, ["skills"]);
});
