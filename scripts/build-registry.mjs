// Build the same offline catalog for PR checks and the production site.
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkContinuity, readCatalog } from "./registry/catalog.mjs";
import { validateRecord } from "./registry/validate.mjs";
import { normalizeIssn } from "./registry/candidates.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const kinds = ["taxonomy", "journals", "connectors", "skills"];
const gracePeriod = 7 * 86400_000;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (data) => JSON.stringify(data) + "\n";
const minPluginVersion = "2.3.0"; // v1 format floor, independent of site releases
const version = JSON.parse(
  readFileSync(join(project, "package.json"), "utf8"),
).version;

function checkRelease(catalog) {
  for (const group of ["journals", "connectors", "skills"]) {
    for (const entry of catalog[group]) {
      const id = entry.journalId ?? entry.id;
      if (entry.minPluginVersion) {
        const required = entry.minPluginVersion.split(".").map(Number);
        const available = version.split("-")[0].split(".").map(Number);
        const diff = required.findIndex((n, i) => n !== available[i]);
        if (diff >= 0 && required[diff] > available[diff])
          throw new Error(
            group + "/" + id + ".minPluginVersion exceeds " + version,
          );
      }
      for (const key of ["issn", "eissn"]) {
        if (entry[key] && !normalizeIssn(entry[key]))
          throw new Error(group + "/" + id + "." + key + " invalid checksum");
      }
      if (/\.example[/?"]/i.test(JSON.stringify(entry)))
        throw new Error(
          group + "/" + id + " contains a reserved .example host",
        );
    }
  }
}

// Derive every output filename from a known kind and the actual bytes.
// The private Actions artifact stores data, never arbitrary destination paths.
function shard(kind, data) {
  if (!kinds.includes(kind)) throw new Error("Unknown registry shard");
  const text = json(data);
  const sha256 = digest(text);
  return {
    text,
    file: {
      path: `v1/${kind}.${sha256}.json`,
      sha256,
      bytes: Buffer.byteLength(text),
    },
  };
}

function describe(catalog, generatedAt, floor = minPluginVersion) {
  const files = {};
  for (const kind of kinds) files[kind] = shard(kind, catalog[kind]).file;
  const identity = { schemaVersion: 1, minPluginVersion: floor, files };
  return { ...identity, revision: digest(json(identity)), generatedAt };
}

function restore(path) {
  const { manifest, catalog, retained, checksum } = JSON.parse(
    readFileSync(path, "utf8"),
  );
  validateRecord("manifest", manifest, path);
  if (
    !Array.isArray(retained) ||
    checksum !== digest(json({ manifest, catalog, retained }))
  )
    throw new Error("Invalid registry history checksum");
  const expected = describe(
    catalog,
    manifest.generatedAt,
    manifest.minPluginVersion,
  );
  if (
    manifest.revision !== expected.revision ||
    kinds.some(
      (k) =>
        manifest.files[k].sha256 !== expected.files[k].sha256 ||
        manifest.files[k].bytes !== expected.files[k].bytes,
    )
  )
    throw new Error("Previous registry does not match its index");
  return { manifest, catalog, retained };
}

function writeJSON(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + ".tmp";
  writeFileSync(temp, json(data));
  renameSync(temp, path);
}

function prepare(root, now, prior, baseRoot) {
  for (const folder of ["", ...kinds]) {
    const dir = join(root, folder);
    if (!lstatSync(dir).isDirectory())
      throw new Error(dir + " must be a directory");
  }
  const catalog = readCatalog(root, prior?.catalog);
  if (baseRoot) checkContinuity(readCatalog(baseRoot), catalog);
  checkRelease(catalog);
  const manifest = describe(catalog, now.toISOString());
  if (manifest.revision === prior?.manifest.revision)
    manifest.generatedAt = prior.manifest.generatedAt;
  validateRecord("manifest", manifest);
  return { manifest, catalog };
}

// The XPI is built from reviewed sources only. Local Pages history must never
// change what is shipped to a fresh installation.
export function bundledRegistry(
  root = join(project, "registry"),
  now = new Date(),
) {
  const { manifest, catalog } = prepare(root, now);
  return {
    manifest,
    shards: Object.fromEntries(kinds.map((k) => [k, json(catalog[k])])),
  };
}

export function buildRegistry({
  root = join(project, "registry"),
  baseRoot,
  outDir = join(project, "dist/site/registry"),
  history = join(project, "dist/registry-history.json"),
  previous,
  now = new Date(),
} = {}) {
  const prior = previous ? restore(previous) : undefined;
  const { manifest, catalog } = prepare(root, now, prior, baseRoot);
  const contents = new Map();
  for (const kind of kinds)
    contents.set(manifest.files[kind].path, json(catalog[kind]));
  const retained = [];
  function retain({ kind, data, until }) {
    if (!Number.isSafeInteger(until))
      throw new Error("Invalid registry retention date");
    if (until <= now.getTime()) return;
    const { file, text } = shard(kind, data);
    if (contents.has(file.path)) return;
    contents.set(file.path, text);
    retained.push({ kind, data, until });
  }
  if (prior) {
    for (const kind of kinds) {
      if (prior.manifest.files[kind].path !== manifest.files[kind].path)
        retain({
          kind,
          data: prior.catalog[kind],
          until: now.getTime() + gracePeriod,
        });
    }
    for (const item of prior.retained) retain(item);
  }

  // Finish validation before changing either index. Stale paths can only be
  // removed after the new index and all of its dependencies are in place.
  const dir = join(outDir, "v1");
  mkdirSync(dir, { recursive: true });
  for (const [path, text] of contents) writeFileSync(join(outDir, path), text);
  const state = { manifest, catalog, retained };
  writeJSON(history, { ...state, checksum: digest(json(state)) });
  writeJSON(join(outDir, "manifest.json"), manifest);
  for (const file of readdirSync(dir)) {
    if (
      /^(?:journals|connectors|skills|taxonomy)\.[a-f0-9]{64}\.json$/.test(
        file,
      ) &&
      !contents.has("v1/" + file)
    )
      unlinkSync(join(dir, file));
  }
  return manifest;
}

export function buildProjectRegistry() {
  const history = join(project, "dist/registry-history.json");
  const previous =
    process.env.REGISTRY_PREVIOUS ||
    (existsSync(history) ? history : undefined);
  const manifest = buildRegistry({
    previous,
    history,
    baseRoot: process.env.REGISTRY_BASE,
  });
  console.log(
    "Built registry v1 " + manifest.revision.slice(0, 12) + " (4 shards)",
  );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) buildProjectRegistry();
