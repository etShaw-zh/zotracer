const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let overview, model;
before(async () => {
  overview = await import("../src/dashboard/overview.mjs");
  model = (await import("../src/dashboard/model.mjs")).default;
});
test("overview compares matching local periods, clipping a running month and handling shorter months", () => {
  const now = new Date(2026, 11, 26, 15, 45);
  function previous(period, anchor = now) {
    return overview.previousPeriod(
      period,
      model.periodRange(period, now, "", "", anchor),
      now,
    );
  }
  const month = previous("month");
  assert.deepEqual(
    [
      model.dayKey(month.start),
      model.dayKey(month.end),
      month.end.getHours(),
      month.end.getMinutes(),
    ],
    ["2026-11-01", "2026-11-26", 15, 45],
  );
  const week = previous("week");
  assert.deepEqual(
    [model.dayKey(week.start), model.dayKey(week.end)],
    ["2026-12-14", "2026-12-19"],
  );
  const day = previous("today");
  assert.equal(model.dayKey(day.start), "2026-12-25");
  assert.equal(day.end.getHours(), 15);
  assert.equal(previous("all"), null);
  const past = previous("month", new Date(2024, 2, 10));
  assert.equal(model.dayKey(past.end), "2024-02-29");
  assert.equal(past.end.getHours(), 23);
  const march = new Date(2026, 2, 31, 10);
  assert.equal(
    model.dayKey(
      overview.previousPeriod("month", model.periodRange("month", march), march)
        .end,
    ),
    "2026-02-28",
  );
  assert.equal(model.dayKey(previous("year").end), "2025-12-26");
  const custom = overview.previousPeriod(
    "custom",
    model.periodRange("custom", now, "2026-03-07", "2026-03-10"),
    now,
  );
  assert.deepEqual(
    [model.dayKey(custom.start), model.dayKey(custom.end)],
    ["2026-03-03", "2026-03-06"],
  );
  assert.equal(overview.previousPeriod("custom", null, now), null);
});
test("the trend starts with all categories and only hides individual legend selections", () => {
  const rows = [
    "add_item",
    "add_item",
    "open_file",
    "add_note",
    "add_annotation",
    "mcp_search",
  ].map((activityType, i) => ({
    activityType,
    itemType: i === 0 ? "attachment" : undefined,
    id: i,
    timestamp: "2026-12-13 13:00:00",
  }));
  const hidden = new Set();
  assert.equal(overview.trendRows(rows, hidden), rows);
  hidden.add("attachments");
  const subset = overview.trendRows(rows, hidden);
  assert.deepEqual(
    subset.map((r) => r.id),
    [1, 2, 3, 4, 5],
  );
  hidden.add("ai");
  assert.deepEqual(
    overview.trendRows(rows, hidden).map((r) => r.id),
    [1, 2, 3, 4],
  );
  assert.equal(rows.length, 6);
});
test("the trend scale stays proportional even with spikes", () => {
  assert.equal(overview.trendScale(1589), 1600);
  assert.equal(overview.trendScale(0), 1);
  for (const max of [1, 2, 3, 7, 30, 111, 999, 1000, 12003]) {
    const top = overview.trendScale(max);
    assert.ok(top >= max && top <= max * 1.5);
  }
});

test("an extreme spike enables a zero-safe log scale with actual count ticks", () => {
  const totals = [0, 1, 3, 100, 1589];
  const axis = overview.trendAxis(totals);
  assert.equal(axis.logarithmic, true);
  assert.deepEqual(axis.ticks, [0, 10, 100, 1600]);
  assert.equal(axis.position(0), 0);
  assert.equal(axis.position(1600), 1);
  assert.ok(axis.position(1) > 0.09);
  assert.equal(axis.position(1589), Math.log1p(1589) / Math.log1p(1600));
  const linear = overview.trendAxis(totals, false);
  assert.equal(linear.position(1), 1 / 1600);
  assert.deepEqual(linear.ticks, [0, 800, 1600]);
  for (const values of [
    [],
    [0],
    [0, 1],
    [0, 2, 20],
    [0, 1000, 1589],
    [10000],
  ]) {
    assert.equal(overview.trendAxis(values).logarithmic, false);
  }
  for (const n of [0, 1, 2, 3, 4, 5, 8, 30, 200, 3000, 100000]) {
    const { position, ticks } = overview.trendAxis([0, n], true);
    assert.equal(position(0), 0);
    assert.equal(position(ticks.at(-1)), 1);
    assert.ok(
      ticks.every(
        (t, i) =>
          Number.isInteger(t) && (!i || position(t) > position(ticks[i - 1])),
      ),
    );
  }
});

test("trend legend rescales the stacks and counts only selected dates, including in a comparison week", async () => {
  const { loadTS } = require("./helpers/sqlite.cjs");
  const { install } = loadTS("src/dashboard/interactions.mjs", {
    __imports: { "./overview.mjs": overview },
    document: { documentElement: { dataset: {} } },
    window: {},
  });
  const node = (tag, className, textContent) => ({
    tag,
    className,
    textContent,
    children: [],
    style: { setProperty() {} },
    dataset: {},
    classList: { add() {} },
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = items;
    },
    querySelector() {
      return null;
    },
    setAttribute(k, v) {
      this[k] = v;
    },
    removeAttribute() {},
    addEventListener(k, fn) {
      this[k] = fn;
    },
  });
  const ids = new Map();
  const byId = (id) => {
    if (!ids.has(id)) ids.set(id, node("div"));
    return ids.get(id);
  };
  const rows = [
    ...Array.from({ length: 200 }, () => ({
      timestamp: "2025-04-08 13:00:00",
      itemType: "attachment",
      activityType: "add_item",
    })),
    { timestamp: "2025-04-09 14:00:00", activityType: "add_note" },
    { timestamp: "2025-04-10 14:00:00", activityType: "mcp_search" },
    { timestamp: "2025-04-03 14:00:00", activityType: "open_file" },
  ];
  const ui = {
    byId,
    node,
    model,
    period: "week",
    range: model.periodRange("week", new Date(2025, 3, 10)),
    filtered: rows.slice(0, -1),
    nonPeriodFiltered: rows,
    trendHidden: new Set(),
    number: String,
    date: String,
    text() {},
    icon: () => node("svg"),
  };
  install(ui);
  ui.renderTrend();
  const legend = byId("trend-legend");
  const total = () => legend.children.at(-1).textContent;
  const bars = () =>
    byId("activity-trend").children[0].children.filter(
      (c) => c.tag === "button",
    );
  const height = (i) => bars()[i].children[0].style.height;
  assert.equal(total(), "202 records");
  assert.equal(bars().length, 28);
  assert.equal(height(22), "100%");
  const scale = () => {
    const controls = byId("trend-presets").children;
    assert.deepEqual(
      controls.map((c) => c.className),
      ["trend-log"],
    );
    return controls[0];
  };
  const toggle = (id) =>
    legend.children.find((c) => c.dataset.key === id).click();
  assert.equal(scale()["aria-pressed"], "true");
  assert.ok(parseFloat(height(23)) > 12);
  const originalLabel = bars()[23]["aria-label"];
  scale().click();
  assert.equal(scale()["aria-pressed"], "false");
  assert.equal(bars()[23]["aria-label"], originalLabel);
  assert.equal(total(), "202 records");
  assert.equal(height(23), "0.5%");
  assert.equal(height(24), "0.5%");
  toggle("attachments");
  assert.equal(total(), "2 records");
  assert.equal(height(22), "0%");
  assert.equal(height(23), "100%");
  toggle("notes");
  assert.equal(total(), "1 record");
  assert.equal(height(23), "0%");
  assert.equal(height(24), "100%");
  toggle("attachments");
  toggle("notes");
  assert.equal(total(), "202 records");
  assert.equal(height(23), "0.5%");
  scale().click();
  assert.ok(parseFloat(height(23)) > 12);
  assert.equal(bars()[22].children[1].textContent, "200");
  assert.equal(ui.filtered.length, 202);
  ui.filtered.push({
    ...rows.at(-2),
    activityType: "mcp_search",
    timestamp: "2025-04-09 14:00:03",
  });
  ui.nonPeriodFiltered.push(ui.filtered.at(-1));
  ui.renderTrend();
  const mixed = bars()[23].children[0];
  assert.deepEqual(
    mixed.children.map((c) => c.style.height),
    ["50%", "50%"],
  );
  assert.ok(
    Math.abs(
      parseFloat(mixed.style.height) - (100 * Math.log1p(2)) / Math.log1p(200),
    ) < 1e-8,
  );
  assert.equal(total(), "203 records");
});

test("Agent shares count calls once, deduplicate papers across sources and retain unlabelled requests", () => {
  const paper = { libraryId: 1, articleId: 8 };
  const other = { libraryId: 2, articleId: 8 };
  const call = { type: "mcp", activityType: "mcp_search", client: "local-api" };
  const rows = [
    { ...paper, client: "codex", activityType: "open_file" },
    {
      ...call,
      agent: "codex",
      resultCount: 100,
      linkedArticles: [paper, paper, other],
    },
    {
      ...call,
      ...paper,
      client: "codex",
      agent: "cursor",
      activityType: "mcp_pages",
    },
    { ...call, ...other, client: "cursor" },
    { ...call, client: "proxy" },
    call,
    { ...call, client: null },
  ];
  const { total, articles, sources } = overview.agentBreakdown(rows);
  assert.equal(total, 6);
  assert.equal(articles, 2);
  assert.deepEqual(
    sources.map(({ client, calls, articles }) => [client, calls, articles]),
    [
      ["unknown", 3, 0],
      ["codex", 2, 2],
      ["cursor", 1, 1],
    ],
  );
  assert.equal(sources[0].actions[0].count, 3);
  assert.deepEqual(sources[0].routes, { local: 1, proxy: 1, missing: 1 });
  assert.equal(sources[1].routes, undefined);
  assert.deepEqual(
    sources[1].actions.map(({ labelId, count }) => [labelId, count]),
    [
      ["mcp-search", 1],
      ["mcp-pages", 1],
    ],
  );
  for (const { client, calls, articles } of sources) {
    const details = model.filterActivities(
      rows.map((row) => ({ ...row, timestamp: "2026-12-01 10:00:00" })),
      { type: "ai", clients: [client] },
    );
    assert.equal(details.length, calls);
    assert.equal(model.summarize(details).articles, articles);
  }
  assert.deepEqual(overview.agentBreakdown([rows[0]]), {
    total: 0,
    articles: 0,
    sources: [],
  });
});
