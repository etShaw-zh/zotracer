import { applyEdits, modify } from "jsonc-parser";
import { parse as parseToml } from "smol-toml";
import { hookConfig, removeMember, same, settings } from "./mcpConfig";
import {
  checkPrivateDirectory,
  MAX_CONFIG_BYTES,
  type ConnectorFiles,
} from "./mcpFiles";
import { validPort } from "./mcpPort";
import { pairingAuthorization, route } from "./researchSetup";

type Client = "codex" | "workbuddy";
export const supportsConfiguration = (id: string): id is Client =>
  id === "codex" || id === "workbuddy";

function requireSetting(condition: unknown): asserts condition {
  if (!condition) throw new Error("Unsupported personal settings");
}

function table(value: unknown): asserts value is Record<string, any> {
  requireSetting(Object.prototype.toString.call(value) === "[object Object]");
}

// Use only the known personal locations. Never accept paths from UI, a project,
// a command in a config, or an unverified environment override.
async function location(f: ConnectorFiles, client: Client) {
  const codex = client === "codex";
  const folder = f.join(f.home, codex ? ".codex" : ".workbuddy");
  const override = f.env(codex ? "CODEX_HOME" : "WORKBUDDY_CONFIG_DIR");
  requireSetting(!override || override === folder);
  await checkPrivateDirectory(f, folder);
  requireSetting(await f.exists(folder));
  const path = f.join(folder, codex ? "config.toml" : "mcp.json");
  f.checkPath?.(path);
  return { folder, path };
}

function localPort(url: unknown) {
  const m =
    typeof url === "string" &&
    /^http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})(?:[/?#]|$)/i.exec(url);
  if (m && validPort(Number(m[1]))) return Number(m[1]);
}

function queryPort(config: Record<string, any> | undefined) {
  if (config?.url !== undefined) return localPort(config.url);
  const env = config?.env;
  const host = env?.ZOTERO_HOST;
  if (host !== undefined && host !== "127.0.0.1" && host !== "localhost")
    return;
  const hint = env?.ZOTERO_PORT;
  const port =
    typeof hint === "string" && /^[1-9]\d{0,4}$/.test(hint)
      ? Number(hint)
      : hint;
  if (env?.ZOTERO_LOCAL_BASE_URL === undefined) return port;
  const base = localPort(env.ZOTERO_LOCAL_BASE_URL);
  if (hint === undefined || port === base) return base;
}

// Read static hints only. A proxy's actual routing decision and the port in
// another profile cannot be established by inspecting this profile's files.
async function tracking(
  f: ConnectorFiles,
  client: Client,
  folder: string,
  servers: Record<string, any>,
) {
  const ports = new Set<number>();
  let dynamic = false,
    unknown = false;
  for (const [name, config] of Object.entries(servers)) {
    if (
      !/^(?:beaver(?:[-_]zotero)?|zotero(?:[-_]mcp)?|zotseek|(?:54yyyu|cookjohn|kujenga)[-_]zotero(?:[-_]mcp)?)$/i.test(
        name,
      )
    )
      continue;
    if (config?.disabled === true || config?.enabled === false) continue;
    if (
      config?.url === undefined &&
      Array.isArray(config?.args) &&
      config.args.some(
        (arg: unknown) =>
          typeof arg === "string" && /(?:^|[/\\])beaver_proxy\.py$/.test(arg),
      )
    ) {
      dynamic = true;
      continue;
    }
    const port = queryPort(config);
    if (validPort(port)) ports.add(port);
    else unknown = true;
  }
  let hookPort: number | undefined,
    otherProfile = false;
  try {
    const hookPath = f.join(
      folder,
      client === "codex" ? "hooks.json" : "settings.json",
    );
    f.checkPath?.(hookPath);
    const hooks = hookConfig(
      client,
      await f.read(hookPath),
      f.join(f.root, "mcp-activity.cjs"),
    );
    otherProfile = hooks.otherProfile;
    if (hooks.installed && !hooks.disabled) {
      const path = f.join(f.root, "port");
      f.checkPath?.(path);
      const raw = (await f.read(path))?.trim();
      if (raw && /^[1-9]\d{0,4}$/.test(raw) && validPort(Number(raw)))
        hookPort = Number(raw);
    }
  } catch {
    // An unreadable third-party hook is unknown, never a reason to switch it.
  }
  return {
    hookPort,
    otherProfile,
    queryPorts: [...ports],
    dynamic,
    unknown,
    checkedAt: Date.now(),
  };
}

// Preserve comments, quoting outside edited values, and unrelated tables.
// Only simple, single-line assignments in an explicit section are editable.
// Reparse the entire proposal below before it may reach the filesystem.
function patchToml(
  source: string,
  existing: boolean,
  changes: Map<string, unknown>,
  authKey: string,
) {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source ? source.split(eol) : [];
  const header = /^\s*\[\s*mcp_servers\s*\.\s*zotracer\s*\]\s*(?:#.*)?$/;
  if (!existing) {
    if (source.trim()) lines.push("");
    lines.push("[mcp_servers.zotracer]");
  }
  const start = lines.findIndex((s) => header.test(s));
  requireSetting(
    start >= 0 && !lines.slice(start + 1).some((s) => header.test(s)),
  );
  const pending = new Map(changes);
  // Codex also emits a table for the HTTP headers. Edit only the
  // authorization assignment and leave all other header values alone.
  const subheader =
    /^\s*\[\s*mcp_servers\s*\.\s*zotracer\s*\.\s*http_headers\s*\]\s*(?:#.*)?$/;
  const sub = lines.findIndex((line) => subheader.test(line));
  if (sub >= 0 && pending.has("http_headers")) {
    requireSetting(!lines.slice(sub + 1).some((line) => subheader.test(line)));
    const quoted = JSON.stringify(pending.get("http_headers"));
    let found = false;
    for (let i = sub + 1; i < lines.length && !/^\s*\[/.test(lines[i]); i++) {
      const match =
        /^(\s*["']?authorization["']?\s*=\s*)(?:"(?:[^"\\]|\\.)*"|'[^']*')(\s*(?:#.*)?)$/i.exec(
          lines[i],
        );
      if (!match) continue;
      requireSetting(!found);
      lines[i] = match[1] + quoted + match[2];
      found = true;
    }
    if (!found) lines.splice(sub + 1, 0, authKey + " = " + quoted);
    pending.delete("http_headers");
  }
  const assignment = (key: string, v: unknown) =>
    key === "http_headers"
      ? "{ " + authKey + " = " + JSON.stringify(v) + " }"
      : JSON.stringify(v);
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\[/.test(line)) break;
    const field = /^\s*(url|command|args|http_headers)\s*=\s*/.exec(line);
    if (!field || !pending.has(field[1])) continue;
    const [prefix, key] = field;
    const value = pending.get(key);
    const parsed = parseToml(line);
    requireSetting(Object.hasOwn(parsed, key));
    // Strip quoted values while locating a possible trailing comment.
    const code =
      line.match(/^(?:[^"'#]|"(?:[^"\\]|\\.)*"|'[^']*')*/)?.[0] ?? "";
    const tail = line.slice(code.trimEnd().length);
    requireSetting(!tail.trim() || tail.trim().startsWith("#"));
    if (value === undefined) lines[i] = tail;
    else if (key === "http_headers") {
      const headers = parsed[key];
      table(headers);
      if (Object.hasOwn(headers, authKey)) {
        // Consume other strings as whole tokens. A similar header name or
        // literal text inside its value must never be the replacement site.
        const pattern =
          /([,{]\s*(?:Authorization|"Authorization"|'Authorization')\s*=\s*)(?:"(?:[^"\\]|\\.)*"|'[^']*')|"(?:[^"\\]|\\.)*"|'[^']*'/gi;
        lines[i] =
          code
            .trimEnd()
            .replace(pattern, (token, left) =>
              left ? left + JSON.stringify(value) : token,
            ) + tail;
      } else {
        const comma = Object.keys(headers).length ? ", " : "";
        lines[i] = line.replace(
          "{",
          "{ " + authKey + " = " + JSON.stringify(value) + comma,
        );
      }
    } else lines[i] = prefix + assignment(key, value) + tail;
    pending.delete(key);
  }
  const additions = [];
  for (const [key, v] of pending) {
    requireSetting(v !== undefined);
    additions.push(key + " = " + assignment(key, v));
  }
  lines.splice(start + 1, 0, ...additions);
  if (!existing) lines.push("");
  return lines.join(eol);
}

function merge(
  client: Client,
  raw: string | undefined,
  url: string,
  bearer: string,
) {
  const codex = client === "codex";
  const root = codex ? "mcp_servers" : "mcpServers";
  const headers = codex ? "http_headers" : "headers";
  const source = raw ?? (codex ? "" : "{}");
  const parse = (s: string): Record<string, any> =>
    codex
      ? parseToml(s, {
          unsafeKeyBehaviour: "throw",
          integersAsBigInt: "asNeeded",
        })
      : settings(s);
  const expected = parse(source);
  if (!Object.hasOwn(expected, root)) expected[root] = {};
  const servers = expected[root];
  table(servers);
  const existing = Object.hasOwn(servers, "zotracer");
  const entry = existing ? servers.zotracer : {};
  table(entry);
  const stdio = "command" in entry;
  if (existing) {
    requireSetting(
      stdio
        ? typeof entry.command === "string" && !("url" in entry)
        : typeof entry.url === "string" && !("args" in entry),
    );
    requireSetting(
      ![
        "env",
        "env_vars",
        "cwd",
        "bearer_token_env_var",
        "env_http_headers",
        "httpUrl",
        "serverUrl",
        "oauth",
        "auth",
        codex ? "headers" : "http_headers",
      ].some((k) => k in entry),
    );
    requireSetting(
      !("type" in entry) ||
        (!codex && entry.type === (stdio ? "stdio" : "http")),
    );
    requireSetting(!stdio || !(headers in entry));
  }
  const previousPort = localPort(entry.url);
  const conflict = existing && entry.url !== url;
  const disabled = entry.enabled === false || entry.disabled === true;
  if (!Object.hasOwn(entry, headers)) entry[headers] = {};
  table(entry[headers]);
  const keys = Object.keys(entry[headers]).filter(
    (k) => k.toLowerCase() === "authorization",
  );
  requireSetting(keys.length <= 1);
  const authKey = keys[0] ?? "Authorization";
  const changes = new Map<string, unknown>();
  for (const key of ["command", "args"])
    if (key in entry) changes.set(key, undefined);
  if (!codex && entry.type !== "http") changes.set("type", "http");
  if (entry.url !== url) changes.set("url", url);
  if (entry[headers][authKey] !== bearer) changes.set(headers, bearer);

  let after = source;
  for (const [key, v] of changes) {
    const path = [root, "zotracer", key];
    if (key === headers) {
      entry[key][authKey] = v;
      path.push(authKey);
    } else if (v === undefined) delete entry[key];
    else entry[key] = v;
    if (!codex)
      after =
        v === undefined
          ? removeMember(after, path)
          : applyEdits(after, modify(after, path, v, {}));
  }
  servers.zotracer = entry;
  if (codex && changes.size)
    after = patchToml(source, existing, changes, authKey);
  if (!codex && raw === undefined)
    after = JSON.stringify(expected, null, 2) + "\n";
  requireSetting(same(parse(after), expected));
  return {
    after,
    servers,
    summary: {
      conflict,
      previousPort,
      previousTransport: !existing ? undefined : stdio ? "stdio" : "http",
      disabled,
      fields: [...changes.keys()],
    },
  };
}

async function digest(text: string) {
  const { crypto, TextEncoder } = Zotero.getMainWindow();
  const data = new TextEncoder().encode(text);
  // The resulting file must still fit the connector reader for rollback.
  requireSetting(data.length <= MAX_CONFIG_BYTES);
  const bytes = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

async function backups(f: ConnectorFiles) {
  const dir = f.join(f.profile, "zotracer-research");
  f.checkPath?.(dir);
  const root = f.join(dir, "backups");
  await checkPrivateDirectory(f, root);
  return root;
}

type Backup = { file: string; hash: string };
// Keep only paths and fingerprints for the last undo. Do not retain a
// closure over the preview's plaintext snapshots or pairing credential.
function restoreAction(
  f: ConnectorFiles,
  client: Client,
  path: string,
  installed: string,
  backup?: Backup,
) {
  return async () => {
    const current = await location(f, client);
    requireSetting(current.path === path);
    const live = await f.read(path);
    requireSetting(live !== undefined && (await digest(live)) === installed);
    let original;
    if (backup) {
      await backups(f);
      f.checkPath?.(backup.file);
      original = await f.read(backup.file);
      requireSetting(
        original !== undefined && (await digest(original)) === backup.hash,
      );
    }
    requireSetting((await location(f, client)).path === path);
    await f.write(path, original, live);
  };
}

export async function personalPlan(
  f: ConnectorFiles,
  client: Client,
  port: number,
  token: string,
) {
  const { folder, path } = await location(f, client);
  const before = await f.read(path);
  const { after, servers, summary } = merge(
    client,
    before,
    "http://127.0.0.1:" + port + route,
    pairingAuthorization(client, token),
  );
  const preview = {
    client,
    port,
    ...summary,
    ...(await tracking(f, client, folder, servers)),
  };
  async function verifyFile(expected: string | undefined) {
    requireSetting(
      (await location(f, client)).path === path &&
        (await f.read(path)) === expected,
    );
  }
  let backup: Backup | undefined;
  return {
    preview,
    async verifyInstalled() {
      if (backup) {
        await backups(f);
        f.checkPath?.(backup.file);
        requireSetting((await f.read(backup.file)) === before);
      }
      await verifyFile(after);
    },
    // Until publication the original is still in memory. A damaged backup
    // must not prevent reverting a failed installation or replace newer edits.
    async rollback() {
      await verifyFile(after);
      await f.write(path, before, after);
    },
    async apply(check: () => void) {
      check();
      await verifyFile(before);
      check();
      if (before === after) return;
      const installed = await digest(after);
      if (before !== undefined) {
        // Consecutive approvals can share a clock tick. Keep both snapshots
        // without weakening the exclusive create in ConnectorFiles.write.
        const id = Zotero.getMainWindow().crypto.randomUUID();
        const hash = await digest(before);
        const file = f.join(
          await backups(f),
          `${client}-${Date.now()}-${id}.bak`,
        );
        backup = { file, hash };
        check();
        await f.write(file, before, undefined);
        requireSetting((await f.read(file)) === before);
      }
      requireSetting((await location(f, client)).path === path);
      check();
      await f.write(path, after, before);
      return restoreAction(f, client, path, installed, backup);
    },
  };
}
export type ConfigurationPreview = Awaited<
  ReturnType<typeof personalPlan>
>["preview"];
