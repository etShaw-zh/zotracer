import type {
  JournalCounts,
  JournalRecommendations,
} from "./journalRecommendations";
// @ts-ignore Same preferred-address policy as the S2 subscription action.
import { safeFeedURL } from "../dashboard/journal-preview.mjs";
import {
  createJournalSearch,
  normalizeText,
  selectTermIds,
} from "./journalSearch";
import type {
  Classification,
  JournalEntry,
  JournalSnapshot,
  JournalSource,
} from "./registryTypes";

export { normalizeText };

export type NativeMatch = Readonly<{
  libraryId: number;
  via: "official" | "adapted" | "alias" | "confirmed";
  updateFailed: boolean;
  /** Checked native feed items, including read items. Missing means unknown. */
  itemCount?: number;
}>;
export type JournalRow = Readonly<{
  journal: Omit<JournalEntry, "sources">;
  source: JournalSource;
  classification?: Classification;
  status: "subscribed" | "official-only" | "unsubscribed" | "unknown";
  matches: readonly NativeMatch[];
  recommendation?: Readonly<JournalCounts>;
}>;
export type JournalFilters = Readonly<{
  domains?: readonly string[];
  disciplines?: readonly string[];
  topics?: readonly string[];
  status?: "all" | "subscribed" | "unsubscribed" | "unknown" | "unlisted";
  search?: string;
  recommendedOnly?: boolean;
  unconfirmed?: ReadonlySet<string>;
  unavailable?: ReadonlySet<string>;
}>;

const priority = { all: 0, "online-first": 1, "current-issue": 2, topic: 3 };

export function qualifiesForRecommendation({
  collected,
  read,
}: Readonly<JournalCounts>) {
  return collected >= 2 || read >= 1;
}

function verified(source: JournalSource) {
  const { status, preferred } = source;
  if ((status !== "active" && status !== "degraded") || !preferred)
    return false;
  const evidence = source.verification?.[preferred] as
    | {
        stableIds?: boolean;
        deduplicated?: boolean;
        fields?: { title?: string; url?: string };
      }
    | undefined;
  const usable = (value?: string) =>
    value === "native" || value === "corrected";
  return (
    evidence?.stableIds === true &&
    evidence.deduplicated === true &&
    usable(evidence.fields?.title) &&
    usable(evidence.fields?.url) &&
    !!safeFeedURL(
      preferred === "official" ? source.officialUrl : source.adaptedUrl,
    )
  );
}

// Precompute search text once per list read. Changing filters never reads
// Zotero, downloads a catalog or examines the contents of a feed.
export function createJournalView(
  snapshot: JournalSnapshot,
  rows: JournalRow[],
  incomplete: boolean,
  recommendations?: JournalRecommendations,
) {
  let recommendationState = recommendations?.state ?? "disabled";
  const search = createJournalSearch(snapshot.taxonomy);
  const used = new Set<string>();
  const indexed = rows.map((row) => {
    const { journal, source, classification } = row;
    const areas = search.areas(journal, source, classification);
    const directions = search.directions(journal, source, classification);
    for (const id of [...areas, ...directions]) used.add(id);
    const text = search.text(journal, source, classification);
    const signal =
      recommendations?.state === "ready"
        ? recommendations.counts.get(journal.journalId)
        : undefined;
    const recommendation =
      signal &&
      qualifiesForRecommendation(signal) &&
      row.status === "unsubscribed" &&
      verified(source)
        ? { collected: signal.collected, read: signal.read }
        : undefined;
    return { row, areas: [...areas], directions, text, recommendation };
  });
  // Local suggestions have no source ID, subscription status or verified
  // taxonomy. Keep them out of the feed rows used to authorize S2 writes.
  const local = (
    recommendations?.state === "ready" ? (recommendations.unlisted ?? []) : []
  )
    .filter(qualifiesForRecommendation)
    .map(({ title, issn, collected, read }) => ({
      journal: { title, ...(issn && { issn }), collected, read },
      text: normalizeText([title, issn, issn?.replace("-", "")].join(" ")),
    }))
    .sort(
      (a, b) =>
        b.journal.read - a.journal.read ||
        b.journal.collected - a.journal.collected,
    );
  const usedOptions = search.usedOptions(used);
  const options = {
    domains: usedOptions.domains,
    disciplines: usedOptions.disciplines,
    topics: usedOptions.topics,
  };
  const { matchesText, matchesTerm } = search;
  function filter(filters: JournalFilters = {}) {
    const areas = selectTermIds(
      [...(filters.domains ?? []), ...(filters.disciplines ?? [])],
      usedOptions.available,
    );
    const directions = selectTermIds(filters.topics ?? [], options.topics);
    const query = normalizeText(filters.search ?? "");
    const matching: JournalRow[] = [];
    const best = new Map<string, JournalRow>();
    for (const item of indexed) {
      if (areas.size && !item.areas.some((id) => areas.has(id))) continue;
      if (directions.size && !item.directions.some((id) => directions.has(id)))
        continue;
      if (query && !matchesText(item.text, query)) continue;
      const { row, recommendation } = item;
      const { journal, source } = row;
      // A native positive supersedes a pending save. Otherwise reserve the
      // scope before picking a recommendation so another range can qualify.
      if (
        row.status === "unsubscribed" &&
        filters.unconfirmed?.has(source.sourceId)
      ) {
        matching.push({ ...row, status: "unknown" });
        continue;
      }
      matching.push(row);
      if (
        !recommendation ||
        filters.unavailable?.has(source.sourceId) ||
        (source.scope === "topic" && !directions.size)
      )
        continue;
      const previous = best.get(journal.journalId);
      if (!previous || priority[source.scope] < priority[previous.source.scope])
        best.set(journal.journalId, { ...row, recommendation });
    }
    const result: JournalRow[] = [];
    const counts = { all: 0, subscribed: 0, unsubscribed: 0, unknown: 0 };
    for (let row of matching) {
      const pick = best.get(row.journal.journalId);
      if (pick?.source === row.source) row = pick;
      else if (
        filters.recommendedOnly &&
        recommendationState !== "disabled" &&
        recommendationState !== "error"
      )
        continue;
      const status = row.status === "official-only" ? "subscribed" : row.status;
      counts.all++;
      counts[status]++;
      if (
        !filters.status ||
        filters.status === "all" ||
        filters.status === status
      )
        result.push(row);
    }
    // Stable ties preserve catalog order, including all ordinary rows.
    if (best.size)
      result.sort(
        (a, b) =>
          (b.recommendation?.read ?? -1) - (a.recommendation?.read ?? -1) ||
          (b.recommendation?.collected ?? 0) -
            (a.recommendation?.collected ?? 0),
      );
    const matches =
      areas.size || directions.size
        ? []
        : query
          ? local.filter((item) => matchesText(item.text, query))
          : local;
    const unlisted =
      !filters.status ||
      filters.status === "all" ||
      filters.status === "unlisted"
        ? matches.map((item) => item.journal)
        : [];
    return { rows: result, counts, unlisted, unlistedCount: matches.length };
  }
  const info =
    snapshot.origin === "none"
      ? { origin: snapshot.origin, issue: snapshot.issue }
      : {
          origin: snapshot.origin,
          revision: snapshot.revision,
          checkedAt: snapshot.checkedAt,
          issue: snapshot.issue,
        };
  return {
    ...info,
    incomplete,
    get recommendationState() {
      return recommendationState;
    },
    clearRecommendations() {
      recommendationState = "disabled";
      local.length = 0;
      for (const item of indexed) item.recommendation = undefined;
    },
    options,
    matchesTerm,
    filter,
  };
}
