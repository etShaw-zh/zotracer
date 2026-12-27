const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { buildResearchProfile } = loadTS("src/modules/researchProfile.ts");
const { radarDefaults } = loadTS("src/modules/radarTypes.ts");
const now = +new Date(2026, 11, 15, 11);
function day(ago) {
  const date = new Date(now);
  date.setDate(date.getDate() - ago);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
function paper(key, title = "同伴互评", extra = {}) {
  return {
    key,
    title,
    libraryId: 1,
    itemId: 5,
    tags: [],
    collections: [],
    authors: [],
    journal: "",
    doi: "",
    abstract: "",
    date: "",
    url: "",
    sources: [],
    addedAt: now - 300 * 86400000,
    ...extra,
  };
}
function activity(key, ages, extra = {}) {
  return {
    key,
    libraryId: 1,
    activeDays: ages.map(day),
    readingDays: ages.map(day),
    days: ages.length,
    opens: ages.length,
    lastAt: ages.length ? now - Math.min(...ages) * 86400000 : 0,
    notes: 0,
    highlights: 0,
    comments: 0,
    agentReads: 0,
    agentDetails: 0,
    agentDays: [],
    agentDetailDays: [],
    ...extra,
  };
}
const build = (library, signals = [], feedback = [], settings = {}) =>
  buildResearchProfile(
    library,
    signals,
    { ...radarDefaults, ...settings },
    feedback,
    now,
  );
const entry = (result, kind) =>
  result.evidence.entries.find((e) => e.kind === kind);
test("sustained page turns influence profile ranking without adding reading days or exposing dates", () => {
  const papers = [paper("A", "AI"), paper("B", "CSCL")];
  const compare = (left, right) =>
    build(papers, [activity("A", [0], left), activity("B", [0], right)]);
  const base = compare();
  const turns = { pageTurnUnitsByDay: { [day(0)]: 5 } };
  const weighted = compare({}, turns);
  assert.equal(base.profile.representatives[0], "AI");
  assert.equal(weighted.profile.representatives[0], "CSCL");
  assert.equal(weighted.profile.recent[0], "CSCL");
  assert.deepEqual(weighted.evidence.summary, base.evidence.summary);
  assert.doesNotMatch(JSON.stringify(weighted), /pageTurn|2026-12-15/);
  assert.equal(
    compare({ highlights: 1 }, turns).profile.representatives[0],
    "AI",
  );
  // Notes already reach the daily depth limit, leaving no extra credit.
  assert.equal(
    compare({ notes: 1 }, { notes: 1, ...turns }).profile.representatives[0],
    "AI",
  );
});
test("only the three strongest reading days contribute a page-turn bonus", () => {
  const ages = [0, 1, 2, 3];
  const signal = (key, units) =>
    activity(key, ages, {
      pageTurnUnitsByDay: Object.fromEntries(units.map((n, i) => [day(i), n])),
    });
  const result = build(
    [paper("A", "AI"), paper("B", "CSCL")],
    [signal("A", [1, 5, 5, 5]), signal("B", [5, 5, 5, 5])],
  );
  assert.equal(result.profile.representatives[0], "AI");
  assert.equal(result.evidence.summary.days, 4);
});
test("only sustained engagement becomes a core interest and passing day 30 is not a promotion", () => {
  const p = paper("A");
  assert.equal(build([p]).profile.emerging.length, 0);
  assert.equal(build([p], [activity("A", [29])]).profile.recent.length, 1);
  assert.equal(build([p], [activity("A", [31])]).profile.core.length, 0);
  const steady = build([p], [activity("A", [3, 39, 79])]);
  assert.equal(steady.profile.core.length, 1);
  assert.equal(entry(steady, "core").months, 3);
  assert.equal(entry(steady, "core").days, 3);
  assert.equal(build([p], [activity("A", [1, 2])]).profile.core.length, 0);
});
test("new and growing interests require recent repeated involvement, not isolated old feedback", () => {
  const p = paper("A");
  assert.equal(build([p], [activity("A", [1, 3])]).profile.emerging.length, 1);
  assert.equal(
    build([p], [activity("A", [1, 3])], [], { days: 7 }).profile.emerging
      .length,
    1,
  );
  const old = build([], [], [{ paper: p, at: now - 248 * 86400000 }]);
  assert.equal(old.profile.recent.length, 0);
  assert.equal(old.profile.emerging.length, 0);
  const current = build([], [], [{ paper: p, at: now - 86400000 }]);
  assert.equal(entry(current, "recent").feedback, 1);
  assert.equal(current.profile.representatives.length, 0);
  assert.equal(
    build([], [], [{ paper: p, at: now - 400 * 86400000 }]).evidence.summary
      .papers,
    0,
  );
});
test("agents contribute bounded, distinct activity only for matched papers; metadata cannot create interests", () => {
  const a = paper("A"),
    b = paper("B", "AI");
  const details = activity("B", [], {
    agentDetails: 20,
    agentDetailDays: [day(1)],
  });
  const deep = activity("A", [], {
    agentReads: 3,
    agentDays: [day(1), day(2)],
  });
  const result = build([a, b], [deep, details, activity("MISSING", [1, 2, 3])]);
  assert.equal(result.evidence.summary.agents, 3);
  assert.equal(result.evidence.summary.papers, 1);
  assert.equal(result.evidence.summary.days, 0);
  assert.equal(entry(result, "emerging").agents, 3);
  assert.equal(result.profile.representatives[0], a.title);
  assert.equal(
    build([a], [deep], [], { muted: ["同伴互评"] }).evidence.summary.papers,
    0,
  );
  const manual = build(
    [a, b],
    [
      activity("B", [2], { notes: 2, comments: 2 }),
      { ...deep, agentReads: 300 },
    ],
  );
  assert.equal(manual.profile.representatives[0], "AI");
});
test("evidence unifies aliased topics and counts unique reading days, distinct notes, comments and agent activity", () => {
  const papers = [
    paper("A", "AI"),
    paper("B", "Artificial Intelligence"),
    paper("C", "人工智能"),
  ];
  const result = build(papers, [
    activity("A", [1, 65], { comments: 2, notes: 1 }),
    activity("B", [1, 34], {
      highlights: 3,
      agentReads: 2,
      agentDays: [day(2)],
    }),
    activity("C", [1]),
  ]);
  assert.deepEqual(Array.from(result.profile.core), ["AI"]);
  const details = entry(result, "core");
  assert.equal(details.days, 3);
  assert.equal(details.papers, 3);
  assert.equal(details.annotations, 5);
  assert.equal(details.notes, 1);
  assert.equal(details.agents, 2);
  assert.equal(details.sources.length, 3);
  assert.doesNotMatch(
    JSON.stringify(result.evidence),
    /agentDays|activeDays|libraryId|itemId|abstract/,
  );
});
test("representatives cover multiple topics and do not get crowded out by new unexamined imports", () => {
  const imports = Array.from({ length: 600 }, (_, i) =>
    paper("N" + i, "Space " + i, { addedAt: now }),
  );
  const subjects = Array.from({ length: 9 }, (_, i) =>
    paper("T" + i, "Collaborative problem solving: " + (i + 1)),
  );
  const other = paper("Y", "人工智能");
  const signals = subjects.map((p) =>
    activity(p.key, [2, 3, 11], { notes: 1 }),
  );
  signals.push(activity("Y", [1, 4, 11]));
  const { profile } = build([...imports, ...subjects, other], signals);
  assert.equal(profile.representatives.length, 8);
  assert.ok(profile.representatives.slice(0, 4).includes(other.title));
  assert.equal(new Set(profile.representatives).size, 8);
  const older = build([...imports, other], [activity("Y", [90])]);
  assert.equal(older.profile.representatives[0], other.title);
});

test("one article cannot fill the emerging section and duplicate DOI reads do not create a trend", () => {
  const pair = [
    paper(
      "A",
      "Computer-supported collaborative learning in marine environments",
      { doi: "10.1234/example" },
    ),
    paper(
      "B",
      "Computer-supported collaborative learning in marine environments",
      { doi: "10.1234/example" },
    ),
  ];
  const initial = build(pair, [activity("A", [1]), activity("B", [1])]);
  assert.equal(initial.evidence.summary.papers, 1);
  assert.deepEqual(Array.from(initial.profile.recent), ["CSCL"]);
  assert.equal(initial.profile.emerging.length, 0);
  const repeated = build(pair, [activity("A", [1]), activity("B", [1, 2])]);
  assert.deepEqual(Array.from(repeated.profile.emerging), ["CSCL"]);
  assert.equal(entry(repeated, "emerging").days, 2);
});
test("growth compares adjacent windows using distinct dates and honors the selected range", () => {
  const p = paper("A");
  const signal = activity("A", [0, 2, 3, 8]);
  assert.equal(
    build([p], [signal], [], { days: 7 }).profile.emerging.length,
    1,
  );
  const older = activity("A", [8, 9, 10]);
  assert.equal(build([p], [older], [], { days: 7 }).profile.recent.length, 0);
  assert.equal(build([p], [older], [], { days: 14 }).profile.recent.length, 1);
});

test("Agent evidence exposes counts and titles but no raw per-day history", () => {
  const { evidence } = build(
    [paper("A")],
    [
      activity("A", [], {
        agentDays: [day(1), day(2)],
        agentReads: 4,
        agentActions: [
          day(1) + ":fulltext",
          day(2) + ":fulltext",
          day(2) + ":notes",
          day(2) + ":annotations",
        ],
      }),
    ],
  );
  assert.deepEqual(
    { ...evidence.summary.agentCounts },
    { fulltext: 2, notes: 1, annotations: 1 },
  );
  assert.equal(evidence.agentPapers[0].count, 4);
  assert.equal(evidence.agentPapers[0].title, "同伴互评");
  assert.doesNotMatch(JSON.stringify(evidence), /agentActions|2026-12-/);
});
