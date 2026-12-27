const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildPeriodicReport,
  formatReportHTML,
  formatReportMarkdown,
} = require("../src/dashboard/report-model.mjs");
const { attach } = require("../src/dashboard/reports.mjs");
const model = require("../src/dashboard/model.mjs").default;
const { t } = require("../src/dashboard/l10n.mjs").default;

const rows = [2021, 2023, 2023].map((year, i) => ({
  id: i + 1,
  timestamp: new Date(year, 2, i + 1, 10),
  articleKey: "PAPER",
  articleId: 1,
  libraryId: 1,
  activityType: "open_file",
}));

test("the year-by-year view switches metrics in place, retaining gaps and showing net additions", async () => {
  function node(tag) {
    return {
      tag,
      style: {},
      dataset: {},
      children: [],
      classList: { toggle() {}, add() {} },
      get firstChild() {
        return this.children[0];
      },
      append(...items) {
        this.children.push(...items);
      },
      replaceChildren(...items) {
        this.children = items;
      },
      addEventListener(event, fn) {
        this[event] = fn;
      },
      setAttribute(attr, value) {
        this[attr] = value;
      },
    };
  }
  const view = node("div");
  const ui = {
    view: "reports",
    model,
    workspaceRows: () => rows,
    byId: (id) => (id === "reports-view" ? view : null),
    compact: String,
    number: String,
    reportKind: "year",
    reportAnchor: new Date(2023, 2, 4),
  };
  attach(ui, {}, { document: { createElementNS: (_, tag) => node(tag) } });
  await ui.renderReports();
  const history = () =>
    view.children.find((item) => item.className.includes("report-history"));
  function findTag(root, tag) {
    return root.children.flatMap((child) =>
      child.tag === tag ? [child] : findTag(child, tag),
    );
  }
  const buttons = findTag(history(), "button");
  assert.equal(buttons.length, 7);
  assert.equal(buttons[0]["aria-pressed"], "true");
  const body = findTag(history(), "tbody")[0];
  const totals = () =>
    body.children.map((row) => [
      row.children[0].textContent,
      row.children[2].textContent,
      row.children[3].textContent,
    ]);
  assert.deepEqual(totals(), [
    ["2021", "1", "(+1)"],
    ["2022", "1", "(+0)"],
    ["2023", "3", "(+2)"],
  ]);
  assert.equal(body.children.at(-1)["aria-current"], "true");
  const widths = () =>
    body.children.map((row) => row.children[1].firstChild.style.width);
  buttons[6].click();
  assert.deepEqual(widths(), ["50%", "0%", "100%"]);
  assert.equal(buttons[6]["aria-pressed"], "true");
  buttons[1].click();
  assert.deepEqual(widths(), ["100%", "0%", "0%"]);
  buttons[5].click();
  assert.deepEqual(widths(), ["100%", "100%", "100%"]);

  assert.equal(buttons[0]["aria-pressed"], "false");
  assert.equal(buttons[1]["aria-pressed"], "true");
  assert.deepEqual(totals().at(-1), ["2023", "1", "(+0)"]);
  assert.equal(body.children[0].children[1].firstChild.style.width, "100%");
  buttons[4].click();
  assert.equal(body.children.at(-1).children[1].firstChild.style.width, "0%");
  ui.reportAnchor = new Date(2021, 2, 4);
  await ui.renderReports();
  assert.equal(history(), undefined);
  ui.workspaceRows = () =>
    Array.from({ length: 100 }, (_, i) => ({
      ...rows[0],
      id: i + 1,
      articleId: i + 1,
      articleKey: "P" + i,
      activityType: "add_item",
      timestamp: new Date(i ? 2021 : 2000, 2, 1, 10),
    }));
  await ui.renderReports();
  assert.equal(findTag(history(), "tbody")[0].children.length, 22);
  assert.equal(
    findTag(history(), "li")[0].textContent,
    t("recap-milestone-added", { count: "100" }),
  );
});

test("annual exports include all five exact totals, increments, milestones and history coverage", () => {
  const report = buildPeriodicReport({
    kind: "year",
    allRows: rows,
    now: new Date(2023, 3, 4),
  });
  report.story.history = {
    years: [
      {
        year: 2022,
        activeDays: 99,
        articles: 8,
        annotations: 1200,
        notes: 1,
        addedArticles: 30,
      },
      {
        year: 2023,
        activeDays: 101,
        articles: 8,
        annotations: 1234,
        notes: 6,
        addedArticles: 32,
      },
    ],
    milestones: { activeDays: 100 },
    hasBackfill: true,
  };
  const options = { tr: t, locale: "en-US" };
  const html = formatReportHTML(report, options);
  const markdown = formatReportMarkdown(report, options);
  for (const text of [html, markdown]) {
    assert.ok(text.includes(t("report-section-history")));
    assert.ok(text.includes(t("recap-history")));
    assert.ok(text.includes(t("report-history-milestones")));
    assert.ok(text.includes(t("recap-milestone-days", { count: "100" })));
  }
  assert.ok(
    markdown.includes(
      "| 2023 | 101 (+2) | 8 (+0) | 1,234 (+34) | 6 (+5) | 32 (+2) |",
    ),
  );
  assert.ok(html.includes('scope="row">2023</th>'));
  assert.match(html, /1,234\s+<[^>]+>\(\+34\)/);
  for (const format of [formatReportHTML, formatReportMarkdown]) {
    assert.ok(
      !format({ ...report, kind: "month" }, options).includes(
        t("report-section-history"),
      ),
    );
  }
});
