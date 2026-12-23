import { journalInventory, journals, tools, projectKey } from "./integrity.mjs";
// S1.1 reads source data only. Packaging and publishing use the result, never
// a recursive copy of registry/ (which also contains untrusted test fixtures).
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { readDiscoveryRules, subscriptionAliases } from "./discovery-rules.mjs";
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

function* records(root, kind) {
  for (const file of sources(root, kind + "s", kind === "journal"))
    yield [file, load(root, file, kind)];
}

function* journalRecords(root) {
  // Legacy catalogs predate publisher templates. Expand before the shared
  // identity checks so pending and published records both reserve their URLs.
  const rules = existsSync(join(root, "discovery"))
    ? readDiscoveryRules(root).filter((rule) => rule.equivalence)
    : [];
  for (const [file, journal] of records(root, "journal")) {
    for (const source of journal.sources) {
      const aliases = subscriptionAliases(journal.homepage, source, rules);
      if (!aliases.length) continue;
      const existing = new Set(
        (source.aliases ?? []).map((url) => new URL(url).href),
      );
      source.aliases = [
        ...(source.aliases ?? []),
        ...aliases.filter((url) => !existing.has(url)),
      ];
    }
    yield [file, journal];
  }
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

function readTaxonomy(root, options = {}) {
  const taxonomy = {};
  for (const kind of ["disciplines", "topics", "tasks", "agents"]) {
    const file = "taxonomy/" + kind + ".yaml";
    taxonomy[kind] = load(root, file, "taxonomy");
  }
  return { taxonomy, ids: validateTaxonomy(taxonomy, options) };
}

// For maintainer comparisons only. Pending sources reserve identities too.
export function readJournalInventory(root = directory) {
  const { taxonomy, ids } = readTaxonomy(root);
  return {
    taxonomy,
    journals: journalInventory(journalRecords(root), ids),
  };
}

export function readCatalog(root = directory, previous, options = {}) {
  const { taxonomy, ids } = readTaxonomy(root, options);
  const current = {
    taxonomy,
    journals: journals(journalRecords(root), ids),
    connectors: tools(records(root, "connector"), ids, "connector"),
    skills: tools(records(root, "skill"), ids, "skill"),
  };
  if (previous) checkContinuity(previous, current);
  return current;
}
