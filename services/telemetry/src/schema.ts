export const TELEMETRY_SCHEMA_VERSION = 1;

export const ZOTERO_MAJORS = ["7", "8", "9", "10", "other", "unknown"] as const;
export const OS_VALUES = ["mac", "win", "linux", "unknown"] as const;
export const LOCALE_VALUES = [
  "en-US",
  "zh-CN",
  "de-DE",
  "es-ES",
  "fr-FR",
  "ja-JP",
  "ko-KR",
  "pt-BR",
  "other",
] as const;
export const THEME_VALUES = ["light", "dark", "system"] as const;
export const ACTIVITY_BUCKETS = [
  "0",
  "<500",
  "500-1k",
  "1k-10k",
  "10k-50k",
  "50k+",
] as const;
export const ARTICLE_BUCKETS = [
  "0",
  "<50",
  "50-200",
  "200-1k",
  "1k-5k",
  "5k+",
] as const;
export const CONTENT_BUCKETS = [
  "0",
  "<100",
  "100-500",
  "500-2k",
  "2k-10k",
  "10k+",
] as const;
export const DB_SIZE_BUCKETS = [
  "unknown",
  "<1mb",
  "1-5mb",
  "5-20mb",
  "20-100mb",
  "100mb+",
] as const;
export const ACTIVE_DAYS_BUCKETS = [
  "0",
  "<7",
  "7-30",
  "30-90",
  "90-365",
  "365+",
] as const;
export const SPAN_MONTHS_BUCKETS = ["0", "<1", "1-6", "6-24", "24+"] as const;
export const LIBRARY_COUNT_BUCKETS = ["0", "1", "2-5", "6+"] as const;
export const ZOTERO_SYNC_STORAGE_VALUES = ["none", "zotero", "webdav"] as const;
export const FEATURE_NAMES = [
  "overview",
  "activity",
  "rankings",
  "milestones",
  "reports",
  "rediscover",
  "wander",
  "insights",
  "settings",
  "share",
  "report_html",
  "report_share",
] as const;

const ALLOWED_KEYS = new Set<string>([
  "schema",
  "bucketWeek",
  "pluginVersion",
  "zoteroMajor",
  "os",
  "locale",
  "theme",
  "dbSchemaVersion",
  "historyRuleVersion",
  "activityBucket",
  "articleBucket",
  "contentBucket",
  "dbSizeBucket",
  "activeDaysBucket",
  "spanMonthsBucket",
  "libraryCountBucket",
  "hasGroupLibraries",
  "hasRssFeeds",
  "hasCharteroImport",
  "hasZoteroSync",
  "zoteroSyncStorage",
  "hasAiConfigured",
  "hasFlomoConfigured",
  "hasPublications",
  "autoUpdateEnabled",
  "featuresUsed",
]);

export type ZoteroMajor = (typeof ZOTERO_MAJORS)[number];
export type OsValue = (typeof OS_VALUES)[number];
export type LocaleValue = (typeof LOCALE_VALUES)[number];
export type ThemeValue = (typeof THEME_VALUES)[number];
export type ActivityBucket = (typeof ACTIVITY_BUCKETS)[number];
export type ArticleBucket = (typeof ARTICLE_BUCKETS)[number];
export type ContentBucket = (typeof CONTENT_BUCKETS)[number];
export type DbSizeBucket = (typeof DB_SIZE_BUCKETS)[number];
export type ActiveDaysBucket = (typeof ACTIVE_DAYS_BUCKETS)[number];
export type SpanMonthsBucket = (typeof SPAN_MONTHS_BUCKETS)[number];
export type LibraryCountBucket = (typeof LIBRARY_COUNT_BUCKETS)[number];
export type ZoteroSyncStorage = (typeof ZOTERO_SYNC_STORAGE_VALUES)[number];
export type FeatureName = (typeof FEATURE_NAMES)[number];

export interface TelemetryPayload {
  schema: 1;
  bucketWeek: string;
  pluginVersion: string;
  zoteroMajor: ZoteroMajor;
  os: OsValue;
  locale: LocaleValue;
  theme: ThemeValue;
  dbSchemaVersion: number;
  historyRuleVersion: number;
  activityBucket: ActivityBucket;
  articleBucket: ArticleBucket;
  contentBucket: ContentBucket;
  dbSizeBucket: DbSizeBucket;
  activeDaysBucket: ActiveDaysBucket;
  spanMonthsBucket: SpanMonthsBucket;
  libraryCountBucket: LibraryCountBucket;
  hasGroupLibraries: boolean;
  hasRssFeeds: boolean;
  hasCharteroImport: boolean;
  hasZoteroSync: boolean;
  zoteroSyncStorage: ZoteroSyncStorage;
  hasAiConfigured: boolean;
  hasFlomoConfigured: boolean;
  hasPublications: boolean;
  autoUpdateEnabled: boolean;
  featuresUsed: FeatureName[];
}

function isoThursdayUtcMs(date: Date): number {
  const utc = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  return utc.getTime();
}

export function isoWeekKey(date: Date = new Date()): string {
  const thuMs = isoThursdayUtcMs(date);
  const thu = new Date(thuMs);
  const yearStartMs = Date.UTC(thu.getUTCFullYear(), 0, 1);
  const weekNo = Math.ceil(((thuMs - yearStartMs) / 86400000 + 1) / 7);
  return `${thu.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function parseIsoWeekThursdayMs(weekStr: string): number | null {
  const match = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(weekStr);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1ThuMs = jan4.getTime() + (4 - jan4Day) * 86400000;
  const targetThuMs = week1ThuMs + (week - 1) * 7 * 86400000;
  return isoWeekKey(new Date(targetThuMs)) === weekStr ? targetThuMs : null;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): { ok: true; value: T } | { ok: false; error: string } {
  if (
    typeof value !== "string" ||
    !(allowed as readonly string[]).includes(value)
  ) {
    return { ok: false, error: `Invalid ${field}` };
  }
  return { ok: true, value: value as T };
}

function intRange(
  value: unknown,
  min: number,
  max: number,
  field: string,
): { ok: true; value: number } | { ok: false; error: string } {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    return { ok: false, error: `Invalid ${field}` };
  }
  return { ok: true, value };
}

function boolField(
  value: unknown,
  field: string,
): { ok: true; value: boolean } | { ok: false; error: string } {
  if (typeof value !== "boolean") {
    return { ok: false, error: `Invalid ${field}` };
  }
  return { ok: true, value };
}

export function validateTelemetryPayload(
  raw: unknown,
  now: Date = new Date(),
): { ok: true; data: TelemetryPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Payload must be a JSON object" };
  }

  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== ALLOWED_KEYS.size) {
    return { ok: false, error: "Unexpected field count" };
  }
  for (const key of keys) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `Unknown field: ${key}` };
    }
  }

  if (record.schema !== TELEMETRY_SCHEMA_VERSION) {
    return { ok: false, error: "Unsupported schema version" };
  }

  if (typeof record.bucketWeek !== "string") {
    return { ok: false, error: "Invalid bucketWeek" };
  }
  const targetThuMs = parseIsoWeekThursdayMs(record.bucketWeek);
  const currentThuMs = isoThursdayUtcMs(now);
  if (
    targetThuMs === null ||
    Math.abs(targetThuMs - currentThuMs) > 14 * 86400000
  ) {
    return { ok: false, error: "bucketWeek outside accepted window" };
  }

  if (
    typeof record.pluginVersion !== "string" ||
    record.pluginVersion.length > 32 ||
    !/^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?$/i.test(record.pluginVersion)
  ) {
    return { ok: false, error: "Invalid pluginVersion" };
  }

  const zoteroMajor = oneOf(record.zoteroMajor, ZOTERO_MAJORS, "zoteroMajor");
  if (!zoteroMajor.ok) return zoteroMajor;
  const os = oneOf(record.os, OS_VALUES, "os");
  if (!os.ok) return os;
  const locale = oneOf(record.locale, LOCALE_VALUES, "locale");
  if (!locale.ok) return locale;
  const theme = oneOf(record.theme, THEME_VALUES, "theme");
  if (!theme.ok) return theme;

  const dbSchemaVersion = intRange(
    record.dbSchemaVersion,
    0,
    99,
    "dbSchemaVersion",
  );
  if (!dbSchemaVersion.ok) return dbSchemaVersion;
  const historyRuleVersion = intRange(
    record.historyRuleVersion,
    0,
    99,
    "historyRuleVersion",
  );
  if (!historyRuleVersion.ok) return historyRuleVersion;

  const activityBucket = oneOf(
    record.activityBucket,
    ACTIVITY_BUCKETS,
    "activityBucket",
  );
  if (!activityBucket.ok) return activityBucket;
  const articleBucket = oneOf(
    record.articleBucket,
    ARTICLE_BUCKETS,
    "articleBucket",
  );
  if (!articleBucket.ok) return articleBucket;
  const contentBucket = oneOf(
    record.contentBucket,
    CONTENT_BUCKETS,
    "contentBucket",
  );
  if (!contentBucket.ok) return contentBucket;
  const dbSizeBucket = oneOf(
    record.dbSizeBucket,
    DB_SIZE_BUCKETS,
    "dbSizeBucket",
  );
  if (!dbSizeBucket.ok) return dbSizeBucket;
  const activeDaysBucket = oneOf(
    record.activeDaysBucket,
    ACTIVE_DAYS_BUCKETS,
    "activeDaysBucket",
  );
  if (!activeDaysBucket.ok) return activeDaysBucket;
  const spanMonthsBucket = oneOf(
    record.spanMonthsBucket,
    SPAN_MONTHS_BUCKETS,
    "spanMonthsBucket",
  );
  if (!spanMonthsBucket.ok) return spanMonthsBucket;
  const libraryCountBucket = oneOf(
    record.libraryCountBucket,
    LIBRARY_COUNT_BUCKETS,
    "libraryCountBucket",
  );
  if (!libraryCountBucket.ok) return libraryCountBucket;

  const hasGroupLibraries = boolField(
    record.hasGroupLibraries,
    "hasGroupLibraries",
  );
  if (!hasGroupLibraries.ok) return hasGroupLibraries;
  const hasRssFeeds = boolField(record.hasRssFeeds, "hasRssFeeds");
  if (!hasRssFeeds.ok) return hasRssFeeds;
  const hasCharteroImport = boolField(
    record.hasCharteroImport,
    "hasCharteroImport",
  );
  if (!hasCharteroImport.ok) return hasCharteroImport;
  const hasZoteroSync = boolField(record.hasZoteroSync, "hasZoteroSync");
  if (!hasZoteroSync.ok) return hasZoteroSync;
  const zoteroSyncStorage = oneOf(
    record.zoteroSyncStorage,
    ZOTERO_SYNC_STORAGE_VALUES,
    "zoteroSyncStorage",
  );
  if (!zoteroSyncStorage.ok) return zoteroSyncStorage;
  const hasAiConfigured = boolField(record.hasAiConfigured, "hasAiConfigured");
  if (!hasAiConfigured.ok) return hasAiConfigured;
  const hasFlomoConfigured = boolField(
    record.hasFlomoConfigured,
    "hasFlomoConfigured",
  );
  if (!hasFlomoConfigured.ok) return hasFlomoConfigured;
  const hasPublications = boolField(record.hasPublications, "hasPublications");
  if (!hasPublications.ok) return hasPublications;
  const autoUpdateEnabled = boolField(
    record.autoUpdateEnabled,
    "autoUpdateEnabled",
  );
  if (!autoUpdateEnabled.ok) return autoUpdateEnabled;

  if (!Array.isArray(record.featuresUsed) || record.featuresUsed.length > 16) {
    return { ok: false, error: "Invalid featuresUsed" };
  }
  const seenFeatures = new Set<FeatureName>();
  for (const item of record.featuresUsed) {
    const f = oneOf(item, FEATURE_NAMES, "featuresUsed[]");
    if (!f.ok) return f;
    seenFeatures.add(f.value);
  }

  return {
    ok: true,
    data: {
      schema: TELEMETRY_SCHEMA_VERSION,
      bucketWeek: record.bucketWeek,
      pluginVersion: record.pluginVersion,
      zoteroMajor: zoteroMajor.value,
      os: os.value,
      locale: locale.value,
      theme: theme.value,
      dbSchemaVersion: dbSchemaVersion.value,
      historyRuleVersion: historyRuleVersion.value,
      activityBucket: activityBucket.value,
      articleBucket: articleBucket.value,
      contentBucket: contentBucket.value,
      dbSizeBucket: dbSizeBucket.value,
      activeDaysBucket: activeDaysBucket.value,
      spanMonthsBucket: spanMonthsBucket.value,
      libraryCountBucket: libraryCountBucket.value,
      hasGroupLibraries: hasGroupLibraries.value,
      hasRssFeeds: hasRssFeeds.value,
      hasCharteroImport: hasCharteroImport.value,
      hasZoteroSync: hasZoteroSync.value,
      zoteroSyncStorage: zoteroSyncStorage.value,
      hasAiConfigured: hasAiConfigured.value,
      hasFlomoConfigured: hasFlomoConfigured.value,
      hasPublications: hasPublications.value,
      autoUpdateEnabled: autoUpdateEnabled.value,
      featuresUsed: [...seenFeatures],
    },
  };
}
