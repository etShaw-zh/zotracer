// S1.1 reads source data only. Packaging and publishing use the result, never
// a recursive copy of registry/ (which also contains untrusted test fixtures).
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { validateTaxonomy } from "./taxonomy.mjs";
import { validateRecord } from "./validate.mjs";

const directory = fileURLToPath(new URL("../../registry/", import.meta.url));

function load(root, file, kind) {
  const path = join(root, file);
  if (!lstatSync(path).isFile())
    throw new Error(file + " must be a regular file");
  const doc = parseDocument(readFileSync(path, "utf8"), {
    prettyErrors: false,
  });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) throw new Error(file + ": " + problem.message);
  let data;
  try {
    data = doc.toJS({ maxAliasCount: 0 });
  } catch (cause) {
    throw new Error(file + ": unsupported YAML alias", { cause });
  }
  return validateRecord(kind, data, file);
}

function* sources(root, folder, nested = false) {
  const dir = join(root, folder);
  if (!existsSync(dir)) return;
  if (!lstatSync(dir).isDirectory())
    throw new Error(folder + " must be a directory");
  for (const name of readdirSync(dir).sort()) {
    if (name === ".gitkeep") continue;
    const file = folder + "/" + name;
    if (nested && lstatSync(join(root, file)).isDirectory())
      yield* sources(root, file);
    else if (name.endsWith(".yaml")) yield file;
    else throw new Error(file + " unexpected registry file");
  }
}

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

function journals(root, ids) {
  const records = [];
  const journalIds = new Map(),
    sourceIds = new Map(),
    addresses = new Map();
  for (const file of sources(root, "journals", true)) {
    const journal = load(root, file, "journal");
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
    journal.sources = journal.sources.filter((s) => s.status !== "pending");
    if (journal.sources.length) records.push(journal);
  }
  return records;
}

// Match S4's source comparison, including GitHub's case-insensitive repo paths.
function projectKey({ source, resourcePath }) {
  const project = source.replace(/\.git$/i, "");
  const canonical = project.startsWith("https://github.com/")
    ? project.toLowerCase()
    : project;
  return JSON.stringify([canonical, resourcePath]);
}

function tools(root, ids, kind) {
  const records = [];
  const identities = new Map(),
    targets = new Map();
  for (const file of sources(root, kind + "s")) {
    const data = load(root, file, kind);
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

// Compare with the last reviewed snapshot. Keeping retired records means the
// next revision cannot silently transfer their IDs to a different resource.
export function checkContinuity(previous, current) {
  for (const key of ["skills", "connectors"]) {
    const byId = new Map(current[key].map((t) => [t.id, t]));
    for (const old of previous[key]) {
      const now = byId.get(old.id);
      if (
        !now ||
        projectKey(now) !== projectKey(old) ||
        (old.status === "withdrawn" && now.status !== "withdrawn")
      )
        throw new Error(
          key + "/" + old.id + ".yaml changed or removed a reserved identity",
        );
    }
  }
  const sources = new Map();
  for (const journal of current.journals)
    for (const s of journal.sources)
      sources.set(s.sourceId, {
        journalId: journal.journalId,
        scope: s.scope,
        status: s.status,
      });
  for (const journal of previous.journals) {
    for (const s of journal.sources) {
      const now = sources.get(s.sourceId);
      if (
        !now ||
        now.journalId !== journal.journalId ||
        now.scope !== s.scope ||
        (s.status === "withdrawn" && now.status !== "withdrawn")
      )
        throw new Error(
          journal.journalId +
            ".yaml changed or removed reserved sourceId " +
            s.sourceId,
        );
    }
  }
}

export function readCatalog(root = directory, previous) {
  const taxonomy = {};
  for (const kind of ["disciplines", "topics", "tasks", "agents"]) {
    const file = "taxonomy/" + kind + ".yaml";
    taxonomy[kind] = load(root, file, "taxonomy");
  }
  const ids = validateTaxonomy(taxonomy);
  const current = {
    taxonomy,
    journals: journals(root, ids),
    connectors: tools(root, ids, "connector"),
    skills: tools(root, ids, "skill"),
  };
  if (previous) checkContinuity(previous, current);
  return current;
}
