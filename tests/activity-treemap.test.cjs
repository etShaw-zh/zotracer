const { test } = require("node:test");
const assert = require("node:assert/strict");
const { treemap } = require("../src/dashboard/treemap.mjs");

const counts = [281, 791, 9, 1055, 82, 10];
for (const [width, height] of [
  [258, 175],
  [224, 310],
  [585, 160],
]) {
  test(`treemap preserves 2,228 activity shares without overlaps at ${width}x${height}`, () => {
    const items = counts.map((count, id) => ({ count, id }));
    const tiles = treemap(items, width, height);
    assert.deepEqual(
      tiles.map((t) => t.item.id),
      [3, 1, 0, 4, 5, 2],
    );
    assert.deepEqual(
      items.map((c) => c.count),
      counts,
    );
    for (const [i, tile] of tiles.entries()) {
      const { x, y, w, h, item } = tile;
      assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0);
      assert.ok(x + w <= width + 1e-8 && y + h <= height + 1e-8);
      assert.ok(
        Math.abs((w * h) / (width * height) - item.count / 2228) < 1e-9,
      );
      for (const b of tiles.slice(i + 1)) {
        assert.ok(
          x + w <= b.x + 1e-8 ||
            b.x + b.w <= x + 1e-8 ||
            y + h <= b.y + 1e-8 ||
            b.y + b.h <= y + 1e-8,
        );
      }
    }
  });
}

test("empty, hidden, single and tied categories have stable layouts", () => {
  const only = { count: 9 },
    tied = { count: 9 },
    empty = { count: 0 };
  assert.deepEqual(treemap([empty], 200, 160), []);
  assert.deepEqual(treemap([only], 0, 0), []);
  assert.deepEqual(treemap([only, empty], 200, 160), [
    { item: only, x: 0, y: 0, w: 200, h: 160 },
  ]);
  const pair = treemap([only, tied], 200, 160);
  assert.equal(pair[0].item, only);
  assert.equal(pair[1].x, 100);
  assert.equal(treemap([only, tied], 160, 200)[1].y, 100);
});
