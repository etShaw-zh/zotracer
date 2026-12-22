const { test, before } = require("node:test");
let l10n;
before(async () => {
  l10n = (await import("../src/dashboard/l10n.mjs")).default;
});
const assert = require("node:assert/strict");
const fs = require("node:fs");

// Every directory under addon/locale that ships a dashboard catalog.
const LOCALES = fs
  .readdirSync("addon/locale")
  .filter((locale) => fs.existsSync(`addon/locale/${locale}/dashboard.ftl`))
  .sort();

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

test("Chinese dashboard navigation uses short labels and keeps reports under milestones", () => {
  const zh = messages("zh-CN");
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const labels = [
    ...xhtml.matchAll(/class="nav-label"\s+data-l10n-id="([^"]+)"/g),
  ].map((m) => zh.get(m[1]));
  assert.ok(labels.length >= 10);
  assert.equal(zh.get("nav-milestones"), "里程碑");
  assert.deepEqual(
    labels.filter((label) => !/^[\u4e00-\u9fff]{3,4}$/.test(label)),
    ["技能"],
  );
  assert.ok(xhtml.includes('id="nav-new-recap"'));
  assert.ok(!xhtml.includes('data-view="reports"'));
});

test("the Activity section uses the same localized names on the rail and on each page", () => {
  const keys = ["nav-caption-workspace", "nav-overview", "nav-activity"];
  for (const locale of LOCALES) {
    const table = messages(locale);
    const labels = keys.map((key) => table.get(key));
    if (locale === "zh-CN")
      assert.deepEqual(labels, ["活动", "活动概览", "活动明细"]);
    if (locale === "en-US")
      assert.deepEqual(labels, [
        "ACTIVITY",
        "Activity Overview",
        "Activity Details",
      ]);
    assert.equal(table.get("view-overview-title"), labels[1]);
    assert.equal(table.get("view-activity-title"), labels[2]);
    assert.ok(table.get("page-manual-button"));
    assert.ok(table.get("page-tour-button"));
    if (!["en-US", "zh-CN"].includes(locale))
      assert.match(table.get("page-manual-button"), /EN/);
  }
});

test("Tools navigation uses short Chinese labels or MCP and Skill", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    assert.deepEqual(
      [table.get("nav-connectors"), table.get("nav-skills")],
      locale === "zh-CN" ? ["连接器", "技能"] : ["MCP", "Skill"],
      locale,
    );
  }
});

test("the AI research control, category, filter and call types are localized together", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    const label = table.get("mcp-tab");
    assert.ok(label, locale);
    assert.equal(table.get("category-ai"), label, locale);
    assert.equal(table.get("filter-type-ai"), label, locale);
    assert.ok(table.get("mcp-source"), locale);
    for (const key of [
      "filter-clients-label",
      "filter-clients-more",
      "filter-clients-more-title",
      "filter-colors-short",
    ]) {
      assert.ok(table.get(key), locale + " missing " + key);
    }
    assert.deepEqual(
      placeholders(table.get("focus-clients")),
      ["clients"],
      locale,
    );
    for (const actor of ["all", "human", "ai"]) {
      assert.ok(table.get("actor-" + actor), locale);
      assert.ok(table.get("actor-" + actor + "-title"), locale);
    }
    for (const action of [
      "search",
      "metadata",
      "fulltext",
      "pages",
      "annotations",
      "notes",
      "write",
    ]) {
      assert.ok(table.get("mcp-" + action), locale + " missing " + action);
    }
  }
});

test("the video dialog includes its actions and music controls in every locale", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    for (const key of [
      "private",
      "encode",
      "film-info",
      "music-video",
      "music-audible",
      "music-silent",
    ]) {
      assert.ok(table.get("recap-" + key), locale + " missing " + key);
    }
    assert.notEqual(
      table.get("recap-music-audible"),
      table.get("recap-music-silent"),
    );
  }
});

test("journal recommendations have localized filters, reasons and fallback states", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    for (const key of [
      "settings-journal-recommendations",
      "settings-journal-recommendations-description",
      "journal-recommended-only",
      "journal-recommended",
      "journal-no-recommendations",
      "journal-recommendations-unsubscribed",
      "journal-clear-recommended",
      "journal-recommendations-empty",
      "journal-recommendations-error",
      "journal-recommendations-disabled",
    ]) {
      assert.ok(table.get(key), locale + " missing " + key);
    }
    const reason = table.get("journal-reason");
    assert.deepEqual(placeholders(reason), ["collected", "read"], locale);
    assert.match(reason, /90/, locale);
  }
});

test("the embedded fallback mirrors the en-US dashboard locale", () => {
  const en = messages("en-US");
  assert.deepEqual(Object.keys(l10n.fallback).sort(), [...en.keys()].sort());
  for (const [id, value] of en)
    assert.equal(l10n.fallback[id], value, `fallback mismatch for ${id}`);
});

test("every shipped locale has an embedded table that mirrors its catalog", () => {
  assert.ok(LOCALES.includes("en-US"));
  assert.deepEqual(Object.keys(l10n.tables).sort(), LOCALES);
  for (const locale of LOCALES) {
    const source = messages(locale);
    const table = l10n.tables[locale];
    assert.deepEqual(
      Object.keys(table).sort(),
      [...source.keys()].sort(),
      `${locale} embedded key set`,
    );
    for (const [id, value] of source)
      assert.equal(table[id], value, `${locale} mismatch for ${id}`);
  }
});

for (const locale of LOCALES.filter((name) => name !== "en-US"))
  test(`${locale} defines every en-US dashboard message with the same placeholders`, () => {
    const en = messages("en-US"),
      other = messages(locale);
    assert.deepEqual([...other.keys()].sort(), [...en.keys()].sort());
    for (const [id, value] of en)
      assert.deepEqual(
        placeholders(other.get(id)),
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

for (const locale of LOCALES)
  test(`an interface language override replaces Fluent and the app locale (${locale})`, () => {
    const previous = globalThis.Zotero;
    try {
      globalThis.Zotero = {
        locale: "en-US",
        Prefs: {
          get: (key) => (key === l10n.languagePref ? locale : undefined),
        },
      };
      assert.equal(l10n.overrideLanguage(), locale);
      assert.equal(l10n.locale(), locale);
      assert.equal(
        l10n.t("nav-settings"),
        messages(locale).get("nav-settings"),
      );
      globalThis.Zotero = { locale: "en-US", Prefs: { get: () => "auto" } };
      assert.equal(l10n.overrideLanguage(), null);
      assert.equal(l10n.t("nav-settings"), "Settings");
    } finally {
      if (previous === undefined) delete globalThis.Zotero;
      else globalThis.Zotero = previous;
    }
  });

test("an unknown language override falls back to following Zotero", () => {
  const previous = globalThis.Zotero;
  try {
    globalThis.Zotero = {
      locale: "en-US",
      Prefs: { get: () => "xx-XX" },
    };
    assert.equal(l10n.overrideLanguage(), null);
    assert.equal(l10n.t("nav-settings"), "Settings");
  } finally {
    if (previous === undefined) delete globalThis.Zotero;
    else globalThis.Zotero = previous;
  }
});

for (const locale of LOCALES)
  test(`applyMarkup repaints leaf text and attributes under an override (${locale})`, () => {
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
    const expected = messages(locale).get("nav-settings");
    try {
      globalThis.Zotero = {
        Prefs: {
          get: (key) => (key === l10n.languagePref ? locale : undefined),
        },
      };
      l10n.applyMarkup(doc);
      assert.equal(leaf.textContent, expected);
      assert.equal(container.textContent, "keep");
      assert.equal(labelled.attributes["aria-label"], expected);
      assert.equal(rootAttrs.lang, locale);
      assert.equal(
        docElement.dataset.locale,
        locale.toLowerCase().startsWith("zh") ? "zh" : "en",
      );
    } finally {
      if (previous === undefined) delete globalThis.Zotero;
      else globalThis.Zotero = previous;
    }
  });

test("t() interpolates arguments and falls back to the message id", () => {
  assert.equal(l10n.t("subs-page", { page: 2, pages: 5 }), "Page 2 of 5");
  assert.equal(l10n.t("does-not-exist"), "does-not-exist");
});

test("local inventory, privacy, tracking and tool tours are translated together", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    assert.doesNotMatch(table.get("view-connectors-title"), /[（(]/);
    for (const key of [
      "tools-mine",
      "tools-discover",
      "tools-agent",
      "tools-rescan",
      "tools-range",
      "tools-pending",
      "tools-excluded",
      "tools-restore",
      "tools-scope",
      "tools-tracking",
      "tools-configured",
      "tools-no-catalog",
      "page-tour-connectors",
      "page-tour-skills",
      "page-tour-tools-filter",
    ])
      assert.ok(table.get(key), locale + " " + key);
  }
});

test("tool catalogs distinguish unavailable snapshots, empty results and recommendation statuses", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    const labels = new Set();
    for (const key of [
      "tools-no-catalog",
      "tools-unavailable",
      "tools-empty-catalog",
      "tools-degraded",
      "tools-deprecated",
      "tools-withdrawn",
      "tools-affected",
    ]) {
      const label = table.get(key);
      assert.ok(label, locale + " " + key);
      assert.ok(!labels.has(label), locale + " ambiguous " + key);
      labels.add(label);
    }
    assert.ok(
      table.get("tools-unavailable").includes(table.get("tools-mine")),
      locale,
    );
  }
});

test("skill evidence separates plugin status, matching files and pending review in every language", () => {
  for (const locale of LOCALES) {
    const table = messages(locale);
    const states = ["enabled", "disabled", "unknown"].map((state) =>
      table.get("tools-plugin-" + state),
    );
    assert.ok(states.every(Boolean), locale + " missing plugin status");
    assert.equal(new Set(states).size, states.length, locale);
    for (const key of ["tools-duplicate", "tools-duplicate-note"])
      assert.match(table.get(key), /SKILL\.md/, locale + " " + key);
    assert.deepEqual(
      placeholders(table.get("tools-pending-hint")),
      ["count"],
      locale,
    );
    assert.ok(
      table.get("tools-no-skills").includes(table.get("tools-range")),
      locale,
    );
  }
});
