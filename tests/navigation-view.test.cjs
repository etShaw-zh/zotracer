const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { installNavigationView } = loadTS("src/modules/navigationView.ts");

const strings = {
  counts: "{documents} docs · {annotations} annotations",
  empty: "No documents",
  emptyHint: "Open a PDF",
  noCurrent: "No active PDF",
  noCurrentHint: "Switch tabs or scope",
  viewUpdates: "View updates",
  open: "Open documents",
  recent: "Recent documents",
  noannotations: "No annotations",
  active: "Current",
  text: "Highlight",
  comment: "Comment",
  failed: "Failed",
};

function setup() {
  const state = { docs: [], updates: 0, jumps: [] };
  const doc = {
    createElementNS(_ns, name) {
      return {
        name,
        children: [],
        attributes: {},
        listeners: {},
        style: {
          setProperty(k, v) {
            this[k] = v;
          },
        },
        get options() {
          return this.children;
        },
        setAttribute(k, v) {
          this.attributes[k] = String(v);
        },
        getAttribute(k) {
          return this.attributes[k] ?? null;
        },
        addEventListener(k, fn) {
          this.listeners[k] = fn;
        },
        append(...nodes) {
          this.children.push(...nodes);
        },
        replaceChildren(...nodes) {
          this.children = nodes;
        },
        focus() {
          doc.activeElement = this;
        },
        all() {
          return this.children.flatMap((n) => [n, ...n.all()]);
        },
        querySelectorAll(selector) {
          return this.all().filter((n) =>
            n.getAttribute(selector.slice(1, -1)),
          );
        },
      };
    },
  };
  const host = doc.createElementNS("", "div");
  const view = installNavigationView(doc, host, {
    strings,
    getDocuments: async () => {
      if (state.fail) throw Error("offline");
      return state.docs;
    },
    locate: async (row) => state.jumps.push(row.key),
    showUpdates: () => state.updates++,
  });
  const all = (name) =>
    host.all().filter((n) => n.className === "zotracer-nav-" + name);
  return { state, doc, all, get: (name) => all(name)[0], ...view };
}

test("no documents shows the navigation hint and links to updates without zero totals", async () => {
  const { state, get, refresh } = setup();
  await refresh();
  assert.equal(get("toolbar").getAttribute("data-hidden"), "true");
  assert.equal(get("count").textContent, "");
  assert.equal(get("empty-title").textContent, strings.empty);
  assert.equal(get("empty-hint").textContent, strings.emptyHint);
  const action = get("empty-action");
  assert.equal(action.textContent, strings.viewUpdates);
  action.listeners.click();
  assert.equal(state.updates, 1);
});

test("the current-only empty state switches back to recent documents with no annotations", async () => {
  const { state, get, refresh } = setup();
  state.docs = [
    { id: 1, recent: true, current: false, title: "Document", annotations: [] },
  ];
  await refresh();
  const scope = get("scope");
  scope.value = "current";
  scope.listeners.change();
  assert.equal(get("empty-title").textContent, strings.noCurrent);
  assert.equal(get("empty-action").textContent, strings.recent);
  get("empty-action").listeners.click();
  assert.equal(scope.value, "open");
  assert.equal(get("count").textContent, "1 docs · 0 annotations");
  assert.equal(get("group").children.at(-1).textContent, strings.noannotations);
  assert.equal(state.updates, 0);
});

test("current documents keep their counts and annotation previews survive navigation", async () => {
  const { state, doc, all, get, refresh } = setup();
  const title = "A long article title ".repeat(6).trim();
  const row = {
    libraryId: 1,
    key: "note",
    page: "ix",
    title: "",
    text: "Quoted text",
    comment: "",
    color: "#fac000",
  };
  state.docs = [
    {
      id: 1,
      current: true,
      title,
      annotations: [
        row,
        {
          ...row,
          key: "review",
          title: "Review",
          comment: "<p>My note</p>",
          aiComment: "Model note",
        },
        { ...row, key: "comment", text: "", comment: "Comment only" },
      ],
    },
  ];
  await refresh();
  assert.equal(get("document").title, title);
  assert.equal(get("active").textContent, strings.active);
  assert.equal(all("count")[1].textContent, "3");
  assert.deepEqual(
    all("shorttitle").map((n) => n.textContent),
    ["Quoted text", "Review", "Comment only"],
  );
  assert.equal(all("excerpt").length, 1);
  assert.equal(get("excerpt").getAttribute("data-kind"), "ai");
  const expand = all("expand")[1];
  expand.focus();
  get("list").scrollTop = 125;
  expand.listeners.click();
  assert.equal(doc.activeElement, all("expand")[1]);
  assert.equal(get("list").scrollTop, 125);
  assert.deepEqual(
    get("preview").children.map((n) => n.textContent),
    [
      "Highlight",
      "Quoted text",
      "Comment",
      "My note",
      "AI · Comment",
      "Model note",
    ],
  );
  assert.deepEqual(state.jumps, []);
  all("jump")[1].listeners.click();
  assert.deepEqual(state.jumps, ["review"]);
  assert.equal(all("annotation")[1].getAttribute("data-selected"), "true");
  assert.equal(all("expand")[1].getAttribute("aria-expanded"), "true");
  all("expand")[1].listeners.click();
  assert.equal(get("preview"), undefined);
});

test("a transient read failure clears on recovery even for unchanged documents", async () => {
  const { state, all, refresh } = setup();
  await refresh();
  state.fail = true;
  await refresh();
  assert.equal(all("message").at(-1).textContent, strings.failed);
  state.fail = false;
  await refresh();
  assert.equal(all("message").at(-1).textContent, "");
});

test("long highlights remain readable in the preview and manual folds survive refresh", async () => {
  const { state, get, refresh } = setup();
  const text = "A highlighted paragraph. ".repeat(80).trim();
  state.docs = [
    {
      id: 3,
      current: true,
      title: "Document",
      annotations: [
        {
          key: "quote",
          libraryId: 1,
          page: "1",
          title: "",
          text,
          comment: "",
          color: "invalid",
        },
      ],
    },
  ];
  await refresh();
  assert.ok(get("shorttitle").textContent.endsWith("…"));
  assert.equal(get("excerpt"), undefined);
  get("expand").listeners.click();
  assert.equal(get("preview").children.at(-1).textContent, text);
  const group = get("group");
  group.open = false;
  group.listeners.toggle();
  state.docs[0].title = "Revised title";
  await refresh();
  assert.equal(get("document").textContent, "Revised title");
  assert.equal(get("group").open, false);
  assert.equal(get("expand").getAttribute("aria-expanded"), "true");
});
