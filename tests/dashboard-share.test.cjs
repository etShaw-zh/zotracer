const { test, before } = require("node:test");
const { l10nScript } = require("./helpers/dashboard-controller.cjs");
const assert = require("node:assert/strict");
let model;
let l10n;
let L10N_SCRIPT;
let reportModel;
let share;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  l10n = (await import("../src/dashboard/l10n.mjs")).default;
  L10N_SCRIPT = await l10nScript();
  reportModel = (await import("../src/dashboard/report-model.mjs")).default;
  share = (await import("../src/dashboard/share.mjs")).default;
});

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

test("share heatmap keeps a single activity light and excludes future rows", () => {
  const rows = [
    ...makeSampleRows().map((r) => ({ ...r, timestamp: "2023-01-10" })),
    { timestamp: "2025-03-02", activityType: "open_file" },
    { timestamp: "2025-03-20 18:00:00", activityType: "open_file" },
    { timestamp: "2025-04-01", activityType: "open_file" },
    { timestamp: "2025-04-01", activityType: "open_file" },
  ];
  const heatmap = share.buildHeatmap(model, rows, new Date(2025, 2, 20, 12));
  assert.equal(heatmap.maxCount, 1);
  assert.equal(heatmap.cells.filter((cell) => cell.count).length, 1);
  assert.equal(heatmap.cells.find((cell) => cell.count).level, 1);
});

test("heatmaps use fixed count bands across 182 local days, leaving partial weeks blank", () => {
  for (let day = 0; day < 7; day++) {
    const now = new Date(2026, 11, 20 + day, 12);
    const date = (offset) => new Date(2026, 11, 20 + day + offset, 9);
    const counts = [0, 1, 2, 4, 5, 19, 20, 100];
    const rows = counts.flatMap((n, i) =>
      Array.from({ length: n }, () => ({ timestamp: date(i - 7) })),
    );
    rows.push({ timestamp: date(-182) }, { timestamp: date(-181) });
    const map = share.buildHeatmap(model, rows, now);
    assert.equal(map.cells.length, 182);
    assert.equal(map.cells[0].count, 1);
    assert.equal(map.columns, day === 6 ? 26 : 27);
    const offset = (day + 1) % 7;
    map.cells.forEach((cell, index) => {
      assert.equal(cell.date, model.dayKey(date(index - 181)));
      assert.equal(cell.col * 7 + cell.row, index + offset);
    });
    assert.deepEqual(
      map.cells.slice(-8).map((cell) => cell.level),
      [0, 1, 2, 2, 3, 3, 4, 4],
    );
  }
});

test("all-time shares end today while historical shares keep the selected records visible", () => {
  const now = new Date(2026, 11, 20, 12);
  const rows = [{ timestamp: "2025-03-15", activityType: "add_note" }];
  const args = { model, now, allRows: rows, currentRows: rows };
  const recent = share.buildShareCardData(args).heatmap;
  assert.equal(recent.cells.at(-1).date, "2026-12-20");
  assert.ok(recent.cells.every((cell) => cell.level === 0));
  const historical = share.buildShareCardData({
    ...args,
    rangeMode: "current",
  }).heatmap;
  assert.equal(historical.cells.at(-1).date, "2025-03-15");
  assert.equal(historical.cells.at(-1).level, 1);
});

test("current share highlights stay in range while badges retain workspace history", () => {
  const now = new Date(2025, 4, 4, 12);
  const history = [1, 2, 3].flatMap((day) =>
    Array.from({ length: 10 }, (_, articleId) => ({
      timestamp: new Date(2025, 4, day),
      articleId,
      activityType: "open_file",
    })),
  );
  const currentRows = [
    { timestamp: now, activityType: "open_file", articleId: 30 },
  ];
  const args = {
    model,
    now,
    allRows: [...history, ...currentRows],
    currentRows,
    tr: l10n.t,
  };
  const current = share.buildShareCardData({ ...args, rangeMode: "current" });
  assert.equal(current.quote, l10n.t("share-quote-steady", { count: 1 }));
  assert.equal(current.milestones.find((m) => m.id === "return").metric, 10);
  assert.equal(
    share.buildShareCardData(args).quote,
    l10n.t("share-quote-revisited", { count: 10 }),
  );
  const selected = share.buildShareCardData({
    ...args,
    rangeMode: "current",
    currentRows: history,
    allRows: [...history, ...history.map((row) => ({ ...row, articleId: 11 }))],
  });
  assert.equal(selected.quote, l10n.t("share-quote-revisited", { count: 10 }));
});

test("future events are absent from all-time and selected share cards", () => {
  const now = new Date(2025, 4, 7, 12);
  const rows = Array.from({ length: 7 }, (_, i) => ({
    timestamp: new Date(2025, 4, i + 1, 18),
    articleId: 1,
    activityType: "open_file",
  }));
  for (const rangeMode of ["all", "current"]) {
    const data = share.buildShareCardData({
      model,
      now,
      allRows: rows,
      currentRows: rows,
      rangeMode,
    });
    assert.equal(data.stats.total, 6);
    assert.equal(data.milestones.find((m) => m.id === "rhythm").tier, 0);
    assert.equal(data.lastDate, "2025-05-06");
    assert.equal(
      data.heatmap.cells.reduce((n, c) => n + c.count, 0),
      6,
    );
  }
});

test("annotation highlights count papers with matching annotation evidence", () => {
  const now = new Date(2025, 4, 8);
  const created = Array.from({ length: 25 }, (_, i) => ({
    timestamp: "2025-05-01",
    articleId: 1,
    activityType: "highlight_annotation",
    event: "add",
    annotationKey: "A" + i,
    libraryId: 1,
  }));
  const allRows = [
    ...created,
    {
      ...created[0],
      articleId: 2,
      event: "modify",
      activityType: "modify_annotation",
      annotationKey: "OLD",
    },
    {
      timestamp: "2025-05-02",
      articleId: 3,
      activityType: "open_file",
      libraryId: 1,
    },
    {
      timestamp: "2025-05-03",
      articleId: 4,
      activityType: "add_item",
      libraryId: 1,
    },
  ];
  const tr = l10n.t;
  const card = share.buildShareCardData({ model, allRows, tr, now });
  assert.equal(
    card.quote,
    tr("share-quote-annotations", { annotations: 26, articles: 2 }),
  );
  const report = reportModel.buildPeriodicReport({
    now,
    kind: "month",
    allRows,
  });
  const poster = share.buildReportShareData({ report, tr });
  assert.equal(
    poster.quote,
    tr("share-report-quote-annotations", { annotations: 25, articles: 1 }),
  );
  assert.equal(report.story.annotatedArticles, 2);
  assert.equal(report.metrics.positiveArticles, 3);
  const standalone = created.map((row) => ({ ...row, articleId: null }));
  const standalones = reportModel.buildPeriodicReport({
    now,
    kind: "month",
    allRows: standalone,
  });
  assert.equal(standalones.metrics.annotations, 25);
  for (const { quote } of [
    share.buildShareCardData({ model, now, allRows: standalone, tr }),
    share.buildReportShareData({ report: standalones, tr }),
  ])
    assert.equal(quote, tr("share-quote-steady", { count: 25 }));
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
  test(`browser share bootstrap binds the controller when document is ${readyState}`, () => {
    const listeners = {};
    const button = {
      dataset: {},
      addEventListener: (name, listener) => {
        listeners[name] = listener;
      },
    };
    const events = {};
    const win = {
      document: { readyState },
      addEventListener: (name, listener) => {
        events[name] = listener;
      },
    };
    const ui = { byId: () => button };
    share.attach(ui, {}, win);
    if (readyState === "loading") {
      assert.equal(button.dataset.shareBound, undefined);
      events.DOMContentLoaded();
    }
    assert.equal(button.dataset.shareBound, "1");
    assert.equal(typeof listeners.click, "function");
    assert.equal(typeof ui.openShareDialog, "function");
    assert.equal(typeof ui.openBadgeShareDialog, "function");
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
  assert.match(drawnTexts[0], /^PERSONAL MILESTONE\s+·\s+Dr\. Lin$/);
  assert.doesNotMatch(
    drawnTexts.join("\n"),
    /https?:|github\.com|扫码|Scan to/,
  );
});

test("a single medal fills the portrait preview and its four thresholds stay aligned", () => {
  const tr = (id, args) => l10n.t(id, args);
  const badge = model
    .milestones(makeSampleRows())
    .find((m) => m.id === "rhythm");
  const data = share.buildBadgeShareData({ milestone: badge, tr });
  const image = {};
  const images = [];
  const labels = [];
  const ctx = new Proxy(
    {
      measureText: (value) => ({ width: String(value).length * 12 }),
      drawImage: (...args) => images.push(args),
      fillText: (value, x, y, maxWidth) =>
        labels.push({ value, x, y, maxWidth }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  const canvas = { getContext: () => ctx };
  share.renderBadgeShareCard(canvas, data, {
    tr,
    badgeImages: new Map([[badge.id, image]]),
  });

  assert.equal(canvas.width * 3, canvas.height * 2);
  assert.equal(images.length, 1);
  const [art, x, y, w, h] = images[0];
  assert.equal(art, image);
  assert.equal(w, h);
  assert.ok(
    w >= canvas.width * 0.36,
    "the artwork alone spans over one third of the card",
  );
  assert.equal(x + w / 2, canvas.width / 2);
  assert.ok(
    y > labels[0].y && y + h < labels.find((l) => l.value === "BRONZE").y,
  );
  const tiers = badge.levels.map(({ name }) =>
    labels.find((l) => l.value === name),
  );
  assert.equal(tiers.length, 4);
  for (const [index, tier] of tiers.entries()) {
    assert.equal(tier.y, tiers[0].y);
    const threshold = labels.find(
      (l) => l.value === badge.levels[index].threshold + " active days",
    );
    assert.equal(threshold.x, tier.x);
    assert.ok(threshold.y > tier.y);
    if (index) assert.ok(tier.x - tiers[index - 1].x >= threshold.maxWidth);
  }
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
      require("node:vm").runInNewContext(L10N_SCRIPT, context);
      const local = context.ZoTracerL10nModule.default;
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
        if (poster === data) {
          for (const label of ["0", "1", "2–4", "5–19", "20+"])
            assert.ok(texts.includes(label));
          const monday = new Date(2026, 0, 5).toLocaleDateString(locale, {
            weekday: "short",
          });
          assert.ok(texts.includes(monday));
        }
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

test("report posters count creations in the headline but all activities in the category mix", () => {
  const report = reportModel.buildPeriodicReport({
    kind: "month",
    now: new Date(2025, 4, 20),
    allRows: [
      { activityType: "add_annotation", annotationKey: "ANNOT001" },
      { activityType: "modify_annotation", annotationKey: "ANNOT001" },
      { activityType: "add_note", noteKey: "NOTE0001" },
      { activityType: "modify_note", noteKey: "NOTE0001" },
      { activityType: "add_item", itemType: "attachment" },
    ].map((row, index) => ({
      id: index + 1,
      timestamp: "2025-05-12 12:00:00",
      libraryId: 1,
      articleId: 100,
      ...row,
    })),
  });
  const data = share.buildReportShareData({ report });
  assert.equal(data.metrics.annotations, 1);
  assert.equal(data.metrics.notes, 1);
  assert.deepEqual(
    data.categories
      .filter((c) => c.count > 0)
      .map((c) => [c.id, c.count, c.percent]),
    [
      ["annotations", 2, 40],
      ["notes", 2, 40],
      ["attachments", 1, 20],
    ],
  );
});

function captureCanvas() {
  const texts = [];
  const images = [];
  const canvas = {
    getContext: () =>
      new Proxy(
        {
          measureText: (text) => ({ width: String(text).length * 9 }),
          fillText: (text) => texts.push(String(text)),
          drawImage: (...args) => images.push(args),
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
        },
        { get: (target, key) => target[key] ?? (() => {}) },
      ),
  };
  return { canvas, texts, images };
}

test("the current share toggle takes its label and rows from one selection", async () => {
  for (const valid of [true, false]) {
    const { canvas, texts } = captureCanvas();
    const nodes = [];
    const node = (tag) => {
      const element = {
        dataset: {},
        classList: { toggle() {} },
        append() {},
        replaceChildren() {},
        setAttribute() {},
        focus() {},
        addEventListener(event, fn) {
          this[event] = fn;
        },
        ...(tag === "canvas" ? canvas : {}),
      };
      nodes.push(element);
      return element;
    };
    const allRows = makeSampleRows();
    const ui = {
      model,
      node,
      icon: node,
      byId: () => null,
      workspaceRows: () => allRows,
      filtered: allRows.slice(0, 2),
      currentShareSelection: () => ({
        rows: allRows.slice(0, 7),
        periodLabel: "Ranking period",
        valid,
      }),
    };
    share.attach(
      ui,
      {},
      { document: { documentElement: node(), querySelector: () => null } },
    );
    await ui.openShareDialog();
    const toggle = nodes.find((el) => el.dataset.shareScope === "current");
    assert.equal(Boolean(toggle.disabled), !valid);
    if (valid) {
      texts.length = 0;
      toggle.click();
      assert.ok(texts.includes("Ranking period"));
      assert.ok(
        texts.join(" ").includes(l10n.t("share-quote-steady", { count: 7 })),
      );
    }
  }
});

function reportPosterText(data, tr) {
  const { canvas, texts } = captureCanvas();
  share.renderReportShareCard(canvas, data, { tr });
  assert.equal(canvas.width, share.CARD_WIDTH);
  assert.equal(canvas.height, share.CARD_HEIGHT);
  return texts;
}

test("a streak of attachment-only weeks is a recording streak with no research days", () => {
  const report = reportModel.buildPeriodicReport({
    kind: "year",
    now: new Date(2025, 2, 1),
    allRows: [3, 10, 17, 24].map((day) => ({
      timestamp: new Date(2025, 1, day, 12),
      activityType: "add_item",
      itemType: "attachment",
      articleId: day,
    })),
  });
  const tr = (id, args) => l10n.t(id, args);
  const data = share.buildReportShareData({ report, tr });
  assert.equal(data.metrics.activeDays, 0);
  assert.equal(data.rhythm.longestWeekStreak, 4);
  assert.equal(data.quote, tr("share-report-quote-streak", { weeks: 4 }));
  assert.doesNotMatch(data.quote, /reading days|\$days/);
});

test("report poster daily average counts every recorded date including library-only days", () => {
  const added = {
    timestamp: "2025-05-01",
    articleId: 1,
    activityType: "add_item",
  };
  const read = {
    timestamp: "2025-05-02",
    articleId: 1,
    activityType: "open_file",
  };
  const tr = l10n.t;
  for (const kind of ["month", "year"]) {
    for (const allRows of [[added], [added, read]]) {
      const report = reportModel.buildPeriodicReport({
        kind,
        allRows,
        now: new Date(2025, 4, 20),
      });
      const data = share.buildReportShareData({ report, tr });
      const texts = reportPosterText(data, tr);
      const index = texts.indexOf(tr("share-report-avg-per-day"));
      assert.notEqual(index, -1);
      assert.equal(texts[index + 1], "1.0");
      assert.equal(data.metrics.activeDays, allRows.length - 1);
      assert.equal(data.metrics.recordedDays, allRows.length);
      assert.ok(
        texts.includes(
          tr("share-report-card-hero-sub", {
            articles: data.metrics.positiveArticles,
            days: data.metrics.activeDays,
          }),
        ),
      );
    }
  }
});

test("report caption counts all reached levels even when the poster displays three", () => {
  const allRows = Array.from({ length: 14 }, (_, i) => ({
    timestamp: new Date(2026, 2, i + 1),
    activityType: "highlight_annotation",
    articleId: i + 1,
    annotationId: i + 1,
  }));
  const report = reportModel.buildPeriodicReport({
    kind: "month",
    allRows,
    now: new Date(2026, 2, 20),
  });
  const data = share.buildReportShareData({ report, tr: l10n.t });
  assert.equal(report.periodMilestones.length, 4);
  assert.equal(data.milestones.length, 3);
  const caption = l10n.t("share-report-text-milestones", { count: 4 });
  assert.ok(share.buildReportShareText(data, l10n.t).includes(caption));
  const poster = reportPosterText(data, l10n.t);
  assert.ok(poster.includes(caption));
  assert.ok(poster.includes(l10n.t("report-milestone-scope")));
});

test("the recording rhythm quote uses all recorded dates", () => {
  const allRows = Array.from({ length: 14 }, (_, i) => ({
    timestamp: new Date(2026, 2, i + 1),
    activityType: i >= 10 ? "add_item" : "open_file",
    articleId: i + 1,
  }));
  const now = new Date(2026, 2, 20);
  const report = reportModel.buildPeriodicReport({
    kind: "month",
    now,
    allRows,
  });
  assert.equal(report.metrics.activeDays, 10);
  const tr = l10n.t;
  for (const { quote } of [
    share.buildShareCardData({ model, now, allRows, tr }),
    share.buildReportShareData({ report, tr }),
  ])
    assert.equal(quote, tr("share-quote-rhythm", { days: 14 }));
});

test("report posters share only available totals, never the names or sizes of ranked lists", () => {
  const tr = (id, args) => l10n.t(id, args);
  const base = reportModel.buildPeriodicReport({
    kind: "month",
    now: new Date(2025, 4, 20),
    allRows: makeSampleRows(),
  });
  for (const [authors, journals] of [
    [0, 0],
    [12345, 0],
    [undefined, 732],
    [12345, 732],
  ]) {
    const report = {
      ...base,
      metrics: { ...base.metrics, authors, journals },
      focus: {
        authors: [{ name: "PRIVATE AUTHOR" }],
        journals: [{ name: "PRIVATE JOURNAL" }],
      },
    };
    const data = share.buildReportShareData({
      report,
      includeFocusDetails: true,
      tr,
    });
    const texts = reportPosterText(data, tr);
    assert.equal(texts.includes("Authors"), Boolean(authors));
    assert.equal(texts.includes("Journals"), Boolean(journals));
    assert.equal(texts.includes("12,345"), Boolean(authors));
    assert.equal(texts.includes("732"), Boolean(journals));
    assert.doesNotMatch(JSON.stringify([data, texts]), /PRIVATE/);
  }
});

test("renderReportShareCard renders annual and monthly reports across all locales and themes", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const rows = makeSampleRows();
  const relations = [
    {
      libraryId: 1,
      articleId: 100,
      collectionIDs: [10],
      authors: Array.from({ length: 27 }, (_, id) => ({
        id,
        name: "PRIVATE AUTHOR " + id,
      })),
      journal: { id: 2, name: "PRIVATE JOURNAL" },
    },
  ];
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
  };

  const locales = fs
    .readdirSync("addon/locale")
    .filter((name) => fs.existsSync(`addon/locale/${name}/dashboard.ftl`))
    .sort();

  for (const locale of locales) {
    const context = { Zotero: { locale, Prefs: { get: () => locale } } };
    vm.runInNewContext(L10N_SCRIPT, context);
    const local = context.ZoTracerL10nModule.default;
    const tr = (id, args) => local.t(id, args);

    for (const kind of ["year", "month"]) {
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
        const texts = reportPosterText(data, tr);
        const joined = texts.join("\n");
        assert.equal(texts.includes(tr("heatmap-less")), kind === "year");
        assert.equal(texts.includes(tr("heatmap-more")), kind === "year");
        assert.ok(texts.includes(tr("ranking-dimension-authors")));
        assert.ok(texts.includes(tr("ranking-dimension-journals")));
        assert.equal(data.metrics.authors, 27);
        assert.equal(data.metrics.journals, 1);
        assert.doesNotMatch(joined, /PRIVATE/);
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

function researchPoster(data) {
  const { canvas, texts } = captureCanvas();
  share.renderShareCard(canvas, data, { tr: l10n.t });
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1540);
  return texts;
}

test("AI collaboration is a subset of research activity, without names or double counting", () => {
  const paper = (articleId) => ({ libraryId: 1, articleId });
  const rows = [
    { activityType: "open_file", ...paper(1) },
    {
      activityType: "mcp_search",
      client: "codex",
      linkedArticles: [paper(1), paper(2), paper(2)],
    },
    {
      activityType: "mcp_notes",
      client: "local-api",
      agent: "codex",
      ...paper(2),
    },
    { activityType: "mcp_annotations", client: "proxy", ...paper(3) },
    { activityType: "mcp_notes", client: "cursor", ...paper(1) },
  ].map((r, i) => ({ ...r, id: i + 1, timestamp: "2026-02-04 11:05:00" }));
  const options = {
    model,
    allRows: rows,
    currentRows: rows,
    tr: l10n.t,
    now: new Date(2026, 1, 15),
    periodLabel: "Feb 2026",
    range: {
      start: new Date(2026, 1, 1),
      end: new Date(2026, 1, 28, 23, 59),
      period: "month",
    },
  };
  const all = share.buildShareCardData(options);
  assert.equal(all.stats.total, 5);
  assert.equal(all.stats.articles, 3);
  assert.equal(all.stats.ai, 4);
  assert.deepEqual(all.collaboration, { calls: 4, articles: 3, agents: 2 });
  assert.equal(all.rhythm.kind, "heatmap");
  const poster = researchPoster(all);
  assert.ok(poster.includes(l10n.t("share-collaboration")));
  assert.ok(poster.includes(l10n.t("share-agent-count-other", { count: 2 })));
  assert.equal(poster.filter((t) => t === "ZoTracer").length, 1);
  assert.doesNotMatch(
    poster.join(" ") + share.buildShareText(all, l10n.t),
    /codex|cursor|local-api/i,
  );
  const current = share.buildShareCardData({
    ...options,
    rangeMode: "current",
    actor: "ai",
  });
  assert.equal(current.stats.total, 4);
  assert.equal(current.stats.notes, 0);
  assert.equal(current.stats.mcp_notes, 2);
  assert.equal(current.rhythm.kind, "calendar");
  assert.equal(
    current.heatmap.cells.reduce((n, c) => n + c.count, 0),
    4,
  );
  const aiText = researchPoster(current);
  assert.ok(aiText.includes(l10n.t("share-card-hero-current")));
  assert.ok(aiText.includes(l10n.t("share-lifetime-milestones")));
  assert.ok(aiText.includes(l10n.t("share-mcp-notes")));
  assert.ok(!aiText.includes(l10n.t("share-stat-notes")));
  const caption = share.buildShareText(current, l10n.t);
  assert.ok(caption.includes("Feb 2026"));
  assert.ok(caption.includes(l10n.t("actor-ai-title")));
  assert.ok(
    caption.includes(l10n.t("share-ai-summary", { calls: 4, articles: 3 })),
  );
  const human = share.buildShareCardData({
    ...options,
    rangeMode: "current",
    actor: "human",
  });
  assert.equal(human.collaboration, null);
  assert.ok(!researchPoster(human).includes(l10n.t("share-collaboration")));
  assert.equal(human.stats.total, 1);
});

test("research posters show only the top three identified clients, with the full count and an unchanged caption", () => {
  const clients = [
    "proxy",
    "proxy",
    "proxy",
    "proxy",
    "deepseek-harness",
    "codex",
    "cursor",
    "claude-code",
    "cursor",
    "local-api",
    "codex",
    "claude-code",
  ];
  const options = {
    model,
    tr: l10n.t,
    allRows: clients.map((client, i) => ({
      id: i + 1,
      client,
      agent: client === "local-api" ? "codex" : undefined,
      activityType: "mcp_search",
      timestamp: "2026-02-12 08:52:03",
      articleId: 1,
    })),
  };
  const hidden = share.buildShareCardData(options);
  assert.deepEqual(hidden.agentIcons, []);
  const agentImages = new Map(clients.map((id) => [id, { id }]));
  for (const theme of ["forest", "editorial"]) {
    const data = share.buildShareCardData({
      ...options,
      theme,
      showAgentIcons: true,
    });
    assert.deepEqual(data.agentIcons, ["codex", "claude-code", "cursor"]);
    assert.deepEqual(data.collaboration, { calls: 12, articles: 1, agents: 4 });
    assert.equal(
      share.buildShareText(data, l10n.t),
      share.buildShareText(hidden, l10n.t),
    );
    const { canvas, texts, images } = captureCanvas();
    share.renderShareCard(canvas, data, { tr: l10n.t, agentImages });
    assert.ok(texts.includes(l10n.t("share-agent-count-other", { count: 4 })));
    assert.doesNotMatch(texts.join(" "), /codex|claude|cursor|deepseek|proxy/i);
    assert.deepEqual(
      images.map(([image]) => image.id),
      data.agentIcons,
    );
    let right = 64;
    for (const [, x, y, w, h] of images) {
      assert.ok(x > right && x + w < 1016);
      assert.ok(y > 471 && y + h < 559 && w === h);
      right = x + w;
    }
    // An unavailable image must not displace the count or promote fourth place.
    const partial = captureCanvas();
    share.renderShareCard(partial.canvas, data, {
      tr: l10n.t,
      agentImages: new Map([
        ["cursor", { id: "cursor" }],
        ["deepseek-harness", {}],
      ]),
    });
    assert.deepEqual(
      partial.images.map(([image]) => image.id),
      ["cursor"],
    );
    assert.deepEqual(partial.texts, texts);
    assert.deepEqual(researchPoster(data), texts);
  }
});

test("small positive shares stay visible and unknown agents never inflate the source count", () => {
  const allRows = Array.from({ length: 2318 }, (_, i) => ({
    id: i + 1,
    timestamp: "2026-02-12 08:52:03",
    activityType: i < 10 ? "add_note" : i === 10 ? "mcp_search" : "add_item",
    articleId: 2,
  }));
  const data = share.buildShareCardData({
    model,
    allRows,
    now: new Date(2026, 1, 15),
    tr: l10n.t,
  });
  assert.deepEqual(data.collaboration, { calls: 1, articles: 1, agents: 0 });
  const text = researchPoster(data).join(" ");
  assert.match(text, /0\.4%/);
  assert.match(text, /<0\.1%/);
  assert.doesNotMatch(text, /\b0 agents\b/i);
});

test("a blank current selection keeps its own scope and no AI or private details", () => {
  const data = share.buildShareCardData({
    model,
    allRows: makeSampleRows(),
    rangeMode: "current",
    currentRows: [],
    periodLabel: "February",
    tr: l10n.t,
  });
  assert.equal(data.stats.total, 0);
  assert.equal(data.collaboration, null);
  assert.match(share.buildShareText(data, l10n.t), /February/);
  assert.ok(researchPoster(data).includes(l10n.t("share-quote-empty")));
});

test("an all-time card with only AI activity also shows actions rather than manual note edits", () => {
  const data = share.buildShareCardData({
    model,
    now: new Date(2026, 1, 12),
    tr: l10n.t,
    allRows: [
      {
        activityType: "mcp_notes",
        timestamp: "2026-02-01",
        client: "codex",
        articleId: 1,
      },
    ],
  });
  const texts = researchPoster(data);
  assert.equal(data.stats.total, 1);
  assert.equal(data.stats.ai, 1);
  assert.equal(data.stats.notes, 0);
  assert.ok(texts.includes(l10n.t("share-mcp-notes")));
  assert.ok(!texts.includes(l10n.t("share-stat-notes")));
});

test("an opted-in long collection keeps its count and stays out of copied text", () => {
  const data = share.buildShareCardData({
    model,
    allRows: makeSampleRows(),
    now: new Date(2026, 1, 12),
    tr: l10n.t,
    includeTopCollection: true,
    collections: [
      {
        id: 7,
        name: "Private" + "a".repeat(200),
        libraryId: 1,
        parentId: null,
      },
    ],
    relations: [{ libraryId: 1, articleId: 100, collectionIDs: [7] }],
  });
  const tag = researchPoster(data).find((t) => t.includes("Private"));
  assert.match(tag, /…/);
  assert.ok(tag.includes("(" + data.topCollection.total + ")"));
  assert.ok(!share.buildShareText(data, l10n.t).includes("Private"));
});

test("the new connector logos participate in the same top-three ranking across local and MCP calls", () => {
  const clients = ["minimax-code", "workbuddy", "trae"];
  const allRows = [
    "codex",
    "trae",
    "workbuddy",
    "trae",
    "workbuddy",
    "workbuddy",
    "minimax-code",
    "minimax-code",
    "minimax-code",
    "local-api",
  ].map((client, i) => ({
    id: i + 1,
    client,
    agent: client === "local-api" ? "minimax-code" : undefined,
    timestamp: "2026-02-12 08:52:03",
    activityType: "mcp_search",
    articleId: 1,
  }));
  const data = share.buildShareCardData({
    model,
    tr: l10n.t,
    allRows,
    showAgentIcons: true,
  });
  assert.deepEqual(data.agentIcons, clients);
  assert.deepEqual(data.collaboration, { calls: 10, articles: 1, agents: 4 });
  const { canvas, images } = captureCanvas();
  share.renderShareCard(canvas, data, {
    tr: l10n.t,
    agentImages: new Map(clients.map((id) => [id, { id }])),
  });
  assert.deepEqual(
    images.map(([img]) => img.id),
    clients,
  );
});
