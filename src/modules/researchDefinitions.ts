import { stable } from "./researchUpdateFeed";
import bundled from "../../components/mcp.json";
import { contextTools } from "./researchContext";
import { libraryTools } from "./researchLibrary";
import type { ResearchTool } from "./researchTool";

type ToolDefinition = {
  description?: string;
  enabled?: false;
  maxLimit?: number;
};

export type McpDefinitions = {
  kind: "mcp";
  version: string;
  api: 1;
  title?: string;
  instructions: string;
  tools: Record<string, ToolDefinition>;
};

const known = new Map(
  [...libraryTools, ...contextTools].map((tool) => [tool.name, tool]),
);

function invalid(): never {
  throw new Error("Invalid ZoTracer MCP definitions");
}

function fields(value: unknown, keys?: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const proto = Object.getPrototypeOf(value);
  if (proto && Object.getPrototypeOf(proto) !== null) invalid();
  const output: Record<string, unknown> = Object.create(null);
  for (const [key, field] of Object.entries(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if ((keys && !keys.includes(key)) || !("value" in field)) invalid();
    output[key] = field.value;
  }
  return output;
}

function text(value: unknown, max: number, multiline = false) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    invalid();
  for (const char of value) {
    if (multiline && "\n\r\t".includes(char)) continue;
    if (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) invalid();
  }
  return value;
}

type Properties = Record<
  string,
  { type?: string; minimum?: number; maximum?: number; default?: number }
>;
function limitField(tool: ResearchTool) {
  const { limit } = tool.inputSchema.properties as Properties;
  if (
    limit?.type !== "integer" ||
    limit.minimum !== 1 ||
    typeof limit.maximum !== "number"
  )
    invalid();
  return { ...limit, maximum: limit.maximum };
}

// Only presentation strings, disabling a known tool and tightening an
// existing limit are data. No handlers, URLs, grants or schemas are imported.
export function validateDefinitions(value: unknown): McpDefinitions {
  const data = fields(value, [
    "kind",
    "version",
    "api",
    "title",
    "instructions",
    "tools",
  ]);
  if (
    data.kind !== "mcp" ||
    data.api !== 1 ||
    typeof data.version !== "string" ||
    !stable.test(data.version)
  )
    invalid();
  const tools: McpDefinitions["tools"] = {};
  for (const [name, raw] of Object.entries(fields(data.tools))) {
    const tool = known.get(name);
    if (!tool) invalid();
    const input = fields(raw, ["description", "enabled", "maxLimit"]);
    const definition: ToolDefinition = {};
    if ("description" in input)
      definition.description = text(input.description, 2048, true);
    if ("enabled" in input) {
      if (input.enabled !== false) invalid();
      definition.enabled = false;
    }
    if ("maxLimit" in input) {
      const max = input.maxLimit;
      if (
        typeof max !== "number" ||
        !Number.isSafeInteger(max) ||
        max < 1 ||
        max > limitField(tool).maximum
      )
        invalid();
      definition.maxLimit = max;
    }
    tools[name] = Object.freeze(definition);
  }
  return Object.freeze({
    kind: "mcp",
    version: data.version,
    api: 1,
    ...("title" in data ? { title: text(data.title, 80) } : {}),
    instructions: text(data.instructions, 8192, true),
    tools: Object.freeze(tools),
  });
}

export const bundledDefinitions = validateDefinitions(bundled);

// Always project *from* the caller's authorized tools, never from a manifest.
// A page cap must also constrain clients that omit the optional limit.
export function applyDefinitions(
  definitions: McpDefinitions,
  tools: ResearchTool[],
): ResearchTool[] {
  return tools.flatMap((tool) => {
    const override = definitions.tools[tool.name];
    if (!override) return [tool];
    if (override.enabled === false) return [];
    const projected = {
      ...tool,
      description: override.description ?? tool.description,
    };
    if (override.maxLimit !== undefined) {
      const field = limitField(tool);
      const maximum = Math.min(field.maximum, override.maxLimit);
      // Match the host defaults in researchLibraryData, read_pdf and researchContext.
      const fallback =
        field.default ??
        (tool.name === "read_pdf"
          ? 12000
          : tool.permission === "context"
            ? 5
            : 10);
      projected.inputSchema = {
        ...tool.inputSchema,
        properties: {
          ...(tool.inputSchema.properties as Properties),
          limit: { ...field, maximum, default: Math.min(fallback, maximum) },
        },
      };
    }
    return [projected];
  });
}
