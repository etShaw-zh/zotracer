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

test("updates are newest first and read state is explicit", async () => {
  const { repo } = await setup();
  await repo.add({
    id: "report:week:2026-W48",
    kind: "report",
    createdAt: 100,
    periodStart: "2026-11-23",
    periodEnd: "2026-11-29",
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
      "report:week:2026-W48",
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

test("pruning removes old read updates and keeps unread ones", async () => {
  const { db, repo } = await setup();
  await repo.add({ id: "system:old", kind: "system", createdAt: 1 });
  await repo.add({ id: "system:new", kind: "system", createdAt: 2 });
  await repo.add({ id: "system:unread", kind: "system", createdAt: 3 });
  await repo.add({
    id: "report:week:2026-W40",
    kind: "report",
    createdAt: 4,
  });
  await repo.add({
    id: "report:week:2024-W01",
    kind: "report",
    createdAt: 5,
  });
  const now = Date.now();
  await db.queryAsync(
    "UPDATE notifications SET read_at=? WHERE id IN ('system:old','system:new','report:week:2026-W40','report:week:2024-W01')",
    [now],
  );
  await db.queryAsync(
    "UPDATE notifications SET read_at=? WHERE id IN ('system:old','system:new','report:week:2026-W40')",
    [now - 100 * 24 * 60 * 60 * 1000],
  );
  await db.queryAsync(
    "UPDATE notifications SET read_at=? WHERE id='report:week:2024-W01'",
    [now - 800 * 24 * 60 * 60 * 1000],
  );
  await repo.prune(now);
  const rows = await repo.list();
  assert.deepEqual(rows.map((row) => row.id).sort(), [
    "report:week:2026-W40",
    "system:unread",
  ]);
});

test("a period lookup finds an existing message of the same kind", async () => {
  const { repo } = await setup();
  await repo.add({ id: "rediscover:PAPER001:2026-W49", kind: "rediscover" });
  await repo.add({ id: "report:week:2026-W49", kind: "report" });
  assert.equal(await repo.hasPeriod("rediscover", "2026-W49"), true);
  assert.equal(await repo.hasPeriod("rediscover", "2026-W50"), false);
  assert.equal(await repo.hasPeriod("report", "2026-W49"), true);
  assert.equal(await repo.hasPeriod("badge", "2026-W49"), false);
  await assert.rejects(() => repo.hasPeriod("other", "2026-W49"));
  await assert.rejects(() => repo.hasPeriod("rediscover", ""));
});

test("reviews for dismissed articles are hidden from the inbox", async () => {
  const { repo } = await setup();
  await repo.add({
    id: "rediscover:PAPER001:2026-W49",
    kind: "rediscover",
    payload: { articleKey: "PAPER001" },
  });
  await repo.add({
    id: "rediscover:PAPER002:2026-W49",
    kind: "rediscover",
    payload: { articleKey: "PAPER002" },
  });
  const rows = await repo.list({
    excludeArticleKeys: new Set(["PAPER001"]),
  });
  assert.deepEqual(
    rows.map((row) => row.id),
    ["rediscover:PAPER002:2026-W49"],
  );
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
