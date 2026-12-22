import { COLLECTION_PREF, excludedItemKeys } from "./collectionScope";
import { timestampText } from "./db/model";
import type { Connection } from "./db/types";
import { normalizeText, qualifiesForRecommendation } from "./journalFilters";
import { doiValue } from "./radarEngine";
import type { JournalEntry, JournalSnapshot } from "./registryTypes";

const preference =
  "extensions.zotero.zotracer.dashboard.journalRecommendations";
export type JournalCounts = { collected: number; read: number };
export type JournalRecommendations = {
  state: "ready" | "empty" | "disabled" | "error";
  counts: ReadonlyMap<string, Readonly<JournalCounts>>;
};
function empty(state: JournalRecommendations["state"]): JournalRecommendations {
  return { state, counts: new Map() };
}

// Only this query uses the plugin connection. The live library, not historical
// activity rows, determines which articles still belong to the user.
export async function readJournalKeys(
  db: Pick<Connection, "queryAsync">,
  libraryId: number,
  from: string,
  to: string,
  keys?: ReadonlySet<string>,
) {
  const params: (string | number)[] = [libraryId, from, to];
  if (keys)
    params.push(
      JSON.stringify(
        Array.from(keys, (key) => "library:" + libraryId + ":key:" + key),
      ),
    );
  const rows = await db.queryAsync(
    `SELECT DISTINCT p.zotero_key AS articleKey
     FROM activities a JOIN items p ON p.id=a.article_id
     JOIN items s ON s.id=a.subject_item_id
     WHERE p.library_id=? AND s.library_id=p.library_id
       AND a.visible=1 AND a.timestamp>=? AND a.timestamp<=?
       ${keys ? "AND p.identity_key IN (SELECT value FROM json_each(?))" : ""}
       AND p.deleted_at IS NULL AND p.trashed_at IS NULL
       AND s.deleted_at IS NULL AND s.trashed_at IS NULL
       AND json_extract(a.details_json,'$.excludedReason') IS NULL
       AND coalesce(json_extract(a.details_json,'$.attribution'),'personal')='personal'
       AND ((a.source_type='file' AND a.source_event IN ('open','pageChange'))
         OR (a.source_type='tab' AND a.source_event='select')
         OR (a.source_type='chartero' AND json_extract(a.details_json,'$.attribution')='personal')
         OR (a.legacy_id IS NOT NULL AND a.source_type IN ('unknown','file','tab')
           AND a.event_type IN ('open_file','select_tab','pageChange_file')))
       AND NOT EXISTS (SELECT 1 FROM items f WHERE f.id IN (s.parent_item_id,a.attachment_id)
         AND (f.deleted_at IS NOT NULL OR f.trashed_at IS NOT NULL OR f.library_id IS NOT p.library_id))`,
    params,
  );
  return new Set<string>(rows.map((row) => row.articleKey));
}

function identifiers(raw: string) {
  const text = raw.normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-");
  return (text.match(/\b\d{4}-?\d{3}[\dXx]\b/g) ?? [])
    .map((value) => value.replace("-", "").toUpperCase())
    .filter(
      (value) =>
        value !== "00000000" &&
        [...value].reduce(
          (sum, digit, index) =>
            sum + (digit === "X" ? 10 : Number(digit)) * (8 - index),
          0,
        ) %
          11 ===
          0,
    );
}

function journalMatcher(entries: readonly JournalEntry[]) {
  const names = new Map<string, string | null>();
  const numbers = new Map<string, string | null>();
  function add(index: typeof names, value: string, id: string) {
    if (value)
      index.set(value, index.has(value) && index.get(value) !== id ? null : id);
  }
  for (const journal of entries) {
    // A reviewed catalog record links its print and electronic numbers. Never
    // infer additional ISSN-L links from co-occurrence in the user's library.
    for (const number of identifiers([journal.issn, journal.eissn].join(" ")))
      add(numbers, number, journal.journalId);
    for (const name of [journal.title, ...(journal.aliases ?? [])])
      add(names, normalizeText(name), journal.journalId);
  }
  return (issn: string, name: string) => {
    const ids = identifiers(issn);
    if (!ids.length)
      return {
        identified: false,
        id: names.get(normalizeText(name)) ?? undefined,
      };
    const id = numbers.get(ids[0]);
    return {
      identified: true,
      id: id && ids.every((value) => numbers.get(value) === id) ? id : null,
    };
  };
}

type ReadKeys = (
  libraryId: number,
  from: string,
  to: string,
  keys?: ReadonlySet<string>,
) => Promise<Set<string>>;

// Query strings and fragments belong to the resolver URL. In a bare DOI
// those same characters can be part of the suffix.
function articleDoi(raw: string | null) {
  if (!raw) return "";
  const resolver = raw.trim().match(/^https?:\/\/(?:dx\.)?doi\.org\/([^?#]*)/i);
  if (!resolver) return doiValue(raw);
  try {
    const path = decodeURIComponent(resolver[1]);
    return /^10\./.test(path) ? doiValue(path) : "";
  } catch {
    return "";
  }
}

type Paper = { journalId: string };
type Holdings = {
  byKey: Map<string, Paper>;
  collected: Map<string, number>;
};

async function indexLibrary(
  entries: readonly JournalEntry[],
  libraryId: number,
  cancelled: () => boolean,
): Promise<Holdings | undefined> {
  const match = journalMatcher(entries);
  const excluded = new Set<string>(
    JSON.parse((await excludedItemKeys()) || "[]"),
  );
  const byKey = new Map<string, Paper>();
  const collected = new Map<string, number>();
  function include(journalId: string, keys: string[]) {
    const paper = { journalId };
    for (const key of keys) byKey.set(key, paper);
    collected.set(journalId, (collected.get(journalId) ?? 0) + 1);
  }
  // Discard DOI and matching evidence after resolving duplicates across
  // batches. Only matched keys and their shared paper identity stay in memory.
  const copies = new Map<
    string,
    ReturnType<typeof match> & { keys: string[] }
  >();
  const batch = 1000;
  let after = "";
  while (!cancelled()) {
    const rows = await Zotero.DB.queryAsync(
      `SELECT i.key AS itemKey,
        max(CASE WHEN f.fieldName='DOI' THEN v.value END) AS doi,
        max(CASE WHEN f.fieldName='publicationTitle' THEN v.value END) AS journalName,
        group_concat(CASE WHEN f.fieldName IN ('ISSN','eISSN') THEN v.value END,' ') AS issn
       FROM items i JOIN itemTypes t ON i.itemTypeID=t.itemTypeID
       JOIN itemData d ON d.itemID=i.itemID
       JOIN fields f ON f.fieldID=d.fieldID
       JOIN itemDataValues v ON v.valueID=d.valueID
       LEFT JOIN deletedItems x ON x.itemID=i.itemID
       LEFT JOIN feedItems feed ON feed.itemID=i.itemID
       WHERE i.libraryID=? AND i.key>? AND t.typeName='journalArticle'
         AND x.itemID IS NULL AND feed.itemID IS NULL
         AND f.fieldName IN ('DOI','publicationTitle','ISSN','eISSN')
       GROUP BY i.key ORDER BY i.key LIMIT ?`,
      [libraryId, after, batch],
    );
    if (cancelled()) return;
    if (!Array.isArray(rows)) throw Error("Journal metadata unavailable");
    for (const row of rows) {
      const key = row.itemKey;
      const identity = "library:" + libraryId + ":key:" + key;
      if (!key || excluded.has(identity)) continue;
      const doi = articleDoi(row.doi);
      const evidence = match(row.issn || "", row.journalName || "");
      if (!doi) {
        if (evidence.id) include(evidence.id, [key]);
        continue;
      }
      const previous = copies.get(doi);
      if (!previous) {
        copies.set(doi, { ...evidence, keys: [key] });
        continue;
      }
      previous.keys.push(key);
      // Resolve evidence for the entire paper independent of key order.
      // A valid but conflicting/unmapped ISSN blocks weaker name matches.
      if (evidence.identified !== previous.identified) {
        if (evidence.identified) Object.assign(previous, evidence);
      } else if (previous.id === undefined) previous.id = evidence.id;
      else if (evidence.id !== undefined && evidence.id !== previous.id)
        previous.id = null;
    }
    if (rows.length < batch) break;
    after = rows[rows.length - 1].itemKey;
  }
  for (const { id, keys } of copies.values()) if (id) include(id, keys);
  return { byKey, collected };
}

function summarize(
  index: Holdings,
  recent: Set<string>,
  seen: Set<Paper>,
): JournalRecommendations {
  const counts = new Map<string, JournalCounts>();
  for (const [id, collected] of index.collected)
    counts.set(id, { collected, read: 0 });
  for (const key of recent) {
    const paper = index.byKey.get(key);
    if (paper) seen.add(paper);
  }
  for (const paper of seen) counts.get(paper.journalId)!.read++;
  return {
    state: [...counts.values()].some(qualifiesForRecommendation)
      ? "ready"
      : "empty",
    counts,
  };
}

type Reading = {
  from: string;
  state: "loading" | "ready" | "error";
  seen: Set<Paper>;
  changed: Set<string>;
  result: Promise<JournalRecommendations>;
};
type Cache = {
  key: string;
  loading: Promise<Holdings | undefined>;
  index?: Holdings;
  reading?: Reading;
};
export type RecommendationListener = (state?: "disabled") => void;

// The library index and the rolling reading window have different lifetimes.
// Both are private to this service, shared across windows and never persisted.
export function createJournalRecommendations(
  readKeys: ReadKeys,
  now = Date.now,
) {
  let cache: Cache | undefined;
  const listeners = new Set<RecommendationListener>();
  const observers: symbol[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let midnight: ReturnType<typeof setTimeout> | undefined;
  const disabled = () => Zotero.Prefs.get(preference, true) === false;
  function notify() {
    const state = disabled() ? "disabled" : undefined;
    for (const listener of listeners) listener(state);
  }
  function reset() {
    cache = undefined;
    clearTimeout(timer);
    notify();
  }
  function changed() {
    if (!listeners.size) return;
    clearTimeout(timer);
    timer = setTimeout(notify, 350);
  }
  function invalidate() {
    if (!cache) return;
    cache = undefined;
    changed();
  }
  function invalidateReading(key?: string) {
    // A scan that hasn't reached the history query will see the new write.
    if (!cache?.reading) return;
    if (key) {
      const paper = cache.index?.byKey.get(key);
      if (
        !paper ||
        cache.reading.seen.has(paper) ||
        cache.reading.changed.has(key)
      )
        return;
      cache.reading.changed.add(key);
    } else cache.reading = undefined;
    changed();
  }
  function libraryChanged(
    event: string,
    type: string,
    ids: (string | number)[],
  ) {
    if (!cache) return;
    if (type === "collection" || type === "collection-item") {
      const scope = Zotero.Prefs.get(COLLECTION_PREF, true);
      if (scope && scope !== "[]") invalidate();
      return;
    }
    if (
      type !== "item" ||
      ["redraw", "refresh", "index", "download"].includes(event)
    )
      return;
    // Consult only cached objects. Missing/deleted items and regular item
    // type changes may remove an article that used to be in the index.
    for (const id of ids) {
      try {
        const item = Zotero.Items.get(Number(id));
        if (item) {
          if (item.libraryID !== Zotero.Libraries.userLibraryID) continue;
          if (item.isAnnotation() || item.isNote()) continue;
          if (item.isAttachment()) {
            if (event !== "add") invalidateReading();
            continue;
          }
        }
      } catch {
        // Unloaded objects cannot safely be classified.
      }
      invalidate();
      return;
    }
  }
  function schedule() {
    clearTimeout(midnight);
    if (!listeners.size) return;
    const time = now();
    const next = new Date(time);
    next.setHours(24, 0, 0, 0);
    midnight = setTimeout(() => {
      invalidateReading();
      schedule();
    }, +next - time);
  }
  function readingWindow(
    index: Holdings,
    libraryId: number,
    previous?: Reading,
  ): Reading {
    const time = now();
    const first = new Date(time);
    first.setHours(0, 0, 0, 0);
    first.setDate(first.getDate() - 89);
    const from = timestampText(+first);
    if (
      previous?.from === from &&
      previous.state !== "error" &&
      !previous.changed.size
    )
      return previous;
    // Recheck appended events with the same SQL eligibility predicate.
    // A new day, import or deletion requires the full 90-day window.
    const incremental = previous?.from === from && previous.state === "ready";
    const seen = incremental ? previous.seen : new Set<Paper>();
    const result = readKeys(
      libraryId,
      from,
      timestampText(time),
      incremental ? previous.changed : undefined,
    )
      .then((recent) => summarize(index, recent, seen))
      .catch(() => empty("error"));
    return { from, seen, result, state: "loading", changed: new Set() };
  }
  async function read(
    snapshot: JournalSnapshot,
  ): Promise<JournalRecommendations> {
    if (!observers.length && Zotero.Prefs.registerObserver)
      for (const pref of [preference, COLLECTION_PREF])
        observers.push(Zotero.Prefs.registerObserver(pref, reset, true));
    if (disabled()) {
      cache = undefined;
      return empty("disabled");
    }
    if (snapshot.origin === "none" || !snapshot.entries.length)
      return empty("empty");
    const libraryId = Zotero.Libraries.userLibraryID;
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0)
      return empty("error");
    const key = JSON.stringify([
      libraryId,
      Zotero.Prefs.get(COLLECTION_PREF, true),
      snapshot.entries.map(({ journalId, title, aliases, issn, eissn }) => [
        journalId,
        title,
        aliases,
        issn,
        eissn,
      ]),
    ]);
    if (cache?.key !== key) {
      const loading: Cache["loading"] = indexLibrary(
        snapshot.entries,
        libraryId,
        () => cache?.loading !== loading,
      );
      cache = { key, loading };
    }
    const current = cache;
    try {
      const index = current.index ?? (await current.loading);
      if (index) current.index = index;
      // An append during a read supersedes the activity window alone.
      // All waiters observe the same failure. A later open may retry it.
      while (index && cache === current) {
        const reading = readingWindow(index, libraryId, current.reading);
        current.reading = reading;
        const result = await reading.result;
        reading.state = result.state === "error" ? "error" : "ready";
        if (
          cache === current &&
          reading === current.reading &&
          !reading.changed.size
        )
          return result;
      }
    } catch {
      if (cache === current) cache = undefined;
      return empty(disabled() ? "disabled" : "error");
    }
    return empty(disabled() ? "disabled" : "empty");
  }
  return {
    read,
    invalidate,
    invalidateReading,
    libraryChanged,
    onChange(listener: RecommendationListener) {
      listeners.add(listener);
      schedule();
      return () => {
        listeners.delete(listener);
        schedule();
      };
    },
    stop() {
      cache = undefined;
      listeners.clear();
      clearTimeout(timer);
      clearTimeout(midnight);
      for (const observer of observers.splice(0))
        Zotero.Prefs.unregisterObserver(observer);
    },
  };
}
