const { test } = require("node:test");
const assert = require("node:assert/strict");
const { clientList } = require("../src/dashboard/connector-controls.mjs");

function fixture() {
  const fields = new Map();
  const doc = {};
  const ui = {
    node(tag, className) {
      return {
        tag,
        className,
        ownerDocument: doc,
        children: [],
        attrs: {},
        events: {},
        setAttribute(k, value) {
          this.attrs[k] = value;
        },
        append(...children) {
          this.children.push(...children);
        },
        replaceChildren(...children) {
          this.children = children;
        },
        addEventListener(k, fn) {
          this.events[k] = fn;
        },
        click() {
          this.events.click();
        },
        focus() {
          doc.activeElement = this;
        },
      };
    },
    byId(id) {
      if (!fields.has(id)) fields.set(id, this.node("div"));
      return fields.get(id);
    },
    text(id, value) {
      this.byId(id).textContent = value;
    },
  };
  const item = (client, tone = "idle") => ({
    client,
    name: client.toUpperCase(),
    icon: client + ".svg",
    status: "Status",
    detail: "Last call",
    tone,
    row: {
      events: {
        click: () => assert.fail("client selection must not perform actions"),
      },
    },
  });
  function create(prefix = "research") {
    const id = prefix === "research" ? "research-agents" : "mcp-clients";
    const field = (name) => ui.byId(prefix + "-" + name);
    const picker = clientList(ui, prefix, id);
    const visible = () =>
      [...ui.byId(id).children, ...field("missing-list").children].filter(
        (r) => !r.hidden,
      );
    return { ...picker, field, visible };
  }
  return { create, item, doc };
}

test("only one detail is shown per picker, with independent groups and accessible logo states", () => {
  const { create, item } = fixture();
  const builtin = create();
  const external = create("mcp");
  const active = item("codex", "active"),
    idle = item("cursor");
  const warning = item("codex", "warning");
  builtin.replace([active, idle], []);
  external.replace([warning], []);
  const [codex, cursor] = builtin.field("icons").children;
  const [third] = external.field("icons").children;
  assert.deepEqual(builtin.visible(), [active.row]);
  assert.equal(codex.className, "mcp-logo is-active");
  assert.equal(cursor.className, "mcp-logo is-idle");
  assert.equal(third.className, "mcp-logo is-warning");
  assert.equal(codex.tag, "button");
  assert.equal(codex.type, "button");
  assert.equal(codex.attrs["aria-pressed"], "true");
  assert.equal(cursor.attrs["aria-pressed"], "false");
  assert.equal(codex.attrs["aria-label"], codex.title);
  for (const caption of ["CODEX", "Status", "Last call", "Built-in MCP"])
    assert.ok(codex.title.includes(caption), caption);
  assert.match(third.title, /Third-party MCP tracking/);
  assert.equal(codex.attrs["aria-controls"], active.row.id);
  assert.notEqual(active.row.id, warning.row.id);
  assert.equal(codex.children[0].tag, "img");
  assert.equal(codex.children[0].attrs.src, active.icon);
  assert.equal(codex.children[0].attrs.alt, "");
  cursor.click();
  assert.deepEqual(builtin.visible(), [idle.row]);
  assert.equal(codex.attrs["aria-pressed"], "false");
  assert.equal(cursor.attrs["aria-pressed"], "true");
  assert.deepEqual(external.visible(), [warning.row]);
  assert.equal(builtin.field("missing-row").hidden, true);
});

test("refresh follows the first visible client until the user chooses a client, then preserves selection and focus", () => {
  const { create, item, doc } = fixture();
  const picker = create();
  const codex = item("codex"),
    cursor = item("cursor");
  picker.replace([codex, cursor], []);
  picker.replace([cursor, codex], []);
  assert.deepEqual(picker.visible(), [cursor.row]);
  const selected = picker.field("icons").children[1];
  const stale = picker.field("icons").children[0];
  selected.click();
  selected.focus();
  const changed = item("codex", "warning");
  picker.replace([cursor, changed], []);
  stale.click();
  assert.deepEqual(picker.visible(), [changed.row]);
  assert.equal(doc.activeElement, picker.field("icons").children[1]);
  assert.equal(doc.activeElement.attrs["aria-pressed"], "true");
  picker.replace([cursor], [changed]);
  assert.equal(picker.field("missing-icons").hidden, false);
  assert.deepEqual(picker.visible(), [changed.row]);
  picker.replace([cursor], []);
  assert.deepEqual(picker.visible(), [cursor.row]);
  picker.replace([], []);
  assert.deepEqual(picker.visible(), []);
  assert.equal(picker.field("show-missing").hidden, true);
});

test("selection can reveal a missing client; hiding that section restores a visible detail", () => {
  const { create, item } = fixture();
  const picker = create("mcp");
  const codex = item("codex"),
    cursor = item("cursor"),
    trae = item("trae");
  const expand = picker.field("show-missing");
  picker.replace([codex], [cursor, trae]);
  assert.equal(picker.field("missing-count").textContent, "2");
  assert.equal(picker.field("missing-list").hidden, true);
  assert.equal(picker.field("missing-icons").hidden, true);
  const [missing] = picker.field("missing-icons").children;
  assert.match(missing.title, /Not detected/);
  missing.click();
  assert.deepEqual(picker.visible(), [codex.row]);
  assert.equal(expand.attrs["aria-expanded"], "false");
  assert.equal(picker.select("trae"), trae.row);
  assert.equal(expand.attrs["aria-expanded"], "true");
  assert.equal(picker.field("missing-icons").hidden, false);
  assert.deepEqual(picker.visible(), [trae.row]);
  assert.equal(picker.select("unknown"), undefined);
  assert.deepEqual(picker.visible(), [trae.row]);
  expand.click();
  assert.deepEqual(picker.visible(), [codex.row]);
  picker.showMissing(true);
  assert.deepEqual(picker.visible(), [codex.row]);
  picker.field("missing-icons").children[0].click();
  assert.deepEqual(picker.visible(), [cursor.row]);
  picker.showMissing(false);
  assert.deepEqual(picker.visible(), [codex.row]);
});

test("when no agents are detected, expansion allows keyboard selection without setup", () => {
  const { create, item, doc } = fixture();
  const picker = create();
  const codex = item("codex"),
    cursor = item("cursor");
  picker.replace([], [codex, cursor]);
  assert.deepEqual(picker.visible(), []);
  picker.field("show-missing").click();
  assert.deepEqual(picker.visible(), [codex.row]);
  const [a, b] = picker.field("missing-icons").children;
  let handled = 0;
  const key = (button, value) =>
    button.events.keydown({
      key: value,
      preventDefault() {
        handled++;
      },
    });
  key(a, "ArrowRight");
  assert.deepEqual(picker.visible(), [cursor.row]);
  assert.equal(doc.activeElement, b);
  key(b, "Home");
  assert.equal(doc.activeElement, a);
  key(a, "End");
  assert.equal(doc.activeElement, b);
  key(b, "Tab");
  assert.equal(handled, 3);
  picker.field("show-missing").click();
  assert.deepEqual(picker.visible(), []);
});
