const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { parse, stringify } = require("yaml");
const {
  readCatalog,
  readJournalInventory,
} = require("../scripts/registry/catalog.mjs");
const {
  readDiscoveryRules,
  discoverPage,
} = require("../scripts/registry/discovery-rules.mjs");

const rules = readDiscoveryRules();
const springer = "https://link.springer.com/journal/10639";
const frontiers =
  "https://www.frontiersin.org/journals/artificial-intelligence";
const ojs = "https://jofdl.nz/index.php/JOFDL";
const gateway = "/gateway/plugin/WebFeedGatewayPlugin/";
const rss = ojs + gateway + "rss2";
const atom = ojs + gateway + "atom";
const link = (url, kind = "rss") =>
  '<link rel="alternate" type="application/' +
  kind +
  '+xml" href="' +
  url +
  '">';
const discover = (url, html = "") => discoverPage(url, html, rules);
const none = { platform: null, ruleId: null, version: null, links: [] };

test("trusted templates return one canonical URL without inferring content scope", () => {
  assert.deepEqual(discover(springer), {
    platform: "springer",
    ruleId: "springer-journal",
    version: 2,
    links: [
      {
        feedUrl: "https://link.springer.com/search.rss?facet-journal-id=10639",
        method: "template",
      },
    ],
  });
  assert.deepEqual(discover(frontiers + "/", link(rss)), {
    platform: "frontiers",
    ruleId: "frontiers-journal",
    version: 1,
    links: [{ feedUrl: frontiers + "/rss", method: "template" }],
  });
  for (const bad of [
    undefined,
    null,
    123,
    springer.replace("10639", "00"),
    springer + "a",
    springer + "?sort=relevance",
    frontiers + "/articles",
    frontiers + "/../another",
    frontiers + "/%2e%2e/another",
    frontiers.replace("/journals/", "/journals//"),
    ojs + "#feed",
    ojs + "?",
    ojs + " ",
    ojs.replace("https:", "http:"),
    ojs.replace("jofdl.nz", "jofdl.nz.example"),
    ojs.replace("jofdl.nz", "user@jofdl.nz"),
    ojs.replace("jofdl.nz", "localhost"),
    ojs.replace("jofdl.nz", "127.0.0.1"),
    ojs.replace("jofdl.nz", "jofdl.nz:443"),
    ojs.replace("index.php", "ojs/index.php"),
    ojs.replace("jofdl.nz", "revistas.um.es"),
  ])
    assert.deepEqual(discover(bad, link(rss)), none);
});

test("passing modified rules cannot expand trusted hosts or enable a withdrawn operation", () => {
  const rule = rules.find((r) => r.platform === "frontiers");
  const otherHost = "127.0.0.1";
  assert.deepEqual(
    discoverPage(frontiers.replace("www.frontiersin.org", otherHost), "", [
      { ...rule, hosts: [otherHost] },
    ]),
    none,
  );
  assert.deepEqual(
    discoverPage(frontiers, "", [{ ...rule, status: "withdrawn" }]),
    none,
  );
});

test("OJS requires explicit same-journal alternates and keeps distinct formats", () => {
  assert.deepEqual(discover(ojs), {
    platform: "ojs",
    ruleId: "ojs-alternate",
    version: 1,
    links: [],
  });
  const markup =
    link(rss.replace("WebFeed", "AnnouncementFeed")) +
    link(rss) +
    link(new URL(rss).pathname) +
    '<LINK HREF="' +
    atom +
    '" TYPE="application/atom+xml" REL="Alternate">';
  assert.deepEqual(discover(ojs, markup).links, [
    { feedUrl: rss, method: "alternate" },
    { feedUrl: atom, method: "alternate" },
  ]);
  for (const home of [
    "https://ajet.org.au/index.php/AJET",
    "https://cie.asu.edu/ojs/index.php/cieatasu",
    "https://ojs.lib.uwo.ca/index.php/cjsotl_rcacea/en",
    "https://revistas.um.es/red",
  ]) {
    assert.deepEqual(discover(home, link(home + gateway + "rss2")).links, [
      { feedUrl: home + gateway + "rss2", method: "alternate" },
    ]);
  }
});

test("OJS ignores scripts, base elements, wrong journals, announcement feeds and unsafe paths", () => {
  for (const invalid of [
    "<script>" + link(rss) + "</script>",
    "<!--" + link(rss) + "-->",
    "<template>" + link(rss) + "</template>",
    "<body>" + link(rss),
    '<base href="https://elsewhere.example/">' + link(new URL(rss).pathname),
    link(new URL(rss).pathname) +
      '<body><base href="https://elsewhere.example/">',
    link(atom),
    link(rss, "atom"),
    link(rss).replace("alternate", "stylesheet"),
    link(rss).replace("<link", "<a"),
    link(rss.replace("WebFeed", "AnnouncementFeed")),
    link(rss.replace("JOFDL", "OTHER")),
    link(rss.replace("jofdl.nz", "ajet.org.au")),
    link(rss.replace("jofdl.nz", "private@jofdl.nz")),
    link(rss.replace("jofdl.nz", "192.168.0.1")),
    link(rss.replace("JOFDL", "another/../JOFDL")),
    link(rss.replace("gateway", "%2e/gateway")),
    link(rss + "?token=x"),
    link(rss + "#fragment"),
    link(rss) + " ".repeat(2000001),
  ])
    assert.deepEqual(discover(ojs, invalid).links, []);
});

function copyRules(t) {
  const root = mkdtempSync(join(tmpdir(), "zotracer-discovery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["publishers", "discovery"])
    cpSync("registry/" + dir, join(root, dir), { recursive: true });
  return root;
}

const journalFile = "journals/springer-nature/springer-11412.yaml";
const ruleFile = "discovery/springer-journal.yaml";
const base = "https://link.springer.com/search.rss?";
const id = "facet-journal-id=11412";
const prior = base + "search-within=Journal&" + id + "&query=";

function isolatedCatalog(t) {
  const root = copyRules(t);
  cpSync("registry/taxonomy", join(root, "taxonomy"), { recursive: true });
  for (const dir of ["journals/springer-nature", "skills", "connectors"])
    mkdirSync(join(root, dir), { recursive: true });
  cpSync("registry/" + journalFile, join(root, journalFile));
  return root;
}

test("Springer aliases ship as ordinary v1 data and disappear on template withdrawal", (t) => {
  const {
    buildRegistry,
    bundledRegistry,
  } = require("../scripts/build-registry.mjs");
  const root = isolatedCatalog(t);
  const outDir = join(root, "out");
  const history = join(root, "history.json");
  const file = join(root, ruleFile);
  const rule = parse(readFileSync(file, "utf8"));
  const original = parse(readFileSync(join(root, journalFile), "utf8"))
    .sources[0];
  const source = readCatalog(root).journals[0].sources[0];
  assert.equal(source.officialUrl, base + id);
  assert.deepEqual(
    source.aliases.slice(0, original.aliases.length),
    original.aliases,
  );
  assert.equal(source.aliases.length, original.aliases.length + 10);
  for (const url of [
    prior,
    base + id + "&query=",
    base + id + "&search-within=Journal",
    base + "query=&" + id + "&search-within=Journal",
  ])
    assert.ok(source.aliases.includes(url));
  for (const url of [
    prior + "term",
    prior + "&query=",
    prior + "&token=private",
    prior + "&topic=cscl",
    prior.replace("11412", "12345"),
    prior.replace("link.springer.com", "other.test"),
  ])
    assert.ok(!source.aliases.includes(url));
  assert.deepEqual(readJournalInventory(root).journals[0].sources[0], source);
  const manifest = buildRegistry({ root, outDir, history });
  const bundled = bundledRegistry(root);
  assert.equal(bundled.manifest.revision, manifest.revision);
  assert.equal(
    bundled.shards.journals,
    readFileSync(join(outDir, manifest.files.journals.path), "utf8"),
  );
  assert.ok(
    JSON.parse(bundled.shards.journals)[0].sources[0].aliases.includes(prior),
  );
  assert.doesNotMatch(bundled.shards.journals, /equivalence|optionalQuery/);
  // A community edit can narrow matching without replacing the plugin.
  const narrowed = {
    ...rule,
    version: rule.version + 1,
    equivalence: { scope: "all", optionalQuery: { query: "" } },
  };
  writeFileSync(file, stringify(narrowed));
  const revised = buildRegistry({ root, outDir, history, previous: history });
  assert.notEqual(revised.revision, manifest.revision);
  assert.deepEqual(readCatalog(root).journals[0].sources[0].aliases, [
    ...original.aliases,
    base + id + "&query=",
    base + "query=&" + id,
  ]);
  writeFileSync(file, stringify({ ...rule, status: "withdrawn" }));
  const next = buildRegistry({ root, outDir, history, previous: history });
  assert.notEqual(next.revision, revised.revision);
  assert.deepEqual(readCatalog(root).journals[0].sources[0], original);
  writeFileSync(file, stringify(rule));
  const publisher = join(root, "publishers/springer.yaml");
  writeFileSync(
    publisher,
    stringify({
      ...parse(readFileSync(publisher, "utf8")),
      status: "withdrawn",
    }),
  );
  assert.deepEqual(readCatalog(root).journals[0].sources[0], original);
});

test("only verified whole-journal sources with the exact reviewed homepage and feed get aliases", (t) => {
  const root = isolatedCatalog(t);
  const file = join(root, journalFile);
  const journal = parse(readFileSync(file, "utf8"));
  const original = journal.sources[0];
  for (const [homepage, patch] of [
    [journal.homepage, { scope: "topic" }],
    [journal.homepage, { scope: "current-issue" }],
    [journal.homepage, { status: "pending" }],
    [journal.homepage, { status: "deprecated" }],
    [journal.homepage, { officialUrl: base + id + "&query=term" }],
    [journal.homepage, { officialUrl: base + id + "&" + id }],
    [journal.homepage.replace("11412", "12345"), {}],
    [journal.homepage.replace("link.springer.com", "other.test"), {}],
  ]) {
    writeFileSync(
      file,
      stringify({ ...journal, homepage, sources: [{ ...original, ...patch }] }),
    );
    assert.deepEqual(
      readJournalInventory(root).journals[0].sources[0].aliases,
      original.aliases,
    );
  }
  // Repeating an alias on its own source is safe. A pending source must
  // still reserve its identity before any new alias can be published.
  writeFileSync(
    file,
    stringify({ ...journal, sources: [{ ...original, aliases: [prior] }] }),
  );
  assert.equal(
    readCatalog(root).journals[0].sources[0].aliases.filter((a) => a === prior)
      .length,
    1,
  );
  writeFileSync(
    file,
    stringify({
      ...journal,
      sources: [
        original,
        {
          sourceId: "pending",
          scope: "topic",
          officialUrl: prior,
          status: "pending",
        },
      ],
    }),
  );
  assert.throws(() => readCatalog(root), /conflicts/);
});

test("equivalence accepts only approved optional parameters on the matching operation", (t) => {
  const root = copyRules(t);
  const file = join(root, ruleFile);
  const rule = parse(readFileSync(file, "utf8"));
  for (const optionalQuery of [
    {},
    { token: "" },
    { query: "keyword" },
    { "search-within": "Topic" },
    { "facet-journal-id": "11412" },
    { query: "", sortBy: "newestFirst" },
  ]) {
    writeFileSync(
      file,
      stringify({ ...rule, equivalence: { scope: "all", optionalQuery } }),
    );
    assert.throws(() => readDiscoveryRules(root));
  }
  const frontiersFile = join(root, "discovery/frontiers-journal.yaml");
  writeFileSync(file, stringify(rule));
  writeFileSync(
    frontiersFile,
    stringify({
      ...parse(readFileSync(frontiersFile, "utf8")),
      equivalence: rule.equivalence,
    }),
  );
  assert.throws(() => readDiscoveryRules(root));
});

test("a reviewed path or format revision takes effect only with a passing example", (t) => {
  const root = copyRules(t);
  const path = join(root, "discovery/frontiers-journal.yaml");
  const rule = parse(readFileSync(path, "utf8"));
  assert.equal(rule.homepagePath, "/journals/{slug}");
  assert.equal(rule.feedPath, "/journals/{slug}/rss");
  rule.feedPath = "/journals/{slug}/latest/rss";
  rule.version++;
  writeFileSync(path, stringify(rule));
  assert.throws(() => readDiscoveryRules(root), /example/);
  rule.example.expected = [rule.example.homepage + "/latest/rss"];
  writeFileSync(path, stringify(rule));
  assert.equal(
    discoverPage(frontiers, "", readDiscoveryRules(root)).links[0].feedUrl,
    frontiers + "/latest/rss",
  );
  const ojsFile = join(root, "discovery/ojs-alternate.yaml");
  const ojsRule = parse(readFileSync(ojsFile, "utf8"));
  ojsRule.formats = ["rss2"];
  ojsRule.example.expected = ojsRule.example.expected.slice(0, 1);
  writeFileSync(ojsFile, stringify(ojsRule));
  assert.equal(
    discoverPage(ojs, link(atom, "atom"), readDiscoveryRules(root)).links
      .length,
    0,
  );
});

test("a withdrawn template or publisher stops only the selected family", (t) => {
  const root = copyRules(t);
  for (const file of [
    "discovery/springer-journal.yaml",
    "publishers/springer.yaml",
  ]) {
    const path = join(root, file);
    const original = readFileSync(path, "utf8");
    writeFileSync(path, stringify({ ...parse(original), status: "withdrawn" }));
    const active = readDiscoveryRules(root);
    assert.deepEqual(discoverPage(springer, "", active), none);
    assert.deepEqual(discoverPage(frontiers, "", active), discover(frontiers));
    writeFileSync(path, original);
  }
});

test("unreviewed hosts, unknown actions, mismatched examples and duplicate IDs fail closed", (t) => {
  const root = copyRules(t);
  const file = join(root, "discovery/frontiers-journal.yaml");
  const raw = readFileSync(file, "utf8");
  const rule = parse(raw);
  for (const patch of [
    { operation: "execute" },
    { feedPath: "https://other.example/journals/{slug}/rss" },
    { feedPath: "/journals/{slug}/../rss" },
    { feedPath: "/journals/{slug}/rss?token=bad" },
    { homepagePath: "/journals/{journalId}" },
    { operation: "springer-search" },
    { script: "function test(){}" },
    { minEngineVersion: 2 },
    { status: "disabled" },
    { example: { ...rule.example, expected: ["https://example.org/rss"] } },
    {
      example: {
        ...rule.example,
        homepage: "https://www.frontiersin.org.evil.example/journals/synthetic",
      },
    },
  ]) {
    writeFileSync(file, stringify({ ...rule, ...patch }));
    assert.throws(() => readDiscoveryRules(root));
  }
  writeFileSync(file, raw + "\nid: duplicate\n");
  assert.throws(() => readDiscoveryRules(root));
  writeFileSync(file, raw);
  const publisher = join(root, "publishers/frontiers.yaml");
  const entry = parse(readFileSync(publisher, "utf8"));
  writeFileSync(
    publisher,
    stringify({ ...entry, hosts: [...entry.hosts, "private.example"] }),
  );
  assert.throws(() => readDiscoveryRules(root));
  writeFileSync(publisher, stringify(entry));
  writeFileSync(join(root, "discovery/other.yaml"), raw);
  assert.throws(() => readDiscoveryRules(root));
});
function writeStage(t, platform, hosts, rule) {
  const root = copyRules(t);
  writeFileSync(
    join(root, "publishers/" + platform + ".yaml"),
    stringify({
      kind: "publisher",
      id: platform,
      name: platform,
      status: "active",
      hosts,
    }),
  );
  writeFileSync(
    join(root, "discovery/" + rule.id + ".yaml"),
    stringify({
      kind: "discovery",
      platform,
      version: 1,
      minEngineVersion: 1,
      status: "active",
      maintainer: "Test maintainer",
      ...rule,
    }),
  );
  return root;
}

test("path and query templates render only reviewed segments and reject unsafe parameters", (t) => {
  const pathRule = {
    id: "plos-path",
    evidence: "https://journals.plos.org/example",
    operation: "path-template",
    homepagePath: "/journals/{slug}",
    feedPath: "/journals/{slug}/feed.xml",
    example: {
      homepage: "https://journals.plos.org/journals/example-journal",
      expected: ["https://journals.plos.org/journals/example-journal/feed.xml"],
    },
  };
  const pathRoot = writeStage(t, "plos", ["journals.plos.org"], pathRule);
  const pathRules = readDiscoveryRules(pathRoot);
  assert.deepEqual(
    discoverPage(
      "https://journals.plos.org/journals/example-journal/",
      "",
      pathRules,
    ),
    {
      platform: "plos",
      ruleId: "plos-path",
      version: 1,
      links: [
        {
          feedUrl:
            "https://journals.plos.org/journals/example-journal/feed.xml",
          method: "template",
        },
      ],
    },
  );
  for (const bad of [
    "https://journals.plos.org/journals/bad/path",
    "https://journals.plos.org/journals/Bad",
    "https://journals.plos.org/journals/example-journal?token=x",
    "https://other.example/journals/example-journal",
  ])
    assert.deepEqual(discoverPage(bad, "", pathRules), none);
  for (const patch of [
    { feedPath: "/journals/{slug}/../feed.xml" },
    { feedPath: "https://other.example/journals/{slug}/feed.xml" },
    { feedPath: "/journals/{unknown}/feed.xml" },
    { feedPath: "/journals/{slug}/feed.xml?token=x" },
    { feedPath: "/journals/{journalId}/feed.xml" },
    { homepagePath: "/journals/{slug}/{slug}" },
    {
      example: {
        ...pathRule.example,
        expected: ["https://journals.plos.org/other.xml"],
      },
    },
  ]) {
    const root = writeStage(t, "plos", ["journals.plos.org"], {
      ...pathRule,
      ...patch,
    });
    assert.throws(() => readDiscoveryRules(root));
  }

  const queryRule = {
    id: "nature-query",
    evidence: "https://www.nature.com/example",
    operation: "query-template",
    homepagePath: "/journals/{slug}",
    feedPath: "/feed.rss?journal={slug}&format=rss",
    example: {
      homepage: "https://www.nature.com/journals/example",
      expected: ["https://www.nature.com/feed.rss?journal=example&format=rss"],
    },
  };
  const queryRoot = writeStage(t, "nature", ["www.nature.com"], queryRule);
  const queryRules = readDiscoveryRules(queryRoot);
  assert.deepEqual(
    discoverPage("https://www.nature.com/journals/example", "", queryRules)
      .links,
    [
      {
        feedUrl: "https://www.nature.com/feed.rss?journal=example&format=rss",
        method: "template",
      },
    ],
  );
  assert.deepEqual(
    discoverPage("https://www.nature.com/journals/example?x=1", "", queryRules),
    none,
  );
  for (const patch of [
    { feedPath: "/feed.rss?token={slug}" },
    { feedPath: "/feed.rss?journal={slug}&journal=rss" },
    { feedPath: "/feed.rss?journal={other}" },
    { feedPath: "/feed.rss?" },
    { feedPath: "/feed.rss?journal=bad%20value" },
    { homepagePath: "/journals/fixed" },
  ]) {
    const root = writeStage(t, "nature", ["www.nature.com"], {
      ...queryRule,
      ...patch,
      ...(patch.homepagePath
        ? {
            example: {
              homepage: "https://www.nature.com/journals/fixed",
              expected: queryRule.example.expected,
            },
          }
        : {}),
    });
    assert.throws(() => readDiscoveryRules(root));
  }
});

test("ISSN templates normalize valid identifiers and refuse invalid checksums or extra placeholders", (t) => {
  const rule = {
    id: "plos-issn",
    evidence: "https://journals.plos.org/journal/example",
    operation: "issn-template",
    homepagePath: "/journal/{issn}",
    feedPath: "/journal/{issn}/rss.xml",
    example: {
      homepage: "https://journals.plos.org/journal/0000-0019",
      expected: ["https://journals.plos.org/journal/0000-0019/rss.xml"],
    },
  };
  const root = writeStage(t, "plos", ["journals.plos.org"], rule);
  const rules = readDiscoveryRules(root);
  assert.deepEqual(
    discoverPage("https://journals.plos.org/journal/00000019", "", rules).links,
    [
      {
        feedUrl: "https://journals.plos.org/journal/0000-0019/rss.xml",
        method: "template",
      },
    ],
  );
  assert.deepEqual(
    discoverPage("https://journals.plos.org/journal/1234-5678", "", rules),
    none,
  );
  assert.deepEqual(
    discoverPage(
      "https://journals.plos.org/journal/0000-0019/extra",
      "",
      rules,
    ),
    none,
  );
  for (const patch of [
    { homepagePath: "/journal/{slug}" },
    { feedPath: "/journal/{issn}/feed?token=x" },
    { feedPath: "/journal/{issn}/{journalId}" },
    { operation: "path-template" },
  ]) {
    const badRoot = writeStage(t, "plos", ["journals.plos.org"], {
      ...rule,
      ...patch,
    });
    assert.throws(() => readDiscoveryRules(badRoot));
  }
});

test("HTML alternate declarations stay same-origin, exclude announcements and unsafe paths", (t) => {
  const rule = {
    id: "plos-alternate",
    evidence: "https://journals.plos.org/plosone",
    operation: "html-alternate",
    formats: ["rss2", "atom"],
    example: {
      homepage: "https://journals.plos.org/plosone",
      html:
        '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">' +
        '<link rel="alternate" type="application/atom+xml" href="https://journals.plos.org/plosone/feed.atom">',
      expected: [
        "https://journals.plos.org/plosone/feed.rss",
        "https://journals.plos.org/plosone/feed.atom",
      ],
    },
  };
  const root = writeStage(t, "plos", ["journals.plos.org"], rule);
  const rules = readDiscoveryRules(root);
  const page = "https://journals.plos.org/plosone";
  assert.deepEqual(discoverPage(page, rule.example.html, rules).links, [
    {
      feedUrl: "https://journals.plos.org/plosone/feed.rss",
      method: "alternate",
    },
    {
      feedUrl: "https://journals.plos.org/plosone/feed.atom",
      method: "alternate",
    },
  ]);
  const relative =
    '<link rel="Alternate" type="application/rss+xml; charset=utf-8" href="feed.rss">';
  assert.deepEqual(discoverPage(page, relative, rules).links, [
    {
      feedUrl: "https://journals.plos.org/plosone/feed.rss",
      method: "alternate",
    },
  ]);
  for (const invalid of [
    '<link rel="alternate" type="application/rss+xml" href="https://evil.example/feed.rss">',
    '<link rel="alternate" type="application/rss+xml" href="/plosone/announcements.rss">',
    '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss?token=x">',
    '<link rel="alternate" type="application/rss+xml" href="//journals.plos.org/plosone/feed.rss">',
    '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss#top">',
    '<base href="https://elsewhere.example/">' +
      '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">',
    "<script>" +
      '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">' +
      "</script>",
    "<!--" +
      '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">' +
      "-->",
    "<template>" +
      '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">' +
      "</template>",
    "<body>" +
      '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">',
  ])
    assert.deepEqual(discoverPage(page, invalid, rules).links, []);
  const rssOnlyRoot = writeStage(t, "plos", ["journals.plos.org"], {
    ...rule,
    formats: ["rss2"],
    example: {
      homepage: rule.example.homepage,
      html: '<link rel="alternate" type="application/rss+xml" href="/plosone/feed.rss">',
      expected: ["https://journals.plos.org/plosone/feed.rss"],
    },
  });
  const rssOnly = readDiscoveryRules(rssOnlyRoot);
  assert.equal(
    discoverPage(
      page,
      '<link rel="alternate" type="application/atom+xml" href="/plosone/feed.atom">',
      rssOnly,
    ).links.length,
    0,
  );
  for (const patched of [
    {
      ...rule,
      example: {
        ...rule.example,
        expected: ["https://journals.plos.org/wrong.rss"],
      },
    },
    {
      ...rule,
      example: {
        ...rule.example,
        html: rule.example.html.replace("rss+xml", "html"),
      },
    },
    { ...rule, formats: undefined },
  ]) {
    const badRoot = writeStage(t, "plos", ["journals.plos.org"], patched);
    assert.throws(() => readDiscoveryRules(badRoot));
  }
});

test("RSS directory pages collect same-origin feeds and ignore announcements, scripts and cross-site entries", (t) => {
  const rule = {
    id: "nature-directory",
    evidence: "https://www.nature.com/nnano",
    operation: "rss-directory",
    formats: ["rss2", "atom"],
    example: {
      homepage: "https://www.nature.com/nnano",
      html:
        '<a href="/nnano/feed.rss">RSS</a>' +
        '<a href="https://www.nature.com/nnano/feed.atom">Atom</a>',
      expected: [
        "https://www.nature.com/nnano/feed.rss",
        "https://www.nature.com/nnano/feed.atom",
      ],
    },
  };
  const root = writeStage(t, "nature", ["www.nature.com"], rule);
  const rules = readDiscoveryRules(root);
  const page = "https://www.nature.com/nnano";
  assert.deepEqual(discoverPage(page, rule.example.html, rules).links, [
    { feedUrl: "https://www.nature.com/nnano/feed.rss", method: "alternate" },
    { feedUrl: "https://www.nature.com/nnano/feed.atom", method: "alternate" },
  ]);
  const mixed =
    "<html><head><title>Feeds</title></head><body>" +
    '<a href="/nnano/feed.rss">RSS</a>' +
    '<a href="/nnano/announcements.rss">Announcements</a>' +
    '<a href="https://evil.example/nnano/feed.atom">Mirror</a>' +
    '<a href="/nnano/feed/atom">Atom</a>' +
    "<script>document.write('<a href=\"/nnano/hidden.rss\">x</a>')</script>" +
    '<template><a href="/nnano/template.rss">x</a></template>' +
    "</body></html>";
  assert.deepEqual(discoverPage(page, mixed, rules).links, [
    { feedUrl: "https://www.nature.com/nnano/feed.rss", method: "alternate" },
    {
      feedUrl: "https://www.nature.com/nnano/feed/atom",
      method: "alternate",
    },
  ]);
  for (const invalid of [
    '<a href="/nnano/feed.rss?token=x">RSS</a>',
    '<a href="/nnano/token/feed.rss">RSS</a>',
    '<a href="/nnano/../other/feed.rss">RSS</a>',
    '<base href="https://elsewhere.example/"><a href="/nnano/feed.rss">RSS</a>',
    '<a href="http://www.nature.com/nnano/feed.rss">RSS</a>',
  ])
    assert.deepEqual(discoverPage(page, invalid, rules).links, []);
});
