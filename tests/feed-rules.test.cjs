const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { buildSync } = require("esbuild");
const {
  sources,
  springerReplay: springer,
} = require("../services/feeds/sources.mjs");
const fixture = (name) =>
  readFileSync("services/feeds/fixtures/" + name + ".xml", "utf8");
const template = (name) =>
  JSON.parse(readFileSync("registry/adapters/" + name + "-rss.json", "utf8"));
const frontiers = sources[0],
  xml = fixture("frontiers");

// The local engine must run without DOM, Node, network or privileged APIs.
const bundle = buildSync({
  entryPoints: ["src/modules/feeds/normalize.ts"],
  bundle: true,
  platform: "browser",
  format: "iife",
  globalName: "Engine",
  target: "firefox115",
  write: false,
  metafile: true,
});
const { normalizeFeed } = runInNewContext(
  bundle.outputFiles[0].text + "\nEngine",
  {},
  { codeGeneration: { strings: false, wasm: false } },
);
const local = (source, input, rule = template(source.adapter)) =>
  JSON.parse(JSON.stringify(normalizeFeed(source, input, rule)));

test("the browser engine keeps official GUIDs across corrections and one new arrival", async () => {
  const { pilotCases } = await import("../services/feeds/fixtures/pilot.mjs");
  const { readRSS } = await import("../src/modules/feeds/rss.ts");
  for (const path of Object.keys(bundle.metafile.inputs))
    assert.doesNotMatch(
      path,
      /services\/feeds|node:|node_modules\/(ajv|yaml)\/|registry\/adapters/,
    );
  for (const sample of pilotCases()) {
    if (sample.id === "npj") {
      assert.equal(local(frontiers, sample.official), null);
      continue;
    }
    const source = sample.id === "springer" ? springer : frontiers;
    for (const [input, expected] of [
      [sample.official, sample.expected.adapted],
      [sample.revisedOfficial, sample.expected.revised],
    ]) {
      const response = local(source, input);
      assert.equal(response.dateMeaning, "online-first");
      assert.equal(response.sourceId, source.sourceId);
      const raw = readRSS(
        input,
        sample.id === "springer" ? "pubDate" : "pubdate",
      );
      assert.equal(response.items.length, expected.length);
      for (const [i, item] of response.items.entries()) {
        assert.equal(item.guid, raw.entries[i].guid);
        assert.doesNotMatch(item.guid, /^urn:zotracer:/);
        for (const field of [
          "title",
          "url",
          "authors",
          "abstract",
          "date",
          "doi",
          "journal",
          "issn",
        ])
          assert.deepEqual(item[field], expected[i][field], field);
      }
    }
    const first = local(source, sample.official).items;
    const next = local(source, sample.revisedOfficial).items;
    assert.deepEqual(
      next.slice(0, -1).map((i) => i.guid),
      first.map((i) => i.guid),
    );
    assert.equal(new Set(next.map((i) => i.guid)).size, first.length + 1);
  }
});

test("only the reviewed source with exact URL, binding, platform and journal code is eligible", () => {
  for (const patch of [
    { url: frontiers.url + "?token=private" },
    { url: frontiers.url + "/" },
    { homepage: frontiers.homepage + "/other" },
    { sourceId: sources[1].sourceId },
    { adapter: "springer" },
    { code: "frai" },
    { issn: "0000-0000" },
    { url: "https://127.0.0.1/rss" },
    { journal: "Other journal" },
  ]) {
    assert.equal(
      local({ ...frontiers, ...patch }, xml, template("frontiers")),
      null,
    );
  }
  for (const url of [
    springer.url + "&extra=1",
    springer.url.replace("10639", "1234"),
  ])
    assert.equal(local({ ...springer, url }, fixture("springer")), null);
  const rule = template("frontiers");
  rule.bindings = rule.bindings.filter(
    (b) => b.sourceId !== frontiers.sourceId,
  );
  assert.equal(local(frontiers, xml, rule), null);
});

test("unrecognized versions, conflicting bindings, credentials and executable operations fail closed", () => {
  for (const patch of [
    { schemaVersion: 2 },
    { version: 0 },
    { minEngineVersion: 2 },
    { status: "withdrawn" },
    { status: "experimental" },
    { example: "../../example" },
    { evidence: "https://someone:secret@example.org/" },
    { maintainer: "javascript:run()" },
    { id: "other" },
    { url: "https://internal.example" },
    { headers: { Authorization: "token" } },
    { script: "run()" },
    {
      fields: {
        date: {
          from: "channel.pubDate",
          transform: "publication-day",
          meaning: "online-first",
        },
      },
    },
  ])
    assert.equal(
      local(frontiers, xml, { ...template("frontiers"), ...patch }),
      null,
    );
  for (const mutate of [
    (r) => r.bindings.push(r.bindings[0]),
    (r) => (r.bindings[0].parameters.auth = "secret"),
    (r) => (r.bindings[0].parameters.journalCode = "other"),
    (r) => (r.bindings[0].exception = { date: r.fields.date }),
    (r) => (r.fields.date.meaning = "updated"),
    (r) => (r.fields.date.from = "item.pubDate"),
    (r) => (r.fields.doi.transform = "verified-springer-doi"),
    (r) => (r.fields.journal.from = "item.title"),
    (r) => (r.fields.abstract.transform = "fetch"),
    (r) => (r.fields.unknown = { from: "item.title", transform: "run" }),
    (r) => (r.fields.authors.script = "eval"),
    (r) => (r.fields.issn = null),
  ]) {
    const r = template("frontiers");
    mutate(r);
    assert.equal(local(frontiers, xml, r), null);
  }
  for (const bad of [null, [], {}, false])
    assert.equal(local(frontiers, xml, bad), null);
});

test("field selection never disables identity checks or fills omitted metadata", () => {
  const rule = template("frontiers");
  rule.fields = { date: rule.fields.date };
  const [item] = local(frontiers, xml, rule).items;
  assert.equal(item.date, "2026-12-20");
  assert.deepEqual(item.authors, []);
  for (const key of ["doi", "issn", "journal", "abstract"])
    assert.equal(item[key], "");
  assert.equal(local(frontiers, xml.replace("fcomp.", "other."), rule), null);
  const spring = fixture("springer");
  assert.equal(
    local(springer, spring.replace("Latest Results", "Different channel")),
    null,
  );
  assert.equal(
    local(springer, spring.replace("10.1007/s10639", "10.1007/s777")),
    null,
  );
});

test("empty DOI suffixes are not evidence and opaque Springer URNs retain their identity", () => {
  const raw = fixture("springer");
  const opaque = raw.replace("sample-article-a", "urn:example:article-42");
  const [first] = local(springer, opaque).items;
  assert.equal(first.guid, "urn:example:article-42");
  assert.equal(first.doi, "");
  assert.equal(
    local(springer, raw.replace("sample-article-a", "javascript:redirect")),
    null,
  );
  assert.equal(
    local(springer, raw.replaceAll("s10639-026-example-b", "s10639-")),
    null,
  );
  assert.equal(
    local(frontiers, xml.replaceAll("fcomp.2026.example", "fcomp...")),
    null,
  );
});

test("one documented exception changes date spelling and meaning for its binding alone", () => {
  const rule = template("frontiers");
  const issue = readFileSync(
    "registry/fixtures/adapters/frontiers-issue.xml",
    "utf8",
  );
  assert.equal(local(sources[1], issue, rule), null);
  const binding = rule.bindings.find((b) => b.sourceId === sources[1].sourceId);
  binding.exception = {
    example: "frontiers-issue",
    date: {
      from: "item.pubDate",
      transform: "publication-day",
      meaning: "issue",
    },
  };
  const before = global.structuredClone(rule);
  const result = local(sources[1], issue, rule);
  assert.equal(result.dateMeaning, "issue");
  assert.equal(result.items[0].date, "2026-12-01");
  assert.equal(local(frontiers, xml, rule).dateMeaning, "online-first");
  assert.deepEqual(rule, before);
  binding.exception.example = "https://other.example/example";
  assert.equal(local(sources[1], issue, rule), null);
});

test("a broken item or unsafe payload returns no local patch, not a partial feed", () => {
  for (const bad of [
    xml.replace("<pubdate>2026-12-20T00:00:00Z</pubdate>", ""),
    xml.replace("2026-12-20", "2026-02-31"),
    xml.replace("T00:00:00Z", "T24:00:00Z"),
    xml.replace("<item>", "<item><title>Bad</title></item><item>"),
    xml.replace(
      "<rss ",
      '<!DOCTYPE rss [<!ENTITY x SYSTEM "https://example.org/">]><rss ',
    ),
    xml.replace("Participants", "x".repeat(66000)),
    xml + " ".repeat(4 * 1024 * 1024),
    "<html>Not RSS</html>",
  ])
    assert.equal(local(frontiers, bad), null);
});
