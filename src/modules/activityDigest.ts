/**
 * The rows the title-bar popover shows beyond the three headline numbers:
 * the latest articles with their activity mix, the per-day series behind the
 * heatmap and trend chart, and the collections those articles come from.
 *
 * Kept apart from `activitySummary` because these run only when the popover
 * opens, while the pill's numbers refresh every 30 seconds.
 */

import { readDayCounts, shiftDay, dayKey } from "./activitySummary";
import type { DayCount, Queryable } from "./activitySummary";

export type ActivityCategory = "reading" | "annotations" | "notes" | "library";

export interface ArticleActivity {
  articleId: number;
  /** Article title when the library still has one. */
  title: string | null;
  total: number;
  types: Array<{ category: ActivityCategory; count: number }>;
}

export interface CollectionActivity {
  /** Zotero collection id; the caller resolves the display name. */
  id: string;
  count: number;
  /** Resolved by the caller once the id is folded into its root. */
  name?: string;
}

export interface ActivityDigest {
  recent: ArticleActivity[];
  collections: CollectionActivity[];
  /** Day totals, newest first, enough history for every trend window. */
  days: DayCount[];
  /** Activities on articles inside the collection window. */
  collectionTotal: number;
}

export interface DigestOptions {
  /** How many articles the "recent" block lists. */
  recentLimit?: number;
  /** How many collections the ranking keeps. */
  collectionLimit?: number;
  /** How far back the collection ranking looks. */
  collectionDays?: number;
  /** How much day history to bring back for the charts. */
  historyDays?: number;
}

/**
 * Same four buckets the dashboard groups by, so the popover and the dashboard
 * never describe the same record differently.
 */
export function categoryOf(row: {
  subjectType?: string | null;
  sourceType?: string | null;
}): ActivityCategory {
  if (row.subjectType === "annotation") return "annotations";
  if (row.subjectType === "note") return "notes";
  if (row.sourceType === "file" || row.sourceType === "tab") return "reading";
  return "library";
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Nullable string for the category helper. */
function asText(value: unknown) {
  return typeof value === "string" ? value : null;
}

/** `items.collection_ids` is a JSON array snapshot; tolerate anything else. */
export function parseCollectionIds(value: unknown): string[] {
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((id) => String(id))
      .filter((id) => id && id !== "null" && id !== "undefined");
  } catch {
    return [];
  }
}

/**
 * Fold every collection into its top-level ancestor, so the ranking answers
 * "which part of the library" instead of "which leaf folder". A collection
 * that no longer resolves stays on its own id.
 */
export function rollupByRoot(
  collections: CollectionActivity[],
  rootOf: (id: string) => string,
  limit: number,
): CollectionActivity[] {
  const counts = new Map<string, number>();
  for (const collection of collections) {
    const root = rootOf(collection.id) || collection.id;
    counts.set(root, (counts.get(root) ?? 0) + collection.count);
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** Fold per-article counts into a collection ranking. */
export function rankCollections(
  rows: Array<{ ids: string | null; count: number }>,
  limit: number,
): { collections: CollectionActivity[]; total: number } {
  const counts = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    const count = Number(row.count) || 0;
    if (count <= 0) continue;
    total += count;
    for (const id of parseCollectionIds(row.ids))
      counts.set(id, (counts.get(id) ?? 0) + count);
  }
  const collections = [...counts.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
    .slice(0, limit);
  return { collections, total };
}

export async function readActivityDigest(
  db: Queryable,
  now: Date = new Date(),
  options: DigestOptions = {},
): Promise<ActivityDigest> {
  const recentLimit = options.recentLimit ?? 3;
  // Kept generous: the caller folds leaves into their root before ranking.
  const collectionLimit = options.collectionLimit ?? 200;
  const collectionDays = options.collectionDays ?? 365;
  const historyDays = options.historyDays ?? 2000;
  const since = `${dayKey(shiftDay(now, -(collectionDays - 1)))} 00:00:00`;

  const [recentRows, collectionRows, days] = await Promise.all([
    db.queryAsync(
      `SELECT a.article_id AS id,p.title AS title,COUNT(*) AS count
       FROM activities a JOIN items p ON p.id=a.article_id
       WHERE a.visible=1 AND a.article_id IS NOT NULL
       GROUP BY a.article_id
       ORDER BY MAX(a.timestamp) DESC,a.article_id DESC
       LIMIT ?`,
      [recentLimit],
    ),
    db.queryAsync(
      `SELECT p.collection_ids AS ids,COUNT(*) AS count
       FROM activities a JOIN items p ON p.id=a.article_id
       WHERE a.visible=1 AND a.article_id IS NOT NULL AND a.timestamp>=?
       GROUP BY a.article_id`,
      [since],
    ),
    readDayCounts(db, historyDays),
  ]);

  const ids = (recentRows || [])
    .map((row) => Number(row.id))
    .filter((id: number) => Number.isInteger(id) && id > 0);

  let typeRows: Array<Record<string, unknown>> = [];
  if (ids.length) {
    typeRows = await db.queryAsync(
      `SELECT a.article_id AS id,a.source_type AS source_type,s.item_type AS subject_type,COUNT(*) AS count
       FROM activities a LEFT JOIN items s ON s.id=a.subject_item_id
       WHERE a.visible=1 AND a.article_id IN (${ids.map(() => "?").join(",")})
       GROUP BY a.article_id,a.source_type,s.item_type`,
      ids,
    );
  }

  const byArticle = new Map<number, Map<ActivityCategory, number>>();
  for (const row of typeRows || []) {
    const id = Number(row.id);
    const category = categoryOf({
      subjectType: asText(row.subject_type),
      sourceType: asText(row.source_type),
    });
    const buckets = byArticle.get(id) ?? new Map<ActivityCategory, number>();
    buckets.set(
      category,
      (buckets.get(category) ?? 0) + (Number(row.count) || 0),
    );
    byArticle.set(id, buckets);
  }

  const recent: ArticleActivity[] = (recentRows || []).map((row) => {
    const articleId = Number(row.id);
    const buckets = byArticle.get(articleId);
    const types = buckets
      ? [...buckets.entries()]
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count)
      : [];
    return {
      articleId,
      title: text(row.title),
      total: Number(row.count) || 0,
      types,
    };
  });

  const ranked = rankCollections(
    (collectionRows || []).map((row) => ({
      ids: asText(row.ids),
      count: Number(row.count) || 0,
    })),
    collectionLimit,
  );

  return {
    recent,
    collections: ranked.collections,
    days,
    collectionTotal: ranked.total,
  };
}
