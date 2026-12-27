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

test("the profile has its own toolbar, route and loader and never opens an issue", async () => {
  const { ui, byId } = setup("zh-CN");
  await ui.loadData();
  const calls = [];
  ui.renderProfile = () => calls.push("profile");
  ui.renderRadar = () => calls.push("radar");
  ui.suspendRadar = () => calls.push("pause");
  ui.switchView("profile");
  assert.deepEqual(calls, ["profile"]);
  assert.equal(byId("page-title").textContent, "研究画像");
  assert.equal(byId("view-profile").hidden, false);
  assert.equal(byId("view-insights").hidden, true);
  assert.equal(byId("profile-toolbar").hidden, false);
  assert.equal(byId("discovery-toolbar").hidden, true);
  assert.equal(byId("period-navigation").hidden, true);
  ui.switchView("insights");
  assert.equal(byId("view-profile").hidden, true);
  assert.equal(byId("profile-toolbar").hidden, true);
  assert.equal(byId("discovery-toolbar").hidden, false);
  ui.switchView("profile");
  assert.deepEqual(calls, ["profile", "radar", "pause", "profile"]);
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
  assert.equal(selection.range.period, "month");
  assert.equal(+selection.range.start, +ui.rankingRange.start);
  assert.equal(+selection.range.end, +ui.rankingRange.end);
  assert.ok(!selection.filterLabel?.includes("Notes"));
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
  assert.equal(byId("ranking-count-articles").textContent, "—");
  assert.equal(byId("ranking-summary").hidden, true);
  ui.switchView("activity");
  assert.equal(ui.currentShareSelection().rows.length, 2);
  ui.switchView("rankings");
  assert.equal(byId("date-to").value, "");
  byId("date-to").value = "2026-11-30";
  ui.render();
  assert.equal(ui.currentShareSelection().rows.length, 1);
  assert.equal(byId("ranking-count-articles").textContent, "1");
  ui.focusArticles(["1:2"], "Paper B");
  assert.equal(ui.view, "activity");
  assert.equal(ui.filtered[0].id, 2);
  assert.equal(ui.hourFocus, null);
  assert.equal(byId("date-from").value, "2026-11-01");
});

test("author choices span periods, exclude RSS metadata and refresh after a link is saved", () => {
  const { ui, byId, zotero } = setup();
  ui.ranking = "authors";
  let saved;
  zotero.Prefs.get = (key) =>
    key.endsWith(".rankingIdentities") ? saved : "en-US";
  ui.relations = [
    { libraryId: 1, articleId: 3, authors: [{ name: "张明" }] },
    { libraryId: 1, articleId: 2, authors: [{ name: "Ming Zhang" }] },
    { libraryId: 3, articleId: 7, authors: [{ name: "RSS Author" }] },
  ];
  let catalog;
  ui.openRankingDialog = (kind, rank, index) => {
    catalog = index.authors();
  };
  ui.switchView("rankings");
  const wrapper = () =>
    byId("ranking-rows").children[0].children[1].children[0];
  assert.equal(wrapper().children[2].textContent, "Link author names");
  wrapper().children[2].listeners.click();
  assert.deepEqual([...catalog.keys()], ["name:张明", "name:ming zhang"]);
  saved = JSON.stringify({ authors: [["name:ming zhang", "name:张明"]] });
  ui.renderRankings();
  assert.equal(wrapper().children[1].children[0].textContent, "Ming Zhang");
  assert.equal(wrapper().children[2].textContent, "Manage links");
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
  assert.equal(byId("ranking-count-journals").textContent, "2");
  const rows = byId("ranking-rows").children;
  assert.equal(rows.length, 3);
  const titles = rows.map(
    (row) => row.children[1].children[0].children[1].children[0].textContent,
  );
  assert.deepEqual(titles, ["Journal A", "Journal A", "Journal A"]);
  const actions = rows
    .map((row) => row.children[1].children[0].children[2])
    .filter(Boolean);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].textContent, "Confirm journal");
  let opened;
  ui.openRankingDialog = (kind, rank) => {
    opened = [kind, rank];
  };
  actions[0].listeners.click();
  assert.equal(opened[0], "journals");
  assert.equal(opened[1].unresolved, true);
  const tools = byId("ranking-journal-tools");
  assert.equal(tools.hidden, false);
  const [pending, rules] = tools.children;
  assert.equal(pending.textContent, "Pending · Titles 1 · Papers 1");
  pending.listeners.click();
  assert.equal(opened[1].mode, "batch");
  assert.deepEqual([...opened[1].articleIDs], ["1:5"]);
  rules.listeners.click();
  assert.equal(opened[1].mode, "rules");
  ui.ranking = "authors";
  ui.renderRankings();
  assert.equal(tools.hidden, true);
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

test("overview heatmap aligns weekdays, exposes exact bands and has one tab stop", () => {
  const { ui, byId } = setup();
  ui.render();
  const grid = byId("activity-grid").children;
  const cells = grid.filter((el) => el.className === "heatmap-cell");
  assert.equal(cells.length, 182);
  assert.equal(cells[0].dataset.day, "2026-06-22");
  assert.equal(cells[0].style.gridRow, 3);
  assert.equal(cells.at(-1).dataset.day, "2026-12-20");
  assert.equal(cells.at(-1).style.gridRow, 2);
  assert.equal(cells.at(-1).dataset.level, "2");
  assert.ok(grid.some((el) => el.textContent === "Mon"));
  assert.deepEqual(
    byId("activity-legend").children.map((el) => el.textContent),
    ["0", "1", "2–4", "5–19", "20+"],
  );
  const tabStops = () => cells.filter((cell) => cell.tabIndex === 0);
  let focused = cells.at(-1);
  assert.deepEqual(tabStops(), [focused]);
  for (const cell of cells) {
    cell.focus = () => {
      focused = cell;
      cell.listeners.focus?.();
    };
  }
  const press = (key) => {
    focused.listeners.keydown({ key, preventDefault() {} });
    assert.deepEqual(tabStops(), [focused]);
    return cells.indexOf(focused);
  };
  assert.equal(press("ArrowRight"), 181);
  assert.equal(press("ArrowLeft"), 174);
  assert.equal(press("ArrowUp"), 173);
  assert.equal(press("ArrowDown"), 174);
  assert.equal(press("Home"), 0);
  assert.equal(press("ArrowUp"), 0);
  assert.equal(press("End"), 181);
  assert.equal(press("ArrowLeft"), 174);
  focused.listeners.click();
  assert.equal(ui.view, "activity");
  assert.equal(ui.customDateFrom, "2026-12-13");
  assert.equal(ui.customDateTo, "2026-12-13");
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
  assert.equal(byId("stat-total").textContent, "—");
  assert.equal(byId("stat-articles").textContent, "—");
  assert.match(byId("activity-grid").children.at(-1).title, /2 activities/);
  ui.setPeriod("today");
  assert.equal(headline(byId), "2 records across 2 articles");
  assert.equal(ui.currentShareSelection().valid, true);
});

test("daily AI counts open that day's calls in the selected group, separately from the date", () => {
  const { ui, byId } = setup("zh-CN");
  const call = {
    type: "mcp",
    actor: "ai",
    client: "codex",
    activityType: "mcp_search",
    libraryId: 2,
    articleId: 4,
    timestamp: "2026-12-20 10:00:00",
  };
  ui.activities.push(
    { ...call, id: -1 },
    { ...call, id: -2, client: "cursor", activityType: "mcp_fulltext" },
    { ...call, id: -3, libraryId: 1 },
    { ...call, id: -4, timestamp: "2026-12-19 10:00:00" },
  );
  ui.selectedClients.add("claude-code");
  byId("filter-type").value = "mcp_write";
  ui.setScope("collaborative", "2");
  const today = () => byId("daily-rows").children[0].children;
  assert.deepEqual(
    today().map((cell) => cell.children[0].textContent),
    ["2026-12-20", "3", "1", "0", "0", "1", "2"],
  );
  const ai = today()[6].children[0];
  assert.equal(ai.tag, "button");
  assert.match(ai.attributes["aria-label"], /AI 科研/);
  assert.match(ai.attributes["aria-label"], /2026-12-20/);
  ai.listeners.click({ stopPropagation() {} });
  assert.equal(ui.view, "activity");
  assert.equal(ui.scope, "collaborative");
  assert.equal(ui.groupId, "2");
  assert.equal(byId("date-from").value, "2026-12-20");
  assert.equal(byId("date-to").value, "2026-12-20");
  assert.equal(byId("filter-type").value, "ai");
  assert.equal(ui.selectedClients.size, 0);
  assert.deepEqual(
    Array.from(ui.filtered, (row) => [row.client, row.activityType]),
    [
      ["codex", "mcp_search"],
      ["cursor", "mcp_fulltext"],
    ],
  );
  assert.equal(byId("client-filters").childElementCount, 2);
  ui.switchView("overview");
  today()[0].children[0].listeners.click();
  assert.equal(ui.activeType(), "all");
  assert.equal(ui.filtered.length, 3);
});

async function rankingTable() {
  const { ui, byId } = setup("zh-CN");
  const html = require("node:fs").readFileSync(
    "addon/content/activityLog.xhtml",
    "utf8",
  );
  const panel = html.slice(
    html.indexOf('class="data-table ranking-table"'),
    html.indexOf('id="ranking-rows"'),
  );
  const headings = [
    ...panel.matchAll(/<html:th\s+(?:data-l10n-id|id)="([^"]+)"/g),
  ].map(([, id]) => {
    const th = ui.node("th");
    if (id !== "ranking-title") th.dataset.l10nId = id;
    th.querySelector = () => th.children[0];
    return th;
  });
  const rows = byId("ranking-rows");
  const scroll = { scrollTop: 500 };
  rows.closest = (selector) =>
    selector === "table" ? { querySelectorAll: () => headings } : scroll;
  require("./helpers/sqlite.cjs")
    .loadTS("src/dashboard/interactions.mjs", {
      __imports: {
        "./overview.mjs": await import("../src/dashboard/overview.mjs"),
      },
      document: { documentElement: { dataset: {} } },
      window: {},
    })
    .install(ui);
  const first = () => rows.children[0].children;
  const click = (key) =>
    headings
      .find((h) => h.dataset.l10nId === key)
      .children[0].listeners.click();
  return { ui, byId, headings, scroll, first, click };
}

test("focus scores sort all rankings without inflating counts, shares or coverage", async () => {
  const { ui, byId, headings, first, click } = await rankingTable();
  const reading = (id, articleId, minute, event = "open") => ({
    id,
    articleId,
    libraryId: 1,
    attachmentId: articleId,
    articleTitle: "Paper " + articleId,
    type: "file",
    event,
    activityType: event + "_file",
    timestamp: "2026-12-18 09:0" + minute + ":00",
  });
  ui.rankingRows = ui.model.effectiveRows([
    reading(1, 1, 0),
    reading(2, 1, 1, "pageChange"),
    reading(3, 1, 2, "pageChange"),
    reading(4, 2, 3),
    reading(5, 3, 4),
    reading(6, 4, 5),
  ]);
  ui.relations = [1, 2, 3, 4].map((articleId) => ({
    articleId,
    libraryId: 1,
    authors: [{ id: articleId, name: "Author " + articleId }],
    journal: { id: articleId, name: "Journal " + articleId },
  }));
  for (const kind of ["articles", "authors", "journals"]) {
    ui.ranking = kind;
    ui.renderRankings();
    const col = kind === "articles" ? 2 : 3;
    assert.equal(headings[3].attributes["aria-sort"], "descending");
    assert.equal(first()[col].textContent, "1.2");
    assert.match(first()[col].title, /1.*0\.2[\s\S]*60/);
    assert.equal(first()[col + 1].textContent, "1");
    assert.equal(first()[col + 2].textContent, "1");
    assert.equal(first().at(-1).children[0].textContent, "25.0%");
    assert.equal(byId("ranking-meter-fill").style.width, "75%");
  }
  click("ranking-focus-score");
  assert.equal(headings[3].attributes["aria-sort"], "ascending");
  assert.equal(first()[3].textContent, "1.0");
  click("ranking-col-activities");
  assert.equal(headings[4].attributes["aria-sort"], "descending");
  assert.equal(headings[3].attributes["aria-sort"], "none");
  ui.ranking = "articles";
  ui.renderRankings();
  assert.equal(headings[4].attributes["aria-sort"], "descending");
  // Tied record counts still prefer the most recent paper.
  assert.equal(first()[2].textContent, "1.0");
  click("ranking-focus-score");
  assert.equal(first()[2].textContent, "1.2");
});

test("ranking headers align across tabs and keep the first visible result at rank one", async () => {
  const { ui, byId, headings, scroll, first, click } = await rankingTable();
  const records = [
    ["open_file", 1],
    ["add_item", 1, "attachment"],
    ["modify_item", 1],
    ["add_note", 2],
    ["mcp_search", 3],
    ["mcp_fulltext", 3],
  ];
  ui.rankingRows = records.map(([activityType, articleId, itemType], id) => ({
    id,
    activityType,
    articleId,
    itemType,
    libraryId: 1,
    timestamp: "2026-12-18 09:00:00",
  }));
  ui.relations = [1, 2, 3].map((articleId) => ({
    articleId,
    libraryId: 1,
    authors: [{ id: 1, name: "Author" }],
  }));
  ui.renderRankings();
  assert.equal(headings.length, 11);
  assert.equal(headings[0].children.length, 0);
  assert.equal(headings[2].hidden, true);
  assert.equal(first().length, 10);
  assert.equal(first()[2].textContent, "3.0");
  assert.match(first()[3].title, /阅读 1.*附件 1.*文库整理 1/);
  click("ranking-col-notes");
  assert.equal(first()[0].children[0].textContent, 1);
  assert.equal(first()[6].textContent, "1");
  assert.equal(scroll.scrollTop, 0);
  click("ranking-col-ai");
  assert.equal(first()[7].textContent, "2");
  click("ranking-col-reading");
  assert.equal(first()[4].textContent, "1");
  ui.ranking = "authors";
  ui.renderRankings();
  assert.equal(headings[2].hidden, false);
  assert.equal(first()[2].textContent, "3");
  assert.equal(first().length, 11);
  assert.equal(byId("ranking-summary").hidden, true);
  click("ranking-col-articles");
  ui.ranking = "articles";
  ui.renderRankings();
  assert.equal(headings[2].hidden, true);
  assert.equal(headings[3].attributes["aria-sort"], "descending");
});

test("daily headers sort reading sessions and AI calls and the empty row spans all columns", async () => {
  const { ui, byId } = setup();
  const html = require("node:fs").readFileSync(
    "addon/content/activityLog.xhtml",
    "utf8",
  );
  const panel = html.slice(
    html.indexOf('id="daily-breakdown-panel"'),
    html.indexOf('id="daily-rows"'),
  );
  const keys = [...panel.matchAll(/<html:th data-l10n-id="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(keys, [
    "table-date",
    "table-activities",
    "table-articles",
    "category-reading",
    "table-annotations",
    "table-notes",
    "category-ai",
  ]);
  const headings = keys.map((l10nId) => {
    const th = ui.node("th");
    th.dataset.l10nId = l10nId;
    th.querySelector = () => th.children[0];
    return th;
  });
  const rows = byId("daily-rows");
  rows.closest = () => ({ querySelectorAll: () => headings });
  require("./helpers/sqlite.cjs")
    .loadTS("src/dashboard/interactions.mjs", {
      __imports: {
        "./overview.mjs": await import("../src/dashboard/overview.mjs"),
      },
      document: { documentElement: { dataset: {} } },
      window: {},
    })
    .install(ui);
  ui.filtered = [
    {
      id: 1,
      type: "file",
      event: "open",
      activityType: "open_file",
      articleId: 1,
      timestamp: "2026-12-18 09:00:00",
    },
    {
      id: 2,
      type: "file",
      event: "pageChange",
      activityType: "pageChange_file",
      articleId: 1,
      timestamp: "2026-12-18 09:02:00",
    },
    { id: -1, activityType: "mcp_search", timestamp: "2026-12-19 09:02:00" },
  ];
  ui.renderDaily();
  const first = (index) => rows.children[0].children[index].children[0];
  assert.equal(first(0).textContent, "2026-12-19");
  headings[3].children[0].listeners.click();
  assert.equal(first(0).textContent, "2026-12-18");
  assert.equal(first(3).textContent, "1");
  assert.equal(first(6).tag, "span");
  headings[6].children[0].listeners.click();
  assert.equal(first(0).textContent, "2026-12-19");
  assert.equal(headings[6].attributes["aria-sort"], "descending");
  headings[6].children[0].listeners.click();
  assert.equal(first(0).textContent, "2026-12-18");
  assert.equal(headings[6].attributes["aria-sort"], "ascending");
  ui.filtered = [];
  ui.renderDaily();
  assert.equal(rows.children[0].children[0].colSpan, keys.length);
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

test("AI cards summarize each caller once and keep tools in the drill-down", async () => {
  const { ui } = setup();
  const rows = ["codex", "local-api", "cursor"].map((client, i) => ({
    id: -1 - i,
    actor: "ai",
    client,
    agent: client === "local-api" ? "codex" : undefined,
    event: "metadata",
    activityType: "mcp_metadata",
    tool: "get_item_details",
    articleId: 101,
    articleTitle: "The paper",
    timestamp: "2026-12-20 09:0" + i + ":15",
  }));
  const entry = ui.renderActivityGroup(ui.model.groupActivities(rows)[0]);
  const content = entry.children[1];
  const text = (node) =>
    [node.textContent, ...node.children.map(text)].filter(Boolean).join(" ");
  assert.match(text(content), /Codex · 2 calls.*Cursor · 1 call/);
  assert.match(text(content), /Paper details ×3/);
  assert.match(text(content), /The paper/);
  assert.doesNotMatch(text(content), /get_item_details/);
  assert.equal(text(content).match(/Codex/g).length, 1);
  assert.match(text(entry), /9:00.*9:02/);
  const details = content.children.at(-1);
  ui.fullRows = async (rows) => rows;
  details.open = true;
  await details.listeners.toggle();
  assert.match(text(details), /9:00:15.*Codex · get_item_details/);
  assert.match(text(details), /Cursor · get_item_details/);
});

test("Beaver annotation receipts distinguish calls from newly created annotations", () => {
  const { ui } = setup();
  const first = {
    id: -1,
    actor: "ai",
    client: "minimax-code",
    service: "beaver",
    activityType: "mcp_write",
    event: "write",
    tool: "create_highlight_annotations",
    articleId: 101,
    resultCount: 13,
    timestamp: "2026-12-20 10:00:00",
  };
  const next = { ...first, id: -2, resultCount: 12 };
  const labels = (...rows) => {
    const [group] = ui.model.groupActivities(rows);
    return ui
      .renderActivityGroup(group)
      .children[1].children[0].children.map((node) => node.textContent)
      .join(" ");
  };
  assert.match(labels(first), /1 call.*Annotations added · 13/);
  assert.match(labels(first, next), /2 calls.*Annotations added · 25/);
  assert.match(ui.originLabel(next), /Annotations added · 12/);
  const note = { ...next, tool: "create_note_annotations", resultCount: 1 };
  assert.match(ui.originLabel(note), /Annotations added · 1/);
  assert.match(setup("zh-CN").ui.originLabel(first), /新增 13 条批注/);
  const read = {
    ...first,
    id: -3,
    event: "pages",
    activityType: "mcp_pages",
    tool: "read_attachment",
    resultCount: 5,
  };
  assert.match(labels(read, first, note), /3 calls.*Annotations added · 14/);

  // Older receipts cannot supply a reliable group total.
  const old = { ...next, resultCount: null };
  assert.doesNotMatch(labels(first, old), /Annotations added/);
  assert.doesNotMatch(ui.originLabel(old), /added|Results/);
  // Before service attribution, the same tool could be logged just by name.
  const legacy = { ...old, service: undefined };
  assert.doesNotMatch(labels(legacy, first), /Annotations added/);
  assert.doesNotMatch(labels(first, { ...legacy, resultCount: 2 }), /added/);
  assert.match(ui.originLabel(first), /Annotations added · 13/);
  assert.match(
    ui.originLabel({ ...first, tool: "create_note" }),
    /Results · 13/,
  );
});

test("AI searches distinguish all results from filtered links, including empty searches", () => {
  const { ui } = setup();
  const search = {
    id: -1,
    actor: "ai",
    client: "codex",
    activityType: "mcp_search",
    event: "search",
    tool: "search_by_metadata",
    timestamp: "2026-12-20 10:00:00",
  };
  for (const resultCount of [0, 17]) {
    const linkedArticles = resultCount
      ? [
          { articleId: 1, articleTitle: "First" },
          { articleId: 2, articleTitle: "Second" },
        ]
      : [];
    const [group] = ui.model.groupActivities([
      { ...search, resultCount, linkedArticles },
    ]);
    const content = ui.renderActivityGroup(group).children[1];
    const labels = content.children[0].children.map((n) => n.textContent);
    assert.ok(labels.includes("Search"));
    assert.ok(labels.includes("Results · " + resultCount));
    assert.ok(!content.children.some((n) => n.className === "article-link"));
    const details = content.children.at(-1);
    assert.equal(details.tag, "details");
    if (resultCount)
      assert.match(details.children[0].textContent, /Linked articles · 2/);
  }
});

test("single plain activities skip redundant details while long notes stay expandable", async () => {
  const { ui } = setup();
  const row = {
    id: 1,
    activityType: "open_file",
    articleId: 10,
    timestamp: "2026-12-20 09:00:00",
  };
  const detailsFor = (r) =>
    ui
      .renderActivityGroup(ui.model.groupActivities([r])[0])
      .children[1].children.find((n) => n.tag === "details");
  assert.equal(detailsFor(row), undefined);
  const note = {
    ...row,
    activityType: "add_note",
    itemType: "note",
    noteText: "a".repeat(280),
  };
  const details = detailsFor(note);
  const fullText = note.noteText + " after the preview";
  ui.fullRows = async () => [{ ...note, noteText: fullText }];
  details.open = true;
  await details.listeners.toggle();
  assert.equal(
    details.children[1].children[0].children.at(-1).textContent,
    fullText,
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

test("Collections includes direct and batch AI hits without requiring saved article snapshots", async () => {
  const { ui, byId } = setup();
  const saved = { libraryId: 1, articleId: 10, articleKey: "SAVED001" };
  const direct = { libraryId: 2, articleId: 11, articleKey: "PAPER001" };
  const hit = { libraryId: 1, articleId: 12, articleKey: "PAPER001" };
  const snapshots = Object.freeze([{ ...saved, tags: ["Research"] }]);
  const call = {
    actor: "ai",
    type: "mcp",
    timestamp: "2026-12-20 10:00:00",
    activityType: "mcp_metadata",
  };
  ui.manager.getDashboardRelations = async () => snapshots;
  ui.manager.getDashboardActivitiesPage = async () => [
    { ...call, id: -1, ...direct },
    { ...call, id: -2, ...direct },
    { ...call, id: -3, linkedArticles: [hit, saved, hit] },
    { ...call, id: -4, articleId: null, libraryId: 1, articleKey: "MISSING1" },
  ];
  const loaded = [];
  const { readDashboardCollections } = require("./helpers/sqlite.cjs").loadTS(
    "src/modules/dashboardCollections.ts",
    {
      Zotero: {
        Libraries: { getName: (id) => "Library " + id },
        Collections: { getByLibrary: (id) => [{ id, name: "Folder " + id }] },
        Items: {
          getAsync: async (ids) => {
            loaded.push(...ids);
            return [saved, direct, hit]
              .filter((r) => ids.includes(r.articleId))
              .map((r) => ({
                id: r.articleId,
                libraryID: r.libraryId,
                key: r.articleKey,
                getCollections: () => [r.libraryId],
              }));
          },
          loadDataTypes: async () => {},
        },
      },
    },
  );
  ui.manager.getDashboardCollections = readDashboardCollections;
  await ui.loadData({ allTime: true });
  assert.deepEqual(
    loaded.sort((a, b) => a - b),
    [10, 11, 12],
  );
  assert.equal(ui.relations.length, 3);
  assert.equal(ui.relations[0].tags[0], "Research");
  assert.equal(snapshots.length, 1);
  const folders = byId("collection-chart").children;
  assert.equal(folders.length, 2);
  assert.match(
    folders[0].children[0].attributes["aria-label"],
    /Folder 2.*2 records.*1 article/,
  );
  assert.match(
    folders[1].children[0].attributes["aria-label"],
    /Folder 1.*1 record.*2 articles/,
  );
  folders[1].children[0].listeners.click();
  assert.equal(ui.filtered.length, 1);
  assert.equal(ui.filtered[0].linkedArticles.length, 2);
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
  assert.match(byId("ranking-coverage").textContent, /50%/);
  const ranking = byId("ranking-rows").children;
  const next = ranking.at(-1);
  next.remove = () => ranking.pop();
  next.children[0].children[0].listeners.click();
  assert.equal(ranking.length, 101);
  assert.equal(ranking.at(-1).children[0].children[0].textContent, 101);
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
  Object.assign(ui.activities.at(-1), {
    client: "codex",
    service: "cookjohn",
    tool: "search_library",
  });
  ui.render();
  await ui.exportCSV();
  assert.match(csv, /"Activity source","MCP service"/);
  assert.match(csv, /"AI · Codex","Zotero MCP · cookjohn"/);
  assert.match(
    ui.originLabel(ui.activities.at(-1)),
    /Codex · Zotero MCP · cookjohn · search_library/,
  );
  assert.equal(
    ui.model.filterActivities(ui.filtered, { search: "cookjohn" }).length,
    1,
  );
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
  assert.equal(byId("client-filter-field").hidden, true);
  ui.setActivityType("ai");
  assert.equal(byId("client-filter-field").hidden, false);
  const top = byId("client-filters"),
    more = byId("client-more-dropdown");
  assert.equal(top.children.length, 5);
  assert.equal(top.children[0].children[0].tag, "img");
  assert.match(top.children[0].children[0].attributes.src, /codex\.svg$/);
  assert.match(top.children[1].attributes["aria-label"], /Claude Code.*6/);
  assert.equal(top.children[1].children[1].textContent, "Claude Code");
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
  assert.equal(top.children[1].children.at(-1).textContent, "0");
  assert.equal(top.children[1].attributes["aria-pressed"], "true");
  top.children[1].listeners.click();
  assert.equal(top.children.length, 2);
  ui.setScope("all");
  ui.clearFocusFilters();
  assert.equal(ui.filtered.length, 31);
  ui.setActivityType("ai");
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
  assert.equal(byId("client-filter-field").hidden, true);
  ui.setActivityType("ai");
  assert.equal(byId("client-filter-field").hidden, false);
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
  assert.equal(byId("client-all").attributes["aria-pressed"], "false");
  assert.equal(byId("client-all-count").textContent, "4");
  assert.equal(
    byId("activity-type-filters").children[0].children.at(-1).textContent,
    "7",
  );
  assert.match(byId("focus-label").textContent, /Codex/);
  top.children[0].listeners.click();
  top.children[2].listeners.click();
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [-3],
  );
  ui.setActivityType("all");
  assert.equal(ui.selectedClients.size, 0);
  assert.equal(byId("client-filter-field").hidden, true);
  assert.equal(ui.filtered.length, 7);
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

test("overview metrics and comparisons follow the selected library, period and coverage", () => {
  const { ui, byId } = setup();
  ui.render();
  const values = (prefix) =>
    ["total", "articles", "days", "average"].map(
      (id) => byId(prefix + "-" + id).textContent,
    );
  assert.deepEqual(values("stat"), ["3", "3", "1", "3"]);
  assert.deepEqual(values("delta"), ["+2", "+2", "0", "+2"]);
  ui.setScope("personal");
  assert.deepEqual(values("stat"), ["2", "2", "1", "2"]);
  assert.deepEqual(values("delta"), ["+1", "+1", "0", "+1"]);
  ui.setPeriod("today");
  assert.equal(byId("delta-average").textContent, "—");
  assert.deepEqual(values("stat"), ["2", "2", "1", "2"]);
  ui.period = "month";
  ui.periodAnchor = new Date(2025, 6, 1);
  assert.equal(ui.activityWindowStart(), +new Date(2025, 5, 1));
  ui.period = "all";
  ui.render();
  assert.deepEqual(values("stat"), ["4", "4", "3", "1.3"]);
  assert.deepEqual(values("delta"), ["", "", "", ""]);
  assert.equal(byId("stat-comparison").textContent, "");
});

test("drilling into a multi-category trend only lists those records, and clearing restores other categories", () => {
  const { ui, byId } = setup();
  ui.activities.push({
    id: 8,
    libraryId: 1,
    articleId: 4,
    activityType: "add_item",
    itemType: "attachment",
    timestamp: "2026-12-20 09:23:45",
  });
  ui.render();
  ui.trendDetail = new Set(["attachments", "library", "annotations"]);
  ui.focusRange("2026-12-20", "2026-12-20");
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [4, 3],
  );
  assert.match(byId("focus-label").textContent, /Reading.*Notes.*AI research/);
  ui.clearFocusFilters();
  assert.equal(ui.filtered.length, 4);
  assert.equal(ui.trendDetail, null);
});

test("Agent activity follows Overview filters and opens the matching calls with a fresh source filter", () => {
  const { ui, byId } = setup("zh-CN");
  const call = {
    type: "mcp",
    activityType: "mcp_search",
    libraryId: 1,
    client: "local-api",
    timestamp: "2026-12-20 10:00:00",
  };
  ui.activities.push(
    { ...call, id: -1, client: "codex", articleId: 10 },
    {
      ...call,
      id: -2,
      agent: "codex",
      articleId: 10,
      activityType: "mcp_notes",
    },
    { ...call, id: -3 },
    { ...call, id: -4, libraryId: 2, client: "cursor" },
    { ...call, id: -5, timestamp: "2026-12-18 10:00:00" },
  );
  ui.switchView("activity");
  ui.setPeriod("today");
  ui.setScope("personal");
  ui.setActivityType("mcp_search");
  ui.selectedClients.add("unknown");
  ui.switchView("overview");
  const chart = byId("agent-chart");
  const sources = () =>
    chart.children.at(-1).children.filter((el) => el.tag === "button");
  assert.equal(byId("agent-summary").textContent, "1 篇文献");
  assert.equal(byId("agent-details").hidden, false);
  assert.equal(sources().length, 2);
  assert.match(sources()[0].attributes["aria-label"], /Codex.*66\.7%/);
  assert.match(sources()[1].attributes["aria-label"], /未识别的 Agent.*33\.3%/);
  assert.match(sources()[1].title, /本地 API · 1/);
  assert.match(sources()[1].title, /X-ZoTracer-Agent/);
  assert.doesNotMatch(sources()[0].title, /X-ZoTracer-Agent/);
  ui.page = 4;
  sources()[0].listeners.click();
  assert.equal(ui.view, "activity");
  assert.equal(ui.page, 0);
  assert.equal(ui.scope, "personal");
  assert.equal(ui.period, "today");
  assert.equal(byId("filter-type").value, "ai");
  assert.deepEqual([...ui.selectedClients], ["codex"]);
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [-1, -2],
  );
  ui.switchView("overview");
  sources()[1].listeners.click();
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [-3],
  );
  ui.switchView("overview");
  ui.openActivityDetails("ai");
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [-1, -2, -3],
  );
  ui.switchView("overview");
  ui.setActivityType("notes");
  assert.equal(byId("agent-details").hidden, true);
  assert.equal(byId("agent-summary").textContent, "");
  assert.equal(chart.children.length, 1);
  assert.match(chart.children[0].textContent, /暂无/);
  ui.setActivityType("all");
  ui.clearInvalidRange();
  assert.equal(chart.children.length, 0);
  assert.equal(byId("agent-summary").textContent, "");
  assert.equal(byId("agent-details").hidden, true);
});

test("activity views hide generic subtitles and only show a collection path below the root", async () => {
  const { ui, byId } = setup("zh-CN");
  await ui.loadData();
  ui.switchView("overview");
  const subtitle = byId("page-subtitle");
  assert.equal(subtitle.hidden, true);
  const crumbs = byId("collection-breadcrumbs");
  assert.equal(crumbs.hidden, true);
  ui.collections = [{ libraryId: 1, id: 17, name: "学习分析" }];
  ui.collectionParent = "1:17";
  ui.renderCollections();
  assert.equal(crumbs.hidden, false);
  assert.equal(crumbs.children.at(-1).textContent, "学习分析");
  crumbs.children[0].listeners.click();
  assert.equal(crumbs.hidden, true);
  ui.switchView("activity");
  assert.equal(subtitle.hidden, true);
  ui.switchView("rankings");
  assert.equal(subtitle.hidden, true);
  ui.switchView("milestones");
  assert.equal(subtitle.hidden, true);
  ui.switchView("connectors");
  assert.equal(subtitle.hidden, true);
  ui.switchView("settings");
  assert.equal(subtitle.hidden, true);
});

test("lifetime badge evidence opens in Activity with a removable filter and refreshes from full history", () => {
  const { ui, byId } = setup("zh-CN");
  ui.view = "milestones";
  ui.period = "today";
  ui.scope = "personal";
  ui.tags.add("none");
  ui.selectedClients.add("codex");
  ui.hourFocus = 11;
  ui.focusedArticles = new Set(["missing"]);
  const badge = ui.getMilestones().find((m) => m.id === "ink");
  assert.equal(badge.metric, 3);
  ui.openMilestoneEvidence(badge);
  assert.equal(ui.view, "activity");
  assert.equal(ui.period, "all");
  assert.equal(ui.scope, "all");
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [4, 3, 2, 1],
  );
  assert.match(byId("focus-label").textContent, /落笔成思/);
  ui.activities = [...ui.activities, { ...ui.activities[0], id: 80 }];
  ui.render();
  assert.equal(ui.filtered.length, 5);
  ui.clearFocusFilters();
  assert.equal(byId("focus-filter").hidden, true);
  assert.equal(ui.filtered.length, 6);
});

test("My Publications opens the user library virtual row without changing its visibility", async () => {
  const { ui, zotero, byId } = setup("zh-CN");
  const actions = [];
  zotero.Libraries = { userLibraryID: 7 };
  const win = {
    Zotero_Tabs: {
      selectLibraryTab() {
        actions.push("library");
      },
    },
    focus() {
      actions.push("focus");
    },
  };
  zotero.getMainWindow = () => win;
  zotero.getActiveZoteroPane = () => ({
    collectionsView: {
      async selectByID(key) {
        actions.push(key);
        return true;
      },
    },
  });
  assert.equal(await ui.openMilestonePublications(), true);
  assert.deepEqual(actions, ["library", "P7", "focus"]);
  zotero.getActiveZoteroPane = () => ({
    collectionsView: {
      async selectByID() {
        return false;
      },
    },
  });
  assert.equal(await ui.openMilestonePublications(), false);
  assert.match(byId("dashboard-status").textContent, /我的出版物/);
});

test("report drill-down keeps the period, selected categories, group and human activity scope", () => {
  const { ui, byId } = setup("zh-CN");
  ui.view = "reports";
  ui.tags.add("stale");
  ui.hourFocus = 5;
  ui.milestoneFocus = "ink";
  const extra = (id, properties) => ({
    ...ui.activities[3],
    id,
    ...properties,
  });
  ui.activities.push(
    extra(31, { activityType: "open_file" }),
    extra(32, { type: "mcp", actor: "ai", activityType: "ai_read" }),
    extra(33, { libraryId: 8 }),
  );
  ui.libraries.push({ id: 8, type: "group" });
  const report = {
    kind: "month",
    scope: "collaborative",
    groupId: 2,
    range: { start: new Date(2026, 11, 1) },
    coverage: { rangeStartKey: "2026-12-01", rangeEndKey: "2026-12-20" },
  };
  ui.openReportActivities(report, {
    start: "2026-12-20",
    end: "2026-12-20",
    categories: ["reading"],
  });
  assert.equal(ui.view, "activity");
  assert.equal(ui.groupId, 2);
  assert.equal(ui.customDateFrom, "2026-12-20");
  assert.equal(ui.customDateTo, "2026-12-20");
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [31],
  );
  assert.equal(byId("return-to-report").hidden, false);
  assert.match(byId("focus-label").textContent, /阅读/);
  ui.clearFocusFilters();
  assert.equal(byId("return-to-report").hidden, true);
  assert.equal(ui.filtered.length, 3);
});

test("report rankings keep exactly the human research records contributing to the clicked row", () => {
  const { ui, byId } = setup("zh-CN");
  const row = ui.activities[2];
  ui.activities.push(
    { ...row, id: 41, activityType: "add_item", itemType: "attachment" },
    {
      ...row,
      id: 42,
      activityType: "add_note",
      attribution: "shared-unattributed",
    },
    { ...row, id: 43, type: "mcp", actor: "ai" },
  );
  const report = {
    kind: "year",
    scope: "personal",
    groupId: null,
    range: { start: new Date(2026, 0, 1) },
    coverage: { rangeStartKey: "2026-01-01", rangeEndKey: "2026-12-20" },
  };
  ui.view = "reports";
  ui.openReportActivities(report, {
    dimension: "authors",
    entry: { title: "Ada", articleIDs: [ui.model.articleKey(row)] },
  });
  assert.equal(ui.scope, "personal");
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [3],
  );
  assert.match(byId("focus-label").textContent, /Ada/);
  ui.view = "reports";
  ui.openReportActivities(report, { dimension: "tags", entry: { name: "AI" } });
  assert.deepEqual(
    Array.from(ui.filtered, (r) => r.id),
    [5, 3, 2],
  );
  ui.resetDashboard();
  assert.equal(ui.reportFocus, null);
});

test("MiniMax Code, WorkBuddy and TRAE AI stay distinct in the Agent chart and client filters", () => {
  const { ui, byId } = setup();
  const clients = new Map([
    ["minimax-code", "MiniMax Code"],
    ["workbuddy", "WorkBuddy"],
    ["trae", "TRAE AI"],
  ]);
  let id = 0;
  for (const client of clients.keys()) {
    const call = {
      type: "mcp",
      activityType: "mcp_search",
      timestamp: "2026-12-20 10:00:00",
      libraryId: 1,
    };
    ui.activities.push(
      { ...call, id: --id, client },
      { ...call, id: --id, client: "local-api", agent: client },
    );
  }
  const colors = new Set();
  for (const [client, name] of clients) {
    ui.switchView("overview");
    const row = byId("agent-chart")
      .children.at(-1)
      .children.find((el) => el.dataset.client === client);
    assert.ok(row.attributes["aria-label"].includes(name));
    assert.ok(
      row.children[0].children[0].attributes.src.endsWith(
        "/" + client + ".svg",
      ),
    );
    const color = row.style["--agent-color"];
    assert.notEqual(color, "#98a69f");
    colors.add(color);
    row.listeners.click();
    assert.deepEqual([...ui.selectedClients], [client]);
    assert.equal(ui.filtered.length, 2);
    assert.ok(ui.filtered.every((r) => ui.model.activityClient(r) === client));
    const selected = byId("client-filters").children.find(
      (el) => el.attributes["aria-pressed"] === "true",
    );
    assert.equal(selected.children[1].textContent, name);
  }
  assert.equal(colors.size, 3);
});

test("the records page separates auxiliary calls by source and keeps them out of overview, focus and sharing", async () => {
  const { ui, byId } = setup("zh-CN");
  const call = {
    id: -1,
    libraryId: 1,
    timestamp: "2026-12-20 12:00:00",
    actor: "ai",
    type: "mcp",
    service: "beaver",
    client: "codex",
    event: "search",
    activityType: "mcp_search",
    tool: "search_by_topic",
  };
  const auxiliary = {
    ...call,
    id: -2,
    activityType: "mcp_auxiliary",
    event: "auxiliary",
    tool: "list_tags",
  };
  ui.activities = [
    call,
    auxiliary,
    {
      ...auxiliary,
      id: -3,
      client: "cursor",
      service: "zotracer",
      tool: "get_top_focus",
    },
  ];
  ui.period = "all";
  ui.switchView("overview");
  assert.equal(ui.filtered.length, 1);
  assert.equal(ui.workspaceRows("all").length, 1);
  assert.equal(ui.rankingRows.length, 1);
  ui.switchView("activity");
  assert.equal(ui.filtered.length, 3);
  assert.equal(ui.currentShareSelection().rows.length, 1);
  const chips = () =>
    Object.fromEntries(
      byId("activity-type-filters").children.map((n) => [
        n.attributes["data-activity-type"],
        n,
      ]),
    );
  assert.equal(chips().mcp_auxiliary.children.at(-1).textContent, "2");
  assert.equal(chips().ai.children.at(-1).textContent, "1");
  chips().mcp_auxiliary.listeners.click();
  assert.equal(ui.filtered.length, 2);
  assert.equal(ui.currentShareSelection().rows.length, 0);
  const entry = ui.renderActivityGroup(
    ui.model.groupActivities([auxiliary])[0],
  );
  const content = entry.children[1];
  assert.equal(entry.dataset.category, "mcp_auxiliary");
  const labels = content.children[0].children
    .map((node) => node.textContent)
    .join(" ");
  assert.match(labels, /Codex/);
  assert.match(labels, /Beaver/);
  assert.match(labels, /辅助记录/);
  assert.match(labels, /列出标签/);
  assert.equal(ui.exportActionLabel(auxiliary), "辅助记录 · 列出标签");
  assert.equal(ui.currentShareSelection().valid, false);
  assert.ok(!content.children.some((n) => n.className === "article-link"));
  assert.match(ui.originLabel(auxiliary), /list_tags/);
  ui.selectedClients.add("codex");
  ui.render();
  assert.equal(ui.filtered.length, 1);
  chips().mcp_calls.listeners.click();
  assert.deepEqual(Array.from(ui.filtered, (row) => row.tool).sort(), [
    "list_tags",
    "search_by_topic",
  ]);
  chips().ai.listeners.click();
  assert.equal(ui.filtered.length, 1);
  assert.equal(ui.filtered[0].id, -1);
  const research = ui.renderActivityGroup(
    ui.model.groupActivities(ui.filtered)[0],
  );
  const actions = research.children[1].children[0].children.map(
    (n) => n.textContent,
  );
  assert.ok(actions.includes("科研追踪"));
  assert.ok(actions.includes("按主题检索"));
  ui.switchView("overview");
  assert.equal(ui.filtered.length, 1);
});

test("auxiliary-only activity remains accessible with no research calls or human events", () => {
  const { ui, byId } = setup();
  ui.activities = [
    {
      id: -1,
      actor: "ai",
      type: "mcp",
      activityType: "mcp_auxiliary",
      event: "auxiliary",
      tool: "list_groups",
      client: "local-api",
      libraryId: null,
      timestamp: "2026-12-20 12:00:00",
    },
  ];
  ui.period = "all";
  ui.switchView("activity");
  assert.equal(ui.filtered.length, 1);
  assert.equal(ui.workspaceRows("ai").length, 0);
  assert.ok(
    byId("activity-type-filters").children.some(
      (n) => n.attributes["data-activity-type"] === "mcp_auxiliary",
    ),
  );
  ui.setActivityType("mcp_auxiliary");
  assert.equal(ui.filtered.length, 1);
  ui.setScope("personal");
  assert.equal(ui.filtered.length, 0);
  ui.switchView("overview");
  assert.equal(ui.filtered.length, 0);
});
