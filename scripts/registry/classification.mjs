// Offline review helper for classification-only journal contributions.
import { titleKey } from "./candidates.mjs";
import { validateTaxonomy } from "./taxonomy.mjs";
import { validateRecord } from "./validate.mjs";

function taxonomyOf(inventory) {
  return inventory?.taxonomy ?? inventory;
}

function entriesFor(inventory, kind) {
  return taxonomyOf(inventory)?.[kind]?.entries ?? [];
}

function lookupFor(inventory, kind) {
  const entries = entriesFor(inventory, kind);
  const validIds = new Set(
    kind === "disciplines"
      ? entries.filter((e) => e.parent).map((e) => e.id)
      : entries.map((e) => e.id),
  );
  const map = new Map();
  const add = (label, id) => {
    if (typeof label !== "string" || !label.trim()) return;
    const key = titleKey(label);
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(id);
  };
  for (const entry of entries) {
    if (!validIds.has(entry.id)) continue;
    add(entry.id, entry.id);
    for (const value of Object.values(entry.name ?? {})) add(value, entry.id);
    for (const alias of entry.aliases ?? []) add(alias, entry.id);
    for (const old of entry.previousIds ?? []) add(old, entry.id);
  }
  return { map, validIds, entries };
}

export function resolveVocabularyValue(value, kind, inventory) {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Missing " + kind.slice(0, -1));
  const lookup = lookupFor(inventory, kind);
  const text = value.trim();
  if (lookup.validIds.has(text)) return text;
  const matches = [...(lookup.map.get(titleKey(text)) ?? [])];
  if (matches.length === 1) return matches[0];
  if (matches.length > 1)
    throw new Error("Ambiguous " + kind.slice(0, -1) + ": " + text);
  throw new Error("Unknown " + kind.slice(0, -1) + ": " + text);
}

function normalizeIdList(values, kind, field, inventory) {
  if (values == null) return undefined;
  if (!Array.isArray(values))
    throw new Error("classification." + field + " must be a list");
  const ids = [];
  for (const value of values) {
    const id = resolveVocabularyValue(value, kind, inventory);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function normalizeClassification(input, inventory, current = {}) {
  if (input == null || typeof input !== "object" || Array.isArray(input))
    throw new Error("Missing classification");
  for (const key of Object.keys(input)) {
    if (!["primary", "secondary", "topics"].includes(key))
      throw new Error("Unknown classification field: " + key);
  }
  const primaryValue =
    input.primary !== undefined ? input.primary : current.primary;
  if (primaryValue == null) throw new Error("Missing classification.primary");
  const primary = resolveVocabularyValue(
    primaryValue,
    "disciplines",
    inventory,
  );
  const secondary =
    normalizeIdList(
      input.secondary !== undefined ? input.secondary : current.secondary,
      "disciplines",
      "secondary",
      inventory,
    ) ?? [];
  const topics =
    normalizeIdList(
      input.topics !== undefined ? input.topics : current.topics,
      "topics",
      "topics",
      inventory,
    ) ?? [];
  if (secondary.includes(primary))
    throw new Error("classification.secondary repeats primary");
  const result = { primary };
  if (secondary.length) result.secondary = secondary;
  if (topics.length) result.topics = topics;
  return result;
}

export function findJournalByReference(reference, inventory) {
  if (typeof reference !== "string" || !reference.trim())
    throw new Error("Missing journal reference");
  const journals = inventory?.journals ?? [];
  const value = reference.trim();
  const byId = journals.find((j) => j.journalId === value);
  if (byId) return byId;
  const key = titleKey(value);
  const matches = journals.filter((j) =>
    [j.title, ...(j.aliases ?? [])].some((title) => titleKey(title) === key),
  );
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error("Ambiguous journal reference");
  throw new Error("Unknown journal reference");
}

export function buildClassificationRevision(journal, proposal, inventory) {
  if (!journal || typeof journal !== "object")
    throw new Error("Missing journal record");
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal))
    throw new Error("Missing classification proposal");
  const allowed = new Set([
    "journalId",
    "title",
    "classification",
    "classificationBasis",
    "multidisciplinary",
    "evidence",
    "issueNumber",
  ]);
  for (const key of Object.keys(proposal)) {
    if (!allowed.has(key))
      throw new Error("Only classification and classificationBasis may change");
  }
  if (proposal.journalId != null && proposal.journalId !== journal.journalId)
    throw new Error("Journal ID cannot change");
  if (proposal.title != null) {
    const titles = [journal.title, ...(journal.aliases ?? [])].map(titleKey);
    if (!titles.includes(titleKey(String(proposal.title))))
      throw new Error("Journal title does not match this record");
  }
  if (
    typeof proposal.classificationBasis !== "string" ||
    !proposal.classificationBasis.trim()
  )
    throw new Error("Missing classificationBasis");
  const basis = proposal.classificationBasis.trim();
  if (basis.length > 1024) throw new Error("classificationBasis too long");

  const updated = { ...journal };
  const changed = [];
  if (proposal.multidisciplinary === true) {
    if (proposal.classification !== undefined)
      throw new Error("Classification conflicts with multidisciplinary");
    if (updated.classification !== undefined) {
      delete updated.classification;
      changed.push("classification");
    }
    if (updated.multidisciplinary !== true) {
      updated.multidisciplinary = true;
      changed.push("multidisciplinary");
    }
  } else if (proposal.multidisciplinary === false) {
    if (proposal.classification === undefined && !journal.classification)
      throw new Error("Missing classification");
    if (updated.multidisciplinary === true) {
      delete updated.multidisciplinary;
      changed.push("multidisciplinary");
    }
  } else if (proposal.classification !== undefined) {
    const next = normalizeClassification(
      proposal.classification,
      inventory,
      journal.classification ?? {},
    );
    if (
      JSON.stringify(next) !== JSON.stringify(journal.classification ?? null)
    ) {
      updated.classification = next;
      changed.push("classification");
    }
  } else if (journal.multidisciplinary !== true) {
    throw new Error("Missing classification");
  }
  if (basis !== journal.classificationBasis) {
    updated.classificationBasis = basis;
    changed.push("classificationBasis");
  }
  if (!updated.classification && updated.multidisciplinary !== true)
    throw new Error("Missing classification");
  // Ensure no other field changed, then reuse the regular journal validator.
  for (const key of Object.keys(updated)) {
    if (
      !["classification", "classificationBasis", "multidisciplinary"].includes(
        key,
      ) &&
      JSON.stringify(updated[key]) !== JSON.stringify(journal[key])
    )
      throw new Error("Only classification and classificationBasis may change");
  }
  validateRecord("journal", updated);
  return { journal: updated, changed, basis };
}

export function classificationDiff(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [];
  for (const key of [...keys].sort()) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      changed.push(key);
  }
  return {
    changed,
    classificationOnly: changed.every((key) =>
      ["classification", "classificationBasis", "multidisciplinary"].includes(
        key,
      ),
    ),
  };
}

export function reviewClassificationProposals(journal, proposals, inventory) {
  if (!Array.isArray(proposals)) throw new Error("Invalid proposal list");
  const rows = proposals.map((proposal, index) => {
    const revised = buildClassificationRevision(journal, proposal, inventory);
    return {
      index,
      issueNumber: proposal.issueNumber ?? null,
      changed: revised.changed,
      diff: classificationDiff(journal, revised.journal),
      journal: revised.journal,
    };
  });
  const signature = (row) =>
    JSON.stringify({
      classification: row.journal.classification ?? null,
      multidisciplinary: row.journal.multidisciplinary ?? null,
    });
  const distinct = [...new Map(rows.map((r) => [signature(r), r])).values()];
  const conflicts = [];
  if (distinct.length > 1) {
    for (const field of ["primary", "secondary", "topics"]) {
      const values = uniqueValues(
        distinct.map((row) =>
          field === "primary"
            ? (row.journal.classification?.primary ?? null)
            : (row.journal.classification?.[field] ?? []),
        ),
      );
      if (values.length > 1)
        conflicts.push({
          field: "classification." + field,
          values,
        });
    }
    if (
      new Set(distinct.map((r) => r.journal.multidisciplinary === true)).size >
      1
    )
      conflicts.push({
        field: "multidisciplinary",
        values: distinct.map((r) => r.journal.multidisciplinary === true),
      });
  }
  return {
    journalId: journal.journalId,
    current: {
      classification: journal.classification ?? null,
      classificationBasis: journal.classificationBasis,
      multidisciplinary: journal.multidisciplinary === true,
    },
    proposals: rows.map(({ journal: _journal, ...row }) => row),
    conflicts,
    requiresReview: true,
    published: false,
  };
}

function uniqueValues(values) {
  const map = new Map();
  for (const value of values) map.set(JSON.stringify(value), value);
  return [...map.values()];
}
