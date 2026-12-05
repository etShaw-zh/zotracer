const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
class Row {
  constructor(view, type, ref, level = 0) {
    Object.assign(this, { view, type, ref, level });
  }
  get id() {
    return this.type === "library"
      ? "L" + this.ref.libraryID
      : this.type === "recentlyRead"
        ? "Y" + this.ref.libraryID
        : this.type === "collection"
          ? "C" + this.ref.id
          : "unknown";
  }
  isLibrary() {
    return this.type === "library";
  }
  isRecentlyRead() {
    return this.type === "recentlyRead";
  }
}
function setup() {
  const container = {
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null;
    },
  };
  const style = {
    setAttribute() {},
    remove() {
      this.removed = true;
    },
  };
  const doc = {
    createElementNS: () => style,
    documentElement: { append() {} },
    getElementById: () => container,
  };
  const view = {
    _rows: [],
    selection: {
      focused: 0,
      selected: new Set([0]),
      adjustForRowInsertion(index, count) {
        this.selected = new Set(
          [...this.selected].map((i) => (i > index ? i + count : i)),
        );
        if (this.focused > index) this.focused += count;
      },
      adjustForRowRemoval(index) {
        this.selected = new Set(
          [...this.selected]
            .filter((i) => i !== index)
            .map((i) => (i > index ? i - 1 : i)),
        );
        if (this.focused > index) this.focused--;
      },
      select(i) {
        this.focused = i;
        this.selected = new Set([i]);
      },
    },
    tree: { invalidate() {}, focus() {} },
    forceUpdate(cb) {
      cb?.();
    },
    getRow(i) {
      return this._rows[i];
    },
    _refreshRowMap() {
      this._rowMap = Object.fromEntries(this._rows.map((r, i) => [r.id, i]));
    },
    _removeRow(i) {
      this.selection.adjustForRowRemoval(i);
      this._rows.splice(i, 1);
      this._refreshRowMap();
    },
    isSelectable(i) {
      return !!this.getRow(i);
    },
    getIconName() {
      return "collection";
    },
    renderItem() {
      return null;
    },
    handleKeyDown() {
      return true;
    },
    async _expandRow(rows, index) {
      const parent = rows[index];
      if (parent.isLibrary() && parent.isOpen !== false) {
        rows.splice(
          index + 1,
          0,
          new Row(
            this,
            "recentlyRead",
            { libraryID: parent.ref.libraryID },
            parent.level + 1,
          ),
          new Row(
            this,
            "collection",
            { id: 7, libraryID: parent.ref.libraryID },
            parent.level + 1,
          ),
        );
        return 2;
      }
      return 0;
    },
    async _addSortedRow(type, id) {
      const at = this._rows.findIndex((r) => r.isRecentlyRead()) + 1;
      this._rows.splice(at, 0, new Row(this, type, { id, libraryID: 1 }, 1));
      this._refreshRowMap();
      return at;
    },
  };
  view._rows = [
    new Row(view, "library", { libraryID: 1 }),
    new Row(view, "recentlyRead", { libraryID: 1 }, 1),
    new Row(view, "collection", { id: 7, libraryID: 1 }, 1),
  ];
  view._refreshRowMap();
  const api = loadTS("src/modules/readingHistoryEntry.ts");
  const install = (overrides = {}) =>
    api.installReadingHistoryEntry({
      view,
      document: doc,
      container,
      userLibraryID: 1,
      Row,
      open() {},
      styleURL: "chrome://test/readingHistory.css",
      ...overrides,
    });
  return { view, api, install, doc };
}
test("inserts one same-level action after personal Recently Read and preserves selection", () => {
  const { view, api, install } = setup();
  view.selection.focused = 2;
  view.selection.selected = new Set([2]);
  const cleanup = install();
  assert.equal(view._rows[2].id, api.READING_HISTORY_ID);
  assert.equal(view._rows[2].level, 1);
  assert.equal(view.selection.focused, 3);
  assert.equal(view.isSelectable(2), false);
  cleanup();
  assert.equal(view._rows.length, 3);
  assert.equal(view.selection.focused, 2);
});
test("fresh refresh/expand rows gain an entry, group libraries and hidden Recently Read do not", async () => {
  const { view, api, install } = setup();
  const cleanup = install();
  const rows = [new Row(view, "library", { libraryID: 1 })];
  assert.equal(await view._expandRow(rows, 0), 3);
  assert.equal(rows[2].id, api.READING_HISTORY_ID);
  const group = [new Row(view, "library", { libraryID: 2 })];
  assert.equal(await view._expandRow(group, 0), 2);
  assert.ok(group.every((r) => r.id !== api.READING_HISTORY_ID));
  const collapsed = [new Row(view, "library", { libraryID: 1 })];
  collapsed[0].isOpen = false;
  assert.equal(await view._expandRow(collapsed, 0), 0);
  cleanup();
});
test("incremental native sorted insertion keeps history before collections and returns the correct new index", async () => {
  const { view, api, install } = setup();
  const cleanup = install();
  const at = await view._addSortedRow("collection", 8);
  assert.equal(view._rows[2].id, api.READING_HISTORY_ID);
  assert.equal(view._rows[at].id, "C8");
  assert.equal(view._rowMap.C8, at);
  cleanup();
});
test("cleanup deactivates an expansion already awaiting native work and does not overwrite later wrappers", async () => {
  const env = setup();
  let release;
  env.view._expandRow = async () => {
    await new Promise((r) => (release = r));
    return 0;
  };
  const cleanup = env.install();
  const rows = [
    new Row(env.view, "library", { libraryID: 1 }),
    new Row(env.view, "recentlyRead", { libraryID: 1 }, 1),
  ];
  const pending = env.view._expandRow(rows, 0);
  const ours = env.view.isSelectable;
  const outer = (i) => ours(i);
  env.view.isSelectable = outer;
  cleanup();
  release();
  await pending;
  assert.ok(rows.every((r) => r.id !== env.api.READING_HISTORY_ID));
  assert.equal(env.view.isSelectable, outer);
});

test("React property callbacks retain the collection-tree receiver", () => {
  const { view, install } = setup();
  const node = { removeAttribute() {}, classList: { remove() {} } };
  view.renderItem = () => node;
  const cleanup = install();
  const props = {
    renderItem: view.renderItem,
    isSelectable: view.isSelectable,
    handleKeyDown: view.handleKeyDown,
    getIconName: view.getIconName,
  };
  assert.equal(props.renderItem(0), node);
  assert.equal(props.isSelectable(2), false);
  assert.equal(props.isSelectable(0), true);
  assert.equal(props.getIconName(2), "recent");
  assert.equal(props.handleKeyDown({ key: "x" }), true);
  cleanup();
});
test("native sorting scans past the action row for both collections and saved searches", async () => {
  const { view, api, install } = setup();
  view._rows[2].ref.name = "Alpha";
  const search = new Row(
    view,
    "search",
    { id: 9, name: "Beta", libraryID: 1 },
    1,
  );
  Object.defineProperty(search, "id", { value: "S9" });
  view._rows.push(search);
  // The native scanner skips Recently Read before scanning document sources.
  view._addSortedRow = async function (type, id) {
    const name = type === "collection" ? "Zulu" : "Gamma";
    let at = 1;
    if (type === "collection") {
      while (this._rows[at]?.isRecentlyRead()) at++;
      while (
        at < this._rows.length &&
        this._rows[at].type === "collection" &&
        this._rows[at].ref.name.localeCompare(name) <= 0
      )
        at++;
    } else {
      for (; at < this._rows.length; at++) {
        const row = this._rows[at];
        if (row.isRecentlyRead()) continue;
        if (row.type === "search") {
          if (row.ref.name.localeCompare(name) > 0) break;
        } else if (row.type !== "collection") break;
      }
    }
    const row = new Row(this, type, { id, name, libraryID: 1 }, 1);
    if (type === "search")
      Object.defineProperty(row, "id", { value: "S" + id });
    this._rows.splice(at, 0, row);
    this._refreshRowMap();
    return at;
  };
  const cleanup = install();
  const collectionIndex = await view._addSortedRow("collection", 8);
  assert.equal(view._rows[collectionIndex].ref.name, "Zulu");
  assert.deepEqual(
    view._rows.map((r) => r.id),
    ["L1", "Y1", api.READING_HISTORY_ID, "C7", "C8", "S9"],
  );
  const searchIndex = await view._addSortedRow("search", 10);
  assert.equal(view._rows[searchIndex].ref.name, "Gamma");
  assert.deepEqual(
    view._rows.map((r) => r.id),
    ["L1", "Y1", api.READING_HISTORY_ID, "C7", "C8", "S9", "S10"],
  );
  cleanup();
});
test("injected label and tooltip reach the row name and the action button", () => {
  const { view, doc, install } = setup();
  const button = {
    className: "",
    style: {},
    attrs: {},
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    append() {},
  };
  const createElementNS = doc.createElementNS;
  doc.createElementNS = (ns, tag) =>
    tag === "button" ? button : createElementNS(ns, tag);
  const cell = {
    className: "cell label primary",
    style: { cssText: "" },
    firstChild: null,
  };
  const node = {
    removeAttribute() {},
    setAttribute() {},
    replaceChildren() {},
    classList: { add() {}, remove() {} },
    querySelector: (selector) => (selector === ".cell" ? cell : null),
  };
  view.renderItem = () => node;
  const cleanup = install({
    label: "阅读历史",
    tooltip: "打开 ZoTracer 阅读历史",
  });
  const index = view._rows.findIndex(
    (r) => r.id === "zotracer-reading-history",
  );
  assert.ok(index >= 0);
  assert.equal(view._rows[index].ref.name, "阅读历史");
  assert.equal(view.renderItem(index), node);
  assert.equal(button.attrs["aria-label"], "阅读历史");
  assert.equal(button.title, "打开 ZoTracer 阅读历史");
  cleanup();
});
test("callers without localization still get the English defaults", () => {
  const { view, install } = setup();
  const cleanup = install();
  const entry = view._rows.find((r) => r.id === "zotracer-reading-history");
  assert.equal(entry.ref.name, "Reading History");
  cleanup();
});
test("a window that has already destroyed its native tree can still remove entry hooks safely", () => {
  const { view, install } = setup();
  const original = view.renderItem;
  const cleanup = install();
  view._uninitialized = true;
  view.tree = null;
  assert.doesNotThrow(cleanup);
  assert.equal(view.renderItem, original);
  assert.equal(
    view._rows.some((r) => r.id === "zotracer-reading-history"),
    false,
  );
});
