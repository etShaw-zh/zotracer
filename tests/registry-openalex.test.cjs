const { test } = require("node:test");
const assert = require("node:assert/strict");
const pages = require("../registry/fixtures/candidates/openalex-pages.json");
const {
  readCatalog,
  readJournalInventory,
} = require("../scripts/registry/catalog.mjs");
const {
  compareSources,
} = require("../scripts/registry/openalex-candidates.mjs");
const { suggestJournal } = require("../scripts/registry/candidates.mjs");
const [existing, rename, pending, education] = pages[0].results;
const pilot = readJournalInventory();
const compare = (...results) => compareSources([{ results }], pilot).candidates;

test("an isolated saved page retains its original position without guessing a cursor", () => {
  const report = compareSources(
    [{ meta: { page: 17 }, results: [existing] }],
    pilot,
  );
  assert.equal(report.pages[0].page, 1);
  assert.equal(report.pages[0].sourcePage, 17);
  assert.equal(report.pages[0].cursor, null);
});

test("separate print and electronic records pointing to the same journal require review", () => {
  const rows = compare(
    {
      ...existing,
      display_name: "Journal of Open, Flexible and Distance Learning",
      issn_l: "1179-7665",
      issn: [],
    },
    { ...rename, issn_l: "1179-7673", issn: [] },
  );
  for (const row of rows) {
    assert.equal(row.current[0].journalId, "jofdl");
    assert.equal(row.decision, "conflict");
    assert.ok(row.conflicts.includes("batch-journal"));
  }
});

test("OpenAlex review includes pending sources without exposing them in published data", () => {
  const report = compareSources(pages, pilot);
  const published = readCatalog().journals.flatMap((j) => j.sources);
  const awaitingReview = pilot.journals
    .flatMap((j) => j.sources)
    .filter((s) => s.status === "pending");
  assert.deepEqual(report.inventory, {
    journals: pilot.journals.length,
    verifiedSources: published.filter((s) =>
      ["active", "degraded"].includes(s.status),
    ).length,
    pendingSources: awaitingReview.length,
  });
  assert.ok(published.every((s) => s.status !== "pending"));
  assert.deepEqual(report.summary, {
    new: 1,
    matched: 2,
    changed: 1,
    conflict: 2,
    incomplete: 2,
    excluded: 1,
    duplicates: 1,
  });
  const [first, changed, review, added, a, b, noSite, noTitle] =
    report.candidates;
  assert.equal(first.match, "issn");
  assert.equal(first.current[0].journalId, "frontiers-in-computer-science");
  assert.equal(first.current[0].classification.primary, "computer-science");
  assert.equal(first.current[0].sources[0].status, "degraded");
  assert.equal(changed.decision, "changed");
  assert.deepEqual(changed.changes, ["title", "homepage"]);
  assert.equal(changed.current[0].publisher, "frontiers");
  assert.equal(changed.hostOrganization.name, "Example Press");
  assert.equal(review.decision, "matched");
  assert.equal(
    review.current[0].sources[0].sourceId,
    "frontiers-in-big-data-all",
  );
  assert.equal(review.current[0].sources[0].status, "degraded");
  assert.ok(review.current[0].sources[0].statusReason);
  assert.equal(added.decision, "new");
  assert.deepEqual(added.disciplines, ["education"]);
  assert.deepEqual(added.issns, ["0000-0019", "0000-0027"]);
  assert.equal(added.issnL, "0000-0019");
  assert.deepEqual(added.pages, [1, 2]);
  assert.deepEqual(
    report.pages.map((p) => p.cursor),
    ["*", "page-two"],
  );
  assert.equal(report.pages[0].collectedAt, null);
  assert.equal(a.decision, "conflict");
  assert.equal(b.decision, "conflict");
  assert.notEqual(a.id, b.id);
  assert.deepEqual(noSite.missing, ["homepage"]);
  assert.deepEqual(noTitle.missing, ["title", "issn"]);
  assert.throws(() => suggestJournal(added), /Missing feedUrl/);
});

test("replaying a batch is deterministic, an upstream omission cannot retire any record", () => {
  const snapshot = global.structuredClone(pilot);
  const report = compareSources(pages, pilot);
  assert.deepEqual(compareSources(pages, pilot), report);
  assert.equal(
    compareSources([...pages, ...pages], pilot).candidates.length,
    8,
  );
  assert.deepEqual(compare(), []);
  assert.throws(() => compareSources([{ results: null }], pilot), /results/);
  assert.deepEqual(pilot, snapshot);
});

test("malformed secondary identifiers need review, without treating a partial set as a confirmed change", () => {
  const [row] = compare({ ...existing, issn: [existing.issn_l, "1234-5678"] });
  assert.equal(row.decision, "incomplete");
  assert.deepEqual(row.issns, [existing.issn_l]);
  assert.deepEqual(row.missing, ["valid-issn"]);
  assert.equal(
    compare({ ...existing, issn_l: "0000-0000" })[0].decision,
    "incomplete",
  );
});

test("unique normalized title and historical names are hints, conflicting identifiers never merge", () => {
  const journal = pilot.journals.find((j) => j.title === existing.display_name);
  const inventory = {
    ...pilot,
    journals: [{ ...journal, aliases: ["Old Journal"] }],
  };
  const one = (fields) =>
    compareSources([{ results: [{ ...existing, ...fields }] }], inventory)
      .candidates[0];
  const alias = one({
    display_name: "Ｏld   Journal",
    issn_l: null,
    issn: null,
  });
  assert.equal(alias.match, "title");
  assert.equal(alias.decision, "incomplete");
  assert.deepEqual(alias.changes, ["title"]);
  assert.equal(
    one({ issn_l: education.issn_l, issn: education.issn }).decision,
    "conflict",
  );
  const [mixed] = compare({ ...existing, issn: [pending.issn_l] });
  assert.equal(mixed.decision, "conflict");
  assert.equal(mixed.current.length, 2);
  assert.equal(
    compare({ ...existing, display_name: pending.display_name })[0].decision,
    "conflict",
  );
  const [paper] = compare({
    ...existing,
    issn_l: null,
    issn: ["26249898", education.issn_l],
  });
  assert.equal(paper.match, "issn");
  assert.deepEqual(paper.changes, ["issns"]);
  const [electronic] = compare({ ...pending, issn_l: "2624909x", issn: [] });
  assert.equal(electronic.decision, "matched");
});

test("different metadata for one Source ID and reused ISSNs stay visible as conflicts", () => {
  const variants = compare(existing, { ...rename, id: existing.id });
  assert.deepEqual(
    variants.map((v) => v.decision),
    ["conflict", "conflict"],
  );
  const reused = compare(education, { ...rename, issn: education.issn });
  assert.deepEqual(
    reused.map((v) => v.decision),
    ["conflict", "conflict"],
  );
  assert.equal(
    compare(education, { ...education, issn: [...education.issn].reverse() })
      .length,
    1,
  );
});

test("invalid or missing data remains a lead, without echoing private addresses or inventing taxonomy", () => {
  const [bad] = compare({
    ...education,
    id: null,
    homepage_url: "https://example.org/?token=secret",
    issn: ["0000-0000"],
    issn_l: "1111-1111",
    topics: [null],
  });
  assert.equal(bad.decision, "incomplete");
  assert.deepEqual(bad.missing, ["id", "issn", "homepage"]);
  assert.doesNotMatch(JSON.stringify(bad), /secret/);
  const topic = {
    id: "https://openalex.org/T123",
    display_name: "Learning Analytics",
    subfield: { id: "3304" },
  };
  const [row] = compare({ ...education, topics: [], topic_share: [topic] });
  assert.deepEqual(row.disciplines, ["education"]);
  assert.deepEqual(row.suggestedTopics, ["learning-analytics"]);
  assert.equal(row.topics[0].id, topic.id);
  assert.deepEqual(
    compare({ ...education, topics: [{ display_name: "learning" }] })[0]
      .suggestedTopics,
    [],
  );
});
