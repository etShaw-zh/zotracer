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
function setup() {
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
