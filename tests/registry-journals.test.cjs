const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const Ajv = require("ajv");
const { parse } = require("yaml");

const validate = new Ajv({ format: "full" }).compile(
  require("../registry/schemas/journal.schema.json"),
);

function journal(id = "example-education") {
  const path = join(__dirname, "../registry/fixtures/journals", id + ".yaml");
  const item = parse(readFileSync(path, "utf8"));
  assert.equal(item.journalId, id);
  assert.ok(validate(item), JSON.stringify(validate.errors));
  return item;
}

test("two content scopes stay distinct from alternate and historical URLs", () => {
  const [online, issue] = journal().sources;
  assert.notEqual(online.sourceId, issue.sourceId);
  assert.equal(online.scope, "online-first");
  assert.equal(issue.scope, "current-issue");
  assert.equal(online.preferred, "adapted");
  assert.equal(online.verification.official.fields.authors, "invalid");
  assert.equal(online.verification.adapted.fields.authors, "corrected");
  assert.equal(
    journal("example-conflict").sources[0].aliases[0],
    online.aliases[0],
  );
});

test("only the subject feed overrides the multidisciplinary journal", () => {
  const parent = journal("example-multidisciplinary");
  const [all, topic, retired] = parent.sources;
  assert.equal(parent.multidisciplinary, true);
  assert.equal(all.classification, undefined);
  assert.equal(topic.classification.primary, "education");
  assert.equal(topic.status, "degraded");
  assert.equal(topic.verification.official.fields.abstract, "missing");
  assert.equal(retired.status, "deprecated");
  topic.classification = { topics: ["learning-analytics"] };
  assert.equal(validate(parent), false);
});

test("journal metadata and URLs reject ambiguous or private inputs", () => {
  const item = journal();
  for (const patch of [
    { journalId: "../escape" },
    { issn: "123-456X" },
    { languages: [""] },
    { aliases: ["  "] },
    { classification: undefined },
    { command: "run" },
  ]) {
    assert.equal(validate({ ...item, ...patch }), false, JSON.stringify(patch));
  }
  const [source] = item.sources;
  for (const url of [
    "file:///feed.xml",
    "https://localhost/feed",
    "http://127.0.0.1/feed",
    "https://user:pass@publisher.example/feed",
    "https://publisher.example/feed?topic=1&token=private",
  ]) {
    assert.equal(
      validate({ ...item, sources: [{ ...source, officialUrl: url }] }),
      false,
      url,
    );
  }
});

test("every live address requires its own complete compatibility record", () => {
  const item = journal();
  const [online, issue] = item.sources;
  const { official } = online.verification;
  const rejects = (source) =>
    assert.equal(validate({ ...item, sources: [source] }), false);
  rejects({ ...issue, preferred: "adapted" });
  rejects({ ...issue, scope: "typo" });
  rejects({ ...issue, status: "degraded" });
  rejects({ ...issue, verification: online.verification });
  rejects({ ...online, verification: { official } });
  for (const patch of [
    { verifiedAt: "yesterday" },
    { stableIds: false },
    { deduplicated: false },
    { fields: { ...official.fields, authors: undefined } },
    { fields: { ...official.fields, doi: true } },
    { fields: { ...official.fields, title: "missing" } },
    { fields: { ...official.fields, url: "invalid" } },
    { dateMeaning: "ambiguous" },
  ]) {
    rejects({
      ...issue,
      verification: { official: { ...official, ...patch } },
    });
  }
});

test("validation distinguishes online dates from publication dates", () => {
  const [online, issue] = journal().sources;
  assert.equal(online.verification.official.dateMeaning, "online-first");
  assert.equal(issue.verification.official.dateMeaning, "issue");
});

test("withdrawal retains identifiers and reason without exposing addresses", () => {
  const item = journal();
  const { sourceId, scope } = item.sources[0];
  const retired = {
    sourceId,
    scope,
    status: "withdrawn",
    statusReason: "Sample withdrawn",
  };
  assert.ok(validate({ ...item, sources: [retired] }));
  assert.equal(
    validate({ ...item, sources: [{ sourceId, scope, status: "withdrawn" }] }),
    false,
  );
  assert.equal(
    validate({ ...item, sources: [{ ...item.sources[0], ...retired }] }),
    false,
  );
});
