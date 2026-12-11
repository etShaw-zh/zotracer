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
