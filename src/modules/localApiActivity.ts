import type { CurlAttribution } from "./curlAttribution";
import { isMcpAgent, type McpActivityInput } from "./db/mcp";

// Match Zotero's route templates, never arbitrary request URLs.
const reads = new Map<string, string>([
  ["items", "list_items"],
  ["items/top", "list_items"],
  ["publications/items", "list_publications"],
  ["publications/items/top", "list_publications"],
  ["collections/:collectionKey/items", "list_collection_items"],
  ["collections/:collectionKey/items/top", "list_collection_items"],
  ["searches/:searchKey/items", "list_search_results"],
  ["items/:itemKey", "get_item"],
  ["items/:itemKey/children", "get_children"],
  ["items/:itemKey/fulltext", "get_fulltext"],
  ["items/:itemKey/file/view/url", "get_file_url"],
  ["collections", "list_collections"],
  ["collections/top", "list_collections"],
  ["groups", "list_groups"],
  ["tags", "list_tags"],
]);

type Request = {
  method: string;
  headers: Record<string, string>;
  pathParams: { itemKey?: string };
  searchParams: URLSearchParams;
  libraryID?: number;
};
type Result = number | [number, (string | Record<string, unknown>)?, unknown?];
type Endpoint = new () => {
  init(request: Request): Result | Promise<Result>;
  makeDataObjectResponse(
    request: Request,
    data: unknown,
    headers: unknown,
  ): unknown;
};
type Activity = Omit<McpActivityInput, "client" | "callId" | "articles"> & {
  itemKeys?: string[];
};

// Do not mutate the object Zotero uses to dispatch the request. Wrappers may
// preserve HTTP header case. Never copy credentials or other unrelated fields.
const trackingHeaders = new Set([
  "origin",
  "user-agent",
  "x-zotracer-agent",
  "x-zotracer-skip",
  "x-zotracer-mcp",
]);
function localHeaders(input: Request["headers"]) {
  const fields: Request["headers"] = {};
  for (const key of Object.keys(input)) {
    const name = key.toLowerCase();
    if (!trackingHeaders.has(name)) continue;
    if (name in fields && fields[name] !== input[key]) {
      // Conflicting source hints must not fall back to a different caller.
      if (name !== "x-zotracer-agent") return;
      fields[name] = "";
    } else fields[name] = input[key];
  }
  return fields;
}

// These are display hints, never authentication. Generic HTTP libraries,
// installed clients and the listening port do not identify the caller.
function localAgent(headers: Request["headers"]) {
  const explicit = headers["x-zotracer-agent"]?.trim().toLowerCase();
  const product =
    explicit ?? headers["user-agent"]?.split(/[/\s]/, 1)[0].toLowerCase();
  if (product === "workbd") return "workbuddy";
  if (product === "trae-cn" || product === "trae-ai" || product === "trae ai")
    return "trae";
  if (product === "minimax code") return "minimax-code";
  if (isMcpAgent(product)) return product;
}

const itemLists = new Set([
  "list_items",
  "list_publications",
  "list_collection_items",
  "list_search_results",
]);

function resultKeys(items: unknown[]) {
  const keys = new Set<string>();
  for (const entry of items) {
    if (!entry) continue;
    const item = entry as { key?: unknown; data?: { key?: unknown } };
    const key =
      typeof entry === "string" ? entry : (item.key ?? item.data?.key);
    if (typeof key === "string" && /^[A-Z0-9]{8}$/.test(key)) keys.add(key);
  }
  return [...keys];
}

function jsonResult(result: Result) {
  const body = Array.isArray(result) && result[2];
  if (typeof body !== "string") return body;
  try {
    return JSON.parse(body);
  } catch {
    // An export may be BibTeX, a formatted bibliography, or plain text.
    return;
  }
}

function describe(
  tool: string,
  request: Request,
  headers: Request["headers"],
  source: Activity["agent"],
  kujengaActive: () => boolean,
) {
  const { method, pathParams, searchParams } = request;
  const agent = headers["user-agent"] || "";
  if (headers["x-zotracer-skip"]?.trim() === "1") {
    // The managed launcher may outlive its Codex hook. Resume counting its
    // reads on disconnect, without changing the behavior of other Skip users.
    const managedRead =
      method === "GET" && headers["x-zotracer-mcp"]?.trim() === "kujenga";
    if (!managedRead || kujengaActive()) return;
  }
  if (
    "origin" in headers ||
    /^Mozilla\/|\b(?:zotero[-_ ]?mcp|mcp[-_ ]zotero|beaver(?:[-_ ]?zotero)?|zotseek|(?:54yyyu|cookjohn|kujenga)[-_]zotero)\b/i.test(
      agent,
    )
  )
    return;
  if (tool === "import_items") {
    // The stock Skill uses codex- for imports regardless of the caller.
    // It can identify a Skill request, but cannot identify its agent.
    if (
      method !== "POST" ||
      !(
        source ||
        agent.startsWith("Python-urllib/") ||
        searchParams.get("session")?.startsWith("codex-")
      )
    )
      return;
    return { action: "write" as const, tool };
  }
  if (tool === "list_items" && method === "POST")
    return { action: "write" as const, tool: "write_items" };
  if (method === "DELETE" && (tool === "get_item" || tool === "list_items"))
    // A deleted item may no longer resolve to a parent.
    return { action: "write" as const, tool: "delete_items" };
  if (tool === "get_item" && (method === "PUT" || method === "PATCH"))
    return {
      action: "write" as const,
      tool: "update_item",
      itemKey: pathParams.itemKey,
    };
  const format = searchParams.get("format");
  const filteredKeys =
    itemLists.has(tool) &&
    ["q", "itemKey", "tag"].some((key) => searchParams.has(key));
  if (
    method !== "GET" ||
    searchParams.has("since") ||
    format === "versions" ||
    (format === "keys" && !filteredKeys)
  )
    return;

  if (tool.startsWith("list_")) {
    const start = Math.max(0, parseInt(searchParams.get("start") || "") || 0);
    const limit = Math.max(
      0,
      parseInt(searchParams.get("limit") || "") || Infinity,
    );
    return {
      action: "search" as const,
      tool,
      start,
      limit,
      keysOnly: format === "keys",
    };
  }
  const itemKey = pathParams.itemKey;
  if (!itemKey || !/^[A-Z0-9]{8}$/.test(itemKey)) return;
  return {
    action: tool === "get_fulltext" ? "fulltext" : "metadata",
    tool,
    itemKey,
  } as const;
}

function activity(
  info: NonNullable<ReturnType<typeof describe>>,
  libraryID: number | undefined,
  result: Result,
  page?: { keys: string[]; count: number },
): Activity | undefined {
  const [status, headers] = Array.isArray(result) ? result : [result];
  if (!(status >= 200 && status < 300)) return;
  const { tool, action } = info;
  const event: Activity = {
    tool,
    action,
    libraryId:
      tool === "list_groups" || tool === "import_items"
        ? null
        : (libraryID ?? null),
  };
  if (info.itemKey) event.itemKey = info.itemKey;
  if (tool === "write_items") {
    // Even an entirely failed write can return HTTP 200. Use only the
    // successful entries, never the requested IDs or the failures.
    const data = jsonResult(result);
    const updated = data?.successful ?? data?.success;
    if (!updated || typeof updated !== "object") return;
    const successes = Object.values(updated);
    event.resultCount = successes.length;
    if (!event.resultCount) return;
    event.itemKeys = resultKeys(successes);
  }
  if (info.action === "search" && headers && typeof headers === "object") {
    // Total-Results is the size before pagination.
    const total = Number(headers["Total-Results"] ?? headers["total-results"]);
    if (Number.isSafeInteger(total) && total >= 0)
      event.resultCount = Math.min(info.limit, Math.max(0, total - info.start));
  }
  if (itemLists.has(tool) || tool === "import_items") {
    if (page) {
      event.itemKeys = page.keys;
      event.resultCount = page.count;
    } else {
      // Connector imports and older endpoints serialize directly.
      const data =
        info.action === "search" &&
        info.keysOnly &&
        Array.isArray(result) &&
        typeof result[2] === "string"
          ? result[2].split(/\r?\n/).filter(Boolean)
          : jsonResult(result);
      if (Array.isArray(data)) {
        event.itemKeys = resultKeys(data);
        event.resultCount = data.length;
      }
    }
  }
  return event;
}

/** Wrap only one-argument Zotero endpoints. Keep their constructors, return
 * values, promise rejections and access checks intact. No extra HTTP server. */
export function observeLocalApi(
  record: (event: Activity) => void,
  curl?: CurlAttribution,
  kujengaActive: () => boolean = () => false,
) {
  const routes = Zotero.Server?.Endpoints;
  if (!routes) return;
  const restore: (() => void)[] = [];
  const pages = new WeakMap<
    Request,
    { keys: string[]; count: number } | null
  >();
  let observesItems = false;
  let active = true;
  const stop = () => {
    active = false;
    for (const undo of restore) undo();
  };
  try {
    for (const [path, original] of Object.entries(routes)) {
      const suffix = /^\/api\/(?:users\/:userID|groups\/:groupID)\/(.+)$/.exec(
        path,
      )?.[1];
      const tool =
        path === "/connector/import"
          ? "import_items"
          : suffix && reads.get(suffix);
      if (!tool || original.prototype?.init?.length !== 1) continue;
      class Observed extends (original as Endpoint) {
        // Zotero calls this with the sorted, sliced page before turning it
        // into JSON, BibTeX, etc. Capture just the keys. Never re-run a search.
        makeDataObjectResponse(
          request: Request,
          data: unknown,
          headers: unknown,
        ) {
          if (active && pages.has(request) && Array.isArray(data)) {
            try {
              pages.set(request, {
                keys: resultKeys(data),
                count: data.length,
              });
            } catch {
              // Foreign data objects must not interfere with serialization.
            }
          }
          return super.makeDataObjectResponse(request, data, headers);
        }

        init(request: Request) {
          let info;
          let lookup: ReturnType<CurlAttribution["lookup"]>;
          let agent: Activity["agent"];
          try {
            // Zotero replaces the input header map during init().
            if (
              active &&
              Zotero.Prefs.get("httpServer.localAPI.enabled") === true
            ) {
              const headers = localHeaders(request.headers);
              if (headers) {
                agent = localAgent(headers);
                info = describe(tool!, request, headers, agent, kujengaActive);
                if (info && !agent && !("x-zotracer-agent" in headers))
                  lookup = curl?.lookup(request.headers);
              }
            }
          } catch {
            // An unfamiliar request shape must not affect Zotero.
          }
          if (info && itemLists.has(info.tool)) pages.set(request, null);
          const result = super.init(request);
          // Run the endpoint immediately. Only opted-in bare curl calls may
          // briefly hold the response while the OS still knows the socket.
          const response = lookup
            ? Promise.all([result, lookup.probe.catch(() => undefined)]).then(
                ([value, source]) => {
                  if (lookup?.current()) agent = source;
                  return value;
                },
              )
            : result;
          if (info) {
            const description = info;
            void Promise.resolve(response)
              .then((result) => {
                if (!active) return;
                const event = activity(
                  description,
                  request.libraryID,
                  result,
                  pages.get(request) ?? undefined,
                );
                if (event) {
                  if (agent) event.agent = agent;
                  record(event);
                }
              })
              .catch(() => {
                // Zotero handles errors from the original request.
              });
          }
          return response;
        }
      }
      routes[path] = Observed;
      if (tool === "list_items") observesItems = true;
      restore.push(() => {
        if (routes[path] === Observed) routes[path] = original;
      });
    }
  } catch {
    stop();
    return;
  }
  if (observesItems) return stop;
  stop();
}
