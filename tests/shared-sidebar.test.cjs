const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
class Node {
  constructor(width = 0) {
    this.attrs = {};
    this.width = width;
    this.children = [];
    this.parentNode = null;
    this.style = {
      values: {},
      setProperty(k, v) {
        this.values[k] = v;
      },
      getPropertyValue(k) {
        return this.values[k] || "";
      },
      removeProperty(k) {
        delete this.values[k];
      },
    };
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  getBoundingClientRect() {
    return { width: this.width };
  }
  append(node) {
    if (node.parentNode)
      node.parentNode.children = node.parentNode.children.filter(
        (c) => c !== node,
      );
    this.children.push(node);
    node.parentNode = this;
  }
}
const api = () => loadTS("src/modules/sharedSidebar.ts");
test("shares native pane width without changing collapsed state, and restores the pane on close", () => {
  const fallback = new Node(),
    host = new Node(380),
    panel = new Node(),
    splitter = new Node(),
    native = new Node();
  host.append(native);
  fallback.append(panel);
  host.setAttribute("collapsed", "false");
  splitter.setAttribute("state", "open");
  const side = api().installSharedSidebar(panel, fallback, {
    getTarget: () => ({ host, splitter }),
  });
  assert.equal(side.show(340), 380);
  assert.equal(panel.parentNode, host);
  assert.equal(host.getAttribute("data-zotracer-shared"), "true");
  assert.equal(host.getAttribute("collapsed"), "false");
  side.resize(400);
  assert.equal(
    host.style.getPropertyValue("--zotracer-sidebar-width"),
    "400px",
  );
  side.hide();
  assert.equal(host.getAttribute("data-zotracer-shared"), null);
  assert.equal(panel.parentNode, fallback);
  assert.equal(host.getAttribute("collapsed"), "false");
  assert.equal(splitter.getAttribute("state"), "open");
  assert.equal(host.children[0], native);
});
test("moves between library and reader panes and preserves a collapsed native pane on disposal", () => {
  const fallback = new Node(),
    library = new Node(300),
    reader = new Node(),
    panel = new Node();
  reader.setAttribute("collapsed", "true");
  let target = library;
  const side = api().installSharedSidebar(panel, fallback, {
    getTarget: () => ({ host: target }),
  });
  side.show(340);
  target = reader;
  assert.equal(side.show(340), 340);
  assert.equal(library.getAttribute("data-zotracer-shared"), null);
  assert.equal(reader.getAttribute("collapsed"), "true");
  side.dispose();
  assert.equal(reader.getAttribute("data-zotracer-shared"), null);
  assert.equal(reader.getAttribute("collapsed"), "true");
  assert.equal(panel.parentNode, fallback);
});
test("an explicit switch releases Beaver, while restoring yields and later Beaver activation releases ZoTracer", () => {
  const host = new Node(),
    panel = new Node(),
    fallback = new Node(),
    toggle = new Node();
  let changed,
    disconnected = false,
    commands = 0;
  toggle.hasAttribute = (k) => toggle.getAttribute(k) !== null;
  toggle.setAttribute("aria-pressed", "true");
  toggle.doCommand = () => {
    commands++;
    toggle.setAttribute("aria-pressed", "false");
  };
  panel.ownerDocument = {
    getElementById: () => toggle,
    defaultView: {
      MutationObserver: class {
        constructor(callback) {
          changed = callback;
        }
        observe() {}
        disconnect() {
          disconnected = true;
        }
      },
    },
  };
  const side = api().installSharedSidebar(
    panel,
    fallback,
    { getTarget: () => ({ host }) },
    () => side.hide(),
  );
  assert.equal(side.claim(true), false);
  assert.equal(commands, 0);
  assert.equal(side.claim(), true);
  assert.equal(commands, 1);
  side.show(340);
  toggle.setAttribute("aria-pressed", "true");
  changed([{ target: toggle }]);
  assert.equal(panel.parentNode, fallback);
  assert.equal(host.getAttribute("data-zotracer-shared"), null);
  assert.equal(disconnected, true);
});
