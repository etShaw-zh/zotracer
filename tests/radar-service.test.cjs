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
    feeds: [{ libraryId: 7, name: "Feed" }],
    failed: new Set(),
    papers: [paper(1)],
    library: [],
    excluded: "",
    requests: [],
    usage: [],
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
        readSubscriptionSources: async () => ({
          sources: state.feeds,
          issues: [],
        }),
      },
      "./collectionScope": {
        excludedItemKeys: async () => state.excluded,
        filterMembers: (library) => library,
      },
      "./radarSources": {
        scanRadarSources: async (sources, cursors) => {
          state.scans++;
          state.cursors.push(cursors[7]);
          const ids = sources.map((s) => s.libraryId);
          const successful = ids.filter((id) => !state.failed.has(id));
          return {
            scanned: successful.length,
            candidates: state.papers.filter((p) =>
              successful.includes(p.libraryId),
            ),
            library: state.library,
            cursors: Object.fromEntries(
              successful.map((id) => [id, state.now]),
            ),
            failed: ids.filter((id) => state.failed.has(id)),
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

for (const scope of ["all", "selected"]) {
  test(`adding a journal respects the ${scope} scope and only affects the next normal scan`, async (t) => {
    const { service, state, repo } = await fixture(t);
    const all = scope === "all";
    await service.configure({ ...daily, feedIds: all ? null : [7] });
    const original = await service.refresh();
    const settings = await repo.settings();
    state.feeds.push({ libraryId: 8, name: "New journal" });
    state.papers.push({ ...paper(2), libraryId: 8, sources: ["New journal"] });
    const selected = await service.selectedFeedIds();
    if (all) assert.equal(selected, null);
    else assert.deepEqual([...selected], [7]);
    assert.deepEqual(await repo.settings(), settings);
    assert.equal(state.scans, 1);
    assert.equal((await service.get(original.id)).feedCount, 1);
    assert.equal((await repo.context()).cursors[8], undefined);
    state.now += 1000;
    const updated = await service.refresh(true);
    assert.equal(updated.feedCount, all ? 2 : 1);
    assert.equal(
      updated.items.some((e) => e.paper.libraryId === 8),
      all,
    );
    assert.equal(updated.initialCursors[8], all ? 0 : undefined);
    assert.equal(
      (await repo.context()).cursors[8],
      all ? state.now : undefined,
    );
    assert.equal(state.requests.length, 0);
  });
}

test("reading the journal selection leaves the pending confirmation intact and the new paper out of the approved request", async (t) => {
  const { service, state, repo } = await fixture(t);
  await service.configure({ ...daily, mode: "confirm" });
  const issue = await service.refresh(true);
  const settings = await repo.settings();
  const original = await service.get(issue.id);
  const saves = [];
  repo.saveSettings = (s) => saves.push(s);
  state.feeds.push({ libraryId: 8, name: "New journal" });
  state.papers.push({ ...paper(2), title: "NEW JOURNAL ENTRY", libraryId: 8 });
  assert.equal(await service.selectedFeedIds(), null);
  assert.deepEqual(saves, []);
  assert.deepEqual(await repo.settings(), settings);
  assert.deepEqual(await service.get(issue.id), original);
  assert.equal(state.scans, 1);
  assert.equal(state.requests.length, 0);
  await service.confirm(issue.id, issue.preview.token);
  assert.equal(state.requests.length, 1);
  assert.doesNotMatch(JSON.stringify(state.requests), /NEW JOURNAL ENTRY/);
});

test("failed initial journal refresh preserves its cursor until recovery", async (t) => {
  const { service, state, repo } = await fixture(t);
  await service.configure(daily);
  state.feeds.push({ libraryId: 8, name: "New journal" });
  state.papers.push({ ...paper(2), libraryId: 8, sources: ["New journal"] });
  state.failed.add(8);
  const partial = await service.refresh();
  assert.deepEqual([...partial.failed], [8]);
  assert.deepEqual({ ...(await repo.context()).cursors }, { 7: state.now });
  state.failed.clear();
  state.now += 1000;
  const recovered = await service.refresh();
  assert.equal(recovered.initialCursors[8], 0);
  assert.equal(
    recovered.items.some((e) => e.paper.libraryId === 8),
    true,
  );
  assert.equal((await repo.context()).cursors[8], state.now);
});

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

test("a title correction across midnight keeps the previous issue and only recommends new arrivals", async (t) => {
  const { service, state, repo } = await fixture(t);
  state.now = +new Date(2026, 0, 5, 23, 55);
  const original = { ...paper(1), doi: "", addedAt: state.now - 15 * 60000 };
  state.papers = [original];
  await service.configure(daily);
  const first = await service.refresh();
  assert.equal(first.items[0].paper.key, original.key);
  const same = await service.refresh();
  assert.equal(same.id, first.id);
  assert.equal(same.items[0].id, first.items[0].id);

  state.now += 10 * 60000;
  state.papers = [
    { ...original, title: "Revised networks in the classroom" },
    { ...paper(2), doi: "", addedAt: state.now - 1000 },
  ];
  const next = await service.refresh();
  assert.equal(next.id, "daily-2026-01-06");
  assert.equal(next.initialCursors[7], first.createdAt);
  assert.ok(original.addedAt >= next.initialCursors[7] - 2 * 3600000);
  assert.equal(next.total, 2);
  assert.equal(next.eligible, 1);
  assert.deepEqual(
    Array.from(next.items, (e) => e.paper.key),
    ["KEY2"],
  );
  assert.deepEqual([...next.candidateIds], [next.items[0].id]);
  assert.equal((await repo.get(first.id)).items[0].paper.title, original.title);
  assert.equal((await repo.context()).cursors[7], state.now);
  assert.equal(state.requests.length, 0);
});

for (const [publisher, change] of [
  ["springer", "official first"],
  ["springer", "only official selected"],
  ["frontiers", "official first"],
  ["npj", "DOI removed"],
]) {
  test(
    "cross-day correction in " + publisher + " with " + change,
    async (t) => {
      const { pilotCases } = await import(
        "../services/feeds/fixtures/pilot.mjs"
      );
      const { expected } = pilotCases().find((c) => c.id === publisher);
      const { service, state, repo } = await fixture(t);
      state.now = +new Date(2026, 0, 5, 23, 55);
      const official = {
        ...paper(1),
        ...expected.official[0],
        addedAt: state.now - 60000,
      };
      state.papers = [official];
      if (expected.adapted) {
        state.feeds.push({ libraryId: 8, name: "Adapted" });
        state.papers.push({
          ...paper(2),
          ...expected.adapted[0],
          libraryId: 8,
          sources: ["Adapted"],
          addedAt: official.addedAt,
        });
      }
      const settings = { ...daily, pinned: [official.title] };
      await service.configure(settings);
      const first = await service.refresh();
      assert.equal(first.items.length, 1);
      const pick = first.items[0];
      assert.equal(pick.paper.sources.length, state.feeds.length);
      if (publisher === "springer") assert.equal(pick.paper.libraryId, 8);
      else assert.match(pick.id, /^doi:/);
      // All copies must remain available to a same-day regeneration.
      const same = await service.refresh();
      assert.deepEqual(
        Array.from(same.items, (e) => e.id),
        [pick.id],
      );

      state.now += 10 * 60000;
      const title = official.title + " revisited";
      state.papers[0] = { ...official, title, doi: "" };
      if (change === "only official selected") {
        state.papers[1] = { ...state.papers[1], title };
        await service.configure({ ...settings, feedIds: [7] });
      }
      const next = await service.refresh();
      assert.equal(next.id, "daily-2026-01-06");
      assert.equal(next.initialCursors[7], first.createdAt);
      assert.equal(next.total, change === "official first" ? 2 : 1);
      assert.equal(next.eligible, 0);
      assert.equal(next.items.length, 0);
      assert.equal(
        (await repo.get(first.id)).items[0].paper.title,
        official.title,
      );
    },
  );
}

for (const change of ["DOI lost", "official only", "official first"]) {
  test("same-day regeneration keeps one paper after " + change, async (t) => {
    const { service, state } = await fixture(t);
    const raw = { ...paper(1), doi: change === "DOI lost" ? paper(1).doi : "" };
    state.papers = [raw];
    if (!raw.doi) {
      state.feeds.push({ libraryId: 8, name: "Adapted" });
      state.papers.push({
        ...raw,
        itemId: 2,
        key: "COPY",
        libraryId: 8,
        sources: ["Adapted"],
        abstract: "The adapted edition has a longer abstract.",
      });
    }
    await service.configure(daily);
    const first = await service.refresh();
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0].paper.libraryId, raw.doi ? 7 : 8);
    state.papers[0] = { ...raw, doi: "", title: "Networks in new classrooms" };
    if (change === "official only")
      await service.configure({ ...daily, feedIds: [7] });
    for (let i = 0; i < 2; i++) {
      const run = await service.refresh();
      assert.equal(run.id, first.id);
      assert.equal(run.eligible, 1);
      assert.equal(run.items.length, 1);
      assert.deepEqual(
        [...run.items[0].paper.sources].sort(),
        change === "official first" ? ["Adapted", "Feed"] : ["Feed"],
      );
    }
    state.now += 86400000;
    assert.equal((await service.refresh()).eligible, 0);
  });
}

test("two known DOIs split a formerly merged pair on a same-day rescan", async (t) => {
  const { service, state } = await fixture(t);
  state.feeds.push({ libraryId: 8, name: "Adapted" });
  state.papers.push({
    ...paper(2),
    title: paper(1).title,
    doi: "",
    libraryId: 8,
  });
  await service.configure(daily);
  assert.equal((await service.refresh()).items.length, 1);
  state.papers[1].doi = "10.1234/another";
  assert.equal((await service.refresh()).items.length, 2);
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
  const profile = await service.profile();
  assert.equal(profile.representatives[0], "Old network observation");
  state.library = [];
  const run = await service.refresh(true);
  assert.doesNotMatch(run.preview.content, /Old network observation/);
  assert.equal(run.profile.representatives.length, 0);
});

test("rebuilding an issue after a feed failure cannot replay previously supplemented values", async (t) => {
  const { service, state } = await fixture(t);
  await service.configure(daily);
  state.papers[0].supplement = {
    fields: ["doi", "journal", "date"],
    verifiedAt: state.now,
    stale: false,
  };
  const original = await service.refresh();
  assert.ok(original.items[0].paper.supplement);
  state.feeds.push({ libraryId: 8, name: "Other journal" });
  state.failed.add(7);
  const refreshed = await service.refresh();
  const prior = refreshed.items.find((e) => e.paper.libraryId === 7);
  assert.equal(prior.paper.journal, "");
  assert.equal(prior.paper.date, "");
  assert.equal(prior.paper.doi, "");
  assert.ok(!prior.paper.supplement);
  assert.ok(original.items[0].paper.supplement);
});
