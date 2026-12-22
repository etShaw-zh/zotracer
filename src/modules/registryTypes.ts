import type { McpAgent } from "./db/mcp";

export type ToolKind = "connectors" | "skills";

// A community ID is scoped to its kind. Local instance IDs stay in the scanner.
type ToolKey = Readonly<{
  id: string;
  source: string;
  /** Repository-relative path for a skill, or "." at the repository root. */
  resourcePath?: string;
  /** Public MCP package or endpoint identity for matching, never a command. */
  target?: string;
}>;

type Recommendation = Readonly<{
  name: string;
  description: string;
  maintainer: string;
  homepage: string;
  version?: string;
  agents: readonly McpAgent[];
  tasks: readonly Readonly<{ id: string; label: string }>[];
  permissions: readonly string[];
  dependencies: readonly string[];
  recommendation: string;
  verifiedAt: string;
  verification: string;
}>;

// Retired entries let a client explain a match without reviving a recommendation.
export type ToolEntry = ToolKey &
  (
    | (Recommendation & { readonly status: "active" })
    | (Recommendation &
        Readonly<{
          status: "degraded";
          statusReason: string;
          affected: readonly string[];
        }>)
    | Readonly<{
        status: "deprecated";
        statusReason: string;
        replacementId?: string;
      }>
    | Readonly<{ status: "withdrawn"; statusReason: string }>
  );

type RegistryIssue = "offline" | "invalid" | "incompatible" | "unavailable";

export type ToolSnapshot =
  | {
      origin: "bundled" | "cache" | "remote";
      revision: string;
      /** Time of the last successful check, null before the first check. */
      checkedAt: string | null;
      entries: readonly ToolEntry[];
      /** A failed refresh can leave a usable snapshot. */
      issue?: RegistryIssue;
    }
  | { origin: "none"; issue: RegistryIssue };

export interface ToolRegistry {
  /** Read the local snapshot without checking the network or scanning clients. */
  snapshot(kind: ToolKind): Promise<ToolSnapshot>;
  refresh(trigger: "enter" | "manual"): Promise<void>;
  /** Re-read the snapshot on change. Unsubscribe on navigation or shutdown. */
  onChange(listener: () => void): () => void;
}
