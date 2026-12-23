const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const YAML = require("yaml");

async function fixture() {
  const work = mkdtempSync(join(tmpdir(), "zotracer-ui-"));
  const root = join(work, "registry");
  cpSync("registry", root, { recursive: true });
  mkdirSync(join(root, "community", "tasks"), { recursive: true });
  mkdirSync(join(root, "community", "verification"), { recursive: true });
  const task = YAML.parse(
    readFileSync("registry/fixtures/community/task-open.yaml", "utf8"),
  );
  writeFileSync(
    join(root, "community", "tasks", task.taskId + ".yaml"),
    new YAML.Document(task).toString(),
  );
  writeFileSync(
    join(root, "community", "verification", task.taskId + ".yaml"),
    new YAML.Document({
      taskId: task.taskId,
      revision: task.revision,
      url: "https://feeds.example/journal.xml",
      scope: "all",
      methods: ["anonymous-check", "native-manual"],
      expiresAt: "2099-12-31T00:00:00Z",
    }).toString(),
  );
  const { createCandidateStore } = await import(
    "../scripts/registry/candidate-store.mjs"
  );
  const store = createCandidateStore({ root: work });
  const candidate = store.addLead({ title: "Example UI Journal" });
  return {
    work,
    root: work,
    registry: root,
    candidate,
    store,
    cleanup: () => rmSync(work, { recursive: true, force: true }),
  };
}
const parsed = () =>
  JSON.parse(
    readFileSync(
      "registry/fixtures/verification/report-anonymous-parsed.json",
      "utf8",
    ),
  );
const failed = () =>
  JSON.parse(
    readFileSync(
      "registry/fixtures/verification/report-anonymous-failed.json",
      "utf8",
    ),
  );
const native = () =>
  JSON.parse(
    readFileSync(
      "registry/fixtures/verification/report-native-manual.json",
      "utf8",
    ),
  );

test("project root and registry path both use CLI logs beside the catalog, and fail visibly on invalid data", async (t) => {
  const { maintenanceState } = await import(
    "../scripts/registry/maintenance-ui.mjs"
  );
  const { readCatalog } = await import("../scripts/registry/catalog.mjs");
  const sandbox = await fixture();
  t.after(sandbox.cleanup);
  const expected = readCatalog(sandbox.registry).journals.flatMap((j) =>
    j.sources.filter((s) => ["active", "degraded"].includes(s.status)),
  );
  for (const root of [sandbox.root, sandbox.registry]) {
    const state = maintenanceState(root);
    assert.equal(state.counts.listed, expected.length);
    assert.equal(
      state.candidates[0].candidateId,
      sandbox.candidate.candidateId,
    );
    assert.equal(state.targets.length, 1);
    assert.ok(state.tasks.some((task) => task.public));
    assert.ok(state.adapters.publishedBindings.length > 0);
    assert.equal(existsSync(join(sandbox.registry, "logs")), false);
  }
  writeFileSync(join(sandbox.registry, "taxonomy", "disciplines.yaml"), "{}");
  assert.throws(() => maintenanceState(sandbox.root), /disciplines.yaml/);
  assert.throws(
    () => maintenanceState(join(sandbox.root, "missing")),
    /registry/,
  );
});

test("local maintenance UI serves five views from loopback and reuses CLI data", async () => {
  const { startMaintenanceServer, maintenanceState } = await import(
    "../scripts/registry/maintenance-ui.mjs"
  );
  const sandbox = await fixture();
  let server;
  try {
    await assert.rejects(
      startMaintenanceServer({ root: sandbox.root, host: "0.0.0.0" }),
      /loopback/,
    );
    server = await startMaintenanceServer({ root: sandbox.root });
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const page = await fetch(server.url);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.match(
      page.headers.get("content-security-policy"),
      /default-src 'self'/,
    );
    const html = await page.text();
    for (const label of [
      "候选期刊",
      "待核验",
      "已收录",
      "适配管理",
      "异常来源",
      "导出所选任务",
      "导入验证报告",
      "生成审核摘要",
    ])
      assert.ok(html.includes(label), label);
    assert.equal(/https?:\/\//.test(html), false);
    assert.match(html, /fetch\(path/);
    const moduleSource = readFileSync(
      "scripts/registry/maintenance-ui.mjs",
      "utf8",
    );
    assert.equal(
      /\bfetch\(|https?:\/\/(?!127\.0\.0\.1)|createConnection|http\.request/.test(
        moduleSource,
      ),
      false,
    );
    const state = await (await fetch(server.url + "api/state")).json();
    const direct = maintenanceState(sandbox.root, {
      now: new Date(state.generatedAt),
    });
    assert.equal(state.candidates.length, 1);
    assert.equal(state.candidates[0].title, "Example UI Journal");
    assert.ok(state.candidates[0].missing.includes("homepage"));
    assert.ok(state.counts.listed > 0);
    assert.ok(state.counts.adapters > 0);
    assert.equal(
      state.tasks.some(
        (task) => task.taskId === "example-journal-needs-source" && task.public,
      ),
      true,
    );
    assert.equal(state.targets.length, 1);
    assert.deepEqual(
      direct.candidates.map((c) => c.candidateId),
      state.candidates.map((c) => c.candidateId),
    );
    assert.deepEqual(
      direct.verificationQueue.map((i) => i.kind),
      state.verificationQueue.map((i) => i.kind),
    );
    const detail = await (
      await fetch(
        server.url + "api/candidates/" + sandbox.candidate.candidateId,
      )
    ).json();
    assert.equal(detail.title, "Example UI Journal");
    assert.ok(Array.isArray(detail.contributions));
    assert.ok(Array.isArray(detail.submissions));
  } finally {
    if (server) await server.close();
    sandbox.cleanup();
  }
});

test("candidate review, task drafts and report imports use local stores and drafts", async () => {
  const { startMaintenanceServer } = await import(
    "../scripts/registry/maintenance-ui.mjs"
  );
  const sandbox = await fixture();
  let server;
  try {
    server = await startMaintenanceServer({ root: sandbox.root });
    const id = sandbox.candidate.candidateId;
    const formalBefore = [
      readFileSync(join(sandbox.registry, "rss-release.json"), "utf8"),
      readFileSync(
        join(
          sandbox.registry,
          "journals/frontiers/frontiers-in-psychology.yaml",
        ),
        "utf8",
      ),
    ];
    let response = await fetch(
      server.url + "api/candidates/" + id + "/review",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: "accepted", note: "核验依据齐全" }),
      },
    );
    assert.equal(response.status, 200);
    const reviewed = await response.json();
    assert.equal(reviewed.review.decision, "accepted");
    assert.equal(sandbox.store.get(id).review.note, "核验依据齐全");
    for (const bad of [{ decision: "adopted" }, "broken"]) {
      response = await fetch(server.url + "api/candidates/" + id + "/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof bad === "string" ? bad : JSON.stringify(bad),
      });
      assert.equal(response.status, 400);
    }
    await fetch(server.url + "api/candidates/" + id + "/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "needs-info" }),
    });
    assert.equal(sandbox.store.get(id).review.decision, "needs-info");

    const draft = await (
      await fetch(server.url + "api/candidates/" + id + "/task-draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      })
    ).json();
    const yaml = YAML.parse(draft.yaml);
    assert.equal(yaml.taskId, draft.taskId);
    assert.equal(yaml.open, false);
    assert.equal(yaml.public, false);
    assert.equal(yaml.issueNumber, undefined);
    assert.equal(yaml.journal, "Example UI Journal");
    assert.ok(draft.replyDraft.includes(draft.taskId));
    assert.equal(draft.missing.includes("homepage"), true);
    const { validator } = await import("../scripts/registry/schema.mjs");
    assert.equal(
      validator("community-task")(yaml),
      true,
      JSON.stringify(validator("community-task").errors),
    );

    const entries = JSON.parse(
      readFileSync("registry/fixtures/verification/entries.json", "utf8"),
    );
    response = await fetch(server.url + "api/reports/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(entries),
    });
    const imported = await response.json();
    assert.equal(imported.summary.accepted, 2);
    assert.equal(imported.summary.rejected, 0);
    const reports = await (await fetch(server.url + "api/reports")).json();
    assert.equal(reports.reports.length, 1);
    assert.equal(reports.reports[0].result.summary.accepted, 2);
    response = await fetch(server.url + "api/reports/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entries: "bad" }),
    });
    assert.equal(response.status, 400);

    const { planReviewBatch } = await import(
      "../scripts/registry/review-batch.mjs"
    );
    const plan = planReviewBatch({
      input: {
        journals: [
          {
            platform: "frontiers",
            journal: {
              journalId: "example-education",
              title: "Example Education Journal",
              publisher: "example-press",
              homepage: "https://publisher.example/education",
              languages: ["en"],
              classification: { primary: "education" },
              classificationBasis: "Example basis.",
            },
            sources: [
              {
                sourceId: "frontiers-good-all",
                feedUrl: "https://www.frontiersin.org/rss/good",
                scope: "all",
                status: "pending",
              },
            ],
          },
        ],
      },
      status: "pending",
    });
    const observation = {
      refreshes: [
        { succeeded: true, itemCount: 20 },
        { succeeded: true, itemCount: 20 },
      ],
      stableIds: true,
      deduplicated: true,
      titleValid: true,
      urlValid: true,
      sample: { articleVerified: true, changed: false },
      fields: {
        title: "native",
        url: "native",
        authors: "native",
        date: "native",
        abstract: "native",
        doi: "native",
        journal: "native",
        volume: "native",
        issue: "native",
        pages: "native",
      },
      preview: {
        outcome: "parsed",
        sampleSize: 5,
        truncated: true,
        fields: { title: { valid: 5, denominator: 5 } },
      },
      radar: { read: true, matches: true },
      checkedAt: "2026-12-23T00:00:00Z",
      system: "macOS 26.6.2",
      zoteroVersion: "10.0.11",
      dateMeaning: "issue",
    };
    const summary = await (
      await fetch(server.url + "api/review-batch/summarize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          plan,
          state: {
            schemaVersion: 1,
            planDigest: plan.digest,
            items: { "frontiers-good-all": { status: "done", observation } },
          },
        }),
      })
    ).json();
    assert.equal(summary.summary.qualified, 1);
    assert.equal(summary.drafts[0].sourceId, "frontiers-good-all");
    assert.deepEqual(
      [
        readFileSync(join(sandbox.registry, "rss-release.json"), "utf8"),
        readFileSync(
          join(
            sandbox.registry,
            "journals/frontiers/frontiers-in-psychology.yaml",
          ),
          "utf8",
        ),
      ],
      formalBefore,
    );
    assert.equal((await fetch(server.url + "missing")).status, 404);
    assert.equal(
      (await fetch(server.url + "api/state", { method: "POST" })).status,
      404,
    );
    assert.equal(
      (await fetch(server.url + "api/candidates/unknown-id")).status,
      400,
    );
    assert.equal(
      (
        await fetch(server.url + "api/candidates/lead", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: " " }),
        })
      ).status,
      400,
    );
  } finally {
    if (server) await server.close();
    sandbox.cleanup();
  }
});

test("a pasted plugin report needs the original reply and cannot be counted twice after restart", async (t) => {
  const { startMaintenanceServer } = await import(
    "../scripts/registry/maintenance-ui.mjs"
  );
  const sandbox = await fixture();
  t.after(sandbox.cleanup);
  const replyRef =
    "https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-255";
  const report = parsed();
  const send = async (root, body) => {
    const server = await startMaintenanceServer({ root });
    try {
      const res = await fetch(server.url + "api/reports/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    } finally {
      await server.close();
    }
  };
  assert.equal((await send(sandbox.root, { report })).status, 400);
  const first = await send(sandbox.root, { replyRef, report });
  assert.equal(first.status, 200);
  assert.equal(first.data.summary.accepted, 1);
  const repeated = await send(sandbox.registry, [{ replyRef, report }]);
  assert.equal(repeated.data.summary.duplicates, 1);
  assert.equal(repeated.data.summary.accepted, 0);
  assert.ok(existsSync(join(sandbox.root, "logs/maintenance-ui/reports.json")));
  assert.equal(existsSync(join(sandbox.registry, "logs")), false);
});

test("conflicts, mixed imports and server restarts keep local progress and make no remote calls", async () => {
  const { startMaintenanceServer } = await import(
    "../scripts/registry/maintenance-ui.mjs"
  );
  const sandbox = await fixture();
  let server;
  try {
    server = await startMaintenanceServer({ root: sandbox.root });
    const id = sandbox.candidate.candidateId;
    await fetch(server.url + "api/candidates/" + id + "/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        decision: "conflict",
        note: "两份分类依据不一致",
      }),
    });
    let state = await (await fetch(server.url + "api/state")).json();
    assert.equal(
      state.anomalies.some(
        (item) => item.kind === "candidate" && item.status === "conflict",
      ),
      true,
    );
    await fetch(server.url + "api/candidates/" + id + "/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "accepted", note: "已核对并采纳" }),
    });
    const imported = await (
      await fetch(server.url + "api/reports/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entries: [
            {
              replyRef:
                "https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-5001",
              report: failed(),
            },
            {
              replyRef:
                "https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-5002",
              report: native(),
            },
            {
              replyRef:
                "https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-5003",
              taskId: "example-journal-needs-source",
              taskRevision: 2,
              excerpt: "手测记录：两次刷新均成功，无重复。",
            },
            { replyRef: "https://example.org/issue/1", report: parsed() },
          ],
        }),
      })
    ).json();
    assert.equal(imported.summary.accepted, 2);
    assert.equal(imported.summary.clues, 1);
    assert.equal(imported.summary.rejected, 1);
    assert.equal(imported.rejected[0].code, "invalid-reply-ref");
    assert.equal(imported.conflicts.length, 0);
    const releaseBefore = readFileSync(
      join(sandbox.registry, "rss-release.json"),
      "utf8",
    );
    await server.close();
    server = await startMaintenanceServer({ root: sandbox.root });
    state = await (await fetch(server.url + "api/state")).json();
    assert.equal(
      state.candidates.find((candidate) => candidate.candidateId === id).review
        .decision,
      "accepted",
    );
    assert.equal(state.reports.length, 1);
    assert.equal(state.reports[0].result.summary.accepted, 2);
    assert.equal(
      readFileSync(join(sandbox.registry, "rss-release.json"), "utf8"),
      releaseBefore,
    );
    await server.close();
    server = null;
    assert.equal(sandbox.store.get(id).review.note, "已核对并采纳");
  } finally {
    if (server) await server.close();
    sandbox.cleanup();
  }
});
