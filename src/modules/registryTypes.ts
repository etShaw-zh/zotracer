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

export type RegistryIssue =
  | "offline"
  | "invalid"
  | "incompatible"
  | "unavailable";

export type Snapshot<Entry> =
  | {
      origin: "bundled" | "cache" | "remote";
      revision: string;
      /** Time of the last successful check, null before the first check. */
      checkedAt: string | null;
      entries: readonly Entry[];
      /** A failed refresh can leave a usable snapshot. */
      issue?: RegistryIssue;
    }
  | { origin: "none"; issue: RegistryIssue };

export type ToolSnapshot = Snapshot<ToolEntry>;

export type Classification = Readonly<{
  primary: string;
  secondary?: readonly string[];
  topics?: readonly string[];
}>;

export type JournalSource = Readonly<{
  sourceId: string;
  scope: "online-first" | "current-issue" | "all" | "topic";
  status: "active" | "degraded" | "deprecated" | "withdrawn";
  statusReason?: string;
  officialUrl?: string;
  adaptedUrl?: string;
  preferred?: "official" | "adapted";
  aliases?: readonly string[];
  languages?: readonly string[];
  classification?: Classification;
  verification?: Readonly<Record<string, unknown>>;
}>;

export type JournalEntry = Readonly<{
  journalId: string;
  title: string;
  publisher: string;
  homepage: string;
  issn?: string;
  eissn?: string;
  languages: readonly string[];
  aliases?: readonly string[];
  classification?: Classification;
  classificationBasis: string;
  multidisciplinary?: boolean;
  sources: readonly JournalSource[];
}>;

export type Vocabulary = Readonly<{
  multidisciplinary?: Readonly<Record<string, string>>;
  entries: readonly Readonly<{
    id: string;
    name: Readonly<Record<string, string>>;
    parent?: string;
    aliases?: readonly string[];
    previousIds?: readonly string[];
    disciplines?: readonly string[];
  }>[];
}>;
export type JournalSnapshot = Snapshot<JournalEntry> & {
  taxonomy?: Readonly<{ disciplines: Vocabulary; topics: Vocabulary }>;
};

export interface ToolRegistry {
  /** Read the local snapshot without checking the network or scanning clients. */
  snapshot(kind: ToolKind): Promise<ToolSnapshot>;
  refresh(trigger: "enter" | "manual"): Promise<void>;
  /** Re-read the snapshot on change. Unsubscribe on navigation or shutdown. */
  onChange(listener: () => void): () => void;
}
