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
  ["insights", "latest", "radar"],
  ["insights", "profile", "radar-profile"],
  ["insights", "settings", "radar-settings"],
  ["journal-radar", null, "journal-radar"],
  ["connectors", null, "connectors"],
  ["skills", null, "skills"],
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
  ui.view = "insights";
  ui.panel = "profile";
  ui.draft = "PRIVATE";
  await click();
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

test("the tool chapters use the current tracking and skill management controls", () => {
  const { readFileSync } = require("node:fs");
  const { renderGuideBody } = require("../site/scripts/guide.mjs");
  for (const [locale, file] of [
    ["en-US", "doc/guide.md"],
    ["zh-CN", "doc/guide-zhCN.md"],
  ]) {
    const { body } = renderGuideBody(readFileSync(file, "utf8"));
    const labels = l10n.tables[locale];
    for (const [view, keys] of [
      ["connectors", ["tools-configured", "tools-tracking", "mcp-connect"]],
      [
        "skills",
        ["tools-range", "tools-include", "tools-exclude", "tools-restore"],
      ],
    ]) {
      const section = body.split('id="' + view + '"')[1].split("<h2")[0];
      for (const key of ["tools-mine", "tools-rescan", ...keys])
        assert.ok(
          section.includes(labels[key]),
          file + " #" + view + " missing " + key,
        );
    }
  }
});
