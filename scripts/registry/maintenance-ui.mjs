// Local maintainer UI server. It binds loopback only, reads local candidate
// storage and never contacts publishers, Issues or remote services. All
// decisions use the same store modules as the CLI.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { readAdapters, releaseAdapters } from "./adapters.mjs";
import { createCandidateStore, REVIEW_DECISIONS } from "./candidate-store.mjs";
import { readJournalInventory } from "./catalog.mjs";
import { readCommunityTasks } from "./community-tasks.mjs";
import { summarizeReviewBatch } from "./review-batch.mjs";
import { buildSiteResources } from "./site-resources.mjs";
import {
  importVerificationReports,
  verificationReportEntries,
} from "./verification-reports.mjs";
import { readVerificationTargets } from "./verification-targets.mjs";

const htmlPath = fileURLToPath(
  new URL("./maintenance-ui.html", import.meta.url),
);
const MAX_BODY = 2 * 1024 * 1024;
const UI_REPORTS = ["logs", "maintenance-ui", "reports.json"];
const UI_DECISIONS = ["accepted", "needs-info", "conflict", "deferred"];

function nowIso(now = new Date()) {
  return new Date(now).toISOString();
}

// The CLI and UI share <project>/logs. Accept an explicit registry directory
// as well, but never create a second log tree inside the reviewed data.
function projectRoot(root) {
  const path = resolve(root);
  if (existsSync(join(path, "registry", "taxonomy"))) return path;
  if (basename(path) === "registry" && existsSync(join(path, "taxonomy")))
    return dirname(path);
  throw Error("找不到 registry/taxonomy，请将 --root 指向项目根目录。");
}

function reportsFile(root) {
  return join(projectRoot(root), ...UI_REPORTS);
}

export function readUiReports(root) {
  const file = reportsFile(root);
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(data)) throw Error("Invalid maintenance report history");
  return data;
}

function appendUiReports(root, result) {
  const file = reportsFile(root);
  mkdirSync(dirname(file), { recursive: true });
  const list = readUiReports(root);
  list.push({ importedAt: nowIso(), result });
  const bounded = list.slice(-50);
  writeFileSync(file, JSON.stringify(bounded, null, 2) + "\n", "utf8");
  return bounded;
}

function candidateSummary(store, candidate) {
  return {
    ...candidate,
    missing: store.missingFor(candidate),
  };
}

export function maintenanceState(
  root = process.cwd(),
  { now = new Date() } = {},
) {
  const project = projectRoot(root);
  const registry = join(project, "registry");
  const inventory = readJournalInventory(registry);
  const siteResources = buildSiteResources(registry);
  const adapters = readAdapters(registry);
  const released = releaseAdapters(registry, adapters);
  const release = released.rules.flatMap((rule) =>
    rule.bindings.map((binding) => binding.sourceId),
  );
  const store = createCandidateStore({ root: project });
  const candidates = store
    .list()
    .map((candidate) => candidateSummary(store, candidate));
  const verificationQueue = [];
  for (const candidate of candidates) {
    for (const address of candidate.addresses ?? []) {
      verificationQueue.push({
        kind: "candidate",
        candidateId: candidate.candidateId,
        title: candidate.title,
        addressId: address.addressId,
        url: address.officialUrl,
        scope: address.scope,
        status: address.verification?.status ?? "pending",
        missing: store.missingFor(candidate, address),
        review: candidate.review?.decision ?? "pending",
        platform: siteResources.sources[address.sourceId] ?? "unknown",
        discipline: candidate.disciplines?.[0] ?? null,
      });
    }
    if (!(candidate.addresses ?? []).length && candidate.missing?.length) {
      verificationQueue.push({
        kind: "candidate",
        candidateId: candidate.candidateId,
        title: candidate.title,
        addressId: null,
        url: null,
        scope: null,
        status: "pending",
        missing: candidate.missing,
        review: candidate.review?.decision ?? "pending",
        platform: "unknown",
        discipline: candidate.disciplines?.[0] ?? null,
      });
    }
  }
  for (const journal of inventory.journals) {
    for (const source of journal.sources ?? []) {
      if (source.status === "pending" || source.status === "degraded") {
        verificationQueue.push({
          kind: "source",
          journalId: journal.journalId,
          title: journal.title,
          sourceId: source.sourceId,
          addressId: null,
          url: source.officialUrl ?? null,
          scope: source.scope,
          status: source.status,
          missing: [],
          review: null,
          platform: siteResources.sources[source.sourceId] ?? "unknown",
          discipline:
            journal.classification?.primary ??
            (journal.multidisciplinary ? "multidisciplinary" : null),
        });
      }
    }
  }
  const listed = [];
  const anomalies = [];
  for (const journal of inventory.journals) {
    for (const source of journal.sources ?? []) {
      const platform = siteResources.sources[source.sourceId] ?? "unknown";
      if (["active", "degraded"].includes(source.status)) {
        listed.push({
          journalId: journal.journalId,
          sourceId: source.sourceId,
          title: journal.title,
          publisher: journal.publisher,
          scope: source.scope,
          status: source.status,
          statusReason: source.statusReason ?? null,
          url: source.officialUrl ?? null,
          platform,
          languages: journal.languages,
          discipline: journal.classification?.primary ?? "multidisciplinary",
          verifiedAt:
            source.verification?.[source.preferred ?? "official"]?.verifiedAt ??
            null,
        });
      }
      if (
        ["degraded", "pending", "deprecated", "withdrawn"].includes(
          source.status,
        )
      )
        anomalies.push({
          kind: "source",
          journalId: journal.journalId,
          sourceId: source.sourceId,
          title: journal.title,
          status: source.status,
          reason: source.statusReason ?? null,
          url: source.officialUrl ?? null,
        });
    }
  }
  for (const candidate of candidates) {
    if (
      ["conflict", "rejected", "withdrawn", "deferred"].includes(
        candidate.review?.decision,
      )
    )
      anomalies.push({
        kind: "candidate",
        candidateId: candidate.candidateId,
        title: candidate.title,
        status: candidate.review.decision,
        reason: candidate.review.note ?? null,
      });
    for (const address of candidate.addresses ?? []) {
      const status = address.verification?.status;
      if (["failed", "blocked", "withdrawn"].includes(status))
        anomalies.push({
          kind: "candidate-address",
          candidateId: candidate.candidateId,
          addressId: address.addressId,
          title: candidate.title,
          status,
          reason: address.verification?.note ?? null,
          url: address.officialUrl ?? null,
        });
    }
  }
  const tasks = readCommunityTasks(registry);
  const targets = readVerificationTargets(registry);
  return {
    schemaVersion: 1,
    generatedAt: nowIso(now),
    counts: {
      candidates: candidates.length,
      verificationQueue: verificationQueue.length,
      listed: listed.length,
      adapters: adapters.rules.length,
      anomalies: anomalies.length,
    },
    candidates,
    verificationQueue,
    listed,
    adapters: {
      rules: adapters.rules.map((rule) => ({
        id: rule.id,
        platform: rule.platform,
        version: rule.version,
        status: rule.status,
        minEngineVersion: rule.minEngineVersion,
        bindings: (rule.bindings ?? []).map((binding) => ({
          sourceId: binding.sourceId,
          released: release.includes(binding.sourceId),
        })),
      })),
      withdrawn: adapters.withdrawn,
      release,
      publishedBindings: release,
    },
    anomalies,
    tasks: tasks.map((task) => ({
      taskId: task.taskId,
      revision: task.revision,
      journal: task.journal,
      status: task.status,
      open: task.open,
      public: task.public,
      issueNumber: task.issueNumber ?? null,
    })),
    targets,
    reports: readUiReports(project),
    catalogAvailable: true,
    inventoryAvailable: true,
  };
}

export function candidateTaskDraft(
  root,
  candidateId,
  { addressId, now = new Date() } = {},
) {
  const store = createCandidateStore({ root: projectRoot(root) });
  const candidate = store.get(candidateId);
  const address = addressId
    ? candidate.addresses.find((item) => item.addressId === addressId)
    : candidate.addresses[0];
  const missing = store.missingFor(candidate, address);
  const sourceMissing = missing.some((item) =>
    ["feedUrl", "scope"].includes(item),
  );
  const status = sourceMissing ? "needs-source" : "needs-verification";
  const taskId = (candidate.candidateId + "-needs-info")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  const needZh = missing.length ? missing.join("、") : "复核";
  const task = {
    taskId,
    revision: 1,
    ...(Number.isSafeInteger(
      candidate.contributions?.find((item) => item.issueNumber)?.issueNumber,
    )
      ? {
          issueNumber: candidate.contributions.find((item) => item.issueNumber)
            .issueNumber,
        }
      : {}),
    journal: candidate.title || candidate.candidateId,
    ...(candidate.disciplines?.[0]
      ? { discipline: candidate.disciplines[0] }
      : {}),
    status,
    participation: ["help-wanted", "no-code"],
    summary: {
      en:
        "Help complete the reviewed record for " +
        (candidate.title || candidate.candidateId) +
        ". Missing: " +
        (missing.join(", ") || "review"),
      zh:
        "帮助补全" +
        (candidate.title || candidate.candidateId) +
        "的审核信息。缺少：" +
        needZh,
    },
    instructions: {
      en: "Check the official journal website and reply on the original issue with the missing public information and its source. Do not include private links, credentials, library records or local paths.",
      zh: "核对期刊官网并在原 Issue 回复缺失的公开信息及依据，不要提供私人链接、凭据、文库记录或本机路径。",
    },
    completion: {
      en: "The original issue contains the requested public information so a maintainer can review the record.",
      zh: "原 Issue 包含所需公开信息，维护者可据此继续复核。",
    },
    updatedAt: nowIso(now),
    open: false,
    public: false,
  };
  const replyDraft = [
    "## 维护者回复草稿",
    "",
    "- 候选编号：" +
      candidate.candidateId +
      (address ? " · " + address.addressId : ""),
    "- 当前缺项：" + (missing.join(", ") || "无"),
    "- 任务编号（待确认 Issue 后开放）：" + taskId,
    "",
    "请补充上述公开信息并注明依据；确认后维护者会更新任务修订并备注处理结论。",
  ].join("\n");
  return {
    candidateId: candidate.candidateId,
    addressId: address?.addressId ?? null,
    missing,
    taskId,
    yaml: stringify(task),
    task,
    replyDraft,
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const length = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(length) && length > MAX_BODY)
    throw Object.assign(new Error("Request body too large"), { status: 413 });
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY)
      throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("Invalid JSON body"), { status: 400 });
  }
}

export async function handleMaintenanceRequest(
  req,
  res,
  { root = process.cwd(), now } = {},
) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (
    req.method === "GET" &&
    (url.pathname === "/" || url.pathname === "/index.html")
  ) {
    const html = readFileSync(htmlPath, "utf8");
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy":
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    res.end(html);
    return;
  }
  try {
    root = projectRoot(root);
    if (req.method === "GET" && url.pathname === "/api/state") {
      sendJson(res, 200, maintenanceState(root, { now }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/reports") {
      sendJson(res, 200, { reports: readUiReports(root) });
      return;
    }
    const detail = /^\/api\/candidates\/([a-z0-9-]+)$/.exec(url.pathname);
    if (req.method === "GET" && detail) {
      const store = createCandidateStore({ root });
      const candidate = store.get(detail[1]);
      sendJson(res, 200, {
        ...candidateSummary(store, candidate),
        submissions: candidate.addresses.map((address) => ({
          addressId: address.addressId,
          scope: address.scope,
          status: address.verification?.status ?? "pending",
          missing: store.missingFor(candidate, address),
          submission: store.toJournalSubmission(
            candidate.candidateId,
            address.addressId,
          ),
        })),
        reports: readUiReports(root).filter((item) =>
          JSON.stringify(item).includes(candidate.candidateId),
        ),
      });
      return;
    }
    const review = /^\/api\/candidates\/([a-z0-9-]+)\/review$/.exec(
      url.pathname,
    );
    if (req.method === "POST" && review) {
      const body = await readJsonBody(req);
      if (
        !UI_DECISIONS.includes(body.decision) ||
        !REVIEW_DECISIONS.includes(body.decision)
      ) {
        sendJson(res, 400, { error: "Unknown review decision" });
        return;
      }
      const store = createCandidateStore({ root });
      const candidate = store.setReview(review[1], body.decision, {
        note: typeof body.note === "string" ? body.note : null,
        ...(now ? { at: nowIso(now) } : {}),
      });
      sendJson(res, 200, candidateSummary(store, candidate));
      return;
    }
    const draft = /^\/api\/candidates\/([a-z0-9-]+)\/task-draft$/.exec(
      url.pathname,
    );
    if (req.method === "POST" && draft) {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        candidateTaskDraft(root, draft[1], {
          addressId:
            typeof body.addressId === "string" ? body.addressId : undefined,
          now,
        }),
      );
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/candidates/lead") {
      const body = await readJsonBody(req);
      const store = createCandidateStore({ root });
      const candidate = store.addLead({
        title: body.title,
        issn: body.issn,
        ...(body.homepage ? { homepage: body.homepage } : {}),
      });
      sendJson(res, 200, candidateSummary(store, candidate));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/reports/import") {
      const body = await readJsonBody(req);
      const entries = verificationReportEntries(
        body?.report ?? body,
        body?.replyRef,
      );
      const history = readUiReports(root);
      const result = importVerificationReports({
        entries,
        root: join(root, "registry"),
        previous: {
          reports: history.flatMap(({ result }) => result.reports ?? []),
          clues: history.flatMap(({ result }) => result.clues ?? []),
        },
        ...(now ? { now } : {}),
      });
      appendUiReports(root, result);
      sendJson(res, 200, result);
      return;
    }
    if (
      req.method === "POST" &&
      url.pathname === "/api/review-batch/summarize"
    ) {
      const body = await readJsonBody(req);
      const result = summarizeReviewBatch({
        plan: body.plan,
        state: body.state,
        reports: Array.isArray(body.reports) ? body.reports : [],
        now,
      });
      sendJson(res, 200, result);
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 400;
    sendJson(res, status, {
      error:
        status === 413
          ? "Request body too large"
          : status === 400
            ? String(error?.message || "Invalid request").slice(0, 200)
            : "Request failed",
    });
  }
}

export function createMaintenanceServer({ root = process.cwd(), now } = {}) {
  return createServer((req, res) => {
    void handleMaintenanceRequest(req, res, { root, now });
  });
}

export async function startMaintenanceServer({
  root = process.cwd(),
  port = 0,
  host = "127.0.0.1",
  now,
} = {}) {
  if (!["127.0.0.1", "::1", "localhost"].includes(host))
    throw new Error("Maintenance UI only binds loopback");
  const server = createMaintenanceServer({ root, now });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const url = "http://127.0.0.1:" + address.port + "/";
  return {
    server,
    url,
    port: address.port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const indexOf = (flag) => process.argv.indexOf(flag);
  const rootIndex = indexOf("--root");
  const root = rootIndex > 0 ? process.argv[rootIndex + 1] : process.cwd();
  const portIndex = indexOf("--port");
  const port = portIndex > 0 ? Number(process.argv[portIndex + 1]) : 43117;
  const started = await startMaintenanceServer({
    root,
    port: Number.isSafeInteger(port) && port > 0 ? port : 0,
  });
  console.log("Maintenance UI " + started.url);
  const stop = async () => {
    await started.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
