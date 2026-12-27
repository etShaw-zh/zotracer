import { TITLE_SCHEMA } from "./annotation-titles";
import { createMcpArticleSchema, createMcpSchema } from "./mcp";
import type { Connection } from "./types";

export interface FeatureMigration {
  /** Stable, human-readable identifier; also the primary key of the ledger. */
  id: string;
  description: string;
  /** Must be idempotent: a failed transaction can retry on the next start. */
  apply: (db: Connection) => Promise<void>;
}

/**
 * Additive-only schema changes. These never bump `schema_migrations`, so a
 * database kept at the base version stays readable by released plugin
 * versions that only understand that base version. Allowed operations are
 * new tables, new indexes, and nullable/defaulted columns; dropping or
 * rewriting existing objects belongs in a base-version migration instead.
 */
export const FEATURE_MIGRATIONS: FeatureMigration[] = [
  {
    id: "2026-12-annotation-titles",
    description: "Persist navigation titles and resumable background jobs",
    apply: async (db) => {
      await db.queryAsync(TITLE_SCHEMA);
      await db.queryAsync(
        "CREATE INDEX IF NOT EXISTS annotation_titles_pending ON annotation_titles(next_attempt,updated_at) WHERE title=''",
      );
    },
  },
  {
    id: "2026-12-notifications",
    description: "Store local research updates and their read state",
    apply: async (db) => {
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, kind TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER, period_start TEXT, period_end TEXT, payload_json TEXT NOT NULL DEFAULT '{}')",
      );
      await db.queryAsync(
        "CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(read_at, created_at DESC)",
      );
    },
  },
  {
    id: "2026-12-rediscover-dismissals",
    description: "Remember articles dismissed from research reviews",
    apply: async (db) => {
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS rediscover_dismissals (article_key TEXT PRIMARY KEY, dismissed_at INTEGER NOT NULL)",
      );
    },
  },
  {
    id: "2026-12-visible-time-index",
    description: "Index visible activities by time for dashboard range reads",
    apply: async (db) => {
      await db.queryAsync(
        "CREATE INDEX IF NOT EXISTS activities_visible_time ON activities(visible,timestamp,id)",
      );
    },
  },
  {
    id: "2026-12-literature-radar",
    description: "Store local literature radar schedules, issues and feedback",
    apply: async (db) => {
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS radar_profiles (id INTEGER PRIMARY KEY CHECK(id=1), settings_json TEXT NOT NULL DEFAULT '{}', last_scheduled TEXT NOT NULL DEFAULT '')",
      );
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS radar_sources (library_id INTEGER PRIMARY KEY, scanned_at INTEGER NOT NULL)",
      );
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS radar_runs (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, snapshot_json TEXT NOT NULL, unread_without_notification INTEGER NOT NULL DEFAULT 0)",
      );
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS radar_recommendations (run_id TEXT NOT NULL REFERENCES radar_runs(id) ON DELETE CASCADE, entry_id TEXT NOT NULL, PRIMARY KEY(run_id,entry_id)) WITHOUT ROWID",
      );
      await db.queryAsync(
        "CREATE TABLE IF NOT EXISTS radar_feedback (entry_id TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(value IN ('dismiss','useful')), paper_json TEXT, updated_at INTEGER NOT NULL)",
      );
    },
  },
  {
    id: "2026-12-mcp-activities",
    description: "Keep MCP calls separate from personal research activity",
    apply: createMcpSchema,
  },
  {
    id: "2026-12-mcp-timeline-order",
    description: "Index existing MCP calls for dashboard activity ordering",
    apply: async (db) => {
      await db.queryAsync(
        "CREATE INDEX IF NOT EXISTS mcp_activities_local_time ON mcp_activities(timestamp,id)",
      );
    },
  },
  {
    id: "2026-12-mcp-activity-articles",
    description:
      "Associate searches and batch calls with each unique parent article",
    apply: createMcpArticleSchema,
  },
  {
    id: "2026-12-mcp-local-agent",
    description: "Store the optional agent declared on local API calls",
    apply: async (db) => {
      const columns = await db.queryAsync("PRAGMA table_info(mcp_activities)");
      if (!columns.some((column) => column.name === "agent"))
        await db.queryAsync("ALTER TABLE mcp_activities ADD COLUMN agent TEXT");
    },
  },
  {
    id: "2026-12-mcp-service",
    description:
      "Record identified MCP services independently of agent clients",
    apply: async (db) => {
      // Different services can share a tool name. Keep historical rows unlabelled.
      const columns = await db.queryAsync("PRAGMA table_info(mcp_activities)");
      if (!columns.some((column) => column.name === "service"))
        await db.queryAsync(
          "ALTER TABLE mcp_activities ADD COLUMN service TEXT",
        );
      await db.queryAsync(
        "CREATE INDEX IF NOT EXISTS mcp_activities_service_time ON mcp_activities(service,occurred_at) WHERE service IS NOT NULL AND client<>'local-api'",
      );
    },
  },
];
