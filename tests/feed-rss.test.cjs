const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { buildSync } = require("esbuild");

const { outputFiles } = buildSync({
  entryPoints: ["src/modules/feeds/rss.ts"],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "firefox115",
  globalName: "FeedReader",
});
// No Node builtins, browser DOM, network APIs or Zotero globals.
const readRSS = runInNewContext(outputFiles[0].text + "\nFeedReader.readRSS");
const fixture = (id) =>
  readFileSync("services/feeds/fixtures/" + id + ".xml", "utf8");

test("the browser bundle parses both official RSS layouts without confusing channel and item dates", () => {
  const frontiers = readRSS(fixture("frontiers"), "pubdate");
  const [entry] = frontiers.entries;
  assert.equal(
    frontiers.channel.link,
    "https://www.frontiersin.org/journals/computer-science",
  );
  assert.equal(entry.pubdate, "2026-12-20T00:00:00Z");
  assert.equal(entry.pubDate, undefined);
  assert.deepEqual([...entry.authors], ["Alex Chen", "Sam Ortiz"]);
  assert.equal(entry.guid, entry.link);
  const springer = readRSS(fixture("springer"), "pubDate");
  assert.equal(springer.channel.title, "Latest Results");
  assert.equal(springer.entries.length, 2);
  assert.equal(
    springer.entries[0].description,
    "Students compared two approaches to collaborative learning. They reported their results in class.",
  );
  assert.equal(springer.entries[0].guid, "sample-article-a");
  assert.equal(springer.entries[0].pubDate, "2026-12-09");
  assert.equal(springer.entries[1].description, undefined);
});

test("only declared namespaces provide author and content fallbacks, in original order", () => {
  const raw = fixture("frontiers")
    .replace(
      "<item>",
      '<item xmlns:d="http://purl.org/dc/elements/1.1/" xmlns:x="urn:other"><x:creator>X</x:creator><x:guid>foreign</x:guid><d:creator>A</d:creator><d:creator>B</d:creator><content:encoded><![CDATA[<p>Clean &amp; clear</p><script>ignore</script><p>Summary</p>]]></content:encoded>',
    )
    .replace(/<author>.*<\/author>/, "")
    .replace(/<description><!\[CDATA.*<\/description>/, "");
  const [item] = readRSS(raw, "pubdate").entries;
  assert.deepEqual([...item.authors], ["A", "B"]);
  assert.equal(item.guid, item.link);
  assert.equal(item.description, "Clean & clear Summary");
  const primary = raw.replace(
    "<d:creator>A",
    "<author>C</author><description>Primary</description><d:creator>A",
  );
  const [first] = readRSS(primary, "pubdate").entries;
  assert.deepEqual([...first.authors], ["C"]);
  assert.equal(first.description, "Primary");
});

test("ambiguous fields, DTDs, nested identifiers and incomplete documents fail as a whole", () => {
  const xml = fixture("springer");
  for (const bad of [
    '<!DOCTYPE rss SYSTEM "https://external.example/file">' + xml,
    '<!DOCTYPE rss [<!ENTITY attack SYSTEM "file:///external">]>' +
      xml.replace("Students", "&attack;"),
    xml.replace("Students", "&undeclared;"),
    xml.replace("</rss>", "<channel/></rss>"),
    xml.replace("<guid>", "<guid>extra</guid><guid>"),
    xml.replace("<pubDate>", "<pubDate>extra</pubDate><pubDate>"),
    xml.replace("<guid>", "<guid><b/>"),
    xml.replace(
      /<guid>[^<]+<\/guid>/,
      '<x:guid xmlns:x="urn:other">id</x:guid>',
    ),
    xml.replace(/<item>[\s\S]*?<\/item>/, "<item/>"),
    xml.slice(0, -10),
    xml.replace("Students", "a".repeat(65537)),
    xml.replace("Students", "<span>".repeat(33) + "</span>".repeat(33)),
    xml.replace("<item>", "<empty/>".repeat(50000) + "<item>"),
    xml.replace(
      "</channel>",
      xml.match(/<item>[\s\S]*?<\/item>/)[0].repeat(199) + "</channel>",
    ),
  ])
    assert.throws(() => readRSS(bad, "pubDate"));
  assert.throws(() => readRSS(xml, "guid"));
});

test("the RSS limit counts UTF-8 bytes even for ignored comments and supplementary characters", () => {
  const xml = fixture("springer");
  const room = 4 * 1024 * 1024 - Buffer.byteLength(xml + "<!---->");
  const padding = "😀".repeat(Math.floor(room / 4)) + "a".repeat(room % 4);
  const exact = xml + "<!--" + padding + "-->";
  assert.equal(Buffer.byteLength(exact), 4 * 1024 * 1024);
  assert.equal(readRSS(exact, "pubDate").entries.length, 2);
  assert.throws(() => readRSS(exact + " ", "pubDate"), /Oversized RSS/);
  assert.throws(
    () => readRSS(xml + "<!--" + "文".repeat(1400000) + "-->", "pubDate"),
    /Oversized RSS/,
  );
});
