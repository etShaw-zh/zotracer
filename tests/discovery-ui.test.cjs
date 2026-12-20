const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let l10n;
let dashboardModel;
let discoveryModel;
let api;
before(async () => {
  l10n = (await import("../src/dashboard/l10n.mjs")).default;
  dashboardModel = (await import("../src/dashboard/model.mjs")).default;
  discoveryModel = (await import("../src/dashboard/discovery-model.mjs"))
    .default;
  api = (await import("../src/dashboard/discovery.mjs")).default;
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
function setup(fetch, options = {}) {
  const hosts = new Map(
    ["rediscover", "insights", "wander"].map((v) => [
      "discovery-" + v,
      new Element("div"),
    ]),
  );
  hosts.set("discovery-toolbar", new Element("div"));
  const unload = {};
  const requests = [];
  const evidence = {
    id: "e1",
    articleKey: "a1",
    title: "An article",
    text: "A research thought",
    timestamp: "2020-01-01 12:00:00",
    tags: ["topic"],
    kind: "note",
    articleId: 42,
  };
  const ui = {
    view: "rediscover",
    byId: (id) => hosts.get(id),
    node: (tag, cls, text) =>
      Object.assign(new Element(tag, text), { className: cls }),
    number: String,
    icon: (name) => new Element("svg", name),
    model: dashboardModel,
    manager: {
      radar: options.radar,
      getDiscoveryEvidence:
        fetch || (async () => ({ rows: [evidence], total: 1, limit: 2000 })),
    },
    openArticle(row) {
      ui.opened = row.articleId;
    },
  };
  const model = {
    buildEvidence: (rows) => rows,
    buildSubscriptionEvidence: discoveryModel.buildSubscriptionEvidence,
    dailyPicks: (rows) =>
      rows.length
        ? [
            {
              articleKey: "a1",
              title: rows[0].title,
              tags: ["topic"],
              evidence: rows,
              reason: "older-note",
            },
          ]
        : [],
    wanderPool: (rows, tag) => rows.filter((r) => !tag || r.tags.includes(tag)),
    nextWander: (pool, currentID) => {
      if (!pool.length) return undefined;
      const idx = pool.findIndex((r) => r.id === String(currentID));
      return pool[(idx + 1) % pool.length];
    },
  };
  const zotero = {
    HTTP: { request: async (...args) => requests.push(args) },
    launchURL: options.launchURL,
  };
  api.attach(
    ui,
    zotero,
    {
      addEventListener: (k, fn) => (unload[k] = fn),
      removeEventListener: (k, fn) => {
        if (unload[k] === fn) delete unload[k];
      },
    },
    { model, now: () => new Date("2020-01-15") },
  );
  return {
    ui,
    model,
    hosts,
    unload,
    requests,
  };
}
const all = (f) => [...f.hosts.values()].flatMap((h) => h.all());
const find = (f, id) => all(f).find((n) => n.id === id);
test("discovery loads evidence on demand, opens source and never calls a model automatically", async () => {
  let reads = 0;
  const f = setup(async () => {
    reads++;
    return {
      rows: [
        {
          id: "e1",
          articleKey: "a1",
          title: "An article",
          text: "A thought",
          timestamp: "2020-01-01",
          tags: [],
          kind: "note",
          articleId: 42,
        },
      ],
      total: 1,
      limit: 2000,
    };
  });
  assert.equal(reads, 0);
  await f.ui.renderDiscovery();
  await flush();
  assert.equal(reads, 1);
  assert.equal(f.requests.length, 0);
  const open = all(f).find(
    (n) => n.attributes?.["data-discovery-source"] === "e1",
  );
  assert.ok(open);
  open.listeners.click();
  assert.equal(f.ui.opened, 42);
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  assert.equal(reads, 1);
  assert.equal(f.requests.length, 0);
});
test("empty and error states are recoverable without affecting workspace", async () => {
  let fail = true;
  const f = setup(async () => {
    if (fail) throw Error("DB not ready");
    return { rows: [], total: 0, limit: 2000 };
  });
  await f.ui.renderDiscovery();
  await flush();
  assert.ok(find(f, "discovery-retry"));
  fail = false;
  await f.ui.renderDiscovery(true);
  await flush();
  assert.ok(all(f).some((n) => n.className === "discovery-empty"));
  assert.equal(f.requests.length, 0);
});
test("late evidence cannot render after window unload", async () => {
  let resolve;
  const f = setup(() => new Promise((r) => (resolve = r)));
  const loading = f.ui.renderDiscovery();
  await Promise.resolve();
  f.unload.unload();
  const before = JSON.stringify([...f.hosts.values()]);
  resolve({ rows: [], total: 0, limit: 2000 });
  await loading;
  assert.equal(JSON.stringify([...f.hosts.values()]), before);
});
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
  const f = setup(undefined, { radar, launchURL: (url) => opened.push(url) });
  f.ui.view = "insights";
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

test("radar reads just the selected issue and opens its paper only in the browser", async () => {
  const f = radarFixture();
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  await f.ui.renderDiscovery();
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
  for (const name of [
    "getDiscoveryEvidence",
    "getDiscoverySubscriptions",
    "listInsightRuns",
    "getInsightRun",
    "saveInsightRun",
  ]) {
    f.ui.manager[name] = async () => calls.push(name);
  }
  await f.ui.renderDiscovery();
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

test("an unavailable radar offers retry without opening the retired insight generator", async () => {
  let reads = 0;
  const f = setup(async () => {
    reads++;
    return { rows: [] };
  });
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  const host = f.hosts.get("discovery-insights");
  assert.ok(host.all().some((el) => el.textContent === l10n.t("radar-failed")));
  assert.equal(find(f, "discovery-toolbar-action"), undefined);
  assert.equal(find(f, "insights-composer"), undefined);
  assert.equal(reads, 0);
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
  assert.equal(reads, 0);
});

test("a pending rediscovery load cannot replace the daily issue or its toolbar", async () => {
  const f = radarFixture();
  let resolve;
  f.ui.manager.getDiscoveryEvidence = () =>
    new Promise((done) => {
      resolve = done;
    });
  f.ui.view = "rediscover";
  const pending = f.ui.renderDiscovery();
  await Promise.resolve();
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  const story = f.story();
  const toolbar = f.hosts.get("discovery-toolbar");
  const buttons = [...toolbar.children];
  resolve({ rows: [], total: 0, limit: 2000 });
  await pending;
  assert.ok(story);
  assert.equal(f.story(), story);
  assert.deepEqual(toolbar.children, buttons);
  assert.equal(find(f, "discovery-source-personal"), undefined);
});

test("changing Rediscover sources renders RSS as titles with provenance", async () => {
  const f = setup();
  await f.ui.renderDiscovery();
  f.ui.manager.getDiscoverySubscriptions = async () => ({
    sources: [{ id: 5, name: "A journal" }],
    articles: [
      {
        id: 8,
        title: "A recorded RSS title",
        firstSeenAt: "2020-01-02 12:00:00",
        sourceIds: [5],
        libraryId: 5,
        localItemId: 88,
      },
    ],
  });
  find(f, "discovery-source-subscriptions").listeners.click();
  await flush();
  assert.ok(all(f).some((n) => n.className === "discovery-material-badge"));
  assert.ok(
    all(f).some(
      (n) =>
        n.className === "discovery-article-heading" &&
        n.textContent === "A recorded RSS title",
    ),
  );
  assert.equal(f.requests.length, 0);
});
test("late personal data cannot replace a newly selected subscription source", async () => {
  let resolve;
  const f = setup(() => new Promise((r) => (resolve = r)));
  const initial = f.ui.renderDiscovery();
  await Promise.resolve();
  f.ui.manager.getDiscoverySubscriptions = async () => ({
    sources: [],
    articles: [
      {
        id: 8,
        title: "RSS stays selected",
        firstSeenAt: "2020-01-01",
        sourceIds: [],
        libraryId: 5,
      },
    ],
  });
  find(f, "discovery-source-subscriptions").listeners.click();
  await flush();
  resolve({ rows: [], total: 0, limit: 2000 });
  await initial;
  assert.equal(
    find(f, "discovery-source-subscriptions").attributes["aria-pressed"],
    "true",
  );
  assert.ok(all(f).some((n) => n.textContent === "RSS stays selected"));
});

test("source multi-select preserves choices across pages, empty means no evidence", async () => {
  const calls = [];
  const f = setup(async (options) => {
    calls.push(options);
    return {
      sources: [
        { id: 2, name: "Team A" },
        { id: 3, name: "Team B" },
      ],
      rows:
        options.groupIds?.length === 0
          ? []
          : [
              {
                id: "shared",
                title: "Shared thought",
                text: "Evidence",
                timestamp: "2020-01-01",
                tags: [],
                kind: "note",
                libraryID: 2,
              },
            ],
      total: 1,
      limit: 2000,
    };
  });
  await f.ui.renderDiscovery();
  find(f, "discovery-source-collaborative").listeners.click();
  await flush();
  const option = find(f, "discovery-source-option-2");
  option.checked = false;
  option.listeners.change();
  await flush();
  assert.deepEqual(calls.at(-1).groupIds, ["3"]);
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  assert.equal(find(f, "discovery-source-option-2").checked, false);
  find(f, "discovery-sources-clear").listeners.click();
  await flush();
  assert.deepEqual(calls.at(-1).groupIds, []);
  assert.ok(all(f).some((n) => n.className === "discovery-empty"));
});

test("a review deep link focuses the matching card in Rediscover", async () => {
  const f = setup();
  f.ui.rediscoverFocus = { articleKey: "a1" };
  f.ui.view = "rediscover";
  await f.ui.renderDiscovery();
  const page = f.hosts.get("discovery-rediscover");
  assert.ok(
    page.all().some((node) => String(node.className).includes("is-focused")),
    "the matching card is highlighted",
  );
  assert.ok(
    page
      .all()
      .some(
        (node) =>
          node.className === "discovery-focus-note" &&
          node.textContent === l10n.t("discovery-from-updates"),
      ),
    "the card explains why it was opened",
  );
  assert.equal(f.ui.rediscoverFocus, undefined);
});

test("a ranked review card explains why it was suggested", async () => {
  const f = setup();
  f.model.reviewPicks = (rows) => [
    {
      articleKey: "a1",
      title: rows[0].title,
      tags: [],
      evidence: rows,
      reason: {
        kind: "annotations",
        comments: 0,
        annotations: 2,
        notes: 0,
        days: 2,
        lastDays: 120,
      },
    },
  ];
  f.model.reviewWhy = (reason) => `discovery-why-${reason.kind}`;
  f.ui.view = "rediscover";
  await f.ui.renderDiscovery();
  const page = f.hosts.get("discovery-rediscover");
  assert.ok(
    page
      .all()
      .some(
        (node) =>
          node.className === "discovery-why" &&
          node.textContent ===
            l10n.t("discovery-why-annotations", { count: 2, days: 2 }) +
              " · " +
              l10n.t("discovery-why-last-read", { days: 120 }),
      ),
  );
});

test("an inbox link leaves a cached subscription view and displays older personal material only in Rediscover", async () => {
  const focus = { articleKey: "PAPER001", libraryID: 1 };
  const old = {
    id: 1,
    articleKey: focus.articleKey,
    libraryId: 1,
    articleId: 42,
    articleTitle: "Old article",
    timestamp: "2018-01-01 10:00:00",
    noteKey: "NOTE0001",
    noteText: "Old idea",
  };
  const calls = [];
  const f = setup(async (options) => {
    calls.push(options);
    const newer = {
      ...old,
      id: 2,
      noteText: "Second idea",
      timestamp: "2019-12-02 09:00:00",
    };
    return {
      rows: [],
      focusedRows: options.focus ? [old, newer] : [],
      capReached: true,
    };
  });
  Object.assign(f.model, discoveryModel);
  f.ui.manager.getDiscoverySubscriptions = async () => ({
    sources: [],
    articles: [{ id: 1, title: "RSS title", libraryId: 2 }],
  });
  await f.ui.renderDiscovery();
  find(f, "discovery-source-subscriptions").listeners.click();
  await flush();
  const page = f.hosts.get("discovery-rediscover");
  page.querySelector(".discovery-scroll").scrollTop = 310;
  f.ui.rediscoverFocus = focus;
  await f.ui.renderDiscovery();
  assert.deepEqual(calls.at(-1), { source: "personal", focus });
  assert.equal(
    find(f, "discovery-source-personal").attributes["aria-pressed"],
    "true",
  );
  assert.equal(page.querySelector(".discovery-scroll").scrollTop, 0);
  const target = page.querySelector(".is-focused");
  assert.equal(target.getAttribute("data-article-key"), focus.articleKey);
  assert.equal(
    target.querySelector(".discovery-quote").textContent,
    "Second idea",
  );
  assert.equal(target.querySelectorAll(".discovery-fragment").length, 2);
  assert.ok(
    target
      .querySelector(".discovery-context")
      .all()
      .some((n) => n.textContent === "Old idea"),
  );
  assert.ok(
    target
      .querySelector(".discovery-why")
      .textContent.includes(
        l10n.t("discovery-why-notes", { count: 2, days: 2 }),
      ),
  );
  target.querySelector(".discovery-link").listeners.click();
  assert.equal(f.ui.opened, 42);
  assert.equal(f.ui.rediscoverFocus, undefined);
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  assert.ok(f.hosts.get("discovery-wander").querySelector(".discovery-empty"));
  assert.equal(f.requests.length, 0);
});

test("opening a second inbox link supersedes a pending one and never shows dismissed or mismatched evidence", async () => {
  let resolve;
  const row = (key, libraryID = 1) => ({
    id: key,
    articleKey: key,
    libraryID,
    text: key,
    title: key,
    kind: "note",
    timestamp: "2019-06-01 12:00:00",
    tags: [],
  });
  const f = setup(async ({ focus }) => {
    if (focus?.articleKey === "FIRST") return new Promise((r) => (resolve = r));
    return {
      rows: [row("RECENT")],
      focusedRows: [row("SECOND"), row("THIRD", 2), row("DISMISSED")],
      dismissed: ["DISMISSED"],
    };
  });
  f.model.reviewPicks = discoveryModel.reviewPicks;
  const open = (articleKey) => {
    f.ui.rediscoverFocus = { articleKey, libraryID: 1 };
    return f.ui.renderDiscovery();
  };
  const first = open("FIRST");
  await flush();
  await open("SECOND");
  resolve({ rows: [row("FIRST")] });
  await first;
  const page = f.hosts.get("discovery-rediscover");
  assert.equal(
    page.querySelector(".is-focused").getAttribute("data-article-key"),
    "SECOND",
  );
  for (const key of ["DISMISSED", "THIRD"]) {
    await open(key);
    assert.equal(page.querySelector(".is-focused"), null);
    assert.equal(
      page.querySelector(".discovery-focus-note").textContent,
      l10n.t("discovery-review-missing"),
    );
  }
});

test("a review outside the daily picks is still shown when focused", async () => {
  const f = setup();
  f.model.dailyPicks = () => [];
  f.ui.rediscoverFocus = { articleKey: "a1" };
  f.ui.view = "rediscover";
  await f.ui.renderDiscovery();
  const page = f.hosts.get("discovery-rediscover");
  assert.ok(
    page.all().some((node) => String(node.className).includes("is-focused")),
  );
});

test("Discovery uses the fixed workspace toolbar and a separate scrolling content shell", async () => {
  const f = setup();
  await f.ui.renderDiscovery();
  const toolbar = f.hosts.get("discovery-toolbar");
  assert.ok(toolbar);
  assert.ok(toolbar.all().some((n) => n.id === "discovery-source-personal"));
  assert.equal(
    toolbar.all().some((n) => n.id === "discovery-toolbar-action"),
    false,
  );
  const page = f.hosts.get("discovery-rediscover");
  assert.ok(page.all().some((n) => n.className === "discovery-scroll"));
  assert.ok(!page.all().some((n) => n.className === "discovery-top-toolbar"));
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  const wander = f.hosts.get("discovery-wander");
  const footer = wander
    .all()
    .find((n) => n.className === "discovery-content-actions");
  assert.ok(
    footer.children.some((n) => n.textContent === l10n.t("discovery-next")),
  );
  assert.ok(
    !wander
      .all()
      .some((n) => n.textContent === l10n.t("discovery-wander-source")),
  );
});

test("buildEvidence and openSource preserve annotation identity for reader navigation", async () => {
  const built = discoveryModel.buildEvidence([
    {
      id: 91,
      itemType: "annotation",
      libraryId: 1,
      articleId: 42,
      articleKey: "ARTKEY42",
      articleTitle: "Annotation Paper",
      attachmentId: 77,
      attachmentKey: "ATTKEY77",
      annotationId: 88,
      annotationKey: "ANNKEY88",
      annotationText: "Key highlighted passage",
      annotationTitle: "Study design",
      annotationAIComment: "A longitudinal study.",
      timestamp: "2026-12-06 10:00:00",
    },
  ]);
  assert.equal(built.length, 1);
  assert.equal(built[0].attachmentId, 77);
  assert.equal(built[0].attachmentKey, "ATTKEY77");
  assert.equal(built[0].annotationId, 88);
  assert.equal(built[0].annotationKey, "ANNKEY88");

  const f = setup(async () => ({
    rows: built,
    total: 1,
    limit: 2000,
  }));
  let openedRow = null;
  f.ui.openArticle = (row) => {
    openedRow = row;
  };
  await f.ui.renderDiscovery();
  await flush();
  assert.ok(all(f).some((n) => n.textContent === "AI · Study design"));
  assert.ok(all(f).some((n) => n.textContent === "AI · A longitudinal study."));
  const open = all(f).find(
    (n) => n.attributes?.["data-discovery-source"] === "91",
  );
  assert.ok(open);
  open.listeners.click();
  assert.deepEqual(openedRow, {
    articleId: 42,
    libraryId: 1,
    itemType: "annotation",
    attachmentId: 77,
    attachmentKey: "ATTKEY77",
    annotationId: 88,
    annotationKey: "ANNKEY88",
  });
});

test("wander card adapts quote sizing, separates header/source metadata, and handles RSS items without empty nodes", async () => {
  const shortText = "Brief quote";
  const mediumText = "M".repeat(120);
  const longText = "L".repeat(300);
  const rows = [
    {
      id: "w-short",
      articleKey: "a1",
      libraryID: 1,
      title: "Short Paper",
      text: shortText,
      annotationTitle: "Research gap",
      timestamp: "2020-01-10 09:00:00",
      tags: ["theory", "methods"],
      kind: "annotation",
      articleId: 11,
    },
    {
      id: "w-medium",
      articleKey: "a2",
      libraryID: 1,
      title: "Medium Paper",
      text: mediumText,
      timestamp: "2020-01-11 09:00:00",
      tags: [],
      kind: "note",
      articleId: 12,
    },
    {
      id: "w-long",
      articleKey: "a3",
      libraryID: 1,
      title: "Long Paper",
      text: longText,
      timestamp: "2020-01-12 09:00:00",
      tags: ["one"],
      kind: "note",
      articleId: 13,
    },
    {
      id: "w-rss",
      articleKey: "a4",
      libraryID: 5,
      title: "Subscription Paper Title",
      text: "Subscription Paper Title",
      timestamp: "2020-01-13 09:00:00",
      tags: [],
      kind: "article",
      authors: "",
      journal: "",
      publicationDate: "",
      url: "https://example.org/paper",
    },
  ];
  const f = setup(async () => ({ rows, total: rows.length, limit: 2000 }));
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  await flush();

  const wander = f.hosts.get("discovery-wander");
  const getQuote = () =>
    wander.all().find((n) => (n.className || "").includes("discovery-quote"));
  const getStep = () =>
    wander.all().find((n) => n.className === "discovery-step");

  assert.ok(wander.all().some((n) => n.textContent === "AI · Research gap"));
  assert.equal(getQuote().textContent, shortText);
  // Card 1: short annotation with separated chip, date, encounter pill, and tag pills
  assert.ok(getQuote().className.includes("is-short"));
  assert.equal(
    wander
      .all()
      .find((n) => (n.className || "").includes("discovery-chip-annotation"))
      .textContent,
    l10n.t("discovery-annotation"),
  );
  assert.ok(
    wander
      .all()
      .some(
        (n) => n.className === "discovery-wander-date muted" && n.textContent,
      ),
  );
  assert.equal(
    getStep().textContent,
    l10n.t("discovery-encounter", { count: "1" }),
  );
  assert.equal(
    wander.all().filter((n) => n.className === "discovery-tag-pill").length,
    2,
  );

  // Card 2: medium note without tags -> no empty tag container
  find(f, "discovery-wander-next").listeners.click();
  assert.ok(getQuote().className.includes("is-medium"));
  assert.equal(
    wander.all().filter((n) => n.className === "discovery-wander-tags").length,
    0,
  );
  assert.equal(
    getStep().textContent,
    l10n.t("discovery-encounter", { count: "2" }),
  );

  // Card 3: long note
  find(f, "discovery-wander-next").listeners.click();
  assert.ok(getQuote().className.includes("is-long"));

  // Card 4: RSS article without bibliography metadata -> omits empty .discovery-wander-bib
  find(f, "discovery-wander-next").listeners.click();
  assert.equal(getQuote(), undefined);
  assert.ok(
    wander
      .all()
      .some(
        (n) =>
          n.className === "discovery-article-heading" &&
          n.textContent === "Subscription Paper Title",
      ),
  );
  assert.equal(
    wander
      .all()
      .some((n) => (n.className || "").includes("discovery-wander-bib")),
    false,
  );
});

test("wander context toggle disables when isolated, excludes self, and updates active state", async () => {
  const rows = [
    {
      id: "w-1",
      articleKey: "shared-art",
      libraryID: 1,
      title: "Shared Paper",
      text: "First fragment",
      timestamp: "2020-01-10 09:00:00",
      tags: [],
      kind: "annotation",
      articleId: 21,
    },
    {
      id: "w-2",
      articleKey: "shared-art",
      libraryID: 1,
      title: "Shared Paper",
      text: "Second fragment",
      timestamp: "2020-01-11 09:00:00",
      tags: [],
      kind: "note",
      articleId: 21,
    },
    {
      id: "w-3",
      articleKey: "solo-art",
      libraryID: 1,
      title: "Solo Paper",
      text: "Only fragment",
      timestamp: "2020-01-12 09:00:00",
      tags: [],
      kind: "note",
      articleId: 22,
    },
  ];
  const f = setup(async () => ({ rows, total: rows.length, limit: 2000 }));
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  await flush();

  const wander = f.hosts.get("discovery-wander");
  let toggle = find(f, "discovery-wander-context-toggle");
  assert.equal(toggle.disabled, false);
  assert.equal(
    toggle.textContent,
    l10n.t("discovery-wander-context-count", { count: "1" }),
  );
  assert.equal(toggle.attributes["aria-pressed"], "false");

  // Open context -> shows w-2, excludes current w-1
  toggle.listeners.click();
  toggle = find(f, "discovery-wander-context-toggle");
  assert.equal(toggle.attributes["aria-pressed"], "true");
  assert.ok(toggle.className.includes("is-active"));
  const contextPanel = wander
    .all()
    .find((n) => n.className === "discovery-wander-context");
  assert.ok(contextPanel);
  const fragmentTexts = contextPanel
    .all()
    .filter((n) => n.className === "discovery-fragment")
    .map((frag) =>
      frag
        .all()
        .map((child) => child.textContent)
        .join(" "),
    );
  assert.equal(fragmentTexts.length, 1);
  assert.ok(fragmentTexts[0].includes("Second fragment"));
  assert.equal(fragmentTexts[0].includes("First fragment"), false);

  // Step twice to reach solo-art (w-3) -> context closes and toggle disables
  find(f, "discovery-wander-next").listeners.click();
  find(f, "discovery-wander-next").listeners.click();
  toggle = find(f, "discovery-wander-context-toggle");
  assert.equal(toggle.disabled, true);
  assert.equal(toggle.attributes["aria-pressed"], "false");
  assert.equal(
    wander.all().some((n) => n.className === "discovery-wander-context"),
    false,
  );
});

test("wander ArrowRight shortcut steps cleanly, resets scroll, and ignores editable targets", async () => {
  const rows = [
    {
      id: "w-1",
      articleKey: "a1",
      libraryID: 1,
      title: "Paper 1",
      text: "First thought",
      timestamp: "2020-01-10 09:00:00",
      tags: [],
      kind: "note",
      articleId: 31,
    },
    {
      id: "w-2",
      articleKey: "a2",
      libraryID: 1,
      title: "Paper 2",
      text: "Second thought",
      timestamp: "2020-01-11 09:00:00",
      tags: [],
      kind: "note",
      articleId: 32,
    },
  ];
  const f = setup(async () => ({ rows, total: rows.length, limit: 2000 }));
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  await flush();

  const wander = f.hosts.get("discovery-wander");
  wander.querySelector(".discovery-scroll").scrollTop = 180;

  // Ignored when target is an INPUT element
  f.unload.keydown({
    key: "ArrowRight",
    target: { tagName: "INPUT" },
    preventDefault() {},
  });
  assert.equal(
    wander.all().find((n) => n.className === "discovery-step").textContent,
    l10n.t("discovery-encounter", { count: "1" }),
  );
  assert.equal(wander.querySelector(".discovery-scroll").scrollTop, 180);

  // Ignored on other views
  f.ui.view = "rediscover";
  f.unload.keydown({ key: "ArrowRight", preventDefault() {} });
  f.ui.view = "wander";
  await f.ui.renderDiscovery();
  assert.equal(
    wander.all().find((n) => n.className === "discovery-step").textContent,
    l10n.t("discovery-encounter", { count: "1" }),
  );

  // Valid ArrowRight advances wander and resets scrollTop to 0
  wander.querySelector(".discovery-scroll").scrollTop = 180;
  let prevented = false;
  f.unload.keydown({
    key: "ArrowRight",
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(
    wander.all().find((n) => n.className === "discovery-step").textContent,
    l10n.t("discovery-encounter", { count: "2" }),
  );
  assert.equal(wander.querySelector(".discovery-scroll").scrollTop, 0);
});
