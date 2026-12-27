const { test, before } = require("node:test");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");
let CONTROLLER;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  CONTROLLER = await controllerScript();
});
const assert = require("node:assert/strict");
let model;
const fs = require("node:fs"),
  vm = require("node:vm");
function setup(locale = "en-US") {
  const nodes = new Map();
  const node = (tag, cls, text) => ({
    tag,
    className: cls,
    textContent: text,
    children: [],
    attributes: {},
    listeners: {},
    style: {},
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    replaceChildren(...items) {
      this.children = items;
    },
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
    addEventListener(k, v) {
      this.listeners[k] = v;
    },
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, node("div"));
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    Zotero: { Prefs: { get: () => locale } },
    ZoTracerDashboard: model,
    console,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = byId;
  view.node = node;
  view.view = "activity";
  view.number = String;
  return { view, byId };
}
test("the AI empty state names the connector shown under Tools", () => {
  for (const [locale, name] of [
    ["en-US", "MCP"],
    ["zh-CN", "连接器"],
  ]) {
    const { view, byId } = setup(locale);
    byId("filter-type").value = "ai";
    view.renderActivity();
    const hint = byId("activity-list").children[0].children[1].textContent;
    assert.ok(hint.includes(name), hint);
    assert.doesNotMatch(hint, /Connectors|（MCP）/);
  }
});
test("the activity type group reserves space when AI hides the color picker", () => {
  const css = fs.readFileSync("src/styles/activity.css", "utf8");
  assert.match(css, /\.activity-type-filters\s*\{[^}]*min-height:\s*50px;/);
  assert.match(
    css,
    /\.activity-type-filters\s*\{[^}]*align-content:\s*center;/,
  );
  assert.match(
    css,
    /\.activity-inline-filters \.filter-primary\s*\{[^}]*flex-wrap:\s*wrap;[^}]*justify-content:\s*flex-end;/,
  );
});
test("activity tags default to collapsed and toggle without changing filters", () => {
  const { view, byId } = setup();
  view.updateFilterPanel();
  assert.equal(byId("filter-panel").hidden, false);
  assert.equal(byId("activity-tag-panel").hidden, true);
  view.tags.add("Research");
  view.toggleActivityTags();
  assert.equal(byId("activity-tag-panel").hidden, false);
  assert.equal(
    byId("activity-tags-toggle").attributes["aria-expanded"],
    "true",
  );
  assert.equal(view.tags.has("Research"), true);
  view.view = "overview";
  view.updateFilterPanel();
  assert.equal(byId("filter-panel").hidden, true);
});
test("inline type chips show all categories and switch the selected type", () => {
  const { view, byId } = setup();
  byId("filter-type").value = "annotations";
  view.page = 2;
  let renders = 0;
  view.render = () => renders++;
  view.renderActivityTypes([
    { activityType: "open_file" },
    { activityType: "modify_annotation" },
    { activityType: "highlight_annotation" },
  ]);
  const chips = byId("activity-type-filters").children;
  assert.equal(chips.length, 6);
  assert.deepEqual(
    chips.map((c) => c.children.at(-1).textContent),
    ["3", "1", "2", "0", "0", "0"],
  );
  assert.equal(chips[2].attributes["aria-pressed"], "true");
  chips[1].listeners.click();
  assert.equal(byId("filter-type").value, "reading");
  assert.equal(view.page, 0);
  assert.equal(renders, 1);
});

test("color filters use a collapsed panel alongside tags and retain selections when closed", () => {
  const { view, byId } = setup();
  const html = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const primary = html.slice(
    html.indexOf('id="activity-type-filters"'),
    html.indexOf('id="activity-more-menu"'),
  );
  assert.match(
    primary,
    /id="client-filters"[\s\S]*id="client-more-toggle"[\s\S]*id="activity-colors-toggle"[\s\S]*id="activity-tags-toggle"/,
  );
  assert.doesNotMatch(primary, /id="color-filters"/);
  view.updateFilterPanel();
  assert.equal(byId("activity-color-panel").hidden, true);
  view.toggleActivityColors();
  assert.equal(byId("activity-color-panel").hidden, false);
  assert.equal(
    byId("activity-colors-toggle").attributes["aria-expanded"],
    "true",
  );
  const color = "#abc123";
  view.colors.add(color);
  view.toggleActivityTags();
  assert.equal(byId("activity-tag-panel").hidden, false);
  assert.equal(byId("activity-color-panel").hidden, true);
  assert.ok(view.colors.has(color));
  view.toggleActivityColors();
  assert.equal(byId("activity-tag-panel").hidden, true);
  assert.ok(view.colors.has(color));
});

test("pagination distinguishes individual records from the groups being paged", () => {
  const { view, byId } = setup("zh-CN");
  view.filtered = [1, 1, 2, 3].map((id, i) => ({
    articleId: id,
    libraryId: 1,
    id: i + 1,
    timestamp: "2025-12-20 10:00:00",
    activityType: "add_note",
  }));
  view.activities = view.filtered;
  view.pageSize = 2;
  view.renderActivityGroup = (group) => group;
  view.renderActivity();
  assert.equal(byId("activity-totals").textContent, "4 条记录 · 3 组");
  assert.equal(byId("activity-page-label").textContent, "第 1 / 2 页");
  assert.equal(byId("activity-list").children.length, 2);
  view.page = 1;
  view.renderActivity();
  assert.equal(byId("activity-page-label").textContent, "第 2 / 2 页");
  assert.equal(byId("activity-list").children.length, 1);
  assert.equal(byId("next-page").disabled, true);
  view.filtered = [];
  view.renderActivity();
  assert.equal(byId("activity-page-label").textContent, "");
  assert.equal(byId("activity-totals").textContent, "");
});

test("an empty filtered timeline offers a reset without claiming there is no activity", () => {
  const { view, byId } = setup();
  view.activities = [
    {
      articleId: 1,
      libraryId: 1,
      id: 1,
      timestamp: "2025-12-20 10:00:00",
      activityType: "add_note",
    },
  ];
  view.filtered = [];
  byId("filter-type").value = "annotations";
  view.renderActivity();
  const [title, , reset] = byId("activity-list").children[0].children;
  assert.equal(title.textContent, "No matching records");
  assert.equal(reset.tag, "button");
  let resets = 0;
  view.resetDashboard = () => resets++;
  reset.listeners.click();
  assert.equal(resets, 1);
});
