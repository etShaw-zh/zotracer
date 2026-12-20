const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const {
  summarizeDays,
  readDayCounts,
  readActivitySummary,
  readEffectiveActivitySummary,
  formatMetric,
  compactNumber,
  exactNumber,
  buildTrend,
  dayKey,
  shiftDay,
  isMetric,
  METRIC_IDS,
} = loadTS("src/modules/activitySummary.ts");
const { effectiveReadingRows } = loadTS("src/modules/readingSessions.ts");

const at = (iso) => new Date(`${iso}T12:00:00`);
// The default locale follows the machine, so compare against the same call.
const compileFallback = (value) =>
  new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

test("day keys use the local calendar day", () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.equal(dayKey(shiftDay(new Date(2026, 2, 1, 8), -1)), "2026-02-28");
});

test("today, the rolling week, the streak and the lifetime totals", () => {
  const summary = summarizeDays(
    [
      { day: "2026-05-10", count: 4 },
      { day: "2026-05-09", count: 2 },
      { day: "2026-05-08", count: 1 },
      { day: "2026-05-05", count: 3 },
      { day: "2026-04-20", count: 9 },
    ],
    at("2026-05-10"),
  );
  assert.equal(summary.today, 4);
  assert.equal(summary.week, 10);
  assert.equal(summary.streak, 3);
  assert.equal(summary.total, 19);
  assert.equal(summary.days, 5);
  assert.equal(summary.lastDay, "2026-05-10");
});

test("a day without activity keeps yesterday's streak alive but a gap ends it", () => {
  const yesterdayOnly = summarizeDays(
    [
      { day: "2026-05-09", count: 1 },
      { day: "2026-05-08", count: 1 },
    ],
    at("2026-05-10"),
  );
  assert.equal(yesterdayOnly.today, 0);
  assert.equal(yesterdayOnly.streak, 2);

  const stale = summarizeDays(
    [
      { day: "2026-05-07", count: 1 },
      { day: "2026-05-06", count: 1 },
    ],
    at("2026-05-10"),
  );
  assert.equal(stale.streak, 0);
  assert.equal(stale.lastDay, "2026-05-07");
  assert.equal(stale.total, 2);
});

test("empty and malformed rows produce a zeroed summary", () => {
  const summary = summarizeDays(
    [
      { day: "not-a-day", count: 5 },
      { day: "2026-05-10", count: 0 },
      { day: "2026-05-10", count: Number.NaN },
      null,
    ],
    at("2026-05-10"),
  );
  assert.equal(summary.today, 0);
  assert.equal(summary.week, 0);
  assert.equal(summary.streak, 0);
  assert.equal(summary.total, 0);
  assert.equal(summary.days, 0);
  assert.equal(summary.lastDay, null);
});

test("future-dated rows are ignored by every metric", () => {
  const summary = summarizeDays(
    [{ day: "2026-05-20", count: 3 }],
    at("2026-05-10"),
  );
  assert.equal(summary.today, 0);
  assert.equal(summary.total, 0);
  assert.equal(summary.days, 0);
  assert.equal(summary.lastDay, null);
});

test("the seven-day window excludes older rows", () => {
  const summary = summarizeDays(
    [
      { day: "2026-05-10", count: 1 },
      { day: "2026-05-04", count: 1 },
      { day: "2026-05-03", count: 50 },
    ],
    at("2026-05-10"),
  );
  assert.equal(summary.week, 2);
  assert.equal(summary.total, 52);
});

test("duplicate day rows are summed rather than overwritten", () => {
  const summary = summarizeDays(
    [
      { day: "2026-05-10", count: 2 },
      { day: "2026-05-10", count: 3 },
    ],
    at("2026-05-10"),
  );
  assert.equal(summary.today, 5);
  assert.equal(summary.total, 5);
  assert.equal(summary.days, 1);
});

test("day counts query only visible activities and groups by local day", async () => {
  const calls = [];
  const db = {
    async queryAsync(sql, params) {
      assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
      calls.push({ sql, params });
      if (sql.includes("AS packed")) return [];
      return [
        { day: "2026-05-10", count: 4 },
        { day: "2026-05-09", count: 2 },
        { day: "2026-05-08", count: 1 },
      ];
    },
  };
  const rows = await readDayCounts(db, 2, [], at("2026-05-10"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].day, "2026-05-10");
  assert.equal(rows[0].count, 4);
  assert.match(calls[0].sql, /substr\(a\.timestamp, 1, 10\)/);
  assert.match(calls[0].sql, /visible = 1/);
  assert.equal(calls[0].params[0], "2026-05-10 12:00:00");
});

test("feed libraries can be excluded from the status totals", async () => {
  const calls = [];
  const db = {
    async queryAsync(sql, params) {
      assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
      calls.push({ sql, params });
      if (sql.includes("AS packed")) return [];
      return [{ day: "2026-05-10", count: 2 }];
    },
  };
  const summary = await readActivitySummary(db, at("2026-05-10"), [4, 5, 4]);
  assert.equal(summary.today, 2);
  assert.match(calls[0].sql, /LEFT JOIN items p/);
  assert.match(calls[0].sql, /IS NULL/);
  assert.match(calls[0].sql, /NOT IN \(\?,\?\)/);
  assert.deepEqual(Array.from(calls[0].params).slice(2), [4, 5]);
});

test("readActivitySummary combines the query and the day arithmetic", async () => {
  const summary = await readActivitySummary(
    {
      async queryAsync(sql) {
        assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
        if (sql.includes("AS packed")) return [];
        return [{ day: "2026-05-10", count: 1 }];
      },
    },
    at("2026-05-10"),
  );
  assert.equal(summary.today, 1);
  assert.equal(summary.week, 1);
  assert.equal(summary.streak, 1);
  assert.equal(summary.total, 1);
  assert.equal(summary.days, 1);
});

test("every metric maps to its own number", () => {
  const summary = {
    today: 6,
    week: 9,
    streak: 12,
    total: 480,
    days: 64,
    lastDay: "2026-05-10",
  };
  assert.equal(formatMetric(summary, "today"), "6");
  assert.equal(formatMetric(summary, "week"), "9");
  assert.equal(formatMetric(summary, "streak"), "12");
  assert.equal(formatMetric(summary, "total"), "480");
  assert.equal(formatMetric(summary, "days"), "64");
});

test("counts compact the way the dashboard does", () => {
  assert.equal(compactNumber(106, "zh-CN"), "106");
  assert.equal(compactNumber(27556, "zh-CN"), "2.8万");
  assert.equal(compactNumber(27556, "en-US"), "27.6K");
  assert.equal(compactNumber(0, "en-US"), "0");
  assert.equal(compactNumber(Number.NaN, "en-US"), "0");
});

test("the exact formatting keeps the full figure for tooltips", () => {
  assert.equal(exactNumber(27556, "en-US"), "27,556");
  assert.equal(exactNumber(27556, "zh-CN"), "27,556");
  assert.equal(exactNumber(106, "en-US"), "106");
  assert.equal(exactNumber(Number.NaN, "en-US"), "0");
});

test("the daily trend keeps one bucket per day and fills quiet days", () => {
  const now = new Date(2026, 4, 10, 12);
  const points = buildTrend(
    [
      { day: "2026-05-10", count: 4 },
      { day: "2026-05-08", count: 2 },
    ],
    "day",
    now,
  );
  assert.equal(points.length, 14);
  assert.equal(points.at(-1).key, "2026-05-10");
  assert.equal(points.at(-1).count, 4);
  assert.equal(points.at(-2).count, 0);
  assert.equal(points.at(-3).count, 2);
});

test("the pill formats its metric through the compact helper", () => {
  const summary = {
    today: 106,
    week: 9,
    streak: 12,
    total: 27556,
    days: 64,
    lastDay: "2026-05-10",
  };
  assert.equal(formatMetric(summary, "today", "zh-CN"), "106");
  assert.equal(formatMetric(summary, "total", "zh-CN"), "2.8万");
  assert.equal(formatMetric(summary, "total"), compileFallback(summary.total));
});

test("only known metric ids are accepted", () => {
  assert.deepEqual(
    [...METRIC_IDS],
    ["today", "week", "month", "streak", "total", "days"],
  );
  for (const id of METRIC_IDS) assert.equal(isMetric(id), true);
  for (const id of ["week ", "none", "", null, undefined, 3, {}])
    assert.equal(isMetric(id), false);
});

test("reading sessions collapse open, select, page turns and close", () => {
  const rows = [
    {
      id: 1,
      sourceType: "tab",
      sourceEvent: "select",
      timestamp: "2026-05-10 10:00:00",
      attachmentId: 7,
    },
    {
      id: 2,
      sourceType: "file",
      sourceEvent: "open",
      timestamp: "2026-05-10 10:00:01",
      attachmentId: 7,
    },
    {
      id: 3,
      sourceType: "file",
      sourceEvent: "pageChange",
      timestamp: "2026-05-10 10:05:00",
      attachmentId: 7,
    },
    {
      id: 4,
      sourceType: "tab",
      sourceEvent: "close",
      timestamp: "2026-05-10 10:10:00",
      attachmentId: 7,
    },
    {
      id: 5,
      sourceType: "tab",
      sourceEvent: "select",
      timestamp: "2026-05-10 10:11:00",
      attachmentId: 7,
    },
  ];
  assert.deepEqual(
    Array.from(effectiveReadingRows(rows), (row) => row.id),
    [1, 5],
  );
});

test("a tab switch without an attachment still counts as one session", () => {
  const rows = [
    {
      id: 1,
      sourceType: "tab",
      sourceEvent: "select",
      timestamp: "2026-05-10 10:00:00",
      attachmentId: 7,
    },
    {
      id: 2,
      sourceType: "tab",
      sourceEvent: "select",
      timestamp: "2026-05-10 10:02:00",
      attachmentId: 8,
    },
    {
      id: 3,
      sourceType: "tab",
      sourceEvent: "select",
      timestamp: "2026-05-10 10:04:00",
      attachmentId: 7,
    },
  ];
  assert.deepEqual(
    Array.from(effectiveReadingRows(rows), (row) => row.id),
    [1, 2],
  );
});

test("effective status summary merges sessions with non-reading day counts", async () => {
  const calls = [];
  const db = {
    async queryAsync(sql) {
      assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
      calls.push(sql);
      if (sql.includes("GROUP BY day") && sql.includes("NOT"))
        return [{ day: "2026-05-10", count: 3 }];
      if (sql.includes("sourceType"))
        return [
          {
            id: 1,
            timestamp: "2026-05-10 10:00:00",
            sourceType: "tab",
            sourceEvent: "select",
            attachmentId: 7,
          },
          {
            id: 2,
            timestamp: "2026-05-10 10:00:01",
            sourceType: "file",
            sourceEvent: "open",
            attachmentId: 7,
          },
          {
            id: 3,
            timestamp: "2026-05-10 10:05:00",
            sourceType: "file",
            sourceEvent: "pageChange",
            attachmentId: 7,
          },
        ].map((row) => ({ packed: JSON.stringify(row) }));
      return [];
    },
  };
  const summary = await readEffectiveActivitySummary(db, at("2026-05-10"));
  assert.equal(summary.today, 4);
  assert.equal(calls.length, 2);
});

test("status cache reuses days, refreshes after writes and changes feed scope", async () => {
  const { ActivitySummaryCache } = loadTS("src/modules/activitySummary.ts");
  const cache = new ActivitySummaryCache();
  let calls = 0,
    count = 2;
  const db = {
    async queryAsync(sql, params) {
      assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
      calls++;
      return sql.includes("GROUP BY day") ? [{ day: "2026-05-10", count }] : [];
    },
  };
  const now = at("2026-05-10");
  assert.equal((await cache.read(db, now, [])).today, 2);
  await cache.read(db, now, []);
  assert.equal(calls, 2);
  count = 4;
  cache.invalidate();
  assert.equal((await cache.read(db, now, [])).today, 4);
  assert.equal((await cache.read(db, at("2026-05-11"), [])).today, 0);
  await cache.read(db, now, [4]);
  assert.equal(calls, 6);
});
