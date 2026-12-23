// Reviewed verification targets. Each target binds one open public task to
// one approved public HTTPS feed address and expiry. This module never reads
// verification reports or changes the formal catalog/release manifest.
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { readCatalog } from "./catalog.mjs";
import { readCommunityTasks } from "./community-tasks.mjs";
import { validator } from "./schema.mjs";
import { checkPublicUrl } from "./validate.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function fail(file, message) {
  throw new Error("verification target " + file + " " + message);
}

function validateTarget(file, target, tasks, sources) {
  const check = validator("verification-target");
  if (!check(target)) {
    const issue = check.errors[0];
    const field =
      issue.params?.additionalProperty ?? issue.params?.missingProperty;
    fail(
      file,
      (issue.dataPath || "") + (field ? "." + field : "") + " " + issue.message,
    );
  }
  if (file !== target.taskId + ".yaml")
    fail(file, "filename must match taskId.yaml");
  if (Number.isNaN(Date.parse(target.expiresAt)))
    fail(file, "expiresAt must be a valid date-time");
  try {
    checkPublicUrl(target.url, file + ".url");
    if (new URL(target.url).protocol !== "https:")
      fail(file, "url must use HTTPS");
    if (new URL(target.url).href !== target.url)
      fail(file, "url must be normalized");
  } catch (error) {
    if (String(error.message).startsWith("verification target")) throw error;
    fail(file, "url must be a reviewed public HTTPS address");
  }
  const task = tasks.get(target.taskId);
  if (!task) fail(file, "references unknown taskId");
  if (target.sourceId || target.officialUrl) {
    checkPublicUrl(target.officialUrl, file + ".officialUrl");
    const source = sources.get(target.sourceId);
    if (!source) fail(file, "references unknown sourceId");
    if (!["active", "degraded"].includes(source.status))
      fail(file, "sourceId must be an available reviewed source");
    if (source.officialUrl !== target.officialUrl)
      fail(file, "officialUrl does not match the reviewed source");
    if (target.url !== target.officialUrl)
      fail(file, "target url must match the reviewed official source address");
  }
}

export function readVerificationTargets(root = registry) {
  const directory = join(root, "community", "verification");
  if (!existsSync(directory)) return [];
  if (!lstatSync(directory).isDirectory())
    throw Error("community/verification must be a directory");
  const tasks = new Map(
    readCommunityTasks(root).map((task) => [task.taskId, task]),
  );
  const sources = new Map();
  for (const journal of readCatalog(root).journals)
    for (const source of journal.sources) sources.set(source.sourceId, source);
  const targets = [];
  for (const file of readdirSync(directory).sort()) {
    if (file === ".gitkeep") continue;
    const path = join(directory, file);
    const stat = lstatSync(path);
    if (!file.endsWith(".yaml") || !stat.isFile() || stat.size > 32768)
      fail(file, "must be a bounded YAML file");
    const doc = parseDocument(readFileSync(path, "utf8"), {
      prettyErrors: false,
    });
    const problem = doc.errors[0] ?? doc.warnings[0];
    if (problem) fail(file, "invalid YAML: " + problem.message);
    let target;
    try {
      target = doc.toJS({ maxAliasCount: 0 });
    } catch (cause) {
      throw new Error(
        "verification target " + file + " unsupported YAML alias",
        { cause },
      );
    }
    validateTarget(file, target, tasks, sources);
    targets.push(target);
  }
  return targets;
}

// The manifest only includes targets whose task is still open and public at
// the exact revision, and which have not expired at build time.
export function buildVerificationManifest({
  root = registry,
  now = new Date(),
} = {}) {
  const tasks = new Map(
    readCommunityTasks(root).map((task) => [task.taskId, task]),
  );
  const targets = readVerificationTargets(root)
    .filter((target) => {
      const task = tasks.get(target.taskId);
      return (
        task &&
        task.open === true &&
        task.public === true &&
        Number.isSafeInteger(task.issueNumber) &&
        task.revision === target.revision &&
        target.methods.includes("anonymous-check") &&
        Date.parse(target.expiresAt) > now.getTime()
      );
    })
    .map((target) => {
      const task = tasks.get(target.taskId);
      return {
        taskId: task.taskId,
        revision: task.revision,
        issueNumber: task.issueNumber,
        journal: task.journal,
        summary: task.summary,
        instructions: task.instructions,
        completion: task.completion,
        url: target.url,
        scope: target.scope,
        methods: target.methods,
        expiresAt: target.expiresAt,
        ...(target.sourceId ? { sourceId: target.sourceId } : {}),
        ...(target.officialUrl ? { officialUrl: target.officialUrl } : {}),
      };
    })
    .sort((a, b) => a.taskId.localeCompare(b.taskId));
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    targets,
  };
}

export function targetMatchesTask(target, task) {
  return Boolean(
    target &&
      task &&
      target.taskId === task.taskId &&
      target.revision === task.revision &&
      task.open === true &&
      task.public === true &&
      Number.isSafeInteger(task.issueNumber) &&
      ID_PATTERN.test(target.taskId),
  );
}
