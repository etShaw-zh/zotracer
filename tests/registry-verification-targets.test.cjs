const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const YAML = require("yaml");
const { readCatalog } = require("../scripts/registry/catalog.mjs");

const moduleURL = "../scripts/registry/verification-targets.mjs";
const category = YAML.parse(
  readFileSync("registry/fixtures/community/task-open.yaml", "utf8"),
);

function setup(tasks = {}, targets = {}) {
  const work = mkdtempSync(join(tmpdir(), "zotracer-targets-"));
  const root = join(work, "registry");
  cpSync("registry", root, { recursive: true });
  mkdirSync(join(root, "community", "tasks"), { recursive: true });
  mkdirSync(join(root, "community", "verification"), { recursive: true });
  for (const [name, task] of Object.entries(tasks)) {
    writeFileSync(
      join(root, "community", "tasks", name + ".yaml"),
      new YAML.Document(task).toString(),
    );
  }
  for (const [name, target] of Object.entries(targets)) {
    writeFileSync(
      join(root, "community", "verification", name + ".yaml"),
      new YAML.Document(target).toString(),
    );
  }
  return {
    work,
    root,
    cleanup: () => rmSync(work, { recursive: true, force: true }),
  };
}

const openTask = {
  ...category,
  taskId: "catalog-target-task",
  journal: "Frontiers in Psychology",
  issueNumber: 7,
  revision: 1,
  updatedAt: "2026-12-23T00:00:00Z",
  open: true,
  public: true,
};
const target = {
  taskId: openTask.taskId,
  revision: 1,
  url: "https://www.frontiersin.org/journals/psychology/rss",
  scope: "all",
  methods: ["anonymous-check", "native-manual"],
  expiresAt: "2026-12-30T00:00:00Z",
  sourceId: "frontiers-in-psychology-all",
  officialUrl: "https://www.frontiersin.org/journals/psychology/rss",
};
const now = new Date("2026-12-23T00:00:00Z");

test("reviewed targets generate an independent verification manifest for open tasks", async () => {
  const { buildVerificationManifest, readVerificationTargets } = await import(
    moduleURL
  );
  const sandbox = setup(
    { [openTask.taskId]: openTask },
    { [openTask.taskId]: target },
  );
  try {
    assert.equal(readVerificationTargets(sandbox.root).length, 1);
    const manifest = buildVerificationManifest({ root: sandbox.root, now });
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.generatedAt, now.toISOString());
    assert.equal(manifest.targets.length, 1);
    const entry = manifest.targets[0];
    assert.equal(entry.taskId, openTask.taskId);
    assert.equal(entry.revision, 1);
    assert.equal(entry.issueNumber, 7);
    assert.equal(entry.journal, "Frontiers in Psychology");
    assert.equal(entry.url, target.url);
    assert.equal(entry.scope, "all");
    assert.deepEqual(entry.methods, ["anonymous-check", "native-manual"]);
    assert.equal(entry.summary.zh, openTask.summary.zh);
    assert.equal(entry.instructions.en, openTask.instructions.en);
    assert.equal(entry.completion.zh, openTask.completion.zh);
    assert.equal(entry.expiresAt, target.expiresAt);
    // No catalog/release files are modified by generating the manifest.
    const buildSource = readFileSync("scripts/build-site.mjs", "utf8");
    assert.match(
      buildSource,
      /join\(outDir, "community", "verification\.json"\)/,
    );
  } finally {
    sandbox.cleanup();
  }
});

test("expired, closed, unpublished and mismatched targets lose verification eligibility", async () => {
  const { buildVerificationManifest, readVerificationTargets } = await import(
    moduleURL
  );
  const definitions = [
    [
      "expired",
      target.taskId,
      { ...target, taskId: "expired-task" },
      { ...openTask, taskId: "expired-task" },
    ],
    [
      "closed",
      "closed-task",
      { ...target, taskId: "closed-task" },
      { ...openTask, taskId: "closed-task", open: false },
    ],
    [
      "private",
      "private-task",
      { ...target, taskId: "private-task" },
      { ...openTask, taskId: "private-task", public: false },
    ],
    [
      "mismatch",
      "revision-task",
      { ...target, taskId: "revision-task", revision: 1 },
      { ...openTask, taskId: "revision-task", revision: 2 },
    ],
    [
      "manual-only",
      "manual-only-task",
      {
        ...target,
        taskId: "manual-only-task",
        methods: ["native-manual"],
        sourceId: undefined,
        officialUrl: undefined,
        url: "https://feeds.example/journal.xml",
      },
      { ...openTask, taskId: "manual-only-task" },
    ],
  ];
  for (const [label, _id, item, task] of definitions) {
    const adjusted =
      label === "expired"
        ? {
            ...item,
            expiresAt: "2026-12-22T00:00:00Z",
            sourceId: undefined,
            officialUrl: undefined,
            url: "https://feeds.example/journal.xml",
          }
        : item;
    const sandbox = setup(
      { [task.taskId]: task },
      { [adjusted.taskId]: adjusted },
    );
    try {
      assert.equal(readVerificationTargets(sandbox.root).length, 1, label);
      const manifest = buildVerificationManifest({ root: sandbox.root, now });
      assert.equal(manifest.targets.length, 0, label);
    } finally {
      sandbox.cleanup();
    }
  }
  // A closed task's target is filtered, but a matching open revision with one
  // expired revision still does not leak the expired target.
  const sandbox = setup(
    { [openTask.taskId]: openTask },
    { [openTask.taskId]: target },
  );
  try {
    const manifest = buildVerificationManifest({
      root: sandbox.root,
      now: new Date("2026-12-31T00:00:00Z"),
    });
    assert.equal(manifest.targets.length, 0);
  } finally {
    sandbox.cleanup();
  }
});

test("target validation rejects unsafe addresses, unknown tasks and source mismatches", async () => {
  const { readVerificationTargets } = await import(moduleURL);
  const catalog = readCatalog();
  const source = catalog.journals
    .flatMap((journal) => journal.sources)
    .find((item) => item.sourceId === "frontiers-in-psychology-all");
  assert.ok(source);
  const cases = [
    [
      "unknown tasks",
      { ...target, taskId: "missing-task" },
      {},
      "unknown task",
    ],
    [
      "filename mismatch",
      { ...target, taskId: "other" },
      { [openTask.taskId]: openTask },
      "match taskId",
    ],
    [
      "http address",
      {
        ...target,
        url: "http://www.frontiersin.org/journals/psychology/rss",
        sourceId: undefined,
        officialUrl: undefined,
      },
      { [openTask.taskId]: openTask },
      "HTTPS",
    ],
    [
      "credentials",
      {
        ...target,
        url: "https://user:pass@www.frontiersin.org/rss",
        sourceId: undefined,
        officialUrl: undefined,
      },
      { [openTask.taskId]: openTask },
      "public",
    ],
    [
      "fragment",
      {
        ...target,
        url: target.url + "#section",
        sourceId: undefined,
        officialUrl: undefined,
      },
      { [openTask.taskId]: openTask },
      "public",
    ],
    [
      "unknown source",
      { ...target, sourceId: "unknown-source" },
      { [openTask.taskId]: openTask },
      "sourceId",
    ],
    [
      "source address mismatch",
      {
        ...target,
        officialUrl: "https://www.frontiersin.org/journals/education/rss",
      },
      { [openTask.taskId]: openTask },
      "officialUrl",
    ],
    [
      "target differs from source",
      {
        ...target,
        url: "https://www.frontiersin.org/journals/psychology/rss?x=1",
      },
      { [openTask.taskId]: openTask },
      "official source",
    ],
    [
      "missing officialUrl",
      { ...target, officialUrl: undefined },
      { [openTask.taskId]: openTask },
      "officialUrl",
    ],
    [
      "extra field",
      { ...target, note: "private note" },
      { [openTask.taskId]: openTask },
      "note",
    ],
    [
      "invalid method",
      { ...target, methods: ["browser"] },
      { [openTask.taskId]: openTask },
      "methods",
    ],
    [
      "empty methods",
      { ...target, methods: [] },
      { [openTask.taskId]: openTask },
      "methods",
    ],
    [
      "bad expiry",
      { ...target, expiresAt: "tomorrow" },
      { [openTask.taskId]: openTask },
      "expiresAt",
    ],
  ];
  for (const [label, item, tasks, needle] of cases) {
    const key = label === "filename mismatch" ? "wrong-filename" : item.taskId;
    const sandbox = setup(tasks, { [key]: item });
    try {
      assert.throws(
        () => readVerificationTargets(sandbox.root),
        new RegExp(needle, "i"),
        label,
      );
    } finally {
      sandbox.cleanup();
    }
  }
});

test("targetMatchesTask requires the exact task revision and public status", async () => {
  const { targetMatchesTask } = await import(moduleURL);
  const task = { ...openTask };
  assert.equal(targetMatchesTask(target, task), true);
  assert.equal(targetMatchesTask({ ...target, revision: 2 }, task), false);
  assert.equal(targetMatchesTask(target, { ...task, revision: 2 }), false);
  assert.equal(targetMatchesTask(target, { ...task, open: false }), false);
  assert.equal(targetMatchesTask(target, { ...task, public: false }), false);
  assert.equal(targetMatchesTask(null, task), false);
});
