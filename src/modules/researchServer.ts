import { ResearchUpdates } from "./researchUpdates";
import { primarySkill } from "./researchUpdateFeed";
import { openSkillFolder } from "./skillFolder";
import { SkillManager } from "./skillManager";
import { applyDefinitions } from "./researchDefinitions";
import { AIStorage } from "./aiStorage";
import { COLLECTION_PREF, excludedItemKeys } from "./collectionScope";
import type { DatabaseManager } from "./database";
import type { McpReceiver } from "./mcpReceiver";
import {
  MCP_CLIENTS,
  isMcpAgent,
  type McpAgent,
  type McpActivityInput,
} from "./db/mcp";
import { localConnectorFiles, type ConnectorFiles } from "./mcpFiles";
import { randomToken } from "./mcpConnectors";
import { listeningPort, mcpPort } from "./mcpPort";
import { contextTools } from "./researchContext";
import { libraryTools } from "./researchLibrary";
import {
  dispatchResearch,
  type Request,
  type Response,
} from "./researchProtocol";
import {
  clearSecrets,
  packagedAssets,
  route,
  setupGuide,
  stageSetup,
  type Assets,
} from "./researchSetup";
import { ResearchError, type ResearchTool } from "./researchTool";

const pref = "extensions.zotero.zotracer.research.";
const key = (client: McpAgent) => "research/" + client;
const get = (name: string) => Zotero.Prefs.get(pref + name, true);
const set = (name: string, value: string | boolean) =>
  Zotero.Prefs.set(pref + name, value, true);
const paired = (client: McpAgent) => get("paired." + client) === true;
const tools = [...libraryTools, ...contextTools];
const actions: Record<string, McpActivityInput["action"]> = {
  search_papers: "search",
  check_duplicates: "search",
  get_paper: "metadata",
  read_pdf: "fulltext",
  get_annotations: "annotations",
  get_notes: "notes",
  find_related_notes: "notes",
};
function chinese() {
  const locale = Zotero.Prefs.get(
    "extensions.zotero.zotracer.dashboard.language",
    true,
  );
  return /^zh/i.test(
    typeof locale === "string" && locale && locale !== "auto"
      ? locale
      : Zotero.locale,
  );
}
type Dependencies = {
  vault: Pick<AIStorage, "getMcpToken" | "saveMcpToken">;
  files: () => ConnectorFiles;
  assets: () => Promise<Assets>;
  approve: (
    client: McpAgent,
    tool: string,
    args: Record<string, unknown>,
  ) => boolean;
};
function approve(
  client: McpAgent,
  tool: string,
  args: Record<string, unknown>,
) {
  const zh = chinese();
  const paper = tool === "save_paper";
  const label = zh
    ? paper
      ? "添加文献到个人文库？"
      : "在个人文库中新建笔记？"
    : paper
      ? "Add a paper to your personal library?"
      : "Create a note in your personal library?";
  const target = typeof args.itemKey === "string" ? " · " + args.itemKey : "";
  const summary = [args.title, args.doi, args.content]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 650);
  return Zotero.getMainWindow().confirm(
    "ZoTracer · " + client + target + "\n\n" + label + "\n\n" + summary,
  );
}

export class ResearchServer {
  private endpoint?: (typeof Zotero.Server.Endpoints)[string];
  private stopped = false;
  private revision = 0;
  private generations = new Map<McpAgent, number>();
  private busy = false;
  private running = 0;
  private writing = false;
  private bundle?: Promise<Assets>;
  private deps: Dependencies;
  readonly updates: ResearchUpdates;
  readonly skills: SkillManager;
  constructor(
    private db: DatabaseManager,
    private tracker: McpReceiver,
    _version: string,
    deps?: Partial<Dependencies>,
  ) {
    this.deps = {
      vault: new AIStorage(),
      files: localConnectorFiles,
      assets: packagedAssets,
      approve,
      ...deps,
    };
    this.updates = new ResearchUpdates({
      files: this.deps.files,
      builtinSkill: async () => (await this.builtin()).skill,
      active: () => this.active(),
      clients: () => MCP_CLIENTS.filter(isMcpAgent).filter(paired),
      pairing: () => this.busy || this.skills.synchronizing,
      onSkillChanged: (id, bundle) => this.skills.synchronize(id, bundle),
    });
    this.skills = new SkillManager({
      files: this.deps.files,
      builtin: async () => (await this.builtin()).skill,
      updates: this.updates,
      stopped: () => this.stopped,
    });
    if (
      get("enabled") === true &&
      Zotero.Server?.Endpoints &&
      !Zotero.Server.Endpoints[route]
    )
      this.register();
  }

  private builtin() {
    return (this.bundle ??= this.deps.assets().catch((error) => {
      this.bundle = undefined;
      throw error;
    }));
  }
  private async assets(): Promise<Assets> {
    await this.updates.ready;
    const builtin = await this.builtin();
    return {
      skill: this.updates.skill ?? builtin.skill,
      bridge: builtin.bridge,
    };
  }
  private active() {
    return (
      !this.stopped &&
      !!this.endpoint &&
      Zotero.Server?.Endpoints?.[route] === this.endpoint
    );
  }
  private register() {
    if (this.active()) return;
    if (
      this.stopped ||
      !Zotero.Server?.Endpoints ||
      Zotero.Server.Endpoints[route]
    )
      throw new Error("ZoTracer endpoint unavailable");
    const handle = (req: Request) => this.receive(req, Endpoint);
    class Endpoint {
      supportedMethods = ["POST", "GET", "DELETE"];
      supportedDataTypes = ["application/json"];
      init(req: Request) {
        return handle(req);
      }
    }
    this.endpoint = Endpoint;
    Zotero.Server.Endpoints[route] = Endpoint;
  }
  private unregister() {
    if (this.active()) delete Zotero.Server.Endpoints[route];
    this.endpoint = undefined;
    this.revision++;
  }
  stop() {
    this.updates.stop();
    this.unregister();
    this.stopped = true;
  }
  status() {
    const clients = MCP_CLIENTS.filter(isMcpAgent).filter(paired);
    const last: Record<string, number> = {};
    for (const id of clients) {
      const time = Number(get("last." + id));
      if (time > 0) last[id] = time;
    }
    return {
      enabled: this.active(),
      listening: !!listeningPort(),
      url: "http://127.0.0.1:" + mcpPort() + route,
      tracking: get("tracking") !== false,
      context: get("context") === true,
      write: get("write") === true,
      paired: clients,
      last,
      skillVersion: this.updates.getState().skill.version,
      mcpVersion: this.updates.getState().mcp.version,
    };
  }
  async setEnabled(enabled: boolean) {
    if (this.stopped || this.busy || typeof enabled !== "boolean")
      throw new Error("Unavailable");
    if (enabled) {
      this.register();
      try {
        set("enabled", true);
      } catch (error) {
        this.unregister();
        throw error;
      }
    } else {
      this.unregister();
      set("enabled", false);
    }
    this.updates.schedule();
  }
  async setPermission(
    name: "write" | "context" | "tracking",
    enabled: boolean,
  ) {
    if (
      !this.active() ||
      !["context", "write", "tracking"].includes(name) ||
      typeof enabled !== "boolean"
    )
      throw new Error("Unavailable");
    set(name, enabled);
    this.revision++;
  }
  async openSkillFolder(client: string, id: string) {
    if (!isMcpAgent(client)) throw new Error("Unknown client");
    await this.updates.ready;
    return openSkillFolder(
      this.deps.files(),
      client,
      id,
      () =>
        !this.stopped &&
        !this.skills.synchronizing &&
        !this.updates.synchronizing &&
        (id === primarySkill ||
          this.updates.getState().skills.some((skill) => skill.id === id)),
    );
  }
  pair(client: string) {
    return this.stage(client, true);
  }
  instructions(client: string) {
    return this.stage(client, false);
  }
  private async stage(client: string, create: boolean) {
    if (
      !this.active() ||
      this.busy ||
      this.updates.synchronizing ||
      !listeningPort() ||
      !isMcpAgent(client)
    )
      throw new Error("Unavailable");
    this.busy = true;
    const vault = this.deps.vault;
    try {
      const existing = paired(client);
      if (!existing && !create) throw new Error("Not paired");
      const files = this.deps.files();
      const assets = await this.assets();
      const token = existing
        ? await vault.getMcpToken(key(client))
        : randomToken();
      if (!/^[a-f0-9]{32}$/.test(token))
        throw new Error("Revoke and pair again");
      if (!existing) await vault.saveMcpToken(token, key(client));
      try {
        await stageSetup(files, client, token, this.status().url, assets);
        if (!this.active()) throw new Error("Stopped");
        if (!existing) {
          set("last." + client, "0");
          set("paired." + client, true);
        }
        return setupGuide(files, client, chinese());
      } catch (error) {
        if (!existing) {
          await vault.saveMcpToken("", key(client)).catch(() => {});
          await clearSecrets(files, client).catch(() => {});
        }
        throw error;
      }
    } finally {
      this.busy = false;
    }
  }
  async revoke(client: string) {
    if (
      !isMcpAgent(client) ||
      this.stopped ||
      this.busy ||
      this.updates.synchronizing
    )
      throw new Error("Unavailable");
    this.busy = true;
    try {
      set("paired." + client, false);
      this.generations.set(client, (this.generations.get(client) ?? 0) + 1);
      set("last." + client, "0");
      const results = await Promise.allSettled([
        this.deps.vault.saveMcpToken("", key(client)),
        clearSecrets(this.deps.files(), client),
      ]);
      if (results.some((r) => r.status === "rejected"))
        throw new Error("Pairing revoked. Check local files.");
    } finally {
      this.busy = false;
    }
  }

  private async receive(
    req: Request,
    endpoint: typeof this.endpoint,
  ): Promise<Response> {
    if (!this.active() || this.endpoint !== endpoint) return 403;
    const { headers, method } = req;
    const port = listeningPort();
    if (
      !port ||
      "origin" in headers ||
      !["127.0.0.1:" + port, "localhost:" + port].includes(headers.host)
    )
      return 403;
    if (method !== "POST") return [405, { Allow: "POST" }, ""];
    if (Number(headers["content-length"]) > 512 * 1024) return 413;
    const auth = /^Bearer zt3\.([a-z0-9-]+)\.([a-f0-9]{32})$/i.exec(
      headers.authorization ?? "",
    );
    if (!auth || !isMcpAgent(auth[1]) || !paired(auth[1])) return 401;
    const client = auth[1];
    const revision = this.revision;
    const generation = this.generations.get(client);
    const check = () => {
      if (
        !this.active() ||
        this.endpoint !== endpoint ||
        this.revision !== revision ||
        this.generations.get(client) !== generation ||
        !paired(client)
      )
        throw new ResearchError("Access changed. Check ZoTracer permissions.");
    };
    if (this.running >= 8) return 503;
    this.running++;
    try {
      if ((await this.deps.vault.getMcpToken(key(client))) !== auth[2])
        return 401;
      await this.updates.ready;
      check();
      const definitions = this.updates.definitions;
      const permissions = this.status();
      const available = tools.filter(
        (t) => t.permission === "read" || permissions[t.permission],
      );
      return await dispatchResearch(req, {
        definitions,
        available: applyDefinitions(definitions, available),
        skill: async () => {
          const { skill } = await this.assets();
          check();
          return skill;
        },
        call: async (tool, args) => {
          const write = tool.permission === "write";
          if (write && this.writing)
            throw new ResearchError(
              "A save is pending. Verify that result first.",
            );
          if (write) this.writing = true;
          try {
            return await this.run(client, tool, args, check);
          } finally {
            if (write) this.writing = false;
          }
        },
      });
    } catch {
      return 503;
    } finally {
      this.running--;
    }
  }

  private async run(
    client: McpAgent,
    tool: ResearchTool,
    args: Record<string, unknown>,
    checkAccess: () => void,
  ) {
    checkAccess();
    if (
      tool.permission === "write" &&
      !this.deps.approve(client, tool.name, args)
    )
      throw new ResearchError(
        "Save cancelled. Keep the draft without retrying.",
      );
    const libraryID = Zotero.Libraries.userLibraryID;
    const generation = this.generations.get(client);
    const exclusions = Zotero.Prefs.get(COLLECTION_PREF, true);
    const blocked = new Set<string>(
      JSON.parse((await excludedItemKeys()) || "[]"),
    );
    const allowed = (item: any) =>
      !!item &&
      !item.deleted &&
      item.libraryID === libraryID &&
      !blocked.has("library:" + libraryID + ":key:" + item.key);
    const check = () => {
      checkAccess();
      if (
        Zotero.Libraries.userLibraryID !== libraryID ||
        exclusions !== Zotero.Prefs.get(COLLECTION_PREF, true)
      )
        throw new ResearchError("Library scope changed.");
    };
    check();
    const result = await tool.run(args, {
      libraryID,
      db: this.db,
      radar: this.db.radar,
      allowed,
      check,
    });
    const skipped =
      tool.permission === "write" &&
      (result.data as { created?: boolean })?.created === false;
    // A duplicate check did not write anything and can contain private metadata.
    const canReturnReceipt = tool.permission === "write" && !skipped;
    if (!canReturnReceipt) check();
    let response = result.data;
    if (
      !skipped &&
      tool.permission !== "context" &&
      this.active() &&
      this.generations.get(client) === generation &&
      paired(client) &&
      get("tracking") !== false
    ) {
      const keys = [...new Set(result.itemKeys ?? [])];
      const action = tool.permission === "write" ? "write" : actions[tool.name];
      const multiple = action === "search" || keys.length > 1;
      const event: McpActivityInput = {
        client,
        service: "zotracer",
        tool: tool.name,
        action,
        callId: randomToken(),
        libraryId: libraryID,
        resultCount: result.resultCount,
        ...(multiple
          ? {
              articles: keys.map((itemKey) => ({
                libraryId: libraryID,
                itemKey,
              })),
            }
          : { itemKey: keys[0] }),
      };
      // The operation already succeeded. A history-store failure cannot turn
      // a saved paper into a request for the client to repeat the write.
      try {
        const recorded = await this.tracker.recordNative(event);
        if (!recorded) throw new Error("Activity not recorded");
        if (
          this.active() &&
          this.generations.get(client) === generation &&
          paired(client)
        )
          set("last." + client, String(Date.now()));
      } catch {
        response = {
          ...(result.data as Record<string, unknown>),
          trackingWarning: "Activity unavailable. Do not repeat the operation.",
        };
      }
    }
    // Recording may wait for the SQLite queue. Revalidate before handing
    // off data even when storage failed while permission was being revoked.
    if (!canReturnReceipt) check();
    return response;
  }
}
