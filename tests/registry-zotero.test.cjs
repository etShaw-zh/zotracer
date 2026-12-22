const test = require("node:test");
const assert = require("node:assert/strict");

test("the pilot refuses a normal home, data directory, profile or missing marker before creating feeds", async () => {
  const { verifyIsolation } = await import(
    "../scripts/registry/pilot-probe.mjs"
  );
  const root = "/private/tmp/zotracer-pilot-ABC123";
  const expected = { root, marker: "one-run" };
  const paths = {
    profile: root + "/profile",
    nativeProfile: root + "/profile",
    data: root + "/data",
    forced: root + "/data",
    home: root + "/home",
    marker: expected.marker,
  };
  assert.doesNotThrow(() => verifyIsolation(expected, paths));
  for (const key of Object.keys(paths)) {
    assert.throws(
      () => verifyIsolation(expected, { ...paths, [key]: "ordinary" }),
      /isolation/,
    );
  }
  assert.throws(
    () => verifyIsolation({ ...expected, root: "/Users/person" }, paths),
    /isolation/,
  );
});

test("feed replay requires the same GUID to native item mapping and detects duplicate URLs", async () => {
  const { compareRefreshes } = await import(
    "../scripts/registry/pilot-probe.mjs"
  );
  const a = { id: 1, guid: "one", url: "https://publisher.example/papers/1" };
  const b = { id: 2, guid: "two", url: "https://publisher.example/papers/2" };
  assert.deepEqual(compareRefreshes([a, b], [b, a]), {
    stableIds: true,
    deduplicated: true,
  });
  for (const second of [
    [],
    [a],
    [a, { ...b, id: 3 }],
    [a, { ...b, guid: "three" }],
    [a, b, { ...b, id: 3, guid: "three" }],
  ]) {
    assert.equal(compareRefreshes([a, b], second).stableIds, false);
  }
  assert.equal(compareRefreshes([], []).stableIds, false);
  for (const other of [
    { ...b, url: a.url },
    { ...b, guid: a.guid },
    { ...b, id: a.id },
  ]) {
    assert.equal(compareRefreshes([a, other], [other, a]).deduplicated, false);
  }
});

test("coverage excludes empty or placeholder values even if Zotero returned a string", async () => {
  const { coverage } = await import("../scripts/registry/pilot-probe.mjs");
  assert.deepEqual(
    coverage(
      [
        { abstract: "null", authors: [] },
        { abstract: " ", authors: ["A"] },
        { abstract: "Actual abstract", authors: ["A", "B"] },
        {},
      ],
      ["abstract", "authors"],
    ),
    { abstract: 1, authors: 2 },
  );
});

test("matching placeholder titles in Zotero and Radar still fail admission", async () => {
  const { sameTitlesAndLinks } = await import(
    "../scripts/registry/pilot-probe.mjs"
  );
  const paper = {
    key: "K",
    title: "Useful paper",
    url: "https://publisher.example/article",
  };
  assert.equal(sameTitlesAndLinks([paper], [paper]), true);
  for (const title of ["", "  ", "null", " NULL "]) {
    const bad = { ...paper, title };
    assert.equal(sameTitlesAndLinks([bad], [bad]), false);
  }
  assert.equal(
    sameTitlesAndLinks(
      [paper],
      [{ ...paper, url: "https://publisher.example/other" }],
    ),
    false,
  );
  assert.equal(sameTitlesAndLinks([], []), false);
});
