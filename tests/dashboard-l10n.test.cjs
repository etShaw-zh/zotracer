const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const l10n = require("../addon/content/dashboard-l10n.js");

function messages(locale) {
  const source = fs.readFileSync(
    `addon/locale/${locale}/dashboard.ftl`,
    "utf8",
  );
  const entries = new Map();
  for (const line of source.split("\n")) {
    const match = /^([a-z0-9-]+) = (.*)$/.exec(line);
    if (match) entries.set(match[1], match[2]);
  }
  return entries;
}
const placeholders = (value) =>
  [...String(value).matchAll(/\{\s*\$([a-zA-Z0-9_]+)\s*\}/g)]
    .map((match) => match[1])
    .sort();

test("embedded fallback mirrors the en-US dashboard locale", () => {
  const en = messages("en-US");
  assert.deepEqual(Object.keys(l10n.fallback).sort(), [...en.keys()].sort());
  for (const [id, value] of en)
    assert.equal(l10n.fallback[id], value, `fallback mismatch for ${id}`);
});

test("zh-CN defines every en-US dashboard message with the same placeholders", () => {
  const en = messages("en-US"),
    zh = messages("zh-CN");
  assert.deepEqual([...zh.keys()].sort(), [...en.keys()].sort());
  for (const [id, value] of en)
    assert.deepEqual(
      placeholders(zh.get(id)),
      placeholders(value),
      `placeholder mismatch for ${id}`,
    );
});

test("every dashboard markup localization key exists", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const en = messages("en-US");
  const ids = [
    ...xhtml.matchAll(/data-l10n-id="([^"]+)"/g),
    ...xhtml.matchAll(/data-l10n-(?:aria-label|title|placeholder)="([^"]+)"/g),
  ].map((match) => match[1]);
  assert.ok(ids.length > 80);
  for (const id of ids) assert.ok(en.has(id), `unknown localization key ${id}`);
  const args = ids.filter((id) => placeholders(en.get(id)).length);
  assert.deepEqual(args, [], "markup keys must not require arguments");
});

test("the embedded zh-CN table mirrors the zh-CN dashboard locale", () => {
  const zh = messages("zh-CN");
  assert.deepEqual(Object.keys(l10n.zh).sort(), [...zh.keys()].sort());
  for (const [id, value] of zh)
    assert.equal(l10n.zh[id], value, `zh-CN mismatch for ${id}`);
});

test("an interface language override replaces Fluent and the app locale", () => {
  const previous = globalThis.Zotero;
  try {
    globalThis.Zotero = {
      locale: "en-US",
      Prefs: {
        get: (key) => (key === l10n.languagePref ? "zh-CN" : undefined),
      },
    };
    assert.equal(l10n.overrideLanguage(), "zh-CN");
    assert.equal(l10n.locale(), "zh-CN");
    assert.equal(l10n.t("nav-settings"), "偏好设置");
    globalThis.Zotero = { locale: "en-US", Prefs: { get: () => "auto" } };
    assert.equal(l10n.overrideLanguage(), null);
    assert.equal(l10n.t("nav-settings"), "Settings");
  } finally {
    if (previous === undefined) delete globalThis.Zotero;
    else globalThis.Zotero = previous;
  }
});

test("applyMarkup repaints leaf text and attributes under an override", () => {
  const previous = globalThis.Zotero;
  const leaf = {
    children: [],
    dataset: { l10nId: "zotracer-nav-settings" },
    textContent: "Settings",
  };
  const container = {
    children: [{}],
    dataset: { l10nId: "zotracer-view-settings-title" },
    textContent: "keep",
  };
  const labelled = {
    children: [],
    dataset: {},
    attributes: {},
    getAttribute: () => "zotracer-nav-settings",
    setAttribute(key, value) {
      this.attributes[key] = value;
    },
  };
  const rootAttrs = {};
  const docElement = {
    dataset: {},
    setAttribute(key, value) {
      rootAttrs[key] = value;
    },
  };
  const doc = {
    documentElement: docElement,
    l10n: null,
    querySelectorAll: (selector) =>
      selector === "[data-l10n-id]"
        ? [leaf, container]
        : selector === "[data-l10n-aria-label]"
          ? [labelled]
          : [],
  };
  try {
    globalThis.Zotero = {
      Prefs: {
        get: (key) => (key === l10n.languagePref ? "zh-CN" : undefined),
      },
    };
    l10n.applyMarkup(doc);
    assert.equal(leaf.textContent, "偏好设置");
    assert.equal(container.textContent, "keep");
    assert.equal(labelled.attributes["aria-label"], "偏好设置");
    assert.equal(rootAttrs.lang, "zh-CN");
    assert.equal(docElement.dataset.locale, "zh");
  } finally {
    if (previous === undefined) delete globalThis.Zotero;
    else globalThis.Zotero = previous;
  }
});

test("t() interpolates arguments and falls back to the message id", () => {
  assert.equal(l10n.t("subs-page", { page: 2, pages: 5 }), "Page 2 of 5");
  assert.equal(l10n.t("does-not-exist"), "does-not-exist");
});
