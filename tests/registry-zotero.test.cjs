const test = require("node:test");
const assert = require("node:assert/strict");

test("the radar pilot only accepts its reviewed source IDs", async () => {
  const { radarSourceIds } = await import(
    "../scripts/registry/radar-adapter-probe.mjs"
  );
  const [frontiers, springer] = radarSourceIds([]);
  assert.equal(frontiers, "frontiers-in-psychology-all");
  assert.equal(springer, "springer-10639-all");
  const bindings = ["frontiers", "springer"].flatMap((platform) =>
    require("../registry/adapters/" + platform + "-rss.json").bindings.map(
      ({ sourceId }) => sourceId,
    ),
  );
  assert.deepEqual(radarSourceIds([]).sort(), bindings.sort());
  assert.deepEqual(radarSourceIds([springer]), [springer]);
  for (const values of [
    [springer, springer],
    ["https://private.example/"],
    ["unknown"],
    ["npj-science-of-learning-all"],
  ])
    assert.throws(() => radarSourceIds(values));
});

test("new radar pilot bindings require an explicit reviewed task, exact address and active adapter", async () => {
  const {
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
  } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const YAML = require("yaml");
  const {
    createCommunityRegistry,
  } = require("./helpers/community-registry.cjs");
  const { radarSourceIds } = await import(
    "../scripts/registry/radar-adapter-probe.mjs"
  );
  const { approvedRadarBindings } = await import(
    "../scripts/registry/radar-review-bindings.mjs"
  );
  const baseTask = YAML.parse(
    readFileSync("registry/fixtures/community/task-open.yaml", "utf8"),
  );
  const sourceId = "npj-science-of-learning-all";
  const officialUrl = "https://www.nature.com/npjscilearn.rss";
  const work = mkdtempSync(join(tmpdir(), "zotracer-radar-review-"));
  const root = createCommunityRegistry(work);
  const now = new Date("2026-12-23T00:00:00Z");
  const task = {
    ...baseTask,
    taskId: "npj-radar-check",
    journal: "npj Science of Learning",
    revision: 1,
    issueNumber: 55,
    platform: "springer",
    open: true,
    public: true,
  };
  const target = {
    taskId: task.taskId,
    revision: 1,
    url: officialUrl,
    scope: "all",
    methods: ["anonymous-check", "radar-read"],
    expiresAt: "2026-12-31T00:00:00Z",
    sourceId,
    officialUrl,
  };
  const writeTask = () =>
    writeFileSync(
      join(root, "community", "tasks", task.taskId + ".yaml"),
      new YAML.Document(task).toString(),
    );
  const writeTarget = () =>
    writeFileSync(
      join(root, "community", "verification", task.taskId + ".yaml"),
      new YAML.Document(target).toString(),
    );
  const adapterPath = join(root, "adapters", "springer-rss.json");
  try {
    writeTask();
    writeTarget();
    const adapter = JSON.parse(readFileSync(adapterPath, "utf8"));
    adapter.bindings.push({ sourceId, parameters: { journalId: "99999" } });
    const writeAdapter = (rule = adapter) =>
      writeFileSync(adapterPath, JSON.stringify(rule));
    writeAdapter();

    let approved = approvedRadarBindings({ root, now });
    assert.equal(approved.get(sourceId)?.url, officialUrl);
    assert.equal(approved.get(sourceId)?.taskId, task.taskId);
    // The fixed six remain the default; the new source only runs by explicit ID.
    assert.equal(
      radarSourceIds([], { approved: [...approved.keys()] }).includes(sourceId),
      false,
    );
    assert.deepEqual(
      radarSourceIds([sourceId], { approved: [...approved.keys()] }),
      [sourceId],
    );
    assert.throws(() => radarSourceIds([sourceId]), /reviewed/);
    assert.throws(
      () => radarSourceIds([sourceId, sourceId], { approved: [sourceId] }),
      /reviewed/,
    );
    assert.throws(
      () =>
        radarSourceIds(["npj-science-of-learning-all"], {
          approved: [sourceId, sourceId],
        }),
      /Duplicate approved/,
    );

    // A moved target, closed task, expired target or withdrawn template removes approval.
    writeFileSync(
      join(root, "community", "tasks", task.taskId + ".yaml"),
      new YAML.Document({ ...task, open: false }).toString(),
    );
    assert.equal(approvedRadarBindings({ root, now }).has(sourceId), false);
    writeTask();
    writeFileSync(
      join(root, "community", "tasks", task.taskId + ".yaml"),
      new YAML.Document({ ...task, revision: 2 }).toString(),
    );
    assert.equal(approvedRadarBindings({ root, now }).has(sourceId), false);
    writeTask();
    assert.equal(
      approvedRadarBindings({
        root,
        now: new Date("2027-01-01T00:00:00Z"),
      }).has(sourceId),
      false,
    );
    // Changing the reviewed official URL without catalog agreement is rejected.
    writeFileSync(
      join(root, "community", "tasks", task.taskId + ".yaml"),
      new YAML.Document(task).toString(),
    );
    writeFileSync(
      join(root, "community", "verification", task.taskId + ".yaml"),
      new YAML.Document({
        ...target,
        url: officialUrl + "?x=1",
        officialUrl: officialUrl + "?x=1",
      }).toString(),
    );
    assert.throws(
      () => approvedRadarBindings({ root, now }),
      /officialUrl|official source/,
    );
    writeTarget();
    writeAdapter({ ...adapter, status: "withdrawn" });
    approved = approvedRadarBindings({ root, now });
    assert.equal(approved.has(sourceId), false);
    assert.throws(
      () => radarSourceIds([sourceId], { approved: [...approved.keys()] }),
      /reviewed/,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("the extended revision fills a missing abstract on an existing article without changing the historical fixture", async () => {
  const { pilotCases } = await import("../services/feeds/fixtures/pilot.mjs");
  const springer = pilotCases({ fillAbstract: true })[0];
  const before = springer.expected.adapted[1];
  assert.equal(before.abstract, "");
  assert.equal(pilotCases()[0].expected.revised[1].abstract, "");
  for (const key of ["revised", "revisedOfficial"]) {
    const after = springer.expected[key].find((p) => p.url === before.url);
    assert.ok(after.abstract);
    assert.ok(springer[key].includes(after.abstract));
  }
});

test("both passes must improve fresh fields to demonstrate a supplement", async () => {
  const { radarOutcome } = await import(
    "../scripts/registry/radar-adapter-probe.mjs"
  );
  const first = { state: "fresh", baseline: { doi: 0 }, radar: { doi: 20 } };
  for (const second of [
    { ...first, state: "stale" },
    { ...first, radar: first.baseline },
  ])
    assert.equal(radarOutcome({ first, second }), "needs-review");
});

test("radar pilot distinguishes anonymous preview failure from native failure and only reports counts", async () => {
  const { checkRadarAdapters } = await import(
    "../scripts/registry/radar-adapter-probe.mjs"
  );
  const api = await import("../scripts/registry/pilot-probe.mjs");
  const id = "frontiers-in-psychology-all";
  const url = "https://www.frontiersin.org/journals/psychology/rss";
  const native = {
    id: 7,
    guid: "SECRET-GUID",
    key: "SECRET-KEY",
    title: "SECRET-TITLE",
    url: "https://publisher.example/SECRET-PAPER",
    read: false,
    doi: "",
    authors: [],
  };
  for (const mode of [
    "supplemented",
    "access",
    "native",
    "changed",
    "missing",
    "withdrawn",
  ]) {
    let enabled = false,
      scanned = false,
      created = false,
      refreshed = 0;
    const rows = [];
    const JournalSources = {
      async adaptation(sourceId, address, action) {
        assert.equal(sourceId, id);
        assert.equal(address, url);
        if (action === "enable") enabled = true;
        if (action === "disable") enabled = false;
        if (!scanned) return { enabled, state: "unchecked" };
        if (mode === "access")
          return { enabled, state: "failed", error: "access" };
        return { enabled, state: "fresh", verifiedAt: 50 };
      },
    };
    const zotero = {
      Feed: class {
        libraryID = 42;
        url = url;
        unreadCount = 1;
        async saveTx() {
          created = true;
        }
      },
      ZoTracer: {
        JournalSources,
        Registry: {
          feedRule: async () =>
            mode === "withdrawn" ? null : { source: { sourceId: id, url } },
        },
      },
    };
    const run = () =>
      checkRadarAdapters([{ id, url }], rows, {
        ...api,
        zotero,
        guard() {},
        save: async () =>
          assert.doesNotMatch(JSON.stringify(rows), /SECRET|https:/),
        async refresh() {
          refreshed++;
          if (mode === "native") throw Error("SECRET");
          return [native];
        },
        inspect: async () => [{ ...native, read: mode === "changed" }],
        readSubscriptionSources: async () => ({
          sources: [{ libraryId: 42, url }],
        }),
        async scanRadarSources(
          sources,
          _cursors,
          _now,
          _stop,
          _openedAt,
          reader,
        ) {
          assert.equal(reader, JournalSources);
          assert.deepEqual(sources, [{ libraryId: 42, url }]);
          if (enabled) scanned = true;
          const doi =
            enabled && !["access", "missing"].includes(mode)
              ? "10.3389/SECRET"
              : "";
          return {
            scanned: 1,
            failed: [],
            candidates: [{ ...native, itemId: 7, doi }],
          };
        },
      });
    await run();
    assert.doesNotMatch(JSON.stringify(rows), /SECRET|https:/);
    const [row] = rows;
    if (mode === "withdrawn") assert.equal(created, false);
    if (["native", "changed", "missing", "withdrawn"].includes(mode)) {
      assert.equal(row.failed, true);
      continue;
    }
    assert.equal(refreshed, 2);
    assert.equal(enabled, false);
    assert.equal(row.stage, "verified");
    assert.equal(
      row.outcome,
      mode === "access" ? "native-fallback" : "supplemented",
    );
    assert.equal(row.first.native.doi, 0);
    assert.equal(row.second.radar.doi, mode === "access" ? 0 : 1);
    assert.equal(row.second.error, mode === "access" ? "access" : undefined);
    assert.equal(row.restored, true);
    assert.ok(row.stableIds && row.deduplicated);
  }
});

test("discovery samples only the first public article on the feed host or doi.org", async () => {
  const { discoverySample } = await import(
    "../scripts/registry/discovery-sample.mjs"
  );
  const journal = "https://jofdl.nz/index.php/JOFDL";
  const feed = journal + "/gateway/plugin/WebFeedGatewayPlugin/rss2";
  const link = journal + "/article/view/743";
  const doi = "https://doi.org/10.0000/abc";
  const skip = [
    feed,
    journal,
    feed.replace("rss2", "atom"),
    link.replace("JOFDL", "another"),
    link.replace("/view/", "/download/"),
    link + "/123",
    link + "?ref=123",
    link + "?",
    link + "#main",
    link.replace("https:", "http:"),
    link.replace("jofdl.nz", "jofdl.nz.invalid"),
    link.replace("jofdl.nz", "private:secret@jofdl.nz"),
    link.replace("jofdl.nz", "127.0.0.1"),
    doi.replace("doi.org", "doi.org.invalid"),
    "https://doi.org/",
    "https://doi.org/10.10/abc",
    "https://doi.org/10.1111/",
    null,
  ].map((url) => ({ url }));
  assert.equal(discoverySample(feed, skip), null);
  assert.equal(
    discoverySample(feed, [...skip, { url: link }, { url: doi }]),
    link,
  );
  assert.equal(discoverySample(feed, [{ url: doi }, { url: link }]), doi);
  assert.equal(discoverySample("https://localhost/feed", [{ url: doi }]), null);
  const localized = journal + "/en/article/view/743";
  assert.equal(discoverySample(feed, [{ url: localized }]), localized);
  assert.equal(
    discoverySample(feed.replace("/gateway", "/en/gateway"), [{ url: link }]),
    link,
  );
});

test("discovery excludes other journals, site navigation and feed links from article samples", async () => {
  const { discoverySample } = await import(
    "../scripts/registry/discovery-sample.mjs"
  );
  const journal = "https://www.frontiersin.org/journals/psychology";
  const feed = journal + "/rss";
  const link =
    "https://www.frontiersin.org/articles/10.3389/fpsyg.2026.1978156";
  const full = journal + "/articles/10.3389/fpsyg.2026.1978156/full";
  const skip = [
    journal,
    full.replace("psychology", "education"),
    journal + "/articles",
    link.replace("10.3389", "10.1234"),
  ].map((url) => ({ url }));
  assert.equal(discoverySample(feed, skip), null);
  for (const url of [full, link])
    assert.equal(discoverySample(feed, [{ url }]), url);
  const site = "https://link.springer.com";
  const springer = site + "/search.rss?facet-journal-id=10639";
  const article = site + "/article/10.1007/s10639-026-14203-w";
  const others = [
    site + "/journal/10639",
    site + "/article/123",
    site + "/search.rss",
  ].map((url) => ({ url }));
  assert.equal(
    discoverySample(springer, [...others, { url: article }]),
    article,
  );
});

test("local replay rejects lost read flags, a different subscription and extra upstream requests", async () => {
  const { verifyContinuity, verifyRequests } = await import(
    "../scripts/registry/local-adapter-probe.mjs"
  );
  const article = {
    id: 1,
    key: "ABC",
    guid: "A",
    url: "https://example.org/a",
    read: true,
  };
  const initial = {
    libraryID: 4,
    url: "http://127.0.0.1:1234/frontiers",
    items: [article],
  };
  assert.doesNotThrow(() => verifyContinuity(initial, initial));
  for (const edits of [
    { libraryID: 7 },
    { url: initial.url + "-other" },
    { items: [{ ...article, read: false }] },
    { items: [] },
  ]) {
    assert.throws(() => verifyContinuity(initial, { ...initial, ...edits }));
  }
  assert.doesNotThrow(() =>
    verifyRequests({ frontiers: 9, springer: 7, npj: 7 }, true),
  );
  for (const counts of [
    { frontiers: 8, springer: 7, npj: 7 },
    { frontiers: 10, springer: 7, npj: 7 },
    { frontiers: 9, springer: 7 },
    { frontiers: 9, springer: 7, npj: 7, extra: 1 },
  ]) {
    assert.throws(() => verifyRequests(counts, true));
  }
});

test("a matching URL alone cannot distinguish a competing reader from a subscribed feed", async () => {
  const { armProcessor } = await import(
    "../scripts/registry/local-adapter-probe.mjs"
  );
  const url = "http://127.0.0.1:49152/frontiers";
  const proto = {
    parseAsync() {},
    onResponseAvailable: (response) => response,
  };
  const stop = armProcessor(
    proto,
    url,
    () => true,
    () => "adapted",
  );
  const competitor = Object.create(proto),
    feed = Object.create(proto);
  competitor.parseAsync(null, new URL(url));
  feed.parseAsync(null, new URL(url));
  assert.equal(await competitor.onResponseAvailable("raw"), "adapted");
  assert.equal(await feed.onResponseAvailable("raw"), "raw");
  stop();
});

test("in-place replay keeps publisher GUIDs across corrected titles and arrivals", async () => {
  const { pilotCases } = await import("../services/feeds/fixtures/pilot.mjs");
  const { adaptReplay } = await import(
    "../scripts/registry/local-adapter-probe.mjs"
  );
  const guids = (xml) =>
    Array.from(xml.matchAll(/<guid[^>]*>([^<]+)<\/guid>/g), (m) => m[1]);
  for (const sample of pilotCases()) {
    if (!sample.adapted) continue;
    for (const raw of [sample.official, sample.revisedOfficial]) {
      const xml = adaptReplay(sample.id, raw);
      assert.deepEqual(guids(xml), guids(raw));
      assert.match(xml, /prism:publicationName/);
      assert.doesNotMatch(xml, /urn:zotracer:/);
    }
    assert.match(sample.adapted, /urn:zotracer:/);
  }
  assert.throws(() => adaptReplay("npj", "<rss/>"));
});

test("only one exact synthetic refresh can claim the response and release the hook", async () => {
  const { armProcessor } = await import(
    "../scripts/registry/local-adapter-probe.mjs"
  );
  const url = "http://127.0.0.1:49152/frontiers";
  const original = function () {
    return 17;
  };
  const deliver = function (response) {
    return response;
  };
  const proto = { parseAsync: original, onResponseAvailable: deliver };
  const next = () => Object.create(proto);
  const seen = [];
  for (const bad of [
    "https://publisher.example/rss",
    url + "?other",
    url.replace("127.0.0.1", "localhost"),
  ]) {
    assert.throws(() =>
      armProcessor(
        proto,
        bad,
        () => true,
        () => {},
      ),
    );
    assert.equal(proto.parseAsync, original);
  }
  let live = true;
  const stop = armProcessor(
    proto,
    url,
    () => live,
    async (response) => {
      seen.push(response);
      return "fixed";
    },
  );
  const other = next();
  assert.equal(other.parseAsync(null, new URL(url + "-other")), 17);
  assert.equal(other.onResponseAvailable, deliver);
  const target = next();
  assert.equal(target.parseAsync(null, new URL(url)), 17);
  assert.equal(proto.parseAsync, original);
  assert.equal(await target.onResponseAvailable("raw"), "fixed");
  assert.equal(target.onResponseAvailable, deliver);
  assert.deepEqual(seen, ["raw"]);
  stop();
  const late = next();
  const cancel = armProcessor(
    proto,
    url,
    () => live,
    () => "wrong",
  );
  late.parseAsync(null, new URL(url));
  live = false;
  assert.equal(await late.onResponseAvailable("raw"), "raw");
  cancel();
  const cleanup = armProcessor(
    proto,
    url,
    () => true,
    () => "wrong",
  );
  const peer = () => 42;
  proto.parseAsync = peer;
  cleanup();
  assert.equal(proto.parseAsync, peer);
});

test("a failed adapter preserves the untouched native response and detaches", async () => {
  const { armProcessor } = await import(
    "../scripts/registry/local-adapter-probe.mjs"
  );
  const url = "http://127.0.0.1:49152/springer";
  const original = () => {};
  const proto = {
    parseAsync: original,
    onResponseAvailable: (response) => response,
  };
  const stop = armProcessor(
    proto,
    url,
    () => true,
    () => {
      throw Error("field mismatch");
    },
  );
  const target = Object.create(proto);
  target.parseAsync(null, new URL(url));
  assert.equal(await target.onResponseAvailable("original"), "original");
  stop();
  assert.equal(proto.parseAsync, original);
});

test("the pilot refuses a normal home, data directory, profile or missing marker before creating feeds", async () => {
  const { verifyIsolation } = await import(
    "../scripts/registry/pilot-probe.mjs"
  );
  const root = "/private/tmp/zotracer-pilot-ABC123";
  const expected = { root, marker: "one-run" };
  const paths = {
    profile: root + "/profile",
    nativeProfile: root + "/profile",
    data: root + "/data",
    forced: root + "/data",
    home: root + "/home",
    marker: expected.marker,
  };
  assert.doesNotThrow(() => verifyIsolation(expected, paths));
  for (const key of Object.keys(paths)) {
    assert.throws(
      () => verifyIsolation(expected, { ...paths, [key]: "ordinary" }),
      /isolation/,
    );
  }
  assert.throws(
    () => verifyIsolation({ ...expected, root: "/Users/person" }, paths),
    /isolation/,
  );
});

test("duplicate subscription pilot accepts only its loopback fixture after the isolation guard", async () => {
  const { checkSubscriptionDuplicates } = await import(
    "../scripts/registry/subscription-probe.mjs"
  );
  const fixture = "http://127.0.0.1:4321/springer";
  for (const url of [
    "https://link.springer.com/search.rss?facet-journal-id=11412",
    fixture + "?source=remote",
    fixture.replace("127.0.0.1", "example.org"),
  ])
    await assert.rejects(
      checkSubscriptionDuplicates(url, {}, { guard() {} }),
      /fixture/,
    );
  await assert.rejects(
    checkSubscriptionDuplicates(
      fixture,
      {},
      {
        guard() {
          throw Error("missing marker");
        },
      },
    ),
    /missing marker/,
  );
});

test("feed replay requires the same GUID to native item mapping and detects duplicate URLs", async () => {
  const { compareRefreshes } = await import(
    "../scripts/registry/pilot-probe.mjs"
  );
  const a = { id: 1, guid: "one", url: "https://publisher.example/papers/1" };
  const b = { id: 2, guid: "two", url: "https://publisher.example/papers/2" };
  assert.deepEqual(compareRefreshes([a, b], [b, a]), {
    stableIds: true,
    deduplicated: true,
  });
  for (const second of [
    [],
    [a],
    [a, { ...b, id: 3 }],
    [a, { ...b, guid: "three" }],
    [a, b, { ...b, id: 3, guid: "three" }],
  ]) {
    assert.equal(compareRefreshes([a, b], second).stableIds, false);
  }
  assert.equal(compareRefreshes([], []).stableIds, false);
  for (const other of [
    { ...b, url: a.url },
    { ...b, guid: a.guid },
    { ...b, id: a.id },
  ]) {
    assert.equal(compareRefreshes([a, other], [other, a]).deduplicated, false);
  }
});

test("coverage excludes empty or placeholder values even if Zotero returned a string", async () => {
  const { coverage } = await import("../scripts/registry/pilot-probe.mjs");
  assert.deepEqual(
    coverage(
      [
        { abstract: "null", authors: [] },
        { abstract: " ", authors: ["A"] },
        { abstract: "Actual abstract", authors: ["A", "B"] },
        {},
      ],
      ["abstract", "authors"],
    ),
    { abstract: 1, authors: 2 },
  );
});

test("matching placeholder titles in Zotero and Radar still fail admission", async () => {
  const { sameTitlesAndLinks } = await import(
    "../scripts/registry/pilot-probe.mjs"
  );
  const paper = {
    key: "K",
    title: "Useful paper",
    url: "https://publisher.example/article",
  };
  assert.equal(sameTitlesAndLinks([paper], [paper]), true);
  for (const title of ["", "  ", "null", " NULL "]) {
    const bad = { ...paper, title };
    assert.equal(sameTitlesAndLinks([bad], [bad]), false);
  }
  assert.equal(
    sameTitlesAndLinks(
      [paper],
      [{ ...paper, url: "https://publisher.example/other" }],
    ),
    false,
  );
  assert.equal(sameTitlesAndLinks([], []), false);
});

test("the adapter probe verifies native and radar fields independently by URL", async () => {
  const { verifySnapshot } = await import(
    "../scripts/registry/adapter-probe.mjs"
  );
  const article = {
    title: "Education in context",
    url: "https://example.org/article",
    authors: ["Ada Doe", "Ben Lee"],
    date: "2026-12-21",
    doi: "",
    abstract: "",
  };
  const expected = [{ ...article, issn: "1234-5678" }];
  const native = {
    ...article,
    id: 4,
    key: "ABC",
    issn: "1234-5678",
    abstract: "null",
    date: "2026-12-21 00:00:00",
    authors: [
      { firstName: "Ada", lastName: "Doe" },
      { firstName: "Ben", lastName: "Lee" },
    ],
  };
  const radar = { ...article, itemId: 4, key: "ABC" };
  const check = (item, paper) =>
    verifySnapshot(expected, { native: [item], radar: [paper] });
  assert.doesNotThrow(() => check(native, radar));
  assert.throws(() => check({ ...native, issn: "" }, radar), /native.issn/);
  assert.throws(() => check(native, { ...radar, date: "" }), /radar.date/);
  assert.throws(
    () => check({ ...native, authors: native.authors.toReversed() }, radar),
    /native.authors/,
  );
  assert.throws(
    () => check(native, { ...radar, doi: "10.1000/999" }),
    /radar.doi/,
  );
  assert.throws(() => check(native, { ...radar, itemId: 6 }), /mapping/);
  assert.throws(
    () =>
      verifySnapshot(expected, { native: [native, native], radar: [radar] }),
    /count/,
  );
});

test("a corrected article must retain its Zotero ID, key and GUID alongside a single arrival", async () => {
  const { verifyRevision } = await import(
    "../scripts/registry/adapter-probe.mjs"
  );
  const a = {
    id: 1,
    key: "ABC",
    guid: "one",
    url: "https://example.org/a",
    title: "Before",
  };
  const b = {
    id: 2,
    key: "XYZ",
    guid: "two",
    url: "https://example.org/b",
    title: "New",
  };
  const corrected = { ...a, title: "After" };
  assert.doesNotThrow(() => verifyRevision([a], [b, corrected]));
  for (const invalid of [
    [corrected],
    [a, b],
    [corrected, b, b],
    ...["id", "key", "guid", "url"].flatMap((key) => [
      [{ ...corrected, [key]: b[key] }, b],
      [corrected, { ...b, [key]: a[key] }],
    ]),
  ])
    assert.throws(() => verifyRevision([a], invalid));
});
