// Pure client-side checks for the reviewed verification manifest and the
// locally generated report. Nothing here uploads, caches or changes feeds.
// @ts-ignore The preview module is shared with the dashboard bundle.
import { safeFeedURL } from "../dashboard/journal-preview.mjs";

export const VERIFICATION_URL =
  "https://zotracer.xiaojianjun.cn/community/verification.json";
const MAX_MANIFEST_BYTES = 256 * 1024;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SCOPES = ["all", "online-first", "current-issue", "topic"];
const METHODS = ["anonymous-check", "native-manual", "radar-read"];
const ERROR_CATEGORIES = [
  "timeout",
  "rate-limited",
  "login-page",
  "redirect",
  "too-large",
  "invalid-xml",
  "empty",
  "network",
  "other",
];
const REPORT_FIELDS = ["title", "url", "authors", "date", "doi", "abstract"];
const KNOWN_TARGET_KEYS = new Set([
  "taskId",
  "revision",
  "issueNumber",
  "journal",
  "summary",
  "instructions",
  "completion",
  "url",
  "scope",
  "methods",
  "expiresAt",
  "sourceId",
  "officialUrl",
]);

export type LocalizedText = Readonly<{ en: string; zh: string }>;
export type VerificationTarget = Readonly<{
  taskId: string;
  revision: number;
  issueNumber: number;
  journal: string;
  summary: LocalizedText;
  instructions: LocalizedText;
  completion: LocalizedText;
  url: string;
  scope: string;
  methods: readonly string[];
  expiresAt: string;
  sourceId?: string;
  officialUrl?: string;
}>;
export type VerificationManifest = Readonly<{
  schemaVersion: 1;
  generatedAt: string;
  targets: readonly VerificationTarget[];
}>;
export type VerificationFieldStat = Readonly<{
  valid: number;
  denominator: number;
}>;

function fail(message: string): never {
  throw new Error("Invalid verification manifest: " + message);
}

function isText(value: unknown, max = 2000): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= max
  );
}

function checkLocalized(value: unknown, field: string): LocalizedText {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(field);
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["en", "zh"].includes(key)))
    fail(field);
  if (!isText(record.en) || !isText(record.zh)) fail(field);
  return { en: record.en, zh: record.zh };
}

function checkUrl(value: unknown, field: string, httpsOnly = true): string {
  if (typeof value !== "string" || value.length > 1024) fail(field);
  const safe = safeFeedURL(value);
  if (!safe || (httpsOnly && !safe.startsWith("https://"))) fail(field);
  if (safe !== value) fail(field);
  return safe;
}

export function validateVerificationManifest(
  data: unknown,
): VerificationManifest {
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("root");
  const doc = data as Record<string, unknown>;
  if (doc.schemaVersion !== 1) fail("schemaVersion");
  if (
    Object.keys(doc).some(
      (key) => !["schemaVersion", "generatedAt", "targets"].includes(key),
    )
  )
    fail("extra root field");
  if (!isText(doc.generatedAt, 64) || Number.isNaN(Date.parse(doc.generatedAt)))
    fail("generatedAt");
  if (!Array.isArray(doc.targets) || doc.targets.length > 500) fail("targets");
  const ids = new Set<string>();
  const targets: VerificationTarget[] = [];
  for (const raw of doc.targets) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("target");
    const item = raw as Record<string, unknown>;
    if (Object.keys(item).some((key) => !KNOWN_TARGET_KEYS.has(key)))
      fail("target field");
    if (typeof item.taskId !== "string" || !ID_PATTERN.test(item.taskId))
      fail("taskId");
    if (typeof item.taskId === "string" && ids.has(item.taskId))
      fail("duplicate taskId");
    ids.add(String(item.taskId));
    if (
      !Number.isSafeInteger(item.revision) ||
      (item.revision as number) < 1 ||
      (item.revision as number) > 2147483647
    )
      fail("revision");
    if (
      !Number.isSafeInteger(item.issueNumber) ||
      (item.issueNumber as number) < 1 ||
      (item.issueNumber as number) > 2147483647
    )
      fail("issueNumber");
    if (!isText(item.journal, 1024)) fail("journal");
    const summary = checkLocalized(item.summary, "summary");
    const instructions = checkLocalized(item.instructions, "instructions");
    const completion = checkLocalized(item.completion, "completion");
    const url = checkUrl(item.url, "url");
    if (!SCOPES.includes(String(item.scope))) fail("scope");
    if (
      !Array.isArray(item.methods) ||
      !item.methods.length ||
      item.methods.some((method) => !METHODS.includes(String(method))) ||
      !item.methods.includes("anonymous-check")
    )
      fail("methods");
    if (
      !isText(item.expiresAt, 64) ||
      Number.isNaN(Date.parse(String(item.expiresAt)))
    )
      fail("expiresAt");
    let sourceId: string | undefined;
    let officialUrl: string | undefined;
    if (item.sourceId !== undefined || item.officialUrl !== undefined) {
      if (typeof item.sourceId !== "string" || !ID_PATTERN.test(item.sourceId))
        fail("sourceId");
      sourceId = item.sourceId;
      officialUrl = checkUrl(item.officialUrl, "officialUrl");
      if (officialUrl !== url) fail("source address mismatch");
    }
    targets.push({
      taskId: item.taskId as string,
      revision: item.revision as number,
      issueNumber: item.issueNumber as number,
      journal: item.journal as string,
      summary,
      instructions,
      completion,
      url,
      scope: item.scope as string,
      methods: [...(item.methods as string[])],
      expiresAt: item.expiresAt as string,
      ...(sourceId ? { sourceId, officialUrl } : {}),
    });
  }
  return {
    schemaVersion: 1,
    generatedAt: doc.generatedAt as string,
    targets,
  };
}

export function localizedVerificationText(
  target: VerificationTarget,
  field: "summary" | "instructions" | "completion",
  lang: string,
): string {
  const value = target[field];
  return (lang === "zh-CN" || lang === "zh" ? value.zh : value.en) || value.en;
}

export function isTargetActive(
  target: VerificationTarget,
  now: number | Date = Date.now(),
): boolean {
  const expires = Date.parse(target.expiresAt);
  const current = now instanceof Date ? now.getTime() : now;
  return (
    Number.isFinite(expires) &&
    expires > current &&
    target.methods.includes("anonymous-check")
  );
}

export function targetMatchesSource(
  target: VerificationTarget,
  sourceId: string,
  officialUrl: string,
): boolean {
  return (
    target.sourceId === sourceId &&
    target.officialUrl === officialUrl &&
    target.url === officialUrl
  );
}

export function findVerificationTarget(
  manifest: VerificationManifest,
  query: Readonly<{
    taskId?: string;
    sourceId?: string;
    officialUrl?: string;
    now?: number | Date;
    requireActive?: boolean;
  }>,
): VerificationTarget | null {
  const now = query.now ?? Date.now();
  const requireActive = query.requireActive !== false;
  for (const target of manifest.targets) {
    if (requireActive && !isTargetActive(target, now)) continue;
    if (query.taskId) {
      if (target.taskId === query.taskId) return target;
      continue;
    }
    if (
      query.sourceId &&
      query.officialUrl &&
      targetMatchesSource(target, query.sourceId, query.officialUrl)
    )
      return target;
  }
  return null;
}

export function sameTargetIdentity(
  a: VerificationTarget | null | undefined,
  b: VerificationTarget | null | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    a.taskId === b.taskId &&
    a.revision === b.revision &&
    a.issueNumber === b.issueNumber &&
    a.journal === b.journal &&
    a.url === b.url &&
    a.scope === b.scope &&
    a.expiresAt === b.expiresAt &&
    [...a.methods].sort().join(",") === [...b.methods].sort().join(",")
  );
}

export async function loadVerificationManifest({
  win,
  signal,
}: {
  win: any;
  signal?: AbortSignal;
}): Promise<VerificationManifest> {
  const unavailable = () =>
    Object.assign(new Error("Verification list unavailable"), {
      code: "manifest-unavailable",
    });
  if (signal?.aborted) throw unavailable();
  const controller = new win.AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  const timeout = () => {
    timedOut = true;
    controller.abort();
  };
  signal?.addEventListener?.("abort", cancel, { once: true });
  const timer = win.setTimeout(timeout, 10_000);
  try {
    const response = await win.fetch(VERIFICATION_URL, {
      method: "GET",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    if (
      !response ||
      response.status !== 200 ||
      response.redirected ||
      (response.url && response.url !== VERIFICATION_URL) ||
      !response.body ||
      Number(response.headers?.get?.("content-length")) > MAX_MANIFEST_BYTES
    )
      throw unavailable();
    const type = response.headers?.get?.("content-type") ?? "";
    if (/\btext\/html\b/i.test(type)) throw unavailable();
    const reader = response.body.getReader();
    const stop = () => void reader.cancel().catch(() => {});
    controller.signal.addEventListener("abort", stop, { once: true });
    try {
      const bytes = new Uint8Array(MAX_MANIFEST_BYTES);
      let size = 0;
      while (!controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.byteLength > MAX_MANIFEST_BYTES) {
          stop();
          throw unavailable();
        }
        bytes.set(value, size);
        size += value.byteLength;
      }
      if (controller.signal.aborted || timedOut) throw unavailable();
      const text = new win.TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, size),
      );
      return validateVerificationManifest(JSON.parse(text));
    } finally {
      controller.signal.removeEventListener("abort", stop);
    }
  } catch (error: any) {
    if (error?.code === "manifest-unavailable") throw unavailable();
    throw unavailable();
  } finally {
    win.clearTimeout(timer);
    signal?.removeEventListener?.("abort", cancel);
    cancel();
  }
}

// Re-read the reviewed manifest immediately before a request. If it cannot be
// confirmed, the target changed, or it expired, no publisher request starts.
export async function confirmCurrentTarget({
  selected,
  loadManifest,
  now = Date.now(),
}: {
  selected: VerificationTarget;
  loadManifest: () => Promise<VerificationManifest>;
  now?: number | Date;
}): Promise<
  | { status: "ok"; target: VerificationTarget; manifest: VerificationManifest }
  | { status: "changed" | "expired" | "unavailable" }
> {
  let manifest: VerificationManifest;
  try {
    manifest = validateVerificationManifest(await loadManifest());
  } catch {
    return { status: "unavailable" };
  }
  const fresh = manifest.targets.find(
    (item) =>
      item.taskId === selected.taskId && item.revision === selected.revision,
  );
  if (!fresh) return { status: "changed" };
  if (!sameTargetIdentity(selected, fresh)) return { status: "changed" };
  if (!isTargetActive(fresh, now)) return { status: "expired" };
  return { status: "ok", target: fresh, manifest };
}

export function verificationErrorCategory(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code !== undefined && code !== null)
    return typeof code === "string" && ERROR_CATEGORIES.includes(code)
      ? code
      : "other";
  return "network";
}

export function summarizeVerificationSample(details: {
  items: readonly any[];
  total?: number;
  truncated?: boolean;
}): {
  outcome: "parsed" | "failed";
  sampleSize?: number;
  truncated?: boolean;
  fields?: Record<string, VerificationFieldStat>;
  error?: string;
} {
  const items = Array.isArray(details.items) ? details.items : [];
  if (!items.length) return { outcome: "failed", error: "empty" };
  const sampleSize = items.length;
  const fields: Record<string, VerificationFieldStat> = {};
  for (const field of REPORT_FIELDS) {
    const valid = items.filter((paper) => {
      const value = paper?.[field];
      return typeof value === "string" && value.trim().length > 0;
    }).length;
    fields[field] = { valid, denominator: sampleSize };
  }
  return {
    outcome: "parsed",
    sampleSize,
    truncated: Boolean(
      details.truncated ||
        (Number.isFinite(details.total) &&
          (details.total as number) > sampleSize),
    ),
    fields,
  };
}

export function buildVerificationReport({
  target,
  details,
  error,
  now = new Date(),
  system,
  zoteroVersion,
  pluginVersion,
}: {
  target: VerificationTarget;
  details?: { items: readonly any[]; total?: number; truncated?: boolean };
  error?: unknown;
  now?: Date | string | number;
  system?: string;
  zoteroVersion?: string;
  pluginVersion?: string;
}): Record<string, unknown> {
  if (!isText(system, 100) || !/\S/.test(system)) system = "Unknown system";
  const zotero = String(zoteroVersion ?? "");
  if (!VERSION_PATTERN.test(zotero))
    throw new Error("Invalid verification report context");
  let result: Record<string, unknown>;
  if (error) {
    result = { outcome: "failed", error: verificationErrorCategory(error) };
  } else if (details) {
    const summary = summarizeVerificationSample(details);
    if (summary.outcome === "failed") {
      result = { outcome: "failed", error: summary.error || "empty" };
    } else {
      result = {
        outcome: "parsed",
        sampleSize: summary.sampleSize,
        truncated: summary.truncated,
        fields: summary.fields,
      };
    }
  } else {
    result = { outcome: "failed", error: "other" };
  }
  const testedAt =
    now instanceof Date
      ? now.toISOString()
      : Number.isNaN(Date.parse(String(now)))
        ? new Date().toISOString()
        : new Date(String(now)).toISOString();
  const report: Record<string, unknown> = {
    formatVersion: 1,
    taskId: target.taskId,
    taskRevision: target.revision,
    testedAt,
    system: String(system).slice(0, 100),
    zoteroVersion: zotero,
    ...(pluginVersion && VERSION_PATTERN.test(pluginVersion)
      ? { pluginVersion }
      : {}),
    method: "anonymous-check",
    result,
  };
  return report;
}

export function verificationReportText(report: Record<string, any>): string {
  const lines = [
    "ZoTracer verification report",
    "Task: " + report.taskId + " (revision " + report.taskRevision + ")",
    "Tested: " + report.testedAt,
    "System: " + report.system,
    "Zotero: " +
      report.zoteroVersion +
      (report.pluginVersion ? " · ZoTracer: " + report.pluginVersion : ""),
    "Method: " + report.method,
    "Outcome: " + report.result.outcome,
  ];
  if (report.result.outcome === "parsed") {
    lines.push(
      "Sample: " +
        report.result.sampleSize +
        (report.result.truncated ? " (truncated)" : " (not truncated)"),
    );
    for (const [field, stat] of Object.entries(
      report.result.fields as Record<string, VerificationFieldStat>,
    ))
      lines.push(field + ": " + stat.valid + "/" + stat.denominator);
  } else lines.push("Error category: " + report.result.error);
  lines.push(
    "Still unverified: native Zotero subscription, article link access",
  );
  return lines.join("\n");
}
