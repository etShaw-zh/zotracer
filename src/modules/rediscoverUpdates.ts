export interface RediscoverRow {
  articleKey?: string | null;
  libraryId?: number | null;
  articleTitle?: string | null;
  activityType?: string | null;
  annotationText?: string | null;
  annotationComment?: string | null;
  noteText?: string | null;
  timestamp?: string | null;
}

export interface RediscoverCandidate {
  articleKey: string;
  libraryID: number;
  title: string;
  excerpt: string;
}

function clean(value: unknown): string {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function text(row: RediscoverRow): string {
  return clean(row.annotationComment || row.annotationText || row.noteText);
}

/** Pick one old annotation or note that has not been surfaced recently. */
export function selectRediscover(
  rows: RediscoverRow[],
  seen: Set<string>,
): RediscoverCandidate | null {
  for (const row of rows || []) {
    const articleKey = String(row.articleKey || "").trim();
    const libraryID = Number(row.libraryId);
    if (
      !articleKey ||
      !Number.isSafeInteger(libraryID) ||
      !/_(annotation|note)$/.test(String(row.activityType || ""))
    )
      continue;
    if (seen.has(articleKey)) continue;
    const excerpt = text(row);
    if (!excerpt) continue;
    return {
      articleKey,
      libraryID,
      title: clean(row.articleTitle) || excerpt.slice(0, 80),
      excerpt: excerpt.slice(0, 160),
    };
  }
  return null;
}
