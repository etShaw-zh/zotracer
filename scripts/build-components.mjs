import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { researchSkill } from "./build-research.mjs";

const kinds = ["skill", "mcp"];
const stable = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
const digest = (s) => createHash("sha256").update(s).digest("hex");
const extraId = (id) =>
  id !== "zotracer-research" &&
  id.length <= 64 &&
  /^zotracer-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
function translated(text, limit) {
  return (
    text &&
    Object.keys(text).length === 2 &&
    [text.zh, text.en].every(
      (s) =>
        typeof s === "string" &&
        s.trim() &&
        s.length <= limit &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s),
    )
  );
}
async function optional(path, directory = false) {
  try {
    const info = await lstat(path);
    if (directory ? !info.isDirectory() : !info.isFile())
      throw new Error("Unexpected component output path: " + path);
    if (!directory) return await readFile(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

// Build into a checkout of the data-only branch. Keep old versions available
// for clients with a cached manifest. Never change an already issued version.
export async function buildComponents(
  out,
  target = "all",
  root = process.cwd(),
) {
  if (![...kinds, "all"].includes(target) && !extraId(target))
    throw new Error("Unknown component");
  await optional(out, true);
  const index = join(out, "manifest.json");
  const source = await optional(index);
  const manifest =
    source === undefined ? { schema: 1, components: {} } : JSON.parse(source);
  if (
    manifest?.schema !== 1 ||
    !manifest.components ||
    typeof manifest.components !== "object" ||
    Array.isArray(manifest.components) ||
    Object.keys(manifest.components).some((k) => !kinds.includes(k))
  )
    throw new Error("Invalid index");
  const pending = [];
  async function stage(id, pkg, previous, extra = false) {
    const kind = extra ? "skill" : id;
    const { version, api } = pkg;
    if (
      pkg.kind !== kind ||
      typeof version !== "string" ||
      !stable.test(version) ||
      api !== 1
    )
      throw new Error("Invalid metadata: " + kind);
    if (kind === "skill")
      pkg.skill = await researchSkill(root, extra ? id : undefined);
    const text = JSON.stringify(pkg) + "\n";
    if (Buffer.byteLength(text) > 256 * 1024)
      throw new Error("Oversize component: " + kind);
    const sha256 = digest(text);
    const dir = extra ? join(out, "skills", id) : join(out, kind);
    await optional(dir, true);
    const file = join(dir, version + ".json");
    const existing = await optional(file);
    if (
      (previous &&
        (typeof previous.version !== "string" ||
          !stable.test(previous.version) ||
          version.localeCompare(previous.version, "en", { numeric: true }) <
            0 ||
          (version === previous.version && previous.sha256 !== sha256))) ||
      (existing !== undefined && existing !== text)
    )
      throw new Error(
        "Bump the " + id + " version before changing a published component",
      );
    if (existing === undefined) pending.push({ dir, file, text });
    return { version, api, sha256 };
  }
  for (const kind of kinds) {
    if (target !== "all" && kind !== target) continue;
    const pkg = JSON.parse(
      await readFile(join(root, "components", kind + ".json"), "utf8"),
    );
    manifest.components[kind] = await stage(
      kind,
      pkg,
      manifest.components[kind],
    );
  }
  if (target !== "mcp") {
    const config = await optional(join(root, "components", "skills.json"));
    const catalog = config === undefined ? {} : JSON.parse(config);
    if (
      !catalog ||
      typeof catalog !== "object" ||
      Array.isArray(catalog) ||
      (extraId(target) && !Object.hasOwn(catalog, target))
    )
      throw new Error("Invalid skill catalog");
    await optional(join(out, "skills"), true);
    for (const [id, item] of Object.entries(catalog)) {
      if (
        !extraId(id) ||
        !item ||
        Object.keys(item).length !== 4 ||
        !translated(item.name, 96) ||
        !translated(item.description, 512)
      )
        throw new Error("Invalid skill metadata: " + id);
      if (extraId(target) && id !== target) continue;
      manifest.skills ??= {};
      const { version, api, name, description } = item;
      const data = await stage(
        id,
        { kind: "skill", version, api },
        manifest.skills[id],
        true,
      );
      manifest.skills[id] = { ...data, name, description };
    }
  }
  const json = JSON.stringify(manifest, null, 2) + "\n";
  if (
    !Object.keys(manifest.components).length ||
    Object.keys(manifest.skills ?? {}).length > 32 ||
    Buffer.byteLength(json) > 8192
  )
    throw new Error("Invalid or oversize component index");
  for (const { dir, file, text } of pending) {
    await mkdir(dir, { recursive: true });
    await writeFile(file, text, { flag: "wx" });
  }
  const temporary = index + "." + randomUUID() + ".tmp";
  await writeFile(temporary, json, {
    flag: "wx",
  });
  await rename(temporary, index);
  return manifest;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const target = process.argv[2] ?? "all";
  const dest = resolve(process.argv[3] ?? "dist/components");
  const result = await buildComponents(dest, target);
  console.log(
    dest,
    Object.entries({ ...result.components, ...result.skills })
      .map(([k, v]) => k + " " + v.version)
      .join(", "),
  );
}
