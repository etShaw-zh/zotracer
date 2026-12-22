const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");

const workflow = (name) =>
  YAML.parse(readFileSync(".github/workflows/" + name + ".yml", "utf8"));

test("PRs compare the real registry against the base before building the plugin", () => {
  const ci = workflow("ci");
  assert(ci.on.pull_request.branches.includes("main"));
  const steps = ci.jobs.build.steps;
  const check = steps.findIndex((step) =>
    step.run?.includes("npm run build:registry"),
  );
  assert(
    check > 0 &&
      check < steps.findIndex((s) => s.run?.includes("npm run build\n")),
  );
  assert.match(steps[check].run, /REGISTRY_BASE/);
  assert.equal(
    steps[check].env.BASE_SHA,
    "${{ github.event.pull_request.base.sha }}",
  );
});

test("registry-only changes trigger Pages, tags build main and old manual refs cannot deploy", () => {
  const pages = workflow("pages");
  for (const glob of [
    "registry/**",
    "scripts/build-registry.mjs",
    "scripts/registry/**",
    "src/modules/feeds/**",
    "services/feeds/fixtures/**",
    "services/feeds/sources.mjs",
  ])
    assert(pages.on.push.paths.includes(glob), glob);
  const { build, deploy } = pages.jobs;
  assert.deepEqual(pages.on.push.branches, ["main"]);
  assert.deepEqual(pages.on.workflow_run, {
    workflows: [workflow("release").name],
    types: ["completed"],
  });
  assert.match(build.if, /github.ref == 'refs\/heads\/main' &&/);
  assert.match(build.if, /github.event.workflow_run.conclusion == 'success'/);
  assert(!pages.on.release);
  assert.equal(deploy.needs, "build");
  const steps = build.steps;
  const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with.ref, "refs/heads/main");
  const download = steps.findIndex((s) =>
    s.uses?.startsWith("actions/download-artifact@"),
  );
  const compile = steps.findIndex((s) => s.run?.includes("npm run build:site"));
  const archive = steps.findIndex((s) =>
    s.uses?.startsWith("actions/upload-artifact@"),
  );
  const upload = steps.findIndex((s) =>
    s.uses?.startsWith("actions/upload-pages-artifact@"),
  );
  assert(
    download > 0 && compile > download && archive > compile && upload > archive,
  );
  assert.equal(
    steps[download].with.name,
    "registry-history-${{ steps.previous.outputs.attempt }}",
  );
  assert.equal(
    steps[archive].with.name,
    "registry-history-${{ github.run_attempt }}",
  );
  assert.equal(
    steps[upload].with.name,
    "github-pages-${{ github.run_attempt }}",
  );
  assert.equal(deploy.steps.at(-1).with.artifact_name, steps[upload].with.name);
  assert.equal(steps[archive].with.path, "dist/registry-history.json");
  assert.equal(steps[archive].with["if-no-files-found"], "error");
  assert.equal(steps[upload].with.path, "dist/site");
  assert(!steps[download]["continue-on-error"]);
  assert.match(steps[compile].env.REGISTRY_PREVIOUS, /registry-history\.json/);
});

test("only successful v1 Pages runs supply history, even when older runs require paging", async () => {
  const { previousRun } = await import("../scripts/registry/pages-history.mjs");
  const title = "Publish Pages and community registry v1";
  assert(workflow("pages")["run-name"].includes(title));
  const run = (id, overrides = {}) => ({
    id,
    display_title: title,
    conclusion: "success",
    event: "push",
    head_branch: "main",
    run_attempt: 1,
    updated_at: new Date(id * 1000).toISOString(),
    ...overrides,
  });
  const pages = [
    [
      run(7, { conclusion: "failure" }),
      run(6, { event: "workflow_dispatch", head_branch: "old" }),
      run(5, { event: "pull_request" }),
    ],
    [run(4, { event: "workflow_run" }), run(3)],
  ];
  assert.deepEqual(
    await previousRun(async (page) => pages[page - 1], { perPage: 3 }),
    { id: 4, attempt: 1 },
  );
  assert.equal(
    await previousRun(async () => [
      run(2, { display_title: "Before the registry" }),
    ]),
    null,
  );
  assert.deepEqual(
    await previousRun(async () => [run(1, { event: "workflow_dispatch" })]),
    { id: 1, attempt: 1 },
  );
  assert.deepEqual(
    await previousRun(async () => [
      run(2, { event: "release", head_branch: "v2.2" }),
      run(1),
    ]),
    { id: 1, attempt: 1 },
  );
  await assert.rejects(
    previousRun(async () => {
      throw Error("unavailable");
    }),
    /unavailable/,
  );
  await assert.rejects(previousRun(async () => null));
});

test("Pages reruns keep the latest successful attempt, even across pages or during another retry", async () => {
  const { previousRun } = await import("../scripts/registry/pages-history.mjs");
  const initial = {
    id: 51,
    event: "push",
    head_branch: "main",
    display_title: "Publish Pages and community registry v1",
    conclusion: "success",
    run_attempt: 1,
    updated_at: "2026-12-21T01:00:00Z",
  };
  const retry = {
    ...initial,
    id: 50,
    run_attempt: 2,
    updated_at: "2026-12-22T01:00:00Z",
  };
  const pages = [[initial], [retry], []];
  const list = async (page) => pages[page - 1];
  assert.deepEqual(await previousRun(list, { perPage: 1 }), {
    id: 50,
    attempt: 2,
  });
  pages[1] = [{ ...retry, conclusion: null, run_attempt: 3 }];
  const getAttempt = async (id, attempt) => {
    assert.equal(id, 50);
    assert.equal(attempt, 2);
    return retry;
  };
  assert.deepEqual(await previousRun(list, { perPage: 1, getAttempt }), {
    id: 50,
    attempt: 2,
  });
  await assert.rejects(
    previousRun(list, { perPage: 1, getAttempt: async () => null }),
  );
});
