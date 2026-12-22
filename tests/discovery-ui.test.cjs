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
  ]);
  const listeners = {};
  const timers = new Set();
  const requests = [];
  const ui = {
    view: "insights",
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
  const radar = {
    list,
    profile: async () => runs[0].profile,
    async overview() {
      return {
        history: await list(),
        settings: {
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
        },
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
    all(f).find(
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

test("empty Radar can find journals, recheck, and show the first scan without running it", async () => {
  const f = radarFixture(0);
  const { ui } = f;
  const radar = ui.manager.radar;
  const overview = radar.overview;
  const sources = [];
  radar.overview = async () => ({
    ...(await overview()),
    sources: [...sources],
  });
  let scans = 0;
  radar.refresh = () => scans++;
  ui.switchView = (view) => {
    ui.suspendRadar();
    ui.view = view;
  };
  await ui.renderRadar();
  await f.button("radar-check").listeners.click();
  const box = ui.byId("discovery-insights").querySelector(".radar-empty");
  assert.equal(
    box.querySelector(".radar-primary"),
    f.button("radar-find-journals"),
  );
  await f.button("radar-find-journals").listeners.click();
  assert.equal(ui.view, "journal-radar");
  sources.push({ libraryId: 22, name: "New journal" });
  ui.view = "insights";
  await ui.renderRadar();
  assert.equal(f.button("radar-find-journals"), undefined);
  assert.ok(f.button("radar-run"));
  assert.equal(scans, 0);
  assert.deepEqual(f.marked, []);
  assert.deepEqual(f.requests, []);
});

test("incomplete source metadata offers retry without claiming a new user has no subscriptions", async () => {
  const f = radarFixture(0);
  const radar = f.ui.manager.radar;
  const overview = radar.overview;
  radar.overview = async () => ({
    ...(await overview()),
    sources: [],
    issues: 1,
  });
  await f.ui.renderRadar();
  assert.ok(f.button("radar-check"));
  assert.equal(f.button("radar-find-journals"), undefined);
  assert.equal(
    all(f).some((el) => el.textContent === l10n.t("radar-no-feeds")),
    false,
  );
});

test("an older issue stays open while finding the next feed after the last subscription was removed", async () => {
  const f = radarFixture();
  const { ui } = f;
  const radar = ui.manager.radar;
  const overview = radar.overview;
  radar.overview = async () => ({ ...(await overview()), sources: [] });
  await ui.renderRadar();
  await f.days()[1].listeners.click();
  const issue = f.story();
  assert.ok(f.button("radar-find-journals"));
  ui.suspendRadar();
  radar.overview = overview;
  await ui.renderRadar();
  assert.equal(f.story(), issue);
  assert.ok(f.button("radar-run"));
  assert.deepEqual(
    f.marked,
    f.runs.slice(0, 2).map((run) => run.id),
  );
});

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

test("Radar marks only supplemented cards and dates stale verified fields", async () => {
  const f = radarFixture();
  const run = f.runs[0];
  const entry = run.items[0];
  const supplemented = (stale) => ({
    ...entry,
    id: "extra-" + stale,
    paper: {
      ...entry.paper,
      supplement: {
        fields: ["doi", "issn", "date", "journal"],
        verifiedAt: Date.parse("2026-12-22T10:00:00Z"),
        dateMeaning: "online-first",
        stale,
      },
    },
  });
  run.items.push(supplemented(false), supplemented(true));
  await f.ui.renderRadar();
  await flush();
  const badges = f.ui
    .byId("discovery-insights")
    .querySelectorAll(".radar-supplement");
  assert.equal(badges.length, 2);
  assert.match(
    badges[0].textContent,
    /Radar.*DOI.*ISSN.*Online first.*Journal/,
  );
  assert.doesNotMatch(badges[0].textContent, /Cached/);
  assert.match(badges[1].textContent, /Cached.*2026/);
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
  service.configure = async (settings, approval) => {
    saved.push({ settings, approval });
    return settings;
  };
  const host = f.ui.byId("discovery-insights");
  await f.ui.renderRadar();
  await f.button("radar-profile").listeners.click();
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
  assert.deepEqual(saved[0].settings.profileEdits, {
    core: [],
    methods: ["Network analysis", "Peer assessment"],
    representatives: ["Two models, one classroom"],
  });
  assert.equal(saved[0].approval, null);
  await host.querySelector(".radar-restore").listeners.click();
  await f.button("radar-save").listeners.click();
  assert.equal(core.value, "peer feedback");
  assert.equal(saved[1].settings.profileEdits.core, undefined);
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
  service.configure = async (settings, approved) => {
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
  radar.configure = async (settings) => (saved = settings);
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
  await f.button("radar-clear").listeners.click();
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
  for (const key of ["radar-profile", "radar-settings", "radar-latest"]) {
    await f.button(key).listeners.click();
    assert.equal(find(f, "discovery-toolbar-action"), undefined);
    assert.equal(find(f, "insights-composer"), undefined);
    assert.equal(find(f, "insights-current-result"), undefined);
    const toolbar = f.hosts.get("discovery-toolbar");
    const buttons = toolbar.all().filter((el) => el.tag === "button");
    assert.equal(buttons.length, 4);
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

test("returning from Journal Radar refreshes source choices without saving or changing an explicit draft", async () => {
  const f = radarFixture();
  const { ui } = f;
  const service = ui.manager.radar;
  const overview = service.overview;
  let sources = [
    { libraryId: 21, name: "Learning" },
    { libraryId: 22, name: "Network" },
  ];
  service.overview = async () => {
    const info = await overview();
    info.settings.feedIds = [21];
    return { ...info, sources };
  };
  const saved = [];
  service.configure = async (settings) => {
    saved.push(settings);
    return settings;
  };
  await ui.renderRadar();
  await f.button("radar-settings").listeners.click();
  const host = ui.byId("discovery-insights");
  const picker = host.querySelector(".radar-picker");
  const search = picker.all().find((el) => el.type === "search");
  const choices = () =>
    picker.querySelector(".radar-sources").querySelectorAll(".radar-check");
  const field = host.all().find((el) => el.type === "number");
  field.value = "3";
  choices()[0].children[0].checked = false;
  choices()[1].children[0].checked = true;
  search.value = "new";
  search.listeners.input();
  ui.suspendRadar();
  ui.view = "journal-radar";
  sources = [...sources, { libraryId: 23, name: "New journal" }];
  ui.view = "insights";
  await ui.renderRadar();
  assert.equal(ui.radarTab(), "settings");
  assert.equal(host.querySelector(".radar-picker"), picker);
  assert.equal(field.value, "3");
  assert.equal(search.value, "new");
  assert.deepEqual(
    choices().map((row) => row.children[0].checked),
    [false, true, false],
  );
  assert.deepEqual(
    choices().map((row) => row.hidden),
    [true, true, false],
  );
  assert.equal(saved.length, 0);
  await f.button("radar-save").listeners.click();
  assert.deepEqual(saved[0].feedIds, [22]);
  assert.equal(saved[0].limit, 3);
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
  service.configure = () => writes++;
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

test("a journal subscription preserves the preview but changing model invalidates it before sending", async () => {
  const f = radarFixture();
  const { ui } = f;
  const service = ui.manager.radar;
  const overview = service.overview;
  let model = "first";
  const added = [];
  service.overview = async () => {
    const info = await overview();
    info.settings.mode = "confirm";
    info.sources.push(...added);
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
  ui.view = "journal-radar";
  added.push({ libraryId: 22, name: "New journal" });
  ui.view = "insights";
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

test("switching to Journal Radar stops pending digest rendering and read receipts", async () => {
  const f = radarFixture();
  const pending = f.ui.renderRadar();
  f.ui.suspendRadar();
  f.ui.view = "journal-radar";
  await pending;
  assert.deepEqual(f.marked, []);
  assert.equal(f.hosts.get("discovery-insights").children.length, 0);
  assert.equal(f.hosts.get("discovery-toolbar").children.length, 0);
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
