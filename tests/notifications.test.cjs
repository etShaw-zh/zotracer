const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");

async function setup() {
  const db = new Connection();
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  const { NotificationRepository } = loadTS("src/modules/db/notifications.ts");
  return { db, repo: new NotificationRepository(db) };
}

test("notifications are inserted once by stable key", async () => {
  const { repo } = await setup();
  assert.equal(
    await repo.add({
      id: "badge:reading:gold",
      kind: "badge",
      payload: { badge: "reading", tier: "gold" },
    }),
    true,
  );
  assert.equal(
    await repo.add({
      id: "badge:reading:gold",
      kind: "badge",
      payload: { badge: "reading", tier: "gold" },
    }),
    false,
  );
  const rows = await repo.list();
  assert.equal(rows.length, 1);
  assert.deepEqual({ ...rows[0].payload }, { badge: "reading", tier: "gold" });
  assert.equal(rows[0].readAt, null);
  assert.equal(await repo.unreadCount(), 1);
});

test("updates can be inserted already read", async () => {
  const { repo } = await setup();
  assert.equal(
    await repo.add({
      id: "rediscover:PAPER001:2026-W49",
      kind: "rediscover",
      createdAt: 100,
      readAt: 100,
    }),
    true,
  );
  const [row] = await repo.list();
  assert.equal(row.readAt, 100);
  assert.equal(await repo.unreadCount(), 0);
});

test("new report indicators are scoped to unread months and years, including issues beyond the inbox page", async () => {
  const { repo } = await setup();
  const year = "report:year:2025";
  const month = "report:month:2025-12";
  await repo.add({ id: year, kind: "report", createdAt: 10 });
  await repo.add({ id: month, kind: "report", createdAt: 20 });
  await repo.add({
    id: "report:month:2025-11",
    kind: "report",
    createdAt: 25,
    readAt: 30,
  });
  await repo.add({ id: "report:week:2025-W45", kind: "report" });
  for (let i = 0; i < 51; i++)
    await repo.add({
      id: "badge:test:" + i,
      kind: "badge",
      createdAt: 100 + i,
    });
  assert.ok(
    (await repo.list({ limit: 50 })).every((item) => item.kind !== "report"),
  );
  assert.deepEqual(await repo.unreadReportIds(), [month, year]);
  await repo.markRead(month);
  assert.deepEqual(await repo.unreadReportIds(), [year]);
  await repo.markAllRead();
  assert.deepEqual(await repo.unreadReportIds(), []);
});

test("unread filters apply before paging and preserve stable order for equal timestamps", async () => {
  const { repo } = await setup();
  for (let n = 0; n < 56; n++)
    await repo.add({
      id: "system:" + String(n).padStart(2, "0"),
      kind: "system",
      createdAt: 120,
      readAt: n < 4 ? null : 200,
    });
  const page = async (options) =>
    Array.from(await repo.list(options), (row) => row.id);
  assert.equal((await page({ limit: 50 })).length, 50);
  assert.deepEqual(await page({ limit: 2, offset: 50 }), [
    "system:05",
    "system:04",
  ]);
  assert.deepEqual(await page({ limit: 2, offset: 2, unreadOnly: true }), [
    "system:01",
    "system:00",
  ]);
  assert.deepEqual(await page({ limit: 2, offset: -1, unreadOnly: true }), [
    "system:03",
    "system:02",
  ]);
});

test("updates are newest first and read state is explicit", async () => {
  const { repo } = await setup();
  await repo.add({
    id: "report:month:2026-11",
    kind: "report",
    createdAt: 100,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
  });
  await repo.add({
    id: "badge:reading:silver",
    kind: "badge",
    createdAt: 200,
  });
  await repo.add({
    id: "rediscover:ABCD1234:2026-12",
    kind: "rediscover",
    createdAt: 300,
  });
  assert.deepEqual(
    (await repo.list()).map((row) => row.id),
    [
      "rediscover:ABCD1234:2026-12",
      "badge:reading:silver",
      "report:month:2026-11",
    ],
  );
  assert.equal(await repo.unreadCount(), 3);
  assert.equal(await repo.markRead("badge:reading:silver", 500), true);
  assert.equal(await repo.markRead("badge:reading:silver", 600), false);
  assert.equal(await repo.unreadCount(), 2);
  await repo.markAllRead(700);
  assert.equal(await repo.unreadCount(), 0);
  const rows = await repo.list({ unreadOnly: true });
  assert.deepEqual(rows, []);
});

test("legacy weekly reports stay on disk without occupying inbox slots, unread counts or delivery slots", async () => {
  const { repo } = await setup();
  const now = +new Date(2026, 11, 12, 14);
  const id = "report:week:2026-W49";
  await repo.add({
    id: "report:month:2026-11",
    kind: "report",
    createdAt: now - 1,
    payload: { kind: "month" },
  });
  await repo.add({ id, kind: "report", createdAt: now });
  assert.equal(await repo.has(id), true);
  assert.equal(await repo.unreadCount(), 1);
  assert.equal(await repo.reviewDue(now), true);
  for (const unreadOnly of [true, false]) {
    const rows = await repo.list({ limit: 1, unreadOnly });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, "report:month:2026-11");
  }
  await repo.markRead("report:month:2026-11", now);
  assert.equal(await repo.unreadCount(), 0);
  assert.deepEqual(await repo.list({ unreadOnly: true }), []);
});

test("pruning removes old read updates and keeps unread ones", async () => {
  const { db, repo } = await setup();
  await repo.add({ id: "system:old", kind: "system", createdAt: 1 });
  await repo.add({ id: "system:new", kind: "system", createdAt: 2 });
  await repo.add({ id: "system:unread", kind: "system", createdAt: 3 });
  await repo.add({
    id: "report:month:2026-10",
    kind: "report",
    createdAt: 4,
  });
  await repo.add({
    id: "report:year:2024",
    kind: "report",
    createdAt: 5,
  });
  const now = Date.now();
  await db.queryAsync(
    "UPDATE notifications SET read_at=? WHERE id IN ('system:old','system:new','report:month:2026-10','report:year:2024')",
    [now],
  );
  await db.queryAsync(
    "UPDATE notifications SET read_at=? WHERE id IN ('system:old','system:new','report:month:2026-10')",
    [now - 100 * 24 * 60 * 60 * 1000],
  );
  await db.queryAsync(
    "UPDATE notifications SET read_at=? WHERE id='report:year:2024'",
    [now - 800 * 24 * 60 * 60 * 1000],
  );
  await repo.prune(now);
  const rows = await repo.list();
  assert.deepEqual(rows.map((row) => row.id).sort(), [
    "report:month:2026-10",
    "system:unread",
  ]);
});

test("a period lookup finds an existing message of the same kind", async () => {
  const { repo } = await setup();
  await repo.add({ id: "rediscover:PAPER001:2026-W49", kind: "rediscover" });
  await repo.add({ id: "report:month:2026-12", kind: "report" });
  assert.equal(await repo.hasPeriod("rediscover", "2026-W49"), true);
  assert.equal(await repo.hasPeriod("rediscover", "2026-W50"), false);
  assert.equal(await repo.hasPeriod("report", "2026-12"), true);
  assert.equal(await repo.hasPeriod("badge", "2026-W49"), false);
  await assert.rejects(() => repo.hasPeriod("other", "2026-W49"));
  await assert.rejects(() => repo.hasPeriod("rediscover", ""));
});

test("every review of a dismissed article is hidden before paging and counting unread", async () => {
  const { db, repo } = await setup();
  const { DismissalRepository } = loadTS("src/modules/db/dismissals.ts");
  await repo.add({
    id: "rediscover:PAPER002:2026-W49",
    kind: "rediscover",
    payload: { articleKey: "PAPER002" },
    createdAt: 1,
  });
  await repo.add({
    id: "rediscover:PAPER001:2026-W49",
    kind: "rediscover",
    payload: { articleKey: "PAPER001" },
  });
  await repo.add({
    id: "rediscover:PAPER001:2026-W50",
    kind: "rediscover",
    payload: { articleKey: "PAPER001" },
  });
  await new DismissalRepository(db).dismiss("PAPER001");
  await repo.markRead("rediscover:PAPER001:2026-W50");
  const rows = await repo.list({ limit: 1 });
  assert.deepEqual(
    rows.map((row) => row.id),
    ["rediscover:PAPER002:2026-W49"],
  );
  assert.equal((await repo.list({ unreadOnly: true })).length, 1);
  assert.equal(await repo.unreadCount(), 1);
  await repo.markRead("rediscover:PAPER002:2026-W49");
  assert.equal(await repo.unreadCount(), 0);
});

test("malformed notification fields are rejected", async () => {
  const { repo } = await setup();
  await assert.rejects(() => repo.add({ id: "bad id", kind: "badge" }));
  await assert.rejects(() => repo.add({ id: "badge:x", kind: "other" }));
  await assert.rejects(() =>
    repo.add({ id: "badge:x", kind: "badge", payload: [] }),
  );
  await assert.rejects(() =>
    repo.add({
      id: "badge:x",
      kind: "badge",
      payload: { text: "x".repeat(5000) },
    }),
  );
  await assert.rejects(() =>
    repo.add({
      id: "badge:x",
      kind: "badge",
      periodStart: "x".repeat(41),
    }),
  );
});

test("scheduled updates keep extra reports quietly and defer reviews until the next local day", async () => {
  const { repo } = await setup();
  const now = +new Date(2026, 11, 12, 14);
  for (const kind of ["badge", "report", "system"])
    await repo.addScheduled({ id: kind, kind, createdAt: now });
  assert.equal(await repo.unreadCount(), 2);
  assert.equal((await repo.list()).length, 3);
  await repo.markAllRead();
  assert.equal(await repo.reviewDue(now), false);
  assert.equal(await repo.reviewDue(+new Date(2026, 11, 13, 0)), true);
});

test("review cooldown lasts four days even after reading", async () => {
  const { repo } = await setup();
  const now = Date.now();
  await repo.add({
    id: "rediscover:A",
    kind: "rediscover",
    createdAt: now,
    readAt: now,
  });
  assert.equal(await repo.reviewDue(now + 4 * 86400000 - 1), false);
  assert.equal(await repo.reviewDue(now + 4 * 86400000), true);
});
