import { localConnectorFiles, type ConnectorFiles } from "./mcpFiles";
import { McpConnectors, connectorSince, randomToken } from "./mcpConnectors";
import { inspectServiceInstallations } from "./mcpServiceDetection";
import { AIStorage } from "./aiStorage";
import {
  MCP_CLIENTS,
  MCP_SERVICES,
  type McpService,
  type McpActivityInput,
} from "./db/mcp";
import { isPluginDataContainer } from "./pluginData";
import { listeningPort, mcpPort } from "./mcpPort";
import { CurlAttribution, curlSupported } from "./curlAttribution";
import { observeLocalApi } from "./localApiActivity";

const ROUTE = "/zotracer/mcp";
const ENABLED = "extensions.zotero.zotracer.mcp.enabled";
const PAIRED_AT = "extensions.zotero.zotracer.mcp.pairedAt";
const CURL_ENABLED = "extensions.zotero.zotracer.localAPI.identifyCurl";
const LOCAL_ENABLED = "extensions.zotero.zotracer.localAPI.enabled";
const FIELDS = new Set([
  "client",
  "service",
  "callId",
  "action",
  "tool",
  "itemKey",
  "targets",
  "groupId",
  "resultCount",
]);

// The downloadable hook is a standalone script. Check its allowlist against
// this receiver in tests so neither side accepts background maintenance tools.
type Action = McpActivityInput["action"];
const tools: Record<
  (typeof MCP_SERVICES)[number],
  Partial<Record<Action, string[]>>
> = {
  "54yyyu": {
    search: [
      "zotero_search_items",
      "zotero_advanced_search",
      "zotero_search_by_tag",
      "zotero_search_by_citation_key",
      "zotero_semantic_search",
      "zotero_get_recent",
      "zotero_get_collection_items",
      "zotero_find_duplicates",
      "zotero_find_related_papers",
      "zotero_get_feed_items",
      "scite_enrich_search",
      "search",
    ],
    metadata: [
      "zotero_get_item_metadata",
      "zotero_get_item_children",
      "zotero_get_pdf_outline",
      "zotero_get_item_related",
      "scite_enrich_item",
      "scite_check_retractions",
      "fetch",
    ],
    fulltext: ["zotero_get_item_fulltext"],
    pages: ["zotero_read_pdf_pages", "zotero_get_page_layout"],
    annotations: ["zotero_get_annotations", "zotero_synthesize_annotations"],
    notes: ["zotero_get_notes"],
    write: [
      "zotero_create_annotation",
      "zotero_update_annotation",
      "zotero_delete_annotation",
      "zotero_manage_note",
      "zotero_add_item",
      "zotero_update_item",
      "zotero_delete_item",
      "zotero_attach_file",
      "zotero_batch_update",
      "zotero_set_item_parent",
      "zotero_set_item_collections",
      "zotero_add_item_relation",
      "zotero_remove_item_relation",
      "zotero_merge_duplicates",
      "zotero_copy_items_between_libraries",
    ],
    auxiliary: [
      "zotero_library_coverage",
      "zotero_list_feeds",
      "zotero_get_attachment_path",
      "zotero_list_libraries",
      "zotero_get_tags",
      "zotero_get_collections",
      "zotero_search_collections",
      "zotero_manage_collection",
      "zotero_create_collection",
      "zotero_update_collection",
      "zotero_delete_collection",
      "zotero_export_bibliography",
    ],
  },
  beaver: {
    search: ["search_by_topic", "search_by_metadata", "list_items"],
    metadata: ["get_item_details"],
    pages: ["read_attachment"],
    annotations: ["find_annotations"],
    notes: ["read_note"],
    auxiliary: ["list_libraries", "list_collections", "list_tags"],
    write: [
      "create_highlight_annotations",
      "create_note",
      "create_note_annotations",
    ],
  },
  cookjohn: {
    search: [
      "search_library",
      "search_fulltext",
      "semantic_search",
      "find_similar",
      "get_collection_items",
      "fulltext_database",
    ],
    metadata: [
      "get_item_details",
      "get_item_abstract",
      "get_content",
      "get_citation",
    ],
    auxiliary: [
      "get_libraries",
      "search_libraries",
      "get_collections",
      "search_collections",
      "get_collection_details",
      "get_subcollections",
      "create_collection",
      "update_collection",
      "delete_collection",
      "export_bibliography",
      "list_citation_styles",
    ],
    fulltext: ["get_content", "fulltext_database"],
    pages: ["get_content"],
    annotations: ["search_annotations", "get_annotations"],
    notes: ["get_content", "search_annotations", "get_annotations"],
    write: [
      "write_note",
      "write_tag",
      "write_metadata",
      "write_item",
      "add_by_identifier",
      "trash_item",
      "add_items_to_collection",
      "remove_items_from_collection",
    ],
  },
  kujenga: {
    search: ["zotero_search_items"],
    metadata: ["zotero_item_metadata"],
    fulltext: ["zotero_item_fulltext"],
  },
  zotseek: { search: ["search", "find_similar"] },
};

function servicePref(service: string) {
  if (MCP_SERVICES.some((id) => id === service))
    return "extensions.zotero.zotracer.mcp.service." + service + ".enabled";
}

// Older signed hooks and ambiguous shared aliases may omit the service.
// Keep every possible match for filtering, without inferring attribution.
export function matchingServices(
  service: McpService | undefined,
  action: Action,
  tool: string,
) {
  return MCP_SERVICES.filter(
    (id) =>
      (service === undefined || service === id) &&
      Object.prototype.hasOwnProperty.call(tools[id], action) &&
      tools[id][action]?.includes(tool),
  );
}

type Target = {
  itemKey: string;
  groupId?: number;
  personal?: true;
};
type Payload = Omit<
  McpActivityInput,
  "libraryId" | "client" | "articles" | "agent"
> & {
  client: (typeof MCP_CLIENTS)[number];
  groupId?: number;
  targets?: Target[];
};
type Request = {
  method: string;
  headers: Record<string, string>;
  data: unknown;
};

function validTarget(value: Target, scope?: number) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every(
      (key) => key === "itemKey" || key === "personal" || key === "groupId",
    ) &&
    typeof value.itemKey === "string" &&
    /^[A-Z0-9]{8}$/.test(value.itemKey) &&
    (value.groupId === undefined ||
      (Number.isSafeInteger(value.groupId) &&
        value.groupId > 0 &&
        (scope === undefined || scope === value.groupId))) &&
    (value.personal === undefined ||
      (value.personal === true &&
        value.groupId === undefined &&
        scope === undefined))
  );
}

export function validMcpActivity(value: unknown): value is Payload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const {
    client,
    service,
    callId,
    tool,
    action,
    itemKey,
    groupId,
    resultCount,
    targets,
  } = value as Payload;
  return (
    Object.keys(value).every((key) => FIELDS.has(key)) &&
    MCP_CLIENTS.includes(client) &&
    typeof callId === "string" &&
    /^[a-f0-9]{32}$/.test(callId) &&
    typeof action === "string" &&
    typeof tool === "string" &&
    matchingServices(service, action, tool).length > 0 &&
    // A navigation/export receipt can never contribute targets, library
    // identity or result counts, even if a signed sender provides them.
    (action !== "auxiliary" ||
      (itemKey === undefined &&
        targets === undefined &&
        groupId === undefined &&
        resultCount === undefined)) &&
    (itemKey === undefined ||
      (action !== "search" &&
        typeof itemKey === "string" &&
        /^[A-Z0-9]{8}$/.test(itemKey))) &&
    (groupId === undefined || (Number.isSafeInteger(groupId) && groupId > 0)) &&
    (targets === undefined ||
      (itemKey === undefined &&
        Array.isArray(targets) &&
        targets.length > 0 &&
        targets.length <= 100_000 &&
        targets.every((ref) => validTarget(ref, groupId)))) &&
    (resultCount === undefined ||
      (Number.isSafeInteger(resultCount) && resultCount >= 0))
  );
}

// Zotero can include HTTP headers in debug logs. Only the signature crosses
// the wire. Both sides sign compact JSON with the original field order.
async function verify(data: Payload, signature: string, token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return false;
  const { crypto, TextEncoder } = Zotero.getMainWindow();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(token),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(signature.match(/../g)!, (hex) =>
    parseInt(hex, 16),
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    encoder.encode(JSON.stringify(data)),
  );
}

function targetLibrary({ groupId, itemKey, service, tool }: Payload) {
  if (groupId !== undefined)
    return Zotero.Groups.getLibraryIDFromGroupID(groupId);
  if (!itemKey) return null;
  // Beaver prefixes single targets with a library reference. Zotero MCP
  // can switch its active library between calls and pass only the bare key.
  if (
    service === "beaver" ||
    (!service &&
      Object.values(tools.beaver).some((names) => names.includes(tool)))
  )
    return Zotero.Libraries.userLibraryID;
  return uniqueLibrary(itemKey);
}

function uniqueLibrary(itemKey: string, libraries = Zotero.Libraries.getAll()) {
  const matches = libraries.filter((lib) =>
    Zotero.Items.getIDFromLibraryAndKey(lib.libraryID, itemKey),
  );
  if (matches.length !== 1) return null;
  return matches[0].libraryType === "feed" ? false : matches[0].libraryID;
}

/** null for standalone attachments/notes, undefined for invalid targets. */
async function articleKey(libraryId: number, key: string) {
  let item = await Zotero.Items.getByLibraryAndKeyAsync(libraryId, key);
  // An annotation may point to an attachment that points to the paper.
  for (let depth = 0; item && depth < 3; depth++) {
    if (item.libraryID !== libraryId || item.deleted || item.isFeedItem) return;
    if (!item.parentID) {
      if (!item.isRegularItem()) return null;
      // Only software records can be plugin-owned data containers.
      if (item.itemType === "computerProgram") await item.loadAllData?.();
      return isPluginDataContainer(item) ? undefined : item.key;
    }
    item = await Zotero.Items.getAsync(item.parentID);
  }
}

// Preserve the order of hits, including when an attachment comes before
// its parent. Resolve each unique target once, in bounded batches.
async function resolveArticles(
  targets: Target[],
  library: number | null,
  active: () => boolean,
) {
  type Article = { libraryId: number; itemKey: string };
  const pending = new Map<string, Article>();
  const articles = new Map<string, Article>();
  let libraries: ReturnType<typeof Zotero.Libraries.getAll> | undefined;
  for (const { itemKey, personal, groupId } of targets) {
    try {
      const libraryId =
        library ??
        (personal
          ? Zotero.Libraries.userLibraryID
          : groupId
            ? Zotero.Groups.getLibraryIDFromGroupID(groupId)
            : uniqueLibrary(
                itemKey,
                (libraries ??= Zotero.Libraries.getAll()),
              ));
      if (libraryId)
        pending.set(libraryId + ":" + itemKey, { libraryId, itemKey });
    } catch {
      // A missing library must not discard the other hits.
    }
  }
  const refs = Array.from(pending.values());
  for (let i = 0; i < refs.length && active(); i += 64) {
    const parents = await Promise.all(
      refs.slice(i, i + 64).map(async ({ libraryId, itemKey }) => {
        const parent = await articleKey(libraryId, itemKey).catch(
          () => undefined,
        );
        if (parent) return { libraryId, itemKey: parent };
      }),
    );
    for (const parent of parents) {
      if (parent) articles.set(parent.libraryId + ":" + parent.itemKey, parent);
    }
  }
  return Array.from(articles.values());
}

/** Signed MCP deliveries and local API observation have independent opt-ins. */
export class McpReceiver {
  private stopped = false;
  private endpoint?: (typeof Zotero.Server.Endpoints)[string];
  private listeners = new Set<() => void>();
  private localErrorListeners = new Set<() => void>();
  private curl = new CurlAttribution();
  private stopLocal?: () => void;
  private localError?: "storage" | "unsupported";
  private syncFailed = false;
  private syncing?: Promise<void>;
  private syncedPort?: number;
  private codexHookHere = false;
  private codexRevision = 0;

  constructor(
    private record: (activity: McpActivityInput) => Promise<boolean>,
    private vault: Pick<
      AIStorage,
      "getMcpToken" | "saveMcpToken"
    > = new AIStorage(),
    private files?: ConnectorFiles,
  ) {
    if (Zotero.Prefs.get(ENABLED, true) === true && this.canRegister()) {
      this.register();
      void this.syncRuntime();
    }
    if (Zotero.Prefs.get(LOCAL_ENABLED, true) === true) this.startLocal();
  }

  private changing = false;

  private connectors() {
    return new McpConnectors(this.files ?? localConnectorFiles(), this.vault);
  }

  private async syncRuntime() {
    if (!this.isEnabled() || this.stopped) return;
    if (this.syncing) return this.syncing;
    const port = mcpPort();
    if (port === this.syncedPort && !this.syncFailed) return;
    this.syncing = (async () => {
      try {
        if (MCP_CLIENTS.some(connectorSince)) {
          const connectors = this.connectors();
          await connectors.syncManaged();
          if (connectorSince("codex")) {
            const revision = ++this.codexRevision;
            const here = await connectors.codexHookHere().catch(() => false);
            if (revision === this.codexRevision) this.codexHookHere = here;
          }
        }
        this.syncFailed = false;
        this.syncedPort = port;
      } catch {
        // The receiver still works with manual clients and custom hooks.
        this.syncFailed = true;
      }
    })();
    await this.syncing;
    this.syncing = undefined;
  }

  diagnostics() {
    const port = listeningPort();
    return {
      port: port ?? mcpPort(),
      listening: port !== undefined,
      apiEnabled: Zotero.Prefs.get("httpServer.localAPI.enabled") === true,
      localEnabled: Zotero.Prefs.get(LOCAL_ENABLED, true) === true,
      curlSupported: curlSupported(),
      curlEnabled: Zotero.Prefs.get(CURL_ENABLED, true) === true,
      observing: !!this.stopLocal,
      localError: this.localError,
      syncFailed: this.syncFailed,
    };
  }

  async setLocalEnabled(value: boolean) {
    if (this.stopped) throw new Error("Receiver closed");
    Zotero.Prefs.set(LOCAL_ENABLED, value, true);
    if (value) this.startLocal();
    else this.endLocal();
  }

  async setCurlEnabled(value: boolean) {
    if (this.stopped) throw new Error("Receiver closed");
    if (value && (!curlSupported() || (this.stopLocal && !this.curl.start())))
      throw new Error("Unavailable");
    try {
      Zotero.Prefs.set(CURL_ENABLED, value, true);
    } finally {
      if (Zotero.Prefs.get(CURL_ENABLED, true) !== true) this.curl.stop();
    }
  }

  private endLocal() {
    this.curl.stop();
    this.stopLocal?.();
    this.stopLocal = undefined;
    this.setLocalError(undefined);
  }

  private setLocalError(error: typeof this.localError) {
    if (this.localError === error) return;
    this.localError = error;
    this.notify(this.localErrorListeners);
  }

  private startLocal() {
    if (this.stopLocal) return;
    const stop = observeLocalApi(
      async (request) => {
        const current = () => !this.stopped && this.stopLocal === stop;
        try {
          const { itemKeys, ...fields } = request;
          const { libraryId, itemKey } = fields;
          const event: McpActivityInput = {
            ...fields,
            client: "local-api",
            callId: randomToken(),
          };
          if (itemKey) {
            if (!libraryId) return;
            const parent = await articleKey(libraryId, itemKey);
            if (parent === undefined) return;
            if (parent) event.itemKey = parent;
            else delete event.itemKey;
          } else if (itemKeys?.length) {
            // Connector imports use the current save target, which can change
            // mid-request. Only link bare keys with an unambiguous local match.
            const articles = await resolveArticles(
              itemKeys.map((itemKey) => ({ itemKey })),
              libraryId,
              current,
            );
            if (articles.length) event.articles = articles;
          }
          if (
            !current() ||
            Zotero.Prefs.get("httpServer.localAPI.enabled") !== true
          )
            return;
          const added = await this.record(event);
          if (!current()) return;
          this.setLocalError(undefined);
          if (added) this.notify();
        } catch {
          if (current()) this.setLocalError("storage");
        }
      },
      this.curl,
      // Never let a muted launcher's calls fall back to local API activity.
      // This callback is only consulted for marked kujenga reads.
      () =>
        !this.isServiceEnabled("kujenga") ||
        (this.isEnabled() && this.codexHookHere && connectorSince("codex") > 0),
    );
    this.stopLocal = stop;
    if (stop && Zotero.Prefs.get(CURL_ENABLED, true) === true)
      this.curl.start();
    this.setLocalError(stop ? undefined : "unsupported");
  }

  // Passive dashboard reads must not restart observers or deploy runtime files.
  inspectServices() {
    return inspectServiceInstallations(
      () => this.files ?? localConnectorFiles(),
    );
  }

  async inspectTracking() {
    const revision = ++this.codexRevision;
    const states = await this.connectors().states();
    if (revision === this.codexRevision) {
      const codex = states.find((state) => state.client === "codex");
      this.codexHookHere = !!(
        codex?.managed &&
        !codex.issue &&
        !codex.matcherUpdate
      );
    }
    return states;
  }

  async clientStates() {
    if (!this.stopped && this.localError === "unsupported") this.startLocal();
    await this.syncRuntime();
    return this.inspectTracking();
  }
  connect(client: string) {
    return this.configure(client, true);
  }
  switchProfile(client: string) {
    return this.configure(client, "switch");
  }
  disconnect(client: string) {
    return this.configure(client, false);
  }
  updateCodexName() {
    return this.configure("codex", "rename");
  }
  updateMatcher(client: string) {
    return this.configure(client, "matcher");
  }
  prepareKujenga() {
    return this.withConnectorChange(() => {
      if (
        !this.isEnabled() ||
        !this.isServiceEnabled("kujenga") ||
        !listeningPort() ||
        Zotero.Prefs.get("httpServer.localAPI.enabled") !== true
      )
        throw new Error("MCP or local API unavailable");
      return this.connectors().prepareKujenga();
    });
  }
  private configure(
    client: string,
    connect: boolean | "rename" | "matcher" | "switch",
  ) {
    return this.withConnectorChange(async () => {
      if (connect === "rename") return this.connectors().updateCodexName();
      const connectors = this.connectors();
      const result =
        connect === "matcher"
          ? await connectors.updateMatcher(client)
          : await connectors.change(
              client,
              connect !== false,
              () => this.enable(true),
              connect === "switch",
            );
      if (client === "codex") {
        this.codexRevision++;
        this.codexHookHere = connect !== false;
      }
      return result;
    });
  }
  private async withConnectorChange<T>(action: () => Promise<T>) {
    if (this.stopped || this.changing) throw new Error("Receiver unavailable");
    this.changing = true;
    try {
      await this.syncing;
      if (this.stopped) throw new Error("Receiver closed");
      return await action();
    } finally {
      this.changing = false;
    }
  }

  private canRegister() {
    const routes = Zotero.Server?.Endpoints;
    return !!routes && !routes[ROUTE];
  }

  private register() {
    const handle = (request: Request) => this.receive(request, Endpoint);
    class Endpoint {
      supportedMethods = ["POST"];
      supportedDataTypes = ["application/json"];
      init(request: Request) {
        return handle(request);
      }
    }
    this.endpoint = Endpoint;
    Zotero.Server.Endpoints[ROUTE] = Endpoint;
  }

  private unregister() {
    if (this.isEnabled()) delete Zotero.Server.Endpoints[ROUTE];
    this.endpoint = undefined;
  }

  isEnabled() {
    return !!this.endpoint && Zotero.Server.Endpoints[ROUTE] === this.endpoint;
  }

  // Service filters persist independently of the shared receiver and its keys.
  isServiceEnabled(service: string) {
    const pref = servicePref(service);
    return !!pref && Zotero.Prefs.get(pref, true) !== false;
  }

  async setServiceEnabled(service: string, enabled: boolean) {
    const pref = servicePref(service);
    if (this.stopped || !pref || typeof enabled !== "boolean")
      throw new Error("Invalid or unavailable MCP service");
    Zotero.Prefs.set(pref, enabled, true);
  }

  enabledSince() {
    return Number(Zotero.Prefs.get(PAIRED_AT, true)) || 0;
  }

  onReceipt(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Native calls enter through their own authenticated endpoint. Never accept
  // them from the hook allowlist, even when third-party tracking is enabled.
  async recordNative(event: McpActivityInput) {
    if (this.stopped || event.service !== "zotracer") return false;
    const inserted = await this.record(event);
    if (inserted) this.notify();
    return inserted;
  }

  onLocalErrorChange(listener: () => void) {
    this.localErrorListeners.add(listener);
    return () => this.localErrorListeners.delete(listener);
  }

  private notify(listeners = this.listeners) {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // A closing dashboard cannot invalidate an accepted write.
        listeners.delete(listener);
      }
    }
  }

  async setEnabled(value: boolean) {
    if (this.changing) throw new Error("Receiver busy");
    this.changing = true;
    try {
      await this.enable(value);
    } finally {
      this.changing = false;
    }
  }

  private async enable(value: boolean) {
    if (this.stopped) throw new Error("Receiver closed");
    if (!value) {
      this.unregister();
      this.codexRevision++;
      this.codexHookHere = false;
      this.syncedPort = undefined;
      Zotero.Prefs.set(ENABLED, false, true);
      await this.vault.saveMcpToken("");
      return;
    }
    if (this.isEnabled()) return;
    if (!this.canRegister()) throw new Error("Local endpoint unavailable");
    const token = randomToken();
    await this.vault.saveMcpToken(token);
    if (this.stopped || !this.canRegister())
      throw new Error("Local endpoint unavailable");
    // Pref integers are 32-bit. Keep the pairing boundary in milliseconds.
    Zotero.Prefs.set(PAIRED_AT, String(Date.now()), true);
    Zotero.Prefs.set(ENABLED, true, true);
    this.register();
    await this.syncRuntime();
  }

  async copyToken() {
    const current = this.endpoint;
    if (!this.isEnabled()) throw new Error("Receiver disabled");
    const token = await this.vault.getMcpToken();
    if (!/^[a-f0-9]{32}$/.test(token) || current !== this.endpoint)
      throw new Error("Pairing token unavailable");
    new ztoolkit.Clipboard().addText(token, "text/unicode").copy();
  }

  stop() {
    this.stopped = true;
    this.listeners.clear();
    this.localErrorListeners.clear();
    this.unregister();
    this.endLocal();
  }

  private async receive(
    { method, headers, data }: Request,
    endpoint: typeof this.endpoint,
  ) {
    if (
      this.endpoint !== endpoint ||
      !this.isEnabled() ||
      method !== "POST" ||
      "origin" in headers
    )
      return 403;
    const signature = headers["x-zotracer-signature"];
    if (!signature || !/^[a-f0-9]{64}$/.test(signature)) return 403;
    if (!validMcpActivity(data)) return 400;
    try {
      const managed = headers["x-zotracer-managed"] === "1";
      const pairing = managed ? connectorSince(data.client) : 0;
      if (managed && (data.client === "proxy" || !pairing)) return 403;
      if (
        !(await verify(
          data,
          signature,
          await this.vault.getMcpToken(managed ? data.client : undefined),
        ))
      )
        return 403;
      // Authenticate before acknowledging a filtered delivery. Legacy reports
      // may be recorded only if all matching adapters are allowed.
      const services = matchingServices(data.service, data.action, data.tool);
      const skip = () => {
        if (
          this.endpoint !== endpoint ||
          !this.isEnabled() ||
          (managed && pairing !== connectorSince(data.client))
        )
          return 403;
        if (!services.every((id) => this.isServiceEnabled(id))) return 204;
      };
      const initial = skip();
      if (initial) return initial;
      // An older hook can still send a completed Beaver batch with no
      // annotations created. Missing counts remain valid legacy receipts.
      if (
        data.resultCount === 0 &&
        (data.tool === "create_highlight_annotations" ||
          data.tool === "create_note_annotations")
      )
        return 204;
      // A delete receipt arrives after the item is gone or in the trash.
      // A surviving key may belong to another library. Keep explicit scope only.
      const call =
        data.tool === "zotero_delete_item" ||
        data.tool === "zotero_delete_annotation" ||
        data.tool === "trash_item"
          ? { ...data, itemKey: undefined, targets: undefined }
          : data;
      const { groupId, itemKey, targets, ...fields } = call;
      const libraryId = targetLibrary(call);
      if (libraryId === false) return 400;
      const event: McpActivityInput = { ...fields, libraryId };
      if (itemKey && libraryId) {
        const parent = await articleKey(libraryId, itemKey);
        if (parent === undefined) return skip() ?? 400;
        if (parent) event.itemKey = parent;
      } else if (targets?.length) {
        const articles = await resolveArticles(
          targets,
          libraryId,
          () => !skip(),
        );
        if (articles.length) event.articles = articles;
      }
      const final = skip();
      if (final) return final;
      if (await this.record(event)) this.notify();
      return 204;
    } catch {
      // Keep vault errors and any library details out of the HTTP response.
      return 503;
    }
  }
}
