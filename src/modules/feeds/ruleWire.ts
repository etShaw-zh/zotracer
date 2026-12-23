import type { JournalEntry, JournalSource } from "../registryTypes";
import { resolveRule, type FeedSource } from "./rules.ts";

export type RuleManifest = {
  schemaVersion: 1;
  generatedAt: string;
  journalsSha256: string;
  versions: Record<string, number>;
  withdrawn: string[];
  file: { path: string; bytes: number; sha256: string };
};

export type FeedRule = {
  source: FeedSource;
  rule: unknown;
  adapterId: string;
  version: number;
};

function ensure(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid RSS rule registry");
}

function object(
  value: unknown,
  keys?: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (!keys ||
      (Object.keys(value).length === keys.length &&
        keys.every((k) => Object.hasOwn(value, k))))
  );
}

function digest(value: unknown) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function validId(value: unknown) {
  return (
    typeof value === "string" &&
    value.length <= 100 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*-rss$/.test(value)
  );
}

export function checkRuleWithdrawals(
  value: unknown,
): asserts value is string[] {
  ensure(
    Array.isArray(value) &&
      value.every(validId) &&
      new Set(value).size === value.length,
  );
}

// Both the Node publisher and the plugin enforce the same closed wire format.
// A rule file is always addressed by its own bytes, never a supplied URL.
export function checkRuleManifest(value: unknown): RuleManifest {
  ensure(
    object(value, [
      "schemaVersion",
      "generatedAt",
      "journalsSha256",
      "versions",
      "withdrawn",
      "file",
    ]),
  );
  const {
    schemaVersion,
    generatedAt,
    journalsSha256,
    versions,
    withdrawn,
    file,
  } = value;
  ensure(
    schemaVersion === 1 &&
      typeof generatedAt === "string" &&
      Number.isFinite(Date.parse(generatedAt)) &&
      new Date(generatedAt).toISOString() === generatedAt &&
      digest(journalsSha256),
  );
  ensure(
    object(file, ["path", "bytes", "sha256"]) &&
      digest(file.sha256) &&
      file.path === "rss/rules." + file.sha256 + ".json" &&
      typeof file.bytes === "number" &&
      Number.isInteger(file.bytes) &&
      file.bytes > 0 &&
      file.bytes <= 8 * 1024 * 1024,
  );
  checkRuleWithdrawals(withdrawn);
  ensure(object(versions));
  const revoked = new Set(withdrawn);
  for (const [id, version] of Object.entries(versions)) {
    ensure(
      validId(id) &&
        !revoked.has(id) &&
        typeof version === "number" &&
        Number.isInteger(version) &&
        version > 0 &&
        version <= 2147483647,
    );
  }
  return value as RuleManifest;
}

function officialSource(
  journal: JournalEntry,
  source: JournalSource,
  adapter: string,
): FeedSource {
  ensure(
    (source.status === "active" || source.status === "degraded") &&
      source.scope === "all" &&
      source.sourceId === journal.journalId + "-all" &&
      source.officialUrl &&
      source.verification?.official &&
      journal.eissn &&
      journal.publisher ===
        (adapter === "springer" ? "springer-nature" : "frontiers"),
  );
  return {
    sourceId: source.sourceId,
    url: source.officialUrl,
    adapter,
    homepage: journal.homepage,
    journal: journal.title,
    issn: journal.eissn,
  };
}

export function checkRulePayload(
  value: unknown,
  manifest: RuleManifest,
  journals: readonly JournalEntry[],
) {
  ensure(
    object(value, ["journalsSha256", "rules"]) &&
      value.journalsSha256 === manifest.journalsSha256 &&
      Array.isArray(value.rules) &&
      value.rules.length === Object.keys(manifest.versions).length,
  );
  const catalog = new Map<
    string,
    { journal: JournalEntry; source: JournalSource }
  >();
  for (const journal of journals) {
    for (const source of journal.sources) {
      ensure(!catalog.has(source.sourceId));
      catalog.set(source.sourceId, { journal, source });
    }
  }

  const pending = new Set(Object.keys(manifest.versions));
  const result = new Map<string, FeedRule>();
  for (const rule of value.rules) {
    ensure(
      object(rule) &&
        typeof rule.id === "string" &&
        pending.delete(rule.id) &&
        rule.version === manifest.versions[rule.id] &&
        typeof rule.platform === "string" &&
        Array.isArray(rule.bindings) &&
        rule.bindings.length > 0,
    );
    const codes = new Set<string>();
    for (const binding of rule.bindings) {
      ensure(
        object(binding) &&
          typeof binding.sourceId === "string" &&
          !result.has(binding.sourceId),
      );
      const entry = catalog.get(binding.sourceId);
      ensure(entry);
      const source = officialSource(entry.journal, entry.source, rule.platform);
      // resolveRule checks the entire template, platform URL and parameters.
      // The DOI prefix must also match the actual article at parse time.
      const resolved = resolveRule(source, rule);
      ensure(resolved && !codes.has(resolved.code));
      const { code, adapterId, version } = resolved;
      codes.add(code);
      if (rule.platform === "frontiers") source.code = code;
      result.set(source.sourceId, { source, rule, adapterId, version });
    }
  }
  return result;
}

export type RuleV2Platform = {
  platform: string;
  versions: Record<string, number>;
  withdrawn: string[];
  file: { path: string; bytes: number; sha256: string };
};

export type RuleV2Manifest = {
  schemaVersion: 2;
  minEngineVersion: 2;
  generatedAt: string;
  journalsSha256: string;
  withdrawn: string[];
  platforms: Record<string, RuleV2Platform>;
};

function platformName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    /^[a-z][a-z0-9-]*$/.test(value)
  );
}

// The v2 index is independent of the v1 bundle. Each platform is addressed by
// its own content-addressed shard and shares the catalog digest and withdrawals.
export function checkRuleV2Manifest(value: unknown): RuleV2Manifest {
  ensure(
    object(value, [
      "schemaVersion",
      "minEngineVersion",
      "generatedAt",
      "journalsSha256",
      "withdrawn",
      "platforms",
    ]),
  );
  const manifest = value as RuleV2Manifest;
  ensure(
    manifest.schemaVersion === 2 &&
      manifest.minEngineVersion === 2 &&
      typeof manifest.generatedAt === "string" &&
      Number.isFinite(Date.parse(manifest.generatedAt)) &&
      new Date(manifest.generatedAt).toISOString() === manifest.generatedAt &&
      digest(manifest.journalsSha256) &&
      Array.isArray(manifest.withdrawn) &&
      object(manifest.platforms),
  );
  checkRuleWithdrawals(manifest.withdrawn);
  const revoked = new Set(manifest.withdrawn);
  for (const [name, entry] of Object.entries(manifest.platforms)) {
    ensure(
      platformName(name) &&
        object(entry, ["platform", "versions", "withdrawn", "file"]) &&
        entry.platform === name,
    );
    const platform = entry as RuleV2Platform;
    checkRuleWithdrawals(platform.withdrawn);
    for (const id of platform.withdrawn) revoked.add(id);
    ensure(object(platform.versions));
    for (const [id, version] of Object.entries(platform.versions)) {
      ensure(
        validId(id) &&
          !revoked.has(id) &&
          typeof version === "number" &&
          Number.isInteger(version) &&
          version > 0 &&
          version <= 2147483647,
      );
    }
    ensure(
      object(platform.file, ["path", "bytes", "sha256"]) &&
        digest(platform.file.sha256) &&
        platform.file.path ===
          "rss/v2/" + name + "." + platform.file.sha256 + ".json" &&
        typeof platform.file.bytes === "number" &&
        Number.isInteger(platform.file.bytes) &&
        platform.file.bytes > 0 &&
        platform.file.bytes <= 8 * 1024 * 1024,
    );
  }
  return manifest;
}

function sourceCatalog(journals: readonly JournalEntry[]) {
  const catalog = new Map<
    string,
    { journal: JournalEntry; source: JournalSource }
  >();
  for (const journal of journals)
    for (const source of journal.sources) {
      ensure(!catalog.has(source.sourceId));
      catalog.set(source.sourceId, { journal, source });
    }
  return catalog;
}

export function checkRuleV2Payload(
  value: unknown,
  manifest: RuleV2Manifest,
  name: string,
  journals: readonly JournalEntry[],
) {
  const platform = manifest.platforms[name];
  ensure(
    platform &&
      object(value, ["platform", "journalsSha256", "rules"]) &&
      value.platform === name &&
      value.journalsSha256 === manifest.journalsSha256 &&
      Array.isArray(value.rules) &&
      value.rules.length === Object.keys(platform.versions).length,
  );
  const catalog = sourceCatalog(journals);
  const revoked = new Set([...manifest.withdrawn, ...platform.withdrawn]);
  const pending = new Set(Object.keys(platform.versions));
  const result = new Map<string, FeedRule>();
  const usedCodes = new Map<string, string>();
  for (const rule of value.rules) {
    ensure(
      object(rule) &&
        typeof rule.id === "string" &&
        pending.delete(rule.id) &&
        rule.version === platform.versions[rule.id] &&
        rule.platform === name &&
        !revoked.has(rule.id) &&
        typeof rule.schemaVersion === "number" &&
        [1, 2].includes(rule.schemaVersion) &&
        typeof rule.minEngineVersion === "number" &&
        ((rule.schemaVersion === 1 && rule.minEngineVersion === 1) ||
          (rule.schemaVersion === 2 && rule.minEngineVersion === 2)) &&
        Array.isArray(rule.bindings) &&
        rule.bindings.length > 0,
    );
    const codes = new Set<string>();
    for (const binding of rule.bindings) {
      ensure(
        object(binding) &&
          typeof binding.sourceId === "string" &&
          !result.has(binding.sourceId),
      );
      const entry = catalog.get(binding.sourceId);
      ensure(entry);
      const source = officialSource(
        entry.journal,
        entry.source,
        rule.platform as string,
      );
      const resolved = resolveRule(source, rule);
      ensure(resolved && !codes.has(resolved.code));
      const codeKey = resolved.adapterId + ":" + resolved.code;
      ensure(
        !usedCodes.has(codeKey) ||
          usedCodes.get(codeKey) === entry.journal.journalId,
      );
      usedCodes.set(codeKey, entry.journal.journalId);
      const { code, adapterId, version } = resolved;
      codes.add(code);
      if (rule.platform === "frontiers") source.code = code;
      result.set(source.sourceId, { source, rule, adapterId, version });
    }
  }
  ensure(pending.size === 0);
  return result;
}
