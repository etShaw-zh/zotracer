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
    this.hidden = false;
    this.disabled = false;
    this.parentElement = null;
    this.dataset = {};
    this.className = "";
  }
  get isConnected() {
    return (
      this === this.doc.documentElement || !!this.parentElement?.isConnected
    );
  }
  get textContent() {
    return this.children.map((n) => n.textContent ?? n).join("");
  }
  set textContent(value) {
    this.replaceChildren(String(value ?? ""));
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof Element) {
        node.remove();
        node.parentElement = this;
      }
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const node of this.children)
      if (node instanceof Element) node.parentElement = null;
    this.children = [];
    this.append(...nodes);
  }
  contains(node) {
    return this.all().includes(node);
  }
  getAttribute(key) {
    return this.attributes[key] ?? null;
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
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
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(
        (n) => n !== this,
      );
      this.parentElement = null;
    }
  }
  select() {
    this.focus();
    this.selectionStart = 0;
    this.selectionEnd = this.value.length;
  }
  all() {
    return [
      this,
      ...this.children.filter((n) => n?.all).flatMap((n) => n.all()),
    ];
  }
  matches(selector) {
    if (selector === "[hidden]") return this.hidden;
    if (selector.startsWith("#")) return this.id === selector.slice(1);
    if (selector.startsWith("."))
      return this.className.split(" ").includes(selector.slice(1));
    return this.tag === selector;
  }
  closest(selector) {
    return this.matches(selector)
      ? this
      : (this.parentElement?.closest(selector) ?? null);
  }
  querySelector(selector) {
    return (
      this.all()
        .slice(1)
        .find((n) => n.matches(selector)) ?? null
    );
  }
}
function frontend(statistics = async () => ({ schemaVersion: 3 }), launcher) {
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
    node: (tag, cls = "", text) =>
      Object.assign(new Element(tag, doc), {
        className: cls,
        textContent: text,
      }),
  };
  api.attach(
    ui,
    { version: "7.0.30", launchURL: launcher || ((url) => launched.push(url)) },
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
    field: (key) => {
      const el = ui.byId("feedback-" + key);
      assert.ok(el, "Missing feedback-" + key);
      return el;
    },
    click(key) {
      const el = this.field(key);
      assert.ok(!el.disabled, "Disabled feedback-" + key);
      return el.listeners.click({ target: el, currentTarget: el });
    },
    type(key, value) {
      const el = this.field(key);
      assert.ok(
        !el.readOnly && !el.disabled,
        "Blocked input for feedback-" + key,
      );
      el.value = value;
      el.listeners.input({ target: el, currentTarget: el });
    },
    include(checked) {
      const el = this.field("include");
      el.checked = checked;
      el.listeners.change({ target: el, currentTarget: el });
    },
    all: () => doc.documentElement.all(),
  };
}
test("feedback dialog previews locally, preserves edits across categories and opens only on explicit click", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  assert.equal(f.app.attributes.inert, "");
  assert.deepEqual(f.launched, []);
  f.click("mode-preview");
  assert.match(f.field("preview").value, /Steps to reproduce/);
  f.click("kind-migration");
  assert.match(f.field("preview").value, /failure stage/);
  f.type("preview", "My reviewed text");
  f.click("kind-feature");
  assert.equal(f.field("preview").value, "My reviewed text");
  if (!f.field("submit").disabled) await f.click("submit");
  assert.equal(f.launched.length, 0);
  f.type("summary", "My request");
  await f.click("submit");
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
  f.type("field-problem", "private draft");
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

test("category buttons switch prompts, preserve all three answers and keep them in the generated draft", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  assert.equal(f.field("kind-bug").getAttribute("aria-pressed"), "true");
  f.type("field-problem", "Window flashes");
  f.type("field-steps", "Open the panel");
  f.type("field-expected", "A stable window");
  for (const [kind, fields] of [
    ["feature", ["context", "proposal", "extra"]],
    ["migration", ["source", "migration", "result"]],
  ]) {
    f.click("kind-" + kind);
    assert.equal(f.field("kind-" + kind).getAttribute("aria-pressed"), "true");
    assert.equal(f.field("kind-bug").getAttribute("aria-pressed"), "false");
    assert.deepEqual(
      fields.map((id) => f.field("field-" + id).value),
      ["Window flashes", "Open the panel", "A stable window"],
    );
    f.click("mode-preview");
    for (const line of ["Window flashes", "Open the panel", "A stable window"])
      assert.ok(f.field("preview").value.includes(line));
    f.click("mode-form");
  }
  assert.deepEqual(f.launched, []);
  assert.deepEqual(f.copied, []);
});

test("excluding diagnostics applies to preview, full copy and the outgoing GitHub link", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  f.type("summary", "Broken layout");
  f.type("field-problem", "Sidebar covers a button");
  assert.equal(f.field("include").checked, true);
  assert.match(f.field("diagnostics").value, /Schema: 3/);
  f.type("diagnostics", "Edited technical detail");
  f.click("mode-preview");
  assert.match(f.field("preview").value, /Edited technical detail/);
  f.click("mode-form");
  f.include(false);
  f.click("mode-preview");
  const body = f.field("preview").value;
  const metadata =
    /Edited technical detail|Diagnostics|ZoTracer:|Zotero:|Schema:|Recent technical events/;
  assert.match(body, /Sidebar covers a button/);
  assert.doesNotMatch(body, metadata);
  await f.click("copy-draft");
  assert.equal(f.copied.length, 1);
  assert.match(f.copied[0], /Broken layout/);
  assert.ok(f.copied[0].includes(body));
  assert.doesNotMatch(f.copied[0], metadata);
  assert.deepEqual(f.launched, []);
  await f.click("submit");
  assert.equal(f.launched.length, 1);
  const url = new URL(f.launched[0]);
  assert.equal(url.searchParams.get("title"), "Broken layout");
  assert.equal(url.searchParams.get("body"), body);
});

test("edited preview survives close only in its dashboard and a confirmed reset regenerates from the form", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  f.type("summary", "Session title");
  f.type("field-problem", "Original answer");
  f.include(false);
  f.click("mode-preview");
  f.type("preview", "Reviewed text only");
  const dialog = f.all().find((n) => n.getAttribute("role") === "dialog");
  const backdrop = dialog.parentElement;
  backdrop.listeners.click({ target: backdrop });
  assert.equal(f.find("feedback-summary"), undefined);
  const other = frontend();
  await other.ui.openFeedback();
  assert.equal(other.field("summary").value, "");
  assert.equal(other.field("field-problem").value, "");
  await f.ui.openFeedback();
  assert.equal(f.field("summary").value, "Session title");
  assert.equal(f.field("include").checked, false);
  assert.equal(f.field("preview").value, "Reviewed text only");
  f.click("reset");
  assert.equal(f.field("confirm").closest("[hidden]"), null);
  f.click("cancel");
  assert.ok(f.field("confirm").closest("[hidden]"));
  assert.equal(f.field("preview").value, "Reviewed text only");
  f.click("reset");
  f.click("confirm");
  assert.match(f.field("preview").value, /Original answer/);
  assert.doesNotMatch(f.field("preview").value, /Reviewed text only|Schema:/);
  assert.deepEqual(f.launched, []);
});

test("Escape preserves form edits and only a confirmed clear discards them", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  f.type("summary", "Keep unless cleared");
  f.type("field-problem", "Text typed before Escape");
  const dialog = f.all().find((n) => n.getAttribute("role") === "dialog");
  dialog.listeners.keydown({
    key: "Escape",
    preventDefault() {},
    stopPropagation() {},
  });
  await f.ui.openFeedback();
  assert.equal(f.field("field-problem").value, "Text typed before Escape");
  f.click("clear");
  assert.equal(f.field("confirm").closest("[hidden]"), null);
  f.click("cancel");
  assert.ok(f.field("confirm").closest("[hidden]"));
  assert.equal(f.field("summary").value, "Keep unless cleared");
  f.click("clear");
  f.click("confirm");
  assert.equal(f.field("summary").value, "");
  assert.equal(f.field("field-problem").value, "");
  f.click("mode-preview");
  assert.doesNotMatch(f.field("preview").value, /Text typed before Escape/);
  assert.deepEqual(f.launched, []);
});

test("overlong encoded text can be copied intact and only opens a blank GitHub issue explicitly", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  const body = "汉".repeat(1000) + " - final words";
  f.type("summary", "A long report");
  f.type("field-problem", body);
  if (!f.field("submit").disabled) await f.click("submit");
  assert.deepEqual(f.launched, []);
  assert.deepEqual(f.copied, []);
  assert.equal(f.field("open-empty").closest("[hidden]"), null);
  await f.click("copy-draft");
  assert.ok(f.copied[0].includes(body));
  await f.click("open-empty");
  assert.equal(f.launched.length, 1);
  const url = new URL(f.launched[0]);
  assert.equal(
    url.origin + url.pathname,
    "https://github.com/etShaw-zh/zotracer/issues/new",
  );
  assert.ok(!url.searchParams.has("title") && !url.searchParams.has("body"));
});

test("delayed diagnostics leave typed answers and a prior opt-out untouched", async () => {
  let resolve;
  const f = frontend(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = f.ui.openFeedback();
  f.type("summary", "Entered while waiting");
  f.type("field-problem", "Local edits");
  f.include(false);
  resolve({ schemaVersion: 30 });
  await pending;
  assert.equal(f.field("summary").value, "Entered while waiting");
  assert.equal(f.field("field-problem").value, "Local edits");
  assert.equal(f.field("include").checked, false);
  f.click("mode-preview");
  assert.match(f.field("preview").value, /Local edits/);
  assert.doesNotMatch(f.field("preview").value, /Schema: 30/);
  assert.deepEqual(f.launched, []);
});

test("diagnostics open independently of consent and Tab stays within either editing mode", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  const toggle = f.field("toggle-diagnostics");
  const dialog = f.all().find((el) => el.getAttribute("role") === "dialog");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  f.include(false);
  f.click("toggle-diagnostics");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(f.field("include").checked, false);
  assert.equal(f.field("diagnostics").closest("[hidden]"), null);
  f.click("toggle-diagnostics");
  assert.ok(f.field("diagnostics").closest("[hidden]"));
  const tab = (shiftKey) =>
    dialog.listeners.keydown({ key: "Tab", shiftKey, preventDefault() {} });
  f.field("discussions").focus();
  tab(false);
  assert.equal(f.doc.activeElement, f.field("mode-preview"));
  f.click("mode-preview");
  assert.equal(f.doc.activeElement, f.field("mode-form"));
  tab(true);
  assert.equal(f.doc.activeElement, f.field("discussions"));
  assert.deepEqual(f.launched, []);
});

test("external launch failures keep the final draft editable and distinguish email and GitHub errors", async () => {
  for (const launch of [
    async () => false,
    async () => {
      throw Error("No handler");
    },
  ]) {
    const f = frontend(undefined, launch);
    await f.ui.openFeedback();
    f.type("summary", "Feedback title");
    f.click("mode-preview");
    f.type("preview", "Edited report");
    await f.click("submit");
    assert.match(f.field("notice").textContent, /open GitHub/i);
    await f.click("email-send");
    assert.match(f.field("notice").textContent, /email app/i);
    assert.equal(f.field("preview").value, "Edited report");
    assert.equal(f.field("preview").readOnly, false);
  }
});

test("a manually revised body is authoritative, with no stale inclusion flag on the read-only form", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  f.type("summary", "Edited preview");
  f.click("mode-preview");
  f.type("preview", "No technical details here");
  f.click("mode-form");
  assert.ok(f.field("include").closest("[hidden]"));
  assert.ok(f.field("field-problem").readOnly);
  await f.click("submit");
  assert.equal(
    new URL(f.launched[0]).searchParams.get("body"),
    "No technical details here",
  );
  f.click("reset");
  f.click("confirm");
  assert.equal(f.field("include").closest("[hidden]"), null);
  assert.match(f.field("preview").value, /Schema: 3/);
});
test("Escape and further typing cancel the in-place confirmation without discarding edits", async () => {
  const f = frontend();
  await f.ui.openFeedback();
  f.type("summary", "Keep this title");
  f.click("clear");
  const panel = f.all().find((el) => el.getAttribute("role") === "dialog");
  panel.listeners.keydown({
    key: "Escape",
    preventDefault() {},
    stopPropagation() {},
  });
  assert.equal(f.field("summary").value, "Keep this title");
  assert.ok(f.field("confirm").closest("[hidden]"));
  assert.equal(f.doc.activeElement, f.field("clear"));
  f.click("clear");
  f.type("field-problem", "New text");
  assert.ok(f.field("confirm").closest("[hidden]"));
  assert.equal(f.field("field-problem").value, "New text");
});

test("late diagnostics cannot replace the confirmation buttons with external actions", async () => {
  let resolve;
  const f = frontend(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const waiting = f.ui.openFeedback();
  f.type("summary", "Keep this draft");
  f.click("clear");
  resolve({ schemaVersion: 5 });
  await waiting;
  assert.equal(f.field("confirm").closest("[hidden]"), null);
  assert.ok(f.field("submit").closest("[hidden]"));
  f.click("cancel");
  assert.equal(f.field("summary").value, "Keep this draft");
  assert.match(f.field("diagnostics").value, /Schema: 5/);
  assert.deepEqual(f.launched, []);
});
