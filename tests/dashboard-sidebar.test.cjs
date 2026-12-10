const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
let sidebar;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  sidebar = (await import("../src/dashboard/sidebar.mjs")).default;
});
test("library statistics isolate cross-library identities and count authors and journals independently", () => {
  const relations = [
    {
      libraryId: 1,
      articleId: 10,
      authors: [
        { id: 5, role: "author" },
        { id: 6, role: "editor" },
      ],
      journal: { id: 7 },
    },
    {
      libraryId: 2,
      articleId: 10,
      authors: [{ id: 5, role: "author" }],
      journal: { id: 7 },
    },
    {
      libraryId: 2,
      articleId: 11,
      authors: [
        { id: 5, role: "author" },
        { id: 8, role: "author" },
      ],
      journal: { id: 7 },
    },
  ];
  const result = model.libraryStats(relations, [
    { id: 1, name: "My Library", type: "user" },
    { id: 2, name: "Group A", type: "group" },
    { id: 3, name: "Empty Group", type: "group" },
  ]);
  assert.deepEqual(
    result.map((l) => [l.id, l.articles, l.authors, l.journals]),
    [
      [1, 1, 1, 1],
      [3, 0, 0, 0],
      [2, 2, 2, 1],
    ],
  );
});
test("missing library metadata remains a separate named group and duplicate article rows do not inflate totals", () => {
  const row = { libraryId: 7, articleId: 3, authors: [], journal: null };
  const result = model.libraryStats(
    [row, row, { articleKey: "OLD", libraryId: null, authors: [] }],
    [],
  );
  assert.equal(result.find((l) => l.id === 7).articles, 1);
  assert.equal(result.find((l) => l.id === null).articles, 1);
  assert.ok(result.every((l) => l.name));
});
const stars = () => sidebar.getStarCount;
test("fresh star cache avoids a request and valid zero is preserved", async () => {
  const now = 100000000;
  let calls = 0;
  const cached = await stars()({
    read: () => JSON.stringify({ count: 0, fetchedAt: now - 1000 }),
    write() {},
    now: () => now,
    request: async () => {
      calls++;
    },
  });
  assert.equal(cached.count, 0);
  assert.equal(calls, 0);
  let stored;
  const fresh = await stars()({
    read: () => null,
    write: (value) => (stored = value),
    now: () => now,
    request: async () => ({ stargazers_count: 42 }),
  });
  assert.equal(fresh.count, 42);
  assert.equal(JSON.parse(stored).count, 42);
});
test("failed or invalid star responses retain stale data and never invent zero", async () => {
  const now = 100000000,
    read = () => JSON.stringify({ count: 12, fetchedAt: 1 });
  const stale = await stars()({
    read,
    write() {},
    now: () => now,
    request: async () => {
      throw Error("offline");
    },
  });
  assert.equal(stale.count, 12);
  assert.equal(stale.stale, true);
  const empty = await stars()({
    read: () => "{bad",
    write() {},
    now: () => now,
    request: async () => ({ message: "rate limited" }),
  });
  assert.equal(empty.count, null);
  const invalid = await stars()({
    read: () => JSON.stringify({ count: -1, fetchedAt: now }),
    write() {},
    now: () => now,
    request: async () => ({ stargazers_count: NaN }),
  });
  assert.equal(invalid.count, null);
});
test("future-dated star cache is refreshed and preference failures do not hide a valid response", async () => {
  let calls = 0;
  const value = await stars()({
    read: () => JSON.stringify({ count: 8, fetchedAt: 2000 }),
    write() {
      throw Error("read-only prefs");
    },
    now: () => 1000,
    request: async () => {
      calls++;
      return { stargazers_count: 9 };
    },
  });
  assert.equal(calls, 1);
  assert.equal(value.count, 9);
  assert.equal(value.stale, false);
  const noPrefs = await stars()({
    read() {
      throw Error("prefs unavailable");
    },
    write() {},
    request: async () => ({ stargazers_count: 0 }),
  });
  assert.equal(noPrefs.count, 0);
});
