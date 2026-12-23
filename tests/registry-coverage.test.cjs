const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { parse } = require("yaml");
const { readJournalInventory } = require("../scripts/registry/catalog.mjs");
const {
  buildCoverageReport,
  mapCodesForTaxonomy,
} = require("../scripts/registry/coverage-report.mjs");
const {
  mapOpenAlexCodes,
  sourceMetadata,
} = require("../scripts/registry/candidates.mjs");
const {
  compareSources,
} = require("../scripts/registry/openalex-candidates.mjs");
const {
  resolveVocabularyValue,
  normalizeClassification,
  findJournalByReference,
  buildClassificationRevision,
  classificationDiff,
  reviewClassificationProposals,
} = require("../scripts/registry/classification.mjs");
const { validateTaxonomy } = require("../scripts/registry/taxonomy.mjs");

const inventory = readJournalInventory();
const fixtureJournal = (name) =>
  parse(readFileSync("registry/fixtures/journals/" + name + ".yaml", "utf8"));

test("the current coverage report reproduces the first release counts", () => {
  const report = buildCoverageReport(inventory);
  assert.equal(report.totals.journals, 104);
  assert.equal(report.totals.listedJournals, 100);
  assert.equal(report.totals.pendingJournals, 4);
  assert.equal(report.totals.sources, 104);
  assert.equal(report.totals.listedSources, 100);
  assert.equal(report.totals.pendingSources, 4);
  assert.equal(report.byPrimary.listed.education, 31);
  assert.equal(report.byPrimary.listed["computer-science"], 22);
  assert.equal(report.byPrimary.listed.psychology, 14);
  assert.equal(report.byPrimary.all.education, 34);
  assert.equal(report.byPrimary.all["computer-science"], 23);
  assert.equal(report.byStatus.active, 1);
  assert.equal(report.byStatus.degraded, 99);
  assert.equal(report.byStatus.pending, 4);
  assert.equal(report.listedJournalIds.length, 100);
  assert.equal(
    Object.values(report.byPlatform.listed).reduce((a, b) => a + b, 0),
    100,
  );
  assert.ok(
    report.byLanguage.listed.en > 0 || report.byLanguage.listed["zh-CN"] > 0,
  );
  assert.ok(
    Object.values(report.byTopics.listed).reduce((a, b) => a + b, 0) > 0,
  );
  assert.ok(
    report.disciplines.find((row) => row.id === "education").listedJournals ===
      31,
  );
  assert.equal(report.reportVersion, 1);
});

test("coverage deduplicates multi-source and multidisciplinary journals and counts labels", () => {
  const base = inventory.journals[0];
  const taxonomy = inventory.taxonomy;
  const make = (patch) => ({
    ...base,
    aliases: [],
    languages: ["en"],
    classification: { primary: "education" },
    classificationBasis: "Sample basis",
    sources: [
      {
        sourceId: "sample-all",
        scope: "all",
        officialUrl: "https://www.frontiersin.org/journals/sample/rss",
        status: "degraded",
        statusReason: "Sample",
      },
    ],
    ...patch,
  });
  const custom = {
    taxonomy,
    journals: [
      make({
        journalId: "sample-a",
        title: "Sample A",
        aliases: ["示例 A"],
        languages: ["en", "zh-CN"],
        homepage: "https://www.frontiersin.org/journals/sample-a",
        classification: {
          primary: "education",
          secondary: ["computer-science"],
          topics: ["learning-analytics"],
        },
        sources: [
          {
            sourceId: "sample-a-all",
            scope: "all",
            officialUrl: "https://www.frontiersin.org/journals/sample-a/rss",
            status: "active",
            preferred: "official",
            verification: {},
          },
          {
            sourceId: "sample-a-issue",
            scope: "current-issue",
            officialUrl: "https://www.frontiersin.org/journals/sample-a/issue",
            status: "degraded",
            statusReason: "Limited",
            preferred: "official",
            verification: {},
          },
        ],
      }),
      make({
        journalId: "sample-b",
        title: "Sample B",
        multidisciplinary: true,
        classification: undefined,
        languages: ["zh-CN"],
        homepage: "https://unknown.example/journal-b",
        sources: [
          {
            sourceId: "sample-b-all",
            scope: "all",
            officialUrl: "https://unknown.example/journal-b/rss",
            status: "degraded",
            statusReason: "Limited",
            preferred: "official",
            verification: {},
          },
        ],
      }),
      make({
        journalId: "sample-c",
        title: "Sample C",
        homepage: "https://www.frontiersin.org/journals/sample-c",
        sources: [
          {
            sourceId: "sample-c-all",
            scope: "all",
            officialUrl: "https://www.frontiersin.org/journals/sample-c/rss",
            status: "pending",
            statusReason: "Awaiting review",
          },
        ],
      }),
    ],
  };
  const report = buildCoverageReport(custom);
  assert.deepEqual(report.totals, {
    journals: 3,
    listedJournals: 2,
    pendingJournals: 1,
    retiredJournals: 0,
    sources: 4,
    listedSources: 3,
    pendingSources: 1,
  });
  assert.equal(report.byPrimary.listed.education, 1);
  assert.equal(report.byPrimary.listed.multidisciplinary, 1);
  assert.equal(report.byPrimary.all.education, 2);
  assert.equal(report.bySecondary.listed["computer-science"], 1);
  assert.equal(report.byTopics.listed["learning-analytics"], 1);
  assert.equal(report.byLanguage.listed["zh-CN"], 2);
  assert.equal(report.byLanguage.all.en, 2);
  assert.equal(report.byLanguage.multilingual.listed, 1);
  assert.equal(report.byPlatform.listed.frontiers, 1);
  assert.equal(report.byPlatform.listed.unknown, 1);
  assert.equal(report.byPlatform.sources.frontiers, 3);
  assert.equal(report.byStatus.active, 1);
  assert.equal(report.byStatus.degraded, 2);
  assert.deepEqual(report.unmappedPlatformJournals, ["sample-b"]);
  assert.equal(
    report.disciplines.find((row) => row.id === "education").listedSources,
    2,
  );
  assert.throws(
    () =>
      buildCoverageReport({
        ...custom,
        journals: [...custom.journals, custom.journals[0]],
      }),
    /Duplicate journal/,
  );
});

test("OpenAlex mappings cover education, psychology and computer science and flag unknown codes", () => {
  const mapping = mapOpenAlexCodes(
    ["3304", "1702", "1709", "3204", "3207", "9999"],
    inventory.taxonomy.disciplines,
  );
  assert.deepEqual(mapping.disciplines, [
    "computer-science",
    "education",
    "psychology",
  ]);
  assert.deepEqual(mapping.unknownCodes, ["9999"]);
  assert.deepEqual(mapping.ambiguousCodes, []);
  assert.deepEqual(mapCodesForTaxonomy(["1710"], inventory).disciplines, [
    "computer-science",
  ]);
  const metadata = sourceMetadata(
    {
      issn_l: "0000-0019",
      issn: ["0000-0019"],
      topics: [{ subfield: { id: "https://openalex.org/subfields/9999" } }],
    },
    inventory.taxonomy.disciplines,
  );
  assert.deepEqual(metadata.unknownCodes, ["9999"]);
  assert.deepEqual(metadata.disciplines, []);
  const duplicate = global.structuredClone(inventory.taxonomy);
  duplicate.disciplines.entries
    .find((entry) => entry.id === "psychology")
    .openalex.push("3304");
  validateTaxonomy(duplicate);
  const shared = mapOpenAlexCodes(["3304"], duplicate.disciplines);
  assert.deepEqual(shared.disciplines, ["education", "psychology"]);
  assert.deepEqual(shared.ambiguousCodes, ["3304"]);
  const psychology = duplicate.disciplines.entries.find(
    (entry) => entry.id === "psychology",
  );
  delete psychology.openalexScope;
  assert.throws(() => validateTaxonomy(duplicate), /openalexScope/);
  delete duplicate.disciplines.entries.find(
    (entry) => entry.id === "psychology",
  ).openalex;
  duplicate.disciplines.entries.find(
    (entry) => entry.id === "education",
  ).openalexBasis = "";
  assert.throws(() => validateTaxonomy(duplicate), /openalexBasis is required/);

  const [row] = compareSources(
    [
      {
        results: [
          {
            id: "https://openalex.org/S5555",
            type: "journal",
            display_name: "Unknown Code Journal",
            issn_l: "0000-0019",
            issn: ["0000-0019"],
            homepage_url: "https://unknown.example/journal",
            topics: [
              { subfield: { id: "https://openalex.org/subfields/9999" } },
            ],
          },
        ],
      },
    ],
    inventory,
  ).candidates;
  assert.deepEqual(row.unknownCodes, ["9999"]);
  const withCandidate = buildCoverageReport(inventory, {
    candidateRows: [row],
  });
  assert.equal(withCandidate.manualReview.length, 1);
  assert.deepEqual(withCandidate.manualReview[0].unknownCodes, ["9999"]);
  assert.equal(withCandidate.manualReview[0].title, "Unknown Code Journal");
});

test("classification contributions resolve bilingual aliases and change only classification fields", () => {
  const journal = fixtureJournal("example-education");
  assert.equal(
    resolveVocabularyValue("教育科学", "disciplines", inventory),
    "education",
  );
  assert.equal(
    resolveVocabularyValue("计算机科学", "disciplines", inventory),
    "computer-science",
  );
  assert.equal(
    resolveVocabularyValue("学习分析", "topics", inventory),
    "learning-analytics",
  );
  assert.throws(
    () => resolveVocabularyValue("未知学科", "disciplines", inventory),
    /Unknown discipline/,
  );
  const resolved = normalizeClassification(
    { primary: "教育学", secondary: ["CS", "计算机科学"], topics: ["LA"] },
    inventory,
  );
  assert.deepEqual(resolved, {
    primary: "education",
    secondary: ["computer-science"],
    topics: ["learning-analytics"],
  });
  const aliasInventory = {
    ...inventory,
    journals: [journal],
  };
  assert.equal(
    findJournalByReference("Example Education Journal", aliasInventory)
      .journalId,
    "example-education",
  );
  assert.throws(
    () => findJournalByReference("No Such Journal", aliasInventory),
    /Unknown journal reference/,
  );
  assert.throws(
    () =>
      findJournalByReference("Example Education Journal", {
        ...aliasInventory,
        journals: [
          journal,
          {
            ...journal,
            journalId: "example-education-two",
            aliases: ["Example Education Journal"],
          },
        ],
      }),
    /Ambiguous journal reference/,
  );

  const revised = buildClassificationRevision(
    journal,
    {
      journalId: "example-education",
      title: "Example Education Journal",
      classification: {
        primary: "教育科学",
        secondary: ["计算机科学", "心理学"],
        topics: ["学习分析", "教育技术"],
      },
      classificationBasis:
        "Official scope covers education technology and psychology.",
      evidence: ["https://publisher.example/education/about"],
      issueNumber: 31,
    },
    inventory,
  );
  assert.ok(revised.changed.includes("classification"));
  assert.ok(revised.changed.includes("classificationBasis"));
  const diff = classificationDiff(journal, revised.journal);
  assert.equal(diff.classificationOnly, true);
  assert.deepEqual(diff.changed, ["classification", "classificationBasis"]);
  assert.deepEqual(revised.journal.sources, journal.sources);
  assert.equal(revised.journal.journalId, journal.journalId);
  assert.deepEqual(
    revised.journal.sources.map((source) => source.sourceId),
    journal.sources.map((source) => source.sourceId),
  );
  assert.deepEqual(revised.journal.classification, {
    primary: "education",
    secondary: ["computer-science", "psychology"],
    topics: ["learning-analytics", "educational-technology"],
  });

  assert.throws(
    () =>
      buildClassificationRevision(
        journal,
        {
          classification: { primary: "education" },
          classificationBasis: "Change",
          sources: journal.sources,
        },
        inventory,
      ),
    /Only classification and classificationBasis may change/,
  );
  assert.throws(
    () =>
      buildClassificationRevision(
        journal,
        {
          journalId: "other-journal",
          classification: { primary: "education" },
          classificationBasis: "Change",
        },
        inventory,
      ),
    /Journal ID cannot change/,
  );
  assert.throws(
    () =>
      buildClassificationRevision(
        journal,
        {
          classification: { primary: "education", secondary: ["education"] },
          classificationBasis: "Change",
        },
        inventory,
      ),
    /secondary repeats primary/,
  );

  const multi = fixtureJournal("example-multidisciplinary");
  const multidisciplinary = buildClassificationRevision(
    multi,
    { multidisciplinary: true, classificationBasis: "Updated scope basis." },
    inventory,
  );
  assert.equal(multidisciplinary.journal.multidisciplinary, true);
  assert.equal(multidisciplinary.journal.classification, undefined);
  assert.equal(
    classificationDiff(multi, multidisciplinary.journal).classificationOnly,
    true,
  );
});

test("conflicting classification proposals stay for review without changing sources or publishing", () => {
  const journal = fixtureJournal("example-education");
  const review = reviewClassificationProposals(
    journal,
    [
      {
        issueNumber: 41,
        classification: { primary: "education" },
        classificationBasis: "Primary classification confirmed.",
      },
      {
        issueNumber: 42,
        classification: { primary: "psychology" },
        classificationBasis: "Alternative reading of the journal scope.",
      },
    ],
    inventory,
  );
  assert.equal(review.published, false);
  assert.equal(review.requiresReview, true);
  assert.equal(review.proposals.length, 2);
  assert.ok(
    review.conflicts.some(
      (conflict) => conflict.field === "classification.primary",
    ),
  );
  assert.ok(review.proposals[0].diff.changed.includes("classificationBasis"));
  assert.ok(review.proposals.every((p) => p.diff.classificationOnly));
  assert.equal(review.proposals[0].journal, undefined);
  const agreed = reviewClassificationProposals(
    journal,
    [
      {
        classification: { primary: "education" },
        classificationBasis: "Primary classification confirmed.",
      },
      {
        classification: { primary: "教育学" },
        classificationBasis: "Same classification with a Chinese label.",
      },
    ],
    inventory,
  );
  assert.deepEqual(agreed.conflicts, []);
  assert.equal(agreed.published, false);
});
