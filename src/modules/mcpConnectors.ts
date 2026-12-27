import type { AIStorage } from "./aiStorage";
import { MCP_CLIENTS } from "./db/mcp";
import { hookConfig, deepSeekPatch, type Client } from "./mcpConfig";
import { checkPrivateDirectory, type ConnectorFiles } from "./mcpFiles";
import { mcpPort, validPort } from "./mcpPort";

const clients = MCP_CLIENTS.filter((id): id is Client => id !== "proxy");
const sinceKey = (id: string) =>
  "extensions.zotero.zotracer.mcp.connected." + id;
export const connectorSince = (id: string) =>
  Number(Zotero.Prefs.get(sinceKey(id), true)) || 0;
type Snapshot = {
  path: string;
  before: string | undefined;
  after: string | undefined;
};
function fileChanges(files: ConnectorFiles) {
  const undo: Snapshot[] = [];
  return {
    async save(change: Snapshot) {
      if (change.before === change.after) return;
      await files.write(change.path, change.after, change.before);
      undo.push(change);
    },
    async rollback() {
      for (const { path, before, after } of undo.reverse()) {
        // Never overwrite a concurrent user edit while rolling back.
        await files.write(path, before, after).catch(() => {});
      }
    },
  };
}
type Issue =
  | "node"
  | "manual"
  | "conflict"
  | "repair"
  | "hooks-disabled"
  | "other-profile";
const deliveryErrors = [
  "network",
  "timeout",
  "auth",
  "rejected",
  "unavailable",
  "token",
  "port",
] as const;
const skipClients = new Set<Client>([
  "codex",
  "workbuddy",
  "deepseek-harness",
  "cursor",
  "antigravity",
  "minimax-code",
]);
type State = {
  client: Client;
  detected: boolean;
  managed: boolean;
  since: number;
  issue?: Issue;
  nameUpdate?: boolean;
  matcherUpdate?: boolean;
  skip?: { at: number; reason: "oversize" | "validation" | "beaver-login" };
  delivery?: {
    at: number;
    port: number;
    error: (typeof deliveryErrors)[number];
  };
};

async function lastSkip(
  f: ConnectorFiles,
  { client, since }: State,
): Promise<State["skip"]> {
  if (!Number.isSafeInteger(since) || since <= 0) return;
  try {
    const raw = await f.read(f.join(f.root, client + ".skip.json"));
    if (!raw) return;
    const { at, reason } = JSON.parse(raw);
    if (
      Number.isSafeInteger(at) &&
      at >= since &&
      at <= Date.now() &&
      (reason === "beaver-login" ||
        (client === "workbuddy" &&
          (reason === "oversize" || reason === "validation")))
    )
      return { at, reason };
  } catch {
    // An optional skip notice must not mask delivery errors or pairing state.
  }
}

async function lastFailure(
  f: ConnectorFiles,
  state: State,
): Promise<State["delivery"]> {
  try {
    const raw = await f.read(f.join(f.root, state.client + ".failure.json"));
    if (!raw) return;
    const { at, port, error } = JSON.parse(raw);
    if (
      Number.isSafeInteger(at) &&
      at >= state.since &&
      at <= Date.now() &&
      (error === "port" ? port === 0 : validPort(port)) &&
      deliveryErrors.includes(error)
    )
      return { at, port, error };
  } catch {
    // An unreadable diagnostic must never prevent disconnecting a client.
  }
}

// The fixed-port installer predates the per-profile bundle fingerprint.
const fixedPortBundle =
  "0e60f19ce9f69b30d4faf493839e9003d44ac6f9ad37a16da3fc1285593c023e";

async function bundleFingerprint(source: string) {
  const { crypto, TextEncoder } = Zotero.getMainWindow();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(source.replace(/\r\n/g, "\n")),
  );
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

function paths(files: ConnectorFiles) {
  const { home, join, win, env, mac } = files;
  const absolute = (p: string) =>
    win ? /^[a-z]:[\\/]/i.test(p) : p.startsWith("/");
  const user = (...parts: string[]) => join(home, ...parts);
  const location = (key: string, fallback: string) =>
    absolute(env(key)) ? env(key) : user(fallback);
  const codex = location("CODEX_HOME", ".codex");
  const claude = location("CLAUDE_CONFIG_DIR", ".claude");
  const deepseek = location("DSH_HOME", ".dsh");
  const minimax = location("MINIMAX_DATA_DIR", ".minimax");
  const workbuddy = location("WORKBUDDY_CONFIG_DIR", ".workbuddy");
  const gemini = user(".gemini");
  const cursor = user(".cursor");
  const grok = user(".grok");
  const dirs = new Set([
    ...(win
      ? [
          join(env("ProgramFiles") || "C:\\Program Files", "nodejs"),
          user("AppData", "Roaming", "npm"),
          user(
            "AppData",
            "Local",
            "Programs",
            "cursor",
            "resources",
            "app",
            "bin",
          ),
        ]
      : [
          "/opt/homebrew/bin",
          "/usr/local/bin",
          "/usr/bin",
          user(".local", "bin"),
          user(".volta", "bin"),
          user(".nvm", "current", "bin"),
        ]),
    ...env("PATH")
      .split(win ? ";" : ":")
      .filter(absolute)
      .slice(0, 64),
  ]);
  async function find(candidates: string[], probe = files.exists) {
    for (const p of candidates) if (await probe(p).catch(() => false)) return p;
    return "";
  }
  async function binary(names: string[], node = false) {
    const suffixes = win ? (node ? [".exe"] : [".exe", ".cmd", ".bat"]) : [""];
    const candidates = Array.from(dirs).flatMap((d) =>
      names.flatMap((n) => suffixes.map((s) => join(d, n + s))),
    );
    if (node && files.nodeVersions)
      candidates.push(...(await files.nodeVersions().catch(() => [])));
    return find(candidates, files.executable);
  }
  type Spec = [string, string[], string[], string?];
  const windowsApp = (name: string) =>
    user("AppData", "Local", "Programs", name, name + ".exe");
  const specs: Record<Exclude<Client, "trae">, Spec> = {
    codex: [join(codex, "hooks.json"), [codex], ["codex"], "Codex"],
    "claude-code": [
      join(claude, "settings.json"),
      [claude, user(".claude.json")],
      ["claude"],
    ],
    cursor: [
      join(cursor, "hooks.json"),
      [cursor, user("AppData", "Local", "Programs", "cursor", "Cursor.exe")],
      ["cursor"],
      "Cursor",
    ],
    antigravity: [
      join(gemini, "config", "hooks.json"),
      [
        join(gemini, "antigravity"),
        join(gemini, "antigravity-cli"),
        user(".antigravity"),
        user("AppData", "Local", "Programs", "Antigravity", "Antigravity.exe"),
      ],
      ["antigravity", "agy"],
      "Antigravity",
    ],
    "deepseek-harness": [
      join(deepseek, "cordis.patch.yml"),
      [deepseek],
      ["dsh"],
    ],
    "minimax-code": [
      join(minimax, "hooks.json"),
      [minimax, ...(win ? [windowsApp("MiniMax Code")] : [])],
      ["mcode"],
      "MiniMax Code",
    ],
    workbuddy: [
      join(workbuddy, "settings.json"),
      [workbuddy, ...(win ? [windowsApp("WorkBuddy")] : [])],
      ["workbuddy"],
      "WorkBuddy",
    ],
    "grok-build": [join(grok, "hooks", "zotracer.json"), [grok], ["grok"]],
    "gemini-cli": [
      join(gemini, "settings.json"),
      [join(gemini, "google_accounts.json"), join(gemini, "GEMINI.md")],
      ["gemini"],
    ],
  };
  async function locateSpec(
    [path, signals, executables, app]: Spec,
    includePath = true,
  ) {
    const detected = !!(
      (await find(includePath ? [...signals, path] : signals)) ||
      (mac &&
        app &&
        (await find([
          "/Applications/" + app + ".app",
          user("Applications", app + ".app"),
        ]))) ||
      (await binary(executables))
    );
    return { detected, path };
  }

  async function locateTrae() {
    // The IDEs have distinct user settings. A bare ~/.trae may belong
    // to the CLI or be created by Trae CN, so require an IDE signal.
    const cn = await locateSpec([
      user(".trae-cn", "hooks.json"),
      [user(".trae-cn"), ...(win ? [windowsApp("Trae CN")] : [])],
      ["trae-cn"],
      "Trae CN",
    ]);
    const global = await locateSpec([
      user(".trae", "hooks.json"),
      [
        user(".trae", "extensions"),
        user(".trae", "argv.json"),
        ...(win ? [windowsApp("Trae")] : []),
      ],
      ["trae"],
      "Trae",
    ]);
    if (!cn.detected) return global;
    if (!global.detected) return cn;
    // Never move or duplicate an existing hook when a second IDE appears.
    const [a, b] = await Promise.all([
      files.read(cn.path),
      files.read(global.path),
    ]);
    const hasHook = (text?: string) => text?.includes("mcp-activity.cjs");
    if (hasHook(a) && hasHook(b))
      throw new Error("Multiple TRAE configurations");
    return hasHook(b) ? global : cn;
  }

  return {
    node: () => binary(["node"], true),
    locate: (client: Client) =>
      client === "trae"
        ? locateTrae()
        : locateSpec(specs[client], client !== "antigravity"),
  };
}

// Skill installation needs only the presence of an agent, not a working
// Node runtime, configured hooks, or a reporting credential.
export async function detectedAgents(files: ConnectorFiles) {
  const locations = paths(files);
  const found = await Promise.all(
    clients.map(async (client) => {
      const location = await locations.locate(client).catch(() => null);
      return location?.detected ? client : undefined;
    }),
  );
  return found.filter((client): client is Client => !!client);
}

export class McpConnectors {
  constructor(
    private files: ConnectorFiles,
    private vault: Pick<AIStorage, "getMcpToken" | "saveMcpToken">,
  ) {}

  private async runtimeChanges(): Promise<Snapshot[]> {
    const f = this.files;
    const script = f.join(f.root, "mcp-activity.cjs");
    const fingerprint = f.join(f.root, "mcp-activity.sha256");
    const port = f.join(f.root, "port");
    const [source, old, previousPort, previousHash] = await Promise.all([
      f.script(),
      f.read(script),
      f.read(port),
      f.read(fingerprint),
    ]);
    if (!source) throw new Error("Missing bundled hook");
    // Only upgrade the previously installed bundle, preserving user edits.
    if (
      old !== undefined &&
      source !== old &&
      (await bundleFingerprint(old)) !== (previousHash ?? fixedPortBundle)
    )
      throw new Error("Customized activity script");
    return [
      { path: port, before: previousPort, after: String(mcpPort()) },
      { path: script, before: old, after: source },
      {
        path: fingerprint,
        before: previousHash,
        after: await bundleFingerprint(source),
      },
    ].filter((change) => change.before !== change.after);
  }

  /** Keep existing user-level commands and credentials stable across restarts. */
  async syncManaged() {
    if (!clients.some(connectorSince)) return;
    const { save, rollback } = fileChanges(this.files);
    try {
      for (const change of await this.runtimeChanges()) await save(change);
    } catch (error) {
      await rollback();
      throw error;
    }
  }

  // Check just the existing Codex rule. A historical pairing timestamp alone
  // doesn't prove that kujenga's hook is still routed to this profile.
  async codexHookHere() {
    const f = this.files;
    const { path } = await paths(f).locate("codex");
    const hooks = hookConfig(
      "codex",
      await f.read(path),
      f.join(f.root, "mcp-activity.cjs"),
    );
    return hooks.installed && !hooks.matcherUpdate;
  }

  private async inspect(
    client: Client,
    locations: ReturnType<typeof paths>,
    node: string,
  ) {
    const f = this.files;
    const { path, detected } = await locations.locate(client);
    const script = f.join(f.root, "mcp-activity.cjs");
    const token = f.join(f.root, client + ".token");
    const deep = client === "deepseek-harness";
    const config = deep ? f.join(f.root, "deepseek-hooks.json") : path;
    const before = await f.read(config);
    const patch = deep ? await f.read(path) : undefined;
    const preferred = Zotero.Prefs.get(
      "extensions.zotero.zotracer.dashboard.language",
      true,
    );
    const language =
      typeof preferred === "string" && preferred && preferred !== "auto"
        ? preferred
        : Zotero.locale || "en";
    const hooks = hookConfig(client, before, script, language);
    const bridge = deep ? deepSeekPatch(patch, config) : undefined;
    const installed = hooks.installed && (!bridge || bridge.installed);
    const managed = !!(
      connectorSince(client) ||
      hooks.installed ||
      bridge?.installed
    );
    let issue: Issue | undefined;
    if (hooks.disabled) issue = "hooks-disabled";
    else if (hooks.manual || bridge?.manual) issue = "manual";
    else if (!node && (detected || managed)) issue = "node";
    else if (hooks.otherProfile) issue = "other-profile";
    else if (
      managed &&
      (!installed ||
        !connectorSince(client) ||
        !(await f.exists(token)) ||
        !(await f.exists(script)) ||
        !hooks.command?.startsWith('"' + node + '" '))
    )
      issue = "repair";
    const state: State = {
      client,
      detected: detected || managed || !!hooks.manual || hooks.otherProfile,
      managed,
      since: connectorSince(client),
      issue,
      nameUpdate: hooks.nameUpdate,
    };
    return {
      state,
      installed,
      script,
      token,
      matcherUpdate: hooks.matcherUpdate,
      async updateMatcher() {
        const after = hooks.updateMatcher();
        if (after !== before) await f.write(config, after, before);
      },
      async updateName() {
        const after = hooks.rename();
        if (after !== before) await f.write(config, after, before);
      },
      changes(connect: boolean, switchProfile: boolean): Snapshot[] {
        const next = hooks.change(connect, node, switchProfile);
        return [
          {
            path: config,
            before,
            after: deep && !connect && next?.trim() === "{}" ? undefined : next,
          },
          ...(bridge
            ? [{ path, before: patch, after: bridge.change(connect) }]
            : []),
        ];
      },
    };
  }

  /** Explicit setup only. Never edit the user's Codex servers or Python environment. */
  async prepareKujenga(): Promise<string> {
    const f = this.files;
    const locations = paths(f);
    const plan = await this.inspect("codex", locations, await locations.node());
    if (
      !plan.state.managed ||
      plan.state.issue ||
      plan.matcherUpdate ||
      (await this.runtimeChanges()).length
    )
      throw new Error("Connect Codex and update its hook first");
    const token = await this.vault.getMcpToken("codex");
    if (!token || (await f.read(plan.token)) !== token)
      throw new Error("Repair Codex pairing first");

    const script = f.join(f.root, "kujenga-mcp.py");
    const fingerprint = f.join(f.root, "kujenga-mcp.sha256");
    const [source, old, previousHash] = await Promise.all([
      f.script("kujenga-mcp.py"),
      f.read(script),
      f.read(fingerprint),
    ]);
    if (!source) throw new Error("Missing bundled kujenga launcher");
    if (
      old !== undefined &&
      old !== source &&
      (await bundleFingerprint(old)) !== previousHash
    )
      throw new Error("Customized kujenga launcher");

    const python = f.join(
      f.profile,
      "kujenga-mcp",
      "venv",
      ...(f.win ? ["Scripts", "python.exe"] : ["bin", "python"]),
    );
    const command = (await (f.executable ?? f.exists)(python))
      ? python
      : f.win
        ? "python"
        : "python3";
    const hash = await bundleFingerprint(source);
    const { save, rollback } = fileChanges(f);
    try {
      await save({ path: script, before: old, after: source });
      await save({ path: fingerprint, before: previousHash, after: hash });
    } catch (error) {
      await rollback();
      throw error;
    }
    return [
      "[mcp_servers.kujenga-zotero]",
      "command = " + JSON.stringify(command),
      'args = ["-IB", ' + JSON.stringify(script) + "]",
      'enabled_tools = ["zotero_search_items", "zotero_item_metadata", "zotero_item_fulltext"]',
    ].join("\n");
  }

  // A label edit must not turn receiving back on, re-pair a client or
  // rewrite a command. Re-read settings in case the user edited the file.
  async updateCodexName() {
    const plan = await this.inspect("codex", paths(this.files), "");
    await plan.updateName();
  }

  // Only an explicit update can broaden a third-party client's hook scope.
  // Leave its command, user edits, credentials and the receiver switch alone.
  async updateMatcher(id: string) {
    const client = clients.find((c) => c === id);
    if (!client) throw new Error("Unknown connector");
    const locations = paths(this.files);
    const plan = await this.inspect(client, locations, await locations.node());
    if (
      plan.state.issue ||
      !plan.state.managed ||
      (await this.runtimeChanges()).length
    )
      throw new Error("Unavailable hook");
    await plan.updateMatcher();
  }

  async states() {
    const locations = paths(this.files);
    const node = await locations.node();
    let runtime: Promise<Snapshot[]> | undefined;
    return Promise.all(
      clients.map(async (client): Promise<State> => {
        try {
          const { state, installed, matcherUpdate } = await this.inspect(
            client,
            locations,
            node,
          );
          if (state.managed) {
            runtime ??= this.runtimeChanges();
            if ((await runtime).length) state.issue ??= "repair";
            if (!state.issue && matcherUpdate) state.matcherUpdate = true;
            state.delivery = await lastFailure(this.files, state);
            if (installed && skipClients.has(client))
              state.skip = await lastSkip(this.files, state);
          }
          return state;
        } catch {
          return {
            client,
            detected: true,
            managed: !!connectorSince(client),
            since: connectorSince(client),
            issue: "conflict",
          };
        }
      }),
    );
  }

  async change(
    id: string,
    connect: boolean,
    enable: () => Promise<void>,
    switchProfile = false,
  ) {
    const client = clients.find((c) => c === id);
    if (!client) throw new Error("Unknown connector");
    if (switchProfile && !connect) throw new Error("Invalid profile switch");
    const f = this.files;
    if (connect) await checkPrivateDirectory(f, f.root);
    const locations = paths(f);
    const node = await locations.node();
    let plan, configs;
    try {
      plan = await this.inspect(client, locations, node);
      configs = plan.changes(connect, switchProfile);
    } catch (error) {
      // A user edit can prevent removing a command. Still allow revocation
      // without rewriting the changed file.
      if (connect || !connectorSince(client)) throw error;
      await this.vault.saveMcpToken("", client);
      Zotero.Prefs.set(sinceKey(client), "0", true);
      const tokenPath = f.join(f.root, client + ".token");
      const old = await f.read(tokenPath);
      if (old !== undefined) await f.write(tokenPath, undefined, old);
      return "revoked";
    }
    const commandPaths = node + plan.script;
    if (
      connect &&
      (!plan.state.detected ||
        !node ||
        /["`$%!]/.test(commandPaths) ||
        Array.from(commandPaths).some((c) => c.charCodeAt(0) < 32))
    )
      throw new Error("Unavailable client or runtime");
    if (!connect && !plan.state.managed) return;
    const previous = await this.vault.getMcpToken(client);
    const { save, rollback } = fileChanges(f);
    const oldToken = await f.read(plan.token);
    const failure = plan.state.managed
      ? await lastFailure(f, plan.state)
      : undefined;
    const fresh =
      connect &&
      (switchProfile ||
        !plan.state.managed ||
        !/^[0-9a-f]{32}$/.test(previous) ||
        plan.state.issue === "repair" ||
        failure?.error === "token" ||
        failure?.error === "auth" ||
        oldToken !== previous);
    const token = connect ? (fresh ? randomToken() : previous) : "";
    const prior = plan.state.since;
    try {
      if (connect)
        for (const change of await this.runtimeChanges()) await save(change);
      if (previous !== token) await this.vault.saveMcpToken(token, client);
      await save({
        path: plan.token,
        before: oldToken,
        after: token || undefined,
      });
      for (const change of configs) await save(change);
      Zotero.Prefs.set(
        sinceKey(client),
        String(connect ? (fresh ? Date.now() : prior) : 0),
        true,
      );
      if (connect) await enable();
      // Clear a previous failure after repair, unless another delivery
      // replaced it during setup. A diagnostic is never part of pairing.
      if (failure)
        await f
          .write(
            f.join(f.root, client + ".failure.json"),
            undefined,
            JSON.stringify(failure),
          )
          .catch(() => {});
    } catch (error) {
      await rollback();
      if (previous !== token) await this.vault.saveMcpToken(previous, client);
      Zotero.Prefs.set(sinceKey(client), String(prior), true);
      throw error;
    }
  }
}

export function randomToken() {
  const bytes = new Uint8Array(16);
  Zotero.getMainWindow().crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}
