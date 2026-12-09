import { dateAddedTime } from "./db/history-backfill";

function decodeEntities(text: string): string {
  return text
    .replace(/&(?:nbsp|#160|#x0*a0);/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function notePlainText(html: string): string {
  return decodeEntities(
    String(html || "")
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function isImportedMetadataNote(
  body: unknown,
  options: {
    hasParent?: boolean;
    noteDateAdded?: string;
    parentDateAdded?: string | null;
  } = {},
): boolean {
  if (options.hasParent !== true) return false;
  const raw = String(body ?? "");
  const plain = notePlainText(raw);
  if (!plain) return false;

  // 1. Scopus "Cited by: N" / Open Access note
  if (/^Cited by:\s*\d+(?:\s*;\s*[A-Za-z0-9 ,.;/-]+)?$/i.test(plain)) {
    return true;
  }

  // 2. Wayback Machine / Robust Links "Version URL: ..."
  const decodedBeforeStrip = decodeEntities(
    raw
      .replace(/<\/?(?:p|div)\b[^>]*>/gi, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  if (
    /^Version URL:\s*(?:https?:\/\/|<a\b)/i.test(decodedBeforeStrip) &&
    plain.length <= 1000 &&
    /https?:\/\//i.test(raw)
  ) {
    return true;
  }

  // 3. arXiv "Comment: ..." added alongside the parent item
  if (/^Comment:\s+\S/i.test(plain) && plain.length <= 500) {
    const noteMs = dateAddedTime(String(options.noteDateAdded || ""));
    const parentMs = dateAddedTime(String(options.parentDateAdded || ""));
    if (
      noteMs !== null &&
      parentMs !== null &&
      Math.abs(noteMs - parentMs) <= 5000
    ) {
      return true;
    }
  }

  // 4. Web of Science conference date/location child note
  if (
    plain.length <= 350 &&
    (raw.match(/<p\b/gi) || []).length <= 1 &&
    (plain.match(/,/g) || []).length >= 2 &&
    /,\s*(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+\d{1,2}(?:-(?:(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+)?\d{1,2})?,\s+\d{4}$/.test(
      plain,
    )
  ) {
    return true;
  }

  return false;
}
