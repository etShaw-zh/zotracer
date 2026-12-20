const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { controllerScript } = require("./helpers/dashboard-controller.cjs");

let script;
before(async () => {
  script = await controllerScript();
});

function setup() {
  const nodes = new Map();
  const node = (tag, className, textContent) => ({
    tag,
    className,
    textContent,
    style: {},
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
    addEventListener() {},
    setAttribute() {},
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
    Zotero: { locale: "en-US", Prefs: { get: () => "en-US" } },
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
    advance: (hours) => {
      clock += hours * 3600000;
    },
  };
}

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
  assert.equal(byId("nav-activity-count").textContent, "1");
  ui.switchView("rankings");
  ui.shiftSelectedPeriod(-1);
  assert.equal(byId("nav-activity-count").textContent, "1");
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
  assert.equal(byId("nav-activity-count").textContent, "2");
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
  assert.equal(byId("total-activities").textContent, "3");
  byId("date-from").value = "2026-12-21";
  byId("date-to").value = "2026-12-19";
  ui.setPeriod("custom");
  assert.equal(byId("total-activities").textContent, "—");
  assert.equal(byId("daily-rows").children.length, 0);
  assert.equal(ui.currentShareSelection().valid, false);
  assert.equal(ui.filtered.length, 0);
  ui.setScope("personal");
  assert.equal(byId("stat-week").textContent, "2");
  assert.match(byId("activity-grid").children.at(-1).title, /2 activities/);
  ui.setPeriod("today");
  assert.equal(byId("total-activities").textContent, "2");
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
