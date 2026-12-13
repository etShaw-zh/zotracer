export interface RediscoverRow {
  articleKey?: string | null;
  libraryId?: number | null;
  articleTitle?: string | null;
  activityType?: string | null;
  annotationTitle?: string;
  annotationText?: string | null;
  annotationComment?: string | null;
  noteText?: string | null;
  timestamp?: string | null;
}

export type RediscoverReasonKind = "comment" | "annotations" | "notes";

export interface RediscoverReason {
  kind: RediscoverReasonKind;
  comments: number;
  annotations: number;
  notes: number;
  days: number;
  /** Whole months since the latest matching activity, at least 1. */
  months: number;
  /** Whole days since the latest matching activity, at least 1. */
  lastDays: number;
}

export interface RediscoverCandidate {
  articleKey: string;
  libraryID: number;
  title: string;
  excerpt: string;
  /** Transparent ranking score; higher means more worth revisiting. */
  score: number;
  reason: RediscoverReason;
}

export interface RediscoverWindow {
  /** Inclusive epoch-ms bounds of the window the rows came from. */
  from: number;
  to: number;
  /** Reference time for the "months ago" explanation. */
  now?: number;
  related?: ReadonlySet<string>;
}

/**
 * What makes an old item worth revisiting, in priority order: the reader's own
 * words, how much they marked up, how many separate days they came back, and
 * finally how recent it still is.
 */
const WEIGHT = {
  comment: 3,
  annotation: 2,
  note: 2,
  day: 1,
  recency: 2,
};
const MAX_DAYS = 7;

/**
 * Rows scanned when ranking reviews. Activities arrive newest first, so a very
 * active library truncates the oldest part of the window rather than the most
 * heavily annotated articles.
 */
export const REDISCOVER_SCAN_LIMIT = 2000;

const ANNOTATION = /_annotation$/;
const NOTE = /_note$/;

interface Bucket {
  articleKey: string;
  libraryID: number;
  title: string;
  annotations: number;
  notes: number;
  comments: number;
  days: Set<string>;
  latest: string;
  excerpt: string;
  excerptRank: number;
  excerptTime: string;
}

function clean(value: unknown): string {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The reader's own comment outranks the quoted text, which outranks a note. */
function excerptOf(row: RediscoverRow): { text: string; rank: number } {
  const title = clean(row.annotationTitle);
  const prefix = title ? "AI · " + title + " — " : "";
  const comment = clean(row.annotationComment);
  if (comment) return { text: prefix + comment, rank: 2 };
  const annotation = clean(row.annotationText);
  if (annotation) return { text: prefix + annotation, rank: 1 };
  const note = clean(row.noteText);
  if (note) return { text: note, rank: 0 };
  return { text: "", rank: -1 };
}

/** Stored timestamps are local `YYYY-MM-DD HH:MM:SS` text. */
function epoch(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(
    value,
  );
  if (!match) return NaN;
  return +new Date(
    +match[1],
    +match[2] - 1,
    +match[3],
    +match[4],
    +match[5],
    +match[6],
  );
}

function scoreOf(bucket: Bucket, window?: RediscoverWindow): number {
  let recency = 0;
  if (
    window &&
    Number.isFinite(window.from) &&
    Number.isFinite(window.to) &&
    window.to > window.from
  ) {
    const latest = epoch(bucket.latest);
    if (Number.isFinite(latest))
      recency = Math.min(
        1,
        Math.max(0, (latest - window.from) / (window.to - window.from)),
      );
  }
  const score =
    (window?.related?.has(bucket.articleKey) ? 4 : 0) +
    bucket.comments * WEIGHT.comment +
    bucket.annotations * WEIGHT.annotation +
    bucket.notes * WEIGHT.note +
    Math.min(bucket.days.size, MAX_DAYS) * WEIGHT.day +
    recency * WEIGHT.recency;
  return Math.round(score * 10000) / 10000;
}

/**
 * Pick the old annotation or note most worth revisiting.
 *
 * Rows are grouped by article so an item the reader kept coming back to
 * outranks one they touched once. Articles in `excluded` (already surfaced or
 * dismissed) are never returned. An article without readable text is skipped.
 */
export function selectRediscover(
  rows: RediscoverRow[],
  excluded: Set<string>,
  window?: RediscoverWindow,
): RediscoverCandidate | null {
  const buckets = new Map<string, Bucket>();
  for (const row of rows || []) {
    const articleKey = String(row.articleKey || "").trim();
    const libraryID = Number(row.libraryId);
    if (!articleKey || !Number.isSafeInteger(libraryID)) continue;
    if (excluded.has(articleKey)) continue;
    const timestamp = String(row.timestamp || "");
    let bucket = buckets.get(articleKey);
    if (!bucket) {
      bucket = {
        articleKey,
        libraryID,
        title: "",
        annotations: 0,
        notes: 0,
        comments: 0,
        days: new Set<string>(),
        latest: "",
        excerpt: "",
        excerptRank: -1,
        excerptTime: "",
      };
      buckets.set(articleKey, bucket);
    }
    if (timestamp > bucket.latest) bucket.latest = timestamp;
    const day = timestamp.slice(0, 10);
    if (day) bucket.days.add(day);
    const title = clean(row.articleTitle);
    if (title && !bucket.title) bucket.title = title;

    const type = String(row.activityType || "");
    const isAnnotation = ANNOTATION.test(type);
    const isNote = NOTE.test(type);
    if (!isAnnotation && !isNote) continue;
    if (isAnnotation) bucket.annotations++;
    if (isNote) bucket.notes++;
    if (clean(row.annotationComment)) bucket.comments++;
    const excerpt = excerptOf(row);
    if (
      excerpt.rank >= 0 &&
      (excerpt.rank > bucket.excerptRank ||
        (excerpt.rank === bucket.excerptRank && timestamp > bucket.excerptTime))
    ) {
      bucket.excerpt = excerpt.text;
      bucket.excerptRank = excerpt.rank;
      bucket.excerptTime = timestamp;
    }
  }

  let best: { bucket: Bucket; score: number } | null = null;
  for (const bucket of buckets.values()) {
    if (bucket.excerptRank < 0) continue;
    const score = scoreOf(bucket, window);
    if (
      !best ||
      score > best.score ||
      (score === best.score &&
        (bucket.latest > best.bucket.latest ||
          (bucket.latest === best.bucket.latest &&
            bucket.articleKey < best.bucket.articleKey)))
    )
      best = { bucket, score };
  }
  if (!best) return null;
  const excerpt = best.bucket.excerpt.slice(0, 160);
  const days = best.bucket.days.size;
  const reference = window?.now ?? Date.now();
  const latest = epoch(best.bucket.latest);
  const months =
    Number.isFinite(latest) && reference > latest
      ? Math.max(1, Math.round((reference - latest) / (30 * 86400000)))
      : 1;
  const lastDays =
    Number.isFinite(latest) && reference > latest
      ? Math.max(1, Math.round((reference - latest) / 86400000))
      : 1;
  return {
    articleKey: best.bucket.articleKey,
    libraryID: best.bucket.libraryID,
    title: best.bucket.title || excerpt.slice(0, 80),
    excerpt,
    score: best.score,
    reason: {
      kind:
        best.bucket.comments > 0
          ? "comment"
          : best.bucket.annotations >= best.bucket.notes
            ? "annotations"
            : "notes",
      comments: best.bucket.comments,
      annotations: best.bucket.annotations,
      notes: best.bucket.notes,
      days,
      months,
      lastDays,
    },
  };
}
