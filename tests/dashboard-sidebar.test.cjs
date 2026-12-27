const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
let sidebar;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  sidebar = (await import("../src/dashboard/sidebar.mjs")).default;
});
test("library statistics isolate cross-library identities and count authors and journals independently", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [
        { id: 5, role: "author" },
        { id: 6, role: "editor" },
      ],
      journal: { id: 7 },
    },
    {
      libraryId: 2,
      articleId: 10,
      authors: [{ id: 5, role: "author" }],
      journal: { id: 7 },
    },
    {
      libraryId: 2,
      articleId: 11,
      authors: [
        { id: 5, role: "author" },
        { id: 8, role: "author" },
      ],
      journal: { id: 7 },
    },
  ];
  const result = model.libraryStats(relations, [
    { id: 1, name: "My Library", type: "user" },
    { id: 2, name: "Group A", type: "group" },
    { id: 3, name: "Empty Group", type: "group" },
  ]);
  assert.deepEqual(
    result.map((l) => [l.id, l.articles, l.authors, l.journals]),
    [
      [1, 1, 1, 1],
      [3, 0, 0, 0],
      [2, 2, 2, 1],
    ],
  );
});
test("missing library metadata remains a separate named group and duplicate article rows do not inflate totals", () => {
  const row = { libraryId: 7, articleId: 3, authors: [], journal: null };
  const result = model.libraryStats(
    [row, row, { articleKey: "OLD", libraryId: null, authors: [] }],
    [],
  );
  assert.equal(result.find((l) => l.id === 7).articles, 1);
  assert.equal(result.find((l) => l.id === null).articles, 1);
  assert.ok(result.every((l) => l.name));
});
test("the sidebar follows the inbox and opening a personal report clears only that period", async () => {
  const { installReportIndicator } = await import(
    "../src/dashboard/sidebar.mjs"
  );
  const makeButton = () => ({
    dataset: {},
    setAttribute(key, value) {
      this[key] = value;
    },
    removeAttribute(key) {
      delete this[key];
    },
    classList: {
      toggle(key, flag) {
        this[key] = flag;
      },
    },
  });
  const nav = makeButton(),
    marker = { hidden: true },
    monthButton = makeButton(),
    yearButton = makeButton();
  const month = "report:month:2025-12",
    year = "report:year:2025";
  const unread = new Set([month, year]);
  const read = [];
  let onChange, dispose, removed;
  const ui = {
    model,
    byId: (id) => ({ "nav-milestones": nav, "nav-new-recap": marker })[id],
    manager: {
      unreadReportIds: async () => [...unread],
      markNotificationRead: async (id) => {
        read.push(id);
        return unread.delete(id);
      },
    },
  };
  const prefs = {
    registerObserver(key, fn, global) {
      assert.equal(key, "extensions.zotero.zotracer.updates.revision");
      assert.equal(global, true);
      onChange = fn;
      return 7;
    },
    unregisterObserver(id) {
      removed = id;
    },
  };
  const win = {
    document: { querySelectorAll: () => [monthButton, yearButton] },
    addEventListener(event, handler) {
      if (event === "unload") dispose = handler;
    },
  };
  installReportIndicator(ui, { Prefs: prefs }, win);
  const start = new Date(2025, 11, 1);
  ui.tagReportButton(monthButton, "month", start);
  ui.tagReportButton(yearButton, "year");
  await ui.refreshReportIndicator();
  assert.equal(marker.hidden, false);
  assert.match(nav["aria-label"], /new research report/i);
  assert.equal(monthButton.classList["rc-unread"], true);
  assert.equal(yearButton.classList["rc-unread"], true);

  const report = { kind: "month", range: { start }, scope: "personal" };
  await ui.markReportViewed({ ...report, scope: "collaborative" });
  await ui.markReportViewed({ ...report, scope: "all" });
  await ui.markReportViewed({
    ...report,
    range: { start: new Date(2025, 10, 1) },
  });
  assert.deepEqual(read, []);
  await ui.markReportViewed(report);
  assert.deepEqual(read, [month]);
  assert.equal(marker.hidden, false);
  assert.equal(monthButton.classList["rc-unread"], false);
  assert.equal(yearButton.classList["rc-unread"], true);

  let resolveOld;
  ui.manager.unreadReportIds = () =>
    new Promise((resolve) => {
      resolveOld = resolve;
    });
  const older = onChange();
  ui.manager.unreadReportIds = async () => [];
  await onChange();
  resolveOld([year]);
  await older;
  assert.equal(marker.hidden, true);
  assert.equal(nav["aria-label"], "Milestones");
  assert.equal(yearButton.classList["rc-unread"], false);
  dispose();
  assert.equal(removed, 7);
});

function sidebarFixture(collapsed) {
  const { EventEmitter } = require("node:events");
  const element = (label) =>
    Object.assign(new EventEmitter(), {
      addEventListener: EventEmitter.prototype.on,
      dataset: {},
      style: {},
      title: label,
      "aria-label": label,
      setAttribute(key, value) {
        this[key] = value;
      },
      getAttribute(key) {
        return this[key];
      },
      removeAttribute(key) {
        delete this[key];
      },
      getBoundingClientRect: () => ({ right: 64, top: 40, height: 36 }),
    });
  const win = element(),
    app = element(),
    rail = element();
  const toggle = element(),
    connector = element("连接器"),
    share = element("分享研究卡片"),
    reports = element("Milestones");
  const buttons = [toggle, connector, share, reports];
  const nodes = {
    "dashboard-app": app,
    "sidebar-toggle": toggle,
    "share-dashboard": share,
    "nav-milestones": reports,
    "nav-new-recap": element(),
  };
  app.querySelector = () => rail;
  app.append = (node) => {
    nodes[node.id] = node;
  };
  rail.querySelectorAll = () => buttons;
  win.document = {
    querySelectorAll: () => [],
    l10n: { ready: Promise.resolve() },
  };
  const ui = {
    bind() {
      // A language override repaints localized attributes after Fluent is ready.
      win.document.l10n.ready.then(() => {
        toggle.setAttribute("aria-label", "Collapse sidebar");
        connector.title = connector["aria-label"];
      });
    },
    node: () => element(),
    byId: (id) => nodes[id],
    manager: { unreadReportIds: async () => ["report:year:2025"] },
  };
  const saved = [];
  const Prefs = {
    get: (key) => key.endsWith("sidebarCollapsed") && collapsed,
    set: (key, value) => saved.push([key, value]),
  };
  const requests = [];
  const HTTP = { request: async (...args) => requests.push(args) };
  sidebar.attach(ui, { Prefs, HTTP }, win);
  ui.bind();
  return {
    ui,
    win,
    app,
    rail,
    toggle,
    connector,
    share,
    reports,
    hint: nodes["sidebar-hint"],
    saved,
    requests,
  };
}

test("collapsed sidebar shows localized hints immediately and dismisses them on navigation or focus changes", async () => {
  const { win, app, rail, connector, toggle, hint } = sidebarFixture(true);
  await win.document.l10n.ready;
  assert.ok(hint?.hidden);
  assert.equal(hint["aria-hidden"], "true");
  assert.equal(connector.title, undefined);
  connector.emit("mouseenter");
  assert.equal(hint.hidden, false);
  assert.equal(hint.textContent, "连接器");
  assert.equal(hint.style.left, "72px");
  assert.equal(hint.style.top, "58px");
  connector.emit("mouseleave");
  assert.equal(hint.hidden, true);
  for (const dismiss of [
    () => win.emit("keydown", { key: "Escape" }),
    () => rail.emit("scroll"),
    () => rail.emit("click"),
    () => win.emit("resize"),
    () => win.emit("blur"),
    () => toggle.emit("blur"),
  ]) {
    toggle.emit("focus");
    assert.equal(hint.hidden, false);
    assert.equal(hint.textContent, toggle["aria-label"]);
    assert.match(hint.textContent, /expand/i);
    dismiss();
    assert.equal(hint.hidden, true);
  }
  app.inert = true;
  connector.emit("mouseenter");
  assert.equal(hint.hidden, true);
});

test("binding the sidebar does not request repository metadata", async () => {
  const { requests, win } = sidebarFixture(false);
  await win.document.l10n.ready;
  assert.deepEqual(requests, []);
});

test("report and Share labels replace native titles only while collapsed", async () => {
  const { ui, toggle, connector, share, reports, hint, saved } =
    sidebarFixture(false);
  connector.emit("mouseenter");
  assert.ok(hint?.hidden);
  assert.equal(connector.title, "连接器");
  toggle.emit("click");
  await ui.refreshReportIndicator();
  assert.match(reports["aria-label"], /new research report/i);
  assert.equal(share["aria-label"], "分享研究卡片");
  for (const button of [reports, share]) {
    assert.equal(button.title, undefined);
    button.emit("focus");
    assert.equal(hint.textContent, button["aria-label"]);
  }
  toggle.emit("click");
  assert.equal(hint.hidden, true);
  for (const button of [connector, reports, share, toggle]) {
    assert.equal(button.title, button["aria-label"]);
  }
  const key = "extensions.zotero.zotracer.dashboard.sidebarCollapsed";
  assert.deepEqual(saved, [
    [key, true],
    [key, false],
  ]);
});
