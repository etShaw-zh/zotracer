import type { TelemetryPayload } from "./schema.ts";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

export interface D1LikeDatabase {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

const INSERT_ENV_ROLLUP_SQL = `INSERT INTO weekly_environment_rollups (
  bucket_week, plugin_version, zotero_major, os, locale, theme, report_count
) VALUES (?, ?, ?, ?, ?, ?, 1)
ON CONFLICT (bucket_week, plugin_version, zotero_major, os, locale, theme)
DO UPDATE SET report_count = report_count + 1`;

const INSERT_SCALE_ROLLUP_SQL = `INSERT INTO weekly_scale_rollups (
  bucket_week, db_schema_version, history_rule_version, activity_bucket,
  article_bucket, content_bucket, db_size_bucket, active_days_bucket,
  span_months_bucket, library_count_bucket, has_group_libraries, has_rss_feeds,
  has_chartero_import, has_zotero_sync, zotero_sync_storage, has_ai_configured,
  has_flomo_configured, has_publications, auto_update_enabled, report_count
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
ON CONFLICT (
  bucket_week, db_schema_version, history_rule_version, activity_bucket,
  article_bucket, content_bucket, db_size_bucket, active_days_bucket,
  span_months_bucket, library_count_bucket, has_group_libraries, has_rss_feeds,
  has_chartero_import, has_zotero_sync, zotero_sync_storage, has_ai_configured,
  has_flomo_configured, has_publications, auto_update_enabled
)
DO UPDATE SET report_count = report_count + 1`;

const INSERT_FEATURE_ROLLUP_SQL = `INSERT INTO weekly_feature_rollups (
  bucket_week, feature_name, report_count
) VALUES (?, ?, 1)
ON CONFLICT (bucket_week, feature_name)
DO UPDATE SET report_count = report_count + 1`;

export async function recordTelemetry(
  db: D1LikeDatabase,
  payload: TelemetryPayload,
): Promise<void> {
  const statements: D1PreparedStatementLike[] = [
    db
      .prepare(INSERT_ENV_ROLLUP_SQL)
      .bind(
        payload.bucketWeek,
        payload.pluginVersion,
        payload.zoteroMajor,
        payload.os,
        payload.locale,
        payload.theme,
      ),
    db
      .prepare(INSERT_SCALE_ROLLUP_SQL)
      .bind(
        payload.bucketWeek,
        payload.dbSchemaVersion,
        payload.historyRuleVersion,
        payload.activityBucket,
        payload.articleBucket,
        payload.contentBucket,
        payload.dbSizeBucket,
        payload.activeDaysBucket,
        payload.spanMonthsBucket,
        payload.libraryCountBucket,
        payload.hasGroupLibraries ? 1 : 0,
        payload.hasRssFeeds ? 1 : 0,
        payload.hasCharteroImport ? 1 : 0,
        payload.hasZoteroSync ? 1 : 0,
        payload.zoteroSyncStorage,
        payload.hasAiConfigured ? 1 : 0,
        payload.hasFlomoConfigured ? 1 : 0,
        payload.hasPublications ? 1 : 0,
        payload.autoUpdateEnabled ? 1 : 0,
      ),
  ];

  for (const feature of payload.featuresUsed) {
    statements.push(
      db.prepare(INSERT_FEATURE_ROLLUP_SQL).bind(payload.bucketWeek, feature),
    );
  }

  await db.batch(statements);
}

interface EnvRow {
  bucket_week: string;
  plugin_version: string;
  zotero_major: string;
  os: string;
  locale: string;
  theme: string;
  report_count: number;
}

interface ScaleRow {
  bucket_week: string;
  db_schema_version: number;
  history_rule_version: number;
  activity_bucket: string;
  article_bucket: string;
  content_bucket: string;
  db_size_bucket: string;
  active_days_bucket: string;
  span_months_bucket: string;
  library_count_bucket: string;
  has_group_libraries: number;
  has_rss_feeds: number;
  has_chartero_import: number;
  has_zotero_sync: number;
  zotero_sync_storage: string;
  has_ai_configured: number;
  has_flomo_configured: number;
  has_publications: number;
  auto_update_enabled: number;
  report_count: number;
}

interface FeatureRow {
  bucket_week: string;
  feature_name: string;
  report_count: number;
}

function addCount(map: Map<string, number>, key: string, delta: number) {
  map.set(key, (map.get(key) || 0) + delta);
}

function mapToSortedObject(map: Map<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  );
}

export async function queryRollupStats(db: D1LikeDatabase, weeks = 8) {
  const clampedWeeks = Math.max(
    1,
    Math.min(52, Math.floor(Number(weeks) || 8)),
  );
  const weekRowsRes = await db
    .prepare(
      `SELECT DISTINCT bucket_week FROM weekly_environment_rollups ORDER BY bucket_week DESC LIMIT ?`,
    )
    .bind(clampedWeeks)
    .all<{ bucket_week: string }>();
  const weekList = (weekRowsRes.results || []).map((r) => r.bucket_week);

  if (!weekList.length) {
    return {
      weeks: [],
      totalReports: 0,
      totalsByWeek: {},
      byPluginVersion: {},
      byZoteroMajor: {},
      byOs: {},
      byLocale: {},
      byTheme: {},
      byActivityBucket: {},
      byArticleBucket: {},
      byContentBucket: {},
      byDbSizeBucket: {},
      byActiveDaysBucket: {},
      bySpanMonthsBucket: {},
      byLibraryCountBucket: {},
      byZoteroSyncStorage: {},
      booleans: {},
      features: {},
    };
  }

  const placeholders = weekList.map(() => "?").join(",");
  const [envRes, scaleRes, featureRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM weekly_environment_rollups WHERE bucket_week IN (${placeholders})`,
      )
      .bind(...weekList)
      .all<EnvRow>(),
    db
      .prepare(
        `SELECT * FROM weekly_scale_rollups WHERE bucket_week IN (${placeholders})`,
      )
      .bind(...weekList)
      .all<ScaleRow>(),
    db
      .prepare(
        `SELECT * FROM weekly_feature_rollups WHERE bucket_week IN (${placeholders})`,
      )
      .bind(...weekList)
      .all<FeatureRow>(),
  ]);

  let totalReports = 0;
  const totalsByWeek = new Map<string, number>();
  const byPluginVersion = new Map<string, number>();
  const byZoteroMajor = new Map<string, number>();
  const byOs = new Map<string, number>();
  const byLocale = new Map<string, number>();
  const byTheme = new Map<string, number>();

  for (const row of envRes.results || []) {
    const c = Number(row.report_count) || 0;
    totalReports += c;
    addCount(totalsByWeek, row.bucket_week, c);
    addCount(byPluginVersion, row.plugin_version, c);
    addCount(byZoteroMajor, row.zotero_major, c);
    addCount(byOs, row.os, c);
    addCount(byLocale, row.locale, c);
    addCount(byTheme, row.theme, c);
  }

  const byActivityBucket = new Map<string, number>();
  const byArticleBucket = new Map<string, number>();
  const byContentBucket = new Map<string, number>();
  const byDbSizeBucket = new Map<string, number>();
  const byActiveDaysBucket = new Map<string, number>();
  const bySpanMonthsBucket = new Map<string, number>();
  const byLibraryCountBucket = new Map<string, number>();
  const byZoteroSyncStorage = new Map<string, number>();
  const booleanSums = new Map<string, number>();

  for (const row of scaleRes.results || []) {
    const c = Number(row.report_count) || 0;
    addCount(byActivityBucket, row.activity_bucket, c);
    addCount(byArticleBucket, row.article_bucket, c);
    addCount(byContentBucket, row.content_bucket, c);
    addCount(byDbSizeBucket, row.db_size_bucket, c);
    addCount(byActiveDaysBucket, row.active_days_bucket, c);
    addCount(bySpanMonthsBucket, row.span_months_bucket, c);
    addCount(byLibraryCountBucket, row.library_count_bucket, c);
    addCount(byZoteroSyncStorage, row.zotero_sync_storage, c);
    if (row.has_group_libraries) addCount(booleanSums, "hasGroupLibraries", c);
    if (row.has_rss_feeds) addCount(booleanSums, "hasRssFeeds", c);
    if (row.has_chartero_import) addCount(booleanSums, "hasCharteroImport", c);
    if (row.has_zotero_sync) addCount(booleanSums, "hasZoteroSync", c);
    if (row.has_ai_configured) addCount(booleanSums, "hasAiConfigured", c);
    if (row.has_flomo_configured)
      addCount(booleanSums, "hasFlomoConfigured", c);
    if (row.has_publications) addCount(booleanSums, "hasPublications", c);
    if (row.auto_update_enabled) addCount(booleanSums, "autoUpdateEnabled", c);
  }

  const features = new Map<string, number>();
  for (const row of featureRes.results || []) {
    addCount(features, row.feature_name, Number(row.report_count) || 0);
  }

  return {
    weeks: weekList,
    totalReports,
    totalsByWeek: Object.fromEntries(totalsByWeek.entries()),
    byPluginVersion: mapToSortedObject(byPluginVersion),
    byZoteroMajor: mapToSortedObject(byZoteroMajor),
    byOs: mapToSortedObject(byOs),
    byLocale: mapToSortedObject(byLocale),
    byTheme: mapToSortedObject(byTheme),
    byActivityBucket: mapToSortedObject(byActivityBucket),
    byArticleBucket: mapToSortedObject(byArticleBucket),
    byContentBucket: mapToSortedObject(byContentBucket),
    byDbSizeBucket: mapToSortedObject(byDbSizeBucket),
    byActiveDaysBucket: mapToSortedObject(byActiveDaysBucket),
    bySpanMonthsBucket: mapToSortedObject(bySpanMonthsBucket),
    byLibraryCountBucket: mapToSortedObject(byLibraryCountBucket),
    byZoteroSyncStorage: mapToSortedObject(byZoteroSyncStorage),
    booleans: mapToSortedObject(booleanSums),
    features: mapToSortedObject(features),
  };
}
