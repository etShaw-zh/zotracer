import type { Connection } from "./types";
/**
 * Base schema version, and a compatibility contract with released plugin
 * versions. Additive changes ship as feature migrations and must not bump
 * this number: older versions check it for equality and reject anything they
 * do not recognise. A breaking change needs a new major release and a
 * deliberate decision to drop older readers.
 */
export const SCHEMA_VERSION = 6;
/** Records additive migrations that did not change the base schema. */
export async function createFeatureSchema(db: Connection) {
  await db.queryAsync(
    "CREATE TABLE IF NOT EXISTS feature_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
}
export async function createInsightSchema(db: Connection) {
  await db.queryAsync(
    "CREATE TABLE IF NOT EXISTS insight_runs (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, snapshot_json TEXT NOT NULL)",
  );
  await db.queryAsync(
    "CREATE INDEX IF NOT EXISTS insight_runs_created ON insight_runs(created_at DESC,id DESC)",
  );
}
export async function createHistorySchema(db: Connection) {
  await db.queryAsync(
    "CREATE TABLE IF NOT EXISTS history_backfill (id INTEGER PRIMARY KEY CHECK(id=1), state_json TEXT NOT NULL)",
  );
}
export async function createImportSchema(db: Connection) {
  await db.queryAsync(
    "CREATE TABLE IF NOT EXISTS import_jobs (name TEXT PRIMARY KEY, state_json TEXT NOT NULL)",
  );
  await db.queryAsync(
    "CREATE UNIQUE INDEX IF NOT EXISTS activities_chartero_source ON activities(source_id) WHERE source_type='chartero'",
  );
}
const tables = [
  `CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)`,
  `CREATE TABLE items (
   id INTEGER PRIMARY KEY, identity_key TEXT NOT NULL UNIQUE,
   library_id INTEGER, zotero_key TEXT NOT NULL, local_item_id INTEGER,
   item_type TEXT NOT NULL, parent_item_id INTEGER REFERENCES items(id), title TEXT,
   collection_ids TEXT, state_json TEXT, trashed_at INTEGER, deleted_at INTEGER,
   UNIQUE(library_id, zotero_key))`,
  `CREATE INDEX items_local ON items(local_item_id)`,
  `CREATE TABLE journals (id INTEGER PRIMARY KEY, identity_key TEXT NOT NULL UNIQUE,
   name TEXT NOT NULL, abbreviation TEXT, identity_status TEXT NOT NULL DEFAULT 'unresolved')`,
  `CREATE TABLE journal_identifiers (journal_id INTEGER NOT NULL REFERENCES journals(id),
   scheme TEXT NOT NULL, value TEXT NOT NULL, UNIQUE(scheme,value))`,
  `CREATE TABLE articles (item_id INTEGER PRIMARY KEY REFERENCES items(id),
   journal_id INTEGER REFERENCES journals(id), doi TEXT, publication_date TEXT,
   volume TEXT, issue TEXT, pages TEXT, source_journal_name TEXT, source_issn TEXT, source_eissn TEXT)`,
  `CREATE INDEX articles_journal ON articles(journal_id)`,
  `CREATE TABLE authors (id INTEGER PRIMARY KEY, identity_key TEXT NOT NULL UNIQUE,
   display_name TEXT NOT NULL, given_name TEXT, family_name TEXT, name_type TEXT NOT NULL,
   orcid TEXT UNIQUE)`,
  `CREATE TABLE article_authors (article_id INTEGER NOT NULL REFERENCES articles(item_id),
   author_id INTEGER NOT NULL REFERENCES authors(id), position INTEGER NOT NULL,
   creator_type TEXT NOT NULL, source_name_json TEXT NOT NULL, PRIMARY KEY(article_id,position))`,
  `CREATE INDEX article_authors_author ON article_authors(author_id,article_id)`,
  `CREATE TABLE tags (id INTEGER PRIMARY KEY, library_identity TEXT NOT NULL,
   library_id INTEGER, name TEXT NOT NULL, UNIQUE(library_identity,name))`,
  `CREATE TABLE item_tags (item_id INTEGER NOT NULL REFERENCES items(id),
   tag_id INTEGER NOT NULL REFERENCES tags(id), tag_type INTEGER NOT NULL,
   PRIMARY KEY(item_id,tag_id))`,
  `CREATE INDEX item_tags_tag ON item_tags(tag_id,item_id)`,
  `CREATE TABLE contents (id INTEGER PRIMARY KEY, content_hash TEXT NOT NULL,
   format TEXT NOT NULL, body TEXT NOT NULL)`,
  `CREATE INDEX contents_hash ON contents(content_hash,format)`,
  `CREATE TABLE activities (id INTEGER PRIMARY KEY, occurred_at INTEGER,
   timestamp TEXT NOT NULL, recorded_at INTEGER NOT NULL, event_type TEXT NOT NULL,
   subject_item_id INTEGER REFERENCES items(id), article_id INTEGER REFERENCES articles(item_id),
   attachment_id INTEGER REFERENCES items(id), source_type TEXT NOT NULL, source_event TEXT NOT NULL,
   source_id TEXT NOT NULL, details_json TEXT NOT NULL, content_id INTEGER REFERENCES contents(id), comment_content_id INTEGER REFERENCES contents(id),
   legacy_id INTEGER UNIQUE, visible INTEGER NOT NULL DEFAULT 1)`,
  `CREATE INDEX activities_time ON activities(timestamp,id)`,
  `CREATE INDEX activities_subject_time ON activities(subject_item_id,timestamp,id)`,
  `CREATE INDEX activities_article_time ON activities(article_id,timestamp,id)`,
];
export async function createSchema(db: Connection) {
  for (const query of tables) await db.queryAsync(query);
  await createHistorySchema(db);
  await createInsightSchema(db);
  await createImportSchema(db);
}
