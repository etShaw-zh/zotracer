const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model, identities;
before(async () => {
  model = await import("../src/dashboard/model.mjs");
  identities = await import("../src/dashboard/ranking-identities.mjs");
});
const paper = (id, authors = [], journal = null) => ({
  articleId: id,
  articleKey: "PAPER00" + id,
  title: "Paper " + id,
  libraryId: 1,
  authors,
  journal,
});
const event = (...targets) => ({
  actor: "ai",
  type: "mcp",
  action: "search",
  timestamp: "2026-12-24 14:00:00",
  linkedArticles: targets,
});
const a = paper(1, [
  { id: 1, name: "明 张", givenName: "明", familyName: "张" },
]);
const b = paper(2, [{ id: 2, name: "Ming Zhang", orcid: "0000-001" }]);
const c = paper(3, [{ id: 3, name: "Zhang M." }]);
const d = paper(4, [
  { id: 4, name: "M. Zhang", orcid: "0000-002" },
  { id: 5, name: "Other", role: "editor" },
]);
const authors = [a, b, c, d];
test("manual aliases support several scripts and a chosen display name, count each event once and undo", () => {
  const rows = [event(a, b, c), event(b), event(c)];
  const index = identities.rankingIndex(authors);
  const keys = ["name:张明", "orcid:0000-001", "name:zhang m."];
  assert.equal(index.authors().size, 4);
  const state = index.linkAuthors(keys[0], [keys[1], keys[0], keys[2]]);
  const changed = identities.rankingIndex(authors, state);
  const [rank] = model.rankEntities(rows, authors, "authors", changed);
  assert.equal(rank.title, "Ming Zhang");
  assert.equal(rank.identityKey, keys[1]);
  assert.equal(rank.count, 3);
  assert.equal(rank.ai, 3);
  assert.deepEqual(rank.articleIDs, ["1:1", "1:2", "1:3"]);
  assert.equal(
    model.rankEntities([event(a)], authors, "authors", changed)[0].title,
    "Ming Zhang",
  );
  assert.equal(model.rankEntities(rows, authors, "authors").length, 3);
  const reset = changed.linkAuthors(keys[1], [keys[1]]);
  assert.equal(
    model.rankEntities(
      rows,
      authors,
      "authors",
      identities.rankingIndex(authors, reset),
    ).length,
    3,
  );
});
test("ambiguous identities, edited groups and different ORCIDs cannot be silently merged", () => {
  const x = identities.rankingIndex(authors);
  assert.throws(() =>
    x.linkAuthors("orcid:0000-001", ["orcid:0000-001", "orcid:0000-002"]),
  );
  const linked = x.linkAuthors("name:张明", ["name:张明", "orcid:0000-001"]);
  assert.throws(() =>
    identities
      .rankingIndex(authors, linked)
      .linkAuthors("name:zhang m.", ["name:zhang m.", "orcid:0000-001"]),
  );
  const records = [
    ...authors,
    paper(5, [
      { name: "张明", orcid: "1" },
      { name: "张明", orcid: "2" },
    ]),
  ];
  assert.throws(() =>
    identities
      .rankingIndex(records)
      .linkAuthors("name:张明", ["name:张明", "name:zhang m."]),
  );
  assert.equal(
    model.rankEntities(
      [event(a, b)],
      records,
      "authors",
      identities.rankingIndex(records, linked),
    ).length,
    2,
  );
});
const ja = paper(1, [], {
  id: 1,
  name: "Journal",
  identityStatus: "identified",
  identifiers: ["03785955"],
});
const jb = paper(2, [], {
  id: 2,
  name: "Journal",
  identityStatus: "identified",
  identifiers: ["20493630"],
});
const ju = paper(3, [], {
  id: 3,
  name: "Journal",
  identityStatus: "unresolved",
});
const jc = paper(4, [], {
  id: 4,
  name: "Journal",
  identityStatus: "conflict",
  sourceIssn: "0378-5955",
  sourceEissn: "2049-3630",
});
const journals = [ja, jb, ju, jc];
test("each ambiguous article has a reason and a reversible ISSN choice, even in the same row", () => {
  const index = identities.rankingIndex(journals);
  const issues = index.journalIssues(["1:3", "1:4"]);
  assert.deepEqual(
    issues.map((x) => x.reason),
    ["same-name", "conflict"],
  );
  assert.deepEqual(issues[0].candidates.map((x) => x.key).sort(), [
    "03785955",
    "20493630",
  ]);
  assert.throws(() => index.confirmJournals(new Map([[issues[0], "other"]])));
  const state = index.confirmJournals(
    new Map([
      [issues[0], "03785955"],
      [issues[1], "20493630"],
    ]),
  );
  const fixed = identities.rankingIndex(journals, state);
  const rows = [event(ja, ju, jc), event(jb, jc)];
  const ranks = model.rankEntities(rows, journals, "journals", fixed);
  assert.equal(ranks.length, 2);
  assert.equal(ranks.find((x) => x.id === 1).count, 1);
  assert.equal(ranks.find((x) => x.id === 2).count, 2);
  assert.equal(model.countRankedEntities(ranks), 2);
  const [review] = fixed.journalIssues(["1:1", "1:3"]);
  assert.equal(review.choice, "03785955");
  const reset = fixed.confirmJournals(new Map([[review, ""]]));
  assert.equal(
    model
      .rankEntities(
        rows,
        journals,
        "journals",
        identities.rankingIndex(journals, reset),
      )
      .filter((x) => x.unresolved).length,
    1,
  );
  assert.equal(model.rankEntities(rows, journals, "journals").length, 3);
});
test("confirmation stays scoped to the library, item and source evidence, not numeric journal IDs", () => {
  const index = identities.rankingIndex(journals);
  const [issue] = index.journalIssues(["1:3"]);
  const state = index.confirmJournals(new Map([[issue, "03785955"]]));
  const moved = [{ ...ja, journal: { ...ja.journal, id: 998 } }, jb, ju];
  assert.equal(
    model.rankEntities(
      [event(ju)],
      moved,
      "journals",
      identities.rankingIndex(moved, state),
    )[0].id,
    998,
  );
  for (const edit of [
    { libraryId: 5 },
    { articleKey: "NEWKEY" },
    { journal: { ...ju.journal, sourceIssn: "bad" } },
  ]) {
    const target = { ...ju, ...edit },
      rel = [ja, jb, target];
    assert.equal(
      model.rankEntities(
        [event(target)],
        rel,
        "journals",
        identities.rankingIndex(rel, state),
      )[0].unresolved,
      true,
    );
  }
});
test("a missing choice stays pending even if a different same-name journal becomes the sole match", () => {
  const x = identities.rankingIndex(journals);
  const state = x.confirmJournals(
    new Map([[x.journalIssues(["1:3"])[0], "03785955"]]),
  );
  const remaining = [jb, ju];
  const y = identities.rankingIndex(remaining, state);
  const [issue] = y.journalIssues(["1:3"]);
  assert.equal(issue.reason, "stale");
  assert.equal(issue.choice, "");
  const [rank] = model.rankEntities([event(ju)], remaining, "journals", y);
  assert.equal(rank.unresolved, true);
  assert.equal(model.countRankedEntities([rank]), 0);
});
test("only matching numbers can resolve conflicts, and separate items do not merge by title", () => {
  const other = paper(5, [], {
    id: 5,
    name: "Journal",
    identityStatus: "identified",
    identifiers: ["14764687"],
  });
  const rel = [...journals, other];
  const x = identities.rankingIndex(rel);
  const [one, two] = x.journalIssues(["1:3", "1:4"]);
  assert.equal(one.candidates.length, 3);
  assert.deepEqual(
    two.candidates.map((c) => c.key),
    ["03785955", "20493630"],
  );
  const state = x.confirmJournals(
    new Map([
      [one, "separate"],
      [two, "separate"],
    ]),
  );
  const y = identities.rankingIndex(rel, state);
  const ranks = model.rankEntities([event(ju, jc)], rel, "journals", y);
  assert.equal(model.countRankedEntities(ranks), 2);
  assert.ok(ranks.every((r) => r.articles === 1));
});
test("stale editors and malformed preferences never overwrite newer choices", () => {
  let saved = '{"authors":[["name:a","name:b"]]}';
  const prefs = {
    get() {
      return saved;
    },
    set() {
      assert.fail("unexpected write");
    },
  };
  assert.throws(() => identities.saveRankingChoices(prefs, {}, {}), /changed/);
  saved = "invalid";
  assert.throws(() => identities.saveRankingChoices(prefs, {}, {}));
});

const more = (n, journal = ju.journal) => paper(n, [], { ...journal, id: n });
test("batch groups by title, abbreviation and evidence, never combines conflicting items", () => {
  const x = identities.rankingIndex([
    ...journals,
    more(5),
    more(6, jc.journal),
    more(7, { ...ju.journal, abbreviation: "JO" }),
  ]);
  const groups = x.journalGroups(["1:3", "1:4", "1:5", "1:6", "1:7"]);
  assert.deepEqual(
    groups.map((g) => g.items.length),
    [2, 1, 1, 1],
  );
  assert.equal(groups[0].suggestion, null);
  assert.throws(() =>
    x.confirmJournals(new Map(), new Map([[groups[1], "03785955"]])),
  );
  const changed = x.confirmJournals(
    new Map(groups[0].items.map((i) => [i, "03785955"])),
  );
  const y = identities.rankingIndex([...journals, more(5), more(8)], changed);
  const ranks = model.rankEntities(
    [event(ju, more(5), ja), event(ju), event(more(8))],
    [],
    "journals",
    y,
  );
  assert.equal(ranks[0].count, 2);
  assert.equal(ranks[0].articles, 3);
  assert.equal(ranks[1].unresolved, true);
  assert.equal(y.journalRules().length, 0);
});
test("recommendations explain unique abbreviation, primary title or majority and abstain on conflict", () => {
  const evidence = [ja, jb, paper(8, [], ja.journal), paper(9, [], ja.journal)];
  const suggest = (records, input = ju) =>
    identities
      .rankingIndex([...records, input])
      .journalGroups(["1:" + input.articleId])[0].suggestion;
  assert.equal(suggest(evidence).reason, "majority");
  assert.equal(suggest(evidence).target.count, 3);
  const alias = {
    ...ja,
    journal: { ...ja.journal, name: "Full name", sourceName: "Journal" },
  };
  assert.equal(suggest([alias, jb]).reason, "title");
  const withAbbr = { ...jb, journal: { ...jb.journal, abbreviation: "J. B." } };
  const match = suggest(
    [...evidence, withAbbr],
    more(12, { ...ju.journal, abbreviation: "JB" }),
  );
  assert.equal(match.target.key, "20493630");
  assert.equal(match.reason, "abbr");
  assert.equal(suggest(evidence, jc), null);
});
test("rules persist across periods, manual exceptions win, editing and removing a rule is reversible", () => {
  const initial = identities.rankingIndex(journals, {
    authors: [["name:1", "name:2"]],
  });
  const [g] = initial.journalGroups(["1:3"]);
  const state = initial.confirmJournals(new Map(), new Map([[g, "03785955"]]));
  const rel = [
    ...journals,
    more(5),
    more(6, { ...ju.journal, abbreviation: "Other" }),
  ];
  const index = identities.rankingIndex(rel, JSON.parse(JSON.stringify(state)));
  const [rule] = index.journalRules();
  assert.equal(rule.affected, 2);
  const rows = [event(ja, ju, more(5)), event(more(5))];
  const [rank] = model.rankEntities(rows, rel, "journals", index);
  assert.equal(rank.id, 1);
  assert.equal(rank.count, 2);
  assert.equal(rank.articles, 3);
  assert.equal(model.rankEntities(rows, rel, "journals").length, 2);
  assert.equal(
    index.journalIssues(["1:4", "1:6"]).every((i) => !i.choice),
    true,
  );
  const [exception] = index.journalIssues(["1:3"]);
  const edited = index.confirmJournals(
    new Map([[exception, "separate"]]),
    new Map([[rule, "20493630"]]),
  );
  const y = identities.rankingIndex(rel, edited);
  assert.deepEqual(
    y.journalIssues(["1:3", "1:5"]).map((i) => i.choice),
    ["separate", "20493630"],
  );
  const reset = y.confirmJournals(
    new Map(),
    new Map([[y.journalRules()[0], ""]]),
  );
  const z = identities.rankingIndex(rel, reset);
  assert.deepEqual(
    z.journalIssues(["1:3", "1:5"]).map((i) => i.choice),
    ["separate", ""],
  );
  assert.deepEqual(reset.authors, state.authors);
});
test("changed candidate sets suspend saved journal links until explicitly reviewed", () => {
  const x = identities.rankingIndex(journals);
  const [g] = x.journalGroups(["1:3"]);
  const saved = x.confirmJournals(new Map(), new Map([[g, "03785955"]]));
  for (const rel of [
    [jb, ju],
    [...journals, more(5, { ...ja.journal, identifiers: ["14764687"] })],
  ]) {
    const y = identities.rankingIndex(rel, saved);
    assert.equal(y.journalRules()[0].active, false);
    assert.equal(y.journalIssues(["1:3"])[0].reason, "stale");
    assert.equal(
      model.rankEntities([event(ju)], rel, "journals", y)[0].unresolved,
      true,
    );
  }
});
