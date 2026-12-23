import { COLLECTION_PREF, excludedItemKeys } from "./collectionScope";
import { timestampText } from "./db/model";
import type { Connection } from "./db/types";
import { normalizeText, qualifiesForRecommendation } from "./journalFilters";
import { doiValue } from "./feeds/doi";
import type { JournalEntry, JournalSnapshot } from "./registryTypes";

const preference =
  "extensions.zotero.zotracer.dashboard.journalRecommendations";
export type JournalCounts = { collected: number; read: number };
type LocalJournal = Readonly<{ title: string; issn?: string }>;
type UnlistedRecommendation = LocalJournal & Readonly<JournalCounts>;
export type JournalRecommendations = {
  state: "ready" | "empty" | "disabled" | "error";
  counts: ReadonlyMap<string, Readonly<JournalCounts>>;
  unlisted?: readonly UnlistedRecommendation[];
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

// Catalog IDs remain separate from local identities, which have no feed.
type Journal = string | LocalJournal;
const strength = { local: 0, catalog: 1, issn: 2 };
type Evidence = {
  basis: keyof typeof strength;
  id: string | (LocalJournal & { pair?: string }) | null | undefined;
};
type Copies = Evidence & { keys: string[]; names?: string[] };

function addUnique<T>(index: Map<string, T | null>, value: string, id: T) {
  if (value)
    index.set(value, index.has(value) && index.get(value) !== id ? null : id);
}

// Publication titles occasionally contain pasted feed URLs or credentials.
// Reject obvious non-titles before they can enter a community suggestion.
function suggestibleTitle(title: string) {
  return (
    !!title &&
    !/:\/\/|\bwww\.|\S@[^@\s]+\.|\b(?:mailto:|10\.\d{4,9}\/)/i.test(title) &&
    !/(?:^|\s)(?:[a-z]:[\\/]|[\\/]\S|[\w.-]+\.[a-z]{2,}\/)/i.test(title) &&
    !/(?:token|api[_-]?key|auth|password|secret|signature)\s*[:=]|\bbearer\s+\S|\b(?:gh[pousr]_|github_pat_|sk-)[\w-]{10,}/i.test(
      title,
    )
  );
}

function journalMatcher(entries: readonly JournalEntry[]) {
  const names = new Map<string, string | null>();
  const numbers = new Map<string, string | null>();
  for (const journal of entries) {
    // A reviewed catalog record links its print and electronic numbers. Never
    // infer additional ISSN-L links from co-occurrence in the user's library.
    for (const number of identifiers([journal.issn, journal.eissn].join(" ")))
      addUnique(numbers, number, journal.journalId);
    for (const name of [journal.title, ...(journal.aliases ?? [])])
      addUnique(names, normalizeText(name), journal.journalId);
  }
  return (issn: string, name: string): Evidence => {
    const ids = [...new Set(identifiers(issn))];
    const label = normalizeText(name);
    if (!ids.length) {
      const known = names.get(label);
      if (known) return { basis: "catalog", id: known };
      return {
        basis: "local",
        id:
          names.has(label) || !suggestibleTitle(name)
            ? undefined
            : { title: name },
      };
    }
    const id = numbers.get(ids[0]);
    if (id && ids.every((value) => numbers.get(value) === id))
      return { basis: "issn", id };
    // Mixed identifiers and conflicts with a catalog title or alias are
    // ambiguous, not evidence of a missing journal.
    if (
      !suggestibleTitle(name) ||
      names.has(label) ||
      ids.some((id) => numbers.has(id))
    )
      return { basis: "issn", id: null };
    if (ids.length > 1)
      return {
        basis: "issn",
        id: { title: name, pair: ids.sort().join(" ") },
      };
    const value = ids[0];
    return {
      basis: "issn",
      id: {
        title: name,
        issn: value.slice(0, 4) + "-" + value.slice(4),
      },
    };
  };
}

function sameJournal(a: Evidence["id"], b: Evidence["id"]) {
  if (!a || !b || typeof a === "string" || typeof b === "string")
    return a === b;
  return a.issn || b.issn
    ? a.issn === b.issn
    : a.pair === b.pair && normalizeText(a.title) === normalizeText(b.title);
}

// Resolve names only after folding DOI copies. A rejected copy must not
// supply the display name of another journal or make a name ambiguous.
function localIdentities(papers: Iterable<Copies>) {
  const numbers = new Map<string, LocalJournal>();
  const names = new Map<string, LocalJournal | null>();
  const pairs = new Map<string, string | null>();
  for (const { id, names: observed } of papers) {
    if (!id) continue;
    if (typeof id === "string") {
      // A local abbreviation for a known journal is not a verified alias.
      // Block title-only suggestions without adding it to catalog matches.
      for (const name of observed ?? []) names.set(name, null);
      continue;
    }
    if (id.pair) addUnique(pairs, normalizeText(id.title), id.pair);
    if (!id.issn) continue;
    const journal = numbers.get(id.issn) ?? id;
    numbers.set(id.issn, journal);
    addUnique(names, normalizeText(id.title), journal);
  }
  // Multiple numbers are only a consistency check on a full title, never
  // an alias map. Do not select either number to prefill a suggestion.
  for (const [name, pair] of pairs) {
    const single = names.get(name);
    if (!pair || (single?.issn && !pair.includes(single.issn.replace("-", ""))))
      names.set(name, null);
    else if (single?.issn) numbers.set(single.issn, { title: single.title });
  }
  return (id: Journal) => {
    if (typeof id === "string") return id;
    if (id.issn) return numbers.get(id.issn);
    const name = normalizeText(id.title);
    if (!names.has(name)) names.set(name, { title: id.title });
    const match = names.get(name);
    return match?.issn ? numbers.get(match.issn) : match;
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

type Paper = { journal: Journal };
type Holdings = {
  byKey: Map<string, Paper>;
  collected: Map<Journal, number>;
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
  const copies = new Map<string, Copies>();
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
      const group = articleDoi(row.doi) || "item:" + key;
      const title = (row.journalName || "")
        .normalize("NFKC")
        .trim()
        .replace(/\s+/g, " ");
      const evidence = match(row.issn || "", title);
      const previous = copies.get(group) ?? { ...evidence, keys: [] };
      if (title && evidence.basis !== "catalog")
        (previous.names ??= []).push(normalizeText(title));
      previous.keys.push(key);
      if (previous.keys.length === 1) {
        copies.set(group, previous);
        continue;
      }
      // Resolve evidence for the entire paper independent of key order.
      // A valid ISSN outranks a catalog name, which outranks local names.
      if (evidence.basis !== previous.basis) {
        if (strength[evidence.basis] > strength[previous.basis])
          Object.assign(previous, evidence);
      } else if (previous.id === undefined) previous.id = evidence.id;
      else if (
        evidence.id !== undefined &&
        !sameJournal(evidence.id, previous.id)
      )
        previous.id = null;
    }
    if (rows.length < batch) break;
    after = rows[rows.length - 1].itemKey;
  }
  const byKey = new Map<string, Paper>();
  const collected = new Map<Journal, number>();
  const resolve = localIdentities(copies.values());
  for (const { id, keys } of copies.values()) {
    const journal = id && resolve(id);
    if (!journal) continue;
    const paper = { journal };
    for (const key of keys) byKey.set(key, paper);
    collected.set(journal, (collected.get(journal) ?? 0) + 1);
  }
  return { byKey, collected };
}

function summarize(
  index: Holdings,
  recent: Set<string>,
  seen: Set<Paper>,
): JournalRecommendations {
  for (const key of recent) {
    const paper = index.byKey.get(key);
    if (paper) seen.add(paper);
  }
  const reads = new Map<Journal, number>();
  for (const { journal } of seen)
    reads.set(journal, (reads.get(journal) ?? 0) + 1);
  const counts = new Map<string, JournalCounts>();
  const unlisted: UnlistedRecommendation[] = [];
  for (const [journal, collected] of index.collected) {
    const activity = { collected, read: reads.get(journal) ?? 0 };
    if (typeof journal === "string") counts.set(journal, activity);
    else if (qualifiesForRecommendation(activity))
      unlisted.push({ ...journal, ...activity });
  }
  return {
    state:
      unlisted.length || [...counts.values()].some(qualifiesForRecommendation)
        ? "ready"
        : "empty",
    counts,
    ...(unlisted.length ? { unlisted } : {}),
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
    if (snapshot.origin === "none") return empty("empty");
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
