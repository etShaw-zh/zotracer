import type {
  Classification,
  JournalEntry,
  JournalSnapshot,
  JournalSource,
  Vocabulary,
} from "./registryTypes";

export type NativeMatch = Readonly<{
  libraryId: number;
  via: "official" | "adapted" | "alias" | "confirmed";
  updateFailed: boolean;
}>;
export type JournalRow = Readonly<{
  journal: Omit<JournalEntry, "sources">;
  source: JournalSource;
  classification?: Classification;
  status: "subscribed" | "official-only" | "unsubscribed" | "unknown";
  matches: readonly NativeMatch[];
}>;
export type JournalFilters = Readonly<{
  domains?: readonly string[];
  disciplines?: readonly string[];
  topics?: readonly string[];
  status?: "all" | "subscribed" | "unsubscribed" | "unknown";
  search?: string;
}>;

type Term = Vocabulary["entries"][number];
export const normalizeText = (value: string) =>
  value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const terms = (items: readonly Term[]) =>
  new Map(items.map((item) => [item.id, item]));
function names(item: Term) {
  return [
    item.id,
    ...Object.values(item.name),
    ...(item.aliases ?? []),
    ...(item.previousIds ?? []),
  ];
}
function selected(ids: readonly string[], vocabulary: readonly Term[]) {
  const result = new Set(ids);
  for (const entry of vocabulary)
    if (entry.previousIds?.some((id) => result.has(id))) result.add(entry.id);
  return result;
}

// Precompute search text once per list read. Changing filters never reads
// Zotero, downloads a catalog or examines the contents of a feed.
export function createJournalView(
  snapshot: JournalSnapshot,
  rows: JournalRow[],
  incomplete: boolean,
) {
  const taxonomy = snapshot.taxonomy;
  const subjects = terms(taxonomy?.disciplines.entries ?? []);
  const topics = terms(taxonomy?.topics.entries ?? []);
  const multi = taxonomy?.disciplines.multidisciplinary;
  if (multi)
    subjects.set("multidisciplinary", { id: "multidisciplinary", name: multi });
  const used = new Set<string>();
  const indexed = rows.map((row) => {
    const { journal, source, classification } = row;
    const disciplines = classification
      ? [classification.primary, ...(classification.secondary ?? [])]
      : [];
    const areas = new Set(disciplines);
    for (const id of disciplines) {
      const parent = subjects.get(id)?.parent;
      if (parent) areas.add(parent);
    }
    if (journal.multidisciplinary && !source.classification)
      areas.add("multidisciplinary");
    const directions = classification?.topics ?? [];
    const keywords = [
      journal.title,
      ...(journal.aliases ?? []),
      journal.publisher,
      journal.publisher.replaceAll("-", " "),
    ];
    for (const issn of [journal.issn, journal.eissn])
      if (issn) keywords.push(issn, issn.replace("-", ""));
    for (const id of [...areas, ...directions]) {
      used.add(id);
      const term = subjects.get(id) ?? topics.get(id);
      if (term) keywords.push(...names(term));
    }
    const text = normalizeText(keywords.join("\n"));
    return { row, areas: [...areas], directions, text };
  });
  const available = Array.from(subjects.values()).filter((t) => used.has(t.id));
  const abbreviations = new Set(
    [...subjects.values(), ...topics.values()]
      .flatMap((t) => t.aliases ?? [])
      .filter((a) => /^[A-Z]{2,3}$/.test(a))
      .map(normalizeText),
  );
  const options = {
    domains: available.filter((t) => !t.parent),
    disciplines: available.filter((t) => t.parent),
    topics: Array.from(topics.values()).filter((t) => used.has(t.id)),
  };
  // Use the same vocabulary for the picker and the feed list. CS is a
  // distinct abbreviation, while "ed" can still find "education".
  function matchesText(text: string, query: string) {
    return abbreviations.has(query)
      ? text.split(/[^a-z0-9]+/).includes(query)
      : text.includes(query);
  }
  function matchesTerm(term: Term, search: string) {
    const query = normalizeText(search);
    return (
      !query ||
      names(term).some((name) => matchesText(normalizeText(name), query))
    );
  }
  function filter(filters: JournalFilters = {}) {
    const areas = selected(
      [...(filters.domains ?? []), ...(filters.disciplines ?? [])],
      available,
    );
    const directions = selected(filters.topics ?? [], options.topics);
    const query = normalizeText(filters.search ?? "");
    const result: JournalRow[] = [];
    const counts = { all: 0, subscribed: 0, unsubscribed: 0, unknown: 0 };
    for (const item of indexed) {
      if (areas.size && !item.areas.some((id) => areas.has(id))) continue;
      if (directions.size && !item.directions.some((id) => directions.has(id)))
        continue;
      if (query && !matchesText(item.text, query)) continue;
      const status =
        item.row.status === "official-only" ? "subscribed" : item.row.status;
      counts.all++;
      counts[status]++;
      if (
        !filters.status ||
        filters.status === "all" ||
        filters.status === status
      )
        result.push(item.row);
    }
    return { rows: result, counts };
  }
  const info =
    snapshot.origin === "none"
      ? { origin: snapshot.origin, issue: snapshot.issue }
      : {
          origin: snapshot.origin,
          revision: snapshot.revision,
          checkedAt: snapshot.checkedAt,
          issue: snapshot.issue,
        };
  return { ...info, incomplete, options, matchesTerm, filter };
}
