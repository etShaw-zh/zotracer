const { test, before } = require("node:test");
const assert = require("node:assert/strict");

let createSculpture, libraryScenes;
before(async () => {
  ({ createSculpture } = await import("../src/dashboard/recap-art.mjs"));
  ({ libraryScenes } = await import("../src/dashboard/recap-library-art.mjs"));
});

const data = {
  year: 2024,
  months: Array(12).fill(1),
  days: 12,
  libraryGrowth: { added: 8, engaged: 3, attachments: 2 },
  curation: { articles: 5, tagged: 3, filed: 4, updated: 1 },
};

function recording() {
  const calls = [];
  const stack = [];
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      save() {
        stack.push(this.globalAlpha);
      },
      restore() {
        assert.ok(stack.length);
        this.globalAlpha = stack.pop();
      },
      fillText() {
        assert.fail("The shareable artwork must contain no text");
      },
    },
    {
      get(target, method) {
        return (
          target[method] ??
          ((...args) => {
            assert.ok(args.every(Number.isFinite), String(method));
            assert.ok(target.globalAlpha >= 0 && target.globalAlpha <= 1);
            // Particle interpolation can lose a few bits at the endpoint.
            calls.push([
              method,
              ...args.map((value) => Math.round(value * 1e6)),
            ]);
            if (/Gradient$/.test(method)) return { addColorStop() {} };
          })
        );
      },
    },
  );
  return (draw, options) => {
    draw(ctx, options);
    assert.equal(stack.length, 0);
    assert.equal(ctx.globalAlpha, 1);
    return calls.splice(0);
  };
}

test("library art can seek in both directions and render a still without playing the transition", () => {
  const draw = createSculpture(data, 32, libraryScenes(data));
  const frame = recording();
  for (const [id, previous] of [
    ["library", "curation"],
    ["curation", "library"],
  ]) {
    const still = frame(draw, { id });
    for (const progress of [0, 0.27, 0.59, 0.91]) {
      assert.notDeepEqual(frame(draw, { id, previous, progress }), still);
    }
    assert.deepEqual(frame(draw, { id, previous, progress: 1 }), still);
  }
});

test("book lighting scales with engagement, and cards reflect the types of curation", () => {
  const frame = recording();
  function still(id, libraryGrowth, curation) {
    const scenes = libraryScenes({ libraryGrowth, curation });
    return frame(createSculpture(data, 8, scenes), { id });
  }
  const shelf = still("library", data.libraryGrowth);
  assert.deepEqual(
    shelf,
    still("library", { added: 16, engaged: 6, attachments: 4 }),
  );
  assert.notDeepEqual(
    shelf,
    still("library", { added: 0, engaged: 0, attachments: 2 }),
  );
  assert.notDeepEqual(
    shelf,
    still("library", { added: 8, engaged: 8, attachments: 2 }),
  );
  const archive = still("curation", null, data.curation);
  assert.notDeepEqual(
    archive,
    still("curation", null, { articles: 1, tagged: 1, filed: 0, updated: 0 }),
  );
  assert.equal(libraryScenes({}).library, undefined);
  assert.equal(libraryScenes({}).curation, undefined);
});
