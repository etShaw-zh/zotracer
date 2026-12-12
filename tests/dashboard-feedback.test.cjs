const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let api;
before(async () => {
  api = (await import("../src/dashboard/feedback.mjs")).default;
});
test("feedback collects applied schema and safe technical log fragment, never database paths", async () => {
  const report = await api.collectDiagnostics({
    zotero: {
      version: "7.0.30",
      ZoTracer: {
        Diagnostics: {
          snapshot: () => [
            {
              at: "2026-12-09T12:00:00.000Z",
              event: "storage.ready",
              schemaVersion: 3,
              message: "sk-secret",
            },
            { event: "private title", path: "/Users/private" },
          ],
        },
      },
    },
    version: "v2.0.7",
    manager: {
      getStatistics: async () => ({
        schemaVersion: 3,
        path: "/Users/private",
        items: 99,
      }),
    },
  });
  assert.match(report, /2\.0\.7/);
  assert.match(report, /7\.0\.30/);
  assert.match(report, /Schema: 3/);
  assert.match(report, /storage.ready/);
  assert.doesNotMatch(report, /sk-secret|private|items/);
});
test("feedback remains usable when storage and diagnostics are unavailable", async () => {
  const report = await api.collectDiagnostics({
    zotero: { version: "7" },
    version: "2",
    manager: {
      getStatistics: async () => {
        throw new Error("/Users/private database failed");
      },
    },
  });
  assert.match(report, /Schema: unavailable/);
  assert.doesNotMatch(report, /private/);
});
test("issue draft routes all three templates and carries reviewed text without posting", () => {
  for (const [kind, template] of [
    ["bug", "bug_report.md"],
    ["feature", "feature_request.md"],
    ["migration", "migration_problem.md"],
  ]) {
    const url = new URL(
      api.issueURL(kind, "A & B 中文", "user edited preview"),
    );
    assert.equal(url.origin, "https://github.com");
    assert.equal(url.pathname, "/etShaw-zh/zotracer/issues/new");
    assert.equal(url.searchParams.get("template"), template);
    assert.equal(url.searchParams.get("title"), "A & B 中文");
    assert.equal(url.searchParams.get("body"), "user edited preview");
  }
});
test("oversized drafts are rejected rather than silently truncating reviewed text", () => {
  assert.throws(
    () => api.issueURL("bug", "title", "汉".repeat(20000)),
    /too long/,
  );
  assert.throws(() => api.issueURL("invalid", "title", "body"), /category/);
});

class Element {
  constructor(tag, doc) {
    this.tag = tag;
    this.doc = doc;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.value = "";
    this.isConnected = true;
  }
  append(...nodes) {
    this.children.push(...nodes);
    for (const node of nodes)
      if (node && typeof node === "object") node.parent = this;
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  removeAttribute(key) {
    delete this.attributes[key];
  }
  addEventListener(key, fn) {
    this.listeners[key] = fn;
  }
  focus() {
    this.doc.activeElement = this;
  }
  remove() {
    this.isConnected = false;
    if (this.parent)
      this.parent.children = this.parent.children.filter((n) => n !== this);
  }
  all() {
    return [
      this,
      ...this.children.filter((n) => n?.all).flatMap((n) => n.all()),
    ];
  }
  querySelector(tag) {
    return this.all().find((n) => n.tag === tag);
  }
}
function frontend(statistics = async () => ({ schemaVersion: 3 })) {
  const doc = { activeElement: null };
  doc.documentElement = new Element("root", doc);
  const app = new Element("main", doc);
  app.id = "dashboard-app";
  const trigger = new Element("button", doc);
  trigger.id = "feedback-open";
  trigger.focus();
  const version = new Element("small", doc);
  version.id = "dashboard-version";
  version.textContent = "v2.0.7";
  app.append(trigger, version);
  doc.documentElement.append(app);
  const launched = [],
    copied = [],
    win = {
      navigator: {
        clipboard: { writeText: async (text) => copied.push(text) },
      },
      document: doc,
      addEventListener() {},
    };
  const ui = {
    bind() {},
    manager: { getStatistics: statistics },
    byId: (id) => doc.documentElement.all().find((n) => n.id === id),
    node: (tag, cls, text) =>
      Object.assign(new Element(tag, doc), {
        className: cls,
        textContent: text,
      }),
  };
  api.attach(
    ui,
    { version: "7.0.30", launchURL: (url) => launched.push(url) },
    win,
  );
  ui.bind();
  return {
    doc,
    app,
    trigger,
    ui,
    launched,
    copied,
    find: (id) => ui.byId(id),
    all: () => doc.documentElement.all(),
  };
}
test("feedback dialog previews locally, preserves edits across categories and opens only on explicit click", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  assert.equal(f.app.attributes.inert, "");
  assert.deepEqual(f.launched, []);
  const preview = f.find("feedback-preview"),
    category = f.find("feedback-category");
  assert.match(preview.value, /Steps to reproduce/);
  category.value = "migration";
  category.listeners.change();
  assert.match(preview.value, /failure stage/);
  preview.value = "My reviewed text";
  category.value = "feature";
  category.listeners.change();
  assert.equal(preview.value, "My reviewed text");
  const submit = f.all().find((n) => n.textContent === "Open GitHub draft");
  submit.listeners.click();
  assert.equal(f.launched.length, 0);
  f.find("feedback-summary").value = "My request";
  submit.listeners.click();
  assert.equal(f.launched.length, 1);
  const url = new URL(f.launched[0]);
  assert.equal(url.searchParams.get("body"), "My reviewed text");
  assert.equal(url.searchParams.get("template"), "feature_request.md");
  const panel = f.all().find((n) => n.attributes.role === "dialog");
  let prevented = false;
  panel.listeners.keydown({
    key: "Escape",
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {},
  });
  assert.equal(prevented, true);
  assert.equal(f.app.attributes.inert, undefined);
  assert.equal(f.doc.activeElement, f.trigger);
});
test("closing before diagnostics resolve does not recreate a dialog or overwrite a later draft", async () => {
  let resolve;
  const f = frontend(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = f.ui.openFeedback();
  const panel = f.all().find((n) => n.attributes.role === "dialog");
  panel.listeners.keydown({
    key: "Escape",
    preventDefault() {},
    stopPropagation() {},
  });
  resolve({ schemaVersion: 3 });
  await pending;
  assert.equal(f.find("feedback-preview"), undefined);
  assert.deepEqual(f.launched, []);
});

test(
  "unresponsive storage cannot block preparation of a feedback draft",
  { timeout: 100 },
  async () => {
    const report = await api.collectDiagnostics({
      zotero: { version: "7" },
      version: "2",
      manager: { getStatistics: () => new Promise(() => {}) },
      timeout: 5,
    });
    assert.match(report, /Schema: unavailable/);
  },
);

test("email feedback only pre-fills the versioned subject and copies diagnostics separately", async () => {
  const f = frontend();
  f.find("dashboard-version").textContent = "2.1.0";
  await f.ui.openFeedback();
  assert.ok(f.all().some((n) => n.textContent === "et_shaw@126.com"));
  f.find("feedback-preview").value = "private draft";
  await f.find("feedback-email-copy").listeners.click();
  assert.deepEqual(f.copied, ["et_shaw@126.com"]);
  assert.ok(f.all().some((n) => n.textContent === "Copied"));
  await f.find("feedback-email-diagnostics").listeners.click();
  assert.match(f.copied[1], /ZoTracer: 2.1.0/);
  assert.doesNotMatch(f.copied[1], /private draft/);
  assert.equal(f.launched.length, 0);
  await f.find("feedback-email-send").listeners.click();
  assert.deepEqual(f.launched, [
    "mailto:et_shaw@126.com?subject=" +
      encodeURIComponent("[ZoTracer v2.1.0] Feedback"),
  ]);
});
