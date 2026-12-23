// Run after validating each vocabulary against taxonomy.schema.json. Legacy
// snapshots used only for continuity checks may predate newer evidence fields.
export function validateTaxonomy(taxonomy, { legacyTaxonomy = false } = {}) {
  const ids = {};
  const seen = new Map([["multidisciplinary", "the combined browsing option"]]);
  for (const kind of ["disciplines", "topics", "tasks", "agents"]) {
    const file = `taxonomy/${kind}.yaml`;
    const data = taxonomy[kind];
    if (data.kind !== kind) throw new Error(`${file}.kind must be ${kind}`);
    ids[kind] = new Set();
    for (const [i, entry] of data.entries.entries()) {
      const path = `${file}.entries[${i}]`;
      // A retired ID may redirect to exactly one entry and cannot be reassigned.
      function reserve(id, field) {
        if (seen.has(id))
          throw new Error(`${path}.${field} conflicts with ${seen.get(id)}`);
        seen.set(id, `${path}.${field}`);
      }
      reserve(entry.id, "id");
      entry.previousIds?.forEach((id, j) => reserve(id, `previousIds[${j}]`));
      if (kind !== "disciplines" || entry.parent) ids[kind].add(entry.id);
    }
  }

  const groups = taxonomy.disciplines.entries;
  const domains = new Map(
    groups.filter((d) => !d.parent).map((d) => [d.id, d.crdc]),
  );
  const codes = new Set();
  const openAlexCodes = new Map();
  for (const [i, entry] of groups.entries()) {
    for (const code of entry.openalex ?? []) {
      if (openAlexCodes.has(code))
        throw new Error(
          "taxonomy/disciplines.yaml.entries[" +
            i +
            "].openalex duplicates " +
            openAlexCodes.get(code),
        );
      openAlexCodes.set(code, "entries[" + i + "]");
    }
    if (!legacyTaxonomy && entry.openalex && !entry.openalexBasis)
      throw new Error(
        "taxonomy/disciplines.yaml.entries[" +
          i +
          "].openalexBasis is required when openalex is mapped",
      );
    const field = `taxonomy/disciplines.yaml.entries[${i}]`;
    if (codes.has(entry.crdc))
      throw new Error(`${field}.crdc duplicates ${entry.crdc}`);
    codes.add(entry.crdc);
    // Only a division may be a parent. This also excludes self and longer cycles.
    if (entry.parent && domains.get(entry.parent)?.[3] !== entry.crdc[3])
      throw new Error(
        `${field}.parent must reference the division of ${entry.crdc}`,
      );
  }
  if (domains.size !== 6 || ids.disciplines.size !== 43)
    throw new Error(
      "taxonomy/disciplines.yaml.entries must cover 6 divisions and 43 groups",
    );

  for (const [i, topic] of taxonomy.topics.entries.entries()) {
    topic.disciplines.forEach((id, j) => {
      if (!ids.disciplines.has(id))
        throw new Error(
          `taxonomy/topics.yaml.entries[${i}].disciplines[${j}] is not a discipline: ${id}`,
        );
    });
  }
  return ids;
}

export function taxonomyLabel(entry, locale) {
  return entry.name[locale] ?? entry.name["en-US"];
}
