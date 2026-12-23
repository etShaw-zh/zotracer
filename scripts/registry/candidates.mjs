// Offline maintainer aid. Input comes from an Issue and an optional saved
// OpenAlex Sources response, never from a contributor-supplied executable.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { checkPublicUrl } from "./validate.mjs";

import { normalizeIssn } from "./issn.mjs";
export { normalizeIssn };
export const titleKey = (title) =>
  title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

// Map OpenAlex subfield IDs to reviewed CRDC-FOR discipline groups. Unknown
// and ambiguous codes stay visible for manual review instead of guessing.
export function mapOpenAlexCodes(codes, taxonomy = {}) {
  const entries = Array.isArray(taxonomy.entries)
    ? taxonomy.entries
    : Array.isArray(taxonomy)
      ? taxonomy
      : [];
  const valid = [
    ...new Set(
      (Array.isArray(codes) ? codes : [])
        .map((code) => String(code).split("/").pop())
        .filter((code) => /^[1-9][0-9]{3}$/.test(code)),
    ),
  ].sort();
  const groups = entries.filter(
    (d) => d.parent && Array.isArray(d.openalex) && d.openalex.length,
  );
  const mapped = new Set(groups.flatMap((d) => d.openalex));
  const disciplines = groups
    .filter((d) => d.openalex.some((code) => valid.includes(code)))
    .map((d) => d.id)
    .sort();
  return {
    codes: valid,
    disciplines,
    unknownCodes: valid.filter((code) => !mapped.has(code)),
    ambiguousCodes: valid.filter(
      (code) => groups.filter((d) => d.openalex.includes(code)).length > 1,
    ),
  };
}

export function sourceMetadata(item, taxonomy) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const identifiers = [item.issn_l, ...list(item.issn)]
    .filter((raw) => raw != null)
    .map(normalizeIssn);
  const issns = [...new Set(identifiers.filter(Boolean))];
  const invalidIssn =
    identifiers.includes(null) ||
    (item.issn != null && !Array.isArray(item.issn));
  const topics = [...list(item.topics), ...list(item.topic_share)].filter(
    Boolean,
  );
  const mapped = mapOpenAlexCodes(
    topics.map((t) => t.subfield?.id),
    taxonomy,
  );
  return {
    issns,
    invalidIssn,
    topics,
    disciplines: mapped.disciplines,
    unknownCodes: mapped.unknownCodes,
    ambiguousCodes: mapped.ambiguousCodes,
  };
}

export function suggestJournal(
  journal,
  response = { results: [] },
  disciplines,
) {
  for (const key of ["title", "homepage", "feedUrl", "scope"]) {
    if (typeof journal?.[key] !== "string" || !journal[key].trim())
      throw new Error("Missing " + key);
  }
  for (const key of ["homepage", "feedUrl"]) checkPublicUrl(journal[key], key);
  if (
    !["online-first", "current-issue", "all", "topic"].includes(journal.scope)
  )
    throw new Error("Unknown scope");
  const issn = normalizeIssn(journal.issn);
  if (journal.issn != null && !issn) throw new Error("Invalid issn");
  const taxonomy =
    disciplines ??
    parse(
      readFileSync(
        new URL("../../registry/taxonomy/disciplines.yaml", import.meta.url),
        "utf8",
      ),
    );
  const candidates = [];
  for (const item of response.results) {
    if (
      typeof item.display_name !== "string" ||
      !/^https:\/\/openalex\.org\/S\d+$/.test(item.id)
    )
      continue;
    const { issns, disciplines } = sourceMetadata(item, taxonomy);
    if (
      issn
        ? !issns.includes(issn)
        : titleKey(journal.title) !== titleKey(item.display_name)
    )
      continue;
    candidates.push({
      id: item.id,
      title: item.display_name,
      match: issn ? "issn" : "title",
      issns,
      disciplines,
    });
  }
  return { status: "pending", candidates };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [submission, openalex] = process.argv.slice(2);
  if (!submission)
    throw new Error(
      "Usage: node scripts/registry/candidates.mjs journal.json [sources.json]",
    );
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  console.log(
    JSON.stringify(
      suggestJournal(read(submission), openalex ? read(openalex) : undefined),
      null,
      2,
    ),
  );
}
