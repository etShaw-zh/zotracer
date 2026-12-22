const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");
const { badgeStates, BadgeProgressCache } = loadTS(
  "src/modules/badgeProgress.ts",
);

test("badge progress derives unlocked tiers from the full activity rows", () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({
    id: index + 1,
    activityType: "open_file",
    timestamp: `2026-01-0${index + 1} 10:00:00`,
    libraryId: 1,
    articleId: 10 + index,
  }));
  const states = badgeStates(rows, []);
  const rhythm = states.find((badge) => badge.id === "rhythm");
  assert.ok(rhythm);
  assert.equal(rhythm.tier, 1);
  assert.equal(rhythm.title, "");
  assert.equal(rhythm.tierName, "Bronze");
  assert.ok(states.every((badge) => badge.tier > 0));
});

test("the badge cache includes MCP activity, observes future cutoffs and respects exclusions", async (t) => {
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  const { McpRepository } = loadTS("src/modules/db/mcp.ts");
  const db = new Connection();
  t.after(() => db.closeDatabase());
  await initializeDatabase(db);
  const cache = new BadgeProgressCache();
  const mcp = new McpRepository(db);
  for (let i = 1; i <= 7; i++) {
    const input = {
      client: "codex",
      callId: String(i).padStart(32, "0"),
      tool: "search_by_topic",
      action: "search",
      libraryId: i === 7 ? 2 : null,
    };
    await mcp.record(input, +new Date(2026, 0, i, 18));
  }
  const earned = async (hour, excluded = []) =>
    (await cache.read(db, excluded, [], "", new Date(2026, 0, 7, hour))).some(
      (b) => b.id === "rhythm",
    );
  assert.equal(await earned(12), false);
  assert.equal(await earned(18), true);
  assert.equal(await earned(18, [2]), false);
  assert.equal(await earned(18), true);
  assert.equal(await earned(17), false);
});

test("an MCP paper first opened in Zotero later counts once across cache updates", async (t) => {
  const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
  const { McpRepository } = loadTS("src/modules/db/mcp.ts");
  const { ActivityRepository } = loadTS("src/modules/db/repository.ts");
  const db = new Connection();
  t.after(() => db.closeDatabase());
  await initializeDatabase(db);
  const cache = new BadgeProgressCache();
  const mcp = new McpRepository(db);
  const human = new ActivityRepository(db, hash);
  const now = new Date(2026, 0, 3);
  const earned = async () =>
    (await cache.read(db, [], [], "", now)).some((b) => b.id === "papers");
  for (let i = 1; i <= 9; i++) {
    await mcp.record(
      {
        client: "codex",
        callId: String(i).padStart(32, "0"),
        tool: "get_item_details",
        action: "metadata",
        libraryId: 1,
        itemKey: "PAPER00" + i,
      },
      +new Date(2026, 0, 1, 10, i),
    );
  }
  assert.equal(await earned(), false);
  for (const [minute, key] of ["PAPER001", "PAPER010"].entries()) {
    const timestamp = new Date(2026, 0, 2, 10, minute);
    const article = {
      key,
      libraryID: 1,
      localID: minute + 20,
      itemType: "journalArticle",
      article: {},
    };
    await human.record({
      article,
      subject: article,
      sourceType: "file",
      sourceID: key,
      event: "open",
      timestamp: +timestamp,
    });
    cache.invalidate(timestamp);
    assert.equal(await earned(), minute === 1);
  }
  cache.invalidate();
  assert.equal(await earned(), true);
});
