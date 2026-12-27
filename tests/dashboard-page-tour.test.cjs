const assert = require("node:assert/strict");
const { test } = require("node:test");

test("every dashboard language offers an independent, dismissible page tour", async () => {
  const { tables } = (await import("../src/dashboard/l10n.mjs")).default;
  for (const [locale, messages] of Object.entries(tables)) {
    for (const key of [
      "button",
      "exit",
      "finish",
      "overview",
      "distribution",
      "category",
      "activity",
      "profile",
      "profile-topics",
      "profile-papers",
      "profile-preferences",
      "profile-save",
      "insights",
      "open-profile",
      "rankings",
      "milestones",
      "ranking-type",
      "agents",
      "clients",
      "ai-actions",
      "reports-kind",
      "reports-scope",
      "reports-export",
      "dates",
      "feedback",
      "preview",
      "timing",
      "services",
      "advanced",
      "research",
      "mcp",
      "history",
      "settings-tabs",
      "settings-ai",
    ]) {
      assert.ok(messages["page-tour-" + key], locale + " needs " + key);
    }
  }
  assert.equal(tables["zh-CN"]["page-tour-button"], "页面引导");
  assert.equal(tables["en-US"]["page-tour-button"], "Page tour");
});

test("the built-in connector tour explains verification and conditional trust in the client", async () => {
  const { tables } = (await import("../src/dashboard/l10n.mjs")).default;
  for (const [locale, messages] of Object.entries(tables)) {
    for (const key of [
      "page-tour-mcp",
      "page-tour-mcp-verify",
      "page-tour-mcp-manual",
    ]) {
      const hint = messages[key];
      if (key !== "page-tour-mcp-manual")
        assert.ok(hint.includes(messages["research-verify"]), locale);
      assert.ok(hint.includes("zotracer"), locale);
    }
  }
  assert.match(
    tables["zh-CN"]["page-tour-mcp"],
    /若.*未连通.*客户端.*设置.*信任/,
  );
  const { click, find, put } = await dashboard("connectors");
  put("#research-card");
  put("#research-agents-card");
  click();
  click("next");
  assert.match(
    find("page-tour-message").textContent,
    /If .*connect.*MCP settings.*trust/i,
  );
});

function rect(left = 100, top = 90, width = 200, height = 32) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

async function dashboard(view = "overview") {
  const { attach } = await import("../src/dashboard/page-tour.mjs");
  const events = () => new globalThis.EventTarget();
  const win = events();
  const doc = events();
  const controls = new Map();
  const overlays = [];
  const observers = new Set();
  class Observer {
    constructor(callback) {
      this.callback = callback;
    }
    observe() {
      observers.add(this);
    }
    disconnect() {
      observers.delete(this);
    }
  }
  function node(tag, className, textContent = "") {
    const attributes = new Map();
    return Object.assign(events(), {
      className,
      textContent,
      tag,
      children: [],
      style: {},
      hidden: false,
      append(...items) {
        this.children.push(...items);
      },
      remove() {
        overlays.splice(overlays.indexOf(this), 1);
      },
      setAttribute(name, value) {
        attributes.set(name, value);
      },
      getAttribute(name) {
        return attributes.get(name);
      },
      focus() {
        doc.activeElement = this;
      },
      box: className === "page-tour" ? rect(0, 0, 312, 168) : rect(),
      getBoundingClientRect() {
        return this.box;
      },
    });
  }
  const put = (selector, el = node("div")) => {
    controls.set(selector, el);
    return el;
  };
  const entry = put("#page-tour-button", node("button"));
  entry.hidden = true;
  put("#dashboard-app");
  put(".period-control");
  put("#overview-summary");
  put("#category-cards");
  put("#activity-type-filters");
  put("#activity-colors-toggle");
  put("#activity-list");
  put("#page-title");
  put('[data-radar-tab="settings"]');
  put('[data-radar-tab="latest"]');
  put('[data-view="profile"]');
  let frame = null;
  Object.assign(win, {
    document: doc,
    innerWidth: 900,
    innerHeight: 640,
    MutationObserver: Observer,
    ResizeObserver: Observer,
    requestAnimationFrame(cb) {
      frame = cb;
      return 13;
    },
    cancelAnimationFrame() {
      frame = null;
    },
  });
  doc.documentElement = { append: (...items) => overlays.push(...items) };
  doc.querySelector = (key) => controls.get(key);
  const draft = { topic: "Research methods" };
  const radar = { panel: "latest", hasSources: true, hasModel: true };
  const ui = {
    node,
    byId: (key) => controls.get("#" + key),
    view,
    ready: true,
    filtered: [{ id: 21 }],
    radarTab: () => radar.panel,
    radarTourState: () => radar,
    draft,
    selectedClients: new Set(["codex"]),
  };
  attach(ui, {}, win);
  const fire = (el, event, values) =>
    el.dispatchEvent(
      Object.assign(new globalThis.Event(event, { cancelable: true }), values),
    );
  fire(win, "load");
  function find(id, roots = overlays) {
    for (const el of roots) {
      if (el.id === id) return el;
      const found = find(id, el.children);
      if (found) return found;
    }
  }
  const click = (which) =>
    fire(which ? find("page-tour-" + which) : entry, "click");
  function redraw() {
    for (const { callback } of [...observers]) callback();
    const run = frame;
    frame = null;
    run?.();
  }
  return {
    ui,
    win,
    doc,
    entry,
    overlays,
    observers,
    radar,
    controls,
    put,
    fire,
    find,
    click,
    redraw,
  };
}

test("overview tour runs on request, supports Back, Finish, replay and Escape without changing data", async () => {
  const { ui, win, doc, entry, overlays, observers, fire, find, click } =
    await dashboard();
  assert.equal(entry.hidden, false);
  assert.equal(overlays.length, 0);
  ui.onboardingActive = true;
  click();
  assert.equal(overlays.length, 0);
  ui.onboardingActive = false;
  click();
  assert.equal(find("page-tour").getAttribute("role"), "dialog");
  assert.equal(find("page-tour-back").disabled, true);
  assert.equal(doc.activeElement, find("page-tour-next"));
  assert.match(find("page-tour-progress").textContent, /1\s*\/\s*3/);
  click("next");
  assert.match(find("page-tour-message").textContent, /rectangle/i);
  click("back");
  assert.equal(find("page-tour-back").disabled, true);
  click("next");
  click("next");
  assert.equal(find("page-tour-next").textContent, "Finish");
  click("next");
  assert.equal(overlays.length, 0);
  assert.equal(observers.size, 0);
  assert.equal(doc.activeElement, entry);
  click();
  assert.match(find("page-tour-progress").textContent, /1\s*\/\s*3/);
  fire(win, "keydown", { key: "Escape" });
  assert.equal(overlays.length, 0);
  assert.equal(doc.activeElement, entry);
  assert.equal(ui.view, "overview");
  assert.equal(ui.selectedClients.has("codex"), true);
});

test("the overview tour highlights the treemap, then a clickable category and recovers when filters leave it empty", async () => {
  const { ui, controls, put, click, find, redraw } = await dashboard();
  controls.get("#category-cards").box = rect(256, 200, 276, 200);
  const tile = put("#category-cards .category-card:enabled");
  tile.box = rect(256, 200, 138, 200);
  tile.addEventListener("click", () =>
    assert.fail("must not open activity details"),
  );
  click();
  click("next");
  const ring = find("page-tour-highlight");
  assert.equal(ring.hidden, false);
  assert.equal(ring.style.width, "276px");
  click("next");
  assert.equal(ring.style.width, "138px");
  tile.hidden = true;
  redraw();
  assert.equal(ring.style.width, "276px");
  ui.filtered = [];
  redraw();
  assert.match(find("page-tour-message").textContent, /filter|range/i);
  assert.equal(ring.style.left, "100px");
});

test("a new target after redraw is highlighted and the panel stays on screen on resize", async () => {
  const {
    ui,
    win,
    fire,
    find,
    click,
    put,
    redraw,
    controls,
    overlays,
    observers,
  } = await dashboard("activity");
  const key = '#activity-type-filters [data-activity-type="annotations"]';
  const first = put(key);
  first.box = rect(420, 230);
  click();
  click("next");
  const ring = find("page-tour-highlight");
  const initial = ring.style.left;
  const replacement = put(key);
  replacement.box = rect(130, 115);
  redraw();
  assert.notEqual(ring.style.left, initial);
  assert.equal(Number.parseFloat(ring.style.left), 130);
  win.innerWidth = 500;
  win.innerHeight = 380;
  replacement.box = rect(445, 335, 50, 25);
  fire(win, "resize");
  redraw();
  const card = find("page-tour");
  assert.ok(
    Number.parseFloat(card.style.left) + card.box.width <= win.innerWidth,
  );
  assert.ok(
    Number.parseFloat(card.style.top) + card.box.height < replacement.box.top,
  );
  controls.delete(key);
  controls.delete("#activity-type-filters");
  redraw();
  ui.filtered = [];
  redraw();
  assert.match(find("page-tour-message").textContent, /filter|range/i);
  click("exit");
  assert.equal(overlays.length, 0);
  assert.equal(observers.size, 0);
  assert.equal(ui.selectedClients.has("codex"), true);
});

test("the profile tour highlights the editable sections without opening Radar or saving", async () => {
  const { ui, click, find, overlays, put } = await dashboard("profile");
  ui.radarTourState = ui.radarTab = () => assert.fail("must not query Radar");
  const targets = [
    "#radar-profile-core",
    "#radar-profile-representatives",
    ".profile-basis",
    "#profile-preferences",
    "#profile-save",
  ];
  targets.forEach((selector, i) => {
    const target = put(selector);
    target.box = rect(100 + i * 50);
    target.addEventListener("click", () =>
      assert.fail("must not click " + selector),
    );
  });
  click();
  for (let i = 0; i < targets.length; i++) {
    const ring = find("page-tour-highlight");
    assert.equal(ring.hidden, false);
    assert.equal(ring.style.left, 100 + i * 50 + "px");
    click("next");
  }
  assert.equal(overlays.length, 0);
  assert.equal(ui.view, "profile");
  assert.equal(ui.draft.topic, "Research methods");
});

test("the digest tour follows feed and model availability without fetching, saving or sending", async () => {
  const { ui, radar, click, find, overlays, redraw, observers, entry, put } =
    await dashboard("insights");
  radar.hasSources = false;
  radar.hasModel = false;
  const draft = ui.draft;
  click();
  assert.match(find("page-tour-message").textContent, /Zotero/);
  radar.hasSources = true;
  const link = put("#radar-open-profile");
  link.box = rect(430, 120);
  link.addEventListener("click", () => assert.fail("must not switch pages"));
  redraw();
  click("next");
  assert.match(find("page-tour-message").textContent, /profile/i);
  const ring = find("page-tour-highlight");
  assert.equal(ring.style.left, "430px");
  link.hidden = true;
  redraw();
  assert.equal(ring.style.left, "100px");
  assert.equal(ui.view, "insights");
  click("next");
  assert.match(find("page-tour-message").textContent, /local/i);
  const run = put("#discovery-toolbar .radar-tools > .radar-primary");
  run.box = rect(412, 119);
  run.addEventListener("click", () =>
    assert.fail("must not generate a report"),
  );
  click("next");
  assert.match(find("page-tour-message").textContent, /generate/i);
  assert.equal(ring.style.left, "412px");
  click("next");
  assert.equal(overlays.length, 0);
  click();
  radar.panel = "settings";
  ui.updatePageTour();
  assert.equal(overlays.length, 0);
  assert.equal(entry.hidden, false);
  assert.equal(observers.size, 0);
  assert.equal(ui.draft, draft);
  assert.equal(ui.draft.topic, "Research methods");
});

test("switching page, entering a modal and closing the window remove all transient UI", async () => {
  const { ui, win, fire, click, overlays, controls, observers, entry, redraw } =
    await dashboard("rankings");
  click();
  assert.ok(overlays.length);
  ui.view = "connectors";
  ui.updatePageTour();
  assert.equal(entry.hidden, false);
  assert.equal(overlays.length, 0);
  ui.view = "milestones";
  ui.updatePageTour();
  click();
  assert.ok(overlays.length);
  controls.get("#dashboard-app").setAttribute("inert", "");
  redraw();
  assert.equal(overlays.length, 0);
  controls.get("#dashboard-app").setAttribute("inert", null);
  click();
  assert.ok(overlays.length);
  fire(win, "unload");
  assert.equal(overlays.length, 0);
  assert.equal(observers.size, 0);
  click();
  assert.equal(overlays.length, 0);
});

test("a missing year directs the reader to record activity and the final step highlights the local share action", async () => {
  const { click, find, put, redraw } = await dashboard("milestones");
  put("#recap-cover");
  put("#share-dashboard");
  put("#share-milestones").box = rect(412, 88);
  click();
  assert.match(find("page-tour-message").textContent, /first yearly report/i);
  put('#recap-cover [data-recap-issue^="report:year:"]');
  redraw();
  assert.match(find("page-tour-message").textContent, /select a year/i);
  click("next");
  assert.match(
    find("page-tour-message").textContent,
    /open the annual report/i,
  );
  click("next");
  assert.match(find("page-tour-message").textContent, /badge/i);
  click("next");
  assert.equal(find("page-tour-highlight").style.left, "412px");
});

test("empty activity views offer one way to get started without pointing to missing results", async () => {
  for (const view of ["overview", "activity", "rankings"]) {
    await walkthrough(view, [".period-control"], ({ ui }) => {
      ui.filtered = [];
      ui.rankingRows = [];
    });
  }
});

test("the first digest tour points back to checking feeds if no subscriptions are available", async () => {
  const { click, find, put, radar } = await dashboard("insights");
  radar.hasSources = false;
  put("#view-insights .radar-empty .radar-primary").box = rect(280, 340);
  click();
  assert.match(find("page-tour-progress").textContent, /1\s*\/\s*2/);
  click("next");
  assert.match(find("page-tour-message").textContent, /check the feeds again/i);
  assert.equal(find("page-tour-highlight").style.top, "340px");
});

async function walkthrough(view, targets, configure = () => {}) {
  const context = await dashboard(view);
  const { ui, put, entry, click, find, overlays, observers } = context;
  configure(context);
  targets.forEach((selector, index) => {
    const target = put(selector);
    target.box = rect(100 + index * 70);
    target.addEventListener("click", () =>
      assert.fail("tour activated " + selector),
    );
  });
  ui.updatePageTour();
  assert.equal(entry.hidden, false);
  click();
  for (const [index, selector] of targets.entries()) {
    const highlight = find("page-tour-highlight");
    assert.equal(highlight.hidden, false, selector);
    assert.equal(highlight.style.left, 100 + index * 70 + "px", selector);
    assert.ok(find("page-tour-message").textContent);
    click("next");
  }
  assert.equal(overlays.length, 0);
  assert.equal(observers.size, 0);
  assert.equal(ui.view, view);
}

test("guide readers to reporting, connection and ranking controls without exporting or connecting", async () => {
  for (const archive of [true, false]) {
    await walkthrough(
      "reports",
      [
        ".report-mode-control",
        ".report-kind-control",
        ".report-scope-control",
        archive ? ".report-archive-row" : "#report-export",
      ],
      ({ ui }) => (ui.reportArchive = archive),
    );
  }
  await walkthrough("connectors", [
    "#research-card",
    "#research-agents-card",
    "#mcp-history",
  ]);
  await walkthrough(
    "rankings",
    ["#ranking-control", ".period-control", "#ranking-rows .rank-title"],
    ({ ui }) => (ui.rankingRows = [{}]),
  );
});

test("the connector tour keeps optional settings closed and skips unavailable sections", async () => {
  const { click, find, put } = await dashboard("connectors");
  put("#research-card").hidden = true;
  put("#research-agents-card").hidden = true;
  put("#mcp-local").hidden = true;
  put("#mcp-third-party").box = rect(375, 210);
  const panels = [put("#mcp-advanced"), put("#mcp-local")];
  for (const panel of panels) panel.open = false;
  put("#mcp-extras").box = rect(355, 210);
  put("#mcp-history").box = rect(140, 80);
  click();
  assert.match(find("page-tour-message").textContent, /third-party MCP/i);
  assert.equal(find("page-tour-highlight").style.left, "375px");
  click("next");
  assert.match(find("page-tour-message").textContent, /local API/i);
  assert.equal(find("page-tour-highlight").style.left, "355px");
  click("next");
  assert.equal(find("page-tour-highlight").style.left, "140px");
  for (const panel of panels) assert.equal(panel.open, false);
  click("exit");
});

test("the connector tour follows the selected agent and skips advanced setup by default", async () => {
  const { click, find, put } = await dashboard("connectors");
  put("#research-card");
  put("#research-agents-card");
  const button = put(
    "#research-agents-card .mcp-detail:not([hidden]) .mcp-primary",
  );
  button.box = rect(404, 258);
  for (const [hint, expected] of [
    ["page-tour-mcp-verify", /Copy verification prompt/],
    ["page-tour-mcp-manual", /setup prompt/],
  ]) {
    button.setAttribute("data-tour", hint);
    click();
    click("next");
    const text = find("page-tour-message").textContent;
    assert.match(text, expected);
    assert.match(text, /trust zotracer/);
    assert.doesNotMatch(text, /Preview setup/);
    assert.equal(find("page-tour-highlight").style.left, "404px");
    click("exit");
  }
});

test("the skill tour offers a sample and skips installation when no install target remains", async () => {
  await walkthrough(
    "skills",
    [".skill-logos", ".skill-try", "#skills-connectors"],
    ({ put }) => put(".skill-logo.is-available:enabled"),
  );
  await walkthrough("skills", [".skill-try", "#skills-connectors"]);
  await walkthrough("skills", [".skill-logos", "#skills-settings"], ({ put }) =>
    put("#skills-mode").setAttribute("aria-pressed", "true"),
  );
  await walkthrough("skills", ["#skills-refresh"], ({ put }) =>
    put("#skills-none"),
  );
});

test("every preferences tab has a tour and switching tabs releases the old highlights", async () => {
  for (const [tab, controls] of Object.entries({
    personal: [
      "#settings-language",
      "#settings-group-scope",
      "#settings-group-update",
    ],
    status: ["#settings-group-status", "#settings-group-updates"],
    app: [
      "#settings-group-backup",
      "#settings-group-recovery",
      "#settings-group-flomo",
    ],
    ai: ["#ai-provider", "#settings-annotation-titles", ".ai-usage-card"],
    developer: ["#settings-group-diagnostics", "#settings-onboarding-reopen"],
  })) {
    await walkthrough(
      "settings",
      ["#settings-toolbar", ...controls],
      ({ ui }) => (ui.currentSettingsTab = () => tab),
    );
  }
  const { ui, click, redraw, overlays } = await dashboard("settings");
  ui.currentSettingsTab = () => "ai";
  click();
  ui.currentSettingsTab = () => "app";
  redraw();
  assert.equal(overlays.length, 0);
});

test("Radar distinguishes settings, reading a previous issue and reviewing the outbound data", async () => {
  await walkthrough(
    "insights",
    [
      ".radar-modes",
      ".radar-source-count",
      "#radar-schedule",
      '[data-radar-tab="latest"]',
    ],
    ({ radar }) => (radar.panel = "settings"),
  );
  await walkthrough(
    "insights",
    [
      "#radar-unread",
      "#radar-open-profile",
      ".radar-reader .radar-feedback",
      "#discovery-toolbar .radar-tools > .radar-primary",
    ],
    ({ put }) => put(".radar-dates"),
  );
  await walkthrough(
    "insights",
    [".radar-preview strong", ".radar-preview-profile"],
    ({ put }) => put(".radar-preview"),
  );
});

test("Agent steps track the visible filters and a shorter tour recovers after redraw", async () => {
  await walkthrough(
    "activity",
    [".period-control", "#activity-type-filters", "#client-filter-field"],
    ({ ui }) => (ui.activeActor = () => "ai"),
  );
  const { click, find, redraw, put, controls } = await dashboard();
  const selector = "#agent-chart button.agent-row";
  const button = put(selector);
  let reveals = 0;
  button.scrollIntoView = () => {
    reveals++;
    button.box = rect(44, 420);
  };
  button.box = rect(44, 1200);
  click();
  for (let i = 0; i < 3; i++) click("next");
  assert.match(find("page-tour-message").textContent, /agent/i);
  assert.equal(find("page-tour-highlight").style.top, "420px");
  button.box = rect(44, 1200);
  redraw();
  assert.equal(reveals, 1);
  controls.delete(selector);
  redraw();
  assert.match(find("page-tour-progress").textContent, /3\s*\/\s*3/);
  click("next");
  assert.equal(find("page-tour"), undefined);
});
