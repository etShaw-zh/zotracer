// Deterministic capacity probe for the 300 / 1,000 / 3,000 journal review
// nodes. It generates synthetic catalog data in memory and never fetches or
// writes to the published site.
import { fileURLToPath } from "node:url";

export const SCALE_LIMITS = Object.freeze({
  indexBytes: 64 * 1024,
  shardBytes: 8 * 1024 * 1024,
  bindingsPerRule: 500,
  reviewNodes: [300, 1000, 3000],
});

export function syntheticJournal(index) {
  const id = "scale-" + String(index).padStart(5, "0");
  return {
    journalId: id,
    title: "Synthetic Scale Journal " + id,
    publisher: "scale-publisher",
    homepage: "https://scale.org/journal/" + id,
    languages: ["en"],
    minPluginVersion: "2.3.0",
    classification: {
      primary: "education",
      secondary: ["computer-science"],
      topics: ["educational-technology"],
    },
    classificationBasis: "Synthetic scale probe journal for capacity testing.",
    sources: [
      {
        sourceId: id + "-all",
        scope: "all",
        officialUrl: "https://scale.org/journal/" + id + "/rss",
        preferred: "official",
        status: "degraded",
        statusReason: "Synthetic scale probe entry.",
        verification: {
          official: {
            verifiedAt: "2026-12-23T00:00:00Z",
            platform: "macOS 26.6.2 arm64",
            zoteroVersion: "10.0.11",
            stableIds: true,
            deduplicated: true,
            dateMeaning: "online-first",
            radar: "Synthetic scale probe reads stable titles and links.",
            fields: {
              title: "native",
              url: "native",
              authors: "native",
              date: "missing",
              abstract: "native",
              doi: "missing",
              journal: "missing",
              volume: "missing",
              issue: "missing",
              pages: "missing",
            },
          },
        },
      },
    ],
  };
}

export function partitionBindings(count, cap = SCALE_LIMITS.bindingsPerRule) {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new Error("Invalid binding count");
  if (!Number.isSafeInteger(cap) || cap < 1) throw new Error("Invalid cap");
  const groups = [];
  for (let start = 0; start < count; start += cap)
    groups.push(Math.min(cap, count - start));
  return groups;
}

export function measureScale(count) {
  if (!Number.isSafeInteger(count) || count < 1)
    throw new Error("Invalid scale count");
  const journals = Array.from({ length: count }, (_, i) =>
    syntheticJournal(i + 1),
  );
  const text = JSON.stringify(journals) + "\n";
  const journalsShardBytes = Buffer.byteLength(text);
  const groups = partitionBindings(count);
  const rules = groups.map((size, index) => ({
    id: "scale-" + index + "-rss",
    platform: "scale-platform",
    version: 1,
    bindings: Array.from({ length: size }, (_, i) => ({
      sourceId:
        "scale-" +
        String(index * SCALE_LIMITS.bindingsPerRule + i + 1).padStart(5, "0") +
        "-all",
      parameters: {
        journalId: String(index * SCALE_LIMITS.bindingsPerRule + i + 1),
      },
    })),
  }));
  const rulesShardBytes = Buffer.byteLength(
    JSON.stringify({ journalsSha256: "0".repeat(64), rules }) + "\n",
  );
  const manifestBytes = Buffer.byteLength(
    JSON.stringify({
      schemaVersion: 1,
      generatedAt: "2026-12-23T00:00:00Z",
      journalsSha256: "0".repeat(64),
      versions: Object.fromEntries(
        rules.map((rule) => [rule.id, rule.version]),
      ),
      withdrawn: [],
      file: {
        path: "rss/rules." + "0".repeat(64) + ".json",
        bytes: rulesShardBytes,
        sha256: "0".repeat(64),
      },
    }) + "\n",
  );
  const v2PlatformShardBytes = Buffer.byteLength(
    JSON.stringify({
      platform: "scale-platform",
      journalsSha256: "0".repeat(64),
      rules,
    }) + "\n",
  );
  const profile = {
    journals: count,
    journalsShardBytes,
    rulesShardBytes,
    v2PlatformShardBytes,
    manifestBytes,
    ruleCount: groups.length,
    maxBindings: Math.max(...groups),
    fitsV1Shard: journalsShardBytes <= SCALE_LIMITS.shardBytes,
    fitsRulesShard: rulesShardBytes <= SCALE_LIMITS.shardBytes,
    fitsV2Shard: v2PlatformShardBytes <= SCALE_LIMITS.shardBytes,
    fitsIndex: manifestBytes <= SCALE_LIMITS.indexBytes,
    withinBindingCap: groups.every(
      (size) => size <= SCALE_LIMITS.bindingsPerRule,
    ),
  };
  return {
    ...profile,
    issues: [
      !profile.fitsV1Shard ? "journals shard exceeds 8 MiB" : null,
      !profile.fitsRulesShard || !profile.fitsV2Shard
        ? "rules shard exceeds 8 MiB"
        : null,
      !profile.fitsIndex ? "manifest exceeds 64 KiB" : null,
      !profile.withinBindingCap ? "binding cap exceeded" : null,
    ].filter(Boolean),
    publishable:
      profile.fitsV1Shard &&
      profile.fitsRulesShard &&
      profile.fitsV2Shard &&
      profile.fitsIndex &&
      profile.withinBindingCap,
  };
}

export function runScaleProbe(nodes = SCALE_LIMITS.reviewNodes) {
  return {
    limits: SCALE_LIMITS,
    nodes: nodes.map((count) => measureScale(count)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(runScaleProbe(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
