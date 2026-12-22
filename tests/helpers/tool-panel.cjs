function toolPanel(view) {
  const nodes = new Map();
  const make = (tag, className = "", text = "") => ({
    tag,
    className,
    children: [],
    attrs: {},
    textContent: text,
    value: "",
    events: {},
    hidden: false,
    dataset: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
    addEventListener(k, fn) {
      this.events[k] = fn;
    },
    click() {
      return this.events.click?.();
    },
    focus() {
      ui.focused = this;
    },
  });
  const ui = {
    view,
    node: make,
    icon: () => make("svg"),
    number: String,
    byId(id) {
      if (!nodes.has(id)) nodes.set(id, make("div"));
      return nodes.get(id);
    },
  };
  const walk = (node) =>
    node.hidden ? [] : [node, ...node.children.flatMap(walk)];
  const visible = () =>
    [ui.byId(view + "-toolbar"), ui.byId(view + "-inventory")].flatMap(walk);
  const find = (cls) =>
    visible().find((n) => n.className.split(" ").includes(cls));
  const text = () =>
    visible()
      .map((n) => [n.textContent, n.title, n.attrs["aria-label"]].join(" "))
      .join(" ");
  return { ui, find, text, visible };
}
module.exports = { toolPanel };
