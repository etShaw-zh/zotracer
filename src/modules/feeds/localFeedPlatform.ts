import { maxFeedBytes } from "./rss.ts";
import { resolveRule } from "./rules.ts";
import type { FeedRule } from "./ruleWire.ts";

export type FeedError =
  | "access"
  | "network"
  | "format"
  | "limited"
  | "timeout"
  | "oversize";

type Download = { xml: string } | { error: FeedError; wait?: number };

export interface LocalFeedPlatform {
  now(): number;
  read(id: string): Promise<string | undefined>;
  write(id: string, text: string, active: () => boolean): Promise<void>;
  digest(text: string): Promise<string>;
  download(binding: FeedRule): Promise<Download>;
  stop(): void;
}

// The file contains normalized fields (including repeated journal names)
// and bounded JSON escaping. It is never a store for the original response.
const maxCacheBytes = 2 * maxFeedBytes + 1024 * 1024;

function storage(id: string) {
  if (
    typeof id !== "string" ||
    id.length > 100 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
  )
    throw new RangeError();
  const win = Zotero.getMainWindow() as any;
  const paths: typeof PathUtils = win.PathUtils;
  const io: typeof IOUtils = win.IOUtils;
  const profile = (Components.classes as any)[
    "@mozilla.org/file/directory_service;1"
  ]
    .getService(Components.interfaces.nsIProperties)
    .get("ProfD", Components.interfaces.nsIFile).path;
  const dir = paths.join(profile, "zotracer-feeds");
  const path = paths.join(dir, id + ".json");
  for (const component of [dir, path]) {
    const file = Zotero.File.pathToFile(component);
    if (file.exists() && file.isSymlink()) throw Error("Linked feed cache");
  }
  return { io, dir, path };
}

function retryAfter(value: string | null) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Math.max(0, Math.min(ms || 0, 86_400_000));
}

async function readResponse(
  response: Response,
  url: string,
): Promise<Download> {
  if (
    response.redirected ||
    response.type === "opaqueredirect" ||
    (response.url && response.url !== url) ||
    (response.status >= 300 && response.status < 400) ||
    [401, 403, 407].includes(response.status)
  )
    return { error: "access" };
  if (response.status !== 200 || !response.body)
    return {
      error: response.status === 429 ? "limited" : "network",
      wait: retryAfter(response.headers.get("retry-after")),
    };
  if (
    /^\s*(?:text\/html|application\/xhtml\+xml)/i.test(
      response.headers.get("content-type") ?? "",
    )
  )
    return { error: "access" };
  if (Number(response.headers.get("content-length")) > maxFeedBytes)
    return { error: "oversize" };
  const reader = response.body.getReader();
  const buffer = new Uint8Array(maxFeedBytes);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxFeedBytes) return { error: "oversize" };
    buffer.set(value, length - value.byteLength);
  }
  try {
    const { TextDecoder } = Zotero.getMainWindow();
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(
      buffer.subarray(0, length),
    );
    if (/^\s*(?:<!doctype\s+html\b|<html\b)/i.test(xml))
      return { error: "access" };
    return { xml };
  } catch {
    return { error: "format" };
  }
}

export function createLocalFeedPlatform(): LocalFeedPlatform {
  const controllers = new Set<AbortController>();
  let stopped = false;
  return {
    now: Date.now,
    async read(id) {
      const { io, path } = storage(id);
      if (!(await io.exists(path))) return;
      const info = await io.stat(path);
      if (info.type !== "regular" || (info.size ?? Infinity) > maxCacheBytes)
        return;
      return io.readUTF8(path);
    },
    async write(id, text, active) {
      if (stopped || !active()) return;
      const { TextEncoder } = Zotero.getMainWindow();
      if (new TextEncoder().encode(text).byteLength > maxCacheBytes)
        throw new RangeError();
      const { io, dir, path } = storage(id);
      await io.makeDirectory(dir, {
        createAncestors: true,
        ignoreExisting: true,
        permissions: 0o700,
      });
      const temp = await io.createUniqueFile(dir, ".feed", 0o600);
      try {
        await io.writeUTF8(temp, text, { mode: "overwrite" });
        if (!stopped && active())
          await io.move(temp, path, { noOverwrite: false });
      } finally {
        await io.remove(temp, { ignoreAbsent: true }).catch(() => {});
      }
    },
    async digest(text) {
      const win = Zotero.getMainWindow();
      const bytes = new win.TextEncoder().encode(text);
      const hash = await win.crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(hash), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    },
    async download({ source, rule, adapterId, version }) {
      if (stopped) return { error: "network" };
      // Revalidate the exact HTTPS publisher path and parameters even at
      // this boundary. Never resolve targets from links in a feed.
      const match = resolveRule(source, rule);
      if (!match || match.adapterId !== adapterId || match.version !== version)
        return { error: "format" };
      const url = source.url;
      const win = Zotero.getMainWindow();
      const controller = new win.AbortController();
      controllers.add(controller);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 10_000);
      try {
        const response = await win.fetch(url, {
          method: "GET",
          credentials: "omit",
          redirect: "manual",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
          headers: { accept: "application/rss+xml, application/xml, text/xml" },
        });
        return await readResponse(response, url);
      } catch {
        return { error: timedOut ? "timeout" : "network" };
      } finally {
        clearTimeout(timer);
        controller.abort();
        controllers.delete(controller);
      }
    },
    stop() {
      stopped = true;
      for (const controller of controllers) controller.abort();
    },
  };
}
