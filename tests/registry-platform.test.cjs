const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { posix } = require("node:path");
const {
  TextEncoder,
  TextDecoder,
  crypto,
  AbortController,
  Response,
  ReadableStream,
} = globalThis;
function setup() {
  const files = new Map(),
    requests = [],
    prefs = new Map();
  const io = {
    exists: async (p) => files.has(p),
    readUTF8: async (p) => files.get(p),
    stat: async (p) => ({
      type: "regular",
      size: Buffer.byteLength(files.get(p)),
    }),
    makeDirectory: async () => {},
    createUniqueFile: async (dir) => dir + "/tmp",
    writeUTF8: async (p, s) => files.set(p, s),
    remove: async (p) => files.delete(p),
    move: async (p, to) => {
      files.set(to, files.get(p));
      files.delete(p);
    },
  };
  const win = {
    TextDecoder,
    TextEncoder,
    crypto,
    AbortController,
    PathUtils: posix,
    IOUtils: io,
    async fetch(url, options) {
      requests.push({ url, options });
      return new Response("hello");
    },
  };
  const Zotero = {
    getMainWindow: () => win,
    locale: "zh-CN",
    File: {
      pathToFile: () => ({ exists: () => false }),
      getContentsFromURLAsync: async (path) => path,
    },
    Prefs: {
      get: (k) => prefs.get(k),
      registerObserver: (key, f) => {
        prefs.set("observer", key);
        return "handle";
      },
      unregisterObserver: (handle) => prefs.set("closed", handle),
    },
  };
  const Components = {
    classes: {
      "@mozilla.org/file/directory_service;1": {
        getService: () => ({ get: (k) => ({ path: "/" + k }) }),
      },
    },
    interfaces: {},
  };
  const { createRegistryPlatform, REGISTRY_URL } = loadTS(
    "src/modules/registryPlatform.ts",
    {
      __imports: { "../../package.json": require("../package.json") },
      Zotero,
      Components,
      URL,
      TextEncoder,
      TextDecoder,
    },
  );
  return {
    api: createRegistryPlatform(),
    files,
    requests,
    prefs,
    win,
    base: REGISTRY_URL,
    url: REGISTRY_URL + "manifest.json",
  };
}
test("registry transport only reads bounded anonymous same-origin files", async () => {
  const { api, url, requests, win } = setup();
  for (const path of [
    "https://elsewhere.test/registry/manifest.json",
    url + "?key=secret",
    url + "/../anything",
  ])
    await assert.rejects(api.fetch(path, 50));
  assert.equal(requests.length, 0);
  const bytes = await api.fetch(url, 5);
  assert.equal(api.decode(bytes), "hello");
  assert.equal(requests[0].options.redirect, "error");
  assert.equal(requests[0].options.credentials, "omit");
  assert.equal(requests[0].options.referrerPolicy, "no-referrer");
  await assert.rejects(api.fetch(url, 4));
  win.fetch = (_, opts) =>
    new Promise((resolve, reject) =>
      opts.signal.addEventListener("abort", () => reject(Error("aborted"))),
    );
  const pending = api.fetch(url, 5);
  api.cancel();
  await assert.rejects(pending);
});
test("RSS requests allow only the trusted index and content-addressed rules", async () => {
  const { api, base, requests, win } = setup();
  const hash = "a".repeat(64);
  const index = base + "rss/manifest.json";
  const shard = base + "rss/rules." + hash + ".json";
  for (const path of [
    "https://elsewhere.test/registry/rss/manifest.json",
    base + "rss/../manifest.json",
    base + "rss/%2e%2e/manifest.json",
    base + "rss/" + hash + ".json",
    base + "v1/rules." + hash + ".json",
    base + "rss/skills." + hash + ".json",
    shard.replace(hash, hash.toUpperCase()),
    shard.replace(hash, hash.slice(1)),
    shard + "?token=secret",
    index + "#fragment",
    index + "\n",
  ])
    await assert.rejects(api.fetch(path, 5));
  assert.equal(requests.length, 0);
  for (const path of [index, shard]) {
    assert.equal(api.decode(await api.fetch(path, 5)), "hello");
    const { url, options } = requests.at(-1);
    assert.equal(url, path);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.cache, "no-store");
  }
  for (const [field, value] of [
    ["redirected", true],
    ["url", index],
  ]) {
    win.fetch = async () =>
      Object.defineProperty(new Response("hello"), field, { value });
    await assert.rejects(api.fetch(shard, 5));
  }
});
test("RSS byte ceilings apply before requesting and while reading decoded streams", async () => {
  const { api, base, requests, win } = setup();
  const paths = [
    [base + "rss/manifest.json", 64 * 1024],
    [base + "rss/rules." + "f".repeat(64) + ".json", 8 * 1024 * 1024],
  ];
  for (const [path, limit] of paths) {
    for (const bytes of [0, -1, 4.5, NaN, Infinity, limit + 1])
      await assert.rejects(api.fetch(path, bytes));
  }
  assert.equal(requests.length, 0);
  for (const [path, limit] of paths) {
    win.fetch = async () => new Response(new Uint8Array(limit));
    assert.equal((await api.fetch(path, limit)).byteLength, limit);
    win.fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(limit));
            controller.enqueue(new Uint8Array(1));
            controller.close();
          },
        }),
        { headers: { "content-encoding": "gzip", "content-length": "12" } },
      );
    await assert.rejects(api.fetch(path, limit));
  }
});
test("rule cache and withdrawals are bounded, independent atomic files", async () => {
  const { api, files, win } = setup();
  const active = () => true;
  const ledgers = ["rule-withdrawals", "rule-versions"];
  const batches = ["rules", "rules-v2"];
  const keys = ["cache", "withdrawals", ...batches, ...ledgers];
  for (const key of keys) await api.write(key, key, active);
  await assert.rejects(api.read("../rules"));
  await assert.rejects(api.write("rules/../cache", "oops", active));
  const tooLarge = "文".repeat(400_000);
  for (const key of ledgers)
    await assert.rejects(api.write(key, tooLarge, active), /too large/);
  for (const key of batches) await api.write(key, tooLarge, active);
  win.IOUtils.move = async () => {
    throw Error("disk");
  };
  await assert.rejects(api.write("rules", "replaced", active), /disk/);
  assert.equal(files.size, keys.length);
  for (const key of batches) assert.equal(await api.read(key), tooLarge);
  for (const key of ["cache", "withdrawals", ...ledgers])
    assert.equal(await api.read(key), key);
  win.IOUtils.stat = async () => ({ type: "regular", size: 20 * 1024 * 1024 });
  for (const key of [...batches, ...ledgers])
    await assert.rejects(api.read(key), /Invalid registry cache/);
});
test("profile storage uses the packaged snapshot and leaves no partial writes", async () => {
  const { api, files, prefs } = setup();
  assert.equal(
    await api.read("bundled"),
    "chrome://zotracer/content/registry.json",
  );
  assert.equal(await api.read("cache"), undefined);
  await api.write("cache", "good", () => true);
  await api.write("cache", "cancelled", () => false);
  assert.equal(await api.read("cache"), "good");
  assert.equal(files.size, 1);
  assert.equal(api.autoUpdate(), true);
  prefs.set("extensions.zotero.zotracer.dashboard.registryAutoUpdate", false);
  assert.equal(api.autoUpdate(), false);
  const off = api.observeAutoUpdate(() => {});
  assert.equal(
    prefs.get("observer"),
    "extensions.zotero.zotracer.dashboard.registryAutoUpdate",
  );
  off();
  assert.equal(prefs.get("closed"), "handle");
  assert.equal(api.locale(), "zh-CN");
});

test("RSS v2 transport allows bounded platform shards only", async () => {
  const { api, base, requests, win } = setup();
  const hash = "b".repeat(64);
  const index = base + "rss/v2/manifest.json";
  const shard = base + "rss/v2/frontiers." + hash + ".json";
  assert.equal(api.decode(await api.fetch(index, 5)), "hello");
  assert.equal(api.decode(await api.fetch(shard, 5)), "hello");
  assert.equal(requests.length, 2);
  for (const path of [
    base + "rss/v2/../manifest.json",
    base + "rss/v2/%2e%2e/manifest.json",
    base + "rss/v2/Frontiers." + hash + ".json",
    base + "rss/v2/front_iers." + hash + ".json",
    base + "rss/v2/frontiers." + hash.toUpperCase() + ".json",
    base + "rss/v2/frontiers." + hash.slice(1) + ".json",
    base + "rss/v2/frontiers." + hash + ".json?token=x",
    shard + "/extra",
    base + "rss/v2/.hidden." + hash + ".json",
  ])
    await assert.rejects(api.fetch(path, 5));
  assert.equal(requests.length, 2);
  for (const limit of [0, -1, 4.5, 8 * 1024 * 1024 + 1])
    await assert.rejects(api.fetch(shard, limit));
  win.fetch = async () => new Response(new Uint8Array(5));
  assert.equal((await api.fetch(shard, 5)).byteLength, 5);
});
