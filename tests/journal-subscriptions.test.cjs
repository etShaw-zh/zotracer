const { structuredClone } = globalThis;
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { parse } = require("yaml");
const { loadTS } = require("./helpers/sqlite.cjs");
const fixture = parse(
  readFileSync("registry/fixtures/journals/example-education.yaml", "utf8"),
);
const [online, issue] = fixture.sources;
const id = online.sourceId,
  url = online.adaptedUrl;
const alias = online.aliases[0];
const next = () => new Promise((resolve) => setImmediate(resolve));
function setup() {
  const journal = structuredClone(fixture);
  const events = [],
    feeds = new Map();
  const state = {
    journal,
    events,
    feeds,
    reads: 0,
    saves: 0,
    updates: 0,
    selection: null,
    stopped: false,
  };
  class Feed {
    constructor({ name, url }) {
      Object.assign(this, { name, url });
    }
    async saveTx() {
      state.saves++;
      if (state.save) return state.save(this);
      state.insert(this);
    }
    async updateFeed() {
      state.updates++;
      if (state.update) return state.update(this);
      this.lastCheckError = null;
    }
  }
  state.insert = (feed, key = 41) => {
    feed.libraryID = key;
    feeds.set(key, feed);
    return feed;
  };
  state.add = (url, key = 41) =>
    state.insert(new Feed({ name: "Local name", url }), key);
  const tree = {
    getRowIndexByID: (key) => (key === "F1" ? 3 : false),
    isContainerOpen: () => false,
    toggleOpenState: (n) => events.push("expand " + n),
    selectLibrary: (n) => {
      events.push("open " + n);
      return true;
    },
  };
  const host = (state.host = {
    isMac: true,
    version: "10.0.11",
    Feed,
    Libraries: {
      getAll: () =>
        Array.from(feeds.keys(), (libraryID) => ({
          libraryID,
          libraryType: "feed",
        })),
    },
    Feeds: {
      getAll: () => Array.from(feeds.values()),
      get: (n) => feeds.get(n),
    },
    getMainWindow: () => ({
      Zotero_Tabs: { select: (key) => events.push(key) },
      ZoteroPane: { collectionsView: tree },
      focus: () => events.push("focus"),
    }),
  });
  const cache = new Map();
  const load = (name) =>
    loadTS("src/modules/" + name + ".ts", { Zotero: host, URL }, cache);
  const { createJournalSubscriptions } = load("journalSubscriptions");
  const { readSubscriptionSources } = load("subscriptions");
  const registry = {
    snapshot: async (kind) => {
      assert.equal(kind, "journals");
      return {
        origin: "bundled",
        revision: "1",
        checkedAt: null,
        entries: [structuredClone(journal)],
      };
    },
  };
  state.directory = load("journalSources").createJournalSources(registry);
  state.service = createJournalSubscriptions(registry, {
    async read() {
      state.reads++;
      if (state.read) return state.read(state.reads);
      return readSubscriptionSources();
    },
    stopped: () => state.stopped,
    selectedFeedIds: async () => state.selection,
    timeoutMs: 100,
  });
  state.submit = () => state.service.subscribe(id, url);
  return state;
}

test("two windows and a double click share one native save, refresh and change notification", async () => {
  const s = setup();
  let changes = 0;
  const off = s.service.onChange(() => changes++);
  const results = await Promise.all([s.submit(), s.submit(), s.submit()]);
  for (const result of results) {
    assert.equal(result.libraryId, 41);
    assert.equal(result.status, "created");
    assert.equal(result.selection, "all");
  }
  assert.equal(s.feeds.get(41).name, fixture.title);
  assert.equal(s.feeds.get(41).url, url);
  assert.equal(s.saves, 1);
  assert.equal(s.updates, 1);
  assert.equal(changes, 1);
  off();
  assert.equal((await s.submit()).status, "existing");
  assert.equal(s.saves, 1);
  assert.equal(s.updates, 1);
  s.feeds.clear();
  s.selection = [12];
  assert.equal((await s.submit()).selection, "excluded");
  assert.deepEqual(s.selection, [12]);
  assert.equal(changes, 1);
});

test("official, adapted and equivalent feeds are reused without migration, including a concurrent external save", async () => {
  for (const existing of [online.officialUrl, url, alias]) {
    const s = setup();
    s.add(existing);
    assert.equal((await s.submit()).status, "existing");
    assert.equal(s.saves + s.updates, 0);
    assert.equal(s.feeds.get(41).url, existing);
  }
  const s = setup();
  s.read = (n) => ({
    sources: n === 1 ? [] : [{ libraryId: 71, url: alias, name: "Other" }],
    issues: [],
  });
  assert.equal((await s.submit()).libraryId, 71);
  assert.equal(s.saves, 0);
});

test("incomplete or conflicting commit-time evidence never authorizes a save", async () => {
  for (const invalid of [
    () => ({ sources: [], issues: ["private diagnostic"] }),
    () => ({
      sources: [{ libraryId: 2, name: "Mystery", url: "" }],
      issues: [],
    }),
    () => ({
      sources: [{ libraryId: 2, name: "Mystery", url: "broken" }],
      issues: [],
    }),
    () => ({
      sources: [
        { libraryId: 2, name: fixture.title, url: "https://private.test" },
      ],
      issues: [],
    }),
    () => {
      throw Error("private diagnostic");
    },
    (s) => {
      s.journal.sources[1].aliases = [alias];
      return { sources: [], issues: [] };
    },
  ]) {
    const s = setup();
    s.read = (n) => (n === 1 ? { sources: [], issues: [] } : invalid(s));
    const result = await s.submit();
    assert.equal(result.status, "unknown");
    assert.doesNotMatch(JSON.stringify(result), /private|Mystery/);
    assert.equal(s.saves, 0);
  }
});

test("only the current preferred, verified public address may be created", async () => {
  for (const raw of [
    "http://journal.test/feed",
    "https://127.0.0.1/feed",
    "https://journal.test/?token=abc",
    "https://me:x@journal.test/",
    "file:///tmp/secret",
  ]) {
    const s = setup();
    s.journal.sources[0].adaptedUrl = raw;
    assert.equal((await s.service.subscribe(id, raw)).status, "unavailable");
    assert.equal(s.saves, 0);
  }
  for (const mutate of [
    (source) => (source.status = "withdrawn"),
    (source) => (source.status = "deprecated"),
    (source) => (source.preferred = "official"),
    (source) => delete source.verification.adapted,
    (source) => (source.adaptedUrl = "https://changed.test/rss"),
  ]) {
    const s = setup();
    s.read = (n) => {
      if (n === 2) mutate(s.journal.sources[0]);
      return { sources: [], issues: [] };
    };
    assert.equal((await s.submit()).status, "unavailable");
    assert.equal(s.saves, 0);
  }
});

test("stable macOS Zotero 11 rechecks legacy URLs and retries the same native feed", async () => {
  for (const version of ["11.0", "11.0.1", "11.1"]) {
    const s = setup();
    s.host.version = version;
    assert.equal(s.service.supported(), true);
    assert.equal(s.service.unsupportedReason(), undefined);
    s.update = () => {
      throw Error("network");
    };
    const added = await s.submit();
    assert.equal(added.status, "refresh-failed");
    s.update = undefined;
    const retry = await s.service.retry(id, added.libraryId);
    assert.equal(retry.status, "refreshed");
    assert.equal(retry.libraryId, added.libraryId);
    assert.equal(s.saves, 1);
    assert.equal(s.updates, 2);
    s.feeds.get(added.libraryId).url = alias;
    assert.equal((await s.submit()).status, "existing");
    assert.equal(s.saves, 1);
  }
});

test("unverified native versions, missing write APIs and shutdown fall back safely", async () => {
  for (const [fault, reason] of [
    [{ version: "10.0.12" }, "version"],
    [{ version: "11.0-beta.1" }, "version"],
    [{ version: "12.0" }, "version"],
    [{ version: "11.0", isMac: false }, "platform"],
    [{ version: "11.0", Feed: undefined }, "api"],
    [{ Feeds: { getAll: () => [] } }, "api"],
    [{ closing: true }, "stopped"],
  ]) {
    const s = setup();
    Object.assign(s.host, fault);
    assert.equal(s.service.supported(), false);
    assert.equal(s.service.unsupportedReason(), reason);
    assert.equal((await s.submit()).status, "unsupported");
    assert.equal(s.saves, 0);
  }
  const s = setup();
  s.read = () => {
    s.stopped = true;
    return { sources: [], issues: [] };
  };
  await s.submit();
  assert.equal(s.saves, 0);
});

test("save exceptions, missing readback and permission failures produce distinguishable sanitized outcomes", async () => {
  const s = setup();
  s.save = () => {
    throw Error("private: denied");
  };
  assert.equal((await s.submit()).status, "failed");
  s.save = () => {};
  assert.equal((await s.submit()).status, "unknown");
  const revision = s.service.pendingRevision();
  assert.equal(
    (await s.directory.read()).filter().rows[0].status,
    "unsubscribed",
  );
  s.service.acknowledge(id, revision);
  s.save = (feed) => {
    s.insert(feed);
    throw Error("private: late error");
  };
  const saved = await s.submit();
  assert.equal(saved.libraryId, 41);
  assert.equal(saved.status, "created");
  assert.doesNotMatch(JSON.stringify(saved), /private/);
  assert.equal(s.updates, 1);
});

test("a still pending save times out safely and remains locked until native settlement", async () => {
  const s = setup();
  let release;
  s.save = (feed) =>
    new Promise((resolve) => {
      release = () => {
        s.insert(feed);
        resolve();
      };
    });
  assert.equal((await s.submit()).status, "unknown");
  const second = s.submit();
  await next();
  assert.equal(s.saves, 1);
  release();
  await second;
  await next();
  assert.equal((await s.submit()).status, "existing");
  assert.equal(s.saves, 1);
});

test("timeout after a real save rechecks native metadata before returning", async () => {
  const s = setup();
  let release;
  s.save = (feed) =>
    new Promise((resolve) => {
      s.insert(feed);
      release = resolve;
    });
  const result = await s.submit();
  assert.equal(result.libraryId, 41);
  assert.equal(result.status, "existing");
  release();
  await next();
  assert.equal(s.saves, 1);
});

test("a 503 or thrown refresh failure retains the feed and retry only refreshes the verified native ID", async () => {
  for (const throws of [false, true]) {
    const s = setup();
    s.update = (feed) => {
      feed.lastCheckError = "HTTP 503";
      if (throws) throw Error("private");
    };
    const r = await s.submit();
    assert.equal(r.status, "refresh-failed");
    assert.equal(r.libraryId, 41);
    assert.equal((await s.service.retry(id, 99)).status, "unknown");
    s.update = undefined;
    const results = await Promise.all([
      s.service.retry(id, 41),
      s.service.retry(id, 41),
    ]);
    assert.equal(results[0].status, "refreshed");
    assert.equal(s.updates, 2);
    assert.equal(s.saves, 1);
    s.feeds.get(41).url = "https://elsewhere.test/renamed";
    await s.service.retry(id, 41);
    assert.equal(s.updates, 2);
    assert.equal((await s.service.open(id, 41)).status, "unknown");
    assert.deepEqual(s.events, []);
  }
});

test("view expands the Feeds parent and opens only the matching library without writing", async () => {
  const s = setup();
  s.add(issue.officialUrl);
  assert.equal((await s.service.open(issue.sourceId, 41)).status, "opened");
  assert(s.events.includes("zotero-pane"));
  assert(s.events.includes("expand 3"));
  assert(s.events.includes("open 41"));
  assert(s.events.includes("focus"));
  assert.equal(s.saves + s.updates, 0);
});

test("a rejected update without a native error still offers retry until the next native check", async () => {
  const s = setup();
  s.update = () => {
    throw Error("private");
  };
  const failed = async () =>
    (await s.directory.read()).filter().rows[0].matches[0].updateFailed;
  assert.equal((await s.submit()).status, "refresh-failed");
  assert.equal(await failed(), true);
  s.feeds.get(41).lastCheck = "2026-12-22 12:00:00";
  assert.equal(await failed(), false);
  assert.equal((await s.service.retry(id, 41)).status, "refresh-failed");
  assert.equal(await failed(), true);
  s.update = undefined;
  assert.equal((await s.service.retry(id, 41)).status, "refreshed");
  assert.equal(await failed(), false);
  assert.equal(s.saves, 1);
});

test("another identical native save winning the race never refreshes a foreign feed", async () => {
  const s = setup();
  s.save = () => {
    s.add(alias);
    throw Error("duplicate");
  };
  assert.equal((await s.submit()).status, "existing");
  assert.equal(s.saves, 1);
  assert.equal(s.updates, 0);
  assert.equal(s.feeds.get(41).url, alias);
});

test("the verified feed can still be opened when unrelated native metadata is incomplete", async () => {
  const s = setup();
  s.add(url);
  s.add("", 42);
  assert.equal((await s.service.open(id, 41)).status, "opened");
  assert.equal(s.saves + s.updates, 0);
});

test("two distinct ranges in a journal never share a save", async () => {
  const s = setup();
  s.save = (feed) => s.insert(feed, 41 + s.feeds.size);
  const result = await Promise.all([
    s.submit(),
    s.service.subscribe(issue.sourceId, issue.officialUrl),
  ]);
  assert.deepEqual(
    result.map((x) => x.status),
    ["created", "created"],
  );
  assert.equal(s.saves, 2);
  assert.equal(s.updates, 2);
});

test("concurrent retries of different variants refresh each selected library once", async () => {
  const s = setup();
  s.add(url, 41).lastCheckError = "failed";
  s.add(online.officialUrl, 42).lastCheckError = "failed";
  const results = await Promise.all(
    [41, 42, 41].map((key) => s.service.retry(id, key)),
  );
  assert.deepEqual(
    results.map((r) => r.libraryId),
    [41, 42, 41],
  );
  assert.equal(s.updates, 2);
  assert.equal(s.saves, 0);
});

test("reads that do not return cannot hang a submission or trigger a deferred write", async () => {
  const s = setup();
  let release;
  s.read = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const result = await Promise.race([
    s.submit(),
    new Promise((resolve) =>
      setTimeout(() => resolve({ status: "hung" }), 280),
    ),
  ]);
  release({ sources: [], issues: [] });
  await next();
  assert.equal(result.status, "unknown");
  assert.equal(s.saves, 0);
});

test("the shared pending view reveals only source IDs and keeps uncertain saves out of recommendations until checked", async () => {
  const s = setup();
  let finish;
  const seen = [];
  let changes = 0;
  s.service.onChange(() => changes++);
  const off = s.service.onPending(() =>
    seen.push([...s.service.pendingSources()]),
  );
  s.save = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const saving = s.submit();
  await next();
  assert.deepEqual(seen, [[id]]);
  s.service.acknowledge(id);
  assert.deepEqual([...s.service.pendingSources()], [id]);
  finish();
  assert.equal((await saving).status, "unknown");
  assert.deepEqual([...s.service.pendingSources()], [id]);
  assert.equal(changes, 1);
  s.service.acknowledge(id);
  assert.equal(changes, 2);
  assert.deepEqual([...s.service.pendingSources()], []);
  off();
  s.save = undefined;
  assert.equal((await s.submit()).status, "created");
  assert.deepEqual([...s.service.pendingSources()], []);
  assert.deepEqual(seen, [[id]]);
});

test("a second window cannot overtake a slow first inspection and save an unconfirmed source twice", async () => {
  const s = setup();
  const gate = Promise.withResolvers();
  const empty = { sources: [], issues: [] };
  s.read = (n) => (n === 1 ? gate.promise : empty);
  s.save = () => {};
  const seen = [];
  s.service.onPending(() => seen.push([...s.service.pendingSources()]));
  const first = s.submit();
  const immediately = [...s.service.pendingSources()];
  const second = s.submit();
  await next();
  const savedBeforeCheck = s.saves;
  gate.resolve(empty);
  const outcomes = await Promise.all([first, second]);
  assert.equal(s.saves, 1);
  assert.equal(savedBeforeCheck, 0);
  assert.deepEqual(immediately, [id]);
  assert.deepEqual(seen, [[id]]);
  assert.deepEqual(
    outcomes.map((r) => r.status),
    ["unknown", "unknown"],
  );
});

test("a stale subscribe button cannot create a second feed while a settled save still lacks readback", async () => {
  const s = setup();
  s.save = () => {};
  assert.equal((await s.submit()).status, "unknown");
  s.save = undefined;
  const stale = await s.submit();
  assert.equal(s.saves, 1);
  assert.equal(stale.status, "unknown");
  assert.deepEqual([...s.service.pendingSources()], [id]);
  assert.equal(s.updates, 0);
});

test("a recheck started before native settlement cannot release a newer unconfirmed save", async () => {
  const s = setup();
  const gate = Promise.withResolvers();
  s.save = () => gate.promise;
  const before = s.service.pendingRevision();
  const first = s.submit();
  await next();
  const during = s.service.pendingRevision();
  gate.resolve();
  assert.equal((await first).status, "unknown");
  s.service.acknowledge(id, before);
  s.service.acknowledge(id, during);
  assert.deepEqual([...s.service.pendingSources()], [id]);
  s.save = () => {};
  assert.equal(
    (await s.service.subscribe(issue.sourceId, issue.officialUrl)).status,
    "unknown",
  );
  const current = s.service.pendingRevision();
  s.service.acknowledge(id, current);
  s.service.acknowledge(issue.sourceId, current);
  assert.deepEqual([...s.service.pendingSources()], []);
});

test("preflight failures release the shared reservation and tell every window without claiming a native save", async () => {
  for (const failAt of [1, 2]) {
    const s = setup();
    let changes = 0;
    s.service.onChange(() => changes++);
    s.read = (n) => ({
      sources: [],
      issues: n === failAt ? ["unknown metadata"] : [],
    });
    assert.equal((await s.submit()).status, "unknown");
    assert.deepEqual([...s.service.pendingSources()], []);
    assert.equal(s.saves, 0);
    assert.equal(changes, 1);
    s.read = undefined;
    assert.equal((await s.submit()).status, "created");
  }
});

test("two windows share a retry even when the first native lookup stalls", async () => {
  const s = setup();
  s.add(url).lastCheckError = "refresh error";
  const gate = Promise.withResolvers();
  const metadata = {
    sources: [{ libraryId: 41, url, name: "Local name" }],
    issues: [],
  };
  s.read = (n) => (n === 1 ? gate.promise : metadata);
  const first = s.service.retry(id, 41);
  const second = s.service.retry(id, 41);
  await next();
  gate.resolve(metadata);
  const outcomes = await Promise.all([first, second]);
  assert.equal(s.updates, 1);
  assert.deepEqual(
    outcomes.map((r) => r.status),
    ["refreshed", "refreshed"],
  );
  assert.equal(s.saves, 0);
  assert.deepEqual([...s.service.pendingSources()], []);
});

test("a stale subscribe preflight cannot swallow a retry for an existing native variant", async () => {
  const s = setup();
  s.add(online.officialUrl, 42);
  s.add(url, 41).lastCheckError = "refresh error";
  const gate = Promise.withResolvers();
  const metadata = {
    sources: [
      { libraryId: 42, url: online.officialUrl, name: "Official" },
      { libraryId: 41, url, name: "Local name" },
    ],
    issues: [],
  };
  s.read = (n) => (n === 1 ? gate.promise : metadata);
  const stale = s.submit();
  const retry = s.service.retry(id, 41);
  await next();
  gate.resolve(metadata);
  const results = await Promise.all([stale, retry]);
  assert.deepEqual(
    results.map((r) => [r.status, r.libraryId]),
    [
      ["existing", 42],
      ["refreshed", 41],
    ],
  );
  assert.equal(s.saves, 0);
  assert.equal(s.updates, 1);
});
