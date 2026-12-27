const assert = require("node:assert/strict");
let model;
const { test, before } = require("node:test");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");
let CONTROLLER;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  CONTROLLER = await controllerScript();
});
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
test("Flomo setup never queues notes, and sending only includes matching content", async () => {
  const sent = [],
    notices = [];
  let webhook = "",
    opened = 0,
    loaded = 0;
  const client = { sendToFlomo: async (text) => sent.push(text) };
  const context = {
    window: { addEventListener() {} },
    console,
    Zotero: {
      Prefs: {
        get: (key, global) =>
          global && key === "extensions.zotero.zotracer.flomo.webhook.url"
            ? webhook
            : undefined,
      },
      ZoTracer: { HttpClient: client },
    },
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const button = { disabled: false };
  const view = Object.assign(context.view, {
    filterValid: true,
    filtered: [
      { articleTitle: "Unrelated" },
      {
        articleTitle: "Paper",
        annotationText: "Selected quote",
        annotationComment: "Observation",
      },
      { articleTitle: "Notebook", noteText: "Reading note" },
    ],
    openFlomoSettings() {
      opened++;
    },
    async fullRows(rows) {
      loaded++;
      return rows;
    },
    byId: () => button,
    date: () => "2026-03-04",
    notice: (text) => notices.push(text),
  });
  await view.sendToFlomo();
  assert.equal(opened, 1);
  assert.equal(loaded, 0);
  webhook = "https://flomoapp.com/iwh/example/not-a-real-key";
  assert.deepEqual(sent, []);
  await view.sendToFlomo();
  assert.equal(loaded, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Paper\n> Selected quote\nObservation\n2026-03-04/);
  assert.match(sent[0], /Notebook\nReading note/);
  assert.doesNotMatch(sent[0], /Unrelated|not-a-real-key/);
  client.sendToFlomo = async () => {
    throw new Error(webhook);
  };
  await view.sendToFlomo();
  assert.doesNotMatch(notices.at(-1), /not-a-real-key/);
  assert.equal(button.disabled, false);
});

test("timeline and export grouping distinguish articles across libraries", () => {
  const context = { window: { addEventListener() {} }, console };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  assert.notEqual(
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", libraryId: 1 }),
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", libraryId: 2 }),
  );
  assert.notEqual(
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", articleId: 10 }),
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", articleId: 20 }),
  );
});

test("each effective operation counts once even when it contains body and comment", () => {
  const context = { window: { addEventListener() {} }, console };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  assert.equal(
    context.view.getActivityCount({
      activityType: "modify_note",
      noteText: "body",
    }),
    1,
  );
  assert.equal(
    context.view.getActivityCount({
      activityType: "modify_annotation",
      annotationText: "quote",
      annotationComment: "comment",
    }),
    1,
  );
  assert.match(
    context.view.formatActivityDescription({
      activityType: "modify_note",
      itemType: "note",
      noteText: "<p>Changed content</p>",
    }),
    /Changed content/,
  );
});

test("an invalid custom range clears export selection instead of exporting stale rows", async () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        value: "",
        hidden: false,
        textContent: "",
        replaceChildren(...children) {
          this.children = children;
        },
        setAttribute() {},
      });
    return nodes.get(id);
  };
  byId("date-from").value = "2026-12-10";
  byId("date-to").value = "2026-12-01";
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
  view.ready = true;
  view.period = "custom";
  view.filtered = [{ id: 1, noteText: "old" }];
  view.byId = byId;
  view.notice = () => {};
  view.renderActivity = () => {};
  view.renderHeatmap = () => {};
  let collectionRenders = 0;
  view.renderCollections = () => {
    collectionRenders++;
    assert.equal(view.filtered.length, 0);
  };
  let exports = 0;
  view.fullRows = async () => {
    exports++;
    return [];
  };
  view.render();
  assert.equal(view.filterValid, false);
  assert.equal(collectionRenders, 1);
  assert.equal(view.filtered.length, 0);
  await view.sendToFlomo();
  await view.exportCSV();
  assert.equal(exports, 0);
});

test("switching a historical week or custom range to Day preserves its anchor", () => {
  const context = {
    window: { addEventListener() {} },
    document: { querySelectorAll: () => [] },
    console,
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = () => ({});
  view.render = () => {};
  for (const previous of ["week", "custom"]) {
    view.period = previous;
    view.periodAnchor = new Date(2020, 4, 14);
    view.setPeriod("today");
    assert.equal(view.model.dayKey(view.periodAnchor), "2020-05-14");
  }
});
test("historical month to Day uses the remembered day or the first of that month", () => {
  const context = {
    window: { addEventListener() {} },
    document: { querySelectorAll: () => [] },
    console,
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = () => ({});
  view.render = () => {};
  view.period = "month";
  view.periodAnchor = new Date(2020, 4, 14);
  view.setPeriod("today");
  assert.equal(view.model.dayKey(view.periodAnchor), "2020-05-01");
  view.periodAnchor = new Date(2020, 4, 8);
  view.setPeriod("today");
  view.setPeriod("month");
  view.setPeriod("today");
  assert.equal(view.model.dayKey(view.periodAnchor), "2020-05-08");
});
test("choosing Custom hides calendar navigation even before the date range is valid", () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    document: { querySelectorAll: () => [] },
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
  view.render = () => {};
  byId("period-navigation").hidden = false;
  view.setPeriod("custom");
  assert.equal(byId("period-navigation").hidden, true);
});

test("library-scoped activity remains scoped as the selected period changes", () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        value: id === "filter-type" ? "all" : "",
        hidden: false,
        textContent: "",
      });
    return nodes.get(id);
  };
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
  view.ready = true;
  view.period = "all";
  view.byId = byId;
  view.notice = () => {};
  for (const method of [
    "updatePeriodNavigation",
    "renderFilters",
    "renderOverview",
    "renderActivity",
    "renderRankings",
    "renderMilestones",
  ])
    view[method] = () => {};
  view.activities = [
    { id: 1, libraryId: 1, timestamp: "2020-01-01 10:00:00" },
    { id: 2, libraryId: 2, timestamp: "2020-01-01 10:00:00" },
    { id: 3, libraryId: 2, timestamp: "2020-02-01 10:00:00" },
  ];
  view.libraries = [
    { id: 1, type: "user" },
    { id: 2, type: "group" },
  ];
  view.scope = "collaborative";
  view.render();
  assert.equal(view.filtered.length, 2);
  view.period = "custom";
  byId("date-from").value = "2020-02-01";
  byId("date-to").value = "2020-02-02";
  view.render();
  assert.equal(view.filtered.length, 1);
  assert.equal(view.filtered[0].id, 3);
});

test("ranking shares use all workspace rows independently of personal scope", () => {
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelectorAll() {
        return [];
      },
    },
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view,
    texts = [];
  view.node = (tag, cls, text) => {
    if (text !== undefined) texts.push(String(text));
    return { style: {}, append() {}, appendChild() {}, addEventListener() {} };
  };
  view.byId = () => ({ replaceChildren() {}, appendChild() {} });
  view.text = () => {};
  view.filtered = [{ id: 1 }];
  view.rankingRows = Array.from({ length: 10 }, (_, i) => ({
    id: i,
    libraryId: 2,
    articleId: 10,
    articleTitle: "Group paper",
    timestamp: "2020-01-01 10:00:00",
    activityType: "open_file",
  }));
  view.renderRankings();
  assert.ok(texts.includes("100.0%"));
  assert.ok(!texts.includes("1000.0%"));
});
test("changing scope clears drilldowns but preserves existing content and date filters", () => {
  const context = {
    window: { addEventListener() {} },
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.renderScopeControls = () => {};
  view.render = () => {};
  view.tags.add("learning");
  view.colors.add("#abc");
  view.period = "week";
  view.focusedArticles = new Set([1]);
  view.collectionFocus = { id: 1 };
  view.setScope("collaborative", "2");
  assert.equal(view.scope, "collaborative");
  assert.equal(view.groupId, "2");
  assert.equal(view.period, "week");
  assert.equal(view.tags.size, 1);
  assert.equal(view.colors.size, 1);
  assert.equal(view.focusedArticles, null);
  assert.equal(view.collectionFocus, null);
});

test("ranking drilldowns reset scope so cross-library evidence stays visible", () => {
  const context = {
    window: { addEventListener() {} },
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.renderScopeControls = () => {};
  view.text = () => {};
  view.render = () => {};
  view.switchView = (v) => (view.view = v);
  view.view = "rankings";
  view.scope = "personal";
  view.groupId = "2";
  view.focusArticles(["2:10"], "Group paper");
  assert.equal(view.scope, "all");
  assert.equal(view.groupId, null);
  assert.equal(view.view, "activity");
  assert.ok(view.focusedArticles.has("2:10"));
});

test("Filters count includes compact workspace scope only where it applies", () => {
  const context = { window: { addEventListener() {} } };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = () => ({ value: "all" });
  assert.equal(view.activeFilterCount(), 0);
  view.scope = "personal";
  assert.equal(view.activeFilterCount(), 1);
  view.view = "activity";
  view.scope = "collaborative";
  view.groupId = "2";
  assert.equal(view.activeFilterCount(), 1);
  view.tags.add("learning");
  assert.equal(view.activeFilterCount(), 2);
  view.view = "rankings";
  assert.equal(view.activeFilterCount(), 1);
});

test("Activity details defaults to 5 per page and supports 10, 20, and custom sizes", () => {
  const prefs = new Map();
  const listeners = { select: {}, input: {} };
  const select = {
    value: "5",
    addEventListener(type, fn) {
      listeners.select[type] = fn;
    },
  };
  const customInput = {
    value: "5",
    hidden: true,
    focused: false,
    focus() {
      this.focused = true;
    },
    addEventListener(type, fn) {
      listeners.input[type] = fn;
    },
  };
  const context = {
    window: { addEventListener() {} },
    Zotero: {
      Prefs: {
        get: (k) => prefs.get(k),
        set: (k, v) => prefs.set(k, v),
      },
    },
    console,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  assert.equal(view.pageSize, 5);
  let renders = 0;
  view.ready = true;
  view.renderActivity = () => renders++;
  view.byId = (id) =>
    id === "activity-page-size"
      ? select
      : id === "activity-page-size-custom"
        ? customInput
        : null;

  view.initPageSizeControl();
  assert.equal(select.value, "5");
  assert.equal(customInput.hidden, true);

  // Switch to preset 20
  view.page = 2;
  select.value = "20";
  listeners.select.change();
  assert.equal(view.pageSize, 20);
  assert.equal(view.page, 0);
  assert.equal(customInput.hidden, true);
  assert.equal(
    prefs.get("extensions.zotero.zotracer.dashboard.activityPageSize"),
    20,
  );

  // Switch to custom and type "5" then "50" without hiding mid-typing
  select.value = "custom";
  listeners.select.change();
  assert.equal(customInput.hidden, false);
  assert.equal(customInput.focused, true);

  customInput.value = "5";
  listeners.input.input();
  assert.equal(view.pageSize, 5);
  assert.equal(customInput.hidden, false);

  customInput.value = "50";
  listeners.input.input();
  assert.equal(view.pageSize, 50);
  assert.equal(customInput.hidden, false);
  assert.equal(
    prefs.get("extensions.zotero.zotracer.dashboard.activityPageSize"),
    50,
  );

  // Invalid / out-of-range values clamp or restore safely
  assert.equal(view.normalizePageSize("999"), 500);
  assert.equal(view.normalizePageSize("0"), null);
  customInput.value = "";
  listeners.input.blur();
  assert.equal(view.pageSize, 50);
  assert.equal(customInput.value, "50");
  assert.ok(renders >= 3);
});

test("the overview card owns the only activity summary and page navigation keeps it private", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const summary = xhtml.indexOf('id="overview-summary"');
  assert.ok(summary > xhtml.indexOf('id="view-overview"'));
  assert.ok(summary > xhtml.indexOf('id="stat-days"'));
  assert.ok(summary < xhtml.indexOf('id="first-activity"'));
  assert.equal(xhtml.match(/id="overview-summary"/g).length, 1);
  assert.doesNotMatch(
    xhtml,
    /id="(?:top-articles|nav-activity-count|period-caption|range-caption|header-status)"/,
  );
  assert.match(xhtml, /id="reset-btn"[\s\S]*?id="refresh-btn"/);
  for (const script of ["activity-log", "interactions"]) {
    const source = fs.readFileSync("src/dashboard/" + script + ".mjs", "utf8");
    assert.doesNotMatch(
      source,
      /"(?:nav-activity-count|top-articles|period-caption|range-caption)"/,
    );
  }
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        hidden: false,
        textContent: "",
        value: "",
        scrollTop: 0,
        classList: { toggle() {} },
        setAttribute() {},
        removeAttribute() {},
      });
    }
    return nodes.get(id);
  };
  const toolbar = { hidden: false };
  const workspace = { scrollTop: 0 };
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: (sel) =>
        sel === ".toolbar"
          ? toolbar
          : sel === ".workspace"
            ? workspace
            : { textContent: "" },
      querySelectorAll: () => [],
    },
    console,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = byId;
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};

  view.switchView("overview");
  assert.equal(byId("view-overview").hidden, false);

  view.switchView("activity");
  assert.equal(byId("view-overview").hidden, true);

  view.switchView("rankings");
  assert.equal(byId("view-overview").hidden, true);
  assert.equal(byId("ranking-summary").hidden, false);

  view.switchView("milestones");
  assert.equal(byId("view-overview").hidden, true);
  assert.equal(byId("milestone-summary").hidden, false);
});

test("split-scroll workspace wraps view panels and Activity places pagination above scrolling list", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const toolbarEnd = xhtml.indexOf(
    "</html:div>",
    xhtml.indexOf('class="toolbar"'),
  );
  const scrollStart = xhtml.indexOf('class="workspace-scroll"');
  const overviewStart = xhtml.indexOf('id="view-overview"');
  const footerStart = xhtml.indexOf('class="workspace-footer"');
  assert.ok(toolbarEnd > 0 && scrollStart > toolbarEnd);
  assert.ok(overviewStart > scrollStart && footerStart > overviewStart);

  const activityPaginationStart = xhtml.indexOf(
    'class="pagination activity-pagination"',
  );
  const activityListStart = xhtml.indexOf('id="activity-list"');
  const activityCardStart = xhtml.indexOf('class="card activity-card"');
  assert.ok(activityPaginationStart > activityCardStart);
  assert.ok(activityListStart > activityPaginationStart);

  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        hidden: false,
        textContent: "",
        value: "",
        scrollTop: 0,
        children: [],
        replaceChildren() {
          this.children = [];
        },
        appendChild(child) {
          this.children.push(child);
        },
        append(...args) {
          this.children.push(...args);
        },
        classList: { toggle() {} },
        setAttribute() {},
        removeAttribute() {},
      });
    }
    return nodes.get(id);
  };
  const toolbar = { hidden: false };
  const workspaceScroll = { scrollTop: 180 };
  const workspace = { scrollTop: 90 };
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: (sel) =>
        sel === ".toolbar"
          ? toolbar
          : sel === ".workspace-scroll"
            ? workspaceScroll
            : sel === ".workspace"
              ? workspace
              : { textContent: "" },
      querySelectorAll: () => [],
    },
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
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};
  view.text = (id, text) => (byId(id).textContent = text);
  view.node = () => ({ append() {}, children: [] });
  view.number = (n) => String(n);
  view.filtered = [];
  view.activities = [];
  view.pageSize = 5;
  view.page = 0;
  byId("activity-sort").value = "recent";

  view.switchView("activity");
  assert.equal(workspaceScroll.scrollTop, 0);
  assert.equal(workspace.scrollTop, 0);

  byId("activity-list").scrollTop = 240;
  view.renderActivity();
  assert.equal(byId("activity-list").scrollTop, 0);
});

test("Activity removes card header summary, moves sort to pagination, and puts export actions in More menu", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.equal(xhtml.includes('id="activity-summary"'), false);
  const activityCardStart = xhtml.indexOf('class="card activity-card"');
  const nextSectionStart = xhtml.indexOf('id="view-rankings"');
  const activityMarkup = xhtml.slice(activityCardStart, nextSectionStart);
  assert.equal(activityMarkup.includes('class="card-heading"'), false);

  const tagsToggleIndex = activityMarkup.indexOf('id="activity-tags-toggle"');
  const moreMenuIndex = activityMarkup.indexOf('id="activity-more-menu"');
  const exportCsvIndex = activityMarkup.indexOf('id="export-csv"');
  const flomoIndex = activityMarkup.indexOf('id="syncToFlomo"');
  const filterPrimaryEnd = activityMarkup.indexOf('id="activity-tag-panel"');
  assert.ok(tagsToggleIndex > 0 && moreMenuIndex > tagsToggleIndex);
  assert.ok(exportCsvIndex > moreMenuIndex && flomoIndex > exportCsvIndex);
  assert.ok(flomoIndex < filterPrimaryEnd);

  const paginationControlsIndex = activityMarkup.indexOf(
    'class="pagination-controls"',
  );
  const sortIndex = activityMarkup.indexOf('id="activity-sort"');
  const pageSizeIndex = activityMarkup.indexOf('id="activity-page-size"');
  assert.ok(
    paginationControlsIndex > 0 &&
      sortIndex > paginationControlsIndex &&
      pageSizeIndex > sortIndex,
  );

  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        hidden: id === "activity-more-dropdown",
        attributes: {},
        classList: { toggle() {} },
        setAttribute(k, v) {
          this.attributes[k] = v;
        },
        removeAttribute(k) {
          delete this.attributes[k];
        },
      });
    }
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: () => ({ hidden: false, scrollTop: 0 }),
      querySelectorAll: () => [],
    },
    console,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.byId = byId;
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};

  view.toggleActivityMore();
  assert.equal(byId("activity-more-dropdown").hidden, false);
  assert.equal(
    byId("activity-more-toggle").attributes["aria-expanded"],
    "true",
  );

  view.toggleActivityMore();
  assert.equal(byId("activity-more-dropdown").hidden, true);
  assert.equal(
    byId("activity-more-toggle").attributes["aria-expanded"],
    "false",
  );

  view.setActivityMoreOpen(true);
  assert.equal(byId("activity-more-dropdown").hidden, false);
  view.switchView("overview");
  assert.equal(byId("activity-more-dropdown").hidden, true);
});

test("the toolbar keeps the library scope and refresh without a separate actor switch", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.doesNotMatch(xhtml, /\sid="(?:activity-source|mcp-tab)"|data-actor=/);
  assert.match(
    xhtml,
    /id="workspace-scope"[\s\S]*?data-scope="collaborative"[\s\S]*?id="refresh-btn"/,
  );
  assert.match(xhtml, /id="activity-type-filters"[\s\S]*?id="client-filters"/);
  assert.doesNotMatch(
    xhtml,
    /id="(?:zotero-tab|zotero-panel|mcp-panel|mcp-list|mcp-summary|mcp-type)"/,
  );
});

test("the activity toolbar keeps dates on the left, then group selection, mode, reset and refresh", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const toolbar = xhtml.slice(
    xhtml.indexOf('class="toolbar"'),
    xhtml.indexOf('id="discovery-toolbar"'),
  );
  let previous = -1;
  for (const selector of [
    'class="period-control"',
    'class="toolbar-dates"',
    'class="toolbar-actions"',
    'id="group-filter"',
    'id="group-search"',
    'id="group-select"',
    'id="workspace-scope"',
    'id="ranking-control"',
    'id="reset-btn"',
    'id="refresh-btn"',
  ]) {
    const index = toolbar.indexOf(selector);
    assert.ok(
      index > previous,
      selector + " should follow the previous control",
    );
    previous = index;
  }
});

test("Top Focus excludes the group filter and sizes packaged English headers", () => {
  const css = fs.readFileSync("src/styles/filters.css", "utf8");
  assert.match(
    css,
    /\.toolbar-actions:has\(#workspace-scope:not\(\[hidden\]\)\)\s*>\s*#group-filter\[hidden\]/,
  );
  // The scaffold prefixes Fluent IDs with "zotracer-" in the packaged XHTML.
  for (const column of ["activities", "annotations"]) {
    assert.ok(css.includes(`th[data-l10n-id$="ranking-col-${column}"]`));
  }
});

test("toolbar reset has its own icon, translated tooltip and accessible name", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const reset = xhtml.match(
    /<html:button[^>]*id="reset-btn"[\s\S]*?<\/html:button\s*>/,
  )[0];
  assert.match(reset, /class="icon-button"/);
  assert.match(reset, /data-icon="reset"/);
  assert.match(reset, /data-l10n-title="filter-reset"/);
  assert.match(reset, /data-l10n-aria-label="filter-reset"/);
  assert.doesNotMatch(reset, /data-l10n-id=|>\s*Reset\s*</);
});

test("refresh preserves filters, scope, sort and period until an explicit reset", async () => {
  const nodes = new Map();
  const makeNode = (id) => ({
    id,
    value: "",
    hidden: false,
    disabled: false,
    attributes: {},
    classList: { toggle() {} },
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children = [...(this.children || []), ...items];
    },
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode(id));
    return nodes.get(id);
  };
  const periodButtons = [
    {
      dataset: { period: "month" },
      classList: { toggle() {} },
      setAttribute() {},
    },
    {
      dataset: { period: "custom" },
      classList: { toggle() {} },
      setAttribute() {},
    },
  ];
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: () => ({ hidden: false, scrollTop: 0 }),
      querySelectorAll: (sel) => (sel === "[data-period]" ? periodButtons : []),
    },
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
  view.node = (tag, className, text) => ({
    tag,
    className,
    textContent: text,
    value: "",
  });
  view.text = () => {};
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};

  let loadCalls = 0;
  view.loadData = async () => {
    loadCalls++;
  };

  for (const activeView of ["overview", "activity"]) {
    view.view = activeView;
    view.tags = new Set(["AI"]);
    view.tagsExpanded = true;
    view.activityTagsOpen = true;
    byId("tag-search").value = "ai";
    view.colors = new Set(["#ff0"]);
    byId("filter-type").value = "annotations";
    view.scope = "collaborative";
    view.groupId = 9;
    byId("group-search").value = "lab";
    view.focusedArticles = new Set(["1:10"]);
    view.collectionFocus = { id: 3 };
    view.collectionParent = 2;
    view.page = 3;
    view.rankSort = { key: "title", direction: "ascending" };
    view.dailySort = { key: "total", direction: "descending" };
    byId("activity-sort").value = "oldest";
    view.period = "custom";
    view.viewedDays = new Map([["2026-12", "2026-12-01"]]);
    view.rankingPeriod = "all";

    view.selectedClients.add("codex");
    await view.refreshDashboard();
    assert.equal(view.tags.has("AI"), true);
    assert.equal(view.colors.has("#ff0"), true);
    assert.equal(view.selectedClients.has("codex"), true);
    assert.equal(byId("filter-type").value, "annotations");
    assert.equal(view.scope, "collaborative");
    assert.equal(view.groupId, 9);
    assert.equal(view.page, 3);
    assert.equal(byId("activity-sort").value, "oldest");
    assert.equal(view.period, "custom");
    view.resetDashboard();
    assert.equal(view.selectedClients.size, 0);
    assert.equal(view.tags.size, 0);
    assert.equal(view.tagsExpanded, false);
    assert.equal(view.activityTagsOpen, false);
    assert.equal(byId("tag-search").value, "");
    assert.equal(view.colors.size, 0);
    assert.equal(byId("filter-type").value, "all");
    assert.equal(view.scope, "all");
    assert.equal(view.groupId, null);
    assert.equal(byId("group-search").value, "");
    assert.equal(view.focusedArticles, null);
    assert.equal(view.collectionFocus, null);
    assert.equal(view.collectionParent, null);
    assert.equal(view.page, 0);
    assert.equal(view.dailySort, null);
    assert.equal(byId("activity-sort").value, "recent");
    assert.equal(view.period, "month");
    assert.equal(view.viewedDays.size, 0);
    assert.equal(byId("custom-range").hidden, true);
    assert.deepEqual(view.rankSort, { key: "title", direction: "ascending" });
    assert.equal(view.rankingPeriod, "all");
  }

  // Resetting Top Focus should leave the workspace selection intact.
  view.view = "rankings";
  view.tags = new Set(["AI"]);
  view.scope = "personal";
  view.period = "week";
  view.rankingPeriod = "all";
  view.rankingViewedDays = new Map([["2026-12", "2026-12-02"]]);
  view.rankSort = { key: "title", direction: "ascending" };
  await view.refreshDashboard();
  assert.equal(view.rankingPeriod, "all");
  assert.equal(view.rankingViewedDays.size, 1);
  assert.equal(view.rankSort.key, "title");
  view.resetDashboard();
  assert.equal(view.rankingPeriod, "month");
  assert.equal(view.rankingViewedDays.size, 0);
  assert.equal(view.rankSort, null);
  assert.equal(view.tags.has("AI"), true);
  assert.equal(view.scope, "personal");
  assert.equal(view.period, "week");
  assert.equal(loadCalls, 3);
});

test("a single active category fills the treemap with one accessible button", () => {
  const nodes = new Map();
  const makeNode = (tag, cls, text) => ({
    tag,
    clientWidth: 258,
    clientHeight: 175,
    className: cls || "",
    textContent: text ?? "",
    style: { setProperty() {} },
    dataset: {},
    children: [],
    listeners: {},
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
    setAttribute() {},
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode("div"));
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    document: {
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
      querySelector: () => ({ textContent: "" }),
      querySelectorAll: () => [],
    },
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
  view.node = makeNode;
  view.text = (id, text) => (byId(id).textContent = text);
  view.icon = () => makeNode("svg");
  view.renderHeatmap = () => {};
  view.renderTrend = () => {};
  view.renderDaily = () => {};
  view.renderCollections = () => {};
  view.activities = [
    {
      id: 1,
      timestamp: "2026-12-05T10:00:00Z",
      libraryId: 1,
      articleId: 10,
      articleTitle: "Sample Paper",
      activityType: "open_file",
    },
  ];
  view.filtered = view.activities;
  view.nonPeriodFiltered = view.activities;
  view.period = "month";
  view.range = {
    start: new Date("2026-12-01T00:00:00Z"),
    end: new Date("2026-12-31T23:59:59Z"),
  };

  view.renderOverview();
  const cards = byId("category-cards").children;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].style.width, "100%");
  assert.equal(cards[0].style.height, "100%");
  for (const card of cards) {
    assert.equal(card.tag, "button");
    assert.equal(card.type, "button");
    assert.equal(typeof card.listeners.click, "function");
    assert.equal(card.children.at(-1).textContent, "100%");
  }
});

test("milestone summary shows unlocked, nonempty tiers and upgrades without repeating the percentage", () => {
  const nodes = new Map();
  const makeNode = (tag, cls, text) => ({
    tag,
    className: cls || "",
    textContent: text ?? "",
    style: { setProperty() {} },
    dataset: {},
    children: [],
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    addEventListener() {},
    setAttribute() {},
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode("div"));
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    document: { querySelector: () => null, querySelectorAll: () => [] },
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
  view.node = makeNode;
  view.text = (id, text) => (byId(id).textContent = text);
  view.number = String;
  view.icon = () => makeNode("svg");
  const milestones = model.milestones([]).map((m, i) => {
    const tier = [1, 2, 2, 0, 0, 0, 1, 0, 0][i];
    const target = m.levels[tier].threshold;
    const metric = tier > 0 ? m.levels[tier - 1].threshold : 0;
    return {
      ...m,
      unlocked: tier > 0,
      tier,
      tierName: tier ? m.levels[tier - 1].name : "Locked",
      metric,
      target,
      remaining: target - metric,
      nextTier: m.levels[tier].name,
      progress: metric / target,
    };
  });
  view.getMilestones = () => milestones;
  view.renderMilestones();
  assert.equal(byId("milestones-unlocked").textContent, 4);
  assert.equal(byId("milestones-total").textContent, "/9");
  assert.match(byId("milestones-upgradable").textContent, /4/);
  const segments = byId("milestone-meter").children;
  assert.equal(segments.length, 2);
  assert.deepEqual(
    segments.map((el) => el.dataset.tier),
    ["1", "2"],
  );
  assert.equal(segments[0].style.width, (2 / 9) * 100 + "%");
  const legends = byId("milestone-tier-counts").children;
  assert.deepEqual(
    legends.map((pill) => pill.children[2].textContent),
    ["2", "2"],
  );
  const cards = byId("milestone-grid").children;
  assert.equal(cards.length, 9);
  assert.equal(cards[0].dataset.milestoneId, "papers");
  const find = (node, cls) =>
    node.className === cls
      ? node
      : node.children.map((child) => find(child, cls)).find(Boolean);
  assert.equal(find(cards[0], "progress-track").children[0].style.width, "25%");
  assert.match(find(cards[0], "milestone-goal").textContent, /150/);
  assert.ok(find(cards.at(-1), "progress-track"));
  assert.equal(find(cards[0], "milestone-earned"), undefined);
  milestones[0].levels[0].reachedAt = "2025-11-09";
  view.date = (value) => value;
  view.milestoneOrder = "recent";
  view.renderMilestones({ reorder: true });
  const recent = byId("milestone-grid").children;
  assert.equal(recent[0].dataset.milestoneId, "rhythm");
  assert.equal(find(recent[0], "milestone-earned").textContent, "2025-11-09");
  assert.equal(find(recent[1], "milestone-earned"), undefined);
  assert.equal(find(recent.at(-1), "milestone-earned"), undefined);
  const markup = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.doesNotMatch(markup, /milestone-suggest|milestones-percent/);
  for (const mode of ["all", "next", "recent"])
    assert.ok(markup.includes('data-badge-sort="' + mode + '"'));
});

test("Top Focus lives in Workspace and keeps its filters and period independent from activity", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const overviewNavPos = xhtml.indexOf('data-view="overview"');
  const activityNavPos = xhtml.indexOf('data-view="activity"');
  const rankingsNavPos = xhtml.indexOf('data-view="rankings"');
  const discoveryPos = xhtml.indexOf('data-l10n-id="nav-caption-discovery"');
  const accountPos = xhtml.indexOf('class="account-block"');
  assert.ok(discoveryPos > 0);
  assert.ok(
    overviewNavPos < activityNavPos &&
      activityNavPos < rankingsNavPos &&
      rankingsNavPos < discoveryPos &&
      discoveryPos < accountPos,
  );

  const nodes = new Map();
  const makeNode = (tag, cls, text) => ({
    tag,
    className: cls || "",
    textContent: text ?? "",
    value: "",
    hidden: false,
    disabled: false,
    style: { setProperty() {} },
    dataset: {},
    children: [],
    classList: { toggle() {} },
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode("div"));
    return nodes.get(id);
  };
  const toolbar = { hidden: false };
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: (sel) =>
        sel === ".toolbar" ? toolbar : { textContent: "", scrollTop: 0 },
      querySelectorAll: () => [],
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    },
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
  view.node = makeNode;
  view.icon = () => makeNode("svg");
  view.text = (id, text) => (byId(id).textContent = text);
  view.number = String;
  view.compact = String;
  view.date = () => "Dec 5";
  view.notice = () => {};
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};
  view.renderFilters = () => {};
  view.renderOverview = () => {};
  view.renderActivity = () => {};
  view.renderRankings = () => {};
  view.renderMilestones = () => {};
  view.activities = [
    {
      id: 1,
      libraryId: 1,
      articleId: 10,
      articleTitle: "Note Item",
      timestamp: "2026-12-05T10:00:00Z",
      activityType: "add_note",
      topicTags: ["NLP"],
    },
    {
      id: 2,
      libraryId: 1,
      articleId: 11,
      articleTitle: "Reading Item",
      timestamp: "2026-12-05T11:00:00Z",
      activityType: "open_file",
      topicTags: ["Vision"],
    },
  ];
  view.libraries = [{ id: 1, type: "user", name: "My Library" }];
  view.ready = true;

  // Switching to rankings hides activity focus banner.
  view.focusedArticles = new Set(["1:10"]);
  view.switchView("rankings");
  assert.equal(byId("focus-filter").hidden, true);
  assert.equal(toolbar.hidden, false);

  // Changing period in Top Focus does not affect workspace period.
  view.setPeriod("all");
  assert.equal(view.rankingPeriod, "all");
  assert.equal(view.period, "month");

  // Workspace activity/tag filters do not narrow Top Focus rankingRows.
  view.switchView("activity");
  byId("filter-type").value = "notes";
  view.tags.add("NLP");
  view.render();
  assert.equal(view.filtered.length, 1);
  assert.equal(view.rankingRows.length, 2);
});

test("switching to milestones silently refreshes publications without redundant redraws or stale overwrites", async () => {
  const nodes = new Map();
  const makeNode = (tag, cls, text) => ({
    tag,
    className: cls || "",
    textContent: text ?? "",
    value: "",
    hidden: false,
    disabled: false,
    style: { setProperty() {} },
    dataset: {},
    children: [],
    classList: { toggle() {} },
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode("div"));
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {}, closed: false },
    document: {
      querySelector: () => ({ textContent: "", scrollTop: 0 }),
      querySelectorAll: () => [],
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    },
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
  view.node = makeNode;
  view.icon = () => makeNode("svg");
  view.text = (id, text) => (byId(id).textContent = text);
  view.number = String;
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};
  view.render = () => {};
  const notices = [];
  view.notice = (message) => notices.push(message);

  let renderCount = 0;
  view.renderMilestones = () => {
    renderCount += 1;
  };
  const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));

  const initialPubs = [
    { id: 1, itemType: "journalArticle", title: "Paper 1", creators: [] },
  ];
  const updatedPubs = [
    { id: 1, itemType: "journalArticle", title: "Paper 1", creators: [] },
    { id: 2, itemType: "conferencePaper", title: "Paper 2", creators: [] },
  ];

  // 1. Changed publications trigger an immediate render + silent refresh render.
  let nextResponse = () => Promise.resolve(updatedPubs);
  view.publications = initialPubs;
  view.ready = true;
  view.manager = {
    getDashboardPublications: () => nextResponse(),
  };

  view.switchView("milestones");
  assert.equal(renderCount, 1);
  await flushMicrotasks();
  assert.equal(renderCount, 2);
  assert.deepEqual(view.publications, updatedPubs);
  assert.equal(notices.length, 0);
  assert.equal(byId("refresh-btn").disabled, false);

  // 2. Unchanged publications do not trigger a second render.
  renderCount = 0;
  nextResponse = () =>
    Promise.resolve([
      { id: 1, itemType: "journalArticle", title: "Paper 1", creators: [] },
      { id: 2, itemType: "conferencePaper", title: "Paper 2", creators: [] },
    ]);
  view.switchView("overview");
  view.switchView("milestones");
  assert.equal(renderCount, 1);
  await flushMicrotasks();
  assert.equal(renderCount, 1);

  // 3. Stale out-of-order response is ignored when a newer request resolves first.
  renderCount = 0;
  let resolveSlow;
  const slowPromise = new Promise((resolve) => {
    resolveSlow = resolve;
  });
  const stalePubs = [
    { id: 99, itemType: "book", title: "Stale Paper", creators: [] },
  ];
  const freshPubs = [
    { id: 3, itemType: "bookSection", title: "Fresh Paper", creators: [] },
  ];
  nextResponse = () => slowPromise;
  const firstRefresh = view.refreshPublications();
  nextResponse = () => Promise.resolve(freshPubs);
  const secondRefresh = view.refreshPublications();
  await secondRefresh;
  assert.deepEqual(view.publications, freshPubs);
  assert.equal(renderCount, 1);

  resolveSlow(stalePubs);
  await firstRefresh;
  assert.deepEqual(view.publications, freshPubs);
  assert.equal(renderCount, 1);

  // 4. Rejected query fails silently without wiping existing publications.
  nextResponse = () => Promise.reject(new Error("SQLite busy"));
  await view.refreshPublications();
  assert.deepEqual(view.publications, freshPubs);
  assert.equal(notices.length, 0);
});

test("rankings combine tab counts with deduplicated coverage in the current sort order", () => {
  const nodes = new Map();
  const makeNode = (tag, cls, text) => ({
    tag,
    className: cls || "",
    textContent: text ?? "",
    title: "",
    style: {},
    dataset: {},
    children: [],
    classList: {
      toggle(name, force) {
        const set = new Set(
          String(this.owner.className).split(/\s+/).filter(Boolean),
        );
        if (force) set.add(name);
        else set.delete(name);
        this.owner.className = [...set].join(" ");
      },
    },
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    addEventListener() {},
    setAttribute() {},
  });
  const byId = (id) => {
    if (!nodes.has(id)) {
      const n = makeNode("div");
      n.classList.owner = n;
      nodes.set(id, n);
    }
    return nodes.get(id);
  };
  const nodeWithOwner = (tag, cls, text) => {
    const n = makeNode(tag, cls, text);
    n.classList.owner = n;
    return n;
  };
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: () => ({}),
      querySelectorAll: () => [],
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    },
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
  view.node = nodeWithOwner;
  view.text = (id, text) => (byId(id).textContent = String(text));
  view.number = String;
  view.date = () => "Dec 6";

  // 4 articles with 6+2+1+1 = 10 activities; shared coauthors must cap Top 3 share at <= 100%.
  const ts = "2026-12-05T10:00:00Z";
  view.rankingRows = [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: i + 1,
      libraryId: 1,
      articleId: 1,
      articleTitle: "A1",
      timestamp: ts,
      activityType: "open_file",
    })),
    ...Array.from({ length: 2 }, (_, i) => ({
      id: 10 + i,
      libraryId: 1,
      articleId: 2,
      articleTitle: "A2",
      timestamp: ts,
      activityType: "open_file",
    })),
    {
      id: 20,
      libraryId: 1,
      articleId: 3,
      articleTitle: "A3",
      timestamp: ts,
      activityType: "open_file",
    },
    {
      id: 30,
      libraryId: 1,
      articleId: 4,
      articleTitle: "A4",
      timestamp: ts,
      activityType: "open_file",
    },
  ];
  view.relations = [
    {
      libraryId: 1,
      articleId: 1,
      authors: [
        { id: 1, name: "Auth 1" },
        { id: 2, name: "Auth 2" },
      ],
      journal: { id: 1, name: "J1" },
    },
    {
      libraryId: 1,
      articleId: 2,
      authors: [
        { id: 1, name: "Auth 1" },
        { id: 3, name: "Auth 3" },
      ],
      journal: { id: 2, name: "J2" },
    },
    {
      libraryId: 1,
      articleId: 3,
      authors: [{ id: 4, name: "Auth 4" }],
      journal: { id: 3, name: "J3" },
    },
    {
      libraryId: 1,
      articleId: 4,
      authors: [{ id: 5, name: "Auth 5" }],
      journal: { id: 4, name: "J4" },
    },
  ];

  // Articles ranking: 4 total, Top 3 = 6+2+1 = 9 / 10 = 90%.
  view.ranking = "articles";
  view.renderRankings();
  assert.equal(byId("ranking-count-articles").textContent, "4");
  assert.equal(byId("ranking-count-authors").textContent, "5");
  assert.equal(byId("ranking-count-journals").textContent, "4");
  assert.match(byId("ranking-coverage").textContent, /90%/);
  assert.equal(byId("ranking-meter-fill").style.width, "90%");
  const rows = byId("ranking-rows");
  assert.equal(rows.children[0].children.length, 10);

  // An ascending sort places the three less active articles first (1+1+2).
  view.rankSort = { key: "count", direction: "ascending" };
  view.renderRankings();
  assert.equal(byId("ranking-meter-fill").style.width, "40%");
  assert.equal(rows.children[0].children[0].children[0].textContent, 1);
  assert.equal(rows.children[0].children[2].textContent, "1.0");
  assert.equal(rows.children[0].children[3].textContent, "1");

  // Auth 1, 2 and 3 cover the same two articles, so 8/10, not 16/10.
  view.rankSort = null;
  view.ranking = "authors";
  view.renderRankings();
  assert.match(byId("ranking-coverage").textContent, /80%/);
  assert.equal(byId("ranking-meter-fill").style.width, "80%");
  assert.equal(rows.children[0].children.length, 11);
  assert.equal(rows.children[0].children[2].textContent, "2");
});

test("initial load keeps toolbar controls stable and floats status notice out of flow", async () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  assert.match(
    xhtml,
    /<html:button[^>]*id="period-next"[^>]*disabled="disabled"[^>]*>/,
  );
  assert.match(
    xhtml,
    /<html:button[^>]*id="period-current"[^>]*disabled="disabled"[^>]*>\s*↺\s*<\/html:button\s*>/,
  );
  assert.doesNotMatch(
    xhtml,
    /<html:button[^>]*id="period-current"[^>]*>\s*This month\s*<\/html:button\s*>/,
  );
  assert.match(
    xhtml,
    /<html:div[^>]*id="dashboard-status"[^>]*class="notice loading"[^>]*>/,
  );
  assert.match(xhtml, /<html:span id="all-active-days">—<\/html:span\s*>/);

  // Styles are split by view and concatenated through the import entry.
  const cssEntry = fs.readFileSync("src/styles/dashboard.css", "utf8");
  const css = [...cssEntry.matchAll(/@import\s+"\.\/([^"]+)";/g)]
    .map((match) => fs.readFileSync(path.join("src/styles", match[1]), "utf8"))
    .join("");
  assert.match(css, /\.workspace-scroll\s*\{[^}]*position:\s*relative;/);
  assert.match(css, /#dashboard-status\.notice\s*\{[^}]*position:\s*absolute;/);
  assert.match(css, /\.toolbar-dates\s*\{[^}]*overflow-y:\s*hidden;/);
  assert.doesNotMatch(css, /\.page-header .*\.overview-total|\.top-article\b/);
  assert.match(css, /\.category-card:focus-visible/);
  assert.match(css, /\.heatmap\s*\{[^}]*min-height:\s*100px;/);
  const overviewPanelMatch = css.match(
    /#view-overview:not\(\[hidden\]\)\s*\{[^}]*\}/,
  );
  assert.ok(overviewPanelMatch);
  assert.doesNotMatch(overviewPanelMatch[0], /min-height:\s*100%/);

  const nodes = new Map();
  const makeNode = (id) => ({
    id,
    value: "",
    textContent: "",
    className: "",
    title: "",
    hidden: false,
    disabled: false,
    attributes: {},
    style: {},
    children: [],
    get firstChild() {
      return this.children[0] || null;
    },
    addEventListener() {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
    replaceChildren(...items) {
      this.children = items;
    },
    appendChild(child) {
      this.children.push(child);
    },
    append(...items) {
      this.children.push(...items);
    },
    classList: { toggle() {} },
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode(id));
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    document: {
      title: "",
      addEventListener() {},
      getElementById: byId,
      querySelector: () => ({ textContent: "" }),
      querySelectorAll: () => [],
      createElementNS: () => makeNode("ns"),
    },
    console,
    ZoTracerDashboard: model,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  view.bind();

  assert.ok(byId("selected-period").textContent.length > 0);
  assert.equal(byId("period-current").textContent, "↺");
  assert.equal(byId("period-current").disabled, true);
  assert.equal(byId("period-next").disabled, true);

  let statusClassDuringLoad = "";
  view.manager = {
    async init() {},
    async getDashboardActivities() {
      statusClassDuringLoad = byId("dashboard-status").className;
      return [];
    },
    async getDashboardRelations() {
      return [];
    },
    async getDashboardPublications() {
      return [];
    },
    async getDashboardCollections() {
      return { relations: [], collections: [], libraries: [] };
    },
  };
  view.render = () => {};
  await view.loadData();
  assert.equal(statusClassDuringLoad, "notice loading");
  assert.equal(byId("dashboard-status").hidden, true);
});

test("openArticle opens annotation in Zotero reader and falls back to article selection", async () => {
  const fileOpenCalls = [];
  const readerOpenCalls = [];
  const selectCalls = [];
  let focusCalls = 0;
  let restoreCalls = 0;
  let itemsMap = new Map();
  let itemsByKeyMap = new Map();
  let fileOpenResult = true;
  let fileHandlersAvailable = true;

  const mainWindow = {
    STATE_MINIMIZED: 2,
    windowState: 2,
    restore() {
      restoreCalls++;
      this.windowState = 0;
    },
    focus() {
      focusCalls++;
    },
  };

  const context = {
    window: { addEventListener() {} },
    console,
    ZoTracerDashboard: model,
    Zotero: {
      getMainWindow: () => mainWindow,
      getActiveZoteroPane: () => ({
        selectItem(id) {
          selectCalls.push(id);
        },
      }),
      Items: {
        async getAsync(id) {
          return itemsMap.get(id) || null;
        },
        async getByLibraryAndKeyAsync(libraryId, key) {
          return itemsByKeyMap.get(`${libraryId}:${key}`) || null;
        },
      },
      get FileHandlers() {
        return fileHandlersAvailable
          ? {
              async open(item, params) {
                fileOpenCalls.push({ item, params });
                return fileOpenResult;
              },
            }
          : null;
      },
      Reader: {
        async open(itemID, location) {
          readerOpenCalls.push({ itemID, location });
        },
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;

  const attachment = {
    id: 200,
    key: "ATTKEY01",
    parentItemID: 100,
    deleted: false,
  };
  const annotation = {
    id: 300,
    key: "ANNKEY01",
    parentItemID: 200,
    deleted: false,
    isAnnotation: () => true,
  };
  itemsMap.set(200, attachment);
  itemsMap.set(300, annotation);

  // 1. Live annotation row opens Zotero.FileHandlers.open with location.annotationID and does not selectItem.
  const opened = await view.openArticle({
    articleId: 100,
    libraryId: 1,
    itemType: "annotation",
    annotationId: 300,
    annotationKey: "ANNKEY01",
    attachmentId: 200,
  });
  assert.equal(opened, true);
  assert.equal(restoreCalls, 1);
  assert.equal(focusCalls, 1);
  assert.equal(selectCalls.length, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(fileOpenCalls)), [
    { item: attachment, params: { location: { annotationID: "ANNKEY01" } } },
  ]);

  // 2. Annotation resolved without attachmentId on the row uses annotation.parentItemID.
  fileOpenCalls.length = 0;
  itemsByKeyMap.set("1:ANNKEY01", annotation);
  await view.openArticle({
    articleId: 100,
    libraryId: 1,
    itemType: "annotation",
    annotationKey: "ANNKEY01",
  });
  assert.equal(fileOpenCalls.length, 1);
  assert.equal(fileOpenCalls[0].item, attachment);
  assert.deepEqual(JSON.parse(JSON.stringify(fileOpenCalls[0].params)), {
    location: { annotationID: "ANNKEY01" },
  });
  assert.equal(selectCalls.length, 0);

  // 3. Fallback to Zotero.Reader.open when FileHandlers is unavailable.
  fileHandlersAvailable = false;
  await view.openArticle({
    articleId: 100,
    libraryId: 1,
    itemType: "annotation",
    annotationId: 300,
    annotationKey: "ANNKEY01",
    attachmentId: 200,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(readerOpenCalls)), [
    { itemID: 200, location: { annotationID: "ANNKEY01" } },
  ]);
  assert.equal(selectCalls.length, 0);

  // 4. Fallback to selectItem when FileHandlers.open returns false (e.g. missing PDF).
  fileHandlersAvailable = true;
  fileOpenResult = false;
  await view.openArticle({
    articleId: 100,
    libraryId: 1,
    itemType: "annotation",
    annotationId: 300,
    annotationKey: "ANNKEY01",
    attachmentId: 200,
  });
  assert.deepEqual(selectCalls, [100]);

  // 5. Deleted annotation or delete_annotation event selects the parent article instead of opening reader.
  fileOpenResult = true;
  fileOpenCalls.length = 0;
  selectCalls.length = 0;
  itemsMap.set(301, { ...annotation, id: 301, deleted: true });
  await view.openArticle({
    articleId: 100,
    libraryId: 1,
    itemType: "annotation",
    annotationId: 301,
    annotationKey: "ANNDEAD1",
    attachmentId: 200,
  });
  await view.openArticle({
    articleId: 100,
    libraryId: 1,
    itemType: "annotation",
    activityType: "delete_annotation",
    annotationId: 300,
    annotationKey: "ANNKEY01",
    attachmentId: 200,
  });
  assert.equal(fileOpenCalls.length, 0);
  assert.deepEqual(selectCalls, [100, 100]);
});

test("renderActivityGroup routes annotation excerpts and locate buttons to exact annotations", async () => {
  class Element {
    constructor(tag, cls, text) {
      this.tag = tag;
      this.className = cls || "";
      this.textContent = text || "";
      this.children = [];
      this.dataset = {};
      this.attributes = {};
      this.listeners = {};
      this.disabled = false;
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
    setAttribute(k, v) {
      this.attributes[k] = v;
    }
    all() {
      return [this, ...this.children.flatMap((n) => (n.all ? n.all() : []))];
    }
  }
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
  view.node = (...args) => new Element(...args);
  view.icon = () => new Element("svg");
  const opened = [];
  view.openArticle = (row) => opened.push(row);

  const annRow1 = {
    id: 1,
    timestamp: "2026-12-06T10:00:00.000Z",
    activityType: "highlight_annotation",
    itemType: "annotation",
    libraryId: 1,
    articleId: 10,
    articleTitle: "Paper A",
    attachmentId: 20,
    annotationId: 31,
    annotationKey: "KEY00031",
    annotationText: "First highlighted sentence",
    annotationTitle: "Limits of the evidence",
  };
  const annRow2 = {
    id: 2,
    timestamp: "2026-12-06T10:05:00.000Z",
    activityType: "modify_annotation",
    itemType: "annotation",
    libraryId: 1,
    articleId: 10,
    articleTitle: "Paper A",
    attachmentId: 20,
    annotationId: 32,
    annotationKey: "KEY00032",
    annotationText: "Second highlighted sentence",
  };

  // Single-annotation group: clicking title or preview opens the annotation directly.
  const singleEntry = view.renderActivityGroup({
    rows: [annRow1],
    types: [{ type: "highlight_annotation", count: 1 }],
    start: annRow1.timestamp,
    end: annRow1.timestamp,
  });
  const singleTitle = singleEntry
    .all()
    .find((n) => n.className === "article-link");
  const singleExcerpt = singleEntry
    .all()
    .find((n) => n.className.includes("operation-excerpt-link"));
  assert.ok(singleTitle);
  assert.ok(singleExcerpt);
  assert.ok(
    singleExcerpt
      .all()
      .some(
        (n) =>
          n.className === "annotation-heading" &&
          n.textContent.includes("Limits of the evidence"),
      ),
  );
  assert.ok(
    singleExcerpt
      .all()
      .some((n) => n.textContent === "First highlighted sentence"),
  );
  singleTitle.listeners.click();
  singleExcerpt.listeners.click();
  assert.deepEqual(JSON.parse(JSON.stringify(opened)), [annRow1, annRow1]);

  // Multi-annotation group: title opens the parent article, while preview excerpts & expanded locate buttons target each annotation.
  opened.length = 0;
  view.fullRows = async (rows) => rows;
  const multiEntry = view.renderActivityGroup({
    rows: [annRow1, annRow2],
    types: [
      { type: "highlight_annotation", count: 1 },
      { type: "modify_annotation", count: 1 },
    ],
    start: annRow1.timestamp,
    end: annRow2.timestamp,
  });
  const multiTitle = multiEntry
    .all()
    .find((n) => n.className === "article-link");
  const multiExcerpts = multiEntry
    .all()
    .filter((n) => n.className.includes("operation-excerpt-link"));
  assert.equal(multiExcerpts.length, 2);
  multiTitle.listeners.click();
  multiExcerpts[1].listeners.click();
  assert.deepEqual(JSON.parse(JSON.stringify(opened)), [
    { articleId: 10 },
    annRow2,
  ]);

  const details = multiEntry
    .all()
    .find(
      (n) => n.tag === "details" && n.className === "activity-group-details",
    );
  details.open = true;
  await details.listeners.toggle();
  const locateButtons = details
    .all()
    .filter((n) => n.className.includes("operation-locate"));
  assert.equal(locateButtons.length, 2);
  opened.length = 0;
  locateButtons[0].listeners.click();
  locateButtons[1].listeners.click();
  assert.deepEqual(JSON.parse(JSON.stringify(opened)), [annRow1, annRow2]);
});

test("standalone activity titles translate item types in every interface language", () => {
  const locales = fs
    .readdirSync("addon/locale")
    .filter((locale) => fs.existsSync(`addon/locale/${locale}/dashboard.ftl`))
    .sort();
  for (const locale of locales) {
    const catalog = new Map();
    for (const line of fs
      .readFileSync(`addon/locale/${locale}/dashboard.ftl`, "utf8")
      .split("\n")) {
      const match = /^([a-z0-9-]+) = (.*)$/.exec(line);
      if (match) catalog.set(match[1], match[2]);
    }
    const expected = catalog
      .get("article-standalone")
      .replace(/\{\s*\$type\s*\}/, catalog.get("discovery-note"));
    const context = {
      window: { addEventListener() {} },
      Zotero: { locale, Prefs: { get: () => locale } },
    };
    vm.createContext(context);
    vm.runInContext(
      CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
      context,
    );
    assert.equal(
      context.view.activityArticleTitle({ itemType: "note" }),
      expected,
    );
    assert.equal(
      context.view.activityArticleTitle({
        articleTitle: "Original title",
        itemType: "note",
      }),
      "Original title",
    );
    assert.ok(
      !context.view
        .activityArticleTitle({ itemType: "customType" })
        .includes("customType"),
    );
  }
});

test("year period switcher and trend navigation support Overview, Activity, and Rankings", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const monthIdx = xhtml.indexOf('data-period="month"');
  const yearIdx = xhtml.indexOf('data-period="year"');
  const allIdx = xhtml.indexOf('data-period="all"');
  assert.ok(monthIdx > -1 && yearIdx > monthIdx && allIdx > yearIdx);
  assert.equal(model.recommendedTrendUnit("year", null, []), "month");

  const nodes = new Map();
  const makeNode = (tag = "div", className = "", text = "") => ({
    tag,
    className,
    textContent: text ?? "",
    value: "all",
    hidden: false,
    disabled: false,
    title: "",
    attributes: {},
    style: {},
    children: [],
    classList: {
      toggle(name, on) {
        const set = new Set(
          String(this._owner.className || "")
            .split(/\s+/)
            .filter(Boolean),
        );
        if (on) set.add(name);
        else set.delete(name);
        this._owner.className = [...set].join(" ");
      },
    },
    setAttribute(k, v) {
      this.attributes[k] = String(v);
    },
    removeAttribute(k) {
      delete this.attributes[k];
    },
    replaceChildren(...items) {
      this.children = [...items];
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.children.push(item);
    },
    addEventListener() {},
  });
  const wrapNode = (n) => {
    n.classList._owner = n;
    return n;
  };
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, wrapNode(makeNode("div")));
    return nodes.get(id);
  };
  const periodButtons = ["today", "week", "month", "year", "all", "custom"].map(
    (period) =>
      wrapNode({
        ...makeNode("button"),
        dataset: { period },
      }),
  );
  const context = {
    window: { addEventListener() {} },
    Zotero: { locale: "en-US", Prefs: { get: () => "en-US" } },
    document: {
      querySelector: (sel) =>
        sel === ".toolbar"
          ? { hidden: false, textContent: "" }
          : { textContent: "", scrollTop: 0 },
      querySelectorAll: (sel) => (sel === "[data-period]" ? periodButtons : []),
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    },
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
  view.node = (t, c, x) => wrapNode(makeNode(t, c, x));
  view.icon = () => makeNode("svg");
  view.text = (id, t) => (byId(id).textContent = t);
  view.number = String;
  view.compact = String;
  view.date = (d) => model.dayKey(d);
  view.notice = () => {};
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};
  view.renderFilters = () => {};
  view.renderOverview = () => {};
  view.renderActivity = () => {};
  view.renderRankings = () => {};
  view.renderMilestones = () => {};
  view.activities = [];
  view.libraries = [{ id: 1, type: "user", name: "My Library" }];
  view.ready = true;

  // Overview / Activity year selection and shifting
  view.switchView("overview");
  view.setPeriod("year");
  assert.equal(view.period, "year");
  assert.equal(byId("period-navigation").hidden, false);
  assert.equal(byId("custom-range").hidden, true);
  assert.equal(
    periodButtons.find((b) => b.dataset.period === "year").attributes[
      "aria-pressed"
    ],
    "true",
  );
  assert.equal(byId("period-current").disabled, true);
  const currentYear = new Date().getFullYear();
  assert.equal(view.activityWindowStart(), +new Date(currentYear - 1, 0, 1));
  view.shiftSelectedPeriod(-1);
  assert.equal(view.range.start.getFullYear(), currentYear - 1);
  assert.equal(view.activityWindowStart(), +new Date(currentYear - 2, 0, 1));
  assert.equal(byId("period-next").disabled, false);
  assert.equal(byId("period-current").disabled, false);

  // Rankings keeps independent year period navigation
  view.switchView("rankings");
  view.setPeriod("year");
  assert.equal(view.rankingPeriod, "year");
  assert.equal(byId("period-navigation").hidden, false);
  view.shiftSelectedPeriod(-1);
  assert.equal(view.rankingRange.start.getFullYear(), currentYear - 1);
  assert.equal(view.period, "year");
});

test("activity type, color, and tag filters display unified focus banner across Activity and Overview and clear cleanly", () => {
  const nodes = new Map();
  const makeNode = (tag = "div", className = "", text = "") => {
    const node = {
      tag,
      className,
      textContent: text ?? "",
      value: "all",
      hidden: false,
      disabled: false,
      title: "",
      attributes: {},
      style: {},
      children: [],
      classList: {
        toggle(name, on) {
          const set = new Set(
            String(node.className || "")
              .split(/\s+/)
              .filter(Boolean),
          );
          if (on) set.add(name);
          else set.delete(name);
          node.className = [...set].join(" ");
        },
      },
      setAttribute(k, v) {
        node.attributes[k] = String(v);
      },
      removeAttribute(k) {
        delete node.attributes[k];
      },
      replaceChildren(...items) {
        node.children = [...items];
      },
      append(...items) {
        node.children.push(...items);
      },
      appendChild(item) {
        node.children.push(item);
      },
      all() {
        return [
          node,
          ...node.children.flatMap((c) => (c?.all ? c.all() : [c])),
        ];
      },
      addEventListener() {},
    };
    return node;
  };
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode("div"));
    return nodes.get(id);
  };
  const context = {
    window: { addEventListener() {} },
    Zotero: { locale: "en-US", Prefs: { get: () => "en-US" } },
    document: {
      createElementNS: (_ns, tag) => makeNode(tag),
      querySelector: () => ({ hidden: false, textContent: "", scrollTop: 0 }),
      querySelectorAll: () => [],
      createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    },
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
  view.node = makeNode;
  view.icon = () => makeNode("svg");
  view.text = (id, t) => (byId(id).textContent = t);
  view.number = String;
  view.compact = String;
  view.date = () => "Dec 5";
  view.notice = () => {};
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};
  view.renderFilters = () => {};
  view.renderOverview = () => {};
  view.renderActivity = () => {};
  view.renderRankings = () => {};
  view.renderMilestones = () => {};
  view.activities = [
    {
      id: 1,
      libraryId: 1,
      articleId: 10,
      articleTitle: "Annotated Paper",
      timestamp: "2026-12-05T10:00:00Z",
      activityType: "highlight_annotation",
      annotationColor: "#ffd400",
      topicTags: ["NLP", "Learning", "Dialogic", "Creativity"],
    },
  ];
  view.libraries = [{ id: 1, type: "user", name: "My Library" }];
  view.ready = true;
  view.view = "activity";

  // Initially hidden when no focus or activity filter is set
  view.render();
  assert.equal(byId("focus-filter").hidden, true);

  // Applying type, color, and tag filters in Activity surfaces unified banner
  byId("filter-type").value = "annotations";
  view.colors.add("#ffd400");
  view.tags.add("NLP");
  view.tags.add("Learning");
  view.tags.add("Dialogic");
  view.tags.add("Creativity");
  byId("tag-search").value = "nl";
  view.render();

  assert.equal(byId("focus-filter").hidden, false);
  assert.equal(byId("clear-focus").textContent, "Clear filters");
  const bannerNodes = byId("focus-label").all();
  assert.ok(
    bannerNodes.some((n) =>
      String(n.textContent || "").includes("Activity type: Annotations"),
    ),
  );
  assert.ok(
    bannerNodes.some(
      (n) =>
        n.className === "focus-color-dot" &&
        n.style?.backgroundColor === "#ffd400",
    ),
  );
  assert.ok(
    bannerNodes.some((n) =>
      String(n.textContent || "").includes("Creativity, Dialogic, Learning +1"),
    ),
  );

  // Banner stays visible when switching to Overview, hides in Rankings, and returns in Overview
  view.switchView("overview");
  assert.equal(byId("focus-filter").hidden, false);
  view.switchView("rankings");
  assert.equal(byId("focus-filter").hidden, true);
  view.switchView("overview");
  assert.equal(byId("focus-filter").hidden, false);

  // Clearing filters removes type/color/tags/focus while preserving scope
  view.scope = "personal";
  view.clearFocusFilters();
  assert.equal(byId("filter-type").value, "all");
  assert.equal(view.colors.size, 0);
  assert.equal(view.tags.size, 0);
  assert.equal(byId("tag-search").value, "");
  assert.equal(byId("focus-filter").hidden, true);
  assert.equal(view.scope, "personal");

  // Article focus alone uses focus-clear wording
  view.focusArticles(["1:10"], "Annotated Paper");
  assert.equal(byId("focus-filter").hidden, false);
  assert.equal(byId("clear-focus").textContent, "Clear focus");
  assert.ok(
    byId("focus-label")
      .all()
      .some((n) =>
        String(n.textContent || "").includes("Exploring Annotated Paper"),
      ),
  );
});

test("loadData only asks SQL for the window the current view needs", async () => {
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
  const nodes = new Map();
  view.byId = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        value: "",
        disabled: false,
        hidden: false,
        textContent: "",
        setAttribute(name, value) {
          this[name] = value;
        },
        className: "",
      });
    return nodes.get(id);
  };
  view.render = () => {};
  view.renderScopeControls = () => {};
  view.text = () => {};
  view.notice = () => {};
  view.debug = () => {};
  const requests = [];
  let summaries = 0;
  let annualQueries = 0;
  const edits = [
    {
      timestamp: "2024-03-01",
      activityType: "modify_item",
      articleId: 3,
      libraryId: 1,
    },
  ];
  view.manager = {
    getAnnualItemUpdates: async () => {
      annualQueries++;
      return edits;
    },
    getDashboardSummary: async () => {
      summaries++;
    },
    init: async () => {},
    getDashboardActivitiesPage: async ({ from }) => {
      requests.push(from);
      return [];
    },
    getDashboardRelations: async () => [],
    getDashboardCollections: async () => ({
      relations: [],
      collections: [],
      libraries: [],
    }),
    getDashboardPublications: async () => [],
  };

  view.period = "month";
  view.view = "overview";
  await view.loadData();
  assert.equal(summaries, 0);
  const refresh = view.byId("refresh-btn");
  assert.match(refresh.title, /Refresh data/);
  assert.equal(refresh["aria-label"], refresh.title);
  assert.equal(requests.length, 1);
  assert.equal(typeof requests[0], "number");
  assert.ok(requests[0] > 0, "a recent view narrows the SQL range");
  assert.equal(annualQueries, 0);

  view.view = "milestones";
  await view.loadData();
  assert.equal(requests[1], undefined, "milestones need the whole timeline");
  assert.equal(view.annualItemUpdates, edits);
  assert.equal(view.workspaceRows().length, 0);

  view.view = "reports";
  await view.loadData();
  assert.equal(annualQueries, 2);
  assert.equal(view.annualItemUpdates, edits);
  assert.equal(view.workspaceRows().length, 0);
  assert.equal(
    requests[2],
    undefined,
    "reports always need the whole timeline",
  );
});

test("report loads publish complete snapshots and ignore superseded collections", async () => {
  const context = { Zotero: {}, window: {} };
  vm.runInNewContext(CONTROLLER, context);
  const view = context.ZoTracerActivityModule.default;
  const refresh = { setAttribute() {} };
  const errors = [];
  const rendered = [];
  let revision = 0;
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const started = gates.map(() => Promise.withResolvers());
  const windowStart = Date.now() - 1000;
  Object.assign(view, {
    loadedFrom: windowStart,
    ready: true,
    view: "reports",
    byId: () => refresh,
    renderScopeControls() {},
    text() {},
    notice(message, kind) {
      if (kind === "error") errors.push(message);
    },
    render() {
      rendered.push(this.activities[0]?.id);
    },
    manager: {
      async init() {},
      get annotationTitleRevision() {
        return revision;
      },
      async getDashboardActivitiesPage() {
        return [
          { id: revision, timestamp: "2021-09-01", activityType: "add_note" },
        ];
      },
      async getDashboardRelations() {
        return [];
      },
      async getDashboardPublications() {
        return [{ id: revision }];
      },
      async getDashboardCollections() {
        const n = revision++;
        started[n].resolve();
        return gates[n].promise;
      },
    },
  });
  const earlier = view.ensureAllActivities();
  await started[0].promise;
  assert.equal(view.loadedFrom, windowStart);
  assert.equal(view.publications.length, 0);
  const newer = view.loadData();
  await started[1].promise;
  gates[1].resolve({ relations: [], collections: [{ id: 1 }] });
  await newer;
  gates[0].resolve({ relations: [], collections: [{ id: 0 }] });
  await earlier;
  assert.deepEqual(rendered, [1]);
  assert.equal(view.loadedFrom, null);
  assert.equal(view.titleRevision, 1);
  assert.equal(view.collections[0].id, 1);
  assert.equal(view.publications[0].id, 1);
  assert.equal(view.activities[0].id, 1);
  assert.deepEqual(errors, []);
});

test("a failed full load cannot paint recent rows as a complete report", async () => {
  const context = { Zotero: {}, window: {} };
  vm.runInNewContext(CONTROLLER, context);
  const ui = context.ZoTracerActivityModule.default;
  const reports = (await import("../src/dashboard/reports.mjs")).default;
  const windowStart = Date.now() - 1000;
  let errors = 0;
  let loads = 0;
  let paints = 0;
  const host = {
    replaceChildren() {
      paints++;
    },
  };
  Object.assign(ui, {
    view: "reports",
    ready: true,
    loadedFrom: windowStart,
    byId: (id) =>
      id === "reports-view" ? host : id === "refresh-btn" ? {} : null,
    notice() {},
    syncActivityError(message) {
      assert.match(message, /collections unavailable/);
      errors++;
    },
    manager: {
      async init() {},
      async getDashboardActivitiesPage() {
        loads++;
        return [];
      },
      async getDashboardRelations() {
        return [];
      },
      async getDashboardCollections() {
        throw new Error("collections unavailable");
      },
    },
  });
  reports.attach(ui, {}, { document: {} });
  await ui.renderReports();
  assert.equal(errors, 1);
  assert.equal(paints, 0);
  assert.equal(ui.loadedFrom, windowStart);
  assert.equal(ui.lastReport, null);
  await Promise.all([ui.renderReports(), ui.renderReports()]);
  assert.equal(loads, 2, "simultaneous retries share a single load");
  assert.equal(errors, 2);
});

test("leaving a report during publication refresh cannot reopen it", async () => {
  const context = { Zotero: {}, window: {} };
  vm.runInNewContext(CONTROLLER, context);
  const ui = context.ZoTracerActivityModule.default;
  const reports = (await import("../src/dashboard/reports.mjs")).default;
  const publications = Promise.withResolvers();
  let clears = 0;
  const host = {
    replaceChildren() {
      clears++;
    },
  };
  Object.assign(ui, {
    view: "reports",
    ready: true,
    byId: (id) => (id === "reports-view" ? host : null),
    manager: { getDashboardPublications: () => publications.promise },
  });
  reports.attach(ui, {}, { document: {} });
  ui.lastReport = { kind: "month" };
  const pending = ui.renderReports({ entering: true });
  assert.equal(
    ui.lastReport,
    null,
    "previous exports are unavailable immediately",
  );
  assert.equal(clears, 1);
  ui.view = "activity";
  publications.resolve([{ id: 3 }]);
  await pending;
  assert.equal(ui.publications[0].id, 3);
  assert.equal(ui.lastReport, null);
  assert.equal(clears, 1, "the report was not painted after navigation");
});

test("entering milestones from a windowed dashboard loads the full timeline", async () => {
  const context = {
    window: { addEventListener() {} },
    document: {
      querySelector: () => ({ textContent: "", hidden: false, scrollTop: 0 }),
      querySelectorAll: () => [],
    },
    console,
  };
  vm.createContext(context);
  vm.runInContext(
    CONTROLLER + "\nglobalThis.view=ZoTracerActivityModule.default;",
    context,
  );
  const view = context.view;
  const nodes = new Map();
  view.byId = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        value: "",
        disabled: false,
        hidden: false,
        textContent: "",
        setAttribute() {},
        className: "",
        dataset: {},
        children: [],
        replaceChildren(...items) {
          this.children = items;
        },
        append(...items) {
          this.children.push(...items);
        },
      });
    return nodes.get(id);
  };
  const requests = [];
  view.manager = {
    init: async () => {},
    getDashboardActivitiesPage: async ({ from }) => {
      requests.push(from);
      return [];
    },
    getDashboardRelations: async () => [],
    getDashboardCollections: async () => ({
      relations: [],
      collections: [],
      libraries: [],
    }),
    getDashboardPublications: async () => [],
  };
  let renders = 0;
  view.render = () => {
    renders++;
  };
  view.renderMilestones = () => {};
  view.renderScopeControls = () => {};
  view.updateFilterPanel = () => {};
  view.renderFocusBanner = () => {};
  view.setActivityMoreOpen = () => {};
  view.syncPeriodToolbar = () => {};
  view.updatePeriodNavigation = () => {};
  view.text = () => {};
  view.notice = () => {};
  view.debug = () => {};

  // A completed windowed load: entering milestones must fetch all history once.
  view.ready = true;
  view.loadedFrom = Date.now() - 1000;
  view.view = "activity";
  view.switchView("milestones");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(requests, [undefined]);
  assert.equal(view.loadedFrom, null);
  assert.equal(renders, 1);

  // Already on the full timeline: no redundant query.
  view.switchView("milestones");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(requests.length, 1);

  // Clicked while the first load is still running: an empty loadedFrom must
  // not be mistaken for "already full".
  view.ready = false;
  view.loadedFrom = null;
  view.switchView("milestones");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(requests, [undefined, undefined]);
});

test("every dashboard style fragment is wired through the import entry", () => {
  const entry = fs.readFileSync("src/styles/dashboard.css", "utf8");
  const imported = [...entry.matchAll(/@import\s+"\.\/([^"]+)";/g)].map(
    (match) => match[1],
  );
  const files = fs
    .readdirSync("src/styles")
    .filter((name) => name.endsWith(".css") && name !== "dashboard.css")
    .sort();
  assert.deepEqual(imported.slice().sort(), files);
  const css = imported
    .map((name) => fs.readFileSync(path.join("src/styles", name), "utf8"))
    .join("");
  assert.match(css, /\.workspace-scroll\s*\{/);
  assert.match(css, /\.onboarding-backdrop\s*\{/);
});
