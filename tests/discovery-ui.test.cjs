const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../addon/content/dashboard-l10n.js");
const api = require("../addon/content/dashboard-discovery.js");
const configAPI = require("../addon/content/dashboard-ai-config.js");
const transport = require("../addon/content/dashboard-insights.js");
class Element {
  constructor(tag, text = "") {
    this.tag = tag;
    this.textContent = text;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.value = "";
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
  addEventListener(k, fn) {
    this.listeners[k] = fn;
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
    model: require("../addon/content/dashboard-model.js"),
    manager: {
      getDiscoveryEvidence:
        fetch || (async () => ({ rows: [evidence], total: 1, limit: 2000 })),
    },
    openArticle(row) {
      ui.opened = row.articleId;
    },
  };
  const model = {
    buildEvidence: (rows) => rows,
    buildSubscriptionEvidence:
      require("../addon/content/dashboard-discovery-model.js")
        .buildSubscriptionEvidence,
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
    nextWander: (pool) => pool[0],
  };
  const insights = {
    buildPayload: (rows) => ({
      records: rows,
      serialized: JSON.stringify(rows),
      count: rows.length,
      truncated: false,
    }),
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
    { addEventListener: (k, fn) => (unload[k] = fn) },
    { model, insights, now: () => new Date("2020-01-15") },
  );
  return {
    ui,
    hosts,
    unload,
    requests,
    aiConfig,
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
test("insights render payload preview immediately and send directly with loading state on Generate", async () => {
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

  find(f, "discovery-toolbar-action").listeners.click();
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

  f.aiConfig.update({ model: "other-model" });
  assert.equal(
    all(f).some((n) => n.className === "discovery-results"),
    false,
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
  f.aiConfig.update({ apiKey: "configured-key" });
  assert.equal(f.generated, 0);
  assert.ok(
    all(f).some(
      (n) =>
        n.textContent ===
        globalThis.ZoTracerL10n.t("discovery-no-period-evidence"),
    ),
  );
  assert.equal(find(f, "discovery-toolbar-action").disabled, true);
  find(f, "discovery-period-all").listeners.click();
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);
});

test("changing discovery sources updates live preview directly and renders RSS as titles with provenance", async () => {
  const f = setup();
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  f.aiConfig.update({ apiKey: "configured" });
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

test("Insights toolbar opens settings until configured and time changes immediately update live preview", async () => {
  const f = setup();
  let opened = 0;
  f.ui.openAISettings = () => opened++;
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  find(f, "discovery-toolbar-action").listeners.click();
  assert.equal(opened, 1);
  f.aiConfig.update({ apiKey: "configured" });
  assert.equal(find(f, "discovery-generate").disabled, false);
  assert.equal(find(f, "discovery-toolbar-action").disabled, false);
  find(f, "discovery-period-today").listeners.click();
  assert.equal(find(f, "discovery-generate"), undefined);
  assert.equal(find(f, "discovery-toolbar-action").disabled, true);
  assert.ok(
    all(f).some(
      (n) =>
        n.textContent ===
        globalThis.ZoTracerL10n.t("discovery-no-period-evidence"),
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

test("Discovery uses the fixed workspace toolbar and a separate scrolling content shell", async () => {
  const f = setup();
  await f.ui.renderDiscovery();
  const toolbar = f.hosts.get("discovery-toolbar");
  assert.ok(toolbar);
  assert.ok(toolbar.all().some((n) => n.id === "discovery-toolbar-action"));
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
    footer.children.some(
      (n) => n.textContent === globalThis.ZoTracerL10n.t("discovery-next"),
    ),
  );
  assert.ok(
    !wander
      .all()
      .some(
        (n) =>
          n.textContent ===
          globalThis.ZoTracerL10n.t("discovery-wander-source"),
      ),
  );
});

test("Insights custom range defaults to current month to date with separator and renders readable fragment cards with footer CTA", async () => {
  const f = setup();
  f.ui.view = "insights";
  await f.ui.renderDiscovery();
  await flush();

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

test("buildEvidence and openSource preserve annotation identity for reader navigation", async () => {
  const discoveryModel = require("../addon/content/dashboard-discovery-model.js");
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
