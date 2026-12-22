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
) {
  const rows = await db.queryAsync(
    `SELECT DISTINCT p.zotero_key AS articleKey
     FROM activities a JOIN items p ON p.id=a.article_id
     JOIN items s ON s.id=a.subject_item_id
     WHERE p.library_id=? AND s.library_id=p.library_id
       AND a.visible=1 AND a.timestamp>=? AND a.timestamp<=?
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
    [libraryId, from, to],
  );
  return new Set<string>(rows.map((row) => row.articleKey));
}

function identifiers(raw: string) {
  return (raw.match(/\b\d{4}-?\d{3}[\dXx]\b/g) ?? [])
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
    if (!ids.length) return names.get(normalizeText(name)) ?? undefined;
    const id = numbers.get(ids[0]);
    return id && ids.every((value) => numbers.get(value) === id) ? id : null;
  };
}

type ReadKeys = (
  libraryId: number,
  from: string,
  to: string,
) => Promise<Set<string>>;
async function aggregate(
  entries: readonly JournalEntry[],
  libraryId: number,
  from: string,
  to: string,
  readKeys: ReadKeys,
  cancelled: () => boolean,
): Promise<JournalRecommendations> {
  const match = journalMatcher(entries);
  const excluded = new Set<string>(
    JSON.parse((await excludedItemKeys()) || "[]"),
  );
  if (cancelled()) return empty("disabled");
  const recent = await readKeys(libraryId, from, to);
  const articles = new Map<
    string,
    { id: string | null | undefined; read: boolean }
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
    if (cancelled()) return empty("disabled");
    if (!Array.isArray(rows)) throw Error("Journal metadata unavailable");
    for (const row of rows) {
      const key = row.itemKey;
      const identity = "library:" + libraryId + ":key:" + key;
      if (!key || excluded.has(identity)) continue;
      const doi = doiValue(row.doi);
      const paper = doi ? "doi:" + doi : identity;
      const id = match(row.issn || "", row.journalName || "");
      const previous = articles.get(paper);
      // A copy without metadata can supply the read. Contradictory identifiers
      // on copies of the same DOI cannot credit either journal.
      if (!previous) articles.set(paper, { id, read: recent.has(key) });
      else {
        if (previous.id === undefined) previous.id = id;
        else if (id !== undefined && previous.id !== id) previous.id = null;
        previous.read ||= recent.has(key);
      }
    }
    if (rows.length < batch) break;
    after = rows[rows.length - 1].itemKey;
  }
  const counts = new Map<string, JournalCounts>();
  for (const { id, read } of articles.values()) {
    if (!id) continue;
    const value = counts.get(id) ?? { collected: 0, read: 0 };
    value.collected++;
    if (read) value.read++;
    counts.set(id, value);
  }
  return {
    state: [...counts.values()].some(qualifiesForRecommendation)
      ? "ready"
      : "empty",
    counts,
  };
}

// Share only the aggregate across windows. Identity changes invalidate it,
// while source health, subscriptions and classification are handled by the view.
export function createJournalRecommendations(
  readKeys: ReadKeys,
  now = Date.now,
) {
  let cache:
    | { key: string; result: Promise<JournalRecommendations> }
    | undefined;
  const listeners = new Set<() => void>();
  const observers: symbol[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let midnight: ReturnType<typeof setTimeout> | undefined;
  function notify() {
    for (const listener of listeners) listener();
  }
  function reset() {
    cache = undefined;
    clearTimeout(timer);
    notify();
  }
  function invalidate() {
    if (!cache) return;
    cache = undefined;
    if (!listeners.size) return;
    // Coalesce item batches and bursts of page turns.
    clearTimeout(timer);
    timer = setTimeout(notify, 350);
  }
  function schedule() {
    clearTimeout(midnight);
    if (!listeners.size) return;
    const time = now();
    const next = new Date(time);
    next.setHours(24, 0, 0, 0);
    midnight = setTimeout(() => {
      reset();
      schedule();
    }, +next - time);
  }
  async function read(
    snapshot: JournalSnapshot,
  ): Promise<JournalRecommendations> {
    if (!observers.length && Zotero.Prefs.registerObserver)
      for (const pref of [preference, COLLECTION_PREF])
        observers.push(Zotero.Prefs.registerObserver(pref, reset, true));
    if (Zotero.Prefs.get(preference, true) === false) {
      cache = undefined;
      return empty("disabled");
    }
    if (snapshot.origin === "none" || !snapshot.entries.length)
      return empty("empty");
    const libraryId = Zotero.Libraries.userLibraryID;
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0)
      return empty("error");
    const time = now();
    const first = new Date(time);
    first.setHours(0, 0, 0, 0);
    first.setDate(first.getDate() - 89);
    const from = timestampText(+first);
    const key = JSON.stringify([
      libraryId,
      from,
      Zotero.Prefs.get(COLLECTION_PREF, true),
      snapshot.entries.map(({ journalId, title, aliases, issn, eissn }) => [
        journalId,
        title,
        aliases,
        issn,
        eissn,
      ]),
    ]);
    if (cache?.key === key) return cache.result;
    const result: Promise<JournalRecommendations> = aggregate(
      snapshot.entries,
      libraryId,
      from,
      timestampText(time),
      readKeys,
      () => cache?.result !== result,
    )
      .then((value) => {
        if (cache?.result === result) return value;
        // An item change also supersedes in-flight reads. Only opting out
        // should cancel the user's recommendation filter during a rescan.
        return empty(
          Zotero.Prefs.get(preference, true) === false ? "disabled" : "empty",
        );
      })
      .catch(() => {
        if (cache?.result === result) cache = undefined;
        return empty("error");
      });
    cache = { key, result };
    return result;
  }
  return {
    read,
    invalidate,
    onChange(listener: () => void) {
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
