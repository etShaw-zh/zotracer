const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { effectiveReadingRows } = loadTS("src/modules/readingSessions.ts");
const model = require("../src/dashboard/model.mjs").default;

function event(seconds, action = "pageChange", attachmentId = 12) {
  return Object.freeze({
    id: seconds,
    libraryId: 1,
    articleId: 11,
    attachmentId,
    timestamp: new Date(Date.UTC(2026, 1, 1, 12, 0, seconds))
      .toISOString()
      .slice(0, 19),
    type: action === "select" ? "tab" : "file",
    event: action,
    activityType: action === "select" ? "select_tab" : action + "_file",
  });
}

function checkSessions(rows, units) {
  const db = effectiveReadingRows(
    rows.map(({ type, event, ...other }) => ({
      ...other,
      sourceType: type,
      sourceEvent: event,
    })),
  );
  const effective = model.effectiveRows(rows);
  for (const result of [db, effective, model.effectiveRows(effective)]) {
    assert.deepEqual(
      Array.from(result, (r) => r.pageTurnUnits ?? 0),
      units,
    );
  }
  assert.equal(model.summarize(rows).reading, units.length);
  assert.equal(model.summarize(effective).total, units.length);
  return effective;
}

test("page turn bonuses use elapsed minutes, not bursts or calendar boundaries", () => {
  const open = event(0, "open");
  checkSessions(
    [open, ...Array.from({ length: 30 }, (_, i) => event(i + 1))],
    [0],
  );
  checkSessions([event(119), event(60), event(59), open, event(60)], [1]);
  checkSessions([open, event(80), event(120), event(140)], [2]);
  const rows = checkSessions(
    [open, ...[60, 120, 180, 240, 300, 360, 420].map((s) => event(s))],
    [5],
  );
  const [rank] = model.rankArticles(rows);
  assert.equal(rank.count, 1);
  assert.equal(rank.reading, 1);
  assert.equal(rank.focusScore, 1.5);
  assert.equal(open.pageTurnUnits, undefined);
});

test("separate attachments, closing and long gaps reset the bonus clock", () => {
  const rows = checkSessions(
    [
      event(0, "open"),
      event(20, "open", 13),
      event(60),
      event(61, "pageChange", 13),
      event(65, "close"),
      event(70, "select"),
      event(80, "pageChange", 13),
      event(120),
      event(1921),
      event(1981),
    ],
    [1, 1, 0, 1],
  );
  const [rank] = model.rankArticles(rows);
  assert.equal(rank.count, 4);
  assert.equal(rank.focusScore, 4.3);
});

test("all three rankings credit a session once and keep AI calls and coverage unweighted", () => {
  const paper = { libraryId: 1, articleId: 11, articleKey: "PAPER011" };
  const other = { ...paper, articleId: 21, articleKey: "PAPER021" };
  const relations = [paper, other].map((p) => ({
    ...p,
    authors: [{ id: 7, name: "Smith" }],
    journal: { id: 8, name: "Journal" },
  }));
  const rows = model.effectiveRows([
    event(0, "select"),
    event(60),
    event(120),
    {
      ...event(130),
      actor: "ai",
      type: "mcp",
      event: "pages",
      activityType: "mcp_pages",
      linkedArticles: [paper, other, paper],
    },
  ]);
  const articles = model.rankArticles(rows);
  assert.deepEqual(
    articles.map((r) => r.focusScore),
    [2.2, 1],
  );
  for (const kind of ["authors", "journals"]) {
    const [rank] = model.rankEntities(rows, relations, kind);
    assert.equal(rank.count, 2);
    assert.equal(rank.focusScore, 2.2);
    assert.equal(rank.reading, 1);
    assert.equal(rank.ai, 1);
    assert.equal(model.topActivityCoverage(rows, [rank]), 1);
  }
  assert.equal(model.daily(rows)[0].total, 2);
});
