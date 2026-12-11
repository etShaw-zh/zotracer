const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");

async function setup() {
  const db = new Connection();
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  await initializeDatabase(db);
  const { DismissalRepository } = loadTS("src/modules/db/dismissals.ts");
  return { db, repo: new DismissalRepository(db) };
}

test("an article is dismissed once and stays dismissed", async () => {
  const { repo } = await setup();
  assert.equal(await repo.dismiss("PAPER001"), true);
  assert.equal(await repo.dismiss("PAPER001"), false);
  assert.deepEqual(await repo.list(), ["PAPER001"]);
});

test("dismissals are listed newest first", async () => {
  const { repo } = await setup();
  await repo.dismiss("PAPER001", 100);
  await repo.dismiss("PAPER002", 200);
  assert.deepEqual(await repo.list(), ["PAPER002", "PAPER001"]);
});

test("malformed article keys are rejected", async () => {
  const { repo } = await setup();
  await assert.rejects(() => repo.dismiss(""));
  await assert.rejects(() => repo.dismiss("bad key"));
  await assert.rejects(() => repo.dismiss("x".repeat(201)));
  assert.deepEqual(await repo.list(), []);
});
