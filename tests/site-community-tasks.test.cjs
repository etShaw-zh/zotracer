const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

const resourcesURL = "../site/scripts/resources.mjs";

const baseTask = {
  taskId: "ajet-needs-source",
  revision: 1,
  issueNumber: 42,
  journal: "Australasian Journal of Educational Technology",
  discipline: "education",
  platform: "ojs",
  status: "needs-source",
  participation: ["help-wanted", "no-code"],
  summary: {
    en: "Find an official feed and describe its scope.",
    zh: "查找官方订阅源并说明范围。",
  },
  instructions: {
    en: "Open the official site and reply.",
    zh: "打开官网并回复。",
  },
  completion: {
    en: "A public feed address with scope is posted.",
    zh: "给出带范围的公开订阅地址。",
  },
  updatedAt: "2026-12-22T08:00:00Z",
};
const unknownTask = {
  ...baseTask,
  taskId: "unknown-category-task",
  issueNumber: 43,
  journal: "Examples / <script>alert(1)</script>",
  discipline: undefined,
  platform: undefined,
  status: "needs-fix",
  participation: ["help-wanted"],
  updatedAt: "2026-12-21T08:00:00Z",
};
const doc = {
  schemaVersion: 1,
  generatedAt: "2026-12-23T00:00:00Z",
  tasks: [
    baseTask,
    unknownTask,
    {
      ...baseTask,
      taskId: "frontiers-needs-verification",
      issueNumber: 44,
      journal: "Frontiers in Education",
      platform: "frontiers",
      status: "needs-verification",
      participation: ["help-wanted"],
      updatedAt: "2026-12-20T08:00:00Z",
    },
  ],
};
const taxonomy = {
  disciplines: {
    entries: [
      { id: "education", name: { "en-US": "Education", "zh-CN": "教育学" } },
      {
        id: "computer-science",
        name: { "en-US": "Computing", "zh-CN": "计算机与信息科学" },
      },
    ],
  },
};

test("task view filters by type, discipline, platform, coding need and search", async () => {
  const { createTaskView } = await import(resourcesURL);
  const view = createTaskView(doc, {
    lang: "zh",
    taxonomy,
    platforms: { ojs: "Open Journal Systems", frontiers: "Frontiers" },
    now: Date.parse("2026-12-23T01:00:00Z"),
  });
  assert.equal(view.stale, false);
  assert.equal(view.filter({}).count, 3);
  assert.equal(view.filter({ status: "needs-source" }).count, 1);
  assert.equal(view.filter({ status: "needs-fix" }).count, 1);
  assert.equal(view.filter({ discipline: "education" }).count, 2);
  assert.equal(view.filter({ discipline: "unknown" }).count, 1);
  assert.equal(view.filter({ platform: "frontiers" }).count, 1);
  assert.equal(view.filter({ platform: "unknown" }).count, 1);
  assert.equal(view.filter({ noCode: true }).count, 1);
  assert.equal(
    view.filter({ discipline: "education", platform: "ojs", search: "范围" })
      .count,
    1,
  );
  assert.equal(
    view.filter({ discipline: "education", status: "needs-fix" }).count,
    0,
  );
  assert.equal(view.filter({ search: "ajet-needs-source" }).count, 1);
  assert.equal(view.filter({ search: "Frontiers in Education" }).count, 1);
  // Unknown categories remain reachable under all tasks and are labelled.
  assert.ok(view.options.hasUnknownDiscipline);
  assert.ok(view.options.hasUnknownPlatform);
  assert.deepEqual(
    view.options.disciplines.map((item) => item.label),
    ["教育学"],
  );
  assert.deepEqual(
    view.options.platforms.map((item) => item.label),
    ["Open Journal Systems", "Frontiers"],
  );
  const unknownRow = view.filter({ discipline: "unknown" }).rows[0];
  assert.equal(unknownRow.disciplineLabel, null);
  assert.equal(unknownRow.platformLabel, null);
  // Texts are carried as plain strings for textContent rendering.
  assert.match(unknownRow.task.journal, /<script>/);
});

test("task cards and filters have localized labels before any catalog request resolves", async () => {
  const { buildSiteResources } = await import(
    "../scripts/registry/site-resources.mjs"
  );
  const { createTaskView } = await import(resourcesURL);
  const { taskTaxonomy, platforms } = buildSiteResources();
  for (const [lang, label] of [
    ["zh", "教育学"],
    ["en", "Education"],
  ]) {
    const view = createTaskView(doc, {
      lang,
      taxonomy: taskTaxonomy,
      platforms,
    });
    assert.deepEqual(view.options.disciplines, [{ value: "education", label }]);
    const result = view.filter({ discipline: "education", platform: "ojs" });
    assert.equal(result.count, 1);
    assert.equal(result.rows[0].disciplineLabel, label);
  }
});

test("language switch keeps the linked and subsequently selected resource tab", async (t) => {
  const language = new URL("https://example.org/resources.html");
  const tabs = ["journals", "contribute"].map((tab) => ({
    dataset: { tab },
    setAttribute() {},
    addEventListener(type, callback) {
      this[type] = callback;
    },
  }));
  const elements = {
    "resources-payload": { textContent: "{}" },
    "resources-language": language,
  };
  const document = {
    getElementById: (id) => elements[id],
    querySelectorAll: () => tabs,
  };
  for (const [key, value] of Object.entries({
    document,
    location: { hash: "#contribute" },
    // Exercise navigation before either request completes, without real timers.
    AbortController: undefined,
    fetch: () => new Promise(() => {}),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
    globalThis[key] = value;
  }
  await import(resourcesURL + "?test-language-switch");
  assert.equal(language.hash, "#contribute");
  tabs[0].click();
  assert.equal(language.hash, "#journals");
});

test("stale snapshots are flagged and empty task lists stay usable", async () => {
  const { createTaskView, SNAPSHOT_MAX_AGE_MS } = await import(resourcesURL);
  const fresh = createTaskView(doc, {
    lang: "en",
    taxonomy,
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  assert.equal(fresh.stale, false);
  const stale = createTaskView(doc, {
    lang: "en",
    taxonomy,
    now: Date.parse("2026-12-23T00:00:00Z") + SNAPSHOT_MAX_AGE_MS + 1000,
  });
  assert.equal(stale.stale, true);
  const future = createTaskView(doc, {
    lang: "en",
    taxonomy,
    now: Date.parse("2026-12-22T00:00:00Z"),
  });
  assert.equal(future.stale, true);
  const empty = createTaskView(
    { schemaVersion: 1, generatedAt: "2026-12-23T00:00:00Z", tasks: [] },
    { lang: "en", taxonomy, now: Date.parse("2026-12-23T00:00:00Z") },
  );
  assert.equal(empty.filter({}).total, 0);
  assert.equal(empty.filter({}).count, 0);
  assert.deepEqual(empty.options.disciplines, []);
  assert.equal(empty.stale, false);
});

test("invalid task snapshots are rejected before rendering", async () => {
  const { validateTasksSnapshot, createTaskView } = await import(resourcesURL);
  assert.throws(() => validateTasksSnapshot(null), /snapshot/);
  assert.throws(
    () =>
      validateTasksSnapshot({
        schemaVersion: 2,
        generatedAt: "2026-12-23T00:00:00Z",
        tasks: [],
      }),
    /snapshot/,
  );
  assert.throws(
    () =>
      validateTasksSnapshot({
        schemaVersion: 1,
        generatedAt: "bad",
        tasks: [],
      }),
    /time/,
  );
  assert.throws(
    () =>
      validateTasksSnapshot({
        schemaVersion: 1,
        generatedAt: "2026-12-23T00:00:00Z",
        tasks: "nope",
      }),
    /task list/,
  );
  const badTasks = [
    { ...baseTask, taskId: "Bad ID" },
    { ...baseTask, issueNumber: 0 },
    { ...baseTask, issueNumber: "42" },
    { ...baseTask, status: "done" },
    { ...baseTask, participation: ["unknown"] },
    { ...baseTask, summary: { en: "Only English" } },
    { ...baseTask, summary: { en: "", zh: "空" } },
    { ...baseTask, updatedAt: "soon" },
    { ...baseTask, discipline: "Bad ID" },
    { ...baseTask, platform: "bad platform" },
  ];
  for (const task of badTasks)
    assert.throws(
      () =>
        validateTasksSnapshot({
          schemaVersion: 1,
          generatedAt: "2026-12-23T00:00:00Z",
          tasks: [task],
        }),
      /task summary/,
    );
  assert.throws(
    () =>
      createTaskView(
        {
          schemaVersion: 1,
          generatedAt: "2026-12-23T00:00:00Z",
          tasks: badTasks,
        },
        {},
      ),
    /task summary/,
  );
});

test("task entry points use fixed repository Issue links and accessible controls", async () => {
  const { issueUrl } = await import(resourcesURL);
  assert.equal(issueUrl(42), "https://github.com/etShaw-zh/zotracer/issues/42");
  const template = readFileSync("site/resources.html", "utf8");
  const script = readFileSync("site/scripts/resources.mjs", "utf8");
  for (const id of [
    "task-search",
    "task-status",
    "task-discipline",
    "task-platform",
    "task-nocode",
    "task-reset",
    "tasks-snapshot",
    "tasks-status",
    "tasks-list",
  ])
    assert.ok(template.includes('id="' + id + '"'), id);
  assert.match(template, /id="task-nocode" type="checkbox"/);
  assert.match(template, /role="status"/);
  assert.match(template, /aria-live="polite"/);
  assert.match(script, /resTaskOpenIssue/);
  assert.match(script, /resTaskCopyId/);
  assert.match(script, /resTasksStale/);
  // No automatic outbound requests from task content: the only link builder
  // is the fixed issue URL, and descriptions render through textContent.
  assert.match(script, /export function issueUrl/);
  assert.doesNotMatch(script, /fetch\([^)]*task\.|fetch\([^)]*issueNumber/);
  assert.doesNotMatch(script, /innerHTML|outerHTML|insertAdjacentHTML/);
});
