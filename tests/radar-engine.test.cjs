const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { rankRadar, radarIdentity, buildRadarProfile } = loadTS(
  "src/modules/radarEngine.ts",
);
const { radarDefaults } = loadTS("src/modules/radarTypes.ts");

const day = 86400000;
const now = +new Date(2026, 10, 14);
function paper(key, title, extra) {
  return {
    libraryId: 5,
    itemId: 100 + key.length,
    key,
    title,
    date: "2026",
    authors: ["Mary Chen"],
    journal: "Example journal",
    abstract: "",
    tags: [],
    collections: [],
    sources: ["Feed"],
    url: "",
    addedAt: now - day,
    doi: "",
    ...extra,
  };
}
function local(key, title, extra) {
  return paper(key, title, { libraryId: 1, sources: [], ...extra });
}
function reads(key, extra) {
  return {
    libraryId: 1,
    key,
    days: 1,
    opens: 1,
    comments: 0,
    highlights: 0,
    notes: 0,
    lastAt: now - day,
    ...extra,
  };
}
function rank(
  candidates,
  { library = [], settings, signals = [], seen = [], useful = [] } = {},
) {
  return rankRadar(
    { candidates, library },
    signals,
    { ...radarDefaults, ...settings },
    new Set(seen),
    useful,
    now,
  );
}
const ids = ({ shortlist }) => Array.from(shortlist, (o) => o.paper.key);

test("Article identity merges DOI aliases, retains richer RSS data and checks personal and delivered items", () => {
  const doi = "10.1111/example";
  const first = paper("A", "Words in a network", {
    doi: "https://doi.org/10.1111/EXAMPLE",
  });
  const second = paper("B", "Reformatted", {
    doi: "doi: 10.1111/example",
    sources: ["Other"],
    abstract: "A longer version",
  });
  const third = paper("C", "Words in a network!", { authors: ["M. Chen"] });
  const candidates = [first, second, third];
  assert.equal(radarIdentity(first), "doi:" + doi);
  assert.equal(radarIdentity(first), radarIdentity(second));
  const result = rank(candidates);
  assert.equal(result.eligible, 1);
  assert.equal(result.shortlist[0].paper.abstract, second.abstract);
  assert.deepEqual(Array.from(result.shortlist[0].paper.sources).sort(), [
    "Feed",
    "Other",
  ]);
  assert.equal(first.abstract, "");
  assert.equal(
    rank(candidates, { library: [local("P", "Other title", { doi })] })
      .eligible,
    0,
  );
  assert.equal(rank(candidates, { seen: [radarIdentity(second)] }).eligible, 0);
  assert.equal(
    rank([third], { library: [local("P", first.title, { doi })] }).eligible,
    0,
  );
  assert.equal(
    rank([third], {
      library: [local("P", first.title, { authors: ["John Smith"] })],
    }).eligible,
    1,
  );
  assert.equal(
    rank([first, { ...third, doi: "10.1111/different" }]).eligible,
    2,
  );
});

test("a corrected title in the overlap matches the same native feed item across days", () => {
  const original = paper("PAPER001", "Networks in classrooms", {
    addedAt: now - 30 * 60000,
  });
  const revision = { ...original, title: "Networks in online classrooms" };
  const otherFeed = { ...revision, libraryId: 6, itemId: 20 };
  const seen = [radarIdentity(original), "feed:5:PAPER001"];
  assert.notEqual(radarIdentity(original), radarIdentity(revision));
  assert.equal(rank([revision], { seen }).eligible, 0);
  assert.equal(rank([otherFeed], { seen }).eligible, 1);
  assert.equal(rank([otherFeed, revision], { seen }).eligible, 0);
  assert.equal(
    rank([{ ...revision, doi: "10.1234/article" }], { seen }).eligible,
    0,
  );
});

test("a corrected DOI-less copy cannot suppress a different DOI by borrowing its title", () => {
  const raw = paper("RAW", "Networks across classrooms");
  const prior = paper("RICH", raw.title, { doi: "10.1234/old", libraryId: 6 });
  const useful = rank([raw, prior]).shortlist[0].paper;
  const changed = { ...raw, title: "Networks across multiple classrooms" };
  assert.equal(rank([changed], { useful: [useful] }).eligible, 0);
  const other = paper("NEW", changed.title, { doi: "10.1234/new" });
  for (const candidates of [
    [changed, other],
    [other, changed],
  ]) {
    assert.deepEqual(ids(rank(candidates, { useful: [useful] })), ["NEW"]);
  }
  assert.equal(
    rank([{ ...changed, doi: other.doi }], { useful: [useful] }).eligible,
    1,
  );
});

test("A cold start offers a small cross-feed selection. Pinned topics and muted keywords override it", () => {
  const candidates = Array.from({ length: 9 }, (_, i) =>
    paper(String(i), "Fossils from layer " + i),
  );
  candidates.push(
    paper("R", "Early childhood resilience", {
      sources: ["Another source"],
      addedAt: now - 2 * day,
    }),
  );
  const result = rank(candidates);
  assert.ok(ids(result).includes("R"));
  assert.ok(result.shortlist.length <= 3);
  assert.ok(
    result.shortlist.every((r) => r.tier === "explore" && !r.references.length),
  );
  assert.deepEqual(
    ids(rank(candidates, { settings: { pinned: ["rare language"] } })),
    [],
  );
  assert.deepEqual(
    ids(
      rank(candidates, {
        settings: { pinned: ["RESILIENCE"], muted: ["fossils"] },
      }),
    ),
    ["R"],
  );
  assert.deepEqual(
    ids(
      rank([paper("AI", "Training and performance")], {
        settings: { pinned: ["AI"] },
      }),
    ),
    [],
  );
});

test("An excluded collection suppresses owned articles without influencing the profile", () => {
  const hidden = local("H", "Classrooms in Spain", { doi: "10.1111/hidden" });
  const result = rankRadar(
    {
      library: [],
      candidates: [
        paper("A", "Excluded title", { doi: hidden.doi }),
        paper("B", "Classrooms in France"),
      ],
    },
    [reads("H")],
    radarDefaults,
    new Set(),
    [],
    now,
    [hidden],
  );
  assert.deepEqual(ids(result), ["B"]);
  assert.equal(result.shortlist[0].tier, "explore");
  assert.equal(result.shortlist[0].references.length, 0);
  assert.ok(Object.values(result.profile).every((v) => v === now || !v.length));
});

test("Recent repeated reading and notes outweigh floods of marks and old signals, with correct local references", () => {
  const candidates = [
    paper("1", "Writing in classrooms"),
    paper("2", "Negotiating in classrooms"),
    paper("3", "Unrelated taxonomy"),
  ];
  const library = [
    local("X", "Writing skills"),
    local("Y", "Negotiating skills"),
  ];
  const signals = [
    reads("X", { highlights: 10000 }),
    reads("Y", { days: 4, notes: 2, opens: 4 }),
  ];
  const top = rank(candidates, { library, signals });
  assert.deepEqual(ids(top), ["2", "1"]);
  assert.equal(top.shortlist[0].references[0].key, "Y");
  assert.equal(top.shortlist[0].references[0].days, 4);
  assert.ok(top.shortlist[0].matches.includes("negotiating"));
  assert.ok(top.profile.recent.length);
  assert.deepEqual(
    ids(
      rank(candidates, {
        library,
        signals: [reads("X"), reads("Y", { lastAt: now - 300 * day })],
        settings: { aiLimit: 1 },
      }),
    ),
    ["1"],
  );
  const pinned = rank(candidates, {
    library,
    signals,
    settings: { pinned: ["Writing"], muted: ["negotiating"] },
  });
  assert.deepEqual(ids(pinned), ["1"]);
  assert.equal(pinned.shortlist[0].tier, "priority");
});

test("Chinese phrases, local tags and collections, abstract matches and positive feedback inform selection", () => {
  const library = [
    local("A", "对话中的同伴选择与关系演化", {
      collections: ["协作学习"],
      tags: ["论证教学"],
    }),
  ];
  const candidates = [
    paper("B", "基于同伴选择的网络演化研究"),
    paper("C", "协作学习与课堂追问"),
    paper("D", "课堂中的论证教学"),
    paper("E", "向日葵基因组研究"),
  ];
  const result = rank(candidates, {
    library,
    signals: [reads("A", { comments: 1 })],
  });
  assert.deepEqual(ids(result).sort(), ["B", "C", "D"]);
  assert.ok(result.shortlist.every((r) => r.references[0].key === "A"));
  const online = rank([paper("F", "在线讨论与课堂提问")], {
    library: [local("G", "在线讨论中的社会互动")],
    signals: [reads("G")],
  });
  assert.ok(online.profile.recent.includes("在线讨论"));
  assert.equal(online.shortlist[0].matches[0], "在线讨论");
  const item = paper("A", "Vegetation", {
    abstract: "Changes in biodiversity across landscapes.",
  });
  assert.deepEqual(
    ids(rank([item], { settings: { pinned: ["Biodiversity"] } })),
    ["A"],
  );
  const feedback = paper("K", "Maritime archaeology");
  const useful = rank([feedback, paper("W", "Ancient maritime trade")], {
    useful: [feedback],
  });
  assert.deepEqual(ids(useful), ["W"]);
  assert.equal(useful.shortlist[0].references.length, 0);
});

test("AI candidates include all deduplicated arrivals, even outside local topics and shortlist limits", () => {
  const arrivals = Array.from({ length: 72 }, (_, i) =>
    paper("R" + i, "Unfamiliar topic " + i, { doi: "10.1111/" + i }),
  );
  const owned = local("P", "Personal correspondence", { doi: arrivals[1].doi });
  const prior = paper("Seen", "History");
  const muted = [
    paper("X", "Blocked subject"),
    paper("Y", "Other title", { abstract: "An example of blocked subject" }),
    paper("Z", "A journal", { journal: "Blocked subject reports" }),
    paper("F", "A byline", { authors: ["Blocked Subject"] }),
  ];
  const { candidates, shortlist, eligible } = rank(
    [...arrivals, ...muted, prior, { ...arrivals[0], key: "alias" }],
    {
      library: [owned],
      settings: {
        pinned: ["cognitive maps"],
        muted: ["Blocked Subject"],
        aiLimit: 20,
      },
      seen: [radarIdentity(prior)],
    },
  );
  assert.equal(eligible, 71);
  assert.deepEqual(
    Array.from(candidates, (e) => e.id),
    arrivals.filter((_, i) => i !== 1).map(radarIdentity),
  );
  assert.equal(shortlist.length, 0);
  assert.equal(rank(arrivals).candidates.length, 72);
});

test("Profiles distinguish repeated reads, recent engagement, emerging topics and methods without exporting private labels", () => {
  const library = [
    local("A", "Peer feedback with mixed methods", {
      tags: ["private tag"],
      collections: ["confidential folder"],
    }),
    local("B", "写作反思与同伴互评"),
    local("C", "Ecosystem resilience"),
    local("D", "Ancient syntax", { addedAt: now - 400 * day }),
    local("E", "Muted ecology"),
  ];
  const signals = [
    reads("A", { days: 4, highlights: 2, comments: 1 }),
    reads("B"),
    reads("D", { days: 10, lastAt: now - 400 * day }),
    reads("E", { days: 5 }),
  ];
  const settings = { ...radarDefaults, pinned: ["fossils"], muted: ["muted"] };
  const profile = buildRadarProfile(library, signals, settings, [], now);
  assert.ok(profile.core.includes("peer feedback"));
  assert.ok(profile.recent.includes("写作反思"));
  assert.ok(profile.emerging.includes("ecosystem resilience"));
  assert.deepEqual(Array.from(profile.methods), ["mixed methods"]);
  assert.deepEqual(Array.from(profile.representatives), [
    library[0].title,
    library[1].title,
  ]);
  assert.doesNotMatch(
    JSON.stringify(profile),
    /ancient|muted|private|confidential|fossils/i,
  );
  assert.equal(profile.updatedAt, now);
  assert.deepEqual(profile, rank([], { library, signals, settings }).profile);
});

test("Rare title phrases and cross-language methods identify different source papers even beyond the profiling year", () => {
  const library = [
    local("A", "Learning in higher education"),
    local("B", "Learning with peer feedback"),
    local("C", "Learning with concept maps", { addedAt: now - 600 * day }),
    local("D", "社会网络分析与文本挖掘"),
    local("Hidden", "Muted concept maps"),
  ];
  const signals = [reads("A", { days: 12, comments: 3 }), reads("B")];
  const { candidates } = rank(
    [
      paper("1", "Online learning with peer feedback"),
      paper("2", "Learning through concept maps"),
      paper("3", "Social network analysis in teams"),
      paper("4", "Online learning in schools"),
    ],
    { library, signals, settings: { muted: ["muted"] } },
  );
  assert.deepEqual(
    Array.from(candidates, (entry) =>
      Array.from(entry.references, (r) => r.key),
    ),
    [["B"], ["C"], ["D"], []],
  );
});

test("Explicit topic and method edits boost local matches without restricting discovery or training suggestions on the edits", () => {
  const library = [local("A", "Peer teaching"), local("B", "Creative writing")];
  const arrivals = [
    paper("1", "Peer relationships"),
    paper("2", "Writing with peers"),
    paper("3", "Adaptation using mixed methods"),
    paper("4", "Creative policies in cities"),
    paper("5", "Other languages"),
  ];
  const before = rank(arrivals, { library });
  const result = rank(arrivals, {
    library,
    settings: {
      profileEdits: {
        methods: ["Mixed methods"],
        recent: ["policies"],
      },
    },
  });
  assert.deepEqual(ids(result).slice(0, 2).sort(), ["3", "4"]);
  assert.deepEqual(ids(result).slice(2).sort(), ["1", "2"]);
  assert.deepEqual(result.profile, before.profile);
  assert.equal(result.candidates.length, 5);
  assert.ok(
    result.shortlist
      .find((entry) => entry.paper.key === "3")
      .matches.includes("mixed methods"),
  );
});

test("Generic overlaps and one abstract word cannot attach the same unrelated library paper", () => {
  const library = [
    local("A", "Online learning with live exercises"),
    local("B", "在线学习的认知负荷"),
    local("C", "Motivation during deliberation"),
  ];
  const { candidates } = rank(
    [
      paper("1", "Online learning for educators"),
      paper("2", "在线学习中的同伴互评"),
      paper("3", "Independent topic", { abstract: "Motivation and learning." }),
    ],
    { library, signals: [reads("A", { days: 5, notes: 10 })] },
  );
  assert.ok(candidates.every((entry) => !entry.references.length));
});

test("AI receives at most five distinct reference options and the local report shows at most three", () => {
  const library = Array.from({ length: 8 }, (_, i) =>
    local("A" + i, "Distinctive microgeography " + i),
  );
  const other = Array.from({ length: 20 }, (_, i) =>
    local("B" + i, "Something else " + i),
  );
  const { candidates, shortlist } = rank(
    [paper("A", "Exploring distinctive microgeography")],
    { library: [...library, ...other] },
  );
  assert.equal(candidates[0].references.length, 5);
  assert.equal(shortlist[0].references.length, 3);
  assert.ok(candidates[0].references.every((ref) => ref.key.startsWith("A")));
});

test("merged copies prefer native values and name only supplements actually retained", () => {
  const title = "Same research paper with two official feed copies";
  const doi = "10.1111/two";
  const native = paper("A", title, {
    doi,
    journal: "Official journal",
    date: "",
    abstract: "A longer official abstract",
  });
  const extra = paper("B", title, {
    doi,
    journal: "Remote",
    date: "2026-09-01",
    issn: "1573-7608",
    supplement: {
      fields: ["date", "journal", "issn", "doi"],
      verifiedAt: now,
      stale: true,
      dateMeaning: "issue",
    },
  });
  const [result] = rank([native, extra]).shortlist;
  assert.equal(result.paper.journal, native.journal);
  assert.equal(result.paper.date, extra.date);
  assert.equal(result.paper.issn, extra.issn);
  assert.deepEqual([...result.paper.supplement.fields].sort(), [
    "date",
    "issn",
  ]);
  assert.equal(result.paper.supplement.dateMeaning, "issue");
  assert.ok(result.paper.supplement.stale);
  const [complete] = rank([
    { ...native, date: "2025", issn: "1573-7608" },
    { ...extra, abstract: native.abstract + " and more" },
  ]).shortlist;
  assert.equal(complete.paper.journal, native.journal);
  assert.equal(complete.paper.date, "2025");
  assert.equal(complete.paper.supplement, undefined);
});
