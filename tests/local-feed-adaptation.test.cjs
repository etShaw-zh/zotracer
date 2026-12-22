const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { loadTS } = require("./helpers/sqlite.cjs");
const { readCatalog } = require("../scripts/registry/catalog.mjs");
const { normalizeFeed } = require("../src/modules/feeds/normalize.ts");
const { checkRulePayload } = require("../src/modules/feeds/ruleWire.ts");
const { structuredClone } = globalThis;
const { journals } = readCatalog();
const templates = [
  require("../registry/adapters/frontiers-rss.json"),
  require("../registry/adapters/springer-rss.json"),
];
const bindings = checkRulePayload(
  { journalsSha256: "a".repeat(64), rules: templates },
  {
    journalsSha256: "a".repeat(64),
    versions: Object.fromEntries(templates.map((r) => [r.id, r.version])),
  },
  journals,
);
const now = Date.parse("2026-12-23T12:00:00Z");
const xml = (kind) =>
  readFileSync("services/feeds/fixtures/" + kind + ".xml", "utf8");
const active = () => false;
function fixture(kind = "frontiers") {
  const {
    createLocalAdapter,
  } = require("../src/modules/feeds/localAdapter.ts");
  const binding = [...bindings.values()].find((b) => b.source.adapter === kind);
  const { sourceId, url } = binding.source;
  const input = xml(kind);
  const feed = normalizeFeed(binding.source, input, binding.rule);
  const article = feed.items[0];
  const prefs = new Map();
  const native = {
    libraryId: 9,
    itemId: 101,
    key: "NATIVE01",
    addedAt: now,
    title: "An updated native title for the paper",
    sources: ["My feed"],
    authors: [],
    journal: "",
    doi: "",
    date: "",
    abstract: "",
    url: article.url,
    tags: [],
    collections: [],
  };
  const state = {
    binding,
    article,
    native,
    input,
    sourceId,
    url,
    prefs,
    requests: [],
    journals: structuredClone(journals),
    guid: article.guid,
    selected: null,
    feeds: [{ libraryID: 9, name: "My private name", url }],
    result: { state: "fresh", verifiedAt: now, checkedAt: now, feed },
  };
  const registry = {
    snapshot: async () => ({
      origin: "cache",
      revision: "v1",
      checkedAt: null,
      entries: state.journals,
    }),
    feedRule: async (id, address) =>
      id === sourceId && address === url ? state.binding : null,
  };
  const cache = {
    status: async () => state.cached ?? { state: "unchecked" },
    async read(b, options) {
      state.requests.push([b.source.sourceId, options]);
      await state.pause?.();
      return state.result;
    },
    stop() {
      state.stopped = true;
    },
  };
  const adapter = createLocalAdapter(
    registry,
    cache,
    prefs,
    () => state.now ?? now,
  );
  const Zotero = {
    Libraries: { getAll: () => [{ libraryID: 9, libraryType: "feed" }] },
    Feeds: { getAll: () => state.feeds },
  };
  const { createJournalSources } = loadTS("src/modules/journalSources.ts", {
    Zotero,
    URL,
  });
  const service = createJournalSources(registry, {
    adapter,
    selectedFeedIds: async () => state.selected,
  });
  state.adapter = adapter;
  state.service = service;
  state.inspect = (action, cancelled) =>
    service.adaptation(sourceId, url, action, cancelled);
  state.apply = async (cachedOnly = false, cancelled = active) => {
    const papers = await service.supplement(
      [{ libraryId: 9, name: "My feed", url }],
      [native],
      new Map([[101, state.guid]]),
      cancelled,
      cachedOnly,
    );
    return papers[0];
  };
  return state;
}

test("two open details follow only their own source choice, without a preview", async () => {
  const s = fixture();
  const changes = [];
  const listen = (name, id = s.sourceId) =>
    s.service.watchAdaptation(id, s.url, (enabled) =>
      changes.push([name, enabled]),
    );
  const first = listen("first");
  listen("second");
  listen("unrelated", "other");
  await s.inspect("status");
  await s.inspect("enable");
  first();
  await s.inspect("disable");
  s.adapter.stop();
  await s.inspect("enable");
  assert.deepEqual(changes, [
    ["first", true],
    ["second", true],
    ["second", false],
  ]);
  assert.equal(s.requests.length, 0);
});

test("only explicit previews and opt-in radar scans can request a verified source", async () => {
  const s = fixture();
  await s.service.read();
  assert.equal((await s.inspect("status")).enabled, false);
  assert.equal(
    await s.service.adaptation(s.sourceId, s.url + "?token=x", "enable"),
    null,
  );
  assert.deepEqual(await s.apply(), s.native);
  assert.equal(s.requests.length, 0);
  assert.equal(s.prefs.size, 0);
  const result = await s.inspect("preview");
  assert.equal(result.enabled, false);
  assert.ok(result.fields.includes("doi"));
  assert.equal(result.items[0].doi, s.article.doi);
  assert.doesNotMatch(
    JSON.stringify(result),
    /My private name|guid|homepage|<rss/,
  );
  assert.equal(s.requests.length, 1);
  await s.inspect("retry");
  assert.equal(s.requests[1][1].retry, true);
  assert.equal((await s.inspect("enable")).enabled, true);
  assert.deepEqual(await s.apply(true), s.native);
  assert.equal(s.requests.length, 2);
  s.cached = s.result;
  assert.equal((await s.apply(true)).doi, s.article.doi);
  assert.equal(s.requests.length, 2);
  await s.inspect("disable");
  assert.deepEqual(await s.apply(), s.native);
});

test("exact GUID and article agreement fill only absent fields and leave official values untouched", async () => {
  const s = fixture();
  await s.inspect("enable");
  const before = structuredClone(s.native);
  const paper = await s.apply();
  assert.deepEqual(s.native, before);
  for (const k of [
    "libraryId",
    "key",
    "itemId",
    "title",
    "addedAt",
    "url",
    "sources",
  ])
    assert.deepEqual(paper[k], before[k]);
  for (const k of ["authors", "doi", "date", "journal", "issn", "abstract"])
    assert.deepEqual(paper[k], s.article[k]);
  assert.equal(paper.supplement.dateMeaning, "online-first");
  assert.equal(paper.supplement.stale, false);
  assert.equal(paper.supplement.verifiedAt, now);
  assert.ok(!("guid" in paper));
  s.native.authors = ["Original author"];
  s.native.journal = "Native journal";
  s.native.date = "2025";
  s.native.abstract = "Original native abstract";
  s.native.issn = "1234-5678";
  const partial = await s.apply();
  assert.deepEqual(partial, {
    ...s.native,
    doi: s.article.doi,
    supplement: partial.supplement,
  });
  assert.deepEqual(partial.supplement.fields, ["doi"]);
  s.native.doi = s.article.doi;
  const calls = s.requests.length;
  assert.deepEqual(await s.apply(), s.native);
  assert.equal(s.requests.length, calls);
});

test("opaque Springer GUIDs can supplement abstracts without manufacturing a DOI", async () => {
  const s = fixture("springer");
  await s.inspect("enable");
  s.result.state = "stale";
  s.result.error = "access";
  const paper = await s.apply();
  assert.ok(paper.supplement.stale);
  assert.equal(paper.doi, "");
  assert.match(paper.abstract, /two approaches/);
  assert.deepEqual(paper.authors, []);
  s.result = { state: "failed", error: "access" };
  assert.deepEqual(await s.apply(), s.native);
  assert.equal((await s.inspect("preview")).error, "access");
});

test("incomplete identity, conflicts, and unrelated articles never supply fields", async () => {
  for (const change of [
    (s) => (s.guid = "different"),
    (s) => (s.guid = ""),
    (s) => (s.native.url = "https://example.org/other"),
    (s) => (s.native.doi = "10.1234/other"),
    (s) => (s.result.feed.sourceId = "other"),
    (s) => s.result.feed.version++,
    (s) => s.result.feed.items.push(s.article),
  ]) {
    const s = fixture();
    await s.inspect("enable");
    change(s);
    assert.deepEqual(await s.apply(), s.native);
  }
});

test("only the selected, exact, healthy official subscription can initiate a supplement", async () => {
  for (const change of [
    (s) => (s.selected = [7]),
    (s) => (s.feeds = []),
    (s) => (s.feeds[0].url += "?token=secret"),
    (s) => (s.feeds[0].url = s.url.replace("https:", "http:")),
    (s) => (s.feeds[0].lastCheckError = "offline"),
    (s) => s.feeds.push({ libraryID: 9, url: "https://elsewhere.org" }),
    (s) => (s.journals[0].sources[0].officialUrl = s.url),
    (s) => (s.binding = null),
  ]) {
    const s = fixture();
    await s.inspect("enable");
    change(s);
    assert.deepEqual(await s.apply(), s.native);
    assert.equal(s.requests.length, 0);
  }
});

test("recheck after async work rejects changed selections, subscriptions, rules and cancelled work", async () => {
  for (const change of [
    (s) => (s.selected = [7]),
    (s) => (s.feeds = []),
    (s) => (s.feeds[0].url += "/new"),
    (s) => (s.binding = null),
    (s) =>
      (s.binding = {
        ...s.binding,
        version: 2,
        rule: { ...s.binding.rule, version: 2 },
      }),
    (s) => s.inspect("disable"),
    (s) => s.adapter.stop(),
    (s) => (s.cancelled = true),
  ]) {
    const s = fixture();
    await s.inspect("enable");
    s.pause = () => change(s);
    assert.deepEqual(await s.apply(false, () => !!s.cancelled), s.native);
    assert.equal(s.requests.length, 1);
  }
  const s = fixture();
  s.pause = () => s.adapter.stop();
  assert.equal(await s.inspect("preview"), null);
  assert.ok(s.stopped);
});

test("native feed identity prevents repeats across a DOI repair, title revision and disabling the adapter", async () => {
  const s = fixture();
  const { rankRadar, radarFeedAliases, radarIdentity } = loadTS(
    "src/modules/radarEngine.ts",
  );
  const { radarDefaults } = loadTS("src/modules/radarTypes.ts");
  const rank = (paper, seen) =>
    rankRadar(
      { candidates: [paper], library: [] },
      [],
      radarDefaults,
      new Set(seen),
      [],
      now,
    );
  const history = (p) => [radarIdentity(p), ...radarFeedAliases(p)];
  const before = structuredClone(await s.apply());
  await s.inspect("enable");
  s.native.title = "New title after revision";
  const after = await s.apply();
  assert.ok(after.doi);
  assert.equal(rank(after, history(before)).eligible, 0);
  await s.inspect("disable");
  const off = await s.apply();
  assert.equal(off.doi, "");
  assert.equal(rank(off, history(after)).eligible, 0);
  assert.equal(
    rank(
      { ...after, key: "OTHER", itemId: 102, doi: "10.1234/different" },
      history(after),
    ).eligible,
    1,
  );
});

test("expiry is rechecked after waiting for slower feeds or subscriptions", async () => {
  const s = fixture();
  await s.inspect("enable");
  s.pause = () => (s.now = now + 3600000);
  assert.equal((await s.apply()).supplement.stale, true);
  s.pause = () => (s.now = now + 24 * 3600000);
  assert.deepEqual(await s.apply(), s.native);
  assert.equal((await s.inspect("preview")).state, "failed");
});

test("a queued scan needs current permission at download time", async () => {
  const s = fixture();
  await s.inspect("enable");
  await s.apply();
  const options = s.requests[0][1];
  assert.equal(await options.allowed(), true);
  s.selected = [42];
  assert.equal(await options.allowed(), false);
  s.selected = null;
  s.binding = null;
  assert.equal(await options.allowed(), false);
});

test("a DOI too long for Radar identity is never truncated into another identifier", async () => {
  const s = fixture();
  s.article.doi = "10.3389/fcomp.2026." + "a".repeat(550);
  s.native.url =
    s.article.url =
    s.article.guid =
    s.guid =
      "https://www.frontiersin.org/articles/" + s.article.doi;
  await s.inspect("enable");
  const paper = await s.apply();
  assert.equal(paper.doi, "");
  assert.ok(!paper.supplement.fields.includes("doi"));
});
