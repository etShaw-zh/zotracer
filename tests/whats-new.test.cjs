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

test("release notes are concise and fall back to English", () => {
  const zh = releaseNotesFor("2.1.0", "zh-CN");
  assert.equal(zh.items.length, 5);
  assert.match(zh.items[0], /记录小结/);
  const fr = releaseNotesFor("2.1.0", "fr-FR");
  assert.equal(fr.items.length, 5);
  assert.equal(hasReleaseNotes("2.0.8"), true);
  assert.equal(hasReleaseNotes("9.9.9"), false);
  assert.ok(releaseNotesVersions().includes("2.1.0"));
  assert.equal(releaseNotesVersions().at(-1), "2.0.3");
  assert.equal(releaseNotesFor("9.9.9", "zh-CN"), null);
  const telemetry = releaseNotesFor("2.0.8", "zh-CN").items.find(
    (item) => typeof item === "object",
  );
  assert.match(telemetry.text, /评估同步功能/);
  assert.equal(
    telemetry.link.href,
    "https://github.com/etShaw-zh/zotracer/issues/49",
  );
});

test("the package version has a current, concise release-note entry", () => {
  const versions = releaseNotesVersions();
  assert.equal(
    versions[0],
    pkg.version,
    "release notes must put the package version first",
  );
  for (const locale of ["zh-CN", "en-US"]) {
    const notes = RELEASE_NOTES[pkg.version]?.[locale];
    assert.ok(notes, `${pkg.version} needs ${locale} release notes`);
    assert.ok(notes.items.length > 0, "current release notes cannot be empty");
    assert.ok(
      notes.items.length <= 5,
      "keep the current release notes to at most five user-facing points",
    );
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
