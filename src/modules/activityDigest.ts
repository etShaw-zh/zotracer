/** Legacy digest of recent articles, daily activity and collection rankings. */
import { collectionClause } from "./collectionScope";
import { shiftDay } from "./activitySummary";
import type { DayCount, Queryable } from "./activitySummary";
import { activityTypeFor, timestampText } from "./db/model";
// @ts-ignore - shared dashboard ESM
import { category } from "../dashboard/model.mjs";
import {
  effectiveReadingRows,
  READING_SESSION_GAP_MS,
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
  /** Overlapping contributions for callers that resolve roots after querying. */
  sharedArticles?: Array<{ index: number; count: number }>;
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
  excludedItems?: string;
  /** Feed-library ids to omit, matching the dashboard All scope. */
  excludeLibraryIDs?: number[];
  /** How many articles the "recent" block lists. */
  recentLimit?: number;
  /** How many collections the ranking keeps. */
  collectionLimit?: number;
  /** Resolve roots before limiting the collection ranking. */
  rootOf?: (id: string) => string;
  /** How far back the collection ranking looks. */
  collectionDays?: number;
  /** How much day history to bring back for the charts. */
  historyDays?: number;
}

/** Older callers supply the source alone for file and tab reading events. */
export function categoryOf(row: {
  subjectType?: string | null;
  sourceType?: string | null;
  sourceEvent?: string | null;
  legacyActivityType?: string | null;
}): ActivityCategory {
  const itemType = row.subjectType ?? "";
  const type = row.sourceType ?? "";
  const event = row.sourceEvent ?? (type === "tab" ? "select" : "open");
  return category({
    itemType,
    activityType: activityTypeFor(type, event, itemType, row),
  });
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
  const seen = new Map<string, Set<number>>();
  for (const collection of collections) {
    const root = rootOf(collection.id) || collection.id;
    let contribution = collection.count;
    if (collection.sharedArticles) {
      const articles = seen.get(root) ?? new Set<number>();
      for (const { index, count } of collection.sharedArticles) {
        if (articles.has(index)) contribution -= count;
        articles.add(index);
      }
      seen.set(root, articles);
    }
    counts.set(root, (counts.get(root) ?? 0) + contribution);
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
  rootOf?: (id: string) => string,
): { collections: CollectionActivity[]; total: number } {
  const counts = new Map<string, CollectionActivity>();
  let total = 0;
  for (const [index, row] of rows.entries()) {
    const count = Number(row.count) || 0;
    if (count <= 0) continue;
    total += count;
    const branches = new Set(
      parseCollectionIds(row.ids).map((id) => rootOf?.(id) || id),
    );
    for (const id of branches) {
      const entry: CollectionActivity = counts.get(id) ?? { id, count: 0 };
      entry.count += count;
      if (branches.size > 1)
        (entry.sharedArticles ??= []).push({ index, count });
      counts.set(id, entry);
    }
  }
  const collections = [...counts.values()]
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
  const since = +shiftDay(now, 1 - collectionDays);
  const historyStart = +shiftDay(now, 1 - historyDays);
  const collectionSince = timestampText(since);
  const historySince = timestampText(historyStart);
  const until = timestampText(+now);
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
  const params: unknown[] = [
    timestampText(Math.min(since, historyStart) - READING_SESSION_GAP_MS),
    until,
    ...excluded,
  ];
  const rows = (await db.queryAsync(
    `SELECT a.id, a.timestamp, a.source_type AS sourceType,
      a.source_event AS sourceEvent, a.attachment_id AS attachmentId,
      a.article_id AS articleId,
      COALESCE(json_extract(a.details_json,'$.itemType'),s.item_type) AS subject_type,
      json_extract(a.details_json,'$.legacyActivityType') AS legacyActivityType,
      p.title AS title, p.collection_ids AS ids,
      COALESCE(p.library_id, s.library_id) AS library_id
    FROM activities a
    LEFT JOIN items p ON p.id=a.article_id
    LEFT JOIN items s ON s.id=a.subject_item_id
    WHERE a.visible=1 AND a.timestamp>=? AND a.timestamp<=?${feed}${collectionClause(options.excludedItems, params)}
    ORDER BY a.timestamp DESC,a.id DESC`,
    params,
  )) as unknown as Array<
    ReadingSessionRow & {
      subject_type?: string | null;
      legacyActivityType?: string | null;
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
    if (row.timestamp > until) continue;
    const articleId = Number(row.articleId);
    const hasArticle = Number.isInteger(articleId) && articleId > 0;
    if (hasArticle && row.timestamp >= collectionSince) {
      const entry = collectionCounts.get(articleId) || {
        ids: asText(row.ids),
        count: 0,
      };
      entry.count++;
      collectionCounts.set(articleId, entry);
    }
    if (row.timestamp < historySince) continue;
    const day = String(row.timestamp || "").slice(0, 10);
    if (day) days.set(day, (days.get(day) || 0) + 1);
    if (!hasArticle) continue;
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
      sourceEvent: row.sourceEvent,
      legacyActivityType: row.legacyActivityType,
    });
    article.types.set(category, (article.types.get(category) || 0) + 1);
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
    options.rootOf,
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
