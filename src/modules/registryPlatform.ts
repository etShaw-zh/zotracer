import { config, version } from "../../package.json";

export const REGISTRY_URL = "https://zotracer.xiaojianjun.cn/registry/";
const prefix = config.prefsPrefix + ".dashboard.";
const preference = prefix + "registryAutoUpdate";
const mib = 1024 * 1024;
const cacheLimits = {
  cache: 72 * mib,
  withdrawals: 72 * mib,
  // One 8 MiB shard can double when escaped inside the cache envelope.
  rules: 17 * mib,
  "rules-v2": 17 * mib,
  "rule-withdrawals": mib,
  "rule-versions": mib,
};
type FileKey = keyof typeof cacheLimits;
export interface RegistryPlatform {
  version: string;
  locale(): string;
  now(): number;
  autoUpdate(): boolean;
  observeAutoUpdate(listener: () => void): () => void;
  setTimer(fn: () => void, delay: number): () => void;
  read(key: FileKey | "bundled"): Promise<string | undefined>;
  write(key: FileKey, value: string, active: () => boolean): Promise<void>;
  fetch(url: string, maxBytes: number): Promise<Uint8Array>;
  cancel(): void;
  digest(bytes: Uint8Array): Promise<string>;
  encode(text: string): Uint8Array;
  decode(bytes: Uint8Array): string;
}

function storage(key: FileKey) {
  if (!Object.hasOwn(cacheLimits, key)) throw new RangeError();
  const win = Zotero.getMainWindow() as any;
  const paths: typeof PathUtils = win.PathUtils;
  const io: typeof IOUtils = win.IOUtils;
  const profile = (Components.classes as any)[
    "@mozilla.org/file/directory_service;1"
  ]
    .getService(Components.interfaces.nsIProperties)
    .get("ProfD", Components.interfaces.nsIFile).path;
  const dir = paths.join(profile, "zotracer-registry");
  const path = paths.join(dir, key + ".json");
  for (const p of [dir, path]) {
    const file = Zotero.File.pathToFile(p);
    if (file.exists() && file.isSymlink()) throw Error("Linked registry cache");
  }
  return { io, dir, path };
}

function requestLimit(url: string) {
  if (!url.startsWith(REGISTRY_URL)) return 0;
  const path = url.slice(REGISTRY_URL.length);
  if (
    path === "manifest.json" ||
    path === "rss/manifest.json" ||
    path === "rss/v2/manifest.json"
  )
    return 64 * 1024;
  if (
    /^(?:v1\/(?:taxonomy|journals|skills|connectors)|rss\/rules)\.[a-f0-9]{64}\.json$/.test(
      path,
    ) ||
    /^rss\/v2\/[a-z][a-z0-9-]{0,63}\.[a-f0-9]{64}\.json$/.test(path)
  )
    return 8 * mib;
  return 0;
}

export function createRegistryPlatform(): RegistryPlatform {
  const controllers = new Set<AbortController>();
  return {
    version,
    locale() {
      const selected = Zotero.Prefs.get(prefix + "language", true);
      return typeof selected === "string" && selected !== "auto"
        ? selected
        : Zotero.locale;
    },
    now: Date.now,
    autoUpdate: () => Zotero.Prefs.get(preference, true) !== false,
    observeAutoUpdate(listener) {
      const id = Zotero.Prefs.registerObserver(preference, listener, true);
      return () => Zotero.Prefs.unregisterObserver(id);
    },
    setTimer(fn, delay) {
      const timer = setTimeout(fn, delay);
      return () => clearTimeout(timer);
    },
    async read(key) {
      if (key === "bundled")
        return Zotero.File.getContentsFromURLAsync(
          "chrome://zotracer/content/registry.json",
        );
      const { io, path } = storage(key);
      if (!(await io.exists(path))) return;
      const info = await io.stat(path);
      if (info.type !== "regular" || (info.size ?? Infinity) > cacheLimits[key])
        throw Error("Invalid registry cache");
      return io.readUTF8(path);
    },
    async write(key, value, active) {
      const { io, dir, path } = storage(key);
      if (!active()) return;
      if (this.encode(value).byteLength > cacheLimits[key])
        throw Error("Registry cache too large");
      await io.makeDirectory(dir, {
        createAncestors: true,
        ignoreExisting: true,
        permissions: 0o700,
      });
      const temp = await io.createUniqueFile(dir, ".registry", 0o600);
      try {
        await io.writeUTF8(temp, value, { mode: "overwrite" });
        if (active()) await io.move(temp, path, { noOverwrite: false });
      } finally {
        await io.remove(temp, { ignoreAbsent: true }).catch(() => {});
      }
    },
    async fetch(url, limit) {
      if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > requestLimit(url)
      )
        throw new RangeError();
      const win = Zotero.getMainWindow();
      const controller = new win.AbortController();
      controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 20_000);
      try {
        const response = await win.fetch(url, {
          method: "GET",
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
        });
        if (response.status !== 200 || !response.body)
          throw Error("Registry unavailable");
        if (
          response.redirected ||
          (response.url && response.url !== url) ||
          (!response.headers.get("content-encoding") &&
            Number(response.headers.get("content-length")) > limit)
        )
          throw new RangeError();
        const reader = response.body.getReader();
        const result = new Uint8Array(limit);
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (size + value.byteLength > limit) throw new RangeError();
          result.set(value, size);
          size += value.byteLength;
        }
        return result.subarray(0, size);
      } finally {
        clearTimeout(timer);
        controller.abort();
        controllers.delete(controller);
      }
    },
    cancel() {
      for (const controller of controllers) controller.abort();
    },
    async digest(bytes) {
      const hash = await Zotero.getMainWindow().crypto.subtle.digest(
        "SHA-256",
        new Uint8Array(bytes),
      );
      return Array.from(new Uint8Array(hash), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    },
    encode(text) {
      const { TextEncoder } = Zotero.getMainWindow();
      return new TextEncoder().encode(text);
    },
    decode(bytes) {
      const { TextDecoder } = Zotero.getMainWindow();
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    },
  };
}
