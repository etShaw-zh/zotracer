const { test } = require("node:test");
const assert = require("node:assert/strict");

async function fixture(initial = []) {
  const { createCollectionPicker } = await import(
    "../src/dashboard/settings-collections.mjs"
  );
  const saved = {
    raw: JSON.stringify(initial),
    reads: 0,
    writes: 0,
    reloads: 0,
  };
  const ui = {
    debug() {},
    loadData() {
      saved.reloads++;
    },
  };
  const zotero = {
    Prefs: {
      get() {
        return saved.raw;
      },
      set(key, raw, global) {
        assert.equal(
          key,
          "extensions.zotero.zotracer.dashboard.excludedCollections",
        );
        assert.equal(global, true);
        if (saved.fail) throw new Error("PRIVATE");
        saved.raw = raw;
        saved.writes++;
      },
    },
    Libraries: {
      getAll: () => [
        { libraryID: 1, libraryType: "user", name: "Personal" },
        { libraryID: 2, libraryType: "group", name: "Team" },
        { libraryID: 3, libraryType: "feed", name: "Feed" },
      ],
    },
    Collections: {
      getByLibrary(id, recursive) {
        assert.equal(recursive, true);
        assert.notEqual(id, 3);
        saved.reads++;
        return id === 1
          ? [
              { id: 1, key: "BOOK", name: "Book" },
              { id: 2, key: "A", name: "Article", parentID: 1 },
              { id: 3, key: "B", name: "Removed", deleted: true },
            ]
          : [{ id: 4, key: "A", name: "Article" }];
      },
    },
  };
  const node = (tag, className, textContent = "") => ({
    tag,
    className,
    textContent,
    children: [],
    events: {},
    attrs: {},
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    addEventListener(k, fn) {
      this.events[k] = fn;
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    focus() {
      saved.focused = this;
    },
    all() {
      return [this, ...this.children.flatMap((c) => c.all())];
    },
  });
  const disclosure = (key, cls, id) => {
    const element = node("details", cls);
    element.id = id;
    element.append(node("summary"));
    return element;
  };
  const button = (text, click, cls) => {
    const action = node("button", cls, text);
    action.addEventListener("click", click);
    return action;
  };
  const build = createCollectionPicker({
    ui,
    zotero,
    disclosure,
    node,
    button,
  });
  const panel = node("section");
  function draw(open = true) {
    panel.replaceChildren();
    build(panel);
    if (open) {
      const details = panel.children[0];
      details.open = true;
      details.events.toggle();
    }
  }
  const get = (name) =>
    panel.all().find((item) => item.id === "settings-collections-" + name);
  const check = (key) =>
    panel.all().find((item) => item.type === "checkbox" && item.value === key);
  const select = (key, checked) => {
    const item = check(key);
    item.checked = checked;
    item.events.change();
  };
  const click = (name) => get(name).events.click();
  return { panel, get, click, draw, saved, select, check };
}

test("the collapsed collection count is lazy and a draft survives redraws without changing statistics", async () => {
  const f = await fixture(["2:A"]);
  f.draw(false);
  assert.equal(f.saved.reads, 0);
  assert.match(f.get("count").textContent, /1/);
  f.draw();
  assert.equal(f.check("1:B"), undefined);
  f.select("1:BOOK", true);
  assert.equal(f.check("1:A").checked, true);
  assert.equal(f.check("1:A").disabled, true);
  assert.ok(
    f.panel
      .all()
      .some((n) => n.textContent === "Excluded by parent" && !n.hidden),
  );
  assert.match(f.get("count").textContent, /2/);
  assert.equal(f.get("pending").hidden, false);
  f.click("only");
  assert.equal(f.check("1:A"), undefined);
  f.draw();
  assert.equal(f.get("only").attrs["aria-pressed"], "true");
  assert.equal(f.check("1:A"), undefined);
  assert.equal(f.check("1:BOOK").checked, true);
  f.click("restore");
  assert.equal(f.get("apply").disabled, true);
  assert.equal(f.get("pending").hidden, true);
  assert.equal(f.check("2:A").checked, true);
  assert.equal(f.saved.writes, 0);
  assert.equal(f.saved.reloads, 0);
});

test("clear targets all selected libraries, restore uses the last applied draft and a failed write can be retried", async () => {
  const f = await fixture(["2:A", "1:BOOK"]);
  f.draw();
  assert.equal(f.get("apply").disabled, true);
  f.get("search").value = "Team";
  f.get("search").events.input();
  assert.equal(f.check("1:BOOK"), undefined);
  f.click("clear");
  assert.equal(f.check("1:A").checked, false);
  assert.equal(f.check("2:A").checked, false);
  f.select("1:A", true);
  f.saved.fail = true;
  await f.click("apply");
  assert.equal(f.saved.writes, 0);
  assert.equal(f.saved.reloads, 0);
  assert.equal(f.get("pending").hidden, false);
  assert.equal(f.get("apply").disabled, false);
  assert.doesNotMatch(f.get("status").textContent, /PRIVATE/);
  assert.ok(f.get("status").textContent);
  f.saved.fail = false;
  await f.click("apply");
  assert.equal(f.saved.raw, '["1:A"]');
  assert.equal(f.saved.reloads, 1);
  f.select("2:A", true);
  f.click("restore");
  assert.equal(f.check("2:A").checked, false);
  assert.equal(f.check("1:A").checked, true);
  f.click("only");
  f.select("1:A", false);
  assert.equal(f.saved.focused, f.get("only"));
  assert.equal(f.get("pending").hidden, false);
  assert.equal(f.saved.writes, 1);
});

test("the initial selection comes from the first settings visit, not from dashboard startup", async () => {
  const f = await fixture();
  f.saved.raw = '["1:BOOK"]';
  f.draw();
  assert.equal(f.check("1:BOOK").checked, true);
  assert.equal(f.get("pending").hidden, true);
});

test("the collection picker scrolls with its settings panel, without a second viewport", async () => {
  const fs = require("node:fs");
  const css = ["activity", "settings", "discovery", "settings-collections"]
    .map((name) => fs.readFileSync(`src/styles/${name}.css`, "utf8"))
    .join("\n");
  assert.match(
    css,
    /\.settings-panel:not\(\[hidden\]\)\s*\{[^}]*overflow:\s*auto/,
  );
  assert.match(
    css,
    /\.workspace-scroll:has\(> #view-settings:not\(\[hidden\]\)\)\s*\{[^}]*overflow:\s*clip/,
  );
  assert.doesNotMatch(
    css,
    /\.settings-panel:not\(\[hidden\]\)\s*\{[^}]*padding-bottom:\s*12px/,
  );
  // The update switch follows the long list. Its visually hidden name
  // must not be positioned relative to the scrolling workspace.
  assert.match(css, /\.settings-switch\s*\{[^}]*position:\s*relative/);
  assert.match(
    css,
    /\.settings-collection-results > \.settings-row\s*\{[^}]*position:\s*sticky[^}]*margin-bottom:\s*0\s*;/,
  );
  assert.doesNotMatch(
    css,
    /\.settings-collection(?:s|-results|-list)\s*\{[^}]*(?:max-height|overflow(?:-y)?):/,
  );
  const f = await fixture();
  f.draw();
  const results = f.panel
    .all()
    .find((el) => el.className === "settings-collection-results");
  assert.deepEqual(
    results.children.map((el) => el.className),
    ["settings-collection-list", "settings-row"],
  );
  assert.ok(results.all().includes(f.get("apply")));
  assert.ok(!results.all().includes(f.get("search")));
});
