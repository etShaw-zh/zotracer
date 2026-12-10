const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Connection, loadTS } = require("./helpers/sqlite.cjs");
const paper = (id = 1, libraryID = 1) => ({
  localID: id,
  key: `PAPER${id}`,
  libraryID,
  itemType: "journalArticle",
  title: `Paper ${id}`,
  article: { creators: [] },
  tags: [],
});
async function setup() {
  const db = new Connection();
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  const { HistoryBackfillRepository } = loadTS(
    "src/modules/db/history-backfill.ts",
  );
  return { db, repo: new HistoryBackfillRepository(db) };
}
const state = () => ({
  ruleVersion: 1,
  sourceKey: "test",
  status: "running",
  cursor: 0,
  upperBound: 10,
  total: 10,
  imported: 0,
  skipped: 0,
  startedAt: Date.now(),
  updatedAt: Date.now(),
  completedAt: null,
  error: "",
});
test("historical add activities retain UTC-derived time, provenance and durable progress without duplicating existing identities", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const activities = new ActivityRepository(db);
  await activities.record({
    event: "add",
    sourceType: "item",
    sourceID: "1",
    article: paper(1),
    subject: paper(1),
    timestamp: 1000,
  });
  let result = await repo.commit([
    { cursor: 1, item: paper(1), dateAdded: "2020-01-02 03:04:05" },
    { cursor: 2, item: paper(2), dateAdded: "2020-01-02 03:04:05" },
  ]);
  assert.equal(result.cursor, 2);
  assert.equal(result.imported, 1);
  assert.equal(result.skipped, 1);
  result = await repo.commit([
    { cursor: 3, item: paper(2), dateAdded: "2020-01-02 03:04:05" },
  ]);
  assert.equal(result.imported, 1);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    2,
  );
  const recovered = (await activities.getActivities()).find(
    (r) => r.articleKey === "PAPER2",
  );
  assert.equal(recovered.activityType, "add_item");
  assert.equal(recovered.origin, "zotero-date-added");
  const saved = (
    await db.queryAsync(
      "SELECT occurred_at,recorded_at FROM activities WHERE source_id='history:1:PAPER2'",
    )
  )[0];
  assert.equal(saved.occurred_at, Date.UTC(2020, 0, 2, 3, 4, 5));
  assert.ok(saved.recorded_at > saved.occurred_at);
  assert.equal((await repo.read()).cursor, 3);
});
test("checkpoint and historical events roll back together on a failed batch", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  db.sqlite.exec(
    "CREATE TRIGGER fail_second BEFORE INSERT ON activities WHEN NEW.source_id='history:1:PAPER2' BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  await assert.rejects(
    () =>
      repo.commit(
        [1, 2].map((id) => ({
          cursor: id,
          item: paper(id),
          dateAdded: "2020-01-02 03:04:05",
        })),
      ),
    /test failure/,
  );
  assert.equal((await repo.read()).cursor, 0);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    0,
  );
});
test("a native add arriving after historical recovery replaces its inferred provenance instead of duplicating it", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  await repo.commit([
    { cursor: 1, item: paper(), dateAdded: "2020-01-02 03:04:05" },
  ]);
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const records = new ActivityRepository(db);
  await records.record({
    event: "add",
    sourceType: "item",
    sourceID: "1",
    article: paper(),
    subject: paper(),
    timestamp: Date.now(),
  });
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    1,
  );
  assert.equal((await records.getActivities())[0].origin, undefined);
});
test("invalid dates and missing or ineligible items are skipped without inventing history", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  await repo.commit([
    { cursor: 1, item: paper(), dateAdded: "2020-02-31 00:00:00" },
    { cursor: 2, item: null, dateAdded: "2020-01-01 00:00:00" },
    {
      cursor: 3,
      item: { ...paper(3), itemType: "attachment" },
      dateAdded: "2020-01-01 00:00:00",
    },
    {
      cursor: 4,
      item: { ...paper(4), itemType: "feedItem" },
      dateAdded: "2020-01-01 00:00:00",
    },
  ]);
  assert.equal((await repo.read()).skipped, 4);
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM activities"))[0].n,
    0,
  );
});
test("schema 3 upgrades without rewriting activities or losing history", async () => {
  const { db } = await setup();
  await db.queryAsync("DROP TABLE history_backfill");
  await db.queryAsync("DELETE FROM schema_migrations WHERE version>3");
  await db.queryAsync("INSERT OR IGNORE INTO schema_migrations VALUES (3,0)");
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  assert.equal(
    (
      await db.queryAsync("SELECT max(version) version FROM schema_migrations")
    )[0].version,
    loadTS("src/modules/db/schema.ts").SCHEMA_VERSION,
  );
  assert.ok(
    (
      await db.queryAsync(
        "SELECT name FROM sqlite_master WHERE name='history_backfill'",
      )
    ).length,
  );
});
test("background worker resumes a saved cursor, skips completed runs and supports an idempotent manual recheck", async () => {
  const { repo } = await setup();
  const { runHistoryBackfill } = loadTS("src/modules/historyBackfill.ts");
  let stopped = false,
    reads = 0;
  const source = {
    sourceKey: "test",
    describe: async () => ({ upperBound: 3, total: 3 }),
    read: async (cursor) => {
      reads++;
      return [1, 2, 3]
        .filter((id) => id > cursor)
        .slice(0, 1)
        .map((id) => ({ id, dateAdded: "2020-01-01 00:00:00" }));
    },
    snapshot: async (row) => paper(row.id),
  };
  const store = {
    read: () => repo.read(),
    save: (value) => repo.save(value),
    commit: (rows) => repo.commit(rows),
  };
  await runHistoryBackfill(store, source, {
    isStopped: () => stopped,
    yield: async () => {
      stopped = true;
    },
  });
  assert.equal((await repo.read()).cursor, 1);
  assert.equal((await repo.read()).status, "running");
  stopped = false;
  await runHistoryBackfill(store, source, {
    isStopped: () => false,
    yield: async () => {},
  });
  assert.equal((await repo.read()).status, "complete");
  assert.equal((await repo.read()).imported, 3);
  const oldReads = reads;
  await runHistoryBackfill(store, source);
  assert.equal(reads, oldReads);
  await runHistoryBackfill(store, source, { force: true });
  assert.equal((await repo.read()).imported, 0);
  assert.equal((await repo.read()).skipped, 3);
});

test("native source reads undeleted personal/group documents, notes and annotations and filters trashed ancestors", async () => {
  const native = new Connection();
  native.sqlite.exec(
    "CREATE TABLE items(itemID INTEGER,libraryID INTEGER,itemTypeID INTEGER,dateAdded TEXT); CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT); CREATE TABLE deletedItems(itemID INTEGER); INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'note'),(3,'attachment'),(4,'annotation'); INSERT INTO items VALUES(1,1,1,'2020-01-01 00:00:00'),(2,2,1,'2020-01-02 00:00:00'),(3,3,1,'2020-01-03 00:00:00'),(4,1,2,'2020-01-04 00:00:00'),(5,1,3,'2020-01-05 00:00:00'),(6,1,4,'2020-01-06 00:00:00'),(7,1,1,'2020-01-07 00:00:00'); INSERT INTO deletedItems VALUES(7)",
  );
  const makeItem = (props) => ({
    getField: (name) => props.fields?.[name] || "",
    getTags: () => props.tags || [],
    getCollections: () => props.collections || [],
    getCreators: () => props.creators || [],
    getNote: () => props.note || "",
    isRegularItem: () =>
      !["note", "attachment", "annotation"].includes(props.itemType),
    loadAllData: async () => {},
    deleted: false,
    isFeedItem: false,
    ...props,
  });
  const nativeItems = new Map([
    [
      1,
      makeItem({
        id: 1,
        key: "PAPER1",
        libraryID: 1,
        itemType: "journalArticle",
        fields: { title: "Paper 1" },
      }),
    ],
    [
      5,
      makeItem({
        id: 5,
        key: "ATT1",
        libraryID: 1,
        itemType: "attachment",
        parentID: 1,
      }),
    ],
    [
      6,
      makeItem({
        id: 6,
        key: "ANN1",
        libraryID: 1,
        itemType: "annotation",
        parentID: 5,
        annotationType: "underline",
        annotationColor: "#ffd400",
        annotationText: "Quoted text",
        annotationComment: "My thought",
        tags: [{ tag: "methods" }],
      }),
    ],
    [
      4,
      makeItem({
        id: 4,
        key: "NOTE1",
        libraryID: 1,
        itemType: "note",
        parentID: null,
        note: "<p>Standalone note</p>",
      }),
    ],
    [
      8,
      makeItem({
        id: 8,
        key: "TRASHED_ATT",
        libraryID: 1,
        itemType: "attachment",
        parentID: 1,
        deleted: true,
      }),
    ],
    [
      9,
      makeItem({
        id: 9,
        key: "ORPHAN_ANN",
        libraryID: 1,
        itemType: "annotation",
        parentID: 8,
        annotationType: "highlight",
        annotationText: "Should be skipped",
      }),
    ],
    [
      10,
      makeItem({
        id: 10,
        key: "GROUP_ATT",
        libraryID: 2,
        itemType: "attachment",
        parentID: 2,
      }),
    ],
    [
      2,
      makeItem({
        id: 2,
        key: "PAPER2",
        libraryID: 2,
        itemType: "journalArticle",
        fields: { title: "Group Paper" },
      }),
    ],
    [
      11,
      makeItem({
        id: 11,
        key: "GROUP_ANN",
        libraryID: 2,
        itemType: "annotation",
        parentID: 10,
        annotationType: "highlight",
        annotationText: "Shared quote",
      }),
    ],
  ]);
  const { ZoteroHistorySource } = loadTS("src/modules/historyBackfill.ts", {
    Zotero: {
      Libraries: {
        getAll: () => [
          { libraryID: 1, libraryType: "user" },
          { libraryID: 2, libraryType: "group" },
          { libraryID: 3, libraryType: "feed" },
        ],
      },
      Items: {
        getAsync: async (id) => nativeItems.get(id) || null,
      },
      DataDirectory: { dir: "/mock" },
      DB: native,
    },
  });
  const source = new ZoteroHistorySource();
  assert.deepEqual(JSON.parse(JSON.stringify(await source.describe())), {
    upperBound: 6,
    total: 4,
  });
  assert.deepEqual(
    (await source.read(0, 6, 25)).map((r) => r.id),
    [1, 2, 4, 6],
  );
  const annSnap = await source.snapshot({
    id: 6,
    dateAdded: "2020-01-06 00:00:00",
  });
  assert.equal(annSnap.item.itemType, "annotation");
  assert.equal(annSnap.item.body, "Quoted text");
  assert.equal(annSnap.item.comment, "My thought");
  assert.equal(annSnap.item.parentKey, "ATT1");
  assert.equal(annSnap.attachment.key, "ATT1");
  assert.equal(annSnap.attachment.parentKey, "PAPER1");
  assert.equal(annSnap.article.key, "PAPER1");
  assert.equal(annSnap.attribution, "personal");

  const noteSnap = await source.snapshot({
    id: 4,
    dateAdded: "2020-01-04 00:00:00",
  });
  assert.equal(noteSnap.item.itemType, "note");
  assert.equal(noteSnap.item.body, "<p>Standalone note</p>");
  assert.equal(noteSnap.item.parentKey, null);
  assert.equal(noteSnap.article, null);
  assert.equal(noteSnap.attribution, "personal");

  assert.equal(
    await source.snapshot({ id: 9, dateAdded: "2020-01-06 00:00:00" }),
    null,
  );

  const groupAnnSnap = await source.snapshot({
    id: 11,
    dateAdded: "2020-01-06 00:00:00",
  });
  assert.equal(groupAnnSnap.attribution, "shared-unattributed");
  assert.equal(groupAnnSnap.article.key, "PAPER2");
});

test("historical annotations and notes store deduplicated content, ancestry, attribution and feed Discovery", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const { DiscoveryRepository } = loadTS("src/modules/db/discovery.ts");
  const activities = new ActivityRepository(db);
  const discovery = new DiscoveryRepository(db, activities);

  const article = paper(1, 1);
  const attachment = {
    localID: 10,
    key: "ATT10",
    libraryID: 1,
    itemType: "attachment",
    parentKey: article.key,
    title: "paper.pdf",
  };
  const annotation = {
    localID: 11,
    key: "ANN11",
    libraryID: 1,
    itemType: "annotation",
    parentKey: attachment.key,
    annotationType: "underline",
    color: "#ffd400",
    body: "Key claim",
    comment: "Verify against dataset",
    tags: [{ tag: "theory" }],
  };
  const childNote = {
    localID: 12,
    key: "NOTE12",
    libraryID: 1,
    itemType: "note",
    parentKey: article.key,
    body: "<p>Synthesis paragraph</p>",
    tags: [{ tag: "draft" }],
  };
  const groupArticle = paper(2, 2);
  const groupNote = {
    localID: 22,
    key: "NOTE22",
    libraryID: 2,
    itemType: "note",
    parentKey: groupArticle.key,
    body: "<p>Teammate note</p>",
  };

  const result = await repo.commit([
    {
      cursor: 1,
      item: annotation,
      attachment,
      article,
      attribution: "personal",
      dateAdded: "2025-03-10 08:00:00",
    },
    {
      cursor: 2,
      item: childNote,
      article,
      attribution: "personal",
      dateAdded: "2025-03-11 09:30:00",
    },
    {
      cursor: 3,
      item: groupNote,
      article: groupArticle,
      attribution: "shared-unattributed",
      dateAdded: "2025-03-12 10:00:00",
    },
  ]);
  assert.equal(result.imported, 3);
  assert.equal(result.skipped, 0);

  const projected = await activities.getActivities();
  const annRow = projected.find((r) => r.annotationKey === "ANN11");
  assert.equal(annRow.activityType, "underline_annotation");
  assert.equal(annRow.origin, "zotero-date-added");
  assert.equal(annRow.attribution, "personal");
  assert.equal(annRow.articleKey, "PAPER1");
  assert.equal(annRow.attachmentKey, "ATT10");
  assert.equal(annRow.annotationText, "Key claim");
  assert.equal(annRow.annotationComment, "Verify against dataset");
  assert.equal(annRow.annotationColor, "#ffd400");

  const noteRow = projected.find((r) => r.noteKey === "NOTE12");
  assert.equal(noteRow.activityType, "add_note");
  assert.equal(noteRow.origin, "zotero-date-added");
  assert.equal(noteRow.attribution, "personal");
  assert.equal(noteRow.articleKey, "PAPER1");
  assert.equal(noteRow.noteText, "<p>Synthesis paragraph</p>");

  const groupRow = projected.find((r) => r.noteKey === "NOTE22");
  assert.equal(groupRow.attribution, "shared-unattributed");

  // Discovery sees personal recovered notes/annotations in personal mode and shared ones in collaborative mode.
  const personalDiscovery = await discovery.read(1);
  assert.deepEqual(
    [...personalDiscovery.rows.map((r) => r.annotationKey || r.noteKey)].sort(),
    ["ANN11", "NOTE12"],
  );
  const sharedDiscovery = await discovery.read(2, { shared: true });
  assert.deepEqual([...sharedDiscovery.rows.map((r) => r.noteKey)], ["NOTE22"]);

  // Subsequent color-only modification does not duplicate unchanged annotation text.
  await activities.record({
    event: "modify",
    sourceType: "item",
    sourceID: "11",
    article,
    attachment,
    subject: { ...annotation, color: "#2ea8e5" },
    timestamp: Date.UTC(2025, 3, 1, 10, 0, 0),
  });
  const modRow = (await activities.getActivities()).find(
    (r) =>
      r.annotationKey === "ANN11" && r.activityType === "modify_annotation",
  );
  assert.ok(modRow);
  assert.equal(modRow.annotationColor, "#2ea8e5");
  assert.equal(modRow.annotationText, null);
  assert.equal(modRow.annotationComment, null);
});

test("live annotation add replaces an inferred zotero-date-added row with full content and metadata", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const records = new ActivityRepository(db);
  const article = paper(1, 1);
  const attachment = {
    localID: 10,
    key: "ATT10",
    libraryID: 1,
    itemType: "attachment",
    parentKey: article.key,
  };
  const annotation = {
    localID: 11,
    key: "ANN11",
    libraryID: 1,
    itemType: "annotation",
    parentKey: attachment.key,
    annotationType: "highlight",
    color: "#ffd400",
    body: "Initial text",
    comment: "",
    tags: [],
  };
  await repo.commit([
    {
      cursor: 1,
      item: annotation,
      attachment,
      article,
      attribution: "personal",
      dateAdded: "2025-05-01 00:00:00",
    },
  ]);
  await records.record({
    event: "add",
    sourceType: "item",
    sourceID: "11",
    article,
    attachment,
    subject: {
      ...annotation,
      body: "Live observed text",
      comment: "Fresh note",
    },
    timestamp: Date.UTC(2025, 5, 1, 12, 0, 0),
  });
  const rows = await records.getActivities();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].origin, undefined);
  assert.equal(rows[0].activityType, "highlight_annotation");
  assert.equal(rows[0].annotationText, "Live observed text");
  assert.equal(rows[0].annotationComment, "Fresh note");
  assert.equal(rows[0].articleKey, "PAPER1");
  assert.equal(rows[0].attachmentKey, "ATT10");
});
test("a failed source can resume from the last committed batch", async () => {
  const { repo } = await setup();
  const { runHistoryBackfill } = loadTS("src/modules/historyBackfill.ts");
  let fail = true;
  const source = {
    sourceKey: "test",
    describe: async () => ({ upperBound: 2, total: 2 }),
    read: async (cursor) =>
      cursor < 2 ? [{ id: cursor + 1, dateAdded: "2020-01-01 00:00:00" }] : [],
    snapshot: async (row) => {
      if (row.id === 2 && fail) throw Error("source unavailable");
      return paper(row.id);
    },
  };
  await assert.rejects(
    () => runHistoryBackfill(repo, source),
    /source unavailable/,
  );
  assert.equal((await repo.read()).status, "failed");
  assert.equal((await repo.read()).cursor, 1);
  fail = false;
  await runHistoryBackfill(repo, source);
  assert.equal((await repo.read()).status, "complete");
  assert.equal((await repo.read()).imported, 2);
});

test("failure before the first batch leaves a retryable failure marker", async () => {
  const { repo } = await setup();
  const { runHistoryBackfill } = loadTS("src/modules/historyBackfill.ts");
  const source = {
    sourceKey: "test",
    describe: async () => {
      throw Error("native query failed");
    },
    read: async () => [],
    snapshot: async () => null,
  };
  await assert.rejects(
    () => runHistoryBackfill(repo, source),
    /native query failed/,
  );
  assert.equal((await repo.read()).status, "failed");
  source.describe = async () => ({ upperBound: 0, total: 0 });
  await runHistoryBackfill(repo, source);
  assert.equal((await repo.read()).status, "complete");
});

test("importer metadata note filter excludes Scopus, Wayback, arXiv and WoS machine notes while keeping user and clipped notes", () => {
  const { isImportedMetadataNote } = loadTS(
    "src/modules/importedNoteFilter.ts",
  );
  // Scopus
  assert.equal(
    isImportedMetadataNote("<p>Cited by: 0</p>", { hasParent: true }),
    true,
  );
  assert.equal(
    isImportedMetadataNote(
      "<p>Cited by: 3; All Open Access; Gold Open Access</p>",
      { hasParent: true },
    ),
    true,
  );
  assert.equal(
    isImportedMetadataNote("Cited by: 1437", { hasParent: true }),
    true,
  );

  // Wayback Machine / Robust Links (even across large timestamp gaps)
  assert.equal(
    isImportedMetadataNote(
      '<p>Version URL: &lt;a href="https://web.archive.org/web/20211113/https://example.com"&gt;snapshot&lt;/a&gt;</p>',
      {
        hasParent: true,
        noteDateAdded: "2022-05-01 10:00:00",
        parentDateAdded: "2021-01-01 00:00:00",
      },
    ),
    true,
  );
  assert.equal(
    isImportedMetadataNote("Version URL: https://web.archive.org/web/2021", {
      hasParent: true,
    }),
    true,
  );

  // arXiv Comment (only when added within 5s of parent)
  assert.equal(
    isImportedMetadataNote("<p>Comment: 20 pages, 9 figures</p>", {
      hasParent: true,
      noteDateAdded: "2024-03-01 12:00:02",
      parentDateAdded: "2024-03-01 12:00:00",
    }),
    true,
  );
  assert.equal(
    isImportedMetadataNote("<p>Comment: my manual reading reflection</p>", {
      hasParent: true,
      noteDateAdded: "2024-03-01 15:00:00",
      parentDateAdded: "2024-03-01 12:00:00",
    }),
    false,
  );

  // Web of Science conference date/location (single-month and cross-month)
  assert.equal(
    isImportedMetadataNote(
      "<p>27th International Conference on Artificial Intelligence in Education-AIED, Seoul, SOUTH KOREA, JUN 22-26, 2025</p>",
      { hasParent: true },
    ),
    true,
  );
  assert.equal(
    isImportedMetadataNote(
      "<p>2025 Conference on Human Factors in Computing Systems-CHI, Yokohama, JAPAN, APR 26-MAY 01, 2025</p>",
      { hasParent: true },
    ),
    true,
  );

  // Clipped web/WeChat notes, user notes, and standalone notes must remain included
  assert.equal(
    isImportedMetadataNote(
      "<h1>初学Meta分析</h1><p data-mpa-powered-by='yiban.io'>正文内容...</p>",
      {
        hasParent: true,
        noteDateAdded: "2024-05-01 10:00:00",
        parentDateAdded: "2024-05-01 10:00:00",
      },
    ),
    false,
  );
  assert.equal(
    isImportedMetadataNote("<p>个人学习环境中的三个交互级别</p>", {
      hasParent: true,
      noteDateAdded: "2024-05-01 10:00:00",
      parentDateAdded: "2024-05-01 10:00:00",
    }),
    false,
  );
  assert.equal(
    isImportedMetadataNote("<p>Cited by: 0</p>", { hasParent: false }),
    false,
  );
});

test("rescan removes previously recovered importer metadata notes while keeping live-observed notes", async () => {
  const { db, repo } = await setup();
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const activities = new ActivityRepository(db);

  // Seed a genuine live-observed note on a paper that should never be touched
  const parentPaper = paper(1, 1);
  const liveNote = {
    localID: 10,
    key: "LIVE_NOTE",
    libraryID: 1,
    itemType: "note",
    parentKey: parentPaper.key,
    body: "<p>Cited by: 0</p>",
    tags: [],
  };
  await activities.record({
    event: "add",
    sourceType: "item",
    sourceID: "10",
    article: parentPaper,
    subject: liveNote,
    timestamp: Date.UTC(2025, 0, 1, 0, 0, 0),
  });

  // Seed an older ruleVersion=3 recovered Scopus metadata note
  await repo.save({ ...state(), ruleVersion: 3, status: "running" });
  const scopusNote = {
    localID: 11,
    key: "SCOPUS_NOTE",
    libraryID: 1,
    itemType: "note",
    parentKey: parentPaper.key,
    body: "<p>Cited by: 12; All Open Access</p>",
    tags: [],
  };
  await repo.commit([
    {
      cursor: 1,
      item: scopusNote,
      article: parentPaper,
      attribution: "personal",
      dateAdded: "2024-06-01 10:00:00",
    },
  ]);
  assert.equal((await activities.getActivities()).length, 2);

  // Now run ZoteroHistorySource + runHistoryBackfill (ruleVersion 4)
  const native = new Connection();
  native.sqlite.exec(
    "CREATE TABLE items(itemID INTEGER,libraryID INTEGER,itemTypeID INTEGER,dateAdded TEXT); CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT); CREATE TABLE deletedItems(itemID INTEGER); INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'note'); INSERT INTO items VALUES(1,1,1,'2024-06-01 10:00:00'),(10,1,2,'2025-01-01 00:00:00'),(11,1,2,'2024-06-01 10:00:00');",
  );
  const makeItem = (props) => ({
    getField: (name) => props.fields?.[name] || "",
    getTags: () => props.tags || [],
    getCollections: () => [],
    getCreators: () => [],
    getNote: () => props.note || "",
    isRegularItem: () => props.itemType !== "note",
    loadAllData: async () => {},
    deleted: false,
    isFeedItem: false,
    ...props,
  });
  const items = new Map([
    [
      1,
      makeItem({
        id: 1,
        key: "PAPER1",
        libraryID: 1,
        itemType: "journalArticle",
        dateAdded: "2024-06-01 10:00:00",
        fields: { title: "Paper 1" },
      }),
    ],
    [
      10,
      makeItem({
        id: 10,
        key: "LIVE_NOTE",
        libraryID: 1,
        itemType: "note",
        parentID: 1,
        note: "<p>Cited by: 0</p>",
      }),
    ],
    [
      11,
      makeItem({
        id: 11,
        key: "SCOPUS_NOTE",
        libraryID: 1,
        itemType: "note",
        parentID: 1,
        note: "<p>Cited by: 12; All Open Access</p>",
      }),
    ],
  ]);
  const { ZoteroHistorySource: Source, runHistoryBackfill: runner } = loadTS(
    "src/modules/historyBackfill.ts",
    {
      Zotero: {
        Libraries: { getAll: () => [{ libraryID: 1, libraryType: "user" }] },
        Items: { getAsync: async (id) => items.get(id) || null },
        DataDirectory: { dir: "/mock" },
        DB: native,
      },
    },
  );
  const store = {
    read: () => repo.read(),
    save: (v) => repo.save(v),
    commit: (entries) => repo.commit(entries),
  };
  await runner(store, new Source());
  const finalRows = await activities.getActivities();
  assert.equal(
    finalRows.some((r) => r.noteKey === "SCOPUS_NOTE"),
    false,
  );
  assert.equal(
    finalRows.some((r) => r.noteKey === "LIVE_NOTE"),
    true,
  );
  assert.equal(
    finalRows.some(
      (r) => r.articleKey === "PAPER1" && r.activityType === "add_item",
    ),
    true,
  );
});

test("one commit resolves each tag and author identity once", async () => {
  const { db, repo } = await setup();
  await repo.save(state());
  let tagSelects = 0;
  let authorSelects = 0;
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    if (sql.startsWith("SELECT id FROM tags")) tagSelects++;
    if (sql.startsWith("SELECT id FROM authors")) authorSelects++;
    return query(sql, params);
  };
  const shared = {
    tags: [{ tag: "shared" }, { tag: "other" }],
    article: {
      creators: [
        {
          firstName: "Ann",
          lastName: "Lee",
          creatorType: "author",
          creatorID: 7,
        },
      ],
    },
  };
  await repo.commit([
    {
      cursor: 1,
      item: { ...paper(1), ...shared },
      dateAdded: "2020-01-02 03:04:05",
    },
    {
      cursor: 2,
      item: { ...paper(2), ...shared },
      dateAdded: "2020-01-02 03:04:05",
    },
  ]);
  assert.equal(tagSelects, 2, "each distinct tag is resolved once");
  assert.equal(authorSelects, 1, "the shared author identity is resolved once");
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM item_tags"))[0].n,
    4,
    "every tag link is still written",
  );
});
test("paged history reads stay on the items rowid order instead of sorting the remaining range", async () => {
  const native = new Connection();
  native.sqlite.exec(
    "CREATE TABLE items(itemID INTEGER PRIMARY KEY,libraryID INTEGER,itemTypeID INTEGER,dateAdded TEXT); CREATE INDEX idx_items_library ON items(libraryID); CREATE TABLE itemTypes(itemTypeID INTEGER PRIMARY KEY,typeName TEXT); CREATE TABLE deletedItems(itemID INTEGER PRIMARY KEY); INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'note'),(3,'attachment'),(4,'annotation')",
  );
  const insert = native.sqlite.prepare("INSERT INTO items VALUES(?,?,?,?)");
  for (let id = 1; id <= 400; id++)
    insert.run(id, id % 10 === 0 ? 2 : 1, 1 + (id % 4), "2020-01-01 00:00:00");
  const issued = [];
  const query = native.queryAsync.bind(native);
  native.queryAsync = async (sql, params) => {
    issued.push(sql);
    return query(sql, params);
  };
  const { ZoteroHistorySource } = loadTS("src/modules/historyBackfill.ts", {
    Zotero: {
      Libraries: {
        getAll: () => [
          { libraryID: 1, libraryType: "user" },
          { libraryID: 2, libraryType: "group" },
        ],
      },
      Items: { getAsync: async () => null },
      DataDirectory: { dir: "/mock" },
      DB: native,
    },
  });
  const source = new ZoteroHistorySource();
  const ids = (await source.read(0, 400, 25)).map((row) => row.id);
  assert.equal(ids.length, 25);
  assert.deepEqual(
    ids,
    [...ids].sort((a, b) => a - b),
    "candidates must stay in ascending itemID order",
  );
  const paged = issued.find((sql) => sql.includes("ORDER BY i.itemID"));
  assert.ok(paged, "the paged read query must be issued");
  const plan = native.sqlite
    .prepare("EXPLAIN QUERY PLAN " + paged)
    .all(1, 2, 0, 400, 25)
    .map((row) => row.detail)
    .join(" | ");
  assert.ok(
    plan.includes("USING INTEGER PRIMARY KEY"),
    `paged read must scan items by rowid: ${plan}`,
  );
  assert.ok(
    !plan.includes("TEMP B-TREE"),
    `paged read must not sort the remaining range: ${plan}`,
  );
});
