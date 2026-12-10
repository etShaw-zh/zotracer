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

test("activity view paginates groups and expands complete original operations", async () => {
  const vm = require("node:vm"),
    fs = require("node:fs");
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
