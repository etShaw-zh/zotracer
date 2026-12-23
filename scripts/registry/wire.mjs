import { validateRecord } from "./validate.mjs";
import { validateTaxonomy } from "./taxonomy.mjs";
import { journals, tools } from "./integrity.mjs";
import { normalizeIssn } from "./issn.mjs";

export function checkManifest(manifest) {
  return validateRecord("manifest", manifest);
}

// Validate the complete candidate before exposing any of its four parts.
export function checkCatalog(data) {
  const { taxonomy } = data;
  if (Object.keys(taxonomy).length !== 4) throw Error("Unexpected taxonomy");
  for (const name of ["disciplines", "topics", "agents", "tasks"])
    validateRecord("taxonomy", taxonomy[name]);
  // Original v1 packs had codes only. An intermediate pack with any
  // evidence fields must still supply the complete basis for its mappings.
  const legacyTaxonomy = !taxonomy.disciplines.entries.some(
    (entry) => "openalexScope" in entry || "openalexBasis" in entry,
  );
  const ids = validateTaxonomy(taxonomy, { legacyTaxonomy });
  for (const kind of ["journal", "connector", "skill"]) {
    const items = data[kind + "s"];
    if (!Array.isArray(items)) throw Error("Missing resource array");
    const rows = items.map((item) => {
      validateRecord(kind, item);
      if (
        item.status === "pending" ||
        item.sources?.some((s) => s.status === "pending")
      )
        throw Error("Unreviewed entry");
      for (const key of ["issn", "eissn"])
        if (item[key] && !normalizeIssn(item[key])) throw Error("Invalid ISSN");
      if (/\.example[/?"]/i.test(JSON.stringify(item)))
        throw Error("Example host");
      const file =
        kind === "journal"
          ? "journals/" + item.publisher + "/" + item.journalId + ".yaml"
          : kind + "s/" + item.id + ".yaml";
      return [file, item];
    });
    if (kind === "journal") journals(rows, ids);
    else tools(rows, ids, kind);
  }
}

export function checkWithdrawal(kind, item) {
  if (item.status !== "withdrawn") throw Error("Invalid withdrawal");
  if (kind === "journals") {
    if (
      typeof item.sourceId !== "string" ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.sourceId) ||
      !["online-first", "current-issue", "all", "topic"].includes(item.scope) ||
      typeof item.statusReason !== "string" ||
      !item.statusReason.trim() ||
      Object.keys(item).length !== 4
    )
      throw Error("Invalid source withdrawal");
  } else validateRecord(kind === "skills" ? "skill" : "connector", item);
}
