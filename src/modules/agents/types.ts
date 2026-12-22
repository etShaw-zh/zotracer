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
  isDirectory?(path: string): Promise<boolean>;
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
export interface PluginInfo {
  name: string;
  marketplace: string;
  version: string;
  state: "enabled" | "disabled" | "unknown";
}

export interface LocalInstance {
  plugin?: PluginInfo;
  contentId?: string;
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
const credential =
  /(?:bearer|basic)\s+\S+|(?:authorization|password|passwd|secret|token|api[-_ ]?key|access[-_ ]?key)\s*["']?\s*[:=]|(?:^|\W)(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{8,}|-----BEGIN /i;
const secretOption =
  /(?:^|[\s"'(])--?[\w-]*(?:authorization|password|passwd|secret|token|key)\s+\S/i;
const location =
  /[\w+.-]+:\/\/|(?:^|[\s"'(=:[])(?:~|\.{1,2}|[a-z]:)?[\\/]\S|[\w.-]+@[\w.-]+\.\w+/i;

function sensitive(text: string) {
  if (credential.test(text) || secretOption.test(text) || location.test(text))
    return true;
  // Keep long, readable lower-case slugs while dropping opaque tokens.
  return (text.match(/[\w-]{40,}/g) ?? []).some(
    (word) => !/^[a-z][a-z0-9]{0,23}(?:[-_][a-z0-9]{1,24})+$/.test(word),
  );
}

export function safeText(value: unknown): string {
  if (typeof value !== "string" || value.length > 4096) return "";
  const text = value
    .replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ")
    .trim();
  return sensitive(text) ? "" : text.slice(0, 500);
}

export function resourcePath(value: unknown): string {
  if (value === ".") return ".";
  if (typeof value !== "string" || value.length > 300) return "";
  const path = value.replace(/^\.\//, "").replace(/\/$/, "");
  return path
    .split("/")
    .every(
      (part) =>
        /^[\w.-]+$/.test(part) &&
        part !== "." &&
        part !== ".." &&
        !sensitive(part),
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
  if (sensitive(host) || !path || !path.includes("/")) return "";
  return (
    "https://" +
    host +
    "/" +
    (host === "github.com" ? path.toLowerCase() : path)
  );
}
