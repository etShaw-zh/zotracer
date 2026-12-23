const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  SCALE_LIMITS,
  measureScale,
  partitionBindings,
  runScaleProbe,
  syntheticJournal,
} = require("../scripts/registry/scale-probe.mjs");

test("the 300, 1,000 and 3,000 review nodes stay within published v1 limits", () => {
  const report = runScaleProbe();
  assert.deepEqual(
    report.nodes.map((n) => n.journals),
    [300, 1000, 3000],
  );
  let previous = 0;
  for (const node of report.nodes) {
    assert.ok(node.journalsShardBytes > previous);
    previous = node.journalsShardBytes;
    assert.equal(node.fitsV1Shard, true, node.journals + " journals shard");
    assert.equal(node.fitsRulesShard, true);
    assert.equal(node.fitsV2Shard, true);
    assert.equal(node.fitsIndex, true);
    assert.equal(node.withinBindingCap, true);
    assert.deepEqual(node.issues, []);
    assert.equal(node.publishable, true);
    assert.equal(node.ruleCount, Math.ceil(node.journals / 500));
    assert.ok(node.maxBindings <= SCALE_LIMITS.bindingsPerRule);
  }
  const [small, medium, large] = report.nodes;
  assert.ok(large.journalsShardBytes < SCALE_LIMITS.shardBytes);
  assert.ok(small.manifestBytes <= SCALE_LIMITS.indexBytes);
  assert.ok(medium.rulesShardBytes < SCALE_LIMITS.shardBytes);
});

test("bindings are partitioned at 500 and oversized profiles block publication", () => {
  assert.deepEqual(partitionBindings(0), []);
  assert.deepEqual(partitionBindings(1), [1]);
  assert.deepEqual(partitionBindings(500), [500]);
  assert.deepEqual(partitionBindings(1000), [500, 500]);
  assert.deepEqual(partitionBindings(3001), [500, 500, 500, 500, 500, 500, 1]);
  assert.throws(() => partitionBindings(-1));
  assert.throws(() => partitionBindings(10, 0));
  const journal = syntheticJournal(7);
  assert.equal(journal.journalId, "scale-00007");
  assert.equal(journal.sources[0].sourceId, "scale-00007-all");
  const profile = measureScale(300);
  assert.equal(profile.publishable, true);
  assert.equal(profile.fitsV1Shard, true);
  assert.ok(profile.journalsShardBytes <= SCALE_LIMITS.shardBytes);
});
