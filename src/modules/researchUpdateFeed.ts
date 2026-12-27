// Trusted source is fixed in the add-on. An index cannot specify a URL,
// a filesystem path, headers or executable code.
export const components = ["skill", "mcp"] as const;
export type Component = (typeof components)[number];
export type Release = { version: string; api: number; sha256: string };
type Localized = { en: string; zh: string };
export type SkillInfo = { name: Localized; description: Localized };
export type SkillRelease = SkillInfo & Release;
export type Manifest = Partial<Record<Component, Release>> & {
  skills?: Record<string, SkillRelease>;
};
export const primarySkill = "zotracer-research";
export const maxSkills = 32;
export function extraSkillId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id !== primarySkill &&
    id.length <= 64 &&
    /^zotracer-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
  );
}
export const source =
  "https://raw.githubusercontent.com/etShaw-zh/zotracer/component-updates/";
const contents = "https://api.github.com/repos/etShaw-zh/zotracer/contents/";
export const maxBytes = 256 * 1024;
export const stable = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;

export function newer(a: string, b: string) {
  const parts = b.split(".").map(Number);
  for (const [i, n] of a.split(".").map(Number).entries()) {
    if (n !== parts[i]) return n > parts[i];
  }
  return false;
}
export function release(value: unknown): Release {
  const r = value as Release;
  if (
    !r ||
    typeof r.version !== "string" ||
    !stable.test(r.version) ||
    !Number.isSafeInteger(r.api) ||
    r.api < 1 ||
    typeof r.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(r.sha256) ||
    Object.keys(r).length !== 3
  )
    throw new Error("Invalid component metadata");
  return { version: r.version, api: r.api, sha256: r.sha256 };
}

function localized(value: unknown, max: number): Localized {
  const text = value as Localized;
  if (
    !text ||
    Object.keys(text).length !== 2 ||
    [text.en, text.zh].some(
      (s) =>
        typeof s !== "string" ||
        !s.trim() ||
        s.length > max ||
        /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s),
    )
  )
    throw new Error("Invalid skill label");
  return { en: text.en, zh: text.zh };
}

export function skillRelease(value: unknown): SkillRelease {
  const { name, description, ...data } = value as SkillRelease;
  return {
    ...release(data),
    name: localized(name, 96),
    description: localized(description, 512),
  };
}
export function manifest(text: string): Manifest {
  const value = JSON.parse(text);
  const entries = value?.components;
  if (
    value?.schema !== 1 ||
    !entries ||
    typeof entries !== "object" ||
    Array.isArray(entries) ||
    !Object.keys(entries).length ||
    Object.keys(entries).some((name) => !components.includes(name as Component))
  )
    throw new Error("Bad update index");
  const out: Manifest = {};
  for (const kind of components)
    if (Object.hasOwn(entries, kind)) out[kind] = release(entries[kind]);
  // Keep schema 1's component keys unchanged for clients without a catalog.
  if (value.skills !== undefined) {
    const skills = value.skills;
    if (
      !skills ||
      typeof skills !== "object" ||
      Array.isArray(skills) ||
      Object.keys(skills).length > maxSkills
    )
      throw new Error("Bad skill index");
    out.skills = {};
    for (const [id, item] of Object.entries(skills)) {
      if (!extraSkillId(id)) throw new Error("Invalid skill ID");
      out.skills[id] = skillRelease(item);
    }
  }
  return out;
}
export async function verifyPayload(kind: Component, r: Release, text: string) {
  const win = Zotero.getMainWindow();
  const bytes = new win.TextEncoder().encode(text);
  if (bytes.length > maxBytes || r.api !== 1)
    throw new Error("Unsupported data");
  const hash = await win.crypto.subtle.digest("SHA-256", bytes);
  const digest = Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== r.sha256) throw new Error("Component checksum mismatch");
  const value = JSON.parse(text);
  if (
    value?.kind !== kind ||
    value.api !== r.api ||
    value.version !== r.version
  )
    throw new Error("Wrong component");
  return value;
}

export class InvalidDownload extends Error {}

function packagePath(path: string) {
  const parts = path.split("/");
  const file = parts.pop()!;
  if (!file.endsWith(".json") || !stable.test(file.slice(0, -5))) return false;
  return parts.length === 1
    ? components.includes(parts[0] as Component)
    : parts.length === 2 && parts[0] === "skills" && extraSkillId(parts[1]);
}
// Use the main window's platform fetch. No library data or profile identifiers
// enter the request, including cookies, tracking IDs or a Zotero referrer.
export async function download(
  path: string,
  limit: number,
  signal: AbortSignal,
): Promise<string | null> {
  const win = Zotero.getMainWindow();
  if (signal.aborted || (path !== "manifest.json" && !packagePath(path)))
    throw new InvalidDownload();
  let url = source + path;
  const options: RequestInit = {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal,
  };
  let response = await win.fetch(url, options).catch(() => undefined);
  // Raw and the Contents API address the same public files. Share the timeout
  // and do not retry a missing release or an invalid payload.
  if (!response || response.status >= 500) {
    if (signal.aborted) throw new Error("Stopped");
    await response?.body?.cancel().catch(() => {});
    url = contents + path + "?ref=component-updates";
    response = await win.fetch(url, {
      ...options,
      headers: { Accept: "application/vnd.github.raw+json" },
    });
  }
  if (response.status === 404) return null;
  if (!response.ok || response.url !== url || !response.body)
    throw new Error("Network");
  if (Number(response.headers.get("Content-Length")) > limit)
    throw new InvalidDownload();
  const reader = response.body.getReader();
  const decoder = new win.TextDecoder("utf-8", { fatal: true });
  let size = 0,
    text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.length;
      if (size > limit) throw new InvalidDownload();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
