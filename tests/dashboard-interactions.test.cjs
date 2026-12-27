const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
});
test("table sorting is stable, handles numbers and does not mutate input", () => {
  const rows = [
    { title: "Beta", count: 2 },
    { title: "Alpha", count: 10 },
    { title: "Gamma", count: 2 },
  ];
  assert.deepEqual(
    model.sortRows(rows, "count", "descending").map((r) => r.title),
    ["Alpha", "Beta", "Gamma"],
  );
  assert.deepEqual(
    model.sortRows(rows, "title", "ascending").map((r) => r.title),
    ["Alpha", "Beta", "Gamma"],
  );
  assert.equal(rows[0].title, "Beta");
});
test("trend includes inactive days and combines calendar weeks without losing events", () => {
  const rows = [
    { timestamp: "2026-12-01 12:00:00", type: "open_file" },
    { timestamp: "2026-12-03 12:00:00", type: "open_file" },
  ];
  const range = {
    start: new Date(2026, 11, 1),
    end: new Date(2026, 11, 3, 23, 59),
  };
  const days = model.trendBuckets(rows, range, "day");
  assert.deepEqual(
    days.map((r) => r.total),
    [1, 0, 1],
  );
  assert.equal(
    model.trendBuckets(rows, range, "week").reduce((n, r) => n + r.total, 0),
    2,
  );
});
test("trend preserves leading empty dates and all-time starts at recorded history", () => {
  const rows = [
    { timestamp: "2026-12-03 12:00:00", activityType: "open_file" },
  ];
  assert.deepEqual(
    model
      .trendBuckets(
        rows,
        { start: new Date(2026, 11, 1), end: new Date(2026, 11, 3) },
        "day",
      )
      .map((d) => d.total),
    [0, 0, 1],
  );
  assert.equal(
    model.trendBuckets(
      rows,
      { start: new Date(0), end: new Date(2026, 11, 3) },
      "day",
    ).length,
    1,
  );
});
test("milestone evidence excludes deletion and derives the Bronze threshold date", () => {
  const rows = [
    {
      id: 1,
      articleId: 1,
      timestamp: "2026-12-01 10:00:00",
      activityType: "delete_annotation",
    },
    ...Array.from({ length: 5 }, (_, i) => ({
      id: i + 2,
      articleId: i + 1,
      timestamp: `2026-12-02 10:0${i}:00`,
      activityType: "highlight_annotation",
    })),
    {
      id: 7,
      articleId: 1,
      timestamp: "2026-12-03 10:00:00",
      activityType: "modify_annotation",
    },
  ];
  const result = model.milestoneEvidence(rows, { id: "reading" });
  assert.equal(result.reached, rows[5].timestamp);
  assert.deepEqual(
    result.evidence.map((r) => r.id),
    [2, 3, 4, 5, 6, 7],
  );
  assert.equal(model.milestoneEvidence(rows, { id: "papers" }).reached, null);
});
test("an empty all-time trend has no invented dates", () => {
  assert.deepEqual(
    model.trendBuckets([], { start: new Date(0), end: new Date() }, "month"),
    [],
  );
});
test("last-activity sorting compares mixed SQLite and ISO timestamps chronologically", () => {
  const rows = [
    { lastSeen: "2026-12-01T08:00:00" },
    { lastSeen: "2026-12-01 12:00:00" },
  ];
  assert.equal(
    model.sortRows(rows, "lastSeen", "descending")[0].lastSeen,
    rows[1].lastSeen,
  );
});
test("recommendedTrendUnit adapts to day, week, month, and multi-month spans", () => {
  const now = new Date(2026, 11, 5, 18, 0);
  assert.equal(
    model.recommendedTrendUnit(
      "today",
      { start: new Date(2026, 11, 5), end: new Date(2026, 11, 5, 23, 59) },
      [],
      now,
    ),
    "hour",
  );
  assert.equal(
    model.recommendedTrendUnit(
      "week",
      { start: new Date(2026, 10, 30), end: new Date(2026, 11, 6, 23, 59) },
      [],
      now,
    ),
    "day",
  );
  assert.equal(
    model.recommendedTrendUnit(
      "month",
      { start: new Date(2026, 11, 1), end: new Date(2026, 11, 31, 23, 59) },
      [],
      now,
    ),
    "day",
  );
  assert.equal(
    model.recommendedTrendUnit(
      "custom",
      { start: new Date(2026, 11, 1), end: new Date(2026, 11, 1, 23, 59) },
      [],
      now,
    ),
    "hour",
  );
  assert.equal(
    model.recommendedTrendUnit(
      "custom",
      { start: new Date(2026, 7, 1), end: new Date(2026, 11, 5, 23, 59) },
      [],
      now,
    ),
    "week",
  );
  assert.equal(
    model.recommendedTrendUnit(
      "all",
      { start: new Date(0), end: now },
      [{ timestamp: "2025-01-08 09:00:00", activityType: "open_file" }],
      now,
    ),
    "month",
  );
});
test("hourly trend returns 24 buckets and fullPeriod includes future slots", () => {
  const now = new Date(2026, 11, 5, 15, 30);
  const rows = [
    { timestamp: "2026-12-05 09:15:00", activityType: "open_file" },
    { timestamp: "2026-12-05 09:40:00", activityType: "highlight_annotation" },
    { timestamp: "2026-12-05 14:10:00", activityType: "add_note" },
  ];
  const hours = model.trendBuckets(
    rows,
    { start: new Date(2026, 11, 5), end: new Date(2026, 11, 5, 23, 59) },
    "hour",
    { now },
  );
  assert.equal(hours.length, 24);
  assert.equal(hours[0].start, "00:00");
  assert.equal(hours[9].total, 2);
  assert.equal(hours[9].reading, 1);
  assert.equal(hours[9].annotations, 1);
  assert.equal(hours[14].notes, 1);
  assert.equal(hours[15].future, false);
  assert.equal(hours[16].future, true);

  const fullMonth = model.trendBuckets(
    rows,
    { start: new Date(2026, 11, 1), end: new Date(2026, 11, 31, 23, 59) },
    "day",
    { fullPeriod: true, now },
  );
  assert.equal(fullMonth.length, 31);
  assert.equal(fullMonth[4].total, 3);
  assert.equal(fullMonth[4].future, false);
  assert.equal(fullMonth[5].total, 0);
  assert.equal(fullMonth[5].future, true);

  const weekContext = model.trendBuckets(
    [{ timestamp: "2026-11-20 10:00:00", activityType: "open_file" }, ...rows],
    { start: new Date(2026, 10, 30), end: new Date(2026, 11, 6, 23, 59) },
    "day",
    { fullPeriod: true, contextDays: 21, now },
  );
  assert.equal(weekContext.length, 28);
  assert.equal(weekContext[0].start, "2026-11-09");
  assert.equal(weekContext[20].context, true);
  assert.equal(weekContext[21].start, "2026-11-30");
  assert.equal(weekContext[21].context, false);
  assert.equal(weekContext[26].total, 3);
  assert.equal(weekContext[27].future, true);
});

test("year trend compares calendar months across a leap year without changing the selected period", () => {
  const now = new Date(2025, 2, 15, 12);
  const range = model.periodRange("year", now);
  const rows = [
    { timestamp: "2023-12-31 11:00:00", activityType: "open_file" },
    { timestamp: "2024-02-29 10:00:00", activityType: "add_note" },
    { timestamp: "2024-12-31 10:00:00", activityType: "open_file" },
    { timestamp: "2025-01-01 11:00:00", activityType: "open_file" },
    { timestamp: "2025-03-10 09:00:00", activityType: "highlight_annotation" },
    { timestamp: "2025-03-15 15:00:00", activityType: "open_file" },
    { timestamp: "2025-04-01 10:00:00", activityType: "add_note" },
  ];
  const months = model.trendBuckets(rows, range, "month", {
    ...model.overviewTrendOptions("year", "month"),
    now,
  });
  assert.equal(months.length, 24);
  assert.equal(months[0].start, "2024-01-01");
  assert.equal(months[1].end, "2024-02-29");
  assert.equal(months[1].notes, 1);
  assert.equal(months[11].reading, 1);
  assert.ok(months.slice(0, 12).every((m) => m.context && !m.future));
  assert.ok(months.slice(12).every((m) => !m.context));
  assert.equal(months[12].start, "2025-01-01");
  assert.equal(months[12].reading, 1);
  assert.equal(months[14].future, false);
  assert.equal(months[14].annotations, 1);
  assert.ok(months.slice(15).every((m) => m.future && m.total === 0));
  assert.equal(months.at(-1).end, "2025-12-31");
  assert.equal(
    months.reduce((n, m) => n + m.total, 0),
    4,
  );
  assert.equal(model.dayKey(range.start), "2025-01-01");

  // Yearly reports and other expanded chart units keep the selected range.
  const report = model.trendBuckets(rows, range, "month", {
    fullPeriod: true,
    now,
  });
  assert.equal(report.length, 12);
  assert.equal(
    report.reduce((n, m) => n + m.total, 0),
    2,
  );
  for (const unit of ["day", "week"]) {
    const buckets = model.trendBuckets(rows, range, unit, {
      ...model.overviewTrendOptions("year", unit),
      now,
    });
    assert.equal(buckets[0].start, "2025-01-01");
    assert.ok(buckets.every((b) => !b.context));
  }
});

function openBadge(overrides = {}) {
  const elements = [];
  const node = (tag, className = "", textContent = "") => {
    const el = {
      tag,
      className,
      textContent,
      children: [],
      attrs: {},
      listeners: {},
      dataset: {},
      style: {},
      classList: { add() {} },
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      removeAttribute(k) {
        delete this.attrs[k];
      },
      addEventListener(k, fn) {
        this.listeners[k] = fn;
      },
      append(...items) {
        this.children.push(...items);
      },
      focus() {},
      remove() {
        this.removed = true;
      },
      querySelector(selector) {
        return this.children.find(
          (child) =>
            child.tag === selector || child.className === selector.slice(1),
        );
      },
      replaceWith() {},
    };
    elements.push(el);
    return el;
  };
  const byClass = (cls) =>
    elements.find((el) => el.className.split(" ").includes(cls));
  const badge = {
    id: "ink",
    tier: 3,
    tierName: "Gold",
    unlocked: true,
    metric: 85,
    target: 180,
    nextTier: "Diamond",
    progress: 85 / 180,
    remaining: 95,
    levels: ["Bronze", "Silver", "Gold", "Diamond"].map((name, index) => ({
      name,
      threshold: [3, 15, 60, 180][index],
      reachedAt: index < 3 ? "2026-01-01" : null,
    })),
    evidenceIDs: [1],
    ...overrides,
  };
  const shell = node("main"),
    card = node("button");
  card.dataset.milestoneId = badge.id;
  const ui = {
    node,
    icon: () => node("svg"),
    number: String,
    date: String,
    byId: (id) => (id === "milestone-grid" ? { children: [card] } : null),
    renderMilestones() {},
    getMilestones: () => [badge],
    milestoneGoal: (m) => m.remaining + " remaining",
  };
  require("./helpers/sqlite.cjs")
    .loadTS("src/dashboard/interactions.mjs", {
      __imports: {
        "./overview.mjs": {},
        "./l10n.mjs": { default: { t: (key) => key } },
      },
      document: { documentElement: node("html"), querySelector: () => shell },
      window: {},
    })
    .install(ui);
  ui.renderMilestones();
  card.listeners.click();
  return { ui, byClass, badge, shell };
}

test("badge dialog gives one cumulative progress bar and opens its evidence after closing", () => {
  const { ui, byClass, badge, shell } = openBadge();
  assert.equal(byClass("badge-progress-fill").style.width, "47.2%");
  assert.equal(byClass("badge-progress-track").attrs["aria-valuenow"], "47.2");
  assert.match(byClass("badge-progress-ratio").textContent, /85 \/ 180/);
  assert.equal(
    byClass("badge-progress-track").attrs["aria-label"],
    "95 remaining",
  );
  assert.equal(byClass("tier-track"), undefined);
  const stage = byClass("coin-stage");
  assert.equal(stage.title, "milestone-instruction");
  stage.listeners.keydown({ key: "ArrowRight", preventDefault() {} });
  assert.equal(byClass("badge-coin").style.transform, "rotateY(30deg)");
  let selected;
  ui.openMilestoneEvidence = (m) => {
    assert.equal(shell.attrs.inert, undefined);
    selected = m;
  };
  const open = byClass("badge-view-action");
  assert.equal(open.textContent, "milestone-view-records");
  open.listeners.click();
  assert.equal(selected, badge);
});

test("a publication badge with no acquisition date still shows an earned tier and links to My Publications", () => {
  const { ui, byClass } = openBadge({
    id: "publications",
    evidenceIDs: [],
    levels: [
      { name: "Bronze", threshold: 1 },
      { name: "Silver", threshold: 3 },
    ],
    tier: 1,
    tierName: "Bronze",
    metric: 1,
    target: 3,
    progress: 1 / 3,
    nextTier: "Silver",
  });
  const [earned, future] = byClass("milestone-levels").children;
  assert.equal(earned.className, "reached");
  assert.equal(earned.children.at(-1).textContent, "milestone-date-unknown");
  assert.equal(future.children.at(-1).textContent, "milestone-not-reached");
  const open = byClass("badge-view-action");
  assert.equal(open.textContent, "milestone-view-publications");
  let opened = 0;
  ui.openMilestonePublications = () => opened++;
  open.listeners.click();
  assert.equal(opened, 1);
});

test("a maxed badge shows its exact value and can still be shared without a target", () => {
  const { ui, byClass, badge } = openBadge({
    tier: 4,
    tierName: "Diamond",
    metric: 1288,
    nextTier: null,
    remaining: 0,
    progress: 1,
  });
  assert.equal(byClass("badge-progress-track"), undefined);
  assert.match(byClass("badge-spec-value").textContent, /1288/);
  let shared;
  ui.openBadgeShareDialog = (m) => (shared = m);
  byClass("badge-share-action").listeners.click();
  assert.equal(shared, badge);
});
