const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { parse } = require("yaml");
const { loadTS } = require("./helpers/sqlite.cjs");
const yaml = (path) =>
  parse(readFileSync("registry/" + path + ".yaml", "utf8"));
const journal = (name) => yaml("fixtures/journals/example-" + name);
const education = journal("education"),
  research = journal("multidisciplinary");
const [online, issue] = education.sources;
const [all, topic, archive] = research.sources;
const taxonomy = {
  disciplines: yaml("taxonomy/disciplines"),
  topics: yaml("taxonomy/topics"),
};
const snapshot = (entries = [education, research]) => ({
  origin: "cache",
  revision: "r1",
  checkedAt: "2026-12-22T08:00:00Z",
  taxonomy,
  entries,
});
const native = (libraryId, url, name = "Renamed feed") => ({
  libraryId,
  name,
  url,
});
const readModule = (globals) =>
  loadTS("src/modules/journalSources.ts", { URL, ...globals });
const match = (sources = [], entries, issues = [], links = []) =>
  readModule().matchJournalSources(
    snapshot(entries),
    { sources, issues },
    links,
  );
const row = (view, source) =>
  view.filter().rows.find((r) => r.source.sourceId === source.sourceId);
const ids = (view, query) =>
  Array.from(view.filter(query).rows, (r) => r.source.sourceId);
const matches = (entry) =>
  Array.from(entry.matches, (m) => [m.libraryId, m.via]);

test("one journal has two source rows and official-only counts as subscribed", () => {
  const view = match(
    [native(7, online.officialUrl, education.title)],
    [education],
  );
  assert.deepEqual(ids(view), [online.sourceId, issue.sourceId]);
  assert.equal(row(view, online).status, "official-only");
  assert.equal(row(view, issue).status, "unsubscribed");
  assert.deepEqual(ids(view, { status: "subscribed" }), [online.sourceId]);
  assert.deepEqual(ids(view, { status: "unsubscribed" }), [issue.sourceId]);
  assert.deepEqual(
    { ...view.filter({ status: "subscribed" }).counts },
    { all: 2, subscribed: 1, unsubscribed: 1, unknown: 0 },
  );
});

test("both native variants remain visible and repeated library IDs are counted once", () => {
  const view = match([
    native(2, online.officialUrl),
    native(2, online.officialUrl),
    native(5, online.adaptedUrl),
    native(6, online.adaptedUrl),
  ]);
  const found = row(view, online);
  assert.equal(found.status, "subscribed");
  assert.deepEqual(matches(found), [
    [2, "official"],
    [5, "adapted"],
    [6, "adapted"],
  ]);
  assert.deepEqual(ids(view, { status: "subscribed" }), [online.sourceId]);
});

test("URL matching preserves case, parameters, scope and trailing slashes", () => {
  const input = topic.officialUrl;
  for (const different of [
    input.replace("Education", "education"),
    input + "&lang=zh",
    input.replace("research", "Research"),
    input.replace(".xml?", ".xml/?"),
    input.replace("https:", "http:"),
  ]) {
    assert.equal(
      row(match([native(7, different)]), topic).status,
      "unsubscribed",
      different,
    );
  }
  const view = match([
    native(12, input.replace("publisher.example", "PUBLISHER.example:443")),
  ]);
  assert.deepEqual(matches(row(view, topic)), [[12, "official"]]);
  assert.equal(row(view, all).status, "unsubscribed");
  assert.equal(row(view, topic).source.status, "degraded");
});

test("historical URLs, colliding aliases, and exact addresses take precedence over old associations", () => {
  const alias = online.aliases[0];
  assert.deepEqual(matches(row(match([native(7, alias)]), online)), [
    [7, "alias"],
  ]);
  const conflict = journal("conflict");
  const ambiguous = match([native(7, alias)], [education, conflict]);
  assert.deepEqual(ids(ambiguous, { status: "unknown" }), [
    online.sourceId,
    conflict.sources[0].sourceId,
  ]);
  assert.deepEqual(matches(row(ambiguous, online)), []);
  const definite = match(
    [native(7, alias), native(8, online.adaptedUrl)],
    [education, conflict],
  );
  assert.deepEqual(matches(row(definite, online)), [[8, "adapted"]]);
  conflict.sources[0].officialUrl = alias;
  conflict.sources[0].aliases = [];
  const exact = match(
    [native(7, alias)],
    [education, conflict],
    [],
    [{ sourceId: online.sourceId, libraryId: 7 }],
  );
  assert.deepEqual(matches(row(exact, conflict.sources[0])), [[7, "official"]]);
  assert.deepEqual(matches(row(exact, online)), []);
  assert.equal(row(exact, online).status, "unknown");
});

test("partial reads retain positive matches, hide private values and never turn missing evidence into a negative", () => {
  const secret = "https://private.example/account?key=do-not-return";
  for (const [extra, issues] of [
    [[], [secret]],
    [[native(13, "")], []],
    [[native(13, "invalid")], []],
    [[native(0, issue.officialUrl)], []],
    [[native(13, issue.officialUrl), native(13, online.adaptedUrl)], []],
  ]) {
    const view = match(
      [
        native(5, online.officialUrl, "private-title"),
        native(14, secret),
        ...extra,
      ],
      [education],
      issues,
    );
    assert.equal(view.incomplete, true);
    assert.equal(row(view, online).status, "official-only");
    assert.deepEqual(matches(row(view, online)), [[5, "official"]]);
    assert.equal(row(view, issue).status, "unknown");
    assert.doesNotMatch(
      JSON.stringify([view, view.filter()]),
      /private-title|private\.example|do-not-return/,
    );
  }
});

test("a name alone calls for review and an ISSN alone cannot establish a subscription", () => {
  const privateUrl = "https://local.example/feed?user=1";
  const named = match(
    [native(7, privateUrl, education.aliases[0])],
    [education],
  );
  assert.deepEqual(ids(named, { status: "subscribed" }), []);
  assert.equal(row(named, online).status, "unknown");
  const byIssn = match([native(9, privateUrl, education.issn)], [education]);
  assert.deepEqual(ids(byIssn, { status: "subscribed" }), []);
});

test("a confirmed local link requires an existing native feed and conflicting links remain unresolved", () => {
  const links = [{ libraryId: 14, sourceId: online.sourceId }];
  const current = [native(14, "https://private.example/other")];
  const linked = match(current, [education], [], links);
  assert.deepEqual(matches(row(linked, online)), [[14, "confirmed"]]);
  assert.equal(
    row(match([], [education], [], links), online).status,
    "unsubscribed",
  );
  const conflict = match(
    current,
    [education],
    [],
    [...links, { libraryId: 14, sourceId: issue.sourceId }],
  );
  assert.equal(conflict.filter().counts.unknown, 2);
  const missing = match([native(14, "")], [education], ["missing"], links);
  assert.deepEqual(matches(row(missing, online)), [[14, "confirmed"]]);
});

test("domain and discipline unions intersect with topics, status and text without duplicating source IDs", () => {
  const view = match(
    [native(7, online.officialUrl)],
    [education, education, research],
  );
  assert.deepEqual(
    ids(view, { disciplines: ["education", "computer-science"] }),
    [online.sourceId, issue.sourceId, topic.sourceId],
  );
  assert.deepEqual(
    ids(view, { domains: ["natural-sciences"], disciplines: ["psychology"] }),
    [online.sourceId, issue.sourceId, topic.sourceId],
  );
  assert.deepEqual(
    ids(view, {
      domains: ["social-sciences"],
      topics: ["educational-technology", "learning-analytics"],
      status: "unsubscribed",
      search: "示例教育",
    }),
    [issue.sourceId],
  );
  assert.deepEqual(
    ids(view, {
      topics: ["educational-technology"],
      disciplines: ["psychology"],
    }),
    [],
  );
  assert.deepEqual(ids(view, { domains: ["multidisciplinary"] }), [
    all.sourceId,
    archive.sourceId,
  ]);
  assert.deepEqual(
    ids(view, { disciplines: ["education"], search: "Example Research" }),
    [topic.sourceId],
  );
  assert.deepEqual(
    Array.from(view.options.topics, (t) => t.id),
    ["educational-technology", "learning-analytics"],
  );
  assert(!view.options.disciplines.some((d) => d.id === "mathematics"));
  assert.equal(
    view.options.domains.find((d) => d.id === "multidisciplinary").name[
      "zh-CN"
    ],
    "综合性期刊",
  );
});

test("aliases, abbreviations, publisher, names and hyphenated ISSNs are searched locally", () => {
  const view = match();
  for (const search of [
    "示例教育期刊",
    "EXAMPLE EDUCATION journal",
    "  edtech ",
    "教育技术学",
    "CS",
    "计算机科学",
    "00000019",
    "0000-0019",
    "0000-0027",
    "00000027",
  ]) {
    assert.deepEqual(
      ids(view, { search }),
      [online.sourceId, issue.sourceId],
      search,
    );
  }
  for (const search of [
    "学习分析",
    "learning analytics",
    "教育科学",
    "social sciences",
  ]) {
    assert.deepEqual(
      ids(view, { search }),
      [online.sourceId, issue.sourceId, topic.sourceId],
      search,
    );
  }
  assert.equal(view.filter({ search: "example-press" }).counts.all, 5);
  assert.deepEqual(ids(view, { search: "https://publisher.example" }), []);
  // "Learning Analytics" is still present when the CS discipline isn't.
  assert.deepEqual(ids(match([], [research]), { search: "CS" }), []);
});

test("each read observes current Zotero metadata, keeps failed feeds subscribed and never refreshes or writes", async () => {
  let feeds = [
    {
      libraryID: 9,
      url: archive.officialUrl,
      name: "User name",
      lastCheckError: "private debug",
    },
  ];
  let reads = 0;
  const Zotero = {
    Libraries: {
      getAll: () => [
        ...feeds.map((f) => ({ libraryID: f.libraryID, libraryType: "feed" })),
        { libraryID: 12, libraryType: "user" },
      ],
    },
    Feeds: {
      getAll() {
        reads++;
        return feeds;
      },
    },
  };
  const registry = {
    async snapshot(kind) {
      assert.equal(kind, "journals");
      return { ...snapshot(), issue: "offline" };
    },
  };
  const service = readModule({ Zotero }).createJournalSources(registry);
  const first = await service.read();
  assert.equal(first.issue, "offline");
  assert.equal(row(first, archive).source.status, "deprecated");
  assert.equal(row(first, archive).status, "subscribed");
  assert.equal(row(first, archive).matches[0].updateFailed, true);
  assert.doesNotMatch(
    JSON.stringify(first.filter()),
    /private debug|User name/,
  );
  feeds[0].name = "Renamed";
  assert.deepEqual(matches(row(await service.read(), archive)), [
    [9, "official"],
  ]);
  first.filter({ search: "probe" });
  assert.equal(reads, 2);
  feeds = [];
  assert.equal(row(await service.read(), archive).status, "unsubscribed");
  Zotero.Feeds.getAll = () => {
    throw Error("private error");
  };
  const failed = await service.read();
  assert.equal(failed.filter().counts.unknown, 5);
  assert.doesNotMatch(JSON.stringify(failed), /private error/);
  assert.equal(reads, 3);
});

test("no catalog stays distinct from an empty catalog and neither enumerates local subscriptions", async () => {
  let scans = 0;
  const { createJournalSources } = readModule({
    Zotero: {
      Libraries: {
        getAll() {
          scans++;
          return [];
        },
      },
    },
  });
  for (const state of [{ origin: "none", issue: "offline" }, snapshot([])]) {
    const view = await createJournalSources({
      snapshot: async () => state,
    }).read();
    assert.equal(view.origin, state.origin);
    assert.equal(view.filter().counts.all, 0);
  }
  assert.equal(scans, 0);
});

test("native metadata with conflicting addresses does not silently choose the last feed", async () => {
  const Zotero = {
    Libraries: {
      getAll: () =>
        [1, 2].map((libraryID) => ({ libraryID, libraryType: "feed" })),
    },
    Feeds: {
      getAll: () => [
        { libraryID: 1, url: issue.officialUrl },
        { libraryID: 1, url: online.officialUrl },
        { libraryID: 2, url: topic.officialUrl },
      ],
    },
  };
  const { readSubscriptionSources } = loadTS("src/modules/subscriptions.ts", {
    Zotero,
  });
  const result = await readSubscriptionSources();
  assert.ok(result.issues.length);
  assert.equal(result.sources[0].url, "");
  const list = readModule({ Zotero }).matchJournalSources(snapshot(), result);
  assert.equal(row(list, issue).status, "unknown");
  assert.equal(row(list, online).status, "unknown");
  assert.equal(row(list, topic).status, "subscribed");
});

test("catalog and local URLs use identical normalization and direct collisions cannot be resolved by iteration order", () => {
  const variant = journal("education");
  variant.sources[0].officialUrl = online.officialUrl.replace(
    "publisher.example",
    "PUBLISHER.example:443",
  );
  variant.sources[0].aliases = [
    online.aliases[0].replace("publisher.example", "PUBLISHER.EXAMPLE"),
  ];
  const direct = match([native(12, online.officialUrl)], [variant]);
  assert.equal(row(direct, online).status, "official-only");
  assert.deepEqual(
    matches(row(match([native(7, online.aliases[0])], [variant]), online)),
    [[7, "alias"]],
  );
  variant.sources[1].officialUrl = online.officialUrl;
  assert.equal(
    match([native(2, online.officialUrl)], [variant]).filter().counts.unknown,
    2,
  );
});

test("confirmed links can identify a withdrawn record without exposing a retired URL", async () => {
  const variant = journal("education");
  const { sourceId, scope } = variant.sources[0];
  variant.sources[0] = {
    sourceId,
    scope,
    status: "withdrawn",
    statusReason: "Retired",
  };
  const Zotero = {
    Libraries: { getAll: () => [{ libraryType: "feed", libraryID: 7 }] },
    Feeds: { getAll: () => [{ libraryID: 7, url: online.officialUrl }] },
  };
  let links = [{ sourceId, libraryId: 7 }];
  const service = readModule({ Zotero }).createJournalSources(
    { snapshot: async () => snapshot([variant]) },
    { confirmed: () => links },
  );
  const view = await service.read();
  assert.deepEqual(matches(row(view, online)), [[7, "confirmed"]]);
  assert.equal(row(view, online).source.status, "withdrawn");
  assert(!JSON.stringify(view.filter()).includes(online.officialUrl));
  links = [];
  assert.equal(row(await service.read(), online), undefined);
});

test("a cancelled native read discards the result and suppresses private exception details", async () => {
  let stopped = false;
  const Zotero = {
    Libraries: { getAll: () => [{ libraryID: 1, libraryType: "feed" }] },
    Feeds: {
      getAll() {
        stopped = true;
        throw Error("https://private.example/token");
      },
    },
  };
  const service = readModule({ Zotero }).createJournalSources({
    snapshot: async () => snapshot(),
  });
  await assert.rejects(
    service.read(() => stopped),
    (e) => /cancelled/i.test(e.message) && !e.message.includes("private"),
  );
});

test("filter aliases follow renamed IDs and partial text remains searchable", () => {
  const revised = globalThis.structuredClone(snapshot());
  revised.taxonomy.disciplines.entries.find(
    (d) => d.id === "education",
  ).previousIds = ["pedagogy"];
  revised.taxonomy.topics.entries.find(
    (t) => t.id === "learning-analytics",
  ).previousIds = ["learning-data"];
  const view = readModule().matchJournalSources(revised, {
    sources: [],
    issues: [],
  });
  assert.deepEqual(
    ids(view, {
      disciplines: ["pedagogy"],
      topics: ["learning-data"],
      search: "Edu",
    }),
    [online.sourceId, issue.sourceId, topic.sourceId],
  );
});

test("a feed appearing between native reads prevents a false unsubscribed result", async () => {
  const Zotero = {
    Libraries: { getAll: () => [] },
    Feeds: { getAll: () => [{ libraryID: 42, url: issue.officialUrl }] },
  };
  const service = readModule({ Zotero }).createJournalSources({
    snapshot: async () => snapshot([education]),
  });
  const view = await service.read();
  assert.equal(view.incomplete, true);
  assert.equal(view.filter().counts.unknown, 2);
});

test("a repeated library or unreadable health flag cannot erase a confirmed URL", async () => {
  const library = { libraryID: 8, libraryType: "feed" };
  const feed = { libraryID: 8, url: online.officialUrl };
  const Zotero = {
    Libraries: { getAll: () => [library, library] },
    Feeds: { getAll: () => [feed] },
  };
  const service = readModule({ Zotero }).createJournalSources({
    snapshot: async () => snapshot([education]),
  });
  const first = await service.read();
  assert.deepEqual(matches(row(first, online)), [[8, "official"]]);
  assert.equal(first.incomplete, false);
  Object.defineProperty(feed, "lastCheckError", {
    get() {
      throw Error("private health detail");
    },
  });
  const next = await service.read();
  assert.deepEqual(matches(row(next, online)), [[8, "official"]]);
  assert.doesNotMatch(JSON.stringify(next.filter()), /private health/);
});
