import type { McpAgent } from "../db/mcp";

// Internal display fields projected from a read-only community snapshot.
export interface CatalogTool {
  id: string;
  name: string;
  clients?: McpAgent[];
  source?: string;
  resourcePath?: string;
  target?: string;
  description?: string;
  tasks?: { id: string; label: string }[];
  status?: "active" | "degraded" | "deprecated" | "withdrawn";
  statusReason?: string;
  affected?: string;
  version?: string;
  reason?: string;
  maintainer?: string;
  verified?: string;
  permissions?: string;
  dependencies?: string;
}

// S4 consumes a projection of the validated S1 snapshot. No dependency on a
// registry implementation, download format or cache is needed here.
type Recommendation = Readonly<{
  name: string;
  description: string;
  maintainer: string;
  version?: string;
  agents: readonly McpAgent[];
  tasks: readonly Readonly<{ id: string; label: string }>[];
  permissions: readonly string[];
  dependencies: readonly string[];
  recommendation: string;
  verifiedAt: string;
  verification: string;
}>;

type Entry = Readonly<{
  id: string;
  source: string;
  resourcePath?: string;
  // Optional static endpoint in local fixtures. Never infer it from a repository URL.
  target?: string;
}> &
  (
    | (Recommendation & { readonly status: "active" })
    | (Recommendation &
        Readonly<{
          status: "degraded";
          statusReason: string;
          affected: readonly string[];
        }>)
    | Readonly<{ status: "deprecated" | "withdrawn"; statusReason: string }>
  );

type Issue = "offline" | "invalid" | "incompatible" | "unavailable";
export interface ToolRegistry {
  snapshot(kind: "connectors" | "skills"): Promise<
    | {
        origin: "bundled" | "cache" | "remote";
        entries: readonly Entry[];
        issue?: Issue;
      }
    | { origin: "none"; issue: Issue }
  >;
  refresh(trigger: "enter" | "manual"): Promise<void>;
  onChange(listener: () => void): () => void;
}

function project(entry: Entry): CatalogTool {
  const { id, source, resourcePath, status } = entry;
  const target =
    entry.target ?? (/^(npm|pypi):/.test(source) ? source : undefined);
  const key = { id, source, resourcePath, status, target };
  if (status !== "active" && status !== "degraded")
    return { ...key, name: id, statusReason: entry.statusReason };

  return {
    ...key,
    name: entry.name,
    description: entry.description,
    maintainer: entry.maintainer,
    version: entry.version,
    clients: [...entry.agents],
    tasks: entry.tasks.map(({ id, label }) => ({ id, label })),
    permissions: entry.permissions.join(" · "),
    dependencies: entry.dependencies.join(" · "),
    reason: entry.recommendation,
    verified: [entry.verifiedAt, entry.verification].join(" · "),
    statusReason: status === "degraded" ? entry.statusReason : undefined,
    affected: status === "degraded" ? entry.affected.join(" · ") : undefined,
  };
}

export function projectCatalog(
  snapshot: Awaited<ReturnType<ToolRegistry["snapshot"]>>,
): {
  entries: CatalogTool[];
  offline: boolean;
  unavailable: boolean;
} {
  if (snapshot.origin === "none")
    return { entries: [], offline: false, unavailable: true };
  return {
    entries: snapshot.entries.map(project),
    offline: !!snapshot.issue,
    unavailable: false,
  };
}
