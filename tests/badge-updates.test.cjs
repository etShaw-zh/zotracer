const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
const { syncBadgeUpdates } = loadTS("src/modules/badgeUpdates.ts");

function sink(initial = null) {
  const state = { stored: initial, added: [] };
  return {
    state,
    read: () => state.stored,
    write: (value) => {
      state.stored = value;
    },
    add: async (input) => {
      state.added.push(input);
      return true;
    },
  };
}

const badge = (id, tier, title = id) => ({
  id,
  tier,
  title,
  tierName: "Gold",
});

test("the first badge sync records a baseline without notifying history", async () => {
  const s = sink();
  assert.equal(
    await syncBadgeUpdates([badge("reading", 2), badge("papers", 1)], s, 100),
    0,
  );
  assert.deepEqual(s.state.added, []);
  assert.deepEqual(JSON.parse(s.state.stored).tiers, { reading: 2, papers: 1 });
});

test("a raised tier creates one message per badge and stores the new tier", async () => {
  const s = sink(
    JSON.stringify({ version: 1, tiers: { reading: 1, papers: 1 } }),
  );
  assert.equal(
    await syncBadgeUpdates([badge("reading", 2), badge("papers", 1)], s, 100),
    1,
  );
  assert.equal(s.state.added.length, 1);
  assert.equal(s.state.added[0].id, "badge:reading:2");
  assert.equal(JSON.parse(s.state.stored).tiers.reading, 2);
});

test("a batch counts distinct upgraded badges, even across several tiers", async () => {
  const s = sink(JSON.stringify({ version: 1, tiers: {} }));
  const badges = [
    badge("reading", 3),
    badge("papers", 3),
    badge("ink", 3),
    badge("practice", 3),
    badge("reading", 2),
  ];
  assert.equal(await syncBadgeUpdates(badges, s, 200), 4);
  assert.equal(s.state.added.length, 1);
  assert.equal(s.state.added[0].id, "badge:batch:200");
  assert.deepEqual({ ...s.state.added[0].payload }, { batch: true, count: 4 });
});

test("disabled alerts advance the baseline without creating messages", async () => {
  const s = sink(JSON.stringify({ version: 1, tiers: { reading: 1 } }));
  assert.equal(await syncBadgeUpdates([badge("reading", 2)], s, 100, false), 0);
  assert.deepEqual(s.state.added, []);
  assert.equal(JSON.parse(s.state.stored).tiers.reading, 2);
  assert.equal(await syncBadgeUpdates([badge("reading", 2)], s, 200), 0);
});

test("unchanged tiers do not create messages and corrupt snapshots rebaseline", async () => {
  const s = sink(JSON.stringify({ version: 1, tiers: { reading: 2 } }));
  assert.equal(await syncBadgeUpdates([badge("reading", 2)], s, 100), 0);
  assert.deepEqual(s.state.added, []);

  const broken = sink("not json");
  assert.equal(await syncBadgeUpdates([badge("reading", 2)], broken, 100), 0);
  assert.deepEqual(broken.state.added, []);
  assert.deepEqual(JSON.parse(broken.state.stored).tiers, { reading: 2 });
});
