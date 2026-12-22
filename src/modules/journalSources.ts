import type {
  JournalRecommendations,
  RecommendationListener,
} from "./journalRecommendations";
import {
  readSubscriptionSources,
  type SubscriptionSources,
} from "./subscriptions";
import type {
  JournalEntry,
  JournalSnapshot,
  JournalSource,
} from "./registryTypes";
import {
  createJournalView,
  normalizeText,
  type JournalRow,
  type NativeMatch,
} from "./journalFilters";

type JournalRegistry = { snapshot(kind: "journals"): Promise<JournalSnapshot> };
export type ConfirmedLink = Readonly<{ sourceId: string; libraryId: number }>;
type CatalogRow = {
  journal: Omit<JournalEntry, "sources">;
  source: JournalSource;
};
type Candidates = Map<string, NativeMatch["via"]>;

// Match the catalog's URL comparison. Do not strip credentials, query
// parameters, path case, trailing slashes or edition-specific fragments.
function address(value: string) {
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\\\s]/.test(value)) return;
  try {
    return new URL(value).href;
  } catch {
    return;
  }
}

function index<K>(
  map: Map<K, Candidates>,
  key: K,
  sourceId: string,
  via: NativeMatch["via"],
) {
  const links = map.get(key) ?? new Map();
  links.set(sourceId, via);
  map.set(key, links);
}

function matchSubscriptions(
  rows: Map<string, CatalogRow>,
  metadata: SubscriptionSources,
  confirmed: readonly ConfirmedLink[],
) {
  const direct = new Map<string, Candidates>(),
    historical = new Map<string, Candidates>(),
    linked = new Map<number, Candidates>();
  const ambiguous = new Set<string>(),
    unmatchedNames = new Set<string>();
  const matches = new Map<string, NativeMatch[]>();
  let incomplete = metadata.issues.length > 0;
  for (const [id, { source }] of rows) {
    function register(value: string, via: "official" | "adapted" | "alias") {
      const url = address(value);
      if (url) index(via === "alias" ? historical : direct, url, id, via);
      else ambiguous.add(id);
    }
    if (source.officialUrl) register(source.officialUrl, "official");
    if (source.adaptedUrl) register(source.adaptedUrl, "adapted");
    for (const alias of source.aliases ?? []) register(alias, "alias");
  }
  for (const { libraryId, sourceId } of confirmed) {
    if (rows.has(sourceId)) index(linked, libraryId, sourceId, "confirmed");
  }
  const unique = new Map<
    number,
    SubscriptionSources["sources"][number] | null
  >();
  for (const feed of metadata.sources) {
    const id = feed.libraryId;
    if (!Number.isSafeInteger(id) || id <= 0) {
      incomplete = true;
      continue;
    }
    if (unique.has(id) && unique.get(id)?.url !== feed.url) {
      incomplete = true;
      unique.set(id, null);
    } else unique.set(id, feed);
  }
  for (const [libraryId, feed] of unique) {
    if (!feed) continue;
    const url = address(feed.url);
    if (!url) incomplete = true;
    const current = url ? direct.get(url) : undefined;
    const aliases = url ? historical.get(url) : undefined;
    const explicit = linked.get(libraryId);
    const candidates = current ?? aliases ?? explicit;
    if (!candidates) {
      if (feed.name) unmatchedNames.add(normalizeText(feed.name));
      continue;
    }
    // Stronger evidence wins for this library. Never convert a conflicting
    // weaker candidate into a definitive negative for another source.
    for (const fallback of [aliases, explicit]) {
      if (fallback && fallback !== candidates)
        for (const id of fallback.keys())
          if (!candidates.has(id)) ambiguous.add(id);
    }
    if (candidates.size > 1) {
      for (const id of candidates.keys()) ambiguous.add(id);
      continue;
    }
    for (const [id, via] of candidates) {
      const list = matches.get(id) ?? [];
      list.push({ libraryId, via, updateFailed: !!feed.updateFailed });
      matches.set(id, list);
    }
  }
  const entries: JournalRow[] = [];
  for (const [id, { journal, source }] of rows) {
    const hits = matches.get(id) ?? [];
    if (source.status === "withdrawn" && !hits.length) continue;
    // A matching display name can prompt a recheck, never prove a subscription.
    const uncertain =
      incomplete ||
      ambiguous.has(id) ||
      [journal.title, ...(journal.aliases ?? [])].some((name) =>
        unmatchedNames.has(normalizeText(name)),
      );
    const officialOnly =
      source.preferred === "adapted" && hits.every((m) => m.via === "official");
    const status = hits.length
      ? officialOnly
        ? "official-only"
        : "subscribed"
      : uncertain
        ? "unknown"
        : "unsubscribed";
    entries.push({
      journal,
      source,
      classification: source.classification ?? journal.classification,
      status,
      matches: hits,
    });
  }
  return { entries, incomplete };
}

export function matchJournalSources(
  snapshot: JournalSnapshot,
  metadata: SubscriptionSources,
  confirmed: readonly ConfirmedLink[] = [],
  recommendations?: JournalRecommendations,
) {
  const rows = new Map<string, CatalogRow>();
  if (snapshot.origin !== "none") {
    for (const { sources, ...journal } of snapshot.entries) {
      for (const source of sources)
        if (!rows.has(source.sourceId))
          rows.set(source.sourceId, { journal, source });
    }
  }
  const { entries, incomplete } = matchSubscriptions(rows, metadata, confirmed);
  // Only aggregate counts supplement public fields and native match results.
  // Raw item metadata, native URLs and errors stay outside the dashboard.
  return createJournalView(snapshot, entries, incomplete, recommendations);
}

export function createJournalSources(
  registry: JournalRegistry,
  options: {
    confirmed?: () => readonly ConfirmedLink[];
    stopped?: () => boolean;
    recommendations?: {
      read(snapshot: JournalSnapshot): Promise<JournalRecommendations>;
      onChange(listener: RecommendationListener): () => void;
    };
  } = {},
) {
  return {
    onChange(listener: RecommendationListener) {
      return options.recommendations?.onChange(listener) ?? (() => {});
    },
    async read(cancelled = () => false) {
      const stop = () => cancelled() || !!options.stopped?.();
      const snapshot = await registry.snapshot("journals");
      if (stop()) throw Error("Journal source read cancelled");
      let metadata: SubscriptionSources = { sources: [], issues: [] };
      let recommendations: JournalRecommendations | undefined;
      if (snapshot.origin !== "none" && snapshot.entries.length) {
        if (options.recommendations) {
          try {
            recommendations = await options.recommendations.read(snapshot);
          } catch {
            // Local errors can contain item metadata. Keep the directory usable.
            recommendations = { state: "error", counts: new Map() };
          }
          if (stop()) throw Error("Journal source read cancelled");
        }
        try {
          metadata = await readSubscriptionSources(stop);
        } catch {
          metadata.issues.push("unavailable");
        }
      }
      if (stop()) throw Error("Journal source read cancelled");
      return matchJournalSources(
        snapshot,
        metadata,
        options.confirmed?.(),
        recommendations,
      );
    },
  };
}
