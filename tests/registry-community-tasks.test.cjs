const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const YAML = require("yaml");

const modulePath = "../scripts/registry/community-tasks.mjs";
const openFixture = YAML.parse(
  readFileSync("registry/fixtures/community/task-open.yaml", "utf8"),
);
const draftFixture = YAML.parse(
  readFileSync("registry/fixtures/community/task-draft.yaml", "utf8"),
);

function taskRoot(tasks = {}) {
  const root = mkdtempSync(join(tmpdir(), "zotracer-tasks-"));
  mkdirSync(join(root, "community", "tasks"), { recursive: true });
  for (const [name, task] of Object.entries(tasks)) {
    const doc = new YAML.Document(task);
    writeFileSync(
      join(root, "community", "tasks", name + ".yaml"),
      doc.toString(),
    );
  }
  return root;
}

test("community task snapshots include only reviewed open and public summaries", async () => {
  const { buildCommunityTasks, readCommunityTasks } = await import(modulePath);
  const root = taskRoot({
    [openFixture.taskId]: openFixture,
    [draftFixture.taskId]: draftFixture,
  });
  try {
    assert.equal(readCommunityTasks(root).length, 2);
    const now = new Date("2026-12-23T00:00:00Z");
    const snapshot = buildCommunityTasks({ root, now });
    assert.equal(snapshot.schemaVersion, 1);
    assert.equal(snapshot.generatedAt, now.toISOString());
    assert.equal(snapshot.tasks.length, 1);
    const [task] = snapshot.tasks;
    assert.equal(task.taskId, openFixture.taskId);
    assert.equal(task.issueNumber, 42);
    assert.equal(task.revision, 2);
    assert.deepEqual(Object.keys(task).sort(), [
      "completion",
      "discipline",
      "instructions",
      "issueNumber",
      "journal",
      "open",
      "participation",
      "platform",
      "public",
      "revision",
      "status",
      "summary",
      "taskId",
      "updatedAt",
    ]);
    // Drafts are validated but never published with missing issue numbers.
    assert.equal(
      snapshot.tasks.some((item) => item.taskId === draftFixture.taskId),
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("community task revisions, closures and reopenings update the snapshot deterministically", async () => {
  const { buildCommunityTasks } = await import(modulePath);
  const root = taskRoot({ [openFixture.taskId]: openFixture });
  try {
    const first = buildCommunityTasks({
      root,
      now: new Date("2026-12-23T00:00:00Z"),
    });
    writeFileSync(
      join(root, "community", "tasks", openFixture.taskId + ".yaml"),
      new YAML.Document({
        ...openFixture,
        revision: 3,
        updatedAt: "2026-12-22T12:00:00Z",
        summary: { ...openFixture.summary, zh: "补充问题摘要。" },
      }).toString(),
    );
    const second = buildCommunityTasks({
      root,
      now: new Date("2026-12-24T00:00:00Z"),
    });
    assert.equal(second.tasks[0].revision, 3);
    assert.match(second.tasks[0].summary.zh, /补充问题摘要/);
    assert.equal(second.tasks[0].updatedAt, "2026-12-22T12:00:00Z");

    writeFileSync(
      join(root, "community", "tasks", openFixture.taskId + ".yaml"),
      new YAML.Document({
        ...openFixture,
        revision: 4,
        open: false,
      }).toString(),
    );
    assert.deepEqual(buildCommunityTasks({ root }).tasks, []);

    writeFileSync(
      join(root, "community", "tasks", openFixture.taskId + ".yaml"),
      new YAML.Document({ ...openFixture, revision: 5, open: true }).toString(),
    );
    assert.equal(buildCommunityTasks({ root }).tasks[0].revision, 5);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("community task validation rejects invalid, private and unsupported content", async () => {
  const { buildCommunityTasks, writeCommunityTasks } = await import(modulePath);
  const root = taskRoot({});
  try {
    const path = join(root, "community", "tasks", openFixture.taskId + ".yaml");
    const bad = [
      { extra: true },
      { status: "ready-for-review" },
      { status: "done" },
      { participation: ["unknown-hint"] },
      { summary: { en: "Only English", zh: "只有中文" } },
      { summary: { en: "   ", zh: "空白" } },
      { journal: "See https://publisher.example/rss" },
      {
        instructions: {
          en: "Email helper@example.org",
          zh: "联系 helper@example.org",
        },
      },
      { issueNumber: 0 },
      { issueNumber: 1.5 },
      { revised: 1 },
      { updatedAt: "not-a-date" },
      { open: true, issueNumber: undefined },
      { public: true, issueNumber: undefined },
      { discipline: "Bad ID" },
    ];
    for (const change of bad) {
      const task = { ...openFixture, ...change };
      if (change.issueNumber === undefined) delete task.issueNumber;
      writeFileSync(path, new YAML.Document(task).toString());
      assert.throws(
        () => buildCommunityTasks({ root }),
        /community task/,
        JSON.stringify(change),
      );
    }
    writeFileSync(
      path,
      new YAML.Document({ ...openFixture, taskId: "other-id" }).toString(),
    );
    assert.throws(
      () => buildCommunityTasks({ root }),
      /filename must match taskId/,
    );
    writeFileSync(path, new YAML.Document(openFixture).toString());

    writeFileSync(
      join(root, "community", "tasks", "unexpected.txt"),
      "not a task",
    );
    assert.throws(() => buildCommunityTasks({ root }), /bounded YAML/);
    rmSync(join(root, "community", "tasks", "unexpected.txt"));
    writeFileSync(
      path,
      new YAML.Document({ ...openFixture, issueNumber: undefined }).toString(),
    );

    const out = join(root, "out", "tasks.json");
    assert.throws(() => writeCommunityTasks(out, { root }), /community task/);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("changing only community tasks leaves registry shards, bindings and bundled data unchanged", async () => {
  const { buildCommunityTasks } = await import(modulePath);
  const { buildRegistry, bundledRegistry } = await import(
    "../scripts/build-registry.mjs"
  );
  const work = mkdtempSync(join(tmpdir(), "zotracer-task-registry-"));
  try {
    const root = join(work, "registry");
    cpSync("registry", root, { recursive: true });
    mkdirSync(join(root, "community", "tasks"), { recursive: true });
    const now = new Date("2026-12-23T00:00:00Z");

    const outA = join(work, "site-a");
    const outB = join(work, "site-b");
    const manifestA = buildRegistry({
      root,
      outDir: outA,
      history: join(work, "h-a.json"),
      now,
    });
    const bundledA = JSON.stringify(bundledRegistry(root, now));

    writeFileSync(
      join(root, "community", "tasks", openFixture.taskId + ".yaml"),
      new YAML.Document(openFixture).toString(),
    );
    const snapshot = buildCommunityTasks({ root, now });
    assert.equal(snapshot.tasks.length, 1);

    const manifestB = buildRegistry({
      root,
      outDir: outB,
      history: join(work, "h-b.json"),
      now,
    });
    const bundledB = JSON.stringify(bundledRegistry(root, now));
    assert.deepEqual(manifestA, manifestB);
    assert.equal(bundledA, bundledB);
    const files = (dir) => {
      const found = [];
      const walk = (current, prefix = "") => {
        for (const name of readdirSync(current).sort()) {
          const full = join(current, name);
          const rel = prefix + name;
          if (statSync(full).isDirectory()) walk(full, rel + "/");
          else found.push([rel, readFileSync(full, "utf8")]);
        }
      };
      walk(dir);
      return found;
    };
    assert.deepEqual(files(outA), files(outB));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("the public site build writes task snapshots independently from registry indexes", () => {
  const source = readFileSync("scripts/build-site.mjs", "utf8");
  assert.match(
    source,
    /buildCommunityTasks\(\{ root: join\(rootDir, "registry"\), now: buildNow \}\)/,
  );
  assert.match(source, /join\(outDir, "community", "tasks\.json"\)/);
  const siteScript = readFileSync("site/scripts/resources.mjs", "utf8");
  assert.match(siteScript, /document\.getElementById\("resources-payload"\)/);
  assert.match(siteScript, /community\/tasks\.json/);
  const registrySource = readFileSync("scripts/build-registry.mjs", "utf8");
  assert.doesNotMatch(
    registrySource,
    /community-tasks|tasks\.json|resources\.html/,
  );
});
