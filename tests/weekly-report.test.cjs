const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
const { previousWeek, previousMonth, previousYear, ensureWeeklyReport } =
  loadTS("src/modules/weeklyReport.ts");

test("previousWeek returns the last complete Monday-to-Sunday week", () => {
  const period = previousWeek(new Date(2026, 11, 11, 12));
  assert.equal(period.startKey, "2026-11-30");
  assert.equal(period.endKey, "2026-12-06");
  assert.equal(period.key, "2026-W49");
  assert.equal(new Date(period.start).getDay(), 1);
  assert.equal(new Date(period.end).getDay(), 1);
  assert.equal(new Date(period.end).getTime() - period.start, 7 * 86400000);
});

test("previousWeek handles Sunday and a year boundary", () => {
  const sunday = previousWeek(new Date(2026, 11, 13, 23));
  assert.equal(sunday.startKey, "2026-11-30");
  assert.equal(sunday.endKey, "2026-12-06");

  const newYear = previousWeek(new Date(2026, 0, 1, 9));
  assert.equal(newYear.startKey, "2025-12-22");
  assert.equal(newYear.endKey, "2025-12-28");
  assert.equal(newYear.key, "2025-W52");
});

test("ensureWeeklyReport skips disabled and empty weeks", async () => {
  let summaries = 0;
  const base = {
    summary: async () => {
      summaries++;
      return { total: 0, activeDays: 0, articles: 0 };
    },
    add: async () => {
      throw new Error("must not add");
    },
    now: new Date(2026, 11, 11, 12),
  };
  assert.equal(
    await ensureWeeklyReport({ ...base, enabled: () => false }),
    false,
  );
  assert.equal(summaries, 0);
  assert.equal(
    await ensureWeeklyReport({ ...base, enabled: () => true }),
    false,
  );
  assert.equal(summaries, 1);
});

test("ensureWeeklyReport stores one issue for a week with activity", async () => {
  const added = [];
  const result = await ensureWeeklyReport({
    enabled: () => true,
    summary: async (from, to) => {
      assert.equal(new Date(from).getDay(), 1);
      assert.ok(to > from);
      return { total: 42, activeDays: 5, articles: 9 };
    },
    add: async (input) => {
      added.push(input);
      return true;
    },
    now: new Date(2026, 11, 11, 12),
  });
  assert.equal(result, true);
  assert.equal(added.length, 1);
  assert.equal(added[0].id, "report:week:2026-W49");
  assert.equal(added[0].periodStart, "2026-11-30");
  assert.equal(added[0].periodEnd, "2026-12-06");
  assert.deepEqual(
    { ...added[0].payload },
    { kind: "week", count: 42, activeDays: 5, articles: 9 },
  );
});

test("previousMonth and previousYear return complete calendar periods", () => {
  const month = previousMonth(new Date(2026, 0, 15, 12));
  assert.equal(month.kind, "month");
  assert.equal(month.key, "2025-12");
  assert.equal(month.startKey, "2025-12-01");
  assert.equal(month.endKey, "2025-12-31");
  assert.equal(new Date(month.end).getMonth(), 0);

  const year = previousYear(new Date(2026, 5, 1, 12));
  assert.equal(year.kind, "year");
  assert.equal(year.key, "2025");
  assert.equal(year.startKey, "2025-01-01");
  assert.equal(year.endKey, "2025-12-31");
  assert.equal(new Date(year.end).getFullYear(), 2026);
});
