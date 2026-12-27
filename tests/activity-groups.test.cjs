const assert = require("node:assert/strict");
let model;
const { test, before } = require("node:test");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");
let CONTROLLER;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  CONTROLLER = await controllerScript();
});
const row = (id, articleId, minute = id, extra = {}) => ({
  id,
  libraryId: 1,
  articleId,
  timestamp: `2026-12-05 10:${String(minute).padStart(2, "0")}:00`,
  activityType: "open_file",
  ...extra,
});
test("consecutive article groups summarize types and preserve every operation", () => {
  const rows = [
    row(1, 1),
    row(2, 1, 2, { activityType: "close_file" }),
    row(3, 1, 3),
    row(4, 2),
    row(5, 1),
  ];
  const groups = model.groupActivities(rows);
  assert.deepEqual(
    groups.map((g) => g.rows.length),
    [3, 1, 1],
  );
  assert.deepEqual(groups[0].types, [
    { type: "open_file", count: 2 },
    { type: "close_file", count: 1 },
  ]);
  assert.deepEqual(
    groups.flatMap((g) => g.rows),
    rows,
  );
  assert.deepEqual(
    model.groupActivities([...rows].reverse()).map((g) => g.rows.length),
    [1, 1, 3],
  );
});
test("groups separate libraries, dates, long gaps, invalid times and unidentified items", () => {
  const rows = [
    row(1, 1),
    row(2, 1, 1, { libraryId: 2 }),
    row(3, 1, 2, { libraryId: 2, timestamp: "2026-12-06 10:02:00" }),
    row(4, 1, 3, { libraryId: 2, timestamp: "2026-12-06 11:02:00" }),
    row(5, 1, 4, { timestamp: "bad" }),
    row(6, null),
    row(7, null),
  ];
  assert.equal(model.groupActivities(rows).length, 7);
  assert.equal(
    model.groupActivities([
      row(1, null, 1, { noteId: 10 }),
      row(2, null, 2, { noteId: 10 }),
      row(3, null, 3, { noteId: 11 }),
    ]).length,
    2,
  );
});
test("filtering out another article does not join separate visits", () => {
  const all = [row(1, 1), row(2, 2), row(3, 1)];
  assert.equal(model.groupActivities([all[0], all[2]], all).length, 2);
});

const focusCall = (id, extra = {}) =>
  row(-id, null, 13, {
    actor: "ai",
    type: "mcp",
    client: "workbuddy",
    service: "zotracer",
    tool: "get_top_focus",
    activityType: "mcp_auxiliary",
    event: "auxiliary",
    timestamp: "2026-12-05 22:13:0" + id,
    ...extra,
  });

test("calls without a paper group only within the same source, scope, operation and visit", () => {
  const first = focusCall(1);
  const sizes = (rows, all) =>
    model.groupActivities(rows, all).map((group) => group.rows.length);
  for (const change of [
    { client: "codex" },
    { service: "beaver" },
    { tool: "get_research_activity" },
    { libraryId: 2 },
    { libraryId: null },
    { activityType: "mcp_search", event: "search" },
    { timestamp: "invalid" },
  ]) {
    const all = [first, focusCall(2, change), focusCall(3)];
    assert.deepEqual(sizes(all), [1, 1, 1]);
    assert.deepEqual(sizes([first, all[2]], all), [1, 1]);
  }
  assert.deepEqual(
    sizes([first, focusCall(2, { timestamp: "2026-12-05 22:43:01" })]),
    [2],
  );
  assert.deepEqual(
    sizes([first, focusCall(2, { timestamp: "2026-12-05 22:43:02" })]),
    [1, 1],
  );
  assert.deepEqual(
    sizes([
      focusCall(1, { timestamp: "2026-12-05 23:59:59" }),
      focusCall(2, { timestamp: "2026-12-06 00:00:01" }),
    ]),
    [1, 1],
  );
  const local = {
    client: "local-api",
    service: undefined,
    agent: "codex",
    tool: "list_groups",
    libraryId: null,
  };
  assert.deepEqual(
    sizes([
      focusCall(1, local),
      focusCall(2, local),
      focusCall(3, { ...local, agent: "cursor" }),
      focusCall(4, { ...local, client: "cursor" }),
    ]),
    [2, 1, 1],
  );
});

test("unlinked research calls keep their counts and never absorb linked searches or unidentified calls", () => {
  const search = {
    activityType: "mcp_search",
    event: "search",
    tool: "search_papers",
  };
  const links = {
    ...search,
    linkedArticles: [{ libraryId: 1, articleKey: "PAPER001" }],
  };
  const rows = [
    focusCall(1, { ...search, resultCount: 0 }),
    focusCall(2, { ...search, resultCount: 2 }),
    focusCall(3, links),
    focusCall(4, links),
    focusCall(5, { tool: "" }),
    focusCall(6, { tool: "" }),
    focusCall(7, { client: undefined }),
    focusCall(8, { client: undefined }),
  ];
  const groups = model.groupActivities(rows);
  assert.deepEqual(
    groups.map((group) => group.rows.length),
    [2, 1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(
    groups.flatMap((group) => group.rows),
    rows,
  );
  assert.equal(model.summarize(rows).ai, 4);
});

function activityView(locale = "en-US") {
  const vm = require("node:vm");
  class Element {
    constructor(tag, cls, text) {
      this.tag = tag;
      this.className = cls;
      this.textContent = text || "";
      this.children = [];
      this.dataset = {};
      this.listeners = {};
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    appendChild(node) {
      this.append(node);
      return node;
    }
    replaceChildren(...nodes) {
      this.children = nodes;
    }
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    }
    setAttribute() {}
    all() {
      return [this, ...this.children.flatMap((n) => (n.all ? n.all() : []))];
    }
  }
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, new Element("div"));
    return nodes.get(id);
  };
  byId("activity-sort").value = "recent";
  const context = {
    window: { addEventListener() {} },
    Zotero: { locale, Prefs: { get: () => locale } },
    console,
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = byId;
  view.node = (...args) => new Element(...args);
  view.icon = () => new Element("svg");
  view.text = (id, text) => (byId(id).textContent = text);
  return { view, byId };
}

test("eight consecutive WorkBuddy focus reviews render as one expandable card before paging", async () => {
  const { view, byId } = activityView("zh-CN");
  view.activities = Array.from({ length: 8 }, (_, i) => focusCall(8 - i));
  view.filtered = [...view.activities];
  view.pageSize = 1;
  view.page = 0;
  view.fullRows = async (rows) => [...rows].reverse();
  for (const order of ["recent", "oldest"]) {
    byId("activity-sort").value = order;
    view.renderActivity();
    assert.equal(
      byId("activity-totals").textContent,
      "8 条记录 · 1 组 · 其中辅助记录 8 条",
    );
    assert.equal(byId("next-page").disabled, true);
    assert.equal(byId("activity-list").children.length, 1);
    const entry = byId("activity-list").children[0];
    const actions = entry.all().find((n) => n.className === "activity-actions");
    assert.deepEqual(
      actions.children.map((n) => n.textContent),
      ["WorkBuddy · ZoTracer MCP · 8 次调用", "辅助记录", "查看高频关注"],
    );
    const details = entry.all().find((n) => n.tag === "details");
    assert.equal(details.children[0].textContent, "查看详情");
    details.open = true;
    await details.listeners.toggle();
    const operations = details.children[1].children;
    assert.equal(operations.length, 8);
    for (const [index, op] of operations.entries()) {
      assert.ok(
        op.children[1].textContent.endsWith(
          "22:13:0" + (order === "recent" ? 8 - index : 1 + index),
        ),
      );
      assert.match(
        op.children[2].textContent,
        /WorkBuddy · ZoTracer MCP · get_top_focus/,
      );
    }
  }
  assert.equal(view.workspaceRows("all").length, 0);
  assert.equal(view.workspaceRows("calls").length, 8);
});

test("activity view paginates groups and expands complete original operations", async () => {
  const { view, byId } = activityView();
  view.activities = [
    row(3, 1, 3, {
      annotationText: "quote",
      annotationTags: [{ tag: "AI" }, { tag: "AI" }],
      topicTags: ["AI", "Research"],
      annotationComment: "comment",
      activityType: "modify_annotation",
    }),
    row(2, 1, 2, { subjectTags: ["AI"] }),
    row(1, 2),
  ];
  view.filtered = view.activities;
  view.pageSize = 1;
  view.page = 0;
  view.fullRows = async (rows) =>
    rows.map((r) => ({ ...r, noteText: "complete operation text" }));
  view.renderActivity();
  assert.equal(byId("activity-list").children.length, 1);
  const entry = byId("activity-list").children[0];
  assert.ok(entry.all().some((n) => n.className === "activity-actions"));
  const tags = entry.all().find((n) => n.className === "activity-tags");
  assert.deepEqual(
    tags.children.map((n) => n.textContent),
    ["AI", "Research"],
  );
  assert.equal(byId("next-page").disabled, false);
  const details = entry.all().find((n) => n.tag === "details");
  assert.ok(details);
  details.open = true;
  await details.listeners.toggle();
  assert.ok(
    details
      .all()
      .some((n) => n.textContent.includes("complete operation text")),
  );
  assert.ok(details.all().some((n) => n.textContent === "comment"));
  view.page = 1;
  view.renderActivity();
  assert.equal(byId("next-page").disabled, true);
});
