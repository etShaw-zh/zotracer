import type { Client } from "../mcpConfig";
import type { ConnectorFiles } from "../mcpFiles";

// No write, script loader, network or credential methods on this boundary.
export type InventoryFiles = Pick<
  ConnectorFiles,
  | "home"
  | "win"
  | "mac"
  | "env"
  | "join"
  | "exists"
  | "executable"
  | "nodeVersions"
  | "read"
> & {
  children(path: string): Promise<string[]>;
  realPath(path: string): Promise<string>;
  digest(value: string): Promise<string>;
};

export type ScanIssue =
  | "permission"
  | "invalid"
  | "unsupported"
  | "limit"
  | "path";
export interface LocalInstance {
  id: string;
  client: Client;
  name: string;
  scope: "user" | "shared" | "plugin" | "extra" | "project";
  description?: string;
  version?: string;
  source?: string;
  resourcePath?: string;
  identity?: string;
  physicalId?: string;
  disabled?: boolean;
  transport?: "stdio" | "http" | "sse";
  runtimeMissing?: boolean;
}
export interface ScanResult {
  instances: LocalInstance[];
  issues: ScanIssue[];
}

export function scanIssue(error: unknown): ScanIssue {
  const { code, name, result } = (error ?? {}) as {
    code?: string;
    name?: string;
    result?: number;
  };
  // Node fixtures, IOUtils DOMExceptions and nsIFile access denied.
  return code === "EACCES" ||
    code === "EPERM" ||
    name === "NotAllowedError" ||
    name === "SecurityError" ||
    name === "NoModificationAllowedError" ||
    result === 0x80520015
    ? "permission"
    : "path";
}

// Labels are untrusted, even in front matter. Drop the entire field rather
// than trying to redact a token down to the next delimiter.
const sensitive =
  /(?:bearer|basic)\s+\S+|(?:authorization|password|passwd|secret|token|api[-_ ]?key|access[-_ ]?key)\s*["']?\s*[:=]|(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{8,}|[\w+.-]+:\/\/|(?:^|\s)(?:~?[\\/]|[a-z]:[\\/])|[\w.-]+@[\w.-]+\.\w+|[\w-]{40,}|-----BEGIN /i;
export function safeText(value: unknown): string {
  if (typeof value !== "string" || value.length > 4096 || sensitive.test(value))
    return "";
  return value
    .replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ")
    .trim()
    .slice(0, 500);
}

export function resourcePath(value: unknown): string {
  if (typeof value !== "string" || value.length > 300) return "";
  const path = value.replace(/^\.\//, "").replace(/\/$/, "");
  return path
    .split("/")
    .every(
      (part) =>
        /^[\w.-]+$/.test(part) &&
        part !== "." &&
        part !== ".." &&
        !sensitive.test(part),
    )
    ? path
    : "";
}

// Preserve case for hosts with case-sensitive project paths.
export function projectSource(value: unknown): string {
  if (typeof value !== "string") return "";
  const match = /^https:\/\/([a-z0-9.-]+\.[a-z]+)\/([\w./-]+)$/i.exec(value);
  if (!match) return "";
  const host = match[1].toLowerCase();
  const path = resourcePath(match[2].replace(/\.git\/?$/i, ""));
  if (!path || !path.includes("/")) return "";
  return (
    "https://" +
    host +
    "/" +
    (host === "github.com" ? path.toLowerCase() : path)
  );
}
