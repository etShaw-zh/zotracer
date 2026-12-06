const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");
const plain = (x) => JSON.parse(JSON.stringify(x));
const run = (id = "run-11111111", createdAt = 1000) => ({
  id,
  createdAt,
  title: "Finding",
  provider: "openai",
  model: "model",
  endpoint: "https://example.org/v1",
  source: "personal",
  sourceIds: null,
  sourceNames: [],
  range: {
    period: "month",
    start: "2026-01-01T00:00:00.000Z",
    end: "2026-02-01T00:00:00.000Z",
  },
  records: [
    {
      id: "evidence-1",
      title: "Paper",
      text: "quote",
      date: "2026-01-02",
      tags: ["tag"],
      sourceType: "personal",
      evidenceType: "note",
      attribution: "personal",
    },
  ],
  results: [
    { title: "Finding", text: "Interpretation", evidenceIds: ["evidence-1"] },
  ],
});
async function setup() {
  const db = new Connection();
  const query = db.queryAsync.bind(db);
  db.queryAsync = async (sql, params) => {
    const result = await query(sql, params);
    return ["select", "pragma"].includes(
      sql.match(/^[^a-z]*[^ ]+/i)[0].toLowerCase(),
    )
      ? result
      : undefined;
  };
  await loadTS("src/modules/db/migration.ts").initializeDatabase(db);
  const { InsightHistoryRepository } = loadTS(
    "src/modules/db/insight-history.ts",
    { URL },
  );
  return { db, repo: new InsightHistoryRepository(db) };
}
test("immutable snapshots survive repository reopen and list newest first", async () => {
  const { db, repo } = await setup();
  const first = run();
  await repo.save(first);
  await repo.save(first);
  await assert.rejects(
    repo.save({ ...first, title: "Changed" }),
    /immutable|exists/i,
  );
  await repo.save(run("run-22222222", 2000));
  assert.deepEqual(plain(await repo.get(first.id)), first);
  const { InsightHistoryRepository } = loadTS(
    "src/modules/db/insight-history.ts",
    { URL },
  );
  const list = await new InsightHistoryRepository(db).list({ limit: 1 });
  assert.equal(list[0].id, "run-22222222");
  assert.equal(list[0].recordCount, 1);
  assert.equal(list[0].resultCount, 1);
  assert.equal(list[0].records, undefined);
  assert.equal(await repo.get("missing"), null);
});
test("rejects unsafe metadata and invalid references without storing rows", async () => {
  const { db, repo } = await setup();
  for (const invalid of [
    { ...run(), endpoint: "https://user:secret@example.org?q=key" },
    { ...run(), records: [{ ...run().records[0], localItemId: 42 }] },
    { ...run(), apiKey: "secret" },
    {
      ...run(),
      results: [{ title: "Bad", text: "Bad", evidenceIds: ["missing"] }],
    },
    { ...run(), records: Array(101).fill(run().records[0]) },
    { ...run(), records: [{ ...run().records[0], text: "x".repeat(65000) }] },
  ])
    await assert.rejects(repo.save(invalid));
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM insight_runs"))[0].n,
    0,
  );
});
test("v5 upgrade preserves existing data and is idempotent", async () => {
  const { db } = await setup();
  await db.queryAsync("DROP TABLE insight_runs");
  await db.queryAsync("DELETE FROM schema_migrations");
  await db.queryAsync("INSERT INTO schema_migrations VALUES (5,1)");
  await db.queryAsync("INSERT INTO import_jobs VALUES ('existing','{}')");
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.equal(
    (await db.queryAsync("SELECT max(version) v FROM schema_migrations"))[0].v,
    6,
  );
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM import_jobs"))[0].n,
    1,
  );
  assert.equal(
    (await db.queryAsync("SELECT count(*) n FROM insight_runs"))[0].n,
    0,
  );
});
test("exported snapshots import portably, skip duplicate IDs, and older exports remain compatible", async () => {
  const fs = require("node:fs"),
    os = require("node:os"),
    path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "insight-runs-"));
  const file = path.join(dir, "export.sqlite");
  try {
    const source = await setup(),
      target = await setup();
    await source.repo.save(run());
    const transfer = loadTS("src/modules/db/transfer.ts", { URL });
    await transfer.exportDatabase(source.db, file);
    await transfer.importDatabase(target.db, file);
    assert.deepEqual(plain(await target.repo.get(run().id)), run());
    await transfer.importDatabase(target.db, file);
    assert.equal((await target.repo.list()).length, 1);
    source.db.sqlite.exec("DROP TABLE insight_runs");
    source.db.sqlite.exec(
      "DELETE FROM schema_migrations; INSERT INTO schema_migrations VALUES (5,1)",
    );
    fs.rmSync(file);
    await transfer.exportDatabase(source.db, file);
    await transfer.importDatabase(target.db, file);
    assert.equal((await target.repo.list()).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("preserves empty tags emitted by the transport payload builder", async () => {
  const { repo } = await setup();
  const snapshot = run();
  snapshot.records[0].tags = [""];
  await repo.save(snapshot);
  assert.deepEqual(plain(await repo.get(snapshot.id)), snapshot);
});
test("removes a single insight run without affecting other saved snapshots", async () => {
  const { repo } = await setup();
  await repo.save(run("run-11111111", 1000));
  await repo.save(run("run-22222222", 2000));
  assert.equal(await repo.remove("run-11111111"), true);
  assert.equal(await repo.remove("run-11111111"), false);
  assert.equal(await repo.get("run-11111111"), null);
  const remaining = await repo.list();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, "run-22222222");
});
test("persists larger insight snapshots up to 100 records and 64 KB", async () => {
  const { repo } = await setup();
  const records = Array.from({ length: 50 }, (_, i) => ({
    id: `ev-${i + 1}`,
    title: `Paper ${i + 1}`,
    text: "x".repeat(400),
    date: "2026-01-02",
    tags: ["tag"],
    sourceType: "personal",
    evidenceType: "note",
    attribution: "personal",
  }));
  const largeRun = {
    ...run("run-50records", 3000),
    records,
    results: [
      { title: "Finding", text: "Synthesis", evidenceIds: ["ev-1", "ev-50"] },
    ],
  };
  await repo.save(largeRun);
  const loaded = plain(await repo.get("run-50records"));
  assert.equal(loaded.records.length, 50);
  assert.deepEqual(loaded.results[0].evidenceIds, ["ev-1", "ev-50"]);
});
