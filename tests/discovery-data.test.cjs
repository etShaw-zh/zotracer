const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");
test("review selects personal text, excludes hidden/trashed ancestors and uses SELECT prefix", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  const article = {
    key: "A",
    libraryID: 1,
    itemType: "journalArticle",
    article: {},
    title: "Paper",
  };
  for (const [key, libraryID, body] of [
    ["N", 1, "<p>Idea</p>"],
    ["G", 2, "group"],
    ["E", 1, "<p>&nbsp;</p>"],
    ["H", 1, "hidden"],
    ["S", 1, "shared"],
  ])
    await repo.record({
      event: "add",
      sourceType: "item",
      sourceID: key,
      article: { ...article, libraryID },
      subject: {
        key,
        libraryID,
        itemType: "note",
        parentKey: "A",
        body,
      },
      timestamp: 1700000000000,
    });
  await db.queryAsync("UPDATE activities SET visible=0 WHERE source_id='H'");
  await db.queryAsync(
    `UPDATE activities SET details_json=json_set(details_json,'$.attribution','shared-unattributed') WHERE source_id='S'`,
  );
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
    return query(sql, params);
  };
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const discovery = new DiscoveryRepository(db, repo);
  const data = await discovery.read(1);
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].noteKey, "N");
  assert.equal(data.rows[0].libraryId, 1);
  assert.match(data.rows[0].noteText, /Idea/);
  db.queryAsync = query;
  await db.queryAsync("UPDATE items SET trashed_at=1 WHERE zotero_key='A'");
  assert.equal((await discovery.read(1)).rows.length, 0);
});

test("review caps newest eligible events and never writes while reading", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "seed",
    subject: { key: "NOTE", libraryID: 1, itemType: "note", body: "A thought" },
    timestamp: 1700000000000,
  });
  db.sqlite
    .exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<2001)
    INSERT INTO activities(occurred_at,timestamp,recorded_at,event_type,subject_item_id,source_type,source_event,source_id,details_json,content_id,visible)
    SELECT x,'2026-01-01 00:00:00',x,'note_add',subject_item_id,'item','add','copy-'||x,details_json,content_id,1 FROM activities JOIN n WHERE id=1`);
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
    return query(sql, params);
  };
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const data = await new DiscoveryRepository(db, repo).read(1);
  assert.equal(data.rows.length, 2000);
  assert.equal(data.rows[0].id, 2002);
  assert.equal(data.rows.at(-1).id, 3);
});

test("the saved review points to the featured comment and old excerpts require a unique match", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      Libraries: { userLibraryID: 1 },
      Prefs: { get: () => undefined, set() {} },
    },
  });
  const manager = DatabaseManager.getInstance();
  manager.run = (operation) => operation();
  manager.db = db;
  manager.repository = new ActivityRepository(db, hash);
  const record = (key, comment, days) =>
    manager.repository.record({
      event: "add",
      sourceType: "item",
      sourceID: key,
      article: { key: "PAPER001", libraryID: 1, itemType: "book", article: {} },
      attachment: {
        key: "FILE0001",
        libraryID: 1,
        itemType: "attachment",
        parentKey: "PAPER001",
      },
      subject: {
        key,
        libraryID: 1,
        itemType: "annotation",
        annotationType: "highlight",
        parentKey: "FILE0001",
        body: "Quoted passage",
        comment,
      },
      timestamp: Date.now() - days * 86400000,
    });
  await record("FIRST001", "Original thought", 160);
  await record("LATER002", "", 120);
  assert.equal(await manager.ensureRediscoverNotification(), true);
  const [message] = await manager.listNotifications();
  const { articleKey, annotationKey, summary } = message.payload;
  assert.equal(articleKey, "PAPER001");
  assert.equal(annotationKey, "FIRST001");
  assert.equal(summary, "Original thought");
  assert.equal(
    await manager.findReviewAnnotation(articleKey, summary),
    annotationKey,
  );
  assert.equal(await manager.findReviewAnnotation("OTHER001", summary), null);
  await record("OTHER003", summary, 90);
  assert.equal(await manager.findReviewAnnotation(articleKey, summary), null);
  await db.queryAsync(
    "UPDATE items SET trashed_at=1 WHERE zotero_key='FILE0001'",
  );
  assert.equal(
    await manager.findReviewAnnotation(articleKey, "Quoted passage"),
    null,
  );
});

test("an inbox recommendation can be resolved past the recent evidence cap without bypassing visibility", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      Libraries: { userLibraryID: 1, getAll: () => [] },
      Prefs: { get: () => undefined, set() {} },
    },
  });
  const manager = DatabaseManager.getInstance();
  manager.run = (operation) => operation();
  manager.db = db;
  manager.repository = repo;
  const now = Date.now();
  const old = now - 400 * 86400000;
  for (const libraryID of [1, 2]) {
    await repo.record({
      event: "add",
      sourceType: "item",
      sourceID: "old-" + libraryID,
      article: {
        key: "PAPER001",
        libraryID,
        itemType: "book",
        title: "Paper",
        article: {},
      },
      subject: {
        key: "NOTE0001",
        libraryID,
        itemType: "note",
        parentKey: "PAPER001",
        body: "Idea " + libraryID,
      },
      timestamp: old,
    });
  }
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "recent",
    subject: {
      key: "RECENT",
      libraryID: 1,
      itemType: "note",
      body: "Recent text",
    },
    timestamp: now,
  });
  db.sqlite
    .exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<2000)
    INSERT INTO activities(occurred_at,timestamp,recorded_at,event_type,subject_item_id,source_type,source_event,source_id,details_json,content_id,visible)
    SELECT x,timestamp,x,'note_add',subject_item_id,'item','add','copy-'||x,details_json,content_id,1 FROM activities JOIN n WHERE source_id='recent'`);
  assert.equal(await manager.ensureRediscoverNotification(), true);
  const { NotificationRepository } = loadTS("src/modules/db/notifications.ts");
  const [message] = await new NotificationRepository(db).list();
  assert.equal(message.payload.annotationKey, null);
  const { articleKey, libraryID } = message.payload;
  assert.deepEqual(
    { articleKey, libraryID },
    { articleKey: "PAPER001", libraryID: 1 },
  );
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const discovery = new DiscoveryRepository(db, repo);
  const recent = await discovery.read(libraryID);
  assert.equal(recent.rows.length, 2000);
  assert.ok(!recent.rows.some((row) => row.articleKey === articleKey));
  const query = db.queryAsync.bind(db);
  let targeted = false;
  db.queryAsync = async (sql, params) => {
    if (params?.includes(articleKey)) {
      targeted = true;
      const plan = db.sqlite
        .prepare("EXPLAIN QUERY PLAN " + sql)
        .all(...params);
      assert.ok(
        plan.some(({ detail }) =>
          /SEARCH a USING INDEX activities_article_time \(article_id=/.test(
            detail,
          ),
        ),
      );
    }
    return query(sql, params);
  };
  const lookup = (excludedItems = "") =>
    discovery.read(libraryID, { articleKey, excludedItems });
  const data = await lookup();
  assert.ok(targeted);
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].noteText, "Idea 1");
  db.queryAsync = query;
  assert.equal((await lookup('["library:1:key:PAPER001"]')).rows.length, 0);
  await db.queryAsync(
    "UPDATE items SET trashed_at=1 WHERE zotero_key='NOTE0001' AND library_id=1",
  );
  assert.equal((await lookup()).rows.length, 0);
  assert.equal((await repo.reviewRows(now, 2000)).length, 0);
});

test("only newest 2000 candidates scanned even when HTML notes are blank, projection remains bounded", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "older",
    subject: {
      key: "OLD",
      libraryID: 1,
      itemType: "note",
      body: "older thought",
    },
    timestamp: 1600000000000,
  });
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "blank",
    subject: {
      key: "BLANK",
      libraryID: 1,
      itemType: "note",
      body: "<p>&nbsp;</p>",
    },
    timestamp: 1700000000000,
  });
  db.sqlite
    .exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<2000)
    INSERT INTO activities(occurred_at,timestamp,recorded_at,event_type,subject_item_id,source_type,source_event,source_id,details_json,content_id,visible)
    SELECT x,'2026-01-01 00:00:00',x,'note_add',subject_item_id,'item','add','blank-'||x,details_json,content_id,1 FROM activities JOIN n WHERE id=2`);
  const query = db.queryAsync.bind(db);
  let scanned = 0;
  db.queryAsync = async (sql, params) => {
    assert.equal(sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(), "select");
    const rows = await query(sql, params);
    if (sql.includes("discovery_kind")) scanned += rows.length;
    return rows;
  };
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const data = await new DiscoveryRepository(db, repo).read(1);
  assert.equal(scanned, 2000);
  assert.equal(data.rows.length, 0);
});

test("annotation text is plain and content projection never selects complete bodies", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  const text = "If x < y and z > q, continue";
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "annotation",
    subject: {
      key: "ANNOT",
      libraryID: 1,
      itemType: "annotation",
      body: text,
      comment: "c".repeat(20000),
    },
    timestamp: 1700000000000,
  });
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    assert.equal(sql.includes("c.body content_body"), false);
    assert.equal(sql.includes("cc.body comment_body"), false);
    return query(sql, params);
  };
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const data = await new DiscoveryRepository(db, repo).read(1);
  assert.equal(data.rows[0].annotationText, text);
  assert.equal(data.rows[0].annotationComment.length, 16000);
});

test("review rejects cross-library ancestors, invalid library selections and unbounded scans", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  for (const libraryID of [1, 2]) {
    await repo.record({
      event: "add",
      sourceType: "item",
      sourceID: `n${libraryID}`,
      subject: {
        key: `N${libraryID}`,
        libraryID,
        itemType: "note",
        body: "idea",
      },
      timestamp: 1700000000000 + libraryID,
    });
  }
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const discovery = new DiscoveryRepository(db, repo);
  assert.equal((await discovery.read(1)).rows.length, 1);
  await db.queryAsync(
    "UPDATE items SET parent_item_id=(SELECT id FROM items WHERE zotero_key='N2') WHERE zotero_key='N1'",
  );
  assert.equal((await discovery.read(1)).rows.length, 0);
  for (const library of [0, undefined, [1, 2]]) {
    await assert.rejects(discovery.read(library), /library/i);
  }
  await assert.rejects(discovery.read(1, { articleKey: "" }), /target/i);
  await assert.rejects(discovery.read(1, { limit: 2001 }), /limit/i);
});

test("preview windows skip a leading citation tag so notes stay readable", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  const body =
    '<div data-schema-version="9" data-citation-items="' +
    "%5B%7B%22uris%22%3A%5B%22http%3A%2F%2Fzotero.org%22%5D%7D%5D".repeat(200) +
    '"><div class="markdown"><h1>Chapter</h1><p>Dialogue</p></div>';
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "cite",
    subject: { key: "CITE", libraryID: 1, itemType: "note", body },
    timestamp: 1700000000000,
  });
  await repo.record({
    event: "add",
    sourceType: "item",
    sourceID: "plain",
    subject: {
      key: "PLAIN",
      libraryID: 1,
      itemType: "note",
      body: "plain thought",
    },
    timestamp: 1700000001000,
  });
  const summary = await repo.getActivities(undefined, 0, false, {
    summary: true,
    visibleOnly: true,
  });
  const cited = summary.find((r) => r.noteKey === "CITE");
  assert.ok(!cited.noteText.includes("data-citation-items"));
  assert.ok(cited.noteText.startsWith('<div class="markdown">'));
  assert.equal(
    summary.find((r) => r.noteKey === "PLAIN").noteText,
    "plain thought",
  );
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const data = await new DiscoveryRepository(db, repo).read(1);
  const row = data.rows.find((r) => r.noteKey === "CITE");
  assert.ok(row.noteText.includes("<h1>Chapter</h1>"));
  assert.ok(!row.noteText.includes("data-citation-items"));
});
test("annotation headings match the full snapshot and library in history, previews and review suggestions", async () => {
  const db = new Connection();
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const repo = new ActivityRepository(db, hash);
  const { AnnotationTitles } = loadTS("src/modules/db/annotation-titles.ts");
  const titles = new AnnotationTitles(db);
  const text = "same prefix ".repeat(30);
  for (const [i, libraryID, body, comment] of [
    [1, 1, text + "first", ""],
    [2, 1, text + "second", ""],
    [3, 2, text + "second", ""],
    [4, 1, text + "second", "changed"],
  ]) {
    await repo.record({
      event: "add",
      sourceType: "item",
      sourceID: String(i),
      subject: { key: "ANN", libraryID, itemType: "annotation", body, comment },
      timestamp: 1700000000000 + i * 1000,
    });
  }
  const row = {
    libraryId: 1,
    key: "ANN",
    text: text + "second",
    comment: "",
    language: "en-US",
    fingerprint: "f",
    attachmentKey: "PDF",
  };
  await titles.observe(row);
  await titles.save(row, "Evidence limits", "Small sample.");
  for (const summary of [true, false]) {
    const rows = await repo.getActivities(undefined, 0, false, { summary });
    assert.equal(rows.length, 4);
    assert.deepEqual(
      Array.from(
        rows.filter((r) => r.annotationTitle),
        (r) => r.activityId,
      ),
      ["2"],
    );
  }
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const data = await new DiscoveryRepository(db, repo).read(1);
  const headings = data.rows.filter((r) => r.annotationTitle);
  assert.equal(headings.length, 1);
  const [e] = headings;
  assert.equal(e.activityId, "2");
  assert.equal(e.annotationTitle, "Evidence limits");
  assert.equal(e.annotationAIComment, "Small sample.");
  assert.equal(e.annotationText, text + "second");
});
