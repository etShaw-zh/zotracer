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
  assert.ok(labels.length >= 9);
  assert.equal(zh.get("nav-milestones"), "里程碑");
  assert.deepEqual(
    labels.filter((label) => !/^[\u4e00-\u9fff]{3,4}$/.test(label)),
    [],
  );
  assert.ok(xhtml.includes('id="nav-new-recap"'));
  assert.ok(!xhtml.includes('data-view="reports"'));
});

test("sidebar keeps three groups and an icon-only Share button with a localized name and hint", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const sidebar = xhtml.slice(
    xhtml.indexOf("<html:aside"),
    xhtml.indexOf("</html:aside>"),
  );
  assert.deepEqual(
    [...sidebar.matchAll(/data-l10n-id="nav-caption-([\w-]+)"/g)].map(
      (match) => match[1],
    ),
    ["workspace", "discovery", "tools"],
  );
  assert.doesNotMatch(
    sidebar,
    /sidebar-tagline|github-link|github-stars|sidebar-star/,
  );
  const share = sidebar.match(
    /id="share-dashboard"([^>]*)>([\s\S]*?)<\/html:button/,
  );
  assert.ok(share);
  assert.match(share[1], /data-l10n-aria-label="share-button-aria"/);
  assert.match(share[1], /data-l10n-title="share-button-aria"/);
  assert.match(share[2], /data-icon="shareCard"/);
  assert.equal(share[2].replace(/<[^>]+>/g, "").trim(), "");
  for (const locale of LOCALES) {
    assert.ok(messages(locale).get("share-button-aria")?.trim(), locale);
  }
});

test("English sidebar markup matches the localized labels before Fluent loads", () => {
  const en = messages("en-US");
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const labels = new Map(
    [
      ...xhtml.matchAll(
        /class="nav-label"\s+data-l10n-id="([^"]+)"\s*>([^<]+)</g,
      ),
    ].map(([, key, text]) => [key, text.trim()]),
  );
  for (const key of ["nav-overview", "nav-activity", "nav-skills"])
    assert.equal(labels.get(key), en.get(key), key);
});

test("the Activity section keeps full page titles with shorter English navigation", () => {
  const keys = ["nav-caption-workspace", "nav-overview", "nav-activity"];
  for (const locale of LOCALES) {
    const table = messages(locale);
    const labels = keys.map((key) => table.get(key));
    if (locale === "zh-CN")
      assert.deepEqual(labels, ["活动", "活动概览", "活动明细"]);
    if (locale === "en-US") {
      assert.deepEqual(labels, ["ACTIVITY", "Overview", "Details"]);
      assert.equal(table.get("view-overview-title"), "Activity Overview");
      assert.equal(table.get("view-activity-title"), "Activity Details");
    } else {
      assert.equal(table.get("view-overview-title"), labels[1]);
      assert.equal(table.get("view-activity-title"), labels[2]);
    }
    assert.ok(table.get("page-manual-button"));
    assert.ok(table.get("page-tour-button"));
    if (!["en-US", "zh-CN"].includes(locale))
      assert.match(table.get("page-manual-button"), /EN/);
  }
});

test("Explore and Academic Skills use the current navigation labels", () => {
  assert.equal(l10n.zh["nav-caption-discovery"], "探索");
  assert.equal(l10n.fallback["nav-caption-discovery"], "EXPLORE");
  assert.equal(l10n.zh["nav-skills"], "学术技能");
  assert.equal(l10n.fallback["nav-skills"], "Skills");
  assert.equal(l10n.fallback["view-skills-title"], "Academic Skills");
  for (const locale of LOCALES) {
    const table = messages(locale);
    assert.equal(
      table.get("nav-skills"),
      locale === "en-US" ? "Skills" : table.get("view-skills-title"),
      locale,
    );
    assert.equal(
      table.get("nav-connectors"),
      locale === "zh-CN" ? "连接器" : "MCP",
      locale,
    );
  }
});

test("Connectors has no Beta badge or Beta label in the sidebar or page title", () => {
  const xhtml = fs.readFileSync("addon/content/activityLog.xhtml", "utf8");
  const connector = xhtml.match(
    /<html:button\b[^>]*data-view="connectors"[^>]*>[\s\S]*?<\/html:button\s*>/,
  )[0];
  assert.match(connector, /aria-label="MCP"/);
  assert.match(connector, /title="MCP"/);
  assert.doesNotMatch(connector, /beta|β/i);
  assert.equal(l10n.zh["view-connectors-title"], "连接器");
  assert.equal(l10n.fallback["view-connectors-title"], "Connectors");
  for (const table of Object.values(l10n.tables)) {
    assert.doesNotMatch(table["view-connectors-title"], /[()（）]|beta/i);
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
