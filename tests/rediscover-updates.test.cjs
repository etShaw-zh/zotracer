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
