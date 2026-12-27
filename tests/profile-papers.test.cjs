const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { profilePapers } = loadTS("src/modules/profilePapers.ts");

function paper(key, doi = "", extra = {}) {
  return {
    libraryId: 1,
    key,
    title: "Dialogic learning in high school",
    authors: ["Maya Li"],
    date: "2026",
    doi,
    collections: [],
    tags: [],
    ...extra,
  };
}
function signal(key, day, extra = {}) {
  return {
    libraryId: 1,
    key,
    days: 1,
    lastAt: Date.parse(day),
    activeDays: [day],
    readingDays: [day],
    opens: 1,
    notes: 1,
    highlights: 0,
    comments: 0,
    agentReads: 0,
    agentDays: [],
    agentDetails: 0,
    agentDetailDays: [],
    ...extra,
  };
}
const first = "2026-01-02",
  second = "2026-01-09";
const plain = (x) => JSON.parse(JSON.stringify(x));

test("local profile combines activity, papers and latest votes by normalized DOI", () => {
  const a = paper("A", "10.1234/xyz", { tags: ["reading"] });
  const b = paper("B", "https://doi.org/10.1234/XYZ", {
    title: "Different spelling",
    collections: ["team"],
  });
  const signals = [
    signal("A", first, {
      pageTurnUnitsByDay: { [first]: 4 },
      agentDays: [first],
      agentReads: 2,
      agentActions: [first + ":fulltext", first + ":notes"],
      agentDetailDays: [first],
      agentDetails: 1,
    }),
    signal("B", second, {
      activeDays: [first, second],
      readingDays: [first, second],
      opens: 2,
      pageTurnUnitsByDay: { [first]: 2, [second]: 1 },
      days: 2,
      agentDays: [first, second],
      agentReads: 3,
      agentActions: [
        first + ":fulltext",
        first + ":annotations",
        second + ":fulltext",
      ],
      agentDetailDays: [first, second],
      agentDetails: 2,
    }),
    signal("outside", second),
  ];
  const original = plain(signals);
  const values = profilePapers(
    [a, b, a, paper("imported", "10.2222/raw")],
    signals,
    [
      { paper: paper("vote", "doi:10.1234/xyz", { libraryId: 8 }), at: 10 },
      { paper: paper("vote2", "10.1234/xyz", { libraryId: 9 }), at: 8 },
    ],
  );
  assert.equal(values.length, 1);
  const { paper: selected, signal: merged, at } = values[0];
  assert.equal(at, 10);
  assert.equal(selected.key, "A");
  assert.deepEqual([...selected.tags], ["reading"]);
  assert.deepEqual([...selected.collections], ["team"]);
  assert.equal(merged.days, 2);
  assert.equal(merged.opens, 2);
  assert.deepEqual([...merged.activeDays], [first, second]);
  assert.deepEqual([...merged.readingDays], [first, second]);
  assert.deepEqual(plain(merged.pageTurnUnitsByDay), {
    [first]: 4,
    [second]: 1,
  });
  assert.equal(merged.lastAt, Date.parse(second));
  assert.equal(merged.notes, 2);
  assert.equal(merged.agentReads, 4);
  assert.equal(merged.agentDetails, 2);
  assert.deepEqual([...merged.agentDays], [first, second]);
  assert.deepEqual(signals, original);
  assert.deepEqual(a.collections, []);
});

test("profile title fallback needs an author and one unambiguous DOI", () => {
  const a = paper("A", "10.1234/a");
  const b = paper("B", "10.1234/b");
  const missing = paper("C", "", { authors: ["Li, Maya"] });
  const other = paper("D", "", { authors: ["A. Smith"] });
  const build = (library) =>
    profilePapers(
      library,
      library.map((p) => signal(p.key, first)),
      [],
    );
  assert.equal(build([missing, a]).length, 1);
  assert.equal(build([b, missing, a]).length, 3);
  assert.equal(build([missing, other]).length, 2);
  assert.equal(
    build([paper("A", "", { authors: [] }), paper("B", "", { authors: [] })])
      .length,
    2,
  );
  const votes = profilePapers(
    [a],
    [signal("A", first)],
    [
      { paper: missing, at: 3 },
      { paper: other, at: 5 },
    ],
  );
  assert.equal(votes.length, 2);
  assert.equal(votes.find((x) => x.paper.key === "A").at, 3);
  assert.equal(votes.find((x) => x.paper.key === "D").signal, undefined);
});

test("profile preserves aggregate-only Agent evidence and ignores unrelated imports", () => {
  const values = profilePapers(
    [paper("A"), paper("B"), paper("C", "10.1234/c")],
    [
      signal("A", first, { agentDays: [first], agentReads: 2 }),
      signal("B", first, { agentDays: [first], agentReads: 1 }),
    ],
    [],
  );
  assert.equal(values.length, 1);
  assert.equal(values[0].signal.agentReads, 2);
  assert.equal(values[0].signal.days, 1);
  assert.equal(
    profilePapers([paper("A")], [signal("A", first, { libraryId: 2 })], [])
      .length,
    0,
  );
});
