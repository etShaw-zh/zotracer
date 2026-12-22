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
  const codes = new Set(
    topics.map((t) => String(t.subfield?.id).split("/").pop()),
  );
  const disciplines = taxonomy.entries
    .filter((d) => d.parent && d.openalex?.some((code) => codes.has(code)))
    .map((d) => d.id);
  return { issns, invalidIssn, topics, disciplines };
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
