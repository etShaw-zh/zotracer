const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { discoverFeeds } = require("../scripts/registry/discover-feeds.mjs");
const { readJournalInventory } = require("../scripts/registry/catalog.mjs");
const {
  readDiscoveryRules,
} = require("../scripts/registry/discovery-rules.mjs");
const {
  compareSources,
} = require("../scripts/registry/openalex-candidates.mjs");

const inventory = readJournalInventory();
const rules = readDiscoveryRules();
const journal = (id) => inventory.journals.find((j) => j.journalId === id);
function candidate(journalId, n) {
  const j = journal(journalId);
  return {
    id: "https://openalex.org/S" + n,
    title: j.title,
    homepage: j.homepage,
    issns: [j.issn, j.eissn].filter(Boolean),
    current: [{ journalId }],
    decision: "matched",
  };
}
const springer = candidate("springer-10639", 1);
const frontiers = candidate("frontiers-in-computer-science", 2);
const ojs = candidate("jofdl", 3);
const rss = journal("jofdl").sources[0].officialUrl;
const atom = rss.replace(/rss2$/, "atom");
const html =
  '<link rel="alternate" type="application/rss+xml" href="' +
  rss +
  '"><link rel="alternate" type="application/atom+xml" href="' +
  atom +
  '">';
const sampleUrl = "https://jofdl.nz/index.php/JOFDL/article/view/123";
const review = {
  id: ojs.id,
  homepage: ojs.homepage,
  html,
  sources: [
    {
      feedUrl: rss,
      sourceId: "jofdl-current-issue",
      scope: "current-issue",
      scopeEvidence: "Issue table of contents",
      sampleUrl,
      articleVerified: true,
    },
    {
      feedUrl: atom,
      sourceId: "jofdl-example-topic",
      scope: "topic",
      scopeEvidence: "Synthetic separate topic",
    },
  ],
};
function probe(changes = {}) {
  const common = {
    title: 2,
    url: 2,
    authors: 1,
    date: 0,
    abstract: 1,
    doi: 0,
    journal: 0,
  };
  return {
    mode: "--discovery",
    version: "10.0.11",
    complete: true,
    feeds: [
      {
        id: "jofdl-current-issue",
        stage: "review",
        feedUrl: rss,
        sampleUrl,
        first: 2,
        second: 2,
        candidates: 2,
        stableIds: true,
        deduplicated: true,
        matched: true,
        sameTitlesAndLinks: true,
        unreadPreserved: true,
        native: { ...common, volume: 0, issue: 0, pages: 0 },
        radar: common,
        preview: 0,
        checkedAt: "2026-12-22T10:00:00Z",
        ...changes,
      },
    ],
  };
}
const run = (candidates, reviews = [], report) =>
  discoverFeeds({ candidates, reviews, report }, inventory, rules);

test("Springer IDs and Frontiers paths are proposals only, OJS needs an explicit public link", () => {
  const result = run([springer, frontiers, ojs]);
  assert.deepEqual(result.summary, {
    candidates: 3,
    platformHits: 3,
    discoveredAddresses: 2,
    pilotPassed: 0,
    verifiedSources: 0,
  });
  const [s, f, o] = result.journals;
  assert.equal(
    s.sources[0].feedUrl,
    "https://link.springer.com/search.rss?facet-journal-id=10639",
  );
  assert.equal(s.sources[0].sourceId, "springer-10639-all");
  assert.equal(f.sources[0].feedUrl, frontiers.homepage + "/rss");
  assert.equal(f.sources[0].status, "needs-homepage");
  assert.equal(f.sources[0].submission, undefined);
  assert.deepEqual(o.sources, []);
  assert.equal(
    run([frontiers], [{ id: frontiers.id, homepage: frontiers.homepage }])
      .journals[0].sources[0].status,
    "needs-scope",
  );
});

test("an already reviewed Springer alias resolves to its original ID, scope and exact probe URL", () => {
  const original = journal("springer-10639").sources[0];
  const evidence = {
    id: springer.id,
    homepage: springer.homepage,
    sources: [
      {
        feedUrl: original.aliases[0],
        scope: "all",
        scopeEvidence: "Publisher search covers this journal",
      },
    ],
  };
  const row = run([springer], [evidence]).journals[0].sources[0];
  assert.equal(row.feedUrl, original.officialUrl);
  assert.equal(row.sourceId, original.sourceId);
  assert.equal(row.scope, "all");
  assert.equal(row.status, "needs-pilot");
  assert.equal(row.submission.feedUrl, original.officialUrl);
  assert.equal(row.suggestion.status, "pending");
  assert.equal(row.submission.title, springer.title);
});

test("OJS scopes stay separate, a working feed needs matching article evidence and a real pilot", () => {
  const original = global.structuredClone(inventory);
  const result = run([ojs], [review], probe());
  assert.deepEqual(result.summary, {
    candidates: 1,
    platformHits: 1,
    discoveredAddresses: 2,
    pilotPassed: 1,
    verifiedSources: 1,
  });
  const row = result.journals[0];
  assert.equal(row.platform, "ojs");
  assert.equal(row.homepage, ojs.homepage);
  assert.deepEqual(
    row.sources.map((s) => s.scope),
    ["current-issue", "topic"],
  );
  assert.deepEqual(
    row.sources.map((s) => s.status),
    ["verified", "needs-pilot"],
  );
  assert.equal(row.sources[0].pilot.radar.authors, 1);
  assert.equal(row.sources[0].pilot.native.volume, 0);
  assert.equal(row.sources[0].scopeEvidence, review.sources[0].scopeEvidence);
  assert.deepEqual(inventory, original);
  for (const bad of [
    { articleVerified: false },
    { sampleUrl: sampleUrl + "4" },
    { sampleUrl: "http://127.0.0.1/private" },
  ]) {
    const changed = { ...review, sources: [{ ...review.sources[0], ...bad }] };
    const incomplete = run([ojs], [changed], probe());
    assert.equal(incomplete.summary.pilotPassed, 1);
    assert.equal(incomplete.summary.verifiedSources, 0);
    assert.equal(incomplete.journals[0].sources[0].status, "needs-article");
  }
});

test("dead links, replays, stale URL, empty or unstable refreshes and partial Radar reads never count", () => {
  const valid = probe();
  for (const bad of [
    { ...valid, mode: "--replay" },
    { ...valid, complete: false },
    { ...valid, feeds: [...valid.feeds, ...valid.feeds] },
    probe({ failed: true }),
    probe({ stage: "first" }),
    probe({ second: 0 }),
    probe({ first: 1 }),
    probe({ candidates: 1 }),
    probe({ id: "other" }),
    probe({ feedUrl: atom }),
    probe({ stableIds: false }),
    probe({ sameTitlesAndLinks: false }),
    probe({ deduplicated: false }),
    probe({ matched: false }),
    probe({ unreadPreserved: false }),
    probe({ radar: { ...valid.feeds[0].radar, url: 1 } }),
    probe({ native: { ...valid.feeds[0].native, authors: 3 } }),
    probe({ checkedAt: null }),
  ]) {
    const result = run([ojs], [review], bad);
    assert.equal(result.summary.pilotPassed, 0);
    assert.equal(result.summary.verifiedSources, 0);
  }
  assert.equal(
    run([ojs], [review], probe({ failed: true })).journals[0].sources[0].status,
    "failed",
  );
});

test("scope and ID collisions cannot transfer an existing source or reuse another scope's probe", () => {
  for (const changes of [
    { scope: "all" },
    { sourceId: "other-id" },
    { sourceId: "springer-10639-all" },
  ]) {
    const changed = {
      ...review,
      sources: [{ ...review.sources[0], ...changes }],
    };
    assert.equal(
      run([ojs], [changed], probe()).journals[0].sources[0].status,
      "conflict",
    );
  }
  const duplicate = {
    ...review,
    sources: [
      review.sources[0],
      { ...review.sources[1], sourceId: "jofdl-current-issue" },
    ],
  };
  const result = run([ojs], [duplicate], probe());
  assert.equal(result.summary.verifiedSources, 0);
  assert.ok(result.journals[0].sources.every((s) => s.status === "conflict"));
  const collision = { ...frontiers, homepage: ojs.homepage };
  assert.equal(
    run([collision], [{ ...review, id: collision.id }], probe()).journals[0]
      .sources[0].status,
    "conflict",
  );
});

test("wrong domains, private addresses and unresolved S3.8 conflicts never produce a submission", () => {
  for (const homepage of [
    "https://link.springer.com.example/journal/10639",
    "https://127.0.0.1/index.php/AJET",
    "https://www.frontiersin.org/journals/psychology?token=secret",
  ]) {
    const result = run([{ ...ojs, homepage }]);
    assert.equal(result.summary.platformHits, 0);
    assert.deepEqual(result.journals[0].sources, []);
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
  const result = run([{ ...ojs, decision: "conflict" }], [review], probe());
  assert.equal(result.summary.verifiedSources, 0);
  assert.deepEqual(result.journals[0].sources, []);
});

test("a second format cannot borrow another journal's homepage or a non-article sample", () => {
  const other = {
    ...review,
    id: frontiers.id,
    sources: [{ ...review.sources[0], sourceId: "x", feedUrl: atom }],
  };
  const result = run([frontiers], [other], probe({ id: "x", feedUrl: atom }));
  assert.equal(result.summary.verifiedSources, 0);
  assert.ok(result.journals[0].sources.every((s) => s.status === "conflict"));
  for (const url of [
    ojs.homepage,
    atom,
    sampleUrl.replace("JOFDL", "OTHER"),
    "https://doi.org/home",
  ]) {
    const modified = {
      ...review,
      sources: [{ ...review.sources[0], sampleUrl: url }],
    };
    assert.equal(
      run([ojs], [modified], probe({ sampleUrl: url })).summary.verifiedSources,
      0,
    );
  }
});

test("only previously verified aliases collapse and use the official link regardless of HTML order", () => {
  const copy = global.structuredClone(inventory);
  copy.journals.find((j) => j.journalId === "jofdl").sources[0].aliases = [
    atom,
  ];
  const confirmed = {
    ...review,
    html: html
      .split(/(?=<link )/)
      .reverse()
      .join(""),
    sources: [review.sources[0]],
  };
  const result = discoverFeeds(
    { candidates: [ojs], reviews: [confirmed], report: probe() },
    copy,
    rules,
  );
  assert.equal(result.summary.discoveredAddresses, 2);
  assert.equal(result.summary.verifiedSources, 1);
  assert.equal(result.journals[0].sources.length, 1);
  assert.deepEqual(result.journals[0].sources[0].aliases, [atom]);
  assert.equal(result.journals[0].sources[0].submission.feedUrl, rss);
  assert.equal(
    result.journals[0].sources[0].suggestion.candidates[0].id,
    ojs.id,
  );
});

test("real S3.8 report shape and CLI are offline and preserve entries without a feed", () => {
  const report = compareSources(
    require("../registry/fixtures/candidates/openalex-pages.json"),
    inventory,
  );
  const result = run(report.candidates);
  assert.equal(result.journals.length, report.candidates.length);
  assert.equal(result.summary.verifiedSources, 0);
  assert.equal(
    result.journals[0].sources[0].sourceId,
    "frontiers-in-computer-science-all",
  );
  const out = execFileSync(
    process.execPath,
    ["scripts/registry/discover-feeds.mjs", "--input", "-"],
    { encoding: "utf8", input: JSON.stringify(report) },
  );
  assert.deepEqual(JSON.parse(out), JSON.parse(JSON.stringify(result)));
});

test("two scopes and an announcement address require manual scope confirmation", () => {
  const announcement = rss.replace("WebFeed", "AnnouncementFeed");
  const htmlWithAnnouncement =
    html +
    '<link rel="alternate" type="application/rss+xml" href="' +
    announcement +
    '">';
  const reviewWithAnnouncement = {
    ...review,
    html: htmlWithAnnouncement,
    sources: [
      ...review.sources,
      { feedUrl: announcement, scope: "all", scopeEvidence: "Public notice" },
    ],
  };
  const unconfirmed = run(
    [ojs],
    [{ id: ojs.id, homepage: ojs.homepage, html: htmlWithAnnouncement }],
  );
  assert.equal(unconfirmed.summary.platformHits, 1);
  assert.equal(unconfirmed.summary.discoveredAddresses, 2);
  assert.equal(unconfirmed.summary.verifiedSources, 0);
  assert.ok(
    unconfirmed.journals[0].sources.every(
      (source) => source.status === "needs-scope",
    ),
  );
  const confirmed = run([ojs], [reviewWithAnnouncement], probe());
  assert.deepEqual(confirmed.summary, {
    candidates: 1,
    platformHits: 1,
    discoveredAddresses: 2,
    pilotPassed: 1,
    verifiedSources: 1,
  });
  const row = confirmed.journals[0];
  assert.deepEqual(
    row.sources.map((source) => source.feedUrl),
    [rss, atom],
  );
  assert.deepEqual(
    row.sources.map((source) => source.scope),
    ["current-issue", "topic"],
  );
  assert.deepEqual(
    row.sources.map((source) => source.status),
    ["verified", "needs-pilot"],
  );
  assert.ok(row.sources.every((source) => source.feedUrl !== announcement));
});
