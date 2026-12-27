const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bindSkills } = require("../src/dashboard/skills.mjs");

function find(root, style) {
  if (root.className?.split(" ").includes(style)) return root;
  for (const child of root.children) {
    const result = find(child, style);
    if (result) return result;
  }
}

const primary = "zotracer-research";
const other = "zotracer-example";
const clients = ["codex", "cursor", "claude-code", "trae", "gemini-cli"];
function entry(id, statuses) {
  return {
    id,
    name: { zh: "示例", en: "Example" },
    description: { zh: "测试", en: "Test description" },
    version: id === primary ? "1.0.0" : "",
    target: id === primary ? "1.1.0" : "2.0.0",
    agents: clients.map((client, i) => ({ client, status: statuses[i] })),
  };
}
function node(tag, className, textContent = "") {
  return {
    tag,
    className,
    get textContent() {
      return (
        textContent + this.children.map((child) => child.textContent).join("")
      );
    },
    set textContent(text) {
      this.children = [];
      textContent = text;
    },
    events: {},
    attrs: {},
    style: {},
    focus() {},
    removeAttribute(k) {
      delete this.attrs[k];
    },
    remove() {
      if (this.parent)
        this.parent.children = this.parent.children.filter(
          (child) => child !== this,
        );
      this.parent = null;
    },
    getBoundingClientRect() {
      return { top: 0, left: 0, bottom: 24, width: 80, height: 24 };
    },
    children: [],
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    append(...children) {
      for (const child of children) {
        child.remove();
        child.parent = this;
        this.children.push(child);
      }
    },
    replaceChildren(...children) {
      this.children = children;
    },
    addEventListener(k, fn) {
      this.events[k] = fn;
    },
  };
}
function fixture(t) {
  const original = global.window;
  const fields = new Map(),
    calls = [],
    prompts = [];
  let unload,
    stop = 0,
    opened = 0,
    refreshes = 0;
  global.window = {
    addEventListener(k, fn) {
      if (k === "unload") unload = fn;
    },
    confirm(text) {
      prompts.push(text);
      return false;
    },
  };
  t.after(() => {
    if (original === undefined) delete global.window;
    else global.window = original;
  });
  const doc = {
    ...node("document"),
    body: node("body"),
    defaultView: { ...node("window"), innerHeight: 768, innerWidth: 1024 },
  };
  const ui = {
    view: "skills",
    node,
    icon: () => node("svg"),
    byId(id) {
      if (!fields.has(id)) {
        const el = node("div");
        el.ownerDocument = doc;
        fields.set(id, el);
      }
      return fields.get(id);
    },
    switchView(view) {
      this.leaveSkills();
      this.view = view;
    },
    openComponentUpdates() {
      opened++;
    },
  };
  const catalog = {
    clients,
    skills: [
      entry(primary, [
        "available",
        "update",
        "existing",
        "modified",
        "installed",
      ]),
    ],
  };
  const folders = [];
  const service = {
    openSkillFolder: async (client, id) => {
      folders.push([client, id]);
    },
    skills: {
      list: async () => catalog,
      apply: async (action, pairs) => {
        calls.push({ action, pairs });
        return pairs.map((item) => ({ ...item, result: "done" }));
      },
    },
    updates: {
      checkSkills: async () => {
        refreshes++;
      },
      getState: () => ({}),
      subscribe() {
        return () => stop++;
      },
    },
  };
  const open = bindSkills(ui, { ZoTracer: { Research: service } });
  const field = (name) => ui.byId("skills-" + name);
  const batch = (name) => find(field("batch"), "skill-" + name);
  const card = (index = 0) => field("list").children[index];
  const logos = (index) => find(card(index), "skill-logos").children;
  const check = (index = 0) => card(index).children[0].children[0];
  const logo = (client, index = 0) => logos(index)[clients.indexOf(client)];
  const pressed = (client, index) => logo(client, index).attrs["aria-pressed"];
  const mode = () => field("mode").events.click();
  const menu = (client, index) => {
    const trigger = logo(client, index);
    trigger.events.contextmenu({
      type: "contextmenu",
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(trigger.attrs["aria-expanded"], "true");
    return find(doc.body, "skill-menu");
  };
  return {
    card,
    logos,
    logo,
    field,
    open,
    ui,
    folders,
    check,
    menu,
    batch,
    mode,
    pressed,
    fields,
    calls,
    prompts,
    service,
    catalog,
    status: () => ({ stop, opened, refreshes }),
    close: () => unload(),
  };
}
function select(input, checked = true) {
  input.checked = checked;
  input.events.change();
}

function target(client, id, version, installedVersion) {
  const pair = { client, id, version };
  if (installedVersion) pair.installedVersion = installedVersion;
  return pair;
}

function addSecond(catalog, statuses = clients.map(() => "available")) {
  const skill = entry(other, statuses);
  catalog.skills.push(skill);
  return skill;
}

test("opening Skills reads local state into cards without a second agent table", async (t) => {
  const { open, calls, card, field, fields, logo, batch, status, catalog } =
    fixture(t);
  catalog.skills[0].agents[1].version = "1.0.0";
  await open();
  assert.doesNotMatch(card().textContent, /Installed \d+\/\d+/);
  assert.match(logo("cursor").title, /v1\.0\.0/);
  assert.match(card().textContent, /v1\.1\.0/);
  assert.equal(field("selection").hidden, true);
  assert.equal(batch("install"), undefined);
  for (const id of ["rows", "targets", "agents-all", "agents"])
    assert.equal(fields.has("skills-" + id), false);
  field("settings").events.click();
  assert.deepEqual(status(), { stop: 0, opened: 1, refreshes: 0 });
  assert.deepEqual(calls, []);
});

test("outdated copies show their versions on the logos and can be updated together", async (t) => {
  const { open, card, catalog, mode, field, batch, calls, logos } = fixture(t);
  const skill = catalog.skills[0];
  skill.version = skill.target = "1.1.1";
  for (const agent of skill.agents) {
    agent.version = "1.1.0";
    agent.status = "update";
  }
  await open();
  assert.doesNotMatch(card().textContent, /Installed \d+\/\d+/);
  assert.equal(find(card(), "skill-protected"), undefined);
  for (const logo of logos())
    assert.match(logo.title, /Update available v1\.1\.0 → v1\.1\.1/);
  assert.ok(find(card(), "skill-update-all"));
  assert.equal(find(card(), "skill-install-all"), undefined);
  assert.equal(field("mode").hidden, false);
  mode();
  select(field("all"));
  await batch("update").events.click();
  assert.deepEqual(calls, [
    {
      action: "update",
      pairs: clients.map((client) => target(client, primary, "1.1.1", "1.1.0")),
    },
  ]);
});

test("protected copies are explained on the card without offering an empty bulk selection", async (t) => {
  const { open, card, catalog, field, menu, calls } = fixture(t);
  for (const agent of catalog.skills[0].agents) agent.status = "modified";
  await open();
  assert.match(card().textContent, /Modified.*Local files kept.*Copies · 5/);
  assert.equal(field("mode").hidden, true);
  assert.equal(find(card(), "skill-update-all"), undefined);
  assert.ok(find(menu("cursor"), "skill-folder"));
  assert.deepEqual(calls, []);
});

test("agent logos expose status, the primary action and optional menu in detection order", async (t) => {
  const { open, card, logos, calls, catalog } = fixture(t);
  addSecond(catalog, [
    "unsupported",
    "error",
    "modified",
    "error",
    "unsupported",
  ]);
  await open();
  const expected = [
    ["Codex", "Not installed", "Install"],
    ["Cursor", "Update available", "Remove"],
    ["Claude Code", "Manually installed", "Manage with ZoTracer"],
    ["TRAE AI", "Modified"],
    ["Gemini CLI", "Installed", "Remove"],
  ];
  assert.equal(find(card().children[0], "skill-logos"), undefined);
  const group = find(card(), "skill-logos");
  assert.equal(group.attrs.role, "group");
  assert.equal(group.attrs["aria-label"], "Research Notes");
  assert.equal(
    find(card(), "skill-install-all").textContent,
    "Install on all (1)",
  );
  assert.equal(
    find(card(), "skill-update-all").textContent,
    "Update on all (1)",
  );
  assert.equal(
    find(card(), "skill-remove-all").textContent,
    "Remove from all (2)",
  );
  assert.equal(logos().length, clients.length);
  for (const [index, logo] of logos().entries()) {
    const [name, status, action] = expected[index];
    assert.equal(logo.tag, "button");
    assert.equal(logo.type, "button");
    assert.equal(find(logo, "skill-logo"), logo);
    const icon = logo.children.find((child) => child.tag === "img");
    assert.equal(
      icon.attrs.src,
      "chrome://zotracer/content/icons/clients/" + clients[index] + ".svg",
    );
    for (const label of [logo.title, logo.attrs["aria-label"]])
      for (const part of [name, "Research Notes", status, action].filter(
        Boolean,
      ))
        assert.ok(label.includes(part), label + " missing " + part);
    assert.equal(logo.attrs["aria-haspopup"], index === 0 ? undefined : "menu");
    if (!action) {
      assert.equal(logo.attrs["aria-disabled"], "true");
      assert.equal(!!logo.disabled, false);
      await logo.events.click?.();
    }
  }
  assert.equal(logos(1).length, clients.length);
  for (const entry of [card(), card(1)]) {
    assert.equal(find(entry, "skill-coverage"), undefined);
    assert.equal(find(entry, "skill-recording"), undefined);
    assert.match(
      find(entry, "skill-protected").textContent,
      /Local files kept/,
    );
  }
  assert.equal(find(card(1), "skill-tools"), undefined);
  for (const logo of logos(1)) {
    assert.ok(logo.disabled || logo.attrs["aria-disabled"] === "true");
    await logo.events.click?.();
  }
  for (const action of ["install", "update", "remove"])
    assert.equal(find(card(1), "skill-" + action + "-all"), undefined);
  assert.deepEqual(calls, []);
});

test("clicking a logo only affects that skill and agent, even on cards sharing a client", async (t) => {
  const { open, logo, prompts, calls, catalog } = fixture(t);
  catalog.skills[0].agents[1].version = "0.8.0";
  catalog.skills[0].agents[2].version = "0.9.0";
  addSecond(catalog);
  await open();
  for (const client of ["cursor", "claude-code", "gemini-cli"])
    await logo(client).events.click();
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /Cursor · Research Notes/);
  assert.match(prompts[1], /Claude Code · Research Notes/);
  assert.match(prompts[2], /Gemini CLI · Research Notes/);
  for (const message of prompts) assert.doesNotMatch(message, /Example/);
  assert.deepEqual(calls, []);
  global.window.confirm = () => true;
  await logo("codex", 1).events.click();
  await logo("codex").events.click();
  await logo("cursor").events.click();
  await logo("cursor", 1).events.click();
  await logo("claude-code").events.click();
  await logo("gemini-cli").events.click();
  assert.deepEqual(calls, [
    { action: "install", pairs: [target("codex", other, "2.0.0")] },
    { action: "install", pairs: [target("codex", primary, "1.1.0")] },
    { action: "remove", pairs: [target("cursor", primary, "1.0.0", "0.8.0")] },
    { action: "install", pairs: [target("cursor", other, "2.0.0")] },
    {
      action: "adopt",
      pairs: [target("claude-code", primary, "1.0.0", "0.9.0")],
    },
    { action: "remove", pairs: [target("gemini-cli", primary, "1.0.0")] },
  ]);
});

test("normal card shortcuts install, update and confirm removal of eligible copies of that skill alone", async (t) => {
  const { open, card, prompts, calls, catalog } = fixture(t);
  const second = addSecond(catalog, [
    "available",
    "available",
    "installed",
    "existing",
    "update",
  ]);
  second.version = "1.8.0";
  second.agents[4].version = "1.7.0";
  await open();
  await find(card(1), "skill-install-all").events.click();
  assert.deepEqual(calls[0], {
    action: "install",
    pairs: ["codex", "cursor"].map((client) => target(client, other, "2.0.0")),
  });
  await find(card(1), "skill-update-all").events.click();
  assert.deepEqual(calls[1], {
    action: "update",
    pairs: [target("gemini-cli", other, "2.0.0", "1.7.0")],
  });
  const remove = find(card(1), "skill-remove-all");
  await remove.events.click();
  assert.equal(calls.length, 2);
  assert.match(prompts[0], /Claude Code · Example/);
  assert.match(prompts[0], /Gemini CLI · Example/);
  assert.doesNotMatch(prompts[0], /Research Notes|Codex|TRAE AI/);
  global.window.confirm = () => true;
  await remove.events.click();
  assert.deepEqual(calls[2], {
    action: "remove",
    pairs: [
      target("claude-code", other, "1.8.0"),
      target("gemini-cli", other, "1.8.0", "1.7.0"),
    ],
  });
});

test("bulk mode tracks exact logo pairs across cards, never their Cartesian product", async (t) => {
  const {
    open,
    field,
    calls,
    prompts,
    batch,
    mode,
    pressed,
    check,
    catalog,
    logo,
  } = fixture(t);
  catalog.skills[0].agents[1].status = "available";
  addSecond(catalog);
  await open();
  mode();
  assert.equal(field("selection").hidden, false);
  assert.equal(batch("install"), undefined);
  await logo("codex").events.click();
  await logo("cursor", 1).events.click();
  assert.equal(pressed("codex"), "true");
  assert.equal(pressed("cursor", 1), "true");
  assert.equal(pressed("codex", 1), "false");
  assert.equal(pressed("cursor"), "false");
  assert.equal(check().indeterminate, true);
  assert.equal(check(1).indeterminate, true);
  assert.equal(field("all").indeterminate, true);
  assert.deepEqual(calls, []);
  assert.deepEqual(prompts, []);
  assert.match(field("selected").textContent, /Selected agents 2 · Skills 2/);
  assert.equal(batch("install").textContent, "Install (Copies · 2)");
  await batch("install").events.click();
  assert.deepEqual(calls, [
    {
      action: "install",
      pairs: [
        target("codex", primary, "1.1.0"),
        target("cursor", other, "2.0.0"),
      ],
    },
  ]);
});

test("a bulk selection can toggle off a single copy without changing the same agent on another card", async (t) => {
  const { open, mode, pressed, logo, check, field, catalog, calls, batch } =
    fixture(t);
  addSecond(catalog);
  await open();
  mode();
  await logo("codex").events.click();
  await logo("codex", 1).events.click();
  assert.equal(batch("install").textContent, "Install (Copies · 2)");
  await logo("codex").events.click();
  assert.equal(pressed("codex"), "false");
  assert.equal(pressed("codex", 1), "true");
  assert.equal(check().indeterminate, false);
  assert.equal(check(1).indeterminate, true);
  mode();
  assert.equal(field("selection").hidden, true);
  mode();
  assert.equal(field("all").checked, false);
  assert.equal(field("all").indeterminate, false);
  assert.equal(pressed("codex", 1), "false");
  assert.deepEqual(calls, []);
});

test("per-card and global checkboxes include only actionable logos, even after refresh", async (t) => {
  const { open, mode, field, check, catalog, status, batch, calls, pressed } =
    fixture(t);
  await open();
  mode();
  select(check());
  assert.equal(field("all").checked, true);
  addSecond(catalog);
  await field("refresh").events.click();
  assert.equal(status().refreshes, 1);
  assert.equal(check(1).checked, false);
  assert.equal(field("all").indeterminate, true);
  assert.equal(pressed("codex", 1), "false");
  select(check(1));
  assert.equal(field("all").checked, true);
  select(check(), false);
  assert.equal(check(1).checked, true);
  assert.equal(batch("install").textContent, "Install (Copies · 5)");
  assert.equal(batch("update"), undefined);
  select(field("all"), false);
  assert.equal(batch("install"), undefined);
  select(field("all"));
  assert.match(field("selected").textContent, /Selected agents 5 · Skills 2/);
  assert.equal(batch("install").textContent, "Install (Copies · 6)");
  assert.equal(batch("update").textContent, "Update (Copies · 1)");
  assert.equal(batch("remove").textContent, "Remove (Copies · 2)");
  assert.equal(batch("adopt").textContent, "Manage with ZoTracer (Copies · 1)");
  assert.notEqual(pressed("trae"), "true");
  assert.equal(pressed("trae", 1), "true");
  await batch("install").events.click();
  assert.deepEqual(calls, [
    {
      action: "install",
      pairs: [
        target("codex", primary, "1.1.0"),
        ...clients.map((client) => target(client, other, "2.0.0")),
      ],
    },
  ]);
});

test("batch adoption and removal require separate confirmations and keep unrelated selections", async (t) => {
  const { open, calls, field, batch, prompts, mode, pressed, catalog } =
    fixture(t);
  catalog.skills[0].agents[2].version = "0.9.0";
  await open();
  mode();
  select(field("all"));
  await batch("remove").events.click();
  await batch("adopt").events.click();
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Cursor/);
  assert.doesNotMatch(prompts[0], /Claude Code/);
  assert.match(prompts[1], /Claude Code/);
  assert.doesNotMatch(prompts[1], /Cursor/);
  assert.equal(calls.length, 0);
  global.window.confirm = () => true;
  await batch("adopt").events.click();
  assert.deepEqual(calls[0], {
    action: "adopt",
    pairs: [target("claude-code", primary, "1.0.0", "0.9.0")],
  });
  assert.equal(pressed("cursor"), "true");
  assert.equal(pressed("claude-code"), "false");
  await batch("remove").events.click();
  assert.deepEqual(calls[1], {
    action: "remove",
    pairs: ["cursor", "gemini-cli"].map((client) =>
      target(client, primary, "1.0.0"),
    ),
  });
  assert.equal(pressed("codex"), "true");
});
test("a failed refresh preserves local controls, while a pending, stale or closed action cannot run twice", async (t) => {
  const { open, field, service, logo, calls, close, status, mode } = fixture(t);
  await open();
  service.updates.getState = () => ({ error: "network" });
  await field("refresh").events.click();
  assert.equal(field("feedback").attrs["data-error"], "true");
  assert.match(field("feedback").textContent, /Showing local skills/);
  const click = logo("codex").events.click;
  const pending = click();
  assert.equal(field("mode").disabled, true);
  mode();
  await click();
  await pending;
  await click();
  assert.equal(calls.length, 1);
  assert.equal(field("selection").hidden, true);
  close();
  await logo("codex").events.click();
  assert.equal(calls.length, 1);
  assert.equal(status().stop, 1);
});

test("a logo menu can reveal a protected folder or update one verified copy", async (t) => {
  const { open, menu, catalog, logo, folders, calls, prompts, field, service } =
    fixture(t);
  catalog.skills[0].agents[1].version = "0.8.0";
  const second = addSecond(catalog);
  second.agents[3].status = "modified";
  await open();
  assert.equal(logo("codex").events.contextmenu, undefined);
  const protectedMenu = menu("trae", 1);
  assert.equal(find(protectedMenu, "skill-remove"), undefined);
  assert.equal(find(protectedMenu, "skill-update"), undefined);
  await find(protectedMenu, "skill-folder").events.click();
  assert.deepEqual(folders, [["trae", other]]);
  service.openSkillFolder = async () => {
    throw new Error("private path");
  };
  await find(menu("gemini-cli"), "skill-folder").events.click();
  assert.match(field("feedback").textContent, /installation folder/i);
  assert.doesNotMatch(field("feedback").textContent, /private path/);
  assert.equal(calls.length, 0);
  const update = find(menu("cursor"), "skill-update");
  assert.match(update.textContent, /v1\.1\.0/);
  await update.events.click();
  assert.deepEqual(calls, [
    { action: "update", pairs: [target("cursor", primary, "1.1.0", "0.8.0")] },
  ]);
  assert.equal(prompts.length, 0);
});

test("switching modes drops old action handlers and hides immediate card actions in bulk mode", async (t) => {
  const { open, mode, card, logo, calls, prompts, pressed, field, check } =
    fixture(t);
  await open();
  assert.equal(card().children[0].tag, "div");
  assert.equal(
    card().children[0].children.some((child) => child.tag === "input"),
    false,
  );
  const install = logo("codex").events.click;
  const remove = find(card(), "skill-remove-all").events.click;
  mode();
  assert.equal(field("mode").attrs["aria-pressed"], "true");
  assert.equal(card().children[0].tag, "label");
  assert.equal(check().type, "checkbox");
  assert.match(check().attrs["aria-label"], /Research Notes/);
  assert.match(find(card(), "skill-protected").textContent, /Local files kept/);
  for (const style of [
    "skill-tools",
    "skill-coverage",
    "skill-recording",
    "skill-install-all",
    "skill-update-all",
    "skill-remove-all",
    "skill-try",
  ])
    assert.equal(find(card(), style), undefined);
  await install();
  await remove();
  await logo("trae").events.click();
  assert.notEqual(pressed("trae"), "true");
  const pick = logo("gemini-cli").events.click;
  await pick();
  assert.equal(pressed("gemini-cli"), "true");
  assert.equal(logo("gemini-cli").attrs["aria-haspopup"], undefined);
  mode();
  await pick();
  assert.equal(field("mode").attrs["aria-pressed"], "false");
  assert.deepEqual(calls, []);
  assert.deepEqual(prompts, []);
});

test("the read-only sample is opt-in, supports manual copying, and navigation clears copy and selection state", async (t) => {
  const { open, field, card, calls, ui, mode, logo, batch, pressed } =
    fixture(t);
  const clipboard = [];
  global.window.navigator = {
    clipboard: { writeText: async (text) => clipboard.push(text) },
  };
  await open();
  assert.equal(clipboard.length, 0);
  await find(card(), "skill-try").events.click();
  assert.match(clipboard[0], /read-only/i);
  assert.match(clipboard[0], /recently added/i);
  assert.match(field("copy-status").textContent, /copied/i);
  global.window.navigator = {};
  await find(card(), "skill-try").events.click();
  assert.equal(field("copy-text").hidden, false);
  assert.equal(field("copy-text").value, clipboard[0]);
  mode();
  assert.equal(field("copy-text").value, "");
  await logo("cursor").events.click();
  assert.equal(batch("install"), undefined);
  assert.ok(batch("update"));
  assert.ok(batch("remove"));
  assert.equal(batch("adopt"), undefined);
  field("connectors").events.click();
  assert.equal(ui.view, "connectors");
  assert.equal(field("copy-status").textContent, "");
  ui.view = "skills";
  await open();
  assert.equal(field("selection").hidden, true);
  mode();
  assert.equal(pressed("cursor"), "false");
  assert.deepEqual(calls, []);
});

function failOnce(service, failed, reason) {
  const apply = service.skills.apply;
  service.skills.apply = async (action, pairs) => {
    service.skills.apply = apply;
    return (await apply(action, pairs)).map((item) =>
      failed(item) ? { ...item, result: "failed", reason } : item,
    );
  };
}

test("retrying a card shortcut only repeats failed copies of that skill", async (t) => {
  const { open, catalog, card, service, field, calls } = fixture(t);
  addSecond(catalog);
  failOnce(service, (item) => item.client === "cursor", "io");
  await open();
  await find(card(1), "skill-install-all").events.click();
  assert.match(field("feedback").textContent, /Cursor · Example/);
  assert.equal(find(field("feedback"), "skill-installLocal"), undefined);
  assert.equal(field("selection").hidden, true);
  await find(field("feedback"), "skill-install").events.click();
  assert.deepEqual(calls[1], {
    action: "install",
    pairs: [target("cursor", other, "2.0.0")],
  });
  assert.equal(field("feedback").attrs["data-error"], "false");
  assert.equal(find(field("feedback"), "skill-recovery"), undefined);
});

test("a partial batch retains only the failed pairs and unrelated picks, even for the same client", async (t) => {
  const { open, field, calls, catalog, service, mode, pressed, batch, logo } =
    fixture(t);
  addSecond(catalog);
  failOnce(service, (item) => item.id === primary, "download");
  await open();
  mode();
  await logo("codex").events.click();
  await logo("codex", 1).events.click();
  await logo("cursor", 1).events.click();
  await logo("cursor").events.click();
  await batch("install").events.click();
  assert.equal(pressed("cursor", 1), "false");
  assert.equal(pressed("cursor"), "true");
  assert.equal(pressed("codex", 1), "false");
  assert.equal(pressed("codex"), "true");
  const feedback = field("feedback");
  assert.match(feedback.textContent, /Codex · Research Notes · Download/);
  assert.doesNotMatch(feedback.textContent, /Example/);
  assert.equal(calls[0].pairs.length, 3);
  assert.match(find(feedback, "skill-installLocal").textContent, /v1\.0\.0/);
  await find(feedback, "skill-install").events.click();
  assert.deepEqual(calls[1], {
    action: "install",
    pairs: [target("codex", primary, "1.1.0")],
  });
  assert.equal(pressed("codex"), "false");
  assert.equal(pressed("cursor"), "true");
  await batch("update").events.click();
  assert.deepEqual(calls[2], {
    action: "update",
    pairs: [target("cursor", primary, "1.1.0")],
  });
});

test("a user-requested offline installation never downgrades a previously installed copy", async (t) => {
  const { open, field, calls, service, card, logo } = fixture(t);
  await open();
  failOnce(service, () => true, "download");
  await find(card(), "skill-update-all").events.click();
  assert.equal(find(field("feedback"), "skill-installLocal"), undefined);
  failOnce(service, () => true, "download");
  await logo("codex").events.click();
  assert.equal(calls.length, 2);
  await find(field("feedback"), "skill-installLocal").events.click();
  assert.deepEqual(calls[2], {
    action: "installLocal",
    pairs: [target("codex", primary, "1.0.0")],
  });
});

test("retry controls disappear if a refresh finds a different release or changed local copy", async (t) => {
  const { open, field, calls, service, logo, catalog, card } = fixture(t);
  await open();
  const apply = service.skills.apply;
  service.skills.apply = async (action, pairs) => {
    if (action === "install") catalog.skills[0].target = "1.2.0";
    else catalog.skills[0].agents[1].version = "0.7.0";
    return (await apply(action, pairs)).map((item) => ({
      ...item,
      result: "failed",
      reason: "download",
    }));
  };
  await logo("codex").events.click();
  assert.match(field("feedback").textContent, /Download/);
  assert.equal(find(field("feedback"), "skill-recovery"), undefined);
  await find(card(), "skill-update-all").events.click();
  assert.equal(find(field("feedback"), "skill-recovery"), undefined);
  assert.equal(calls.length, 2);
});

test("leaving the page during a batch never restores its selection or late errors", async (t) => {
  const { open, field, service, mode, logo, pressed, batch, ui } = fixture(t);
  let release;
  service.skills.apply = (action, pairs) =>
    new Promise((resolve) => {
      release = () =>
        resolve(pairs.map((p) => ({ ...p, result: "failed", reason: "io" })));
    });
  await open();
  mode();
  await logo("codex").events.click();
  const operation = batch("install").events.click();
  ui.switchView("connectors");
  ui.view = "skills";
  await open();
  release();
  await operation;
  assert.equal(field("selection").hidden, true);
  assert.equal(field("feedback").textContent, "");
  mode();
  assert.equal(pressed("codex"), "false");
  assert.equal(batch("install"), undefined);
});

test("losing all detected clients exits bulk mode without losing the available skill", async (t) => {
  const { open, catalog, calls, field, mode, card, logo } = fixture(t);
  await open();
  mode();
  await logo("codex").events.click();
  catalog.clients = [];
  catalog.skills[0].agents = [];
  await field("refresh").events.click();
  assert.equal(field("none").hidden, false);
  assert.equal(field("mode").hidden, true);
  assert.equal(field("selection").hidden, true);
  assert.equal(find(card(), "skill-logos"), undefined);
  assert.ok(find(card(), "skill-try"));
  assert.deepEqual(calls, []);
});
