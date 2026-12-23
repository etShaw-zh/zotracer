import type {
  Classification,
  JournalEntry,
  JournalSource,
  Vocabulary,
} from "./registryTypes";

export type SearchTerm = Readonly<{
  id: string;
  name: Readonly<Record<string, string>>;
  parent?: string;
  aliases?: readonly string[];
  previousIds?: readonly string[];
  disciplines?: readonly string[];
}>;

export type SearchTaxonomy = Readonly<{
  disciplines: Vocabulary;
  topics: Vocabulary;
}>;

type SearchableJournal = Pick<
  JournalEntry,
  | "title"
  | "aliases"
  | "publisher"
  | "issn"
  | "eissn"
  | "multidisciplinary"
  | "classification"
>;
type SearchableSource = Pick<
  JournalSource,
  "sourceId" | "scope" | "classification"
>;

export const normalizeText = (value: string) =>
  value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

export const termNames = (item: SearchTerm) => [
  item.id,
  ...Object.values(item.name ?? {}),
  ...(item.aliases ?? []),
  ...(item.previousIds ?? []),
];

export function selectTermIds(
  ids: readonly string[],
  vocabulary: readonly SearchTerm[],
) {
  const result = new Set(ids);
  for (const entry of vocabulary)
    if (entry.previousIds?.some((id) => result.has(id))) result.add(entry.id);
  return result;
}

// Pure vocabulary and search helpers shared by the plugin's journal list and
// the public website. No Zotero state, network access or publication policy
// belongs here.
export function createJournalSearch(taxonomy?: SearchTaxonomy) {
  const subjects = new Map<string, SearchTerm>(
    (taxonomy?.disciplines.entries ?? []).map((item) => [item.id, item]),
  );
  const topics = new Map<string, SearchTerm>(
    (taxonomy?.topics.entries ?? []).map((item) => [item.id, item]),
  );
  const multi = taxonomy?.disciplines.multidisciplinary;
  if (multi)
    subjects.set("multidisciplinary", { id: "multidisciplinary", name: multi });

  function resolveClassification(
    journal: SearchableJournal,
    source: SearchableSource,
    classification?: Classification,
  ) {
    return classification ?? source.classification ?? journal.classification;
  }

  function areas(
    journal: SearchableJournal,
    source: SearchableSource,
    classification?: Classification,
  ) {
    const resolved = resolveClassification(journal, source, classification);
    const disciplines = resolved
      ? [resolved.primary, ...(resolved.secondary ?? [])]
      : [];
    const result = new Set(disciplines);
    for (const id of disciplines) {
      const parent = subjects.get(id)?.parent;
      if (parent) result.add(parent);
    }
    if (journal.multidisciplinary && !source.classification)
      result.add("multidisciplinary");
    return [...result];
  }

  function directions(
    journal: SearchableJournal,
    source: SearchableSource,
    classification?: Classification,
  ) {
    return resolveClassification(journal, source, classification)?.topics ?? [];
  }

  function keywords(
    journal: SearchableJournal,
    source: SearchableSource,
    classification?: Classification,
  ) {
    const itemAreas = areas(journal, source, classification);
    const itemDirections = directions(journal, source, classification);
    const result = [
      source.sourceId,
      source.scope,
      journal.title,
      ...(journal.aliases ?? []),
      journal.publisher,
      journal.publisher.replaceAll("-", " "),
    ];
    for (const issn of [journal.issn, journal.eissn])
      if (issn) result.push(issn, issn.replace("-", ""));
    for (const id of [...itemAreas, ...itemDirections]) {
      const term = subjects.get(id) ?? topics.get(id);
      if (term) result.push(...termNames(term));
    }
    return result;
  }

  function text(
    journal: SearchableJournal,
    source: SearchableSource,
    classification?: Classification,
  ) {
    return normalizeText(keywords(journal, source, classification).join("\n"));
  }

  // Use the same vocabulary for the picker and the list. CS is a distinct
  // abbreviation, while "ed" can still find "education".
  const abbreviations = new Set(
    [...subjects.values(), ...topics.values()]
      .flatMap((item) => item.aliases ?? [])
      .filter((alias) => /^[A-Z]{2,3}$/.test(alias))
      .map(normalizeText),
  );

  function matchesText(textValue: string, queryValue: string) {
    const query = normalizeText(queryValue);
    return abbreviations.has(query)
      ? textValue.split(/[^a-z0-9]+/).includes(query)
      : textValue.includes(query);
  }

  function matchesTerm(term: SearchTerm, search: string) {
    const query = normalizeText(search);
    return (
      !query ||
      termNames(term).some((name) => matchesText(normalizeText(name), query))
    );
  }

  return {
    subjects,
    topics,
    areas,
    directions,
    keywords,
    text,
    matchesText,
    matchesTerm,
    usedOptions(used: ReadonlySet<string>) {
      const available = Array.from(subjects.values()).filter((t) =>
        used.has(t.id),
      );
      return {
        available,
        domains: available.filter((t) => !t.parent),
        disciplines: available.filter((t) => t.parent),
        topics: Array.from(topics.values()).filter((t) => used.has(t.id)),
      };
    },
  };
}
