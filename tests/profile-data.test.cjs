const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");
const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
const { RadarRepository } = loadTS("src/modules/db/radar.ts");
const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
const { McpRepository } = loadTS("src/modules/db/mcp.ts");

const now = +new Date(2026, 5, 15, 11);
const day = 86400000;
const plain = (value) => JSON.parse(JSON.stringify(value));

async function setup(t) {
  const db = new Connection();
  await initializeDatabase(db);
  t.after(() => db.closeDatabase());
  const mcp = new McpRepository(db);
  const human = new ActivityRepository(db, hash);
  let serial = 0;
  return {
    db,
    repo: new RadarRepository(db),
    call(action, key, at = now, fields = {}) {
      return mcp.record(
        {
          client: "codex",
          callId: String(++serial),
          action,
          tool: "privateTool",
          libraryId: 1,
          itemKey: key,
          ...fields,
        },
        at,
      );
    },
    record(key, ago, note = false) {
      return human.record({
        event: note ? "add" : "open",
        sourceType: note ? "item" : "file",
        sourceID: String(++serial),
        timestamp: now - day * ago,
        article: { key, libraryID: 1, itemType: "journalArticle", article: {} },
        subject: {
          key: (note ? "note-" : "pdf-") + key,
          libraryID: 1,
          itemType: note ? "note" : "attachment",
          parentKey: key,
          ...(note ? { body: "private note content" } : {}),
        },
      });
    },
  };
}

test("profile keeps human and Agent evidence separate without changing Radar signals", async (t) => {
  const { repo, record, call } = await setup(t);
  await record("main", 5);
  await record("main", 2, true);
  await record("humanOnly", 1);
  const before = plain(await repo.signals(1, "", now));
  await call("fulltext", "main", now - 3 * day);
  await call("pages", "main", now - 3 * day);
  await call("pages", "main", now - 3 * day, {
    client: "local-api",
    agent: "codex",
  });
  await call("annotations", "main", now - 3 * day);
  await call("notes", "main", now);
  await call("metadata", "main", now);
  await call("metadata", "main", now);
  const rows = plain(await repo.profileActivity(1, "", now));
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.find((r) => r.key === "main"),
    {
      libraryId: 1,
      key: "main",
      days: 2,
      lastAt: now - 2 * day,
      notes: 1,
      comments: 0,
      highlights: 0,
      opens: 1,
      activeDays: ["2026-06-10", "2026-06-13"],
      readingDays: ["2026-06-10"],
      agentDays: ["2026-06-12", "2026-06-15"],
      agentActions: [
        "2026-06-12:annotations",
        "2026-06-12:fulltext",
        "2026-06-15:notes",
      ],
      agentReads: 3,
      agentDetails: 1,
      agentDetailDays: ["2026-06-15"],
    },
  );
  assert.equal(rows.find((r) => r.key === "humanOnly").agentReads, 0);
  assert.doesNotMatch(JSON.stringify(rows), /private|codex|callId|tool/);
  assert.deepEqual(plain(await repo.signals(1, "", now)), before);
});

test("profile credits only verified personal targets of focused Agent reads in the past year", async (t) => {
  const { db, repo, record, call } = await setup(t);
  const first = +new Date(2025, 5, 16);
  await call("pages", "tooEarly", first - 1);
  await call("pages", "tooLate", now + 1);
  await call("pages", "noAgent", now, { client: "local-api" });
  await call("fulltext", "agent", first, {
    client: "local-api",
    agent: "codex",
  });
  await call("notes", "group", now, { libraryId: 2 });
  await call("notes", "unavailable", now, { resultCount: 0 });
  await call("notes", undefined);
  const articles = [
    { libraryId: 1, itemKey: "agent" },
    { libraryId: 1, itemKey: "agent" },
    { libraryId: 1, itemKey: "private" },
    { libraryId: 2, itemKey: "group" },
    { libraryId: 1, itemKey: "other" },
  ];
  await call("notes", undefined, now, { libraryId: null, articles });
  await call("metadata", "other", now - day);
  await call("search", undefined, now, { articles });
  await call("write", "agent");
  await call("metadata", undefined, now, {
    articles: Array.from({ length: 50 }, (_, i) => ({
      libraryId: 1,
      itemKey: "batch" + i,
    })),
  });
  for (const key of ["trash", "deleted"]) {
    await record(key, 1);
    await call("fulltext", key);
  }
  await db.queryAsync("UPDATE items SET trashed_at=1 WHERE zotero_key='trash'");
  await db.queryAsync(
    "UPDATE items SET deleted_at=1 WHERE zotero_key='deleted'",
  );
  const rows = plain(
    await repo.profileActivity(
      1,
      JSON.stringify(["library:1:key:private"]),
      now,
    ),
  );
  assert.deepEqual(rows.map((r) => r.key).sort(), ["agent", "other"]);
  assert.deepEqual(
    rows.find((r) => r.key === "agent"),
    {
      libraryId: 1,
      key: "agent",
      days: 0,
      lastAt: 0,
      notes: 0,
      comments: 0,
      highlights: 0,
      opens: 0,
      activeDays: [],
      readingDays: [],
      agentDays: ["2025-06-16", "2026-06-15"],
      agentActions: ["2025-06-16:fulltext", "2026-06-15:notes"],
      agentReads: 2,
      agentDetails: 0,
      agentDetailDays: [],
    },
  );
  const other = rows.find((r) => r.key === "other");
  assert.equal(other.agentReads, 1);
  assert.equal(other.agentDetails, 1);
  assert.deepEqual(other.agentDetailDays, ["2026-06-14"]);
  assert.deepEqual(other.agentDays, ["2026-06-15"]);
  await assert.rejects(repo.profileActivity(-1, "", now));
});

test("profile feedback uses the time of the useful vote, not import or publication time", async (t) => {
  const { db, repo } = await setup(t);
  for (const [id, at, value] of [
    ["first", now - day, "useful"],
    ["second", now, "useful"],
    ["ignored", now, "dismiss"],
  ]) {
    await db.queryAsync(
      "INSERT INTO radar_feedback(entry_id,value,paper_json,updated_at) VALUES (?,?,?,?)",
      [id, value, JSON.stringify({ title: id, addedAt: 1 }), at],
    );
  }
  const feedback = plain(await repo.profileFeedback());
  assert.deepEqual(feedback, [
    { paper: { title: "second", addedAt: 1 }, at: now },
    { paper: { title: "first", addedAt: 1 }, at: now - day },
  ]);
  assert.deepEqual(
    plain(await repo.usefulPapers()),
    feedback.map((f) => f.paper),
  );
});

test("legacy file URLs and reviews cannot seed a profile or inflate paper metadata evidence", async (t) => {
  const { repo, call } = await setup(t);
  const local = { client: "local-api", agent: "codex" };
  await call("metadata", "PAPER001", now, { ...local, tool: "get_item" });
  const before = plain(await repo.profileActivity(1, "", now));
  assert.equal(before.length, 1);
  await call("metadata", "PAPER001", now - day, {
    ...local,
    tool: "get_file_url",
  });
  await call("metadata", "PAPER002", now, { ...local, tool: "get_file_url" });
  await call("auxiliary", "PAPER003", now, {
    service: "zotracer",
    tool: "get_research_activity",
  });
  assert.deepEqual(plain(await repo.profileActivity(1, "", now)), before);
});
