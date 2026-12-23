// Public task summaries. Maintainers publish only reviewed, open tasks from
// registry/community/tasks/<taskId>.yaml. This module never reads Issues,
// comments, logs, candidates or local verification reports.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { validator } from "./schema.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
export const TASK_STATUSES = [
  "needs-source",
  "needs-verification",
  "needs-adaptation",
  "needs-fix",
];
export const PARTICIPATION_LABELS = [
  "good-first-issue",
  "help-wanted",
  "no-code",
];
const PUBLIC_FIELDS = [
  "taskId",
  "revision",
  "issueNumber",
  "journal",
  "discipline",
  "platform",
  "status",
  "participation",
  "summary",
  "instructions",
  "completion",
  "updatedAt",
  "open",
  "public",
];
const PRIVATE_TEXT = /(?:https?:\/\/|\bwww\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i;

function fail(file, message) {
  throw new Error("community task " + file + " " + message);
}

function checkText(file, field, value) {
  if (PRIVATE_TEXT.test(value))
    fail(file, field + " must not include addresses or personal data");
}

function validateTask(file, task) {
  const check = validator("community-task");
  if (!check(task)) {
    const issue = check.errors[0];
    const field =
      issue.params?.additionalProperty ?? issue.params?.missingProperty;
    fail(
      file,
      (issue.dataPath || "") + (field ? "." + field : "") + " " + issue.message,
    );
  }
  if (file !== task.taskId + ".yaml")
    fail(file, "filename must match taskId.yaml");
  if (Number.isNaN(Date.parse(task.updatedAt)))
    fail(file, "updatedAt must be a valid date-time");
  if (new Set(task.participation).size !== task.participation.length)
    fail(file, "participation contains duplicate hints");
  for (const field of ["journal"]) checkText(file, field, task[field]);
  for (const field of ["summary", "instructions", "completion"])
    for (const lang of ["en", "zh"])
      checkText(file, field + "." + lang, task[field][lang]);
  if ((task.open || task.public) && !task.issueNumber)
    fail(file, "issueNumber is required before a task can be published");
}

export function readCommunityTasks(root = registry) {
  const directory = join(root, "community", "tasks");
  if (!existsSync(directory)) return [];
  if (!lstatSync(directory).isDirectory())
    throw Error("community/tasks must be a directory");
  const tasks = [];
  const ids = new Map();
  for (const file of readdirSync(directory).sort()) {
    if (file === ".gitkeep") continue;
    const path = join(directory, file);
    const stat = lstatSync(path);
    if (!file.endsWith(".yaml") || !stat.isFile() || stat.size > 65536)
      throw Error("community task " + file + " must be a bounded YAML file");
    const doc = parseDocument(readFileSync(path, "utf8"), {
      prettyErrors: false,
    });
    const problem = doc.errors[0] ?? doc.warnings[0];
    if (problem) fail(file, "invalid YAML: " + problem.message);
    let task;
    try {
      task = doc.toJS({ maxAliasCount: 0 });
    } catch (cause) {
      throw new Error("community task " + file + " unsupported YAML alias", {
        cause,
      });
    }
    validateTask(file, task);
    if (ids.has(task.taskId))
      fail(file, "duplicate taskId also used by " + ids.get(task.taskId));
    ids.set(task.taskId, file);
    tasks.push(task);
  }
  return tasks;
}

function publicTask(task) {
  const result = {};
  for (const key of PUBLIC_FIELDS) if (key in task) result[key] = task[key];
  return result;
}

export function buildCommunityTasks({
  root = registry,
  now = new Date(),
} = {}) {
  const tasks = readCommunityTasks(root)
    .filter((task) => task.open === true && task.public === true)
    .map(publicTask)
    .sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) ||
        a.taskId.localeCompare(b.taskId),
    );
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    tasks,
  };
}

export function writeCommunityTasks(outPath, options = {}) {
  const snapshot = buildCommunityTasks(options);
  const file = resolve(outPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(snapshot) + "\n", "utf8");
  return snapshot;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const index = process.argv.indexOf("--out");
  const out =
    index > 0 ? process.argv[index + 1] : "dist/site/community/tasks.json";
  if (!out) {
    console.error(
      "Usage: node scripts/registry/community-tasks.mjs [--out path]",
    );
    process.exit(2);
  }
  const snapshot = writeCommunityTasks(out);
  console.log(
    "Wrote " + snapshot.tasks.length + " public task summaries -> " + out,
  );
}
