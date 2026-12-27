const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { loadTS } = require("./helpers/sqlite.cjs");
const { guideURL } = require("../src/dashboard/page-help.mjs");
const { tables } = require("../src/dashboard/l10n.mjs").default;

const source = readFileSync("addon/content/preferences.xhtml", "utf8");
const tabs = ["personal", "status", "app", "ai", "developer"];

test("Zotero preferences offer shortcuts instead of editing the Flomo webhook", () => {
  assert.doesNotMatch(source, /flomo|webhook|\bpreference\s*=|<html:input\b/i);
  assert.match(source, /onPrefsEvent\('load'/);
  const rows = [
    ...source.matchAll(
      /data-zotracer-tab="([^"]+)"[^>]*>([\s\S]*?)<\/html:button>/g,
    ),
  ];
  assert.deepEqual(
    rows.map(([, tab]) => tab),
    tabs,
  );
  for (const [, tab, body] of rows) {
    assert.ok(body.includes(`data-l10n-id="pref-${tab}"`), tab);
    assert.ok(body.includes(`data-l10n-id="pref-${tab}-detail"`), tab);
  }
});

test("every native locale labels the shortcuts like the corresponding dashboard tabs", () => {
  const keys = [...source.matchAll(/data-l10n-id="([^"]+)"/g)].map(
    ([, key]) => key,
  );
  assert.ok(Object.keys(tables).length >= 8);
  for (const [locale, dashboard] of Object.entries(tables)) {
    const ftl = readFileSync(`addon/locale/${locale}/preferences.ftl`, "utf8");
    const messages = new Map(
      [...ftl.matchAll(/^([\w-]+) = (.+)$/gm)].map(([, key, value]) => [
        key,
        value,
      ]),
    );
    assert.deepEqual([...messages.keys()].sort(), [...keys].sort(), locale);
    for (const tab of tabs) {
      assert.equal(
        messages.get("pref-" + tab),
        dashboard["settings-tab-" + tab],
        locale + " " + tab,
      );
    }
    assert.equal(
      messages.get("pref-guide"),
      dashboard["page-manual-button"],
      locale,
    );
    assert.ok(messages.get("pref-homepage")?.trim(), locale);
    if (locale === "zh-CN") {
      assert.equal(messages.get("pref-homepage"), "插件主页");
      assert.equal(messages.get("pref-developer-detail"), "调试与初始化引导");
    }
  }
});

function fixture(main = {}) {
  const buttons = new Map();
  for (const [, kind, value] of source.matchAll(
    /<html:button\b[^>]*data-zotracer-(action|tab)="([^"]+)"/g,
  )) {
    const key = kind === "tab" ? "zotracerTab" : "zotracerAction";
    buttons.set(value, { dataset: { [key]: value } });
  }
  const pane = {
    querySelectorAll(selector) {
      assert.equal(selector, "button");
      return [...buttons.values()];
    },
  };
  const win = {
    document: {
      getElementById: (id) => (id === "zotracer-preferences" ? pane : null),
    },
  };
  const calls = [],
    urls = [],
    writes = [];
  const Zotero = {
    locale: "zh-CN",
    getMainWindow: () => main,
    launchURL: (url) => urls.push(url),
    Prefs: { set: (key) => writes.push(key), clear: (key) => writes.push(key) },
  };
  const manager = {
    openActivityLogWindow(host, request) {
      assert.equal(host, main || win);
      calls.push({ ...request });
    },
  };
  const { registerPrefsScripts } = loadTS("src/modules/preferenceScript.ts", {
    Zotero,
    __imports: { "./ui": { UIManager: { getInstance: () => manager } } },
  });
  registerPrefsScripts(win);
  return {
    calls,
    urls,
    writes,
    Zotero,
    click: (key) => buttons.get(key).onclick(),
  };
}

test("the native pane forwards all five destinations to the dashboard manager without changing settings", () => {
  const f = fixture();
  assert.deepEqual(f.calls, []);
  f.click("dashboard");
  for (const tab of tabs) f.click(tab);
  assert.deepEqual(f.calls, [
    {},
    ...tabs.map((settingsTab) => ({ view: "settings", settingsTab })),
  ]);
  assert.deepEqual(f.urls, []);
  assert.deepEqual(f.writes, []);
});

test("a missing main window falls back to the preferences window and help opens the matching guide", () => {
  const f = fixture(null);
  f.click("app");
  for (const locale of Object.keys(tables)) {
    f.Zotero.locale = locale;
    f.click("homepage");
    assert.equal(f.urls.at(-1), "https://zotracer.xiaojianjun.cn/");
    f.click("guide");
    assert.equal(f.urls.at(-1), guideURL("settings", null, locale));
  }
  f.click("repository");
  f.click("author");
  assert.deepEqual(f.urls.slice(-2), [
    "https://github.com/etShaw-zh/zotracer",
    "https://xiaojianjun.cn",
  ]);
  assert.deepEqual(f.calls, [{ view: "settings", settingsTab: "app" }]);
  assert.deepEqual(f.writes, []);
});
