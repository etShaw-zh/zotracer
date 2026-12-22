// Offline maintainer aid. Input comes from an Issue and an optional saved
// OpenAlex Sources response, never from a contributor-supplied executable.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { checkPublicUrl } from "./validate.mjs";

export function normalizeIssn(raw) {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toUpperCase();
  if (!/^\d{4}-?\d{3}[\dX]$/.test(text)) return null;
  const digits = text.replace("-", "");
  const sum = [...digits].reduce(
    (acc, d, i) => acc + (d === "X" ? 10 : Number(d)) * (8 - i),
    0,
  );
  if (!sum || sum % 11 !== 0) return null;
  return digits.slice(0, 4) + "-" + digits.slice(4);
}

const titleKey = (title) =>
  title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function suggestJournal(journal, response = { results: [] }) {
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
  const taxonomy = parse(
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
    const issns = [
      ...new Set(
        [item.issn_l, ...(item.issn ?? [])].map(normalizeIssn).filter(Boolean),
      ),
    ];
    if (
      issn
        ? !issns.includes(issn)
        : titleKey(journal.title) !== titleKey(item.display_name)
    )
      continue;
    const codes = new Set(
      [...(item.topics ?? []), ...(item.topic_share ?? [])].map((t) =>
        String(t.subfield?.id).split("/").pop(),
      ),
    );
    const disciplines = taxonomy.entries
      .filter((d) => d.parent && d.openalex?.some((code) => codes.has(code)))
      .map((d) => d.id);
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
