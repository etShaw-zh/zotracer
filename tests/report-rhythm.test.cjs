const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  buildPeriodicReport,
  formatReportHTML,
  rhythmChart,
} = require("../src/dashboard/report-model.mjs");
const { renderRhythmCard } = require("../src/dashboard/report-rhythm.mjs");
const { t: tr } = require("../src/dashboard/l10n.mjs").default;

function reportFor(kind, batches) {
  let id = 0;
  const allRows = batches.flatMap(([date, count, activityType = "open_file"]) =>
    Array.from({ length: count }, () => ({
      id: ++id,
      timestamp: date + " 10:00:00",
      articleKey: "PAPER",
      articleId: 1,
      libraryId: 1,
      activityType,
    })),
  );
  return buildPeriodicReport({
    kind,
    now: new Date(2024, 2, 21, 12),
    libraries: [{ id: 1, type: "user", available: true }],
    allRows,
  });
}

test("rhythm uses the overview's automatic log scale without changing category shares or export totals", () => {
  const month = reportFor("month", [
    ["2024-03-01", 1],
    ["2024-03-02", 50],
    ["2024-03-02", 150, "add_note"],
    ["2024-03-25", 30, "add_note"],
  ]);
  const { axis, bars, weekdays } = rhythmChart(month, tr, "en-US");
  assert.equal(axis.logarithmic, true);
  assert.equal(axis.ticks.at(-1), 200);
  assert.equal(bars[0].height, (Math.log1p(1) / Math.log1p(200)) * 100);
  assert.deepEqual(
    bars[1].segments.map((s) => s.percent),
    [25, 75],
  );
  assert.equal(bars[24].future, true);
  assert.equal(bars[24].title, "");
  assert.deepEqual(
    weekdays.map((d) => d.total),
    [0, 0, 0, 0, 1, 200, 0],
  );
  const manual = rhythmChart(month, tr, "en-US", { logarithmic: false });
  assert.equal(manual.bars[0].height, 0.5);
  assert.deepEqual(manual.bars[1].segments, bars[1].segments);

  const filtered = rhythmChart(month, tr, "en-US", {
    hidden: new Set(["notes"]),
  });
  assert.equal(filtered.axis.logarithmic, false);
  assert.equal(filtered.bars[1].total, 50);
  assert.deepEqual(
    filtered.bars[1].segments.map((s) => s.percent),
    [100],
  );
  assert.equal(filtered.weekdays[5].total, 50);
  assert.equal(
    filtered.meta[0],
    tr("report-peak-day", { date: "2024-03-02", count: "50" }),
  );
  assert.equal(
    filtered.meta[1],
    tr("report-peak-weekday", { day: "Saturday" }),
  );
  const html = formatReportHTML(month, { tr, locale: "en-US" });
  assert.ok(html.includes(tr("trend-log")));
  assert.ok(html.includes('class="bar-axis"'));
  assert.ok(html.includes(`${tr("report-rhythm-notes")} <strong>150</strong>`));
  assert.ok(html.includes("height:75%"));
  assert.ok(html.includes("width:0.5%"));
});

test("annual rhythm shares fixed day thresholds, updates filtered streaks and clamps the current month to the local cutoff", () => {
  const year = reportFor("year", [
    ["2024-02-27", 1],
    ["2024-02-28", 2],
    ["2024-02-29", 4],
    ["2024-03-01", 5],
    ["2024-03-02", 19],
    ["2024-03-02", 1, "add_note"],
    ["2024-03-05", 19, "add_note"],
    ["2024-03-12", 1],
    ["2024-03-22", 1],
  ]);
  const chart = rhythmChart(year, tr, "en-US");
  assert.deepEqual(
    chart.cells
      .filter((c) => c.count)
      .map(({ count, level }) => [count, level]),
    [
      [1, 1],
      [2, 2],
      [4, 2],
      [5, 3],
      [20, 4],
      [19, 3],
      [1, 1],
    ],
  );
  assert.equal(chart.cells.find((c) => c.date === "2024-03-22").level, -1);
  assert.equal(chart.cells.find((c) => c.date === "2024-03-21").level, 0);
  assert.equal(chart.bars[1].end, "2024-02-29");
  assert.equal(chart.bars[2].end, "2024-03-21");
  assert.ok(chart.bars[2].title.includes("2024-03-21"));
  assert.equal(chart.meta[1], tr("report-longest-streak", { weeks: "3" }));
  const filtered = rhythmChart(year, tr, "en-US", {
    hidden: new Set(["notes"]),
  });
  const day = filtered.cells.find((c) => c.date === "2024-03-02");
  assert.equal(day.level, 3);
  assert.equal(day.count, 19);
  assert.ok(!filtered.cellTitle(day).includes(tr("report-rhythm-notes")));
  assert.equal(filtered.meta[1], tr("report-longest-streak", { weeks: "1" }));
  const html = formatReportHTML(year, { tr, locale: "en-US" });
  assert.match(html, /class="hm-cell level-4"[^>]+title="2024-03-02/);
  assert.ok(html.includes(`${tr("report-rhythm-notes")} <strong>20</strong>`));
});

test("empty category selections clear the chart, peaks and weekday counts", () => {
  const month = reportFor("month", [["2024-03-12", 1]]);
  const { bars, axis, weekdays, meta } = rhythmChart(month, tr, "en-US", {
    hidden: new Set(["reading"]),
  });
  assert.equal(axis.peak, 0);
  assert.deepEqual(meta, []);
  assert.ok(bars.every((bar) => bar.height === 0 && !bar.segments.length));
  assert.ok(weekdays.every((day) => day.total === 0));
});

test("chart controls survive a record drilldown only for the same report and reset to automatic scaling", () => {
  function node() {
    return {
      children: [],
      dataset: {},
      style: {},
      classList: { add() {} },
      get firstChild() {
        return this.children[0];
      },
      append(...items) {
        this.children.push(...items);
      },
      replaceChildren(...items) {
        this.children = items;
      },
      setAttribute(key, value) {
        this[key] = value;
      },
      addEventListener(event, listener) {
        this[event] = listener;
      },
    };
  }
  const report = reportFor("month", [
    ["2024-03-01", 1],
    ["2024-03-01", 1, "add_note"],
    ["2024-03-02", 300],
  ]);
  let opened;
  const ui = {
    compact: String,
    openReportActivities: (source, filter) => {
      assert.equal(source, report);
      opened = filter;
    },
  };
  function draw(source = report) {
    const card = renderRhythmCard({
      report: source,
      ui,
      tr,
      locale: "en-US",
      doc: { createElementNS: node },
    });
    const [head, legend, plots] = card.children;
    const [reset, log] = head.children.at(-1).children;
    const notes = legend.children[2];
    return { reset, log, notes, plots };
  }

  const page = draw();
  assert.equal(page.log["aria-pressed"], "true");
  page.notes.click();
  page.log.click();
  page.plots.firstChild.firstChild.firstChild.click();
  assert.deepEqual(opened, {
    start: "2024-03-01",
    end: "2024-03-01",
    categories: ["reading", "annotations", "attachments", "library"],
  });
  const returned = draw({ ...report });
  assert.equal(returned.notes["aria-pressed"], "false");
  assert.equal(returned.log["aria-pressed"], "false");
  returned.reset.click();
  assert.equal(returned.notes["aria-pressed"], "true");
  assert.equal(returned.log["aria-pressed"], "true");

  for (const changes of [
    { kind: "year" },
    { coverage: { ...report.coverage, rangeStartKey: "2024-02-01" } },
    { scope: "collaborative" },
    { groupId: 2 },
  ]) {
    const current = draw();
    current.notes.click();
    current.log.click();
    const next = draw({ ...report, ...changes });
    assert.equal(next.notes["aria-pressed"], "true");
    assert.equal(next.log["aria-pressed"], "true");
    assert.equal(draw().notes["aria-pressed"], "true");
  }
});
