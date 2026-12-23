const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { parse } = require("yaml");
const esbuild = require("esbuild");
const { structuredClone, TextEncoder, TextDecoder } = globalThis;
const url = "https://zotracer.xiaojianjun.cn/registry/";
const json = (value) => JSON.stringify(value) + "\n";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fixture = (file) =>
  parse(
    fs
      .readFileSync("registry/fixtures/" + file + ".yaml", "utf8")
      .replaceAll(".example/", ".test/"),
  );
const data = {
  taxonomy: Object.fromEntries(
    ["disciplines", "topics", "tasks", "agents"].map((key) => [
      key,
      parse(fs.readFileSync("registry/taxonomy/" + key + ".yaml", "utf8")),
    ]),
  ),
  journals: [fixture("journals/example-education")],
  connectors: [fixture("connector")],
  skills: [fixture("skill")],
};
function pack(patch = {}, dayNumber = 1) {
  const shards = {},
    files = {};
  for (const [kind, items] of Object.entries({ ...data, ...patch })) {
    const text = (shards[kind] = json(items)),
      sha256 = sha(text);
    files[kind] = {
      path: "v1/" + kind + "." + sha256 + ".json",
      sha256,
      bytes: Buffer.byteLength(text),
    };
  }
  const identity = { schemaVersion: 1, minPluginVersion: "2.3.0", files };
  const generatedAt = new Date(Date.UTC(2026, 10, dayNumber)).toISOString();
  return {
    manifest: { ...identity, revision: sha(json(identity)), generatedAt },
    shards,
  };
}
const first = pack();
const next = pack({ skills: [{ ...data.skills[0], version: "2.0.0" }] }, 2);
const copy = structuredClone;
let createRegistry;
async function loadRegistry() {
  const { registryValidatorPlugin } = await import(
    "../../scripts/registry/plugin.mjs"
  );
  const result = await esbuild.build({
    entryPoints: ["src/modules/registry.ts"],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "browser",
    target: "firefox115",
    plugins: [registryValidatorPlugin],
    logLevel: "silent",
  });
  const code = result.outputFiles[0].text;
  assert.doesNotMatch(code, /new Function\(|node:fs|publisher\.example/);
  const holder = { exports: {} };
  new Function("module", code)(holder);
  createRegistry = holder.exports.createRegistry;
}
function rulePack(catalog, rules = [], withdrawn = []) {
  const journalsSha256 = catalog.manifest.files.journals.sha256;
  const text = json({ journalsSha256, rules });
  const sha256 = sha(text);
  return {
    manifest: {
      schemaVersion: 1,
      generatedAt: catalog.manifest.generatedAt,
      journalsSha256,
      versions: Object.fromEntries(
        rules.map((rule) => [rule.id, rule.version]),
      ),
      withdrawn,
      file: {
        path: "rss/rules." + sha256 + ".json",
        bytes: Buffer.byteLength(text),
        sha256,
      },
    },
    text,
  };
}
function rulePackV2(
  catalog,
  rules = [],
  withdrawn = [],
  platformsWithdrawn = {},
) {
  const journalsSha256 = catalog.manifest.files.journals.sha256;
  const grouped = new Map();
  for (const rule of rules) {
    const list = grouped.get(rule.platform) ?? [];
    list.push(rule);
    grouped.set(rule.platform, list);
  }
  const platforms = {};
  const shards = {};
  for (const [name, list] of [...grouped.entries()].sort()) {
    const payload = { platform: name, journalsSha256, rules: list };
    const text = json(payload);
    const sha256 = sha(text);
    const file = {
      path: "rss/v2/" + name + "." + sha256 + ".json",
      bytes: Buffer.byteLength(text),
      sha256,
    };
    platforms[name] = {
      platform: name,
      versions: Object.fromEntries(list.map((r) => [r.id, r.version])),
      withdrawn: platformsWithdrawn[name] ?? [],
      file,
    };
    shards[name] = text;
  }
  return {
    manifest: {
      schemaVersion: 2,
      minEngineVersion: 2,
      generatedAt: catalog.manifest.generatedAt,
      journalsSha256,
      withdrawn,
      platforms,
    },
    shards,
  };
}
function setup(options = {}) {
  const timers = new Set(),
    calls = [],
    files = { bundled: json(first), ...options.files };
  let now = Date.UTC(2026, 11, 1),
    auto = options.auto ?? true,
    changed;
  const env = {
    files,
    timers,
    calls,
    remote: copy(next),
    ruleCalls: [],
    v2Calls: [],
    cancelled: false,
    advance: (ms) => {
      now += ms;
    },
    setAuto: (value) => {
      auto = value;
      changed?.();
    },
  };
  const platform = {
    version: "2.3.0",
    locale: () => "zh-CN",
    now: () => now,
    autoUpdate: () => auto,
    setTimer(fn, delay) {
      const timer = {
        delay,
        fire() {
          timers.delete(timer);
          fn();
        },
      };
      timers.add(timer);
      return () => timers.delete(timer);
    },
    observeAutoUpdate(fn) {
      changed = fn;
      return () => {
        changed = undefined;
      };
    },
    async read(key) {
      return files[key];
    },
    async write(key, value, active) {
      if (env.failWrite === key) throw Error("disk");
      if (env.beforeMove) await env.beforeMove(key);
      if (active()) files[key] = value;
    },
    async fetch(address, limit) {
      // Keep the v1 request log separate so its delta assertions stay exact.
      if (address.startsWith(url + "rss/v2/")) {
        env.v2Calls.push({ address, limit });
        if (env.offline || env.rulesOffline || env.v2Offline)
          throw Error("offline");
        await env.pauseRules?.(address);
        if (!env.rssV2) throw Error("v2 unavailable");
        const { manifest, shards } = env.rssV2;
        if (address === url + "rss/v2/manifest.json")
          return Buffer.from(json(manifest));
        const name = Object.keys(manifest.platforms).find(
          (key) => address === url + manifest.platforms[key].file.path,
        );
        if (!name) throw Error("unexpected v2 rule path");
        return Buffer.from(shards[name]);
      }
      if (address.startsWith(url + "rss/")) {
        env.ruleCalls.push({ address, limit });
        if (env.offline || env.rulesOffline) throw Error("offline");
        await env.pauseRules?.(address);
        const { manifest, text } = env.rss ?? rulePack(env.remote);
        if (address === url + "rss/manifest.json")
          return Buffer.from(json(manifest));
        if (address === url + manifest.file.path) return Buffer.from(text);
        throw Error("unexpected rule path");
      }
      calls.push(address);
      if (env.offline) throw Error("private path /Users/example");
      await env.pause?.(address);
      const { manifest, shards } = env.remote;
      if (address === url + "manifest.json") return Buffer.from(json(manifest));
      const kind = Object.keys(manifest.files).find(
        (k) => address === url + manifest.files[k].path,
      );
      if (!kind) throw Error("unknown file");
      return Buffer.from(shards[kind]);
    },
    cancel() {
      env.cancelled = true;
    },
    digest: async (b) => sha(b),
    encode: (t) => new TextEncoder().encode(t),
    decode: (b) => new TextDecoder("utf8", { fatal: true }).decode(b),
  };
  env.registry = createRegistry(platform);
  return env;
}

module.exports = {
  data,
  first,
  json,
  loadRegistry,
  next,
  pack,
  rulePack,
  rulePackV2,
  setup,
  url,
};
