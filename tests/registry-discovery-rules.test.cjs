const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { parse, stringify } = require("yaml");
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
    version: 1,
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
