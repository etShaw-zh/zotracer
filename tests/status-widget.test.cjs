const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { installStatusWidget, widgetValue, widgetTooltip } = loadTS(
  "src/modules/statusWidget.ts",
);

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
  get options() {
    return this.children;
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
    unread: "{ $count } unread updates",
    settings: "Settings",
    dismiss: "Not interested",
    kinds: {
      badge: "Badge",
      report: "Report",
      radar: "Literature Radar",
      rediscover: "Review",
      system: "System",
    },
  },
  panel: { open: "Open dashboard" },
};
function setup({
  slots = { primary: "today", secondary: "total" },
  fail = false,
  strings = STRINGS,
  locale,
  recovery = { running: false },
  updates = { items: [], unread: 0 },
  failUpdates = false,
  navigation,
} = {}) {
  const events = [];
  const state = {
    slots: { ...slots },
    summary: { ...SUMMARY },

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
    navigation,
    container,
    anchor,
    getSummary: async () => {
      state.summaryCalls = (state.summaryCalls || 0) + 1;
      if (state.fail) throw new Error("database offline");
      return state.summary;
    },
    getRecovery: async () => state.recovery,
    open: () => {
      state.opened++;
    },
    getUpdates: async ({ unreadOnly, limit }) => {
      if (state.failUpdates) throw new Error("updates offline");
      const items = state.updates.items.filter(
        (row) => !unreadOnly || row.unread,
      );
      return {
        items: items.slice(0, limit),
        unread: state.updates.unread,
        hasMore: items.length > limit,
      };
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
      if (state.unavailable) throw Error("Review item unavailable");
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
  assert.equal(ui.root.children[0], ui.button);
  assert.equal(ui.root.children[1].attrs.class, "zotero-tb-separator");
  assert.equal(ui.root.children[1].attrs["aria-hidden"], "true");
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
          id: "report:month:2026-11",
          kind: "report",
          title: "November 2026",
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
  assert.equal(
    ui.inPanel((n) => n.attrs.id === "zotracer-updates-tab").textContent,
    "Updates · 2",
  );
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
  assert.equal(ui.panel.state, "open");
});

test("radar updates display an accessible indicator and never offer review dismissal", async () => {
  const item = {
    id: "radar:daily-2026-11-30",
    kind: "radar",
    title: "Literature Radar",
    summary: "Daily digest ready · 3 recommended",
    time: "Mon",
    unread: true,
  };
  const ui = setup({ updates: { items: [item], unread: 1 } });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const [row] = ui.updateRows();
  assert.equal(row.attrs["data-kind"], "radar");
  assert.equal(
    row.children[0].attrs["aria-label"],
    STRINGS.updates.kinds.radar,
  );
  assert.equal(row.children[0].children[0].name, "svg");
  assert.equal(row.children[0].children[0].attrs["aria-hidden"], "true");
  assert.equal(ui.dismissButtons().length, 0);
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

test("an unavailable paper explains why the review did not open and can be retried", async () => {
  const ui = setup({ updates: { items: [REVIEW], unread: 1 } });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  ui.state.unavailable = true;
  ui.updateRows()[0].fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const alert = () =>
    ui.updateRows()[0].find((node) => node.attrs.role === "alert");
  assert.equal(alert().textContent, "Could not open this item.");
  ui.state.unavailable = false;
  ui.updateRows()[0].fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(alert(), undefined);
});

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
  assert.equal(ui.panel.state, "open");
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
  assert.equal(ui.updatesEmpty().children.length, 1);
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
  assert.equal(ui.item("secondary", "none").getAttribute("checked"), null);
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
  assert.equal(ui.item("primary", "today").getAttribute("checked"), null);
  assert.equal(ui.item("primary", "streak").getAttribute("checked"), "true");
});

test("a left click opens the popover instead of the dashboard", async () => {
  const ui = await openPanel();
  assert.equal(ui.panel.state, "open");
  assert.equal(ui.state.opened, 0);
  assert.equal(ui.button.getAttribute("aria-expanded"), "true");
});

test("opening the inbox skips summary queries and keeps controls outside the list", async () => {
  const ui = setup();
  await ui.handle.refresh();
  const before = ui.state.summaryCalls;
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.state.summaryCalls, before);
  const head = ui.inPanel((n) => n.attrs.class === "zotracer-panel-head");
  assert.equal(head.children[0].attrs.class, "zotracer-updates-filter");
  assert.equal(
    ui.settingsButton().parentNode.attrs.class,
    "zotracer-sidebar-tabs",
  );
  assert.equal(
    ui.inPanel((n) => n.attrs.class === "zotracer-panel-kicker"),
    undefined,
  );
  assert.equal(ui.markAllUpdates().attrs["data-hidden"], "true");
  const footer = ui.inPanel((n) => n.attrs.class === "zotracer-panel-footer");
  assert.deepEqual(
    footer.children.map((n) => n.attrs.class),
    ["zotracer-panel-open"],
  );
  for (const name of [
    "zotracer-tabs",
    "zotracer-overview",
    "zotracer-panel-stat",
    "zotracer-panel-heatmap",
  ])
    assert.equal(
      ui.inPanel((n) => n.attrs.class === name),
      undefined,
    );
});
test("read updates remain visible without a tab switch", async () => {
  const ui = setup({
    updates: { items: [{ ...REVIEW, unread: false }], unread: 0 },
  });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.updateRows().length, 1);
  assert.equal(ui.updatesEmpty().attrs["data-hidden"], "true");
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

test("opening Dashboard preserves the navigation sidebar", async () => {
  const ui = await openPanel();
  const openButton = ui.inPanel(
    (node) => node.attrs.class === "zotracer-panel-open",
  );
  openButton.fire("click", {});
  assert.equal(ui.state.opened, 1);
  assert.equal(ui.panel.state, "open");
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

test("the helpers format slots without touching the DOM", () => {
  const summary = { ...SUMMARY, total: 240 };
  assert.equal(widgetValue(summary, "total"), "240");
  assert.equal(
    widgetTooltip(summary, { primary: "today", secondary: "streak" }, STRINGS),
    "Today 7 · Streak 4",
  );
});

test("the inbox does not truncate unread updates after ten rows", async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    ...REVIEW,
    id: String(i),
  }));
  const ui = setup({ updates: { items, unread: items.length } });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ui.updateRows().length, items.length);
});

test("navigation is an embedded persistent sidebar and does not read notifications", async () => {
  const ui = await openPanel();
  assert.equal(ui.panel.name, "aside");
  assert.equal(ui.panel.attrs.role, "complementary");
  assert.equal(ui.panel.attrs["data-hidden"], "false");
  assert.equal(ui.state.markedAll, 0);
  ui.doc.documentElement.fire("click", { target: ui.container });
  assert.equal(ui.panel.state, "open");
  ui.button.fire("click", { preventDefault() {} });
  assert.equal(ui.panel.attrs["data-hidden"], "true");
});

test("generation belongs to navigation and prevents duplicate clicks", async () => {
  let finish,
    calls = 0;
  const ui = setup({
    navigation: {
      getDocuments: async () => [],
      locate: async () => {},
      subscribe: () => () => {},
      strings: {
        generate: "Generate titles",
        generationComplete: "Generated {count}",
      },
      generateTitles: () => {
        calls++;
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    },
  });
  await ui.handle.refresh();
  ui.button.fire("click", { preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const footer = ui.inPanel((n) => n.attrs.class === "zotracer-panel-footer");
  const button = ui.inPanel((n) => n.attrs.class === "zotracer-panel-generate");
  assert.equal(button.parentNode.parentNode.attrs.id, "zotracer-navigation");
  assert.equal(footer.children.length, 1);
  assert.equal(footer.children.at(-1).attrs.class, "zotracer-panel-open");
  const task = button.listeners.get("click")();
  assert.equal(button.disabled, true);
  button.fire("click");
  assert.equal(calls, 1);
  finish({ status: "complete", generated: 2, total: 2, failed: 0 });
  await task;
  assert.equal(button.disabled, false);
  assert.equal(ui.panel.state, "open");
  assert.equal(
    ui.inPanel((n) => n.attrs.id === "zotracer-title-generation-result")
      .textContent,
    "Generated 2",
  );
});

test("the inbox filters older unread updates, groups dates, and keeps context on errors", async () => {
  const items = Array.from({ length: 54 }, (_, index) => ({
    ...REVIEW,
    id: "item-" + index,
    day: index < 50 ? "Feb 2" : "Feb 1",
    time: "11:40",
    unread: index >= 50,
  }));
  const ui = setup({ updates: { items, unread: 4 } });
  await ui.handle.refresh();
  ui.button.fire("click");
  const wait = () => new Promise((resolve) => setImmediate(resolve));
  await wait();
  const find = (cls) => ui.inPanel((n) => n.attrs.class === "zotracer-" + cls);
  assert.equal(ui.updateRows().length, 25);
  for (const size of [50, 54]) {
    find("updates-more").fire("click");
    await wait();
    assert.equal(ui.updateRows().length, size);
  }
  assert.equal(find("updates-more"), undefined);
  assert.deepEqual(
    ui
      .allInPanel((n) => n.attrs.class === "zotracer-update-day")
      .map((n) => n.textContent),
    ["Feb 2", "Feb 1"],
  );
  assert.equal(find("update-time").textContent, "11:40");
  find("updates-filter").fire("click");
  await wait();
  assert.equal(find("updates-filter").attrs["aria-pressed"], "true");
  assert.equal(ui.updateRows().length, 4);
  assert.equal(find("update-day").textContent, "Feb 1");
  ui.state.failUpdates = true;
  await ui.handle.refresh();
  assert.equal(find("updates-error").attrs["data-hidden"], "false");
  assert.equal(ui.updateRows().length, 4);
  assert.equal(ui.dot.textContent, "4");
  ui.state.failUpdates = false;
  find("updates-retry").fire("click");
  await wait();
  assert.equal(find("updates-error").attrs["data-hidden"], "true");
  ui.markAllUpdates().fire("click");
  await wait();
  assert.equal(ui.updateRows().length, 0);
  assert.equal(find("updates-empty-title").textContent, "No unread updates");
  find("updates-filter").fire("click");
  await wait();
  assert.equal(ui.updateRows().length, 25);
  assert.equal(ui.state.markedAll, 1);
});

test("global title count is separate from the displayed scope and refreshes after AI work", async () => {
  const { NAVIGATION_STRINGS } = loadTS("src/modules/navigationStrings.ts");
  let pending = 3,
    calls = 0;
  const ui = setup({
    navigation: {
      strings: NAVIGATION_STRINGS["zh-CN"],
      getDocuments: async () => [],
      subscribe: () => () => {},
      pendingTitleCount: async () => pending,
      generateTitles: async () => {
        calls++;
        pending = 0;
        return { status: "complete", generated: 3, total: 3, failed: 0 };
      },
    },
  });
  await ui.handle.refresh();
  ui.button.fire("click");
  await new Promise((resolve) => setImmediate(resolve));
  const action = ui.inPanel((n) => n.attrs.class === "zotracer-panel-generate");
  assert.equal(action.disabled, false);
  assert.match(action.attrs.title, /全部待生成/);
  assert.match(action.attrs["aria-label"], /共 3 条/);
  assert.match(ui.button.attrs.title, /Agent/);
  assert.match(ui.button.attrs.title, /右键/);
  await action.listeners.get("click")();
  assert.equal(action.disabled, true);
  assert.match(action.attrs["aria-label"], /共 0 条/);
  action.fire("click");
  assert.equal(calls, 1);
  ui.inPanel((n) => n.attrs.id === "zotracer-updates-tab").fire("click");
  assert.equal(action.parentNode.parentNode.attrs["data-hidden"], "true");
});

test("the navigation scope and unread filter share scalable control dimensions", () => {
  const css = require("node:fs").readFileSync(
    "addon/content/statusWidget.css",
    "utf8",
  );
  const controls =
    css.match(
      /\.zotracer-nav-scope,\s*\.zotracer-updates-filter\s*\{([^}]*)\}/,
    )?.[1] ?? "";
  assert.match(controls, /box-sizing:\s*border-box;/);
  assert.match(controls, /margin:\s*0;/);
  assert.match(controls, /min-height:\s*[\d.]+em;/);
  assert.match(controls, /font:\s*inherit;/);
});

test("navigation and updates reserve scrollbar space before the lists overflow", () => {
  const css = require("node:fs").readFileSync(
    "addon/content/statusWidget.css",
    "utf8",
  );
  const lists =
    css.match(
      /\.zotracer-nav-list,\s*\.zotracer-updates-list\s*\{([^}]*)\}/,
    )?.[1] ?? "";
  assert.match(lists, /overflow-y:\s*auto;/);
  assert.match(lists, /scrollbar-gutter:\s*stable;/);
});

test("sidebar translations cover navigation, alerts and generation scope", () => {
  const { NAVIGATION_STRINGS: catalog } = loadTS(
    "src/modules/navigationStrings.ts",
  );
  for (const [locale, strings] of Object.entries(catalog)) {
    for (const key of [
      "emptyHint",
      "viewUpdates",
      "noCurrent",
      "noCurrentHint",
      "pendingAll",
      "statusHint",
      "aiTitles",
      "activityScope",
      "generateScope",
      "refreshFailed",
      "unreadOnly",
      "noUnread",
      "updatesFailed",
      "retry",
      "moreUpdates",
      "countFailed",
    ]) {
      assert.ok(strings[key], locale + " " + key);
    }
    assert.match(strings.pendingAll, /\{count\}/);
  }
});
