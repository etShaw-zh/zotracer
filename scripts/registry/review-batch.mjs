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
import { safeFeedURL } from "../../src/dashboard/journal-preview.mjs";
import {
  discoverySample,
  nativeFields as FIELDS,
  pilotCoverage,
} from "./discovery-sample.mjs";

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
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
const digest = (value) =>
  createHash("sha256").update(canonical(value)).digest("hex");

const validHttps = (raw) => safeFeedURL(raw) || null;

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
  const seen = new Set();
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
      if (!source || typeof source !== "object") continue;
      const statusValue = source.status ?? journal.status ?? "pending";
      if (
        status &&
        status !== "all" &&
        statusValue !== status &&
        !(status === "pending" && statusValue === "needs-pilot")
      )
        continue;
      const sourceId = source.sourceId;
      const url = validHttps(
        source.feedUrl ?? source.officialUrl ?? source.url,
      );
      const scope = source.scope;
      if (
        typeof sourceId !== "string" ||
        !ID_PATTERN.test(sourceId) ||
        sourceId.length > 100 ||
        !url ||
        !SCOPE.includes(scope)
      ) {
        skipped.push({
          sourceId: typeof sourceId === "string" ? sourceId : null,
          reason: "invalid-source-identity-or-url",
        });
        continue;
      }
      if (seen.has(sourceId))
        throw new Error("Duplicate source ID in review batch");
      seen.add(sourceId);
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
      const sampleUrl = discoverySample(url, [{ url: source.sampleUrl }]);
      const articleVerified =
        !!sampleUrl &&
        sampleUrl === source.sampleUrl &&
        source.articleVerified === true;
      if (sampleUrl) evidence.push("sample: " + sampleUrl);
      if (articleVerified) evidence.push("sample-verified: true");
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
        sampleUrl,
        articleVerified,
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

function pilotPreview(row) {
  if (row.preview === undefined) return undefined;
  const sampleSize = row.previewSampleSize ?? row.preview;
  if (!Number.isSafeInteger(sampleSize) || sampleSize < 1)
    return { outcome: "failed", error: row.previewError ?? "other" };
  // Older pilots reported only the number of usable title/link pairs and dates.
  const measured = row.previewFields ?? {
    title: row.preview,
    url: row.preview,
    date: row.previewDates,
  };
  const fields = {};
  for (const key of ["title", "url", "authors", "date", "abstract", "doi"]) {
    const value = measured[key];
    fields[key] =
      Number.isSafeInteger(value) && value >= 0 && value <= sampleSize
        ? { valid: value, denominator: sampleSize }
        : { valid: 0, denominator: 0 };
  }
  return {
    outcome: "parsed",
    sampleSize,
    truncated: row.previewTruncated,
    fields,
  };
}

export function observationFromPilotReport(report, item) {
  const row = report?.feeds?.[0];
  if (
    report?.mode !== "--discovery" ||
    report.complete !== true ||
    report.failure ||
    !Array.isArray(report.feeds) ||
    report.feeds.length !== 1 ||
    row?.id !== item.sourceId ||
    row?.feedUrl !== item.url
  )
    throw new Error("Incomplete or mismatched isolated report");
  return observationFromPilotRow(
    {
      ...row,
      system: report.system,
      zoteroVersion: report.version,
    },
    item,
  );
}

export function observationFromPilotRow(row, item = {}) {
  if (!row || typeof row !== "object") return null;
  const count = Number.isSafeInteger(row.second) ? row.second : 0;
  const native = pilotCoverage(row, "native");
  const radar = pilotCoverage(row, "radar");
  const fields = {};
  for (const field of FIELDS) {
    const present = row.native?.[field];
    if (count > 0 && present === count) fields[field] = "native";
    else if (field === "title" || field === "url") fields[field] = "invalid";
    else fields[field] = "missing";
  }
  const sampleUrl = discoverySample(item.url, [{ url: row.sampleUrl }]);
  const observation = {
    // Each count is recorded only after its own successful native refresh.
    // A later failure in the Radar scan cannot erase that evidence.
    refreshes: [row.first, row.second].map((itemCount) => ({
      succeeded: Number.isSafeInteger(itemCount) && itemCount > 0,
      itemCount,
    })),
    stableIds: row.stableIds,
    deduplicated: row.deduplicated,
    titleValid: fields.title === "native",
    urlValid: fields.url === "native",
    sample: {
      url: sampleUrl,
      articleVerified:
        !!sampleUrl &&
        item.articleVerified === true &&
        sampleUrl === item.sampleUrl,
      changed: Boolean(
        row.sampleChanged ||
          item.sampleChanged ||
          (item.sampleUrl && sampleUrl !== item.sampleUrl),
      ),
    },
    fields,
    preview: pilotPreview(row),
    radar: {
      read: Number.isSafeInteger(row.candidates) && row.candidates > 0,
      matches:
        row.sameTitlesAndLinks === true && row.candidates === count && !!radar,
      fields: radar,
    },
    pilotComplete:
      row.stage === "review" &&
      row.matched === true &&
      row.unreadPreserved === true &&
      !!native,
    checkedAt: row.checkedAt ?? null,
    system: row.system ?? null,
    zoteroVersion: row.zoteroVersion ?? null,
    dateMeaning: row.dateMeaning ?? "unknown",
    rawFailed: row.failed === true,
    failureStage: row.failed ? row.stage : undefined,
  };
  if (row.failed)
    observation.accessRestricted = RESTRICTED_ERRORS.has(row.errorCategory);
  return observation;
}

const FIELD_STATES = ["native", "corrected", "missing", "invalid"];

function evaluateFields(observation) {
  const fields = Object.fromEntries(
    FIELDS.map((field) => [
      field,
      FIELD_STATES.includes(observation.fields?.[field])
        ? observation.fields[field]
        : "missing",
    ]),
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
  if (merged.rawFailed && merged.failureStage === "radar") {
    conclusion = "radar-unreadable";
    reasons = [conclusion];
  } else if (
    merged.rawFailed ||
    refreshes.some((refresh) => refresh?.succeeded === false)
  ) {
    const restricted =
      merged.accessRestricted ||
      RESTRICTED_ERRORS.has(merged.errorCategory ?? "");
    conclusion = restricted ? "access-restricted" : "failed";
    reasons = [
      restricted ? "native-access-restricted" : "native-refresh-failed",
    ];
  } else if (
    refreshes.length !== 2 ||
    refreshes.some(
      (refresh) =>
        refresh?.succeeded !== true ||
        !Number.isSafeInteger(refresh.itemCount) ||
        refresh.itemCount < 1,
    )
  ) {
    conclusion = "incomplete";
    reasons = ["two-nonempty-refreshes-required"];
  } else if (
    merged.sample?.changed === true ||
    merged.sample?.articleVerified !== true ||
    (item.sampleUrl &&
      (item.articleVerified !== true || merged.sample.url !== item.sampleUrl))
  ) {
    conclusion = "needs-recheck";
    reasons = [
      merged.sample?.changed ? "sample-changed" : "sample-not-reviewed",
    ];
  } else if (
    merged.stableIds === false ||
    refreshes[0].itemCount !== refreshes[1].itemCount
  ) {
    conclusion = "unstable-ids";
    reasons = ["native-ids-or-counts-unstable"];
  } else if (merged.deduplicated === false || merged.duplicates === true) {
    conclusion = "duplicates";
    reasons = ["duplicate-items-or-links"];
  } else if (merged.titleValid === false || fields.title === "invalid") {
    conclusion = "invalid-title";
    reasons = ["title-invalid-or-empty"];
  } else if (merged.urlValid === false || fields.url === "invalid") {
    conclusion = "invalid-url";
    reasons = ["article-link-invalid-or-empty"];
  } else if (merged.radar?.read === false || merged.radar?.matches === false) {
    conclusion =
      merged.radar.read === false ? "radar-unreadable" : "radar-mismatch";
    reasons = [conclusion];
  } else if (invalidFields.length) {
    conclusion = "invalid-field";
    reasons = ["invalid-field:" + invalidFields.join(",")];
  } else {
    if (merged.stableIds !== true) reasons.push("missing-id-stability");
    if (merged.deduplicated !== true) reasons.push("missing-deduplication");
    if (merged.titleValid !== true || fields.title === "missing")
      reasons.push("missing-title-check");
    if (merged.urlValid !== true || fields.url === "missing")
      reasons.push("missing-link-check");
    if (merged.radar?.read !== true || merged.radar?.matches !== true)
      reasons.push("missing-radar-check");
    if (merged.pilotComplete === false) reasons.push("incomplete-pilot");
    if (FIELDS.some((field) => !FIELD_STATES.includes(merged.fields?.[field])))
      reasons.push("missing-field-coverage");
    if (
      typeof merged.checkedAt !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
        merged.checkedAt,
      ) ||
      !Number.isFinite(Date.parse(merged.checkedAt))
    )
      reasons.push("invalid-test-time");
    if (typeof merged.system !== "string" || !merged.system.trim())
      reasons.push("missing-system");
    if (
      typeof merged.zoteroVersion !== "string" ||
      !/^\d+\.\d+(?:\.\d+)?$/.test(merged.zoteroVersion)
    )
      reasons.push("invalid-zotero-version");
    if (reasons.length) conclusion = "incomplete";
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

function journalDraft(item, evaluation) {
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
  const { stableIds, deduplicated, refreshes } = evaluation.observation;
  const verification = {
    verifiedAt: evaluation.verifiedAt,
    platform: evaluation.system,
    zoteroVersion: evaluation.zoteroVersion,
    stableIds,
    deduplicated,
    dateMeaning: evaluation.dateMeaning,
    radar:
      evaluation.radarNote ??
      `Literature Radar matched titles and links for ${refreshes[1].itemCount} native items.`,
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
  const confirmed = confirmReviewBatch(plan, {
    digest: state.planDigest,
    sourceIds: confirmedSourceIds,
  });
  const results = [];
  const pending = [];
  for (const item of confirmed) {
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
    const draft = result.qualified ? journalDraft(item, result) : null;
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
      confirmed: confirmed.length,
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
  // The pilot also exits 1 for completed negative checks. Preserve the
  // per-source failure and continue the batch only with a matching report.
  if (![0, 1].includes(result.status)) throw new Error("Pilot runner failed");
  const match = /Isolated report (\S+)/.exec(
    result.stdout + "\n" + result.stderr,
  );
  if (!match || !existsSync(match[1])) throw new Error("Missing pilot report");
  const report = JSON.parse(readFileSync(match[1], "utf8"));
  const observation = observationFromPilotReport(report, item);
  if (result.status !== 0 && evaluateReviewItem(item, observation).qualified)
    throw new Error("Pilot runner failed");
  return observation;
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
