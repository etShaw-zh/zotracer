import { journalIndex } from "./ranking-journals.mjs";
import { entityIndex } from "./model.mjs";

// Manual choices belong to this profile's Top Focus view. Never rewrite
// Zotero creators, publication data, or the evidence used for recommendations.
const pref = "extensions.zotero.zotracer.dashboard.rankingIdentities";
export function readRankingChoices(prefs) {
  const raw = prefs?.get(pref, true);
  if (!raw) return {};
  const data = JSON.parse(raw);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    (data.authors && !Array.isArray(data.authors)) ||
    (data.journalRules &&
      (typeof data.journalRules !== "object" ||
        Array.isArray(data.journalRules) ||
        Object.values(data.journalRules).some(
          (r) =>
            !r ||
            typeof r.name !== "string" ||
            typeof r.target !== "string" ||
            typeof r.signature !== "string",
        ))) ||
    (data.journals &&
      (typeof data.journals !== "object" || Array.isArray(data.journals)))
  )
    throw new Error("Invalid ranking preferences");
  return data;
}

export function saveRankingChoices(prefs, previous, next) {
  // Another dashboard may have finished an edit while this dialog was open.
  if (JSON.stringify(readRankingChoices(prefs)) !== JSON.stringify(previous))
    throw new Error("Ranking choices changed");
  prefs.set(pref, JSON.stringify(next), true);
}

export function rankingIndex(relations, choices = {}) {
  const base = entityIndex(relations);
  const groups = choices.authors ?? [];
  const links = new Map();
  let catalog;
  function authors() {
    if (catalog) return catalog;
    catalog = new Map();
    for (const row of relations) {
      const seen = new Set();
      for (const author of row.authors || []) {
        if (author.role && author.role !== "author") continue;
        const name = base.displayAuthorName(author);
        if (!name) continue;
        const key = base.authorKey(author);
        if (!catalog.has(key))
          catalog.set(key, {
            key,
            name,
            author,
            names: new Set(),
            papers: [],
            ambiguous: base.ambiguousAuthor(author),
          });
        const entry = catalog.get(key);
        entry.names.add(name);
        if (author.orcid) entry.orcid = author.orcid;
        if (!seen.has(key)) entry.papers.push(row);
        seen.add(key);
      }
    }
    return catalog;
  }
  function compatible(keys) {
    return (
      keys.filter((k) => k.startsWith("orcid:")).length <= 1 &&
      keys.every((k) => authors().has(k) && !authors().get(k).ambiguous)
    );
  }
  for (const group of groups) {
    if (
      !Array.isArray(group) ||
      group.length < 2 ||
      !group.every((k) => typeof k === "string")
    )
      continue;
    if (!compatible(group) || group.some((k) => links.has(k))) continue;
    for (const key of group) links.set(key, group);
  }
  function linkAuthors(current, keys) {
    const unique = [...new Set(keys)];
    const original = links.get(current);
    if (
      !unique.includes(current) ||
      (unique.length > 1 && !compatible(unique)) ||
      unique.some((key) => links.has(key) && links.get(key) !== original)
    )
      throw new Error("Incompatible author selection");
    const edited = groups.filter(
      (g) =>
        Array.isArray(g) &&
        !g.includes(current) &&
        !g.some((k) => unique.includes(k)),
    );
    if (unique.length > 1) edited.push(unique);
    return { ...choices, authors: edited };
  }

  const { journalEntity, ...journals } = journalIndex(base, choices);
  function entities(id, kind) {
    const original = base.entities(id, kind);
    if (kind === "authors" && links.size) {
      const linked = new Map();
      for (const [key, author] of original) {
        const primary = links.get(key)?.[0];
        if (primary) linked.set(primary, authors().get(primary).author);
        else linked.set(key, author);
      }
      return linked;
    }
    return kind === "journals" ? journalEntity(id, original) : original;
  }
  return {
    ...base,
    ranking: true,
    choices,
    entities,
    authors,
    links,
    linkAuthors,
    ...journals,
  };
}
