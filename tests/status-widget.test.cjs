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
    this._text = "";
    this.parentNode = null;
  }
  get textContent() {
    return this._text;
  }
  // Assigning textContent replaces every child, exactly as it does in the DOM.
  set textContent(value) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = String(value);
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
  removeAttribute(key) {
    delete this.attrs[key];
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...nodes);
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
    days: "Days recorded",
  },
  menuPrimary: "Primary metric",
  menuSecondary: "Secondary metric",
  menuNone: "None",
  menuOpen: "Open dashboard",
  updates: {
    title: "Updates",
    hint: "Milestones, reports and reviews from your reading.",
    emptyTitle: "No updates yet",
    emptyBody: "Updates appear after a full week.",
    markAll: "Mark all read",
    unread: "{count} unread updates",
    settings: "Settings",
    dismiss: "Not interested",
    kinds: {
      badge: "Badge",
      report: "Report",
      rediscover: "Review",
      system: "System",
    },
  },
  panel: {
    today: "Today",
    week: "7 days",
    month: "30 days",
    heat: "Activity",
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
  updates = { items: [], unread: 0 },
  failUpdates = false,
} = {}) {
  const events = [];
  const state = {
    slots: { ...slots },
    summary: { ...SUMMARY },
    digest: DIGEST,
    recovery: { ...recovery },
    updates: { items: [...updates.items], unread: updates.unread },
    markedAll: 0,
    settingsOpened: 0,
    openedUpdate: null,
    dismissed: null,
    fail,
    failUpdates,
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
    getUpdates: async () => {
      if (state.failUpdates) throw new Error("updates offline");
      return state.updates;
    },
    markAllUpdatesRead: async () => {
      state.markedAll++;
      state.updates = {
        items: state.updates.items.map((item) => ({ ...item, unread: false })),
        unread: 0,
      };
    },
    openSettings: () => {
      state.settingsOpened++;
    },
    openUpdate: async (update) => {
      state.openedUpdate = update;
      state.updates = {
        items: state.updates.items.map((item) =>
          item.id === update.id ? { ...item, unread: false } : item,
        ),
        unread: Math.max(0, state.updates.unread - 1),
      };
    },
    dismissUpdate: async (update) => {
      state.dismissed = update.id;
      state.updates = {
        items: state.updates.items.filter((item) => item.id !== update.id),
        unread: Math.max(0, state.updates.unread - (update.unread ? 1 : 0)),
      };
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
  const dot = find((node) => node.attrs.class === "zotracer-status-dot");
  const updateRows = () =>
    allInPanel((node) => node.attrs.class === "zotracer-update");
  const updatesEmpty = () =>
    inPanel((node) => node.attrs.class === "zotracer-updates-empty");
  const markAllUpdates = () =>
    inPanel((node) => node.attrs.class === "zotracer-updates-mark-all");
  const settingsButton = () =>
    inPanel((node) => node.attrs.class === "zotracer-panel-settings");
  const dismissButtons = () =>
    allInPanel((node) => node.attrs.class === "zotracer-update-dismiss");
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
    dot,
    updateRows,
    updatesEmpty,
    markAllUpdates,
    settingsButton,
    dismissButtons,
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
  assert.equal(ui.dot.parentNode, mark);
  assert.ok(mark.children.includes(ui.dot));
});

test("unread updates mark the pill and mark all read clears it", async () => {
  const ui = setup({
    updates: {
      items: [
        {
          id: "badge:reading:gold",
          kind: "badge",
          title: "Reading · Gold",
          summary: "Milestone unlocked",
          time: "2m",
          unread: true,
        },
        {
          id: "report:week:2026-W49",
          kind: "report",
          title: "Week 49",
          summary: "1,284 activities",
          time: "Mon",
          unread: true,
        },
      ],
      unread: 2,
    },
  });
  await ui.handle.refresh();
  assert.equal(ui.dot.attrs["data-hidden"], "false");
  assert.equal(ui.dot.attrs["data-count"], "true");
  assert.equal(ui.dot.textContent, "2");
  assert.match(ui.button.attrs["aria-label"], /2 unread/);

  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.updateRows().length, 2);
  assert.equal(ui.markAllUpdates().attrs["data-hidden"], "false");

  ui.markAllUpdates().fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.state.markedAll, 1);
  assert.equal(ui.dot.attrs["data-hidden"], "true");
});

test("clicking an update opens it and refreshes the unread state", async () => {
  const ui = setup({
    updates: {
      items: [
        {
          id: "badge:reading:gold",
          kind: "badge",
          title: "Reading · Gold",
          summary: "Milestone unlocked",
          time: "2m",
          unread: true,
        },
      ],
      unread: 1,
    },
  });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  ui.updateRows()[0].fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.state.openedUpdate.id, "badge:reading:gold");
  assert.equal(ui.dot.attrs["data-hidden"], "true");
  assert.equal(ui.dot.textContent, "");
  assert.equal(ui.panel.state, "closed");
});

const REVIEW = {
  id: "rediscover:PAPER001:2026-W49",
  kind: "rediscover",
  title: "Attention",
  summary: "Key idea",
  time: "Mon",
  unread: true,
  articleKey: "PAPER001",
  libraryID: 1,
};

test("only a review row offers the dismiss action", async () => {
  const ui = setup({
    updates: {
      items: [
        {
          id: "badge:reading:gold",
          kind: "badge",
          title: "Reading · Gold",
          summary: "Milestone unlocked",
          time: "2m",
          unread: true,
        },
        REVIEW,
      ],
      unread: 2,
    },
  });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.updateRows().length, 2);
  const dismiss = ui.dismissButtons();
  assert.equal(dismiss.length, 1, "only the review can be dismissed");
  assert.equal(dismiss[0].attrs["aria-label"], STRINGS.updates.dismiss);
});

test("dismissing a review hides it and keeps the panel open", async () => {
  const ui = setup({ updates: { items: [REVIEW], unread: 1 } });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  ui.dismissButtons()[0].fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.state.dismissed, REVIEW.id);
  assert.equal(ui.updateRows().length, 0);
  assert.equal(ui.panel.state, "open");
  assert.equal(ui.dot.attrs["data-hidden"], "true");
});

test("the updates panel links to notification settings", async () => {
  const ui = setup();
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  ui.settingsButton().fire("click");
  assert.equal(ui.state.settingsOpened, 1);
  assert.equal(ui.panel.state, "closed");
});

test("an empty updates list explains what will appear", async () => {
  const ui = setup();
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.updateRows().length, 0);
  assert.equal(
    ui.updatesEmpty().children[0].textContent,
    STRINGS.updates.emptyTitle,
  );
  assert.equal(
    ui.updatesEmpty().children[1].textContent,
    STRINGS.updates.emptyBody,
  );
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

test("the panel no longer renders the trend chart", async () => {
  const ui = await openPanel();
  assert.equal(
    ui.inPanel((node) => node.attrs.class === "zotracer-panel-chart"),
    undefined,
  );
  assert.equal(
    ui.inPanel((node) => node.attrs.class === "zotracer-panel-axis-x"),
    undefined,
  );
});

test("the updates section explains itself and guides an empty inbox", async () => {
  const ui = await openPanel();
  assert.equal(
    ui.inPanel((node) => node.attrs.class === "zotracer-updates-hint")
      .textContent,
    STRINGS.updates.hint,
  );
  const empty = ui.updatesEmpty();
  assert.equal(empty.children[0].textContent, STRINGS.updates.emptyTitle);
  assert.equal(empty.children[1].textContent, STRINGS.updates.emptyBody);
});

test("the panel ends with dashboard and settings actions and no digest lists", async () => {
  const ui = await openPanel();
  const footer = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-footer",
  );
  assert.ok(footer);
  assert.equal(footer.children[0].attrs.class, "zotracer-panel-open");
  assert.equal(footer.children[1].attrs.class, "zotracer-panel-settings");
  for (const button of footer.children)
    assert.ok(
      button.children.some((child) => child.name === "svg"),
      "each footer action carries an icon",
    );
  assert.equal(
    ui.allInPanel((node) => node.attrs.class === "zotracer-panel-article")
      .length,
    0,
  );
  assert.equal(
    ui.allInPanel((node) => node.attrs.class === "zotracer-panel-collection")
      .length,
    0,
  );
});

test("rendering the updates leaves the settings action an icon button", async () => {
  const ui = await openPanel();
  const settings = ui.settingsButton();
  assert.equal(
    settings.textContent,
    "",
    "the label belongs on aria-label and title, not in the button body",
  );
  assert.ok(
    settings.children.some((child) => child.name === "svg"),
    "the icon survives a panel render",
  );
  assert.equal(settings.getAttribute("aria-label"), STRINGS.updates.settings);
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
