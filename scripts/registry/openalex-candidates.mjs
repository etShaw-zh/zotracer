// Maintainer-only comparison. Feed discovery and approval are separate steps.
import { readJournalInventory } from "./catalog.mjs";
import { normalizeIssn, sourceMetadata, titleKey } from "./candidates.mjs";
import { checkPublicUrl } from "./validate.mjs";

export const CANDIDATE_TEMPLATE_VERSION = 1;

const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

function homepage(raw) {
  try {
    checkPublicUrl(raw, "homepage");
    return new URL(raw).href;
  } catch {
    return null;
  }
}

function describe(item, taxonomy) {
  const {
    issns,
    invalidIssn,
    topics,
    disciplines,
    unknownCodes,
    ambiguousCodes,
  } = sourceMetadata(item, taxonomy.disciplines);
  // The same topic may be present in both topics and topic_share.
  const evidence = new Map();
  for (const topic of topics) {
    const fields = {
      id: text(topic.id),
      name: text(topic.display_name),
      subfield: text(topic.subfield?.id),
    };
    if (fields.id || fields.name || fields.subfield)
      evidence.set(JSON.stringify(fields), fields);
  }
  const names = new Set(
    [...evidence.values()].filter((t) => t.name).map((t) => titleKey(t.name)),
  );
  const suggestedTopics = taxonomy.topics.entries
    .filter((t) =>
      Object.values(t.name).some((name) => names.has(titleKey(name))),
    )
    .map((t) => t.id);
  return {
    id: /^https:\/\/openalex\.org\/S\d+$/.test(text(item.id))
      ? item.id.trim()
      : null,
    title: text(item.display_name),
    issnL: normalizeIssn(item.issn_l),
    issns: issns.sort(),
    invalidIssn,
    homepage: homepage(text(item.homepage_url)),
    hostOrganization: {
      id: text(item.host_organization),
      name: text(item.host_organization_name),
    },
    topics: [...evidence.keys()].sort().map((k) => evidence.get(k)),
    disciplines,
    unknownCodes,
    ambiguousCodes,
    suggestedTopics,
  };
}

function index(entries, keys) {
  const map = new Map();
  for (const entry of entries) {
    for (const key of keys(entry)) {
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(entry);
    }
  }
  return map;
}

function catalogSnapshot(journals) {
  const records = journals.map((j) => ({
    journalId: j.journalId,
    title: j.title,
    aliases: j.aliases ?? [],
    publisher: j.publisher,
    homepage: j.homepage,
    issns: [j.issn, j.eissn].map(normalizeIssn).filter(Boolean).sort(),
    classification: j.classification,
    classificationBasis: j.classificationBasis,
    sources: j.sources.map(({ sourceId, scope, status, statusReason }) => ({
      sourceId,
      scope,
      status,
      statusReason,
    })),
  }));
  const sources = records.flatMap((j) => j.sources);
  return {
    inventory: {
      journals: records.length,
      verifiedSources: sources.filter((s) =>
        ["active", "degraded"].includes(s.status),
      ).length,
      pendingSources: sources.filter((s) => s.status === "pending").length,
    },
    byIssn: index(records, (j) => j.issns),
    byTitle: index(records, (j) => [j.title, ...j.aliases].map(titleKey)),
  };
}

function lookup(row, catalog) {
  const key = row.title && titleKey(row.title);
  const byIssn = new Set(
    row.issns.flatMap((i) => [...(catalog.byIssn.get(i) ?? [])]),
  );
  const current = [
    ...new Set([...byIssn, ...(catalog.byTitle.get(key) ?? [])]),
  ];
  return { ...row, current, match: byIssn.size ? "issn" : "title" };
}

function compare(row, batch) {
  const { current } = row;
  const key = row.title && titleKey(row.title);
  const conflicts = [];
  if (batch.byId.get(row.id)?.size > 1) conflicts.push("source-id");
  if (batch.byTitle.get(key)?.size > 1) conflicts.push("batch-title");
  if (row.issns.some((i) => batch.byIssn.get(i).size > 1))
    conflicts.push("batch-issn");
  if (current.length > 1) conflicts.push("multiple-journals");
  const journal = current.length === 1 ? current[0] : null;
  if (batch.byJournal.get(journal)?.size > 1) conflicts.push("batch-journal");
  if (journal?.issns.length && row.issns.length && row.match !== "issn")
    conflicts.push("different-issn");

  const missing = [];
  if (!row.id) missing.push("id");
  if (!row.title) missing.push("title");
  if (!row.issns.length) missing.push("issn");
  else if (row.invalidIssn) missing.push("valid-issn");
  if (!row.homepage) missing.push("homepage");

  let match = null;
  const changes = [];
  if (journal && !conflicts.length) {
    match = row.match;
    if (key && key !== titleKey(journal.title)) changes.push("title");
    if (row.homepage && row.homepage !== homepage(journal.homepage))
      changes.push("homepage");
    if (
      !row.invalidIssn &&
      row.issns.length &&
      row.issns.join() !== journal.issns.join()
    )
      changes.push("issns");
  }
  let decision = journal ? "matched" : "new";
  if (changes.length) decision = "changed";
  if (missing.length) decision = "incomplete";
  if (conflicts.length) decision = "conflict";
  return { ...row, decision, match, changes, conflicts, missing };
}

export function compareSources(pages, inventory = readJournalInventory()) {
  const catalog = catalogSnapshot(inventory.journals);
  const summary = {
    new: 0,
    matched: 0,
    changed: 0,
    conflict: 0,
    incomplete: 0,
    excluded: 0,
    duplicates: 0,
  };
  const seen = new Map();
  const positions = pages.map((page, i) => {
    if (!Array.isArray(page?.results))
      throw new Error("Expected OpenAlex results array");
    const { meta } = page;
    for (const item of page.results) {
      if (item?.type !== "journal") {
        summary.excluded++;
        continue;
      }
      const row = describe(item, inventory.taxonomy);
      const signature = JSON.stringify(row);
      const prior = seen.get(signature);
      if (prior) {
        summary.duplicates++;
        if (prior.pages.at(-1) !== i + 1) prior.pages.push(i + 1);
        continue;
      }
      row.pages = [i + 1];
      seen.set(signature, row);
    }
    return {
      page: i + 1,
      sourcePage: Number.isSafeInteger(meta?.page) ? meta.page : null,
      cursor: text(meta?.cursor),
      nextCursor: text(meta?.next_cursor),
      collectedAt: text(meta?.collectedAt),
      filter: text(meta?.filter),
    };
  });
  // Index the entire batch first so even a collision on the final page marks both rows.
  const rows = [...seen.values()].map((row) => lookup(row, catalog));
  const batch = {
    byId: index(rows, (r) => (r.id ? [r.id] : [])),
    byTitle: index(rows, (r) => (r.title ? [titleKey(r.title)] : [])),
    byIssn: index(rows, (r) => r.issns),
    byJournal: index(rows, (r) => (r.current.length === 1 ? r.current : [])),
  };
  const candidates = rows.map((row) => {
    const result = compare(row, batch);
    summary[result.decision]++;
    return result;
  });
  return {
    upstream: "openalex",
    templateVersion: CANDIDATE_TEMPLATE_VERSION,
    inventory: catalog.inventory,
    pages: positions,
    summary,
    candidates,
  };
}
