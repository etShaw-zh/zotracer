const { test } = require("node:test");
const { EventTarget, Event, AbortController, structuredClone } = globalThis;
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { parse } = require("yaml");
const { loadTS } = require("./helpers/sqlite.cjs");
const { matchJournalSources } = loadTS("src/modules/journalSources.ts", {
  URL,
});
const read = (path) =>
  parse(readFileSync("registry/" + path + ".yaml", "utf8"));
const taxonomy = {
  disciplines: read("taxonomy/disciplines"),
  topics: read("taxonomy/topics"),
};
const education = read("fixtures/journals/example-education");
const research = read("fixtures/journals/example-multidisciplinary");
const [online, issue] = education.sources;
const native = {
  libraryId: 11,
  name: "private",
  url: online.officialUrl,
  updateFailed: true,
};
const view = (
  entries = [education, research],
  sources = [native],
  issues = [],
  info = {},
  recommendations,
) =>
  matchJournalSources(
    {
      origin: "cache",
      revision: "r1",
      checkedAt: "2026-11-18T12:00:00Z",
      entries,
      taxonomy,
      ...info,
    },
    { sources, issues },
    [],
    recommendations,
  );
const tick = () => new Promise((resolve) => setImmediate(resolve));

class Element extends EventTarget {
  constructor(tag, className = "", text = "") {
    super();
    Object.assign(this, {
      tag,
      className,
      children: [],
      attributes: {},
      value: "",
      hidden: false,
      scrollTop: 0,
    });
    this.textContent = text;
  }
  set textContent(text) {
    this.label = String(text);
    this.children = [];
  }
  get textContent() {
    return this.label + this.children.map((el) => el.textContent).join("");
  }
  append(...nodes) {
    for (const el of nodes) {
      el.parentElement = this;
      this.children.push(el);
    }
  }
  replaceChildren(...nodes) {
    this.textContent = "";
    this.append(...nodes);
  }
  setAttribute(name, val) {
    this.attributes[name] = String(val);
  }
  getAttribute(name) {
    return this.attributes[name];
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  all() {
    return [this, ...this.children.flatMap((el) => el.all())];
  }
  contains(el) {
    return this.all().includes(el);
  }
  remove() {
    this.parentElement.children = this.parentElement.children.filter(
      (item) => item !== this,
    );
  }
  focus() {
    this.focused = true;
  }
  async fire(type = "click", props = {}) {
    this.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), props),
    );
    await tick();
  }
}
async function setup(
  initial = view(),
  preview = () => assert.fail("unexpected preview"),
  JournalSubscriptions,
  adaptation,
) {
  const { attach } = require("../src/dashboard/journal-radar.mjs");
  const root = new Element("div");
  root.id = "journal-radar";
  const id = (name) => root.all().find((el) => el.id === "journal-" + name);
  const cls = (name) =>
    root
      .all()
      .filter((el) => el.className.split(" ").includes("journal-" + name));
  const handlers = new Set(),
    refreshes = [],
    links = [],
    copies = [];
  const env = {
    value: initial,
    root,
    id,
    cls,
    handlers,
    refreshes,
    links,
    copies,
    reads: 0,
  };
  const Registry = {
    onChange(fn) {
      handlers.add(fn);
      return () => handlers.delete(fn);
    },
    async refresh(trigger) {
      refreshes.push(trigger);
      if (trigger === "manual") {
        await env.manual?.();
        for (const fn of handlers) fn();
      }
    },
  };
  const JournalSources = {
    adaptation,
    watchAdaptation(id, url, listener) {
      env.watch = { id, url, listener };
      return () => (env.watch = undefined);
    },
    onChange(fn) {
      env.localChange = fn;
      return () => {
        env.localChange = null;
      };
    },
    async read(stop) {
      env.reads++;
      return typeof env.value === "function" ? env.value(stop) : env.value;
    },
  };
  const ui = (env.ui = {
    view: "journal-radar",
    byId: (key) => root.all().find((el) => el.id === key) ?? null,
    node: (...args) => new Element(...args),
    icon: (name) => new Element("svg", name),
    number: String,
  });
  const win = (env.win = Object.assign(new EventTarget(), {
    AbortController,
    document: new EventTarget(),
    navigator: { clipboard: { writeText: (t) => copies.push(t) } },
  }));
  attach(
    ui,
    {
      version: "12.0",
      ZoTracer: { Registry, JournalSources, JournalSubscriptions },
      launchURL: (url) => links.push(url),
    },
    win,
    { preview },
  );
  await ui.renderJournalRadar();
  await tick();
  return env;
}
test("entering shows one row per feed scope and does not access articles, write subscriptions or leak private details", async () => {
  const { cls, id, refreshes, root, handlers, ui } = await setup();
  assert.deepEqual(refreshes, ["enter"]);
  assert.equal(handlers.size, 1);
  assert.equal(cls("summary").length, 5);
  assert.match(cls("summary")[0].textContent, /Official feed subscribed/);
  assert.match(cls("summary")[0].textContent, /failed/i);
  assert.doesNotMatch(root.textContent, /private|https:/);
  assert.match(id("refresh").title, /2026/);
  await cls("summary")[0].fire();
  assert.equal(cls("summary")[0].getAttribute("aria-expanded"), "true");
  assert.match(root.textContent, /0000-0019/);
  assert.match(root.textContent, /Corrected/);
  assert.match(root.textContent, /Invalid/);
  assert.match(root.textContent, /Verified/);
  assert.equal(cls("copy").length, 2);
  await cls("summary")[0].fire();
  assert.equal(cls("copy").length, 0);
  ui.closeJournalRadar();
  assert.equal(handlers.size, 0);
});

test("verification panel is available on demand from the page and source details", async () => {
  const { id, cls, root, ui } = await setup();
  const verify = id("verify");
  assert.ok(verify);
  assert.equal(verify.textContent, "Help verify");
  await verify.fire();
  await tick();
  assert.equal(cls("verification").length, 1);
  assert.match(
    root.textContent,
    /Couldn’t load the verification list|No request was sent/,
  );
  assert.equal(cls("verify-manual").length, 1);
  await cls("verify-close")[0].fire();
  assert.equal(cls("verification")[0].hidden, true);

  await cls("summary")[0].fire();
  const detailButtons = cls("verify-source");
  assert.equal(detailButtons.length, 1);
  await detailButtons[0].fire();
  await tick();
  const panelElement = cls("verification")[0];
  assert.equal(panelElement.hidden, false);
  ui.closeJournalRadar();
  assert.equal(panelElement.hidden, true);
});

test("keyboard field selection, topics, status counts, search and reset share a local view", async () => {
  const e = await setup(),
    { cls, id } = e;
  const input = id("search");
  await id("domains").fire();
  const find = id("find-field");
  find.value = "ed";
  await find.fire("input");
  assert.ok(cls("field").some((b) => b.value === "education"));
  find.value = "CS";
  await find.fire("input");
  const box = cls("field").find((b) => b.value === "computer-science");
  box.checked = true;
  await box.fire("change");
  assert.equal(cls("summary").length, 2);
  await id("fields").fire("keydown", { key: "Escape" });
  assert.equal(id("fields").hidden, true);
  assert.equal(id("domains").focused, true);
  await cls("topic")[0].fire();
  const status = id("status");
  assert.match(
    status.children.find((el) => el.value === "subscribed").textContent,
    /1/,
  );
  status.value = "subscribed";
  await status.fire("change");
  assert.equal(cls("summary").length, 1);
  assert.equal(
    status.children.find((el) => el.value === "subscribed").textContent,
    "Subscribed",
  );
  input.value = "no such title";
  await input.fire("input");
  assert.equal(cls("summary").length, 0);
  assert.match(id("list").textContent, /No feeds or journals match/);
  input.value = "00000019";
  await input.fire("input");
  assert.equal(cls("summary").length, 1);
  assert.equal(e.reads, 1);
  await id("reset").fire();
  assert.equal(cls("summary").length, 5);
  assert.equal(input.value, "");
  assert.equal(status.value, "all");
});

test("manual refresh keeps valid filters, drops retired options and preserves a useful stale catalog", async () => {
  const e = await setup(),
    { cls, id } = e;
  const box = cls("field").find((b) => b.value === "computer-science");
  box.checked = true;
  await box.fire("change");
  id("search").value = "learning";
  await id("search").fire("input");
  let release;
  e.manual = () => new Promise((done) => (release = done));
  e.value = view([research], [], ["private"], { issue: "offline" });
  await id("refresh").fire();
  assert.equal(id("refresh").disabled, true);
  release();
  await tick();
  assert.deepEqual(e.refreshes, ["enter", "manual"]);
  assert.equal(e.reads, 2);
  assert.equal(id("search").value, "learning");
  assert.equal(cls("summary").length, 1);
  assert.match(e.root.textContent, /Refresh failed/);
  assert.match(e.root.textContent, /Status unknown/);
  e.value = view([research], []);
  await id("recheck").fire();
  assert.equal(e.reads, 3);
  assert.equal(e.refreshes.length, 2);
  assert.match(cls("summary")[0].textContent, /Not subscribed/);
  assert.doesNotMatch(e.root.textContent, /private/);
});

test("an empty catalog differs from an unavailable copy and a failed refresh remains retryable", async () => {
  const e = await setup(view([]));
  assert.match(e.root.textContent, /No feeds in the catalog/);
  await e.id("suggest").fire();
  assert.match(e.links[0], /template=registry-journal.yml/);
  e.value = view([], [], [], { origin: "none", issue: "offline" });
  await e.id("refresh").fire();
  assert.match(e.root.textContent, /catalog is unavailable/i);
  e.value = view();
  await e.id("refresh").fire();
  assert.equal(e.cls("summary").length, 5);
  e.manual = () => Promise.reject(Error("untrusted"));
  await e.id("refresh").fire();
  assert.equal(e.cls("summary").length, 5);
  assert.match(e.root.textContent, /Refresh failed/);
  assert.doesNotMatch(e.root.textContent, /untrusted/);
});

test("details copy only usable addresses and issue drafts never include local or search data", async () => {
  const e = await setup();
  e.id("search").value = "00000019";
  await e.id("search").fire("input");
  await e.cls("summary")[0].fire();
  for (const copy of e.cls("copy")) await copy.fire();
  assert.deepEqual(
    e.copies.sort(),
    [online.officialUrl, online.adaptedUrl].sort(),
  );
  await e.cls("feedback")[0].fire();
  assert.match(e.links[0], /template=registry-problem.yml/);
  assert.doesNotMatch(e.links[0], /00000019|private|libraryId/);
  await e.id("reset").fire();
  await e.cls("summary").at(-1).fire();
  assert.match(e.root.textContent, /no longer updates/);
  assert.equal(e.cls("copy").length, 0);
  assert.equal(e.cls("preview").length, 0);
});

test("only explicit previews request the chosen URL, abort superseded work and discard late replies", async () => {
  const jobs = [];
  const e = await setup(
    view(),
    (url, { signal }) =>
      new Promise((resolve, reject) =>
        jobs.push({ url, signal, resolve, reject }),
      ),
  );
  await e.cls("summary")[0].fire();
  assert.equal(jobs.length, 0);
  const [first, second] = e.cls("preview");
  await first.fire();
  await second.fire();
  assert.deepEqual(
    jobs.map((j) => j.url).sort(),
    [online.officialUrl, online.adaptedUrl].sort(),
  );
  assert.equal(jobs[0].signal.aborted, true);
  jobs[1].resolve([
    {
      title: "New article",
      authors: "A Author",
      date: "2026",
      abstract: "<b>text</b>",
      url: "https://publisher.example/paper",
    },
  ]);
  await tick();
  jobs[0].resolve([{ title: "Stale article" }]);
  await tick();
  assert.match(e.root.textContent, /New article/);
  assert.match(e.root.textContent, /A Author/);
  assert.doesNotMatch(e.root.textContent, /Stale article/);
  await e.cls("article")[0].fire();
  assert.deepEqual(e.links, ["https://publisher.example/paper"]);
  await first.fire();
  jobs[2].reject(Error("sensitive"));
  await tick();
  assert.match(e.root.textContent, /Could not load/);
  assert.doesNotMatch(e.root.textContent, /sensitive/);
  await first.fire();
  await e.cls("summary")[1].fire();
  assert.equal(jobs[3].signal.aborted, true);
  await e.cls("preview")[0].fire();
  e.ui.closeJournalRadar();
  assert.equal(jobs[4].signal.aborted, true);
  jobs[4].resolve([{ title: "After leaving" }]);
  await tick();
  assert.doesNotMatch(e.root.textContent, /After leaving/);
});

test("late reads cannot replace a newer catalog or a reopened page", async () => {
  const e = await setup();
  const pending = [];
  e.value = (stop) => new Promise((resolve) => pending.push({ resolve, stop }));
  const [change] = e.handlers;
  change();
  change();
  assert.equal(pending[0].stop(), true);
  pending[1].resolve(view([research]));
  await tick();
  pending[0].resolve(view([education]));
  await tick();
  assert.equal(e.cls("summary").length, 3);
  change();
  e.ui.closeJournalRadar();
  assert.equal(pending[2].stop(), true);
  e.value = view();
  await e.ui.renderJournalRadar();
  pending[2].resolve(view([]));
  await tick();
  assert.equal(e.cls("summary").length, 5);
  assert.equal(e.handlers.size, 1);
});

test("large catalogs render in batches, with long names kept as text", async () => {
  const entries = Array.from({ length: 107 }, (_, i) => ({
    ...education,
    title: "<img>" + "期刊".repeat(120) + i,
    sources: [{ ...issue, sourceId: "batch-" + i }],
  }));
  const e = await setup(view(entries));
  assert.ok(e.cls("summary").length > 0 && e.cls("summary").length < 107);
  assert.match(e.cls("summary")[0].textContent, /<img>/);
  assert.match(e.id("count").textContent, /107/);
  while (e.id("more")) await e.id("more").fire();
  assert.equal(e.cls("summary").length, 107);
});

test("a tools-only catalog revision keeps the journal preview until its address changes", async () => {
  const jobs = [];
  const e = await setup(
    view(),
    (url, { signal }) =>
      new Promise((resolve) => jobs.push({ url, signal, resolve })),
  );
  await e.cls("summary")[0].fire();
  const preview = e.cls("preview")[1];
  await preview.fire();
  const [notify] = e.handlers;
  // Another window refreshed the tools. All snapshots share one revision.
  e.value = view(undefined, undefined, [], { revision: "tools-only" });
  notify();
  await tick();
  assert.equal(jobs[0].signal.aborted, false);
  assert.equal(e.cls("preview")[1], preview);
  jobs[0].resolve([{ title: "Paper from the original address" }]);
  await tick();
  assert.match(e.root.textContent, /Paper from the original address/);

  const updated = structuredClone(education);
  updated.sources[0].adaptedUrl = "https://feeds.example/revised";
  e.value = view([updated, research], undefined, [], { revision: "address" });
  notify();
  await tick();
  assert.equal(jobs[0].signal.aborted, true);
  assert.doesNotMatch(e.root.textContent, /Paper from the original address/);
  assert.equal(jobs.length, 1);
  await e.cls("preview")[1].fire();
  assert.equal(jobs[1].url, updated.sources[0].adaptedUrl);
});

test("a revision changing only journal labels or taxonomy refreshes the controls", async () => {
  const e = await setup();
  const [notify] = e.handlers;
  const updated = { ...education, title: "Revised journal" };
  const entries = [updated, research];
  e.value = view(entries, undefined, [], { revision: "name" });
  notify();
  await tick();
  assert.match(e.cls("summary")[0].textContent, /Revised journal/);

  const renamed = structuredClone(taxonomy);
  const term = renamed.disciplines.entries.find(
    (item) => item.id === "education",
  );
  term.name["en-US"] = "New subject label";
  e.value = view(entries, undefined, [], {
    revision: "terms",
    taxonomy: renamed,
  });
  notify();
  await tick();
  assert.match(e.id("fields").textContent, /New subject label/);
});

test("an unchanged check leaves the preview in place, but a withdrawal with the same revision cancels it", async () => {
  let signal;
  const e = await setup(view(), (_url, options) => {
    signal = options.signal;
    return new Promise(() => {});
  });
  await e.cls("summary")[0].fire();
  const preview = e.cls("preview")[0];
  await preview.fire();
  const [notify] = e.handlers;
  e.value = view(undefined, undefined, [], { issue: "offline" });
  notify();
  await tick();
  assert.equal(signal.aborted, false);
  assert.equal(e.cls("preview")[0], preview);
  assert.match(e.root.textContent, /Refresh failed/);
  const entry = structuredClone(education);
  entry.sources[0] = {
    sourceId: online.sourceId,
    scope: online.scope,
    status: "withdrawn",
    statusReason: "Retired",
  };
  e.value = view([entry, research]);
  notify();
  await tick();
  assert.equal(signal.aborted, true);
  assert.equal(e.cls("copy").length, 0);
  assert.doesNotMatch(e.root.textContent, /Refresh failed/);
});

test("CS in the field picker cannot match the end of mathematics or physics", async () => {
  const entry = {
    ...education,
    classification: {
      primary: "mathematics",
      secondary: ["physics", "computer-science"],
    },
  };
  const e = await setup(view([entry]));
  e.id("find-field").value = "cs";
  await e.id("find-field").fire("input");
  assert.deepEqual(
    e.cls("field").map((el) => el.value),
    ["natural-sciences", "computer-science"],
  );
});

test("HTTP is copy-only, unsafe feeds and discontinued sources have no actionable address", async () => {
  const entry = structuredClone(education);
  entry.sources[0].officialUrl = "http://publisher.example/rss";
  entry.sources[0].adaptedUrl = "https://127.0.0.1/rss";
  const e = await setup(view([entry, research]));
  await e.cls("summary")[0].fire();
  assert.equal(e.cls("address").length, 1);
  assert.equal(e.cls("preview").length, 0);
  await e.cls("copy")[0].fire();
  assert.deepEqual(e.copies, ["http://publisher.example/rss"]);
  await e.cls("summary").at(-1).fire();
  assert.equal(e.cls("address").length, 0);
});

// Only click handlers can cross the native service boundary.
function actions(overrides = {}) {
  return {
    supported: () => true,
    open: () => assert.fail("unexpected open"),
    subscribe: () => assert.fail("unexpected creation"),
    retry: () => assert.fail("unexpected retry"),
    ...overrides,
  };
}

test("subscribe submits the visible preferred address once and preserves active filters and the radar hint", async () => {
  const calls = [];
  let done;
  const e = await setup(
    view([education], []),
    undefined,
    actions({
      subscribe: (...args) => {
        calls.push(args);
        return new Promise((resolve) => (done = resolve));
      },
    }),
  );
  const status = e.id("status");
  status.value = "unsubscribed";
  await status.fire("change");
  const search = e.id("search");
  search.value = "00000019";
  await search.fire("input");
  const [subscribe] = e.cls("subscribe");
  assert.equal(e.cls("subscribe").length, 2);
  assert.equal(e.cls("summary")[0].contains(subscribe), false);
  assert.match(subscribe.getAttribute("aria-label"), /Community feed/);
  assert.equal(subscribe.getAttribute("aria-describedby"), "journal-privacy");
  assert.match(e.id("privacy").textContent, /IP address/);
  assert.equal(e.id("privacy").hidden, false);
  assert.ok(!e.cls("subscribe")[1].getAttribute("aria-describedby"));
  e.win.document.activeElement = subscribe;
  await subscribe.fire();
  await subscribe.fire();
  assert.equal(subscribe.disabled, true);
  assert.match(subscribe.textContent, /Working/);
  assert.deepEqual(calls, [[online.sourceId, online.adaptedUrl]]);
  e.value = view(
    [education],
    [{ ...native, url: online.adaptedUrl, updateFailed: false }],
  );
  done({ status: "created", libraryId: 11, selection: "excluded" });
  await tick();
  assert.match(e.id("notice").textContent, /Schedule/);
  assert.match(e.id("notice").textContent, /示例教育期刊/);
  assert.equal(e.cls("summary").length, 1);
  assert.equal(status.value, "unsubscribed");
  assert.equal(search.value, "00000019");
  assert.equal(search.focused, true);
  assert.deepEqual(e.refreshes, ["enter"]);
});

test("the adapted feed notice stays out of an official-only list", async () => {
  const official = { ...education, sources: [issue] };
  const e = await setup(view([official], []));
  assert.equal(e.id("privacy").hidden, true);
  e.ui.closeJournalRadar();
});

test("a failed refresh leaves the native subscription in place, retries by library ID, and opens it after recovery", async () => {
  const calls = [];
  const failed = { ...native, url: issue.officialUrl };
  let changed;
  const e = await setup(
    view([education], []),
    undefined,
    actions({
      onChange(listener) {
        changed = listener;
      },
      async subscribe(...args) {
        calls.push(args);
        e.value = view([education], [failed]);
        changed();
        return { status: "refresh-failed", libraryId: 11, selection: "all" };
      },
      async retry(...args) {
        calls.push(args);
        e.value = view([education], [{ ...failed, updateFailed: false }]);
        changed();
        return { status: "refreshed", libraryId: 11, selection: "all" };
      },
      async open(...args) {
        calls.push(args);
        return { status: "opened" };
      },
    }),
  );
  e.win.document.activeElement = e.cls("subscribe")[1];
  await e.cls("subscribe")[1].fire();
  assert.equal(e.reads, 2);
  assert.equal(e.cls("retry")[0].focused, true);
  assert.match(e.id("notice").textContent, /update/i);
  assert.match(e.cls("summary")[1].textContent, /failed/);
  assert.equal(e.cls("subscribe").length, 1);
  await e.cls("retry")[0].fire();
  assert.equal(e.reads, 3);
  assert.match(e.id("notice").textContent, /next/i);
  assert.equal(e.cls("retry").length, 0);
  await e.cls("open")[0].fire();
  assert.deepEqual(calls, [
    [issue.sourceId, issue.officialUrl],
    [issue.sourceId, 11],
    [issue.sourceId, 11],
  ]);
});

test("official-only and multiple subscriptions compare variants and target the selected native feed without migration", async () => {
  const opened = [];
  const e = await setup(
    view([education]),
    undefined,
    actions({
      async open(...args) {
        opened.push(args);
        return { status: "opened" };
      },
    }),
  );
  await e.cls("compare")[0].fire();
  assert.equal(e.cls("address").length, 2);
  assert.equal(e.cls("retry").length, 1);
  assert.equal(e.cls("subscribe").length, 1);
  await e.cls("open")[0].fire();
  e.value = view(
    [education],
    [
      native,
      { ...native, libraryId: 18, url: online.adaptedUrl, updateFailed: false },
    ],
  );
  await e.id("recheck").fire();
  assert.match(e.cls("summary")[0].textContent, /possible duplicate/i);
  assert.match(e.cls("native-feeds")[0].textContent, /compare/i);
  assert.doesNotMatch(
    e.cls("native-feeds")[0].textContent,
    /no items|already saved/i,
  );
  assert.equal(e.cls("open").length, 2);
  await e.cls("open")[1].fire();
  assert.deepEqual(opened, [
    [online.sourceId, 11],
    [online.sourceId, 18],
  ]);
  assert.doesNotMatch(e.root.textContent, /private/);
});

test("an equivalent subscription prevents another add and duplicate diagnostics point to the populated feed", async () => {
  const journal = { ...education, sources: [online] };
  const prior = {
    ...native,
    libraryId: 10,
    url: online.aliases[0],
    updateFailed: false,
    itemCount: 20,
  };
  const duplicate = {
    ...native,
    libraryId: 163,
    updateFailed: false,
    itemCount: 0,
  };
  const opened = [];
  const e = await setup(
    view([journal], [prior]),
    undefined,
    actions({
      async open(...args) {
        opened.push(args);
        return { status: "opened" };
      },
    }),
  );
  assert.equal(e.cls("subscribe").length, 0);
  assert.match(e.cls("summary")[0].textContent, /equivalent/i);
  await e.cls("summary")[0].fire();
  assert.match(e.cls("native-feeds")[0].textContent, /add it again/i);
  await e.cls("summary")[0].fire();
  e.value = view([journal], [duplicate, prior]);
  await e.id("recheck").fire();
  assert.match(e.cls("summary")[0].textContent, /possible duplicate/i);
  await e.cls("compare")[0].fire();
  const local = e.cls("native-feeds")[0].textContent;
  assert.match(local, /#163 · Items 0/);
  assert.match(local, /#10 · Items 20/);
  assert.match(local, /already saved.*#10/);
  assert.doesNotMatch(local, /private|https:|legacy/);
  assert.equal(e.cls("subscribe").length, 0);
  assert.equal(e.cls("retry").length, 0);
  for (const button of e.cls("open")) await button.fire();
  assert.deepEqual(opened, [
    [online.sourceId, 163],
    [online.sourceId, 10],
  ]);
});

test("a successful empty check is distinct from an unread count, a failed check and an unknown count", async () => {
  const journal = { ...education, sources: [issue] };
  const sub = {
    ...native,
    url: issue.officialUrl,
    updateFailed: false,
    unreadCount: 0,
  };
  const e = await setup(view([journal], [sub]), undefined, actions());
  await e.cls("summary")[0].fire();
  assert.doesNotMatch(e.cls("summary")[0].textContent, /no items/i);
  for (const itemCount of [0, 8]) {
    e.value = view([journal], [{ ...sub, itemCount }]);
    await e.id("recheck").fire();
    const local = e.cls("native-feeds")[0].textContent;
    assert.equal(
      /no items/i.test(e.cls("summary")[0].textContent),
      itemCount === 0,
    );
    assert.equal(/refresh it in Zotero/i.test(local), itemCount === 0);
    assert.doesNotMatch(local, /duplicate|already saved/i);
  }
  e.value = view([journal], [{ ...sub, updateFailed: true, itemCount: 0 }]);
  await e.id("recheck").fire();
  assert.match(e.cls("summary")[0].textContent, /failed/i);
  assert.doesNotMatch(
    e.cls("native-feeds")[0].textContent,
    /refresh it in Zotero|no items/i,
  );
});

test("an empty subscription stays diagnosable after leaving an unsubscribed filter", async () => {
  const journal = { ...education, sources: [issue] };
  const e = await setup(
    view([journal], []),
    undefined,
    actions({
      async subscribe() {
        e.value = view(
          [journal],
          [
            {
              ...native,
              url: issue.officialUrl,
              updateFailed: false,
              itemCount: 0,
            },
          ],
        );
        return { status: "created", libraryId: 11 };
      },
    }),
  );
  e.id("status").value = "unsubscribed";
  await e.id("status").fire("change");
  await e.cls("subscribe")[0].fire();
  assert.equal(e.cls("summary").length, 0);
  assert.match(e.id("notice").textContent, /refresh it in Zotero/i);
  assert.equal(e.cls("open").length, 1);
});

test("uncertain creation and incomplete reads require an explicit status check before another write", async () => {
  let count = 0;
  const e = await setup(
    view([education], [], ["incomplete"]),
    undefined,
    actions({
      async subscribe() {
        count++;
        return { status: "unknown" };
      },
    }),
  );
  assert.equal(e.cls("subscribe").length, 0);
  e.value = view([education], []);
  await e.cls("check")[0].fire();
  await e.cls("subscribe")[0].fire();
  assert.equal(e.cls("subscribe").length, 1);
  assert.equal(e.cls("check").length, 1);
  assert.match(e.id("notice").textContent, /confirm/i);
  const status = e.id("status");
  assert.match(
    status.children.find((el) => el.value === "unknown").textContent,
    /1/,
  );
  status.value = "unknown";
  await status.fire("change");
  assert.equal(e.cls("summary").length, 1);
  assert.equal(e.cls("check").length, 1);
  await e.id("recheck").fire();
  assert.equal(e.cls("summary").length, 0);
  status.value = "unsubscribed";
  await status.fire("change");
  assert.equal(e.cls("subscribe").length, 2);
  assert.equal(count, 1);
  assert.deepEqual(e.refreshes, ["enter"]);
});

test("unsupported and HTTP-only environments show manual instructions and copy without native writes", async () => {
  const e = await setup(
    view([education, research], []),
    undefined,
    actions({ supported: () => false }),
  );
  assert.equal(e.cls("subscribe").length, 0);
  assert.equal(e.cls("manual").length, 4);
  await e.cls("manual")[0].fire();
  assert.equal(e.cls("manual-help").length, 1);
  await e.cls("copy")[0].fire();
  assert.deepEqual(e.copies, [online.officialUrl]);
  const http = structuredClone(education);
  http.sources[1].officialUrl = "http://publisher.example/rss";
  const supported = await setup(view([http], []), undefined, actions());
  assert.equal(supported.cls("subscribe").length, 1);
  assert.equal(supported.cls("manual").length, 1);
  assert.match(supported.cls("manual")[0].title, /HTTPS/);
  await supported.cls("manual")[0].fire();
  assert.match(supported.cls("manual-help")[0].textContent, /HTTPS/);
});

test("manual add explains the specific limitation in the button and details", async () => {
  for (const [reason, pattern] of [
    ["platform", /macOS/],
    ["version", /Zotero 12\.0/],
    ["api", /feed API/],
    ["stopped", /shutting down/],
  ]) {
    const e = await setup(
      view([education], []),
      undefined,
      actions({
        supported: () => false,
        unsupportedReason: () => reason,
      }),
    );
    const button = e.cls("manual")[0];
    assert.match(button.title, pattern);
    assert.match(button.getAttribute("aria-label"), pattern);
    await button.fire();
    assert.match(e.cls("manual-help")[0].textContent, pattern);
    assert.match(e.cls("manual-help")[0].textContent, /From URL/);
    e.ui.closeJournalRadar();
  }
});

test("manual fallback still requires a confirmed negative and explains a late loss of support", async () => {
  const journal = { ...education, sources: [issue] };
  const e = await setup(
    view([journal], [], ["incomplete"]),
    undefined,
    actions({ supported: () => false }),
  );
  await e.cls("summary")[0].fire();
  assert.equal(e.cls("check").length, 1);
  assert.equal(e.cls("manual-help").length, 0);
  const stale = await setup(
    view([journal], []),
    undefined,
    actions({
      subscribe: async () => ({ status: "unsupported" }),
      unsupportedReason: () => "api",
    }),
  );
  await stale.cls("subscribe")[0].fire();
  assert.match(stale.id("notice").textContent, /feed API/);
  assert.match(stale.cls("manual")[0].title, /feed API/);
});

test("another window's local changes update subscriptions and late action results are discarded on leaving", async () => {
  const handlers = new Set();
  let done;
  const e = await setup(
    view([education], []),
    undefined,
    actions({
      onChange(fn) {
        handlers.add(fn);
        return () => handlers.delete(fn);
      },
      subscribe() {
        return new Promise((resolve) => (done = resolve));
      },
    }),
  );
  const [change] = handlers;
  e.value = view([education], [native]);
  change();
  await tick();
  assert.equal(e.cls("compare").length, 1);
  e.value = view([education], []);
  change();
  await tick();
  assert.equal(e.cls("subscribe").length, 2);
  await e.cls("subscribe")[0].fire();
  e.ui.closeJournalRadar();
  assert.equal(handlers.size, 0);
  await e.ui.renderJournalRadar();
  done({ status: "created", selection: "all" });
  await tick();
  assert.equal(e.id("notice").textContent, "");
  assert.equal(e.cls("subscribe")[0].disabled, false);
  assert.deepEqual(e.refreshes, ["enter", "enter"]);
});

test("opening a native subscription releases busy controls after a filter change, without manual duplicate advice", async () => {
  let finish;
  const e = await setup(
    view(
      [education],
      [{ ...native, url: issue.officialUrl, updateFailed: false }],
    ),
    undefined,
    actions({
      open: () => new Promise((resolve) => (finish = resolve)),
    }),
  );
  await e.cls("open")[0].fire();
  const search = e.id("search");
  search.value = "00000019";
  await search.fire("input");
  finish({ status: "opened" });
  await tick();
  assert.equal(e.cls("open")[0].disabled, false);
  await e.cls("open")[0].fire();
  finish({ status: "unsupported" });
  await tick();
  assert.match(e.id("notice").textContent, /manage this subscription/i);
  assert.doesNotMatch(e.id("notice").textContent, /new feed/i);
});

test("a confirmed create followed by a failed read cannot leave the create button active", async () => {
  const e = await setup(
    view([education], []),
    undefined,
    actions({
      async subscribe() {
        e.value = () => Promise.reject(Error("private subscription"));
        return { status: "created", libraryId: 11 };
      },
    }),
  );
  await e.cls("subscribe")[0].fire();
  assert.ok(e.cls("check").length);
  assert.equal(e.cls("subscribe").length, 0);
  assert.doesNotMatch(e.root.textContent, /private/);
  e.value = view(
    [education],
    [{ ...native, url: online.adaptedUrl, updateFailed: false }],
  );
  await e.id("recheck").fire();
  assert.equal(e.cls("open").length, 1);
  assert.equal(e.cls("subscribe").length, 1);
});

const localRule = {
  enabled: false,
  state: "unchecked",
  fields: ["authors", "date", "doi", "journal", "issn", "abstract"],
};
const checkedAt = Date.parse("2026-12-22T04:05:00Z");
const normalizedPaper = {
  title: "Verified article",
  authors: ["First", "Second"],
  date: "2026-12-18",
  doi: "10.3389/fcomp.2026.123",
  journal: "Test Journal",
  issn: "1234-5679",
  abstract: "Text from the official feed",
  url: "https://www.frontiersin.org/articles/10.3389/fcomp.2026.123",
};

test("an open journal loses its preview on withdrawal and ignores delayed status without rereading the library", async () => {
  let rule = localRule;
  const requests = [];
  const e = await setup(
    view(),
    undefined,
    undefined,
    async (_id, _url, action) => {
      requests.push(action);
      if (action === "preview")
        return { ...localRule, state: "fresh", items: [normalizedPaper] };
      return rule;
    },
  );
  await e.cls("summary")[0].fire();
  assert.equal(e.watch.id, online.sourceId);
  assert.equal(e.watch.url, online.officialUrl);
  await e.cls("preview")[0].fire();
  assert.equal(e.cls("paper").length, 1);
  const delayed = Promise.withResolvers();
  rule = delayed.promise;
  e.watch.listener();
  assert.equal(e.cls("paper").length, 0);
  rule = null;
  e.watch.listener();
  await tick();
  delayed.resolve(localRule);
  await tick();
  assert.equal(e.cls("optimize").length, 0);
  assert.equal(e.cls("preview")[0].disabled, false);
  rule = localRule;
  e.watch.listener();
  await tick();
  assert.equal(e.cls("optimize").length, 1);
  assert.equal(e.reads, 1);
  assert.deepEqual(requests, [
    "status",
    "preview",
    "status",
    "status",
    "status",
  ]);
  e.ui.closeJournalRadar();
  assert.equal(e.watch, undefined);
});

test("local supplements are explicit per official feed, separate from subscriptions, and preview once", async () => {
  const calls = [],
    fallback = [];
  let enabled = false;
  const e = await setup(
    view(),
    async (url) => {
      fallback.push(url);
      return [];
    },
    undefined,
    async (id, url, action) => {
      calls.push([id, url, action]);
      if (action === "enable") enabled = true;
      if (action === "disable") enabled = false;
      if (action === "preview")
        return {
          ...localRule,
          enabled,
          state: "fresh",
          checkedAt,
          verifiedAt: checkedAt,
          items: [normalizedPaper],
        };
      return { ...localRule, enabled };
    },
  );
  assert.deepEqual(calls, []);
  await e.cls("summary")[0].fire();
  const control = e.cls("optimize")[0];
  assert.equal(control.checked, false);
  assert.match(e.root.textContent, /Literature Radar only/);
  assert.match(e.root.textContent, /anonymous/i);
  assert.match(e.cls("supplements")[0].textContent, /Authors.*ISSN/);
  assert.doesNotMatch(e.cls("supplements")[0].textContent, /Date|DOI|Abstract/);
  assert.match(e.cls("access")[0].textContent, /Not checked/);
  assert.deepEqual(calls, [[online.sourceId, online.officialUrl, "status"]]);
  await e.cls("homepage")[0].fire();
  assert.deepEqual(e.links, [education.homepage]);
  control.checked = true;
  await control.fire("change");
  assert.equal(control.checked, true);
  await e.cls("preview")[0].fire();
  assert.deepEqual(fallback, []);
  assert.equal(e.cls("article").length, 1);
  assert.match(e.cls("paper")[0].textContent, /First, Second.*2026-12-18/);
  assert.match(
    e.cls("paper")[0].textContent,
    /Test Journal.*1234-5679.*10\.3389/,
  );
  assert.match(e.cls("access")[0].textContent, /Accessible.*2026/);
  assert.match(
    e.cls("summary")[0].textContent,
    /Official feed subscribed.*failed/,
  );
  control.checked = false;
  await control.fire("change");
  assert.equal(control.checked, false);
  await e.cls("preview")[1].fire();
  assert.deepEqual(fallback, [online.adaptedUrl]);
  assert.deepEqual(
    calls.map((c) => c[2]),
    ["status", "enable", "preview", "disable"],
  );
  assert.equal(e.reads, 1);
});

test("failed local checks support retry and stale results carry both dates, without hiding the official entry", async () => {
  const actions = [];
  const e = await setup(
    view(),
    undefined,
    undefined,
    async (_id, _url, action) => {
      actions.push(action);
      if (action === "status") return localRule;
      if (action === "preview")
        return {
          ...localRule,
          state: "failed",
          error: "access",
          checkedAt,
          items: [normalizedPaper],
        };
      return {
        ...localRule,
        state: "stale",
        error: "limited",
        checkedAt,
        retryAt: checkedAt + 60_000,
        verifiedAt: checkedAt - 7200_000,
        items: [normalizedPaper],
      };
    },
  );
  await e.cls("summary")[0].fire();
  await e.cls("preview")[0].fire();
  assert.match(e.cls("access")[0].textContent, /access.*2026/i);
  assert.equal(e.cls("paper").length, 0);
  assert.equal(e.cls("homepage").length, 1);
  await e.cls("check-retry")[0].fire();
  assert.deepEqual(actions, ["status", "preview", "retry"]);
  assert.match(
    e.cls("access")[0].textContent,
    /rate limit.*2026.*cached.*2026.*2026/i,
  );
  assert.equal(e.cls("paper").length, 1);
  assert.equal(e.cls("copy").length, 2);
});

test("an unavailable rule falls back to official preview, late adapted content is discarded on navigation", async () => {
  const deferred = Promise.withResolvers();
  const fallback = [];
  let cancelled;
  const e = await setup(
    view(),
    async (url) => {
      fallback.push(url);
      return [];
    },
    undefined,
    (id, _url, action, stop) => {
      if (id !== online.sourceId) return null;
      if (action === "preview") cancelled = stop;
      return action === "status" ? localRule : deferred.promise;
    },
  );
  await e.cls("summary")[0].fire();
  await e.cls("preview")[0].fire();
  await e.cls("summary")[1].fire();
  assert.equal(cancelled(), true);
  deferred.resolve({ ...localRule, state: "fresh", items: [normalizedPaper] });
  await tick();
  assert.equal(e.cls("optimize").length, 0);
  assert.equal(e.cls("paper").length, 0);
  await e.cls("preview")[0].fire();
  assert.deepEqual(fallback, [issue.officialUrl]);
});

test("aged local snapshots never assert that an unattempted network check failed", async () => {
  for (const state of ["stale", "failed"]) {
    const e = await setup(view(), undefined, undefined, () => ({
      ...localRule,
      state,
      verifiedAt: checkedAt,
      checkedAt,
    }));
    await e.cls("summary")[0].fire();
    const report = e.cls("access")[0].textContent;
    assert.doesNotMatch(report, /network/i);
    assert.match(report, state === "failed" ? /expired/i : /cached.*2026/i);
    assert.equal(e.cls("check-retry").length, 1);
  }
});

test("failed opt-in stays off and a withdrawn rule cannot trigger another preview or display a private error", async () => {
  const fallback = [];
  const e = await setup(
    view(),
    async (url) => {
      fallback.push(url);
      return [];
    },
    undefined,
    (_id, _url, action) => {
      if (action === "status") return localRule;
      if (action === "enable") throw Error("private details");
      return null;
    },
  );
  await e.cls("summary")[0].fire();
  const toggle = e.cls("optimize")[0];
  toggle.checked = true;
  await toggle.fire("change");
  assert.equal(toggle.checked, false);
  assert.doesNotMatch(e.root.textContent, /private details/);
  await e.cls("preview")[0].fire();
  assert.deepEqual(fallback, []);
  assert.equal(e.cls("optimize").length, 0);
  assert.equal(e.cls("paper").length, 0);
  assert.match(e.cls("adaptation")[0].textContent, /rule.*Zotero/i);
  assert.equal(e.cls("copy").length, 2);
});

const recommended = (
  entries,
  sources = [],
  state = "ready",
  info = {},
  counts = { collected: 12, read: 4 },
) =>
  view(entries, sources, [], info, {
    state,
    counts: new Map([[entries.at(-1).journalId, counts]]),
  });
async function only(e, checked = true) {
  const box = e.id("recommended-only");
  assert.ok(box);
  box.checked = checked;
  await box.fire("change");
}
const single = { ...education, sources: [online] };

const unlistedTitle = "Learning & 思考 #1?x=2";
const localJournal = {
  title: unlistedTitle,
  issn: "1671-3710",
  collected: 17,
  read: 3,
};
const withLocal = (unlisted, entries = [education]) =>
  view(
    entries,
    [],
    [],
    {},
    {
      state: "ready",
      counts: new Map([[education.journalId, { collected: 5, read: 1 }]]),
      unlisted,
    },
  );

test("a local recommendation opens only a public journal draft, never a subscription or preview", async () => {
  const e = await setup(withLocal([localJournal]), undefined, actions());
  assert.equal(e.cls("row").length, 3);
  assert.equal(e.cls("summary").length, 2);
  assert.equal(e.cls("request").length, 1);
  assert.match(e.id("count").textContent, /2.*1/);
  assert.match(e.cls("unlisted")[0].textContent, /Not in catalog/);
  assert.match(e.cls("unlisted")[0].textContent, /17 in your library, 3 read/);
  assert.match(e.cls("unlisted")[0].textContent, /1671-3710/);
  assert.match(e.id("request-note").textContent, /GitHub/);
  assert.ok(e.id("list").contains(e.id("request-note")));
  assert.deepEqual(e.links, []);
  await only(e);
  assert.equal(e.cls("row").length, 2);
  e.id("search").value = "16713710";
  await e.id("search").fire("input");
  assert.equal(e.cls("summary").length, 0);
  for (const cls of [
    "subscribe",
    "manual",
    "copy",
    "preview",
    "check",
    "open",
    "optimize",
  ])
    assert.equal(e.cls(cls).length, 0);
  assert.equal(e.watch, undefined);
  assert.deepEqual(e.links, []);
  const request = e.cls("request")[0];
  assert.ok(request.getAttribute("aria-label").includes(unlistedTitle));
  assert.equal(
    request.getAttribute("aria-describedby"),
    e.id("request-note").id,
  );
  await request.fire();
  assert.equal(e.links.length, 1);
  const url = new URL(e.links[0]);
  assert.equal(
    url.origin + url.pathname,
    "https://github.com/etShaw-zh/zotracer/issues/new",
  );
  assert.equal(url.hash, "");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    template: "registry-journal-request.yml",
    title: "[期刊推荐] " + unlistedTitle,
    journal: unlistedTitle,
    issn: "1671-3710",
  });
  assert.equal(e.reads, 1);
  assert.equal(e.id("recommended-only").checked, true);
});

test("a journal without an ISSN can be suggested and unlisted filters clear on opt-out or catalog inclusion", async () => {
  const entry = { title: "Local journal", collected: 2, read: 0 };
  const e = await setup(withLocal([entry], []));
  assert.equal(e.id("recommended-only").disabled, false);
  assert.equal(e.id("recheck").disabled, true);
  assert.equal(e.id("search").disabled, false);
  await e.cls("request")[0].fire();
  const params = new URL(e.links[0]).searchParams;
  assert.equal(params.get("journal"), entry.title);
  assert.equal(params.has("issn"), false);
  const status = e.id("status");
  status.value = "unlisted";
  await status.fire("change");
  assert.equal(e.cls("row").length, 1);
  e.id("search").value = "no such journal";
  await e.id("search").fire("input");
  assert.equal(e.id("count").textContent, "Unlisted journals 0");
  e.id("search").value = "";
  await e.id("search").fire("input");
  const stale = e.cls("request")[0];
  e.value = withLocal([], [{ ...education, title: entry.title }]);
  e.localChange();
  await tick();
  assert.equal(status.value, "all");
  assert.equal(e.id("recheck").disabled, false);
  assert.equal(e.cls("request").length, 0);
  assert.equal(e.cls("summary").length, 2);
  assert.equal(e.id("request-note"), undefined);
  await stale.fire();
  assert.equal(e.links.length, 1);
  e.value = withLocal([entry]);
  e.localChange();
  await tick();
  assert.equal(e.cls("request").length, 1);
  status.value = "unlisted";
  await status.fire("change");
  assert.equal(e.cls("summary").length, 0);
  e.value = () => new Promise(() => {});
  e.localChange("disabled");
  assert.equal(status.value, "all");
  assert.equal(e.cls("request").length, 0);
  assert.doesNotMatch(e.id("list").textContent, /Local journal/);
  assert.equal(e.cls("summary").length, 2);
});

test("unlisted journals share the batch limit and changed reading counts repaint without an extra catalog read", async () => {
  const entries = Array.from({ length: 53 }, (_, i) => ({
    title: "Unlisted " + i,
    read: i,
    collected: i + 2,
  }));
  const e = await setup(withLocal(entries));
  assert.equal(e.cls("row").length, 50);
  assert.equal(e.cls("summary")[0].id, "journal-summary-" + online.sourceId);
  assert.match(e.cls("unlisted")[0].textContent, /Unlisted 52/);
  await e.id("more").fire();
  assert.equal(e.cls("row").length, 55);
  assert.equal(e.cls("request").length, 53);
  assert.equal(e.reads, 1);
  e.value = withLocal([{ ...entries[52], read: 51, title: "Updated" }]);
  e.localChange();
  await tick();
  assert.match(e.cls("unlisted")[0].textContent, /Updated/);
  e.value = withLocal([{ ...entries[52], read: 49, title: "Updated" }]);
  e.localChange();
  await tick();
  assert.match(e.cls("unlisted")[0].textContent, /49 read/);
});

test("turning off recommendations keeps the feed's Radar supplement choice without fetching a preview", async () => {
  const calls = [];
  let enabled = false;
  const e = await setup(
    recommended([single]),
    undefined,
    undefined,
    async (id, url, action) => {
      calls.push([id, url, action]);
      if (action === "enable") enabled = true;
      return { ...localRule, enabled };
    },
  );
  await only(e);
  await e.cls("summary")[0].fire();
  assert.match(e.cls("reason")[0].textContent, /12 in your library/);
  const toggle = e.cls("optimize")[0];
  assert.equal(toggle.checked, false);
  toggle.checked = true;
  await toggle.fire("change");

  e.value = recommended([single], [], "disabled");
  e.localChange("disabled");
  await tick();
  assert.equal(e.cls("reason").length, 0);
  assert.equal(e.id("recommended-only").checked, false);
  assert.equal(e.cls("optimize")[0].checked, true);
  assert.deepEqual(
    calls,
    ["status", "enable", "status"].map((action) => [
      online.sourceId,
      online.officialUrl,
      action,
    ]),
  );
});

test("the 51st feed is promoted before batching, with a local reason and no duplicate or outgoing library data", async () => {
  const entries = Array.from({ length: 51 }, (_, i) => ({
    ...single,
    journalId: "journal-" + i,
    title: "Journal " + i,
    sources: [
      {
        ...issue,
        sourceId: "feed-" + i,
        officialUrl: issue.officialUrl + "?id=" + i,
      },
    ],
  }));
  const e = await setup(recommended(entries));
  assert.equal(e.cls("summary").length, 50);
  assert.equal(e.cls("summary")[0].id, "journal-summary-feed-50");
  assert.match(e.id("count").textContent, /51/);
  assert.equal(e.id("recommended-only").checked, false);
  assert.equal(e.cls("recommended").length, 1);
  await e.cls("summary")[0].fire();
  assert.match(
    e.cls("details")[0].textContent,
    /12 in your library, 4 read in the past 90 days/,
  );
  assert.deepEqual(e.links, []);
  await e.cls("feedback")[0].fire();
  assert.doesNotMatch(
    decodeURIComponent(e.links[0]),
    /library|collected|90 days|Journal 50|0000-0019/,
  );
  await e.id("more").fire();
  assert.equal(e.cls("summary").length, 51);
  assert.equal(new Set(e.cls("summary").map((el) => el.id)).size, 51);
  assert.equal(e.reads, 1);
});

test("recommendations intersect with fields, topics, status and search, with a single-condition escape and a full reset", async () => {
  const e = await setup(
    recommended([research, education], [{ ...native, url: online.aliases[0] }]),
  );
  assert.equal(e.cls("summary")[0].id, "journal-summary-" + issue.sourceId);
  const box = e.cls("field").find((x) => x.value === "social-sciences");
  box.checked = true;
  await box.fire("change");
  await e.cls("topic")[0].fire();
  e.id("search").value = "00000019";
  await e.id("search").fire("input");
  await only(e);
  assert.equal(e.cls("summary").length, 1);
  assert.equal(e.cls("summary")[0].id, "journal-summary-" + issue.sourceId);
  const status = e.id("status");
  assert.match(
    status.children.find((o) => o.value === "subscribed").textContent,
    /0/,
  );
  status.value = "subscribed";
  await status.fire("change");
  assert.match(e.id("list").textContent, /haven’t subscribed/);
  assert.equal(e.cls("summary").length, 0);
  assert.equal(e.reads, 1);
  assert.deepEqual(e.refreshes, ["enter"]);
  await e.id("refresh").fire();
  assert.equal(e.id("recommended-only").checked, true);
  assert.equal(status.value, "subscribed");
  await e.id("clear-recommended").fire();
  assert.equal(e.cls("summary").length, 1);
  assert.equal(e.id("search").value, "00000019");
  assert.equal(status.value, "subscribed");
  assert.equal(
    e.cls("field").find((x) => x.value === "social-sciences").checked,
    true,
  );
  assert.equal(e.cls("topic")[0].getAttribute("aria-pressed"), "true");
  await only(e);
  await e.id("reset").fire();
  assert.equal(e.id("search").value, "");
  assert.equal(status.value, "all");
  assert.equal(e.id("recommended-only").checked, false);
  assert.equal(e.cls("summary").length, 5);
  assert.equal(e.cls("summary")[0].id, "journal-summary-" + issue.sourceId);
  await only(e);
  e.id("search").value = "no match";
  await e.id("search").fire("input");
  assert.match(e.id("list").textContent, /No recommendations match/);
  assert.equal(e.reads, 2);
});

test("a successful or first-refresh-failed subscription remains actionable after leaving recommended only", async () => {
  for (const updateFailed of [false, true]) {
    const calls = [];
    const feed = { ...native, url: online.adaptedUrl, updateFailed };
    const e = await setup(
      recommended([single]),
      undefined,
      actions({
        async subscribe(...args) {
          calls.push(args);
          e.value = recommended([single], [feed]);
          return {
            status: updateFailed ? "refresh-failed" : "created",
            libraryId: 11,
            selection: "excluded",
          };
        },
        async open(...args) {
          calls.push(args);
          return { status: "opened" };
        },
        async retry(...args) {
          calls.push(args);
          e.value = recommended([single], [{ ...feed, updateFailed: false }]);
          return { status: "refreshed", libraryId: 11 };
        },
      }),
    );
    await only(e);
    e.win.document.activeElement = e.cls("subscribe")[0];
    await e.cls("subscribe")[0].fire();
    assert.equal(e.cls("summary").length, 0);
    assert.equal(e.id("recommended-only").checked, true);
    assert.ok(e.id("recommended-only").focused || e.id("search").focused);
    assert.match(
      e.id("notice").textContent,
      updateFailed ? /update/i : /Schedule/,
    );
    assert.ok(e.id("notice").contains(e.cls("open")[0]));
    await e.cls("open")[0].fire();
    assert.equal(e.cls("retry").length, Number(updateFailed));
    if (updateFailed) {
      await e.cls("retry")[0].fire();
      assert.equal(e.cls("retry").length, 0);
      assert.equal(e.cls("open").length, 1);
    }
    assert.deepEqual(calls, [
      [online.sourceId, online.adaptedUrl],
      [online.sourceId, 11],
      ...(updateFailed ? [[online.sourceId, 11]] : []),
    ]);
    await only(e, false);
    assert.equal(e.cls("open").length, 1);
    assert.equal(e.cls("recommended").length, 0);
  }
});

test("two windows exclude locked saves before scope choice, even on recheck, and show late confirmation", async () => {
  const pending = new Set(),
    starts = new Set(),
    changes = new Set();
  let calls = 0;
  const service = actions({
    onPending(fn) {
      starts.add(fn);
      return () => starts.delete(fn);
    },
    onChange(fn) {
      changes.add(fn);
      return () => changes.delete(fn);
    },
    pendingSources: () => new Set(pending),
    async subscribe(id) {
      calls++;
      pending.add(id);
      starts.forEach((fn) => fn());
      return { status: "unknown" };
    },
  });
  const a = await setup(recommended([education]), undefined, service);
  const b = await setup(recommended([education]), undefined, service);
  await only(a);
  await only(b);
  const original = b.cls("subscribe")[0];
  await a.cls("subscribe")[0].fire();
  assert.match(a.id("notice").textContent, /confirm/i);
  for (const e of [a, b]) {
    assert.equal(e.cls("summary")[0].id, "journal-summary-" + issue.sourceId);
    await e.id("recheck").fire();
    assert.equal(e.cls("summary")[0].id, "journal-summary-" + issue.sourceId);
    e.value = recommended([education], [{ ...native, url: online.adaptedUrl }]);
  }
  await original.fire();
  assert.equal(calls, 1);
  pending.clear();
  changes.forEach((fn) => fn());
  await tick();
  assert.ok(a.id("notice").contains(a.cls("open")[0]));
  assert.doesNotMatch(a.id("notice").textContent, /couldn.t confirm/i);
  assert.equal(a.cls("retry").length, 1);
  a.value = recommended(
    [education],
    [{ ...native, url: online.adaptedUrl, updateFailed: false }],
  );
  changes.forEach((fn) => fn());
  await tick();
  assert.equal(a.cls("retry").length, 0);
  assert.doesNotMatch(a.id("notice").textContent, /Retry the update/i);
  for (const e of [a, b]) e.ui.closeJournalRadar();
  assert.equal(starts.size + changes.size, 0);
});

test("local updates change reasons and fallback states, while tool-only revisions preserve open previews", async () => {
  let signal;
  const e = await setup(recommended([research, education]), (_url, options) => {
    signal = options.signal;
    return new Promise(() => {});
  });
  await only(e);
  e.id("search").value = "00000019";
  await e.id("search").fire("input");
  await e.cls("summary")[0].fire();
  await e.cls("preview")[0].fire();
  e.value = recommended([research, education], [], "ready", {
    revision: "tools",
  });
  e.handlers.forEach((fn) => fn());
  await tick();
  assert.equal(signal.aborted, false);
  e.localChange();
  await tick();
  assert.equal(signal.aborted, false);
  e.value = recommended(
    [research, education],
    [],
    "ready",
    { revision: "tools" },
    { collected: 13, read: 5 },
  );
  e.localChange();
  await tick();
  assert.match(e.cls("details")[0].textContent, /13 in your library, 5 read/);
  for (const [state, message] of [
    ["disabled", /recommendations are off/],
    ["empty", /enough information/],
    ["error", /load recommendations/],
  ]) {
    e.value = recommended([research, education], [], state);
    e.localChange();
    await tick();
    assert.equal(e.id("recommended-only").checked, false);
    assert.equal(
      e.id("recommended-only").disabled,
      state === "disabled" || state === "error",
    );
    assert.equal(e.id("search").value, "00000019");
    assert.equal(e.cls("summary").length, 2);
    assert.equal(e.cls("recommended").length, 0);
    assert.match(e.root.textContent, message);
    assert.doesNotMatch(e.root.textContent, /13 in your library/);
  }
  e.ui.closeJournalRadar();
  assert.equal(e.localChange, null);
});

test("a confirmed unavailable preferred address is skipped without probing alternate addresses", async () => {
  const e = await setup(
    recommended([education]),
    undefined,
    actions({ subscribe: async () => ({ status: "unavailable" }) }),
  );
  await only(e);
  await e.cls("subscribe")[0].fire();
  assert.equal(e.cls("summary")[0].id, "journal-summary-" + issue.sourceId);
  assert.deepEqual(e.refreshes, ["enter"]);
});

test("a second window can clear a settled unknown result and disabling the original action preserves keyboard focus", async () => {
  const pending = new Set(),
    changes = new Set(),
    starts = new Set();
  const service = actions({
    onChange(fn) {
      changes.add(fn);
      return () => changes.delete(fn);
    },
    onPending(fn) {
      starts.add(fn);
      return () => starts.delete(fn);
    },
    pendingSources: () => new Set(pending),
    acknowledge(id) {
      if (pending.delete(id)) changes.forEach((fn) => fn());
    },
    async subscribe(id) {
      a.win.document.activeElement = a.win.document.body;
      pending.add(id);
      starts.forEach((fn) => fn());
      return { status: "unknown" };
    },
  });
  const a = await setup(recommended([single]), undefined, service);
  const b = await setup(recommended([single]), undefined, service);
  await only(a);
  await only(b);
  a.win.document.body = new Element("body");
  a.win.document.activeElement = a.cls("subscribe")[0];
  await a.cls("subscribe")[0].fire();
  assert.equal(a.id("recommended-only").focused, true);
  assert.equal(a.cls("summary").length, 0);
  await b.id("recheck").fire();
  await tick();
  assert.equal(a.cls("subscribe").length, 1);
  assert.equal(b.cls("subscribe").length, 1);
  assert.equal(a.id("notice").textContent, "");
});

test("filtering in another window cannot promote a settled save before its metadata arrives", async () => {
  const pending = new Set(),
    starts = new Set(),
    changes = new Set();
  const save = Promise.withResolvers();
  const readback = Promise.withResolvers();
  const service = actions({
    onPending(fn) {
      starts.add(fn);
      return () => starts.delete(fn);
    },
    onChange(fn) {
      changes.add(fn);
      return () => changes.delete(fn);
    },
    pendingSources: () => new Set(pending),
    pendingRevision: () => 0,
    async subscribe(id) {
      pending.add(id);
      starts.forEach((fn) => fn(id));
      await save.promise;
      pending.delete(id);
      changes.forEach((fn) => fn(id));
      return { status: "created", libraryId: 11 };
    },
  });
  const a = await setup(recommended([single]), undefined, service);
  const b = await setup(recommended([single]), undefined, service);
  await only(b);
  await a.cls("subscribe")[0].fire();
  assert.equal(b.cls("summary").length, 0);
  a.value = recommended(
    [single],
    [{ ...native, url: online.adaptedUrl, updateFailed: false }],
  );
  b.value = () => readback.promise;
  save.resolve();
  await tick();
  b.id("search").value = "00000019";
  await b.id("search").fire("input");
  assert.equal(b.cls("recommended").length, 0);
  await only(b, false);
  assert.equal(b.cls("subscribe").length, 0);
  readback.resolve(a.value);
  await tick();
  assert.equal(b.cls("open").length, 1);
  assert.equal(b.cls("subscribe").length, 0);
  a.ui.closeJournalRadar();
  b.ui.closeJournalRadar();
});

test("an unchanged local update overtaking an action readback keeps the unconfirmed result", async () => {
  const first = recommended([single]);
  const readback = Promise.withResolvers();
  const e = await setup(
    first,
    undefined,
    actions({
      async subscribe() {
        e.value = () => readback.promise;
        return { status: "unknown" };
      },
    }),
  );
  await only(e);
  await e.cls("subscribe")[0].fire();
  e.value = first;
  e.localChange();
  await tick();
  readback.resolve(first);
  await tick();
  assert.equal(e.cls("recommended").length, 0);
  assert.equal(e.cls("subscribe").length, 0);
  assert.match(e.id("notice").textContent, /confirm/i);
  await only(e, false);
  assert.equal(e.cls("check").length, 1);
  await e.id("recheck").fire();
  assert.equal(e.cls("subscribe").length, 1);
});

for (const failure of ["unavailable", "incomplete"]) {
  test(`a confirmed first-refresh failure keeps its native actions after an ${failure} readback`, async () => {
    const calls = [];
    const e = await setup(
      recommended([single]),
      undefined,
      actions({
        async subscribe() {
          e.value =
            failure === "unavailable"
              ? () => Promise.reject(Error("private subscription"))
              : view(
                  [single],
                  [],
                  ["incomplete"],
                  {},
                  {
                    state: "ready",
                    counts: new Map([
                      [single.journalId, { collected: 2, read: 0 }],
                    ]),
                  },
                );
          return { status: "refresh-failed", libraryId: 11 };
        },
        async open(...args) {
          calls.push(args);
          return { status: "opened" };
        },
        async retry(...args) {
          calls.push(args);
          e.value = recommended(
            [single],
            [{ ...native, url: online.adaptedUrl, updateFailed: false }],
          );
          return { status: "refreshed", libraryId: 11 };
        },
      }),
    );
    await only(e);
    await e.cls("subscribe")[0].fire();
    assert.equal(e.cls("summary").length, 0);
    assert.doesNotMatch(e.root.textContent, /private subscription/);
    assert.ok(e.id("notice").contains(e.cls("open")[0]));
    assert.ok(e.id("notice").contains(e.cls("retry")[0]));
    await e.cls("open")[0].fire();
    await e.cls("retry")[0].fire();
    assert.deepEqual(calls, [
      [online.sourceId, 11],
      [online.sourceId, 11],
    ]);
    assert.equal(e.cls("retry").length, 0);
    assert.equal(e.cls("open").length, 1);
  });
}

test("a complete read after native unsubscription clears the old result before recommending again", async () => {
  const first = recommended([single]);
  const e = await setup(
    first,
    undefined,
    actions({
      async subscribe() {
        e.value = recommended(
          [single],
          [{ ...native, url: online.adaptedUrl }],
        );
        return { status: "refresh-failed", libraryId: 11 };
      },
    }),
  );
  await only(e);
  await e.cls("subscribe")[0].fire();
  assert.ok(e.id("notice").contains(e.cls("retry")[0]));
  e.value = first;
  await e.id("recheck").fire();
  assert.equal(e.cls("recommended").length, 1);
  assert.equal(e.cls("subscribe").length, 1);
  assert.equal(e.id("notice").textContent, "");
});

test("opt-out drops visible reasons and the recommendation filter immediately even if the next read fails", async () => {
  const e = await setup(recommended([research, education]));
  e.id("search").value = "00000019";
  await e.id("search").fire("input");
  await only(e);
  await e.cls("summary")[0].fire();
  assert.match(e.root.textContent, /12 in your library/);
  let reject;
  e.value = () => new Promise((_, fail) => (reject = fail));
  e.localChange("disabled");
  assert.equal(e.id("recommended-only").checked, false);
  assert.equal(e.id("recommended-only").disabled, true);
  assert.equal(e.cls("recommended").length, 0);
  assert.doesNotMatch(e.root.textContent, /12 in your library/);
  assert.equal(e.cls("summary").length, 2);
  reject?.(Error("private subscription"));
  await tick();
  assert.equal(e.id("search").value, "00000019");
  assert.equal(e.id("recommended-only").checked, false);
  assert.equal(e.id("recommended-only").disabled, true);
  assert.equal(e.cls("summary").length, 2);
  assert.match(e.root.textContent, /recommendations are off/);
  assert.doesNotMatch(
    e.root.textContent,
    /12 in your library|private subscription/,
  );
});

test("a status check carries the write revision seen before its asynchronous read", async () => {
  const waiting = Promise.withResolvers();
  const pending = new Set([online.sourceId]);
  const checks = [];
  let revision = 1;
  const e = await setup(
    recommended([single]),
    undefined,
    actions({
      pendingSources: () => new Set(pending),
      pendingRevision: () => revision,
      acknowledge(id, at = revision) {
        checks.push(at);
        if (at === revision) pending.delete(id);
      },
    }),
  );
  e.value = () => waiting.promise;
  await e.id("recheck").fire();
  revision++;
  waiting.resolve(recommended([single]));
  await tick();
  assert.deepEqual(checks, [1]);
  assert.equal(e.cls("subscribe").length, 0);
  await e.id("recheck").fire();
  assert.deepEqual(checks, [1, 2]);
  assert.equal(e.cls("subscribe").length, 1);
});

test("another scope settling while this window is busy still refreshes its native match", async () => {
  const waiting = Promise.withResolvers();
  let changed;
  const e = await setup(
    recommended([education]),
    undefined,
    actions({
      onChange(fn) {
        changed = fn;
      },
      subscribe: () => waiting.promise,
    }),
  );
  await e.cls("subscribe")[0].fire();
  e.value = recommended(
    [education],
    [{ ...native, url: issue.officialUrl, updateFailed: false }],
  );
  changed(issue.sourceId);
  await tick();
  assert.equal(e.cls("open").length, 1);
  waiting.resolve({ status: "failed" });
  await tick();
});

test("a good local read recovers stale negatives without clearing actual unresolved saves", async () => {
  const good = recommended([single]);
  const e = await setup(good, undefined, actions());
  e.value = () => Promise.reject(Error("private"));
  e.localChange();
  await tick();
  assert.equal(e.cls("subscribe").length, 0);
  e.value = good;
  e.localChange();
  await tick();
  assert.equal(e.cls("subscribe").length, 1);
  assert.equal(e.cls("recommended").length, 1);
});

test("an S2-confirmed failure stays actionable through stalled metadata, partial positives and an inconclusive retry", async () => {
  const waiting = Promise.withResolvers();
  const partial = view(
    [single],
    [{ ...native, url: online.adaptedUrl, updateFailed: false }],
    ["unavailable"],
    {},
    {
      state: "ready",
      counts: new Map([[single.journalId, { collected: 2, read: 0 }]]),
    },
  );
  const e = await setup(
    recommended([single]),
    undefined,
    actions({
      async subscribe() {
        e.value = () => waiting.promise;
        return { status: "refresh-failed", libraryId: 11 };
      },
      async retry() {
        e.value = partial;
        return { status: "unknown" };
      },
    }),
  );
  await only(e);
  await e.cls("subscribe")[0].fire();
  const check = () => {
    assert.equal(e.cls("subscribe").length, 0);
    assert.equal(e.cls("retry").length, 1);
    assert.ok(e.id("notice").contains(e.cls("open")[0]));
    assert.match(e.id("notice").textContent, /retry/i);
  };
  check();
  waiting.resolve(partial);
  await tick();
  check();
  await e.cls("retry")[0].fire();
  check();
  e.value = recommended(
    [single],
    [{ ...native, url: online.adaptedUrl, updateFailed: false }],
  );
  await e.id("recheck").fire();
  assert.equal(e.cls("retry").length, 0);
  assert.equal(e.cls("open").length, 1);
});
