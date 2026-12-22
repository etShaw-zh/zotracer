// Cross-record checks shared by the YAML reader and downloaded JSON.
function claim(map, id, field) {
  if (map.has(id)) throw new Error(field + " conflicts with " + map.get(id));
  map.set(id, field);
}
function reference(ids, id, field) {
  if (!ids.has(id)) throw new Error(field + " unknown reference: " + id);
}
function classification(ids, value, field) {
  if (!value) return;
  reference(ids.disciplines, value.primary, field + ".primary");
  for (const secondary of value.secondary ?? []) {
    if (secondary === value.primary)
      throw new Error(field + ".secondary repeats primary");
    reference(ids.disciplines, secondary, field + ".secondary");
  }
  for (const topic of value.topics ?? [])
    reference(ids.topics, topic, field + ".topics");
}

export function journalInventory(items, ids) {
  const records = [];
  const journalIds = new Map(),
    sourceIds = new Map(),
    addresses = new Map();
  for (const [file, journal] of items) {
    claim(journalIds, journal.journalId, file + ".journalId");
    if (file !== `journals/${journal.publisher}/${journal.journalId}.yaml`)
      throw new Error(file + " must match publisher/journalId.yaml");
    classification(ids, journal.classification, file + ".classification");
    for (const [i, source] of journal.sources.entries()) {
      const location = `${file}.sources[${i}]`;
      claim(sourceIds, source.sourceId, location + ".sourceId");
      classification(ids, source.classification, location + ".classification");
      // Preserve path case, query semantics and distinct content scopes.
      for (const key of ["officialUrl", "adaptedUrl"])
        if (source[key])
          claim(addresses, new URL(source[key]).href, location + "." + key);
      source.aliases?.forEach((url, j) =>
        claim(addresses, new URL(url).href, location + ".aliases[" + j + "]"),
      );
    }
    records.push(journal);
  }
  return records;
}

export function journals(items, ids) {
  return journalInventory(items, ids)
    .map((journal) => ({
      ...journal,
      sources: journal.sources.filter((s) => s.status !== "pending"),
    }))
    .filter((journal) => journal.sources.length);
}

// Match S4's source comparison, including GitHub's case-insensitive repo paths.
export function projectKey({ source, resourcePath }) {
  const project = source.replace(/\.git$/i, "");
  const canonical = project.startsWith("https://github.com/")
    ? project.toLowerCase()
    : project;
  return JSON.stringify([canonical, resourcePath]);
}

export function tools(items, ids, kind) {
  const records = [];
  const toolIds = new Map(),
    identities = new Map(),
    targets = new Map();
  for (const [file, data] of items) {
    claim(toolIds, data.id, file + ".id");
    if (file !== kind + "s/" + data.id + ".yaml")
      throw new Error(file + " must match id.yaml");
    for (const key of ["agents", "tasks"])
      for (const id of data[key] ?? [])
        reference(ids[key], id, file + "." + key);
    if (data.status === "pending") continue;
    claim(identities, projectKey(data), file + ".source");
    if (data.target) {
      const target = data.target.startsWith("https://")
        ? new URL(data.target).href
        : data.target;
      claim(targets, target, file + ".target");
    }
    records.push(data);
  }
  const available = new Set(
    records
      .filter((t) => t.status === "active" || t.status === "degraded")
      .map((t) => t.id),
  );
  for (const item of records) {
    if (item.replacementId)
      reference(
        available,
        item.replacementId,
        kind + "s/" + item.id + ".yaml.replacementId",
      );
  }
  return records;
}
