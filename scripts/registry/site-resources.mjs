// Build-time metadata for the public community resources page. Only reviewed
// publisher hosts and active discovery templates may confirm a platform.
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { readCatalog } from "./catalog.mjs";
import { readDiscoveryRules } from "./discovery-rules.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export function readPublisherRecords(root = registry) {
  const directory = join(root, "publishers");
  const publishers = new Map();
  if (!existsSync(directory)) return publishers;
  if (!lstatSync(directory).isDirectory())
    throw Error("publishers must be a directory");
  for (const file of readdirSync(directory).sort()) {
    if (!file.endsWith(".yaml")) continue;
    const path = join(directory, file);
    if (!lstatSync(path).isFile() || lstatSync(path).size > 65536)
      throw Error("Invalid publisher file: " + file);
    const doc = parseDocument(readFileSync(path, "utf8"), {
      prettyErrors: false,
    });
    if (doc.errors.length || doc.warnings.length)
      throw Error(file + " invalid YAML");
    const data = doc.toJS({ maxAliasCount: 0 });
    if (
      data?.kind !== "publisher" ||
      !ID_PATTERN.test(data.id ?? "") ||
      file !== data.id + ".yaml" ||
      typeof data.name !== "string" ||
      !data.name.trim() ||
      !Array.isArray(data.hosts) ||
      !data.hosts.length
    )
      throw Error(file + " invalid publisher record");
    publishers.set(data.id, data);
  }
  return publishers;
}

function hostOf(raw) {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function readReleasedClients(root = registry) {
  const path = join(root, "site-capabilities.json");
  if (!existsSync(path)) return { localSupplement: [] };
  if (!lstatSync(path).isFile() || lstatSync(path).size > 32768)
    throw Error("site-capabilities.json must be a small regular file");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const keys = Object.keys(data).sort();
  if (
    !["localSupplement", "localSupplement,localSupplementV2"].includes(
      keys.join(","),
    )
  )
    throw Error("site-capabilities.json has unexpected fields");
  for (const key of keys) {
    const versions = data[key];
    if (!Array.isArray(versions))
      throw Error("site-capabilities.json." + key + " must be an array");
    for (const version of versions)
      if (typeof version !== "string" || !VERSION_PATTERN.test(version))
        throw Error("site-capabilities.json contains an invalid version");
    if (new Set(versions).size !== versions.length)
      throw Error("site-capabilities.json contains duplicate versions");
  }
  return data;
}

// A platform is published only when the journal homepage and the reviewed
// official feed address both belong to the same active publisher template.
export function buildSiteResources(root = registry) {
  const rules = readDiscoveryRules(root);
  const publishers = readPublisherRecords(root);
  const hostsByPlatform = new Map();
  const platforms = {};
  for (const rule of rules) {
    const publisher = publishers.get(rule.platform);
    if (!publisher || publisher.status !== "active") continue;
    hostsByPlatform.set(rule.platform, new Set(rule.hosts));
    platforms[rule.platform] = publisher.name;
  }
  const sources = {};
  const catalog = readCatalog(root);
  for (const journal of catalog.journals) {
    const homepageHost = hostOf(journal.homepage);
    if (!homepageHost) continue;
    for (const source of journal.sources) {
      if (source.status !== "active" && source.status !== "degraded") continue;
      const feedHost = hostOf(source.officialUrl);
      if (!feedHost) continue;
      const matches = [];
      for (const [platform, hosts] of hostsByPlatform)
        if (hosts.has(homepageHost) && hosts.has(feedHost))
          matches.push(platform);
      if (matches.length === 1) sources[source.sourceId] = matches[0];
    }
  }
  const sortedPlatforms = Object.fromEntries(
    Object.entries(platforms).sort(([a], [b]) => a.localeCompare(b)),
  );
  const sortedSources = Object.fromEntries(
    Object.entries(sources).sort(([a], [b]) => a.localeCompare(b)),
  );
  return {
    schemaVersion: 1,
    // Keep task labels available even when the catalog request is slow or fails.
    taskTaxonomy: {
      disciplines: {
        entries: catalog.taxonomy.disciplines.entries.map(({ id, name }) => ({
          id,
          name,
        })),
      },
    },
    platforms: sortedPlatforms,
    sources: sortedSources,
    releasedClients: readReleasedClients(root),
  };
}
