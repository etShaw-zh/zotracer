const assert = require("node:assert/strict");
let model;
const { test, before } = require("node:test");
let telemetry;
let settings;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
  telemetry = (await import("../src/dashboard/telemetry.mjs")).default;
  settings = (await import("../src/dashboard/settings.mjs")).default;
});
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function loadSchemaModule() {
  const url = pathToFileURL(
    path.resolve(__dirname, "..", "services", "telemetry", "src", "schema.ts"),
  ).href;
  return import(url);
}

function makeZoteroMock(initialPrefs = {}) {
  const prefs = new Map(Object.entries(initialPrefs));
  const httpCalls = [];
  return {
    prefs,
    httpCalls,
    version: "7.0.32",
    isMac: true,
    locale: "zh-CN",
    Prefs: {
      get: (k) => prefs.get(k),
      set: (k, v) => prefs.set(k, v),
    },
    HTTP: {
      request: async (method, url, opts) => {
        httpCalls.push({ method, url, opts });
        return { status: 204, response: null };
      },
    },
  };
}

test("bucket helpers cover all boundary thresholds cleanly", () => {
  assert.equal(telemetry.activityBucket(0), "0");
  assert.equal(telemetry.activityBucket(499), "<500");
  assert.equal(telemetry.activityBucket(500), "500-1k");
  assert.equal(telemetry.activityBucket(9999), "1k-10k");
  assert.equal(telemetry.activityBucket(10000), "10k-50k");
  assert.equal(telemetry.activityBucket(60000), "50k+");

  assert.equal(telemetry.articleBucket(0), "0");
  assert.equal(telemetry.articleBucket(49), "<50");
  assert.equal(telemetry.articleBucket(150), "50-200");
  assert.equal(telemetry.articleBucket(999), "200-1k");
  assert.equal(telemetry.articleBucket(3000), "1k-5k");
  assert.equal(telemetry.articleBucket(8000), "5k+");

  assert.equal(telemetry.contentBucket(0), "0");
  assert.equal(telemetry.contentBucket(50), "<100");
  assert.equal(telemetry.contentBucket(400), "100-500");
  assert.equal(telemetry.contentBucket(1999), "500-2k");
  assert.equal(telemetry.contentBucket(5000), "2k-10k");
  assert.equal(telemetry.contentBucket(15000), "10k+");

  assert.equal(telemetry.dbSizeBucket(0), "unknown");
  assert.equal(telemetry.dbSizeBucket(512 * 1024), "<1mb");
  assert.equal(telemetry.dbSizeBucket(3 * 1024 * 1024), "1-5mb");
  assert.equal(telemetry.dbSizeBucket(12 * 1024 * 1024), "5-20mb");
  assert.equal(telemetry.dbSizeBucket(50 * 1024 * 1024), "20-100mb");
  assert.equal(telemetry.dbSizeBucket(150 * 1024 * 1024), "100mb+");

  assert.equal(telemetry.activeDaysBucket(0), "0");
  assert.equal(telemetry.activeDaysBucket(6), "<7");
  assert.equal(telemetry.activeDaysBucket(20), "7-30");
  assert.equal(telemetry.activeDaysBucket(60), "30-90");
  assert.equal(telemetry.activeDaysBucket(200), "90-365");
  assert.equal(telemetry.activeDaysBucket(500), "365+");

  const now = new Date("2026-12-09T12:00:00Z");
  assert.equal(telemetry.spanMonthsBucket(null, now), "0");
  assert.equal(telemetry.spanMonthsBucket("2026-12-01T00:00:00Z", now), "<1");
  assert.equal(telemetry.spanMonthsBucket("2026-09-01T00:00:00Z", now), "1-6");
  assert.equal(telemetry.spanMonthsBucket("2025-10-01T00:00:00Z", now), "6-24");
  assert.equal(telemetry.spanMonthsBucket("2023-01-01T00:00:00Z", now), "24+");

  assert.equal(telemetry.libraryCountBucket(0), "0");
  assert.equal(telemetry.libraryCountBucket(1), "1");
  assert.equal(telemetry.libraryCountBucket(4), "2-5");
  assert.equal(telemetry.libraryCountBucket(8), "6+");
});

test("buildTelemetryPayload satisfies the worker schema without leaking secrets or library content", async () => {
  const schemaMod = await loadSchemaModule();
  const zotero = makeZoteroMock({
    "extensions.zotero.sync.autoSync": true,
    "extensions.zotero.sync.server.username": "private_alice",
    "extensions.zotero.sync.storage.protocol": "webdav",
    "extensions.zotero.zotracer.dashboard.aiConfiguration":
      '{"provider":"openai","apiKey":"sk-secret-key"}',
    "extensions.zotero.zotracer.flomo.webhook.url":
      "https://flomoapp.com/iwh/supersecret/123",
    "extensions.zotero.zotracer.dashboard.autoUpdate": true,
  });

  const ui = {
    model,
    getTheme: () => "dark",
    byId: (id) =>
      id === "dashboard-version" ? { textContent: "v2.0.7" } : null,
    libraries: [
      { id: 1, type: "user", name: "My Secret Library" },
      { id: 2, type: "group", name: "Private Lab Group" },
    ],
    publications: [{ id: 10, title: "Confidential Draft Paper" }],
    workspaceRows: () => [
      {
        id: 1,
        libraryId: 1,
        articleId: 50,
        articleTitle: "Secret Paper Title",
        timestamp: "2026-10-01T09:00:00Z",
        activityType: "import_reading",
        topicTags: ["SensitiveTag"],
      },
      {
        id: 2,
        libraryId: 2,
        articleId: 51,
        articleTitle: "Group Paper",
        timestamp: "2026-12-08T10:00:00Z",
        activityType: "highlight_annotation",
      },
    ],
  };

  const now = new Date("2026-12-09T12:00:00Z");
  const payload = telemetry.buildTelemetryPayload({
    ui,
    zotero,
    stats: {
      activities: 1200,
      articles: 88,
      contents: 210,
      schemaVersion: 4,
      bytes: 6 * 1024 * 1024,
      path: "/Users/alice/Zotero/ZoTracer.sqlite",
    },
    historyStatus: { ruleVersion: 4 },
    charteroStatus: { imported: 12 },
    featuresUsed: [
      "overview",
      "reports",
      "rediscover",
      "wander",
      "unknown_feature",
    ],
    locale: "zh-CN",
    now,
  });

  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(
    serialized,
    /private_alice|sk-secret-key|flomoapp|Confidential|Secret Paper|SensitiveTag|ZoTracer\.sqlite/,
  );

  const check = schemaMod.validateTelemetryPayload(payload, now);
  assert.equal(check.ok, true, check.ok ? "" : check.error);
  assert.equal(payload.zoteroSyncStorage, "webdav");
  assert.equal(payload.hasGroupLibraries, true);
  assert.equal(payload.hasAiConfigured, true);
  assert.equal(payload.hasFlomoConfigured, true);
  assert.equal(payload.hasPublications, true);
  assert.deepEqual(payload.featuresUsed, ["overview", "reports"]);
});

test("validateEndpoint, feature tracking, and weekly cadence respect strict opt-in privacy", async () => {
  assert.equal(telemetry.validateEndpoint(""), "");
  assert.equal(
    telemetry.validateEndpoint("https://telemetry.example.com/v1/telemetry"),
    "https://telemetry.example.com/v1/telemetry",
  );
  assert.equal(
    telemetry.validateEndpoint("http://127.0.0.1:8787/v1/telemetry"),
    "http://127.0.0.1:8787/v1/telemetry",
  );
  assert.throws(() =>
    telemetry.validateEndpoint("http://example.com/v1/telemetry"),
  );
  assert.throws(() =>
    telemetry.validateEndpoint("https://user:pass@example.com/v1/telemetry"),
  );

  const zotero = makeZoteroMock({
    "extensions.zotero.zotracer.telemetry.enabled": false,
    "extensions.zotero.zotracer.telemetry.endpoint":
      "https://telemetry.example.com/v1/telemetry",
  });
  const ui = { model, activities: [], libraries: [], debug() {} };

  let reads = 0;
  ui.manager = {
    getTelemetrySummary: async () => {
      reads++;
      return { total: 40, activeDays: 2, articles: 1 };
    },
  };
  // Disabled by default: feature recording and weekly sending are no-ops
  assert.equal(telemetry.recordFeatureUse(zotero, "reports"), false);
  const resDisabled = await telemetry.maybeSendWeekly({ ui, zotero });
  assert.equal(reads, 0);
  assert.deepEqual(resDisabled, { sent: false, reason: "disabled" });
  assert.equal(zotero.httpCalls.length, 0);

  // Enabled: records allowlisted features, sends once per ISO week, then clears features
  zotero.prefs.set("extensions.zotero.zotracer.telemetry.enabled", true);
  assert.equal(telemetry.recordFeatureUse(zotero, "reports"), true);
  assert.equal(telemetry.recordFeatureUse(zotero, "bad-feature"), false);

  const now = new Date("2026-12-09T12:00:00Z");
  const sent1 = await telemetry.maybeSendWeekly({ ui, zotero, now });
  assert.equal(sent1.sent, true);
  assert.equal(zotero.httpCalls.length, 1);
  assert.deepEqual(sent1.payload.featuresUsed, ["reports"]);
  assert.deepEqual(telemetry.readRecordedFeatures(zotero), []);

  // Same week: skipped cleanly
  const sent2 = await telemetry.maybeSendWeekly({
    ui,
    zotero,
    now: new Date("2026-12-10T12:00:00Z"),
  });
  assert.equal(reads, 1);
  assert.deepEqual(sent2, { sent: false, reason: "already-sent" });
  assert.equal(zotero.httpCalls.length, 1);
});

test("onboarding previews the same all-time snapshot as a loaded dashboard without sending or changing settings", async () => {
  const zotero = makeZoteroMock();
  const libraries = [
    { type: "user" },
    { type: "feed" },
    { type: "group", name: "Private group" },
  ];
  const publications = [{ title: "Private publication" }];
  const now = new Date("2026-11-21T12:00:00Z");
  const ui = {
    ready: false,
    model,
    activities: [],
    libraries: [],
    publications: [],
    manager: {
      getStatistics: async () => ({
        activities: 512,
        articles: 74,
        contents: 8,
        schemaVersion: 4,
      }),
      getHistoryBackfillStatus: async () => ({ ruleVersion: 4 }),
      getCharteroImportStatus: async () => ({ imported: 3 }),
      getTelemetrySummary: async () => ({
        activeDays: 45,
        articles: 74,
        total: 512,
        first: "2026-01-13 12:00:00",
      }),
      getDashboardCollections: async (relations) => {
        assert.deepEqual(relations, []);
        return { libraries };
      },
      getDashboardPublications: async () => publications,
    },
  };
  telemetry.attach(ui, zotero);
  const preview = await ui.telemetry.previewSnapshot({ now });
  assert.equal(preview.activeDaysBucket, "30-90");
  assert.equal(preview.spanMonthsBucket, "6-24");
  assert.equal(preview.libraryCountBucket, "2-5");
  assert.equal(preview.hasRssFeeds, true);
  assert.equal(preview.hasGroupLibraries, true);
  assert.equal(preview.hasPublications, true);
  assert.equal(preview.hasCharteroImport, true);
  assert.equal(preview.historyRuleVersion, 4);
  assert.doesNotMatch(JSON.stringify(preview), /Private/);
  assert.equal(zotero.prefs.size, 0);
  assert.equal(zotero.httpCalls.length, 0);
  assert.deepEqual(ui.libraries, []);
  assert.deepEqual(ui.publications, []);
  const removed = { type: "group", available: false };
  Object.assign(ui, {
    ready: true,
    libraries: [...libraries, removed, removed, removed],
    publications,
  });
  ui.manager.getDashboardCollections = ui.manager.getDashboardPublications =
    () => {
      throw new Error("Should reuse the loaded dashboard metadata");
    };
  assert.equal(ui.telemetry.setEnabled(true), true);
  const sent = await ui.telemetry.maybeSendWeekly({ now });
  assert.deepEqual(sent.payload, preview);
  assert.deepEqual(JSON.parse(zotero.httpCalls[0].opts.body), preview);
});

test("an unavailable first-run data source never becomes a misleading empty snapshot", async () => {
  const zotero = makeZoteroMock();
  const ui = {
    model,
    ready: false,
    manager: {
      getStatistics: async () => ({ activities: 0, articles: 0 }),
      getTelemetrySummary: async () => ({ activeDays: 0, first: null }),
      getDashboardCollections: async () => ({ libraries: [{ type: "user" }] }),
      getDashboardPublications: async () => [],
    },
  };
  telemetry.attach(ui, zotero);
  const empty = await ui.telemetry.previewSnapshot();
  assert.equal(empty.activeDaysBucket, "0");
  assert.equal(empty.hasPublications, false);
  for (const name of Object.keys(ui.manager)) {
    const read = ui.manager[name];
    ui.manager[name] = async () => {
      throw new Error("Unavailable");
    };
    await assert.rejects(ui.telemetry.previewSnapshot());
    ui.manager[name] = async () => null;
    await assert.rejects(ui.telemetry.previewSnapshot());
    ui.manager[name] = read;
  }
  assert.equal(zotero.prefs.size, 0);
  assert.equal(zotero.httpCalls.length, 0);
});

test("failed opt-in or opt-out raises an error and never clears feature data on a failed write", () => {
  const key = "extensions.zotero.zotracer.telemetry.enabled";
  const features = "extensions.zotero.zotracer.telemetry.features";
  const zotero = makeZoteroMock({ [key]: true, [features]: '["overview"]' });
  const ui = {};
  telemetry.attach(ui, zotero);
  const set = zotero.Prefs.set;
  zotero.Prefs.set = (k, v) => {
    if (k !== key) set(k, v);
  };
  assert.throws(() => ui.telemetry.setEnabled(false));
  assert.equal(ui.telemetry.isEnabled(), true);
  assert.deepEqual(telemetry.readRecordedFeatures(zotero), ["overview"]);
  zotero.Prefs.set = set;
  assert.equal(ui.telemetry.setEnabled(false), false);
  assert.deepEqual(telemetry.readRecordedFeatures(zotero), []);
  zotero.Prefs.set = () => {
    throw new Error("Unable to write");
  };
  assert.throws(() => ui.telemetry.setEnabled(true));
  assert.equal(ui.telemetry.isEnabled(), false);
  assert.equal(zotero.httpCalls.length, 0);
});

test("opting out while the weekly summary loads cancels the pending send", async () => {
  const zotero = makeZoteroMock({
    "extensions.zotero.zotracer.telemetry.enabled": true,
  });
  const pending = Promise.withResolvers();
  const ui = { model, manager: { getTelemetrySummary: () => pending.promise } };
  telemetry.attach(ui, zotero);
  const sending = ui.telemetry.maybeSendWeekly();
  ui.telemetry.setEnabled(false);
  pending.resolve({
    activeDays: 1,
    total: 1,
    articles: 1,
    first: "2026-09-05 10:00:00",
  });
  assert.deepEqual(await sending, { sent: false, reason: "disabled" });
  assert.equal(zotero.httpCalls.length, 0);
  assert.equal(ui.telemetry.getLastSentAt(), 0);
});

test("settings UI defaults telemetry off, displays JSON preview, and wires manual snapshot send", async () => {
  const zotero = makeZoteroMock();
  const nodes = new Map();
  class MockEl {
    constructor(tag, text) {
      this.tag = tag;
      this.textContent = text ?? "";
      this.children = [];
      this.listeners = {};
      this.attributes = {};
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = "";
    }
    append(...items) {
      for (const item of items) {
        if (typeof item === "string") this.textContent += item;
        else this.children.push(item);
      }
    }
    replaceChildren(...items) {
      this.children = items;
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
    focus() {}
    all() {
      return [
        this,
        ...this.children
          .filter((c) => typeof c?.all === "function")
          .flatMap((c) => c.all()),
      ];
    }
  }
  const host = new MockEl("div");
  const toolbar = new MockEl("div");
  const version = new MockEl("small", "v2.0.7");
  nodes.set("settings-view", host);
  nodes.set("settings-toolbar", toolbar);
  nodes.set("dashboard-version", version);

  const ui = {
    view: "settings",
    model,
    activities: [],
    libraries: [{ id: 1, type: "user", name: "My Library" }],
    publications: [],
    byId: (id) => nodes.get(id) || host.all().find((n) => n.id === id) || null,
    node: (tag, cls, text) => {
      const el = new MockEl(tag, text);
      el.className = cls || "";
      return el;
    },
    number: String,
    compact: String,
    getTheme: () => "system",
    manager: {
      init: async () => {},
      getHistoryBackfillStatus: async () => ({
        status: "complete",
        ruleVersion: 4,
      }),
      getCharteroImportStatus: async () => null,
      startHistoryBackfill: async () => null,
      startCharteroImport: async () => null,
      getStatistics: async () => ({
        activities: 10,
        articles: 2,
        contents: 3,
        schemaVersion: 4,
        bytes: 1024,
      }),
    },
    bind() {},
    debug() {},
  };

  telemetry.attach(ui, zotero);
  settings.attach(ui, zotero, {
    document: { activeElement: null },
    location: {},
  });
  ui.renderSettings();

  const toggle = ui.byId("settings-telemetry-enabled");
  const sendBtn = ui.byId("settings-telemetry-send");
  const endpointInput = ui.byId("settings-telemetry-endpoint");
  assert.ok(toggle);
  assert.equal(toggle.checked, false);
  assert.equal(sendBtn.disabled, true);
  assert.equal(
    telemetry.DEFAULT_ENDPOINT,
    "https://zotracer-telemetry.zotracer.workers.dev/v1/telemetry",
  );
  assert.equal(endpointInput.value, telemetry.DEFAULT_ENDPOINT);
  await new Promise((resolve) => setImmediate(resolve));
  const preview = ui.byId("settings-telemetry-preview");
  const details = ui.byId("settings-telemetry-details");
  assert.equal(preview.textContent, "");
  details.open = true;
  await details.listeners.toggle();
  assert.ok(preview.textContent.includes('"schema": 1'));
  ui.manager.getTelemetrySummary = async () => {
    throw new Error("private");
  };
  await details.listeners.toggle();
  assert.ok(preview.textContent);
  assert.doesNotMatch(preview.textContent, /schema|private/);
  delete ui.manager.getTelemetrySummary;
  assert.equal(zotero.httpCalls.length, 0);

  // Enabling telemetry without overriding uses the built-in default endpoint
  const currentToggle = ui.byId("settings-telemetry-enabled");
  currentToggle.checked = true;
  currentToggle.listeners.change();
  const defaultSendBtn = ui.byId("settings-telemetry-send");
  assert.equal(defaultSendBtn.disabled, false);
  await defaultSendBtn.listeners.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(zotero.httpCalls.length, 1);
  assert.equal(zotero.httpCalls[0].url, telemetry.DEFAULT_ENDPOINT);

  // Editing an invalid URL is a local validation error, never a send failure.
  const invalid = ui.byId("settings-telemetry-endpoint");
  invalid.value = "http://example.com/insecure";
  invalid.listeners.change();
  assert.equal(
    ui.byId("settings-telemetry-endpoint").value,
    telemetry.DEFAULT_ENDPOINT,
  );
  const feedback = () =>
    ui.byId("settings-telemetry-endpoint-feedback").textContent;
  assert.ok(feedback());
  assert.equal(zotero.httpCalls.length, 1);

  // Overriding the endpoint with a local loopback URL routes requests there
  const endpointInput2 = ui.byId("settings-telemetry-endpoint");
  endpointInput2.value = "http://127.0.0.1:8787/v1/telemetry";
  endpointInput2.listeners.change();
  assert.equal(feedback(), "");

  const sendBtn2 = ui.byId("settings-telemetry-send");
  assert.equal(sendBtn2.disabled, false);
  await sendBtn2.listeners.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(zotero.httpCalls.length, 2);
  assert.equal(zotero.httpCalls[1].url, "http://127.0.0.1:8787/v1/telemetry");
});

test("telemetry keeps all-time totals when the dashboard holds only a window", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const ui = {
    model,
    byId: () => null,
    libraries: [{ id: 1, type: "user", name: "Library" }],
    workspaceRows: () => [
      {
        id: 1,
        libraryId: 1,
        articleId: 50,
        timestamp: "2026-12-08T10:00:00Z",
        activityType: "select_tab",
      },
    ],
    allTimeSummary: {
      total: 300,
      articles: 42,
      activeDays: 120,
      first: "2024-01-02 10:00:00",
      last: "2026-12-08 10:00:00",
    },
  };
  const payload = telemetry.buildTelemetryPayload({
    ui,
    zotero: makeZoteroMock(),
    stats: null,
    now,
  });

  assert.equal(payload.activityBucket, telemetry.activityBucket(300));
  assert.equal(payload.articleBucket, telemetry.articleBucket(42));
  assert.equal(payload.activeDaysBucket, telemetry.activeDaysBucket(120));
  assert.equal(
    payload.spanMonthsBucket,
    telemetry.spanMonthsBucket(+model.dateOf("2024-01-02 10:00:00"), now),
  );
});
