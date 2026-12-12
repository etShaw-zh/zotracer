const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
const { selectRediscover } = loadTS("src/modules/rediscoverUpdates.ts");

const rows = [
  {
    articleKey: "PAPER001",
    libraryId: 1,
    articleTitle: "Attention",
    activityType: "highlight_annotation",
    annotationText: "<p>Key idea</p>",
    annotationComment: "",
  },
  {
    articleKey: "PAPER002",
    libraryId: 1,
    articleTitle: "Networks",
    activityType: "modify_note",
    noteText: "A note",
  },
  {
    articleKey: "PAPER003",
    libraryId: 1,
    articleTitle: "Empty",
    activityType: "highlight_annotation",
    annotationText: "",
  },
  {
    articleKey: "PAPER004",
    libraryId: 1,
    articleTitle: "Open",
    activityType: "open_file",
  },
];

test("rediscover picks an unseen annotation or note with readable text", () => {
  const candidate = selectRediscover(rows, new Set());
  assert.equal(candidate.articleKey, "PAPER001");
  assert.equal(candidate.libraryID, 1);
  assert.equal(candidate.excerpt, "Key idea");
});

test("rediscover skips seen articles, empty text and non-note activity", () => {
  const candidate = selectRediscover(rows, new Set(["PAPER001"]));
  assert.equal(candidate.articleKey, "PAPER002");
  assert.equal(candidate.excerpt, "A note");
  assert.equal(selectRediscover(rows, new Set(["PAPER001", "PAPER002"])), null);
});

const annotation = (articleKey, day, extra = {}) => ({
  articleKey,
  libraryId: 1,
  articleTitle: articleKey,
  activityType: "add_annotation",
  annotationText: "quoted",
  timestamp: `${day} 10:00:00`,
  ...extra,
});

test("a candidate carries the signals that explain its recommendation", () => {
  const from = +new Date(2026, 0, 1);
  const to = +new Date(2026, 11, 1);
  const candidate = selectRediscover(
    [
      annotation("THOUGHT", "2026-02-05", {
        annotationComment: "my own take",
      }),
      annotation("THOUGHT", "2026-02-09"),
      annotation("THOUGHT", "2026-03-01"),
    ],
    new Set(),
    { from, to, now: +new Date(2026, 11, 11) },
  );
  assert.deepEqual(
    { ...candidate.reason },
    {
      kind: "comment",
      comments: 1,
      annotations: 3,
      notes: 0,
      days: 3,
      months: 9,
      lastDays: 285,
    },
  );
});

test("the weekly message and Rediscover rank the same article", async () => {
  const discovery = (await import("../src/dashboard/discovery-model.mjs"))
    .default;
  const now = +new Date(2026, 11, 11);
  const rows = [
    {
      articleKey: "A",
      libraryId: 1,
      articleTitle: "Commented",
      activityType: "add_annotation",
      annotationText: "quoted",
      annotationComment: "my own comment",
      timestamp: "2026-06-01 10:00:00",
    },
    {
      articleKey: "B",
      libraryId: 1,
      articleTitle: "Marked",
      activityType: "add_annotation",
      annotationText: "another",
      timestamp: "2026-06-02 10:00:00",
    },
  ];
  const candidate = selectRediscover(rows, new Set(), {
    from: now - 365 * 86400000,
    to: now - 90 * 86400000,
    now,
  });
  const evidence = discovery.buildEvidence(
    rows.map((row, index) => ({
      id: index + 1,
      itemType: "annotation",
      annotationKey: "K" + index,
      articleKey: row.articleKey,
      articleTitle: row.articleTitle,
      libraryId: row.libraryId,
      timestamp: row.timestamp,
      annotationText: row.annotationText,
      annotationComment: row.annotationComment || "",
    })),
  );
  const pick = discovery.reviewPicks(evidence, new Date(now), 5)[0];
  assert.equal(candidate.articleKey, pick.articleKey);
  assert.equal(candidate.reason.kind, pick.reason.kind);
  assert.equal(candidate.title, pick.title);
});

test("the reader's own words outrank an equally marked-up article", () => {
  const candidates = [
    annotation("PLAIN01", "2026-01-05"),
    annotation("PLAIN01", "2026-01-06"),
    annotation("THOUGHT", "2026-01-05", { annotationComment: "my own take" }),
    annotation("THOUGHT", "2026-01-06"),
  ];
  const candidate = selectRediscover(candidates, new Set());
  assert.equal(candidate.articleKey, "THOUGHT");
  assert.equal(candidate.excerpt, "my own take");
});

test("coming back on separate days outranks one long sitting", () => {
  const candidates = [
    annotation("SPREAD1", "2026-01-05"),
    annotation("SPREAD1", "2026-01-09"),
    annotation("SPREAD1", "2026-01-20"),
    annotation("SITTER", "2026-01-05"),
    annotation("SITTER", "2026-01-05"),
    annotation("SITTER", "2026-01-05"),
  ];
  assert.equal(selectRediscover(candidates, new Set()).articleKey, "SPREAD1");
});

test("recency adds a small bonus inside the window", () => {
  const candidates = [
    annotation("OLDKEY", "2026-02-01"),
    annotation("NEWKEY", "2026-11-01"),
  ];
  const window = {
    from: +new Date(2026, 0, 1),
    to: +new Date(2026, 11, 31, 23, 59, 59),
  };
  const candidate = selectRediscover(candidates, new Set(), window);
  assert.equal(candidate.articleKey, "NEWKEY");
  assert.ok(candidate.score > 3, "the recency bonus is included");
});

test("a dismissed article never comes back, however well it scores", () => {
  const candidates = [
    annotation("PLAIN01", "2026-01-05"),
    annotation("THOUGHT", "2026-01-05", { annotationComment: "my own take" }),
    annotation("THOUGHT", "2026-01-06", { annotationComment: "more of mine" }),
  ];
  assert.equal(selectRediscover(candidates, new Set()).articleKey, "THOUGHT");
  assert.equal(
    selectRediscover(candidates, new Set(["THOUGHT"])).articleKey,
    "PLAIN01",
  );
});

test("reading activity alone never becomes a review", () => {
  const candidates = [
    {
      articleKey: "READONLY",
      libraryId: 1,
      activityType: "open_file",
      timestamp: "2026-01-05 10:00:00",
    },
  ];
  assert.equal(selectRediscover(candidates, new Set()), null);
});

test("optional shared tags can lift a relevant article without overriding exclusions", () => {
  const window = { from: 0, to: 1, related: new Set(["PAPER002"]) };
  assert.equal(
    selectRediscover(rows.slice(0, 2), new Set(), window).articleKey,
    "PAPER002",
  );
  assert.equal(
    selectRediscover(rows.slice(0, 2), new Set(["PAPER002"]), window)
      .articleKey,
    "PAPER001",
  );
});
