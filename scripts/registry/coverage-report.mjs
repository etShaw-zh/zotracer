// Offline coverage report for maintainers. Reads the reviewed inventory and
// optional candidate comparison rows; never fetches the network.
import { readJournalInventory } from "./catalog.mjs";
import { mapOpenAlexCodes } from "./candidates.mjs";
import { readDiscoveryRules, discoverPage } from "./discovery-rules.mjs";
import { validateTaxonomy } from "./taxonomy.mjs";
import { fileURLToPath } from "node:url";

export const COVERAGE_REPORT_VERSION = 1;

const listedStatus = new Set(["active", "degraded"]);
const sourceStatuses = [
  "active",
  "degraded",
  "pending",
  "deprecated",
  "withdrawn",
];

export function platformOf(journal, rules = readDiscoveryRules()) {
  const hit = discoverPage(journal.homepage, undefined, rules);
  return hit.platform ?? "unknown";
}

export function emptyCounts(keys) {
  return Object.fromEntries(keys.map((key) => [key, 0]));
}

function bump(map, key, amount = 1) {
  map[key] = (map[key] ?? 0) + amount;
}

export function buildCoverageReport(
  inventory = readJournalInventory(),
  { rules = readDiscoveryRules(), candidateRows = [] } = {},
) {
  const taxonomy = inventory.taxonomy;
  const ids = validateTaxonomy(taxonomy);
  const groups = taxonomy.disciplines.entries
    .filter((entry) => entry.parent)
    .map((entry) => entry.id)
    .sort();
  const primaryKeys = [...groups, "multidisciplinary", "unknown"];
  const byPrimaryListed = emptyCounts(primaryKeys);
  const byPrimaryAll = emptyCounts(primaryKeys);
  const byPlatformListed = {};
  const byPlatformAll = {};
  const byPlatformSources = {};
  const byLanguageListed = {};
  const byLanguageAll = {};
  const byStatus = emptyCounts(sourceStatuses);
  const bySecondary = emptyCounts(groups);
  const byTopics = Object.fromEntries(
    taxonomy.topics.entries.map((entry) => [entry.id, 0]),
  );
  const bySecondaryAll = emptyCounts(groups);
  const byTopicsAll = Object.fromEntries(
    taxonomy.topics.entries.map((entry) => [entry.id, 0]),
  );
  const disciplineRows = new Map(
    groups.map((id) => [
      id,
      {
        id,
        listedJournals: 0,
        allJournals: 0,
        listedSources: 0,
        allSources: 0,
        secondaryJournals: 0,
        topicJournals: 0,
      },
    ]),
  );
  const unknownDisciplineJournals = [];
  const unmappedPlatformJournals = [];

  let journalsAll = 0;
  let journalsListed = 0;
  let journalsPending = 0;
  let journalsRetired = 0;
  let sourcesAll = 0;
  let sourcesListed = 0;
  let sourcesPending = 0;
  const seenJournalIds = new Set();
  const seenListedIds = new Set();
  const languageSets = { listed: new Map(), all: new Map() };
  const multilingual = { listed: 0, all: 0 };

  for (const journal of inventory.journals) {
    if (seenJournalIds.has(journal.journalId))
      throw new Error("Duplicate journal in coverage input");
    seenJournalIds.add(journal.journalId);
    journalsAll++;
    const sources = journal.sources ?? [];
    const statuses = sources.map((source) => source.status);
    const listed = statuses.some((status) => listedStatus.has(status));
    const pending = !listed && statuses.some((status) => status === "pending");
    const retired = !listed && !pending;
    if (listed) journalsListed++;
    else if (pending) journalsPending++;
    else journalsRetired++;

    const primary =
      journal.classification?.primary ??
      (journal.multidisciplinary ? "multidisciplinary" : "unknown");
    if (!primaryKeys.includes(primary)) {
      unknownDisciplineJournals.push({
        journalId: journal.journalId,
        primary,
      });
    } else {
      bump(byPrimaryAll, primary);
      if (listed) bump(byPrimaryListed, primary);
    }
    const row = disciplineRows.get(primary);
    if (row) {
      row.allJournals++;
      if (listed) row.listedJournals++;
    }
    const languages = journal.languages ?? [];
    for (const language of languages) {
      bump(byLanguageAll, language);
      if (listed) bump(byLanguageListed, language);
    }
    if (languages.length > 1) {
      multilingual.all++;
      if (listed) multilingual.listed++;
    }
    for (const field of ["secondary", "topics"]) {
      const targetMap = field === "secondary" ? bySecondaryAll : byTopicsAll;
      const listedMap = field === "secondary" ? bySecondary : byTopics;
      for (const value of new Set(journal.classification?.[field] ?? [])) {
        if (field === "secondary") {
          if (!groups.includes(value)) continue;
          const current = disciplineRows.get(value);
          if (current) current.secondaryJournals++;
          bump(targetMap, value);
          if (listed) bump(listedMap, value);
        } else {
          if (!Object.hasOwn(byTopicsAll, value)) continue;
          const currentTopic = Object.hasOwn(byTopics, value);
          if (currentTopic && listed) bump(byTopics, value);
          bump(byTopicsAll, value);
        }
      }
    }

    const platform = platformOf(journal, rules);
    bump(byPlatformAll, platform);
    if (listed) bump(byPlatformListed, platform);
    if (platform === "unknown") {
      unmappedPlatformJournals.push(journal.journalId);
    }
    for (const source of sources) {
      sourcesAll++;
      byStatus[source.status] = (byStatus[source.status] ?? 0) + 1;
      bump(byPlatformSources, platform);
      const rowSource = disciplineRows.get(primary);
      if (rowSource) rowSource.allSources++;
      if (listedStatus.has(source.status)) {
        sourcesListed++;
        if (rowSource) rowSource.listedSources++;
      } else if (source.status === "pending") {
        sourcesPending++;
      }
    }
    if (listed) {
      seenListedIds.add(journal.journalId);
      for (const language of languages)
        languageSets.listed.set(
          language,
          (languageSets.listed.get(language) ?? 0) + 1,
        );
    }
    for (const language of languages)
      languageSets.all.set(language, (languageSets.all.get(language) ?? 0) + 1);
  }

  const manualReview = [];
  for (const [index, row] of candidateRows.entries()) {
    if (row?.unknownCodes?.length || row?.ambiguousCodes?.length) {
      manualReview.push({
        index,
        title: row.title ?? null,
        openAlexId: row.id ?? null,
        unknownCodes: [...new Set(row.unknownCodes ?? [])].sort(),
        ambiguousCodes: [...new Set(row.ambiguousCodes ?? [])].sort(),
      });
    }
  }
  const coverage = [...disciplineRows.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  return {
    reportVersion: COVERAGE_REPORT_VERSION,
    basis:
      "Listed journals and sources have at least one active or degraded source; pending and retired records are counted separately.",
    languageCounts: "Each journal counts once per declared language.",
    totals: {
      journals: journalsAll,
      listedJournals: journalsListed,
      pendingJournals: journalsPending,
      retiredJournals: journalsRetired,
      sources: sourcesAll,
      listedSources: sourcesListed,
      pendingSources: sourcesPending,
    },
    byPrimary: { listed: byPrimaryListed, all: byPrimaryAll },
    byPlatform: {
      listed: byPlatformListed,
      all: byPlatformAll,
      sources: byPlatformSources,
    },
    byLanguage: {
      listed: Object.fromEntries(languageSets.listed),
      all: Object.fromEntries(languageSets.all),
      multilingual,
    },
    byStatus,
    bySecondary: { listed: bySecondary, all: bySecondaryAll },
    byTopics: { listed: byTopics, all: byTopicsAll },
    disciplines: coverage,
    unknownDisciplineJournals,
    unmappedPlatformJournals,
    manualReview,
    listedJournalIds: [...seenListedIds],
  };
}

export function mapCodesForTaxonomy(codes, inventory = readJournalInventory()) {
  return mapOpenAlexCodes(codes, inventory.taxonomy.disciplines);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(buildCoverageReport(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
