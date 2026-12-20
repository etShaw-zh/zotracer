const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let m;
before(async () => {
  m = (await import("../src/dashboard/discovery-model.mjs")).default;
});
const row = (id, text, extra = {}) => ({
  id,
  noteKey: "N" + id,
  noteText: text,
  itemType: "note",
  articleKey: "A",
  articleTitle: "Paper",
  libraryId: 1,
  timestamp: "2025-01-01 12:00:00",
  ...extra,
});
test("keeps distinct items with identical passages and collapses duplicate snapshots of each", () => {
  assert.equal(
    m.normalizeText("<p>Hello&nbsp;&amp; &#65;</p><script>bad()</script>"),
    "Hello & A",
  );
  const e = m.buildEvidence([
    row(1, "<p>Hello</p>", { noteKey: "N2" }),
    row(2, "Hello", { timestamp: "2026-01-01 12:00:00" }),
    row(3, "", { annotationText: null }),
    row(4, "<p>Hello</p>"),
  ]);
  assert.deepEqual(
    e.map(({ id, text }) => [id, text]),
    [
      ["2", "Hello"],
      ["4", "Hello"],
    ],
  );
  assert.equal(
    m.buildEvidence([
      row(1, "same", { articleKey: null }),
      row(2, "same", { articleKey: null }),
    ]).length,
    2,
  );
});
test("daily groups stable, prefer older evidence and wander never repeats", () => {
  const e = m.buildEvidence([
    row(1, "old", { subjectTags: [{ tag: "work" }] }),
    row(2, "recent", { articleKey: "B", timestamp: "2026-12-05 00:00:00" }),
  ]);
  const now = new Date(2026, 11, 6);
  assert.deepEqual(m.dailyPicks(e, now), m.dailyPicks(e, now));
  assert.equal(m.dailyPicks(e, now).length, 1);
  assert.equal(m.dailyPicks(e, now)[0].reason, "older-note");
  assert.equal(m.wanderPool(e, "work").length, 1);
  assert.equal(m.nextWander(e, "1", () => 0).id, "2");
});

test("reviewPicks ranks notes with reasons and keeps article leads separate", () => {
  const now = new Date(2026, 11, 11);
  const evidence = m.buildEvidence([
    {
      id: 1,
      itemType: "annotation",
      annotationKey: "A1",
      articleKey: "A",
      articleTitle: "Commented paper",
      libraryId: 1,
      timestamp: "2026-08-01 10:00:00",
      annotationText: "quoted",
      annotationComment: "my own comment",
    },
    {
      id: 2,
      itemType: "annotation",
      annotationKey: "A2",
      articleKey: "A",
      articleTitle: "Commented paper",
      libraryId: 1,
      timestamp: "2026-08-09 10:00:00",
      annotationText: "another",
    },
    {
      id: 3,
      itemType: "annotation",
      annotationKey: "B1",
      articleKey: "B",
      articleTitle: "Marked paper",
      libraryId: 1,
      timestamp: "2026-09-01 10:00:00",
      annotationText: "one",
    },
    {
      id: 4,
      itemType: "annotation",
      annotationKey: "C1",
      articleKey: "C",
      articleTitle: "Recent paper",
      libraryId: 1,
      timestamp: "2026-11-20 10:00:00",
      annotationText: "recent",
    },
  ]);
  const picks = m.reviewPicks(evidence, now, 5);
  assert.deepEqual(
    picks.map((p) => p.articleKey),
    ["A", "B"],
  );
  assert.deepEqual(
    { ...picks[0].reason },
    {
      kind: "comment",
      comments: 1,
      annotations: 2,
      notes: 0,
      days: 2,
      lastDays: 124,
    },
  );
  assert.equal(m.reviewWhy(picks[0].reason), "discovery-why-comment");
  assert.equal(
    picks.some((p) => p.articleKey === "C"),
    false,
  );

  const leads = m.leadPicks([
    {
      id: "rss:1",
      kind: "article",
      evidenceType: "title-only",
      articleKey: "rss:1",
      title: "Saved paper",
      timestamp: "2026-11-01",
      libraryID: 1,
    },
  ]);
  assert.equal(leads.length, 1);
  assert.equal(leads[0].reason.kind, "article");
});

test("plain annotation comparison symbols remain original text", () => {
  const text = "If x < y and z > q, continue";
  const evidence = m.buildEvidence([
    {
      id: 1,
      itemType: "annotation",
      annotationKey: "A",
      libraryId: 1,
      timestamp: "2026-01-01",
      annotationText: text,
      annotationComment: "<literal>",
    },
  ]);
  assert.equal(evidence[0].text, text + " <literal>");
});

test("personal evidence excludes shared rows unless collaborative is explicit", () => {
  const rows = [
    row(1, "mine", { attribution: "personal" }),
    row(2, "shared", { libraryId: 7, attribution: "shared-unattributed" }),
  ];
  assert.equal(m.buildEvidence(rows).length, 1);
  assert.equal(m.buildEvidence(rows)[0].sourceType, "personal");
  assert.equal(m.buildEvidence(rows)[0].attribution, "personal");
  const shared = m.buildEvidence([rows[1]], { source: "collaborative" });
  assert.equal(shared.length, 1);
  assert.equal(shared[0].sourceType, "collaborative");
  assert.equal(shared[0].attribution, "shared-unattributed");
  assert.equal(shared[0].evidenceType, "note");
  assert.equal(
    m.dailyPicks(
      m.buildEvidence([row(1, "same"), row(2, "same", { libraryId: 7 })]),
      new Date(2026, 11, 6),
    ).length,
    2,
  );
});

const rssData = () => ({
  sources: [
    { id: 7, name: "Feed A" },
    { id: 9, name: "Feed B" },
  ],
  articles: [
    {
      id: 10,
      title: "  Real title  ",
      abstract: "Never use this",
      firstSeenAt: "2025-01-02 03:04:05",
      publicationDate: "1999-01-01",
      sourceIds: [7, 9],
      libraryId: 7,
      localItemId: 20,
      authors: "Author",
      journal: "Journal",
      doi: "10.1234/test",
      url: "https://example.org",
    },
  ],
});
test("subscription evidence keeps title-only provenance and actual item identity", () => {
  const [e] = m.buildSubscriptionEvidence(rssData());
  assert.equal(e.text, "Real title");
  assert.equal(e.title, "Real title");
  assert.equal(e.id, "rss:10");
  assert.equal(e.articleKey, "rss:10");
  assert.equal(e.sourceType, "subscriptions");
  assert.equal(e.attribution, "source");
  assert.equal(e.evidenceType, "title-only");
  assert.equal(e.kind, "article");
  assert.equal(e.libraryID, 7);
  assert.equal(e.itemID, 20);
  assert.equal(e.articleId, 20);
  assert.deepEqual(e.sourceNames, ["Feed A", "Feed B"]);
  assert.equal(e.timestamp, new Date(2025, 0, 2, 3, 4, 5).toISOString());
  assert.equal(e.publicationDate, "1999-01-01");
  assert.equal(
    m.buildSubscriptionEvidence(rssData(), { sourceId: "9" }).length,
    1,
  );
  assert.equal(
    m.buildSubscriptionEvidence(rssData(), { sourceId: 20 }).length,
    0,
  );
  assert.equal(
    m.dailyPicks([e], new Date(2026, 11, 6))[0].reason,
    "older-article",
  );
  assert.equal(
    m.dailyPicks([e], new Date(2025, 0, 2))[0].reason,
    "recorded-article",
  );
});
test("late local subscription times stay on the recorded day and zoned instants keep their offset", () => {
  const data = rssData();
  data.articles = [
    "2026-12-19 21:05:06",
    "2026-12-19T21:05:06+09:00",
    "2026-12-19T21:05:06Z",
  ].map((firstSeenAt, id) => ({ ...data.articles[0], id, firstSeenAt }));
  const byId = new Map(
    m.buildSubscriptionEvidence(data).map((e) => [e.id, e.timestamp]),
  );
  assert.equal(
    byId.get("rss:0"),
    new Date(2026, 11, 19, 21, 5, 6).toISOString(),
  );
  assert.equal(byId.get("rss:1"), "2026-12-19T12:05:06.000Z");
  assert.equal(byId.get("rss:2"), "2026-12-19T21:05:06.000Z");
});
test("subscription dates remain recorded dates and unknown dates are never invented", () => {
  const data = rssData();
  data.articles.push({
    ...data.articles[0],
    id: 11,
    firstSeenAt: 1735787045000,
  });
  data.articles.push({ ...data.articles[0], id: 12, firstSeenAt: "invalid" });
  data.articles.push({ ...data.articles[0], id: 13, title: " " });
  data.articles.push({ ...data.articles[0] });
  const e = m.buildSubscriptionEvidence(data);
  assert.equal(e.length, 3);
  assert.equal(
    e.find((x) => x.id === "rss:11").timestamp,
    "2025-01-02T03:04:05.000Z",
  );
  assert.equal(e.find((x) => x.id === "rss:12").timestamp, "");
});
test("subscription evidence is bounded to newest 2000 unique records", () => {
  const data = rssData();
  data.articles = Array.from({ length: 2002 }, (_, id) => ({
    ...data.articles[0],
    id,
    firstSeenAt: 1700000000000 + id,
  }));
  const e = m.buildSubscriptionEvidence(data);
  assert.equal(e.length, 2000);
  assert.equal(e[0].id, "rss:2001");
  assert.equal(e.at(-1).id, "rss:2");
});

test("untitled evidence keeps the title empty instead of inserting English placeholder text", () => {
  const evidence = m.buildEvidence([
    row(1, "A standalone note", { articleTitle: null, subjectTitle: null }),
  ]);
  assert.equal(evidence[0].title, "");
});

test("normalizeText drops a body truncated inside a leading citation tag", () => {
  const citation =
    '<div data-schema-version="9" data-citation-items="%5B%7B%22uris%22%3A%5B%22http%3A%2F%2Fzotero.org';
  assert.equal(m.normalizeText(citation), "");
  assert.equal(m.normalizeText(citation + '"><p>Idea</p>'), "Idea");
});
