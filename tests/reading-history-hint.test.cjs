const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { installReadingHistoryHint, HINT_SEEN_PREF, HINT_DISABLED_PREF } =
  loadTS("src/modules/readingHistoryHint.ts");

function setup({
  prefs = new Map(),
  shared = { owner: null },
  version = "2.0.7",
  visible = true,
  focused = true,
  deferredPopup = false,
} = {}) {
  const listeners = new Map(),
    tasks = new Map(),
    created = [];
  let next = 0,
    opened = 0,
    observer,
    disposed = false;
  class El {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attrs = {};
      this.listeners = new Map();
      this.checked = false;
    }
    setAttribute(k, v) {
      this.attrs[k] = v;
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    addEventListener(k, fn) {
      this.listeners.set(k, fn);
    }
    removeEventListener(k) {
      this.listeners.delete(k);
    }
    remove() {
      this.removed = true;
    }
    fire(k) {
      this.listeners.get(k)?.({ stopPropagation() {} });
    }
    openPopup(anchor) {
      this.anchor = anchor;
      this.shown = true;
      if (!deferredPopup) this.fire("popupshown");
    }
    hidePopup() {
      this.shown = false;
      this.fire("popuphidden");
    }
  }
  const anchor = {
    isConnected: true,
    getBoundingClientRect: () =>
      visible
        ? { left: 10, right: 180, top: 60, bottom: 85, width: 170, height: 25 }
        : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 },
  };
  const container = {
    querySelector: () => (visible ? anchor : null),
    getBoundingClientRect: () => ({ left: 0, right: 250, top: 0, bottom: 600 }),
    addEventListener: (k, fn) => listeners.set("container:" + k, fn),
    removeEventListener: (k) => listeners.delete("container:" + k),
  };
  const doc = {
    hasFocus: () => focused,
    documentElement: { append() {} },
    createXULElement: (tag) => {
      const e = new El(tag);
      created.push(e);
      return e;
    },
    createElementNS: (_, tag) => {
      const e = new El(tag);
      created.push(e);
      return e;
    },
  };
  const win = {
    document: doc,
    closed: false,
    innerWidth: 1000,
    innerHeight: 700,
    setTimeout: (fn) => {
      tasks.set(++next, fn);
      return next;
    },
    clearTimeout: (id) => tasks.delete(id),
    addEventListener: (k, fn) => listeners.set(k, fn),
    removeEventListener: (k) => listeners.delete(k),
    MutationObserver: class {
      constructor(fn) {
        this.fn = fn;
        observer = this;
      }
      observe() {}
      disconnect() {
        disposed = true;
      }
    },
  };
  const dispose = installReadingHistoryHint({
    win,
    container,
    version,
    shared,
    getPref: (k) => prefs.get(k),
    setPref: (k, v) => prefs.set(k, v),
    strings: {
      title: "阅读历史",
      description: "从这里打开研究面板",
      open: "打开研究面板",
      dismiss: "知道了",
      never: "不再显示",
    },
    open: () => opened++,
  });
  const flush = () => {
    for (const [id, fn] of [...tasks]) {
      tasks.delete(id);
      fn();
    }
  };
  const find = (cls) => created.find((e) => e.attrs.class === cls);
  return {
    dispose,
    flush,
    prefs,
    shared,
    win,
    anchor,
    listeners,
    created,
    find,
    get panel() {
      return created.find((e) => e.tag === "panel");
    },
    get opened() {
      return opened;
    },
    get disconnected() {
      return disposed;
    },
    visible(v) {
      visible = v;
      observer?.fn();
    },
    focus(v) {
      focused = v;
      listeners.get("focus")?.();
    },
  };
}

test("installation shows an anchored hint once per version, including upgrades", () => {
  const prefs = new Map();
  const first = setup({ prefs });
  first.flush();
  assert.equal(first.panel.anchor, first.anchor);
  assert.equal(prefs.get(HINT_SEEN_PREF), "2.0.7");
  first.find("zotracer-hint-dismiss").fire("click");
  first.dispose();
  const same = setup({ prefs });
  same.flush();
  assert.equal(same.panel, undefined);
  same.dispose();
  const update = setup({ prefs, version: "2.0.8" });
  update.flush();
  assert.ok(update.panel.shown);
  update.dispose();
});

test("never-show-again persists across versions and opening still works", () => {
  const e = setup();
  e.flush();
  const checkbox = e.find("zotracer-hint-never-input");
  checkbox.checked = true;
  checkbox.fire("change");
  assert.equal(e.prefs.get(HINT_DISABLED_PREF), true);
  e.find("zotracer-hint-open").fire("click");
  assert.equal(e.opened, 1);
  assert.equal(e.panel.shown, false);
  e.dispose();
  const update = setup({ prefs: e.prefs, version: "3.0.0" });
  update.flush();
  assert.equal(update.panel, undefined);
  update.dispose();
});

test("hidden entries and background windows defer the hint without consuming it", () => {
  const e = setup({ visible: false, focused: false });
  e.flush();
  assert.equal(e.panel, undefined);
  assert.equal(e.prefs.get(HINT_SEEN_PREF), undefined);
  e.visible(true);
  e.flush();
  assert.equal(e.panel, undefined);
  e.focus(true);
  e.flush();
  assert.ok(e.panel.shown);
  e.dispose();
});

test("windows share a claim and show only one hint", () => {
  const prefs = new Map(),
    shared = { owner: null };
  const first = setup({ prefs, shared }),
    second = setup({ prefs, shared });
  first.flush();
  second.flush();
  assert.ok(first.panel);
  assert.equal(second.panel, undefined);
  first.dispose();
  second.focus(true);
  second.flush();
  assert.equal(second.panel, undefined);
  second.dispose();
});

test("unload cancels pending work and removes the popup, listeners and observer", () => {
  const e = setup();
  e.dispose();
  e.flush();
  assert.equal(e.panel, undefined);
  assert.equal(e.disconnected, true);
  assert.equal(e.listeners.size, 0);
  const shown = setup();
  shown.flush();
  shown.dispose();
  assert.equal(shown.panel.removed, true);
  assert.equal(shown.shared.owner, null);
  assert.equal(shown.listeners.size, 0);
});

test("virtualized anchor disappearance closes the hint without showing it again", () => {
  const e = setup();
  e.flush();
  e.visible(false);
  e.flush();
  assert.equal(e.panel.shown, false);
  e.visible(true);
  e.flush();
  assert.equal(e.panel.shown, false);
  e.dispose();
});

test("the version is only recorded after popupshown, and pending popups reserve the shared claim", () => {
  const prefs = new Map(),
    shared = { owner: null };
  const first = setup({ prefs, shared, deferredPopup: true });
  first.flush();
  assert.equal(prefs.get(HINT_SEEN_PREF), undefined);
  const second = setup({ prefs, shared });
  second.flush();
  assert.equal(second.panel, undefined);
  first.panel.fire("popupshown");
  assert.equal(prefs.get(HINT_SEEN_PREF), "2.0.7");
  first.dispose();
  second.dispose();
});

test("an anchor hidden before popupshown does not consume the version", () => {
  const e = setup({ deferredPopup: true });
  e.flush();
  e.visible(false);
  e.panel.fire("popupshown");
  assert.equal(e.prefs.get(HINT_SEEN_PREF), undefined);
  assert.equal(e.panel.shown, false);
  assert.equal(e.shared.owner, null);
  e.visible(true);
  e.flush();
  assert.equal(e.panel.shown, true);
  e.panel.fire("popupshown");
  assert.equal(e.prefs.get(HINT_SEEN_PREF), "2.0.7");
  e.dispose();
});
