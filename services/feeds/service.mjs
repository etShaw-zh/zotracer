import { Buffer } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { rename, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";
import { maxFeedBytes as maxBytes } from "../../src/modules/feeds/rss.ts";

const hour = 3_600_000;
const noStore = { "cache-control": "no-store" };
const { Response, AbortController, TextDecoder } = globalThis;

// Only a reviewed, fixed route can initiate a request. No request components
// (including headers and query strings) are used to construct the destination.
function publicURL(raw) {
  if (
    typeof raw !== "string" ||
    !/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?][^\s\\#]*)?$/i.test(raw)
  )
    return false;
  const url = URL.parse(raw);
  return (
    url &&
    !/\.(?:localhost|local|internal|lan|home|home\.arpa|onion)$/i.test(
      url.hostname,
    ) &&
    ![...url.searchParams.keys()].some((k) =>
      /^(?:(?:access[_-]?)?token|api[_-]?key|auth|password|secret|signature|x-amz-signature)$/i.test(
        k,
      ),
    )
  );
}

function checksum(source, record) {
  return createHash("sha256")
    .update(JSON.stringify([source, record]))
    .digest("hex");
}

// Load once at startup. A source or metadata change invalidates the entry
// without changing its public route. The directory belongs to one process.
function load(path, source, now) {
  try {
    const file = lstatSync(path);
    if (!file.isFile() || file.size > 2 * maxBytes + 1024) return;
    const { record, hash } = JSON.parse(readFileSync(path, "utf8"));
    if (checksum(source, record) !== hash) return;
    const { good, error, failures, retryAt } = record;
    if (
      good &&
      (typeof good.xml !== "string" ||
        Buffer.byteLength(good.xml) > maxBytes ||
        !Number.isSafeInteger(good.fetchedAt) ||
        good.fetchedAt < 0 ||
        good.fetchedAt > now)
    )
      return;
    if (
      !Number.isSafeInteger(failures) ||
      failures < 0 ||
      !Number.isSafeInteger(retryAt) ||
      retryAt < 0 ||
      retryAt > now + 24 * hour
    )
      return;
    return { good, error, failures, retryAt };
  } catch {
    // Missing or damaged cache. Never return the raw contents or error.
  }
}

async function persist({ path, source, good, error, failures, retryAt }) {
  // Keep the cooldown across restarts, even before the first successful fetch.
  const record = { good, error, failures, retryAt };
  const temp = path + "." + randomUUID();
  try {
    await writeFile(
      temp,
      JSON.stringify({ record, hash: checksum(source, record) }),
      { flag: "wx", mode: 0o600, flush: true },
    );
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

function retryDelay(value, now) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Math.max(0, Math.min(ms || 0, 24 * hour));
}

async function download(url, { fetchImpl, timeoutMs, now }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      redirect: "manual",
      credentials: "omit",
      headers: { accept: "application/rss+xml, application/xml, text/xml" },
    });
    if (response.status !== 200) {
      return {
        error: "http-" + response.status,
        wait: retryDelay(response.headers.get("Retry-After"), now()),
      };
    }
    if (Number(response.headers.get("content-length")) > maxBytes)
      return { error: "too-large" };
    if (!response.body) return { error: "invalid-feed" };
    const chunks = [];
    let size = 0;
    // Bound the decoded stream as well as any declared transfer size.
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxBytes) return { error: "too-large" };
      chunks.push(chunk);
    }
    try {
      return {
        raw: new TextDecoder("utf-8", { fatal: true }).decode(
          Buffer.concat(chunks),
        ),
      };
    } catch {
      return { error: "invalid-feed" };
    }
  } catch {
    return { error: controller.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function adapt(source, options) {
  let reply = await download(source.url, options);
  if (
    !reply.wait &&
    ["http-500", "http-502", "http-503", "http-504", "network"].includes(
      reply.error,
    )
  ) {
    await delay(250);
    reply = await download(source.url, options);
  }
  if (reply.error) return reply;
  try {
    const { xml, items } = options.normalizeFeed(source, reply.raw);
    if (
      typeof xml !== "string" ||
      !xml.trim() ||
      !Array.isArray(items) ||
      !items.length
    )
      return { error: "invalid-feed" };
    if (Buffer.byteLength(xml) > maxBytes) return { error: "too-large" };
    return { xml, fetchedAt: options.now() };
  } catch {
    return { error: "invalid-feed" };
  }
}

function freshness(entry, now) {
  if (!entry.good) return "empty";
  const age = now - entry.good.fetchedAt;
  if (age < 0 || age >= 24 * hour) return "expired";
  return age < hour ? "fresh" : "stale";
}

const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
export function createFeedService({
  sources,
  cacheDir,
  normalizeFeed,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 10_000,
}) {
  if (!cacheDir || !isAbsolute(cacheDir))
    throw Error("FEED_CACHE_DIR must be an absolute path");
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  const routes = new Map();
  for (const source of sources) {
    const id = source.sourceId;
    const route = "/feeds/" + id + ".xml";
    if (
      typeof id !== "string" ||
      id.length > 100 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) ||
      routes.has(route) ||
      !publicURL(source.url)
    )
      throw Error("Invalid feed source");
    const path = join(cacheDir, id + ".json");
    routes.set(route, {
      source: { ...source },
      path,
      error: null,
      failures: 0,
      retryAt: 0,
      ...load(path, source, now()),
    });
  }

  let active = 0;
  async function refresh(entry) {
    const result = await adapt(entry.source, {
      fetchImpl,
      normalizeFeed,
      timeoutMs,
      now,
    });
    if (result.error) {
      const backoff = Math.min(hour, 60_000 * 2 ** entry.failures++);
      entry.retryAt = now() + Math.max(result.wait || 0, backoff);
      entry.error = result.error;
    } else {
      entry.good = result;
      entry.error = null;
      entry.retryAt = entry.failures = 0;
    }
    try {
      await persist(entry);
    } catch {
      // Still serve the checked bytes in memory and surface the disk failure.
      entry.error = "cache-write";
    }
  }

  function health() {
    const time = now();
    const sources = Array.from(routes.values(), (entry) => ({
      sourceId: entry.source.sourceId,
      state: freshness(entry, time),
      fetchedAt: iso(entry.good?.fetchedAt),
      error: entry.error,
      retryAt: entry.retryAt > time ? iso(entry.retryAt) : null,
      refreshing: !!entry.pending,
    }));
    return Response.json({ sources }, { headers: noStore });
  }

  return async function handle(method, path) {
    if (method !== "GET")
      return new Response(null, { status: 405, headers: { allow: "GET" } });
    if (path === "/healthz") return health();
    const entry = routes.get(path);
    if (!entry) return new Response(null, { status: 404 });
    const time = now();
    if (freshness(entry, time) !== "fresh" && time >= entry.retryAt) {
      if (!entry.pending && active < 4) {
        active++;
        entry.pending = refresh(entry).finally(() => {
          active--;
          entry.pending = null;
        });
      }
      await entry.pending;
    }
    // Age is rechecked after waiting so an in-flight failure cannot extend
    // the maximum lifetime. A busy service never queues unbounded refreshes.
    const current = now();
    const state = freshness(entry, current);
    if (state === "empty" || state === "expired") {
      const seconds = Math.max(5, Math.ceil((entry.retryAt - current) / 1000));
      return new Response("Feed temporarily unavailable", {
        status: 503,
        headers: { ...noStore, "retry-after": String(seconds) },
      });
    }
    return new Response(entry.good.xml, {
      headers: {
        ...noStore,
        "content-type": "application/rss+xml; charset=utf-8",
        "x-content-type-options": "nosniff",
        "x-feed-status": state,
        "x-feed-fetched-at": iso(entry.good.fetchedAt),
      },
    });
  };
}
