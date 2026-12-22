const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");

let script;
before(async () => {
  script = await controllerScript();
});

const headline = (byId) =>
  byId("overview-headline")
    .children.map((part) => part.textContent ?? part)
    .join("");

function setup(locale = "en-US") {
  const nodes = new Map();
  const node = (tag, className, textContent) => ({
    tag,
    className,
    textContent,
    style: {
      setProperty(name, value) {
        this[name] = value;
      },
    },
    clientWidth: 258,
    clientHeight: 175,
    dataset: {},
    value: "",
    children: [],
    get childElementCount() {
      return this.children.length;
    },
    replaceChildren(...items) {
      this.children = items;
    },
    append(...items) {
      this.children.push(...items);
    },
    appendChild(item) {
      this.append(item);
    },
    listeners: {},
    addEventListener(name, handler) {
      this.listeners[name] = handler;
    },
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    classList: { toggle() {} },
  });
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, node("div"));
    return nodes.get(id);
  };
  let clock = +new Date(2026, 11, 20, 12);
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [clock]));
    }
    static now() {
      return clock;
    }
  }
  const context = {
    Date: Clock,
    window: {},
    document: {
      createTextNode: String,
      querySelector: () => ({}),
      querySelectorAll: () => [],
    },
    Zotero: { locale, Prefs: { get: () => locale } },
  };
  vm.runInNewContext(script, context);
  const ui = context.ZoTracerActivityModule.default;
  const row = (id, libraryId, timestamp, activityType = "add_note") => ({
    id,
    libraryId,
    timestamp,
    articleId: id,
    activityType,
    topicTags: ["AI"],
  });
  const rows = [
    row(1, 1, "2025-01-02 08:00:00"),
    row(2, 1, "2026-11-15 13:00:00"),
    row(3, 1, "2026-12-20 09:00:00"),
    row(4, 2, "2026-12-20 09:10:00"),
    row(5, 1, "2026-12-20 11:00:00", "highlight_annotation"),
    row(6, 1, "2026-12-20 19:00:00"),
    row(7, 3, "2026-12-20 08:00:00"),
  ];
  const libraries = [
    { id: 1, type: "user" },
    { id: 2, type: "group" },
    { id: 3, type: "feed" },
  ];
  byId("filter-type").value = "all";
  Object.assign(ui, {
    byId,
    node,
    ready: true,
    activities: rows,
    libraries,
    compact: String,
    icon: () => node("svg"),
    date: ui.model.dayKey,
    renderScopeControls() {},
    renderTagFilters() {},
    renderTrend() {},
    renderActivity() {},
    maybeShowWhatsNew() {},
    manager: {
      async init() {},
      async getDashboardActivitiesPage({ from }) {
        return rows.filter(
          (r) => from == null || +ui.model.dateOf(r.timestamp) >= from,
        );
      },
      async getDashboardRelations() {
        return [];
      },
      async getDashboardCollections() {
        return { libraries, collections: [], relations: [] };
      },
    },
  });
  return {
    ui,
    byId,
    win: context.window,
    zotero: context.Zotero,
    advance: (hours) => {
      clock += hours * 3600000;
    },
  };
}

test("a failed activity reload stays actionable until a retry succeeds and never covers other tools", async () => {
  const { ui, byId } = setup();
  await ui.loadData();
  const stamp = byId("refresh-btn").title;
  const init = ui.manager.init;
  const pending = Promise.withResolvers();
  ui.manager.init = () => pending.promise;
  const loading = ui.refreshDashboard();
  ui.switchView("settings");
  pending.reject(new Error("Cannot read timeline"));
  await loading;
  const banner = byId("activity-load-error");
  assert.equal(banner.hidden, true);
  assert.equal(byId("dashboard-status").hidden, true);
  assert.equal(byId("refresh-btn").title, stamp);
  ui.switchView("activity");
  ui.setActivityType("annotations");
  assert.equal(banner.hidden, false);
  assert.match(
    byId("activity-load-message").textContent,
    /Cannot read timeline/,
  );
  ui.switchView("connectors");
  assert.equal(banner.hidden, true);
  ui.switchView("overview");
  assert.equal(banner.hidden, false);
  ui.manager.init = init;
  await ui.refreshDashboard();
  assert.equal(banner.hidden, true);
});

test("a late timeline refresh does not reopen Radar over an active draft", async () => {
  const { ui } = setup();
  await ui.loadData();
  const pending = Promise.withResolvers();
  ui.manager.init = () => pending.promise;
  const loading = ui.refreshDashboard();
  let opened = 0;
  ui.renderRadar = () => opened++;
  ui.switchView("insights");
  assert.equal(opened, 1);
  pending.resolve();
  await loading;
  assert.equal(opened, 1);
});

test("history uses a separate scoped total, ignores stale replies and reuses complete rows", async () => {
  const { ui, byId } = setup();
  const requests = [];
  ui.manager.getActivityHistory = (scope, groupId) => {
    const { promise, resolve } = Promise.withResolvers();
    requests.push({ scope, groupId, resolve });
    return promise;
  };
  await ui.loadData();
  assert.ok(ui.loadedFrom > 0);
  assert.equal(requests.length, 1);
  assert.equal(byId("first-activity").textContent, "—");
  requests[0].resolve({ first: "2025-01-02 08:00:00", activeDays: 3 });
  await new Promise(setImmediate);
  assert.equal(byId("first-activity").textContent, "2025-01-02");
  assert.match(byId("all-active-days").textContent, /^3 /);
  ui.setPeriod("today");
  assert.equal(requests.length, 1);
  ui.setScope("personal");
  ui.setScope("collaborative", "2");
  assert.equal(requests[2].scope, "collaborative");
  assert.equal(requests[2].groupId, "2");
  requests[2].resolve({ first: "2026-12-20 09:10:00", activeDays: 1 });
  requests[1].resolve({ first: "2025-01-02 08:00:00", activeDays: 3 });
  await new Promise(setImmediate);
  assert.equal(byId("first-activity").textContent, "2026-12-20");
  assert.match(byId("all-active-days").textContent, /^1 /);
  await ui.ensureAllActivities();
  ui.setScope("all");
  assert.equal(requests.length, 3);
  assert.equal(byId("first-activity").textContent, "2025-01-02");
  assert.match(byId("all-active-days").textContent, /^3 /);
});

test("rankings share the displayed month without changing the filtered Records count", () => {
  const { ui, byId } = setup();
  byId("filter-type").value = "notes";
  ui.setScope("personal");
  assert.equal(ui.currentShareSelection().rows.length, 1);
  ui.switchView("rankings");
  ui.shiftSelectedPeriod(-1);
  assert.equal(byId("filter-type").value, "notes");
  const selection = ui.currentShareSelection();
  assert.equal(selection.valid, true);
  assert.match(selection.periodLabel, /Nov/);
  assert.deepEqual(
    Array.from(selection.rows, (r) => r.id),
    [2],
  );
  ui.switchView("activity");
  assert.deepEqual(
    Array.from(ui.currentShareSelection().rows, (r) => r.id),
    [3],
  );
});

test("custom ranges stay independent and a ranking drilldown carries its own dates", () => {
  const { ui, byId } = setup();
  ui.focusRange("2026-12-20", "2026-12-20", 9);
  ui.switchView("rankings");
  byId("date-from").value = "2026-11-01";
  byId("date-to").value = "";
  ui.setPeriod("custom");
  assert.equal(ui.currentShareSelection().valid, false);
  assert.equal(ui.hourFocus, 9);
  assert.equal(byId("ranking-total-count").textContent, "—");
  assert.equal(byId("ranking-top3-percent").textContent, "—");
  ui.switchView("activity");
  assert.equal(ui.currentShareSelection().rows.length, 2);
  ui.switchView("rankings");
  assert.equal(byId("date-to").value, "");
  byId("date-to").value = "2026-11-30";
  ui.render();
  assert.equal(ui.currentShareSelection().rows.length, 1);
  assert.equal(byId("ranking-total-count").textContent, "1");
  ui.focusArticles(["1:2"], "Paper B");
  assert.equal(ui.view, "activity");
  assert.equal(ui.filtered[0].id, 2);
  assert.equal(ui.hourFocus, null);
  assert.equal(byId("date-from").value, "2026-11-01");
});

test("unresolved journal rows remain visible without increasing the journal total", () => {
  const { ui, byId } = setup();
  ui.ranking = "journals";
  ui.relations = ui.activities.slice(2, 5).map(({ articleId, libraryId }) => ({
    articleId,
    libraryId,
    journal: {
      id: articleId,
      name: "Journal A",
      identityStatus: articleId === 5 ? "unresolved" : "identified",
    },
  }));
  ui.switchView("rankings");
  assert.equal(byId("ranking-total-count").textContent, "2");
  assert.equal(
    byId("ranking-dimension-counts").children.at(-1).children.at(-1)
      .textContent,
    "2",
  );
  const rows = byId("ranking-rows").children;
  assert.equal(rows.length, 3);
  const titles = rows.map(
    (row) => row.children[1].children[0].children[1].children[0].textContent,
  );
  assert.equal(titles.filter((title) => title === "Journal A").length, 2);
  assert.ok(titles.includes("Journal A (journal unconfirmed)"));
});

test("tag and type counts follow dates, library, focus and other facets", () => {
  const { ui, byId } = setup();
  const allTypes = () =>
    byId("activity-type-filters").children[0].children.at(-1).textContent;
  ui.setScope("personal");
  assert.equal(ui.tagCounts.get("AI"), 2);
  byId("filter-type").value = "notes";
  ui.render();
  assert.equal(ui.tagCounts.get("AI"), 1);
  assert.equal(allTypes(), "2");
  ui.focusArticles(["1:3"], "Paper A");
  assert.equal(allTypes(), "1");
  ui.clearFocusFilters();
  ui.relations = [{ libraryId: 1, articleId: 3, collectionIDs: [11] }];
  ui.collections = [{ libraryId: 1, id: 11, name: "Classroom" }];
  ui.collectionFocus = { id: "1:11", parent: null };
  ui.render();
  assert.equal(allTypes(), "1");
  assert.equal(ui.tagCounts.get("AI"), 1);
});

test("future events stay out of the heatmap and badges until their timestamp", () => {
  const { ui, byId, advance } = setup();
  ui.render();
  const heat = () => byId("activity-grid").children.at(-1).title;
  const papers = () => ui.getMilestones().find((b) => b.id === "papers").metric;
  assert.match(heat(), /3 activities/);
  assert.equal(papers(), 5);
  advance(7);
  ui.render();
  assert.match(heat(), /4 activities/);
  assert.equal(papers(), 6);
});

test("badges and reports pick up publications as they become current without reloading", async () => {
  const { ui, advance } = setup();
  const { buildPeriodicReport } = await import(
    "../src/dashboard/report-model.mjs"
  );
  advance(8);
  ui.publications = [
    { id: 1, timestamp: "2026-12-21 00:00:00", dateSource: "publication" },
    { id: 2, timestamp: "2026-12-21 12:00:00", dateSource: "publication" },
  ];
  const count = () =>
    ui.getMilestones().find((m) => m.id === "publications").metric;
  const rows = ui.workspaceRows();
  const initial = ui.getMilestones();
  assert.equal(count(), 0);
  advance(3);
  assert.equal(ui.getMilestones(), initial);
  advance(1);
  assert.equal(ui.workspaceRows(), rows);
  assert.equal(count(), 1);
  const report = buildPeriodicReport({
    kind: "year",
    now: new Date(2026, 11, 21),
    allRows: rows,
    publications: ui.publications,
    milestones: ui.getMilestones(),
  });
  assert.equal(report.periodPublications.length, 1);
  assert.ok(report.periodMilestones.some((m) => m.id === "publications"));
  advance(12);
  assert.equal(count(), 2);
  advance(-1);
  assert.equal(count(), 1);
});

test("hour focus selects one local hour and clears on a new period", () => {
  const { ui, byId } = setup();
  ui.focusRange("2026-12-20", "2026-12-20", 9);
  assert.equal(ui.filtered.length, 2);
  assert.match(byId("focus-label").textContent, /09:00/);
  assert.match(ui.currentShareSelection().periodLabel, /09:00/);
  assert.equal(ui.tagCounts.get("AI"), 2);
  ui.setPeriod("today");
  assert.equal(ui.filtered.length, 3);
});

test("hour filters use the same local-clock buckets as the trend, including midnight", () => {
  const { ui } = setup();
  const rows = ["00:00:00", "00:59:59.999", "01:00:00"].map((time, id) => ({
    id,
    timestamp: "2026-12-20 " + time,
    activityType: "add_note",
  }));
  const range = ui.model.periodRange("today");
  const bucket = ui.model.trendBuckets(rows, range, "hour")[0];
  assert.equal(bucket.total, 2);
  assert.equal(
    ui.model.filterActivities(rows, { ...range, hour: 0 }).length,
    bucket.total,
  );
});

test("invalid custom dates remove stale counts, charts and the share selection", () => {
  const { ui, byId } = setup();
  ui.render();
  assert.equal(headline(byId), "3 records across 3 articles");
  byId("date-from").value = "2026-12-21";
  byId("date-to").value = "2026-12-19";
  ui.setPeriod("custom");
  assert.equal(headline(byId), "—");
  assert.equal(byId("daily-rows").children.length, 0);
  assert.equal(ui.currentShareSelection().valid, false);
  assert.equal(ui.filtered.length, 0);
  ui.setScope("personal");
  assert.equal(byId("stat-week").textContent, "2");
  assert.match(byId("activity-grid").children.at(-1).title, /2 activities/);
  ui.setPeriod("today");
  assert.equal(headline(byId), "2 records across 2 articles");
  assert.equal(ui.currentShareSelection().valid, true);
});

test("group actions distinguish an attachment from the parent paper", () => {
  const { ui } = setup();
  const rows = ["journalArticle", "attachment"].map((itemType, i) => ({
    id: i + 1,
    itemType,
    articleId: 1,
    activityType: "add_item",
    timestamp: "2026-12-20 09:0" + i + ":00",
  }));
  const [group] = ui.model.groupActivities(rows);
  const entry = ui.renderActivityGroup(group);
  const badges = entry.children[1].children[0].children;
  assert.deepEqual(
    badges.map((b) => b.textContent),
    rows.map((r) => ui.actionLabel(r)),
  );
  assert.deepEqual(
    badges.map((b) => b.dataset.category),
    ["library", "attachments"],
  );
});

test("one timeline drives the AI research category, actions, scope, rankings and lifetime badges", async () => {
  const { ui, byId } = setup();
  const call = {
    id: -1,
    actor: "ai",
    type: "mcp",
    event: "fulltext",
    activityType: "mcp_fulltext",
    client: "codex",
    tool: "zotero_get_item_fulltext",
    articleId: 3,
    articleKey: "KEY00003",
    articleTitle: "Same paper",
    libraryId: 1,
    timestamp: "2026-12-20 09:02:00",
  };
  ui.activities.find((r) => r.articleId === 3).articleKey = call.articleKey;
  const calls = [
    call,
    {
      ...call,
      id: -2,
      libraryId: 2,
      articleId: 22,
      timestamp: "2026-12-18 10:00:00",
    },
    {
      ...call,
      id: -3,
      libraryId: null,
      articleKey: null,
      articleId: null,
      articleTitle: null,
      event: "search",
      activityType: "mcp_search",
      tool: "search_items",
      resultCount: 17,
    },
  ];
  const load = ui.manager.getDashboardActivitiesPage;
  const requests = [];
  ui.manager.getDashboardActivitiesPage = async (options) => {
    requests.push(options.actor);
    return [...(await load(options)), ...calls];
  };
  await ui.loadData({ allTime: true });
  assert.deepEqual(requests, ["all"]);
  assert.equal(ui.activeActor(), "all");
  assert.equal(headline(byId), "6 records across 4 articles");
  assert.deepEqual(
    byId("category-cards").children.map((c) => c.attributes["data-category"]),
    ["ai", "notes", "annotations"],
  );
  assert.equal(ui.model.rankArticles(ui.rankingRows)[0].count, 2);
  const badges = ui.getMilestones();
  assert.equal(badges.find((b) => b.id === "papers").metric, 6);
  assert.equal(badges.find((b) => b.id === "rhythm").metric, 4);
  ui.switchView("activity");
  const types = byId("activity-type-filters");
  const choose = (label) =>
    types.children
      .find((chip) => chip.children[1].textContent === label)
      .listeners.click();
  choose("AI research");
  assert.equal(ui.filtered.length, 3);
  assert.equal(ui.activeFilterCount(), 1);
  assert.equal(byId("filter-type").value, "ai");
  assert.equal(byId("activity-colors-toggle").hidden, true);
  assert.deepEqual(
    types.children.map((chip) => chip.children[2].textContent),
    ["6", "3", "1", "0", "2", "0", "0", "0", "0"],
  );
  ui.setScope("personal");
  choose("All");
  assert.equal(ui.scope, "personal");
  assert.equal(byId("filter-type").value, "all");
  assert.equal(byId("activity-colors-toggle").hidden, false);
  assert.equal(ui.filtered.length, 3);
  assert.equal(ui.rankingRows.length, 6);
  choose("AI research");
  assert.equal(ui.filtered.length, 1);
  assert.equal(ui.filtered[0].id, -1);
  assert.equal(types.children[1].children.at(-1).textContent, "1");
  assert.equal(types.children.length, 9);
  assert.equal(ui.currentShareSelection().rows.length, 1);
  ui.switchView("activity");
  ui.setScope("collaborative", "2");
  assert.equal(ui.filtered[0].id, -2);
  ui.setScope("all");
  choose("Search");
  assert.equal(byId("filter-type").value, "mcp_search");
  assert.equal(ui.activeFilterCount(), 1);
  choose("AI research");
  assert.equal(ui.filtered.length, 3);
  choose("Search");
  assert.equal(ui.filtered[0].id, -3);
  assert.equal(types.children[2].children.at(-1).textContent, "1");
  ui.switchView("overview");
  assert.equal(headline(byId), "6 records across 4 articles");
  assert.equal(ui.currentShareSelection().actor, "all");
  assert.equal(byId("focus-filter").hidden, true);
  ui.switchView("activity");
  assert.equal(ui.activeActor(), "ai");
  assert.equal(ui.filtered[0].id, -3);
  ui.switchView("rankings");
  assert.equal(ui.currentShareSelection().actor, "all");
  assert.equal(ui.rankingRows.length, 6);
  assert.equal(ui.model.rankArticles(ui.rankingRows).length, 4);
  assert.equal(ui.actionLabel(call), "Full text");
  assert.equal(ui.getMilestones(), badges);
  ui.focusArticles(["2:22"], "Same paper");
  assert.equal(ui.view, "activity");
  assert.equal(ui.activeActor(), "all");
  assert.equal(ui.filtered[0].id, -2);
  assert.equal(ui.filtered.length, 1);
  ui.resetFilters();
  assert.equal(ui.activeActor(), "all");
  assert.deepEqual(requests, ["all"]);
});

test("AI rankings and linked detail pages count one search and navigate every hit", async () => {
  const { ui, byId, zotero } = setup();
  const linkedArticles = Array.from({ length: 101 }, (_, index) => ({
    libraryId: 1,
    articleId: index ? index + 100 : null,
    articleKey: "PAPER" + String(index).padStart(3, "0"),
    articleTitle: "Paper " + index,
  }));
  const search = {
    id: -1,
    type: "mcp",
    actor: "ai",
    activityType: "mcp_search",
    event: "search",
    client: "codex",
    timestamp: "2026-12-20 10:00:00",
    resultCount: 101,
    linkedArticles,
  };
  ui.manager.getDashboardActivitiesPage = async () => [
    search,
    { ...search, id: -2, resultCount: 0, linkedArticles: [] },
  ];
  await ui.loadData({ allTime: true });
  assert.equal(headline(byId), "2 records across 101 articles");
  ui.switchView("activity");
  ui.setActivityType("ai");
  const entry = ui.renderActivityGroup(
    ui.model.groupActivities([ui.filtered[0]])[0],
  );
  const details = entry.children[1].children.at(-1);
  const [summary, operations] = details.children;
  assert.match(summary.textContent, /Linked articles.*101/);
  assert.equal(operations.childElementCount, 0);
  details.open = true;
  await details.listeners.toggle();
  assert.equal(operations.childElementCount, 1);
  const [list, more] = operations.children[0].children.at(-1).children;
  assert.equal(list.childElementCount, 20);
  more.listeners.click();
  assert.equal(list.childElementCount, 40);
  await details.listeners.toggle();
  assert.equal(list.childElementCount, 40);
  const selected = [];
  zotero.getActiveZoteroPane = () => ({
    selectItem: (id) => selected.push(id),
  });
  zotero.Items = {
    getByLibraryAndKeyAsync: async (libraryId, key) => {
      assert.equal(libraryId, 1);
      assert.equal(key, "PAPER000");
      return { id: 100 };
    },
  };
  await list.children[0].children[0].listeners.click();
  await list.children[22].children[0].listeners.click();
  assert.deepEqual(selected, [100, 122]);
  ui.switchView("rankings");
  assert.equal(byId("ranking-top3-percent").textContent, "50%");
  const ranking = byId("ranking-rows").children;
  const next = ranking.at(-1);
  next.remove = () => ranking.pop();
  next.children[0].children[0].listeners.click();
  assert.equal(ranking.length, 101);
  const title = ranking.at(-1).children[1].children[0].children[1].children[0];
  title.listeners.click();
  assert.equal(ui.view, "activity");
  assert.equal(ui.filtered.length, 1);
  assert.equal(ui.filtered[0].linkedArticles.length, 1);
  assert.equal(
    ui.filtered[0].linkedArticles[0].articleTitle,
    title.textContent,
  );
  assert.equal((await ui.fullRows(ui.filtered))[0].linkedArticles.length, 1);
  assert.equal(
    ui.workspaceRows("ai").find((r) => r.id === search.id).linkedArticles
      .length,
    101,
  );
});

test("detail-only AI selections neither fetch nor overwrite historical overview totals", async () => {
  const { ui, byId } = setup();
  const pending = [];
  ui.manager.getActivityHistory = (scope, group, actor) =>
    new Promise((resolve) => pending.push({ actor, resolve }));
  await ui.loadData();
  ui.switchView("activity");
  ui.setActivityType("ai");
  ui.setActivityType("mcp_search");
  byId("date-from").value = "2026-12-21";
  byId("date-to").value = "2026-12-19";
  ui.setPeriod("custom");
  ui.setPeriod("month");
  assert.deepEqual(
    pending.map((p) => p.actor),
    ["all"],
  );
  pending[0].resolve({ first: "2020-10-01", activeDays: 4 });
  await new Promise(setImmediate);
  ui.switchView("overview");
  assert.equal(byId("first-activity").textContent, "2020-10-01");
  assert.match(byId("all-active-days").textContent, /^4 /);
});

test("the shared detail renderer labels MCP clients, results and later opens within the period", () => {
  const { ui } = setup();
  const row = {
    id: -1,
    actor: "ai",
    type: "mcp",
    event: "metadata",
    activityType: "mcp_metadata",
    articleKey: "UNSEEN01",
    client: "cursor",
    tool: "get_item_metadata",
    openedAfter: true,
    firstOpenedAt: +new Date(2026, 11, 16),
    timestamp: "2026-12-15 10:00:00",
  };
  ui.range = { end: new Date(2026, 11, 15, 23) };
  assert.equal(ui.activityArticleTitle(row), "UNSEEN01");
  assert.match(ui.originLabel(row), /Cursor.*get_item_metadata/);
  assert.doesNotMatch(ui.originLabel(row), /Opened later/);
  ui.range.end = new Date(2026, 11, 17);
  assert.match(ui.originLabel(row), /Opened later/);
  const search = {
    ...row,
    articleKey: null,
    activityType: "mcp_search",
    event: "search",
    resultCount: 17,
    tool: "search_items",
  };
  assert.match(ui.originLabel(search), /17/);
  assert.doesNotMatch(ui.originLabel(search), /Opened later/);
  const entry = ui.renderActivityGroup(ui.model.groupActivities([search])[0]);
  assert.equal(entry.dataset.category, "ai");
  assert.match(ui.actionLabel(search), /Search/i);
});

test("a new receipt refreshes a cached timeline without resetting the library or AI category", async () => {
  const { ui } = setup();
  const request = [];
  const load = ui.manager.getDashboardActivitiesPage;
  const extra = [];
  ui.manager.getDashboardActivitiesPage = async (options) => {
    request.push(options.actor);
    return [...(await load(options)), ...extra];
  };
  await ui.loadData();
  ui.setScope("collaborative", "2");
  ui.switchView("activity");
  ui.setActivityType("ai");
  ui.switchView("connectors");
  extra.push({
    id: -1,
    actor: "ai",
    type: "mcp",
    event: "metadata",
    libraryId: 2,
    articleKey: "ABCD1234",
    timestamp: "2026-12-20 10:24:00",
    activityType: "mcp_metadata",
  });
  ui.invalidateActivities();
  assert.equal(request.length, 1);
  ui.switchView("activity");
  await new Promise(setImmediate);
  assert.deepEqual(request, ["all", "all"]);
  assert.equal(ui.activeActor(), "ai");
  assert.equal(ui.groupId, "2");
  assert.equal(ui.filtered[0].articleKey, "ABCD1234");
  const rank = ui.model.rankArticles(ui.filtered)[0];
  assert.equal(rank.title, "ABCD1234");
  assert.equal(rank.untitled, false);
});

test("CSV uses the same selected rows and distinguishes AI and human sources", async () => {
  const { ui, zotero } = setup();
  let csv = "";
  zotero.ZoTracer = {
    data: {
      ztoolkit: {
        FilePicker: class {
          async open() {
            return "out.csv";
          }
        },
      },
    },
  };
  zotero.File = {
    async putContentsAsync(_, data) {
      csv = data;
    },
  };
  ui.activities.push({
    id: -3,
    timestamp: "2026-12-20 09:00:00",
    actor: "ai",
    activityType: "mcp_search",
    client: "local-api",
    agent: "codex",
    libraryId: 1,
    linkedArticles: [
      { libraryId: 1, articleTitle: "Alpha", articleKey: "AAAA1111" },
      { libraryId: 1, articleTitle: "Beta", articleKey: "BBBB2222" },
    ],
  });
  ui.manager.getDashboardDetails = async (ids) =>
    ui.activities.filter((r) => ids.includes(r.id));
  ui.render();
  await ui.exportCSV();
  assert.match(csv, /"Activity source"/);
  assert.match(csv, /"Human"/);
  assert.match(csv, /"Search","AI · Codex"/);
  assert.match(csv, /"Alpha \| Beta","1 \| 1","AAAA1111 \| BBBB2222"/);
  ui.switchView("activity");
  ui.setActivityType("ai");
  await ui.exportCSV();
  assert.equal(csv.split("\r\n").length, 2);
  assert.doesNotMatch(csv, /"Human"/);
});

test("Records lets people combine annotation colors without losing the other color counts", () => {
  const { ui, byId } = setup();
  for (const row of ui.activities.filter((row) => [3, 4, 5].includes(row.id))) {
    row.activityType = "highlight_annotation";
    row.annotationColor = row.id === 4 ? "#ff6666" : "#ffd400";
  }
  ui.switchView("activity");
  ui.toggleActivityColors();
  const palette = byId("color-filters");
  const counts = () =>
    palette.children.map((chip) => chip.children[1].textContent);
  assert.deepEqual(counts(), ["2", "1"]);
  assert.equal(byId("clear-colors").disabled, true);
  palette.children[0].listeners.click();
  assert.equal(ui.filtered.length, 2);
  assert.equal(byId("clear-colors").disabled, false);
  assert.deepEqual(counts(), ["2", "1"]);
  assert.equal(palette.children[0].attributes["aria-pressed"], "true");
  palette.children[1].listeners.click();
  ui.toggleActivityTags();
  assert.equal(byId("activity-color-panel").hidden, true);
  assert.equal(ui.filtered.length, 3);
  ui.toggleActivityColors();
  ui.setActivityType("ai");
  assert.equal(byId("activity-color-panel").hidden, true);
  assert.equal(ui.colors.size, 0);
});

test("Records shows the top five sources and counts each source independently of client selection", () => {
  const { ui, byId } = setup();
  const clients = [
    "codex",
    "claude-code",
    "cursor",
    "antigravity",
    "deepseek-harness",
    "gemini-cli",
    "grok-build",
  ];
  let id = -1;
  for (const [index, client] of clients.entries()) {
    for (let i = 7 - index; i > 0; i--)
      ui.activities.push({
        id: id--,
        actor: "ai",
        client,
        activityType: "mcp_search",
        type: "mcp",
        event: "search",
        libraryId: index === 6 ? 2 : 1,
        timestamp: "2026-12-18 10:15:00",
      });
  }
  ui.switchView("activity");
  const top = byId("client-filters"),
    more = byId("client-more-dropdown");
  assert.equal(top.children.length, 5);
  assert.equal(top.children[0].children[0].tag, "img");
  assert.match(top.children[0].children[0].attributes.src, /codex\.svg$/);
  assert.match(top.children[1].attributes["aria-label"], /Claude Code.*6/);
  assert.deepEqual(
    top.children.map((c) => c.children.at(-1).textContent),
    ["7", "6", "5", "4", "3"],
  );
  assert.deepEqual(
    more.children.map((c) => c.children[0].textContent),
    ["Gemini CLI", "Grok Build"],
  );
  assert.deepEqual(
    more.children.map((c) => c.children[1].textContent),
    ["2", "1"],
  );
  assert.equal(more.hidden, true);
  ui.setClientMoreOpen(true);
  assert.equal(byId("client-more-toggle").attributes["aria-expanded"], "true");
  more.children[0].listeners.click();
  assert.equal(more.hidden, true);
  assert.equal(ui.filtered.length, 2);
  assert.match(byId("focus-label").textContent, /Gemini CLI/);
  top.children[0].listeners.click();
  assert.equal(ui.filtered.length, 9);
  assert.equal(top.children.length, 5);
  assert.equal(top.children[0].attributes["aria-pressed"], "true");
  assert.equal(more.children[0].attributes["aria-pressed"], "true");
  ui.switchView("overview");
  assert.equal(ui.filtered.length, 31);
  assert.equal(byId("focus-filter").hidden, true);
  ui.switchView("rankings");
  assert.equal(ui.rankingRows.length, 31);
  ui.switchView("activity");
  assert.equal(ui.filtered.length, 9);
  ui.setScope("collaborative", "2");
  assert.equal(ui.filtered.length, 0);
  assert.equal(top.children.length, 3);
  assert.equal(top.children[1].children[1].textContent, "0");
  assert.equal(top.children[1].attributes["aria-pressed"], "true");
  top.children[1].listeners.click();
  assert.equal(top.children.length, 2);
  ui.setScope("all");
  ui.clearFocusFilters();
  assert.equal(ui.filtered.length, 31);
  ui.setScope("collaborative", "2");
  assert.equal(top.children.length, 1);
  assert.equal(byId("client-more-toggle").hidden, true);
  ui.setActivityType("notes");
  assert.equal(byId("client-filter-field").hidden, true);
  ui.setActivityType("ai");
  assert.equal(top.children[0].children[1].textContent, "Grok Build");
  assert.equal(top.children[0].children.at(-1).textContent, "1");
  assert.equal(byId("activity-colors-toggle").hidden, true);
  ui.clearFocusFilters();
  assert.equal(byId("activity-colors-toggle").hidden, false);
  assert.equal(ui.activeActor(), "all");
});

test("Records filters by agent across transports, including unattributed historical requests", () => {
  const { ui, byId } = setup();
  const search = {
    type: "mcp",
    actor: "ai",
    activityType: "mcp_search",
    event: "search",
    libraryId: 1,
    client: "local-api",
    tool: "list_items",
    timestamp: "2026-12-18 10:15:00",
  };
  const local = {
    ...search,
    id: -1,
    agent: "codex",
    resultCount: 5,
    linkedArticles: [
      { libraryId: 1, articleKey: "KEY00001" },
      { libraryId: 1, articleKey: "KEY00002" },
    ],
  };
  ui.activities.push(
    local,
    { ...search, id: -2, client: "codex", tool: "zotero_search_items" },
    { ...search, id: -3 },
    { ...search, id: -4, agent: "cursor" },
  );
  ui.switchView("activity");
  const top = byId("client-filters");
  assert.equal(top.children.length, 3);
  assert.match(top.children[0].children[0].attributes.src, /codex\.svg$/);
  assert.equal(top.children[0].attributes["aria-label"], "Codex · 2");
  assert.equal(top.children[2].children[0].textContent, "Unknown agent");
  assert.match(ui.originLabel(local), /^Codex · list_items/);
  assert.match(
    ui.originLabel(search),
    /^Unknown agent · Zotero Skill \/ Local API/,
  );
  top.children[0].listeners.click();
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [-1, -2],
  );
  ui.setActivityType("mcp_search");
  assert.equal(ui.filtered.length, 2);
  assert.match(byId("focus-label").textContent, /Codex/);
  top.children[0].listeners.click();
  top.children[2].listeners.click();
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [-3],
  );
  ui.clearFocusFilters();
  assert.equal(ui.filtered.length, 7);
});

test("the localized summary emphasizes both counts and recomputes on scope changes", () => {
  const { ui, byId } = setup("zh-CN");
  ui.activities = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    articleId: 1 + (i % 6),
    libraryId: 1,
    timestamp: "2026-12-20 10:00:00",
    activityType: "add_note",
  }));
  ui.render();
  assert.equal(headline(byId), "20 条活动涉及 6 篇文献");
  assert.deepEqual(
    byId("overview-headline")
      .children.filter((n) => n.tag === "strong")
      .map((n) => n.textContent),
    ["20", "6"],
  );
  ui.setScope("collaborative", "2");
  assert.equal(headline(byId), "0 条活动涉及 0 篇文献");
  assert.equal(byId("category-cards").children.length, 1);
  assert.equal(byId("category-cards").children[0].className, "empty-inline");
});

test("explicit category navigation resets stale AI facets but sidebar navigation retains them", async () => {
  const { ui, byId } = setup();
  ui.activities.push({
    id: -1,
    client: "codex",
    type: "mcp",
    actor: "ai",
    activityType: "mcp_search",
    event: "search",
    libraryId: 1,
    timestamp: "2026-12-20 10:00:00",
  });
  ui.switchView("activity");
  ui.setScope("personal");
  ui.setPeriod("today");
  ui.setActivityType("mcp_search");
  byId("client-filters").children[0].listeners.click();
  const list = byId("activity-list");
  ui.renderActivity = () => {
    list.scrollTop = 0;
  };
  list.scrollTop = 65;
  await ui.refreshDashboard();
  assert.equal(list.scrollTop, 65);
  assert.equal(ui.selectedClients.has("codex"), true);
  assert.equal(ui.filtered[0].id, -1);
  ui.switchView("overview");
  assert.equal(ui.filtered.length, 3);
  ui.switchView("activity");
  assert.equal(ui.selectedClients.has("codex"), true);
  assert.equal(byId("filter-type").value, "mcp_search");
  ui.switchView("overview");
  const clickCategory = (id) =>
    byId("category-cards")
      .children.find((el) => el.attributes["data-category"] === id)
      .listeners.click();
  ui.page = 4;
  clickCategory("annotations");
  assert.equal(ui.view, "activity");
  assert.equal(ui.period, "today");
  assert.equal(ui.scope, "personal");
  assert.equal(ui.page, 0);
  assert.equal(ui.selectedClients.size, 0);
  assert.equal(byId("filter-type").value, "annotations");
  assert.deepEqual(
    Array.from(ui.filtered, (row) => row.id),
    [5],
  );
  ui.clearFocusFilters();
  ui.switchView("overview");
  clickCategory("ai");
  assert.equal(byId("filter-type").value, "ai");
  assert.equal(byId("activity-type-filters").children.length, 9);
  assert.equal(ui.filtered[0].id, -1);
});

test("treemap keys follow measured space, stay linked to their tiles and leave no pending resize on reset", () => {
  const { ui, byId, win } = setup("zh-CN");
  const plot = byId("category-cards"),
    keys = byId("category-keys");
  let resized,
    nextFrame,
    disconnected = false;
  win.ResizeObserver = class {
    constructor(callback) {
      resized = callback;
    }
    observe(target) {
      assert.equal(target, plot);
    }
    disconnect() {
      disconnected = true;
    }
  };
  win.requestAnimationFrame = (fn) => {
    nextFrame = fn;
    return 1;
  };
  win.cancelAnimationFrame = () => {
    nextFrame = null;
  };
  const counts = [281, 791, 9, 1055, 82, 10];
  ui.renderCategoryMap(
    ui.model.categoryDefinitions.map((c, i) => ({
      ...c,
      count: counts[i],
      percent: (counts[i] * 100) / 2228,
    })),
  );
  const labels = (card) => card.children.map((child) => child.textContent);
  assert.deepEqual(labels(plot.children[0]), ["附件", "1,055", "47.4%"]);
  const notes = plot.children.at(-1);
  notes.clientWidth = 18;
  const library = plot.children[3];
  library.scrollHeight = library.clientHeight + 1;
  resized();
  assert.equal(
    keys.children.length,
    0,
    "defer DOM changes outside ResizeObserver delivery",
  );
  nextFrame();
  assert.equal(keys.children.length, 2);
  assert.equal(keys.children.at(-1).attributes.for, notes.id);
  assert.deepEqual(labels(keys.children.at(-1)), ["笔记", "9", "0.4%"]);
  assert.match(notes.className, /keyed/);
  notes.clientWidth = 128;
  library.scrollHeight = 50;
  resized();
  nextFrame();
  assert.equal(keys.children.length, 0);
  assert.equal(
    plot.children.at(-1),
    notes,
    "resizing keeps the same focus target",
  );
  assert.doesNotMatch(notes.className, /keyed/);
  resized();
  ui.renderCategoryMap([]);
  assert.equal(disconnected, true);
  assert.equal(nextFrame, null);
  assert.equal(plot.children[0].className, "empty-inline");
});

test("overview category hints receive the same totals as the visible controls", () => {
  const { ui, byId } = setup();
  const hints = [];
  ui.categoryHint = (target, name, count, share) =>
    hints.push([target, name, count, share]);
  ui.render();
  const row = byId("category-cards").children.find(
    (c) => c.attributes["data-category"] === "annotations",
  );
  assert.equal(row.attributes["aria-label"], "Annotations: 1 record, 33.3%");
  assert.deepEqual(
    hints.find((h) => h[0] === row),
    [row, "Annotations", "1 record", "33.3%"],
  );
  ui.setScope("collaborative", "2");
  assert.equal(headline(byId), "1 record across 1 article");
});
