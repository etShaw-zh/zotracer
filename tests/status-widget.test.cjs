const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { installStatusWidget, widgetValue, widgetTooltip, heatGrid, chartPath } =
  loadTS("src/modules/statusWidget.ts");

class El {
  constructor(name, namespace) {
    this.name = name;
    this.namespace = namespace;
    this.children = [];
    this.attrs = {};
    this.listeners = new Map();
    this.textContent = "";
    this.parentNode = null;
  }
  setAttribute(key, value) {
    this.attrs[key] = String(value);
  }
  getAttribute(key) {
    return this.attrs[key] ?? null;
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }
  insertBefore(node, anchor) {
    node.parentNode = this;
    const index = this.children.indexOf(anchor);
    if (index < 0) this.children.push(node);
    else this.children.splice(index, 0, node);
  }
  remove() {
    if (this.parentNode)
      this.parentNode.children = this.parentNode.children.filter(
        (node) => node !== this,
      );
    this.removed = true;
    this.parentNode = null;
  }
  addEventListener(name, fn) {
    this.listeners.set(name, fn);
  }
  removeEventListener(name) {
    this.listeners.delete(name);
  }
  fire(name, event = {}) {
    this.listeners.get(name)?.(event);
  }
  find(predicate) {
    for (const child of this.children) {
      if (predicate(child)) return child;
      const nested = child.find?.(predicate);
      if (nested) return nested;
    }
    return undefined;
  }
  all(predicate) {
    const hits = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (predicate(child)) hits.push(child);
        walk(child);
      }
    };
    walk(this);
    return hits;
  }
  openPopup() {
    this.state = "open";
    this.fire("popupshown");
  }
  hidePopup() {
    this.state = "closed";
    this.fire("popuphidden");
  }
  querySelector(selector) {
    if (typeof selector !== "string" || !selector.startsWith("#")) return null;
    const id = selector.slice(1);
    return this.find((node) => node.attrs?.id === id);
  }
}

const dayKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const SUMMARY = {
  today: 7,
  week: 9,
  month: 21,
  days7: [],
  streak: 4,
  total: 384,
  days: 64,
  lastDay: "2026-05-10",
};

const now = new Date();
const DIGEST = {
  recent: [
    {
      articleId: 1,
      title: "Attention is all you need",
      total: 20,
      types: [
        { category: "annotations", count: 17 },
        { category: "reading", count: 3 },
      ],
    },
    {
      articleId: 2,
      title: "Conjecture mapping",
      total: 5,
      types: [{ category: "reading", count: 5 }],
    },
  ],
  collections: [
    { id: "3", count: 414, name: "Research" },
    { id: "5", count: 210, name: "Methods" },
  ],
  days: [{ day: dayKey(now), count: 7 }],
  collectionTotal: 1290,
};

const STRINGS = {
  label: "Research activity",
  preparing: "Preparing your library history…",
  metrics: {
    today: "Today",
    week: "7 days",
    streak: "Streak",
    total: "Total",
    days: "Active days",
  },
  menuPrimary: "Primary metric",
  menuSecondary: "Secondary metric",
  menuNone: "None",
  menuOpen: "Open dashboard",
  panel: {
    today: "Today",
    week: "7 days",
    month: "30 days",
    heat: "Activity",
    trend: "Trend",
    less: "Less",
    more: "More",
    recent: "Recent reading",
    collections: "Collections",
    empty: "No activity recorded yet",
    untitled: "Untitled",
    open: "Open dashboard",
    categories: {
      reading: "Reading",
      annotations: "Annotations",
      notes: "Notes",
      library: "Library",
    },
  },
};

function setup({
  slots = { primary: "today", secondary: "total" },
  fail = false,
  strings = STRINGS,
  locale,
  recovery = { running: false },
} = {}) {
  const events = [];
  const state = {
    slots: { ...slots },
    summary: { ...SUMMARY },
    digest: DIGEST,
    recovery: { ...recovery },
    fail,
    opened: 0,
    notify: null,
  };
  const doc = {
    createElementNS: (namespace, name) => new El(name, namespace),
    documentElement: new El("root"),
    defaultView: {
      addEventListener: (name) => events.push("view:" + name),
      removeEventListener: (name) => events.push("view-off:" + name),
    },
  };
  const container = new El("container");
  const anchor = new El("sync");
  container.append(anchor);

  const handle = installStatusWidget({
    doc,
    container,
    anchor,
    getSummary: async () => {
      if (state.fail) throw new Error("database offline");
      return state.summary;
    },
    getDigest: async () => {
      if (state.fail) throw new Error("database offline");
      return state.digest;
    },
    getRecovery: async () => state.recovery,
    open: () => {
      state.opened++;
    },
    getSlots: () => state.slots,
    setSlot: (slot, metric) => {
      state.slots = { ...state.slots, [slot]: metric };
      events.push(`slot:${slot}:${metric ?? "none"}`);
    },
    subscribe: (listener) => {
      events.push("subscribed");
      state.notify = listener;
      return () => events.push("unsubscribed");
    },
    strings,
    locale,
    refreshIntervalMs: 0,
  });

  const root = container.children.find(
    (node) => node.attrs.id === "zotracer-status-widget",
  );
  const panel = doc.documentElement.children.find(
    (node) => node.attrs.id === "zotracer-status-panel",
  );
  const find = (predicate) => root?.find(predicate);
  const inPanel = (predicate) => panel?.find(predicate);
  const allInPanel = (predicate) => panel?.all(predicate) ?? [];
  const button = find((node) => node.name === "button");
  const slotBox = (id) =>
    find(
      (node) =>
        node.attrs.class === "zotracer-status-slot" &&
        node.attrs["data-slot"] === id,
    );
  const slotValue = (id) =>
    slotBox(id).children.find(
      (node) => node.attrs.class === "zotracer-status-value",
    );
  const slotLabel = (id) =>
    slotBox(id).children.find(
      (node) => node.attrs.class === "zotracer-status-label",
    );
  const divider = find(
    (node) => node.attrs.class === "zotracer-status-divider",
  );
  const statValues = () =>
    allInPanel((node) => node.attrs.class === "zotracer-panel-stat").map(
      (box) => box.children[0].textContent,
    );
  const item = (id, metric) =>
    find(
      (node) =>
        node.name === "menuitem" &&
        node.attrs["data-slot"] === id &&
        node.attrs["data-metric"] === metric,
    );
  const menu = find((node) => node.name === "menupopup" && node.attrs.id);
  const openItem = find((node) => node.attrs["data-action"] === "open");
  return {
    doc,
    container,
    anchor,
    handle,
    root,
    panel,
    button,
    slotBox,
    slotValue,
    slotLabel,
    divider,
    item,
    menu,
    openItem,
    inPanel,
    allInPanel,
    statValues,
    state,
    events,
  };
}

async function openPanel() {
  const ui = setup();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return ui;
}

test("the pill sits immediately before the sync button and shows two slots", () => {
  const ui = setup();
  assert.equal(ui.container.children.length, 2);
  assert.equal(ui.container.children[0], ui.root);
  assert.equal(ui.container.children[1], ui.anchor);
  assert.equal(ui.slotBox("primary").attrs["data-slot"], "primary");
});

test("a monochrome brand mark sits left of the primary slot", () => {
  const ui = setup();
  const mark = ui.button.children[0];
  assert.equal(mark.attrs.class, "zotracer-status-mark");
  assert.equal(mark.attrs["aria-hidden"], "true");
  assert.equal(ui.button.children[1], ui.slotBox("primary"));
});

test("each slot stacks the number above the metric name", async () => {
  const ui = setup();
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "7");
  assert.equal(ui.slotLabel("primary").textContent, "Today");
  assert.equal(ui.slotValue("secondary").textContent, "384");
  assert.equal(ui.slotLabel("secondary").textContent, "Total");
  assert.equal(ui.button.getAttribute("title"), "Today 7 · Total 384");
});

test("a running recovery shows an ellipsis instead of zeroes", async () => {
  const ui = setup({ recovery: { running: true } });
  ui.state.summary = {
    ...SUMMARY,
    today: 0,
    week: 0,
    month: 0,
    total: 0,
    days: 0,
    streak: 0,
  };
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "…");
  assert.equal(ui.slotValue("secondary").textContent, "…");
  assert.equal(ui.button.getAttribute("data-preparing"), "true");
  assert.equal(ui.button.getAttribute("title"), STRINGS.preparing);
});

test("recovery does not hide activity that is already recorded", async () => {
  const ui = setup({ recovery: { running: true } });
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "7");
  assert.equal(ui.button.getAttribute("data-preparing"), "false");
});

test("the pill switches to the numbers as soon as recovery finishes", async () => {
  const ui = setup({ recovery: { running: true } });
  ui.state.summary = {
    ...SUMMARY,
    today: 0,
    week: 0,
    month: 0,
    total: 0,
    days: 0,
    streak: 0,
  };
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "…");

  ui.state.recovery = { running: false };
  ui.state.summary = { ...SUMMARY };
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "7");
  assert.equal(ui.button.getAttribute("data-preparing"), "false");
  assert.equal(ui.button.getAttribute("title"), "Today 7 · Total 384");
});

test("long numbers compact instead of stretching the pill", async () => {
  const ui = setup({ locale: "zh-CN" });
  ui.state.summary = { ...SUMMARY, total: 27556 };
  await ui.handle.refresh();
  assert.equal(ui.slotValue("secondary").textContent, "2.8万");
  assert.equal(ui.button.getAttribute("title"), "Today 7 · Total 27,556");
});

test("the secondary slot can be switched off, hiding label and divider", async () => {
  const ui = setup({ slots: { primary: "week", secondary: null } });
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "9");
  assert.equal(ui.slotBox("secondary").getAttribute("data-hidden"), "true");
  assert.equal(ui.divider.getAttribute("data-hidden"), "true");
});

test("the menu marks the metrics currently in use", async () => {
  const ui = setup();
  await ui.handle.refresh();
  assert.equal(ui.item("primary", "today").getAttribute("checked"), "true");
  assert.equal(ui.item("secondary", "none").getAttribute("checked"), "false");
});

test("choosing a metric from the menu stores it and re-renders", async () => {
  const ui = setup();
  await ui.handle.refresh();
  ui.menu.fire("command", { target: ui.item("primary", "streak") });
  assert.deepEqual(
    ui.events.filter((event) => event.startsWith("slot:")),
    ["slot:primary:streak"],
  );
  assert.equal(ui.slotValue("primary").textContent, "4");
  assert.equal(ui.slotLabel("primary").textContent, "Streak");
});

test("a left click opens the popover instead of the dashboard", async () => {
  const ui = await openPanel();
  assert.equal(ui.panel.state, "open");
  assert.equal(ui.state.opened, 0);
  assert.equal(ui.button.getAttribute("aria-expanded"), "true");
});

test("the popover opens with today, 7 days and 30 days", async () => {
  const ui = await openPanel();
  assert.deepEqual(ui.statValues(), ["7", "9", "21"]);
});

test("the heatmap draws 26 weeks of days and ignores the future", async () => {
  const ui = await openPanel();
  const cells = ui.allInPanel(
    (node) => node.attrs.class === "zotracer-panel-heat-cell",
  );
  assert.equal(cells.length, 182);
  assert.equal(
    cells.filter((cell) => cell.getAttribute("data-level") === "4").length,
    1,
    "the single busy day is the darkest cell",
  );
  assert.ok(
    cells.some((cell) => cell.getAttribute("data-level") === "-1"),
    "the trailing days of this week are empty",
  );
});

test("the heatmap labels months and carries a less-to-more legend", async () => {
  const ui = await openPanel();
  const grid = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-heat-months",
  );
  assert.equal(grid.children.length, 26);
  const shown = grid.children.filter(
    (cell) => cell.getAttribute("data-show") === "true",
  );
  assert.ok(shown.length >= 3, "26 weeks span several months");
  assert.ok(
    shown.every((cell) => cell.textContent.length > 0),
    "every shown label has text",
  );
  const swatches = ui.allInPanel(
    (node) => node.attrs.class === "zotracer-panel-heat-swatch",
  );
  assert.equal(swatches.length, 5);
  const legend = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-heat-legend",
  );
  assert.equal(legend.children[0].textContent, "Less");
  assert.equal(legend.children.at(-1).textContent, "More");
});

test("the trend chart draws axes around the daily series", async () => {
  const ui = await openPanel();
  assert.equal(
    ui.inPanel((node) => node.attrs.class === "zotracer-panel-segmented"),
    undefined,
    "the switcher is gone",
  );
  const max = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-axis-max",
  );
  assert.equal(
    max.textContent,
    "7",
    "the busiest day sets the top of the axis",
  );
  const axis = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-axis-x",
  );
  assert.equal(axis.children.length, 3);
  assert.ok(axis.children.every((label) => label.textContent.includes("/")));
  const grid = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-chart-grid",
  );
  assert.equal(grid.children.length, 3, "top, middle and baseline rules");
});

test("the trend chart draws the daily series without a mode switcher", async () => {
  const ui = await openPanel();
  assert.equal(
    ui.inPanel((node) => node.attrs.class === "zotracer-panel-segmented"),
    undefined,
    "the switcher is gone",
  );
  const line = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-chart-line",
  );
  assert.ok(line.getAttribute("d").startsWith("M"));
  const area = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-chart-area",
  );
  assert.match(area.getAttribute("d"), /Z$/);
});

test("the recent block lists articles with their activity mix", async () => {
  const ui = await openPanel();
  const rows = ui
    .allInPanel((node) => node.attrs.class === "zotracer-panel-article")
    .filter((row) => row.getAttribute("data-hidden") === "false");
  assert.equal(rows.length, 2);
  const title = rows[0].children[0];
  assert.equal(title.textContent, "Attention is all you need");
  assert.equal(title.getAttribute("title"), "Attention is all you need");
  const chips = rows[0].children[1].children.filter(
    (chip) => chip.getAttribute("data-hidden") === "false",
  );
  assert.deepEqual(
    chips.map((chip) => chip.textContent),
    ["Annotations 17", "Reading 3"],
  );
});

test("the collection ranking shows name, count and share", async () => {
  const ui = await openPanel();
  const rows = ui
    .allInPanel((node) => node.attrs.class === "zotracer-panel-collection")
    .filter((row) => row.getAttribute("data-hidden") === "false");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].children[0].textContent, "Research");
  assert.equal(rows[0].children[1].textContent, "414");
  assert.equal(rows[0].children[2].textContent, "32%");
});

test("an empty digest shows the empty state and hides the collections", async () => {
  const ui = setup();
  ui.state.digest = {
    recent: [],
    collections: [],
    days: [],
    collectionTotal: 0,
  };
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const empty = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-empty",
  );
  assert.equal(empty.textContent, "No activity recorded yet");
  assert.equal(empty.getAttribute("data-hidden"), "false");
  const sections = ui.allInPanel(
    (node) => node.attrs.class === "zotracer-panel-block",
  );
  const collectionSection = sections.find(
    (block) => block.children[0].children[0]?.textContent === "Collections",
  );
  assert.equal(collectionSection.getAttribute("data-hidden"), "true");
});

test("a second click closes the popover", async () => {
  const ui = await openPanel();
  ui.button.fire("click", { preventDefault() {} });
  assert.equal(ui.panel.state, "closed");
  assert.equal(ui.button.getAttribute("aria-expanded"), "false");
});

test("the footer button closes the popover and opens the dashboard", async () => {
  const ui = await openPanel();
  const openButton = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-open",
  );
  openButton.fire("click", {});
  assert.equal(ui.state.opened, 1);
  assert.equal(ui.panel.state, "closed");
});

test("a failed refresh keeps the last values and marks the error state", async () => {
  const ui = setup();
  await ui.handle.refresh();
  ui.state.fail = true;
  await ui.handle.refresh();
  assert.equal(ui.slotValue("primary").textContent, "7");
  assert.equal(ui.button.getAttribute("data-error"), "true");
  ui.state.fail = false;
  await ui.handle.refresh();
  assert.equal(ui.button.getAttribute("data-error"), "false");
});

test("dispose removes the pill and the popover", async () => {
  const ui = await openPanel();
  ui.handle.dispose();
  assert.equal(ui.root.removed, true);
  assert.equal(ui.panel.removed, true);
  assert.equal(ui.container.children.length, 1);
});

test("heatGrid aligns weeks from Monday and skips future days", () => {
  const now = new Date(2026, 4, 13); // a Wednesday
  const cells = heatGrid([{ day: "2026-05-13", count: 4 }], now, 2);
  assert.equal(cells.length, 14);
  assert.equal(cells[0].day, "2026-05-04");
  assert.equal(cells.at(-1).day, "2026-05-17");
  const busy = cells.find((cell) => cell.day === "2026-05-13");
  assert.equal(busy.count, 4);
  assert.equal(busy.level, 4);
  assert.equal(cells.find((cell) => cell.day === "2026-05-14").level, -1);
});

test("chartPath keeps a flat line for a single bucket", () => {
  const path = chartPath([5], 100, 40);
  assert.match(path.line, /^M\d/);
  assert.equal(path.line.split("L").length, 2);
  assert.match(path.area, /Z$/);
});

test("the helpers format slots without touching the DOM", () => {
  const summary = { ...SUMMARY, total: 240 };
  assert.equal(widgetValue(summary, "total"), "240");
  assert.equal(
    widgetTooltip(summary, { primary: "today", secondary: "streak" }, STRINGS),
    "Today 7 · Streak 4",
  );
});
