import { parse as parseToml } from "smol-toml";
import { isMap, isSeq, isScalar, parseDocument } from "yaml";
import { type Client, parseClientSettings } from "../mcpConfig";
import { clientPaths } from "./clients";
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
  source: string,
  issues: Set<ScanIssue>,
): Iterable<Declaration> {
  if (client === "deepseek-harness") {
    yield* cordis(source);
    return;
  }
  const toml = client === "codex" || client === "grok-build";
  const root: RecordValue = toml
    ? parseToml(source, { maxDepth: 64, unsafeKeyBehaviour: "throw" })
    : parseClientSettings(source);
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

  async function add(entry: Declaration, path: string, custom: boolean) {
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
          (client === "claude-code" && !type)
    )
      return issues.add("invalid");

    const scope = project !== undefined ? "project" : custom ? "extra" : "user";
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

  const primary = paths.serverFile(client);
  const locations = new Set([primary, ...extra]);
  for (let path of locations) {
    if (cancelled()) break;
    const custom = path !== primary;
    if (!paths.absolute(path)) {
      issues.add("path");
      continue;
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
        locations.delete(path);
        source = await files.read(path);
      }
    } catch (error) {
      issues.add(scanIssue(error));
      continue;
    }
    if (source === undefined) {
      if (custom) issues.add("path");
      continue;
    }
    if (cancelled()) break;
    try {
      for (const entry of declarations(client, source, issues)) {
        if (cancelled()) break;
        if (++count > 512) {
          issues.add("limit");
          break;
        }
        await add(entry, path, custom);
      }
    } catch {
      // Parser errors can contain entire lines from the user's configuration.
      issues.add("invalid");
    }
    if (issues.has("limit")) break;
  }
  return { instances, issues: [...issues] };
}
