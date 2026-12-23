// Build the same offline catalog for PR checks and the production site.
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
import {
  digest,
  json,
  readHistory,
  snapshot,
} from "./registry/pages-history.mjs";
import {
  readAdapters,
  releaseAdapters,
  v1Release,
  checkAdapterContinuity,
  replayAdapters,
} from "./registry/adapters.mjs";
import {
  checkRuleManifest,
  checkRulePayload,
  checkRuleV2Manifest,
  checkRuleV2Payload,
} from "../src/modules/feeds/ruleWire.ts";

const project = fileURLToPath(new URL("../", import.meta.url));
const kinds = ["taxonomy", "journals", "connectors", "skills"];
const gracePeriod = 7 * 86400_000;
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
  if (!kinds.includes(kind) && kind !== "rules")
    throw new Error("Unknown registry shard");
  const folder = kind === "rules" ? "rss" : "v1";
  const text = json(data);
  const sha256 = digest(text);
  const bytes = Buffer.byteLength(text);
  if (bytes > 8 * 1024 * 1024) throw Error(kind + " shard exceeds 8 MiB");
  return {
    text,
    file: {
      path: `${folder}/${kind}.${sha256}.json`,
      sha256,
      bytes,
    },
  };
}

function v2Shard(platform, data) {
  const text = json(data);
  const sha256 = digest(text);
  const bytes = Buffer.byteLength(text);
  if (bytes > 8 * 1024 * 1024)
    throw Error(platform + " v2 rules shard exceeds 8 MiB");
  return {
    text,
    file: {
      path: "rss/v2/" + platform + "." + sha256 + ".json",
      sha256,
      bytes,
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
  const { manifest, catalog, retained, rss } = readHistory(path);
  validateRecord("manifest", manifest, path);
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
  if (rss !== undefined) {
    const index = checkRuleManifest(rss.manifest);
    const { file } = shard("rules", rss.payload);
    if (
      index.journalsSha256 !== manifest.files.journals.sha256 ||
      file.sha256 !== index.file.sha256 ||
      file.bytes !== index.file.bytes
    )
      throw Error("Previous RSS rules do not match their index");
    checkRulePayload(rss.payload, index, catalog.journals);
    if (rss.v2 !== undefined) {
      const v2 = checkRuleV2Manifest(rss.v2.manifest);
      if (v2.journalsSha256 !== manifest.files.journals.sha256)
        throw Error("Previous RSS v2 rules do not match the catalog");
      const payloads = new Map(
        (rss.v2.payloads ?? []).map((item) => [item.platform, item.payload]),
      );
      if (payloads.size !== Object.keys(v2.platforms).length)
        throw Error("Previous RSS v2 payloads do not match their index");
      for (const [name, entry] of Object.entries(v2.platforms)) {
        const payload = payloads.get(name);
        if (!payload) throw Error("Missing previous RSS v2 platform");
        const { file: shardFile } = v2Shard(name, payload);
        if (
          shardFile.sha256 !== entry.file.sha256 ||
          shardFile.bytes !== entry.file.bytes
        )
          throw Error("Previous RSS v2 shard does not match its index");
        checkRuleV2Payload(payload, v2, name, catalog.journals);
      }
    }
  }
  return { manifest, catalog, retained, rss };
}

function ruleFiles({ rules, withdrawn }, journals, journalsSha256, now, prior) {
  const payload = { journalsSha256, rules };
  const { file, text } = shard("rules", payload);
  const unchanged =
    prior?.manifest.file.sha256 === file.sha256 &&
    json(prior.manifest.withdrawn) === json(withdrawn);
  const manifest = checkRuleManifest({
    schemaVersion: 1,
    generatedAt: unchanged ? prior.manifest.generatedAt : now.toISOString(),
    journalsSha256,
    versions: Object.fromEntries(rules.map((r) => [r.id, r.version])),
    withdrawn,
    file,
  });
  if (Buffer.byteLength(json(manifest)) > 64 * 1024)
    throw Error("RSS manifest exceeds 64 KiB");
  const bindings = checkRulePayload(payload, manifest, journals);
  return { manifest, payload, text, bindings };
}

function ruleV2Files(
  { rules, withdrawn },
  journals,
  journalsSha256,
  now,
  prior,
) {
  const byPlatform = new Map();
  for (const rule of rules) {
    const list = byPlatform.get(rule.platform) ?? [];
    list.push(rule);
    byPlatform.set(rule.platform, list);
  }
  const platforms = {};
  const payloads = [];
  let unchanged = Boolean(prior);
  for (const name of [...byPlatform.keys()].sort()) {
    const platformRules = byPlatform.get(name);
    const payload = { platform: name, journalsSha256, rules: platformRules };
    const { file, text } = v2Shard(name, payload);
    const platformWithdrawn = withdrawn.filter((id) =>
      id.startsWith(name + "-"),
    );
    const entry = checkRuleV2Manifest({
      schemaVersion: 2,
      minEngineVersion: 2,
      generatedAt: now.toISOString(),
      journalsSha256,
      withdrawn,
      platforms: {
        [name]: {
          platform: name,
          versions: Object.fromEntries(
            platformRules.map((rule) => [rule.id, rule.version]),
          ),
          withdrawn: platformWithdrawn,
          file,
        },
      },
    }).platforms[name];
    platforms[name] = entry;
    payloads.push({ platform: name, payload, file, text });
    const previous = prior?.manifest.platforms?.[name];
    if (
      !previous ||
      previous.file.sha256 !== file.sha256 ||
      previous.file.bytes !== file.bytes ||
      json(previous.versions) !== json(entry.versions) ||
      json(previous.withdrawn) !== json(entry.withdrawn)
    )
      unchanged = false;
  }
  if (
    !prior ||
    json(Object.keys(prior.manifest.platforms)) !==
      json(Object.keys(platforms)) ||
    json(prior.manifest.withdrawn) !== json(withdrawn)
  )
    unchanged = false;
  const generatedAt = unchanged
    ? prior.manifest.generatedAt
    : now.toISOString();
  const manifest = checkRuleV2Manifest({
    schemaVersion: 2,
    minEngineVersion: 2,
    generatedAt,
    journalsSha256,
    withdrawn,
    platforms,
  });
  if (Buffer.byteLength(json(manifest)) > 64 * 1024)
    throw Error("RSS v2 manifest exceeds 64 KiB");
  const bindings = new Map();
  for (const { platform, payload } of payloads) {
    const entries = checkRuleV2Payload(payload, manifest, platform, journals);
    for (const [sourceId, rule] of entries) {
      if (bindings.has(sourceId))
        throw Error("RSS v2 duplicate source binding: " + sourceId);
      bindings.set(sourceId, rule);
    }
  }
  return { manifest, payloads, bindings };
}

function verifyAdapters(root, reviewed, journals, journalsSha256, now) {
  const { manifest, text, bindings } = ruleFiles(
    reviewed,
    journals,
    journalsSha256,
    now,
  );
  replayAdapters(root, bindings);
  return { manifest, text };
}

// Isolated profiles may exercise every reviewed binding. This path never
// writes the site or its deployment history.
export function buildPilotRules(
  root,
  journals,
  journalsSha256,
  now = new Date(),
) {
  if (digest(json(journals)) !== journalsSha256)
    throw Error("Pilot journals do not match their digest");
  return verifyAdapters(
    root,
    readAdapters(root),
    journals,
    journalsSha256,
    now,
  );
}

function prepareRules(root, baseRoot, journals, journalsSha256, now, prior) {
  const reviewed = readAdapters(root);
  const base = baseRoot && readAdapters(baseRoot);
  if (base) checkAdapterContinuity(base, reviewed);
  if (prior?.reviewed) checkAdapterContinuity(prior.reviewed, reviewed);
  verifyAdapters(root, reviewed, journals, journalsSha256, now);

  const release = releaseAdapters(root, reviewed);
  // Older PR bases had no release list. Actual deployments, including
  // legacy ones, always protect the exact rules clients received.
  if (base && existsSync(join(baseRoot, "rss-release.json")))
    checkAdapterContinuity(releaseAdapters(baseRoot, base), release);
  if (prior) {
    const previousRules = new Map(
      prior.payload.rules.map((rule) => [rule.id, rule]),
    );
    for (const { payload } of prior.v2?.payloads ?? [])
      for (const rule of payload.rules) previousRules.set(rule.id, rule);
    checkAdapterContinuity(
      {
        rules: [...previousRules.values()],
        withdrawn: [
          ...new Set([
            ...prior.manifest.withdrawn,
            ...(prior.v2?.manifest.withdrawn ?? []),
          ]),
        ],
      },
      release,
    );
  }
  const legacy = v1Release(release);
  const { manifest, payload, text } = ruleFiles(
    legacy,
    journals,
    journalsSha256,
    now,
    prior,
  );
  const v2 = ruleV2Files(release, journals, journalsSha256, now, prior?.v2);
  return { manifest, payload, text, reviewed, v2 };
}

function writeJSON(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + ".tmp";
  writeFileSync(temp, json(data));
  renameSync(temp, path);
}

// Convert the freshly read, validated catalog to the original v1 contract
// before hashing it. Mapping evidence belongs to the maintainer's vocabulary.
// Intermediate clients reject codes without evidence; older clients reject
// the evidence keys. Neither client uses OpenAlex codes for browsing.
function projectV1(catalog) {
  for (const entry of catalog.taxonomy.disciplines.entries) {
    delete entry.openalex;
    delete entry.openalexScope;
    delete entry.openalexBasis;
  }
  // Only the public v1 representation requires a numeric patch component.
  // The original two-part version stays in the YAML and verification report.
  for (const journal of catalog.journals)
    for (const source of journal.sources)
      for (const evidence of Object.values(source.verification ?? {}))
        if (/^\d+\.\d+$/.test(evidence.zoteroVersion))
          evidence.zoteroVersion += ".0";
}

function prepare(root, now, prior, baseRoot) {
  for (const folder of ["", ...kinds]) {
    const dir = join(root, folder);
    if (!lstatSync(dir).isDirectory())
      throw new Error(dir + " must be a directory");
  }
  const catalog = readCatalog(root, prior?.catalog);
  if (baseRoot)
    checkContinuity(
      readCatalog(baseRoot, undefined, { legacyTaxonomy: true }),
      catalog,
    );
  checkRelease(catalog);
  projectV1(catalog);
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
  const {
    manifest: index,
    payload,
    text: ruleText,
    reviewed,
    v2,
  } = prepareRules(
    root,
    baseRoot,
    catalog.journals,
    manifest.files.journals.sha256,
    now,
    prior?.rss,
  );
  const contents = new Map();
  contents.set(index.file.path, ruleText);
  for (const { file, text } of v2.payloads) contents.set(file.path, text);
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
    if (prior.rss)
      retain({
        kind: "rules",
        data: prior.rss.payload,
        until: now.getTime() + gracePeriod,
      });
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
  const rssDir = join(outDir, "rss");
  mkdirSync(rssDir, { recursive: true });
  mkdirSync(join(rssDir, "v2"), { recursive: true });
  for (const [path, text] of contents) writeFileSync(join(outDir, path), text);
  writeJSON(
    history,
    snapshot({
      manifest,
      catalog,
      retained,
      // Keep the full continuity reference in the private artifact only.
      rss: {
        manifest: index,
        payload,
        reviewed,
        v2: {
          manifest: v2.manifest,
          payloads: v2.payloads.map(({ platform, payload }) => ({
            platform,
            payload,
          })),
        },
      },
    }),
  );
  writeJSON(join(rssDir, "manifest.json"), index);
  writeJSON(join(rssDir, "v2", "manifest.json"), v2.manifest);
  writeJSON(join(outDir, "manifest.json"), manifest);
  for (const file of readdirSync(rssDir)) {
    if (
      /^rules\.[a-f0-9]{64}\.json$/.test(file) &&
      !contents.has("rss/" + file)
    )
      unlinkSync(join(rssDir, file));
  }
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

export function buildProjectRegistry(outDir) {
  const history = join(project, "dist/registry-history.json");
  const previous =
    process.env.REGISTRY_PREVIOUS ||
    (existsSync(history) ? history : undefined);
  const manifest = buildRegistry({
    outDir,
    previous,
    history,
    baseRoot: process.env.REGISTRY_BASE,
  });
  console.log(
    "Built registry v1 " +
      manifest.revision.slice(0, 12) +
      " (4 shards) and independent RSS rules",
  );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) buildProjectRegistry();
