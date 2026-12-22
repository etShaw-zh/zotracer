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
      "insights",
      "journal-radar",
      "journal-search",
      "journal-status",
      "journal-recommendations",
      "journal-details",
      "journal-subscribe",
      "journal-review",
      "journal-reset",
      "journal-refresh",
      "rankings",
      "milestones",
    ]) {
      assert.ok(messages["page-tour-" + key], locale + " needs " + key);
    }
    const hint = messages["page-tour-journal-recommendations"];
    assert.ok(hint.includes(messages["journal-recommended-only"]), locale);
    assert.ok(hint.includes(messages["settings-update-title"]), locale);
    assert.match(hint, /90/, locale);
    assert.ok(messages["journal-rule-unavailable"], locale);
  }
  assert.equal(tables["zh-CN"]["page-tour-button"], "页面引导");
  assert.equal(tables["en-US"]["page-tour-button"], "Page tour");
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
  put('[data-radar-tab="profile"]');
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
  click("next");
  click("next");
  assert.match(find("page-tour-message").textContent, /filter|range/i);
  click("exit");
  assert.equal(overlays.length, 0);
  assert.equal(observers.size, 0);
  assert.equal(ui.selectedClients.has("codex"), true);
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
  redraw();
  click("next");
  assert.match(find("page-tour-message").textContent, /profile/i);
  click("next");
  assert.match(find("page-tour-message").textContent, /local/i);
  const run = put(".radar-tools > .radar-primary");
  run.addEventListener("click", () =>
    assert.fail("must not generate a report"),
  );
  click("next");
  assert.match(find("page-tour-message").textContent, /generate/i);
  click("next");
  assert.equal(overlays.length, 0);
  click();
  radar.panel = "profile";
  ui.updatePageTour();
  assert.equal(overlays.length, 0);
  assert.equal(entry.hidden, false);
  assert.equal(observers.size, 0);
  assert.equal(ui.draft, draft);
  assert.equal(ui.draft.topic, "Research methods");
});

test("the journal tour explains subscription without changing filters, opening feeds or writing to Zotero", async () => {
  const { entry, put, click, find, overlays, redraw, controls } =
    await dashboard("journal-radar");
  assert.equal(entry.hidden, false);
  for (const id of [
    "#journal-domains",
    "#journal-search",
    "#journal-status",
    ".journal-only",
    "#journal-reset",
    "#journal-refresh",
    ".journal-summary",
    ".journal-actions",
    ".journal-subscribe",
    ".journal-manual",
  ]) {
    put(id).addEventListener("click", () =>
      assert.fail("unexpected action " + id),
    );
  }
  controls.get("#journal-domains").box = rect(145, 65);
  controls.get(".journal-only").box = rect(286, 132);
  controls.get(".journal-actions").box = rect(644, 270);
  controls.get(".journal-subscribe").box = rect(562, 270);
  controls.get(".journal-manual").box = rect(601, 270);
  click();
  assert.match(find("page-tour-message").textContent, /fields/i);
  assert.equal(find("page-tour-highlight").style.left, "145px");
  click("next");
  assert.match(find("page-tour-message").textContent, /status/i);
  click("next");
  assert.match(find("page-tour-progress").textContent, /3\s*\/\s*5/);
  assert.match(find("page-tour-message").textContent, /library.*90 days/i);
  assert.match(find("page-tour-message").textContent, /Settings.*Updates/);
  assert.equal(find("page-tour-highlight").style.left, "286px");
  click("next");
  assert.match(find("page-tour-message").textContent, /preview/i);
  assert.match(find("page-tour-message").textContent, /access/i);
  assert.match(find("page-tour-message").textContent, /withdrawn.*Zotero/i);
  click("next");
  assert.match(find("page-tour-message").textContent, /Subscribe in Zotero/);
  assert.match(find("page-tour-message").textContent, /manually/i);
  assert.equal(find("page-tour-highlight").style.left, "562px");
  controls.delete(".journal-subscribe");
  redraw();
  assert.equal(find("page-tour-highlight").style.left, "601px");
  controls.delete(".journal-manual");
  redraw();
  assert.match(find("page-tour-message").textContent, /recheck/i);
  assert.equal(find("page-tour-highlight").style.left, "644px");
  controls.delete(".journal-summary");
  controls.delete(".journal-actions");
  redraw();
  assert.match(find("page-tour-message").textContent, /refresh/i);
  click("back");
  assert.match(find("page-tour-message").textContent, /filters/i);
  click("next");
  click("next");
  assert.equal(overlays.length, 0);
});

test("switching page, entering a modal and closing the window remove all transient UI", async () => {
  const { ui, win, fire, click, overlays, controls, observers, entry, redraw } =
    await dashboard("rankings");
  click();
  assert.ok(overlays.length);
  ui.view = "settings";
  ui.updatePageTour();
  assert.equal(entry.hidden, true);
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
  assert.equal(find("page-tour-highlight").style.left, "412px");
});

test("the first digest tour explains finding journals and checking existing feeds without activating either", async () => {
  const { click, find, put, radar } = await dashboard("insights");
  radar.hasSources = false;
  const action = put(".radar-empty .radar-primary");
  action.box = rect(280, 340);
  action.addEventListener("click", () => assert.fail("unexpected navigation"));
  click();
  click("next");
  click("next");
  click("next");
  assert.match(find("page-tour-message").textContent, /Find journals/);
  assert.match(find("page-tour-message").textContent, /Check again/);
  assert.equal(find("page-tour-highlight").style.top, "340px");
});

test("tool tours teach filtering, inspection and scope without starting a scan or activating tracking", async () => {
  for (const view of ["connectors", "skills"]) {
    const { entry, click, find, ui, overlays } = await dashboard(view);
    assert.equal(entry.hidden, false);
    let tab = "mine";
    ui.toolTab = () => tab;
    ui.activateTools = () => assert.fail("unexpected activation");
    click();
    assert.match(find("page-tour-message").textContent, /Mine/);
    click("next");
    assert.match(find("page-tour-message").textContent, /agent/i);
    click("next");
    assert.match(
      find("page-tour-message").textContent,
      /scope|inspect|tracking/i,
    );
    tab = "discover";
    ui.updatePageTour();
    assert.equal(overlays.length, 0);
    click();
    assert.ok(overlays.length);
    click("next");
    click("next");
    assert.match(find("page-tour-message").textContent, /Return to Mine/i);
  }
});
