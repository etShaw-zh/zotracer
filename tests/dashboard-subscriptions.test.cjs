const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../addon/content/dashboard-l10n.js");
const api = require("../addon/content/dashboard-subscriptions.js");
const data = {
  sources: [
    { id: 1, name: "Nature" },
    { id: 2, name: "Science" },
  ],
  articles: [
    {
      id: 1,
      title: "Zebra",
      authors: "Alice",
      journal: "Biology",
      publicationDate: "2026-01-02",
      sourceIds: [1, 2],
    },
    {
      id: 2,
      title: "Apple",
      authors: "Bob",
      journal: "Physics",
      publicationDate: "2025-01-01",
      sourceIds: [2],
    },
    {
      id: 3,
      title: "Other",
      authors: "Carol",
      journal: "Medicine",
      publicationDate: "",
      sourceIds: [3],
    },
  ],
};
test("All and OR source filters keep each recorded article once", () => {
  assert.equal(api.filterArticles(data, new Set(), "", "date").length, 3);
  assert.deepEqual(
    api.filterArticles(data, new Set([1, 2]), "", "title").map((x) => x.id),
    [2, 1],
  );
});
test("literature search covers authors journal and source names", () => {
  for (const query of ["alice", "biology", "nature"])
    assert.deepEqual(
      api.filterArticles(data, new Set(), query, "date").map((x) => x.id),
      [1],
    );
});
test("sorts dates descending and missing dates last", () => {
  assert.deepEqual(
    api.filterArticles(data, new Set(), "", "date").map((x) => x.id),
    [1, 2, 3],
  );
});
test("publisher links allow only HTTP(S), with DOI fallback", () => {
  assert.equal(api.articleURL({ url: "javascript:alert(1)" }), null);
  assert.equal(
    api.articleURL({ url: "https://example.org/paper" }),
    "https://example.org/paper",
  );
  assert.equal(
    api.articleURL({ url: "data:text/html,test", doi: "10.1234/a b" }),
    "https://doi.org/10.1234/a%20b",
  );
});
test("loader caches, retries failures, and ignores results after disposal", async () => {
  let calls = 0;
  const loader = api.createLoader(async () => {
    calls++;
    if (calls === 1) throw Error("Offline");
    return data;
  });
  await loader.load();
  assert.equal(loader.state.error, "Offline");
  await loader.load();
  await loader.load();
  assert.equal(calls, 2);
  assert.equal(loader.state.data, data);
  let resolve;
  const pending = api.createLoader(() => new Promise((r) => (resolve = r)));
  const p = pending.load();
  pending.dispose();
  resolve(data);
  await p;
  assert.equal(pending.state.data, null);
});

class Element {
  constructor(tag, text) {
    this.tag = tag;
    this.textContent = text ?? "";
    this.children = [];
    this.listeners = {};
    this.attributes = {};
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  all() {
    return [this, ...this.children.flatMap((n) => n.all())];
  }
}
function frontend(fetch) {
  const host = new Element("section");
  const events = {};
  const ui = {
    view: "subscriptions",
    manager: { init: async () => {}, getSubscriptions: fetch },
    byId: () => host,
    node: (tag, cls, text) => {
      const el = new Element(tag, text);
      el.className = cls;
      return el;
    },
  };
  const launched = [];
  api.attach(
    ui,
    { launchURL: (url) => launched.push(url) },
    { addEventListener: (name, fn) => (events[name] = fn) },
  );
  return { ui, host, events, launched };
}
test("frontend first open loads, revisits cache, refreshes explicitly, and exposes source selection", async () => {
  let calls = 0;
  const f = frontend(async () => {
    calls++;
    return {
      ...data,
      sources: data.sources.map((s) => ({ ...s, articleCount: 2 })),
    };
  });
  assert.equal(calls, 0);
  await f.ui.renderSubscriptions();
  await f.ui.renderSubscriptions();
  assert.equal(calls, 1);
  let chips = f.host.all().filter((n) => n.className === "subscription-chip");
  assert.equal(chips[0].attributes["aria-pressed"], "true");
  chips[1].listeners.click();
  chips = f.host.all().filter((n) => n.className === "subscription-chip");
  assert.equal(chips[1].attributes["aria-pressed"], "true");
  assert.equal(chips[0].attributes["aria-pressed"], "false");
  await f.host
    .all()
    .find((n) => n.textContent === "Refresh")
    .listeners.click();
  assert.equal(calls, 2);
});
test("the source filter sits beside the sources heading and still filters chips", async () => {
  const f = frontend(async () => data);
  await f.ui.renderSubscriptions();
  const toolbar = f.host
    .all()
    .find((n) => n.className === "subscriptions-toolbar");
  assert.deepEqual(
    toolbar.children.map((n) => n.tag),
    ["h3", "input", "button"],
  );
  const input = toolbar.children[1];
  assert.equal(input.attributes["aria-label"], "Find a source");
  input.value = "nature";
  input.listeners.input();
  const chips = f.host.all().filter((n) => n.className === "subscription-chip");
  assert.equal(chips.length, 2);
  assert.ok(String(chips[1].textContent).startsWith("Nature"));
});
test("the show-all toggle is rendered in its own right-aligned row", async () => {
  const f = frontend(async () => ({
    ...data,
    sources: Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      name: "Source " + index,
      articleCount: 1,
    })),
  }));
  await f.ui.renderSubscriptions();
  const row = f.host.all().find((n) => n.className === "subscriptions-more");
  assert.ok(row);
  assert.equal(row.children.length, 1);
  assert.equal(row.children[0].tag, "button");
  assert.equal(row.children[0].hidden, false);
});
test("frontend renders error retry and ignores completion after unload", async () => {
  let fails = true;
  const f = frontend(async () => {
    if (fails) throw Error("offline");
    return data;
  });
  await f.ui.renderSubscriptions();
  assert.ok(
    f.host.all().some((n) => String(n.textContent).includes("offline")),
  );
  fails = false;
  await f.host
    .all()
    .find((n) => n.textContent === "Retry")
    .listeners.click();
  assert.ok(f.host.all().some((n) => n.textContent === "Literature"));
  let resolve;
  const late = frontend(() => new Promise((r) => (resolve = r)));
  const p = late.ui.renderSubscriptions();
  await Promise.resolve();
  late.events.unload();
  resolve(data);
  await p;
  assert.equal(
    late.host.all().some((n) => n.textContent === "Literature"),
    false,
  );
});
test("frontend publisher anchor delegates only validated links to Zotero", async () => {
  const f = frontend(async () => ({
    ...data,
    articles: [
      { ...data.articles[0], url: "javascript:alert(1)" },
      { ...data.articles[1], url: "https://example.org/paper" },
    ],
  }));
  await f.ui.renderSubscriptions();
  const links = f.host.all().filter((n) => n.tag === "a");
  assert.equal(links.length, 1);
  let prevented = false;
  links[0].listeners.click({
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(f.launched, ["https://example.org/paper"]);
});

test("historic source names remain searchable and visible without active source chips", async () => {
  const archived = {
    ...data,
    sources: [data.sources[1]],
    archivedSources: [{ id: 1, name: "Historic Nature" }],
    articles: [data.articles[0]],
  };
  assert.equal(
    api.filterArticles(archived, new Set(), "historic nature", "date").length,
    1,
  );
  const f = frontend(async () => archived);
  await f.ui.renderSubscriptions();
  assert.ok(
    f.host
      .all()
      .some(
        (n) => n.tag === "td" && n.textContent === "Historic Nature, Science",
      ),
  );
  assert.ok(f.host.all().some((n) => n.textContent === "1 article"));
  assert.ok(!f.host.all().some((n) => n.textContent === "Recorded literature"));
});
test("refresh clears a removed source selection and returns to All", async () => {
  let current = data;
  const f = frontend(async () => current);
  await f.ui.renderSubscriptions();
  f.host
    .all()
    .filter((n) => n.className === "subscription-chip")[1]
    .listeners.click();
  current = {
    ...data,
    sources: [data.sources[1]],
    articles: [data.articles[1]],
  };
  await f.host
    .all()
    .find((n) => n.textContent === "Refresh")
    .listeners.click();
  const all = f.host.all().find((n) => n.className === "subscription-chip");
  assert.equal(all.attributes["aria-pressed"], "true");
  assert.ok(
    f.host.all().some((n) => n.tag === "td" && n.textContent === "Apple"),
  );
});

test("recorded subscription titles open the existing Zotero item without scanning RSS", async () => {
  const f = frontend(async () => ({
    ...data,
    articles: [
      { ...data.articles[0], url: "", doi: "", localItemId: 42, libraryId: 5 },
    ],
  }));
  const opened = [];
  f.ui.openArticle = (row) => opened.push(row.articleId);
  await f.ui.renderSubscriptions();
  const title = f.host
    .all()
    .find((n) => n.className === "subscription-item-link");
  assert.ok(title);
  title.listeners.click();
  assert.deepEqual(opened, [42]);
  assert.ok(
    !f.host
      .all()
      .some((n) => String(n.textContent).includes("Based on activity history")),
  );
});

test("subscriptions use one page heading and merge uncertain metadata beneath each title", async () => {
  const f = frontend(async () => ({
    ...data,
    articles: [
      {
        ...data.articles[0],
        title: "Paper",
        authors: "Mixed creator text",
        journal: "Journal text",
      },
    ],
  }));
  await f.ui.renderSubscriptions();
  const nodes = f.host.all();
  assert.ok(!nodes.some((n) => n.textContent === "Recorded literature"));
  assert.ok(
    !nodes.some((n) =>
      String(n.textContent).includes("Based on activity history"),
    ),
  );
  assert.deepEqual(
    nodes.filter((n) => n.tag === "th").map((n) => n.textContent),
    ["Title", "Published", "Sources"],
  );
  assert.equal(
    nodes.find((n) => n.className === "subscription-metadata")?.textContent,
    "Mixed creator text · Journal text",
  );
});
