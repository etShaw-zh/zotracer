const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { posix } = require("node:path");
const { TextEncoder, TextDecoder, crypto, AbortController, Response } =
  globalThis;
function setup() {
  const files = new Map(),
    requests = [],
    prefs = new Map();
  const io = {
    exists: async (p) => files.has(p),
    readUTF8: async (p) => files.get(p),
    stat: async (p) => ({ type: "regular", size: files.get(p).length }),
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
