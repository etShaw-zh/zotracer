const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const YAML = require("yaml");

const moduleURL = "../scripts/registry/review-batch.mjs";
const journalMeta = {
  journalId: "example-education",
  title: "Example Education Journal",
  publisher: "example-press",
  homepage: "https://publisher.example/education",
  issn: "0000-0019",
  eissn: "0000-0027",
  languages: ["en"],
  minPluginVersion: "2.3.0",
  classification: { primary: "education", topics: ["educational-technology"] },
  classificationBasis: "Research on the educational use of digital technology.",
};
const candidates = (sources) => ({
  journals: [
    {
      platform: "frontiers",
      title: journalMeta.title,
      homepage: journalMeta.homepage,
      ruleId: "frontiers-journal",
      version: 1,
      journal: journalMeta,
      ...sources,
    },
  ],
});

function observation(overrides = {}) {
  return {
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
      fields: {
        title: { valid: 5, denominator: 5 },
        url: { valid: 5, denominator: 5 },
        authors: { valid: 5, denominator: 5 },
        date: { valid: 5, denominator: 5 },
        abstract: { valid: 5, denominator: 5 },
        doi: { valid: 5, denominator: 5 },
      },
    },
    radar: { read: true, matches: true },
    checkedAt: "2026-12-23T00:00:00Z",
    system: "macOS 26.6.2",
    zoteroVersion: "10.0.11",
    dateMeaning: "issue",
    ...overrides,
  };
}

test("batch plans filter by platform and status and require explicit confirmation", async () => {
  const { planReviewBatch, confirmReviewBatch } = await import(moduleURL);
  const input = {
    journals: [
      ...candidates({
        sources: [
          {
            sourceId: "frontiers-a-all",
            feedUrl: "https://www.frontiersin.org/journals/a/rss",
            scope: "all",
            status: "pending",
            scopeEvidence: "Official feed page.",
          },
          {
            sourceId: "frontiers-a-issue",
            feedUrl: "https://www.frontiersin.org/journals/a/rss?issue=1",
            scope: "current-issue",
            status: "active",
          },
        ],
      }).journals,
      {
        platform: "springer",
        title: "Other",
        sources: [
          {
            sourceId: "springer-b-all",
            feedUrl: "https://link.springer.com/search.rss?facet-journal-id=1",
            scope: "all",
            status: "pending",
          },
        ],
      },
    ],
  };
  const plan = planReviewBatch({
    input,
    platform: "frontiers",
    status: "pending",
    now: new Date("2026-12-23T00:00:00Z"),
  });
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].sourceId, "frontiers-a-all");
  assert.equal(plan.items[0].url, "https://www.frontiersin.org/journals/a/rss");
  assert.equal(plan.items[0].scope, "all");
  assert.ok(plan.items[0].evidence.some((line) => line.includes("homepage:")));
  assert.ok(
    plan.items[0].evidence.some((line) => line.includes("frontiers-journal")),
  );
  assert.ok(plan.items[0].evidence.includes("scope: Official feed page."));
  assert.equal(planReviewBatch({ input, status: "pending" }).items.length, 2);
  assert.equal(
    planReviewBatch({ input, platform: "frontiers", status: "all" }).items
      .length,
    2,
  );
  assert.equal(
    planReviewBatch({ input, status: "pending" }).digest,
    planReviewBatch({
      input,
      status: "pending",
      now: new Date("2026-12-24T00:00:00Z"),
    }).digest,
  );

  const confirmed = confirmReviewBatch(plan, { digest: plan.digest });
  assert.deepEqual(
    confirmed.map((item) => item.sourceId),
    ["frontiers-a-all"],
  );
  assert.deepEqual(
    confirmReviewBatch(plan, {
      digest: plan.digest,
      sourceIds: ["frontiers-a-all"],
    }).length,
    1,
  );
  assert.throws(
    () => confirmReviewBatch(plan, { digest: "0".repeat(64) }),
    /digest/,
  );
  assert.throws(
    () => confirmReviewBatch({ ...plan, items: [] }, { digest: plan.digest }),
    /modified/,
  );
  assert.throws(
    () =>
      confirmReviewBatch(plan, { digest: plan.digest, sourceIds: ["unknown"] }),
    /not in the plan/,
  );
  assert.throws(
    () =>
      confirmReviewBatch(plan, {
        digest: plan.digest,
        sourceIds: ["frontiers-a-all", "frontiers-a-all"],
      }),
    /unique/,
  );
  // Unsafe or malformed sources are skipped instead of being confirmed.
  const unsafe = planReviewBatch({
    input: {
      journals: [
        {
          platform: "frontiers",
          sources: [
            {
              sourceId: "bad",
              feedUrl: "http://x.test/rss",
              scope: "all",
              status: "pending",
            },
            {
              sourceId: "ok",
              feedUrl: "https://www.frontiersin.org/journals/ok/rss",
              scope: "all",
              status: "pending",
            },
            {
              sourceId: "Bad ID",
              feedUrl: "https://www.frontiersin.org/rss",
              scope: "all",
              status: "pending",
            },
          ],
        },
      ],
    },
    platform: "frontiers",
    status: "pending",
  });
  assert.deepEqual(
    unsafe.items.map((item) => item.sourceId),
    ["ok"],
  );
  assert.equal(unsafe.skipped.length, 2);
});

test("batch runner limits hosts, persists progress and resumes or rescans one source", async () => {
  const { planReviewBatch, runReviewBatch } = await import(moduleURL);
  const plan = planReviewBatch({
    input: {
      journals: [
        {
          platform: "frontiers",
          journal: journalMeta,
          sources: [
            {
              sourceId: "frontiers-a-all",
              feedUrl: "https://www.frontiersin.org/rss/a",
              scope: "all",
              status: "pending",
            },
            {
              sourceId: "frontiers-b-all",
              feedUrl: "https://www.frontiersin.org/rss/b",
              scope: "all",
              status: "pending",
            },
            {
              sourceId: "springer-c-all",
              feedUrl:
                "https://link.springer.com/search.rss?facet-journal-id=1",
              scope: "all",
              status: "pending",
            },
          ],
        },
      ],
    },
    status: "pending",
  });
  const dir = mkdtempSync(join(tmpdir(), "zotracer-review-"));
  const statePath = join(dir, "state.json");
  try {
    let clock = 0;
    const sleeps = [];
    const sleep = async (ms) => {
      sleeps.push(ms);
      clock += ms;
    };
    const seen = [];
    const runner = async (item) => {
      seen.push(item.sourceId);
      if (item.sourceId === "frontiers-a-all")
        throw new Error("simulated interruption");
      return observation();
    };
    await assert.rejects(
      runReviewBatch({
        plan,
        digest: plan.digest,
        statePath,
        runSource: runner,
        limit: 5,
        rateLimitMs: 1000,
        now: () => clock,
        sleep,
      }),
      /runner failed/,
    );
    assert.equal(seen.length, 1);
    assert.equal(
      JSON.parse(readFileSync(statePath, "utf8")).items["frontiers-a-all"]
        .status,
      "error",
    );

    // Retry after interruption; the failed item is retried and the batch
    // continues with the remaining sources, respecting the per-host delay.
    seen.length = 0;
    const resumedRunner = async (item) => {
      seen.push(item.sourceId);
      return observation();
    };
    const first = await runReviewBatch({
      plan,
      digest: plan.digest,
      statePath,
      runSource: resumedRunner,
      limit: 2,
      rateLimitMs: 1000,
      now: () => clock,
      sleep,
    });
    assert.deepEqual(seen, ["frontiers-a-all", "frontiers-b-all"]);
    assert.deepEqual(first.processed, ["frontiers-a-all", "frontiers-b-all"]);
    assert.deepEqual(first.remaining, ["springer-c-all"]);
    assert.equal(first.waits.length, 1);
    assert.equal(first.waits[0].host, "www.frontiersin.org");
    assert.ok(first.waits[0].delay <= 1000 && first.waits[0].delay >= 0);

    // Resume processes only the remaining entry, never the completed ones.
    seen.length = 0;
    const second = await runReviewBatch({
      plan,
      digest: plan.digest,
      statePath,
      runSource: resumedRunner,
      limit: 2,
      rateLimitMs: 1000,
      now: () => clock,
      sleep,
    });
    assert.deepEqual(seen, ["springer-c-all"]);
    assert.deepEqual(second.remaining, []);
    const state = JSON.parse(readFileSync(statePath, "utf8"));
    assert.equal(
      Object.values(state.items).every((item) => item.status === "done"),
      true,
    );

    // A single recheck reruns only that source and preserves history.
    seen.length = 0;
    const recheck = await runReviewBatch({
      plan,
      digest: plan.digest,
      sourceIds: ["frontiers-a-all", "springer-c-all"],
      statePath,
      runSource: resumedRunner,
      rateLimitMs: 0,
      recheckSourceId: "springer-c-all",
      now: () => clock,
      sleep,
    });
    assert.deepEqual(seen, ["springer-c-all"]);
    assert.deepEqual(recheck.processed, ["springer-c-all"]);
    const updated = JSON.parse(readFileSync(statePath, "utf8")).items[
      "springer-c-all"
    ];
    assert.equal(updated.attempts, 1);
    assert.equal(updated.history.length, 2);
    assert.ok(updated.recheckedAt);

    // Wrong confirmation and mismatched state fail before running anything.
    await assert.rejects(
      runReviewBatch({
        plan,
        digest: "bad",
        statePath,
        runSource: resumedRunner,
      }),
      /digest/,
    );
    writeFileSync(
      statePath,
      JSON.stringify({ schemaVersion: 1, planDigest: "other", items: {} }),
    );
    await assert.rejects(
      runReviewBatch({
        plan,
        digest: plan.digest,
        statePath,
        runSource: resumedRunner,
      }),
      /does not match/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mixed batch results keep distinct conclusions and only draft qualified sources", async () => {
  const { planReviewBatch, summarizeReviewBatch } = await import(moduleURL);
  const sources = [
    {
      sourceId: "good-all",
      feedUrl: "https://www.frontiersin.org/rss/good",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "gaps-all",
      feedUrl: "https://www.frontiersin.org/rss/gaps",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "sample-all",
      feedUrl: "https://www.frontiersin.org/rss/sample",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "title-all",
      feedUrl: "https://www.frontiersin.org/rss/title",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "ids-all",
      feedUrl: "https://www.frontiersin.org/rss/ids",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "dupe-all",
      feedUrl: "https://www.frontiersin.org/rss/dupe",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "restricted-all",
      feedUrl: "https://www.frontiersin.org/rss/restricted",
      scope: "all",
      status: "pending",
    },
    {
      sourceId: "pending-all",
      feedUrl: "https://www.frontiersin.org/rss/pending",
      scope: "all",
      status: "pending",
    },
  ];
  const plan = planReviewBatch({
    input: {
      journals: [{ platform: "frontiers", journal: journalMeta, sources }],
    },
    status: "pending",
  });
  const fields = observation().fields;
  const missing = {
    ...fields,
    authors: "missing",
    date: "missing",
    abstract: "missing",
    doi: "missing",
  };
  const state = {
    schemaVersion: 1,
    planDigest: plan.digest,
    items: {
      "good-all": { status: "done", observation: observation() },
      "gaps-all": {
        status: "done",
        observation: observation({
          fields: missing,
          preview: { outcome: "failed", error: "login-page" },
        }),
      },
      "sample-all": {
        status: "done",
        observation: observation({
          sample: { articleVerified: true, changed: true },
        }),
      },
      "title-all": {
        status: "done",
        observation: observation({ titleValid: false }),
      },
      "ids-all": {
        status: "done",
        observation: observation({ stableIds: false }),
      },
      "dupe-all": {
        status: "done",
        observation: observation({ deduplicated: false }),
      },
      "restricted-all": {
        status: "done",
        observation: observation({
          refreshes: [
            { succeeded: false, itemCount: 0 },
            { succeeded: false, itemCount: 0 },
          ],
          accessRestricted: true,
        }),
      },
    },
  };
  const summary = summarizeReviewBatch({
    plan,
    state,
    now: new Date("2026-12-23T00:00:00Z"),
  });
  assert.equal(summary.summary.planned, 8);
  assert.equal(summary.summary.completed, 7);
  assert.equal(summary.summary.pending, 1);
  assert.equal(summary.pending[0].sourceId, "pending-all");
  const byId = Object.fromEntries(
    summary.items.map((item) => [item.sourceId, item]),
  );
  assert.equal(byId["good-all"].qualified, true);
  assert.equal(byId["good-all"].status, "active");
  assert.equal(byId["gaps-all"].qualified, true);
  assert.equal(byId["gaps-all"].status, "degraded");
  assert.deepEqual(byId["gaps-all"].missingFields.sort(), [
    "abstract",
    "authors",
    "date",
    "doi",
  ]);
  assert.ok(byId["gaps-all"].limitations.includes("field-gaps"));
  assert.ok(byId["gaps-all"].limitations.includes("access-restricted"));
  assert.equal(byId["gaps-all"].adaptation.recommendation, "defer");
  assert.equal(byId["sample-all"].conclusion, "needs-recheck");
  assert.equal(byId["title-all"].conclusion, "invalid-title");
  assert.equal(byId["ids-all"].conclusion, "unstable-ids");
  assert.equal(byId["dupe-all"].conclusion, "duplicates");
  assert.equal(byId["restricted-all"].conclusion, "access-restricted");
  assert.equal(summary.summary.qualified, 2);
  assert.equal(summary.drafts.length, 2);
  assert.deepEqual(summary.drafts.map((item) => item.sourceId).sort(), [
    "gaps-all",
    "good-all",
  ]);
  const good = summary.drafts.find((item) => item.sourceId === "good-all");
  assert.equal(good.status, "active");
  const parsed = YAML.parse(good.yaml);
  assert.equal(parsed.journalId, "example-education");
  assert.equal(parsed.sources.length, 1);
  assert.equal(parsed.sources[0].sourceId, "good-all");
  assert.equal(
    parsed.sources[0].officialUrl,
    "https://www.frontiersin.org/rss/good",
  );
  assert.equal(parsed.sources[0].verifiedAt, undefined);
  assert.equal(parsed.sources[0].verification.official.stableIds, true);
  assert.equal(parsed.sources[0].verification.official.fields.title, "native");
  const gaps = summary.drafts.find((item) => item.sourceId === "gaps-all");
  assert.equal(gaps.status, "degraded");
  const gapsYaml = YAML.parse(gaps.yaml);
  assert.equal(gapsYaml.sources[0].status, "degraded");
  assert.match(gapsYaml.sources[0].statusReason, /missing fields/);
  assert.equal(summary.adaptationSuggestions.length, 1);
  assert.equal(summary.adaptationSuggestions[0].sourceId, "gaps-all");
  assert.equal(summary.adaptationSuggestions[0].recommendation, "defer");
  // Only qualified sources enter the pending difference list.
  assert.deepEqual(summary.pendingDiffs.map((item) => item.sourceId).sort(), [
    "gaps-all",
    "good-all",
  ]);
  // Drafts are data returned to stdout, never written into the formal catalog.
  assert.equal(
    readFileSync(
      "registry/journals/frontiers/frontiers-in-psychology.yaml",
      "utf8",
    ).includes("good-all"),
    false,
  );
});

test("a qualified source without journal metadata stays pending instead of inventing identities", async () => {
  const { planReviewBatch, summarizeReviewBatch } = await import(moduleURL);
  const plan = planReviewBatch({
    input: {
      journals: [
        {
          platform: "frontiers",
          title: "Unverified Journal",
          sources: [
            {
              sourceId: "frontiers-x-all",
              feedUrl: "https://www.frontiersin.org/rss/x",
              scope: "all",
              status: "pending",
            },
          ],
        },
      ],
    },
    status: "pending",
  });
  const state = {
    schemaVersion: 1,
    planDigest: plan.digest,
    items: {
      "frontiers-x-all": { status: "done", observation: observation() },
    },
  };
  const summary = summarizeReviewBatch({ plan, state });
  assert.equal(summary.items[0].qualified, true);
  assert.equal(summary.drafts.length, 0);
  assert.equal(summary.items[0].draftSkipped, "journal metadata incomplete");
});

test("pilot rows map to the review observation without copying item values", async () => {
  const { observationFromPilotRow, evaluateReviewItem } = await import(
    moduleURL
  );
  const item = {
    sourceId: "x-all",
    url: "https://www.frontiersin.org/rss/x",
    scope: "all",
    title: "X",
    platform: "frontiers",
    sampleUrl: "https://doi.org/10.3389/fcomp.2026.123",
    articleVerified: true,
  };
  const row = {
    first: 20,
    second: 20,
    stableIds: true,
    deduplicated: true,
    matched: true,
    candidates: 20,
    sameTitlesAndLinks: true,
    preview: 5,
    previewDates: 4,
    unreadPreserved: true,
    sampleUrl: item.sampleUrl,
    zoteroVersion: "11.0",
    system: "Darwin",
    checkedAt: "2026-12-23T00:00:00Z",
    stage: "review",
    native: {
      title: 20,
      url: 20,
      authors: 20,
      date: 19,
      abstract: 20,
      doi: 20,
      journal: 20,
      volume: 12,
      issue: 10,
      pages: 20,
    },
    radar: {
      title: 20,
      url: 20,
      authors: 20,
      date: 19,
      abstract: 20,
      doi: 20,
      journal: 20,
    },
  };
  const obs = observationFromPilotRow(row, item);
  assert.equal(obs.stableIds, true);
  assert.equal(obs.fields.title, "native");
  assert.equal(obs.fields.date, "missing");
  assert.equal(obs.preview.outcome, "parsed");
  assert.equal(obs.preview.fields.date.valid, 4);
  assert.equal(obs.preview.fields.authors.denominator, 0);
  const result = evaluateReviewItem(item, obs);
  assert.equal(result.qualified, true);
  assert.equal(result.status, "degraded");
  assert.ok(result.missingFields.includes("date"));
  assert.ok(result.missingFields.includes("volume"));

  const broken = observationFromPilotRow(
    {
      ...row,
      native: { ...row.native, title: 19 },
      preview: 0,
      previewError: "invalid-xml",
      failed: false,
    },
    item,
  );
  const brokenResult = evaluateReviewItem(item, broken);
  assert.equal(brokenResult.conclusion, "invalid-title");
  assert.ok(brokenResult.limitations.includes("preview-invalid-xml"));

  const restricted = observationFromPilotRow(
    {
      ...row,
      first: 20,
      second: 20,
      failed: true,
      errorCategory: "login-page",
      stage: "preview",
    },
    item,
  );
  // A preview-stage error is recorded; native rows still carried observations.
  assert.equal(restricted.refreshes[0].succeeded, true);
  const restrictedResult = evaluateReviewItem(item, restricted);
  assert.equal(restrictedResult.conclusion, "access-restricted");

  const radarFailed = observationFromPilotRow(
    { ...row, failed: true, stage: "radar", candidates: undefined },
    item,
  );
  assert.ok(radarFailed.refreshes.every((r) => r.succeeded));
  assert.equal(
    evaluateReviewItem(item, radarFailed).conclusion,
    "radar-unreadable",
  );
  const secondFailed = observationFromPilotRow(
    { ...row, failed: true, stage: "second", second: undefined },
    item,
  );
  assert.deepEqual(
    secondFailed.refreshes.map((r) => r.succeeded),
    [true, false],
  );
  assert.equal(evaluateReviewItem(item, secondFailed).qualified, false);

  const noPreview = observationFromPilotRow(
    { ...row, preview: undefined },
    item,
  );
  assert.equal(noPreview.preview, undefined);
  const noPreviewResult = evaluateReviewItem(item, noPreview);
  assert.equal(noPreviewResult.qualified, true);
  assert.ok(!noPreviewResult.limitations.includes("access-restricted"));
});

test("batch review requires measured evidence and rejects mismatched Radar results", async () => {
  const { evaluateReviewItem } = await import(moduleURL);
  const item = { sourceId: "x-all", url: "https://example.org/rss" };
  const check = (value) => {
    const result = evaluateReviewItem(item, value);
    assert.equal(result.qualified, false, JSON.stringify(value));
    assert.equal(result.status, null);
    assert.equal(result.adaptation.recommendation, "none");
  };
  check({
    refreshes: [{ succeeded: true }, { succeeded: true }],
    sample: { articleVerified: true },
  });
  for (const key of [
    "stableIds",
    "deduplicated",
    "titleValid",
    "urlValid",
    "sample",
    "fields",
    "radar",
    "checkedAt",
    "system",
    "zoteroVersion",
  ])
    check(observation({ [key]: undefined }));
  for (const changes of [
    { refreshes: [{ succeeded: true }, { succeeded: true }] },
    {
      refreshes: [
        { succeeded: true, itemCount: 0 },
        { succeeded: true, itemCount: 0 },
      ],
    },
    {
      refreshes: [
        { succeeded: true, itemCount: 20 },
        { succeeded: true, itemCount: 21 },
      ],
    },
    { radar: { read: true } },
    { radar: { read: false, matches: false } },
    { radar: { read: true, matches: false } },
    { fields: { ...observation().fields, title: "missing" } },
    { fields: { ...observation().fields, url: "invalid" } },
    { checkedAt: "invalid" },
    { system: " " },
    { zoteroVersion: "not-a-version" },
  ])
    check(observation(changes));
});

test("reviewed discovery flows through the CLI plan, isolated report and YAML draft", async () => {
  const { discoverFeeds } = await import(
    "../scripts/registry/discover-feeds.mjs"
  );
  const { compareSources } = await import(
    "../scripts/registry/openalex-candidates.mjs"
  );
  const { readJournalInventory } = await import(
    "../scripts/registry/catalog.mjs"
  );
  const { validateRecord } = await import("../scripts/registry/validate.mjs");
  const {
    observationFromPilotReport,
    runReviewBatch,
    summarizeReviewBatch,
    evaluateReviewItem,
  } = await import(moduleURL);
  const inventory = readJournalInventory();
  const [candidate] = compareSources(
    require("../registry/fixtures/candidates/openalex-pages.json"),
    inventory,
  ).candidates;
  const feedUrl = candidate.homepage + "/rss";
  const sampleUrl = "https://doi.org/10.3389/fcomp.2026.123";
  const discovery = discoverFeeds(
    {
      candidates: [candidate],
      reviews: [
        {
          id: candidate.id,
          homepage: candidate.homepage,
          sources: [
            {
              feedUrl,
              scope: "all",
              scopeEvidence: "Journal feed",
              sampleUrl,
              articleVerified: true,
            },
          ],
        },
      ],
    },
    inventory,
  );
  const [entry] = discovery.journals;
  assert.equal(entry.sources[0].status, "needs-pilot");
  // Only a maintainer can supply the complete metadata required by the draft.
  entry.journal = inventory.journals.find(
    (j) => j.journalId === "frontiers-in-computer-science",
  );
  const planFor = (...options) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "scripts/registry/review-batch.mjs",
          "plan",
          "--input",
          "-",
          "--platform",
          "frontiers",
          ...options,
        ],
        { input: JSON.stringify(discovery), encoding: "utf8" },
      ),
    );
  const plan = planFor();
  assert.equal(plan.items.length, 1);
  assert.deepEqual(planFor("--status", "pending").items, plan.items);
  const [item] = plan.items;
  assert.equal(item.articleVerified, true);
  assert.equal(item.sampleUrl, sampleUrl);
  const common = {
    title: 2,
    url: 2,
    authors: 1,
    date: 0,
    abstract: 1,
    doi: 0,
    journal: 0,
  };
  const row = {
    id: item.sourceId,
    stage: "review",
    feedUrl,
    sampleUrl,
    first: 2,
    second: 2,
    candidates: 2,
    stableIds: true,
    deduplicated: true,
    matched: true,
    sameTitlesAndLinks: true,
    unreadPreserved: true,
    native: { ...common, volume: 0, issue: 0, pages: 0 },
    radar: common,
    checkedAt: "2026-12-23T00:00:00Z",
    preview: 0,
    previewError: "login-page",
  };
  const report = {
    mode: "--discovery",
    version: "11.0",
    system: "Darwin",
    complete: true,
    feeds: [row],
  };
  const { state } = await runReviewBatch({
    plan,
    digest: plan.digest,
    runSource: (target) => observationFromPilotReport(report, target),
  });
  const summary = summarizeReviewBatch({ plan, state });
  assert.equal(summary.summary.qualified, 1);
  const draft = YAML.parse(summary.drafts[0].yaml);
  validateRecord("journal", draft);
  const proof = draft.sources[0].verification.official;
  assert.equal(proof.zoteroVersion, "11.0");
  assert.equal(proof.platform, "Darwin");
  assert.equal(proof.verifiedAt, row.checkedAt);
  assert.match(proof.radar, /2/);
  assert.equal(summary.items[0].adaptation.recommendation, "defer");
  for (const changes of [
    { sampleUrl: sampleUrl + "4" },
    { sampleUrl: undefined },
    { first: 1 },
    { matched: false },
    { unreadPreserved: false },
    { stage: "match" },
    { sameTitlesAndLinks: undefined },
    { candidates: 1 },
    { candidates: 0 },
    { radar: { ...common, title: 1 } },
    { native: { ...row.native, authors: 3 } },
    { native: { ...row.native, volume: undefined } },
  ]) {
    const mismatch = observationFromPilotReport(
      { ...report, feeds: [{ ...row, ...changes }] },
      item,
    );
    assert.equal(
      evaluateReviewItem(item, mismatch).qualified,
      false,
      JSON.stringify(changes),
    );
  }
  for (const changes of [
    { mode: "--replay" },
    { complete: false },
    { feeds: [row, row] },
    { feeds: [{ ...row, id: "other" }] },
    { feeds: [{ ...row, feedUrl: feedUrl + "/changed" }] },
  ])
    assert.throws(() =>
      observationFromPilotReport({ ...report, ...changes }, item),
    );
  const changed = global.structuredClone(plan);
  changed.items[0].url += "/changed";
  assert.throws(
    () => summarizeReviewBatch({ plan: changed, state }),
    /modified/,
  );
});
