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
