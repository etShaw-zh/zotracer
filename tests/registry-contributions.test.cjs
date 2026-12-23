const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");
const fixture = (file) =>
  JSON.parse(
    readFileSync("registry/fixtures/candidates/" + file + ".json", "utf8"),
  );
const modulePath = "../scripts/registry/candidates.mjs";

test("community forms support journal, tool and problem reports without requesting private data", () => {
  for (const [name, required] of [
    ["journal", ["title", "homepage", "feedUrl", "scope"]],
    ["journal-request", ["journal"]],
    ["tool", ["kind", "project", "purpose"]],
    ["problem", ["kind", "resource", "problem"]],
  ]) {
    const form = YAML.parse(
      readFileSync(".github/ISSUE_TEMPLATE/registry-" + name + ".yml", "utf8"),
    );
    assert.ok(form.name && form.description);
    assert.match(form.body[0].attributes.value, /密钥/);
    const fields = form.body.filter((f) => f.type !== "markdown");
    assert.deepEqual(
      fields.filter((f) => f.validations?.required).map((f) => f.id),
      required,
    );
    assert.equal(new Set(fields.map((f) => f.id)).size, fields.length);
    for (const f of fields) {
      assert(f.attributes.label);
      if (f.type === "input" || f.type === "textarea") {
        // GitHub rejects the journal form when ISSN appears in a label.
        assert.doesNotMatch(f.attributes.label, /ssn/i, `${name}.${f.id}`);
      }
    }
    if (name === "journal" || name === "journal-request") {
      const issn = fields.find((f) => f.id === "issn");
      assert.match(issn.attributes.description, /\bISSN\b/);
      assert.match(issn.attributes.description, /\beISSN\b/);
    }
    if (name === "journal-request") {
      assert.deepEqual(
        fields.map((f) => [f.type, f.id]),
        [
          ["input", "journal"],
          ["input", "issn"],
        ],
      );
      const notice = form.body[0].attributes.value;
      assert.match(notice, /公开/);
      assert.match(notice, /阅读记录/);
      assert.match(notice, /维护者.*核实/);
    }
    if (name === "journal") {
      const input = fixture("journal");
      assert.deepEqual(Object.keys(input), required);
      assert(
        fields
          .find((f) => f.id === "scope")
          .attributes.options.includes(input.scope),
      );
    }
  }
});

test("four required submission fields work offline and never imply approval", async () => {
  const { suggestJournal } = await import(modulePath);
  const journal = fixture("journal");
  const result = suggestJournal(journal);
  assert.deepEqual(result.candidates, []);
  assert.equal(result.status, "pending");
  const sources = fixture("openalex");
  const [matched] = suggestJournal(journal, sources).candidates;
  assert.deepEqual(matched.disciplines, ["education"]);
  assert.equal(matched.match, "title");
  assert.equal(matched.issns[0], "0000-0019");
  for (const key of Object.keys(journal))
    assert.throws(
      () => suggestJournal({ ...journal, [key]: " " }),
      new RegExp(key),
    );
  assert.throws(
    () =>
      suggestJournal({
        ...journal,
        feedUrl: "https://private.example/rss?token=x",
      }),
    /feedUrl/,
  );
});

test("ISSN check digits and source collisions prevent misleading subject matches", async () => {
  const { normalizeIssn, suggestJournal } = await import(modulePath);
  assert.equal(normalizeIssn(" 00000019 "), "0000-0019");
  assert.equal(normalizeIssn("2434-561x"), "2434-561X");
  for (const bad of ["1234-5678", null, "0000-0000", "XX00-0001", "0031-9"]) {
    assert.equal(normalizeIssn(bad), null);
  }
  const journal = fixture("journal");
  const { results } = fixture("openalex");
  const other = {
    ...results[0],
    id: "https://openalex.org/S2",
    issn: ["2434-561X"],
    issn_l: "2434-561X",
    topics: [],
    topic_share: [],
  };
  const both = { results: [...results, other] };
  const ambiguous = suggestJournal(journal, both);
  assert.equal(ambiguous.candidates.length, 2);
  assert.equal(ambiguous.status, "pending");
  const unique = suggestJournal(
    { ...journal, title: "Old name", issn: "2434561X" },
    both,
  );
  assert.deepEqual(
    unique.candidates.map((c) => c.id),
    [other.id],
  );
  assert.equal(unique.candidates[0].match, "issn");
  assert.deepEqual(unique.candidates[0].disciplines, []);
  assert.throws(
    () => suggestJournal({ ...journal, issn: "1234-5678" }, both),
    /issn/,
  );
});
