const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection, hash } = require("./helpers/sqlite.cjs");
const { initializeDatabase } = loadTS("src/modules/db/migration.ts");
const { RadarRepository } = loadTS("src/modules/db/radar.ts");
const { radarDefaults } = loadTS("src/modules/radarTypes.ts");
const { radarDue, radarSettings } = loadTS("src/modules/radarService.ts");

const target = {
  approvalVersion: 2,
  provider: "openai",
  model: "example",
  endpoint: "https://model.example/v1/chat/completions",
};
const monday = new Date(2026, 0, 5, 8, 30);
const daily = {
  ...radarDefaults,
  mode: "local",
  frequency: "daily",
  time: "08:30",
  pinned: ["networks"],
};
const weekdays = { ...daily, frequency: "weekdays" };

test("Radar catches up only the latest enabled local slot, skips weekends and never repeats it", () => {
  assert.equal(
    radarDue({ ...radarDefaults, frequency: "manual" }, "", monday),
    "",
  );
  assert.equal(radarDue(daily, "", monday), "2026-01-05");
  assert.equal(radarDue(daily, "2026-01-05", monday), "");
  const before = new Date(+monday - 1);
  assert.equal(radarDue(daily, "", before), "2026-01-04");
  assert.equal(radarDue(weekdays, "", before), "2026-01-02");
  assert.equal(radarDue(weekdays, "", new Date(2026, 0, 3, 12)), "2026-01-02");
  assert.equal(radarDue({ ...weekdays, enabledAt: +before }, "", before), "");
  assert.equal(
    radarDue({ ...daily, enabledAt: +monday + 1 }, "", new Date(+monday + 2)),
    "",
  );
});

test("Radar settings validate limits and sources, normalize terms, and bind approval to the exact destination", () => {
  const settings = (patch, approval = null) =>
    radarSettings(
      { ...daily, ...patch },
      radarDefaults,
      target,
      approval,
      +monday,
    );
  for (const bad of [
    { time: "24:00" },
    { time: "17:60" },
    { frequency: "hourly" },
    { mode: "always" },
    { days: 6 },
    { days: 91 },
    { limit: 0 },
    { limit: 11 },
    { aiLimit: 4 },
    { aiLimit: 19 },
    { aiLimit: 41 },
    { limit: 6 },
    { limit: 2.5 },
    { feedIds: [] },
    { feedIds: [-1] },
  ])
    assert.throws(() => settings(bad));
  for (const approval of [
    null,
    { ...target, approvalVersion: undefined },
    { ...target, provider: "other" },
    { ...target, endpoint: "https://other.example" },
    { ...target, model: "other" },
  ]) {
    assert.throws(() => settings({ mode: "auto" }, approval), /approval/);
  }
  const approved = settings(
    {
      mode: "auto",
      feedIds: [7, 3, 7],
      pinned: [" networks ", "", "networks"],
      apiKey: "PRIVATE",
    },
    target,
  );
  assert.equal(approved.approvedModel, target.model);
  assert.equal(approved.enabledAt, +monday);
  assert.deepEqual([...approved.feedIds], [3, 7]);
  assert.deepEqual([...approved.pinned], ["networks"]);
  assert.doesNotMatch(JSON.stringify(approved), /PRIVATE/);
  const local = radarSettings(
    { ...approved, mode: "local" },
    approved,
    target,
    null,
    +monday + 1,
  );
  assert.equal(local.enabledAt, +monday);
  assert.equal(local.approvedEndpoint, "");
  assert.equal(
    radarSettings({ ...local, time: "09:00" }, local, target, null, +monday + 1)
      .enabledAt,
    +monday + 1,
  );
});

function paper(itemId) {
  return {
    itemId,
    libraryId: 7,
    key: "KEY" + itemId,
    title: "Networks in classroom " + itemId,
    date: "2026",
    authors: ["PRIVATE"],
    journal: "Journal of Education",
    abstract: "Practice and feedback.",
    doi: "10.1111/school." + itemId,
    url: "",
    tags: [],
    collections: [],
    sources: ["Feed"],
    addedAt: +monday - 5000 + itemId,
  };
}

// Use the real repository against an in-memory database. Only Zotero, clock,
// RSS ingestion and the network are simulated.
async function fixture(t) {
  const db = new Connection();
  await initializeDatabase(db);
  const repo = new RadarRepository(db);
  const state = {
    now: +monday - 1000,
    target: { ...target },
    papers: [paper(1)],
    library: [],
    excluded: "",
    requests: [],
    usage: [],
    feeds: 0,
    scans: 0,
    cursors: [],
    reply: JSON.stringify({
      overview: "Peer engagement",
      watch: [],
      priority: [
        { id: 1, summary: "Practice", why: "Networks", focus: "Feedback" },
      ],
    }),
  };
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [state.now]));
    }
    static now() {
      return state.now;
    }
  }
  const { RadarService } = loadTS("src/modules/radarService.ts", {
    URL,
    Date: Clock,
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
    Zotero: {
      Utilities: { Internal: { md5: hash } },
      locale: "en-US",
      Libraries: { userLibraryID: 1 },
      Prefs: {
        get(key) {
          return key.endsWith(".aiConfiguration")
            ? JSON.stringify(state.target)
            : "auto";
        },
      },
      HTTP: {
        async request(method, url, options) {
          state.requests.push({ method, url, body: JSON.parse(options.body) });
          return {
            status: 200,
            response: {
              choices: [
                {
                  message: {
                    content:
                      typeof state.reply === "function"
                        ? state.reply(state.requests.at(-1))
                        : state.reply,
                  },
                },
              ],
            },
          };
        },
      },
    },
    __imports: {
      "./subscriptions": {
        readSubscriptionSources: async () => {
          state.feeds++;
          return { sources: [{ libraryId: 7, name: "Feed" }], issues: [] };
        },
      },
      "./collectionScope": {
        excludedItemKeys: async () => state.excluded,
        filterMembers: (library, excluded) =>
          library.filter((p) => !excluded.includes(":key:" + p.key + '"')),
      },
      "./radarSources": {
        scanRadarSources: async (sources, cursors) => {
          state.scans++;
          state.cursors.push(cursors[7]);
          return {
            scanned: sources.length,
            candidates: state.papers,
            library: state.library,
            cursors: { 7: state.now },
            failed: [],
          };
        },
      },
    },
  });
  const service = new RadarService(
    (work) => work(repo),
    {
      getAIKey: async () => "PRIVATE",
      recordAIUsage: async (event) => state.usage.push(event),
    },
    () => {},
  );
  t.after(async () => {
    service.stop();
    await db.closeDatabase();
  });
  return { service, state, repo };
}

test("Manual and scheduled scans merge the same local day's issue and exclude dismissed papers", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure(daily);
  const first = await service.refresh();
  assert.equal(first.id, "daily-2026-01-05");
  assert.equal(first.aiStatus, "local");
  await assert.rejects(service.prepare(first.id), /unavailable/);
  await assert.rejects(service.confirm(first.id, 1), /approval/);
  state.papers = [paper(2)];
  state.now = +monday;
  await service.tick();
  await service.tick();
  assert.equal(state.scans, 2);
  assert.equal((await service.list(0))[0].unread, true);
  await service.markRead(first.id);
  assert.equal((await service.list(0))[0].unread, false);
  assert.deepEqual(
    Array.from(
      (await service.get(first.id)).items,
      (e) => e.paper.itemId,
    ).sort(),
    [1, 2],
  );
  await service.feedback(first.id, first.items[0].id, "dismiss");
  state.papers = [paper(1), paper(3)];
  const updated = await service.refresh();
  assert.deepEqual(
    Array.from(updated.items, (e) => e.paper.itemId).sort(),
    [2, 3],
  );
  assert.equal((await service.list(0)).length, 1);
  assert.equal(state.requests.length, 0);
});

test("Confirmation sends exactly the preview once and refuses a changed target or candidate list", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, mode: "confirm" });
  const { id, aiStatus } = await service.refresh();
  assert.equal(aiStatus, "pending");
  const initial = await service.prepare(id);
  state.target.model = "different";
  await assert.rejects(service.confirm(id, initial.token), /approval/);
  state.target.model = target.model;
  const stale = await service.prepare(id);
  state.papers = [paper(2)];
  await service.refresh();
  await assert.rejects(service.confirm(id, stale.token), /approval/);
  const preview = await service.prepare(id);
  assert.equal(state.requests.length, 0);
  const result = await service.confirm(id, preview.token);
  assert.equal(result.aiStatus, "done");
  assert.equal((await service.get(id)).items[0].ai.focus, "Feedback");
  await assert.rejects(service.confirm(id, preview.token), /approval/);
  assert.equal(state.requests.length, 1);
  const request = state.requests[0];
  assert.equal(request.url, target.endpoint);
  assert.equal(request.body.messages[1].content, preview.content);
  assert.doesNotMatch(JSON.stringify([request, state.usage]), /PRIVATE/);
  assert.deepEqual(
    state.usage.map((e) => e.phase),
    ["start", "finish"],
  );
});

test("Auto needs fresh scope approval and never sends to a changed destination", async (t) => {
  const { service, state } = await fixture(t);
  const auto = { ...daily, mode: "auto" };
  await assert.rejects(service.configure(auto), /approval/);
  await service.configure(auto, target);
  assert.equal((await service.refresh()).aiStatus, "done");
  assert.equal(state.requests.length, 1);
  state.target.endpoint = "https://new.example/v1/chat/completions";
  state.now = +monday;
  await service.tick();
  const status = await service.overview();
  assert.equal(status.approvalNeeded, true);
  assert.equal(status.history[0].aiStatus, "approval");
  assert.equal(status.history[0].count, 1);
  assert.equal(state.requests.length, 1);
});

test("A failed automatic analysis retains local results without retrying the same slot", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, mode: "auto" }, target);
  state.now = +monday;
  state.reply = "not json";
  await service.tick();
  await service.tick();
  const [issue] = await service.list(0);
  assert.equal(issue.aiStatus, "failed");
  assert.equal((await service.get(issue.id)).items[0].paper.itemId, 1);
  assert.equal(state.requests.length, 1);
});

test("An approved scheduled request runs once, even across an unchanged refresh and deletion", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, mode: "auto" }, target);
  state.now = +monday;
  await service.tick();
  const [issue] = await service.list(0);
  assert.equal(issue.aiStatus, "done");
  const sameDay = await service.refresh();
  assert.equal(sameDay.id, issue.id);
  assert.equal(sameDay.items[0].ai.summary, "Practice");
  await service.remove(issue.id);
  await service.tick();
  assert.equal((await service.list(0)).length, 0);
  assert.equal(state.requests.length, 1);
});

test("Changing interests rescans the first window of the day, then advances on the next date", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, pinned: ["astronomy"] });
  const empty = await service.refresh();
  assert.equal(empty.items.length, 0);
  await service.configure(daily);
  const filled = await service.refresh();
  assert.equal(empty.id, filled.id);
  assert.equal(filled.items.length, 1);
  state.now += 86400000;
  const next = await service.refresh();
  assert.notEqual(next.id, filled.id);
  assert.equal(next.items.length, 0);
  assert.deepEqual(state.cursors, [0, 0, filled.createdAt]);
});

test("Changing the model, pinned topics or abstract invalidates a same-day guide", async (t) => {
  const { service, state } = await fixture(t);
  const options = { ...daily, mode: "confirm" };
  await service.configure(options);
  const { id } = await service.refresh();
  const analyze = async () => {
    const preview = await service.prepare(id);
    await service.confirm(id, preview.token);
  };
  await analyze();
  state.papers[0].abstract = "Revised abstract under the same DOI.";
  assert.equal((await service.refresh()).aiStatus, "pending");
  await analyze();
  state.target.model = "another";
  assert.equal((await service.refresh()).aiStatus, "pending");
  await analyze();
  await service.configure({ ...options, pinned: ["classroom"] });
  const refreshed = await service.refresh();
  assert.equal(refreshed.aiStatus, "pending");
  assert.equal(refreshed.items[0].ai, undefined);
  assert.equal(state.requests.length, 3);
});

test("Dismissing a paper invalidates an open preview and removes it from model input", async (t) => {
  const { service, state } = await fixture(t);
  state.papers = [paper(1), paper(2)];
  await service.configure({ ...daily, mode: "confirm" });
  const run = await service.refresh();
  const preview = await service.prepare(run.id);
  const dismissed = run.items[0];
  await service.feedback(run.id, dismissed.id, "dismiss");
  await assert.rejects(service.confirm(run.id, preview.token), /approval/);
  const next = await service.prepare(run.id);
  const { papers } = JSON.parse(next.content);
  assert.equal(papers.length, 1);
  assert.notEqual(papers[0].title, dismissed.paper.title);
  const result = await service.confirm(run.id, next.token);
  assert.equal(result.items[0].id, run.items[1].id);
  assert.equal(state.requests.length, 1);
});

test("A fresh install waits for first use, defaults to a daily preview and never sends an old single-call authorization", async (t) => {
  const { service, state, repo } = await fixture(t);
  await service.tick();
  assert.equal(state.scans, 0);
  assert.equal((await service.refresh()).aiStatus, "pending");
  const options = await service.overview();
  assert.equal(options.settings.enabledAt, state.now);
  assert.equal(options.settings.frequency, "daily");
  assert.equal(options.settings.mode, "confirm");
  assert.equal(options.target.approvalVersion, 2);
  await repo.saveSettings({
    ...options.settings,
    mode: "auto",
    approvedProvider: target.provider,
    approvedEndpoint: target.endpoint,
    approvedModel: target.model,
    approvalVersion: 0,
    aiLimit: 12,
    limit: 10,
  });
  const migrated = await service.overview();
  assert.equal(migrated.approvalNeeded, true);
  assert.equal(migrated.settings.limit, 5);
  assert.equal(migrated.settings.aiLimit, 30);
  await service.configure({
    ...migrated.settings,
    profileEdits: { core: ["online discourse"] },
  });
  assert.equal((await service.refresh()).aiStatus, "approval");
  assert.equal(state.requests.length, 0);
  await service.configure(migrated.settings, options.target);
  assert.equal((await service.refresh()).aiStatus, "done");
  assert.equal(state.requests.length, 1);
});

test("A standalone profile works without subscriptions or a model and cannot opt in to a schedule", async (t) => {
  const { service, state, repo } = await fixture(t);
  state.target = null;
  repo.context = () =>
    assert.fail("a profile does not need issue histories or feed cursors");
  const initial = await service.profileOverview();
  assert.equal(initial.profile.updatedAt, state.now);
  assert.equal(initial.settings.profileCache.profile.updatedAt, state.now);
  const draft = {
    ...initial.settings,
    days: 14,
    pinned: [" networks ", "networks"],
    muted: ["astronomy"],
    profileEdits: { core: [" learning "], methods: [], other: "PRIVATE" },
    enabledAt: state.now,
    mode: "auto",
    approvedEndpoint: target.endpoint,
    approvalVersion: 2,
    feedIds: [7],
    time: "16:00",
  };
  const saved = await service.saveProfile(draft);
  assert.equal(saved.enabledAt, 0);
  assert.equal(saved.time, radarDefaults.time);
  assert.equal(saved.feedIds, null);
  assert.equal(saved.mode, "confirm");
  assert.equal(saved.approvedEndpoint, "");
  assert.equal(saved.approvalVersion, 0);
  assert.deepEqual(Array.from(saved.pinned), ["networks"]);
  assert.equal(saved.muted[0], "astronomy");
  assert.equal(saved.profileEdits.core[0], "learning");
  assert.equal(saved.profileEdits.methods.length, 0);
  assert.doesNotMatch(JSON.stringify(saved), /PRIVATE/);
  await assert.rejects(service.saveProfile({ ...draft, days: 91 }), /settings/);
  state.now += 86400000;
  await service.tick();
  const updated = await service.profileOverview();
  assert.equal(updated.profile.updatedAt, state.now);
  assert.equal(updated.settings.days, 14);
  assert.equal(updated.settings.enabledAt, 0);
  assert.equal(updated.settings.profileEdits.core[0], "learning");
  assert.equal(state.scans, 2);
  assert.equal(state.feeds, 0);
  assert.equal(state.requests.length, 0);
});

test("Independent profile and schedule drafts preserve each other's latest saved fields and approval", async (t) => {
  const { service, state } = await fixture(t);
  const old = (await service.profileOverview()).settings;
  const auto = await service.configureSchedule(
    {
      ...old,
      mode: "auto",
      frequency: "weekdays",
      time: "18:30",
      feedIds: [7],
    },
    target,
  );
  state.now += 10000;
  state.target.model = "changed";
  const edited = await service.saveProfile({
    ...old,
    days: 7,
    pinned: ["classroom"],
    profileEdits: { core: ["education"] },
  });
  assert.equal(edited.enabledAt, auto.enabledAt);
  assert.equal(edited.mode, "auto");
  assert.equal(edited.time, "18:30");
  assert.equal(edited.frequency, "weekdays");
  assert.equal(edited.feedIds[0], 7);
  assert.equal(edited.approvedModel, target.model);
  assert.equal((await service.overview()).approvalNeeded, true);
  const scheduled = await service.configureSchedule({
    ...auto,
    mode: "local",
    limit: 1,
  });
  assert.equal(scheduled.limit, 1);
  assert.equal(scheduled.days, 7);
  assert.equal(scheduled.pinned[0], "classroom");
  assert.equal(scheduled.profileEdits.core[0], "education");
  assert.equal(state.requests.length, 0);
});

test("Saving a research profile invalidates an open AI preview until the new fields are reviewed", async (t) => {
  const { service, state } = await fixture(t);
  const { id, preview } = await service.refresh(true);
  await service.saveProfile({
    days: 30,
    pinned: [],
    muted: [],
    profileEdits: { methods: ["network analysis"] },
  });
  await assert.rejects(service.confirm(id, preview.token), /approval/);
  const next = await service.prepare(id);
  assert.deepEqual(JSON.parse(next.content).profile.methods, [
    "network analysis",
  ]);
  assert.equal(state.requests.length, 0);
});

test("Profile suggestions refresh weekly and on demand while edits, including explicit empty lists, take priority", async (t) => {
  const { service, state } = await fixture(t);
  const initial = await service.profile();
  assert.equal(initial.updatedAt, state.now);
  state.now += 6 * 86400000;
  assert.equal((await service.profile()).updatedAt, initial.updatedAt);
  assert.equal(state.scans, 1);
  const profileEdits = {
    core: ["  social learning  "],
    recent: [],
    methods: ["network analysis"],
    representatives: ["One, two, three"],
    other: "PRIVATE",
  };
  const config = await service.configure({
    ...daily,
    mode: "confirm",
    profileEdits,
  });
  assert.deepEqual(Array.from(config.profileEdits.core), ["social learning"]);
  assert.equal(config.profileEdits.other, undefined);
  const next = await service.profile(true);
  assert.equal(next.updatedAt, state.now);
  state.now += 7 * 86400000;
  const run = await service.refresh();
  assert.equal(run.profile.updatedAt, state.now);
  assert.equal(run.profile.recent.length, 0);
  assert.equal(run.profile.core[0], "social learning");
  const dto = await service.prepare(run.id);
  const sent = JSON.parse(dto.content);
  assert.deepEqual(sent.profile.methods, ["network analysis"]);
  assert.deepEqual(sent.profile.representatives, ["One, two, three"]);
  assert.doesNotMatch(dto.content, /PRIVATE|KEY1|updatedAt/);
  await service.configure({ ...config, profileEdits: {} });
  await assert.rejects(service.confirm(run.id, dto.token), /approval/);
  const reset = JSON.parse((await service.prepare(run.id)).content);
  assert.equal(reset.profile.representatives.length, 0);
  assert.equal(state.requests.length, 0);
});

test("No local hits still allows AI to choose from the whole issue, and unchanged rescans reuse that choice", async (t) => {
  const { service, state } = await fixture(t);
  state.papers = Array.from({ length: 95 }, (_, i) => paper(i + 1));
  const options = { ...daily, mode: "confirm", pinned: ["教育学"] };
  await service.configure(options);
  const run = await service.refresh();
  assert.equal(run.items.length, 0);
  assert.equal(run.candidateIds.length, 95);
  assert.equal(run.aiStatus, "pending");
  const preview = await service.prepare(run.id);
  assert.equal(preview.requests, 3);
  assert.equal(JSON.parse(preview.content).papers.length, 95);
  state.reply = (req) => {
    const { papers } = JSON.parse(req.body.messages[1].content);
    if (!("abstract" in papers[0]))
      return JSON.stringify({ scores: [{ id: papers.at(-1).id, score: 87 }] });
    assert.equal(papers.length, 2);
    return JSON.stringify({
      overview: "Two novel angles",
      methods: "Method note",
      actions: "Compare cohorts",
      priority: [],
      watch: [{ id: papers[1].id, topic: "Feedback", summary: "Try it" }],
    });
  };
  const ai = await service.confirm(run.id, preview.token);
  assert.equal(ai.digest.methods, "Method note");
  assert.equal(ai.items[0].topic, "Feedback");
  assert.equal((await service.refresh()).digest.actions, "Compare cohorts");
  assert.equal(state.usage.length, 6);
  assert.equal(state.requests.length, 3);
  assert.equal((await service.get(run.id)).items.length, 1);
  await service.configure({ ...options, profileEdits: { core: ["changed"] } });
  assert.equal((await service.refresh()).aiStatus, "pending");
});

test("Empty AI decisions stay empty and do not generate unread notifications or another request", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, mode: "auto" }, target);
  state.now = +monday;
  state.reply = JSON.stringify({
    priority: [],
    watch: [],
    overview: "Nothing directly relevant.",
  });
  await service.tick();
  const [issue] = await service.list(0);
  assert.equal(issue.aiStatus, "done");
  assert.equal(issue.count, 0);
  assert.equal(issue.unread, false);
  assert.equal((await service.refresh()).items.length, 0);
  assert.equal(state.requests.length, 1);
});

test("A change in collection exclusions or provider prevents transmission of the next batch", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, mode: "confirm" });
  state.papers = Array.from({ length: 90 }, (_, i) => paper(i + 1));
  const run = await service.refresh();
  const one = await service.prepare(run.id);
  state.excluded = '["library:1:key:EXCLUDED"]';
  await assert.rejects(service.confirm(run.id, one.token), /approval/);
  assert.equal(state.requests.length, 0);
  const two = await service.prepare(run.id);
  state.reply = () => {
    state.target.model = "changed-model";
    return '{"scores":[]}';
  };
  await assert.rejects(service.confirm(run.id, two.token), /approval/);
  assert.equal(state.requests.length, 1);
  assert.equal((await service.get(run.id)).aiStatus, "pending");
});

test("The first preview shares the original scan and deleting its issue revokes the pending send", async (t) => {
  const { service, state } = await fixture(t);
  const run = await service.refresh(true);
  assert.equal(state.scans, 1);
  assert.equal(JSON.parse(run.preview.content).papers.length, 1);
  assert.equal((await service.get(run.id)).preview, undefined);
  await service.remove(run.id);
  await assert.rejects(service.confirm(run.id, run.preview.token), /approval/);
  assert.equal(state.requests.length, 0);
});

test("The automatic profile drops deleted representative titles before sending another issue", async (t) => {
  const { service, state, repo } = await fixture(t);
  state.library = [
    { ...paper(42), libraryId: 1, title: "Old network observation" },
  ];
  repo.signals = async () => [
    {
      libraryId: 1,
      key: "KEY42",
      lastAt: state.now,
      notes: 2,
      comments: 1,
      opens: 3,
      days: 5,
      highlights: 7,
    },
  ];
  repo.profileActivity = async () =>
    (await repo.signals()).map((s) => ({
      ...s,
      activeDays: ["2026-01-05"],
      readingDays: ["2026-01-05"],
      agentDays: [],
      agentDetailDays: [],
      agentReads: 0,
      agentDetails: 0,
    }));
  const profile = await service.profile();
  assert.equal(profile.representatives[0], "Old network observation");
  assert.equal(
    (await repo.settings()).profileCache.profile.representatives[0],
    "Old network observation",
  );
  state.library = [];
  const run = await service.refresh(true);
  assert.doesNotMatch(run.preview.content, /Old network observation/);
  assert.equal(run.profile.representatives.length, 0);
  assert.equal((await service.profileOverview()).evidence.summary.papers, 0);
});

test("profile rebuilds from local page turns after restart and keeps daily bonuses out of Radar", async (t) => {
  const { service, state, repo } = await fixture(t);
  await service.configure({ ...daily, mode: "confirm" });
  state.library = ["AI", "CSCL"].map((title, i) => ({
    ...paper(50 + i),
    libraryId: 1,
    title,
  }));
  const date = "2026-01-03";
  const rows = state.library.map(({ key }) => ({
    key,
    libraryId: 1,
    lastAt: +new Date(2026, 0, 3, 11),
    notes: 0,
    highlights: 0,
    comments: 0,
    days: 1,
    opens: 1,
    activeDays: [date],
    readingDays: [date],
    agentDays: [],
    agentDetailDays: [],
    agentReads: 0,
    agentDetails: 0,
  }));
  repo.profileActivity = async () => rows;
  assert.equal((await service.profile()).representatives[0], "AI");
  service.stop();
  rows[1].pageTurnUnitsByDay = { [date]: 5 };
  service.start();
  const next = await service.profileOverview();
  assert.equal(next.refreshed, true);
  assert.equal(next.profile.representatives[0], "CSCL");
  const run = await service.refresh(true);
  assert.doesNotMatch(
    JSON.stringify([next, run.preview.content, await service.get(run.id)]),
    /pageTurn|readingDays|2026-01-03/,
  );
  assert.equal(state.requests.length, 0);
});

test("Radar displays the next regular local slot without enabling or running a scan", () => {
  const { nextRadarRun } = loadTS("src/modules/radarService.ts");
  const enabled = { ...daily, enabledAt: +monday - 60000 };
  assert.equal(nextRadarRun(daily, monday), null);
  assert.equal(nextRadarRun({ ...enabled, frequency: "manual" }, monday), null);
  assert.equal(nextRadarRun(enabled, new Date(+monday - 1000)), +monday);
  assert.equal(nextRadarRun(enabled, monday), +new Date(2026, 0, 6, 8, 30));
  assert.equal(
    nextRadarRun(
      { ...enabled, frequency: "weekdays" },
      new Date(2026, 0, 9, 8, 31),
    ),
    +new Date(2026, 0, 12, 8, 30),
  );
});

test("Agent-supported interests reach the same local ranking and AI profile without disclosing activities", async (t) => {
  const { service, state, repo } = await fixture(t);
  await service.configure({ ...daily, mode: "confirm" });
  const local = {
    ...paper(55),
    libraryId: 1,
    title: "Computer-supported collaborative learning in classrooms",
  };
  state.library = [local];
  state.papers = [{ ...paper(1), title: "CSCL in different contexts" }];
  const run = await service.refresh(true);
  const before = run.preview.content;
  const oldCache = JSON.stringify((await repo.settings()).profileCache);
  const ranking = JSON.stringify(run.shortlist);
  repo.profileActivity = async () => [
    {
      key: local.key,
      libraryId: 1,
      days: 0,
      opens: 0,
      lastAt: 0,
      notes: 0,
      comments: 0,
      highlights: 0,
      activeDays: [],
      readingDays: [],
      agentDays: ["2026-01-02", "2026-01-04"],
      agentReads: 5,
      agentDetails: 0,
      agentDetailDays: [],
    },
  ];
  const beforeScan = await service.profileOverview();
  assert.equal(beforeScan.evidence.summary.agents, 0);
  const next = await service.refresh(true);
  const localView = await service.profileOverview();
  assert.equal(localView.evidence.summary.agents, 5);
  assert.equal(localView.refreshed, false);
  assert.ok(localView.profile.emerging.includes("CSCL"));
  assert.notEqual(
    JSON.stringify((await repo.settings()).profileCache),
    oldCache,
  );
  assert.notEqual(JSON.stringify(next.shortlist), ranking);
  assert.equal(next.shortlist[0].tier, "watch");
  assert.equal(next.shortlist[0].reasons[0].kind, "emerging");
  assert.notEqual(next.preview.content, before);
  assert.deepEqual(JSON.parse(next.preview.content).profile.emerging, ["CSCL"]);
  assert.deepEqual(JSON.parse(next.preview.content).profile.representatives, [
    local.title,
  ]);
  assert.doesNotMatch(
    next.preview.content,
    /agentReads|evidence|agentDays|agents|ranking|reasons|2026-01-02/,
  );
  assert.doesNotMatch(
    JSON.stringify(await service.get(next.id)),
    /agentReads|evidence|agentDays|"ranking"/,
  );
  assert.equal((await service.prepare(run.id)).content, next.preview.content);
  assert.equal(state.requests.length, 0);
});
test("an excluded item cannot return through its marked-useful feed copy", async (t) => {
  const { service, state, repo } = await fixture(t);
  const seen = { ...paper(42), title: "AI" };
  state.library = [{ ...seen, libraryId: 1 }];
  repo.profileFeedback = async () => [{ paper: seen, at: state.now }];
  assert.equal((await service.profileOverview()).evidence.summary.papers, 1);
  state.excluded = '["library:1:key:KEY42"]';
  const hidden = await service.profileOverview();
  assert.equal(hidden.evidence.summary.papers, 0);
  assert.equal(hidden.profile.recent.length, 0);
});

test("a useful vote for an excluded RSS copy cannot influence suggestions, matches or AI after a scope change", async (t) => {
  const { service, state, repo } = await fixture(t);
  await service.configure({ ...daily, pinned: [], mode: "confirm" });
  const original = {
    ...paper(77),
    title: "Adolescent friendship in virtual classrooms",
  };
  state.papers = [original];
  const first = await service.refresh();
  await service.feedback(first.id, first.items[0].id, "more");
  const liked = await service.profileOverview();
  assert.equal(liked.evidence.summary.feedback, 1);
  state.now += 86400000;
  state.library = [{ ...original, itemId: 541, libraryId: 1, key: "SAVED" }];
  state.excluded = '["library:1:key:SAVED"]';
  state.papers = [
    { ...paper(88), title: "Adolescent friendship across cultures" },
  ];
  const run = await service.refresh(true);
  const settings = await repo.settings();
  const view = await service.profileOverview();
  assert.equal(view.evidence.summary.papers, 0);
  assert.equal(run.items[0].tier, "explore");
  assert.equal(run.items[0].reasons.length, 0);
  assert.doesNotMatch(
    JSON.stringify([
      settings.profileCache,
      JSON.parse(run.preview.content).profile,
    ]),
    /adolescent|virtual/i,
  );
  assert.equal(state.requests.length, 0);
});

test("less hides only the original, downranks related work, and invalidates an open preview even on same-day rescans", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({
    ...daily,
    pinned: [],
    mode: "confirm",
    profileEdits: { core: ["同伴互评", "teaching interaction"] },
  });
  state.papers = [
    { ...paper(1), title: "Peer assessment in classrooms" },
    { ...paper(2), title: "同伴互评与学习动机" },
    { ...paper(3), title: "Teaching interaction in primary schools" },
  ];
  const first = await service.refresh(true);
  const original = first.items.find((e) => e.paper.itemId === 1);
  await service.feedback(first.id, original.id, "less");
  await assert.rejects(
    service.confirm(first.id, first.preview.token),
    /approval/,
  );
  const { papers } = JSON.parse((await service.prepare(first.id)).content);
  assert.equal(papers.length, 2);
  assert.ok(papers.every((p) => p.title !== original.paper.title));
  const view = await service.profileOverview();
  assert.equal(view.evidence.summary.feedback, 0);
  const next = await service.refresh(true);
  assert.equal(next.items[0].paper.itemId, 3);
  assert.equal(next.items[1].tier, "watch");
  assert.doesNotMatch(
    next.preview.content,
    /"(reduced|ranking|feedback|_radarSimilar)":/,
  );
  assert.equal(state.requests.length, 0);
});

test("reopening a pending issue does not resurrect an arrival picked on a later day", async (t) => {
  const { service, state } = await fixture(t);
  state.papers = [
    { ...paper(1), title: "Networks on Monday" },
    { ...paper(2), title: "Networks on Tuesday" },
  ];
  await service.configure({ ...daily, mode: "confirm", limit: 1 });
  const first = await service.refresh();
  assert.equal(first.items.length, 1);
  assert.equal(first.candidateIds.length, 2);
  state.now += 86400000;
  const next = await service.refresh();
  assert.equal(next.items.length, 1);
  const preview = await service.prepare(first.id);
  assert.deepEqual(
    JSON.parse(preview.content).papers.map((p) => p.title),
    [first.items[0].paper.title],
  );
  assert.equal(state.requests.length, 0);
});

test("an edited list keeps the original draft but an excluded title never enters ranking or AI", async (t) => {
  const { service, state, repo } = await fixture(t);
  state.library = [
    { ...paper(44), libraryId: 1, title: "Learning analytics for teachers" },
  ];
  state.excluded = '["library:1:key:KEY44"]';
  state.papers = [
    { ...paper(1), title: "Learning analytics in the classroom" },
  ];
  const representatives = ["Learning analytics for teachers", "Personal title"];
  await service.configure({
    ...daily,
    pinned: [],
    mode: "confirm",
    profileEdits: { representatives },
  });
  const result = await service.refresh(true);
  assert.deepEqual(JSON.parse(result.preview.content).profile.representatives, [
    "Personal title",
  ]);
  assert.equal(result.items.length, 0);
  assert.deepEqual(
    Array.from((await repo.settings()).profileEdits.representatives),
    representatives,
  );
  assert.equal(state.requests.length, 0);
});

test("a bilingual pinned match in an abstract survives the screening boundary from end to end", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure({ ...daily, mode: "confirm", pinned: ["SAOM"] });
  state.papers = Array.from({ length: 31 }, (_, i) => paper(i + 1));
  const picked = state.papers[27];
  picked.title = "Classroom friendships";
  picked.abstract =
    "A longitudinal study using stochastic actor-oriented models to measure change.";
  const run = await service.refresh(true);
  assert.equal(run.items[0].paper.itemId, picked.itemId);
  const preview = JSON.parse(run.preview.content);
  const reviewed = [];
  state.reply = ({ body }) => {
    const message = body.messages[1].content;
    assert.doesNotMatch(
      message,
      /reduced|ranking|reasons|agentReads|agentActions|agentDays/,
    );
    const { papers } = JSON.parse(message);
    reviewed.push(papers);
    if (!("abstract" in papers[0])) return '{"scores":[]}';
    return JSON.stringify({
      priority: [
        { id: papers[0].id, summary: "Study", why: "Method", focus: "Design" },
      ],
      watch: [],
    });
  };
  const report = await service.confirm(run.id, run.preview.token);
  assert.deepEqual(
    reviewed.map((p) => p.length),
    [31, 1],
  );
  assert.deepEqual(
    reviewed[1][0],
    preview.papers.find((p) => p.title === picked.title),
  );
  assert.equal(report.items[0].reasons[0].kind, "pinned");
  assert.equal(report.items[0].paper.itemId, picked.itemId);
  assert.equal(report.items[0].ranking, undefined);
});
