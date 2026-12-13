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
  // Active week: Wednesday Dec 9, 2026 -> elapsedDays = 3 (Mon Dec 7..Wed Dec 9)
  const now = new Date(2026, 11, 9, 15, 30, 0);
  const activeWeek = reportModel.reportRange("week", now, now, model);
  assert.equal(activeWeek.isCurrent, true);
  assert.equal(activeWeek.totalDays, 7);
  assert.equal(activeWeek.elapsedDays, 3);
  assert.equal(day(activeWeek.start), "2026-12-07");
  assert.equal(day(activeWeek.effectiveEnd), "2026-12-09");

  const prevActiveWeek = reportModel.previousComparisonRange(
    "week",
    activeWeek,
  );
  assert.equal(prevActiveWeek.equalElapsed, true);
  assert.equal(day(prevActiveWeek.start), "2026-11-30");
  assert.equal(day(prevActiveWeek.end), "2026-12-02");
  assert.equal(day(prevActiveWeek.fullEnd), "2026-12-06");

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
});

test("buildPeriodicReport aggregates weekly, monthly, and annual metrics, deltas, carryover, excerpts, collections, milestones, and publications", () => {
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
    // Dec 2026 (current month & week)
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
      noteText: "<p>Weekly synthesis</p>",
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
  // Deduplicated excerpt check: Core claim + Weekly synthesis = 2 excerpts
  assert.equal(monthly.focusedArticles[0].excerpts.length, 2);
  assert.equal(monthly.focus.collections[0].name, "CSCL");
  assert.equal(monthly.focus.collections[0].delta, 5); // 6 in Dec - 1 in Nov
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

  // Weekly report
  const weekly = reportModel.buildPeriodicReport({
    model,
    kind: "week",
    anchor: now,
    scope: "personal",
    allRows: rows,
    relations,
    collections,
    libraries,
    publications,
    now,
  });
  assert.equal(weekly.rhythm.buckets.length, 7);
  assert.equal(weekly.metrics.activeDays, 2); // Dec 7 & Dec 8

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
    kind: "week",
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
    periodLabel: "Dec 7 – Dec 13, 2026 · to date",
    scopeLabel: "Personal Study",
    includeExcerpts: true,
    includeZoteroLinks: true,
  });
  assert.ok(
    mdFull.includes("# Weekly report — Dec 7 – Dec 13, 2026 · to date"),
  );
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

test("Reports navigation sits in WORKSPACE before DISCOVERY and reports view controller formats period labels", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const milestonesPos = xhtml.indexOf('data-view="milestones"');
  const reportsPos = xhtml.indexOf('data-view="reports"');
  const discoveryPos = xhtml.indexOf('data-l10n-id="nav-caption-discovery"');
  assert.ok(milestonesPos > 0);
  assert.ok(reportsPos > milestonesPos);
  assert.ok(reportsPos < discoveryPos);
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
  assert.ok(html.includes('data-theme="dark"'));
  assert.ok(html.includes("window.print()"));
  assert.ok(html.includes('href="zotero://select/library/items/ART1"'));
  assert.ok(html.includes("Paper &lt;One&gt; &amp; [Two]"));
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("Quote &amp; 2 &lt; 3"));
  assert.ok(html.includes("AI · Limits &lt;evidence&gt;"));
  assert.ok(html.includes("hm-grid"));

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
    kind: "week",
    scope: "personal",
    allRows: [
      row({ id: 1, timestamp: "2026-12-08 10:00:00", articleId: 1 }),
      row({ id: 2, timestamp: "2026-12-07 09:00:00", articleId: 2 }),
      row({ id: 3, timestamp: "2026-12-02 11:00:00", articleId: 1 }),
      row({
        id: 4,
        timestamp: "2026-12-02 12:00:00",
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
    ["2026-12-07", "2026-11-30"],
  );
  assert.equal(periods[0].total, 2);
  assert.equal(periods[0].activeDays, 2);
  assert.equal(periods[0].articles, 2);
  assert.equal(periods[0].current, true);
  assert.equal(periods[1].total, 1);
  assert.equal(periods[1].current, false);
});

test("Reports toolbar orders scope All/Personal/Group, places group select to the left of scope, and uses an icon button for Open HTML", async () => {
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
        timestamp: "2026-12-08 10:00:00",
        articleId: 1,
        libraryId: 2,
      }),
    ],
    byId: (id) =>
      id === "reports-toolbar" ? toolbar : id === "reports-view" ? view : null,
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
  ui.reportAnchor = new Date(2026, 11, 9);
  ui.reportScope = "collaborative";
  await ui.renderReports();

  assert.equal(toolbar.children.length, 4);
  const modeControl = toolbar.children[0];
  assert.equal(modeControl.className, "period-control report-mode-control");
  assert.deepEqual(
    modeControl.children.map((button) => button.dataset.reportMode),
    ["current", "archive"],
  );
  const actions = toolbar.children[3];
  assert.equal(actions.className, "toolbar-actions reports-toolbar-right");
  // Order inside toolbar-actions: [#report-group-select, .report-scope-control, #report-share-card, #report-open-html]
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
  const shareBtn = actions.children[2];
  assert.equal(shareBtn.id, "report-share-card");
  assert.equal(shareBtn.className, "icon-button");
  assert.ok(shareBtn.title);
  assert.ok(shareBtn.getAttribute("aria-label"));
  shareBtn.listeners.click();
  assert.equal(sharedReportCall?.report?.kind, "month");
  assert.ok(sharedReportCall?.opts?.periodLabel);
  assert.ok(sharedReportCall?.opts?.scopeLabel);

  const openBtn = actions.children[3];
  assert.equal(openBtn.id, "report-open-html");
  assert.equal(openBtn.className, "icon-button");
  assert.ok(openBtn.title);
  assert.ok(openBtn.getAttribute("aria-label"));

  ui.reportArchive = true;
  await ui.renderReports();
  const archive = view.children[0];
  assert.equal(archive.className, "card report-archive");
  const archiveList = archive.children[1];
  const archiveRow = archiveList.children.find(
    (node) => node.className === "report-archive-row",
  );
  assert.ok(archiveRow);
  assert.equal(archiveRow.id, "report-archive-2026-12-01");
  archiveRow.listeners.click();
  assert.equal(ui.reportArchive, false);
  assert.equal(ui.reportAnchor.getDate(), 1);
  assert.equal(ui.reportAnchor.getMonth(), 11);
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
