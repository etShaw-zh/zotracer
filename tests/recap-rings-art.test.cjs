const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  ringProgress,
  drawRings,
} = require("../src/dashboard/recap-rings-art.mjs");

test("the year counter follows a single growth sweep, then holds the final total", () => {
  for (const count of [2, 6, 37]) {
    assert.equal(ringProgress(count, 0), 0);
    let last = 0;
    for (let frame = 1; frame <= 100; frame++) {
      const current = ringProgress(count, frame / 100);
      assert.ok(current >= last && current <= count);
      if (frame === 35) assert.ok(current > 0 && current < count);
      if (frame >= 70) assert.equal(current, count);
      last = current;
    }
  }
});

function frame(options) {
  const calls = [];
  const stack = [];
  const ctx = new Proxy(
    {
      globalAlpha: 0.8,
      save() {
        stack.push(this.globalAlpha);
      },
      restore() {
        assert.ok(stack.length);
        this.globalAlpha = stack.pop();
      },
      fillText() {
        assert.fail("Yearbook artwork must not add private labels to movies");
      },
    },
    {
      get(target, key) {
        return (
          target[key] ??
          ((...args) => {
            assert.ok(args.every(Number.isFinite), key);
            assert.ok(target.globalAlpha >= 0 && target.globalAlpha <= 0.8);
            calls.push([key, ...args]);
            if (/Gradient$/.test(key)) return { addColorStop() {} };
          })
        );
      },
    },
  );
  drawRings(ctx, options);
  assert.equal(stack.length, 0);
  assert.equal(ctx.globalAlpha, 0.8);
  return calls;
}

test("year rings support seeking, a steady reduced-motion frame and a clean handoff to the seal", () => {
  const count = 6;
  const still = frame({ count });
  const growing = frame({ count, progress: 0.38, time: 1 });
  assert.ok(growing.length > frame({ count, progress: 0 }).length);
  assert.notDeepEqual(growing, still);
  assert.notDeepEqual(frame({ count: 2 }), still);
  assert.notDeepEqual(frame({ count, seal: 0.5 }), still);
  assert.deepEqual(frame({ count, seal: 1 }), []);
  assert.deepEqual(frame({ count, progress: 0.38, time: 1 }), growing);
  assert.deepEqual(frame({ count, progress: 1, time: 0 }), still);
});
