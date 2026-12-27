const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let l10n;
let dashboardModel;
let api;
before(async () => {
  l10n = (await import("../src/dashboard/l10n.mjs")).default;
  dashboardModel = (await import("../src/dashboard/model.mjs")).default;
  api = (await import("../src/dashboard/radar.mjs")).default;
});
class Element {
  constructor(tag, text = "") {
    this.tag = tag;
    this.textContent = text;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.value = "";
    this.scrollTop = 0;
  }
  append(...nodes) {
    for (const node of nodes)
      if (node instanceof Element)
        Object.defineProperty(node, "parentElement", {
          value: this,
          configurable: true,
        });
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  setAttribute(k, v) {
    this.attributes[k] = v;
  }
  getAttribute(k) {
    return this.attributes[k];
  }
  addEventListener(k, fn) {
    this.listeners[k] = fn;
  }
  contains(node) {
    return this.all().includes(node);
  }
  querySelectorAll(selector) {
    if (selector.startsWith("#")) {
      const id = selector.slice(1);
      return this.all().filter((n) => n.id === id);
    }
    if (selector.startsWith(".")) {
      const cls = selector.slice(1);
      return this.all().filter((n) =>
        String(n.className || "")
          .split(/\s+/)
          .includes(cls),
      );
    }
    if (selector === "[id]") {
      return this.all().filter((n) => Boolean(n.id));
    }
    return [];
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  all() {
    return [
      this,
      ...this.children.filter((c) => c?.all).flatMap((c) => c.all()),
    ];
  }
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
function setup({ radar, launchURL } = {}) {
  const hosts = new Map([
    ["discovery-insights", new Element("div")],
    ["discovery-toolbar", new Element("div")],
    ["discovery-profile", new Element("div")],
    ["profile-toolbar", new Element("div")],
  ]);
  const listeners = {};
  const timers = new Set();
  const requests = [];
  const ui = {
    view: "insights",
    switchView(view) {
      if (this.view === "insights") this.suspendRadar(view);
      if (this.view === "profile") this.suspendProfile();
      this.view = view;
      return view === "profile" ? this.renderProfile() : this.renderRadar();
    },
    byId: (id) => hosts.get(id),
    node: (tag, cls, text) =>
      Object.assign(new Element(tag, text), { className: cls }),
    number: String,
    icon: (name) => new Element("svg", name),
    model: dashboardModel,
    manager: { radar },
  };
  const zotero = {
    HTTP: { request: async (...args) => requests.push(args) },
    launchURL,
  };
  api.attach(ui, zotero, {
    addEventListener: (k, fn) => (listeners[k] = fn),
    setTimeout(callback) {
      timers.add(callback);
      return callback;
    },
    clearTimeout: (callback) => timers.delete(callback),
  });
  const tick = async () => {
    for (const callback of [...timers]) {
      timers.delete(callback);
      callback();
    }
    await flush();
  };
  return { ui, hosts, listeners, requests, tick };
}
const all = (f) => [...f.hosts.values()].flatMap((h) => h.all());
const find = (f, id) => all(f).find((n) => n.id === id);

function radarFixture(count = 3) {
  const opened = [];
  const marked = [];
  const votes = [];
  const runs = Array.from({ length: count }, (_, i) => {
    const date = new Date(2026, 11, 18 - i, 8, 30);
    const day = dashboardModel.dayKey(date);
    const createdAt = date.getTime();
    const entry = {
      id: "rss:21:KEY" + i,
      paper: {
        libraryId: 21,
        key: "KEY" + i,
        itemId: 100 + i,
        title: "Research on peer feedback " + i,
        authors: ["Li Chen"],
        journal: "Journal of Learning",
        sources: ["Learning feed"],
        abstract: "A comparison of three peer feedback methods.",
        url: i === 1 ? "javascript:void(0)" : "https://example.test/p/" + i,
        doi: "",
        date: day,
        addedAt: createdAt,
        tags: [],
        collections: [],
      },
      matches: ["peer feedback"],
      references: [],
      tier: "priority",
    };
    return {
      id: "daily-" + day,
      day,
      createdAt,
      scheduled: true,
      feedCount: 1,
      total: 4,
      eligible: 2,
      failed: [],
      profile: { core: ["peer feedback"], recent: [], emerging: [] },
      shortlist: [entry],
      items: [entry],
      aiStatus: "local",
    };
  });
  const list = async (offset = 0) =>
    runs
      .slice(offset, offset + 30)
      .map(({ id, day, createdAt, total, aiStatus, items }) => ({
        id,
        day,
        createdAt,
        total,
        aiStatus,
        count: items.length,
        unread: !marked.includes(id),
      }));
  const settings = {
    frequency: "daily",
    time: "08:30",
    mode: "local",
    notify: true,
    feedIds: null,
    limit: 5,
    profileEdits: {},
    aiLimit: 30,
    days: 30,
    pinned: [],
    muted: [],
  };
  const radar = {
    list,
    profileOverview: async () => ({
      profile: runs[0]?.profile || {},
      settings,
    }),
    async overview() {
      return {
        history: await list(),
        settings: { ...settings },
        sources: [{ libraryId: 21, name: "Learning feed" }],
        issues: 0,
        feedback: {},
        busy: false,
      };
    },
    get: async (id) => runs.find((run) => run.id === id) || null,
    markRead: async (id) => {
      marked.push(id);
    },
    feedback: async (run, id, value) => {
      votes.push([run, id, value]);
    },
    url: (url) => (url.startsWith("https://") ? url : ""),
  };
  const f = setup({ radar, launchURL: (url) => opened.push(url) });
  const host = f.hosts.get("discovery-insights");
  const days = () =>
    host.querySelector(".radar-dates").querySelectorAll(".radar-day");
  const story = () =>
    host.querySelector(".radar-reader").querySelector(".radar-story");
  const button = (key) =>
    (f.ui.view === "profile"
      ? ["profile-toolbar", "discovery-profile"]
      : ["discovery-toolbar", "discovery-insights"]
    )
      .flatMap((id) => f.hosts.get(id).all())
      .find(
        (n) =>
          n.tag === "button" &&
          n.all().some((el) => el.textContent.includes(l10n.t(key))),
      );
  const shows = (text) =>
    story()
      .all()
      .some((el) => el.textContent === text);
  return Object.assign(f, {
    runs,
    marked,
    votes,
    opened,
    days,
    story,
    shows,
    button,
  });
}

test("radar reads just the selected issue and opens its paper only in the browser", async () => {
  const f = radarFixture();
  await f.ui.renderRadar();
  await flush();
  const [latest, previous] = f.runs;
  assert.deepEqual(f.marked, [latest.id]);
  assert.deepEqual(
    f.days().map((n) => n.getAttribute("data-day")),
    f.runs.map((r) => r.day),
  );
  const [today, yesterday] = f.days();
  assert.equal(yesterday.tag, "button");
  assert.match(today.getAttribute("aria-label"), /\bRead\b/);
  assert.match(yesterday.getAttribute("aria-label"), /\bUnread\b/);
  assert.ok(f.shows(latest.items[0].paper.title));
  const link = f.story().querySelector(".radar-title-link");
  assert.equal(link.title, l10n.t("radar-read"));
  assert.equal(f.story().querySelector(".radar-read"), null);
  assert.deepEqual(
    f
      .story()
      .all()
      .filter((n) => n.tag === "a"),
    [link],
  );
  assert.equal(link.tag, "a");
  assert.equal(link.getAttribute("href"), latest.items[0].paper.url);
  assert.deepEqual(f.opened, []);
  let prevented = false;
  await link.listeners.click({
    preventDefault() {
      prevented = true;
    },
  });
  assert.ok(prevented);
  assert.deepEqual(f.opened, [latest.items[0].paper.url]);

  await yesterday.listeners.click();
  await flush();
  assert.deepEqual(f.marked, [latest.id, previous.id]);
  assert.match(f.days()[1].getAttribute("aria-label"), /\bRead\b/);
  assert.match(f.days()[2].getAttribute("aria-label"), /\bUnread\b/);
  assert.ok(f.shows(previous.items[0].paper.title));
  assert.equal(f.story().querySelector(".radar-read"), null);
  assert.equal(f.story().querySelector(".radar-title-link"), null);
  assert.ok(f.shows(l10n.t("radar-no-link")));
  assert.equal(f.requests.length, 0);
});

test("the daily reader groups the whole issue, keeping order within a tier and omitting empty sections", async () => {
  const f = radarFixture();
  const run = f.runs[0];
  const entry = run.items[0];
  const pick = (id, tier) => ({
    ...entry,
    id,
    tier,
    paper: { ...entry.paper, title: id },
  });
  run.items = [
    pick("second tier", "watch"),
    pick("first", "priority"),
    pick("next", "priority"),
  ];
  await f.ui.renderRadar();
  const reader = f.hosts
    .get("discovery-insights")
    .querySelector(".radar-reader");
  assert.deepEqual(
    reader.querySelectorAll(".radar-section-title").map((e) => e.textContent),
    [l10n.t("radar-priority"), l10n.t("radar-watch")],
  );
  assert.deepEqual(
    reader.querySelectorAll(".radar-title-link").map((e) => e.textContent),
    ["first", "next", "second tier"],
  );
  assert.deepEqual(
    reader.querySelectorAll(".radar-index").map((e) => e.textContent),
    ["01", "02", "03"],
  );
  assert.equal(f.days().length, f.runs.length);
  assert.deepEqual(
    run.items.map((e) => e.id),
    ["second tier", "first", "next"],
  );
});

test("a local report shows a literal teaser, the full feed abstract and an honest title-only state", async () => {
  const f = radarFixture();
  const text = "这是订阅源的摘要。".repeat(28);
  f.runs[0].items[0].paper.abstract = text;
  f.runs[1].items[0].paper.abstract = "";
  await f.ui.renderRadar();
  const excerpt = f.story().querySelector(".radar-excerpt");
  assert.equal(excerpt.tag, "details");
  const teaser = excerpt.querySelector(".radar-teaser").children[0].textContent;
  assert.ok(
    teaser.length > 0 && teaser.length < text.length && text.startsWith(teaser),
  );
  assert.equal(excerpt.children[1].textContent, text);
  assert.equal(f.shows(l10n.t("radar-summary")), false);
  await f.days()[1].listeners.click();
  assert.ok(f.shows(l10n.t("radar-no-abstract")));
  assert.equal(f.story().querySelector(".radar-excerpt"), null);
  assert.equal(f.requests.length, 0);
});

test("the AI edition separates the guide from the original abstract and does not generate on open", async () => {
  const f = radarFixture();
  const run = f.runs[0];
  run.aiStatus = "done";
  run.model = "example";
  const item = run.items[0];
  item.ai = {
    why: "Topic overlap",
    summary: "Longitudinal data",
    focus: "Check the sample",
  };
  await f.ui.renderRadar();
  const lines = f.story().querySelectorAll(".radar-line");
  assert.deepEqual(
    lines.map((line) => line.children.map((n) => n.textContent)),
    [
      [l10n.t("radar-why"), item.ai.why],
      [l10n.t("radar-summary"), item.ai.summary],
      [l10n.t("radar-focus"), item.ai.focus],
    ],
  );
  const abstract = f.story().querySelector(".radar-abstract");
  assert.equal(abstract.tag, "details");
  assert.equal(abstract.children[1].textContent, item.paper.abstract);
  assert.equal(f.requests.length, 0);
});

test("AI reports render the editorial lead, contextual reference, themed watch list and method notes as text", async () => {
  const f = radarFixture();
  const run = f.runs[0];
  run.aiStatus = "done";
  run.model = "model";
  run.digest = {
    overview: "Theme comparison",
    methods: "Measurement caveats",
    actions: "Test one measure",
  };
  const entry = run.items[0];
  entry.ai = {
    why: "Close relation",
    summary: "Key result",
    focus: "Practical use",
  };
  entry.references = [
    { title: "Library paper", relation: "Method · compare designs" },
  ];
  for (const [i, topic] of [
    "Peer feedback",
    "Study design",
    "Peer feedback",
  ].entries()) {
    run.items.push({
      ...entry,
      id: "watch" + i,
      tier: "watch",
      topic,
      references: [],
      paper: { ...entry.paper, title: "Other " + i },
      ai: { summary: "Short note " + i, focus: "", why: "" },
    });
  }
  await f.ui.renderRadar();
  const reader = f.ui.byId("discovery-insights").querySelector(".radar-reader");
  const texts = (selector) =>
    reader.querySelectorAll(selector).map((n) => n.textContent);
  assert.deepEqual(texts(".radar-synthesis"), Object.values(run.digest));
  assert.deepEqual(texts(".radar-topic"), ["Peer feedback", "Study design"]);
  assert.deepEqual(texts(".radar-title-link").slice(1), [
    "Other 0",
    "Other 2",
    "Other 1",
  ]);
  assert.equal(texts(".radar-line").length, 3);
  assert.equal(texts(".radar-read").length, 0);
  assert.ok(f.shows(entry.references[0].relation));
});

test("Profile fields can override suggestions independently, clearing and restoring an automatic value", async () => {
  const f = radarFixture();
  const service = f.ui.manager.radar;
  const saved = [];
  service.saveProfile = async (settings) => {
    saved.push(settings);
    return settings;
  };
  service.overview = () =>
    assert.fail("profile must not load the feed or digest overview");
  const host = f.ui.byId("discovery-profile");
  await f.ui.switchView("profile");
  assert.equal(f.marked.length, 0);
  assert.equal(f.button("radar-run"), undefined);
  const core = host.querySelector(".radar-profile-core");
  const methods = host.querySelector(".radar-profile-methods");
  const representatives = host.querySelector(".radar-profile-representatives");
  const refresh = f.button("radar-refresh-profile");
  assert.equal(core.value, "peer feedback");
  core.value = "";
  core.listeners.input();
  methods.value = "Network analysis\nPeer assessment";
  methods.listeners.input();
  representatives.value = "Two models, one classroom";
  representatives.listeners.input();
  assert.ok(refresh.disabled);
  await f.button("radar-save").listeners.click();
  assert.equal(refresh.disabled, false);
  assert.deepEqual(saved[0].profileEdits, {
    core: [],
    methods: ["Network analysis", "Peer assessment"],
    representatives: ["Two models, one classroom"],
  });
  assert.deepEqual(Object.keys(saved[0]).sort(), [
    "days",
    "muted",
    "pinned",
    "profileEdits",
  ]);
  await host.querySelector(".radar-restore").listeners.click();
  await f.button("radar-save").listeners.click();
  assert.equal(core.value, "peer feedback");
  assert.equal(saved[1].profileEdits.core, undefined);
});

test("the profile retains independent pane positions and the narrow layout position", async () => {
  const f = radarFixture();
  await f.ui.switchView("profile");
  const host = f.ui.byId("discovery-profile");
  const panes = () =>
    [".radar-options", ".radar-option-main", ".radar-option-side"].map(
      (selector) => host.querySelector(selector),
    );
  for (const offsets of [
    [0, 132, 47],
    [231, 0, 0],
  ]) {
    const old = panes();
    old.forEach((pane, index) => (pane.scrollTop = offsets[index]));
    await f.ui.switchView("insights");
    // Hidden elements may report zero offsets until they are laid out again.
    old.forEach((pane) => (pane.scrollTop = 0));
    await f.ui.switchView("profile");
    assert.deepEqual(
      panes().map((pane) => pane.scrollTop),
      offsets,
    );
    const beforeRefresh = panes()[0];
    await f.button("radar-refresh-profile").listeners.click();
    assert.notEqual(panes()[0], beforeRefresh);
    assert.deepEqual(
      panes().map((pane) => pane.scrollTop),
      offsets,
    );
  }
});

test("the standalone profile retries locally and keeps edits after a failed save", async () => {
  const f = radarFixture();
  const service = f.ui.manager.radar;
  const overview = service.profileOverview;
  const loads = [];
  service.profileOverview = async (force) => {
    loads.push(force);
    if (loads.length === 1) throw new Error("busy");
    const data = await overview();
    if (force) data.profile = { core: ["updated"] };
    return data;
  };
  const host = f.ui.byId("discovery-profile");
  await f.ui.switchView("profile");
  await f.button("discovery-retry").listeners.click();
  assert.equal(
    host.querySelector(".radar-profile-core").value,
    "peer feedback",
  );
  await f.button("radar-refresh-profile").listeners.click();
  assert.deepEqual(loads, [false, false, true]);
  const core = host.querySelector(".radar-profile-core");
  assert.equal(core.value, "updated");
  core.value = "manual";
  core.listeners.input();
  service.saveProfile = async () => {
    throw new Error("settings");
  };
  await f.button("radar-save").listeners.click();
  assert.equal(
    host.querySelector(".radar-notice").textContent,
    l10n.t("radar-profile-save-failed"),
  );
  assert.equal(f.button("radar-save").disabled, false);
  assert.equal(f.button("radar-refresh-profile").disabled, true);
  assert.equal(host.querySelector(".radar-profile-core").value, "manual");
  assert.deepEqual(f.marked, []);
});

test("A manual scan in per-digest mode opens the data preview before any model call, even without local matches", async () => {
  const f = radarFixture();
  const service = f.ui.manager.radar,
    run = f.runs[0];
  const overview = service.overview;
  const target = { model: "m", endpoint: "https://example.test" };
  service.overview = async () => {
    const info = await overview();
    info.settings.mode = "confirm";
    return { ...info, target };
  };
  Object.assign(run, {
    items: [],
    shortlist: [],
    candidateIds: ["a"],
    aiStatus: "pending",
  });
  const calls = [];
  service.refresh = async () => run;
  service.prepare = async () => ({
    token: 42,
    target,
    requests: 1,
    content: JSON.stringify({
      profile: { core: ["systems"] },
      papers: [
        {
          id: 1,
          title: "New item",
          abstract: "Abstract text",
          journal: "Journal",
          references: ["Library title"],
        },
      ],
    }),
  });
  service.confirm = async (id, token) => {
    calls.push([id, token]);
    run.aiStatus = "done";
    return run;
  };
  await f.ui.renderRadar();
  await f.button("radar-run").listeners.click();
  const preview = f.ui
    .byId("discovery-insights")
    .querySelector(".radar-preview");
  for (const text of ["systems", "Library title", "Abstract text"])
    assert.ok(preview.all().some((n) => n.textContent === text));
  assert.deepEqual(calls, []);
  await f.button("radar-send").listeners.click();
  assert.deepEqual(calls, [[run.id, 42]]);
});

test("radar notification focus opens an older issue beyond the first page without reading other issues", async () => {
  const f = radarFixture(32);
  const issue = f.runs[31];
  f.ui.radarFocus = issue.id;
  await f.ui.renderRadar();
  await flush();
  assert.deepEqual(f.marked, [issue.id]);
  assert.match(f.days()[0].getAttribute("aria-label"), /\bUnread\b/);
  assert.match(f.days()[31].getAttribute("aria-label"), /\bRead\b/);
  assert.ok(f.shows(issue.items[0].paper.title));
});

test("radar feedback hides only the selected recommendation and can be undone", async () => {
  const f = radarFixture();
  const run = f.runs[0];
  const entry = run.items[0];
  await f.ui.renderRadar();
  await f.button("radar-dismiss").listeners.click();
  assert.ok(f.shows(l10n.t("radar-hidden")));
  assert.ok(!f.shows(entry.paper.title));
  await f.button("radar-undo").listeners.click();
  assert.ok(f.shows(entry.paper.title));
  assert.deepEqual(f.votes, [
    [run.id, entry.id, "dismiss"],
    [run.id, entry.id, null],
  ]);
});

test("Radar shows historical profile matches alongside AI prose and keeps the saved issue separate from current settings", async () => {
  const f = radarFixture();
  const [run, old] = f.runs;
  const entry = run.items[0];
  run.profile = {
    recent: ["CSCL"],
    methods: ["SAOM"],
    representatives: ["First paper", "Second paper"],
    updatedAt: 123456,
  };
  run.aiStatus = "done";
  entry.ai = { why: "Study group dynamics", summary: "Findings", focus: "" };
  entry.reasons = [
    { kind: "recent", label: "CSCL" },
    { kind: "methods", label: "SAOM" },
    { kind: "feedback", label: "Networking" },
  ];
  delete old.profile;
  await f.ui.renderRadar();
  const host = f.ui.byId("discovery-insights");
  const details = host.querySelector(".radar-issue-profile");
  assert.equal(details.open, false);
  assert.ok(
    details.all().some((n) => n.textContent === "First paper\nSecond paper"),
  );
  assert.ok(f.shows(entry.ai.why));
  assert.ok(f.shows("CSCL"));
  assert.ok(f.shows(l10n.t("radar-profile-methods")));
  assert.ok(f.shows(l10n.t("radar-feedback-match")));
  assert.ok(!f.shows(entry.matches[0]));
  details.open = true;
  details.listeners.toggle();
  await f.days()[1].listeners.click();
  assert.equal(host.querySelector(".radar-issue-profile"), null);
  assert.ok(f.shows(old.items[0].matches[0]));
  await f.days()[0].listeners.click();
  assert.ok(host.querySelector(".radar-issue-profile").open);
  assert.deepEqual(f.requests, []);
});

test("Radar can switch similarity feedback, undo a reduction and restore preview availability", async () => {
  const f = radarFixture();
  const [run] = f.runs;
  const [entry] = run.items;
  const service = f.ui.manager.radar;
  const overview = service.overview;
  let hidden = false;
  service.overview = async () => {
    const data = await overview();
    data.settings.mode = "confirm";
    data.target = { model: "demo" };
    if (hidden) data.feedback[entry.id] = "less";
    return data;
  };
  service.prepare = async () => ({
    target: { model: "demo", endpoint: "https://example.test" },
    requests: 1,
    token: 1,
    content: JSON.stringify({ profile: {}, papers: [] }),
  });
  await f.ui.renderRadar();
  await f.button("radar-review").listeners.click();
  const send = f.button("radar-send");
  f.ui.suspendRadar();
  hidden = true;
  await f.ui.renderRadar();
  assert.equal(send.disabled, true);
  assert.equal(f.button("radar-send"), undefined);
  assert.ok(f.shows(l10n.t("radar-hidden-less")));
  assert.ok(!f.button("radar-review") || f.button("radar-review").disabled);
  await f.button("radar-undo").listeners.click();
  assert.ok(!f.button("radar-review").disabled);
  const helpful = f.button("radar-helpful");
  const more = f.button("radar-more-like");
  await helpful.listeners.click();
  await more.listeners.click();
  assert.equal(helpful.getAttribute("aria-pressed"), "false");
  assert.equal(more.getAttribute("aria-pressed"), "true");
  await more.listeners.click();
  assert.equal(more.getAttribute("aria-pressed"), "false");
  await f.button("radar-less-like").listeners.click();
  assert.equal(f.button("radar-review").disabled, true);
  assert.ok(!f.shows(entry.paper.title));
  await f.button("radar-undo").listeners.click();
  assert.ok(f.shows(entry.paper.title));
  assert.deepEqual(
    f.votes.map((vote) => vote[2]),
    [null, "useful", "more", null, "less", null],
  );
  assert.deepEqual(f.requests, []);
});

test("late radar data cannot overwrite a newer selection or mark the stale issue read", async () => {
  const f = radarFixture();
  await f.ui.renderRadar();
  const [latest, slow, selected] = f.runs;
  let resolve;
  const get = f.ui.manager.radar.get;
  f.ui.manager.radar.get = (id) =>
    id === slow.id
      ? new Promise((done) => {
          resolve = done;
        })
      : get(id);
  const pending = f.days()[1].listeners.click();
  await f.days()[2].listeners.click();
  resolve(slow);
  await pending;
  assert.ok(f.shows(selected.items[0].paper.title));
  assert.deepEqual(f.marked, [latest.id, selected.id]);
});

test("radar requires explicit approval for the current model before saving automatic analysis", async () => {
  const f = radarFixture();
  const service = f.ui.manager.radar;
  const overview = service.overview;
  const target = {
    model: "research-model",
    endpoint: "https://example.test/v1",
  };
  const changes = [];
  service.overview = async () => ({ ...(await overview()), target });
  service.configureSchedule = async (settings, approved) => {
    changes.push([settings.mode, approved]);
    return settings;
  };
  await f.ui.renderRadar();
  await f.button("radar-settings").listeners.click();
  const control = (key) =>
    all(f)
      .find(
        (el) =>
          el.tag === "label" &&
          el.children.some((child) => child.textContent === l10n.t(key)),
      )
      .children.find((el) => el.tag === "select" || el.tag === "input");
  const selectMode = (key) => {
    const radio = control("radar-" + key);
    assert.equal(radio.type, "radio");
    radio.checked = true;
    radio.listeners.change();
  };
  selectMode("auto");
  const consent = control("radar-auto-accept");
  assert.equal(consent.checked, false);
  await f.button("radar-save").listeners.click();
  assert.deepEqual(changes, []);
  assert.ok(all(f).some((el) => el.textContent === l10n.t("radar-ai-change")));
  consent.checked = true;
  await f.button("radar-save").listeners.click();
  assert.deepEqual(changes, [["auto", target]]);
  selectMode("local");
  assert.equal(consent.checked, false);
  assert.equal(control("radar-ai-limit").parentElement.hidden, true);
  await f.button("radar-save").listeners.click();
  assert.deepEqual(changes.at(-1), ["local", null]);
  selectMode("auto");
  assert.equal(control("radar-ai-limit").parentElement.hidden, false);
  await f.button("radar-save").listeners.click();
  assert.equal(changes.length, 2, "returning to auto requires fresh consent");
  assert.equal(f.requests.length, 0);
});

test("Radar counts all chosen feeds while bulk actions affect only search results", async () => {
  const f = radarFixture();
  const radar = f.ui.manager.radar;
  const overview = radar.overview;
  radar.overview = async () => ({
    ...(await overview()),
    sources: [
      { libraryId: 21, name: "Learning feed" },
      { libraryId: 22, name: "Network science" },
    ],
  });
  let saved;
  radar.configureSchedule = async (settings) => (saved = settings);
  await f.ui.renderRadar();
  await f.button("radar-settings").listeners.click();
  const host = f.hosts.get("discovery-insights");
  const picker = host.querySelector(".radar-picker");
  const toggle = picker.parentElement.querySelector(".radar-check").children[0];
  const count = host.querySelector(".radar-source-count");
  assert.equal(picker.hidden, true);
  assert.equal(
    count.textContent,
    l10n.t("discovery-selected-sources", { count: 2 }),
  );
  toggle.checked = false;
  toggle.listeners.change();
  assert.equal(picker.hidden, false);
  const search = picker.all().find((el) => el.type === "search");
  search.value = "network";
  search.listeners.input();
  await f.button("radar-clear-matches").listeners.click();
  assert.equal(
    count.textContent,
    l10n.t("discovery-selected-sources", { count: 1 }),
  );
  await f.button("radar-save").listeners.click();
  assert.deepEqual(saved.feedIds, [21]);
  toggle.checked = true;
  toggle.listeners.change();
  await f.button("radar-save").listeners.click();
  assert.equal(saved.feedIds, null);
});

test("radar is the only insights route, even if the previous generation API remains in storage", async () => {
  const f = radarFixture();
  const calls = [];
  for (const name of ["listInsightRuns", "getInsightRun", "saveInsightRun"]) {
    f.ui.manager[name] = async () => calls.push(name);
  }
  await f.ui.renderRadar();
  assert.ok(f.story());
  assert.ok(f.button("radar-run"));
  for (const key of ["radar-settings", "radar-latest"]) {
    await f.button(key).listeners.click();
    assert.equal(find(f, "discovery-toolbar-action"), undefined);
    assert.equal(find(f, "insights-composer"), undefined);
    assert.equal(find(f, "insights-current-result"), undefined);
    const toolbar = f.hosts.get("discovery-toolbar");
    const buttons = toolbar.all().filter((el) => el.tag === "button");
    assert.equal(buttons.length, 4);
    assert.deepEqual(
      toolbar
        .querySelectorAll(".radar-tab")
        .map((el) => el.getAttribute("data-radar-tab")),
      ["latest", "settings"],
    );
    assert.equal(f.button("radar-open-profile").id, "radar-open-profile");
    assert.equal(
      buttons.at(-1),
      f.button(key === "radar-latest" ? "radar-run" : "radar-save"),
      "the active tab has one primary action",
    );
  }
  assert.ok(f.story());
  assert.deepEqual(calls, []);
  assert.equal(f.requests.length, 0);
});

test("returning from AI settings preserves the Radar form without authorizing a new destination", async () => {
  const f = radarFixture();
  const { ui } = f;
  const service = ui.manager.radar;
  const overview = service.overview;
  let model = "first";
  service.overview = async () => {
    const info = await overview();
    info.settings.mode = "auto";
    return { ...info, target: { model, endpoint: "https://example.test" } };
  };
  let writes = 0;
  service.configureSchedule = () => writes++;
  await ui.renderRadar();
  await f.button("radar-settings").listeners.click();
  const host = f.hosts.get("discovery-insights");
  const options = host.querySelector(".radar-options");
  const field = options.all().find((item) => item.type === "number");
  field.value = "3";
  options.scrollTop = 183;
  const accept = host
    .querySelector(".radar-approval")
    .all()
    .find((n) => n.type === "checkbox");
  assert.equal(accept.checked, true);
  ui.suspendRadar();
  ui.view = "settings";
  model = "second";
  ui.view = "insights";
  await ui.renderRadar();
  assert.equal(ui.radarTab(), "settings");
  assert.equal(host.querySelector(".radar-options"), options);
  assert.equal(options.scrollTop, 183);
  assert.equal(field.value, "3");
  assert.equal(accept.checked, false);
  assert.ok(
    host
      .querySelector(".radar-destination")
      .all()
      .some((n) => n.textContent === "second"),
  );
  assert.equal(writes, 0);
  assert.equal(f.marked.length, 1);
});

test("a direct Radar round trip keeps the selected issue and scroll but a deep link takes precedence", async () => {
  const f = radarFixture();
  const { ui } = f;
  await ui.renderRadar();
  await f.days()[1].listeners.click();
  const host = f.hosts.get("discovery-insights");
  host.querySelector(".radar-reader").scrollTop = 470;
  ui.suspendRadar();
  await ui.renderRadar();
  assert.equal(host.querySelector(".radar-reader").scrollTop, 470);
  assert.equal(f.marked.length, 2);
  ui.suspendRadar();
  ui.radarFocus = f.runs[2].id;
  await ui.renderRadar();
  assert.equal(f.marked.at(-1), f.runs[2].id);
});

for (const finishesWhileAway of [true, false])
  test(
    "a background scan finishing " +
      (finishesWhileAway ? "in Settings" : "after returning") +
      " refreshes dates without opening the new issue",
    async () => {
      const f = radarFixture();
      const { ui } = f;
      const service = ui.manager.radar;
      const overview = service.overview;
      let busy = true;
      service.overview = async () => ({ ...(await overview()), busy });
      await ui.renderRadar();
      const original = f.runs[0];
      const host = ui.byId("discovery-insights");
      const reader = host.querySelector(".radar-reader");
      reader.scrollTop = 310;
      ui.suspendRadar();
      ui.view = "settings";
      if (!finishesWhileAway) await f.tick();
      const finish = () => {
        busy = false;
        f.runs.unshift({
          ...original,
          id: "daily-2026-12-19",
          day: "2026-12-19",
        });
      };
      if (finishesWhileAway) finish();
      ui.view = "insights";
      await ui.renderRadar();
      if (!finishesWhileAway) {
        assert.equal(f.button("radar-running").disabled, true);
        finish();
      }
      // A quick round trip can leave the original poll scheduled.
      await f.tick();
      assert.equal(f.button("radar-run")?.disabled, false);
      assert.equal(f.days().length, 4);
      assert.equal(f.days()[1].getAttribute("aria-current"), "date");
      assert.equal(host.querySelector(".radar-reader").scrollTop, 310);
      assert.deepEqual(f.marked, [original.id]);
    },
  );

test("a first digest arriving during a settings visit stays unread until selected", async () => {
  const f = radarFixture(1);
  const first = f.runs.pop();
  const service = f.ui.manager.radar;
  const overview = service.overview;
  service.overview = async () => ({
    ...(await overview()),
    busy: !f.runs.length,
  });
  await f.ui.renderRadar();
  assert.equal(f.button("radar-running")?.disabled, true);
  f.ui.suspendRadar();
  f.runs.push(first);
  await f.ui.renderRadar();
  await f.tick();
  assert.equal(f.days().length, 1);
  assert.equal(f.button("radar-run")?.disabled, false);
  assert.deepEqual(f.marked, []);
  await f.days()[0].listeners.click();
  assert.deepEqual(f.marked, [first.id]);
});

test("saving or refreshing a profile requires a new preview without reopening the issue", async () => {
  const f = radarFixture();
  const { ui } = f;
  const service = ui.manager.radar;
  const overview = service.overview;
  const target = { model: "first", endpoint: "https://example.test" };
  service.overview = async () => {
    const info = await overview();
    info.settings.mode = "confirm";
    return { ...info, target };
  };
  service.prepare = async () => ({
    target,
    requests: 1,
    token: 1,
    content: JSON.stringify({ profile: {}, papers: [] }),
  });
  service.saveProfile = async (options) => options;
  await ui.renderRadar();
  for (const action of ["radar-save", "radar-refresh-profile"]) {
    await f.button("radar-review").listeners.click();
    const send = f.button("radar-send");
    assert.ok(send);
    await f.button("radar-open-profile").listeners.click();
    if (action === "radar-save") {
      const core = ui
        .byId("discovery-profile")
        .querySelector(".radar-profile-core");
      core.value = "learning";
      core.listeners.input();
    }
    await f.button(action).listeners.click();
    await ui.switchView("insights");
    assert.equal(send.disabled, true);
    assert.equal(f.button("radar-send"), undefined);
    assert.ok(f.button("radar-review"));
    assert.equal(
      ui.byId("discovery-insights").querySelector(".radar-notice").textContent,
      l10n.t("radar-profile-refresh-needed"),
    );
  }
  assert.deepEqual(f.marked, [f.runs[0].id]);
});

test("returning with a different model invalidates a pending preview before the user can send it", async () => {
  const f = radarFixture();
  const { ui } = f;
  const service = ui.manager.radar;
  const overview = service.overview;
  let model = "first";
  service.overview = async () => {
    const info = await overview();
    info.settings.mode = "confirm";
    return { ...info, target: { model, endpoint: "https://example.test" } };
  };
  service.prepare = async () => ({
    target: { model, endpoint: "https://example.test" },
    requests: 1,
    token: 1,
    content: JSON.stringify({ profile: {}, papers: [] }),
  });
  let sends = 0;
  service.confirm = () => sends++;
  await ui.renderRadar();
  await f.button("radar-review").listeners.click();
  const send = f.button("radar-send");
  assert.ok(send);
  ui.suspendRadar();
  await ui.renderRadar();
  assert.equal(
    f.button("radar-send"),
    send,
    "unchanged model keeps the preview",
  );
  assert.ok(!send.disabled);
  ui.suspendRadar();
  model = "second";
  const resuming = ui.renderRadar();
  assert.equal(send.disabled, true, "check the target before enabling send");
  await resuming;
  assert.equal(f.button("radar-send"), undefined);
  assert.ok(f.button("radar-review"));
  assert.equal(
    ui.byId("discovery-insights").querySelector(".radar-notice").hidden,
    false,
  );
  assert.equal(sends, 0);
  assert.deepEqual(f.marked, [f.runs[0].id]);
});

test("an unavailable radar offers retry without opening the retired insight generator", async () => {
  const f = setup();
  await f.ui.renderRadar();
  const host = f.hosts.get("discovery-insights");
  assert.ok(host.all().some((el) => el.textContent === l10n.t("radar-failed")));
  assert.equal(find(f, "discovery-toolbar-action"), undefined);
  assert.equal(find(f, "insights-composer"), undefined);
  f.ui.manager.radar = radarFixture().ui.manager.radar;
  const retry = host
    .all()
    .find(
      (el) =>
        el.tag === "button" &&
        el.all().some((item) => item.textContent === l10n.t("discovery-retry")),
    );
  await retry.listeners.click();
  assert.ok(host.querySelector(".radar-reader"));
});

test("unloading while Radar loads prevents late rendering and read receipts", async () => {
  const f = radarFixture();
  const pending = f.ui.renderRadar();
  f.listeners.unload();
  await pending;
  assert.deepEqual(f.marked, []);
  assert.equal(f.hosts.get("discovery-insights").children.length, 0);
  assert.equal(f.hosts.get("discovery-toolbar").children.length, 0);
});

test("Radar history shows original pick counts and filters unread dates without opening any issues", async () => {
  const f = radarFixture();
  f.runs[2].items = [];
  await f.ui.renderRadar();
  assert.deepEqual(
    f.days().map((day) => day.querySelector(".radar-count").textContent),
    [1, 1, 0].map((count) => l10n.t("report-change-articles", { count })),
  );
  assert.ok(
    f.days()[2].getAttribute("aria-label").includes(l10n.t("radar-no-picks")),
  );
  const unread = () => f.button("radar-unread-only");
  await unread().listeners.click();
  assert.deepEqual(
    f.days().map((n) => n.getAttribute("data-day")),
    f.runs.slice(1).map((r) => r.day),
  );
  assert.deepEqual(f.marked, [f.runs[0].id]);
  await f.days()[0].listeners.click();
  assert.deepEqual(
    f.marked,
    f.runs.slice(0, 2).map((r) => r.id),
  );
  assert.equal(f.days().length, 1);
  await f.days()[0].listeners.click();
  assert.equal(f.days().length, 0);
  const empty = f.ui.byId("discovery-insights").querySelector(".radar-empty");
  assert.ok(
    empty.all().some((n) => n.textContent === l10n.t("radar-no-picks")),
  );
  assert.ok(all(f).some((n) => n.textContent === l10n.t("radar-unread-empty")));
  await unread().listeners.click();
  assert.equal(f.days().length, 3);
  assert.equal(f.days()[2].getAttribute("aria-current"), "date");
});

test("Radar keeps issue positions and distinguishes scan coverage from today's source metadata", async () => {
  const f = radarFixture();
  const service = f.ui.manager.radar;
  const overview = service.overview;
  service.overview = async () => ({ ...(await overview()), issues: 1 });
  Object.assign(f.runs[0], {
    feedCount: 59,
    failed: [21, 72],
    total: 274,
    eligible: 260,
    digest: { methods: "Methods" },
  });
  Object.assign(f.runs[1], { items: [], total: 0, eligible: 0 });
  Object.assign(f.runs[2], { items: [], total: 30, eligible: 0 });
  await f.ui.renderRadar();
  const reader = () =>
    f.hosts.get("discovery-insights").querySelector(".radar-reader");
  const hasText = (text) =>
    reader()
      .all()
      .some((el) => el.textContent === text);
  assert.deepEqual(
    reader()
      .querySelectorAll(".radar-stat-value")
      .map((n) => n.textContent),
    ["59", "274", "260", "1"],
  );
  assert.equal(reader().querySelectorAll(".radar-jump").length, 2);
  assert.ok(hasText(l10n.t("radar-failed-sources", { count: 2 })));
  assert.ok(hasText("Learning feed"));
  assert.ok(hasText(l10n.t("radar-source-unknown", { id: 72 })));
  reader().scrollTop = 382;
  await f.days()[1].listeners.click();
  assert.ok(hasText(l10n.t("radar-no-new-tip")));
  assert.ok(!hasText(l10n.t("radar-no-match-tip")));
  assert.ok(!reader().querySelector(".radar-failures"));
  assert.ok(hasText(l10n.t("radar-metadata-warning")));
  await f.days()[2].listeners.click();
  assert.ok(hasText(l10n.t("radar-no-match-tip")));
  await f.days()[0].listeners.click();
  assert.equal(reader().scrollTop, 382);
  await f.button("radar-open-profile").listeners.click();
  assert.equal(f.ui.view, "profile");
  await f.ui.switchView("insights");
  assert.equal(reader().scrollTop, 382);
});

test("Filtering an AI preview never changes the candidate set, destination or token for confirmation", async () => {
  const f = radarFixture();
  const service = f.ui.manager.radar;
  const overview = service.overview;
  const target = { model: "m", endpoint: "https://example.test" };
  service.overview = async () => {
    const d = await overview();
    d.settings.mode = "confirm";
    return { ...d, target };
  };
  const calls = [];
  service.prepare = async () => ({
    token: 88,
    target,
    requests: 1,
    content: JSON.stringify({
      profile: { core: ["systems"] },
      papers: [
        {
          id: 1,
          title: "New paper",
          journal: "Education",
          abstract: "Research methods",
          references: ["A reference"],
        },
        {
          id: 2,
          title: "Other paper",
          journal: "Other",
          abstract:
            "Publication date: Available online 24 December 2026 Source: Book Author(s): X. Yao",
        },
        { id: 3, title: "Book", journal: "Education", abstract: "" },
      ],
    }),
  });
  service.confirm = async (id, token) => {
    calls.push([id, token]);
    return f.runs[0];
  };
  await f.ui.renderRadar();
  await f.button("radar-review").listeners.click();
  const preview = f.hosts
    .get("discovery-insights")
    .querySelector(".radar-preview");
  const q = preview.querySelector(".radar-preview-search");
  const shown = () =>
    preview.querySelectorAll(".radar-preview-entry").filter((e) => !e.hidden);
  q.value = "EDUCATION";
  q.listeners.input();
  assert.equal(shown().length, 2);
  q.value = "";
  q.listeners.input();
  await f.button("radar-preview-abstract").listeners.click();
  assert.equal(shown().length, 1);
  assert.equal(
    preview.querySelector(".radar-preview-count").textContent,
    l10n.t("radar-preview-count", { shown: 1, total: 3 }),
  );
  await f.button("radar-preview-related").listeners.click();
  q.value = "other";
  q.listeners.input();
  assert.equal(shown().length, 0);
  assert.deepEqual(calls, []);
  await f.button("radar-send").listeners.click();
  assert.deepEqual(calls, [[f.runs[0].id, 88]]);
});

test("Profile and Radar keep independent drafts and the current reader across visits", async () => {
  const f = radarFixture();
  const run = f.runs[0];
  run.aiStatus = "done";
  run.items[0].ai = {
    why: "Motivation",
    summary: "Concise findings",
    focus: "A new method",
  };
  run.digest = {
    overview: "This issue covers peer feedback.",
    methods: "Design",
    actions: "Read further",
  };
  const host = f.hosts.get("discovery-insights");
  const persist = [];
  const service = f.ui.manager.radar;
  service.saveProfile = service.configureSchedule = (...args) =>
    persist.push(args);
  await f.ui.renderRadar();
  const get = (key) => host.querySelector(".radar-" + key);
  assert.equal(get("lead-toggle").getAttribute("aria-expanded"), "false");
  await get("lead-toggle").listeners.click();
  await get("story-toggle").listeners.click();
  const profile = f.hosts.get("discovery-profile");
  await f.button("radar-open-profile").listeners.click();
  const area = profile.querySelector(".radar-profile-core");
  area.value = "Contextual learning";
  area.listeners.input();
  const scroll = profile.querySelector(".radar-options");
  scroll.scrollTop = 193;
  await f.ui.switchView("insights");
  assert.equal(get("lead-toggle").getAttribute("aria-expanded"), "true");
  assert.equal(get("story-toggle").getAttribute("aria-expanded"), "true");
  await f.button("radar-settings").listeners.click();
  assert.equal(f.button("radar-save").disabled, true);
  const limit = get("field-limit").children[1];
  limit.value = "3";
  limit.listeners.input();
  await f.button("radar-open-profile").listeners.click();
  assert.equal(
    profile.querySelector(".radar-profile-core").value,
    "Contextual learning",
  );
  assert.equal(profile.querySelector(".radar-options").scrollTop, 193);
  assert.equal(f.button("radar-save").disabled, false);
  await f.ui.switchView("insights");
  assert.equal(f.ui.radarTab(), "settings");
  assert.equal(get("field-limit").children[1].value, "3");
  assert.equal(f.button("radar-save").disabled, false);
  assert.deepEqual(f.marked, [run.id]);
  assert.deepEqual(persist, []);
});
