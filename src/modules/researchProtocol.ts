import { bundledDefinitions, type McpDefinitions } from "./researchDefinitions";
import type { SkillBundle } from "./researchSetup";
import { ResearchError, type ResearchTool } from "./researchTool";

export type Request = {
  method: string;
  headers: Record<string, string>;
  data: unknown;
};
export type Response = number | [number, Record<string, string>, string];
type ObjectMap = Record<string, any>;
type Operations = {
  definitions?: McpDefinitions;
  version?: string;
  available: ResearchTool[];
  call(tool: ResearchTool, args: ObjectMap): Promise<unknown>;
  onToolsSuccess?(method: "tools/list" | "tools/call"): void;
  skill(): Promise<SkillBundle>;
};

const modernVersion = "2026-07-28";
const legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const namespace = "io.modelcontextprotocol/";
function object(value: unknown): value is ObjectMap {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function property(value: object, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

// Validate the small, closed schema vocabulary used by the bundled tools.
function valid(value: any, schema: ObjectMap): boolean {
  if (schema.enum && !schema.enum.includes(value)) return false;
  switch (schema.type) {
    case "object":
      return (
        object(value) &&
        (schema.required ?? []).every((k: string) => property(value, k)) &&
        Object.keys(value).every(
          (k) =>
            property(schema.properties, k) &&
            valid(value[k], schema.properties[k]),
        )
      );
    case "string":
      return (
        typeof value === "string" &&
        value.length >= (schema.minLength ?? 0) &&
        value.length <= (schema.maxLength ?? 131072) &&
        (!schema.pattern || new RegExp(schema.pattern).test(value))
      );
    case "integer":
      return (
        Number.isSafeInteger(value) &&
        value >= (schema.minimum ?? Number.MIN_SAFE_INTEGER) &&
        value <= (schema.maximum ?? Number.MAX_SAFE_INTEGER)
      );
    case "array":
      return (
        Array.isArray(value) &&
        value.length >= (schema.minItems ?? 0) &&
        value.length <= (schema.maxItems ?? 100) &&
        value.every((v) => valid(v, schema.items))
      );
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}
function response(status: number, body: unknown): Response {
  return [
    status,
    { "Content-Type": "application/json", "Cache-Control": "no-store" },
    JSON.stringify(body),
  ];
}

export async function dispatchResearch(
  { data, headers }: Request,
  ops: Operations,
): Promise<Response> {
  const id = object(data) ? data.id : undefined;
  const hasId = typeof id === "string" || Number.isSafeInteger(id);
  const fail = (
    code: number,
    message: string,
    status = 200,
    details?: object,
  ) =>
    response(status, {
      jsonrpc: "2.0",
      id: hasId ? id : null,
      error: { code, message, data: details },
    });
  if (
    !object(data) ||
    data.jsonrpc !== "2.0" ||
    typeof data.method !== "string" ||
    (data.params !== undefined && !object(data.params)) ||
    (id !== undefined && !hasId) ||
    property(data, "result") ||
    property(data, "error")
  )
    return fail(-32600, "Invalid request", 400);
  const { method, params = {} } = data;
  if (id === undefined)
    return method.startsWith("notifications/")
      ? 202
      : fail(-32600, "Missing request ID", 400);
  const version = params._meta?.[namespace + "protocolVersion"];
  const headerVersion = headers["mcp-protocol-version"];
  const modern =
    version !== undefined ||
    headerVersion === modernVersion ||
    method === "server/discover";
  const supportedVersions = [modernVersion, ...legacyVersions];
  if (
    (version !== undefined && version !== modernVersion) ||
    (headerVersion !== undefined && !supportedVersions.includes(headerVersion))
  )
    return fail(-32001, "Unsupported protocol version", 400, {
      supported: supportedVersions,
    });
  if (
    modern &&
    (version !== modernVersion ||
      headerVersion !== version ||
      headers["mcp-method"] !== method ||
      (method === "tools/call" && headers["mcp-name"] !== params.name) ||
      (method === "resources/read" && headers["mcp-name"] !== params.uri))
  )
    return fail(-32020, "Header mismatch", 400);

  const definitions = ops.definitions ?? bundledDefinitions;
  const { instructions } = definitions;
  const info = {
    name: "zotracer",
    title: definitions.title ?? "ZoTracer",
    version: definitions.version,
  };
  const capabilities = {
    tools: {},
    resources: {},
    extensions: modern ? { [namespace + "skills"]: {} } : undefined,
  };
  const ok = (result: ObjectMap) => {
    const reply = response(200, {
      jsonrpc: "2.0",
      id,
      result: modern
        ? {
            resultType: "complete",
            ...result,
            _meta: { [namespace + "serverInfo"]: info },
          }
        : result,
    });
    // A tool error can also be a valid HTTP 200 JSON-RPC response.
    if (
      method === "tools/list" ||
      (method === "tools/call" && !result.isError)
    ) {
      try {
        ops.onToolsSuccess?.(method);
      } catch {
        // A diagnostic must never change the outcome of a completed operation.
      }
    }
    return reply;
  };
  // The modern discovery and resource schemas require an explicit cache
  // policy. Permissions and installed definitions can change between calls.
  const okWithCachePolicy = (result: object) =>
    ok(modern ? { ...result, ttlMs: 0, cacheScope: "private" } : result);
  switch (method) {
    case "initialize":
      if (modern || typeof params.protocolVersion !== "string")
        return fail(-32602, "Invalid protocol version");
      return ok({
        protocolVersion: legacyVersions.includes(params.protocolVersion)
          ? params.protocolVersion
          : legacyVersions[0],
        capabilities,
        serverInfo: info,
        instructions,
      });
    case "server/discover":
      return okWithCachePolicy({
        capabilities,
        supportedVersions,
        instructions,
      });
    case "ping":
      return ok({});
    case "tools/list":
      return okWithCachePolicy({
        tools: ops.available.map(
          ({ name, description, inputSchema, permission }) => ({
            name,
            description,
            inputSchema,
            annotations: {
              readOnlyHint: permission !== "write",
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ),
      });
    case "tools/call": {
      const tool = ops.available.find((t) => t.name === params.name);
      if (!tool)
        return fail(-32602, "Tool unavailable. Check ZoTracer permissions.");
      const args = params.arguments === undefined ? {} : params.arguments;
      if (!valid(args, tool.inputSchema))
        return fail(-32602, "Invalid tool arguments. Check tools/list.");
      try {
        const fallback = (tool.inputSchema.properties as ObjectMap).limit
          ?.default;
        const value = await ops.call(
          tool,
          fallback !== undefined && !property(args, "limit")
            ? { ...args, limit: fallback }
            : args,
        );
        return ok({
          content: [{ type: "text", text: JSON.stringify(value) }],
          structuredContent: object(value) ? value : undefined,
        });
      } catch (error) {
        const fallback =
          tool.permission === "write"
            ? "Save not confirmed. Check Zotero before attempting another write."
            : "Unable to read the requested data. Check Zotero and permissions.";
        return ok({
          isError: true,
          content: [
            {
              type: "text",
              text: error instanceof ResearchError ? error.message : fallback,
            },
          ],
        });
      }
    }
    case "resources/templates/list":
      return okWithCachePolicy({ resourceTemplates: [] });
    case "resources/list":
    case "resources/read":
    case "skills/list":
    case "skills/get": {
      const { frontmatter, files } = await ops.skill();
      if (method === "resources/list") {
        return okWithCachePolicy({
          resources: [
            { uri: files[0].uri, mimeType: files[0].mimeType, ...frontmatter },
          ],
        });
      }
      if (method === "resources/read") {
        const file = files.find((f) => f.uri === params.uri);
        if (!file) return fail(-32002, "Unknown resource");
        const { uri, mimeType, text } = file;
        return okWithCachePolicy({ contents: [{ uri, mimeType, text }] });
      }
      if (!modern) return fail(-32601, "Method not found");
      const skill = {
        uri: files[0].uri,
        frontmatter,
        resources: files.map(({ uri, digest, size }) => ({
          uri,
          digest,
          size,
        })),
      };
      if (method === "skills/list") return ok({ skills: [skill] });
      return params.uri === skill.uri
        ? ok({ skill })
        : fail(-32002, "Unknown skill");
    }
    default:
      return fail(-32601, "Method not found");
  }
}
