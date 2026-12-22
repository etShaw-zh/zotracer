import { parse as parseToml } from "smol-toml";
import { isMap, isSeq, isScalar, parseDocument } from "yaml";
import { type Client, parseClientSettings } from "../mcpConfig";
import { clientPaths } from "./clients";
import { scanPlugins } from "./plugins";
import {
  type InventoryFiles,
  type LocalInstance,
  type ScanIssue,
  type ScanResult,
  safeText,
  scanIssue,
} from "./types";

type RecordValue = Record<string, unknown>;
function object(value: unknown): value is RecordValue {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Match only explicit, static targets. No endpoint, package argument or
// environment value leaves the scanner. Never strip a query and then merge.
export async function serverIdentity(
  files: Pick<InventoryFiles, "digest">,
  target: string,
): Promise<string | undefined> {
  if (typeof target !== "string" || target.length > 1024) return;
  const endpoint =
    /^(https?):\/\/([a-z0-9.-]+|\[[a-f0-9:]+\])(?::(\d{1,5}))?(\/[\w.~/-]*)?$/i.exec(
      target,
    );
  if (endpoint) {
    const [, protocol, host, port, path] = endpoint;
    const scheme = protocol.toLowerCase();
    const defaultPort = scheme === "https" ? "443" : "80";
    if (port && (!Number(port) || Number(port) > 65535)) return;
    const suffix = port && port !== defaultPort ? ":" + port : "";
    target = scheme + "://" + host.toLowerCase() + suffix + (path || "/");
  } else if (/^pypi:[a-z0-9][a-z0-9_.-]*$/i.test(target)) {
    target = target.toLowerCase().replace(/[-_.]+/g, "-");
  } else if (
    !/^npm:(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(target)
  ) {
    return;
  }
  return files.digest("mcp:" + target);
}

// A command line may launch a wrapper, supply credentials or point at another
// server. Recognize only a single unambiguous package argument.
function packageTarget(command: string, args: unknown) {
  if (!Array.isArray(args)) return;
  const npx = command === "npx";
  const skip = npx && ["-y", "--yes"].includes(args[0]) ? 1 : 0;
  if ((!npx && command !== "uvx") || args.length !== skip + 1) return;
  const value = args[skip];
  if (typeof value !== "string" || value.length > 250) return;
  const version = (
    npx ? /@(\d+\.\d+\.\d+|latest)$/ : /==(\d+\.\d+\.\d+)$/
  ).exec(value);
  return {
    target: (npx ? "npm:" : "pypi:") + value.slice(0, version?.index),
    version: version?.[1],
  };
}

interface Declaration {
  alias: unknown;
  config: unknown;
  project?: string;
  disabled?: boolean;
  index?: number;
}

// Read just the static Cordis plugin declarations. Never materialize aliases,
// evaluate !!js, or load files referenced by a patch.
function* cordis(source: string): Iterable<Declaration> {
  const doc = parseDocument(source, { logLevel: "silent" });
  if (doc.errors.length) throw new Error("Invalid patch");
  if (!doc.contents) return;
  if (!isSeq(doc.contents)) throw new Error("Invalid patch");
  const scalar = (node: unknown) =>
    isScalar(node) && !node.tag ? node.value : undefined;
  const counts = new Map<string, number>();
  for (const row of doc.contents.items) {
    const insert = isMap(row) && row.get("insert");
    if (!isSeq(insert)) continue;
    for (const item of insert.items) {
      if (
        !isMap(item) ||
        scalar(item.get("name", true)) !== "@deepseek-ai/dsh-mcp-client"
      )
        continue;
      const raw = item.get("config");
      const field = (key: string) =>
        isMap(raw) ? scalar(raw.get(key, true)) : undefined;
      const alias = field("serverName");
      const index = typeof alias === "string" ? (counts.get(alias) ?? 0) : 0;
      if (typeof alias === "string") counts.set(alias, index + 1);
      const args = isMap(raw) && raw.get("args");
      yield {
        alias,
        index,
        config: {
          transport: field("transport"),
          command: field("command"),
          url: field("url"),
          args: isSeq(args) ? args.items.map(scalar) : undefined,
        },
      };
    }
  }
}

function* declarations(
  client: Client,
  root: RecordValue,
  issues: Set<ScanIssue>,
): Iterable<Declaration> {
  const toml = client === "codex" || client === "grok-build";
  function* group(settings: RecordValue, project?: string) {
    const servers = settings[toml ? "mcp_servers" : "mcpServers"];
    if (servers === undefined) return;
    if (!object(servers)) {
      issues.add("invalid");
      return;
    }
    const mcp =
      client === "gemini-cli" && object(settings.mcp) ? settings.mcp : {};
    const excluded =
      client === "claude-code" ? settings.disabledMcpServers : mcp.excluded;
    for (const [alias, config] of Object.entries(servers)) {
      const disabled =
        (Array.isArray(excluded) && excluded.includes(alias)) ||
        (Array.isArray(mcp.allowed) && !mcp.allowed.includes(alias));
      yield { alias, config, project, disabled };
    }
  }
  yield* group(root);
  // Claude stores local-scope declarations inside its user file. These keys
  // identify separate instances only. Never open a project path from JSON.
  if (client === "claude-code" && object(root.projects)) {
    for (const [project, value] of Object.entries(root.projects))
      if (object(value)) yield* group(value, project);
  }
}

// Manifest references are literals relative to the verified plugin root.
// Check each ancestor before resolving its children, including on Windows.
async function pluginFile(
  files: InventoryFiles,
  root: string,
  ref: string,
  stopped: () => boolean,
) {
  const parts = ref.replace(/^\.\//, "").split("/");
  if (
    ref.length > 256 ||
    parts.length > 8 ||
    !ref.endsWith(".json") ||
    parts.some(
      (part, i) =>
        !(i === parts.length - 1 && part === ".mcp.json") &&
        !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(part),
    )
  )
    throw new Error("Invalid plugin reference");
  let path = root;
  for (const part of parts) {
    path = files.join(path, part);
    if (stopped() || !(await files.exists(path))) return;
    if (stopped()) return;
    if ((await files.realPath(path)) !== path)
      throw new Error("Linked plugin reference");
  }
  return path;
}

const runtimes = new Set([
  "node",
  "npx",
  "uv",
  "uvx",
  "python",
  "python3",
  "deno",
  "bun",
  "bunx",
]);

export async function scanServers(
  files: InventoryFiles,
  client: Client,
  extra: string[] = [],
  cancelled: () => boolean = () => false,
): Promise<ScanResult> {
  const paths = clientPaths(files);
  const roots = paths.roots;
  const instances: LocalInstance[] = [];
  const issues = new Set<ScanIssue>();
  const missing = new Map<string, boolean>();
  let count = 0;

  // A malformed or oversized manifest does not cancel other plugins.
  const maxServers = 512;
  const stopped = () => cancelled() || count > maxServers;
  async function add(
    entry: Declaration,
    path: string,
    custom: boolean,
    plugin?: LocalInstance["plugin"],
  ) {
    if (++count > maxServers) return issues.add("limit");
    const { config: settings, alias, project, index } = entry;
    const name = safeText(alias);
    if (!name || !object(settings)) return issues.add("invalid");
    const type = settings.type ?? settings.transport;
    const command = settings.command;
    const url =
      settings.url ??
      (client === "gemini-cli"
        ? settings.httpUrl
        : client === "antigravity"
          ? settings.serverUrl
          : undefined);
    const args = settings.args;
    if (
      (type !== undefined && typeof type !== "string") ||
      (command !== undefined &&
        (typeof command !== "string" || !command.trim())) ||
      (args !== undefined &&
        (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")))
    )
      return issues.add("invalid");
    const stdio = typeof command === "string";
    if (
      type !== undefined &&
      !["stdio", "http", "sse", "streamable-http"].includes(type)
    )
      return issues.add("unsupported");
    if (
      stdio
        ? url !== undefined || (type && type !== "stdio")
        : typeof url !== "string" ||
          !/^(?:https?:\/\/\S+|\$\{[^}]+\}\S*)$/i.test(url) ||
          type === "stdio" ||
          (client === "claude-code" && !type && !plugin)
    )
      return issues.add("invalid");

    const scope = plugin
      ? "plugin"
      : project !== undefined
        ? "project"
        : custom
          ? "extra"
          : "user";
    const instance: LocalInstance = {
      id: await files.digest(
        JSON.stringify([
          "connector",
          client,
          scope,
          path,
          project,
          alias,
          index,
        ]),
      ),
      client,
      name,
      scope,
      disabled:
        entry.disabled ||
        settings.enabled === false ||
        settings.disabled === true,
    };
    if (plugin) instance.plugin = plugin;
    if (stdio) {
      instance.transport = "stdio";
      // Only look for known runtimes in the bounded client search path.
      // Arbitrary user-supplied filenames and command arguments stay inert.
      if (runtimes.has(command)) {
        if (!missing.has(command))
          missing.set(command, !(await paths.runtime(command)));
        instance.runtimeMissing = missing.get(command);
      }
      const pkg = packageTarget(command, settings.args);
      if (pkg) {
        instance.identity = await serverIdentity(files, pkg.target);
        if (instance.identity) instance.version = pkg.version;
      }
    } else {
      instance.transport =
        type === "sse" || (client === "gemini-cli" && !!settings.url)
          ? "sse"
          : "http";
      if (typeof url === "string" && /^https?:/i.test(url))
        instance.identity = await serverIdentity(files, url);
    }
    instances.push(instance);
  }

  let codexSettings: RecordValue | null = null;
  const primary = paths.serverFile(client);
  const locations = new Set<string>();
  async function scanConfig(path: string) {
    if (stopped() || locations.has(path)) return;
    locations.add(path);
    const custom = path !== primary;
    if (!paths.absolute(path)) {
      issues.add("path");
      return;
    }
    let source;
    try {
      source = await files.read(path);
      if (
        !custom &&
        client === "antigravity" &&
        source === undefined &&
        !cancelled()
      ) {
        // Fallback only: current installations may retain a stale old file.
        path = files.join(
          roots["gemini-cli"],
          "antigravity",
          "mcp_config.json",
        );
        locations.add(path);
        source = await files.read(path);
      }
    } catch (error) {
      issues.add(scanIssue(error));
      return;
    }
    if (source === undefined) {
      if (custom) issues.add("path");
      return;
    }
    if (cancelled()) return;
    try {
      let entries: Iterable<Declaration>;
      if (client === "deepseek-harness") entries = cordis(source);
      else {
        const root =
          client === "codex" || client === "grok-build"
            ? parseToml(source, { maxDepth: 64, unsafeKeyBehaviour: "throw" })
            : parseClientSettings(source);
        if (!custom && client === "codex") codexSettings = root;
        entries = declarations(client, root, issues);
      }
      for (const entry of entries) {
        if (stopped()) break;
        await add(entry, path, custom);
      }
    } catch {
      // Parser errors can contain entire lines from the user's configuration.
      issues.add("invalid");
    }
  }
  // A plugin file may also be selected as an extra. Its native parser
  // and owner take precedence over a generic client configuration.
  await scanConfig(primary);
  if (!stopped() && (client === "codex" || client === "claude-code")) {
    await scanPlugins(
      files,
      client,
      stopped,
      issues,
      async ({ root, info, mcp }) => {
        // An absent declaration falls back to .mcp.json. Explicit declarations
        // never cause discovery of siblings, nested references or project files.
        const refs = Array.isArray(mcp)
          ? mcp
          : [mcp === undefined ? ".mcp.json" : mcp];
        const inline = new Set<string>();
        for (const ref of refs.slice(0, 8)) {
          if (stopped()) return;
          let path = root;
          let config: unknown = ref;
          if (typeof ref === "string") {
            let source;
            try {
              const file = await pluginFile(files, root, ref, stopped);
              if (!file) {
                if (mcp !== undefined && !stopped()) issues.add("path");
                continue;
              }
              if (locations.has(file) || stopped()) continue;
              locations.add(file);
              path = file;
              source = await files.read(path);
            } catch (error) {
              issues.add(scanIssue(error));
              continue;
            }
            if (stopped()) return;
            try {
              config =
                source === undefined ? undefined : parseClientSettings(source);
            } catch {
              issues.add("invalid");
              continue;
            }
          }
          // A manifest's inline map is already unwrapped. Any key, even
          // "mcpServers", names an individual server there.
          const servers =
            typeof ref === "string" && object(config) && "mcpServers" in config
              ? config.mcpServers
              : config;
          if (!object(servers)) {
            issues.add("invalid");
            continue;
          }
          for (const [alias, entry] of Object.entries(servers)) {
            if (stopped()) return;
            if (path === root) {
              if (inline.has(alias)) {
                issues.add("invalid");
                continue;
              }
              inline.add(alias);
            }
            await add({ alias, config: entry }, path, false, info);
          }
        }
        if (refs.length > 8) issues.add("limit");
      },
      client === "codex" ? codexSettings : undefined,
    );
  }
  for (const path of extra) {
    if (stopped()) break;
    await scanConfig(path);
  }
  return { instances, issues: [...issues] };
}
