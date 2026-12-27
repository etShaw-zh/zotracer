import type { RadarPaper, RadarScan } from "./radarTypes";

const separators = new RegExp("[^\\p{L}\\p{N}]+", "gu");
function fold(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(separators, " ").trim();
}

export function doiValue(value: string) {
  const doi = String(value || "")
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "")
    .toLowerCase();
  return /^10\.\d{4,9}\/[^\s<>]{1,500}$/.test(doi) ? doi : "";
}

function doiOf(paper: Pick<RadarPaper, "doi">) {
  const value = doiValue(paper.doi);
  return value && "doi:" + value;
}

// Prefer retaining two possible editions over fusing short generic titles.
function titleKey(paper: Pick<RadarPaper, "title" | "authors" | "date">) {
  const title = fold(paper.title);
  if (title.length < (/[\u3400-\u9fff]/.test(title) ? 4 : 8)) return "";
  const first = fold((paper.authors[0] || "").split(",")[0])
    .split(" ")
    .pop();
  if (first) return "title:" + title + ":" + first;
  const year = paper.date.match(/\b(?:19|20)\d{2}\b/)?.[0];
  return year && title.length >= 16 ? "year:" + title + ":" + year : "";
}

// A secondary match is valid for a later copy without a DOI only.
// Keep this namespace separate from primary title-only identities.
export function radarTitleAlias(
  paper: Pick<RadarPaper, "doi" | "title" | "authors" | "date">,
): string {
  const title = doiOf(paper) && titleKey(paper);
  return title ? "fallback:" + title : "";
}

export function radarIdentity(paper: RadarPaper): string {
  return (
    doiOf(paper) ||
    titleKey(paper) ||
    "rss:" + paper.libraryId + ":" + paper.key
  );
}

// A title-only version can arrive from a second subscription, or precede a
// DOI. Index known DOIs first. Never merge two different DOIs by their title.
export function eligiblePapers(
  scan: RadarScan,
  seen: Set<string>,
  useful: RadarPaper[],
  owned: RadarPaper[],
) {
  const excluded = new Set(seen);
  const libraryTitles = new Set<string>();
  for (const paper of [...owned, ...useful]) {
    const doi = doiOf(paper),
      title = titleKey(paper);
    if (title) libraryTitles.add(title);
    excluded.add(doi || title || radarIdentity(paper));
  }
  const groups = new Map<string, RadarPaper>();
  const aliases = new Map<string, string>();
  const blocked = new Set<string>();
  const rows = scan.candidates
    .filter((p) => p.title.trim())
    .map((p) => ({ p, doi: doiOf(p), title: titleKey(p) }));
  for (const { doi, title } of rows) if (doi && title) aliases.set(title, doi);
  for (const { p, doi, title } of rows) {
    const id = doi || aliases.get(title) || title || radarIdentity(p);
    if (
      excluded.has(id) ||
      excluded.has(title) ||
      (!id.startsWith("doi:") &&
        (libraryTitles.has(title) || excluded.has("fallback:" + title)))
    ) {
      blocked.add(id);
      continue;
    }
    const prev = groups.get(id);
    if (!prev) {
      groups.set(id, p);
      continue;
    }
    const [a, b] =
      p.abstract.length > prev.abstract.length ? [p, prev] : [prev, p];
    groups.set(id, {
      ...a,
      doi: doiOf(a) ? a.doi : b.doi,
      url: a.url || b.url,
      journal: a.journal || b.journal,
      authors: a.authors.length ? a.authors : b.authors,
      sources: [...new Set([...prev.sources, ...p.sources])],
      addedAt: Math.max(prev.addedAt, p.addedAt),
    });
  }
  for (const id of blocked) groups.delete(id);
  return groups;
}
