const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");

const parsed = JSON.parse(
  readFileSync(
    "registry/fixtures/verification/report-anonymous-parsed.json",
    "utf8",
  ),
);
const failed = JSON.parse(
  readFileSync(
    "registry/fixtures/verification/report-anonymous-failed.json",
    "utf8",
  ),
);
const native = JSON.parse(
  readFileSync(
    "registry/fixtures/verification/report-native-manual.json",
    "utf8",
  ),
);
const task = YAML.parse(
  readFileSync("registry/fixtures/community/task-open.yaml", "utf8"),
);
const reply = (id) =>
  "https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-" + id;
const target = {
  taskId: task.taskId,
  revision: task.revision,
  url: "https://feeds.example/journal.xml",
  scope: "all",
  methods: ["anonymous-check", "native-manual", "radar-read"],
  expiresAt: "2026-12-31T00:00:00Z",
};
const now = new Date("2026-12-23T00:00:00Z");
const load = async () => import("../scripts/registry/verification-reports.mjs");

test("clean report imports preserve field counts, native retests and opposing evidence", async () => {
  const { importVerificationReports } = await load();
  const clean = importVerificationReports({
    entries: [
      { replyRef: reply(1001), report: parsed },
      { replyRef: reply(1002), report: native },
    ],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(clean.summary.imported, 2);
  assert.equal(clean.summary.accepted, 2);
  assert.equal(clean.summary.conflict, undefined);
  assert.equal(clean.conflicts.length, 0);
  const parsedRecord = clean.reports.find(
    (item) => item.method === "anonymous-check",
  );
  assert.equal(parsedRecord.outcome, "parsed");
  assert.equal(parsedRecord.result.sampleSize, 5);
  assert.equal(parsedRecord.result.truncated, true);
  assert.deepEqual(parsedRecord.result.fields.authors, {
    valid: 4,
    denominator: 5,
  });
  assert.equal(parsedRecord.pluginVersion, "2.4.0");
  assert.equal(parsedRecord.target.scope, "all");
  const nativeRecord = clean.reports.find(
    (item) => item.method === "native-manual",
  );
  assert.equal(nativeRecord.result.refreshes.length, 2);
  assert.equal(nativeRecord.result.duplicates, "none");
  assert.deepEqual(nativeRecord.result.untested, [
    "other-platforms",
    "article-links",
  ]);
  assert.equal(clean.conclusions.length, 1);
  assert.equal(clean.conclusions[0].reports.length, 2);
  assert.equal(clean.conclusions[0].conflict, false);

  const conflicting = importVerificationReports({
    entries: [
      { replyRef: reply(1001), report: parsed },
      { replyRef: reply(1002), report: native },
      { replyRef: reply(1003), report: failed },
    ],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(conflicting.summary.accepted, 3);
  assert.equal(conflicting.summary.conflicts, 1);
  assert.equal(conflicting.conflicts[0].taskId, task.taskId);
  const difference = conflicting.conflicts[0].differences[0];
  assert.equal(difference.method, "anonymous-check");
  assert.deepEqual(difference.outcomes, ["failed", "parsed"]);
  assert.equal(difference.opposite, true);
  assert.equal(difference.reportKeys.length, 2);
  // Both independent observations remain individually available.
  assert.equal(conflicting.conclusions[0].reports.length, 3);
});

test("duplicate reply references and duplicate content do not add reports", async () => {
  const { importVerificationReports } = await load();
  const first = importVerificationReports({
    entries: [{ replyRef: reply(1001), report: parsed }],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(first.summary.accepted, 1);
  const again = importVerificationReports({
    entries: [
      { replyRef: reply(1001), report: parsed },
      { replyRef: reply(2001), report: parsed },
    ],
    tasks: [task],
    targets: [target],
    now,
    previous: first,
  });
  assert.equal(again.summary.accepted, 0);
  assert.equal(again.summary.duplicates, 2);
  assert.equal(again.duplicates[0].code, "duplicate-reply-ref");
  assert.equal(again.duplicates[1].code, "duplicate-content");
  const sameBatch = importVerificationReports({
    entries: [
      { replyRef: reply(3001), report: parsed },
      { replyRef: reply(3001), report: native },
    ],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(sameBatch.summary.accepted, 1);
  assert.equal(sameBatch.duplicates[0].code, "duplicate-reply-ref");
});

test("invalid versions, unknown tasks and malformed counts are rejected with a reason", async () => {
  const { importVerificationReports } = await load();
  const cases = [
    [{ ...parsed, formatVersion: 2 }, "invalid-report"],
    [{ ...parsed, taskId: "unknown-task" }, "unknown-task"],
    [{ ...parsed, taskRevision: 0 }, "invalid-report"],
    [{ ...parsed, zoteroVersion: "11.0" }, null],
    [{ ...parsed, pluginVersion: "2.4" }, "invalid-report"],
    [{ ...parsed, zoteroVersion: "10" }, "invalid-report"],
    [{ ...parsed, zoteroVersion: "10.0.11.1" }, "invalid-report"],
    [{ ...parsed, method: "browser" }, "invalid-report"],
    [
      { ...parsed, result: { ...parsed.result, sampleSize: 0 } },
      "invalid-report",
    ],
    [
      {
        ...parsed,
        result: {
          ...parsed.result,
          fields: {
            ...parsed.result.fields,
            authors: { valid: 6, denominator: 5 },
          },
        },
      },
      "invalid-count",
    ],
    [
      {
        ...parsed,
        result: {
          ...parsed.result,
          fields: {
            ...parsed.result.fields,
            authors: { valid: 1, denominator: 9 },
          },
        },
      },
      "invalid-count",
    ],
    [
      {
        ...parsed,
        result: {
          ...parsed.result,
          fields: {
            ...parsed.result.fields,
            authors: { valid: -1, denominator: 5 },
          },
        },
      },
      "invalid-report",
    ],
    [
      {
        ...parsed,
        result: {
          ...parsed.result,
          fields: Object.fromEntries(
            Object.keys(parsed.result.fields).map((key) => [
              key,
              { valid: 0, denominator: 0 },
            ]),
          ),
        },
      },
      "invalid-count",
    ],
    [
      { ...parsed, result: { outcome: "failed", error: "cookie-expired-123" } },
      "invalid-report",
    ],
    [{ ...parsed, result: { outcome: "failed", error: "timeout" } }, null],
    [
      {
        ...native,
        result: { ...native.result, refreshes: [native.result.refreshes[0]] },
      },
      "invalid-report",
    ],
    [
      {
        ...native,
        result: { ...native.result, outcome: "passed", duplicates: "observed" },
      },
      "invalid-result",
    ],
    [
      {
        ...native,
        result: {
          ...native.result,
          outcome: "passed",
          refreshes: [
            { succeeded: false, itemCount: 0 },
            { succeeded: true, itemCount: 1 },
          ],
        },
      },
      "invalid-result",
    ],
    [
      { ...native, result: { ...native.result, untested: ["secret-cookie"] } },
      "invalid-report",
    ],
  ];
  for (const [report, code] of cases) {
    const result = importVerificationReports({
      entries: [{ replyRef: reply(1001), report }],
      tasks: [task],
      targets: [target],
      now,
    });
    if (code === null) {
      assert.equal(result.summary.accepted, 1, JSON.stringify(report));
    } else {
      assert.equal(result.summary.accepted, 0, JSON.stringify(report));
      assert.equal(
        result.rejected[0].code,
        code,
        JSON.stringify(report.rejected),
      );
    }
  }
});

test("versioned batches retain each report's own reply reference", async () => {
  const { verificationReportEntries } = await load();
  const batch = JSON.parse(
    readFileSync("registry/fixtures/verification/entries.json", "utf8"),
  );
  assert.equal(verificationReportEntries(batch), batch.entries);
  assert.equal(verificationReportEntries(batch.entries), batch.entries);
  assert.throws(() => verificationReportEntries(batch, reply(1001)));
});

test("the importer CLI pairs a copied JSON report with a separately supplied original reply", async () => {
  const { spawnSync } = require("node:child_process");
  const { buildVerificationReport, verificationReportText } = await import(
    "../src/modules/journalVerification.ts"
  );
  const input = verificationReportText(
    buildVerificationReport({
      target,
      zoteroVersion: "11.0",
      pluginVersion: "2.4.0",
      details: { items: [{ title: "Example" }] },
      now,
    }),
  );
  const run = (...args) =>
    spawnSync(
      process.execPath,
      ["scripts/registry/verification-reports.mjs", "--input", "-", ...args],
      { encoding: "utf8", input },
    );
  const missing = run();
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--reply-ref/);
  const invalid = run("--reply-ref", "https://example.org/issue/42");
  assert.equal(invalid.status, 1);
  assert.equal(
    JSON.parse(invalid.stdout).rejected[0].code,
    "invalid-reply-ref",
  );
  const imported = run("--reply-ref", reply(1001));
  assert.equal(imported.status, 1);
  // Only the reviewed task is missing from the live repository.
  const rejected = JSON.parse(imported.stdout).rejected[0];
  assert.equal(rejected.code, "unknown-task");
  assert.equal(rejected.replyRef, reply(1001));
});

test("sensitive fields and values never enter the imported output", async () => {
  const { importVerificationReports } = await load();
  const bad = [
    { ...parsed, cookie: "session=1" },
    { ...parsed, libraryId: 7 },
    { ...parsed, result: { ...parsed.result, rawXml: "<rss/>" } },
    {
      ...parsed,
      result: {
        ...parsed.result,
        fields: {
          ...parsed.result.fields,
          authors: { valid: 4, denominator: 5, email: "a@b.c" },
        },
      },
    },
    { ...parsed, system: "macOS https://private.example/feed" },
    { ...parsed, system: "helper@example.org" },
    { ...parsed, system: "<rss version='2.0'>" },
    { ...parsed, system: "Cookie: session=secret" },
  ];
  for (const report of bad) {
    const result = importVerificationReports({
      entries: [{ replyRef: reply(1001), report }],
      tasks: [task],
      targets: [target],
      now,
    });
    assert.equal(result.summary.accepted, 0);
    assert.equal(result.rejected[0].code, "sensitive-field");
    assert.equal(JSON.stringify(result).includes("session=secret"), false);
    assert.equal(JSON.stringify(result).includes("helper@example.org"), false);
    assert.equal(JSON.stringify(result).includes("rawXml"), false);
  }
});

test("changed targets, old revisions and expired evidence stay historical and out of conclusions", async () => {
  const { importVerificationReports } = await load();
  const run = (entries, targetsOverride = [target], at = now) =>
    importVerificationReports({
      entries,
      tasks: [task],
      targets: targetsOverride,
      now: at,
    });

  const oldRevision = run([
    { replyRef: reply(1001), report: { ...parsed, taskRevision: 1 } },
  ]);
  assert.equal(oldRevision.summary.accepted, 0);
  assert.equal(oldRevision.summary.historical, 1);
  assert.equal(oldRevision.historical[0].code, "revision-mismatch");
  assert.equal(oldRevision.conclusions.length, 0);

  const moved = run(
    [{ replyRef: reply(1001), report: parsed }],
    [{ ...target, revision: 1 }],
  );
  assert.equal(moved.summary.accepted, 0);
  assert.equal(moved.historical[0].code, "target-changed");

  const noTarget = run([{ replyRef: reply(1001), report: parsed }], []);
  assert.equal(noTarget.summary.accepted, 0);
  assert.equal(noTarget.rejected[0].code, "no-reviewed-target");

  const expired = run(
    [{ replyRef: reply(1001), report: parsed }],
    [{ ...target, expiresAt: "2026-12-22T00:00:00Z" }],
  );
  assert.equal(expired.summary.accepted, 0);
  assert.equal(expired.historical[0].code, "target-expired");

  const testedAfter = run(
    [
      {
        replyRef: reply(1001),
        report: { ...parsed, testedAt: "2026-12-25T00:00:00Z" },
      },
    ],
    [{ ...target, expiresAt: "2026-12-24T00:00:00Z" }],
    new Date("2026-12-23T00:00:00Z"),
  );
  assert.equal(testedAfter.historical[0].code, "tested-after-expiry");

  const notApproved = run(
    [{ replyRef: reply(1002), report: native }],
    [{ ...target, methods: ["anonymous-check"] }],
  );
  assert.equal(notApproved.rejected[0].code, "method-not-approved");

  const future = run([
    {
      replyRef: reply(1001),
      report: { ...parsed, testedAt: "2026-12-28T00:00:00Z" },
    },
  ]);
  assert.equal(future.rejected[0].code, "future-date");

  const inactive = run([{ replyRef: reply(1001), report: parsed }], [target]);
  // Inactive tasks are rejected before revision checks.
  const closed = importVerificationReports({
    entries: [{ replyRef: reply(1001), report: parsed }],
    tasks: [{ ...task, open: false }],
    targets: [target],
    now,
  });
  assert.equal(closed.rejected[0].code, "inactive-task");
  assert.equal(inactive.summary.accepted, 1);
});

test("reply references must belong to the task issue and plain excerpts remain clues", async () => {
  const { importVerificationReports } = await load();
  const wrongIssue = importVerificationReports({
    entries: [
      {
        replyRef:
          "https://github.com/etShaw-zh/zotracer/issues/99#issuecomment-1",
        report: parsed,
      },
    ],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(wrongIssue.rejected[0].code, "reply-issue-mismatch");

  const badRef = importVerificationReports({
    entries: [{ replyRef: "https://example.org/issue/1", report: parsed }],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(badRef.rejected[0].code, "invalid-reply-ref");
  assert.equal(JSON.stringify(badRef).includes("example.org"), false);

  const clue = importVerificationReports({
    entries: [
      {
        replyRef: reply(5001),
        taskId: task.taskId,
        taskRevision: task.revision,
        excerpt: "原生订阅两次刷新都能读取文章，未测其他系统。",
      },
      {
        replyRef: reply(5002),
        taskId: task.taskId,
        taskRevision: task.revision,
        excerpt: "结果见 https://private.example/feed",
      },
      {
        replyRef: reply(5003),
        taskId: task.taskId,
        taskRevision: 1,
        excerpt: "旧版本线索",
      },
    ],
    tasks: [task],
    targets: [target],
    now,
  });
  assert.equal(clue.summary.clues, 1);
  assert.equal(clue.summary.accepted, 0);
  assert.deepEqual(clue.clues[0].missing, ["structured-report"]);
  assert.equal(clue.clues[0].taskRevision, task.revision);
  assert.equal(clue.rejected.length, 2);
  assert.equal(clue.rejected[0].code, "sensitive-field");
  assert.equal(clue.rejected[1].code, "invalid-clue");
});

test("the importer CLI reads a local batch and reports rejects with a nonzero status", async () => {
  const { spawnSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const dir = mkdtempSync(join(tmpdir(), "zotracer-reports-"));
  try {
    const file = join(dir, "entries.json");
    writeFileSync(
      file,
      JSON.stringify({ entries: [{ replyRef: reply(1001), report: parsed }] }),
    );
    const run = spawnSync(
      process.execPath,
      ["scripts/registry/verification-reports.mjs", "--input", file],
      { encoding: "utf8" },
    );
    // The repository has no reviewed verification target for this synthetic task.
    assert.equal(run.status, 1);
    const output = JSON.parse(run.stdout);
    assert.equal(output.summary.accepted, 0);
    assert.equal(output.rejected[0].code, "unknown-task");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
