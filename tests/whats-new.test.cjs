const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const pkg = require("../package.json");
const { prepareWhatsNew, takeWhatsNew } = loadTS("src/modules/whatsNew.ts");
const {
  RELEASE_NOTES,
  releaseNotesFor,
  hasReleaseNotes,
  releaseNotesVersions,
} = require("../src/dashboard/release-notes.mjs");

function prefs(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getPref: (key) => values.get(key),
    setPref: (key, value) => values.set(key, value),
  };
}

test("a fresh install is seeded without showing the update notice", () => {
  const store = prefs();
  prepareWhatsNew("2.1.0", store);
  assert.equal(
    store.values.get("extensions.zotero.zotracer.whatsNew.lastRunVersion"),
    "2.1.0",
  );
  assert.equal(
    store.values.get("extensions.zotero.zotracer.whatsNew.seenVersion"),
    "2.1.0",
  );
  assert.equal(takeWhatsNew("2.1.0", store), false);
});

test("the first release with notes still reaches an existing install", () => {
  const store = prefs();
  prepareWhatsNew("2.1.0", store, true);
  assert.equal(takeWhatsNew("2.1.0", store), true);
  assert.equal(takeWhatsNew("2.1.0", store), false);
});

test("an upgrade shows the notice exactly once", () => {
  const store = prefs({
    "extensions.zotero.zotracer.whatsNew.lastRunVersion": "2.0.8",
    "extensions.zotero.zotracer.whatsNew.seenVersion": "2.0.8",
  });
  prepareWhatsNew("2.1.0", store);
  assert.equal(takeWhatsNew("2.1.0", store), true);
  assert.equal(takeWhatsNew("2.1.0", store), false);
});

test("versions without notes never show the notice", () => {
  const store = prefs({
    "extensions.zotero.zotracer.whatsNew.lastRunVersion": "2.0.8",
    "extensions.zotero.zotracer.whatsNew.seenVersion": "2.0.8",
  });
  prepareWhatsNew("9.9.9", store);
  assert.equal(takeWhatsNew("9.9.9", store), false);
});

test("each release pairs short headings with details in both languages", () => {
  for (const version of releaseNotesVersions()) {
    const notes = RELEASE_NOTES[version];
    assert.equal(notes["zh-CN"].items.length, notes["en-US"].items.length);
    for (const locale of ["zh-CN", "en-US"]) {
      const items = notes[locale].items;
      assert.ok(items.length >= 1 && items.length <= 5, version);
      for (const { title, text } of items) {
        assert.ok(title?.trim(), `${version} ${locale} needs a heading`);
        assert.ok(text?.trim(), `${version} ${locale} needs a description`);
      }
    }
  }
});

test("release notes fall back to English and retain the telemetry link", () => {
  const zh = releaseNotesFor("2.1.0", "zh-CN");
  assert.equal(zh.items.length, 5);
  assert.match(zh.items[0].title, /记录小结/);
  const fr = releaseNotesFor("2.1.0", "fr-FR");
  assert.equal(fr, RELEASE_NOTES["2.1.0"]["en-US"]);
  assert.equal(hasReleaseNotes("2.0.8"), true);
  assert.equal(hasReleaseNotes("9.9.9"), false);
  assert.ok(releaseNotesVersions().includes("2.1.0"));
  assert.equal(releaseNotesVersions().at(-1), "2.0.3");
  assert.equal(releaseNotesFor("9.9.9", "zh-CN"), null);
  const telemetry = releaseNotesFor("2.0.8", "zh-CN").items.find(
    (item) => item.link,
  );
  assert.match(telemetry.text, /默认关闭/);
  assert.match(telemetry.text, /评估同步功能/);
  assert.equal(
    telemetry.link.href,
    "https://github.com/etShaw-zh/zotracer/issues/49",
  );
});

test("GitHub lists each dashboard update on one line in both languages", () => {
  const { formatReleaseNotes } = require("../scripts/release-notes.mjs");
  const markdown = formatReleaseNotes(pkg.version);
  const lines = markdown.split("\n").filter((line) => line.startsWith("- "));
  const items = ["zh-CN", "en-US"].flatMap(
    (locale) => RELEASE_NOTES[pkg.version][locale].items,
  );
  assert.equal(lines.length, items.length);
  items.forEach(({ title, text }, index) => {
    assert.ok(lines[index].includes(title));
    assert.ok(lines[index].includes(text));
  });
  assert.throws(() => formatReleaseNotes("9.9.9"), /9\.9\.9/);
});

test("the current release appears first in both languages", () => {
  const versions = releaseNotesVersions();
  assert.equal(
    versions[0],
    pkg.version,
    "release notes must put the package version first",
  );
  for (const locale of ["zh-CN", "en-US"]) {
    const notes = RELEASE_NOTES[pkg.version]?.[locale];
    assert.ok(notes, `${pkg.version} needs ${locale} release notes`);
  }
});

for (const previous of releaseNotesVersions().slice(1)) {
  test(`an upgrade from ${previous} shows the current notes once`, () => {
    const store = prefs();
    prepareWhatsNew(previous, store);
    assert.equal(prepareWhatsNew(pkg.version, store), true);
    assert.equal(takeWhatsNew(pkg.version, store), true);
    assert.equal(prepareWhatsNew(pkg.version, store), false);
    assert.equal(takeWhatsNew(pkg.version, store), false);
  });
}

test("inbox release alerts only fire on upgrades with notes", () => {
  const store = prefs();
  assert.equal(prepareWhatsNew("2.0.8", store), false);
  assert.equal(prepareWhatsNew("2.1.0", store), true);
  assert.equal(prepareWhatsNew("2.1.0", store), false);
  assert.equal(prepareWhatsNew("2.0.8", store), false);
  assert.equal(prepareWhatsNew("9.0.0", store), false);
});
