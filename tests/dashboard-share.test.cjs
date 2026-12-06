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

test("encodeQR encodes the ZoTracer repository URL as a valid Version 3 QR matrix", () => {
  const qr = share.encodeQR(share.REPO_URL);
  assert.equal(qr.version, 3);
  assert.equal(qr.size, 29);
  assert.equal(qr.modules.length, 29);
  assert.ok(qr.modules.every((row) => row.length === 29));

  // Verify the three 7x7 finder patterns (outer dark border + 3x3 dark core).
  const checkFinder = (top, left) => {
    for (let dr = 0; dr < 7; dr++) {
      for (let dc = 0; dc < 7; dc++) {
        const expected =
          dr === 0 ||
          dr === 6 ||
          dc === 0 ||
          dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
        assert.equal(
          qr.modules[top + dr][left + dc],
          expected,
          `finder mismatch at (${top + dr}, ${left + dc})`,
        );
      }
    }
  };
  checkFinder(0, 0);
  checkFinder(0, qr.size - 7);
  checkFinder(qr.size - 7, 0);

  // Verify timing patterns on row 6 and column 6.
  for (let i = 8; i < qr.size - 8; i++) {
    assert.equal(qr.modules[6][i], i % 2 === 0);
    assert.equal(qr.modules[i][6], i % 2 === 0);
  }

  // Verify fixed dark module at (4*version + 9, 8).
  assert.equal(qr.modules[4 * qr.version + 9][8], true);

  // Verify format info copies match identically.
  const copy1 = [
    ...[0, 1, 2, 3, 4, 5, 7, 8].map((c) => qr.modules[8][c]),
    ...[7, 5, 4, 3, 2, 1, 0].map((r) => qr.modules[r][8]),
  ];
  const copy2 = [
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => qr.modules[qr.size - 1 - i][8]),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => qr.modules[8][qr.size - 8 + i]),
  ];
  assert.deepEqual(copy1, copy2);
});

test("encodeQR supports shorter and longer URLs across Versions 1-6 and rejects oversized payloads", () => {
  assert.equal(share.encodeQR("ZoTracer").version, 1);
  assert.equal(share.encodeQR("https://zotero.org/").version, 2);
  assert.equal(
    share.encodeQR("https://github.com/etShaw-zh/zotracer/releases/latest")
      .version,
    4,
  );
  assert.throws(() => share.encodeQR("x".repeat(120)), /too long/);
});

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
  assert.equal(allData.url, share.REPO_URL);
  assert.ok(allData.unlockedCount >= 1);
  assert.equal(allData.milestones.length, 9);
  assert.equal(allData.showcaseMilestones.length, 6);
  assert.equal(allData.qr.version, 3);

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

test("buildShareText produces localized caption with repository URL", () => {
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
  assert.ok(text.includes(share.REPO_URL));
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
  assert.ok(emptyText.includes(share.REPO_URL));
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
  assert.ok(text.includes(share.REPO_URL));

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
  assert.ok(drawnTexts.includes(share.REPO_DISPLAY));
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
