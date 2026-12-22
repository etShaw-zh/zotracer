const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { posix } = require("node:path");
const { runInNewContext } = require("node:vm");
const { buildSync } = require("esbuild");
const {
  Response,
  ReadableStream,
  AbortController,
  TextEncoder,
  TextDecoder,
  crypto,
  structuredClone,
} = globalThis;
const { sources, springerReplay } = require("../services/feeds/sources.mjs");
const {
  createLocalFeedCache,
} = require("../src/modules/feeds/localFeedCache.ts");
const rule = require("../registry/adapters/frontiers-rss.json");
const springerRule = require("../registry/adapters/springer-rss.json");
const xml = readFileSync("services/feeds/fixtures/frontiers.xml", "utf8");
const hour = 3600_000;
const opts = { cancelled: () => false };
function bind(source = sources[0], template = rule) {
  return {
    source,
    rule: template,
    adapterId: template.id,
    version: template.version,
  };
}
function client(files = new Map()) {
  const env = {
    files,
    calls: 0,
    now: Date.UTC(2026, 11, 25),
    async reply() {
      return { xml };
    },
    create() {
      return createLocalFeedCache({
        now: () => env.now,
        digest: async (text) => createHash("sha256").update(text).digest("hex"),
        read: async (id) => files.get(id),
        async write(id, text, active) {
          env.beforeMove?.();
          if (active()) files.set(id, text);
        },
        async download(binding) {
          env.calls++;
          return env.reply(binding);
        },
        stop() {
          env.stopped = true;
        },
      });
    },
  };
  env.cache = env.create();
  return env;
}

test("native bytes avoid the network, and snapshots persist normalized fields only", async () => {
  const env = client();
  assert.equal((await env.cache.status(bind())).state, "unchecked");
  const fresh = await env.cache.read(bind(), { ...opts, xml });
  assert.equal(fresh.state, "fresh");
  assert.equal(fresh.feed.items[0].doi, "10.3389/fcomp.2026.example");
  assert.equal(fresh.verifiedAt, env.now);
  fresh.feed.items[0].title = "tampered";
  const [record] = env.files.values();
  assert.doesNotMatch(
    record,
    /<rss|<item>|channel|CDATA|<description|journalCode/,
  );
  assert.equal((await env.create().status(bind())).state, "fresh");
  env.now += hour - 1;
  assert.notEqual(
    (await env.cache.read(bind(), opts)).feed.items[0].title,
    "tampered",
  );
  assert.equal(env.calls, 0);
  env.now++;
  const verified = await env.cache.read(bind(), opts);
  assert.equal(env.calls, 1);
  assert.equal(verified.verifiedAt, env.now);
  assert.equal((await env.create().status(bind())).verifiedAt, env.now);
});

test("exact source and rule isolate snapshots, damaged content and clock rollback fail closed", async () => {
  const env = client();
  await env.cache.read(bind(), opts);
  for (const binding of [
    bind(sources[1]),
    bind(sources[0], { ...rule, version: 2 }),
    bind({ ...sources[0], journal: "A new journal" }),
    bind(sources[0], { ...rule, fields: { date: rule.fields.date } }),
  ])
    assert.equal((await env.create().status(binding)).state, "unchecked");
  assert.equal((await client().cache.status(bind())).state, "unchecked");
  env.now--;
  assert.equal((await env.create().status(bind())).state, "unchecked");
  env.now++;
  const [[key, record]] = env.files;
  for (const text of [record.replace("Alex Chen", "Sam Smith"), "bad"]) {
    env.files.set(key, text);
    assert.equal((await env.create().status(bind())).state, "unchecked");
  }
  assert.equal(env.calls, 1);
});

test("a failed first fetch persists backoff, honors Retry-After, and recovers", async () => {
  const env = client();
  env.reply = async () => ({ error: "limited", wait: 300_000 });
  const unavailable = await env.cache.read(bind(), opts);
  assert.equal(unavailable.state, "failed");
  assert.equal(unavailable.error, "limited");
  assert.equal(unavailable.retryAt, env.now + 300_000);
  env.now += 299_999;
  assert.equal(
    (await env.create().read(bind(), { ...opts, retry: true })).state,
    "failed",
  );
  assert.equal(env.calls, 1);
  env.now++;
  env.reply = async () => ({ xml: "<rss/>" });
  const invalid = await env.cache.read(bind(), opts);
  assert.equal(invalid.error, "format");
  assert.equal(invalid.retryAt, env.now + 120_000);
  env.now += 120_000;
  env.reply = async () => ({ xml });
  const good = await env.cache.read(bind(), opts);
  assert.equal(good.state, "fresh");
  assert.equal(good.error, undefined);
  assert.equal(good.retryAt, undefined);
});

test("failed refreshes never replace good fields or extend their 24-hour lifetime", async () => {
  const env = client();
  const good = await env.cache.read(bind(), opts);
  env.now += hour;
  env.reply = async () => {
    throw Error("secret");
  };
  const stale = await env.cache.read(bind(), opts);
  assert.equal(stale.state, "stale");
  assert.equal(stale.error, "network");
  assert.equal(stale.verifiedAt, good.verifiedAt);
  assert.equal(stale.checkedAt, env.now);
  assert.doesNotMatch(JSON.stringify([...env.files]), /secret/);
  env.now += 23 * hour - 1;
  env.reply = async () => ({ xml: "broken" });
  const last = await env.create().read(bind(), opts);
  assert.equal(last.error, "format");
  assert.deepEqual(last.feed, good.feed);
  env.now++;
  const expired = await env.create().read(bind(), opts);
  assert.equal(expired.state, "failed");
  assert.equal(expired.feed, undefined);
  assert.equal(env.calls, 3);
});

test("one cancelled consumer does not suppress another; losing all consumers drops the response", async () => {
  for (const all of [false, true]) {
    const env = client();
    const gate = Promise.withResolvers();
    env.reply = () => gate.promise;
    let cancelled = false;
    const one = env.cache.read(bind(), { cancelled: () => cancelled });
    const two = env.cache.read(bind(), { cancelled: () => all && cancelled });
    await new Promise(setImmediate);
    assert.equal(env.calls, 1);
    cancelled = true;
    gate.resolve({ xml });
    assert.equal((await one).feed, undefined);
    assert.equal((await two).state, all ? "unchecked" : "fresh");
    assert.equal(env.files.size, all ? 0 : 1);
  }
});

test("concurrent downloads are bounded and shutdown abandons queued and pending work", async () => {
  const env = client();
  const gate = Promise.withResolvers();
  env.reply = () => gate.promise;
  const work = [
    ...sources.map((s) => bind(s)),
    bind(springerReplay, springerRule),
  ].map((b) => env.cache.read(b, opts));
  await new Promise(setImmediate);
  assert.equal(env.calls, 4);
  env.cache.stop();
  gate.resolve({ xml });
  for (const item of await Promise.all(work))
    assert.equal(item.feed, undefined);
  assert.ok(env.stopped);
  assert.equal(env.calls, 4);
  assert.equal(env.files.size, 0);
});

test("changing the reviewed rule while a response is pending discards the obsolete batch", async () => {
  const env = client();
  const old = bind();
  const next = bind(sources[0], { ...rule, version: 2 });
  const blocked = Promise.withResolvers();
  env.reply = async (b) => (b.version === 1 ? blocked.promise : { xml });
  const first = env.cache.read(old, opts);
  await new Promise(setImmediate);
  assert.equal((await env.cache.read(next, opts)).feed.version, 2);
  blocked.resolve({ xml });
  assert.equal((await first).state, "unchecked");
  assert.equal((await env.create().status(next)).feed.version, 2);
  assert.equal((await env.create().status(old)).feed, undefined);
});

test("manual retry can recheck a fresh snapshot, but does not bypass cooldown", async () => {
  const env = client();
  const valid = await env.cache.read(bind(), opts);
  env.now += 1;
  env.reply = async () => ({ error: "limited", wait: 1e9 });
  const failed = await env.cache.read(bind(), { ...opts, retry: true });
  assert.deepEqual(failed.feed, valid.feed);
  assert.equal(failed.state, "stale");
  assert.equal(failed.retryAt, env.now + 24 * hour);
  await env.cache.read(bind(), { ...opts, retry: true });
  assert.equal(env.calls, 2);
  const native = await env.cache.read(bind(), { ...opts, xml });
  assert.equal(native.state, "fresh");
  assert.equal(native.verifiedAt, env.now);
  assert.equal(env.calls, 2);
});

test("detaching all requesters while a read-only status observer is active does not authorize a write", async () => {
  const env = client();
  let cancelled = false,
    status;
  env.beforeMove = () => {
    cancelled = true;
    status = env.cache.status(bind());
  };
  await env.cache.read(bind(), { cancelled: () => cancelled });
  await status;
  assert.equal(env.files.size, 0);
});

const browser = buildSync({
  entryPoints: ["src/modules/feeds/localFeedPlatform.ts"],
  bundle: true,
  format: "iife",
  globalName: "Plugin",
  platform: "browser",
  target: "firefox115",
  write: false,
}).outputFiles[0].text;
function sandbox() {
  const files = new Map();
  const requests = [];
  const win = {
    crypto,
    TextDecoder,
    TextEncoder,
    AbortController,
    PathUtils: posix,
    async fetch(url, options) {
      requests.push({ url, options });
      return new Response(xml);
    },
    IOUtils: {
      exists: async (p) => files.has(p),
      stat: async (p) => ({ type: "regular", size: files.get(p).length }),
      readUTF8: async (p) => files.get(p),
      makeDirectory: async () => {},
      createUniqueFile: async (dir) => dir + "/temp",
      writeUTF8: async (p, s) => files.set(p, s),
      move: async (p, to) => {
        files.set(to, files.get(p));
        files.delete(p);
      },
      remove: async (p) => files.delete(p),
    },
  };
  const Zotero = {
    getMainWindow: () => win,
    File: { pathToFile: () => ({ exists: () => false }) },
  };
  const Components = {
    classes: {
      "@mozilla.org/file/directory_service;1": {
        getService: () => ({ get: () => ({ path: "/profile" }) }),
      },
    },
    interfaces: {},
  };
  let timeout;
  const { createLocalFeedPlatform } = runInNewContext(browser + "\nPlugin", {
    Zotero,
    Components,
    setTimeout(fn, ms) {
      assert.equal(ms, 10_000);
      timeout = fn;
    },
    clearTimeout() {},
  });
  return {
    api: createLocalFeedPlatform(),
    requests,
    files,
    win,
    timeout: () => timeout(),
  };
}

test("the privileged downloader accepts only exact validated publisher routes and sends no credentials", async () => {
  const { api, requests } = sandbox();
  for (const url of [
    "https://127.0.0.1/rss",
    "https://link.springer.com/other",
    "https://user@www.frontiersin.org/rss",
    sources[0].url + "?token=private",
    "http://www.frontiersin.org/rss",
  ]) {
    assert.equal(
      (await api.download(bind({ ...sources[0], url }))).xml,
      undefined,
    );
  }
  assert.equal(
    (await api.download(bind(sources[0], { ...rule, status: "withdrawn" })))
      .xml,
    undefined,
  );
  assert.equal(requests.length, 0);
  assert.equal((await api.download(bind())).xml, xml);
  const { url, options } = requests[0];
  assert.equal(url, sources[0].url);
  assert.equal(options.method, "GET");
  assert.equal(options.credentials, "omit");
  assert.equal(options.redirect, "manual");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.cache, "no-store");
});

test("reject login pages and redirects, enforce declared and streamed bytes, classify failures", async () => {
  const { api, win } = sandbox();
  const max = 4 * 1024 * 1024;
  for (const [error, response] of [
    ["access", new Response("<html>Sign in</html>")],
    ["access", new Response(xml, { headers: { "content-type": "text/html" } })],
    [
      "access",
      new Response(null, {
        status: 302,
        headers: { Location: "https://example.org/login" },
      }),
    ],
    ["access", new Response(null, { status: 403 })],
    [
      "access",
      Object.defineProperty(new Response(xml), "url", {
        value: "https://elsewhere.test/",
      }),
    ],
    [
      "oversize",
      new Response("small", { headers: { "content-length": String(max + 1) } }),
    ],
    [
      "oversize",
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(max));
            c.enqueue(new Uint8Array(1));
            c.close();
          },
        }),
        { headers: { "content-encoding": "gzip", "content-length": "33" } },
      ),
    ],
    ["format", new Response(new Uint8Array([0xff]))],
    ["network", new Response(null, { status: 503 })],
  ]) {
    win.fetch = async () => response;
    assert.equal((await api.download(bind())).error, error);
  }
  win.fetch = async () =>
    new Response(null, { status: 429, headers: { "retry-after": "120" } });
  const limited = await api.download(bind());
  assert.equal(limited.error, "limited");
  assert.equal(limited.wait, 120_000);
});

test("timeouts and shutdown actively abort outstanding network I/O", async () => {
  for (const stop of [true, false]) {
    const { api, win, timeout } = sandbox();
    let signal;
    win.fetch = (_, options) =>
      new Promise((resolve, reject) => {
        signal = options.signal;
        signal.addEventListener("abort", () => reject(Error("aborted")));
      });
    const work = api.download(bind());
    if (stop) api.stop();
    else timeout();
    assert.equal((await work).error, stop ? "network" : "timeout");
    assert.ok(signal.aborted);
  }
});

test("profile writes are guarded and atomic; a failed replacement never corrupts a snapshot", async () => {
  const { api, win, files } = sandbox();
  const id = sources[0].sourceId;
  await assert.rejects(api.read("../bad"));
  assert.equal(
    await api.digest(xml),
    createHash("sha256").update(xml).digest("hex"),
  );
  await api.write(id, "first", () => true);
  assert.equal(await api.read(id), "first");
  assert.match([...files.keys()][0], /^\/profile\//);
  await api.write(id, "cancelled", () => false);
  win.IOUtils.move = async () => {
    throw Error("disk");
  };
  await assert.rejects(api.write(id, "second", () => true));
  assert.equal(await api.read(id), "first");
  assert.equal(files.size, 1);
});

test("an opt-out or rule withdrawal while queued prevents the actual request", async () => {
  const env = client();
  const gate = Promise.withResolvers();
  env.reply = () => gate.promise;
  const work = sources.map((s) => env.cache.read(bind(s), opts));
  let allowed = true;
  const queued = env.cache.read(bind(springerReplay, springerRule), {
    ...opts,
    allowed: async () => allowed,
  });
  await new Promise(setImmediate);
  assert.equal(env.calls, 4);
  allowed = false;
  gate.resolve({ xml });
  await Promise.all(work);
  assert.equal((await queued).state, "unchecked");
  assert.equal(env.calls, 4);
});
