const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

const publisher = {
  sourceId: "education-all",
  url: "https://journal.example/rss",
};
const path = "/feeds/education-all.xml";
const hour = 3_600_000;
const xml = "<rss><channel><item><title>Paper</title></item></channel></rss>";

function pilot(t) {
  const { createFeedService } = require("../services/feeds/service.mjs");
  const cacheDir = fs.mkdtempSync(join(tmpdir(), "zotracer-feed-"));
  t.after(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const clock = { time: Date.parse("2026-12-22T08:00:00Z") };
  const calls = [];
  const start = (fetch, options) =>
    createFeedService({
      sources: [publisher],
      cacheDir,
      normalizeFeed(source, raw) {
        if (raw !== "<paper/>") throw Error("private publisher data");
        return { xml, items: [{ title: "Paper" }] };
      },
      fetchImpl(url, init) {
        calls.push({ url, init });
        return fetch(url, init);
      },
      now: () => clock.time,
      ...options,
    });
  return { cacheDir, calls, clock, start };
}

const ok = () => new global.Response("<paper/>");
const health = async (app) =>
  (await (await app("GET", "/healthz")).json()).sources[0];

test("only exact registered GET routes can fetch, without user headers or redirects", async (t) => {
  const { start, calls } = pilot(t);
  const app = start(ok);
  for (const bad of [
    "/feeds/none.xml",
    path + "?url=https://elsewhere.example",
    path + "?",
    "/feeds/../education-all.xml",
    "/feeds/education%2dall.xml",
    "https://journal.example" + path,
  ])
    assert.equal((await app("GET", bad)).status, 404);
  assert.equal((await app("POST", path)).status, 405);
  assert.equal((await health(app)).state, "empty");
  assert.equal(calls.length, 0);
  const result = await app("GET", path);
  assert.equal(result.status, 200);
  assert.equal(
    result.headers.get("content-type"),
    "application/rss+xml; charset=utf-8",
  );
  assert.equal(result.headers.get("x-feed-status"), "fresh");
  assert.equal(await result.text(), xml);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, publisher.url);
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(calls[0].init.credentials, "omit");
});

test("startup rejects ambiguous routes, local, private or non-HTTPS addresses", (t) => {
  const { start } = pilot(t);
  for (const sources of [
    [publisher, publisher],
    [{ ...publisher, sourceId: "../data" }],
    ...[
      "http://journal.example",
      "https://localhost/",
      "https://127.0.0.1",
      "https://mirror.local",
      "https://[::1]",
      "https://wrong@journal.example",
      "https://journal.example/rss?access_token=secret",
    ].map((url) => [{ ...publisher, url }]),
  ])
    assert.throws(() => start(ok, { sources }), /Invalid feed source/);
});

test("coalesces concurrent readers and limits total active refreshes", async (t) => {
  const { start, calls } = pilot(t);
  const { promise, resolve } = Promise.withResolvers();
  const sources = Array.from({ length: 5 }, (_, n) => ({
    sourceId: "id-" + n,
    url: publisher.url + "/" + n,
  }));
  const app = start(
    async () => {
      await promise;
      return ok();
    },
    { sources },
  );
  const read = (n) => app("GET", "/feeds/id-" + n + ".xml");
  const readers = [0, 1, 2, 3, 0].map(read);
  const busy = await read(4);
  assert.equal(busy.status, 503);
  assert.ok(Number(busy.headers.get("retry-after")) > 0);
  resolve();
  for (const result of await Promise.all(readers))
    assert.equal(await result.text(), xml);
  assert.equal(calls.length, 4);
  assert.equal((await read(4)).status, 200);
});

test("a successful refresh survives restart and ages out after one hour", async (t) => {
  const { start, calls, clock } = pilot(t);
  await start(ok)("GET", path);
  clock.time += hour - 1;
  const restarted = start(ok);
  assert.equal(await (await restarted("GET", path)).text(), xml);
  assert.equal(calls.length, 1);
  clock.time++;
  assert.equal((await restarted("GET", path)).status, 200);
  assert.equal(calls.length, 2);
});

test("corrupt, future-dated or reconfigured cache entries are never served", async (t) => {
  const { start, calls, clock, cacheDir } = pilot(t);
  await start(ok)("GET", path);
  const files = fs.readdirSync(cacheDir);
  assert.equal(files.length, 1);
  const file = join(cacheDir, files[0]);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("Paper", "Bad"));
  assert.equal(await (await start(ok)("GET", path)).text(), xml);
  fs.writeFileSync(file, "{");
  assert.equal((await start(ok)("GET", path)).status, 200);
  clock.time -= hour;
  assert.equal((await start(ok)("GET", path)).status, 200);
  const updated = { ...publisher, url: "https://journal.example/new" };
  assert.equal(
    (await start(ok, { sources: [updated] })("GET", path)).status,
    200,
  );
  assert.equal(calls.length, 5);
  assert.equal(calls[4].url, updated.url);
  assert.equal((await start(ok, { sources: [] })("GET", path)).status, 404);
});

test("429 honors Retry-After, marks stale data with its original time and recovers", async (t) => {
  const { start, clock, calls } = pilot(t);
  const time = new Date(clock.time).toISOString();
  const app = start(() =>
    calls.length === 2
      ? new global.Response("sensitive", {
          status: 429,
          headers: { "Retry-After": "600" },
        })
      : ok(),
  );
  await app("GET", path);
  clock.time += hour;
  const stale = await app("GET", path);
  assert.equal(stale.status, 200);
  assert.equal(await stale.text(), xml);
  assert.equal(stale.headers.get("x-feed-status"), "stale");
  assert.equal(stale.headers.get("x-feed-fetched-at"), time);
  clock.time += 599_999;
  await app("GET", path);
  assert.equal(calls.length, 2);
  assert.equal((await health(app)).error, "http-429");
  clock.time++;
  assert.equal((await app("GET", path)).headers.get("x-feed-status"), "fresh");
  assert.equal(calls.length, 3);
  assert.equal((await health(app)).error, null);
});

test("restarting does not bypass a publisher's Retry-After date", async (t) => {
  const { start, clock, calls } = pilot(t);
  const retry = new Date(clock.time + hour);
  const app = start(
    () =>
      new global.Response(null, {
        status: 429,
        headers: { "Retry-After": retry.toUTCString() },
      }),
  );
  assert.equal((await app("GET", path)).status, 503);
  clock.time += hour - 1000;
  const restarted = start(ok);
  assert.equal((await health(restarted)).retryAt, retry.toISOString());
  assert.equal((await restarted("GET", path)).status, 503);
  assert.equal(calls.length, 1);
  clock.time += 1000;
  assert.equal((await restarted("GET", path)).status, 200);
  assert.equal(calls.length, 2);
});

test("a failed cache write preserves the checked data in memory and flags storage", async (t) => {
  const { start, cacheDir, calls } = pilot(t);
  fs.mkdirSync(join(cacheDir, publisher.sourceId + ".json"));
  const app = start(ok);
  assert.equal(await (await app("GET", path)).text(), xml);
  assert.equal((await health(app)).error, "cache-write");
  assert.equal((await app("GET", path)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(fs.readdirSync(cacheDir).length, 1);
});

test("publisher format changes preserve the good copy, never beyond 24 hours", async (t) => {
  const { start, clock, calls } = pilot(t);
  const { sources } = require("../services/feeds/sources.mjs");
  const { normalizeFeed } = require("../services/feeds/normalize.mjs");
  const source = sources.find(
    (s) => s.sourceId === "frontiers-in-computer-science-all",
  );
  const route = "/feeds/" + source.sourceId + ".xml";
  const options = { sources: [source], normalizeFeed };
  const fixture = fs.readFileSync(
    join(__dirname, "../services/feeds/fixtures/frontiers.xml"),
    "utf8",
  );
  const valid = start(() => new global.Response(fixture), options);
  const normalized = await (await valid("GET", route)).text();
  assert.match(normalized, /<pubDate>Sun, 20 Dec 2026 00:00:00 GMT<\/pubDate>/);
  const app = start(() => new global.Response("<html>login</html>"), options);
  clock.time += hour;
  assert.equal(await (await app("GET", route)).text(), normalized);
  assert.equal((await health(app)).error, "invalid-feed");
  clock.time += 23 * hour;
  const expired = await app("GET", route);
  assert.equal(expired.status, 503);
  assert.doesNotMatch(await expired.text(), /<rss|private|login/);
  assert.equal((await health(app)).state, "expired");
  assert.equal(calls.length, 3);
  const restarted = start(ok, options);
  assert.equal((await health(restarted)).state, "expired");
});

test("invalid or empty output, oversize content and redirects fail closed", async (t) => {
  const big = "x".repeat(4 * 1024 * 1024 + 1);
  for (const [fetch, normalizeFeed, error] of [
    [
      () =>
        new global.Response(null, {
          status: 302,
          headers: { location: "https://private.local" },
        }),
      null,
      "http-302",
    ],
    [() => new global.Response(big), null, "too-large"],
    [
      () =>
        new global.Response("<paper/>", {
          headers: { "content-length": String(big.length) },
        }),
      null,
      "too-large",
    ],
    [ok, () => ({ xml, items: [] }), "invalid-feed"],
    [ok, () => ({ xml: big, items: [{}] }), "too-large"],
  ]) {
    const { start, calls } = pilot(t);
    const app = start(fetch, normalizeFeed ? { normalizeFeed } : {});
    const result = await app("GET", path);
    assert.equal(result.status, 503);
    assert.equal((await health(app)).error, error);
    assert.doesNotMatch(await result.text(), /private/);
    assert.equal(calls.length, 1);
  }
});

test("temporary upstream failures get at most one retry and a cooldown", async (t) => {
  const { start, calls, clock } = pilot(t);
  const app = start(() =>
    calls.length === 4 ? ok() : new global.Response("private", { status: 503 }),
  );
  const result = await app("GET", path);
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("retry-after"), "60");
  await app("GET", path);
  assert.equal(calls.length, 2);
  clock.time += 60_000;
  assert.equal(await (await app("GET", path)).text(), xml);
  assert.equal(calls.length, 4);
});

test("timeout covers the body and never leaks network data", async (t) => {
  const { start } = pilot(t);
  const app = start(
    (_, { signal }) =>
      new global.Response(
        new global.ReadableStream({
          start(controller) {
            signal.addEventListener("abort", () =>
              controller.error(Error("private token")),
            );
          },
        }),
      ),
    { timeoutMs: 10 },
  );
  const result = await app("GET", path);
  assert.equal(result.status, 503);
  assert.doesNotMatch(await result.text(), /private|token/);
  assert.equal((await health(app)).error, "timeout");
});
