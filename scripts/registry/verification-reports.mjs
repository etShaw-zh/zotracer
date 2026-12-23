// Offline verification report importer. Reports are evidence for maintainers:
// importing never edits a catalog, changes a target, performs network access
// or substitutes for an isolated Zotero test.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { readCommunityTasks } from "./community-tasks.mjs";
import { validator } from "./schema.mjs";
import {
  readVerificationTargets,
  targetMatchesTask,
} from "./verification-targets.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
const REPLY_REF =
  /^https:\/\/github\.com\/etShaw-zh\/zotracer\/issues\/([1-9]\d*)(?:#issuecomment-([1-9]\d*))?$/;
const SENSITIVE_KEY =
  /^(?:cookies?|tokens?|access[_-]?token|refresh[_-]?token|password|passwd|authorization|credentials?|secret|api[_-]?key|library(?:id|name)?|institution|ip(?:address)?|e-?mail|path|file[_-]?path|xml|raw[_-]?xml|html|raw|body|headers?|user[_-]?agent|proxy|session|certificate)$/i;
const SENSITIVE_VALUE =
  /(?:https?:\/\/|\bwww\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|<\/?[a-z][^>]*>|(?:cookie|token|password|authorization|bearer)\s*[:=])/i;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const OUTCOME_SUCCESS = new Set(["parsed", "passed", "ok"]);

function fail(code, message, field) {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

function scanSensitive(value, path = "") {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const problem = scanSensitive(value[i], path + "[" + i + "]");
      if (problem) return problem;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) return path ? path + "." + key : key;
      const problem = scanSensitive(item, path ? path + "." + key : key);
      if (problem) return problem;
    }
    return null;
  }
  if (typeof value === "string" && SENSITIVE_VALUE.test(value))
    return path || "(value)";
  return null;
}

function checkCounts(report) {
  const { result } = report;
  if (report.method === "native-manual") {
    if (result.outcome === "passed") {
      if (
        result.refreshes.some((refresh) => !refresh.succeeded) ||
        result.duplicates !== "none"
      )
        return fail(
          "invalid-result",
          "a passed native retest requires two successful refreshes without duplicates",
          "result",
        );
    }
    return null;
  }
  if (result.outcome !== "parsed") return null;
  let tested = 0;
  for (const [field, stat] of Object.entries(result.fields)) {
    if (
      !Number.isSafeInteger(stat.valid) ||
      !Number.isSafeInteger(stat.denominator) ||
      stat.valid < 0 ||
      stat.denominator < 0 ||
      stat.valid > stat.denominator ||
      stat.denominator > result.sampleSize
    )
      return fail(
        "invalid-count",
        "field counts must satisfy 0 <= valid <= denominator <= sampleSize",
        "result.fields." + field,
      );
    if (stat.denominator > 0) tested++;
  }
  if (!tested)
    return fail(
      "invalid-count",
      "a parsed report needs at least one tested field denominator",
      "result.fields",
    );
  return null;
}

export function validateVerificationReport(report) {
  if (!report || typeof report !== "object" || Array.isArray(report))
    return fail("invalid-report", "report must be an object");
  const sensitive = scanSensitive(report);
  if (sensitive)
    return fail(
      "sensitive-field",
      "report contains an address, personal detail or disallowed field",
    );
  const check = validator("verification-report");
  if (!check(report)) {
    const issue = check.errors[0];
    const property =
      issue.params?.additionalProperty ?? issue.params?.missingProperty;
    const field = (issue.dataPath || "") + (property ? "." + property : "");
    return fail(
      "invalid-report",
      "report does not match format version 1",
      field,
    );
  }
  if (Number.isNaN(Date.parse(report.testedAt)))
    return fail("invalid-report", "testedAt is not a valid date", "testedAt");
  return checkCounts(report) ?? { ok: true };
}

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

function digestReport(report) {
  return createHash("sha256").update(canonical(report)).digest("hex");
}

function validReplyRef(raw) {
  if (typeof raw !== "string") return null;
  const match = REPLY_REF.exec(raw);
  if (!match) return null;
  return {
    raw,
    issueNumber: Number(match[1]),
    commentId: match[2] ? Number(match[2]) : null,
  };
}

function validTargetShape(target) {
  return (
    target &&
    typeof target === "object" &&
    ID_PATTERN.test(target.taskId ?? "") &&
    Number.isSafeInteger(target.revision) &&
    target.revision >= 1 &&
    typeof target.url === "string" &&
    /^https:\/\/[^\s]+$/.test(target.url) &&
    !/^https:\/\/[^/@\s]*@/.test(target.url) &&
    ["all", "online-first", "current-issue", "topic"].includes(target.scope) &&
    Array.isArray(target.methods) &&
    target.methods.length > 0 &&
    target.methods.every((method) =>
      ["anonymous-check", "native-manual", "radar-read"].includes(method),
    ) &&
    typeof target.expiresAt === "string" &&
    !Number.isNaN(Date.parse(target.expiresAt))
  );
}

function publicReport(report) {
  const copy = {
    formatVersion: report.formatVersion,
    taskId: report.taskId,
    taskRevision: report.taskRevision,
    testedAt: report.testedAt,
    system: report.system,
    zoteroVersion: report.zoteroVersion,
    method: report.method,
    result: report.result,
  };
  if (report.pluginVersion) copy.pluginVersion = report.pluginVersion;
  return copy;
}

export function importVerificationReports({
  entries = [],
  tasks,
  targets,
  now = new Date(),
  root = registry,
  previous,
} = {}) {
  const taskList = tasks ?? readCommunityTasks(root);
  const targetList = targets ?? readVerificationTargets(root);
  const taskMap = new Map(taskList.map((task) => [task.taskId, task]));
  const nowMs = now instanceof Date ? now.getTime() : Number(new Date(now));
  const result = {
    schemaVersion: 1,
    generatedAt: new Date(nowMs).toISOString(),
    summary: {
      imported: entries.length,
      accepted: 0,
      duplicates: 0,
      rejected: 0,
      historical: 0,
      clues: 0,
      conflicts: 0,
    },
    reports: [],
    duplicates: [],
    rejected: [],
    historical: [],
    clues: [],
    conclusions: [],
    conflicts: [],
  };
  const seenReplyRefs = new Map();
  const seenDigests = new Map();
  const accepted = [];
  if (previous && typeof previous === "object") {
    for (const item of Array.isArray(previous.reports)
      ? previous.reports
      : []) {
      seenReplyRefs.set(item.replyRef, item.reportKey);
      if (item.contentDigest)
        seenDigests.set(item.contentDigest, item.replyRef);
    }
    for (const item of Array.isArray(previous.clues) ? previous.clues : []) {
      seenReplyRefs.set(item.replyRef, "clue");
      if (item.contentDigest)
        seenDigests.set(item.contentDigest, item.replyRef);
    }
  }

  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      result.rejected.push({
        index,
        code: "invalid-entry",
        message: "entry must be an object",
      });
      return;
    }
    const reply = validReplyRef(entry.replyRef);
    if (!reply) {
      result.rejected.push({
        index,
        code: "invalid-reply-ref",
        message:
          "replyRef must reference an issue or comment in this repository",
      });
      return;
    }
    // A maintainer may attach an excerpt of a plain reply. It remains a clue
    // with explicit missing fields and never counts as a structured report.
    if (!entry.report) {
      const task = taskMap.get(entry.taskId);
      const text =
        typeof entry.excerpt === "string" ? entry.excerpt.trim() : "";
      if (
        !task ||
        !task.open ||
        !task.public ||
        !targetMatchesTask(
          targetList.find(
            (target) =>
              target.taskId === task.taskId &&
              target.revision === task.revision,
          ),
          task,
        ) ||
        entry.taskRevision !== task.revision ||
        reply.issueNumber !== task.issueNumber
      ) {
        result.rejected.push({
          index,
          replyRef: reply.raw,
          code: "invalid-clue",
          message: "clue does not match an open task, revision and issue",
        });
        return;
      }
      if (!text || text.length > 1000) {
        result.rejected.push({
          index,
          replyRef: reply.raw,
          code: "invalid-clue",
          message: "excerpt must be non-empty and at most 1000 characters",
        });
        return;
      }
      if (SENSITIVE_VALUE.test(text) || SENSITIVE_KEY.test(text)) {
        result.rejected.push({
          index,
          replyRef: reply.raw,
          code: "sensitive-field",
          message: "excerpt contains disallowed address or personal details",
        });
        return;
      }
      const clueRef = createHash("sha256")
        .update(canonical({ kind: "clue", text }))
        .digest("hex");
      if (seenReplyRefs.has(reply.raw) || seenDigests.has(clueRef)) {
        result.duplicates.push({
          index,
          replyRef: reply.raw,
          code: "duplicate",
          message: "clue was already imported",
        });
        return;
      }
      seenReplyRefs.set(reply.raw, "clue-" + result.clues.length);
      seenDigests.set(clueRef, reply.raw);
      result.clues.push({
        replyRef: reply.raw,
        contentDigest: clueRef,
        taskId: task.taskId,
        taskRevision: task.revision,
        excerpt: text,
        missing: ["structured-report"],
        target: {
          revision: task.revision,
          scope: targetList.find(
            (target) =>
              target.taskId === task.taskId &&
              target.revision === task.revision,
          ).scope,
        },
      });
      return;
    }
    const validation = validateVerificationReport(entry.report);
    if (!validation.ok) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        code: validation.code,
        ...(validation.field ? { field: validation.field } : {}),
        message: validation.message,
      });
      return;
    }
    const report = publicReport(entry.report);
    const task = taskMap.get(report.taskId);
    if (!task) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        code: "unknown-task",
        message: "report references an unknown taskId",
      });
      return;
    }
    if (reply.issueNumber !== task.issueNumber) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        code: "reply-issue-mismatch",
        message: "replyRef does not point to the task's original Issue",
      });
      return;
    }
    if (!task.open || !task.public || !Number.isSafeInteger(task.issueNumber)) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        taskId: task.taskId,
        code: "inactive-task",
        message: "task is not open and public",
      });
      return;
    }
    const digest = digestReport(report);
    const key = digest.slice(0, 12);
    if (seenReplyRefs.has(reply.raw)) {
      result.duplicates.push({
        index,
        replyRef: reply.raw,
        code: "duplicate-reply-ref",
        message: "the same issue reply was already imported",
        existing: seenReplyRefs.get(reply.raw),
      });
      return;
    }
    if (seenDigests.has(digest)) {
      result.duplicates.push({
        index,
        replyRef: reply.raw,
        code: "duplicate-content",
        message: "an identical report was already imported",
        existing: seenDigests.get(digest),
      });
      return;
    }
    const historical = (code, message) => {
      result.historical.push({
        index,
        replyRef: reply.raw,
        taskId: task.taskId,
        taskRevision: report.taskRevision,
        method: report.method,
        outcome: report.result.outcome,
        code,
        message,
      });
    };
    if (report.taskRevision !== task.revision) {
      historical(
        "revision-mismatch",
        "report targets an older task revision; keep as historical evidence only",
      );
      return;
    }
    const candidates = targetList.filter(
      (target) => target.taskId === task.taskId,
    );
    const target = candidates.find((item) => item.revision === task.revision);
    if (!target) {
      if (candidates.length)
        historical(
          "target-changed",
          "reviewed target revision no longer matches the task",
        );
      else {
        result.rejected.push({
          index,
          replyRef: reply.raw,
          taskId: task.taskId,
          code: "no-reviewed-target",
          message: "task has no reviewed verification target",
        });
      }
      return;
    }
    if (!validTargetShape(target)) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        taskId: task.taskId,
        code: "invalid-target",
        message: "reviewed target is invalid",
      });
      return;
    }
    if (!target.methods.includes(report.method)) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        taskId: task.taskId,
        code: "method-not-approved",
        message: "verification method is not allowed by the reviewed target",
      });
      return;
    }
    const testedMs = Date.parse(report.testedAt);
    const expiresMs = Date.parse(target.expiresAt);
    if (testedMs > expiresMs) {
      historical(
        "tested-after-expiry",
        "report was tested after the target expired",
      );
      return;
    }
    if (expiresMs <= nowMs) {
      historical(
        "target-expired",
        "the reviewed target is expired; report is historical",
      );
      return;
    }
    if (testedMs - nowMs > 24 * 3600 * 1000) {
      result.rejected.push({
        index,
        replyRef: reply.raw,
        taskId: task.taskId,
        code: "future-date",
        message: "testedAt is in the future",
      });
      return;
    }
    const record = {
      replyRef: reply.raw,
      reportKey: key,
      contentDigest: digest,
      taskId: task.taskId,
      taskRevision: task.revision,
      issueNumber: task.issueNumber,
      target: {
        revision: target.revision,
        scope: target.scope,
        expiresAt: target.expiresAt,
      },
      method: report.method,
      outcome: report.result.outcome,
      testedAt: report.testedAt,
      system: report.system,
      zoteroVersion: report.zoteroVersion,
      ...(report.pluginVersion ? { pluginVersion: report.pluginVersion } : {}),
      result: report.result,
    };
    seenReplyRefs.set(reply.raw, key);
    seenDigests.set(digest, reply.raw);
    accepted.push(record);
    result.reports.push(record);
  });

  result.summary.accepted = accepted.length;
  result.summary.duplicates = result.duplicates.length;
  result.summary.rejected = result.rejected.length;
  result.summary.historical = result.historical.length;
  result.summary.clues = result.clues.length;

  // Preserve every independent retest. Summaries only compare outcomes among
  // currently valid reports; opposite observations are surfaced for review.
  const groups = new Map();
  for (const record of accepted) {
    const groupKey = record.taskId + "@" + record.taskRevision;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(record);
  }
  for (const records of groups.values()) {
    const first = records[0];
    const byMethod = new Map();
    for (const record of records) {
      if (!byMethod.has(record.method)) byMethod.set(record.method, []);
      byMethod.get(record.method).push(record);
    }
    const differences = [];
    for (const [method, list] of byMethod) {
      const outcomes = [...new Set(list.map((item) => item.outcome))].sort();
      if (outcomes.length > 1) {
        const opposite =
          outcomes.some((item) => OUTCOME_SUCCESS.has(item)) &&
          outcomes.includes("failed");
        differences.push({
          method,
          outcomes,
          opposite,
          reportKeys: list.map((item) => item.reportKey),
          replyRefs: list.map((item) => item.replyRef),
        });
      }
    }
    const conclusion = {
      taskId: first.taskId,
      taskRevision: first.taskRevision,
      target: first.target,
      reports: records.map((record) => ({
        reportKey: record.reportKey,
        replyRef: record.replyRef,
        method: record.method,
        outcome: record.outcome,
        testedAt: record.testedAt,
        system: record.system,
        zoteroVersion: record.zoteroVersion,
        ...(record.pluginVersion
          ? { pluginVersion: record.pluginVersion }
          : {}),
        result: record.result,
      })),
      conflict: differences.some((item) => item.opposite),
      differences,
    };
    result.conclusions.push(conclusion);
    if (conclusion.conflict) {
      result.conflicts.push({
        taskId: conclusion.taskId,
        taskRevision: conclusion.taskRevision,
        differences: differences.filter((item) => item.opposite),
      });
    }
  }
  result.conclusions.sort((a, b) => a.taskId.localeCompare(b.taskId));
  result.summary.conflicts = result.conflicts.length;
  return result;
}

// A plugin report contains no reply URL. Keep the maintainer's attribution
// out of the report itself, just as in existing multi-report batches.
export function verificationReportEntries(input, replyRef) {
  const entries = Array.isArray(input) ? input : input?.entries;
  if (Array.isArray(entries) && replyRef === undefined) return entries;
  if (!Array.isArray(entries) && input?.formatVersion !== undefined) {
    if (!replyRef)
      throw new Error(
        "A single report requires --reply-ref ORIGINAL_ISSUE_REPLY",
      );
    return [{ replyRef, report: input }];
  }
  throw new Error(
    "Supply a batch of entries or a single report with --reply-ref",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const index = process.argv.indexOf("--input");
  if (index < 0 || !process.argv[index + 1]) {
    console.error(
      "Usage: node scripts/registry/verification-reports.mjs --input reports.json [--reply-ref ORIGINAL_ISSUE_REPLY]",
    );
    process.exit(2);
  }
  const source = process.argv[index + 1];
  const text =
    source === "-" ? readFileSync(0, "utf8") : readFileSync(source, "utf8");
  const refIndex = process.argv.indexOf("--reply-ref");
  let entries;
  try {
    entries = verificationReportEntries(
      JSON.parse(text),
      refIndex < 0 ? undefined : (process.argv[refIndex + 1] ?? ""),
    );
  } catch (error) {
    console.error(
      error instanceof SyntaxError ? "Input must be valid JSON" : error.message,
    );
    process.exit(2);
  }
  const result = importVerificationReports({ entries });
  console.log(JSON.stringify(result, null, 2));
  if (result.rejected.length) process.exitCode = 1;
}
