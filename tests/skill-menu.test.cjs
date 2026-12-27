const { test } = require("node:test");
const assert = require("node:assert/strict");
const { skillMenu } = require("../src/dashboard/skill-menu.mjs");

function fixture({ body = true } = {}) {
  const element = (tag, className = "") => ({
    tag,
    className,
    attrs: {},
    events: {},
    style: {},
    children: [],
    setAttribute(key, value) {
      this.attrs[key] = value;
    },
    removeAttribute(key) {
      delete this.attrs[key];
    },
    addEventListener(type, handle) {
      (this.events[type] ??= []).push(handle);
    },
    emit(type, options = {}) {
      const event = {
        type,
        target: this,
        ...options,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.stopped = true;
        },
      };
      for (const handler of this.events[type] || []) handler(event);
      return event;
    },
    focus() {
      doc.activeElement = this;
      doc.emit("focusin", { target: this });
    },
    append(...items) {
      for (const child of items) {
        child.remove();
        child.parent = this;
        this.children.push(child);
      }
    },
    remove() {
      if (this.parent)
        this.parent.children = this.parent.children.filter((n) => n !== this);
      this.parent = null;
    },
    contains(node) {
      return node === this || this.children.some((n) => n.contains(node));
    },
    getBoundingClientRect() {
      return tag === "button"
        ? { left: 280, top: 18, bottom: 42, right: 307, width: 27, height: 24 }
        : { width: 150, height: 85 };
    },
  });
  const win = { ...element("window"), innerWidth: 320, innerHeight: 230 };
  const root = element("root");
  const doc = {
    ...element("document"),
    defaultView: win,
    documentElement: root,
    body: body ? element("body") : null,
  };
  const ui = {
    view: "skills",
    byId: () => ({ ownerDocument: doc }),
    node: element,
  };
  const menus = skillMenu(ui);
  const trigger = element("button");
  trigger.title = "Codex · Research Notes";
  const actions = [element("button"), element("button"), element("button")];
  actions[1].disabled = true;
  const calls = [];
  trigger.addEventListener("click", () => calls.push("primary"));
  actions[0].addEventListener("click", () => calls.push("update"));
  menus.bind(trigger, ...actions);
  const popup = () => (doc.body || root).children[0];
  return {
    menus,
    doc,
    win,
    trigger,
    actions,
    calls,
    popup,
    element,
    focus: () => doc.activeElement,
  };
}

test("right-click reveals an on-screen menu without invoking the logo's primary action", () => {
  const { doc, trigger, actions, calls, popup, focus } = fixture({
    body: false,
  });
  assert.equal(popup(), undefined);
  assert.equal(trigger.attrs["aria-haspopup"], "menu");
  const event = trigger.emit("contextmenu", { clientX: 298, clientY: 221 });
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.stopped, true);
  const trailing = doc.emit("click", { target: trigger });
  assert.equal(trailing.defaultPrevented, true);
  assert.equal(trailing.stopped, true);
  assert.deepEqual(calls, []);
  const panel = popup();
  assert.match(panel.className, /\bmcp-popover\b/);
  assert.match(panel.className, /\bskill-menu\b/);
  assert.equal(panel.attrs.role, "menu");
  assert.equal(trigger.attrs["aria-expanded"], "true");
  assert.deepEqual(panel.children, actions);
  assert.equal(focus(), actions[0]);
  assert.ok(parseFloat(panel.style.left) + 150 <= 320);
  assert.ok(parseFloat(panel.style.top) + 85 <= 221);
  actions[0].emit("click");
  panel.emit("click", { target: actions[0] });
  assert.equal(popup(), undefined);
  assert.equal(trigger.attrs["aria-expanded"], "false");
  assert.deepEqual(calls, ["update"]);
  trigger.emit("click");
  assert.deepEqual(calls, ["update", "primary"]);
});

test("a menu taller than either side is constrained to the larger space", () => {
  const { trigger, popup, win } = fixture();
  win.innerHeight = 110;
  trigger.emit("contextmenu", { clientX: 2, clientY: 70 });
  const { left, top, maxHeight } = popup().style;
  assert.ok(parseFloat(left) >= 0);
  assert.ok(parseFloat(top) >= 0);
  assert.ok(parseFloat(maxHeight) > 40);
  assert.ok(parseFloat(top) + parseFloat(maxHeight) <= 70);
});

test("keyboard menus anchor below the logo, skip disabled items and restore focus on Escape", () => {
  const { trigger, actions, calls, popup, focus, doc } = fixture();
  trigger.emit("keydown", { key: "F10" });
  assert.equal(popup(), undefined);
  for (const keys of [{ key: "F10", shiftKey: true }, { key: "ContextMenu" }]) {
    assert.equal(trigger.emit("keydown", keys).defaultPrevented, true);
    assert.ok(parseFloat(popup().style.top) >= 42);
    assert.equal(focus(), actions[0]);
    popup().emit("keydown", { key: "ArrowDown", target: actions[0] });
    assert.equal(focus(), actions[2]);
    doc.emit("keydown", { key: "Escape", target: actions[2] });
    assert.equal(focus(), trigger);
    assert.equal(popup(), undefined);
    assert.deepEqual(calls, []);
  }
});

test("one menu handles all logos and dismisses on external events, including nested page scroll", () => {
  const { trigger, actions, popup, menus, win, doc, element } = fixture();
  const count = () => Object.values(doc.events).flat().length;
  const original = count();
  const second = element("button");
  const item = element("button");
  menus.bind(second, item);
  assert.equal(count(), original);
  trigger.emit("contextmenu");
  second.emit("contextmenu");
  assert.equal(trigger.attrs["aria-expanded"], "false");
  assert.deepEqual(popup().children, [item]);
  menus.close();
  for (const [owner, type] of [
    [doc, "pointerdown"],
    [doc, "click"],
    [doc, "focusin"],
    [doc, "scroll"],
    [win, "blur"],
    [win, "resize"],
  ]) {
    trigger.emit("contextmenu");
    doc.emit("scroll", { target: popup() });
    assert.equal(popup().children[0], actions[0]);
    owner.emit(type, { target: element("div") });
    assert.equal(popup(), undefined, type);
  }
  assert.equal(count(), original);
  trigger.disabled = true;
  trigger.emit("contextmenu");
  assert.equal(popup(), undefined);
});
