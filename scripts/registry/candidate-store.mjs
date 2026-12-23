// Local maintainer store. Records stay under ignored logs/ and never publish
// directly to the registry, website, or plugin snapshots.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { normalizeIssn, titleKey } from "./candidates.mjs";
import { suggestJournal } from "./candidates.mjs";
import {
  compareSources,
  CANDIDATE_TEMPLATE_VERSION,
} from "./openalex-candidates.mjs";
import { readJournalInventory } from "./catalog.mjs";
import { checkPublicUrl } from "./validate.mjs";

export const SCHEMA_VERSION = 1;
export const STORE_PATH = ["logs", "candidates"];
export const SCOPES = ["online-first", "current-issue", "all", "topic"];
export const CONTRIBUTION_KINDS = [
  "openalex",
  "title-lead",
  "full-submission",
  "classification",
  "retest",
];
export const VERIFICATION_STATUSES = [
  "pending",
  "passed",
  "failed",
  "blocked",
  "deferred",
  "withdrawn",
];
export const REVIEW_DECISIONS = [
  "pending",
  "accepted",
  "needs-info",
  "conflict",
  "deferred",
  "rejected",
  "withdrawn",
];
const batchName = /^[a-zA-Z0-9_-]{1,64}$/;
const taskIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const text = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const list = (value) => (Array.isArray(value) ? value : []);
const uniqueStrings = (values) => [...new Set(values.filter(Boolean))].sort();
const nowIso = (now) =>
  now instanceof Date
    ? now.toISOString()
    : typeof now === "string" && Number.isFinite(Date.parse(now))
      ? new Date(now).toISOString()
      : new Date().toISOString();

function ensureDirectory(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory())
    throw new Error("Invalid candidate store directory");
}

function resolveRoot(root) {
  const base = resolve(root ?? process.cwd());
  let directory = base;
  for (const part of STORE_PATH) {
    directory = join(directory, part);
    ensureDirectory(directory);
  }
  return directory;
}

function storePaths(root) {
  const directory = resolveRoot(root);
  const candidatesDirectory = join(directory, "candidates");
  const batchesDirectory = join(directory, "batches");
  ensureDirectory(candidatesDirectory);
  ensureDirectory(batchesDirectory);
  return {
    directory,
    candidatesDirectory,
    batchesDirectory,
    meta: join(directory, "store.json"),
  };
}

function atomicWrite(file, value) {
  const directory = dirname(file);
  ensureDirectory(directory);
  const temp = file + "." + process.pid + ".tmp";
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(temp, file);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

function parseJsonFile(file, label) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error("Corrupted " + label);
  }
}

function readMeta(paths) {
  if (!existsSync(paths.meta))
    return { schemaVersion: SCHEMA_VERSION, nextSequence: 1 };
  const meta = parseJsonFile(paths.meta, "candidate store metadata");
  if (
    !meta ||
    typeof meta !== "object" ||
    Array.isArray(meta) ||
    meta.schemaVersion !== SCHEMA_VERSION ||
    !Number.isSafeInteger(meta.nextSequence) ||
    meta.nextSequence < 1
  )
    throw new Error("Unsupported candidate store metadata");
  return meta;
}

function inputValue(value, field, max = 200) {
  const result = text(value);
  if (!result) throw new Error("Missing " + field);
  if (result.length > max) throw new Error(field + " too long");
  if (/[\u0000-\u001f\u007f]/.test(result))
    throw new Error(field + " contains control characters");
  return result;
}

function issueNumber(value, field = "issueNumber") {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("Invalid " + field);
  return value;
}

function issueList(values, field) {
  if (values == null) return [];
  if (!Array.isArray(values)) throw new Error("Invalid " + field);
  return [...new Set(values.map((v) => issueNumber(v, field)))].sort(
    (a, b) => a - b,
  );
}

function normalizeIssns(values) {
  const result = [];
  for (const raw of list(values)) {
    const normalized = normalizeIssn(raw);
    if (!normalized) throw new Error("Invalid ISSN");
    result.push(normalized);
  }
  return uniqueStrings(result);
}

function publicEvidence(evidence) {
  if (evidence == null) return [];
  if (!Array.isArray(evidence)) throw new Error("Invalid evidence list");
  return evidence.map((item) => {
    if (typeof item === "string") {
      checkPublicUrl(item, "evidence");
      return { url: new URL(item).href, note: null };
    }
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new Error("Invalid evidence");
    const url = text(item.url);
    if (!url) throw new Error("Missing evidence URL");
    checkPublicUrl(url, "evidence");
    const note = text(item.note);
    return { url: new URL(url).href, note: note ? note.slice(0, 500) : null };
  });
}

function taskReference(value) {
  if (value == null || value.taskId == null) return null;
  const id = inputValue(value.taskId, "taskId", 64);
  if (!taskIdPattern.test(id)) throw new Error("Invalid taskId");
  if (!Number.isSafeInteger(value.revision) || value.revision < 1)
    throw new Error("Invalid task revision");
  return { taskId: id, revision: value.revision };
}

function candidateFile(paths, candidateId) {
  if (!/^[a-zA-Z0-9_-]{1,96}$/.test(candidateId ?? ""))
    throw new Error("Invalid candidateId");
  return join(paths.candidatesDirectory, candidateId + ".json");
}

function batchFile(paths, name) {
  if (!batchName.test(name ?? "")) throw new Error("Invalid batch name");
  return join(paths.batchesDirectory, name + ".json");
}

function validateCandidate(candidate) {
  if (
    !candidate ||
    typeof candidate !== "object" ||
    Array.isArray(candidate) ||
    candidate.schemaVersion !== SCHEMA_VERSION ||
    typeof candidate.candidateId !== "string" ||
    typeof candidate.title !== "string"
  )
    throw new Error("Corrupted candidate record");
  return candidate;
}

function loadCandidates(paths) {
  const candidates = new Map();
  for (const name of readdirSync(paths.candidatesDirectory).sort()) {
    if (!name.endsWith(".json")) {
      if (name.startsWith(".")) continue;
      throw new Error("Unexpected candidate store file");
    }
    const file = join(paths.candidatesDirectory, name);
    if (!lstatSync(file).isFile()) throw new Error("Invalid candidate record");
    const candidate = validateCandidate(
      parseJsonFile(file, "candidate record"),
    );
    if (name !== candidate.candidateId + ".json")
      throw new Error("Candidate file name mismatch");
    candidates.set(candidate.candidateId, candidate);
  }
  return candidates;
}

function candidateTitles(candidate) {
  return uniqueStrings(
    [candidate.title, ...list(candidate.aliases)].map(titleKey),
  );
}

function candidateIssns(candidate) {
  return uniqueStrings([
    ...list(candidate.issns),
    ...(candidate.issnL ? [candidate.issnL] : []),
  ]);
}

function hasDifferentIssns(left, right) {
  const a = candidateIssns(left);
  const b = candidateIssns(right);
  return a.length > 0 && b.length > 0 && !a.some((issn) => b.includes(issn));
}

// Resolve one incoming record against existing local candidates. Identifier
// matches win; title matches are only merged when they identify one journal.
function findCandidateMatch(candidates, incoming, excluded = new Set()) {
  const all = [...candidates.values()].filter(
    (c) => !excluded.has(c.candidateId),
  );
  if (incoming.openAlexId) {
    const byId = all.filter((c) => c.openAlexId === incoming.openAlexId);
    if (byId.length === 1) return { candidate: byId[0], conflicts: [] };
    if (byId.length > 1)
      return { candidate: null, conflicts: ["store-multiple-openalex"] };
  }
  // Rows with an unresolved comparison conflict must not be merged by title or
  // ISSN alone; only a stable upstream ID can reconnect them on re-import.
  if (list(incoming.comparison?.conflicts).length)
    return { candidate: null, conflicts: [] };
  const issns = candidateIssns(incoming);
  if (issns.length) {
    const byIssn = all.filter((c) =>
      candidateIssns(c).some((issn) => issns.includes(issn)),
    );
    if (byIssn.length === 1) {
      const different = all.filter(
        (c) =>
          c.candidateId !== byIssn[0].candidateId &&
          candidateTitles(c).some((t) =>
            candidateTitles(incoming).includes(t),
          ) &&
          hasDifferentIssns(c, byIssn[0]),
      );
      return {
        candidate: byIssn[0],
        conflicts: different.length ? ["store-title-issn-conflict"] : [],
      };
    }
    if (byIssn.length > 1)
      return { candidate: null, conflicts: ["store-multiple-journals"] };
  }
  const titles = candidateTitles(incoming);
  const byTitle = all.filter((c) =>
    candidateTitles(c).some((title) => titles.includes(title)),
  );
  if (byTitle.length === 1 && !hasDifferentIssns(byTitle[0], incoming))
    return { candidate: byTitle[0], conflicts: [] };
  if (byTitle.length > 1)
    return { candidate: null, conflicts: ["store-title-conflict"] };
  if (byTitle.length === 1)
    return { candidate: null, conflicts: ["store-different-issn"] };
  return { candidate: null, conflicts: [] };
}

function nextCandidateId(paths, meta, prefix) {
  let id;
  do {
    id = prefix + "-" + String(meta.nextSequence++).padStart(6, "0");
  } while (existsSync(candidateFile(paths, id)));
  return id;
}

function recordHistory(candidate, entry) {
  candidate.history.push(entry);
  candidate.updatedAt = entry.at;
}

function createCandidate(paths, meta, fields, at) {
  const upstream = fields.origin === "openalex" || fields.openAlexId;
  const prefix = upstream ? "oa" : "lead";
  const candidate = {
    schemaVersion: SCHEMA_VERSION,
    candidateId: nextCandidateId(paths, meta, prefix),
    origin: upstream ? "openalex" : "manual",
    openAlexId: fields.openAlexId ?? null,
    journalId: null,
    title: fields.title,
    aliases: uniqueStrings(list(fields.aliases)),
    issnL: fields.issnL ?? null,
    issns: uniqueStrings(list(fields.issns)),
    invalidIssn: Boolean(fields.invalidIssn),
    homepage: fields.homepage ?? null,
    hostOrganization: fields.hostOrganization ?? { id: null, name: null },
    topics: list(fields.topics),
    disciplines: uniqueStrings(list(fields.disciplines)),
    suggestedTopics: uniqueStrings(list(fields.suggestedTopics)),
    language: fields.language ?? null,
    comparison: fields.comparison ?? null,
    addresses: [],
    contributions: [],
    review: { decision: "pending", note: null, decidedAt: null },
    reviewHistory: [],
    catalog: fields.catalog ?? null,
    createdAt: at,
    updatedAt: at,
    history: [
      { at, action: "created", origin: upstream ? "openalex" : "manual" },
    ],
  };
  atomicWrite(candidateFile(paths, candidate.candidateId), candidate);
  return candidate;
}

function mergeAliases(existing, incomingTitle) {
  if (!incomingTitle) return existing.aliases;
  if (titleKey(incomingTitle) === titleKey(existing.title))
    return existing.aliases;
  return uniqueStrings([...existing.aliases, incomingTitle]);
}

function mergeIssns(existing, incoming, { keepExisting = true } = {}) {
  const issns = uniqueStrings([...existing.issns, ...list(incoming.issns)]);
  if (!existing.issnL && (incoming.issnL ?? list(incoming.issns)[0]))
    existing.issnL = incoming.issnL ?? list(incoming.issns)[0];
  if (issns.length) {
    existing.issns = existing.issnL
      ? uniqueStrings([existing.issnL, ...issns])
      : issns;
  }
  if (incoming.invalidIssn) existing.invalidIssn = true;
  return existing;
}

function mergeFields(
  candidate,
  incoming,
  at,
  { source, batchName: batch } = {},
) {
  const changes = [];
  if (incoming.openAlexId && !candidate.openAlexId) {
    candidate.openAlexId = incoming.openAlexId;
    changes.push("openAlexId:filled");
  }
  for (const key of ["title", "homepage", "issnL"]) {
    if (incoming[key] && candidate[key] && candidate[key] !== incoming[key]) {
      changes.push(key);
    } else if (incoming[key] && !candidate[key]) {
      candidate[key] = incoming[key];
      changes.push(key + ":filled");
    }
  }
  if (incoming.title && titleKey(incoming.title) !== titleKey(candidate.title))
    candidate.aliases = mergeAliases(candidate, incoming.title);
  const before = JSON.stringify(candidateIssns(candidate));
  mergeIssns(candidate, incoming);
  if (JSON.stringify(candidateIssns(candidate)) !== before)
    changes.push("issns");
  if (incoming.invalidIssn && !candidate.invalidIssn) {
    candidate.invalidIssn = true;
    changes.push("invalidIssn");
  }
  for (const key of ["hostOrganization"]) {
    if (incoming[key]?.name || incoming[key]?.id) {
      const current = candidate[key] ?? { id: null, name: null };
      if (!current.name && incoming[key].name)
        current.name = incoming[key].name;
      if (!current.id && incoming[key].id) current.id = incoming[key].id;
      candidate[key] = current;
    }
  }
  for (const key of ["topics"]) {
    const merged = new Map(
      [...list(candidate[key]), ...list(incoming[key])].map((item) => [
        JSON.stringify(item),
        item,
      ]),
    );
    candidate[key] = [...merged.values()];
  }
  for (const key of ["disciplines", "suggestedTopics"]) {
    candidate[key] = uniqueStrings([
      ...list(candidate[key]),
      ...list(incoming[key]),
    ]);
  }
  if (incoming.language && !candidate.language)
    candidate.language = incoming.language;
  if (incoming.catalog) {
    const current = candidate.catalog ?? {};
    candidate.catalog = {
      ...current,
      ...incoming.catalog,
      withdrawnSourceIds: uniqueStrings([
        ...list(current.withdrawnSourceIds),
        ...list(incoming.catalog.withdrawnSourceIds),
      ]),
    };
  }
  if (changes.length && source)
    recordHistory(candidate, {
      at,
      action: "merged",
      source,
      ...(batch ? { batchName: batch } : {}),
      changes,
    });
  return changes;
}

function openAlexFields(row, comparison) {
  const withdrawnSourceIds = list(row.current)
    .flatMap((j) => list(j.sources))
    .filter((s) => s.status === "withdrawn")
    .map((s) => s.sourceId);
  const journalIds = uniqueStrings(list(row.current).map((j) => j.journalId));
  return {
    origin: "openalex",
    openAlexId: row.id ?? null,
    title: row.title,
    aliases: [],
    issnL: row.issnL ?? null,
    issns: list(row.issns),
    invalidIssn: Boolean(row.invalidIssn),
    homepage: row.homepage ?? null,
    hostOrganization: row.hostOrganization,
    topics: row.topics ?? [],
    disciplines: row.disciplines ?? [],
    suggestedTopics: row.suggestedTopics ?? [],
    catalog: journalIds.length
      ? {
          journalIds,
          withdrawnSourceIds,
        }
      : null,
    comparison,
  };
}

function comparisonOf(row, batch) {
  return {
    decision: row.decision,
    match: row.match ?? null,
    changes: list(row.changes),
    conflicts: list(row.conflicts),
    missing: list(row.missing),
    batchName: batch,
  };
}

function applyContributionReferences(candidate, contribution, at) {
  if (contribution.issueNumber || contribution.relatedIssueNumbers?.length) {
    const primary =
      candidate.issues?.primary ?? contribution.issueNumber ?? null;
    const related = issueList(
      [
        ...list(candidate.issues?.related),
        ...list(contribution.relatedIssueNumbers),
        ...(primary &&
        contribution.issueNumber &&
        primary !== contribution.issueNumber
          ? [contribution.issueNumber]
          : []),
      ],
      "relatedIssueNumbers",
    ).filter((n) => n !== primary);
    candidate.issues = { primary, related };
  }
  const task = contribution.task;
  if (task?.taskId && task.revision > 0) {
    candidate.tasks = list(candidate.tasks);
    const entry = candidate.tasks.find((t) => t.taskId === task.taskId);
    if (!entry) {
      candidate.tasks.push({
        taskId: task.taskId,
        revision: task.revision,
        kind: contribution.kind,
        scope: contribution.scope,
        addressId: contribution.addressId,
        missing: list(contribution.missing),
        resolution: contribution.resolution,
        updatedAt: at,
      });
    } else if (task.revision >= entry.revision) {
      entry.revision = task.revision;
      entry.kind = contribution.kind;
      entry.scope = contribution.scope ?? entry.scope;
      entry.addressId = contribution.addressId ?? entry.addressId;
      entry.missing = list(contribution.missing);
      entry.resolution = contribution.resolution;
      entry.updatedAt = at;
    }
  }
}

function addContribution(candidate, contribution, at) {
  const existing = candidate.contributions.find(
    (c) => c.contributionId === contribution.contributionId,
  );
  if (existing) return { contribution: existing, added: false };
  const record = { ...contribution, recordedAt: at };
  candidate.contributions.push(record);
  applyContributionReferences(candidate, record, at);
  recordHistory(candidate, {
    at,
    action: "contribution",
    contributionId: record.contributionId,
    kind: record.kind,
  });
  return { contribution: record, added: true };
}

function contributionIdFor(kind, source = {}) {
  if (source.contributionId) {
    if (!/^[a-zA-Z0-9_.:/-]{1,160}$/.test(source.contributionId))
      throw new Error("Invalid contributionId");
    return source.contributionId;
  }
  if (source.issueNumber)
    return (
      kind + ":issue-" + source.issueNumber + ":" + (source.taskId ?? "general")
    );
  return (
    kind +
    ":" +
    createHash("sha256")
      .update(JSON.stringify(source))
      .digest("hex")
      .slice(0, 16)
  );
}

function validateContribution(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Invalid contribution");
  const kind = inputValue(input.kind, "kind", 32);
  if (!CONTRIBUTION_KINDS.includes(kind))
    throw new Error("Unknown contribution kind");
  const issue =
    input.issueNumber == null ? null : issueNumber(input.issueNumber);
  const relatedIssues = issueList(
    input.relatedIssueNumbers,
    "relatedIssueNumbers",
  );
  const task = taskReference(input);
  const scope =
    input.scope == null ? null : inputValue(input.scope, "scope", 32);
  if (scope != null && !SCOPES.includes(scope))
    throw new Error("Unknown scope");
  const evidence = publicEvidence(input.evidence);
  const missing =
    input.missing == null
      ? []
      : uniqueStrings(
          list(input.missing).map((item) => inputValue(item, "missing", 64)),
        );
  const resolution =
    input.resolution == null
      ? null
      : inputValue(input.resolution, "resolution", 500);
  const addressId =
    input.addressId == null
      ? null
      : inputValue(input.addressId, "addressId", 64);
  const relatedCandidateIds =
    input.relatedCandidateIds == null
      ? []
      : uniqueStrings(
          list(input.relatedCandidateIds).map((item) =>
            inputValue(item, "relatedCandidateIds", 96),
          ),
        );
  return {
    kind,
    issueNumber: issue,
    relatedIssueNumbers: relatedIssues,
    ...(task ? { task } : {}),
    scope,
    addressId,
    evidence,
    missing,
    resolution,
    relatedCandidateIds,
    ...(kind === "openalex" && input.openAlexId
      ? { openAlexId: text(input.openAlexId) }
      : {}),
    ...(input.batchName && batchName.test(input.batchName)
      ? { batchName: input.batchName }
      : {}),
  };
}

function validateVerificationProgress(progress) {
  if (!progress || typeof progress !== "object" || Array.isArray(progress))
    throw new Error("Invalid verification progress");
  const status = inputValue(progress.status, "status", 32);
  if (!VERIFICATION_STATUSES.includes(status))
    throw new Error("Unknown verification status");
  return {
    status,
    notes:
      progress.notes == null ? null : inputValue(progress.notes, "notes", 500),
    checkedAt:
      progress.checkedAt == null
        ? null
        : Number.isFinite(Date.parse(progress.checkedAt))
          ? new Date(progress.checkedAt).toISOString()
          : (() => {
              throw new Error("Invalid checkedAt");
            })(),
    templateVersion:
      progress.templateVersion == null
        ? null
        : inputValue(progress.templateVersion, "templateVersion", 64),
    evidence: publicEvidence(progress.evidence),
  };
}

function addAddress(candidate, input, at) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Invalid address");
  const scope = inputValue(input.scope, "scope", 32);
  if (!SCOPES.includes(scope)) throw new Error("Unknown scope");
  const officialUrl =
    input.officialUrl == null ? null : text(input.officialUrl);
  if (officialUrl) {
    checkPublicUrl(officialUrl, "officialUrl");
  }
  const normalizedUrl = officialUrl ? new URL(officialUrl).href : null;
  const existing = candidate.addresses.find(
    (a) =>
      (normalizedUrl && a.officialUrl === normalizedUrl) ||
      (a.scope === scope && !normalizedUrl && !a.officialUrl),
  );
  if (existing) return { address: existing, added: false };
  const progress = validateVerificationProgress(
    input.verification ?? { status: input.status ?? "pending" },
  );
  const address = {
    addressId: "addr-" + (candidate.addresses.length + 1),
    scope,
    officialUrl: normalizedUrl,
    verification: { ...progress },
    verificationHistory: [{ at, ...progress }],
    ...(input.taskId
      ? {
          task: taskReference({
            taskId: input.taskId,
            revision: input.taskRevision ?? 1,
          }),
        }
      : {}),
  };
  candidate.addresses.push(address);
  recordHistory(candidate, {
    at,
    action: "address-added",
    addressId: address.addressId,
    scope,
    status: progress.status,
  });
  return { address, added: true };
}

function addressMissing(candidate, address) {
  const missing = [];
  if (!candidate.title) missing.push("title");
  if (!candidate.homepage) missing.push("homepage");
  if (!address?.officialUrl) missing.push("feedUrl");
  if (!address?.scope) missing.push("scope");
  return missing;
}

function submissionFor(candidate, address) {
  if (!address) return null;
  if (addressMissing(candidate, address).length) return null;
  if (
    ["withdrawn", "rejected"].includes(candidate.review?.decision) ||
    candidate.blocked === "withdrawn"
  )
    return null;
  const submission = {
    title: candidate.title,
    homepage: candidate.homepage,
    feedUrl: address.officialUrl,
    scope: address.scope,
    ...(candidate.issnL || candidate.issns[0]
      ? { issn: candidate.issnL ?? candidate.issns[0] }
      : {}),
  };
  // Reuse the existing submission validator so incomplete or private values
  // cannot be handed off as an approved candidate.
  suggestJournal(submission, { results: [] });
  return submission;
}

export function createCandidateStore({ root = process.cwd(), now } = {}) {
  const paths = storePaths(root);
  const clock = () => nowIso(typeof now === "function" ? now() : now);

  function all() {
    return loadCandidates(paths);
  }

  function get(candidateId) {
    const file = candidateFile(paths, candidateId);
    if (!existsSync(file)) throw new Error("Unknown candidate");
    return validateCandidate(parseJsonFile(file, "candidate record"));
  }

  function save(candidate, meta) {
    candidate.updatedAt = candidate.updatedAt ?? clock();
    atomicWrite(candidateFile(paths, candidate.candidateId), candidate);
    if (meta) atomicWrite(paths.meta, meta);
  }

  function createOrMerge(fields, { at = clock(), contribution } = {}) {
    const meta = readMeta(paths);
    const candidates = all();
    const match = findCandidateMatch(candidates, fields);
    let candidate;
    let created = false;
    if (match.candidate) {
      candidate = match.candidate;
      const changes = mergeFields(candidate, fields, at, {
        source: fields.source ?? "manual",
        batchName: fields.comparison?.batchName,
      });
      if (fields.comparison) candidate.comparison = fields.comparison;
      if (match.conflicts.length) {
        candidate.comparison = {
          ...(candidate.comparison ?? { decision: "conflict" }),
          conflicts: uniqueStrings([
            ...list(candidate.comparison?.conflicts),
            ...match.conflicts,
          ]),
        };
      }
    } else {
      candidate = createCandidate(paths, meta, fields, at);
      created = true;
      if (match.conflicts.length) {
        candidate.comparison = {
          ...(candidate.comparison ?? { decision: "conflict" }),
          conflicts: uniqueStrings([
            ...list(candidate.comparison?.conflicts),
            ...match.conflicts,
          ]),
        };
      }
    }
    if (contribution) {
      const id = contributionIdFor(contribution.kind, contribution);
      addContribution(candidate, { ...contribution, contributionId: id }, at);
    }
    if (fields.catalog?.withdrawnSourceIds?.length) {
      if (candidate.blocked !== "withdrawn") {
        candidate.blocked = "withdrawn";
        recordHistory(candidate, {
          at,
          action: "catalog-withdrawn",
          journalId: candidate.catalog?.journalIds?.[0] ?? null,
        });
      }
    }
    save(candidate, meta);
    return { candidate, created };
  }

  function importOpenAlexBatch(
    name,
    reportOrPages,
    {
      pages: provenancePages,
      inventory = readJournalInventory(),
      templateVersion = CANDIDATE_TEMPLATE_VERSION,
      onProgress,
    } = {},
  ) {
    if (!batchName.test(name ?? "")) throw new Error("Invalid batch name");
    const report = Array.isArray(reportOrPages)
      ? compareSources(reportOrPages, inventory)
      : reportOrPages;
    if (
      !report ||
      !Array.isArray(report.candidates) ||
      !Array.isArray(report.pages)
    )
      throw new Error("Invalid candidate comparison report");
    const pages =
      provenancePages ??
      (Array.isArray(reportOrPages) ? reportOrPages : undefined);
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          templateVersion,
          pages: report.pages,
          candidates: report.candidates,
        }),
      )
      .digest("hex");
    const file = batchFile(paths, name);
    let batch = null;
    let resumedFrom = 0;
    if (existsSync(file)) {
      batch = parseJsonFile(file, "candidate batch");
      if (
        !batch ||
        batch.schemaVersion !== SCHEMA_VERSION ||
        batch.batchName !== name ||
        typeof batch.status !== "string"
      )
        throw new Error("Corrupted candidate batch");
      if (batch.fingerprint !== fingerprint)
        throw new Error("Batch exists with different input. Use a new name.");
      if (batch.status === "complete")
        return { batch, resumed: false, replayed: true, updated: [] };
      if (batch.status !== "importing")
        throw new Error("Corrupted candidate batch");
    }
    if (!batch) {
      batch = {
        schemaVersion: SCHEMA_VERSION,
        batchName: name,
        upstream: "openalex",
        templateVersion,
        status: "importing",
        fingerprint,
        startedAt: clock(),
        updatedAt: clock(),
        completedAt: null,
        provenance: report.pages,
        query: uniqueStrings(report.pages.map((p) => p.filter).filter(Boolean)),
        inventory: report.inventory,
        comparisonSummary: report.summary,
        processedCandidates: 0,
        processedPages: 0,
        candidateIds: [],
        mergeSummary: { created: 0, merged: 0, conflicts: 0 },
      };
      atomicWrite(file, batch);
    } else {
      // Rebuild progress counts from the stored batch only; never trust extra
      // fields or a truncated file.
      if (
        !Number.isSafeInteger(batch.processedCandidates) ||
        batch.processedCandidates < 0 ||
        batch.processedCandidates > report.candidates.length
      )
        throw new Error("Corrupted candidate batch");
    }
    resumedFrom = batch.processedCandidates;
    const updated = [];
    const known = new Set(batch.candidateIds);
    for (
      let index = batch.processedCandidates;
      index < report.candidates.length;
      index++
    ) {
      const row = report.candidates[index];
      if (typeof onProgress === "function") onProgress(index, row);
      if (!row.title) {
        // A row without any usable title cannot be stored as a candidate.
        batch.processedCandidates = index + 1;
        batch.updatedAt = clock();
        atomicWrite(file, batch);
        continue;
      }
      const comparison = comparisonOf(row, name);
      const fields = {
        ...openAlexFields(row, comparison),
        source: "openalex",
      };
      const contributionId =
        "openalex:" +
        (row.id ??
          createHash("sha256")
            .update(titleKey(row.title))
            .digest("hex")
            .slice(0, 16));
      const contribution = {
        kind: "openalex",
        contributionId,
        openAlexId: row.id ?? null,
        batchName: name,
        scope: null,
        addressId: null,
        issueNumber: null,
        relatedIssueNumbers: [],
        evidence: [],
        missing: list(row.missing),
        resolution: null,
      };
      const result = createOrMerge(fields, { contribution });
      if (result.created) batch.mergeSummary.created++;
      else batch.mergeSummary.merged++;
      if (list(row.conflicts).length) batch.mergeSummary.conflicts++;
      if (!known.has(result.candidate.candidateId)) {
        known.add(result.candidate.candidateId);
        batch.candidateIds.push(result.candidate.candidateId);
      }
      updated.push(result.candidate.candidateId);
      batch.processedCandidates = index + 1;
      batch.updatedAt = clock();
      atomicWrite(file, batch);
    }
    batch.processedPages = report.pages.length;
    batch.status = "complete";
    batch.completedAt = clock();
    batch.updatedAt = batch.completedAt;
    atomicWrite(file, batch);
    return {
      batch,
      resumed: resumedFrom > 0,
      replayed: false,
      updated,
      resumedFrom,
    };
  }

  function addLead(input = {}) {
    const at = clock();
    const title = inputValue(input.title, "title");
    const issns = normalizeIssns(
      input.issns ?? (input.issn ? [input.issn] : []),
    );
    const issnL = input.issnL == null ? null : normalizeIssn(input.issnL);
    if (input.issnL != null && !issnL) throw new Error("Invalid ISSN-L");
    const homepage = input.homepage == null ? null : text(input.homepage);
    if (homepage) checkPublicUrl(homepage, "homepage");
    const aliases = list(input.aliases).map((alias) =>
      inputValue(alias, "alias"),
    );
    const contribution = validateContribution({
      ...(input.contribution ?? {}),
      kind: input.contribution?.kind ?? "title-lead",
    });
    const result = createOrMerge(
      {
        title,
        aliases,
        issnL: issnL ?? issns[0] ?? null,
        issns,
        homepage: homepage ? new URL(homepage).href : null,
        source: "manual",
      },
      { at, contribution },
    );
    return result.candidate;
  }

  function updateIdentity(candidateId, patch = {}, { at = clock() } = {}) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch))
      throw new Error("Invalid candidate update");
    const candidate = get(candidateId);
    const changes = [];
    if (patch.title != null) {
      const title = inputValue(patch.title, "title");
      if (candidate.title !== title) {
        candidate.aliases = mergeAliases(candidate, candidate.title);
        candidate.title = title;
        changes.push("title");
      }
    }
    if (patch.homepage != null) {
      const homepage = text(patch.homepage);
      if (!homepage) throw new Error("Missing homepage");
      checkPublicUrl(homepage, "homepage");
      const normalized = new URL(homepage).href;
      if (candidate.homepage && candidate.homepage !== normalized)
        throw new Error("Homepage already set; record a conflict instead");
      if (!candidate.homepage) {
        candidate.homepage = normalized;
        changes.push("homepage");
      }
    }
    if (patch.issn != null || patch.eissn != null || patch.issns != null) {
      const additions = normalizeIssns([
        ...(patch.issns ?? []),
        ...(patch.issn ? [patch.issn] : []),
        ...(patch.eissn ? [patch.eissn] : []),
      ]);
      const existing = candidateIssns(candidate);
      const different = candidate.issns.length
        ? additions.filter((issn) => !existing.includes(issn))
        : [];
      if (
        existing.length &&
        additions.length &&
        !additions.some((issn) => existing.includes(issn))
      )
        throw new Error("ISSN conflicts with existing candidate");
      if (different.length)
        throw new Error("ISSN conflicts with existing candidate");
      candidate.issns = uniqueStrings([...candidate.issns, ...additions]);
      if (patch.issnL != null || !candidate.issnL) {
        const nextL = patch.issnL == null ? null : normalizeIssn(patch.issnL);
        if (patch.issnL != null && !nextL) throw new Error("Invalid ISSN-L");
        if (nextL) candidate.issnL = nextL;
      }
      if (!candidate.issnL && candidate.issns.length)
        candidate.issnL = candidate.issns[0];
      if (additions.length) changes.push("issns");
    } else if (patch.issnL != null) {
      const nextL = normalizeIssn(patch.issnL);
      if (!nextL) throw new Error("Invalid ISSN-L");
      if (candidate.issns.length && !candidateIssns(candidate).includes(nextL))
        throw new Error("ISSN conflicts with existing candidate");
      candidate.issnL = nextL;
      changes.push("issns");
    }
    if (patch.aliases != null) {
      const aliases = list(patch.aliases).map((alias) =>
        inputValue(alias, "alias"),
      );
      candidate.aliases = uniqueStrings([...candidate.aliases, ...aliases]);
      changes.push("aliases");
    }
    if (changes.length) {
      recordHistory(candidate, { at, action: "identity-updated", changes });
      const meta = readMeta(paths);
      save(candidate, meta);
    }
    return candidate;
  }

  function linkContribution(candidateId, input = {}, { at = clock() } = {}) {
    const candidate = get(candidateId);
    const contribution = validateContribution(input);
    contribution.contributionId = contributionIdFor(contribution.kind, {
      ...contribution,
      contributionId: input.contributionId,
    });
    addContribution(candidate, contribution, at);
    if (contribution.fields) {
      updateIdentity(candidateId, contribution.fields, { at });
    }
    const meta = readMeta(paths);
    save(candidate, meta);
    return candidate;
  }

  function addCandidateAddress(candidateId, input = {}, { at = clock() } = {}) {
    const candidate = get(candidateId);
    const contribution = input.contribution
      ? validateContribution(input.contribution)
      : null;
    const { address, added } = addAddress(candidate, input, at);
    if (contribution) {
      const id = contributionIdFor(contribution.kind, contribution);
      addContribution(
        candidate,
        {
          ...contribution,
          contributionId: id,
          addressId: address.addressId,
          scope: address.scope,
        },
        at,
      );
    }
    if (added || contribution) {
      const meta = readMeta(paths);
      save(candidate, meta);
    }
    return address;
  }

  function setVerification(
    candidateId,
    addressId,
    progress,
    { at = clock(), contribution } = {},
  ) {
    const candidate = get(candidateId);
    const address = candidate.addresses.find((a) => a.addressId === addressId);
    if (!address) throw new Error("Unknown candidate address");
    const parsed = validateVerificationProgress(progress);
    address.verification = { ...parsed };
    address.verificationHistory = list(address.verificationHistory);
    address.verificationHistory.push({ at, ...parsed });
    recordHistory(candidate, {
      at,
      action: "verification",
      addressId,
      scope: address.scope,
      status: parsed.status,
    });
    if (contribution) {
      const parsedContribution = validateContribution({
        ...contribution,
        addressId: contribution.addressId ?? addressId,
        scope: contribution.scope ?? address.scope,
      });
      parsedContribution.contributionId = contributionIdFor(
        parsedContribution.kind,
        parsedContribution,
      );
      addContribution(candidate, parsedContribution, at);
    }
    const meta = readMeta(paths);
    save(candidate, meta);
    return address;
  }

  function setReview(
    candidateId,
    decision,
    { note = null, at = clock() } = {},
  ) {
    if (!REVIEW_DECISIONS.includes(decision))
      throw new Error("Unknown review decision");
    const candidate = get(candidateId);
    const parsedNote = note == null ? null : inputValue(note, "note", 500);
    candidate.review = {
      decision,
      note: parsedNote,
      decidedAt: at,
    };
    candidate.reviewHistory = list(candidate.reviewHistory);
    candidate.reviewHistory.push({ ...candidate.review });
    recordHistory(candidate, { at, action: "review", decision });
    const meta = readMeta(paths);
    save(candidate, meta);
    return candidate;
  }

  function missingFor(candidate, address) {
    const missing = new Set();
    if (!candidate.title) missing.add("title");
    if (!candidate.homepage) missing.add("homepage");
    if (!candidateIssns(candidate).length) missing.add("issn");
    if (candidate.invalidIssn) missing.add("valid-issn");
    if (!candidate.addresses.some((a) => a.officialUrl)) missing.add("feedUrl");
    if (!candidate.addresses.some((a) => a.scope)) missing.add("scope");
    if (address) {
      const local = addressMissing(candidate, address);
      for (const item of local) missing.add(item);
    }
    return [...missing].sort();
  }

  function listCandidates() {
    return [...all().values()].sort((a, b) =>
      a.candidateId.localeCompare(b.candidateId),
    );
  }

  function findMatches(candidateId) {
    const candidates = all();
    const candidate = candidates.get(candidateId);
    if (!candidate) throw new Error("Unknown candidate");
    return [...candidates.values()]
      .filter((other) => other.candidateId !== candidateId)
      .filter(
        (other) =>
          (candidate.openAlexId && other.openAlexId === candidate.openAlexId) ||
          candidateIssns(candidate).some((issn) =>
            candidateIssns(other).includes(issn),
          ) ||
          candidateTitles(candidate).some((title) =>
            candidateTitles(other).includes(title),
          ),
      )
      .map((other) => ({
        candidateId: other.candidateId,
        issueConflict: hasDifferentIssns(candidate, other),
        titleMatch: candidateTitles(candidate).some((title) =>
          candidateTitles(other).includes(title),
        ),
        issnMatch: candidateIssns(candidate).some((issn) =>
          candidateIssns(other).includes(issn),
        ),
      }));
  }

  function submissions(candidateId) {
    const candidate = get(candidateId);
    return candidate.addresses.map((address) => ({
      addressId: address.addressId,
      scope: address.scope,
      status: address.verification.status,
      missing: addressMissing(candidate, address),
      submission: submissionFor(candidate, address),
    }));
  }

  function readBatch(name) {
    const file = batchFile(paths, name);
    if (!existsSync(file)) throw new Error("Unknown candidate batch");
    const batch = parseJsonFile(file, "candidate batch");
    if (batch?.batchName !== name) throw new Error("Corrupted candidate batch");
    return batch;
  }

  return {
    directory: paths.directory,
    list: listCandidates,
    get,
    importOpenAlexBatch,
    addLead,
    createOrMerge,
    updateIdentity,
    addContribution: linkContribution,
    linkContribution,
    addAddress: addCandidateAddress,
    setVerification,
    setReview,
    findMatches,
    submissions,
    missingFor,
    readBatch,
    toJournalSubmission: (candidateId, addressId) => {
      const candidate = get(candidateId);
      const address = addressId
        ? candidate.addresses.find((a) => a.addressId === addressId)
        : candidate.addresses.find((a) => submissionFor(candidate, a));
      return submissionFor(candidate, address);
    },
  };
}

export function importOpenAlexReport(root, name, pages, options = {}) {
  const store = createCandidateStore({ root });
  return store.importOpenAlexBatch(name, pages, options);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: {
        root: { type: "string" },
        list: { type: "boolean" },
        candidate: { type: "string" },
        simulate: { type: "string" },
      },
    });
    const store = createCandidateStore({ root: values.root });
    if (values.list) {
      console.log(JSON.stringify(store.list(), null, 2));
    } else if (values.candidate) {
      console.log(JSON.stringify(store.get(values.candidate), null, 2));
    } else {
      throw new Error(
        "Use --list [--root PATH] or --candidate ID [--root PATH]",
      );
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
