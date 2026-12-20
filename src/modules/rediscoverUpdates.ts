// @ts-ignore - share evidence identity, ranking and explanations with the dashboard.
import { buildEvidence, reviewPicks } from "../dashboard/discovery-model.mjs";

export interface RediscoverRow {
  id?: number;
  annotationKey?: string | null;
  noteKey?: string | null;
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
  /** Local calendar date of the excerpt displayed on the linked card. */
  recordedDate?: string;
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

/** Rank the same item snapshots as a linked review, with the inbox's own
 * inactivity window and optional preference for recently used tags. */
export function selectRediscover(
  rows: RediscoverRow[],
  excluded: Set<string>,
  window?: RediscoverWindow,
): RediscoverCandidate | null {
  const candidates: RediscoverRow[] = [];
  for (const row of rows) {
    const articleKey = String(row.articleKey || "").trim();
    if (!articleKey || excluded.has(articleKey)) continue;
    const type = row.activityType || "";
    const note = type.endsWith("_note");
    if (!note && !type.endsWith("_annotation")) continue;
    // Legacy rows lacking a Zotero key must remain separate observations.
    const key =
      (note ? row.noteKey : row.annotationKey) ||
      `event:${row.id ?? candidates.length}`;
    candidates.push({
      ...row,
      articleKey,
      ...(note ? { noteKey: key } : { annotationKey: key }),
    });
  }
  const now = window?.now ?? Date.now();
  const [best] = reviewPicks(buildEvidence(candidates), new Date(now), 1, {
    includeAllDates: true,
    from: window?.from ?? 0,
    to: window?.to ?? 0,
    related: window?.related,
  });
  if (!best) return null;
  const featured = best.evidence[0];
  const title = clean(featured.annotationTitle);
  const excerpt = (
    (title ? "AI · " + title + " — " : "") +
    clean(featured.comment || featured.text)
  ).slice(0, 160);
  const date = String(featured.timestamp).slice(0, 10);
  const latest = Date.parse(best.latest.replace(" ", "T"));
  return {
    articleKey: best.articleKey,
    libraryID: featured.libraryID,
    title: clean(best.title) || excerpt.slice(0, 80),
    excerpt,
    score: Math.round(best.score * 10000) / 10000,
    reason: {
      ...best.reason,
      months: Number.isFinite(latest)
        ? Math.max(1, Math.round((now - latest) / (30 * 86400000)))
        : 1,
      ...(date ? { recordedDate: date } : {}),
    },
  };
}
