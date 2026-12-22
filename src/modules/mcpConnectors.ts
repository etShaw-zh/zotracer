import type { AIStorage } from "./aiStorage";
import {
  agentClients as clients,
  clientPaths as paths,
} from "./agents/clients";
import { hookConfig, deepSeekPatch, type Client } from "./mcpConfig";
import type { ConnectorFiles } from "./mcpFiles";
import { mcpPort, validPort } from "./mcpPort";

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
type Issue = "node" | "manual" | "conflict" | "repair";
const deliveryErrors = [
  "network",
  "timeout",
  "auth",
  "rejected",
  "unavailable",
  "token",
  "port",
] as const;
type State = {
  client: Client;
  detected: boolean;
  managed: boolean;
  since: number;
  issue?: Issue;
  nameUpdate?: boolean;
  delivery?: {
    at: number;
    port: number;
    error: (typeof deliveryErrors)[number];
  };
};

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
    if (hooks.manual || bridge?.manual) issue = "manual";
    else if (!node && (detected || managed)) issue = "node";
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
      detected: detected || managed || !!hooks.manual,
      managed,
      since: connectorSince(client),
      issue,
      nameUpdate: hooks.nameUpdate,
    };
    return {
      state,
      script,
      token,
      async updateName() {
        const after = hooks.rename();
        if (after !== before) await f.write(config, after, before);
      },
      changes(connect: boolean): Snapshot[] {
        const next = hooks.change(connect, node);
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

  // A label edit must not turn receiving back on, re-pair a client or
  // rewrite a command. Re-read settings in case the user edited the file.
  async updateCodexName() {
    const plan = await this.inspect("codex", paths(this.files), "");
    await plan.updateName();
  }

  async states() {
    const locations = paths(this.files);
    const node = await locations.node();
    let runtime: Promise<Snapshot[]> | undefined;
    return Promise.all(
      clients.map(async (client): Promise<State> => {
        try {
          const { state } = await this.inspect(client, locations, node);
          if (state.managed) {
            runtime ??= this.runtimeChanges();
            if ((await runtime).length) state.issue ??= "repair";
            state.delivery = await lastFailure(this.files, state);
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

  async change(id: string, connect: boolean, enable: () => Promise<void>) {
    const client = clients.find((c) => c === id);
    if (!client) throw new Error("Unknown connector");
    const f = this.files;
    const locations = paths(f);
    const node = await locations.node();
    let plan, configs;
    try {
      plan = await this.inspect(client, locations, node);
      configs = plan.changes(connect);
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
      (!plan.state.managed ||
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
