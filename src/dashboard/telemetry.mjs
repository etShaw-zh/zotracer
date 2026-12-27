/* global Zotero, URL */
import L10n from "./l10n.mjs";
import { readFlomoWebhook } from "./settings-flomo.mjs";
const TELEMETRY_PREFIX = "extensions.zotero.zotracer.telemetry.";
const DASHBOARD_PREFIX = "extensions.zotero.zotracer.dashboard.";
const DEFAULT_ENDPOINT =
  "https://zotracer-telemetry.zotracer.workers.dev/v1/telemetry";
const WEEKLY_MS = 6 * 86400000;
const REQUEST_TIMEOUT_MS = 5000;

const FEATURE_NAMES = Object.freeze([
  "overview",
  "activity",
  "rankings",
  "milestones",
  "reports",
  "insights",
  "settings",
  "share",
  "report_html",
  "report_share",
]);
const FEATURE_SET = new Set(FEATURE_NAMES);

const LOCALE_MAP = new Map([
  ["en-us", "en-US"],
  ["en", "en-US"],
  ["zh-cn", "zh-CN"],
  ["zh-hans", "zh-CN"],
  ["zh", "zh-CN"],
  ["de-de", "de-DE"],
  ["de", "de-DE"],
  ["es-es", "es-ES"],
  ["es", "es-ES"],
  ["fr-fr", "fr-FR"],
  ["fr", "fr-FR"],
  ["ja-jp", "ja-JP"],
  ["ja", "ja-JP"],
  ["ko-kr", "ko-KR"],
  ["ko", "ko-KR"],
  ["pt-br", "pt-BR"],
  ["pt", "pt-BR"],
]);

function readRawPref(zotero, key, fallback) {
  try {
    const value = zotero?.Prefs?.get?.(key, true);
    return value === undefined || value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeRawPref(zotero, key, value) {
  try {
    zotero?.Prefs?.set?.(key, value, true);
    return true;
  } catch {
    return false;
  }
}

function isoWeekKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const safe = Number.isFinite(d.getTime()) ? d : new Date();
  const utc = new Date(
    Date.UTC(safe.getUTCFullYear(), safe.getUTCMonth(), safe.getUTCDate()),
  );
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStartMs = Date.UTC(utc.getUTCFullYear(), 0, 1);
  const weekNo = Math.ceil(((utc.getTime() - yearStartMs) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function bucketCount(value, thresholds, overflowLabel) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  for (const [max, label] of thresholds) {
    if (n <= max) return label;
  }
  return overflowLabel;
}

function activityBucket(count) {
  return bucketCount(
    count,
    [
      [0, "0"],
      [499, "<500"],
      [999, "500-1k"],
      [9999, "1k-10k"],
      [49999, "10k-50k"],
    ],
    "50k+",
  );
}

function articleBucket(count) {
  return bucketCount(
    count,
    [
      [0, "0"],
      [49, "<50"],
      [199, "50-200"],
      [999, "200-1k"],
      [4999, "1k-5k"],
    ],
    "5k+",
  );
}

function contentBucket(count) {
  return bucketCount(
    count,
    [
      [0, "0"],
      [99, "<100"],
      [499, "100-500"],
      [1999, "500-2k"],
      [9999, "2k-10k"],
    ],
    "10k+",
  );
}

function dbSizeBucket(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "unknown";
  const mb = n / (1024 * 1024);
  if (mb < 1) return "<1mb";
  if (mb < 5) return "1-5mb";
  if (mb < 20) return "5-20mb";
  if (mb < 100) return "20-100mb";
  return "100mb+";
}

function activeDaysBucket(days) {
  return bucketCount(
    days,
    [
      [0, "0"],
      [6, "<7"],
      [29, "7-30"],
      [89, "30-90"],
      [364, "90-365"],
    ],
    "365+",
  );
}

function spanMonthsBucket(firstTimestamp, now = new Date()) {
  if (!firstTimestamp) return "0";
  const first = new Date(firstTimestamp);
  if (!Number.isFinite(first.getTime())) return "0";
  const days = Math.max(0, (now.getTime() - first.getTime()) / 86400000);
  if (days < 30) return "<1";
  if (days < 180) return "1-6";
  if (days < 730) return "6-24";
  return "24+";
}

function libraryCountBucket(count) {
  return bucketCount(
    count,
    [
      [0, "0"],
      [1, "1"],
      [5, "2-5"],
    ],
    "6+",
  );
}

function detectOS(zotero, nav = globalThis.navigator) {
  if (zotero?.isMac) return "mac";
  if (zotero?.isWin) return "win";
  if (zotero?.isLinux) return "linux";
  const platform = String(
    zotero?.platform || nav?.platform || "",
  ).toLowerCase();
  if (platform.includes("mac") || platform.includes("darwin")) return "mac";
  if (platform.includes("win")) return "win";
  if (platform.includes("linux") || platform.includes("x11")) return "linux";
  return "unknown";
}

function detectZoteroMajor(zotero) {
  const raw = String(zotero?.version || "").trim();
  const match = /^(\d+)/.exec(raw);
  if (!match) return "unknown";
  const major = match[1];
  return ["7", "8", "9", "10"].includes(major) ? major : "other";
}

function normalizeLocale(locale) {
  const raw = String(locale || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
  if (!raw) return "other";
  if (LOCALE_MAP.has(raw)) return LOCALE_MAP.get(raw);
  const prefix = raw.split("-")[0];
  return LOCALE_MAP.get(prefix) || "other";
}

function validateEndpoint(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid telemetry endpoint URL");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Telemetry endpoint must not include credentials");
  }
  const protocol = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const isLoopback = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(host);
  if (protocol === "https:" || (protocol === "http:" && isLoopback)) {
    return parsed.toString();
  }
  throw new Error("Telemetry endpoint must use HTTPS or loopback HTTP");
}

function resolveEndpoint(zotero) {
  const custom = String(
    readRawPref(zotero, TELEMETRY_PREFIX + "endpoint", "") || "",
  ).trim();
  return custom || DEFAULT_ENDPOINT;
}

function readRecordedFeatures(zotero) {
  try {
    const raw = readRawPref(zotero, TELEMETRY_PREFIX + "features", "[]");
    const list = JSON.parse(String(raw || "[]"));
    if (!Array.isArray(list)) return [];
    return [
      ...new Set(list.filter((item) => FEATURE_SET.has(String(item || "")))),
    ].slice(0, 16);
  } catch {
    return [];
  }
}

function isEnabled(zotero) {
  return readRawPref(zotero, TELEMETRY_PREFIX + "enabled", false) === true;
}

function recordFeatureUse(zotero, feature) {
  if (!isEnabled(zotero)) return false;
  const name = String(feature || "");
  if (!FEATURE_SET.has(name)) return false;
  const current = readRecordedFeatures(zotero);
  if (current.includes(name)) return false;
  const updated = [...current, name].slice(0, 16);
  return writeRawPref(
    zotero,
    TELEMETRY_PREFIX + "features",
    JSON.stringify(updated),
  );
}

function clearRecordedFeatures(zotero) {
  return writeRawPref(zotero, TELEMETRY_PREFIX + "features", "[]");
}

function detectZoteroSync(zotero) {
  const autoSync = readRawPref(
    zotero,
    "extensions.zotero.sync.autoSync",
    false,
  );
  const hasUser = Boolean(
    String(
      readRawPref(zotero, "extensions.zotero.sync.server.username", "") || "",
    ).trim(),
  );
  const enabled = autoSync === true || hasUser;
  if (!enabled) return { hasZoteroSync: false, zoteroSyncStorage: "none" };
  const storageEnabled = readRawPref(
    zotero,
    "extensions.zotero.sync.storage.enabled",
    true,
  );
  if (storageEnabled === false) {
    return { hasZoteroSync: true, zoteroSyncStorage: "none" };
  }
  const protocol = String(
    readRawPref(zotero, "extensions.zotero.sync.storage.protocol", "zotero") ||
      "zotero",
  ).toLowerCase();
  return {
    hasZoteroSync: true,
    zoteroSyncStorage: protocol === "webdav" ? "webdav" : "zotero",
  };
}

function clampVersionInt(value) {
  const n = Math.floor(Number(value) || 0);
  return Math.max(0, Math.min(99, n));
}

function buildTelemetryPayload({
  ui,
  allTime = ui?.allTimeSummary || null,
  libraries = Array.isArray(ui?.libraries) ? ui.libraries : [],
  publications = ui?.publications,
  zotero,
  stats = null,
  historyStatus = null,
  charteroStatus = null,
  featuresUsed = null,
  locale = null,
  now = new Date(),
} = {}) {
  const rows =
    typeof ui?.workspaceRows === "function"
      ? ui.workspaceRows()
      : Array.isArray(ui?.activities)
        ? ui.activities
        : [];
  // Views may load only a recent window; keep telemetry on all-time totals.

  const summary = allTime
    ? { activeDays: allTime.activeDays, articles: allTime.articles }
    : typeof ui?.model?.summarize === "function"
      ? ui.model.summarize(rows)
      : { activeDays: 0, articles: 0 };

  let earliestTs = null;
  if (allTime?.first && typeof ui?.model?.dateOf === "function") {
    const t = +ui.model.dateOf(allTime.first);
    if (Number.isFinite(t)) earliestTs = t;
  }
  if (earliestTs === null)
    for (const r of rows) {
      if (!r?.timestamp) continue;
      const d =
        typeof ui?.model?.dateOf === "function"
          ? ui.model.dateOf(r.timestamp)
          : new Date(r.timestamp);
      const t = d.getTime();
      if (Number.isFinite(t) && (earliestTs === null || t < earliestTs)) {
        earliestTs = t;
      }
    }

  const rawVersion = String(
    ui?.byId?.("dashboard-version")?.textContent ||
      zotero?.ZoTracer?.version ||
      "0.0.0",
  )
    .replace(/^v/i, "")
    .trim();
  const pluginVersion = /^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?$/i.test(rawVersion)
    ? rawVersion.slice(0, 32)
    : "0.0.0";

  const rawTheme = String(ui?.getTheme?.() || "system").toLowerCase();
  const theme = ["light", "dark", "system"].includes(rawTheme)
    ? rawTheme
    : "system";

  const syncInfo = detectZoteroSync(zotero);
  const aiPref = String(
    readRawPref(zotero, DASHBOARD_PREFIX + "aiConfiguration", "") || "",
  ).trim();
  const autoUpdateEnabled =
    readRawPref(zotero, DASHBOARD_PREFIX + "autoUpdate", false) === true;

  const resolvedLocale =
    locale || L10n?.locale?.() || zotero?.locale || "en-US";
  const features = Array.isArray(featuresUsed)
    ? [
        ...new Set(
          featuresUsed.filter((item) => FEATURE_SET.has(String(item || ""))),
        ),
      ].slice(0, 16)
    : readRecordedFeatures(zotero);

  return {
    schema: 1,
    bucketWeek: isoWeekKey(now),
    pluginVersion,
    zoteroMajor: detectZoteroMajor(zotero),
    os: detectOS(zotero),
    locale: normalizeLocale(resolvedLocale),
    theme,
    dbSchemaVersion: clampVersionInt(stats?.schemaVersion),
    historyRuleVersion: clampVersionInt(historyStatus?.ruleVersion),
    activityBucket: activityBucket(
      stats?.activities ?? allTime?.total ?? rows.length,
    ),
    articleBucket: articleBucket(stats?.articles ?? summary.articles),
    contentBucket: contentBucket(stats?.contents ?? 0),
    dbSizeBucket: dbSizeBucket(stats?.bytes ?? 0),
    activeDaysBucket: activeDaysBucket(summary.activeDays),
    spanMonthsBucket: spanMonthsBucket(earliestTs, now),
    libraryCountBucket: libraryCountBucket(libraries.length),
    hasGroupLibraries: libraries.some((l) => l?.type === "group"),
    hasRssFeeds: libraries.some((l) => l?.type === "feed"),
    hasCharteroImport:
      Number(charteroStatus?.imported || 0) > 0 ||
      rows.some((r) => r?.activityType === "import_reading"),
    hasZoteroSync: syncInfo.hasZoteroSync,
    zoteroSyncStorage: syncInfo.zoteroSyncStorage,
    hasAiConfigured: aiPref.length > 2,
    hasFlomoConfigured: Boolean(readFlomoWebhook(zotero)),
    hasPublications: Array.isArray(publications) && publications.length > 0,
    autoUpdateEnabled,
    featuresUsed: features,
  };
}

// Onboarding precedes loadData(). Request the library list without loading
// article relations or collection memberships, and leave the dashboard untouched.
async function readSnapshot({
  ui,
  zotero,
  stats,
  historyStatus,
  charteroStatus,
  ...options
}) {
  const manager = ui?.manager;
  const [allTime, counts, history, chartero, collections, publications] =
    await Promise.all([
      manager?.getTelemetrySummary?.(),
      stats ?? manager?.getStatistics?.(),
      historyStatus ?? manager?.getHistoryBackfillStatus?.(),
      charteroStatus ?? manager?.getCharteroImportStatus?.(),
      !ui?.ready && manager?.getDashboardCollections
        ? manager.getDashboardCollections([])
        : { libraries: ui?.libraries },
      !ui?.ready && manager?.getDashboardPublications
        ? manager.getDashboardPublications()
        : ui?.publications,
    ]);
  const firstRun = ui?.ready === false;
  if (
    ((firstRun || manager?.getTelemetrySummary) &&
      allTime?.activeDays == null) ||
    ((firstRun || manager?.getStatistics) && counts?.activities == null) ||
    (firstRun &&
      (!Array.isArray(collections?.libraries) || !Array.isArray(publications)))
  ) {
    throw new Error("Telemetry data unavailable");
  }
  return buildTelemetryPayload({
    ui,
    zotero,
    ...options,
    allTime,
    stats: counts,
    historyStatus: history,
    charteroStatus: chartero,
    // A loaded dashboard may also retain historical, removed libraries.
    // Count current libraries just as the first-run preview does.
    libraries: collections?.libraries?.filter(
      (library) => library.available !== false,
    ),
    publications,
  });
}

async function sendTelemetry({ payload, endpoint, zotero }) {
  const url = validateEndpoint(endpoint);
  if (!url) throw new Error("Telemetry endpoint is not configured");
  if (typeof zotero?.HTTP?.request !== "function") {
    throw new Error("Zotero HTTP client is unavailable");
  }
  const response = await zotero.HTTP.request("POST", url, {
    body: JSON.stringify(payload),
    headers: { "Content-Type": "application/json" },
    timeout: REQUEST_TIMEOUT_MS,
  });
  const status = Number(response?.status ?? 204);
  if (status < 200 || status >= 300) {
    throw new Error(`HTTP ${status}`);
  }
  return true;
}

async function maybeSendWeekly({
  ui,
  zotero,
  stats = null,
  historyStatus = null,
  charteroStatus = null,
  now = new Date(),
} = {}) {
  if (!isEnabled(zotero)) return { sent: false, reason: "disabled" };
  try {
    const endpoint = validateEndpoint(resolveEndpoint(zotero));
    if (!endpoint) return { sent: false, reason: "no-endpoint" };
    const week = isoWeekKey(now);
    const lastWeek = String(
      readRawPref(zotero, TELEMETRY_PREFIX + "lastSentWeek", "") || "",
    );
    const lastAt = Number(
      readRawPref(zotero, TELEMETRY_PREFIX + "lastSentAt", 0) || 0,
    );
    if (
      lastWeek === week ||
      (Number.isFinite(lastAt) &&
        lastAt > 0 &&
        now.getTime() - lastAt < WEEKLY_MS)
    ) {
      return { sent: false, reason: "already-sent" };
    }

    const payload = await readSnapshot({
      ui,
      zotero,
      stats,
      historyStatus,
      charteroStatus,
      now,
    });
    // The user can opt out while the database reads are pending.
    if (!isEnabled(zotero)) return { sent: false, reason: "disabled" };
    await sendTelemetry({ payload, endpoint, zotero });
    writeRawPref(zotero, TELEMETRY_PREFIX + "lastSentWeek", week);
    writeRawPref(
      zotero,
      TELEMETRY_PREFIX + "lastSentAt",
      String(now.getTime()),
    );
    clearRecordedFeatures(zotero);
    return { sent: true, payload };
  } catch (error) {
    ui?.debug?.("telemetry", error?.message || String(error));
    return {
      sent: false,
      reason:
        error?.message?.includes("endpoint") || error?.message?.includes("URL")
          ? "invalid-endpoint"
          : "request-failed",
    };
  }
}

function attach(ui, zotero) {
  ui.recordTelemetryFeature = (feature) => recordFeatureUse(zotero, feature);
  ui.telemetry = {
    isEnabled: () => isEnabled(zotero),
    setEnabled: (enabled) => {
      const flag = Boolean(enabled);
      const key = TELEMETRY_PREFIX + "enabled";
      if (
        !writeRawPref(zotero, key, flag) ||
        readRawPref(zotero, key, null) !== flag
      ) {
        throw new Error("Unable to save telemetry preference");
      }
      if (!flag) clearRecordedFeatures(zotero);
      return flag;
    },
    getEndpoint: () => resolveEndpoint(zotero),
    validateEndpoint,
    setEndpoint: (raw) => {
      const clean = validateEndpoint(raw);
      writeRawPref(zotero, TELEMETRY_PREFIX + "endpoint", clean);
      return clean || DEFAULT_ENDPOINT;
    },
    getLastSentAt: () => {
      const ts = Number(
        readRawPref(zotero, TELEMETRY_PREFIX + "lastSentAt", 0) || 0,
      );
      return Number.isFinite(ts) && ts > 0 ? ts : 0;
    },
    previewPayload: (opts = {}) =>
      buildTelemetryPayload({ ui, zotero, ...opts }),
    previewSnapshot: (opts = {}) => readSnapshot({ ui, zotero, ...opts }),
    sendNow: async (opts = {}) => {
      const endpoint = validateEndpoint(resolveEndpoint(zotero));
      if (!endpoint) throw new Error("Telemetry endpoint is not configured");
      const now = opts.now || new Date();
      const payload = await readSnapshot({ ui, zotero, ...opts, now });
      await sendTelemetry({ payload, endpoint, zotero });
      writeRawPref(zotero, TELEMETRY_PREFIX + "lastSentWeek", isoWeekKey(now));
      writeRawPref(
        zotero,
        TELEMETRY_PREFIX + "lastSentAt",
        String(now.getTime()),
      );
      clearRecordedFeatures(zotero);
      return payload;
    },
    maybeSendWeekly: (opts = {}) => maybeSendWeekly({ ui, zotero, ...opts }),
  };
}

const api = {
  DEFAULT_ENDPOINT,
  FEATURE_NAMES,
  isoWeekKey,
  activityBucket,
  articleBucket,
  contentBucket,
  dbSizeBucket,
  activeDaysBucket,
  spanMonthsBucket,
  libraryCountBucket,
  detectOS,
  detectZoteroMajor,
  normalizeLocale,
  validateEndpoint,
  readRecordedFeatures,
  recordFeatureUse,
  clearRecordedFeatures,
  buildTelemetryPayload,
  sendTelemetry,
  maybeSendWeekly,
  attach,
};
export {
  DEFAULT_ENDPOINT,
  FEATURE_NAMES,
  isoWeekKey,
  activityBucket,
  articleBucket,
  contentBucket,
  dbSizeBucket,
  activeDaysBucket,
  spanMonthsBucket,
  libraryCountBucket,
  detectOS,
  detectZoteroMajor,
  normalizeLocale,
  validateEndpoint,
  readRecordedFeatures,
  recordFeatureUse,
  clearRecordedFeatures,
  buildTelemetryPayload,
  sendTelemetry,
  maybeSendWeekly,
  attach,
};
export default api;
