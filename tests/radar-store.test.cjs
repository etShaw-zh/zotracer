const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");

const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
const { RadarRepository } = loadTS("src/modules/db/radar.ts");
const { radarDefaults } = loadTS("src/modules/radarTypes.ts");
const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
const { NotificationRepository } = loadTS("src/modules/db/notifications.ts");
const plain = (x) => JSON.parse(JSON.stringify(x));
const now = +new Date(2026, 5, 15, 10);
const day = 86400000;

async function setup() {
  const db = new Connection();
  await initializeDatabase(db);
  return {
    db,
    repo: new RadarRepository(db),
    notifications: new NotificationRepository(db),
  };
}

function entry(id) {
  return {
    id,
    paper: {
      libraryId: 7,
      key: id,
      itemId: 10,
      title: "Research " + id,
      authors: ["Smith"],
      journal: "Journal",
      doi: "",
      url: "",
      date: "",
      addedAt: now,
      abstract: "Paper abstract",
      tags: [],
      collections: [],
      sources: ["Feed"],
    },
    tier: "priority",
    matches: ["topic"],
    references: [],
  };
}
const sample = (id = "daily-2026-06-15", extra = {}) => ({
  id,
  createdAt: now,
  day: "2026-06-15",
  scheduled: true,
  feedCount: 2,
  total: 7,
  eligible: 4,
  failed: [],
  profile: { core: ["Topic"], recent: [], emerging: [] },
  shortlist: [entry("one"), entry("two"), entry("three")],
  items: [entry("one")],
  aiStatus: "local",
  ...extra,
});

test("radar adds tables once with a backup, keeping the base version and manual insight history", async () => {
  const { db } = await setup();
  for (const table of [
    "radar_recommendations",
    "radar_runs",
    "radar_profiles",
    "radar_sources",
    "radar_feedback",
  ])
    await db.queryAsync("DROP TABLE " + table);
  await db.queryAsync(
    "DELETE FROM feature_migrations WHERE id='2026-12-literature-radar'",
  );
  await db.queryAsync("INSERT INTO insight_runs VALUES ('previous',1000,'{}')");
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  assert.equal(
    (await db.queryAsync("SELECT MAX(version) v FROM schema_migrations"))[0].v,
    6,
  );
  assert.equal(
    (await db.queryAsync("SELECT id FROM insight_runs"))[0].id,
    "previous",
  );
  assert.deepEqual(
    plain(await new RadarRepository(db).settings()),
    plain(radarDefaults),
  );
});

test("a scheduled issue, cursor updates, duplicate protection and notification commit together", async () => {
  const { db, repo, notifications } = await setup();
  const settings = {
    ...radarDefaults,
    frequency: "weekdays",
    enabledAt: now - 1,
    feedIds: [7, 8],
    pinned: ["Topic"],
  };
  await repo.saveSettings({ ...settings, apiKey: "PRIVATE" });
  const run = sample();
  db.sqlite.exec(
    "CREATE TRIGGER fail_update BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'storage failure'); END",
  );
  await assert.rejects(
    repo.save(run, { 7: now, 8: now }, true),
    /storage failure/,
  );
  assert.equal(await repo.get(run.id), null);
  assert.equal(await repo.lastScheduled(), "");
  assert.deepEqual(plain(await repo.context()), {
    cursors: {},
    seen: [],
    votes: [],
    useful: [],
    feedback: {},
    lastScheduled: "",
  });
  db.sqlite.exec("DROP TRIGGER fail_update");
  await repo.save(run, { 7: now, 8: now }, true);
  await repo.save(run, { 7: now + 1 }, true);
  await repo.save(sample("other"), { 7: now + 2 }, true);
  const context = await repo.context();
  assert.equal(context.lastScheduled, run.day);
  assert.deepEqual(plain(context.cursors), { 7: now, 8: now });
  assert.deepEqual([...context.seen], ["one"]);
  assert.deepEqual(plain(await repo.settings()), plain(settings));
  assert.equal((await repo.list(10, 0)).length, 1);
  assert.equal((await repo.list(10, 0))[0].count, 1);
  assert.deepEqual(plain(await repo.get(run.id)), run);
  const messages = await notifications.list();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, "radar:" + run.id);
  assert.deepEqual({ ...messages[0].payload }, { runId: run.id, count: 1 });
  assert.equal(messages[0].kind, "radar");
  assert.equal(messages[0].readAt, null);
  assert.doesNotMatch(
    (await db.queryAsync("SELECT settings_json FROM radar_profiles"))[0]
      .settings_json,
    /PRIVATE/,
  );
});

test("database import never transfers radar consent, preferences, deliveries or feed state", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radar-store-"));
  const file = path.join(dir, "source.sqlite");
  try {
    const source = await setup();
    const target = await setup();
    await source.repo.saveSettings({
      ...radarDefaults,
      frequency: "daily",
      mode: "auto",
      enabledAt: now,
      approvedEndpoint: "https://example.org",
      approvedModel: "example",
      approvedProvider: "test",
    });
    await source.repo.save(sample(), { 7: now }, true);
    await source.repo.feedback(sample().id, "one", "useful");
    const mine = { ...radarDefaults, pinned: ["my topic"] };
    await target.repo.saveSettings(mine);
    const transfer = loadTS("src/modules/db/transfer.ts", { URL });
    await transfer.exportDatabase(source.db, file);
    await transfer.importDatabase(target.db, file);
    assert.deepEqual(plain(await target.repo.settings()), plain(mine));
    assert.deepEqual(plain(await target.repo.context()), {
      cursors: {},
      seen: [],
      votes: [],
      useful: [],
      feedback: {},
      lastScheduled: "",
    });
    assert.equal((await target.repo.list()).length, 0);
    assert.equal(await target.notifications.unreadCount(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("daily rescans keep a single issue, previous picks and inbox read state even with a full notification quota", async () => {
  const { repo, notifications } = await setup();
  for (const id of ["system:1", "system:2"])
    await notifications.add({ id, kind: "system", createdAt: now });
  const id = "daily-2026-06-15";
  const manual = sample(id, { scheduled: false });
  await repo.save(manual, { 7: now }, false);
  assert.equal((await repo.list())[0].unread, false);
  const scheduled = sample(id, { createdAt: now + 1, items: [entry("two")] });
  await repo.save(scheduled, { 7: now + 1 }, true);
  await repo.save(sample(id, { createdAt: now + 2 }), { 7: now + 2 }, true);
  assert.deepEqual(plain(await repo.get(id)), scheduled);
  assert.equal((await repo.list())[0].unread, true);
  assert.equal(await notifications.unreadCount(), 3);
  await notifications.markRead("radar:" + id, now + 10);
  assert.equal((await repo.list())[0].unread, false);
  const next = {
    ...manual,
    createdAt: now + 11,
    items: [entry("two"), entry("three")],
  };
  await repo.save(next, { 7: now + 11 }, false);
  assert.deepEqual(plain(await repo.get(id)), next);
  assert.equal((await repo.list()).length, 1);
  assert.equal((await repo.list())[0].unread, false);
  assert.deepEqual([...(await repo.context()).seen].sort(), [
    "one",
    "three",
    "two",
  ]);
  const messages = (await notifications.list()).filter(
    (m) => m.kind === "radar",
  );
  assert.equal(messages.length, 1);
  assert.equal(messages[0].readAt, now + 10);
  assert.equal(messages[0].payload.count, 2);
  await notifications.prune(now + 100 * day);
  assert.equal((await repo.list())[0].unread, false);
});

test("a scheduled digest leaves the normal notification allowance available", async () => {
  const { repo, notifications } = await setup();
  await repo.save(sample(), { 7: now }, true);
  for (const id of ["badge:one", "badge:two"])
    await notifications.addScheduled({ kind: "badge", id, createdAt: now + 1 });
  assert.equal(await notifications.unreadCount(), 3);
});

test("quiet and notified issues have independent unread status and marking all radar issues excludes other updates", async () => {
  const { repo, notifications } = await setup();
  const add = async (date, notify, items = [entry("one")]) => {
    const dateKey = "2026-06-" + date;
    const id = "daily-" + dateKey;
    await repo.save(
      sample(id, { day: dateKey, createdAt: now + (date - 15) * day, items }),
      {},
      notify,
    );
    return id;
  };
  await notifications.add({ id: "system:1", kind: "system", createdAt: now });
  const quiet = await add(15, false);
  const loud = await add(16, true);
  await add(17, false, []);
  const statuses = async () => plain(await repo.list()).map((r) => r.unread);
  assert.deepEqual(await statuses(), [false, true, true]);
  await repo.markRead(quiet);
  assert.deepEqual(await statuses(), [false, true, false]);
  await repo.markRead(loud);
  assert.deepEqual(await statuses(), [false, false, false]);
  assert.equal(await notifications.unreadCount(), 1);
  await add(18, false);
  await add(19, true);
  await repo.markRead();
  assert.ok(!(await statuses()).some(Boolean));
  assert.equal(await notifications.unreadCount(), 1);
  await add(20, true);
  await notifications.markAllRead();
  assert.ok(!(await statuses()).some(Boolean));
});

test("manual runs do not block schedules, failed sources retain their cursors, pages stay in chronological order", async () => {
  const { repo, notifications } = await setup();
  await repo.save(
    sample("daily-2026-06-16", { day: "2026-06-16", scheduled: false }),
    { 7: now, 8: now },
    false,
  );
  assert.equal(await repo.lastScheduled(), "");
  await repo.save(
    sample("daily-2026-06-15", {
      createdAt: now + 60000,
      failed: [8],
      items: [],
      shortlist: [],
      total: 0,
      eligible: 0,
    }),
    { 7: now + 60000, 8: now + 60000 },
    false,
  );
  await repo.save(
    sample("daily-2026-06-17", {
      day: "2026-06-17",
      createdAt: now + 70000,
      scheduled: false,
    }),
    { 7: now - 1 },
    false,
  );
  assert.deepEqual(plain((await repo.context()).cursors), {
    7: now + 60000,
    8: now,
  });
  assert.equal((await repo.list(1, 0))[0].id, "daily-2026-06-17");
  assert.equal((await repo.list(1, 1))[0].id, "daily-2026-06-16");
  assert.equal((await repo.list(1, 2))[0].id, "daily-2026-06-15");
  assert.equal((await repo.list(1, 3)).length, 0);
  assert.equal(await notifications.unreadCount(), 0);
  assert.equal(await repo.lastScheduled(), "2026-06-15");
});

test("AI re-ranking keeps displayed identities, accepts feedback only on this issue and removes just its linked delivery", async () => {
  const { repo, notifications } = await setup();
  const run = sample();
  await repo.save(run, { 7: now }, true);
  await assert.rejects(repo.feedback(run.id, "unknown", "dismiss"));
  await assert.rejects(repo.feedback(run.id, "one", "invalid"));
  await repo.feedback(run.id, "three", "dismiss");
  await repo.feedback(run.id, "one", "useful");
  const enriched = { ...run, items: [entry("two")], aiStatus: "done" };
  await repo.update(enriched);
  const info = await repo.context();
  assert.deepEqual([...info.seen].sort(), ["one", "three", "two"]);
  assert.deepEqual(plain(info.useful), [entry("one").paper]);
  assert.deepEqual(
    { ...(await repo.feedbackMap()) },
    { one: "useful", three: "dismiss" },
  );
  assert.equal((await repo.list(1, 0))[0].aiStatus, "done");
  assert.deepEqual(plain(await repo.get(run.id)), enriched);
  await repo.feedback(run.id, "three", null);
  assert.deepEqual({ ...(await repo.feedbackMap()) }, { one: "useful" });
  await repo.feedback(run.id, "three", "dismiss");
  await notifications.add({ id: "system:other", kind: "system" });
  await repo.remove(run.id);
  assert.equal((await repo.list(1, 0)).length, 0);
  assert.equal(await repo.get(run.id), null);
  assert.deepEqual(
    (await notifications.list()).map((m) => m.id),
    ["system:other"],
  );
  assert.equal(await repo.lastScheduled(), run.day);
  const after = await repo.context();
  assert.deepEqual(plain(after.cursors), { 7: now });
  assert.ok(!after.seen.includes("two"));
  assert.ok(after.seen.includes("three"));
  assert.deepEqual(plain(after.useful), [entry("one").paper]);
  await assert.rejects(repo.update(enriched));
  assert.equal(await repo.get(run.id), null);
});

test("similarity feedback has one reversible choice per paper and preserves the original positive paper", async (t) => {
  const { repo, db } = await setup();
  t.after(() => db.closeDatabase());
  const run = sample();
  const { id, paper } = run.items[0];
  await repo.save(run, {}, false);
  await repo.feedback(run.id, id, "more", now);
  const more = await repo.context();
  assert.deepEqual(plain(more.feedback), { one: "more" });
  assert.deepEqual(plain(more.votes), [{ paper, at: now, value: "more" }]);
  assert.deepEqual(plain(more.useful), [paper]);
  assert.deepEqual(plain(await repo.usefulPapers()), [paper]);
  assert.equal(
    (await db.queryAsync("SELECT value FROM radar_feedback"))[0].value,
    "useful",
  );
  await repo.feedback(run.id, id, "less", now + day);
  const less = await repo.context();
  assert.deepEqual(plain(less.feedback), { one: "less" });
  assert.deepEqual(plain(less.useful), []);
  assert.deepEqual(plain(await repo.usefulPapers()), []);
  assert.equal(less.votes.length, 1);
  assert.equal(less.votes[0].value, "less");
  assert.equal(less.votes[0].at, now + day);
  assert.equal(less.votes[0].paper.title, paper.title);
  assert.equal(less.votes[0].paper.abstract, "");
  await repo.feedback(run.id, id, "useful", now + 2 * day);
  assert.deepEqual(plain(await repo.profileFeedback()), [
    { paper, at: now + 2 * day },
  ]);
  assert.deepEqual(plain(await repo.feedbackMap()), { one: "useful" });
  await repo.feedback(run.id, id, "dismiss");
  assert.deepEqual(plain(await repo.profileFeedback()), []);
  assert.deepEqual(plain(await repo.feedbackMap()), { one: "dismiss" });
  await repo.feedback(run.id, id, "less");
  await repo.feedback(run.id, id, null);
  assert.deepEqual(plain(await repo.feedbackMap()), {});
  assert.deepEqual(plain(await repo.profileFeedback()), []);
  assert.deepEqual(plain(await repo.get(run.id)), run);
});

test("legacy votes and similarity choices share a timeline while a plain dismissal is never a topic vote", async (t) => {
  const { repo, db } = await setup();
  t.after(() => db.closeDatabase());
  const legacy = entry("legacy").paper;
  await db.queryAsync(
    "INSERT INTO radar_feedback (entry_id,value,paper_json,updated_at) VALUES ('legacy','useful',?,?),('hidden','dismiss',NULL,?)",
    [JSON.stringify(legacy), now - day, now + day],
  );
  const run = sample();
  await repo.save(run, {}, false);
  await repo.feedback(run.id, "one", "more", now);
  await repo.feedback(run.id, "two", "less", now + day);
  const context = await repo.context();
  assert.deepEqual(plain(context.feedback), {
    legacy: "useful",
    hidden: "dismiss",
    one: "more",
    two: "less",
  });
  assert.deepEqual(plain(context.votes.map((vote) => vote.paper.key)), [
    "two",
    "one",
    "legacy",
  ]);
  assert.deepEqual(plain(context.useful), [run.items[0].paper, legacy]);
  assert.deepEqual(plain(await repo.profileFeedback()), plain(context.votes));
});

test("less preserves DOI suppression after issue deletion without storing the abstract or link", async (t) => {
  const { repo, db } = await setup();
  t.after(() => db.closeDatabase());
  const item = entry("doi:10.1234/one");
  item.paper.doi = "10.1234/one";
  item.paper.url = "https://example.test/article";
  const run = sample(undefined, { items: [item] });
  await repo.save(run, {}, false);
  await repo.feedback(run.id, item.id, "less", now);
  await repo.remove(run.id);
  const [row] = await db.queryAsync(
    "SELECT value,paper_json FROM radar_feedback",
  );
  assert.equal(row.value, "dismiss");
  assert.doesNotMatch(row.paper_json, /Paper abstract|example\.test/);
  const context = await repo.context();
  assert.equal(context.seen.includes(item.id), true);
  assert.ok(context.seen.some((id) => id.startsWith("fallback:title:")));
  assert.equal(context.votes[0].paper.doi, item.paper.doi);
  assert.equal(context.votes[0].paper.authors[0], item.paper.authors[0]);
  assert.equal(context.votes[0].value, "less");
});

test("radar aggregates one year of personal article evidence, excluding noisy, private, deleted and cross-library events", async () => {
  const { db, repo } = await setup();
  const activities = new ActivityRepository(db, hash);
  const record = async (key, ago, type, event, subject = {}, libraryID = 4) => {
    const article = {
      key,
      libraryID,
      itemType: "journalArticle",
      article: {},
      title: "Title " + key,
    };
    const item = {
      key: "file-" + key,
      libraryID,
      itemType: "attachment",
      parentKey: key,
      ...subject,
    };
    return activities.record({
      event,
      sourceType: type,
      sourceID: item.key,
      timestamp: now - ago * day,
      article,
      subject: item,
    });
  };
  await record("main", 4, "file", "open");
  await record("main", 4, "file", "pageChange");
  await record("main", 3, "tab", "select");
  await record("main", 3, "item", "add", {
    key: "highlight",
    itemType: "annotation",
    body: "Private text",
  });
  await record("main", 3, "item", "add", {
    key: "edited",
    itemType: "annotation",
    body: "Text",
  });
  await record("main", 2, "item", "modify", {
    key: "edited",
    itemType: "annotation",
    comment: "Private reaction",
  });
  await record("main", 2, "item", "add", {
    key: "note",
    itemType: "note",
    body: "First version",
  });
  await record("main", 1, "item", "modify", {
    key: "note",
    itemType: "note",
    body: "Second version",
  });
  await record("main", 0, "file", "close");
  await record("main", 0, "item", "modify", {
    key: "note",
    itemType: "note",
    body: "Second version",
    tags: [{ tag: "metadata" }],
  });
  await record("main", 0, "file", "open", {}, 9);
  await record("synced", 1, "item", "add", { itemType: "journalArticle" });
  await record("feed", 1, "file", "open", {}, 9);
  await record("hidden", 1, "tab", "select");
  await record("group", 1, "tab", "select");
  await record("private", 1, "file", "open");
  await record("old", 400, "file", "open");
  await record("future", -1, "file", "open");
  await record("trashed", 1, "file", "open", { trashed: true });
  await record("deleted", 1, "file", "open");
  await db.queryAsync(
    "UPDATE items SET deleted_at=1 WHERE zotero_key='deleted'",
  );
  await db.queryAsync(
    "UPDATE activities SET visible=0 WHERE source_id='file-hidden'",
  );
  await db.queryAsync(
    "UPDATE activities SET details_json=json_set(details_json,'$.attribution','shared-unattributed') WHERE source_id='file-group'",
  );
  const rows = await repo.signals(
    4,
    JSON.stringify(["library:4:key:private"]),
    now,
  );
  assert.deepEqual(plain(rows), [
    {
      key: "main",
      libraryId: 4,
      days: 4,
      lastAt: now - day,
      opens: 2,
      notes: 1,
      highlights: 1,
      comments: 1,
    },
  ]);
  assert.doesNotMatch(JSON.stringify(rows), /Private|Title|version/);
  await assert.rejects(repo.signals(-1, "", now));
});

test("radar uses the session start across midnight and respects a close or a gap", async () => {
  const { repo, db } = await setup();
  const activities = new ActivityRepository(db, hash);
  const article = {
    key: "PAPER001",
    libraryID: 1,
    localID: 1,
    itemType: "journalArticle",
    article: {},
  };
  const subject = {
    key: "FILE0001",
    libraryID: 1,
    localID: 2,
    itemType: "attachment",
    parentKey: article.key,
  };
  const record = (event, date) =>
    activities.record({
      article,
      subject,
      event,
      sourceType: "file",
      sourceID: "2",
      timestamp: +new Date(date),
    });
  const start = "2026-06-13T23:55:00";
  await record("open", start);
  await record("pageChange", "2026-06-14T00:05:00");
  const [single] = await repo.signals(1, "", now);
  assert.equal(single.opens, 1);
  assert.equal(single.days, 1);
  assert.equal(single.lastAt, +new Date(start));
  await record("close", "2026-06-14T00:06:00");
  await record("open", "2026-06-14T00:07:00");
  const [reopened] = await repo.signals(1, "", now);
  assert.equal(reopened.opens, 2);
  assert.equal(reopened.days, 2);
  await record("pageChange", "2026-06-14T00:07:59");
  await record("pageChange", "2026-06-14T00:08:00");
  await record("pageChange", "2026-06-14T00:09:00");
  await record("close", "2026-06-14T00:09:15");
  await record("open", "2026-06-14T02:00:00");
  await record("pageChange", "2026-06-14T02:01:00");
  const [profile] = await repo.profileActivity(1, "", now);
  // A session crossing midnight belongs to its start day. Reopening a
  // paper never stacks the same day's bonuses or changes the reading days.
  assert.deepEqual(plain(profile.pageTurnUnitsByDay), {
    "2026-06-13": 1,
    "2026-06-14": 2,
  });
  assert.equal(profile.opens, 2);
  assert.equal(profile.days, 2);
  assert.deepEqual(plain(profile.readingDays), ["2026-06-13", "2026-06-14"]);
  const [direct] = await repo.signals(1, "", now);
  assert.equal(direct.opens, 2);
  assert.equal(direct.pageTurnUnitsByDay, undefined);
  await db.closeDatabase();
});

test("previous DOI recommendations also suppress a later title-only copy without blocking other DOIs", async () => {
  const { repo, db } = await setup();
  const { rankRadar } = loadTS("src/modules/radarEngine.ts");
  const e = entry("doi:10.1234/example");
  e.paper.doi = "10.1234/example";
  const run = sample(undefined, { items: [e], shortlist: [e] });
  const eligible = async (doi) => {
    const ctx = await repo.context();
    return rankRadar(
      {
        candidates: [{ ...e.paper, doi, key: "COPY", itemId: 20 }],
        library: [],
      },
      [],
      radarDefaults,
      new Set(ctx.seen),
      ctx.useful,
      now,
    ).eligible;
  };
  await repo.save(run, {}, false);
  assert.equal(await eligible(""), 0);
  assert.equal(await eligible("10.1234/different"), 1);
  // Simulate a retained issue created before secondary identities were stored.
  await db.queryAsync(
    "DELETE FROM radar_recommendations WHERE entry_id GLOB 'fallback:*'",
  );
  assert.equal(await eligible(""), 0);
  assert.equal(await eligible("10.1234/different"), 1);
  await repo.feedback(run.id, e.id, "dismiss");
  assert.equal(await eligible(""), 0);
  await repo.remove(run.id);
  assert.equal(await eligible(""), 0);
  assert.equal(await eligible("10.1234/different"), 1);
  assert.doesNotMatch(
    (await db.queryAsync("SELECT paper_json FROM radar_feedback"))[0]
      .paper_json,
    /Paper abstract/,
  );
  await db.closeDatabase();
});

test("Radar settings report the most recent scan even when it caught up for an earlier date", async () => {
  const { repo } = await setup();
  assert.deepEqual(plain(await repo.lastScan()), {
    lastRun: null,
    failedSources: [],
  });
  await repo.save(
    sample("daily-2026-06-16", { day: "2026-06-16", scheduled: false }),
    {},
    false,
  );
  await repo.save(
    sample("daily-2026-06-15", { createdAt: now + 1000, failed: [73, 91] }),
    {},
    false,
  );
  assert.deepEqual(plain(await repo.lastScan()), {
    lastRun: now + 1000,
    failedSources: [73, 91],
  });
  assert.equal((await repo.list())[0].day, "2026-06-16");
});
