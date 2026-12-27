const { test, before } = require("node:test");
const assert = require("node:assert/strict");

let model, buildDailyHeatmap, buildShareRhythm, drawShareRhythm;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  ({ buildDailyHeatmap } = await import("../src/dashboard/heatmap.mjs"));
  ({ buildShareRhythm, drawShareRhythm } = await import(
    "../src/dashboard/share-rhythm.mjs"
  ));
});

function chart(from, to, entries = [], at = "2026-12-27 14:20:00") {
  const now = model.dateOf(at);
  const rows = entries
    .map((entry, id) =>
      typeof entry === "string"
        ? { id, timestamp: entry, activityType: "add_note" }
        : entry,
    )
    .filter((row) => model.dateOf(row.timestamp) <= now);
  const daily = model.daily(rows);
  const range = from && model.periodRange("custom", now, from, to);
  return buildShareRhythm({
    model,
    rows,
    daily,
    heatmap: buildDailyHeatmap(model, daily, now),
    range,
    now,
  });
}

test("all-time keeps the dashboard's rolling 26 weeks", () => {
  const chartData = chart(null, null, ["2026-01-01", "2026-12-27"]);
  assert.equal(chartData.rolling, true);
  assert.equal(chartData.cells.length, 182);
  assert.equal(chartData.cells.at(-1).date, "2026-12-27");
  assert.equal(chartData.cells.at(-1).level, 1);
});

test("hour and weekday bars count sessions and multi-item AI calls once", () => {
  const rows = [
    {
      type: "file",
      event: "open",
      attachmentId: 5,
      timestamp: "2026-12-27 10:59:00",
    },
    {
      type: "file",
      event: "pageChange",
      attachmentId: 5,
      timestamp: "2026-12-27 11:10:00",
    },
    {
      type: "mcp",
      activityType: "mcp_search",
      timestamp: "2026-12-27 12:00:00",
      linkedArticles: [{ articleId: 1 }, { articleId: 2 }],
    },
  ];
  const day = chart("2026-12-27", "2026-12-27", rows);
  assert.equal(day.kind, "hour");
  assert.equal(day.cells.length, 24);
  assert.deepEqual(
    day.cells.slice(10, 13).map((c) => c.count),
    [1, 0, 1],
  );
  assert.equal(day.cells[14].future, false);
  assert.equal(day.cells[15].future, true);
  const week = chart("2026-12-25", "2026-12-31", rows);
  assert.equal(week.kind, "day");
  assert.deepEqual(
    week.cells.map((c) => c.count),
    [0, 0, 2, 0, 0, 0, 0],
  );
  assert.equal(week.cells[3].future, true);
});

test("month includes all selected days, distinguishing future dates from quiet days", () => {
  const month = chart("2026-12-01", "2026-12-31", [
    "2026-12-02",
    "2026-12-02",
    "2026-12-26",
    "2026-12-29",
  ]);
  assert.equal(month.kind, "calendar");
  assert.equal(month.cells.length, 31);
  assert.equal(month.cells[0].date, "2026-12-01");
  assert.equal(month.cells[0].level, 0);
  assert.equal(month.cells[1].level, 2);
  assert.equal(month.cells[26].future, false);
  assert.equal(month.cells[27].future, true);
  assert.equal(month.cells.at(-1).date, "2026-12-31");
  const crossover = chart("2024-02-29", "2024-03-18");
  assert.equal(crossover.cells.length, 19);
  assert.equal(crossover.cells.at(-1).date, "2024-03-18");
});

test("year and longer custom ranges keep early and late activities", () => {
  const year = chart("2000-01-01", "2000-12-31", ["2000-01-01", "2000-12-31"]);
  assert.equal(year.kind, "heatmap");
  assert.equal(year.cells.length, 366);
  assert.equal(year.columns, 54);
  assert.equal(year.cells[0].count, 1);
  assert.equal(year.cells.at(-1).count, 1);
  const months = chart("2024-11-30", "2025-12-01", [
    "2024-11-30",
    "2025-12-01",
  ]);
  assert.equal(months.kind, "month");
  assert.equal(months.cells.length, 14);
  assert.equal(months.cells[0].count, 1);
  assert.equal(months.cells.at(-1).count, 1);
  const years = chart("1900-01-01", "2026-12-31", ["1900-01-01", "2025-01-01"]);
  assert.equal(years.kind, "year");
  assert.ok(years.cells.length <= 24);
  assert.equal(
    years.cells.reduce((s, c) => s + c.count, 0),
    2,
  );
});

test("poster chart draws each time span within its frame and outlines future dates", () => {
  const width = 900,
    height = 255;
  const cases = [
    chart(null, null),
    chart("2026-12-27", "2026-12-27", ["2026-12-27 12:00:00"]),
    chart("2026-12-21", "2026-12-27", ["2026-12-25"]),
    chart("2026-12-01", "2026-12-31", ["2026-12-23"]),
    chart("2026-01-01", "2026-12-31", ["2026-01-01"]),
    chart("2024-12-01", "2026-12-31", ["2026-07-12"]),
    chart("2000-12-01", "2026-12-31", ["2026-07-12"]),
  ];
  for (const rhythm of cases) {
    const labels = [];
    let outlines = 0;
    const measureText = (text) => ({ width: String(text).length * 12 });
    const ctx = {
      save() {},
      restore() {},
      translate() {},
      beginPath() {},
      fill() {},
      measureText,
      stroke() {
        outlines++;
      },
      roundRect(x, y, w, h) {
        assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0);
        assert.ok(x + w <= width + 0.001 && y + h <= height + 0.001);
      },
      fillText(text, x, y, limit = Infinity) {
        const size = Math.min(limit, measureText(text).width);
        const left =
          x - { left: 0, center: 0.5, right: 1 }[this.textAlign] * size;
        assert.ok(left >= 0 && left + size <= width, String(text));
        assert.ok(y > 0 && y < height, String(text));
        labels.push(text);
      },
    };
    const options = {
      x: 0,
      y: 0,
      width,
      height,
      locale: "zh-CN",
      sans: "sans-serif",
      tr: (id) => id,
      pal: { heat: ["#eae7dd", "#c7e7d8", "#7ccaa9", "#2fa77a", "#078866"] },
    };
    drawShareRhythm(ctx, rhythm, options);
    assert.equal(
      labels.some((label) => label.includes("heatmap-weeks")),
      !!rhythm.rolling,
    );
    if (rhythm.kind === "heatmap" || rhythm.kind === "calendar") {
      assert.equal(outlines, rhythm.cells.filter((c) => c.future).length);
      assert.ok(labels.includes("20+"));
    } else {
      assert.ok(labels.includes("trend-title"));
    }
  }
});
