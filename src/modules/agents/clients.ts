import { MCP_CLIENTS, isMcpAgent } from "../db/mcp";
import type { Client } from "../mcpConfig";
import type { ConnectorFiles } from "../mcpFiles";

export const agentClients = MCP_CLIENTS.filter(isMcpAgent);

// Evidence of a client (including leftover settings) does not establish that
// an executable is available or a given installation supports these actions.
type ClientFiles = Pick<
  ConnectorFiles,
  | "home"
  | "win"
  | "mac"
  | "env"
  | "join"
  | "exists"
  | "executable"
  | "nodeVersions"
>;

export async function detectClient(files: ClientFiles, client: Client) {
  const { detected } = await clientPaths(files).locate(client);
  return {
    client,
    detected,
    capabilities: {
      detection: true,
      mcpRead: true,
      mcpWrite: false,
      probe: false,
      skillRead: true,
      skillWrite: false,
      tracking: true,
    },
    // Only add a system/version after verifying the live client.
    verified: [] as { system: string; version: string }[],
  };
}

export function clientPaths(files: ClientFiles) {
  const { home, join, win, env, mac } = files;
  const absolute = (p: string) =>
    win ? /^[a-z]:[\\/]/i.test(p) : p.startsWith("/");
  const user = (...parts: string[]) => join(home, ...parts);
  const location = (key: string, fallback: string) =>
    absolute(env(key)) ? env(key) : user(fallback);
  // Resolve only the requested client's overrides. An invalid path for
  // another client must not prevent detecting or repairing this one.
  const roots: Record<Client, string> = {
    get codex() {
      return location("CODEX_HOME", ".codex");
    },
    get "claude-code"() {
      return location("CLAUDE_CONFIG_DIR", ".claude");
    },
    get cursor() {
      return user(".cursor");
    },
    get antigravity() {
      return user(".gemini", "config");
    },
    get "deepseek-harness"() {
      return location("DSH_HOME", ".dsh");
    },
    get "grok-build"() {
      return location("GROK_HOME", ".grok");
    },
    get "gemini-cli"() {
      return user(".gemini");
    },
  };
  const serverFile = (client: Client) => {
    const root = roots[client];
    switch (client) {
      case "codex":
      case "grok-build":
        return join(root, "config.toml");
      case "claude-code":
        return join(
          absolute(env("CLAUDE_CONFIG_DIR")) ? root : home,
          ".claude.json",
        );
      case "cursor":
        return join(root, "mcp.json");
      case "antigravity":
        return join(root, "mcp_config.json");
      case "gemini-cli":
        return join(root, "settings.json");
      case "deepseek-harness":
        return join(root, "cordis.patch.yml");
    }
  };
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
  const specs: Record<
    Client,
    (root: string) => [string, string[], string[], string?]
  > = {
    codex: (root) => [join(root, "hooks.json"), [root], ["codex"], "Codex"],
    "claude-code": (root) => [
      join(root, "settings.json"),
      [root, serverFile("claude-code")],
      ["claude"],
    ],
    cursor: (root) => [
      join(root, "hooks.json"),
      [root, user("AppData", "Local", "Programs", "cursor", "Cursor.exe")],
      ["cursor"],
      "Cursor",
    ],
    antigravity: (root) => [
      join(root, "hooks.json"),
      [
        serverFile("antigravity"),
        join(root, "skills"),
        user(".gemini", "antigravity"),
        user(".gemini", "antigravity-cli"),
        user(".antigravity"),
        user("AppData", "Local", "Programs", "Antigravity", "Antigravity.exe"),
      ],
      ["antigravity", "agy"],
      "Antigravity",
    ],
    "deepseek-harness": (root) => [
      serverFile("deepseek-harness"),
      [root],
      ["dsh"],
    ],
    "grok-build": (root) => [
      // Existing managed hooks live here even with a custom inventory root.
      user(".grok", "hooks", "zotracer.json"),
      [root, user(".grok")],
      ["grok"],
    ],
    "gemini-cli": (root) => [
      serverFile("gemini-cli"),
      [
        join(root, "google_accounts.json"),
        join(root, "GEMINI.md"),
        join(root, "skills"),
      ],
      ["gemini"],
    ],
  };
  return {
    roots,
    absolute,
    serverFile,
    node: () => binary(["node"], true),
    runtime: (name: string) => binary([name], name === "node"),
    async locate(client: Client) {
      const [path, signals, executables, app] = specs[client](roots[client]);
      if (mac && app)
        signals.push(
          "/Applications/" + app + ".app",
          user("Applications", app + ".app"),
        );
      // Antigravity and Gemini share their parent directory.
      const detected = !!(
        (await find(client === "antigravity" ? signals : [...signals, path])) ||
        (await binary(executables))
      );
      return { detected, path };
    },
  };
}
