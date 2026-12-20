const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
const { previousMonth, previousYear, ensureReport } = loadTS(
  "src/modules/periodicReport.ts",
);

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

test("disabled periods, retired weekly reports and empty periods are skipped", async () => {
  let summaries = 0;
  const deps = {
    enabled: () => true,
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
    await ensureReport("year", { ...deps, enabled: () => false }),
    false,
  );
  assert.equal(await ensureReport("week", deps), false);
  assert.equal(summaries, 0);
  assert.equal(await ensureReport("month", deps), false);
  assert.equal(summaries, 1);
});

test("reports include the entire preceding month or year and use a stable key", async () => {
  for (const [kind, key, first, last] of [
    ["month", "2024-02", "2024-02-01", "2024-02-29"],
    ["year", "2023", "2023-01-01", "2023-12-31"],
  ]) {
    const added = [];
    const result = await ensureReport(kind, {
      enabled: () => true,
      summary: async (from, to) => {
        assert.equal(from, +new Date(first + "T00:00:00"));
        assert.equal(to, +new Date(last + "T23:59:59.999"));
        return { total: 42, activeDays: 5, articles: 9 };
      },
      add: async (input) => {
        added.push(input);
        return true;
      },
      now: new Date(2024, 2, 11, 12),
    });
    assert.equal(result, true);
    assert.equal(added.length, 1);
    assert.equal(added[0].id, "report:" + kind + ":" + key);
    assert.equal(added[0].periodStart, first);
    assert.equal(added[0].periodEnd, last);
    assert.deepEqual(
      { ...added[0].payload },
      { kind, count: 42, activeDays: 5, articles: 9 },
    );
  }
});

test("the scheduler checks only the previous year and month", async () => {
  const { DatabaseManager } = loadTS("src/modules/database.ts");
  const manager = DatabaseManager.getInstance();
  const checked = [];
  manager.ensureReportNotification = async (kind) => {
    checked.push(kind);
    return true;
  };
  assert.equal(await manager.ensurePeriodicReportNotifications(), 2);
  assert.deepEqual(checked, ["year", "month"]);
});
