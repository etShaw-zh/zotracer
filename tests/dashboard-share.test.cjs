const { test } = require("node:test");
const assert = require("node:assert/strict");
const model = require("../addon/content/dashboard-model.js");
const share = require("../addon/content/dashboard-share.js");
const l10n = require("../addon/content/dashboard-l10n.js");

function makeSampleRows() {
  const rows = [];
  let id = 1;
  // 14 distinct active days, 4 articles (2 revisited >= 3 days), annotations & notes
  for (let day = 1; day <= 14; day++) {
    const stamp = `2025-05-${String(day).padStart(2, "0")} 10:15:00`;
    rows.push({
      id: id++,
      timestamp: stamp,
      libraryId: 1,
      articleId: 100 + (day % 4),
      articleTitle: `Paper ${day % 4}`,
      activityType: "open_file",
      itemType: "attachment",
    });
    if (day % 2 === 0) {
      rows.push({
        id: id++,
        timestamp: `2025-05-${String(day).padStart(2, "0")} 11:00:00`,
        libraryId: 1,
        articleId: 100 + (day % 2),
        articleTitle: `Paper ${day % 2}`,
        activityType: "highlight_annotation",
        itemType: "annotation",
      });
    }
    if (day % 4 === 0) {
      rows.push({
        id: id++,
        timestamp: `2025-05-${String(day).padStart(2, "0")} 15:30:00`,
        libraryId: 1,
        articleId: 100,
        articleTitle: "Paper 0",
        activityType: "add_note",
        itemType: "note",
      });
    }
  }
  return rows;
}

test("buildShareCardData aggregates stats, respects privacy defaults, and toggles scope", () => {
  const allRows = makeSampleRows();
  const currentRows = allRows.slice(0, 6);
  const relations = [
    { libraryId: 1, articleId: 100, collectionIDs: [10] },
    { libraryId: 1, articleId: 101, collectionIDs: [10] },
  ];
  const collections = [
    { id: 10, name: "Research Methods", parentId: null, libraryId: 1 },
  ];
  const tr = (id, args) => l10n.t(id, args);

  const allData = share.buildShareCardData({
    model,
    allRows,
    currentRows,
    relations,
    collections,
    rangeMode: "all",
    displayName: "  Ada Lovelace  ",
    includeTopCollection: false,
    theme: "editorial",
    locale: "en-US",
    tr,
    now: new Date("2025-05-20T12:00:00"),
  });

  assert.equal(allData.stats.total, allRows.length);
  assert.equal(allData.stats.articles, 4);
  assert.equal(allData.stats.activeDays, 14);
  assert.equal(allData.displayName, "Ada Lovelace");
  // Privacy default: top collection is hidden unless opted in.
  assert.equal(allData.topCollection, null);
  assert.equal(allData.url, undefined);
  assert.ok(allData.unlockedCount >= 1);
  assert.equal(allData.milestones.length, 9);
  assert.equal(allData.showcaseMilestones.length, 6);
  assert.equal(allData.qr, undefined);

  const currentWithCol = share.buildShareCardData({
    model,
    allRows,
    currentRows,
    relations,
    collections,
    rangeMode: "current",
    periodLabel: "May 2025",
    includeTopCollection: true,
    theme: "forest",
    locale: "en-US",
    tr,
    now: new Date("2025-05-20T12:00:00"),
  });

  assert.equal(currentWithCol.theme, "forest");
  assert.equal(currentWithCol.stats.total, currentRows.length);
  assert.equal(currentWithCol.periodLabel, "May 2025");
  assert.equal(currentWithCol.topCollection?.name, "Research Methods");
  // Milestones always reflect all-time earned achievements.
  assert.equal(currentWithCol.unlockedCount, allData.unlockedCount);
});

test("buildShareText produces a localized caption without links", () => {
  const allRows = makeSampleRows();
  const tr = (id, args) => l10n.t(id, args);
  const data = share.buildShareCardData({
    model,
    allRows,
    currentRows: allRows,
    tr,
    locale: "en-US",
    now: new Date("2025-05-20T12:00:00"),
  });
  const text = share.buildShareText(data, tr);
  assert.match(text, /ZoTracer/);
  assert.doesNotMatch(text, /https?:|github\.com|扫码|Scan to/);
  assert.match(text, /Milestones unlocked:/);

  const emptyData = share.buildShareCardData({
    model,
    allRows: [],
    currentRows: [],
    tr,
    locale: "en-US",
    now: new Date("2025-05-20T12:00:00"),
  });
  const emptyText = share.buildShareText(emptyData, tr);
  assert.doesNotMatch(emptyText, /https?:|github\.com/);
});

for (const readyState of ["loading", "complete"])
  test(`browser share bootstrap binds the lexical controller when document is ${readyState}`, () => {
    const fs = require("node:fs"),
      vm = require("node:vm");
    const listeners = {};
    const button = {
      dataset: {},
      addEventListener: (name, listener) => {
        listeners[name] = listener;
      },
    };
    const document = { readyState };
    const events = {};
    const context = {
      window: {
        document,
        addEventListener: (name, listener) => {
          events[name] = listener;
        },
      },
      Zotero: {},
      TextEncoder,
      console,
    };
    vm.createContext(context);
    context.button = button;
    vm.runInContext(
      "const ZoTracerActivityLog = { byId: () => button };",
      context,
    );
    assert.equal(context.ZoTracerActivityLog, undefined);
    vm.runInContext(
      fs.readFileSync("addon/content/dashboard-share.js", "utf8"),
      context,
    );
    if (readyState === "loading") {
      assert.equal(button.dataset.shareBound, undefined);
      events.DOMContentLoaded();
    }
    assert.equal(button.dataset.shareBound, "1");
    assert.equal(typeof listeners.click, "function");
    assert.equal(
      vm.runInContext("typeof ZoTracerActivityLog.openShareDialog", context),
      "function",
    );
    assert.equal(
      vm.runInContext(
        "typeof ZoTracerActivityLog.openBadgeShareDialog",
        context,
      ),
      "function",
    );
  });

test("buildBadgeShareData, buildBadgeShareText, and renderBadgeShareCard render single-badge posters", () => {
  const tr = (id, args) => l10n.t(id, args);
  const pubBadge = model
    .milestones([], {
      publications: [
        { id: 1, timestamp: "2023-03-01 00:00:00" },
        { id: 2, timestamp: "2024-06-15 00:00:00" },
        { id: 3, timestamp: "2025-11-10 00:00:00" },
      ],
    })
    .find((b) => b.id === "publications");

  const data = share.buildBadgeShareData({
    milestone: pubBadge,
    displayName: "Dr. Lin",
    theme: "forest",
    locale: "en-US",
    tr,
  });
  assert.equal(data.theme, "forest");
  assert.equal(data.milestone.id, "publications");
  assert.equal(data.reachedAt, "2025-11-10 00:00:00");
  assert.equal(data.milestone.levels.length, 4);

  const text = share.buildBadgeShareText(data, tr);
  assert.match(text, /In Print/);
  assert.match(text, /Silver/);
  assert.doesNotMatch(text, /https?:|github\.com|扫码|Scan to/);

  const drawnTexts = [];
  const noopGrad = { addColorStop() {} };
  const ctx = {
    save() {},
    restore() {},
    translate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    bezierCurveTo() {},
    fillRect() {},
    strokeRect() {},
    fill() {},
    stroke() {},
    clip() {},
    drawImage() {},
    measureText: (txt) => ({ width: String(txt || "").length * 10 }),
    createLinearGradient: () => noopGrad,
    createRadialGradient: () => noopGrad,
    fillText(txt) {
      drawnTexts.push(String(txt));
    },
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  share.renderBadgeShareCard(canvas, data, { tr });
  assert.equal(canvas.width, share.BADGE_CARD_WIDTH);
  assert.equal(canvas.height, share.BADGE_CARD_HEIGHT);
  assert.ok(drawnTexts.includes("In Print"));
  assert.ok(drawnTexts.includes("Dr. Lin"));
  assert.doesNotMatch(
    drawnTexts.join("\n"),
    /https?:|github\.com|扫码|Scan to/,
  );
});

test("selectShareMilestones honors selected IDs up to 6 and fills remaining slots by highest tier", () => {
  const sorted = [
    { id: "return", tier: 3 },
    { id: "publications", tier: 2 },
    { id: "papers", tier: 2 },
    { id: "reading", tier: 1 },
    { id: "ink", tier: 1 },
    { id: "rhythm", tier: 0 },
    { id: "practice", tier: 0 },
    { id: "formats", tier: 0 },
    { id: "coauthors", tier: 0 },
  ];

  // Empty selection takes top 6
  assert.deepEqual(
    share.selectShareMilestones(sorted, []).map((m) => m.id),
    ["return", "publications", "papers", "reading", "ink", "rhythm"],
  );

  // Partial selection places chosen badges first and fills remaining slots by tier order
  assert.deepEqual(
    share
      .selectShareMilestones(sorted, ["coauthors", "ink", "unknown", "ink"])
      .map((m) => m.id),
    ["coauthors", "ink", "return", "publications", "papers", "reading"],
  );

  // Selection of more than 6 caps strictly at 6
  assert.equal(
    share.selectShareMilestones(sorted, [
      "formats",
      "coauthors",
      "practice",
      "rhythm",
      "ink",
      "reading",
      "papers",
    ]).length,
    6,
  );
});

for (const locale of require("node:fs")
  .readdirSync("addon/locale")
  .filter((name) =>
    require("node:fs").existsSync(`addon/locale/${name}/dashboard.ftl`),
  )
  .sort())
  for (const theme of ["editorial", "forest"])
    test(`share posters use a link-free branded footer (${locale}, ${theme})`, () => {
      const context = { Zotero: { locale, Prefs: { get: () => locale } } };
      require("node:vm").runInNewContext(
        require("node:fs").readFileSync(
          require.resolve("../addon/content/dashboard-l10n.js"),
          "utf8",
        ),
        context,
      );
      const local = context.ZoTracerL10n;
      const tr = (id, args) => local.t(id, args);
      const data = share.buildShareCardData({
        model,
        allRows: makeSampleRows(),
        locale,
        theme,
        tr,
      });
      const badge = share.buildBadgeShareData({
        milestone: data.milestones[0],
        locale,
        theme,
        tr,
      });
      for (const [render, poster, caption] of [
        [share.renderShareCard, data, share.buildShareText(data, tr)],
        [
          share.renderBadgeShareCard,
          badge,
          share.buildBadgeShareText(badge, tr),
        ],
      ]) {
        const texts = [];
        const ctx = new Proxy(
          {
            measureText: (text) => ({ width: String(text).length * 10 }),
            fillText: (text) => texts.push(String(text)),
            createLinearGradient: () => ({ addColorStop() {} }),
            createRadialGradient: () => ({ addColorStop() {} }),
          },
          { get: (target, key) => target[key] ?? (() => {}) },
        );
        render({ getContext: () => ctx }, poster, { tr });
        assert.ok(texts.includes(tr("share-footer-reflection")));
        assert.ok(texts.includes(tr("share-card-kicker")));
        assert.doesNotMatch(texts.join("\n"), /share-[a-z-]+/);
        assert.ok(texts.includes(tr("share-footer-local")));
        assert.ok(texts.includes("ZoTracer"));
        assert.doesNotMatch(
          texts.join("\n") + caption,
          /https?:|github\.com|扫码|Scan to/,
        );
        assert.equal(poster.qr, undefined);
      }
    });

test("buildReportShareData enforces privacy default for focus details and buildReportShareText stays link-free", () => {
  const reportModel = require("../addon/content/dashboard-report-model.js");
  const rows = [
    ...makeSampleRows(),
    {
      id: 900,
      timestamp: "2025-02-10 10:00:00",
      libraryId: 1,
      articleId: 100,
      articleTitle: "Paper 0",
      activityType: "open_file",
      itemType: "attachment",
      topicTags: ["Dialogic"],
    },
  ];
  const relations = [
    {
      libraryId: 1,
      articleId: 100,
      collectionIDs: [10],
      authors: [{ name: "Ada Lovelace", role: "author" }],
    },
  ];
  const collections = [
    { id: 10, name: "Research Methods", parentId: null, libraryId: 1 },
  ];
  const annual = reportModel.buildPeriodicReport({
    model,
    kind: "year",
    scope: "personal",
    anchor: new Date("2025-05-20T12:00:00"),
    now: new Date("2025-12-20T12:00:00"),
    allRows: rows,
    relations,
    collections,
    publications: [{ id: 1, title: "Annual Paper", timestamp: "2025-06-01" }],
  });
  const tr = (id, args) => l10n.t(id, args);

  const hiddenFocus = share.buildReportShareData({
    report: annual,
    periodLabel: "2025",
    scopeLabel: "Personal Study",
    includeFocusDetails: false,
    theme: "editorial",
    locale: "en-US",
    tr,
  });
  assert.deepEqual(hiddenFocus.topCollections, []);
  assert.deepEqual(hiddenFocus.topTags, []);
  assert.equal(hiddenFocus.publicationsCount, 1);

  const revealedFocus = share.buildReportShareData({
    report: annual,
    periodLabel: "2025",
    scopeLabel: "Personal Study",
    includeFocusDetails: true,
    theme: "forest",
    locale: "en-US",
    tr,
  });
  assert.equal(revealedFocus.theme, "forest");
  assert.equal(revealedFocus.topCollections.length, 1);
  assert.equal(revealedFocus.topCollections[0].name, "Research Methods");

  const caption = share.buildReportShareText(revealedFocus, tr);
  assert.match(caption, /2025/);
  assert.match(caption, /ZoTracer/);
  assert.doesNotMatch(caption, /https?:|github\.com|扫码|Scan to/);
});

test("renderReportShareCard renders year, month, and week reports across all locales and themes", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const reportModel = require("../addon/content/dashboard-report-model.js");
  const rows = makeSampleRows();
  const relations = [{ libraryId: 1, articleId: 100, collectionIDs: [10] }];
  const collections = [
    { id: 10, name: "Methods", parentId: null, libraryId: 1 },
  ];

  const reportsByKind = {
    year: reportModel.buildPeriodicReport({
      model,
      kind: "year",
      scope: "personal",
      anchor: new Date("2025-05-20T12:00:00"),
      now: new Date("2025-12-20T12:00:00"),
      allRows: rows,
      relations,
      collections,
      publications: [{ id: 1, title: "Annual Paper", timestamp: "2025-06-01" }],
    }),
    month: reportModel.buildPeriodicReport({
      model,
      kind: "month",
      scope: "personal",
      anchor: new Date("2025-05-20T12:00:00"),
      now: new Date("2025-05-20T12:00:00"),
      allRows: rows,
      relations,
      collections,
    }),
    week: reportModel.buildPeriodicReport({
      model,
      kind: "week",
      scope: "personal",
      anchor: new Date("2025-05-12T12:00:00"),
      now: new Date("2025-05-20T12:00:00"),
      allRows: rows,
      relations,
      collections,
    }),
  };

  const locales = fs
    .readdirSync("addon/locale")
    .filter((name) => fs.existsSync(`addon/locale/${name}/dashboard.ftl`))
    .sort();

  for (const locale of locales) {
    const context = { Zotero: { locale, Prefs: { get: () => locale } } };
    vm.runInNewContext(
      fs.readFileSync(
        require.resolve("../addon/content/dashboard-l10n.js"),
        "utf8",
      ),
      context,
    );
    const local = context.ZoTracerL10n;
    const tr = (id, args) => local.t(id, args);

    for (const kind of ["year", "month", "week"]) {
      for (const theme of ["editorial", "forest"]) {
        const includeFocusDetails = kind === "month";
        const data = share.buildReportShareData({
          report: reportsByKind[kind],
          periodLabel: kind === "year" ? "2025" : "2025-05",
          scopeLabel: tr("scope-personal"),
          displayName: "Dr. Lin",
          includeFocusDetails,
          theme,
          locale,
          tr,
        });
        const texts = [];
        const canvas = {
          width: 0,
          height: 0,
          getContext: () =>
            new Proxy(
              {
                measureText: (text) => ({ width: String(text).length * 9 }),
                fillText: (text) => texts.push(String(text)),
                createLinearGradient: () => ({ addColorStop() {} }),
                createRadialGradient: () => ({ addColorStop() {} }),
              },
              { get: (target, key) => target[key] ?? (() => {}) },
            ),
        };
        share.renderReportShareCard(canvas, data, { tr });
        assert.equal(canvas.width, share.CARD_WIDTH);
        assert.equal(canvas.height, share.CARD_HEIGHT);
        const joined = texts.join("\n");
        assert.ok(texts.includes("ZoTracer"));
        assert.ok(texts.includes("Dr. Lin"));
        assert.ok(texts.includes(tr("share-footer-reflection")));
        assert.ok(texts.includes(tr("share-footer-local")));
        assert.doesNotMatch(joined, /(share|report)-[a-z-]+/);
        assert.doesNotMatch(joined, /https?:|github\.com|扫码|Scan to/);
      }
    }
  }
});
