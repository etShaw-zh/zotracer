const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { Response, AbortController, TextDecoder, ReadableStream } = globalThis;
const m = () => import("../src/modules/journalVerification.ts");

const target = {
  taskId: "example-journal-needs-source",
  revision: 2,
  issueNumber: 42,
  journal: "示例教育期刊",
  summary: { en: "Find an official feed.", zh: "查找官方订阅源。" },
  instructions: { en: "Open the official site.", zh: "打开官网。" },
  completion: {
    en: "A public feed address is posted.",
    zh: "给出公开订阅地址。",
  },
  url: "https://feeds.example/journal.xml",
  scope: "all",
  methods: ["anonymous-check", "native-manual"],
  expiresAt: "2099-12-31T00:00:00Z",
  sourceId: "example-education-online",
  officialUrl: "https://feeds.example/journal.xml",
};
const manifest = {
  schemaVersion: 1,
  generatedAt: "2026-12-23T00:00:00Z",
  targets: [target],
};
const legacyReport = JSON.parse(
  readFileSync(
    "registry/fixtures/verification/report-anonymous-parsed.json",
    "utf8",
  ),
);

test("manifest validation rejects malformed, unsafe and duplicate targets", async () => {
  const {
    validateVerificationManifest,
    localizedVerificationText,
    sameTargetIdentity,
  } = await m();
  const clean = validateVerificationManifest(manifest);
  assert.equal(clean.targets[0].url, target.url);
  const bad = [
    { ...manifest, schemaVersion: 2 },
    { ...manifest, extra: true },
    { ...manifest, generatedAt: "not-a-date" },
    { ...manifest, targets: "nope" },
    { ...manifest, targets: [target, { ...target }] },
    { ...manifest, targets: [{ ...target, taskId: "Bad ID" }] },
    { ...manifest, targets: [{ ...target, revision: 0 }] },
    { ...manifest, targets: [{ ...target, issueNumber: "42" }] },
    { ...manifest, targets: [{ ...target, journal: " " }] },
    { ...manifest, targets: [{ ...target, summary: { en: "Only English" } }] },
    {
      ...manifest,
      targets: [{ ...target, summary: { en: "x", zh: "y", de: "z" } }],
    },
    {
      ...manifest,
      targets: [
        {
          ...target,
          url: "http://feeds.example/journal.xml",
          officialUrl: undefined,
          sourceId: undefined,
        },
      ],
    },
    {
      ...manifest,
      targets: [
        {
          ...target,
          url: "https://user:pass@feeds.example/journal.xml",
          officialUrl: undefined,
          sourceId: undefined,
        },
      ],
    },
    {
      ...manifest,
      targets: [
        {
          ...target,
          url: "https://feeds.example/journal.xml?token=secret",
          officialUrl: undefined,
          sourceId: undefined,
        },
      ],
    },
    {
      ...manifest,
      targets: [
        {
          ...target,
          url: "https://127.0.0.1/rss",
          officialUrl: undefined,
          sourceId: undefined,
        },
      ],
    },
    { ...manifest, targets: [{ ...target, scope: "pages" }] },
    { ...manifest, targets: [{ ...target, methods: ["native-manual"] }] },
    { ...manifest, targets: [{ ...target, methods: [] }] },
    { ...manifest, targets: [{ ...target, methods: ["browser"] }] },
    { ...manifest, targets: [{ ...target, expiresAt: "tomorrow" }] },
    {
      ...manifest,
      targets: [{ ...target, officialUrl: "https://other.example/rss" }],
    },
    { ...manifest, targets: [{ ...target, sourceId: undefined }] },
    { ...manifest, targets: [{ ...target, rawXml: "<rss/>" }] },
  ];
  for (const item of bad)
    assert.throws(() => validateVerificationManifest(item));
  assert.equal(
    localizedVerificationText(target, "summary", "zh-CN"),
    target.summary.zh,
  );
  assert.equal(
    localizedVerificationText(target, "summary", "en-US"),
    target.summary.en,
  );
  assert.equal(
    localizedVerificationText(target, "summary", "fr-FR"),
    target.summary.en,
  );
  assert.equal(sameTargetIdentity(target, { ...target }), true);
  for (const changed of [
    { url: "https://feeds.example/other.xml" },
    { revision: 3 },
    { issueNumber: 43 },
    { scope: "current-issue" },
    { expiresAt: "2098-01-01T00:00:00Z" },
    { methods: ["anonymous-check"] },
    { taskId: "other" },
  ])
    assert.equal(sameTargetIdentity(target, { ...target, ...changed }), false);
  assert.equal(sameTargetIdentity(null, target), false);
});

test("target lookup supports task IDs, exact source matches and expiry rules", async () => {
  const { findVerificationTarget, isTargetActive, targetMatchesSource } =
    await m();
  const now = Date.parse("2026-12-23T00:00:00Z");
  const clean = {
    schemaVersion: 1,
    generatedAt: "2026-12-23T00:00:00Z",
    targets: [target],
  };
  assert.equal(
    findVerificationTarget(clean, { taskId: target.taskId, now }).taskId,
    target.taskId,
  );
  assert.equal(
    findVerificationTarget(clean, {
      sourceId: target.sourceId,
      officialUrl: target.officialUrl,
      now,
    }).taskId,
    target.taskId,
  );
  assert.equal(
    findVerificationTarget(clean, {
      sourceId: target.sourceId,
      officialUrl: "https://feeds.example/other.xml",
      now,
    }),
    null,
  );
  assert.equal(findVerificationTarget(clean, { taskId: "missing", now }), null);
  assert.equal(
    targetMatchesSource(target, target.sourceId, target.officialUrl),
    true,
  );
  assert.equal(
    targetMatchesSource(target, target.sourceId, "https://evil.example/rss"),
    false,
  );
  assert.equal(targetMatchesSource(target, "other", target.officialUrl), false);
  const expired = { ...target, expiresAt: "2026-12-22T00:00:00Z" };
  const expiredDoc = { ...clean, targets: [expired] };
  assert.equal(isTargetActive(expired, now), false);
  assert.equal(
    findVerificationTarget(expiredDoc, { taskId: target.taskId, now }),
    null,
  );
  assert.equal(
    findVerificationTarget(expiredDoc, {
      taskId: target.taskId,
      now,
      requireActive: false,
    }).taskId,
    target.taskId,
  );
});

test("the manifest is fetched on demand from the fixed public address without caching", async () => {
  const { loadVerificationManifest } = await m();
  const requests = [];
  const timers = new Map();
  const win = {
    AbortController,
    TextDecoder,
    setTimeout(callback, ms) {
      timers.set(callback, ms);
      return callback;
    },
    clearTimeout(callback) {
      timers.delete(callback);
    },
    async fetch(url, options) {
      requests.push({ url, ...options });
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
  const first = await loadVerificationManifest({ win });
  assert.equal(first.targets.length, 1);
  await loadVerificationManifest({ win });
  assert.equal(requests.length, 2);
  assert.equal(
    requests[0].url,
    "https://zotracer.xiaojianjun.cn/community/verification.json",
  );
  assert.equal(requests[0].credentials, "omit");
  assert.equal(requests[0].redirect, "error");
  assert.equal(requests[0].cache, "no-store");
  assert.equal(requests[0].referrerPolicy, "no-referrer");
  assert.equal(timers.size, 0);

  for (const response of [
    new Response(JSON.stringify(manifest), { status: 404 }),
    new Response("<html>login</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    }),
    new Response(JSON.stringify({ ...manifest, schemaVersion: 2 }), {
      status: 200,
    }),
    new Response(JSON.stringify({ ...manifest, targets: "bad" }), {
      status: 200,
    }),
    { ...new Response(), status: 200, redirected: true },
    new Response("x".repeat(300 * 1024), {
      status: 200,
      headers: { "content-length": "307200" },
    }),
    new Response(new Uint8Array([0xff, 0xff]), { status: 200 }),
  ]) {
    const local = { ...win, fetch: async () => response };
    await assert.rejects(
      loadVerificationManifest({ win: local }),
      (error) => error.code === "manifest-unavailable",
    );
  }
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(
    loadVerificationManifest({ win, signal: cancelled.signal }),
    (error) => error.code === "manifest-unavailable",
  );
});

test("confirming a target re-reads the manifest and stops on change, expiry or outage", async () => {
  const { confirmCurrentTarget } = await m();
  const selected = target;
  let calls = 0;
  const load = (value) => async () => {
    calls++;
    if (value instanceof Error) throw value;
    return value;
  };
  let out = await confirmCurrentTarget({
    selected,
    loadManifest: load(manifest),
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  assert.equal(out.status, "ok");
  assert.equal(out.target.url, target.url);
  assert.equal(calls, 1);
  out = await confirmCurrentTarget({
    selected,
    loadManifest: load({
      ...manifest,
      targets: [
        {
          ...target,
          url: "https://feeds.example/new.xml",
          officialUrl: "https://feeds.example/new.xml",
        },
      ],
    }),
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  assert.equal(out.status, "changed");
  out = await confirmCurrentTarget({
    selected,
    loadManifest: load({ ...manifest, targets: [] }),
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  assert.equal(out.status, "changed");
  out = await confirmCurrentTarget({
    selected,
    loadManifest: load(manifest),
    now: Date.parse("2100-01-01T00:00:00Z"),
  });
  assert.equal(out.status, "expired");
  out = await confirmCurrentTarget({
    selected,
    loadManifest: load(new Error("offline")),
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  assert.equal(out.status, "unavailable");
  out = await confirmCurrentTarget({
    selected,
    loadManifest: load({ ...manifest, targets: [{ ...target, revision: 3 }] }),
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  assert.equal(out.status, "changed");
});

test("sample summaries and reports follow the shared report schema without raw content", async () => {
  const {
    buildVerificationReport,
    summarizeVerificationSample,
    verificationErrorCategory,
    verificationReportText,
  } = await m();
  const { validator } = await import("../scripts/registry/schema.mjs");
  const check = validator("verification-report");
  const papers = Array.from({ length: 5 }, (_, i) => ({
    title: "Private article " + i,
    url: "https://publisher.test/paper/" + i,
    authors: i === 4 ? "" : "A. Smith",
    date: "2026-12-19",
    doi: i === 0 ? "" : "10.1234/test." + i,
    abstract: i < 2 ? "Abstract text" : "",
  }));
  const details = { items: papers, total: 30, truncated: true };
  const summary = summarizeVerificationSample(details);
  assert.equal(summary.outcome, "parsed");
  assert.equal(summary.sampleSize, 5);
  assert.equal(summary.truncated, true);
  assert.deepEqual(summary.fields.authors, { valid: 4, denominator: 5 });
  assert.deepEqual(summary.fields.doi, { valid: 4, denominator: 5 });
  assert.deepEqual(summary.fields.abstract, { valid: 2, denominator: 5 });
  assert.deepEqual(summary.fields.title, { valid: 5, denominator: 5 });
  assert.deepEqual(summarizeVerificationSample({ items: [], total: 0 }), {
    outcome: "failed",
    error: "empty",
  });

  const report = buildVerificationReport({
    target,
    details,
    now: new Date("2026-12-23T10:00:00Z"),
    system: "macOS 26.6.2",
    zoteroVersion: "10.0.11",
    pluginVersion: "2.4.0",
  });
  assert.equal(check(report), true, JSON.stringify(check.errors));
  assert.equal(report.taskId, target.taskId);
  assert.equal(report.taskRevision, target.revision);
  assert.equal(report.pluginVersion, "2.4.0");
  assert.equal(report.testedAt, "2026-12-23T10:00:00.000Z");
  assert.equal(report.result.sampleSize, 5);
  assert.equal(report.result.truncated, true);
  const serialized = JSON.stringify(report);
  for (const leaked of [
    target.url,
    "publisher.test",
    "Private article",
    "A. Smith",
    "Abstract text",
  ])
    assert.equal(serialized.includes(leaked), false);
  const text = verificationReportText(report);
  assert.deepEqual(JSON.parse(text), report);
  assert.equal(text.includes(target.url), false);
  assert.equal(text.includes("Private article"), false);

  for (const [code, error] of [
    ["timeout", Object.assign(new Error("x"), { code: "timeout" })],
    ["rate-limited", Object.assign(new Error("x"), { code: "rate-limited" })],
    ["login-page", Object.assign(new Error("x"), { code: "login-page" })],
    ["redirect", Object.assign(new Error("x"), { code: "redirect" })],
    ["too-large", Object.assign(new Error("x"), { code: "too-large" })],
    ["invalid-xml", Object.assign(new Error("x"), { code: "invalid-xml" })],
    ["network", new Error("raw message")],
    ["other", { code: "weird" }],
  ]) {
    const failure = buildVerificationReport({
      target,
      error,
      now: new Date("2026-12-23T10:00:00Z"),
      system: "macOS 26.6.2",
      zoteroVersion: "11.0",
    });
    assert.equal(check(failure), true, JSON.stringify(check.errors));
    assert.equal(failure.result.outcome, "failed");
    assert.equal(failure.result.error, code);
    assert.equal(verificationErrorCategory(error), code);
    assert.deepEqual(JSON.parse(verificationReportText(failure)), failure);
    assert.equal(JSON.stringify(failure).includes("raw message"), false);
  }
  const noReport = buildVerificationReport({
    target,
    details: { items: [], total: 0 },
    now: new Date("2026-12-23T10:00:00Z"),
    system: "macOS 26.6.2",
    zoteroVersion: "10.0.11",
  });
  assert.equal(noReport.result.error, "empty");
  assert.throws(() =>
    buildVerificationReport({
      target,
      details,
      system: "macOS",
      zoteroVersion: "10",
    }),
  );
  // The shared legacy fixture has the same first-version shape.
  assert.equal(legacyReport.formatVersion, 1);
  assert.equal(legacyReport.taskRevision, target.revision);
});

// Minimal DOM for exercising the verification panel without a browser.
class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.hidden = false;
    this.label = "";
    this.className = "";
    this.value = "";
    this.disabled = false;
    this.focused = false;
  }
  get textContent() {
    return (
      this.label +
      this.children.map((child) => child.textContent || "").join("")
    );
  }
  set textContent(value) {
    this.label = String(value);
    this.children = [];
  }
  append(...nodes) {
    for (const child of nodes) {
      if (child === null || child === undefined) continue;
      if (typeof child === "string") {
        this.children.push({ textContent: child });
      } else {
        child.parentElement = this;
        this.children.push(child);
      }
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.label = "";
    this.append(...nodes);
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  getAttribute(key) {
    return this.attributes[key];
  }
  addEventListener(type, listener) {
    (this.listeners[type] ||= []).push(listener);
  }
  click() {
    for (const listener of this.listeners.click || [])
      listener({ preventDefault() {}, target: this });
  }
  focus() {
    this.focused = true;
  }
  querySelector(selector) {
    const cls = selector.startsWith(".") ? selector.slice(1) : null;
    const visit = (el) => {
      if (!el || typeof el !== "object") return null;
      if (cls && (el.className || "").split(/\s+/).includes(cls)) return el;
      for (const child of el.children || []) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    return visit(this);
  }
}
const byClass = (root, cls) => root.querySelector("." + cls);
const allByClass = (root, cls) => {
  const out = [];
  const visit = (el) => {
    if (!el || typeof el !== "object") return;
    if ((el.className || "").split(/\s+/).includes(cls)) out.push(el);
    for (const child of el.children || []) visit(child);
  };
  visit(root);
  return out;
};
const settle = async (n = 8) => {
  for (let i = 0; i < n; i++)
    await new Promise((resolve) => setImmediate(resolve));
};
function makeNode() {
  return (tag, cls = "", text = undefined) => {
    const el = new El(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
}
function panelEnv({ loadManifest, previewDetails, copy = true } = {}) {
  const node = makeNode();
  const opener = new El("button");
  const copied = [];
  const opened = [];
  const win = {
    closed: false,
    AbortController,
    TextDecoder,
    setTimeout,
    clearTimeout,
    navigator: {
      platform: "macOS 26.6.2",
      clipboard: {
        writeText: async (text) => {
          if (!copy) throw new Error("clipboard denied");
          copied.push(text);
        },
      },
    },
    prompt() {},
  };
  const zotero = {
    version: "10.0.11",
    ZoTracer: { version: "2.4.0" },
    launchURL: async (url) => {
      opened.push(url);
      return true;
    },
  };
  return {
    node,
    opener,
    win,
    zotero,
    copied,
    opened,
    loadManifest,
    previewDetails,
  };
}

test("the verification panel reads on demand, shows the target first, and only checks after confirmation", async () => {
  const { createVerificationPanel } = await import(
    "../src/dashboard/journal-verification.mjs"
  );
  let manifests = [manifest];
  let loads = 0;
  const previews = [];
  let resolvePreview;
  const env = panelEnv({
    loadManifest: async () => {
      loads++;
      return manifests[Math.min(loads - 1, manifests.length - 1)];
    },
    previewDetails: async (url, options) => {
      previews.push({ url, ...options });
      return await new Promise((resolve) => {
        resolvePreview = resolve;
      });
    },
  });
  env.zotero.version = "11.0";
  const panel = createVerificationPanel({
    ...env,
    loadManifest: async () => {
      loads++;
      return manifests[Math.min(loads - 1, manifests.length - 1)];
    },
    previewDetails: async (url, options) => {
      previews.push({ url, ...options });
      return await new Promise((resolve) => {
        resolvePreview = resolve;
      });
    },
  });
  assert.equal(panel.element.hidden, true);
  assert.equal(loads, 0);
  panel.openForSource(
    { sourceId: target.sourceId, officialUrl: target.officialUrl },
    env.opener,
  );
  await settle();
  assert.equal(panel.element.hidden, false);
  assert.equal(loads, 1);
  assert.equal(previews.length, 0);
  assert.equal(
    byClass(panel.element, "journal-verify-journal").textContent,
    target.journal,
  );
  assert.equal(byClass(panel.element, "journal-url").textContent, target.url);
  assert.match(byClass(panel.element, "journal-verify-ip").textContent, /IP/);
  assert.match(panel.element.textContent, /example-journal-needs-source/);
  const start = byClass(panel.element, "journal-verify-start");
  assert.ok(start);
  assert.equal(start.disabled, false);

  start.click();
  await settle();
  assert.equal(loads, 2);
  // The target request starts only after the fresh manifest matched.
  assert.equal(previews.length, 1);
  assert.equal(previews[0].url, target.url);
  assert.ok(previews[0].signal);
  assert.equal(previews[0].win, env.win);

  resolvePreview({
    items: [
      {
        title: "One",
        url: "https://publisher.test/1",
        authors: "A",
        date: "2026-12-19",
        doi: "10.1/1",
        abstract: "a",
      },
      {
        title: "Two",
        url: "https://publisher.test/2",
        authors: "",
        date: "2026-12-19",
        doi: "",
        abstract: "",
      },
      {
        title: "Three",
        url: "https://publisher.test/3",
        authors: "B",
        date: "",
        doi: "10.1/3",
        abstract: "",
      },
      {
        title: "Four",
        url: "https://publisher.test/4",
        authors: "C",
        date: "2026-12-19",
        doi: "",
        abstract: "",
      },
      {
        title: "Five",
        url: "https://publisher.test/5",
        authors: "D",
        date: "",
        doi: "",
        abstract: "",
      },
    ],
    total: 30,
    truncated: true,
  });
  await settle();
  const result = byClass(panel.element, "journal-verify-result");
  assert.ok(result);
  assert.match(result.textContent, /4\/5/);
  assert.match(result.textContent, /more than 5/);
  assert.match(result.textContent, /Still unverified/);
  assert.equal(env.copied.length, 0);
  const preview = byClass(panel.element, "journal-verify-report-text");
  assert.equal(preview.hidden, true);
  byClass(panel.element, "journal-verify-view-report").click();
  assert.equal(preview.hidden, false);
  const report = JSON.parse(preview.textContent);
  assert.equal(report.taskId, target.taskId);
  assert.equal(report.taskRevision, target.revision);
  assert.equal(report.zoteroVersion, "11.0");
  assert.equal(report.pluginVersion, "2.4.0");
  assert.deepEqual(report.result.fields.authors, { valid: 4, denominator: 5 });
  assert.equal(preview.textContent.includes(target.url), false);
  assert.equal(preview.textContent.includes("publisher.test"), false);
  byClass(panel.element, "journal-verify-copy").click();
  await settle();
  assert.equal(env.copied.length, 1);
  assert.equal(env.copied[0], preview.textContent);
  const { importVerificationReports, verificationReportEntries } = await import(
    "../scripts/registry/verification-reports.mjs"
  );
  const batch = {
    entries: verificationReportEntries(
      JSON.parse(env.copied[0]),
      "https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-1",
    ),
    tasks: [{ ...target, open: true, public: true }],
    targets: [target],
  };
  const imported = importVerificationReports(batch);
  assert.equal(imported.summary.accepted, 1, JSON.stringify(imported.rejected));
  assert.deepEqual(imported.reports[0].result, report.result);
  assert.equal(imported.reports[0].zoteroVersion, "11.0");
  const repeat = importVerificationReports({ ...batch, previous: imported });
  assert.equal(repeat.summary.accepted, 0);
  assert.equal(repeat.summary.duplicates, 1);
  assert.match(
    byClass(panel.element, "journal-verify-copy-status").textContent,
    /copied/i,
  );
  byClass(panel.element, "journal-verify-open").click();
  await settle();
  assert.deepEqual(env.opened, [
    "https://github.com/etShaw-zh/zotracer/issues/42",
  ]);
  assert.equal(env.opened[0].includes("token"), false);
  panel.close();
  assert.equal(panel.element.hidden, true);
  assert.equal(env.opener.focused, true);
});

test("failed checks preview only a portable error category when copying is unavailable", async () => {
  const { createVerificationPanel } = await import(
    "../src/dashboard/journal-verification.mjs"
  );
  const env = panelEnv({
    loadManifest: async () => manifest,
    previewDetails: async () => {
      throw Object.assign(new Error("sensitive log " + target.url), {
        code: "timeout",
      });
    },
    copy: false,
  });
  const panel = createVerificationPanel(env);
  panel.openForSource(target, env.opener);
  await settle();
  byClass(panel.element, "journal-verify-start").click();
  await settle();
  byClass(panel.element, "journal-verify-copy").click();
  await settle();
  const preview = byClass(panel.element, "journal-verify-report-text");
  assert.equal(preview.hidden, false);
  assert.doesNotMatch(preview.textContent, /sensitive log|https?:/);
  const report = JSON.parse(preview.textContent);
  assert.deepEqual(report.result, { outcome: "failed", error: "timeout" });
  assert.equal(report.zoteroVersion, "10.0.11");
  assert.equal(env.copied.length, 0);
  assert.equal(env.opened.length, 0);
  panel.close();
});

test("changed targets and cancellations never contact the target or create reports", async () => {
  const { createVerificationPanel } = await import(
    "../src/dashboard/journal-verification.mjs"
  );
  let loads = 0;
  let previews = 0;
  let mode = "changed";
  let activeSignal;
  const panel = createVerificationPanel({
    ...panelEnv(),
    node: makeNode(),
    loadManifest: async () => {
      loads++;
      if (mode === "changed") {
        return loads === 1
          ? manifest
          : {
              ...manifest,
              targets: [
                {
                  ...target,
                  url: "https://feeds.example/changed.xml",
                  officialUrl: "https://feeds.example/changed.xml",
                },
              ],
            };
      }
      return manifest;
    },
    previewDetails: async (url, options) => {
      previews++;
      activeSignal = options.signal;
      return await new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(Object.assign(new Error("cancelled"), { code: "cancelled" })),
        );
      });
    },
  });
  const opener = new El("button");
  panel.openForSource(
    { sourceId: target.sourceId, officialUrl: target.officialUrl },
    opener,
  );
  await settle();
  byClass(panel.element, "journal-verify-start").click();
  await settle();
  assert.equal(loads, 2);
  assert.equal(previews, 0);
  assert.match(panel.element.textContent, /changed or was withdrawn/i);
  assert.equal(byClass(panel.element, "journal-verify-result"), null);

  mode = "same";
  panel.openForSource(
    { sourceId: target.sourceId, officialUrl: target.officialUrl },
    opener,
  );
  await settle();
  const baseLoads = loads;
  byClass(panel.element, "journal-verify-start").click();
  await settle();
  assert.equal(loads, baseLoads + 1);
  assert.equal(previews, 1);
  assert.ok(activeSignal);
  const cancel = byClass(panel.element, "journal-verify-cancel");
  assert.ok(cancel);
  cancel.click();
  await settle();
  assert.equal(activeSignal.aborted, true);
  assert.match(panel.element.textContent, /cancelled/i);
  assert.equal(byClass(panel.element, "journal-verify-result"), null);
  panel.close();
  assert.equal(opener.focused, true);
});

test("no-match lookups keep the manual guide, search uses the reviewed list, and load failures degrade", async () => {
  const { createVerificationPanel } = await import(
    "../src/dashboard/journal-verification.mjs"
  );
  let loads = 0;
  let fail = false;
  const panel = createVerificationPanel({
    node: makeNode(),
    ...panelEnv(),
    loadManifest: async () => {
      loads++;
      if (fail) throw new Error("offline");
      return manifest;
    },
  });
  const opener = new El("button");
  panel.openForSource(
    { sourceId: "unknown-source", officialUrl: "https://unknown.example/rss" },
    opener,
  );
  await settle();
  assert.match(
    panel.element.textContent,
    /No reviewed verification target matches/i,
  );
  assert.ok(byClass(panel.element, "journal-verify-manual"));
  assert.equal(loads, 1);
  const search = byClass(panel.element, "journal-verify-input");
  search.value = target.taskId;
  byClass(panel.element, "journal-verify-find").click();
  await settle();
  assert.equal(loads, 2);
  assert.equal(
    byClass(panel.element, "journal-verify-journal").textContent,
    target.journal,
  );
  panel.close();

  fail = true;
  panel.openGeneral(opener);
  await settle();
  assert.match(
    panel.element.textContent,
    /Couldn’t load the verification list/i,
  );
  assert.ok(byClass(panel.element, "journal-verify-manual"));
  assert.match(panel.element.textContent, /No request was sent/i);
  panel.close();
});
