const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { SaxesParser } = require("saxes");
const fixture = (name) =>
  readFileSync("services/feeds/fixtures/" + name + ".xml", "utf8");
let sources, springer, frontiers, normalizeFeed;
before(async () => {
  ({ sources, springerReplay: springer } = await import(
    "../services/feeds/sources.mjs"
  ));
  frontiers = sources.find(
    (s) => s.sourceId === "frontiers-in-computer-science-all",
  );
  ({ normalizeFeed } = await import("../services/feeds/normalize.mjs"));
});

test("feed routes use reviewed catalog addresses and electronic ISSNs", async () => {
  const { readCatalog } = await import("../scripts/registry/catalog.mjs");
  const { journals } = readCatalog();
  for (const source of [...sources, springer]) {
    const journal = journals.find((j) =>
      j.sources.some((s) => s.sourceId === source.sourceId),
    );
    const entry = journal.sources.find((s) => s.sourceId === source.sourceId);
    assert.ok(["active", "degraded"].includes(entry.status));
    assert.equal(entry.officialUrl, source.url);
    assert.equal(journal.title, source.journal);
    assert.equal(journal.eissn, source.issn);
    assert.equal(journal.homepage, source.homepage);
  }
});

test("the pilot only serves reviewed direct routes and checks each Frontiers journal code", () => {
  assert.ok(!sources.some((s) => s.adapter === "springer"));
  const input = fixture("frontiers");
  for (const source of sources) {
    const xml = input
      .replaceAll(frontiers.journal, source.journal)
      .replaceAll(frontiers.homepage, source.homepage)
      .replaceAll("fcomp.", source.code + ".");
    const { items } = normalizeFeed(source, xml);
    assert.equal(items[0].journal, source.journal);
    assert.throws(() =>
      normalizeFeed(source, xml.replaceAll(source.code + ".", "other.")),
    );
  }
});

test("HTML entities cannot reintroduce invalid XML characters", () => {
  const xml = fixture("frontiers").replace(
    "Participants tried",
    "Participants &#x01; tried",
  );
  assert.throws(() => normalizeFeed(frontiers, xml));
});

test("Dublin Core creators and RSS content are fallbacks by namespace, not prefix", () => {
  const original = fixture("frontiers");
  const mixed = original.replace(
    "<item>",
    `<item xmlns:a="http://purl.org/dc/elements/1.1/">
      <a:creator>Alex Chen</a:creator><a:creator>Sam Ortiz</a:creator>
      <content:encoded><![CDATA[<p>Alternate summary</p>]]></content:encoded>`,
  );
  const withoutPrimary = mixed
    .replace(/<author>.*<\/author>/, "")
    .replace(/<description><!\[CDATA\[Participants.*<\/description>/, "");
  const [a] = normalizeFeed(frontiers, withoutPrimary).items;
  assert.deepEqual(a.authors, ["Alex Chen", "Sam Ortiz"]);
  assert.equal(a.abstract, "Alternate summary");
  assert.equal(
    normalizeFeed(frontiers, mixed).xml,
    normalizeFeed(frontiers, original).xml,
  );
  const fake = withoutPrimary.replace(
    "http://purl.org/dc/elements/1.1/",
    "urn:other",
  );
  assert.deepEqual(normalizeFeed(frontiers, fake).items[0].authors, []);
});
test("Springer nested markup yields a clean abstract, with no invented bibliographic fields", () => {
  const feed = normalizeFeed(springer, fixture("springer"));
  const [a, b] = feed.items;
  assert.equal(
    a.abstract,
    "Students compared two approaches to collaborative learning. They reported their results in class.",
  );
  assert.deepEqual(a.authors, []);
  assert.equal(a.doi, "");
  assert.equal(b.abstract, "");
  assert.equal(b.doi, "10.1007/s10639-026-example-b");
  assert.equal(b.date, "2026-12-10");
  assert.match(
    feed.xml,
    /<prism:publicationName>Education and Information Technologies</,
  );
  assert.match(feed.xml, /<prism:issn>1573-7608</);
  assert.match(feed.xml, /<dc:identifier>doi:10.1007\/s10639-026-example-b</);
  assert.doesNotMatch(
    feed.xml,
    /null|<author>|<prism:(?:volume|number|pageRange)>/,
  );
});
test("Frontiers uses the item publication date and distinct authors even when the channel date differs", () => {
  const feed = normalizeFeed(frontiers, fixture("frontiers"));
  assert.equal(feed.items[0].date, "2026-12-20");
  assert.equal(feed.items[0].doi, "10.3389/fcomp.2026.example");
  assert.deepEqual(feed.items[0].authors, ["Alex Chen", "Sam Ortiz"]);
  assert.match(feed.xml, /<pubDate>Sun, 20 Dec 2026 00:00:00 GMT<\/pubDate>/);
  assert.equal(feed.xml.match(/<dc:creator>/g).length, 2);
  assert.match(feed.xml, /<dc:publisher>Frontiers<\/dc:publisher>/);
  assert.match(feed.xml, /<generator>ZoTracer<\/generator>/);
  assert.ok(
    feed.xml.includes(
      '<source url="' +
        frontiers.url +
        '">Frontiers in Computer Science</source>',
    ),
  );
  assert.doesNotMatch(feed.xml, /pubdate|13:28/);
});
test("standalone RSS keeps the pre-S3.10 XML, item fields and GUID namespace", async () => {
  // Frozen at 22b30d1. The pilot's XML is generated by the implementation
  // under test, so comparing to sample.adapted alone cannot catch regressions.
  const snapshots = {
    springer: {
      adapted:
        "9123827bc493ab1bdf3199ecc94956693737e44f6930014003b891a069290e06",
      revised:
        "1c84e0febe2f5bdfb9d6e1be3ecc5b59755b2532fb4cb50a3e86ed6b8e3730f1",
    },
    frontiers: {
      adapted:
        "eb7e60f85f1c74f95d451c04b954e205514584c4ea0dda10961e6f51d22dc3b5",
      revised:
        "9e8360d3d5dc275d5fd4bbd43276893f4062f75fee91a0f878d0c2e7a50da20c",
    },
  };
  const sha256 = (text) => createHash("sha256").update(text).digest("hex");
  const { pilotCases } = await import("../services/feeds/fixtures/pilot.mjs");
  const cases = pilotCases();
  for (const source of [springer, frontiers]) {
    const sample = cases.find((s) => s.id === source.adapter);
    for (const [key, raw] of [
      ["adapted", sample.official],
      ["revised", sample.revisedOfficial],
    ]) {
      const { xml, items } = normalizeFeed(source, raw);
      assert.equal(
        sha256(xml),
        snapshots[sample.id][key],
        sample.id + " " + key,
      );
      const guids = Array.from(
        raw.matchAll(/<guid\b[^>]*>([^<]+)<\/guid>/g),
        (m) => m[1],
      );
      assert.equal(guids.length, items.length);
      assert.deepEqual(
        items,
        sample.expected[key].map((paper, i) => ({
          guid: "urn:zotracer:" + source.sourceId + ":" + sha256(guids[i]),
          title: paper.title,
          url: paper.url,
          authors: paper.authors,
          date: paper.date,
          doi: paper.doi,
          journal: paper.journal,
          issn: paper.issn,
          abstract: paper.abstract,
        })),
      );
    }
  }
});
test("repeated normalization, title/abstract corrections and reordering keep namespaced GUIDs", async () => {
  const { pilotCases } = await import("../services/feeds/fixtures/pilot.mjs");
  for (const sample of pilotCases()) {
    if (!sample.adapted) continue;
    const source = sample.id === "springer" ? springer : frontiers;
    const feed = normalizeFeed(source, sample.official);
    assert.equal(sample.adapted, feed.xml);
    const original = feed.items.map((item) => item.guid);
    const revised = sample.revised;
    assert.equal(new Set(original).size, feed.items.length);
    for (const id of original) {
      assert.equal(sample.official.includes(id), false);
      assert.ok(revised.includes(id));
    }
    assert.equal(revised.match(/<item>/g).length, original.length + 1);
    for (const xml of [feed.xml, revised])
      new SaxesParser({ xmlns: true }).write(xml).close();
    const edit = sample.official
      .replace("Students", "Pupils")
      .replace("Participants", "Researchers");
    assert.deepEqual(
      normalizeFeed(source, edit).items.map((x) => x.guid),
      original,
    );
  }
  const raw = fixture("springer");
  const swap = raw.replace(
    /(<item>[\s\S]*?<\/item>)\s*(<item>[\s\S]*?<\/item>)/,
    "$2$1",
  );
  assert.deepEqual(
    normalizeFeed(springer, swap).items,
    normalizeFeed(springer, raw).items.reverse(),
  );
});
test("HTML in CDATA and literal nested XML cannot inject markup, tracking or scripts", () => {
  const raw = fixture("frontiers")
    .replace(
      /Participants tried[^\]]+/,
      '<p>Clean &amp; useful</p><script>private</script><style>tracking</style><img src="https://tracker.invalid/p"><p>Data &lt; 3</p>',
    )
    .replace(
      "Computing strategies",
      "Computing &amp; <i>learning</i> strategies",
    );
  const feed = normalizeFeed(frontiers, raw);
  assert.equal(feed.items[0].abstract, "Clean & useful Data < 3");
  assert.equal(
    feed.items[0].title,
    "Computing & learning strategies for collaborative research",
  );
  assert.doesNotMatch(feed.xml, /private|tracking|tracker|<img|<script/);
  new SaxesParser().write(feed.xml).close();
  const nested = fixture("springer").replace(
    "two",
    "two<script>private</script>",
  );
  assert.doesNotMatch(normalizeFeed(springer, nested).xml, /private/);
});
test("reject malformed or unrelated upstream payloads, ambiguous identities and unsafe article links", () => {
  const raw = fixture("springer");
  const first = raw.match(/<item>[\s\S]*?<\/item>/)[0];
  for (const input of [
    "<html>busy</html>",
    raw.slice(0, -8),
    raw.replace(/<item>[\s\S]*<\/item>/, ""),
    raw.replace("<channel>", "<channel><item><title>incomplete</title></item>"),
    raw.replace(first, first + first),
    raw.replace("sample-article-a", "10.1007/s10639-026-example-b"),
    raw.replace("s3-example-a", "10.1007/s10639-026-example-b"),
    raw.replace("2026-12-09", "2026-02-30"),
    raw.replace(
      "https://link.springer.com",
      "https://link.springer.com.other.invalid",
    ),
    raw.replace(
      "https://link.springer.com",
      "https://name:pass@link.springer.com",
    ),
    raw.replace("s3-example-a", "s3-example-a?token=private"),
    raw.replace("Latest Results", "Unavailable"),
    fixture("frontiers"),
    '<!DOCTYPE rss [<!ENTITY change "bad">]>' + raw,
    raw.replace("<i>two</i>", "<i>".repeat(100) + "two" + "</i>".repeat(100)),
    raw.replace("Students", "x".repeat(100000)),
  ])
    assert.throws(() => normalizeFeed(springer, input));
  assert.throws(() =>
    normalizeFeed({ ...frontiers, adapter: "unknown" }, fixture("frontiers")),
  );
});
