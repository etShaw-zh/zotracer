// Only sanitized messages from this class can cross the local MCP boundary.
export class ResearchError extends Error {}
export type ResearchPermission = "read" | "write" | "context";
export interface ResearchContext {
  libraryID: number;
  allowed: (item: any) => boolean;
  db: any;
  radar: any;
  check: () => void;
}
export interface ResearchResult {
  data: unknown;
  itemKeys?: string[];
  resultCount?: number;
}
export interface ResearchTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  permission: ResearchPermission;
  run(
    args: Record<string, unknown>,
    ctx: ResearchContext,
  ): Promise<ResearchResult>;
}
