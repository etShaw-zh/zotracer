import { normalizeIssn } from "../../../scripts/registry/issn.mjs";

// The caller supplies reviewed catalog data and the exact address in use.
// A rule contains no host, URL, executable expression or user credentials.
export type FeedSource = {
  sourceId: string;
  adapter: string;
  homepage: string;
  url: string;
  journal: string;
  issn: string;
  code?: string;
};

type RecordValue = Record<string, unknown>;
function closed(value: unknown, keys: string[]): value is RecordValue {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}
function slug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 100 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

function dateRule(value: unknown) {
  if (
    !closed(value, ["from", "transform", "meaning"]) ||
    value.transform !== "publication-day" ||
    (value.meaning !== "online-first" && value.meaning !== "issue") ||
    (value.from !== "item.pubdate" && value.from !== "item.pubDate")
  )
    return null;
  return {
    field: value.from === "item.pubdate" ? "pubdate" : "pubDate",
    meaning: value.meaning,
  } as const;
}

// Keep the executable set closed even if a caller skips the maintainer schema.
// A field can be disabled, but an unrecognized transformation invalidates the rule.
function selectedFields(value: unknown, platform: string) {
  const allowed = {
    doi: ["item.link", "verified-" + platform + "-doi"],
    journal: ["journal.title", "plain-text"],
    issn: ["journal.eissn", "issn"],
    authors: ["item.author", "ordered-authors"],
    abstract: ["item.description", "plain-text"],
  };
  if (!closed(value, ["date", ...Object.keys(allowed)])) return null;
  const date = dateRule(value.date);
  if (
    !date ||
    date.field !== (platform === "frontiers" ? "pubdate" : "pubDate")
  )
    return null;
  const fields = new Set<string>();
  for (const [name, [from, transform]] of Object.entries(allowed)) {
    if (!Object.hasOwn(value, name)) continue;
    const spec = value[name];
    if (
      !closed(spec, ["from", "transform"]) ||
      spec.from !== from ||
      spec.transform !== transform
    )
      return null;
    fields.add(name);
  }
  return { date, fields };
}

function parameter(platform: string, sourceId: string, value: unknown) {
  if (platform === "frontiers") {
    if (
      !/^frontiers-in-[a-z0-9-]+-all$/.test(sourceId) ||
      !closed(value, ["journalCode"]) ||
      typeof value.journalCode !== "string" ||
      !/^[a-z]{2,16}$/.test(value.journalCode)
    )
      return null;
    return value.journalCode;
  }
  if (
    !closed(value, ["journalId"]) ||
    typeof value.journalId !== "string" ||
    !/^[1-9]\d{0,11}$/.test(value.journalId) ||
    sourceId !== "springer-" + value.journalId + "-all"
  )
    return null;
  return value.journalId;
}

function matches(source: FeedSource, code: string) {
  if (
    typeof source.journal !== "string" ||
    !source.journal.trim() ||
    source.journal.length > 1024 ||
    /[<>\p{Cc}]/u.test(source.journal) ||
    typeof source.issn !== "string" ||
    normalizeIssn(source.issn) !== source.issn
  )
    return false;
  if (source.adapter === "frontiers") {
    const name = source.sourceId.slice("frontiers-in-".length, -"-all".length);
    return (
      source.homepage === "https://www.frontiersin.org/journals/" + name &&
      source.url === source.homepage + "/rss" &&
      (source.code === undefined || source.code === code)
    );
  }
  return (
    source.homepage === "https://link.springer.com/journal/" + code &&
    source.url ===
      "https://link.springer.com/search.rss?facet-journal-id=" + code
  );
}

export function resolveRule(source: FeedSource, rule: unknown) {
  if (
    !closed(rule, [
      "schemaVersion",
      "version",
      "minEngineVersion",
      "status",
      "platform",
      "id",
      "maintainer",
      "example",
      "evidence",
      "fields",
      "bindings",
    ]) ||
    ![
      [1, 1],
      [2, 2],
    ].some(
      ([schema, engine]) =>
        rule.schemaVersion === schema && rule.minEngineVersion === engine,
    ) ||
    typeof rule.version !== "number" ||
    !Number.isInteger(rule.version) ||
    rule.version < 1 ||
    rule.version > 2147483647 ||
    rule.status !== "active" ||
    (rule.platform !== "frontiers" && rule.platform !== "springer") ||
    rule.id !== rule.platform + "-rss" ||
    rule.example !== rule.platform ||
    !slug(rule.maintainer) ||
    !slug(rule.evidence) ||
    !Array.isArray(rule.bindings) ||
    !rule.bindings.length ||
    rule.bindings.length > 500 ||
    source?.adapter !== rule.platform
  )
    return null;
  const base = selectedFields(rule.fields, rule.platform);
  if (!base) return null;
  const seen = new Set<string>();
  let selected = null;
  for (const binding of rule.bindings) {
    if (
      !closed(binding, ["sourceId", "parameters", "exception"]) ||
      !slug(binding.sourceId) ||
      seen.has(binding.sourceId)
    )
      return null;
    seen.add(binding.sourceId);
    const code = parameter(rule.platform, binding.sourceId, binding.parameters);
    if (!code) return null;
    let date = base.date;
    if (Object.hasOwn(binding, "exception")) {
      const exception = binding.exception;
      if (
        !closed(exception, ["example", "date"]) ||
        !slug(exception.example) ||
        exception.example === rule.example
      )
        return null;
      const override = dateRule(exception.date);
      if (!override) return null;
      date = override;
    }
    if (source.sourceId === binding.sourceId && matches(source, code))
      selected = {
        platform: rule.platform,
        adapterId: rule.id,
        version: rule.version,
        code,
        date,
        fields: base.fields,
      };
  }
  return selected;
}
