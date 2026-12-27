/** Secrets use Gecko's encrypted login vault; usage contains aggregate metadata only. */
const USAGE_PREF = "extensions.zotero.zotracer.ai.usage.v1";
const VAULT_ORIGIN = "chrome://zotracer";
type Kind = "generation" | "models";
export interface AIUsageEvent {
  provider: string;
  endpoint: string;
  model: string;
  kind: Kind;
  phase: "start" | "finish";
  success?: boolean;
  usage?: { input: number | null; output: number | null; total: number | null };
}
export interface AIUsageRow {
  provider: string;
  endpoint: string;
  model: string;
  kind: Kind;
  calls: number;
  succeeded: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  knownInput: number;
  knownOutput: number;
  knownTotal: number;
  unknownUsage: number;
}
interface Dependencies {
  getLoginManager(): any;
  createLogin(): any;
  getPref(key: string): unknown;
  setPref(key: string, value: string): void;
}
function text(value: unknown, max: number): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    Array.from(value).some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
  )
    throw new Error("Invalid AI profile metadata");
  return value.trim();
}
export function canonicalAIEndpoint(value: unknown): string {
  const endpoint = new URL(text(value, 2048));
  if (
    !["https:", "http:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw new Error(
      "Invalid AI endpoint: use an HTTP(S) URL without credentials, query or fragment",
    );
  return endpoint.href;
}
function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}
function add(a: number, b: number): number {
  if (!Number.isSafeInteger(a + b))
    throw new Error("AI usage counter limit exceeded");
  return a + b;
}
export class AIStorage {
  constructor(
    private dependencies: Dependencies = {
      getLoginManager: () =>
        (Components.classes as any)["@mozilla.org/login-manager;1"].getService(
          Components.interfaces.nsILoginManager,
        ),
      createLogin: () =>
        (Components.classes as any)[
          "@mozilla.org/login-manager/loginInfo;1"
        ].createInstance(Components.interfaces.nsILoginInfo),
      getPref: (key) => Zotero.Prefs.get(key, true),
      setPref: (key, value) => {
        Zotero.Prefs.set(key, value, true);
      },
    },
  ) {}
  private scope(provider: unknown, endpoint: unknown): string {
    return JSON.stringify([text(provider, 80), canonicalAIEndpoint(endpoint)]);
  }
  async getAIKey(provider: string, endpoint: string): Promise<string> {
    return this.readSecret(this.scope(provider, endpoint));
  }
  // Provider realms are JSON arrays. A separate realm keeps pairing tokens
  // out of the model configuration, including user-defined providers.
  getMcpToken(client?: string) {
    return this.readSecret(client ? "mcp-connector/" + client : "mcp-receiver");
  }
  saveMcpToken(token: string, client?: string) {
    return this.writeSecret(
      client ? "mcp-connector/" + client : "mcp-receiver",
      token,
    );
  }
  private async findKeyLogin(manager: any, realm: string) {
    await manager.initializationPromise;
    // Zotero 11 keeps a throwing findLogins stub.
    const matches =
      typeof manager.searchLoginsAsync === "function"
        ? await manager.searchLoginsAsync({
            origin: VAULT_ORIGIN,
            httpRealm: realm,
          })
        : manager.findLogins(VAULT_ORIGIN, null, realm);
    return matches.find((login: any) => login.username === "apikey");
  }
  private async readSecret(realm: string): Promise<string> {
    const login = await this.findKeyLogin(
      this.dependencies.getLoginManager(),
      realm,
    );
    return login?.password || "";
  }
  async saveAIKey(
    provider: string,
    endpoint: string,
    key: string,
  ): Promise<void> {
    return this.writeSecret(this.scope(provider, endpoint), key);
  }
  private async writeSecret(realm: string, key: string): Promise<void> {
    if (
      typeof key !== "string" ||
      key.length > 16384 ||
      Array.from(key).some((char) => [0, 10, 13].includes(char.charCodeAt(0)))
    )
      throw new Error("Invalid AI API key");
    const manager = this.dependencies.getLoginManager();
    const existing = await this.findKeyLogin(manager, realm);
    if (!key) {
      if (!existing) return;
      if (typeof manager.removeLoginAsync === "function")
        await manager.removeLoginAsync(existing);
      else manager.removeLogin(existing);
      return;
    }
    const login = this.dependencies.createLogin();
    login.init(VAULT_ORIGIN, null, realm, "apikey", key, "", "");
    if (!existing) await manager.addLoginAsync(login);
    else if (typeof manager.modifyLoginAsync === "function")
      await manager.modifyLoginAsync(existing, login);
    else manager.modifyLogin(existing, login);
  }
  private metadata(
    event: Pick<AIUsageEvent, "provider" | "endpoint" | "model" | "kind">,
  ) {
    const provider = text(event.provider, 80),
      endpoint = canonicalAIEndpoint(event.endpoint),
      model = text(event.model, 256);
    if (event.kind !== "generation" && event.kind !== "models")
      throw new Error("Invalid AI usage kind");
    return { provider, endpoint, model, kind: event.kind };
  }
  async getAIUsage(): Promise<{ rows: AIUsageRow[] }> {
    const raw = this.dependencies.getPref(USAGE_PREF);
    if (!raw) return { rows: [] };
    const parsed = JSON.parse(String(raw));
    if (!Array.isArray(parsed.rows)) throw new Error("Invalid saved AI usage");
    return {
      rows: parsed.rows.map((value: AIUsageRow) => {
        const row = { ...this.metadata(value) } as AIUsageRow;
        for (const field of [
          "calls",
          "succeeded",
          "failed",
          "inputTokens",
          "outputTokens",
          "totalTokens",
          "knownInput",
          "knownOutput",
          "knownTotal",
          "unknownUsage",
        ] as const)
          row[field] = count(value[field]);
        return row;
      }),
    };
  }
  async recordAIUsage(event: AIUsageEvent): Promise<{ rows: AIUsageRow[] }> {
    const metadata = this.metadata(event);
    if (event.phase !== "start" && event.phase !== "finish")
      throw new Error("Invalid AI usage phase");
    if (event.phase === "finish" && typeof event.success !== "boolean")
      throw new Error("AI usage finish requires success");
    const result = await this.getAIUsage();
    let row = result.rows.find(
      (row) =>
        row.provider === metadata.provider &&
        row.endpoint === metadata.endpoint &&
        row.model === metadata.model &&
        row.kind === metadata.kind,
    );
    if (!row) {
      row = {
        ...metadata,
        calls: 0,
        succeeded: 0,
        failed: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        knownInput: 0,
        knownOutput: 0,
        knownTotal: 0,
        unknownUsage: 0,
      };
      result.rows.push(row);
    }
    if (event.phase === "start") row.calls = add(row.calls, 1);
    else {
      const outcome = event.success ? "succeeded" : "failed";
      row[outcome] = add(row[outcome], 1);
      if (event.kind === "generation") {
        let complete = true;
        for (const [source, target, known] of [
          ["input", "inputTokens", "knownInput"],
          ["output", "outputTokens", "knownOutput"],
          ["total", "totalTokens", "knownTotal"],
        ] as const) {
          const value = event.usage?.[source];
          if (
            typeof value === "number" &&
            Number.isSafeInteger(value) &&
            value >= 0
          ) {
            row[target] = add(row[target], value);
            row[known] = add(row[known], 1);
          } else complete = false;
        }
        if (!complete) row.unknownUsage = add(row.unknownUsage, 1);
      }
    }
    this.dependencies.setPref(USAGE_PREF, JSON.stringify(result));
    return result;
  }
}
