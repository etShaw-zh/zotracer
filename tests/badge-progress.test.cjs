const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
const { badgeStates } = loadTS("src/modules/badgeProgress.ts");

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
