const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let l10n;
let dashboardModel;
let discoveryModel;
let api;
let configAPI;
before(async () => {
  l10n = (await import("../src/dashboard/l10n.mjs")).default;
  dashboardModel = (await import("../src/dashboard/model.mjs")).default;
  discoveryModel = (await import("../src/dashboard/discovery-model.mjs"))
    .default;
  api = (await import("../src/dashboard/discovery.mjs")).default;
  configAPI = (await import("../src/dashboard/ai-config.mjs")).default;
});
let transport;
before(async () => {
  transport = (await import("../src/dashboard/insights.mjs")).default;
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
    if (selector === "[data-preview-select]") {
      return this.all().filter(
        (n) => n.attributes?.["data-preview-select"] !== undefined,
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
  const history = options.history || [];
  let generated = 0;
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
      listInsightRuns: async ({ limit = 100, offset = 0 } = {}) =>
        history.slice(offset, offset + limit).map((r) => ({
          ...r,
          recordCount: r.records.length,
          resultCount: r.results.length,
        })),
      getInsightRun: async (id) => history.find((r) => r.id === id) || null,
      saveInsightRun: async (run) => {
        if (options.saveError) throw Error("storage");
        history.push(JSON.parse(JSON.stringify(run)));
        return run;
      },
      deleteInsightRun: async (id) => {
        if (options.deleteError) throw Error("delete failed");
        const index = history.findIndex((r) => r.id === id);
        if (index === -1) return false;
        history.splice(index, 1);
        return true;
      },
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
  const insights = {
    buildPayload: transport.buildPayload,
    validateEndpoint: (x) => x,
    generate: async (...args) => {
      generated++;
      if (options.generate) return options.generate(...args);
      return [
        { title: "Observation", text: "A connection", evidenceIds: ["e1"] },
      ];
    },
  };
  const zotero = { HTTP: { request: async (...args) => requests.push(args) } };
  const aiConfig = configAPI.createStore({
    validateEndpoint: transport.validateEndpoint,
  });
  ui.aiConfig = aiConfig;
  api.attach(
    ui,
    zotero,
    {
      addEventListener: (k, fn) => (unload[k] = fn),
      removeEventListener: (k, fn) => {
        if (unload[k] === fn) delete unload[k];
      },
    },
    { model, insights, now: () => new Date("2020-01-15") },
  );
  return {
    ui,
    model,
    hosts,
    unload,
    requests,
    aiConfig,
    history,
    get generated() {
      return generated;
    },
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
  assert.equal(f.generated, 0);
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
  assert.equal(f.generated, 0);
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
test("insights open a material panel and send explicitly while preserving existing results", async () => {
  let resolveGenerate;
  const f = setup(undefined, {
    generate: () =>
      new Promise((resolve) => {
        resolveGenerate = resolve;
      }),
  });
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();
  find(f, "discovery-toolbar-action").listeners.click();
  assert.equal(find(f, "discovery-endpoint"), undefined);
  assert.ok(all(f).some((n) => n.className === "discovery-payload"));
  assert.equal(find(f, "discovery-generate").disabled, true);
  assert.equal(f.generated, 0);

  f.aiConfig.selectProvider("custom");
  f.aiConfig.update({ endpoint: "https://example.test/v1" });
  f.aiConfig.update({ model: "test-model", apiKey: "test-key" });
  assert.equal(f.generated, 0);
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);

  find(f, "discovery-generate").listeners.click();
  assert.equal(f.generated, 1);
  assert.ok(all(f).some((n) => n.className === "discovery-insights-loading"));
  assert.ok(all(f).some((n) => n.className === "discovery-spinner"));
  assert.equal(find(f, "discovery-toolbar-action").disabled, true);

  resolveGenerate([
    { title: "Observation", text: "A connection", evidenceIds: ["e1"] },
  ]);
  await flush();
  assert.equal(
    all(f).some((n) => n.className === "discovery-insights-loading"),
    false,
  );
  assert.ok(all(f).some((n) => n.className === "discovery-results"));
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);

  find(f, "discovery-toolbar-action").listeners.click();
  f.aiConfig.update({ model: "other-model" });
  assert.equal(
    all(f).some((n) => n.className === "discovery-results"),
    true,
  );
  assert.ok(all(f).some((n) => n.className === "discovery-payload"));
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.equal(f.generated, 1);
});

test("configured insights distinguish an empty recent period from missing AI settings and allow all history", async () => {
  const old = {
    id: "old",
    articleKey: "a",
    title: "Older article",
    text: "Recorded thought",
    timestamp: "2018-06-01 12:00:00",
    tags: [],
    kind: "note",
    articleId: 42,
  };
  const f = setup(async () => ({ rows: [old], total: 1, limit: 2000 }));
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();
  find(f, "discovery-toolbar-action").listeners.click();
  f.aiConfig.update({ apiKey: "configured-key" });
  assert.equal(f.generated, 0);
  assert.ok(
    all(f).some(
      (n) => n.textContent === l10n.t("discovery-no-period-evidence"),
    ),
  );
  assert.equal(find(f, "discovery-generate")?.disabled ?? true, true);
  find(f, "discovery-period-all").listeners.click();
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);
});

test("changing discovery sources updates live preview directly and renders RSS as titles with provenance", async () => {
  const f = setup();
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  f.aiConfig.update({ apiKey: "configured" });
  find(f, "discovery-toolbar-action").listeners.click();
  assert.equal(find(f, "discovery-generate").disabled, false);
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
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.ok(all(f).some((n) => n.className === "discovery-material-badge"));
  f.ui.view = "rediscover";
  await f.ui.renderDiscovery();
  assert.ok(
    all(f).some(
      (n) =>
        n.className === "discovery-article-heading" &&
        n.textContent === "A recorded RSS title",
    ),
  );
  assert.equal(f.generated, 0);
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

test("Insights panel offers AI settings and date changes only update the draft", async () => {
  const f = setup();
  let opened = 0;
  f.ui.openAISettings = () => opened++;
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  find(f, "discovery-toolbar-action").listeners.click();
  find(f, "insights-ai-settings").listeners.click();
  assert.equal(opened, 1);
  f.aiConfig.update({ apiKey: "configured" });
  find(f, "discovery-toolbar-action").listeners.click();
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);
  find(f, "discovery-period-today").listeners.click();
  assert.equal(find(f, "discovery-generate"), undefined);
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);
  assert.ok(
    all(f).some(
      (n) => n.textContent === l10n.t("discovery-no-period-evidence"),
    ),
  );
  assert.equal(f.generated, 0);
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
  assert.equal(f.generated, 0);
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
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  assert.ok(toolbar.all().some((n) => n.id === "discovery-toolbar-action"));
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

test("Insights custom range defaults to current month to date with separator and renders readable fragment cards with footer CTA", async () => {
  const f = setup();
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();

  find(f, "discovery-toolbar-action").listeners.click();
  find(f, "discovery-period-custom").listeners.click();
  assert.equal(find(f, "discovery-date-from").value, "2020-01-01");
  assert.equal(find(f, "discovery-date-to").value, "2020-01-15");
  assert.ok(
    all(f).some(
      (n) => n.className === "custom-dates-sep" && n.textContent === "—",
    ),
  );
  assert.equal(
    all(f).some((n) => n.className === "discovery-range-error"),
    false,
  );

  const host = f.hosts.get("discovery-insights");
  const cards = host
    .all()
    .filter((n) => n.className === "discovery-preview-item");
  assert.equal(cards.length, 1);
  assert.ok(cards[0].all().some((n) => n.textContent === "A research thought"));
  const footer = host
    .all()
    .find((n) => n.className === "discovery-content-actions");
  assert.equal(footer.hidden, false);
  assert.ok(footer.all().some((n) => n.id === "discovery-generate"));
});

test("saved insights survive draft changes and a newly opened dashboard", async () => {
  const f = setup();
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();
  f.aiConfig.update({ apiKey: "configured" });
  find(f, "discovery-toolbar-action").listeners.click();
  assert.equal(f.generated, 0);
  await find(f, "discovery-generate").listeners.click();
  await flush();
  assert.equal(f.history.length, 1);
  assert.ok(find(f, "insights-current-result"));
  find(f, "discovery-toolbar-action").listeners.click();
  find(f, "discovery-period-today").listeners.click();
  assert.ok(find(f, "insights-current-result"));
  assert.ok(all(f).some((n) => n.textContent === "A connection"));
  assert.equal(f.generated, 1);
  const reopened = setup(undefined, { history: f.history });
  reopened.ui.view = "insights";
  await reopened.ui.renderDiscovery();
  await flush();
  assert.ok(all(reopened).some((n) => n.textContent === "A connection"));
  assert.ok(all(reopened).some((n) => n.textContent === "A research thought"));
  assert.equal(reopened.generated, 0);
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

test("insights history switches runs, loads more, and supports two-step deletion", async () => {
  const makeRun = (id, createdAt, title, findingText) => ({
    id,
    createdAt,
    title,
    provider: "openai",
    model: "test-model",
    endpoint: "https://example.test/v1",
    source: "personal",
    sourceIds: null,
    sourceNames: [],
    range: {
      period: "month",
      start: "2020-01-01T00:00:00.000Z",
      end: "2020-01-15T23:59:59.999Z",
    },
    records: [
      {
        id: "e1",
        title: "Paper",
        text: "A research thought",
        date: "2020-01-02",
        tags: ["topic"],
      },
    ],
    results: [{ title, text: findingText, evidenceIds: ["e1"] }],
  });
  const history = Array.from({ length: 31 }, (_, i) =>
    makeRun(
      `run-${String(i + 1).padStart(8, "0")}`,
      100000 - i * 1000,
      `Insight ${i + 1}`,
      `Body ${i + 1}`,
    ),
  );
  const f = setup(undefined, { history });
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();

  let items = all(f).filter((n) =>
    (n.className || "").includes("insights-history-item"),
  );
  assert.equal(items.length, 30);
  assert.ok(all(f).some((n) => n.textContent === "Body 1"));

  // Switch to the second saved run.
  await items[1].listeners.click();
  await flush();
  assert.ok(all(f).some((n) => n.textContent === "Body 2"));

  // Load more history items (31st entry).
  const loadMore = all(f).find(
    (n) =>
      n.tag === "button" && n.textContent === l10n.t("insights-history-more"),
  );
  assert.ok(loadMore);
  await loadMore.listeners.click();
  await flush();
  items = all(f).filter((n) =>
    (n.className || "").includes("insights-history-item"),
  );
  assert.equal(items.length, 31);

  // Cancel delete keeps record intact; confirm deletes and selects the next run.
  find(f, "insights-delete-run").listeners.click();
  assert.ok(find(f, "insights-delete-confirm"));
  find(f, "insights-delete-cancel").listeners.click();
  assert.equal(find(f, "insights-delete-confirm"), undefined);

  find(f, "insights-delete-run").listeners.click();
  await find(f, "insights-delete-confirm").listeners.click();
  await flush();
  assert.equal(f.history.length, 30);
  assert.equal(
    all(f).some((n) => n.textContent === "Body 2"),
    false,
  );
  assert.ok(all(f).some((n) => n.textContent === "Body 3"));
});

test("save failures stay isolated from composer draft and retry clears pending state", async () => {
  const options = { saveError: true };
  const f = setup(undefined, options);
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();
  f.aiConfig.update({ apiKey: "configured" });

  find(f, "discovery-toolbar-action").listeners.click();
  await find(f, "discovery-generate").listeners.click();
  await flush();

  assert.equal(f.history.length, 0);
  assert.equal(find(f, "insights-composer"), undefined);
  assert.ok(find(f, "insights-retry-save"));
  assert.ok(
    all(f).some((n) => n.textContent === l10n.t("insights-save-failed")),
  );

  // Opening composer for a new draft must not show the save error inside composer.
  find(f, "discovery-toolbar-action").listeners.click();
  const composer = find(f, "insights-composer");
  assert.ok(composer);
  assert.equal(
    composer
      .all()
      .some((n) => n.textContent === l10n.t("insights-save-failed")),
    false,
  );
  find(f, "insights-composer-close").listeners.click();

  // Retry saving once storage recovers.
  options.saveError = false;
  await find(f, "insights-retry-save").listeners.click();
  await flush();
  assert.equal(f.history.length, 1);
  assert.equal(find(f, "insights-retry-save"), undefined);
});

test("composer places range errors inside drawer, handles Escape/busy banner, and cleans up on unload", async () => {
  let resolveGenerate;
  const f = setup(undefined, {
    generate: () => new Promise((resolve) => (resolveGenerate = resolve)),
  });
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();
  f.aiConfig.update({ apiKey: "configured" });

  // Open via empty-state CTA button.
  find(f, "insights-empty-new").listeners.click();
  assert.ok(find(f, "insights-composer"));

  // Invalid custom range error belongs inside composer, never inside history scroll region.
  find(f, "discovery-period-custom").listeners.click();
  find(f, "discovery-date-from").value = "2020-02-01";
  find(f, "discovery-date-from").listeners.change();
  const composer = find(f, "insights-composer");
  const scroll = find(f, "discovery-scroll-insights");
  assert.ok(
    composer.all().some((n) => n.className === "discovery-range-error"),
  );
  assert.equal(
    scroll.all().some((n) => n.className === "discovery-range-error"),
    false,
  );

  // Switch back to Month, start generating, close via Escape, and verify busy banner reopens drawer.
  find(f, "discovery-period-month").listeners.click();
  find(f, "discovery-generate").listeners.click();
  assert.equal(typeof f.unload.keydown, "function");
  f.unload.keydown({ key: "Escape", preventDefault() {} });
  assert.equal(find(f, "insights-composer"), undefined);
  assert.ok(find(f, "insights-view-progress"));
  find(f, "insights-view-progress").listeners.click();
  assert.ok(find(f, "insights-composer"));
  assert.ok(all(f).some((n) => n.className === "discovery-insights-loading"));

  resolveGenerate([
    { title: "Observation", text: "A connection", evidenceIds: ["e1"] },
  ]);
  await flush();
  assert.equal(find(f, "insights-view-progress"), undefined);

  f.unload.unload();
  assert.equal(f.unload.keydown, undefined);
});

test("insights composer supports limit presets (20/50/100) and per-record checkbox selection", async () => {
  const candidates = Array.from({ length: 35 }, (_, i) => ({
    id: `e-${i + 1}`,
    articleKey: `art-${i + 1}`,
    title: `Paper ${i + 1}`,
    text: `Thought ${i + 1}`,
    timestamp: `2020-01-${String((i % 14) + 1).padStart(2, "0")} 12:00:00`,
    tags: ["topic"],
    kind: "note",
    articleId: i + 1,
  }));
  let sentPayload = null;
  const f = setup(
    async () => ({ rows: candidates, total: candidates.length, limit: 2000 }),
    {
      generate: async (args) => {
        sentPayload = args.payload;
        return [
          {
            title: "Synthesis",
            text: "Selected insight",
            evidenceIds: [args.payload.records[0].id],
          },
        ];
      },
    },
  );
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();
  f.aiConfig.update({ apiKey: "configured" });

  find(f, "discovery-toolbar-action").listeners.click();

  // Default limit is 20; 30 items are initially rendered (20 checked, 10 unchecked) + show-more button for remaining 5.
  let checks = all(f).filter((n) => n.className === "discovery-preview-check");
  assert.equal(checks.length, 30);
  assert.equal(checks.filter((c) => c.checked).length, 20);
  assert.ok(find(f, "insights-show-more-candidates"));

  // Switch limit preset to 50 -> all 35 candidates become selected and visible.
  find(f, "insights-limit-50").listeners.click();
  checks = all(f).filter((n) => n.className === "discovery-preview-check");
  assert.equal(checks.length, 35);
  assert.equal(checks.filter((c) => c.checked).length, 35);
  assert.equal(find(f, "insights-show-more-candidates"), undefined);

  // Uncheck the first candidate -> stays visible with .is-unselected and excluded from payload.
  const firstCheck = checks.find(
    (c) => c.attributes["data-preview-select"] === "e-1",
  );
  firstCheck.checked = false;
  firstCheck.listeners.change();
  const itemCards = all(f).filter(
    (n) =>
      n.tag === "article" &&
      (n.className || "").includes("discovery-preview-item"),
  );
  assert.equal(itemCards.length, 35);
  assert.ok(itemCards[0].className.includes("is-unselected"));

  // Generate sends the exact 34 remaining checked items (without e-1).
  await find(f, "discovery-generate").listeners.click();
  await flush();
  assert.equal(sentPayload.count, 34);
  assert.equal(
    sentPayload.records.some((r) => r.id === "e-1"),
    false,
  );

  // Reopen composer, click Clear -> disables Generate and shows empty-selection notice; Select top restores 50-cap (35).
  find(f, "discovery-toolbar-action").listeners.click();
  find(f, "insights-clear-selection").listeners.click();
  assert.equal(find(f, "discovery-generate").disabled, true);
  assert.ok(
    all(f).some((n) => n.textContent === l10n.t("insights-none-selected")),
  );
  find(f, "insights-select-all").listeners.click();
  assert.equal(find(f, "discovery-generate").disabled, false);
  checks = all(f).filter((n) => n.className === "discovery-preview-check");
  assert.equal(checks.filter((c) => c.checked).length, 35);
});

test("insights composer preserves scroll position when toggling checkboxes or showing more, and resets on period change", async () => {
  const candidates = Array.from({ length: 45 }, (_, i) => ({
    id: `e-${i + 1}`,
    articleKey: `art-${i + 1}`,
    title: `Paper ${i + 1}`,
    text: `Thought ${i + 1}`,
    timestamp: `2020-01-${String((i % 14) + 1).padStart(2, "0")} 12:00:00`,
    tags: ["topic"],
    kind: "note",
    articleId: i + 1,
  }));
  const f = setup(async () => ({
    rows: candidates,
    total: candidates.length,
    limit: 2000,
  }));
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();

  find(f, "discovery-toolbar-action").listeners.click();
  const host = f.hosts.get("discovery-insights");
  const getScrollBody = () => host.querySelector(".insights-composer-body");

  getScrollBody().scrollTop = 240;
  const targetCheck = all(f).find(
    (n) => n.attributes?.["data-preview-select"] === "e-25",
  );
  targetCheck.checked = true;
  targetCheck.listeners.change();
  assert.equal(getScrollBody().scrollTop, 240);

  find(f, "insights-show-more-candidates").listeners.click();
  assert.equal(getScrollBody().scrollTop, 240);

  find(f, "discovery-period-all").listeners.click();
  assert.equal(getScrollBody().scrollTop, 0);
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
