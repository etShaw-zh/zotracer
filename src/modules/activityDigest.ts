import { collectionClause } from "./collectionScope";
/**
 * The rows the title-bar popover shows beyond the three headline numbers:
 * the latest articles with their activity mix, the per-day series behind the
 * heatmap and trend chart, and the collections those articles come from.
 *
 * Kept apart from `activitySummary` because these run only when the popover
 * opens, while the pill's numbers refresh every 30 seconds.
 */

import { shiftDay, dayKey } from "./activitySummary";
import type { DayCount, Queryable } from "./activitySummary";
import {
  effectiveReadingRows,
  type ReadingSessionRow,
} from "./readingSessions";

export type ActivityCategory =
  | "reading"
  | "annotations"
  | "notes"
  | "attachments"
  | "library";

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
  /** Feed-library ids to omit, matching the dashboard All scope. */
  excludedItems?: string;
  excludeLibraryIDs?: number[];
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
  if (row.subjectType === "attachment") return "attachments";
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
  const historySince = `${dayKey(shiftDay(now, -(historyDays - 1)))} 00:00:00`;
  const excluded = [
    ...new Set(
      (options.excludeLibraryIDs || []).filter(
        (id) => Number.isSafeInteger(id) && id > 0,
      ),
    ),
  ];
  const feed = excluded.length
    ? ` AND (
      COALESCE(p.library_id, s.library_id) IS NULL
      OR COALESCE(p.library_id, s.library_id) NOT IN (${excluded.map(() => "?").join(",")})
    )`
    : "";
  const params: unknown[] = [historySince, ...excluded];
  const rows = (await db.queryAsync(
    `SELECT a.id, a.timestamp, a.source_type AS sourceType,
      a.source_event AS sourceEvent, a.attachment_id AS attachmentId,
      a.article_id AS articleId, s.item_type AS subject_type,
      p.title AS title, p.collection_ids AS ids,
      COALESCE(p.library_id, s.library_id) AS library_id
    FROM activities a
    LEFT JOIN items p ON p.id=a.article_id
    LEFT JOIN items s ON s.id=a.subject_item_id
    WHERE a.visible=1 AND a.timestamp>=?${feed}${collectionClause(options.excludedItems, params)}
    ORDER BY a.timestamp DESC,a.id DESC`,
    params,
  )) as unknown as Array<
    ReadingSessionRow & {
      subject_type?: string | null;
      title?: string | null;
      ids?: string | null;
      library_id?: number | null;
    }
  >;

  const events = effectiveReadingRows(rows);
  const days = new Map<string, number>();
  const byArticle = new Map<
    number,
    {
      title: string | null;
      total: number;
      last: string;
      types: Map<ActivityCategory, number>;
    }
  >();
  const collectionCounts = new Map<
    number,
    { ids: string | null; count: number }
  >();

  for (const row of events) {
    const day = String(row.timestamp || "").slice(0, 10);
    if (day) days.set(day, (days.get(day) || 0) + 1);
    const articleId = Number(row.articleId);
    if (!Number.isInteger(articleId) || articleId <= 0) continue;
    let article = byArticle.get(articleId);
    if (!article) {
      article = {
        title: text(row.title),
        total: 0,
        last: "",
        types: new Map(),
      };
      byArticle.set(articleId, article);
    }
    article.total++;
    if (row.timestamp > article.last) article.last = row.timestamp;
    const category = categoryOf({
      subjectType: asText(row.subject_type),
      sourceType: asText(row.sourceType),
    });
    article.types.set(category, (article.types.get(category) || 0) + 1);
    if (row.timestamp >= since) {
      const entry = collectionCounts.get(articleId) || {
        ids: asText(row.ids),
        count: 0,
      };
      entry.count++;
      collectionCounts.set(articleId, entry);
    }
  }

  const recent: ArticleActivity[] = [...byArticle.entries()]
    .sort((a, b) => b[1].last.localeCompare(a[1].last) || b[0] - a[0])
    .slice(0, recentLimit)
    .map(([articleId, article]) => ({
      articleId,
      title: article.title,
      total: article.total,
      types: [...article.types.entries()]
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
    }));

  const ranked = rankCollections(
    [...collectionCounts.values()],
    collectionLimit,
  );

  return {
    recent,
    collections: ranked.collections,
    days: [...days.entries()]
      .map(([day, count]) => ({ day, count }))
      .sort((a, b) => b.day.localeCompare(a.day)),
    collectionTotal: ranked.total,
  };
}
