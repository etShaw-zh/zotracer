const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
const { selectRediscover, matchReviewAnnotation } = loadTS(
  "src/modules/rediscoverUpdates.ts",
);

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
  assert.equal(candidate.annotationKey, null, "no synthetic Zotero keys");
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
      recordedDate: "2026-02-05",
    },
  );
});

test("reviews target the featured item and count only its latest snapshot", () => {
  const now = new Date(2026, 11, 20);
  const events = [
    annotation("PAPER", "2026-06-15", { id: 1, annotationKey: "A1" }),
    annotation("PAPER", "2026-06-16", {
      id: 2,
      annotationKey: "A2",
      annotationText: "old version",
    }),
    annotation("PAPER", "2026-06-17", {
      id: 3,
      annotationKey: "A2",
      activityType: "modify_annotation",
    }),
    {
      id: 4,
      articleKey: "PAPER",
      libraryId: 1,
      noteKey: "N1",
      noteText: "First note",
      activityType: "add_note",
      timestamp: "2026-06-19 09:00:00",
    },
  ];
  function check(expectedKind, expectedDays, date, annotationKey) {
    const notification = selectRediscover(events, new Set(), {
      now: +now,
      from: 0,
      to: +now,
    });
    assert.equal(notification.reason.kind, expectedKind);
    assert.equal(notification.reason.annotations, 2);
    assert.equal(notification.reason.notes, events.length - 3);
    assert.equal(notification.reason.days, expectedDays);
    assert.equal(notification.reason.recordedDate, date);
    assert.equal(notification.annotationKey, annotationKey);
  }
  check("annotations", 2, "2026-06-17", "A2");
  events.push(
    { ...events[3], id: 5, noteKey: "N2" },
    { ...events[3], id: 6, noteKey: "N3" },
  );
  check("notes", 1, "2026-06-19", null);
  events[0].annotationComment = "Important";
  check("comment", 2, "2026-06-15", "A1");
});

test("review excerpts normalize note markup and skip empty or shared text", () => {
  const note = {
    articleKey: "ONE",
    libraryId: 1,
    noteKey: "NOTE",
    activityType: "add_note",
    noteText: "<p>Hello&nbsp;&amp; &#65;</p><script>bad()</script>",
  };
  const review = selectRediscover([note], new Set());
  assert.equal(review.excerpt, "Hello & A");
  assert.equal(review.annotationKey, null);
  const citation = '<div data-schema-version="9" data-citation-items="%5B%7B';
  assert.equal(
    selectRediscover(
      [
        { ...note, noteText: citation },
        { ...note, attribution: "shared-unattributed" },
        { ...note, libraryId: 0 },
      ],
      new Set(),
    ),
    null,
  );
});

test("duplicate passages on distinct items count separately and keys are scoped by library", () => {
  const row = annotation("PAPER", "2026-06-01", { annotationKey: "FIRST" });
  const pick = selectRediscover(
    [
      row,
      { ...row, libraryId: 2 },
      {
        ...row,
        libraryId: 2,
        annotationKey: "SECOND",
        annotationComment: "Question",
      },
    ],
    new Set(),
  );
  assert.equal(pick.libraryID, 2);
  assert.equal(pick.reason.annotations, 2);
  assert.equal(pick.annotationKey, "SECOND");
  assert.equal(pick.excerpt, "Question");
});

test("legacy excerpts still resolve after generating or replacing a cached heading", () => {
  const row = annotation("PAPER", "2026-06-01", {
    annotationKey: "FIRST",
    annotationText: "Original text ".repeat(20),
  });
  const plain = selectRediscover([row], new Set()).excerpt;
  const headed = { ...row, annotationTitle: "Today's title" };
  const summary = selectRediscover([headed], new Set()).excerpt;
  assert.ok(summary.startsWith("AI · Today's title — "));
  assert.equal(summary.length, 160);
  assert.equal(matchReviewAnnotation([headed], plain), "FIRST");
  assert.equal(matchReviewAnnotation([row], summary), "FIRST");
  assert.equal(
    matchReviewAnnotation([headed, { ...row, annotationKey: "OTHER" }], plain),
    null,
  );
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
