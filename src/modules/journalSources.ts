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
import type { LocalAdapter } from "./feeds/localAdapter";
import type { RadarPaper } from "./radarTypes";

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

// Only the journal screen needs these counts. A successful native check may
// save no items when another feed already owns the same GUIDs. Unread counts
// cannot distinguish that case from a feed the user has finished reading.
async function withItemCounts(
  entries: JournalRow[],
  cancelled: () => boolean,
): Promise<JournalRow[]> {
  const ids = entries.flatMap(({ matches }) =>
    matches.filter((m) => !m.updateFailed).map((m) => m.libraryId),
  );
  if (!ids.length || cancelled()) return entries;
  const counts = new Map<number, number>();
  try {
    if (!Zotero.DB?.queryAsync) return entries;
    for (let i = 0; i < ids.length && !cancelled(); i += 500) {
      const batch = ids.slice(i, i + 500);
      const rows = await Zotero.DB.queryAsync(
        `SELECT f.libraryID, (
           SELECT COUNT(*) FROM items i JOIN feedItems fi ON fi.itemID=i.itemID
           LEFT JOIN deletedItems d ON d.itemID=i.itemID
           WHERE i.libraryID=f.libraryID AND d.itemID IS NULL
         ) AS itemCount
         FROM feeds f WHERE f.libraryID IN (${batch.map(() => "?").join(",")})
           AND f.lastCheck IS NOT NULL AND f.lastCheck != ''
           AND (f.lastCheckError IS NULL OR f.lastCheckError='')`,
        batch,
      );
      for (const { libraryID, itemCount } of rows ?? []) {
        if (Number.isSafeInteger(itemCount) && itemCount >= 0)
          counts.set(libraryID, itemCount);
      }
    }
  } catch {
    // Missing counts must never change the subscription or allow a new save.
    return entries;
  }
  return entries.map((row) => {
    if (!row.matches.length) return row;
    const matches = row.matches.map((match) => {
      const itemCount = counts.get(match.libraryId);
      return itemCount === undefined ? match : { ...match, itemCount };
    });
    return { ...row, matches };
  });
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
      const { itemCount } = feed;
      list.push({
        libraryId,
        via,
        updateFailed: !!feed.updateFailed,
        ...(!feed.updateFailed && itemCount !== undefined && { itemCount }),
      });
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

function catalogRows(snapshot: JournalSnapshot) {
  const rows = new Map<string, CatalogRow>();
  if (snapshot.origin !== "none") {
    for (const { sources, ...journal } of snapshot.entries) {
      for (const source of sources)
        if (!rows.has(source.sourceId))
          rows.set(source.sourceId, { journal, source });
    }
  }
  return rows;
}

export function matchJournalSources(
  snapshot: JournalSnapshot,
  metadata: SubscriptionSources,
  confirmed: readonly ConfirmedLink[] = [],
  recommendations?: JournalRecommendations,
) {
  const { entries, incomplete } = matchSubscriptions(
    catalogRows(snapshot),
    metadata,
    confirmed,
  );
  // Local journal suggestions stay separate from native feed matches.
  // Article metadata, native URLs and errors stay outside the dashboard.
  return createJournalView(snapshot, entries, incomplete, recommendations);
}

export function createJournalSources(
  registry: JournalRegistry,
  options: {
    confirmed?: () => readonly ConfirmedLink[];
    stopped?: () => boolean;
    adapter?: LocalAdapter;
    selectedFeedIds?: () => Promise<number[] | null>;
    recommendations?: {
      read(snapshot: JournalSnapshot): Promise<JournalRecommendations>;
      onChange(listener: RecommendationListener): () => void;
    };
  } = {},
) {
  const { adapter } = options;

  async function supplement(
    sources: SubscriptionSources["sources"],
    papers: RadarPaper[],
    guids: ReadonlyMap<number, string>,
    cancelled: () => boolean,
    cachedOnly = false,
  ) {
    if (!adapter || !papers.length) return papers;
    const stop = () => cancelled() || !!options.stopped?.();
    const ids = new Set(papers.map((p) => p.libraryId));
    const scanned = sources.filter(
      (s) => ids.has(s.libraryId) && !s.updateFailed,
    );
    const urls = new Set(scanned.map((feed) => feed.url));
    const targets = async () => {
      if (stop()) return [];
      const snapshot = await registry.snapshot("journals");
      if (snapshot.origin === "none" || stop()) return [];
      // A remembered choice belongs to one public source *and* address.
      // Avoid an extra native enumeration for users with no opted-in feeds.
      if (
        !snapshot.entries.some((j) =>
          j.sources.some(
            (s) =>
              s.officialUrl &&
              urls.has(s.officialUrl) &&
              adapter.enabled(s.sourceId, s.officialUrl),
          ),
        )
      )
        return [];
      const [current, selected] = await Promise.all([
        readSubscriptionSources(stop),
        options.selectedFeedIds?.(),
      ]);
      if (stop()) return [];
      // Use the same ambiguity checks as the picker without rebuilding the
      // search index or considering historical addresses and manual links.
      const { entries } = matchSubscriptions(
        catalogRows(snapshot),
        current,
        [],
      );
      return entries.flatMap(({ source, matches }) => {
        const { sourceId, officialUrl: url } = source;
        if (
          !url ||
          !matches.length ||
          !adapter.enabled(sourceId, url) ||
          (source.status !== "active" && source.status !== "degraded")
        )
          return [];
        return matches.flatMap(({ libraryId, via, updateFailed }) => {
          const same = (s: SubscriptionSources["sources"][number]) =>
            s.libraryId === libraryId && s.url === url;
          return via === "official" &&
            !updateFailed &&
            (!selected || selected.includes(libraryId)) &&
            scanned.some(same) &&
            current.sources.some(same)
            ? [{ libraryId, sourceId, url }]
            : [];
        });
      });
    };
    try {
      return await adapter.supplement(targets, papers, guids, stop, cachedOnly);
    } catch {
      return papers;
    }
  }
  return {
    adaptation: adapter?.adaptation,
    watchAdaptation: adapter?.watchAdaptation,
    supplement,
    onChange(listener: RecommendationListener) {
      return options.recommendations?.onChange(listener) ?? (() => {});
    },
    async read(cancelled = () => false) {
      const stop = () => cancelled() || !!options.stopped?.();
      const snapshot = await registry.snapshot("journals");
      if (stop()) throw Error("Journal source read cancelled");
      let metadata: SubscriptionSources = { sources: [], issues: [] };
      let recommendations: JournalRecommendations | undefined;
      if (snapshot.origin !== "none" && options.recommendations) {
        try {
          recommendations = await options.recommendations.read(snapshot);
        } catch {
          // Local errors can contain item metadata. Keep the directory usable.
          recommendations = { state: "error", counts: new Map() };
        }
        if (stop()) throw Error("Journal source read cancelled");
      }
      if (snapshot.origin !== "none" && snapshot.entries.length) {
        try {
          metadata = await readSubscriptionSources(stop);
        } catch {
          metadata.issues.push("unavailable");
        }
      }
      if (stop()) throw Error("Journal source read cancelled");
      const { entries, incomplete } = matchSubscriptions(
        catalogRows(snapshot),
        metadata,
        options.confirmed?.() ?? [],
      );
      const counted = await withItemCounts(entries, stop);
      if (stop()) throw Error("Journal source read cancelled");
      return createJournalView(snapshot, counted, incomplete, recommendations);
    },
  };
}
