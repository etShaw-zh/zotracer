const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const pages = require("../registry/fixtures/candidates/openalex-pages.json");
const { readJournalInventory } = require("../scripts/registry/catalog.mjs");
const { suggestJournal } = require("../scripts/registry/candidates.mjs");
const {
  createCandidateStore,
} = require("../scripts/registry/candidate-store.mjs");

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "zotracer-candidates-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createCandidateStore({ root });
  return { root, store };
}

test("a title-only lead grows into two scopes without losing contribution links", (t) => {
  const { store } = setup(t);
  const lead = store.addLead({
    title: "Example Education Journal",
    contribution: { kind: "title-lead", issueNumber: 11 },
  });
  assert.match(lead.candidateId, /^lead-/);
  assert.equal(lead.issnL, null);
  assert.equal(lead.homepage, null);
  assert.equal(store.toJournalSubmission(lead.candidateId), null);
  assert.ok(store.missingFor(lead).includes("homepage"));

  store.linkContribution(lead.candidateId, {
    kind: "classification",
    issueNumber: 12,
    relatedIssueNumbers: [11],
    taskId: "T-001",
    revision: 1,
    evidence: [{ url: "https://journal.example/about", note: "办刊范围" }],
    missing: ["classificationBasis"],
    resolution: "proposed",
  });
  const updated = store.updateIdentity(lead.candidateId, {
    issn: "0000-0019",
    eissn: "0000-0027",
    homepage: "https://press.example/education",
    aliases: ["示例教育期刊"],
  });
  assert.equal(updated.issnL, "0000-0019");
  assert.deepEqual(updated.issns, ["0000-0019", "0000-0027"]);
  assert.equal(updated.homepage, "https://press.example/education");
  assert.deepEqual(updated.issues, { primary: 11, related: [12] });

  store.setReview(lead.candidateId, "needs-info", {
    note: "等待 OpenAlex 对照",
  });

  const imported = store.importOpenAlexBatch("education-01", pages);
  assert.equal(imported.batch.status, "complete");
  assert.equal(imported.batch.templateVersion, 1);
  assert.equal(imported.batch.provenance.length, 2);
  assert.deepEqual(
    imported.batch.provenance.map((p) => p.cursor),
    ["*", "page-two"],
  );
  const list = store.list();
  assert.equal(list.length, 7);
  const education = list.filter((c) => c.title === "Example Education Journal");
  assert.equal(education.length, 1);
  const merged = education[0];
  assert.equal(merged.candidateId, lead.candidateId);
  assert.equal(merged.openAlexId, "https://openalex.org/S1004");
  assert.deepEqual(merged.disciplines, ["education"]);
  assert.equal(merged.comparison.decision, "new");
  assert.equal(merged.review.decision, "needs-info");
  assert.equal(merged.review.note, "等待 OpenAlex 对照");
  const kinds = merged.contributions.map((c) => c.kind);
  assert.ok(kinds.includes("title-lead"));
  assert.ok(kinds.includes("classification"));
  assert.ok(kinds.includes("openalex"));
  const issue12 = merged.contributions.find((c) => c.kind === "classification");
  assert.equal(issue12.issueNumber, 12);
  assert.deepEqual(issue12.relatedIssueNumbers, [11]);
  assert.equal(issue12.taskId ?? issue12.task?.taskId, "T-001");
  assert.equal(issue12.evidence[0].url, "https://journal.example/about");
  assert.ok(
    merged.history.some((h) => h.action === "catalog-withdrawn") === false,
  );
  assert.ok(merged.tasks.some((task) => task.taskId === "T-001"));

  const current = store.addAddress(merged.candidateId, {
    scope: "current-issue",
    officialUrl: "https://press.example/education/issue.xml",
    contribution: {
      kind: "full-submission",
      issueNumber: 21,
      taskId: "T-002",
      revision: 2,
      scope: "current-issue",
      evidence: ["https://press.example/education/rss"],
    },
  });
  const online = store.addAddress(merged.candidateId, {
    scope: "online-first",
    status: "pending",
    contribution: {
      kind: "full-submission",
      issueNumber: 22,
      taskId: "T-003",
      revision: 1,
      scope: "online-first",
      missing: ["feedUrl"],
    },
  });
  assert.equal(current.addressId, "addr-1");
  assert.equal(online.addressId, "addr-2");
  assert.equal(store.toJournalSubmission(merged.candidateId, "addr-2"), null);
  assert.deepEqual(
    store
      .missingFor(store.get(merged.candidateId), online)
      .filter((field) => ["homepage", "feedUrl", "scope"].includes(field)),
    ["feedUrl"],
  );

  store.setVerification(merged.candidateId, current.addressId, {
    status: "passed",
    checkedAt: "2026-12-23T01:00:00Z",
    templateVersion: "discovery-1",
    notes: "两次原生刷新一致",
    evidence: ["https://github.com/etShaw-zh/zotracer/issues/21"],
  });
  store.setVerification(merged.candidateId, online.addressId, {
    status: "pending",
    notes: "等待官方在线优先入口",
  });
  const records = store.submissions(merged.candidateId);
  assert.equal(records[0].status, "passed");
  assert.equal(records[1].status, "pending");
  assert.deepEqual(records[1].missing, ["feedUrl"]);
  const submission = records[0].submission;
  assert.deepEqual(submission, {
    title: "Example Education Journal",
    homepage: "https://press.example/education",
    feedUrl: "https://press.example/education/issue.xml",
    scope: "current-issue",
    issn: "0000-0019",
  });
  assert.equal(suggestJournal(submission).status, "pending");
  assert.equal(records[1].submission, null);
});

test("repeated imports stay idempotent and preserve reviews and histories", (t) => {
  const { store } = setup(t);
  const first = store.importOpenAlexBatch("batch-a", pages);
  const count = store.list().length;
  const lead = store
    .list()
    .find((c) => c.title === "Example Journal of Teaching");
  assert.ok(lead);
  assert.equal(lead.openAlexId, "https://openalex.org/S1007");
  store.setReview(lead.candidateId, "deferred", {
    note: "保留待补官网",
  });
  const replayed = store.importOpenAlexBatch("batch-a", pages);
  assert.equal(replayed.replayed, true);
  assert.equal(store.list().length, count);

  const second = store.importOpenAlexBatch("batch-b", pages);
  assert.equal(second.replayed, false);
  assert.equal(store.list().length, count);
  assert.equal(second.batch.mergeSummary.created, 0);
  const preserved = store.get(lead.candidateId);
  assert.equal(preserved.review.decision, "deferred");
  assert.equal(preserved.review.note, "保留待补官网");
  assert.equal(
    preserved.contributions.filter((c) => c.kind === "openalex").length,
    1,
  );
  assert.ok(first.batch.candidateIds.includes(lead.candidateId));
  assert.throws(
    () => store.importOpenAlexBatch("batch-a", [pages[0]]),
    /different input/,
  );
});

test("an interrupted batch resumes from its checkpoint and corrupted files stop imports", (t) => {
  const { root, store } = setup(t);
  let seen = 0;
  assert.throws(
    () =>
      store.importOpenAlexBatch("resume-01", pages, {
        onProgress: () => {
          seen++;
          if (seen === 3) throw new Error("simulated interruption");
        },
      }),
    /simulated interruption/,
  );
  const partial = store.readBatch("resume-01");
  assert.equal(partial.status, "importing");
  assert.equal(partial.processedCandidates, 2);
  const partialCount = store.list().length;
  const resumed = store.importOpenAlexBatch("resume-01", pages);
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.resumedFrom, 2);
  assert.equal(resumed.batch.status, "complete");
  assert.equal(store.list().length, 7);
  assert.ok(partialCount <= store.list().length);
  assert.equal(
    resumed.batch.candidateIds.length,
    new Set(resumed.batch.candidateIds).size,
  );

  const batchFile = join(root, "logs", "candidates", "batches", "bad-01.json");
  writeFileSync(batchFile, "{broken");
  assert.throws(
    () => store.importOpenAlexBatch("bad-01", pages),
    /Corrupted candidate batch/,
  );
  const sample = store.list()[0];
  const candidateFile = join(
    root,
    "logs",
    "candidates",
    "candidates",
    sample.candidateId + ".json",
  );
  const saved = readFileSync(candidateFile, "utf8");
  writeFileSync(candidateFile, saved.slice(0, 12));
  assert.throws(
    () => store.importOpenAlexBatch("corrupt-02", pages),
    /Corrupted candidate record/,
  );
  writeFileSync(candidateFile, saved);
  assert.equal(store.list().length, 7);
});

test("title-only leads, ISSN aliases, transfers, conflicts, and missing IDs stay separate", (t) => {
  const { store } = setup(t);
  const a = store.addLead({ title: "Journal Alpha", issn: "0000-0019" });
  const b = store.addLead({ title: "Journal Alpha", issn: "0000-0027" });
  assert.notEqual(a.candidateId, b.candidateId);
  assert.equal(store.list().length, 2);
  assert.equal(a.origin, "manual");
  assert.equal(a.issnL, "0000-0019");
  assert.equal(b.issns[0], "0000-0027");

  const transferred = store.importOpenAlexBatch(
    "transfer-01",
    [
      {
        meta: { cursor: "*" },
        results: [
          {
            id: "https://openalex.org/S7777",
            type: "journal",
            display_name: "Journal Alpha Renamed",
            issn_l: "0000-0019",
            issn: ["0000-0019"],
            homepage_url: "https://alpha.example/",
            host_organization: null,
            host_organization_name: null,
            topics: [],
          },
        ],
      },
    ],
    { inventory: { ...readJournalInventory(), journals: [] } },
  );
  assert.equal(transferred.batch.mergeSummary.created, 0);
  const merged = store.get(a.candidateId);
  assert.ok(merged.aliases.includes("Journal Alpha Renamed"));
  assert.equal(merged.openAlexId, "https://openalex.org/S7777");

  const anonymous = store.importOpenAlexBatch(
    "missing-id",
    [
      {
        results: [
          {
            type: "journal",
            display_name: "No Identifier Journal",
            issn_l: null,
            issn: null,
            homepage_url: null,
            topics: [],
          },
        ],
      },
    ],
    { inventory: { ...readJournalInventory(), journals: [] } },
  );
  assert.equal(anonymous.batch.mergeSummary.created, 1);
  const row = store.list().find((c) => c.title === "No Identifier Journal");
  assert.ok(row);
  assert.equal(row.openAlexId, null);
  assert.ok(
    row.comparison.conflicts.includes("store-title-conflict") === false,
  );
});

test("conflicting rows are not merged by title or ISSN, and withdrawn official journals stay untouched", (t) => {
  const { store } = setup(t);
  const inventory = readJournalInventory();
  const target = inventory.journals.find(
    (j) => j.journalId === "frontiers-in-big-data",
  );
  const withdrawnInventory = {
    ...inventory,
    journals: inventory.journals.map((j) =>
      j.journalId === target.journalId
        ? {
            ...j,
            sources: j.sources.map((s) => ({
              ...s,
              status: "withdrawn",
              statusReason: "测试撤回",
            })),
          }
        : j,
    ),
  };
  const pagesBatch = [
    {
      results: [
        {
          id: "https://openalex.org/S1003",
          type: "journal",
          display_name: pages[0].results[2].display_name,
          issn_l: pages[0].results[2].issn_l,
          issn: pages[0].results[2].issn,
          homepage_url: pages[0].results[2].homepage_url,
          topics: [],
        },
      ],
    },
  ];
  store.importOpenAlexBatch("withdrawn-01", pagesBatch, {
    inventory: withdrawnInventory,
  });
  const candidate = store
    .list()
    .find((c) => c.openAlexId === "https://openalex.org/S1003");
  assert.ok(candidate);
  assert.equal(candidate.blocked, "withdrawn");
  assert.deepEqual(candidate.catalog.withdrawnSourceIds, [
    "frontiers-in-big-data-all",
  ]);
  store.setReview(candidate.candidateId, "accepted", { note: "原始裁决" });
  store.importOpenAlexBatch("withdrawn-02", pagesBatch, {
    inventory: withdrawnInventory,
  });
  const after = store.get(candidate.candidateId);
  assert.equal(after.review.decision, "accepted");
  assert.equal(after.review.note, "原始裁决");
  assert.equal(store.list().length, 1);

  const conflicting = store.importOpenAlexBatch(
    "conflict-01",
    [
      {
        results: [
          {
            id: "https://openalex.org/S8001",
            type: "journal",
            display_name: "Shared Conflicts",
            issn_l: "0000-0019",
            issn: ["0000-0019"],
            homepage_url: "https://one.example/",
            topics: [],
          },
          {
            id: "https://openalex.org/S8002",
            type: "journal",
            display_name: "Shared Conflicts",
            issn_l: "0000-0019",
            issn: ["0000-0019"],
            homepage_url: "https://two.example/",
            topics: [],
          },
        ],
      },
    ],
    { inventory: { ...readJournalInventory(), journals: [] } },
  );
  assert.equal(conflicting.batch.mergeSummary.created, 2);
  const shared = store.list().filter((c) => c.title === "Shared Conflicts");
  assert.equal(shared.length, 2);
  assert.notEqual(shared[0].candidateId, shared[1].candidateId);
  assert.ok(shared.every((c) => c.comparison.conflicts.includes("batch-issn")));
  const reimport = store.importOpenAlexBatch(
    "conflict-02",
    [
      {
        results: [
          {
            id: "https://openalex.org/S8001",
            type: "journal",
            display_name: "Shared Conflicts",
            issn_l: "0000-0019",
            issn: ["0000-0019"],
            homepage_url: "https://one.example/",
            topics: [],
          },
          {
            id: "https://openalex.org/S8002",
            type: "journal",
            display_name: "Shared Conflicts",
            issn_l: "0000-0019",
            issn: ["0000-0019"],
            homepage_url: "https://two.example/",
            topics: [],
          },
        ],
      },
    ],
    { inventory: { ...readJournalInventory(), journals: [] } },
  );
  assert.equal(reimport.batch.mergeSummary.created, 0);
  assert.equal(
    store.list().filter((c) => c.title === "Shared Conflicts").length,
    2,
  );
});

test("the OpenAlex CLI can persist a named local batch without changing its report", (t) => {
  const { root } = setup(t);
  const script = join(process.cwd(), "scripts/registry/import-openalex.mjs");
  const sample = join(
    process.cwd(),
    "registry/fixtures/candidates/openalex-pages.json",
  );
  const stdout = execFileSync(
    process.execPath,
    [script, "--input", sample, "--store-batch", "cli-01"],
    { cwd: root, encoding: "utf8" },
  );
  const report = JSON.parse(stdout);
  assert.equal(report.upstream, "openalex");
  assert.equal(report.templateVersion, 1);
  assert.equal(report.stored.batchName, "cli-01");
  assert.equal(report.stored.status, "complete");
  assert.equal(report.stored.processedCandidates, 8);
  assert.ok(existsSync(join(root, "logs/candidates/batches/cli-01.json")));
  assert.throws(() =>
    execFileSync(
      process.execPath,
      [script, "--input", sample, "--store-batch", "../bad"],
      { cwd: root, encoding: "utf8", stdio: "pipe" },
    ),
  );
});

test("invalid manual input and incomplete submissions are rejected without writing", (t) => {
  const { root, store } = setup(t);
  assert.throws(() => store.addLead({}), /Missing title/);
  assert.throws(
    () => store.addLead({ title: "Bad", issn: "123" }),
    /Invalid ISSN/,
  );
  assert.throws(
    () =>
      store.addLead({
        title: "Bad URL",
        homepage: "https://localhost/feed",
      }),
    /public URL/,
  );
  assert.equal(store.list().length, 0);
  assert.equal(
    existsSync(join(root, "logs", "candidates", "candidates")),
    true,
  );
  const lead = store.addLead({ title: "Incomplete" });
  const address = store.addAddress(lead.candidateId, {
    scope: "all",
  });
  assert.equal(store.toJournalSubmission(lead.candidateId), null);
  assert.throws(
    () =>
      store.setVerification(lead.candidateId, address.addressId, {
        status: "unknown",
      }),
    /Unknown verification status/,
  );
  assert.throws(
    () => store.setReview(lead.candidateId, "maybe"),
    /Unknown review decision/,
  );
  assert.throws(
    () =>
      store.addAddress(lead.candidateId, {
        scope: "all",
        officialUrl: "https://example.org/feed?token=secret",
      }),
    /public URL/,
  );
  const final = store.get(lead.candidateId);
  assert.equal(final.review.decision, "pending");
  assert.equal(final.addresses.length, 1);
});
