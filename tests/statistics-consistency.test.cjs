const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");
const load = (name) => loadTS("src/modules/" + name + ".ts");
const { initializeDatabase } = load("db/migration");
const { ActivityRepository } = load("db/repository");
const { ActivitySummaryCache } = load("activitySummary");
let model, buildPeriodicReport;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  ({ buildPeriodicReport } = await import("../src/dashboard/report-model.mjs"));
});
function makeManager(db, repo) {
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [2026, 0, 5, 12]));
    }
    static now() {
      return +new Clock();
    }
  }
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Date: Clock,
    Zotero: {
      Prefs: { get() {}, set() {} },
      Libraries: {
        userLibraryID: 1,
        getAll: () =>
          ["user", "group", "feed"].map((libraryType, index) => ({
            libraryType,
            libraryID: index + 1,
          })),
      },
      Utilities: { Internal: { md5: hash } },
    },
  });
  const manager = DatabaseManager.getInstance();
  manager.initPromise = Promise.resolve();
  manager.repository = repo;
  manager.db = db;
  return manager;
}

async function setup(t) {
  const db = new Connection();
  t.after(() => db.closeDatabase());
  await initializeDatabase(db);
  const repo = new ActivityRepository(db, hash);
  async function open(id, date, journal, libraryID = 1, event = "open") {
    const article = {
      libraryID,
      localID: id,
      key: "PAPER00" + id,
      itemType: "journalArticle",
      title: "Paper " + id,
      article: {
        journal,
        creators: [
          { firstName: "Ada", lastName: "Smith", creatorType: "author" },
        ],
      },
    };
    const subject = {
      key: "FILE000" + id,
      localID: 100 + id,
      itemType: "attachment",
      libraryID,
      parentKey: article.key,
    };
    await repo.record({
      article,
      subject,
      sourceID: String(subject.localID),
      sourceType: "file",
      event,
      timestamp: +new Date(date),
    });
  }
  return { db, repo, open };
}

test("five papers with a single unverified journal title do not earn a five-journal medal", async (t) => {
  const { repo, open } = await setup(t);
  for (let i = 1; i <= 5; i++)
    await open(i, "2025-01-0" + i + "T10:00:00", {
      name: i % 2 ? "Journal A" : "Ｊournal  a",
    });
  const relations = await repo.getDashboardRelations();
  const allRows = model.effectiveRows(
    await repo.getActivities(undefined, 0, false, {
      summary: true,
      visibleOnly: true,
    }),
  );
  const journals = model.rankEntities(allRows, relations, "journals");
  assert.equal(new Set(relations.map((r) => r.journal.id)).size, 5);
  assert.equal(journals.length, 1);
  assert.equal(journals[0].articles, 5);
  assert.equal(model.libraryStats(relations)[0].journals, 1);
  assert.deepEqual(
    model.createEntityCounter(relations)(allRows.map(model.articleKey)),
    { authors: 1, journals: 1 },
  );
  const report = buildPeriodicReport({
    model,
    kind: "year",
    now: new Date("2025-01-10T12:00:00"),
    allRows,
    relations,
    libraries: [{ id: 1, type: "user" }],
  });
  assert.equal(report.story.identity, null);
});

test("journal aliases match a unique validated ISSN without resolving conflicts by title", async (t) => {
  const { repo, open } = await setup(t);
  const observations = [
    { name: "Journal A", issn: "0378-5955", abbreviation: "J. A." },
    { name: "刊物甲", issn: "03785955" },
    { name: "刊物甲" },
    { name: "Journal A", eissn: "2049-3630" },
    { name: "journal a" },
    { name: "Journal A", issn: "03785955", eissn: "20493630" },
  ];
  for (const [index, journal] of observations.entries())
    await open(index + 1, "2025-01-01T10:00:00", journal);
  const relations = await repo.getDashboardRelations();
  const rows = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
  });
  const journal = (id) => relations.find((r) => r.articleId === id).journal;
  assert.deepEqual([...journal(1).identifiers], ["03785955"]);
  assert.deepEqual([...journal(4).identifiers], ["20493630"]);
  assert.equal(journal(1).abbreviation, "J. A.");
  assert.equal(journal(1).sourceIssn, "0378-5955");
  assert.equal(journal(2).sourceIssn, "03785955");
  assert.equal(journal(4).sourceEissn, "2049-3630");
  assert.equal(journal(5).identityStatus, "unresolved");
  assert.ok(!("identifiers" in journal(5)));
  assert.ok(!("sourceIssn" in journal(5)));
  assert.ok(!("sourceEissn" in journal(5)));
  assert.equal(journal(6).identityStatus, "conflict");
  assert.equal(journal(6).sourceIssn, "03785955");
  assert.equal(journal(6).sourceEissn, "20493630");
  assert.ok(!("identifiers" in journal(6)));
  const journals = model.rankEntities(rows, relations, "journals");
  assert.deepEqual(
    journals.map((r) => r.count),
    [3, 2, 1],
  );
  assert.equal(journals[1].unresolved, true);
  assert.equal(model.countRankedEntities(journals), 2);
  assert.equal(
    model.createEntityCounter(relations)(rows.map(model.articleKey)).journals,
    2,
  );
  assert.equal(model.libraryStats(relations)[0].journals, 2);
});

test("history and the widget count effective local days per library and wake up at the next event", async (t) => {
  const { db, repo, open } = await setup(t);
  const now = new Date("2025-01-12T12:00:00");
  await open(1, "2024-01-01T23:55:00");
  await open(1, "2024-01-02T00:05:00", undefined, 1, "pageChange");
  await open(2, "2025-01-10T12:00:00", undefined, 2);
  await open(3, "2025-01-11T12:00:00", undefined, 3);
  await open(4, "2025-01-12T18:00:00");
  const item = {
    libraryID: 1,
    key: "OTHER001",
    localID: 20,
    itemType: "book",
    title: "Later",
  };
  await repo.record({
    article: item,
    subject: item,
    sourceType: "item",
    sourceID: "20",
    event: "add",
    timestamp: +new Date("2025-01-12T19:00:00"),
  });
  const cache = new ActivitySummaryCache();
  const history = async (included, excludedItems = "") => ({
    ...(await cache.history(db, now, [3], excludedItems, included)),
  });
  assert.deepEqual(await history(), { first: "2024-01-01", activeDays: 2 });
  assert.deepEqual(await history([1]), { first: "2024-01-01", activeDays: 1 });
  assert.deepEqual(await history([2]), { first: "2025-01-10", activeDays: 1 });
  assert.deepEqual(await history([]), { first: null, activeDays: 0 });
  assert.deepEqual(await history([1], '["library:1:key:PAPER001"]'), {
    first: null,
    activeDays: 0,
  });
  assert.equal((await cache.read(db, now, [3])).total, 2);
  now.setHours(18);
  assert.equal((await cache.read(db, now, [3])).today, 1);
  now.setHours(19);
  assert.equal((await cache.read(db, now, [3])).today, 2);
  now.setHours(12);
  assert.equal((await cache.read(db, now, [3])).today, 0);
});

test("a future seventh research day cannot advance a badge until it happens", async (t) => {
  const { db, open } = await setup(t);
  const { BadgeProgressCache } = load("badgeProgress");
  const cache = new BadgeProgressCache();
  for (let i = 1; i <= 7; i++) await open(i, "2025-01-0" + i + "T18:00:00");
  const earned = async (hour) =>
    (await cache.read(db, [], [], "", new Date(2025, 0, 7, hour))).some(
      (b) => b.id === "rhythm",
    );
  assert.equal(await earned(12), false);
  assert.equal(await earned(18), true);
  assert.equal(await earned(17), false);
});

test("report reminders use personal research metrics and recognize hidden edits only in annual reports", async (t) => {
  const { db, repo, open } = await setup(t);
  const { readPersonalReportSummary } = load("db/dashboard");

  const article = {
    libraryID: 1,
    localID: 20,
    key: "BOOK0001",
    title: "Before",
    itemType: "book",
    article: {},
  };
  const write = async (event, date) =>
    repo.record({
      article,
      subject: article,
      sourceID: "20",
      sourceType: "item",
      event,
      timestamp: +new Date(date),
    });
  await write("add", "2024-01-05T09:00:00");
  const summary = (from, to) =>
    readPersonalReportSummary(db, { from, to, libraryId: 1 });
  const from = +new Date("2024-01-01T00:00:00"),
    to = +new Date("2024-12-31T23:59:59");
  assert.deepEqual(
    { ...(await summary(from, to)) },
    { total: 1, activeDays: 0, articles: 0 },
  );
  await open(1, "2024-02-01T23:00:00");
  assert.deepEqual(
    { ...(await summary(from, to)) },
    { total: 2, activeDays: 1, articles: 1 },
  );
  article.title = "After";
  await write("modify", "2025-12-02T12:00:00");
  const manager = makeManager(db, repo);
  assert.equal(await manager.ensureReportNotification("month"), false);
  assert.equal(await manager.ensureReportNotification("year"), true);
  assert.equal(await manager.ensureReportNotification("year"), false);
  const [notification] = await manager.listNotifications();
  assert.deepEqual(
    { ...notification.payload },
    { kind: "year", count: 0, activeDays: 0, articles: 0 },
  );
  assert.equal(
    (await repo.getAnnualItemUpdates("", { from, to, libraryId: 1 })).length,
    0,
  );
  assert.equal(
    (
      await repo.getAnnualItemUpdates("", {
        from,
        to: +new Date(2026, 0, 5),
        libraryId: 2,
      })
    ).length,
    0,
  );
});

test("local SQL and report cutoffs agree even during the repeated hour after daylight saving", async (t) => {
  const { db, open, repo } = await setup(t);
  const now = new Date("2026-11-01T01:30:00-08:00");
  const date = new Date(+now + 15 * 60000);
  await open(1, date);
  const rows = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
  });
  const cache = new ActivitySummaryCache();
  const report = buildPeriodicReport({
    model,
    kind: "year",
    now,
    allRows: rows,
    libraries: [{ id: 1, type: "user" }],
  });
  assert.equal((await cache.read(db, now, [])).total, 0);
  assert.equal(report.metrics.total, 0);
  assert.equal(
    model
      .trendBuckets(rows, model.periodRange("today", now), "hour", { now })
      .reduce((n, r) => n + r.total, 0),
    0,
  );
});

test("a validated ISSN is one journal even if one source supplies it in the electronic field", async (t) => {
  const { repo, open } = await setup(t);
  await open(1, "2025-01-01T10:00:00", {
    name: "Journal A",
    issn: "0378-5955",
  });
  await open(2, "2025-01-02T10:00:00", {
    name: "Journal online",
    eissn: "03785955",
  });
  const relations = await repo.getDashboardRelations();
  const rows = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
  });
  assert.equal(model.rankEntities(rows, relations, "journals").length, 1);
  assert.equal(model.libraryStats(relations)[0].journals, 1);
});

test("journal identifiers follow transitive display groups and keep raw evidence separate", async (t) => {
  const { repo, open } = await setup(t);
  for (const [i, journal] of [
    { name: "Online", eissn: "2049-3630" },
    { name: "Print", issn: "0378-5955" },
    { name: "Both", issn: "2049-3630", eissn: "0378-5955" },
    { name: "Invalid", issn: "invalid 0378-5956" },
    null,
  ].entries())
    await open(i + 1, "2025-01-01T10:00:00", journal);
  const relations = await repo.getDashboardRelations();
  const journal = (id) => relations.find((r) => r.articleId === id).journal;
  for (const id of [1, 2, 3]) {
    assert.equal(journal(id).id, journal(1).id);
    assert.deepEqual([...journal(id).identifiers], ["03785955", "20493630"]);
  }
  assert.equal(journal(1).sourceEissn, "2049-3630");
  assert.ok(!("sourceIssn" in journal(1)));
  assert.equal(journal(4).sourceIssn, "invalid 0378-5956");
  assert.ok(!("identifiers" in journal(4)));
  assert.equal(journal(5), null);
});

test("the dashboard history API respects group selectors, reuses All and omits feeds", async (t) => {
  const { db, repo, open } = await setup(t);
  await open(1, "2024-01-01T12:00:00");
  await open(2, "2025-01-02T12:00:00", undefined, 2);
  await open(3, "2023-01-03T12:00:00", undefined, 3);
  const manager = makeManager(db, repo);
  assert.deepEqual(
    { ...(await manager.getActivityHistory("personal")) },
    { activeDays: 1, first: "2024-01-01" },
  );
  assert.deepEqual(
    { ...(await manager.getActivityHistory("collaborative", "2")) },
    { activeDays: 1, first: "2025-01-02" },
  );
  assert.deepEqual(
    { ...(await manager.getActivityHistory("collaborative", "3")) },
    { activeDays: 0, first: null },
  );
  assert.deepEqual(
    { ...(await manager.getActivityHistory()) },
    { activeDays: 2, first: "2024-01-01" },
  );
  assert.equal((await manager.getActivitySummary()).days, 2);
});
