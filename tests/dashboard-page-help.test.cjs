const assert = require("node:assert/strict");
const { test } = require("node:test");
const { guideURL, attach } = require("../src/dashboard/page-help.mjs");
const l10n = require("../src/dashboard/l10n.mjs").default;

const base = "https://zotracer.xiaojianjun.cn/guide";
const routes = [
  ["overview", null, "overview"],
  ["activity", null, "activity"],
  ["rankings", null, "rankings"],
  ["milestones", null, "milestones"],
  ["reports", null, "reports"],
  ["profile", null, "radar-profile"],
  ["insights", "latest", "radar"],
  ["insights", "profile", "radar-profile"],
  ["insights", "settings", "radar-settings"],
  ["connectors", null, "connectors"],
  ["feedback", null, "feedback"],
  ["share", null, "share"],
  ["settings", "personal", "settings-general"],
  ["settings", "status", "settings-status"],
  ["settings", "app", "settings-data"],
  ["settings", "ai", "settings-ai"],
  ["settings", "developer", "settings-advanced"],
];

test("each dashboard route uses a fixed bilingual guide fragment", () => {
  for (const [view, tab, id] of routes) {
    for (const locale of Object.keys(l10n.tables)) {
      const file = locale === "zh-CN" ? "-zh.html" : ".html";
      assert.equal(guideURL(view, tab, locale), base + file + "#" + id);
    }
  }
});

test("absent or untrusted sections fall back to the parent without including user data", () => {
  const secret = "?item=PRIVATE&path=/Users/me";
  assert.equal(
    guideURL("insights", secret, "zh-Hans"),
    base + "-zh.html#radar",
  );
  assert.equal(
    guideURL("settings", "constructor", "fr-FR"),
    base + ".html#settings",
  );
  assert.equal(guideURL(secret, "ai", "en-GB"), base + ".html#dashboard");
  assert.equal(guideURL("skills", null, "en-US"), base + ".html#dashboard");
});

function dashboard(launchURL, dialogs = {}) {
  let click,
    bound = 0;
  const button = {
    addEventListener(event, handler) {
      assert.equal(event, "click");
      click = handler;
    },
  };
  const ui = {
    view: "activity",
    byId: (id) => (id === "page-manual-button" ? button : null),
    bind() {
      bound++;
    },
    radarTab() {
      return this.panel;
    },
    currentSettingsTab() {
      return this.panel;
    },
  };
  attach(ui, { launchURL }, dialogs);
  ui.bind();
  assert.equal(bound, 1);
  assert.equal(typeof click, "function");
  return { click, ui };
}

test("the guide follows the current subpage when clicked and leaves the draft untouched", async (t) => {
  t.mock.method(l10n, "locale", () => "zh-CN");
  const urls = [];
  const { ui, click } = dashboard((url) => urls.push(url));
  assert.deepEqual(urls, []);
  ui.view = "profile";
  ui.draft = "PRIVATE";
  await click();
  ui.view = "insights";
  ui.panel = "settings";
  await click();
  ui.view = "settings";
  ui.panel = "ai";
  await click();
  assert.equal(ui.draft, "PRIVATE");
  assert.equal(ui.view, "settings");
  assert.deepEqual(urls, [
    base + "-zh.html#radar-profile",
    base + "-zh.html#radar-settings",
    base + "-zh.html#settings-ai",
  ]);
});

test("failed browser launch offers a copy, cancellation preserves clipboard contents", async (t) => {
  t.mock.method(l10n, "locale", () => "en-US");
  const copies = [];
  let accepted = false;
  const { click } = dashboard(
    async () => {
      throw new Error("PRIVATE");
    },
    {
      confirm(message) {
        assert.match(message, /copy/i);
        assert.doesNotMatch(message, /PRIVATE/);
        return accepted;
      },
      navigator: { clipboard: { writeText: (value) => copies.push(value) } },
    },
  );
  await click();
  assert.deepEqual(copies, []);
  accepted = true;
  await click();
  assert.deepEqual(copies, [base + ".html#activity"]);
});

test("the link is selectable when neither launch nor clipboard is available", async (t) => {
  t.mock.method(l10n, "locale", () => "en-US");
  const prompts = [];
  const { click } = dashboard(() => false, {
    confirm: () => true,
    prompt: (message, value) => prompts.push(value),
  });
  await click();
  assert.deepEqual(prompts, [base + ".html#activity"]);
});

test("dialog help opens its own chapter and never includes a draft or the underlying page", async (t) => {
  t.mock.method(l10n, "locale", () => "zh-CN");
  const urls = [];
  const { ui } = dashboard((url) => urls.push(url));
  ui.node = () => ({
    append() {},
    setAttribute(k, v) {
      this[k] = v;
    },
    addEventListener(k, handler) {
      this[k] = handler;
    },
  });
  ui.icon = (name) => name;
  ui.draft = "PRIVATE";
  for (const view of ["share", "milestones", "reports", "feedback"]) {
    const button = ui.dialogGuide(view);
    assert.ok(button["aria-label"]);
    await button.click();
    assert.equal(urls.at(-1), base + "-zh.html#" + view);
  }
  assert.equal(ui.draft, "PRIVATE");
  assert.equal(ui.view, "activity");
});
