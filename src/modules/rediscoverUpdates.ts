export interface RediscoverRow {
  id?: number;
  annotationKey?: string | null;
  noteKey?: string | null;
  articleKey?: string | null;
  libraryId?: number | null;
  articleTitle?: string | null;
  subjectTitle?: string | null;
  attribution?: string;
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
  /** Local calendar date of the featured excerpt. */
  recordedDate?: string;
}

export interface RediscoverCandidate {
  articleKey: string;
  libraryID: number;
  /** Only the annotation that supplied the excerpt, never a local row ID. */
  annotationKey: string | null;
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
 * Rows scanned when ranking reviews. Activities arrive newest first, so a very
 * active library truncates the oldest part of the window rather than the most
 * heavily annotated articles.
 */
export const REDISCOVER_SCAN_LIMIT = 2000;

function clean(value: unknown): string {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeText(value: unknown) {
  const entities: Record<string, string> = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    ndash: "–",
    mdash: "—",
    hellip: "…",
  };
  return String(value || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[^]*?-->/g, " ")
    .replace(/<[a-z!/][^>]*>?/gi, " ")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, key) => {
      if (key[0] !== "#") return entities[key.toLowerCase()] ?? all;
      const n =
        key[1].toLowerCase() === "x"
          ? parseInt(key.slice(2), 16)
          : parseInt(key.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

const DAY_MS = 86400000;
const EXCERPT_LIMIT = 160;

function fragment(row: RediscoverRow) {
  const note = row.activityType?.endsWith("_note");
  if (!note && !row.activityType?.endsWith("_annotation")) return null;
  const comment = note ? "" : normalizeText(row.annotationComment);
  const text = note
    ? normalizeText(row.noteText)
    : [row.annotationText, row.annotationComment]
        .filter(Boolean)
        .join(" ")
        .trim();
  if (!text) return null;
  return {
    note,
    key: (note ? row.noteKey : row.annotationKey) || null,
    comment,
    heading: note ? "" : clean(row.annotationTitle),
    excerpt: clean(comment || text.slice(0, 2000)).slice(0, EXCERPT_LIMIT),
    timestamp: row.timestamp || "",
  };
}

/** Old notifications stored an excerpt alone. Never guess between identical highlights. */
export function matchReviewAnnotation(rows: RediscoverRow[], excerpt: string) {
  // Cached headings may have been generated or changed since delivery.
  // A heading also shortened the original quote at the excerpt limit.
  const quote = excerpt.replace(/^AI · .*? — /, "");
  if (!quote) return null;
  let match: string | null = null;
  for (const row of rows) {
    const item = fragment(row);
    if (!item) continue;
    const same =
      excerpt.length === EXCERPT_LIMIT
        ? item.excerpt.startsWith(quote)
        : item.excerpt === quote;
    if (!same) continue;
    if (item.note || !item.key || (match && match !== item.key)) return null;
    match = item.key;
  }
  return match;
}

type Fragment = NonNullable<ReturnType<typeof fragment>>;

interface ReviewGroup {
  articleKey: string;
  libraryID: number;
  title: string;
  items: Map<string, Fragment>;
}

function rankReview(
  group: ReviewGroup,
  now: number,
  window?: RediscoverWindow,
) {
  const items = [...group.items.values()];
  const comments = items.filter((item) => item.comment);
  const annotations = items.filter((item) => !item.note);
  const notes = items.filter((item) => item.note);
  const kind: RediscoverReasonKind = comments.length
    ? "comment"
    : annotations.length >= notes.length
      ? "annotations"
      : "notes";
  const counted = kind === "notes" ? notes : annotations;
  const featured = comments[0] ?? counted[0];
  const excerpt = featured.heading
    ? ("AI · " + featured.heading + " — " + featured.excerpt).slice(
        0,
        EXCERPT_LIMIT,
      )
    : featured.excerpt;
  const dayCount = (rows: Fragment[]) =>
    new Set(rows.map((item) => item.timestamp.slice(0, 10))).size;
  const latest = items[0].timestamp;
  const at = Date.parse(latest.replace(" ", "T"));
  const age = Number.isFinite(at) ? (now - at) / DAY_MS : 0;
  const recency =
    Number.isFinite(at) && window && window.to > window.from
      ? Math.min(1, Math.max(0, (at - window.from) / (window.to - window.from)))
      : 0;
  // All return days contribute, even when the explanation counts only one kind.
  const score =
    comments.length * 3 +
    items.length * 2 +
    Math.min(dayCount(items), 7) +
    recency * 2 +
    (window?.related?.has(group.articleKey) ? 4 : 0);
  return {
    articleKey: group.articleKey,
    libraryID: group.libraryID,
    annotationKey: featured.note ? null : featured.key,
    title: clean(group.title) || excerpt.slice(0, 80),
    excerpt,
    score,
    latest,
    reason: {
      kind,
      comments: comments.length,
      annotations: annotations.length,
      notes: notes.length,
      days: dayCount(counted),
      months: Math.max(1, Math.round(age / 30)),
      lastDays: Math.max(1, Math.round(age)),
      ...(featured.timestamp
        ? { recordedDate: featured.timestamp.slice(0, 10) }
        : {}),
    },
  };
}

export function selectRediscover(
  rows: RediscoverRow[],
  excluded: Set<string>,
  window?: RediscoverWindow,
): RediscoverCandidate | null {
  const groups = new Map<string, ReviewGroup>();
  const newestFirst = [...rows].sort(
    (a, b) =>
      (b.timestamp || "").localeCompare(a.timestamp || "") ||
      Number(b.id) - Number(a.id),
  );
  for (const row of newestFirst) {
    const articleKey = row.articleKey?.trim();
    const libraryID = Number(row.libraryId);
    if (
      !articleKey ||
      excluded.has(articleKey) ||
      !Number.isSafeInteger(libraryID) ||
      libraryID <= 0 ||
      (row.attribution && row.attribution !== "personal")
    )
      continue;
    const item = fragment(row);
    if (
      !item ||
      (item.timestamp &&
        !Number.isFinite(Date.parse(item.timestamp.replace(" ", "T"))))
    )
      continue;
    const identity = libraryID + ":" + articleKey;
    let group = groups.get(identity);
    if (!group) {
      group = { articleKey, libraryID, title: "", items: new Map() };
      groups.set(identity, group);
    }
    group.title ||= row.articleTitle || row.subjectTitle || "";
    // Keep only the newest snapshot per item. Legacy keyless observations
    // count separately, but their event IDs are never navigation targets.
    const key =
      (item.note ? "note:" : "annotation:") +
      (item.key || "event:" + (row.id ?? group.items.size));
    if (!group.items.has(key)) group.items.set(key, item);
  }
  const now = window?.now ?? Date.now();
  const [best] = [...groups.values()]
    .map((group) => rankReview(group, now, window))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.latest.localeCompare(a.latest) ||
        a.articleKey.localeCompare(b.articleKey),
    );
  if (!best) return null;
  const { latest, ...candidate } = best;
  return { ...candidate, score: Math.round(best.score * 10000) / 10000 };
}
