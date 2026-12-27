const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");
function modules() {
  return {
    ...loadTS("src/modules/db/migration.ts"),
    ...loadTS("src/modules/db/repository.ts"),
  };
}
const paper = (key = "PAPER001", libraryID = 1) => ({
  key,
  libraryID,
  localID: 10,
  itemType: "journalArticle",
  title: "A paper",
  tags: [{ tag: "networks", type: 0 }],
  collectionIDs: [3],
  article: {
    doi: "10.1/paper",
    journal: { name: "Journal A", issn: "1234-5679" },
    creators: [{ firstName: "A", lastName: "Smith", creatorType: "author" }],
  },
});
const note = (text = "<p>Hello</p>") => ({
  key: "NOTE0001",
  libraryID: 1,
  localID: 12,
  itemType: "note",
  parentKey: "PAPER001",
  title: "Note",
  body: text,
  tags: [],
});
const change = (subject = note(), event = "modify") => ({
  event,
  sourceType: "item",
  sourceID: String(subject.localID),
  subject,
  article: paper(),
  timestamp: 1700000000000,
});
async function setup() {
  const db = new Connection();
  const { initializeDatabase, ActivityRepository } = modules();
  await initializeDatabase(db);
  return { db, repo: new ActivityRepository(db, hash), initializeDatabase };
}
async function count(db, table) {
  return (await db.queryAsync(`SELECT count(*) AS n FROM ${table}`))[0].n;
}

test("fresh schema contains current entities and no sessions or versions", async () => {
  const { db } = await setup();
  const names = (
    await db.queryAsync("SELECT name FROM sqlite_master WHERE type='table'")
  ).map((r) => r.name);
  for (const name of [
    "items",
    "articles",
    "authors",
    "article_authors",
    "journals",
    "journal_identifiers",
    "tags",
    "item_tags",
    "activities",
    "contents",
    "schema_migrations",
    "feature_migrations",
    "notifications",
    "rediscover_dismissals",
    "radar_profiles",
    "radar_sources",
    "radar_runs",
    "radar_recommendations",
    "radar_feedback",
    "mcp_activities",
    "mcp_activity_articles",
  ])
    assert.ok(names.includes(name), name);
  assert.ok(!names.some((n) => /versions|sessions|user_activities/.test(n)));
  assert.equal((await db.queryAsync("PRAGMA foreign_keys"))[0].foreign_keys, 1);
});

test("repeated views reuse entities and contain no unrelated text", async () => {
  const { db, repo } = await setup();
  const data = {
    event: "select",
    sourceType: "tab",
    sourceID: "tab-1",
    subject: {
      key: "FILE0001",
      libraryID: 1,
      localID: 11,
      itemType: "attachment",
      parentKey: "PAPER001",
    },
    article: paper(),
  };
  await repo.record(data);
  await repo.record(data);
  assert.equal(await count(db, "activities"), 2);
  for (const table of ["articles", "authors", "journals", "tags"])
    assert.equal(await count(db, table), 1, table);
  assert.equal(await count(db, "contents"), 0);
  const rows = await repo.getActivities();
  assert.equal(rows[0].articleTitle, "A paper");
  assert.equal(rows[0].annotationText, null);
});

test("body changes are stored once and unchanged notifications are suppressed", async () => {
  const { db, repo } = await setup();
  await repo.record(change());
  await repo.record(change());
  assert.equal(await count(db, "activities"), 1);
  await repo.record(change(note("<p>New</p>")));
  await repo.record(change(note("<p>Hello</p>")));
  assert.equal(await count(db, "activities"), 3);
  assert.equal(await count(db, "contents"), 2);
  const rows = await repo.getActivities();
  assert.equal(rows[0].noteText, "<p>Hello</p>");
});

test("background events never write content or activities", async () => {
  const { db, repo } = await setup();
  for (const [sourceType, event] of [
    ["file", "download"],
    ["item", "redraw"],
    ["item", "refresh"],
    ["item", "index"],
    ["tab", "load"],
    ["tab", "add"],
  ])
    await repo.record({ ...change(), sourceType, event });
  assert.equal(await count(db, "activities"), 0);
  assert.equal(await count(db, "contents"), 0);
});

test("library identities and same-name author occurrences remain separate", async () => {
  const { db, repo } = await setup();
  await repo.syncItem(paper("SAMEKEY1", 1));
  await repo.syncItem(paper("SAMEKEY1", 2));
  assert.equal(await count(db, "articles"), 2);
  assert.equal(await count(db, "authors"), 2);
  assert.equal(await count(db, "journals"), 1);
});

test("partial metadata preserves relationships; authoritative empty arrays clear them", async () => {
  const { db, repo } = await setup();
  await repo.syncItem(paper());
  await repo.syncItem({
    key: "PAPER001",
    libraryID: 1,
    itemType: "journalArticle",
    title: "Renamed",
  });
  assert.equal(await count(db, "item_tags"), 1);
  assert.equal(await count(db, "article_authors"), 1);
  await repo.syncItem({ ...paper(), tags: [], article: { creators: [] } });
  assert.equal(await count(db, "item_tags"), 0);
  assert.equal(await count(db, "article_authors"), 0);
});

test("comment and color changes count without duplicating unchanged quote", async () => {
  const { db, repo } = await setup();
  const subject = {
    key: "ANNO0001",
    libraryID: 1,
    localID: 13,
    itemType: "annotation",
    body: "quote",
    comment: "first",
    color: "#ffff00",
    annotationType: "highlight",
    tags: [],
  };
  await repo.record(change(subject, "add"));
  await repo.record(change({ ...subject, comment: "second" }));
  await repo.record(
    change({ ...subject, comment: "second", color: "#ff0000" }),
  );
  assert.equal(await count(db, "activities"), 3);
  const rows = await repo.getActivities();
  assert.equal(rows[0].annotationColor, "#ff0000");
  assert.equal(rows[0].annotationComment, null); // color-only change has no new comment body
});

async function legacy(db) {
  const fields = [
    "id INTEGER PRIMARY KEY",
    "timestamp TEXT",
    "activityId TEXT",
    "activityType TEXT",
    "event TEXT",
    "type TEXT",
    "itemType TEXT",
    "libraryId INTEGER",
    "collectionIds TEXT",
    "articleId INTEGER",
    "articleKey TEXT",
    "articleTitle TEXT",
    "articleAnnotations TEXT",
    "articleTags TEXT",
    "attachmentId INTEGER",
    "attachmentKey TEXT",
    "attachmentPath TEXT",
    "annotationId INTEGER",
    "annotationKey TEXT",
    "annotationText TEXT",
    "annotationComment TEXT",
    "annotationTags TEXT",
    "annotationColor TEXT",
    "noteId INTEGER",
    "noteKey TEXT",
    "noteText TEXT",
    "extraData TEXT",
  ];
  await db.queryAsync(`CREATE TABLE user_activities (${fields.join(",")})`);
  for (const [id, activityType, body] of [
    [1, "modify_note", "<p>old</p>"],
    [2, "modify_note", "<p>old</p>"],
    [3, "download_file", null],
  ]) {
    await db.queryAsync(
      "INSERT INTO user_activities (id,timestamp,activityId,activityType,event,type,itemType,articleId,articleKey,articleTitle,noteId,noteKey,noteText,extraData) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        "2025-04-23 09:00:00",
        "12",
        activityType,
        activityType.split("_")[0],
        "item",
        "note",
        10,
        "PAPER001",
        "Old title",
        12,
        "NOTE0001",
        body,
        JSON.stringify({ junk: "x".repeat(10000) }),
      ],
    );
  }
}

test("migration backs up, preserves every legacy event and timestamp, is idempotent", async () => {
  const db = new Connection();
  await legacy(db);
  const { initializeDatabase, ActivityRepository } = modules();
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  assert.equal(await count(db, "activities"), 3);
  assert.equal(await count(db, "contents"), 1);
  assert.equal(
    (
      await db.queryAsync(
        "SELECT count(*) n FROM sqlite_master WHERE name='user_activities'",
      )
    )[0].n,
    0,
  );
  const rows = await new ActivityRepository(db, hash).getActivities();
  assert.equal(rows.length, 3);
  assert.equal(rows[0].timestamp, "2025-04-23 09:00:00");
  assert.equal(rows[1].noteText, "<p>old</p>");
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  assert.equal(await count(db, "activities"), 3);
});

test("additive features upgrade a version-six database with one backup", async () => {
  const { db } = await setup();
  // Simulate a database written before feature migrations existed.
  await db.queryAsync("DROP TABLE feature_migrations");
  await db.queryAsync("DROP TABLE IF EXISTS notifications");
  await db.queryAsync("DROP TABLE IF EXISTS rediscover_dismissals");
  await db.queryAsync("DROP INDEX IF EXISTS notifications_unread");
  await db.queryAsync("DROP INDEX IF EXISTS activities_visible_time");
  await db.queryAsync("DROP TABLE IF EXISTS mcp_activity_articles");
  await db.queryAsync("DROP TABLE IF EXISTS mcp_activities");
  await db.queryAsync("DROP INDEX IF EXISTS activities_reader_opens");
  const { initializeDatabase } = modules();

  await initializeDatabase(db);
  assert.equal(db.backups, 1, "an existing database is backed up");
  assert.equal(await count(db, "feature_migrations"), 10);
  const indexes = (
    await db.queryAsync("SELECT name FROM sqlite_master WHERE type='index'")
  ).map((row) => row.name);
  assert.ok(indexes.includes("activities_visible_time"));
  assert.ok(indexes.includes("notifications_unread"));
  assert.ok(indexes.includes("mcp_activities_time"));
  assert.ok(indexes.includes("mcp_activities_service_time"));
  assert.ok(indexes.includes("activities_reader_opens"));
  assert.equal(
    (await db.queryAsync("SELECT MAX(version) v FROM schema_migrations"))[0].v,
    6,
    "additive features do not bump the base version",
  );

  await initializeDatabase(db);
  assert.equal(db.backups, 1, "a recorded feature is not migrated again");
});

test("a failed feature backup leaves the database unchanged", async () => {
  const { db } = await setup();
  await db.queryAsync("DROP TABLE feature_migrations");
  await db.queryAsync("DROP TABLE IF EXISTS notifications");
  await db.queryAsync("DROP TABLE IF EXISTS rediscover_dismissals");
  await db.queryAsync("DROP INDEX IF EXISTS notifications_unread");
  await db.queryAsync("DROP INDEX IF EXISTS activities_visible_time");
  db.backupOK = false;

  await assert.rejects(modules().initializeDatabase(db), /backup/i);
  const tables = (
    await db.queryAsync("SELECT name FROM sqlite_master WHERE type='table'")
  ).map((row) => row.name);
  assert.ok(!tables.includes("feature_migrations"));
  assert.ok(!tables.includes("notifications"));
  assert.ok(!tables.includes("rediscover_dismissals"));
  const indexes = (
    await db.queryAsync("SELECT name FROM sqlite_master WHERE type='index'")
  ).map((row) => row.name);
  assert.ok(!indexes.includes("activities_visible_time"));
  assert.ok(!indexes.includes("notifications_unread"));
  assert.equal(
    (await db.queryAsync("SELECT MAX(version) v FROM schema_migrations"))[0].v,
    6,
  );
});

test("a version-five database is backed up before upgrading", async () => {
  const { db } = await setup();
  await db.queryAsync("DELETE FROM schema_migrations");
  await db.queryAsync(
    "INSERT INTO schema_migrations (version,applied_at) VALUES (5,?)",
    [Date.now()],
  );
  await db.queryAsync("DROP TABLE feature_migrations");
  await db.queryAsync("DROP TABLE IF EXISTS notifications");
  await db.queryAsync("DROP TABLE IF EXISTS rediscover_dismissals");
  await db.queryAsync("DROP INDEX IF EXISTS notifications_unread");
  await db.queryAsync("DROP INDEX IF EXISTS activities_visible_time");
  const { initializeDatabase } = modules();

  await initializeDatabase(db);
  assert.equal(db.backups, 1, "the base upgrade is backed up once");
  assert.equal(
    (await db.queryAsync("SELECT MAX(version) v FROM schema_migrations"))[0].v,
    6,
  );
  assert.equal(await count(db, "feature_migrations"), 10);
});

test("a failed additive migration records nothing", async () => {
  const { db } = await setup();
  await db.queryAsync("DROP TABLE feature_migrations");
  await db.queryAsync("DROP TABLE IF EXISTS notifications");
  await db.queryAsync("DROP TABLE IF EXISTS rediscover_dismissals");
  await db.queryAsync("DROP INDEX IF EXISTS notifications_unread");
  await db.queryAsync("DROP INDEX IF EXISTS activities_visible_time");
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    if (/CREATE INDEX IF NOT EXISTS activities_visible_time/.test(sql))
      throw new Error("index failure");
    return query(sql, params);
  };

  await assert.rejects(modules().initializeDatabase(db), /index failure/);
  assert.equal(
    (await query("SELECT MAX(version) v FROM schema_migrations"))[0].v,
    6,
  );
  assert.equal(
    (await query("SELECT count(*) n FROM feature_migrations"))[0].n,
    0,
    "the ledger only records committed features",
  );
});

test("failed backup leaves legacy database untouched", async () => {
  const db = new Connection();
  await legacy(db);
  db.backupOK = false;
  await assert.rejects(modules().initializeDatabase(db), /backup/i);
  assert.equal(await count(db, "user_activities"), 3);
});

test("migration failure rolls back schema and keeps legacy rows", async () => {
  const db = new Connection();
  await legacy(db);
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    if (/INSERT INTO activities/.test(sql)) throw new Error("disk failure");
    return query(sql, params);
  };
  await assert.rejects(modules().initializeDatabase(db), /disk failure/);
  assert.equal(await count(db, "user_activities"), 3);
  assert.equal(
    (
      await query(
        "SELECT count(*) n FROM sqlite_master WHERE name='activities'",
      )
    )[0].n,
    0,
  );
});

test("failed event transaction does not advance change detection", async () => {
  const { db, repo } = await setup();
  const query = db.queryAsync.bind(db);
  let fail = true;
  db.queryAsync = async (sql, params) => {
    if (fail && /INSERT INTO activities/.test(sql))
      throw new Error("write failure");
    return query(sql, params);
  };
  await assert.rejects(repo.record(change()), /write failure/);
  assert.equal(await count(db, "items"), 0);
  fail = false;
  await repo.record(change());
  assert.equal(await count(db, "activities"), 1);
});

test("hash collisions cannot merge different operation contents", async () => {
  const { db } = await setup();
  const { ActivityRepository } = modules();
  const repo = new ActivityRepository(db, () => "collision");
  await repo.record(change());
  await repo.record(change(note("different")));
  assert.equal(await count(db, "contents"), 2);
  assert.equal(await count(db, "activities"), 2);
});

test("unknown-library legacy keys stay isolated and bind to verified live identities", async () => {
  const { db, repo } = await setup();
  const first = { ...paper("SAMEKEY1"), libraryID: undefined, localID: 10 };
  const second = { ...paper("SAMEKEY1"), libraryID: undefined, localID: 20 };
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "10",
    subject: first,
    article: first,
  });
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "20",
    subject: second,
    article: second,
  });
  assert.equal(await count(db, "articles"), 2);
  await repo.syncItem({
    ...paper("SAMEKEY1", 7),
    localID: 10,
    title: "Current title",
  });
  assert.equal(await count(db, "articles"), 2);
  const rows = await repo.getActivities();
  assert.equal(rows.find((r) => r.activityId === "10").libraryId, 7);
  assert.equal(
    rows.find((r) => r.activityId === "10").articleTitle,
    "Current title",
  );
  assert.equal(rows.find((r) => r.activityId === "20").libraryId, null);
});

test("cached parents preserve deleted annotation article and attachment ancestry", async () => {
  const { repo } = await setup();
  const article = paper();
  const attachment = {
    key: "FILE0001",
    libraryID: 1,
    localID: 11,
    itemType: "attachment",
    parentKey: article.key,
  };
  const subject = {
    key: "ANNO0001",
    libraryID: 1,
    localID: 13,
    itemType: "annotation",
    parentKey: attachment.key,
    body: "quote",
  };
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "13",
    article,
    attachment,
    subject,
  });
  const parents = await repo.getCachedParents(subject);
  assert.equal(parents.article.key, article.key);
  assert.equal(parents.attachment.key, attachment.key);
});

test("migration seeds change detection and preserves trash/delete state", async () => {
  const db = new Connection();
  await legacy(db);
  await db.queryAsync(
    "UPDATE user_activities SET event='trash',activityType='trash_note' WHERE id=3",
  );
  const { initializeDatabase, ActivityRepository } = modules();
  await initializeDatabase(db);
  const subject = (
    await db.queryAsync("SELECT * FROM items WHERE zotero_key='NOTE0001'")
  )[0];
  assert.ok(subject.trashed_at);
  assert.ok(JSON.parse(subject.state_json).bodyRef);
});

test("metadata-only article updates are stored but hidden from research timeline", async () => {
  const { repo, db } = await setup();
  const article = paper();
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "10",
    subject: article,
    article,
  });
  const renamed = { ...article, title: "New title" };
  await repo.record({
    event: "modify",
    sourceType: "item",
    sourceID: "10",
    subject: renamed,
    article: renamed,
  });
  assert.equal(await count(db, "activities"), 2);
  assert.equal((await repo.getActivities(undefined, 0, true)).length, 1);
});

test("invalid ISSNs do not create shared journal identities", async () => {
  const { db, repo } = await setup();
  await repo.syncItem({
    ...paper("PAPER001"),
    article: { journal: { name: "One", issn: "unknown" } },
  });
  await repo.syncItem({
    ...paper("PAPER002"),
    localID: 20,
    article: { journal: { name: "Two", issn: "unknown" } },
  });
  assert.equal(await count(db, "journals"), 2);
  assert.equal(await count(db, "journal_identifiers"), 0);
});

test("attachment operations do not create self-parent links", async () => {
  const { repo, db } = await setup();
  const article = paper(),
    attachment = {
      key: "FILE0001",
      libraryID: 1,
      localID: 11,
      itemType: "attachment",
      parentKey: article.key,
    };
  await repo.record({
    event: "select",
    sourceType: "tab",
    sourceID: "tab",
    subject: attachment,
    attachment,
    article,
  });
  const rows = await repo.getActivities();
  assert.equal(rows[0].attachmentId, 11);
  const [stored] = await db.queryAsync(
    "SELECT id,parent_item_id FROM items WHERE zotero_key='FILE0001'",
  );
  assert.notEqual(stored.id, stored.parent_item_id);
});

test("conflicting journal identifiers do not discard the user activity", async () => {
  const { db, repo } = await setup();
  await repo.syncItem({
    ...paper("PAPER001"),
    article: { journal: { name: "One", issn: "1234-5679" } },
  });
  await repo.syncItem({
    ...paper("PAPER002"),
    localID: 20,
    article: { journal: { name: "Two", eissn: "2049-3630" } },
  });
  const article = {
    ...paper("PAPER003"),
    localID: 30,
    article: {
      journal: { name: "Conflict", issn: "1234-5679", eissn: "2049-3630" },
    },
  };
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "30",
    subject: article,
    article,
  });
  assert.equal(await count(db, "activities"), 1);
  assert.equal(await count(db, "journals"), 3);
  assert.equal(await count(db, "journal_identifiers"), 2);
});

test("legacy migration reclaims repeated snapshot storage after explicit compaction", async () => {
  const db = new Connection();
  await legacy(db);
  for (let id = 4; id <= 300; id++)
    await db.queryAsync(
      "INSERT INTO user_activities SELECT ?,timestamp,activityId,activityType,event,type,itemType,libraryId,collectionIds,articleId,articleKey,articleTitle,articleAnnotations,articleTags,attachmentId,attachmentKey,attachmentPath,annotationId,annotationKey,annotationText,annotationComment,annotationTags,annotationColor,noteId,noteKey,noteText,extraData FROM user_activities WHERE id=1",
      [id],
    );
  const bytes = async () =>
    (await db.queryAsync("PRAGMA page_count"))[0].page_count *
    (await db.queryAsync("PRAGMA page_size"))[0].page_size;
  const before = await bytes();
  await modules().initializeDatabase(db);
  await db.queryAsync("VACUUM");
  assert.equal(await count(db, "activities"), 300);
  assert.equal(await count(db, "contents"), 1);
  assert.ok(
    (await bytes()) < before / 2,
    "representative repeated snapshots should shrink substantially",
  );
});

test("migration keeps whitelisted author and journal metadata from matching legacy snapshots", async () => {
  const db = new Connection();
  await legacy(db);
  await db.queryAsync("UPDATE user_activities SET extraData=?", [
    JSON.stringify({
      articleItem: {
        key: "PAPER001",
        publicationTitle: "Old journal",
        ISSN: "1234-5679",
        creators: [
          { firstName: "A", lastName: "Editor", creatorType: "editor" },
        ],
      },
    }),
  ]);
  await modules().initializeDatabase(db);
  assert.equal(await count(db, "authors"), 1);
  assert.equal(await count(db, "journals"), 1);
  assert.equal(
    (await db.queryAsync("SELECT creator_type FROM article_authors"))[0]
      .creator_type,
    "editor",
  );
});

test("migration does not resynchronize identical entities for every legacy row", async () => {
  const db = new Connection();
  await legacy(db);
  const fields = (
    await db.queryAsync("PRAGMA table_info(user_activities)")
  ).map((r) => r.name);
  for (let id = 4; id <= 300; id++)
    await db.queryAsync(
      `INSERT INTO user_activities SELECT ?,${fields.slice(1).join(",")} FROM user_activities WHERE id=1`,
      [id],
    );
  const query = db.queryAsync.bind(db);
  let queries = 0;
  db.queryAsync = async (...args) => {
    queries++;
    return query(...args);
  };
  await modules().initializeDatabase(db);
  assert.equal(await count(db, "activities"), 300);
  assert.ok(
    queries < 1000,
    `repeated snapshots should not require thousands of queries; received ${queries}`,
  );
});

test("dashboard reads compact visible rows and fetches full content only for selected IDs", async () => {
  const { repo } = await setup();
  const body = "<p>" + "long note ".repeat(200) + "</p>";
  await repo.record(change(note(body)));
  const preview = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
  });
  assert.ok(preview[0].noteText.length <= 280);
  const full = await repo.getActivities(undefined, 0, false, {
    ids: [preview[0].id],
    visibleOnly: true,
  });
  assert.equal(full[0].noteText, body);
  assert.equal(
    (await repo.getActivities(undefined, 0, false, { ids: [] })).length,
    0,
  );
  const article = { ...paper(), title: "Renamed" };
  await repo.record({
    event: "modify",
    sourceType: "item",
    sourceID: "10",
    subject: article,
    article,
  });
  assert.equal(
    (
      await repo.getActivities(undefined, 0, false, {
        summary: true,
        visibleOnly: true,
      })
    ).length,
    1,
  );
});

test("annual updates recover distinct changes when item notifications arrive first, without exposing content or changing the timeline", async () => {
  const { db, repo } = await setup();
  const article = paper();
  const write = (day, event = "modify") =>
    repo.record({
      ...change(article, event),
      article,
      timestamp: +new Date(`2024-${day}T12:00:00`),
    });
  await write("02-27", "add");
  article.title = "Private first edit";
  await write("02-28");
  article.title = "Private second edit";
  await write("02-28");
  article.article.doi = "10.1/private";
  await write("02-29");
  article.tags = [{ tag: "topic" }];
  await write("03-01");
  await repo.record({
    ...change(article),
    article,
    sourceType: "item-tag",
    sourceEvent: "add",
  });
  article.collectionIDs = [5];
  await write("03-02");
  await repo.record({
    ...change(article),
    article,
    sourceType: "collection-item",
    sourceEvent: "add",
  });
  await db.queryAsync("PRAGMA query_only=ON");
  const rows = await repo.getAnnualItemUpdates();
  assert.deepEqual(
    Array.from(rows, (r) => ({ ...r })),
    [
      ["2024-03-02", "modify_collections"],
      ["2024-03-01", "modify_tags"],
      ["2024-02-29", "modify_item"],
      ["2024-02-28", "modify_item"],
    ].map(([timestamp, activityType]) => ({
      timestamp,
      libraryId: 1,
      articleKey: "PAPER001",
      articleId: 10,
      activityType,
    })),
  );
  assert.equal(await repo.countActivities(false, { visibleOnly: true }), 1);
  assert.equal(await repo.countActivities(), 6);
});

test("annual metadata excludes plugin data, unrelated hidden activities and current collection exclusions", async () => {
  const { db, repo } = await setup();
  const edit = (article) => repo.record({ ...change(article), article });
  const snapshot = { ...paper(), trashed: false, deleted: false };
  const group = { ...snapshot, libraryID: 2, localID: 20 };
  await edit(snapshot);
  await edit(group);
  assert.equal((await repo.getAnnualItemUpdates()).length, 0);
  await edit({ ...snapshot, title: "New title" });
  await edit({ ...group, title: "New title" });
  const plugin = { ...paper("PLUGIN01"), itemType: "computerProgram" };
  await edit(plugin);
  await repo.ignorePluginData(plugin);
  await edit(paper("BLOCKED1"));
  await db.queryAsync(
    "UPDATE activities SET details_json=json_set(details_json,'$.excludedReason','other') WHERE article_id=(SELECT id FROM items WHERE zotero_key='BLOCKED1')",
  );
  await edit({ ...paper("CHILD001"), parentKey: "PAPER001" });
  await edit({ ...paper("FEED0001"), itemType: "feedItem" });
  await repo.record({ ...change(), timestamp: +new Date(2025, 0, 2) });
  const other = paper("OTHER001");
  await repo.record({ ...change(other, "add"), article: other });
  other.title = "Changed during another event";
  await repo.record({
    ...change(other),
    article: other,
    sourceType: "item-tag",
  });
  await db.queryAsync(
    "UPDATE activities SET visible=0 WHERE subject_item_id<>article_id OR article_id=(SELECT id FROM items WHERE zotero_key='OTHER001')",
  );
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    __imports: {
      "./collectionScope": {
        excludedItemKeys: async () => '["library:1:key:PAPER001"]',
      },
    },
  });
  const manager = DatabaseManager.getInstance();
  manager.run = (operation) => operation();
  manager.repository = repo;
  assert.deepEqual(
    Array.from(await repo.getAnnualItemUpdates(), (r) => r.libraryId),
    [1, 2],
  );
  assert.deepEqual(
    Array.from(await manager.getAnnualItemUpdates(), (r) => r.libraryId),
    [2],
  );
});

test("dashboard relation lookup exposes tracked authors, journals and current article tags", async () => {
  const { repo } = await setup();
  await repo.syncItem(paper());
  const rows = await repo.getDashboardRelations();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].articleId, 10);
  assert.equal(rows[0].authors[0].name, "A Smith");
  assert.equal(rows[0].journal.name, "Journal A");
  assert.equal(rows[0].tags[0], "networks");
});

test("standalone dashboard subjects retain library identity and current tags", async () => {
  const { repo } = await setup();
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "12",
    subject: { ...note(), parentKey: null, tags: [{ tag: "inquiry" }] },
  });
  const rows = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
  });
  assert.equal(rows[0].libraryId, 1);
  assert.equal(rows[0].subjectTags[0].tag, "inquiry");
});

test("review pool includes older personal notes and excludes recently reopened articles", async () => {
  const { repo } = await setup();
  await repo.record(change());
  const now = 1700000000000 + 700 * 86400000;
  assert.equal((await repo.reviewRows(now, 2000)).length, 1);
  const recent = paper("PAPER002");
  await repo.record({
    ...change(recent),
    article: recent,
    sourceType: "file",
    event: "open",
    timestamp: now - 1000,
  });
  assert.equal((await repo.relatedArticleKeys(now)).has("PAPER001"), true);
  await repo.record({
    ...change(paper()),
    sourceType: "file",
    event: "open",
    timestamp: now - 1000,
  });
  assert.equal((await repo.reviewRows(now, 2000)).length, 0);
});

test("unchanged shared article snapshots avoid duplicate relation writes", async () => {
  const { db, repo } = await setup();
  const item = paper();
  const data = { ...change(item), article: item };
  await repo.record(data);
  const sqls = [];
  const query = db.queryAsync.bind(db);
  db.queryAsync = (sql, ...args) => {
    sqls.push(sql);
    return query(sql, ...args);
  };
  await repo.record(data);
  assert.equal(
    sqls.filter((s) => s.startsWith("INSERT INTO items ")).length,
    1,
  );
  assert.equal(
    sqls.filter((s) => /^DELETE FROM (item_tags|article_authors)/.test(s))
      .length,
    0,
  );
});

test("an earlier MCP database gains the unified timeline index without replaying calls", async () => {
  const { db, repo, initializeDatabase } = await setup();
  await db.queryAsync("DROP INDEX IF EXISTS mcp_activities_local_time");
  await db.queryAsync(
    "DELETE FROM feature_migrations WHERE id='2026-12-mcp-timeline-order'",
  );
  await db.queryAsync(
    "INSERT INTO mcp_activities(occurred_at,timestamp,client,call_id,tool,action) VALUES(1,'2026-12-01 09:10:00','codex','first','search_items','search')",
  );
  await initializeDatabase(db);
  const index = await db.queryAsync(
    "SELECT name FROM sqlite_master WHERE type='index' AND name='mcp_activities_local_time'",
  );
  assert.equal(index.length, 1);
  await initializeDatabase(db);
  assert.equal(db.backups, 1);
  const rows = await repo.getActivities(undefined, 0, false, {
    actor: "all",
    summary: true,
    visibleOnly: true,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].activityType, "mcp_search");
  assert.equal(await count(db, "activities"), 0);
});
