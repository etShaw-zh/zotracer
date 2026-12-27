const { test } = require("node:test");
const assert = require("node:assert/strict");

async function editor() {
  const { default: share } = await import("../src/dashboard/share.mjs");
  const { default: model } = await import("../src/dashboard/model.mjs");
  const elements = [];
  const images = [];
  const prefs = new Map();
  const document = { querySelector: () => null };
  function node(tag, className = "", textContent = "") {
    const element = {
      tag,
      className,
      textContent,
      dataset: {},
      children: [],
      classList: { toggle() {} },
      append(...items) {
        this.children.push(...items);
      },
      replaceChildren(...items) {
        this.children = items;
      },
      remove() {
        this.removed = true;
      },
      setAttribute(key, value) {
        this[key] = value;
      },
      focus() {
        document.activeElement = this;
      },
      addEventListener(event, callback) {
        this[event] = callback;
      },
    };
    if (tag === "canvas") {
      element.drawn = [];
      element.getContext = () =>
        new Proxy(
          {
            drawImage: (image) => element.drawn.push(image.src),
            measureText: (text) => ({ width: String(text).length * 9 }),
            createLinearGradient: () => ({ addColorStop() {} }),
            createRadialGradient: () => ({ addColorStop() {} }),
          },
          { get: (obj, k) => obj[k] ?? (() => {}) },
        );
    }
    elements.push(element);
    return element;
  }
  document.documentElement = node("html");
  const rows = [
    {
      articleId: 1,
      activityType: "open_file",
      timestamp: "2025-01-02 14:30:00",
    },
  ];
  const ui = {
    model,
    node,
    icon: node,
    byId: () => null,
    workspaceRows: () => rows,
    currentShareSelection: () => ({
      valid: true,
      periodLabel: "This week",
      rows,
    }),
    badgeArtUrl: (m) => m.id + ".png",
    createMedallion: (m) => node("span", "medallion", m.id),
  };
  share.attach(
    ui,
    {
      Prefs: {
        get: (key) => prefs.get(key),
        set: (key, value) => prefs.set(key, value),
      },
    },
    {
      document,
      Image: class {
        constructor() {
          images.push(this);
        }
      },
    },
  );
  const get = (key) =>
    elements.findLast(
      (el) => el.id === key || el.className.split(" ").includes(key),
    );
  const loadArt = async (pending) => {
    await new Promise((resolve) => setImmediate(resolve));
    images.splice(0).forEach((image) => image.onload());
    await pending;
  };
  return { ui, get, images, elements, prefs, document, loadArt };
}

test("share dialog waits for art before image export and ignores obsolete renders", async () => {
  const { ui, get, images } = await editor();
  const first = ui.openShareDialog();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(images.length > 0);
  assert.match(get("share-summary").textContent, / · 1 record$/);
  const original = get("share-save-png");
  assert.equal(original.disabled, true);
  assert.equal(get("share-copy-image").disabled, true);
  assert.equal(Boolean(get("share-copy-text").disabled), false);
  const firstImages = images.splice(0);
  ui.closeShareDialog();
  const second = ui.openShareDialog();
  await new Promise((resolve) => setImmediate(resolve));
  firstImages.forEach((image) => image.onload());
  await first;
  assert.equal(get("share-save-png").disabled, true);
  images.forEach((image) => image.onload());
  await second;
  assert.equal(get("share-save-png").disabled, false);
  assert.equal(get("share-copy-image").disabled, false);
});

test("agent icons follow the selected scope and require opt-in on each share", async () => {
  const { ui, get, loadArt, elements, prefs } = await editor();
  const rows = ["codex", "cursor", "proxy"].map((client, i) => ({
    client,
    activityType: "mcp_search",
    timestamp: "2025-01-02 14:30:0" + i,
    articleId: i + 1,
  }));
  ui.workspaceRows = () => rows;
  const open = async (selection) => {
    ui.currentShareSelection = () => ({ valid: true, rows: selection });
    await loadArt(ui.openShareDialog());
    return get("share-show-agent-icons");
  };
  const switchScope = (scope) =>
    elements.findLast((el) => el.dataset.shareScope === scope).click();
  const icons = () =>
    get("share-canvas")
      .drawn.splice(0)
      .filter((url) => url.endsWith(".svg"));
  const base = "chrome://zotracer/content/icons/clients/";
  const toggle = await open(rows.slice(1));
  assert.ok(toggle);
  assert.equal(toggle.checked, false);
  assert.deepEqual(icons(), []);
  toggle.checked = true;
  toggle.change();
  assert.deepEqual(icons(), [base + "codex.svg", base + "cursor.svg"]);
  switchScope("current");
  assert.deepEqual(icons(), [base + "cursor.svg"]);
  toggle.checked = false;
  toggle.change();
  assert.deepEqual(icons(), []);
  toggle.checked = true;
  toggle.change();
  assert.deepEqual(icons(), [base + "cursor.svg"]);
  ui.closeShareDialog();
  const fresh = await open(rows.slice(2));
  assert.equal(fresh.checked, false);
  assert.deepEqual(icons(), []);
  const label = elements.find((el) => el.children.includes(fresh));
  assert.ok(!label.hidden);
  fresh.checked = true;
  fresh.change();
  assert.deepEqual(icons(), [base + "codex.svg", base + "cursor.svg"]);
  switchScope("current");
  assert.equal(label.hidden, true);
  assert.deepEqual(icons(), []);
  assert.equal(prefs.size, 0);
});

test("badge and report shares omit the agent icon control", async () => {
  const { ui, get, loadArt } = await editor();
  const badge = ui.model.milestones(ui.workspaceRows())[0];
  await loadArt(ui.openBadgeShareDialog(badge));
  assert.equal(get("share-show-agent-icons"), undefined);
  ui.closeShareDialog();
  await ui.openReportShareDialog({ kind: "month" });
  assert.equal(get("share-show-agent-icons"), undefined);
});

test("share preview returns to the editor with Escape, and shows chosen badges before automatic ones", async () => {
  const { ui, get, loadArt, elements, prefs, document } = await editor();
  await loadArt(ui.openShareDialog());
  const frame = get("share-preview-frame");
  const backdrop = get("share-backdrop");
  const escape = () =>
    backdrop.keydown({
      key: "Escape",
      preventDefault() {},
      stopPropagation() {},
    });
  frame.click();
  assert.equal(get("share-controls").hidden, true);
  escape();
  assert.equal(get("share-controls").hidden, false);
  assert.equal(document.activeElement, frame);
  assert.equal(get("share-include-collection").checked, false);
  const badges = get("share-badge-strip");
  assert.equal(badges.children.length, 6);
  get("share-badge-edit").click();
  const last = elements.findLast(
    (el) => el.tag === "button" && el.dataset.badgeId,
  );
  last.click();
  assert.equal(badges.children[0].dataset.badgeId, last.dataset.badgeId);
  assert.equal(badges.children.length, 6);
  assert.match(get("share-badge-meta").textContent, /1.*5/);
  assert.equal([...prefs.values()][0], JSON.stringify([last.dataset.badgeId]));
  get("share-badge-reset").click();
  assert.equal([...prefs.values()][0], "[]");
  escape();
  assert.ok(backdrop.removed);
});

test("redrawing a signature, style, or badge reuses only the current dialog's statistics", async () => {
  const { ui, get, loadArt, elements } = await editor();
  const original = ui.model;
  let summaries = 0;
  ui.model = {
    ...original,
    summarize(...args) {
      summaries++;
      return original.summarize(...args);
    },
  };
  await loadArt(ui.openShareDialog());
  const input = get("share-display-name");
  input.value = "Test";
  input.input();
  elements.find((el) => el.dataset.shareStyle === "forest").click();
  get("share-badge-edit").click();
  elements.find((el) => el.tag === "button" && el.dataset.badgeId).click();
  assert.equal(summaries, 1);
  for (const scope of ["current", "all", "current"])
    elements.find((el) => el.dataset.shareScope === scope).click();
  assert.equal(summaries, 2);
  ui.closeShareDialog();
  await ui.openShareDialog();
  assert.equal(summaries, 3);
});
