-- Aggregate weekly telemetry rollups (no per-user rows, IPs, or raw timestamps)

CREATE TABLE IF NOT EXISTS weekly_environment_rollups (
  bucket_week TEXT NOT NULL,
  plugin_version TEXT NOT NULL,
  zotero_major TEXT NOT NULL,
  os TEXT NOT NULL,
  locale TEXT NOT NULL,
  theme TEXT NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (
    bucket_week,
    plugin_version,
    zotero_major,
    os,
    locale,
    theme
  )
);

CREATE INDEX IF NOT EXISTS idx_env_rollups_week
  ON weekly_environment_rollups (bucket_week);

CREATE TABLE IF NOT EXISTS weekly_scale_rollups (
  bucket_week TEXT NOT NULL,
  db_schema_version INTEGER NOT NULL,
  history_rule_version INTEGER NOT NULL,
  activity_bucket TEXT NOT NULL,
  article_bucket TEXT NOT NULL,
  content_bucket TEXT NOT NULL,
  db_size_bucket TEXT NOT NULL,
  active_days_bucket TEXT NOT NULL,
  span_months_bucket TEXT NOT NULL,
  library_count_bucket TEXT NOT NULL,
  has_group_libraries INTEGER NOT NULL,
  has_rss_feeds INTEGER NOT NULL,
  has_chartero_import INTEGER NOT NULL,
  has_zotero_sync INTEGER NOT NULL,
  zotero_sync_storage TEXT NOT NULL,
  has_ai_configured INTEGER NOT NULL,
  has_flomo_configured INTEGER NOT NULL,
  has_publications INTEGER NOT NULL,
  auto_update_enabled INTEGER NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (
    bucket_week,
    db_schema_version,
    history_rule_version,
    activity_bucket,
    article_bucket,
    content_bucket,
    db_size_bucket,
    active_days_bucket,
    span_months_bucket,
    library_count_bucket,
    has_group_libraries,
    has_rss_feeds,
    has_chartero_import,
    has_zotero_sync,
    zotero_sync_storage,
    has_ai_configured,
    has_flomo_configured,
    has_publications,
    auto_update_enabled
  )
);

CREATE INDEX IF NOT EXISTS idx_scale_rollups_week
  ON weekly_scale_rollups (bucket_week);

CREATE TABLE IF NOT EXISTS weekly_feature_rollups (
  bucket_week TEXT NOT NULL,
  feature_name TEXT NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_week, feature_name)
);

CREATE INDEX IF NOT EXISTS idx_feature_rollups_week
  ON weekly_feature_rollups (bucket_week);
