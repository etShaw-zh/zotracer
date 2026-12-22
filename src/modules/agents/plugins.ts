import { parse as parseToml } from "smol-toml";
import { parseClientSettings, type Client } from "../mcpConfig";
import { clientPaths } from "./clients";
import {
  safeText,
  scanIssue,
  type InventoryFiles,
  type PluginInfo,
  type ScanIssue,
} from "./types";

interface CachedPlugin {
  root: string;
  info: PluginInfo;
  mcp?: unknown;
}
type Settings = Record<string, unknown>;

function object(value: unknown): value is Settings {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function activation(
  settings: Settings | null,
  codex: boolean,
  key: string,
): PluginInfo["state"] {
  const flags = settings?.[codex ? "plugins" : "enabledPlugins"];
  const flag =
    object(flags) && Object.hasOwn(flags, key) ? flags[key] : undefined;
  const value = codex ? (object(flag) ? flag.enabled : undefined) : flag;
  return value === true ? "enabled" : value === false ? "disabled" : "unknown";
}

// The settings key is package@marketplace. A switch says nothing about
// whether the host actually loaded this version or resolved its dependencies.
export async function scanPlugins(
  files: InventoryFiles,
  client: Client,
  cancelled: () => boolean,
  issues: Set<ScanIssue>,
  visit: (plugin: CachedPlugin) => Promise<void>,
  // false selects skill metadata only. Null means Codex settings were already
  // checked but absent or unreadable.
  settings?: Settings | null | false,
) {
  if ((client !== "codex" && client !== "claude-code") || cancelled()) return;
  const { join } = files;
  const codex = client === "codex",
    root = clientPaths(files).roots[client];
  const cache = join(root, "plugins", "cache");
  const skillOnly = settings === false;
  async function checked(path: string) {
    if (!(await files.exists(path))) return false;
    if ((await files.realPath(path)) !== path) {
      issues.add("path");
      return false;
    }
    return true;
  }
  async function config(path: string, toml = false): Promise<Settings | null> {
    try {
      if (!(await checked(path))) return null;
      const text = await files.read(path);
      if (text === undefined) return null;
      try {
        return toml
          ? parseToml(text, { maxDepth: 64, unsafeKeyBehaviour: "throw" })
          : parseClientSettings(text);
      } catch {
        issues.add("invalid");
      }
    } catch (error) {
      issues.add(scanIssue(error));
    }
    return null;
  }

  let remaining = 1024;
  async function names(dir: string) {
    if (cancelled()) return [];
    try {
      if (!(await checked(dir))) return [];
      const entries = await files.children(dir);
      if (entries.length > remaining) issues.add("limit");
      const limited = entries.slice(0, remaining);
      remaining -= limited.length;
      const result: string[] = [];
      for (const entry of limited) {
        const name = entry.split(/[\\/]/).pop() || "";
        if (name.startsWith(".")) continue;
        if (
          !/^[\p{L}\p{N}_+.-]{1,160}$/u.test(name) ||
          !safeText(name) ||
          join(dir, name) !== entry
        ) {
          issues.add("path");
          continue;
        }
        result.push(name);
      }
      return result;
    } catch (error) {
      issues.add(scanIssue(error));
      return [];
    }
  }
  const stores = await names(cache);
  if (!stores.length || cancelled()) return;
  const flags =
    codex && settings !== undefined && settings !== false
      ? settings
      : await config(
          join(root, codex ? "config.toml" : "settings.json"),
          codex,
        );
  for (const marketplace of stores) {
    if (cancelled()) return;
    const store = join(cache, marketplace);
    for (const name of await names(store)) {
      if (cancelled()) return;
      const dir = join(store, name);
      const versions = await names(dir);
      versions.sort(
        (a, b) =>
          Number(/^v?\d/.test(b)) - Number(/^v?\d/.test(a)) ||
          b.localeCompare(a, "en", { numeric: true }),
      );
      try {
        let version;
        for (const candidate of versions) {
          if (cancelled()) return;
          const path = join(dir, candidate);
          if (!(await checked(path))) continue;
          if (files.isDirectory && !(await files.isDirectory(path))) continue;
          version = candidate;
          break;
        }
        if (!version || cancelled()) continue;
        const folder = join(dir, version);
        const state = activation(flags, codex, name + "@" + marketplace);
        const plugin: CachedPlugin = {
          root: folder,
          info: { name, marketplace, version, state },
        };
        if (!skillOnly) {
          const meta = join(folder, codex ? ".codex-plugin" : ".claude-plugin");
          const path = join(meta, "plugin.json");
          if (await files.exists(meta)) {
            if (!(await checked(meta))) continue;
            if (await files.exists(path)) {
              const manifest = await config(path);
              if (!manifest) continue;
              plugin.mcp = manifest.mcpServers;
            }
          }
        }
        if (!cancelled()) await visit(plugin);
      } catch (error) {
        issues.add(scanIssue(error));
      }
    }
  }
}
