const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { readCatalog } = require("../scripts/registry/catalog.mjs");
const { validator } = require("../scripts/registry/schema.mjs");
const { sources, springerReplay } = require("../services/feeds/sources.mjs");
const { normalizeFeed } = require("../src/modules/feeds/normalize.ts");

const directory = "registry/adapters/";
const template = (file) => JSON.parse(readFileSync(directory + file, "utf8"));

// Exercise every binding, including journals with no service route. The
// platform fixture models the same metadata layout on a different journal.
function replayBinding(source, rule, exception) {
  const file = exception
    ? "registry/fixtures/adapters/" + exception.example + ".xml"
    : "services/feeds/fixtures/" + rule.example + ".xml";
  let xml = readFileSync(file, "utf8");
  if (!exception && rule.platform === "frontiers") {
    const original = sources[0];
    xml = xml
      .replaceAll(original.journal, source.journal)
      .replaceAll(original.homepage, source.homepage)
      .replaceAll(original.code + ".", source.code + ".");
  }
  const result = normalizeFeed(source, xml, rule);
  assert.ok(result, source.sourceId + " rejected its own example");
  assert.equal(
    result.dateMeaning,
    (exception?.date ?? rule.fields.date).meaning,
  );
  assert.equal(result.items[0].journal, source.journal);
  assert.equal(result.items[0].issn, source.issn);
  if (rule.platform === "frontiers") {
    assert.ok(result.items[0].doi.startsWith("10.3389/" + source.code + "."));
    assert.equal(result.items[0].url, result.items[0].guid);
  }
  return result;
}

test("a newly reviewed binding stays unpublished until its source enters the release list", async () => {
  const {
    cpSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
  } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const { readAdapters, releaseAdapters } = await import(
    "../scripts/registry/adapters.mjs"
  );
  const work = mkdtempSync(join(tmpdir(), "zotracer-release-binding-"));
  const root = join(work, "registry");
  cpSync("registry", root, { recursive: true });
  try {
    const file = join(root, "adapters", "springer-rss.json");
    const rule = JSON.parse(readFileSync(file, "utf8"));
    rule.version++;
    rule.bindings.push({
      sourceId: "npj-science-of-learning-all",
      parameters: { journalId: "99999" },
    });
    writeFileSync(file, JSON.stringify(rule));
    const all = readAdapters(root);
    const springer = all.rules.find((item) => item.id === "springer-rss");
    assert.equal(
      springer.bindings.some(
        (binding) => binding.sourceId === "npj-science-of-learning-all",
      ),
      true,
    );
    const held = releaseAdapters(root, all);
    const heldIds = held.rules.flatMap((item) =>
      item.bindings.map((binding) => binding.sourceId),
    );
    assert.equal(heldIds.includes("npj-science-of-learning-all"), false);
    assert.equal(heldIds.includes("springer-10639-all"), false);
    assert.equal(heldIds.length, 5);
    const release = join(root, "rss-release.json");
    const list = JSON.parse(readFileSync(release, "utf8"));
    list.push("npj-science-of-learning-all");
    writeFileSync(release, JSON.stringify(list));
    const released = releaseAdapters(root, all);
    const springerReleased = released.rules.find(
      (item) => item.id === "springer-rss",
    );
    assert.deepEqual(
      springerReleased.bindings.map((binding) => binding.sourceId),
      ["npj-science-of-learning-all"],
    );
    const releasedIds = released.rules.flatMap((item) =>
      item.bindings.map((binding) => binding.sourceId),
    );
    assert.equal(releasedIds.length, 6);
    assert.equal(
      releasedIds.filter((id) => id === "npj-science-of-learning-all").length,
      1,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("adapter bindings are unique, reviewed and match the official source and journal", () => {
  const check = validator("adapter");
  const catalog = new Map();
  for (const journal of readCatalog().journals) {
    for (const source of journal.sources)
      catalog.set(source.sourceId, { journal, source });
  }
  // The new psychology binding must not add a network route to the Node pilot.
  const expected = new Map(
    [...sources, springerReplay].map((s) => [s.sourceId, s]),
  );
  expected.set("frontiers-in-psychology-all", {
    adapter: "frontiers",
    code: "fpsyg",
    journal: "Frontiers in Psychology",
    issn: "1664-1078",
    homepage: "https://www.frontiersin.org/journals/psychology",
    url: "https://www.frontiersin.org/journals/psychology/rss",
  });
  const bound = new Set();
  for (const file of readdirSync(directory)) {
    const rule = template(file);
    assert.ok(check(rule), JSON.stringify(check.errors));
    assert.ok(
      readFileSync("registry/" + rule.evidence + ".md", "utf8").includes(
        rule.id,
      ),
    );
    assert.equal(file, rule.id + ".json");
    assert.equal(rule.status, "active");
    for (const { sourceId, parameters, exception } of rule.bindings) {
      assert.ok(!bound.has(sourceId), sourceId);
      bound.add(sourceId);
      const { journal, source } = catalog.get(sourceId);
      const pilot = expected.get(sourceId);
      assert.ok(["active", "degraded"].includes(source.status));
      assert.equal(source.scope, "all");
      assert.equal(source.officialUrl, pilot.url);
      assert.equal(journal.homepage, pilot.homepage);
      assert.equal(journal.title, pilot.journal);
      assert.equal(journal.eissn, pilot.issn);
      assert.equal(rule.platform, pilot.adapter);
      if (rule.platform === "frontiers")
        assert.equal(parameters.journalCode, pilot.code);
      else
        assert.equal(
          source.officialUrl,
          "https://link.springer.com/search.rss?facet-journal-id=" +
            parameters.journalId,
        );
      replayBinding({ ...pilot, sourceId }, rule, exception);
    }
  }
  assert.deepEqual(bound, new Set(expected.keys()));
});

test("exception evidence must actually parse for the one named journal", () => {
  const rule = template("frontiers-rss.json");
  const exception = {
    example: "frontiers-issue",
    date: {
      from: "item.pubDate",
      transform: "publication-day",
      meaning: "issue",
    },
  };
  rule.bindings[1].exception = exception;
  const result = replayBinding(sources[1], rule, exception);
  assert.equal(result.items[0].date, "2026-12-01");
  rule.bindings[0].exception = exception;
  assert.throws(
    () => replayBinding(sources[0], rule, exception),
    /rejected its own example/,
  );
});

test("platform defaults reference the synthetic item date and preserve the documented field set", () => {
  for (const platform of ["frontiers", "springer"]) {
    const rule = template(platform + "-rss.json");
    const xml = readFileSync(
      "services/feeds/fixtures/" + rule.example + ".xml",
      "utf8",
    );
    const field = rule.fields.date.from.split(".")[1];
    assert.equal(rule.fields.date.meaning, "online-first");
    for (const item of xml.split("<item>").slice(1))
      assert.ok(item.split("</item>")[0].includes("<" + field + ">"));
    assert.deepEqual(Object.keys(rule.fields).sort(), [
      "abstract",
      "authors",
      "date",
      "doi",
      "issn",
      "journal",
    ]);
  }
});

test("adapter schema rejects unknown operations, URLs, unscoped exceptions and invalid platform parameters", () => {
  const check = validator("adapter");
  const rule = template("frontiers-rss.json");
  const first = rule.bindings[0];
  const date = {
    from: "item.pubDate",
    transform: "publication-day",
    meaning: "issue",
  };
  const exception = { example: "frontiers-issue", date };
  const minimal = {
    ...rule,
    fields: { date: rule.fields.date },
    bindings: [{ ...first, exception }],
  };
  assert.ok(check(minimal));
  assert.ok(check({ ...minimal, status: "withdrawn", version: 2 }));
  for (const patch of [
    { schemaVersion: 2 },
    { minEngineVersion: 2 },
    { version: 0 },
    { platform: "springer" },
    { id: "springer-rss" },
    { example: "springer" },
    { maintainer: "https://example.org" },
    { evidence: "../proof" },
    { headers: { authorization: "secret" } },
    { script: "eval()" },
    { fields: {} },
    { fields: { date } },
    { fields: { ...rule.fields, url: "https://example.org" } },
    {
      fields: {
        ...rule.fields,
        doi: { from: "item.link", transform: "verified-springer-doi" },
      },
    },
    {
      fields: {
        ...rule.fields,
        authors: { from: "item.author", transform: "eval" },
      },
    },
    { bindings: [] },
    { bindings: [first, first] },
    {
      bindings: Array.from({ length: 501 }, (_, i) => ({
        ...first,
        sourceId: "source-" + i,
      })),
    },
    { bindings: [{ ...first, parameters: { journalId: "10639" } }] },
    { bindings: [{ ...first, parameters: { journalCode: "ftp://x" } }] },
    {
      bindings: [
        { ...first, parameters: { journalCode: "fcomp", token: "x" } },
      ],
    },
    { bindings: [{ ...first, exception: { date } }] },
    {
      bindings: [
        { ...first, exception: { ...exception, sourceId: "another" } },
      ],
    },
    {
      bindings: [
        {
          ...first,
          exception: { ...exception, date: { ...date, meaning: "updated" } },
        },
      ],
    },
  ])
    assert.equal(
      check({ ...rule, ...patch }),
      false,
      Object.keys(patch).join(),
    );
  const springer = template("springer-rss.json");
  for (const journalId of [
    "0",
    "012",
    "1234567890123",
    "10639&sortBy=title",
    10639,
  ])
    assert.equal(
      check({
        ...springer,
        bindings: [{ ...springer.bindings[0], parameters: { journalId } }],
      }),
      false,
    );
});
