const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
const fs = require("node:fs");
let l10n;
let reportModel;
let reportsUI;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  l10n = (await import("../src/dashboard/l10n.mjs")).default;
  reportModel = (await import("../src/dashboard/report-model.mjs")).default;
  reportsUI = (await import("../src/dashboard/reports.mjs")).default;
});

const day = (d) => model.dayKey(d);
const rhythmLabel = (id) =>
  l10n.t(
    {
      reading: "category-reading",
      annotations: "report-rhythm-annotations",
      notes: "report-rhythm-notes",
      attachments: "report-rhythm-attachments",
      library: "category-library",
    }[id],
  );

function row({
  id,
  timestamp,
  articleId = 1,
  articleKey = `ART${articleId}`,
  articleTitle = `Paper ${articleId}`,
  libraryId = 1,
  activityType = "highlight_annotation",
  annotationTitle = "",
  annotationText = "",
  annotationComment = "",
  annotationColor = "",
  annotationKey = "",
  noteText = "",
  noteKey = "",
  attribution,
  readingSeconds = 0,
  ...extra
}) {
  return {
    id,
    timestamp,
    articleId,
    articleKey,
    articleTitle,
    libraryId,
    activityType,
    annotationTitle,
    annotationText,
    annotationComment,
    annotationColor,
    annotationKey,
    noteText,
    noteKey,
    attribution,
    readingSeconds,
    ...extra,
  };
}

const libraries = [
  { id: 1, name: "My Library", type: "user", available: true },
  {
    id: 2,
    name: "Lab Group",
    type: "group",
    groupID: 999,
    available: true,
  },
];

test("periodRange and shiftPeriod support year intervals including leap-day clamping", () => {
  const now = new Date(2026, 11, 9, 12, 0, 0);
  const yearRange = model.periodRange(
    "year",
    now,
    "",
    "",
    new Date(2024, 5, 15),
  );
  assert.equal(day(yearRange.start), "2024-01-01");
  assert.equal(day(yearRange.end), "2024-12-31");

  const leapToNonLeap = model.shiftPeriod(
    "year",
    new Date(2024, 1, 29),
    1,
    new Date(2026, 11, 9),
  );
  assert.equal(day(leapToNonLeap), "2025-02-28");

  const clampedToToday = model.shiftPeriod(
    "year",
    new Date(2026, 5, 1),
    1,
    now,
  );
  assert.equal(day(clampedToToday), "2026-12-09");
});

test("reportRange and previousComparisonRange compute equal-elapsed comparisons for active periods and full comparisons for completed periods", () => {
  assert.deepEqual(reportModel.PERIOD_KINDS, ["month", "year"]);
  const now = new Date(2026, 11, 9, 15, 30, 0);
  const activeMonth = reportModel.reportRange("month", now, now, model);
  assert.equal(activeMonth.isCurrent, true);
  assert.equal(activeMonth.totalDays, 31);
  assert.equal(activeMonth.elapsedDays, 9);
  assert.equal(day(activeMonth.start), "2026-12-01");
  assert.equal(day(activeMonth.effectiveEnd), "2026-12-09");
  assert.equal(+activeMonth.effectiveEnd, +now);

  const prevActiveMonth = reportModel.previousComparisonRange(
    "month",
    activeMonth,
  );
  assert.equal(prevActiveMonth.equalElapsed, true);
  assert.equal(day(prevActiveMonth.start), "2026-11-01");
  assert.equal(day(prevActiveMonth.end), "2026-11-09");
  assert.equal(day(prevActiveMonth.fullEnd), "2026-11-30");

  // Completed month: November 2026 -> full 30 days vs October full 31 days
  const pastMonth = reportModel.reportRange(
    "month",
    new Date(2026, 10, 15),
    now,
    model,
  );
  assert.equal(pastMonth.isCurrent, false);
  assert.equal(pastMonth.totalDays, 30);
  const prevPastMonth = reportModel.previousComparisonRange("month", pastMonth);
  assert.equal(prevPastMonth.equalElapsed, false);
  assert.equal(day(prevPastMonth.start), "2026-10-01");
  assert.equal(day(prevPastMonth.end), "2026-10-31");

  // Even an explicitly requested future period must not include publications
  // or precomputed milestones with a future date.
  const future = reportModel.buildPeriodicReport({
    now,
    kind: "year",
    anchor: new Date(2027, 0, 1),
    publications: [{ timestamp: "2027-01-01", title: "Forthcoming" }],
    milestones: [{ id: "rhythm", levels: [{ reachedAt: "2027-01-01" }] }],
  });
  assert.equal(future.range.elapsedDays, 0);
  assert.deepEqual(future.periodPublications, []);
  assert.deepEqual(future.periodMilestones, []);
});

test("buildPeriodicReport aggregates monthly and annual metrics, deltas, carryover, excerpts, collections, milestones, and publications", () => {
  const now = new Date(2026, 11, 9, 18, 0, 0);
  const relations = [
    {
      articleId: 1,
      articleKey: "ART1",
      libraryId: 1,
      title: "Networked Learning",
      authors: [{ name: "Alice Chen", role: "author" }],
      journal: { id: 10, name: "Computers & Education" },
      collectionIDs: [100],
    },
    {
      articleId: 2,
      articleKey: "ART2",
      libraryId: 1,
      title: "Dialogic Inquiry",
      authors: [{ name: "Bob Li", role: "author" }],
      journal: { id: 11, name: "Learning Sciences" },
      collectionIDs: [100],
    },
    {
      articleId: 3,
      articleKey: "ART3",
      libraryId: 2,
      title: "Group Shared Paper",
      authors: [],
      journal: null,
      collectionIDs: [],
    },
  ];
  const collections = [{ id: 100, libraryId: 1, parentId: null, name: "CSCL" }];
  const publications = [
    {
      id: 501,
      key: "PUB1",
      title: "2026 Journal Article",
      itemType: "journalArticle",
      timestamp: "2026-08-12 00:00:00",
    },
    {
      id: 503,
      key: "PUB3",
      title: "Forthcoming",
      timestamp: "2026-12-31 00:00:00",
    },
    {
      id: 502,
      key: "PUB2",
      title: "2025 Conference Paper",
      itemType: "conferencePaper",
      timestamp: "2025-05-01 00:00:00",
    },
  ];

  // Build 10 distinct personal papers across Jan..Dec 2026 so Paper Trail Bronze (10) triggers in 2026,
  // plus repeated visits on ART1 across >=3 dates and Chartero reading time in Dec 2026.
  const rows = [
    // Prior month Nov 1..Nov 9 (equal-elapsed window for Dec 9)
    row({
      id: 1,
      timestamp: "2026-11-02 10:00:00",
      articleId: 1,
      activityType: "select_tab",
    }),
    // Dec 2026 (current month)
    row({
      id: 2,
      timestamp: "2026-12-01 09:00:00",
      articleId: 1,
      activityType: "highlight_annotation",
      annotationText: "First quote",
      annotationComment: "Core claim",
      annotationColor: "#ffd400",
      annotationKey: "ANN1",
    }),
    row({
      id: 3,
      timestamp: "2026-12-01 09:05:00",
      articleId: 1,
      activityType: "highlight_annotation",
      annotationText: "First quote",
      annotationComment: "Core claim",
      annotationColor: "#ffd400",
      annotationKey: "ANN1",
    }),
    row({
      id: 4,
      timestamp: "2026-12-07 11:00:00",
      articleId: 1,
      activityType: "add_note",
      noteText: "<p>Monthly synthesis</p>",
      noteKey: "NOTE1",
    }),
    row({
      id: 5,
      timestamp: "2026-12-08 14:00:00",
      articleId: 2,
      activityType: "add_item",
    }),
    row({
      id: 6,
      timestamp: "2026-12-08 14:30:00",
      articleId: 2,
      activityType: "underline_annotation",
      annotationText: "Second paper highlight",
      annotationKey: "ANN2",
    }),
    row({
      id: 7,
      timestamp: "2026-12-08 15:00:00",
      articleId: 2,
      activityType: "import_reading",
      attribution: "personal",
      readingSeconds: 5400,
    }),
    // Shared group activity must stay out of personal scope and personal milestones
    row({
      id: 8,
      timestamp: "2026-12-08 16:00:00",
      articleId: 3,
      libraryId: 2,
      activityType: "highlight_annotation",
      attribution: "shared-unattributed",
    }),
  ];

  // Add earlier 2026 papers (id 10..17, articleId 10..17) so 10 distinct personal papers unlock Paper Trail in 2026
  for (let i = 0; i < 8; i++) {
    rows.push(
      row({
        id: 10 + i,
        timestamp: `2026-0${i + 1}-15 10:00:00`,
        articleId: 10 + i,
        activityType: "open_file",
      }),
    );
  }

  // Monthly report (personal)
  const monthly = reportModel.buildPeriodicReport({
    model,
    kind: "month",
    anchor: now,
    scope: "personal",
    allRows: rows,
    relations,
    collections,
    libraries,
    publications,
    now,
  });

  assert.equal(monthly.kind, "month");
  assert.equal(monthly.previousRange.equalElapsed, true);
  assert.equal(monthly.coverage.partialCoverage, false);
  assert.equal(monthly.metrics.activeDays, 3); // Dec 1, 7, 8
  assert.equal(monthly.metrics.positiveArticles, 2); // ART1 & ART2
  assert.equal(monthly.metrics.addedArticles, 1); // ART2
  assert.equal(monthly.metrics.revisitedArticles, 1); // ART1 on Dec 1 & Dec 7 (>=2 days)
  assert.equal(monthly.metrics.charteroSeconds, 5400);
  assert.equal(monthly.deltas.activeDays.delta, 2); // 3 vs 1 (Nov 2)
  assert.equal(monthly.carryover.continuedArticles, 1); // ART1 continued from Nov
  assert.equal(monthly.carryover.newArticles, 1); // ART2 new in Dec
  assert.equal(monthly.focusedArticles[0].articleKey, "ART1");
  assert.equal(
    monthly.focusedArticles[0].zoteroUri,
    "zotero://select/library/items/ART1",
  );
  // Deduplicated excerpt check: Core claim + Monthly synthesis = 2 excerpts
  assert.equal(monthly.focusedArticles[0].excerpts.length, 2);
  assert.equal(monthly.focus.collections[0].name, "CSCL");
  assert.equal(monthly.focus.collections[0].delta, 4); // 5 engaged records in Dec - 1 in Nov
  assert.equal(monthly.rhythm.weekdayBuckets.length, 7);

  // Annual report 2026
  const annual = reportModel.buildPeriodicReport({
    model,
    kind: "year",
    anchor: now,
    scope: "personal",
    allRows: rows,
    relations,
    collections,
    libraries,
    publications,
    now,
  });
  assert.equal(annual.coverage.partialCoverage, true); // first activity is 2026-01-15 > 2026-01-01
  assert.equal(annual.rhythm.buckets.length, 12);
  assert.equal(annual.rhythm.heatmap.year, 2026);
  assert.ok(
    annual.rhythm.heatmap.cells.some(
      (c) => c.date === "2026-12-08" && c.count > 0,
    ),
  );
  assert.equal(annual.mostRevisitedArticle.articleKey, "ART1");
  assert.equal(annual.mostRevisitedArticle.activeDays, 3);
  assert.ok(
    annual.periodMilestones.some(
      (m) => m.id === "papers" && m.tierName === "Bronze",
    ),
  );
  assert.equal(annual.periodPublications.length, 1);
  assert.equal(annual.periodPublications[0].key, "PUB1");

  // Collaborative scope builds group Zotero URI and suppresses personal milestones
  const groupMonthly = reportModel.buildPeriodicReport({
    model,
    kind: "month",
    anchor: now,
    scope: "collaborative",
    groupId: 2,
    allRows: rows,
    relations,
    collections,
    libraries,
    publications,
    now,
  });
  assert.equal(groupMonthly.focusedArticles.length, 1);
  assert.equal(
    groupMonthly.focusedArticles[0].zoteroUri,
    "zotero://select/groups/999/items/ART3",
  );
  assert.equal(groupMonthly.periodMilestones.length, 0);
});

test("formatReportMarkdown renders structured report and respects excerpt/link toggles", () => {
  const tr = (id, args) => l10n.t(id, args);
  const now = new Date(2026, 11, 9, 12, 0, 0);
  const report = reportModel.buildPeriodicReport({
    model,
    kind: "month",
    anchor: now,
    scope: "personal",
    allRows: [
      row({
        id: 1,
        timestamp: "2026-12-08 10:00:00",
        articleId: 1,
        articleTitle: "",
        activityType: "highlight_annotation",
        annotationText: "Important finding",
        annotationComment: "Check method",
      }),
    ],
    relations: [
      {
        articleId: 1,
        articleKey: "ART1",
        libraryId: 1,
        title: "Paper [One]",
        authors: [],
        collectionIDs: [],
      },
    ],
    libraries,
    now,
  });

  const mdFull = reportModel.formatReportMarkdown(report, {
    locale: "en-US",
    tr,
    periodLabel: "December 2026 · to date",
    scopeLabel: "Personal Study",
    includeExcerpts: true,
    includeZoteroLinks: true,
  });
  assert.ok(mdFull.includes("# Monthly report — December 2026 · to date"));
  assert.ok(
    mdFull.includes("[Paper \\[One\\]](zotero://select/library/items/ART1)"),
  );
  assert.ok(mdFull.includes('> Check method — "Important finding"'));

  const mdMinimal = reportModel.formatReportMarkdown(report, {
    locale: "en-US",
    tr,
    includeExcerpts: false,
    includeZoteroLinks: false,
  });
  assert.equal(mdMinimal.includes("zotero://"), false);
  assert.equal(mdMinimal.includes("> Check method"), false);
});

test("Reports open from the milestone cover and the report controller formats period labels", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const milestonesPos = xhtml.indexOf('data-view="milestones"');
  const coverPos = xhtml.indexOf('id="recap-cover"');
  const gridPos = xhtml.indexOf('id="milestone-grid"');
  assert.ok(milestonesPos > 0);
  assert.equal(xhtml.includes('data-view="reports"'), false);
  assert.ok(coverPos > 0 && coverPos < gridPos);
  assert.ok(xhtml.includes('id="reports-toolbar"'));
  assert.ok(xhtml.includes('id="view-reports"'));
  assert.ok(xhtml.includes("dashboard.bundle.js"));

  const range = reportModel.reportRange(
    "year",
    new Date(2025, 5, 1),
    new Date(2026, 11, 9),
    model,
  );
  assert.equal(
    reportsUI.formatPeriodLabel({ kind: "year", range }, "en-US"),
    "2025",
  );
});

test("formatReportHTML generates self-contained offline HTML with escaping, annual heatmap, print bar, and dark theme", () => {
  const tr = (id, args) => l10n.t(id, args);
  const now = new Date(2026, 11, 9, 12, 0, 0);
  const report = reportModel.buildPeriodicReport({
    model,
    kind: "year",
    anchor: now,
    scope: "personal",
    allRows: [
      row({
        id: 1,
        timestamp: "2026-12-08 10:00:00",
        articleId: 1,
        articleTitle: "",
        activityType: "highlight_annotation",
        annotationText: "Quote & 2 < 3",
        annotationTitle: "Limits <evidence>",
        annotationComment: "Note & Check",
        annotationColor: "#ffd400",
      }),
    ],
    relations: [
      {
        articleId: 1,
        articleKey: "ART1",
        libraryId: 1,
        title: "Paper <One> & [Two] <script>alert(1)</script>",
        authors: [],
        collectionIDs: [],
      },
    ],
    libraries,
    now,
  });

  const html = reportModel.formatReportHTML(report, {
    model,
    locale: "en-US",
    tr,
    periodLabel: "2026 · to date",
    scopeLabel: "Personal Study",
    includeExcerpts: true,
    includeZoteroLinks: true,
    theme: "dark",
  });
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.match(html, /@media screen\s*\{\s*:root\s*\{scrollbar-gutter:stable/);
  assert.ok(html.includes('data-theme="dark"'));
  assert.ok(html.includes("window.print()"));
  assert.ok(html.includes('href="zotero://select/library/items/ART1"'));
  assert.ok(html.includes("Paper &lt;One&gt; &amp; [Two]"));
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("Quote &amp; 2 &lt; 3"));
  assert.ok(html.includes("AI · Limits &lt;evidence&gt;"));
  assert.ok(html.includes("hm-grid"));
  const key = html.split('<div class="hm-legend">')[1].split("</div>")[0];
  for (const label of ["0", "1", "2–4", "5–19", "20+"]) {
    assert.ok(key.includes(`</i>${label}</span>`));
  }
  assert.equal(html.match(/<i class="hm-cell level-[0-4]"/g).length, 5);

  const htmlNoExcerpts = reportModel.formatReportHTML(report, {
    model,
    locale: "en-US",
    tr,
    includeExcerpts: false,
    includeZoteroLinks: false,
  });
  assert.equal(htmlNoExcerpts.includes("zotero://"), false);
  assert.equal(htmlNoExcerpts.includes("Note &amp; Check"), false);
  assert.equal(htmlNoExcerpts.includes("Limits"), false);
});

test("annual exports share the reading hour and dated article spans, respecting link and escaping settings", () => {
  const report = reportModel.buildPeriodicReport({
    kind: "year",
    now: new Date(2024, 2, 1),
    allRows: ["2023-12-31", "2024-01-01", "2024-01-02", "2024-01-03"].map(
      (date, i) =>
        row({
          timestamp: date + " 23:45:00",
          activityType: "open_file",
          articleId: Math.max(1, i),
          articleTitle: "<b>[Paper]</b>",
        }),
    ),
  });
  const tr = l10n.t;
  for (const format of [
    reportModel.formatReportMarkdown,
    reportModel.formatReportHTML,
  ]) {
    const text = format(report, { tr });
    for (const value of [
      "23:00–00:00",
      tr("recap-cross-year-span-one", { count: 1 }),
      tr("recap-cross-year-copy-one", { count: 1 }),
      tr("recap-companion-span-one", { count: 1 }),
      "2023-12-31 → 2024-01-01",
      "zotero://select/library/items/ART1",
    ])
      assert.ok(text.includes(value), value);
    assert.doesNotMatch(text, /<b>\[Paper\]<\/b>/);
    const plain = format(report, { tr, includeZoteroLinks: false });
    assert.ok(plain.includes("Paper"));
    assert.doesNotMatch(plain, /zotero:\/\//);
    const sparse = format({ ...report, story: {} }, { tr });
    assert.ok(!sparse.includes(tr("recap-hours-label")));
    assert.ok(!sparse.includes(tr("recap-cross-year-label")));
    assert.ok(!sparse.includes(tr("recap-companion-label")));
  }
});

test("openReportHTML writes a temp HTML file and launches it in the default browser", async () => {
  const tr = (id, args) => l10n.t(id, args);
  const now = new Date(2026, 11, 9, 12, 0, 0);
  const report = reportModel.buildPeriodicReport({
    model,
    kind: "month",
    anchor: now,
    scope: "personal",
    allRows: [
      row({
        id: 1,
        timestamp: "2026-12-08 10:00:00",
        articleId: 1,
      }),
    ],
    libraries,
    now,
  });
  const html = reportModel.formatReportHTML(report, { model, tr });

  const written = [];
  const launched = [];
  const fakeZotero = {
    getTempDirectory() {
      return {
        clone() {
          let filePath = "/tmp";
          return {
            append(name) {
              filePath = `/tmp/${name}`;
            },
            get path() {
              return filePath;
            },
          };
        },
      };
    },
    File: {
      async putContentsAsync(targetPath, contents) {
        written.push({ targetPath, contents });
      },
    },
    launchFile(targetPath) {
      launched.push(targetPath);
    },
  };

  const outPath = await reportsUI.openReportHTML(report, html, fakeZotero);
  assert.equal(outPath, "/tmp/zotracer-month-report-2026-12-01.html");
  assert.equal(written.length, 1);
  assert.equal(written[0].targetPath, outPath);
  assert.equal(written[0].contents, html);
  assert.deepEqual(launched, [outPath]);
});

test("listReportPeriods groups scoped activity into local report periods", () => {
  const now = new Date(2026, 11, 9, 12);
  const periods = reportModel.listReportPeriods({
    model,
    kind: "month",
    scope: "personal",
    allRows: [
      row({ id: 1, timestamp: "2026-12-08 10:00:00", articleId: 1 }),
      row({ id: 2, timestamp: "2026-12-07 09:00:00", articleId: 2 }),
      row({ id: 3, timestamp: "2026-11-02 11:00:00", articleId: 1 }),
      row({
        id: 4,
        timestamp: "2026-11-02 12:00:00",
        articleId: 3,
        libraryId: 2,
        attribution: "shared-unattributed",
      }),
    ],
    libraries,
    now,
  });
  assert.deepEqual(
    periods.map((period) => period.startKey),
    ["2026-12-01", "2026-11-01"],
  );
  assert.equal(periods[0].total, 2);
  assert.equal(periods[0].activeDays, 2);
  assert.equal(periods[0].articles, 2);
  assert.equal(periods[0].current, true);
  assert.equal(periods[1].total, 1);
  assert.equal(periods[1].current, false);
});

test("Reports toolbar orders scope All/Personal/Group, places group select to the left of scope, and keeps sharing and HTML options together", async () => {
  const makeNode = (tag) => {
    const attrs = {};
    const classes = new Set();
    const node = {
      tag,
      id: "",
      className: "",
      textContent: "",
      value: "",
      type: "",
      disabled: false,
      hidden: false,
      checked: false,
      style: {},
      dataset: {},
      listeners: {},
      children: [],
      get firstChild() {
        return this.children[0] || null;
      },
      focus() {
        this.listeners.focus?.();
      },
      classList: {
        toggle(name, force) {
          if (force) classes.add(name);
          else classes.delete(name);
        },
        add(name) {
          classes.add(name);
        },
      },
      setAttribute(k, v) {
        attrs[k] = v;
      },
      getAttribute(k) {
        return attrs[k];
      },
      addEventListener(ev, fn) {
        this.listeners[ev] = fn;
      },
      append(...items) {
        this.children.push(...items);
      },
      replaceChildren(...items) {
        this.children = [...items];
      },
    };
    return node;
  };
  const toolbar = makeNode("div");
  const recapActions = makeNode("div");
  const view = makeNode("div");
  const fakeDoc = {
    documentElement: { dataset: { theme: "light" } },
    createElementNS: (_ns, tag) => makeNode(tag),
  };
  const ui = {
    view: "reports",
    model,
    libraries,
    relations: [],
    collections: [],
    publications: [],
    workspaceRows: () => [
      row({
        id: 1,
        timestamp: "2020-12-08 10:00:00",
        articleId: 1,
        libraryId: 2,
      }),
    ],
    byId: (id) =>
      ({
        "reports-toolbar": toolbar,
        "reports-view": view,
        "recap-actions": recapActions,
      })[id],
    icon: (name) => makeNode("svg:" + name),
    number: (n) => String(n),
    compact: (n) => String(n),
    openArticle() {},
    notice() {},
  };

  let sharedReportCall = null;
  ui.openReportShareDialog = (report, opts) => {
    sharedReportCall = { report, opts };
  };
  reportsUI.attach(ui, {}, { document: fakeDoc });
  ui.reportAnchor = new Date(2020, 11, 9);
  ui.reportScope = "collaborative";
  await ui.renderReports();

  assert.equal(toolbar.children.length, 4);
  assert.deepEqual(
    toolbar.children[1].children.map((button) => button.dataset.reportKind),
    ["month", "year"],
  );
  assert.ok(view.children.some((node) => node.className.includes("rc-month")));
  assert.deepEqual(
    recapActions.children.map((b) => b.className),
    ["rc-back", "rc-music"],
  );
  assert.equal(recapActions.children[1].getAttribute("aria-pressed"), "false");
  const modeControl = toolbar.children[0];
  assert.equal(modeControl.className, "period-control report-mode-control");
  assert.deepEqual(
    modeControl.children.map((button) => button.dataset.reportMode),
    ["current", "archive"],
  );
  const actions = toolbar.children[3];
  assert.equal(actions.className, "toolbar-actions reports-toolbar-right");
  // Group, scope, data explanation and the combined export control.
  assert.equal(actions.children.length, 4);
  assert.equal(actions.children[0].id, "report-group-select");
  const scopeControl = actions.children[1];
  assert.equal(
    scopeControl.className,
    "scope-control toolbar-switch report-scope-control",
  );
  assert.deepEqual(
    scopeControl.children.map((b) => b.dataset.reportScope),
    ["all", "personal", "collaborative"],
  );
  const [info, explanation] = actions.children[2].children;
  assert.equal(explanation.hidden, true);
  info.listeners.click();
  assert.equal(explanation.hidden, false);
  const [trigger, panel] = actions.children[3].children;
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  trigger.listeners.click();
  assert.equal(explanation.hidden, true);
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  assert.equal(panel.hidden, false);
  const item = (id) => panel.children.find((child) => child.id === id);
  const shareBtn = item("report-share-card");
  assert.ok(shareBtn.getAttribute("aria-label"));
  assert.ok(item("report-save-video"));
  assert.ok(item("report-open-html").getAttribute("aria-label"));
  const excerpts = panel.children.find(
    (child) => child.tag === "label",
  ).firstChild;
  assert.equal(excerpts.checked, true);
  excerpts.checked = false;
  excerpts.listeners.change();
  assert.equal(ui.reportExportExcerpts, false);
  assert.equal(ui.reportIncludeExcerpts, true);
  shareBtn.listeners.click();
  assert.equal(panel.hidden, true);
  assert.equal(sharedReportCall?.report?.kind, "month");
  assert.ok(sharedReportCall?.opts?.periodLabel);
  assert.ok(sharedReportCall?.opts?.scopeLabel);

  ui.reportArchive = true;
  await ui.renderReports();
  assert.equal(recapActions.children.length, 1);
  const archive = view.children[0];
  assert.equal(archive.className, "card report-archive");
  const archiveList = archive.children[1];
  const archiveRow = archiveList.children.find(
    (node) => node.className === "report-archive-row",
  );
  assert.ok(archiveRow);
  assert.equal(archiveRow.id, "report-archive-2020-12-01");
  archiveRow.listeners.click();
  assert.equal(ui.reportArchive, false);
  assert.equal(ui.reportAnchor.getDate(), 1);
  assert.equal(ui.reportAnchor.getMonth(), 11);

  let opened;
  ui.openArticle = (article) => (opened = article);
  ui.reportKind = "year";
  ui.workspaceRows = () => [
    ...["2019-10-10", "2020-01-08", "2020-04-10", "2020-12-08"].map((day) =>
      row({ timestamp: day + " 08:15:00", libraryId: 2 }),
    ),
    row({
      timestamp: "2020-05-06 10:30:00",
      libraryId: 2,
      activityType: "add_item",
      itemType: "attachment",
    }),
  ];
  await ui.renderReports();
  const parts = view.children.flatMap((item) => item.children);
  const plots = parts.find((item) => item.className === "report-rhythm-plots");
  const byClass = (name) =>
    [...parts, ...plots.children].find((item) => item.className === name);
  const legend = byClass("report-bar-legend");
  assert.deepEqual(
    legend.children
      .slice(0, -1)
      .map(({ children: [dot, label, count] }) => [
        dot.style.backgroundColor,
        label.textContent,
        count.textContent,
      ]),
    model
      .categoriesFor({})
      .map(({ color, id }, i) => [
        color,
        rhythmLabel(id),
        ["0", "3", "0", "1", "0"][i],
      ]),
  );
  const may = byClass("report-bars").children[4].firstChild;
  assert.equal(
    may.firstChild.firstChild.style.backgroundColor,
    legend.children[3].firstChild.style.backgroundColor,
  );
  assert.ok(
    may.getAttribute("aria-label").includes(rhythmLabel("attachments")),
  );
  const [months, grid, scale] = byClass("report-year-heatmap").children;
  assert.deepEqual(
    scale.children
      .filter((item) => item.tag === "i")
      .map((item) => item.dataset.level),
    ["0", "1", "2", "3", "4"],
  );
  const day = grid.children.find((item) => item.title?.includes("2020-05-06"));
  assert.equal(day.dataset.level, "1");
  assert.ok(day.title.includes(rhythmLabel("attachments")));
  const categories = model.categoriesFor({}).map(({ id }) => id);
  ui.openReportActivities = (report, range) => {
    assert.equal(report.kind, "year");
    opened = range;
  };
  for (const button of [may, months.children[4]]) {
    assert.equal(button.tag, "button");
    button.listeners.click();
    assert.deepEqual(opened, {
      start: "2020-05-01",
      end: "2020-05-31",
      categories,
    });
  }
  assert.equal(grid.children.filter((item) => item.tabIndex === 0).length, 1);
  day.focus();
  day.listeners.keydown({ key: "ArrowRight", preventDefault() {} });
  const next = grid.children.find((item) => item.tabIndex === 0);
  assert.ok(next.title.includes("2020-05-13"));
  assert.equal(next.listeners.click, undefined);
  next.listeners.keydown({ key: "ArrowLeft", preventDefault() {} });
  assert.equal(day.tabIndex, 0);
  day.listeners.click();
  assert.deepEqual(opened, {
    start: "2020-05-06",
    end: "2020-05-06",
    categories,
  });
  const annotations = legend.children[1];
  annotations.listeners.click();
  assert.equal(annotations.getAttribute("aria-pressed"), "false");
  const filtered = byClass("report-bars").children;
  assert.equal(filtered[0].firstChild.listeners.click, undefined);
  filtered[4].firstChild.listeners.click();
  assert.deepEqual(opened, {
    start: "2020-05-01",
    end: "2020-05-31",
    categories: categories.filter((id) => id !== "annotations"),
  });
  const strip = byClass("report-insights");
  assert.equal(strip.children.length, 3);
  const [hours, crossYear, companion] = strip.children;
  assert.ok(hours.children.some((item) => item.textContent === "08:00–09:00"));
  for (const insight of [crossYear, companion]) {
    opened = null;
    insight.children.find((item) => item.tag === "button").listeners.click();
    assert.deepEqual(opened, {
      articleId: 1,
      articleKey: "ART1",
      libraryId: 2,
    });
  }

  // A drill-down keeps the chart, a new visit starts with every category.
  const state = ui.reportRhythmState;
  ui.resetRecap({ keepPosition: true });
  assert.equal(ui.reportRhythmState, state);
  ui.resetRecap();
  assert.equal(ui.reportRhythmState, null);

  // Starting a year in January should still select its last recorded month.
  ui.reportAnchor = new Date(2020, 0, 1);
  await ui.renderReports();
  toolbar.children[1].children[0].listeners.click();
  assert.equal(ui.reportKind, "month");
  assert.equal(ui.reportAnchor.getFullYear(), 2020);
  assert.equal(ui.reportAnchor.getMonth(), 11);

  ui.reportKind = "year";
  const today = new Date();
  ui.reportAnchor = new Date(today.getFullYear(), 0, 1);
  await ui.renderReports();
  toolbar.children[1].children[0].listeners.click();
  assert.equal(ui.reportAnchor.getFullYear(), today.getFullYear());
  assert.equal(ui.reportAnchor.getMonth(), today.getMonth());
});

test("report archive counts distinct article keys without local IDs", () => {
  const periods = reportModel.listReportPeriods({
    model,
    kind: "year",
    allRows: ["A", "A", "B"].map((articleKey) =>
      row({ timestamp: "2025-12-08 10:00:00", articleId: null, articleKey }),
    ),
    now: new Date(2026, 11, 9),
  });
  assert.equal(periods[0].articles, 2);
});

test("covers, archives, details and movies stop at the current instant and keep future chart slots", async () => {
  const { publicRecap } = await import("../src/dashboard/recap-movie.mjs");
  const visits = Array.from({ length: 6 }, (_, i) =>
    row({ timestamp: new Date(2026, 2, i + 1, 12), activityType: "open_file" }),
  );
  const later = row({
    timestamp: "2026-03-07 18:00:00",
    activityType: "open_file",
  });
  const options = {
    allRows: [...visits, later],
    now: new Date(2026, 2, 7, 12),
    libraries,
  };
  for (const kind of ["month", "year"]) {
    const opts = { ...options, kind };
    const cover = reportModel.reportCovers(opts)[kind + "s"][0];
    const archive = reportModel.listReportPeriods(opts);
    const report = reportModel.buildPeriodicReport(opts);
    assert.equal(cover.total, 6);
    assert.equal(cover.activeDays, 6);
    assert.equal(cover.identity, null);
    assert.deepEqual(archive, [cover]);
    assert.equal(report.metrics.total, 6);
    assert.equal(report.coverage.lastDate, "2026-03-06");
    assert.equal(report.story.identity, null);
    assert.equal(report.periodMilestones.length, 0);
    assert.equal(publicRecap(report).days, 6);
    assert.equal(report.rhythm.buckets.at(-1).future, true);
    assert.deepEqual(
      reportModel.listReportPeriods({ ...opts, allRows: [later] }),
      [],
    );
  }
  const atEvent = {
    ...options,
    now: model.dateOf(later.timestamp),
    kind: "year",
  };
  const annual = reportModel.buildPeriodicReport(atEvent);
  assert.deepEqual(annual.story.identity, { id: "deep", count: 7 });
  assert.deepEqual(
    reportModel.reportCovers(atEvent).years[0].identity,
    annual.story.identity,
  );
  assert.equal(publicRecap(annual).emblem, "deep");
  assert.ok(annual.periodMilestones.some((m) => m.id === "rhythm"));
});

test("report exports identify the workspace scope of cumulative milestone levels", () => {
  const report = reportModel.buildPeriodicReport({
    kind: "month",
    now: new Date(2025, 4, 20),
    libraries,
    allRows: Array.from({ length: 7 }, (_, i) =>
      row({
        timestamp: new Date(2025, 4, i + 1),
        libraryId: i ? 2 : 1,
        activityType: "open_file",
      }),
    ),
  });
  assert.equal(report.metrics.activeDays, 1);
  assert.equal(
    report.periodMilestones.find((m) => m.id === "rhythm").threshold,
    7,
  );
  for (const format of [
    reportModel.formatReportHTML,
    reportModel.formatReportMarkdown,
  ])
    assert.ok(format(report).includes("report-milestone-scope"));
});

test("the annual Ink medal starts at 20 distinct creations, excluding edits and duplicate events", async () => {
  const { publicRecap } = await import("../src/dashboard/recap-movie.mjs");
  const created = Array.from({ length: 19 }, (_, i) =>
    row({
      timestamp: new Date(2025, 0, 1 + (i % 3)),
      annotationKey: "MARK" + i,
      event: "add",
    }),
  );
  const allRows = [
    ...created,
    { ...created[0] },
    {
      ...created[1],
      activityType: "modify_annotation",
      event: "modify",
      annotationKey: "EARLIER",
    },
    {
      ...created[2],
      annotationKey: "FINAL",
      timestamp: new Date(2025, 0, 3, 17),
    },
  ];
  for (const hour of [12, 17]) {
    const opts = { kind: "year", allRows, now: new Date(2025, 0, 3, hour) };
    const report = reportModel.buildPeriodicReport(opts);
    const movie = publicRecap(report);
    const cover = reportModel.reportCovers(opts).years[0];
    const count = hour === 12 ? 19 : 20;
    assert.equal(report.metrics.total, count + 2);
    assert.equal(report.metrics.annotations, count);
    assert.equal(cover.annotations, count);
    assert.equal(movie.annotations, count);
    assert.deepEqual(
      cover.identity,
      count === 20 ? { id: "ink", count } : null,
    );
    assert.deepEqual(report.story.identity, cover.identity);
    assert.equal(movie.emblem || null, cover.identity?.id || null);
  }
});

test("report rhythm counts visible activity, while research days and distinct creations stay separate", () => {
  const now = new Date(2026, 2, 31, 12);
  const record = (date, activityType, extra = {}) =>
    row({ timestamp: "2026-03-" + date, activityType, ...extra });
  const mark = (minute, annotationKey, extra = {}) =>
    record("06 10:0" + minute + ":00", "highlight_annotation", {
      event: "add",
      annotationKey,
      annotationColor: "#ffd400",
      ...extra,
    });
  const rows = [
    record("01", "add_item", { articleId: 2, origin: "zotero-date-added" }),
    record("02", "add_item", { articleId: 3, itemType: "attachment" }),
    record("03", "trash_note", { noteKey: "T" }),
    record("04", "delete_annotation", { annotationKey: "D" }),
    record("05", "open_file"),
    mark(0, "A", {
      annotationColor: "#FFd400",
      annotationText: "Quote",
      attachmentKey: "PDF",
    }),
    mark(1, "A"),
    mark(2, "B"),
    mark(3, "C", { annotationColor: "url(https://example.invalid)" }),
    record("06 10:04:00", "add_note", { noteId: 50 }),
    record("06 10:05:00", "add_note", { noteId: 50 }),
    record("06 10:06:00", "modify_note", { noteId: 52 }),
    record("07", "modify_annotation", {
      annotationKey: "A",
      annotationComment: "A later reflection",
      annotationColor: "#f01234",
      attachmentKey: "PDF",
    }),
    record("08", "highlight_annotation", {
      libraryId: 2,
      annotationKey: "A",
      attribution: "shared-unattributed",
    }),
    record("09", "close_file", { type: "file", event: "close" }),
    row({ timestamp: "2026-02-28", activityType: "select_tab" }),
  ];
  const options = { allRows: rows, libraries, now };
  const month = reportModel.buildPeriodicReport({ ...options, kind: "month" });
  assert.equal(month.metrics.addedArticles, 1);
  assert.equal(month.metrics.annotations, 3);
  assert.equal(month.metrics.notes, 1);
  assert.equal(month.metrics.articles, 1);
  assert.equal(month.metrics.positiveArticles, 1);
  assert.equal(month.metrics.activeDays, 3);
  assert.equal(month.metrics.engagedTotal, 9);
  assert.equal(month.metrics.charteroSeconds, 0);
  assert.equal(month.previousMetrics.activeDays, 1);
  assert.equal(month.carryover.continuedArticles, 1);
  assert.equal(month.story.hasBackfill, true);
  const html = reportModel.formatReportHTML(month, { tr: l10n.t });
  assert.ok(html.includes(l10n.t("recap-history")));
  assert.equal(html.includes("example.invalid"), false);
  assert.deepEqual(month.story.dayKeys, [
    "2026-03-05",
    "2026-03-06",
    "2026-03-07",
  ]);
  assert.deepEqual(month.story.colors, [{ color: "#ffd400", count: 2 }]);
  assert.equal(month.story.monthlyAnnotations[2], 3);
  assert.equal(month.story.annotatedArticles, 1);
  assert.equal(month.story.noteDays, 1);
  assert.equal(month.story.identity, null);
  assert.equal(month.rhythm.peakDay.date, "2026-03-06");
  assert.equal(month.rhythm.buckets.filter((b) => b.total).length, 7);
  const review = month.story.revisit;
  assert.equal(review.spanDays, 2);
  assert.deepEqual(
    review.moments.map((m) => m.date),
    month.story.dayKeys,
  );
  assert.deepEqual(
    review.moments.map((m) => m.kind),
    ["reading", "annotation", "annotation"],
  );
  assert.equal(review.moments[1].text, "Quote");
  assert.equal(review.moments[2].comment, "A later reflection");
  assert.equal(review.moments[2].attachmentKey, "PDF");
  assert.equal(review.moments[2].annotationKey, "A");
  assert.equal(review.annotations, 3);
  assert.equal(review.notes, 1);
  assert.equal(
    reportModel.buildPeriodicReport({ ...options, scope: "all" }).metrics
      .annotations,
    4,
  );
  const annual = reportModel.buildPeriodicReport({ ...options, kind: "year" });
  assert.equal(
    annual.rhythm.heatmap.cells.find((c) => c.date === "2026-03-01").count,
    1,
  );
  assert.equal(annual.rhythm.peakMonth.date, "2026-03-01");
  assert.equal(annual.rhythm.longestWeekStreak, 2); // The close on March 9 starts no new session.
  assert.equal(annual.story.activeMonths, 2);
  assert.equal(annual.story.firstDate, "2026-02-28");
  assert.equal(annual.story.lastDate, "2026-03-07");
});

test("annual and monthly rhythm match overview activity, including weeks with only library work", () => {
  const research = ["open_file", "highlight_annotation", "add_note"].map(
    (activityType, i) =>
      row({ activityType, timestamp: `2026-02-${24 + i} 20:00:00` }),
  );
  const work = (day, activityType, itemType = "journalArticle") =>
    row({
      articleId: 2,
      timestamp: `2026-03-${day} 09:00:00`,
      activityType,
      itemType,
    });
  const march = [
    work("02", "add_item"),
    work("02", "add_item", "attachment"),
    work("02", "modify_tags"),
    work("09", "add_item", "attachment"),
    work("16", "modify_collections"),
  ];
  const visible = [...research, ...march];
  const options = {
    libraries,
    now: new Date(2026, 2, 24),
    allRows: [
      ...visible,
      { ...work("23", "add_item"), libraryId: 2 },
      work("24", "add_item", "attachment"), // Later today, beyond the overview cutoff.
      work("30", "add_item"),
    ],
  };
  const annual = reportModel.buildPeriodicReport({ ...options, kind: "year" });
  const month = reportModel.buildPeriodicReport({ ...options, kind: "month" });
  for (const [report, rows] of [
    [annual, visible],
    [month, march],
  ]) {
    const overview = model.summarize(rows);
    assert.equal(report.metrics.total, overview.total);
    assert.equal(report.metrics.recordedDays, overview.activeDays);
    const sum = (field) =>
      report.rhythm.buckets.reduce((n, b) => n + b[field], 0);
    assert.equal(sum("total"), overview.total);
    const html = reportModel.formatReportHTML(report, { tr: l10n.t });
    const legend = html.split('<div class="bar-legend">')[1].split("</div>")[0];
    for (const { id, count, color } of overview.categories) {
      assert.equal(sum(id), count, id);
      assert.ok(
        legend.includes(
          `background:${color}"></i>${rhythmLabel(id)} <strong>${count}</strong>`,
        ),
      );
      assert.equal(
        html.includes(`class="bar-seg cat-${id}" style="background:${color};`),
        count > 0,
      );
    }
    assert.equal(html.includes('class="hm-legend"'), report.kind === "year");
  }
  assert.deepEqual(
    annual.rhythm.heatmap.cells
      .filter((c) => c.count)
      .map((c) => [c.date, c.count]),
    model
      .daily(visible)
      .reverse()
      .map((d) => [d.date, d.total]),
  );
  assert.equal(annual.rhythm.peakMonth.date, "2026-03-01");
  assert.equal(annual.rhythm.peakMonth.total, 5);
  assert.equal(annual.rhythm.longestWeekStreak, 4);
  assert.equal(month.rhythm.peakDay.date, "2026-03-02");
  assert.equal(month.rhythm.peakDay.total, 3);
  assert.equal(month.rhythm.peakWeekday.weekday, 0);
  assert.equal(month.rhythm.peakWeekday.total, 5);
  assert.equal(month.rhythm.peakWeekday.attachments, 2);
  assert.equal(month.rhythm.peakWeekday.library, 3);
  assert.equal(month.metrics.activeDays, 0);
  assert.equal(annual.metrics.activeDays, 3);
  assert.equal(annual.metrics.positiveArticles, 1);
  assert.equal(annual.story.timePreference.hour, 20);
  assert.equal(annual.story.timePreference.daysByHour[9], 0);
});

test("revisit thresholds and diary moments use distinct local dates and retain note targets", () => {
  const now = new Date(2026, 11, 31, 12);
  const options = {
    now,
    libraries,
    allRows: [
      row({
        id: 1,
        timestamp: "2026-12-30 23:59:00",
        activityType: "open_file",
      }),
      row({
        id: 2,
        timestamp: "2026-12-31 00:03:00",
        activityType: "add_note",
        noteText: "<p>Thought</p>",
        noteKey: "N",
      }),
      row({
        id: 3,
        timestamp: "2026-12-31 20:03:00",
        activityType: "open_file",
      }),
    ],
  };
  const month = reportModel.buildPeriodicReport({ ...options, kind: "month" });
  assert.equal(month.metrics.revisitedArticles, 1);
  assert.equal(month.story.revisit.moments.length, 2);
  assert.equal(month.story.revisit.moments[1].noteKey, "N");
  assert.equal(month.story.revisit.moments[1].text, "Thought");
  const annual = reportModel.buildPeriodicReport({ ...options, kind: "year" });
  assert.equal(annual.metrics.revisitedArticles, 0);
  assert.equal(annual.mostRevisitedArticle, null);
  assert.equal(annual.story.revisit, null);
  assert.equal(annual.story.identity, null);
});

test("time preference weighs distinct local days, ignoring unrecorded hours and day-level imports", () => {
  const preference = (rows) =>
    reportModel.buildPeriodicReport({
      kind: "year",
      now: new Date(2024, 3, 30),
      libraries,
      allRows: rows.map(([timestamp, extra]) => row({ timestamp, ...extra })),
      milestones: [],
    }).story.timePreference;
  const dates = [
    ["2024-02-29 07:15:00", { activityType: "open_file" }],
    ["2024-03-01 07:05:00"],
    ["2024-03-01 22:01:00"],
    ["2024-03-01T22:15:00", { activityType: "modify_note" }],
    ["invalid"],
    ["2024-03-02"],
    [
      "2024-03-03 07:30:00",
      { activityType: "import_reading", attribution: "personal" },
    ],
    ["2024-03-04 07:30:00", { activityType: "add_item" }],
    ["2024-03-05 07:30:00", { libraryId: 2 }],
    ["2024-05-01 07:30:00"],
    ["2023-12-31 07:30:00"],
  ];
  assert.equal(preference(dates), null);
  assert.equal(
    preference([
      ["2024-01-01 00:01"],
      ["2024-01-02 12:01"],
      ["2024-01-03 18:01"],
    ]),
    null,
  );
  dates.push([
    new Date(2024, 2, 2, 22, 5),
    { activityType: "add_note", articleId: null, articleKey: null },
  ]);
  const daysByHour = Array(24).fill(0);
  daysByHour[7] = daysByHour[22] = 2;
  assert.deepEqual(preference(dates), { hour: 22, days: 2, daysByHour });
  // A tie in both days and events goes to the earlier hour, even after shuffling.
  dates.push(["2024-03-01 07:10:00"]);
  assert.equal(preference(dates.reverse()).hour, 7);
});

test("annual history distinguishes the longest gap from lifetime span beyond the five focused papers", () => {
  const visit = (articleId, timestamp, extra) =>
    row({
      articleId,
      timestamp,
      activityType: "open_file",
      ...extra,
    });
  const options = {
    now: new Date(2026, 5, 8),
    anchor: new Date(2024, 2, 31),
    libraries,
    milestones: [],
    relations: [
      {
        libraryId: 1,
        articleId: 11,
        articleKey: "ART11",
        title: "From metadata",
      },
    ],
    allRows: [
      ...Array.from({ length: 5 }, (_, n) =>
        [1, 2, 3, 4, 5].map((day) => visit(n + 1, new Date(2024, 6, day))),
      ).flat(),
      visit(10, "2024-04-01 00:02", {
        activityType: "modify_annotation",
        annotationText: "private",
      }),
      visit(10, "2020-02-29 23:57"),
      visit(10, "2020-02-29 23:58"),
      visit(10, "2024-01-01"),
      visit(10, "2023-12-31"),
      visit(10, "2025-01-01"),
      visit(11, "2021-12-31"),
      visit(11, "2022-01-01"),
      visit(11, "2023-12-31", { activityType: "add_item" }),
      visit(11, "2024-03-01", { articleTitle: "" }),
      visit(11, "2024-03-18", { articleTitle: "" }),
      visit(12, "2015-01-01"),
      visit(12, "2024-01-01", { activityType: "close_file" }),
    ],
  };
  const year = reportModel.buildPeriodicReport({ ...options, kind: "year" });
  assert.deepEqual(
    year.focusedArticles.map((a) => a.articleId),
    [1, 2, 3, 4, 5],
  );
  assert.equal(year.carryover.continuedArticles, 1);
  const { crossYear, companion } = year.story;
  assert.equal(crossYear.count, 2);
  assert.equal(crossYear.article.title, "From metadata");
  assert.equal(crossYear.article.articleId, 11);
  assert.equal(crossYear.firstDate, "2022-01-01");
  assert.equal(crossYear.lastDate, "2024-03-01");
  assert.equal(crossYear.spanDays, 790);
  assert.equal(companion.article.articleId, 10);
  assert.equal(
    companion.article.zoteroUri,
    "zotero://select/library/items/ART10",
  );
  assert.ok(!JSON.stringify(companion).includes("private"));
  assert.equal(companion.firstDate, "2020-02-29");
  assert.equal(companion.lastDate, "2024-04-01");
  assert.equal(companion.spanDays, 1493);
  assert.equal(companion.activeDays, 4);
  assert.deepEqual(companion.years, [2020, 2023, 2024]);
  const month = reportModel.buildPeriodicReport({ ...options, kind: "month" });
  for (const key of ["timePreference", "crossYear", "companion"])
    assert.equal(month.story[key], undefined);
});

test("history respects library identity and date boundaries even for key-only works", () => {
  const visit = (timestamp, extra) =>
    row({
      articleId: null,
      articleKey: "SAME",
      timestamp,
      ...extra,
    });
  const report = (scope) =>
    reportModel.buildPeriodicReport({
      scope,
      kind: "year",
      now: new Date(2024, 2, 10, 0, 1),
      libraries,
      milestones: [],
      allRows: [
        visit("2021-01-01", {
          attribution: "shared-unattributed",
          libraryId: 2,
        }),
        visit("2022-01-01", { attribution: "shared-unattributed" }),
        visit("2024-03-09 23:59:00"),
        visit("2024-03-10 00:01:00"),
        visit("2024-03-11", { libraryId: 2 }),
      ],
    }).story;
  const personal = report("personal");
  assert.equal(personal.crossYear, null);
  assert.equal(personal.companion.spanDays, 1);
  assert.equal(personal.companion.activeDays, 2);
  assert.deepEqual(personal.companion.years, [2024]);
  const group = report("collaborative");
  assert.equal(group.companion, null);
  assert.equal(group.crossYear, null);
  const all = report("all");
  assert.equal(all.crossYear.count, 1);
  assert.equal(all.companion.firstDate, "2022-01-01");
});

test("annual growth counts identifiable papers and attachments, matching engagement only on or after the first addition day", () => {
  const record = (timestamp, articleId, activityType, extra) =>
    row({ timestamp, articleId, activityType, ...extra });
  const options = {
    kind: "year",
    now: new Date(2026, 2, 31),
    libraries,
    milestones: [],
    allRows: [
      record("2026-03-09", 1, "add_item"),
      record("2026-03-02", 1, "add_item", { origin: "zotero-date-added" }),
      record("2026-03-03", 1, "open_file"),
      record("2026-03-04", 1, "modify_note"),
      record("2026-03-02 20:00", 2, "add_item"),
      record("2026-03-02 10:00", 2, "add_note"),
      record("2026-03-02", 3, "add_item"),
      record("2026-03-01", 3, "open_file"),
      record("2026-03-02", null, "add_item", { articleKey: "A" }),
      record("2026-03-05", null, "highlight_annotation", { articleKey: "A" }),
      record("2026-03-02", 1, "add_item", {
        itemType: "attachment",
        attachmentKey: "PDF",
      }),
      record("2026-03-03", 1, "attachment_created", {
        itemType: "attachment",
        attachmentKey: "PDF",
      }),
      record("2026-03-04", 1, "add_item", {
        itemType: "attachment",
        attachmentId: 55,
      }),
      record("2026-03-05", null, "add_item", {
        articleKey: null,
        itemType: "attachment",
        attachmentId: 56,
      }),
      record("2026-03-06", 4, "add_item", { itemType: "attachment" }),
      record("2026-03-06", 4, "modify_item", {
        itemType: "attachment",
        attachmentId: 57,
      }),
      record("2026-03-07", 5, "add_item", { itemType: "note" }),
      record("2026-03-07", 5, "add_item", { itemType: "annotation" }),
      record("2026-03-07", 5, "add_item", { itemType: "feedItem" }),
      record("2026-03-07", null, "add_item", { articleKey: null }),
      record("2026-03-07", 5, "add_item", { libraryId: 2 }),
      record("2026-03-07", 3, "open_file", { libraryId: 2 }),
      record("2026-03-07", 6, "add_item", {
        attribution: "shared-unattributed",
      }),
      record("2025-12-31", 7, "add_item"),
      record("2026-04-01", 8, "add_item"),
    ],
  };
  const report = reportModel.buildPeriodicReport(options);
  assert.deepEqual(report.story.libraryGrowth, {
    added: 4,
    attachments: 3,
    engaged: 3,
  });
  assert.equal(report.story.curation, null);
  assert.equal(report.metrics.addedArticles, 4);
  assert.equal(report.metrics.libraryDays, 3);
  assert.equal(report.metrics.activeDays, 5);
  assert.equal(reportModel.reportCovers(options).years[0].libraryDays, 3);
  const month = reportModel.buildPeriodicReport({ ...options, kind: "month" });
  assert.equal(month.metrics.addedArticles, 4);
  assert.equal("libraryGrowth" in month.story, false);
  assert.equal("curation" in month.story, false);
});

test("attachment-only years retain their own dates and do not create paper or reading counts", () => {
  const allRows = [1, 1, 2].map((libraryId) =>
    row({
      libraryId,
      timestamp: "2026-02-02",
      activityType: "add_item",
      itemType: "attachment",
      attachmentKey: "A",
    }),
  );
  const options = {
    kind: "year",
    libraries,
    now: new Date(2026, 2, 31),
    allRows,
    milestones: [],
  };
  const report = reportModel.buildPeriodicReport(options);
  assert.deepEqual(report.story.libraryGrowth, {
    added: 0,
    attachments: 1,
    engaged: 0,
  });
  assert.equal(report.story.curation, null);
  const cover = reportModel.reportCovers(options).years[0];
  assert.equal(cover.libraryDays, 1);
  assert.equal(cover.activeDays, 0);
  assert.equal(
    reportModel.buildPeriodicReport({ ...options, scope: "all" }).story
      .libraryGrowth.attachments,
    2,
  );
});

test("curation deduplicates papers across visible actions and stays separate from active days", () => {
  const edit = (articleId, activityType, extra) =>
    row({ articleId, activityType, timestamp: "2026-03-02", ...extra });
  const options = {
    kind: "year",
    libraries,
    now: new Date(2026, 2, 31),
    milestones: [],
    allRows: [
      edit(1, "modify_tags", { type: "item-tag", event: "add" }),
      edit(1, "modify_tags", { type: "item-tag", event: "remove" }),
      edit(1, "modify_collections", { type: "collection-item", event: "add" }),
      edit(2, "modify_collections", {
        event: "remove",
        timestamp: "2026-03-03",
      }),
      edit(2, "modify_item"),
      edit(3, "modify_item"),
      edit(4, "modify_tags", { itemType: "attachment" }),
      edit(4, "modify_collections", { itemType: "note" }),
      edit(4, "modify_tags", { itemType: "annotation" }),
      edit(4, "delete_item", { timestamp: "2026-03-04" }),
      edit(4, "trash_item"),
      edit(4, "restore_item"),
      edit(null, "modify_item", { articleKey: null }),
      edit(1, "modify_tags", { libraryId: 2 }),
    ],
  };
  const report = reportModel.buildPeriodicReport(options);
  assert.deepEqual(report.story.curation, {
    articles: 3,
    tagged: 1,
    filed: 2,
    updated: 2,
  });
  assert.equal(report.story.libraryGrowth, null);
  assert.equal(report.metrics.libraryDays, 2);
  assert.equal(report.metrics.activeDays, 0);
  assert.equal(report.metrics.articles, 0);
  assert.equal(report.story.identity, null);
  assert.deepEqual(report.story.dayKeys, []);
  assert.equal(reportModel.reportCovers(options).years[0].libraryDays, 2);
  const all = reportModel.buildPeriodicReport({ ...options, scope: "all" });
  assert.equal(all.story.curation.articles, 4);
  assert.equal(all.story.curation.tagged, 2);
});

test("annual-only metadata edits are scoped by library and never change monthly or research totals", () => {
  const edit = (articleId, timestamp, libraryId = 1) =>
    row({ articleId, timestamp, libraryId, activityType: "modify_item" });
  const options = {
    kind: "year",
    now: new Date(2026, 3, 1),
    libraries: [
      ...libraries,
      { id: 3, type: "feed" },
      { id: 4, type: "group" },
    ],
    milestones: [],
    allRows: [],
    annualItemUpdates: [
      edit(1, "2026-02-01"),
      edit(1, "2026-03-13"),
      edit(2, "2026-01-07", 2),
      edit(3, "2026-02-04", 3),
      edit(4, "2026-02-01", 4),
      edit(5, "2026-11-30"),
      edit(6, "2025-03-15"),
    ],
  };
  const report = reportModel.buildPeriodicReport(options);
  assert.equal(report.metrics.total, 0);
  assert.equal(report.metrics.activeDays, 0);
  assert.equal(report.metrics.libraryDays, 2);
  assert.equal(report.rhythm.heatmap.maxCount, 0);
  assert.equal(report.rhythm.peakMonth, null);
  assert.equal(report.rhythm.longestWeekStreak, 0);
  assert.equal(report.previousMetrics.libraryDays, 1);
  assert.equal(report.coverage.firstDate, "2025-03-15");
  assert.equal(report.coverage.lastDate, "2026-03-13");
  assert.equal(report.coverage.hasEarlierData, true);
  const prior = reportModel.buildPeriodicReport({
    ...options,
    anchor: new Date(2025, 2, 1),
    allRows: [row({ timestamp: "2026-01-02" })],
  });
  assert.equal(prior.coverage.firstDate, "2025-03-15");
  assert.equal(prior.metrics.activeDays, 0);
  assert.deepEqual(report.story.curation, {
    articles: 1,
    tagged: 0,
    filed: 0,
    updated: 1,
  });
  assert.equal(report.story.identity, null);
  const covers = reportModel.reportCovers(options);
  assert.deepEqual(covers.months, []);
  assert.deepEqual(
    covers.years.map((y) => [y.startKey, y.libraryDays, y.total]),
    [
      ["2026-01-01", 2, 0],
      ["2025-01-01", 1, 0],
    ],
  );
  for (const [scope, groupId, expected] of [
    ["all", null, 3],
    ["collaborative", null, 2],
    ["collaborative", 2, 1],
  ]) {
    const group = reportModel.buildPeriodicReport({
      ...options,
      scope,
      groupId,
    });
    assert.equal(group.story.curation.updated, expected);
  }
  const month = reportModel.buildPeriodicReport({
    ...options,
    kind: "month",
    anchor: new Date(2026, 1, 1),
  });
  assert.equal(month.metrics.total, 0);
  assert.equal(month.story.curation, undefined);
  for (const render of [
    reportModel.formatReportHTML,
    reportModel.formatReportMarkdown,
  ]) {
    const output = render(report, { locale: "en-US", tr: l10n.t });
    assert.ok(output.includes(l10n.t("recap-curation")));
    assert.ok(output.includes(l10n.t("recap-curation-updated")));
    assert.ok(!output.includes(l10n.t("recap-library-attachments")));
  }
});

test("annual library medals require personal engagement and respect reading, curation, collection and breadth priority", () => {
  const rows = (length, activityType) =>
    Array.from({ length }, (_, i) =>
      row({
        timestamp: new Date(2026, 1, 1 + (i % 3)),
        activityType,
        articleId: i + 1,
      }),
    );
  const added = rows(300, "add_item");
  const filed = rows(100, "modify_collections");
  const read = rows(10, "open_file");
  const check = (allRows, expected, scope = "personal") => {
    const options = {
      kind: "year",
      now: new Date(2026, 2, 31),
      libraries,
      milestones: [],
      allRows,
      scope,
    };
    const report = reportModel.buildPeriodicReport(options);
    const cover = reportModel.reportCovers(options).years[0];
    assert.deepEqual(report.story.identity, expected);
    assert.deepEqual(cover.identity, expected);
    assert.equal(cover.libraryDays, report.metrics.libraryDays);
    return report;
  };
  const onlyLibrary = check([...added, ...filed], null);
  assert.equal(onlyLibrary.metrics.libraryDays, 3);
  assert.equal(onlyLibrary.metrics.activeDays, 0);
  assert.equal(onlyLibrary.story.libraryGrowth.engaged, 0);
  check([...added, ...filed, ...read.slice(0, 2)], null);
  check([...added, ...filed, ...read], null, "all");
  check([...added.slice(1), added[1], ...filed.slice(1), filed[1], ...read], {
    id: "explorer",
    count: 10,
  });
  check([...added, ...filed.slice(1), ...read], {
    id: "collector",
    count: 300,
  });
  check([...added, ...filed, ...read], { id: "curator", count: 100 });
  const ink = rows(20, "highlight_annotation").map((r, i) => ({
    ...r,
    annotationKey: "K" + i,
  }));
  check([...added, ...filed, ...ink], { id: "ink", count: 20 });
});

test("cover summaries match the full report for every year and month, including sparse records and group scopes", () => {
  const now = new Date(2026, 11, 9, 12);
  const rows = [
    row({ id: 1, timestamp: "2026-12-10", activityType: "add_item" }),
    row({ id: 2, timestamp: "2026-12-02", activityType: "add_item" }),
    row({ id: 3, timestamp: "2026-11-02", annotationKey: "A" }),
    row({ id: 4, timestamp: "2026-11-02", annotationKey: "A" }),
    row({
      id: 5,
      timestamp: "2026-11-03",
      annotationKey: "A",
      libraryId: 2,
      attribution: "shared-unattributed",
    }),
    row({
      id: 6,
      timestamp: "2025-03-01",
      activityType: "add_note",
      noteKey: "N",
    }),
    row({
      id: 7,
      timestamp: "2025-03-04",
      activityType: "modify_note",
      noteKey: "N",
    }),
    row({ id: 8, timestamp: "invalid" }),
  ];
  const options = { allRows: rows, now, libraries };
  for (const scope of ["personal", "collaborative", "all"]) {
    const covers = reportModel.reportCovers({ ...options, scope });
    for (const kind of ["month", "year"]) {
      const periods = covers[kind + "s"];
      assert.deepEqual(
        periods,
        reportModel.listReportPeriods({ ...options, scope, kind }),
      );
      for (const period of periods) {
        const report = reportModel.buildPeriodicReport({
          ...options,
          scope,
          kind,
          anchor: period.start,
        });
        for (const field of [
          "total",
          "activeDays",
          "libraryDays",
          "annotations",
          "articles",
          "notes",
        ])
          assert.equal(period[field], report.metrics[field]);
        assert.deepEqual(period.identity, report.story.identity);
        assert.equal(period.current, report.range.isCurrent);
      }
    }
  }
  const { months, years } = reportModel.reportCovers(options);
  assert.deepEqual(
    years.map((m) => m.startKey),
    ["2026-01-01", "2025-01-01"],
  );
  assert.deepEqual(
    months.map((m) => m.startKey),
    ["2026-12-01", "2026-11-01", "2025-03-01"],
  );
  assert.equal(months[0].activeDays, 0);
  assert.equal(months[0].total, 1);
  assert.equal(months[1].annotations, 1);
  assert.equal(months[2].notes, 1);
});

test("annual portraits explain their evidence, skip sparse years, and do not attribute group behavior to an individual", () => {
  const now = new Date(2026, 11, 31, 12);
  const reading = (articleId, d, m = 1) =>
    row({
      timestamp: new Date(2026, m - 1, d),
      articleId,
      activityType: "open_file",
    });
  const samples = [
    [null, [reading(1, 1), reading(2, 1)]],
    [
      { id: "deep", count: 7 },
      Array.from({ length: 7 }, (_, i) => reading(1, i + 1)),
    ],
    [
      { id: "return", count: 3 },
      [1, 2, 3].flatMap((id) => [1, 2, 3].map((d) => reading(id, d))),
    ],
    [
      { id: "steady", count: 9 },
      Array.from({ length: 9 }, (_, i) => reading(i + 1, 1, i + 1)),
    ],
    [
      { id: "ink", count: 20 },
      Array.from({ length: 20 }, (_, i) =>
        row({
          timestamp: new Date(2026, 1, 1 + (i % 3)),
          annotationKey: "K" + i,
        }),
      ),
    ],
    [
      { id: "explorer", count: 10 },
      Array.from({ length: 10 }, (_, i) => reading(i + 1, i + 1)),
    ],
  ];
  for (const [expected, allRows] of samples) {
    const options = { now, libraries, allRows };
    const report = reportModel.buildPeriodicReport({
      ...options,
      kind: "year",
    });
    assert.deepEqual(report.story.identity, expected);
    if (expected) {
      const title = l10n.t("recap-name-" + expected.id);
      assert.ok(
        reportModel
          .formatReportMarkdown(report, { tr: l10n.t })
          .includes(title),
      );
      assert.ok(
        reportModel.formatReportHTML(report, { tr: l10n.t }).includes(title),
      );
    }
    assert.deepEqual(
      reportModel.reportCovers(options).years[0].identity,
      expected,
    );
    assert.equal(
      reportModel.reportCovers({ ...options, scope: "all" }).years[0].identity,
      null,
    );
  }
});

test("period comparisons use elapsed days while continuity spans the complete prior period and reuses badge dates", () => {
  const options = {
    kind: "month",
    now: new Date(2026, 0, 3, 12),
    libraries,
    allRows: [
      row({ timestamp: "2025-12-31 23:58:00", activityType: "open_file" }),
      row({
        timestamp: "2026-01-01 00:10:00",
        activityType: "add_note",
        noteKey: "NEW",
      }),
      row({ timestamp: "2026-01-04 00:00:00", activityType: "open_file" }),
    ],
    milestones: [
      {
        id: "papers",
        levels: [
          { reachedAt: "2025-12-31 23:59:59" },
          { reachedAt: "2026-01-01 00:00:00" },
          { reachedAt: "2026-01-04 01:00:00" },
        ],
      },
    ],
    model: {
      ...model,
      milestones() {
        assert.fail("reuse the dashboard's current badge cache");
      },
    },
  };
  const report = reportModel.buildPeriodicReport(options);
  assert.equal(report.metrics.activeDays, 1);
  assert.equal(report.previousMetrics.activeDays, 0);
  assert.deepEqual(report.carryover, { continuedArticles: 1, newArticles: 0 });
  assert.equal(report.coverage.firstDate, "2025-12-31");
  assert.equal(report.coverage.lastDate, "2026-01-01");
  assert.equal(report.periodMilestones.length, 1);
  assert.equal(report.periodMilestones[0].tier, 2);
});

test("report breadth counts full Top Focus groups, beyond the top five, only for engaged articles", () => {
  const now = new Date(2026, 10, 30);
  const relations = Array.from({ length: 9 }, (_, i) => ({
    libraryId: 1,
    articleId: i + 1,
    authors: [
      { id: i + 1, name: "Author " + i, role: "author" },
      { id: 100 + i, name: i % 2 ? "J. Wang" : "J. WANG", orcid: "shared-id" },
      { name: "Series Editor", role: "editor" },
    ],
    journal: { id: (i % 6) + 1, name: "Journal " + (i % 6) },
  }));
  relations[8].journal = { id: 8, name: "Imported only" };
  const rows = relations.map(({ articleId }) =>
    row({
      id: articleId,
      articleId,
      timestamp: "2026-11-03",
      activityType: articleId === 9 ? "add_item" : "open_file",
    }),
  );
  rows.push({ ...rows[0], id: 11, timestamp: "2026-11-05" });
  rows.push({ ...rows[0], id: 12, articleId: 10, timestamp: "2026-11-07" });
  rows.push({ ...rows[0], id: 13, articleId: 9, timestamp: "2025-01-01" });
  for (const kind of ["month", "year"]) {
    const report = reportModel.buildPeriodicReport({
      kind,
      now,
      allRows: rows,
      relations,
      milestones: [],
    });
    assert.equal(report.metrics.positiveArticles, 9);
    assert.equal(report.metrics.authors, 9);
    assert.equal(report.metrics.journals, 6);
    for (const dimension of ["authors", "journals"]) {
      assert.equal(report.focus[dimension].length, 5);
      assert.equal(
        report.metrics[dimension],
        model.rankEntities(rows.slice(0, 8), relations, dimension).length,
      );
    }
    for (const format of [
      reportModel.formatReportHTML,
      reportModel.formatReportMarkdown,
    ]) {
      const text = format(report, { tr: l10n.t });
      assert.match(text, /Articles 9 · Authors 9 · Journals 6/);
      // Author and journal rankings are useful even without tags or collections.
      assert.ok(text.includes(report.focus.authors[0].title));
      assert.ok(text.includes(report.focus.journals[0].title));
    }
  }
});

test("unresolved journal names are labelled but do not award an Explorer medal", async () => {
  const { publicRecap } = await import("../src/dashboard/recap-movie.mjs");
  const names = ["Shared name", "Shared name", "Shared name", "B", "C"];
  const relations = names.map((name, index) => ({
    libraryId: 1,
    articleId: index + 1,
    journal: {
      id: index + 1,
      name,
      identityStatus: index < 2 ? "identified" : "unresolved",
    },
  }));
  const options = {
    kind: "year",
    relations,
    now: new Date(2025, 4, 20),
    allRows: relations.map(({ articleId }) =>
      row({
        timestamp: new Date(2025, 4, articleId),
        articleId,
        activityType: "open_file",
      }),
    ),
  };
  const annual = reportModel.buildPeriodicReport(options);
  assert.equal(annual.metrics.journals, 4);
  assert.equal(annual.story.identity, null);
  assert.equal(publicRecap(annual).journals, 4);
  assert.equal(reportModel.reportCovers(options).years[0].identity, null);
  const tr = (id, args) =>
    id === "journal-unresolved" ? args.name + " (uncertain)" : l10n.t(id, args);
  for (const format of [
    reportModel.formatReportHTML,
    reportModel.formatReportMarkdown,
  ])
    assert.ok(format(annual, { tr }).includes("Shared name (uncertain)"));
});

test("an Explorer can span five journals or twenty authors across five articles with consistent cover and export evidence", () => {
  const now = new Date(2026, 10, 30);
  const rows = Array.from({ length: 10 }, (_, i) =>
    row({
      articleId: i + 1,
      timestamp: new Date(2026, 10, 1 + (i % 3)),
      activityType: "open_file",
    }),
  );
  const relations = rows.map(({ articleId }) => ({
    articleId,
    libraryId: 1,
    journal: { id: articleId, name: "Journal " + articleId },
    authors: Array.from({ length: 4 }, (_, i) => ({
      name: "Author " + articleId + "-" + i,
    })),
  }));
  const check = (allRows, metadata, expected, extra = {}) => {
    const options = {
      kind: "year",
      now,
      libraries,
      allRows,
      relations: metadata,
      milestones: [],
      ...extra,
    };
    const report = reportModel.buildPeriodicReport(options);
    assert.deepEqual(report.story.identity, expected);
    assert.deepEqual(
      reportModel.reportCovers(options)[options.kind + "s"][0].identity,
      expected,
    );
    assert.deepEqual(
      reportModel.listReportPeriods(options)[0].identity,
      expected,
    );
    return report;
  };
  const five = rows.slice(0, 5);
  const journals = {
    id: "explorer",
    dimension: "journals",
    count: 5,
    articles: 5,
  };
  const authors = {
    id: "explorer",
    dimension: "authors",
    count: 20,
    articles: 5,
  };
  const oneJournal = relations.map((r) => ({
    ...r,
    journal: relations[0].journal,
  }));
  const byJournals = check(five, relations, journals);
  const byAuthors = check(five, oneJournal, authors);
  for (const report of [byJournals, byAuthors]) {
    const identity = report.story.identity;
    const tr = (id, args) =>
      id.startsWith("recap-why-")
        ? `${id} ${args.count} / ${args.articles}`
        : l10n.t(id, args);
    const expected = `recap-why-explorer-${identity.dimension} ${identity.count} / 5`;
    assert.equal(reportModel.identityReason(identity, tr, "en-US"), expected);
    assert.ok(reportModel.formatReportHTML(report, { tr }).includes(expected));
    assert.ok(
      reportModel.formatReportMarkdown(report, { tr }).includes(expected),
    );
  }
  check(rows, relations, { ...journals, articles: 10, count: 10 });
  check(rows, [], { id: "explorer", count: 10 });
  check(rows.slice(0, 9), [], null);
  check(five, relations, null, { kind: "month" });
  check(five, relations, null, { scope: "all" });
  check(
    five.map((r) => ({ ...r, timestamp: "2026-11-01" })),
    relations,
    null,
  );
  check(
    five.slice(0, 4),
    [{ ...relations[0], authors: relations.flatMap((r) => r.authors) }],
    null,
  );
  check(
    [
      ...five,
      ...Array.from({ length: 20 }, (_, i) =>
        row({
          timestamp: "2026-11-01",
          annotationKey: "M" + i,
        }),
      ),
    ],
    relations,
    { id: "ink", count: 20 },
  );

  // The fifth article repeats an author and a journal. A sixth paper from
  // another period, the group library or a bare import must not tip the count.
  const boundary = relations.map((r) => ({ ...r, authors: [...r.authors] }));
  boundary[4].journal = boundary[0].journal;
  boundary[4].authors[0] = { name: "  AUTHOR   1-0  " };
  boundary[4].authors.push({ name: "Editor", role: "editor" });
  const under = check(
    [
      ...five,
      five[4],
      { ...rows[5], libraryId: 2 },
      { ...rows[5], activityType: "add_item" },
      { ...rows[5], timestamp: "2025-11-01" },
    ],
    [...boundary, { ...relations[5], libraryId: 2 }],
    null,
  );
  assert.equal(under.metrics.journals, 4);
  assert.equal(under.metrics.authors, 19);
});
