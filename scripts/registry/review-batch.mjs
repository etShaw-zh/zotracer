// Maintainer batch review helper. It plans confirmed sources, runs them only
// through an explicit local runner, supports resumable state and emits review
// drafts for maintainers. It never edits registry files or release manifests.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";

const FIELDS = [
  "title",
  "url",
  "authors",
  "date",
  "abstract",
  "doi",
  "journal",
  "volume",
  "issue",
  "pages",
];
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SCOPE = ["all", "online-first", "current-issue", "topic"];
const RESTRICTED_ERRORS = new Set([
  "login-page",
  "redirect",
  "access-restricted",
  "limited",
  "access",
  "timeout",
  "rate-limited",
]);

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
const digest = (value) =>
  createHash("sha256").update(canonical(value)).digest("hex");

function validHttps(raw) {
  if (typeof raw !== "string" || /\s/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.hash)
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function planReviewBatch({
  input,
  platform = null,
  status = "pending",
  now = new Date(),
} = {}) {
  const journals = Array.isArray(input)
    ? input
    : (input?.journals ?? input?.items ?? []);
  const items = [];
  const skipped = [];
  for (const journal of journals) {
    if (!journal || typeof journal !== "object") continue;
    const journalPlatform =
      journal.platform ??
      journal.publicationPlatform ??
      journal.journal?.platform ??
      null;
    if (platform && journalPlatform !== platform) continue;
    const journalMeta =
      journal.journal ??
      (journal.journalId
        ? {
            journalId: journal.journalId,
            title: journal.title,
            publisher: journal.publisher,
            homepage: journal.homepage,
            ...(journal.aliases ? { aliases: journal.aliases } : {}),
            ...(journal.issn ? { issn: journal.issn } : {}),
            ...(journal.eissn ? { eissn: journal.eissn } : {}),
            ...(journal.languages ? { languages: journal.languages } : {}),
            ...(journal.classification
              ? { classification: journal.classification }
              : {}),
            ...(journal.multidisciplinary ? { multidisciplinary: true } : {}),
            ...(journal.classificationBasis
              ? { classificationBasis: journal.classificationBasis }
              : {}),
          }
        : null);
    for (const source of journal.sources ?? []) {
      const statusValue = source.status ?? journal.status ?? "pending";
      if (status && status !== "all" && statusValue !== status) continue;
      if (!source || typeof source !== "object") continue;
      const sourceId = source.sourceId;
      const url = validHttps(
        source.feedUrl ?? source.officialUrl ?? source.url,
      );
      const scope = source.scope;
      if (!ID_PATTERN.test(sourceId ?? "") || !url || !SCOPE.includes(scope)) {
        skipped.push({
          sourceId: typeof sourceId === "string" ? sourceId : null,
          reason: "invalid-source-identity-or-url",
        });
        continue;
      }
      const evidence = [];
      const homepage = journal.homepage ?? journalMeta?.homepage;
      if (validHttps(homepage))
        evidence.push("homepage: " + validHttps(homepage));
      if (journalPlatform)
        evidence.push(
          "platform: " +
            journalPlatform +
            (journal.ruleId
              ? " (" +
                journal.ruleId +
                (journal.version ? " v" + journal.version : "") +
                ")"
              : ""),
        );
      if (source.scopeEvidence)
        evidence.push("scope: " + String(source.scopeEvidence));
      if (source.sampleUrl && validHttps(source.sampleUrl))
        evidence.push("sample: " + validHttps(source.sampleUrl));
      if (source.articleVerified === true)
        evidence.push("sample-verified: true");
      for (const item of Array.isArray(source.evidence)
        ? source.evidence
        : journal.evidence
          ? [journal.evidence]
          : [])
        if (typeof item === "string" && item.trim()) evidence.push(item.trim());
      items.push({
        sourceId,
        url,
        scope,
        title: journal.title ?? journalMeta?.title ?? sourceId,
        homepage: validHttps(homepage),
        platform: journalPlatform,
        ruleId: journal.ruleId ?? null,
        ruleVersion: journal.version ?? null,
        openalexId:
          typeof journal.id === "string" &&
          /^https:\/\/openalex\.org\//.test(journal.id)
            ? journal.id
            : null,
        journal: journalMeta,
        evidence,
        taskId: source.taskId ?? null,
      });
    }
  }
  items.sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  const identity = { schemaVersion: 1, platform, status, items };
  return {
    ...identity,
    generatedAt: new Date(now).toISOString(),
    digest: digest(identity),
    skipped,
  };
}

export function confirmReviewBatch(plan, { digest: expected, sourceIds } = {}) {
  if (!plan || plan.schemaVersion !== 1 || typeof plan.digest !== "string")
    throw new Error("Invalid review batch plan");
  const identity = {
    schemaVersion: 1,
    platform: plan.platform,
    status: plan.status,
    items: plan.items,
  };
  if (digest(identity) !== plan.digest)
    throw new Error("Review batch plan was modified");
  if (expected !== plan.digest)
    throw new Error("Maintainer confirmation digest does not match the plan");
  if (sourceIds !== undefined) {
    if (
      !Array.isArray(sourceIds) ||
      new Set(sourceIds).size !== sourceIds.length
    )
      throw new Error("Confirmed source IDs must be a unique array");
    const known = new Set(plan.items.map((item) => item.sourceId));
    for (const id of sourceIds)
      if (!known.has(id))
        throw new Error("Confirmed source is not in the plan");
    return plan.items.filter((item) => sourceIds.includes(item.sourceId));
  }
  return [...plan.items];
}

export function createHostRateLimiter({
  intervalMs = 1000,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const starts = new Map();
  const waits = [];
  async function wait(url) {
    const host = new URL(url).hostname;
    const previous = starts.get(host);
    let delay = 0;
    if (previous !== undefined)
      delay = Math.max(0, previous + intervalMs - now());
    if (delay > 0) {
      waits.push({ host, delay });
      await sleep(delay);
    }
    starts.set(host, now());
    return delay;
  }
  return { wait, waits };
}

function stateKey(planDigest) {
  return digest({ kind: "review-batch-state", planDigest }).slice(0, 16);
}

function loadState(statePath, digestValue) {
  if (!statePath || !existsSync(statePath)) {
    return {
      schemaVersion: 1,
      planDigest: digestValue,
      updatedAt: null,
      items: {},
    };
  }
  const data = JSON.parse(readFileSync(statePath, "utf8"));
  if (
    !data ||
    data.schemaVersion !== 1 ||
    data.planDigest !== digestValue ||
    !data.items ||
    typeof data.items !== "object"
  )
    throw new Error("Review batch state does not match this plan");
  return data;
}

function saveState(statePath, state) {
  if (!statePath) return;
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export async function runReviewBatch({
  plan,
  digest: confirmedDigest,
  sourceIds,
  statePath,
  state,
  runSource,
  limit = 5,
  rateLimitMs = 1000,
  now = () => Date.now(),
  sleep,
  recheckSourceId,
  maxAttempts = 2,
} = {}) {
  if (typeof runSource !== "function")
    throw new Error("A local runner is required");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
    throw new Error("Batch limit must be an integer between 1 and 50");
  const confirmed = confirmReviewBatch(plan, {
    digest: confirmedDigest,
    sourceIds,
  });
  const confirmedIds = new Set(confirmed.map((item) => item.sourceId));
  if (recheckSourceId && !confirmedIds.has(recheckSourceId))
    throw new Error("Recheck source must be part of the confirmed batch");
  const current = state ?? loadState(statePath, plan.digest);
  if (current.planDigest !== plan.digest)
    throw new Error("Review batch state does not match this plan");
  const limiter = createHostRateLimiter({
    intervalMs: rateLimitMs,
    now,
    sleep,
  });
  const processed = [];
  const errors = [];
  let attempted = 0;
  const targets = recheckSourceId
    ? confirmed.filter((item) => item.sourceId === recheckSourceId)
    : confirmed;
  for (const item of targets) {
    if (attempted >= limit) break;
    const existing = current.items[item.sourceId];
    const isRecheck = recheckSourceId === item.sourceId;
    if (!isRecheck && existing?.status === "done") continue;
    if (!isRecheck && existing?.status === "pending-review") {
      errors.push({ sourceId: item.sourceId, code: "needs-maintainer-review" });
      continue;
    }
    if (
      !isRecheck &&
      existing?.status === "error" &&
      (existing.attempts ?? 0) >= maxAttempts
    ) {
      errors.push({ sourceId: item.sourceId, code: "max-attempts" });
      continue;
    }
    await limiter.wait(item.url);
    attempted++;
    const attempts = (existing?.attempts ?? 0) + (isRecheck ? 0 : 1);
    try {
      const result = await runSource(item, { recheck: isRecheck });
      if (result?.interrupted) {
        current.items[item.sourceId] = {
          ...existing,
          status: "pending",
          attempts,
          interruptedAt: new Date(now()).toISOString(),
        };
        saveState(statePath, {
          ...current,
          updatedAt: new Date(now()).toISOString(),
        });
        return {
          state: current,
          processed,
          remaining: targets
            .filter((target) => {
              const entry = current.items[target.sourceId];
              return !entry || entry.status !== "done";
            })
            .map((target) => target.sourceId),
          interrupted: item.sourceId,
          errors,
        };
      }
      if (!result || typeof result !== "object" || result.pendingReview) {
        current.items[item.sourceId] = {
          ...(isRecheck ? existing : {}),
          status: "pending-review",
          attempts,
          updatedAt: new Date(now()).toISOString(),
        };
        saveState(statePath, {
          ...current,
          updatedAt: new Date(now()).toISOString(),
        });
        continue;
      }
      const priorHistory = existing?.observation
        ? [...(existing.history ?? [existing.observation])]
        : [];
      current.items[item.sourceId] = {
        status: "done",
        attempts,
        observation: result,
        completedAt: new Date(now()).toISOString(),
        history: isRecheck ? [...priorHistory, result] : [result],
        ...(isRecheck ? { recheckedAt: new Date(now()).toISOString() } : {}),
      };
      processed.push(item.sourceId);
      saveState(statePath, {
        ...current,
        updatedAt: new Date(now()).toISOString(),
      });
    } catch (error) {
      current.items[item.sourceId] = {
        ...(isRecheck ? existing : {}),
        status: "error",
        attempts,
        error: "runner-failed",
        updatedAt: new Date(now()).toISOString(),
      };
      saveState(statePath, {
        ...current,
        updatedAt: new Date(now()).toISOString(),
      });
      errors.push({ sourceId: item.sourceId, code: "runner-failed" });
      // Preserve completed items and allow the same state file to resume.
      const failure = new Error("Review batch runner failed");
      failure.state = current;
      throw failure;
    }
  }
  const remaining = targets
    .filter((target) => current.items[target.sourceId]?.status !== "done")
    .map((target) => target.sourceId);
  return { state: current, processed, remaining, errors, waits: limiter.waits };
}

export function observationFromPilotRow(row, item = {}) {
  if (!row || typeof row !== "object") return null;
  const count = Number.isSafeInteger(row.second) ? row.second : 0;
  const coverage =
    row.native && typeof row.native === "object" ? row.native : {};
  const fields = {};
  for (const field of FIELDS) {
    const present = Number.isSafeInteger(coverage[field]) ? coverage[field] : 0;
    if (field === "title" || field === "url") {
      fields[field] =
        count > 0 && present === count
          ? "native"
          : present > 0
            ? "native"
            : count > 0
              ? "invalid"
              : "missing";
      if (count > 0 && present > 0 && present < count)
        fields[field] = "invalid";
    } else {
      fields[field] = count > 0 && present === count ? "native" : "missing";
    }
  }
  const preview =
    row.preview === undefined
      ? undefined
      : row.preview > 0
        ? {
            outcome: "parsed",
            sampleSize: row.preview,
            truncated: Boolean(row.second > row.preview),
            fields: {
              title: { valid: row.preview, denominator: row.preview },
              url: { valid: row.preview, denominator: row.preview },
              authors: { valid: 0, denominator: 0 },
              date: {
                valid: Number.isSafeInteger(row.previewDates)
                  ? row.previewDates
                  : 0,
                denominator: row.preview,
              },
              abstract: { valid: 0, denominator: 0 },
              doi: { valid: 0, denominator: 0 },
            },
          }
        : {
            outcome: "failed",
            error: row.previewError ?? "other",
          };
  const observation = {
    refreshes: [
      {
        succeeded: row.failed !== true && row.first > 0,
        itemCount: row.first ?? 0,
      },
      {
        succeeded: row.failed !== true && row.second > 0,
        itemCount: row.second ?? 0,
      },
    ],
    stableIds: row.stableIds === true,
    deduplicated: row.deduplicated === true,
    titleValid: fields.title === "native",
    urlValid: fields.url === "native",
    sample: {
      articleVerified:
        item.articleVerified === true || row.articleVerified === true,
      changed: Boolean(row.sampleChanged || item.sampleChanged),
    },
    fields,
    preview,
    radar: {
      read: Number.isSafeInteger(row.candidates),
      matches: row.sameTitlesAndLinks !== false,
      fields:
        row.radar && typeof row.radar === "object" ? row.radar : undefined,
    },
    checkedAt: row.checkedAt ?? null,
    system: row.system ?? item.system ?? null,
    zoteroVersion: row.zoteroVersion ?? item.zoteroVersion ?? null,
    dateMeaning: row.dateMeaning ?? "unknown",
    rawFailed: row.failed === true,
    failureStage: row.failed ? row.stage : undefined,
  };
  if (row.failed)
    observation.accessRestricted = RESTRICTED_ERRORS.has(row.errorCategory);
  return observation;
}

function mapFieldState(observation, field) {
  if (field === "title")
    return observation.titleValid === false ? "invalid" : "native";
  if (field === "url")
    return observation.urlValid === false ? "invalid" : "native";
  const given = observation.fields?.[field];
  if (["native", "corrected", "missing", "invalid"].includes(given))
    return given;
  return "missing";
}

function evaluateFields(observation) {
  const fields = Object.fromEntries(
    FIELDS.map((field) => [field, mapFieldState(observation, field)]),
  );
  const missingFields = FIELDS.filter(
    (field) =>
      field !== "title" && field !== "url" && fields[field] === "missing",
  );
  const invalidFields = FIELDS.filter((field) => fields[field] === "invalid");
  return { fields, missingFields, invalidFields };
}

export function evaluateReviewItem(item, observation, { reports = [] } = {}) {
  const merged = observation ? structuredClone(observation) : null;
  const supplemental = [];
  for (const report of reports) {
    if (!report || report.taskId !== item.taskId) continue;
    supplemental.push({
      reportKey: report.reportKey,
      method: report.method,
      outcome: report.outcome,
      testedAt: report.testedAt,
    });
    if (report.method === "anonymous-check" && !merged?.preview) {
      if (!merged) continue;
      merged.preview =
        report.outcome === "parsed"
          ? {
              outcome: "parsed",
              sampleSize: report.result.sampleSize,
              truncated: report.result.truncated,
              fields: report.result.fields,
              imported: true,
            }
          : { outcome: "failed", error: report.result.error, imported: true };
    }
  }
  if (!merged) {
    return {
      sourceId: item.sourceId,
      url: item.url,
      scope: item.scope,
      title: item.title,
      platform: item.platform,
      qualified: false,
      conclusion: "incomplete",
      reasons: ["no-completed-observation"],
      limitations: [],
      fields: null,
      missingFields: [],
      adaptation: { recommendation: "none", reason: "incomplete" },
      supplemental,
    };
  }
  const { fields, missingFields, invalidFields } = evaluateFields(merged);
  const limitations = [];
  const refreshes = Array.isArray(merged.refreshes) ? merged.refreshes : [];
  let conclusion = "qualified";
  let reasons = [];
  if (refreshes.length < 2 || refreshes.some((refresh) => !refresh.succeeded)) {
    const restricted =
      merged.accessRestricted ||
      RESTRICTED_ERRORS.has(merged.errorCategory ?? "") ||
      (Array.isArray(refreshes) &&
        refreshes.every((refresh) => !refresh.succeeded) &&
        merged.accessRestricted);
    conclusion = restricted ? "access-restricted" : "failed";
    reasons = [
      restricted ? "native-access-restricted" : "native-refresh-failed",
    ];
  } else if (
    merged.sample?.changed === true ||
    merged.sample?.articleVerified !== true
  ) {
    conclusion = "needs-recheck";
    reasons = [
      merged.sample?.changed ? "sample-changed" : "sample-not-reviewed",
    ];
  } else if (merged.stableIds === false) {
    conclusion = "unstable-ids";
    reasons = ["native-ids-or-dates-unstable"];
  } else if (merged.deduplicated === false || merged.duplicates === true) {
    conclusion = "duplicates";
    reasons = ["duplicate-items-or-links"];
  } else if (merged.titleValid === false || fields.title === "invalid") {
    conclusion = "invalid-title";
    reasons = ["title-invalid-or-empty"];
  } else if (merged.urlValid === false || fields.url === "invalid") {
    conclusion = "invalid-url";
    reasons = ["article-link-invalid-or-empty"];
  } else {
    if (invalidFields.length) {
      conclusion = "invalid-title";
      reasons = ["invalid-field:" + invalidFields.join(",")];
    }
  }
  const preview = merged.preview;
  let previewError = null;
  if (preview?.outcome === "failed") {
    previewError = preview.error ?? "other";
    limitations.push(
      RESTRICTED_ERRORS.has(previewError)
        ? "access-restricted"
        : "preview-" + previewError,
    );
  }
  if (preview?.outcome === "parsed" && preview.fields) {
    for (const field of FIELDS) {
      const stat = preview.fields[field];
      if (
        stat &&
        stat.denominator > 0 &&
        stat.valid < stat.denominator &&
        !missingFields.includes(field) &&
        field !== "title" &&
        field !== "url"
      )
        missingFields.push(field);
    }
  }
  if (missingFields.length) limitations.push("field-gaps");
  if (merged.radar?.matches === false) limitations.push("radar-mismatch");
  if (merged.radar?.read === false) limitations.push("radar-unreadable");
  const uniqueLimitations = [...new Set(limitations)];
  const qualified = conclusion === "qualified";
  let adaptation;
  if (!qualified) {
    adaptation = { recommendation: "none", reason: conclusion };
  } else if (uniqueLimitations.includes("access-restricted")) {
    adaptation = {
      recommendation: "defer",
      reason: "anonymous-preview-restricted",
      missingFields,
    };
  } else if (missingFields.length) {
    adaptation = {
      recommendation: "suggest-review",
      reason: "field-gaps",
      missingFields,
    };
  } else {
    adaptation = { recommendation: "none", reason: "native-fields-sufficient" };
  }
  const status = qualified
    ? uniqueLimitations.length || missingFields.length
      ? "degraded"
      : "active"
    : null;
  const statusReason = qualified
    ? uniqueLimitations
        .map((item) =>
          item === "field-gaps"
            ? "missing fields: " + missingFields.join(", ")
            : item === "access-restricted"
              ? "anonymous preview restricted"
              : item,
        )
        .join("; ")
    : undefined;
  return {
    sourceId: item.sourceId,
    url: item.url,
    scope: item.scope,
    title: item.title,
    platform: item.platform,
    qualified,
    conclusion,
    reasons,
    limitations: uniqueLimitations,
    fields,
    missingFields,
    previewError,
    status,
    ...(statusReason ? { statusReason } : {}),
    adaptation,
    verifiedAt: merged.checkedAt ?? null,
    system: merged.system ?? null,
    zoteroVersion: merged.zoteroVersion ?? null,
    dateMeaning: merged.dateMeaning ?? "unknown",
    radarNote: merged.radarNote ?? null,
    supplemental,
    observation: merged,
  };
}

function completeJournalMeta(item) {
  const journal = item.journal;
  if (
    !journal ||
    !ID_PATTERN.test(journal.journalId ?? "") ||
    !journal.title ||
    !ID_PATTERN.test(journal.publisher ?? "") ||
    !validHttps(journal.homepage) ||
    !Array.isArray(journal.languages) ||
    !journal.languages.length ||
    !journal.classificationBasis ||
    (!journal.classification && journal.multidisciplinary !== true)
  )
    return null;
  return journal;
}

function journalDraft(item, evaluation, now) {
  const meta = completeJournalMeta(item);
  if (!meta) return null;
  const {
    journalId,
    title,
    aliases,
    publisher,
    homepage,
    issn,
    eissn,
    languages,
    minPluginVersion,
    classificationBasis,
    multidisciplinary,
    classification,
  } = meta;
  const verification = {
    verifiedAt: evaluation.verifiedAt ?? new Date(now).toISOString(),
    platform: evaluation.system ?? "maintainer-review",
    zoteroVersion: evaluation.zoteroVersion ?? "10.0.11",
    stableIds: true,
    deduplicated: true,
    dateMeaning: evaluation.dateMeaning,
    radar:
      evaluation.radarNote ??
      "Review batch summary: two native refreshes and Radar read recorded by maintainers.",
    fields: evaluation.fields,
  };
  const journal = {
    journalId,
    title,
    ...(aliases ? { aliases } : {}),
    publisher,
    homepage,
    ...(issn ? { issn } : {}),
    ...(eissn ? { eissn } : {}),
    languages,
    minPluginVersion: minPluginVersion ?? "2.3.0",
    ...(classification ? { classification } : {}),
    ...(multidisciplinary && !classification
      ? { multidisciplinary: true }
      : {}),
    classificationBasis,
    sources: [
      {
        sourceId: item.sourceId,
        scope: item.scope,
        officialUrl: item.url,
        preferred: "official",
        status: evaluation.status,
        ...(evaluation.statusReason
          ? { statusReason: evaluation.statusReason }
          : {}),
        verification: { official: verification },
      },
    ],
  };
  return {
    sourceId: item.sourceId,
    journalId,
    status: evaluation.status,
    yaml: stringify(journal),
    object: journal,
  };
}

export function summarizeReviewBatch({
  plan,
  state,
  confirmedSourceIds,
  reports = [],
  now = new Date(),
} = {}) {
  if (!plan || !state) throw new Error("Plan and state are required");
  if (state.planDigest !== plan.digest)
    throw new Error("Review batch state does not match this plan");
  const allowed = confirmedSourceIds
    ? new Set(confirmedSourceIds)
    : new Set(plan.items.map((item) => item.sourceId));
  const results = [];
  const pending = [];
  for (const item of plan.items) {
    if (!allowed.has(item.sourceId)) continue;
    const entry = state.items[item.sourceId];
    if (!entry || entry.status !== "done" || !entry.observation) {
      pending.push({
        sourceId: item.sourceId,
        status: entry?.status ?? "missing",
      });
      continue;
    }
    results.push(evaluateReviewItem(item, entry.observation, { reports }));
  }
  const draftItems = results.map((result) => {
    const item = plan.items.find(
      (candidate) => candidate.sourceId === result.sourceId,
    );
    const draft = result.qualified ? journalDraft(item, result, now) : null;
    return {
      sourceId: item.sourceId,
      url: item.url,
      scope: item.scope,
      title: item.title,
      platform: item.platform,
      qualified: result.qualified,
      conclusion: result.conclusion,
      reasons: result.reasons,
      limitations: result.limitations,
      fields: result.fields,
      missingFields: result.missingFields,
      ...(result.status ? { status: result.status } : {}),
      ...(result.statusReason ? { statusReason: result.statusReason } : {}),
      adaptation: result.adaptation,
      draft,
      ...(result.qualified && !draft
        ? { draftSkipped: "journal metadata incomplete" }
        : {}),
    };
  });
  const qualified = draftItems.filter((item) => item.qualified);
  const byConclusion = {};
  for (const item of draftItems) {
    byConclusion[item.conclusion] = (byConclusion[item.conclusion] ?? 0) + 1;
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date(now).toISOString(),
    planDigest: plan.digest,
    summary: {
      planned: plan.items.length,
      confirmed: allowed.size,
      completed: draftItems.length,
      pending: pending.length,
      qualified: qualified.length,
      byConclusion,
    },
    items: draftItems,
    pending,
    drafts: qualified.map((item) => item.draft).filter(Boolean),
    pendingDiffs: qualified.map((item) => ({
      sourceId: item.sourceId,
      url: item.url,
      scope: item.scope,
      status: item.status,
      limitations: item.limitations,
      missingFields: item.missingFields,
      evidence:
        plan.items.find((candidate) => candidate.sourceId === item.sourceId)
          ?.evidence ?? [],
    })),
    adaptationSuggestions: draftItems
      .filter((item) => item.adaptation.recommendation !== "none")
      .map((item) => ({
        sourceId: item.sourceId,
        platform: item.platform,
        ...item.adaptation,
      })),
  };
}

function defaultRunner(item) {
  const args = [
    "scripts/registry/pilot-zotero.mjs",
    "--discovery",
    item.sourceId,
    item.url,
  ];
  const result = spawnSync(process.execPath, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error("Pilot runner failed");
  const match = /Isolated report (\S+)/.exec(
    result.stdout + "\n" + result.stderr,
  );
  if (!match || !existsSync(match[1])) throw new Error("Missing pilot report");
  const report = JSON.parse(readFileSync(match[1], "utf8"));
  if (!report.complete || report.feeds.length !== 1 || report.feeds[0].failed)
    return { pendingReview: true };
  return observationFromPilotRow(report.feeds[0], item);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const option = (name) => {
    const index = rest.indexOf(name);
    return index >= 0 ? rest[index + 1] : undefined;
  };
  if (command === "plan") {
    const inputPath = option("--input");
    if (!inputPath) {
      console.error(
        "Usage: review-batch.mjs plan --input discovery.json [--platform name] [--status pending] [--out plan.json]",
      );
      process.exit(2);
    }
    const input = JSON.parse(
      readFileSync(inputPath === "-" ? 0 : inputPath, "utf8"),
    );
    const plan = planReviewBatch({
      input,
      platform: option("--platform") ?? null,
      status: option("--status") ?? "pending",
    });
    const out = option("--out");
    const text = JSON.stringify(plan, null, 2) + "\n";
    if (out) writeFileSync(out, text, "utf8");
    else process.stdout.write(text);
  } else if (command === "confirm") {
    const planPath = option("--plan");
    const expected = option("--digest");
    if (!planPath || !expected) {
      console.error(
        "Usage: review-batch.mjs confirm --plan plan.json --digest <sha256> [--sources id1,id2]",
      );
      process.exit(2);
    }
    const plan = JSON.parse(readFileSync(planPath, "utf8"));
    const selected = option("--sources")?.split(",").filter(Boolean);
    const confirmed = confirmReviewBatch(plan, {
      digest: expected,
      sourceIds: selected,
    });
    console.log(JSON.stringify({ digest: plan.digest, confirmed }, null, 2));
  } else if (command === "run") {
    const planPath = option("--plan");
    const expected = option("--digest");
    const confirmed = option("--sources")?.split(",").filter(Boolean);
    if (!planPath || !expected) {
      console.error(
        "Usage: review-batch.mjs run --plan plan.json --digest <sha256> [--sources id1,id2] [--limit 5] [--rate-ms 1000] [--recheck id] [--state file] [--execute]",
      );
      process.exit(2);
    }
    const plan = JSON.parse(readFileSync(planPath, "utf8"));
    const statePath =
      option("--state") ??
      join("logs", "review-batches", stateKey(plan.digest) + ".json");
    if (!process.argv.includes("--execute")) {
      const selected = confirmReviewBatch(plan, {
        digest: expected,
        sourceIds: confirmed,
      });
      console.log(
        JSON.stringify(
          { digest: plan.digest, selected, executed: false },
          null,
          2,
        ),
      );
    } else {
      const result = await runReviewBatch({
        plan,
        digest: expected,
        sourceIds: confirmed,
        statePath,
        runSource: defaultRunner,
        limit: Number(option("--limit") ?? 5),
        rateLimitMs: Number(option("--rate-ms") ?? 1000),
        recheckSourceId: option("--recheck"),
      });
      console.log(JSON.stringify(result, null, 2));
    }
  } else if (command === "report") {
    const planPath = option("--plan");
    const statePath = option("--state");
    if (!planPath || !statePath) {
      console.error(
        "Usage: review-batch.mjs report --plan plan.json --state state.json",
      );
      process.exit(2);
    }
    const plan = JSON.parse(readFileSync(planPath, "utf8"));
    const state = JSON.parse(readFileSync(statePath, "utf8"));
    console.log(JSON.stringify(summarizeReviewBatch({ plan, state }), null, 2));
  } else {
    console.error("Usage: review-batch.mjs <plan|confirm|run|report> ...");
    process.exit(2);
  }
}
