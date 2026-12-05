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

test("t() interpolates arguments and falls back to the message id", () => {
  assert.equal(l10n.t("subs-page", { page: 2, pages: 5 }), "Page 2 of 5");
  assert.equal(l10n.t("does-not-exist"), "does-not-exist");
});
