import { validateInsightRun } from "./insight-history";
import { mergeCharteroSegments } from "../charteroData";
import { stableJSON, timestampText } from "./model";
import { SCHEMA_VERSION } from "./schema";
import type { Connection } from "./types";

/**
 * Alias used to attach an exported database to the live connection while a
 * merge runs. The attached source is only ever read from.
 */
const IMPORT_ALIAS = "zotracer_import";

/** Tables an exported ZoTracer database has to contain. */
const REQUIRED_TABLES = [
  "items",
  "articles",
  "journals",
  "journal_identifiers",
  "authors",
  "article_authors",
  "tags",
  "item_tags",
  "contents",
  "activities",
  "schema_migrations",
];

/** Columns copied from the source. Primary keys are always remapped. */
const ITEM_COLUMNS = [
  "identity_key",
  "library_id",
  "zotero_key",
  "local_item_id",
  "item_type",
  "title",
  "collection_ids",
  "state_json",
  "trashed_at",
  "deleted_at",
];
const JOURNAL_COLUMNS = [
  "identity_key",
  "name",
  "abbreviation",
  "identity_status",
];
const AUTHOR_COLUMNS = [
  "identity_key",
  "display_name",
  "given_name",
  "family_name",
  "name_type",
  "orcid",
];
const ARTICLE_COLUMNS = [
  "doi",
  "publication_date",
  "volume",
  "issue",
  "pages",
  "source_journal_name",
  "source_issn",
  "source_eissn",
];
const ACTIVITY_COLUMNS = [
  "occurred_at",
  "timestamp",
  "recorded_at",
  "event_type",
  "source_type",
  "source_event",
  "source_id",
  "details_json",
  "visible",
];

export interface DatabaseStatistics {
  activities: number;
  items: number;
  articles: number;
  journals: number;
  authors: number;
  contents: number;
  schemaVersion: number;
  path: string;
  bytes: number;
}

export interface DatabaseExportResult {
  path: string;
  bytes: number;
}

export interface DatabaseImportResult {
  items: number;
  articles: number;
  journals: number;
  authors: number;
  contents: number;
  activities: number;
  skipped: number;
}

interface FileApi {
  exists(path: string): boolean;
  size(path: string): number;
  remove(path: string): Promise<void>;
  absolute(path: string): string;
}

/**
 * File access is provided by Zotero.File. When it is unavailable the database
 * layer reports an unknown path or size instead of failing.
 */
function fileApi(): FileApi | undefined {
  if (typeof Zotero === "undefined") return undefined;
  const file = Zotero.File;
  if (!file || typeof file.pathToFile !== "function") return undefined;
  return {
    exists(path) {
      try {
        return !!file.pathToFile(path).exists();
      } catch {
        return false;
      }
    },
    size(path) {
      try {
        const size = file.pathToFile(path).fileSize;
        return typeof size === "number" && size > 0 ? size : 0;
      } catch {
        return 0;
      }
    },
    async remove(path) {
      if (typeof file.removeIfExists === "function") {
        await file.removeIfExists(path);
        return;
      }
      file.pathToFile(path).remove(false);
    },
    absolute(path) {
      try {
        return file.pathToFile(path).path || path;
      } catch {
        return path;
      }
    },
  };
}

function normalizePath(value: string): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("file://")) {
    const raw = trimmed.slice("file://".length);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return trimmed;
}

function quote(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

function describeError(error: any): string {
  const message =
    error && typeof error.message === "string" ? error.message : String(error);
  return message || "unknown error";
}

function libraryKey(libraryId: any, zoteroKey: string): string {
  // Rows without a library are not covered by UNIQUE(library_id, zotero_key),
  // so they are only matched by their identity key.
  if (libraryId === null || libraryId === undefined) return "";
  return String(libraryId) + "\u0000" + zoteroKey;
}

function tagKey(libraryIdentity: string, name: string): string {
  return libraryIdentity + "\u0000" + name;
}

function identifierKey(scheme: string, value: string): string {
  return scheme + "\u0000" + value;
}

function contentKey(contentHash: string, format: string): string {
  return contentHash + "\u0000" + format;
}

/**
 * Natural identity of an activity. The same event recorded on two machines
 * carries the same timestamp, event type and source, links the same items and
 * stores the same details, so it is recognised as a duplicate even when the
 * auto increment ids of the two databases differ.
 */
function activityKey(
  timestamp: any,
  eventType: any,
  sourceType: any,
  sourceEvent: any,
  sourceId: any,
  subjectKey: string,
  articleKey: string,
  attachmentKey: string,
  detailsJson: any,
): string {
  return [
    timestamp ?? "",
    eventType ?? "",
    sourceType ?? "",
    sourceEvent ?? "",
    sourceId ?? "",
    subjectKey,
    articleKey,
    attachmentKey,
    detailsJson ?? "",
  ].join("\u0001");
}

async function lastInsertId(db: Connection): Promise<number> {
  const row = (await db.queryAsync("SELECT last_insert_rowid() id"))[0];
  const id = Number(row?.id);
  return Number.isFinite(id) ? id : 0;
}

async function sourceColumns(
  db: Connection,
  table: string,
): Promise<Set<string>> {
  const rows = await db.queryAsync(
    `PRAGMA ${IMPORT_ALIAS}.table_info(${table})`,
  );
  return new Set(rows.map((row: any) => row.name));
}

function insertStatement(table: string, columns: string[]): string {
  return `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns
    .map(() => "?")
    .join(",")})`;
}

function pick(row: any, columns: string[]): any[] {
  return columns.map((column) => {
    const value = row[column];
    return value === undefined ? null : value;
  });
}

function remap(map: Map<number, number>, value: any): number | null {
  if (value === null || value === undefined) return null;
  return map.get(value) ?? null;
}

function identityOf(map: Map<number, string>, id: number | null): string {
  if (id === null) return "";
  return map.get(id) ?? "";
}

/**
 * Row counts, the applied schema version and the location of the database
 * file. The path and the size stay empty when they cannot be determined.
 */
export async function readStatistics(
  db: Connection,
): Promise<DatabaseStatistics> {
  const counts = await countTables(db);
  const path = resolveDatabasePath(db);
  const bytes = await readDatabaseBytes(db, path);
  return {
    ...counts,
    schemaVersion: await readSchemaVersion(db),
    path,
    bytes,
  };
}

async function countTables(db: Connection) {
  // Keep SELECT followed by a space: Zotero's command parser treats SELECT\n
  // as a different command and would discard the result rows.
  const row = (
    await db.queryAsync(`SELECT (SELECT count(*) FROM items) items,
    (SELECT count(*) FROM articles) articles,
    (SELECT count(*) FROM journals) journals,
    (SELECT count(*) FROM authors) authors,
    (SELECT count(*) FROM contents) contents,
    (SELECT count(*) FROM activities) activities`)
  )?.[0];
  if (!row) throw new Error("Database statistics query returned no result");
  const count = (key: string): number => {
    const raw = row[key],
      value = Number(raw);
    if (raw == null || !Number.isSafeInteger(value) || value < 0)
      throw new Error("Invalid database statistics count: " + key);
    return value;
  };
  return {
    activities: count("activities"),
    items: count("items"),
    articles: count("articles"),
    journals: count("journals"),
    authors: count("authors"),
    contents: count("contents"),
  };
}

async function readSchemaVersion(db: Connection): Promise<number> {
  try {
    const row = (
      await db.queryAsync("SELECT max(version) version FROM schema_migrations")
    )[0];
    const version = Number(row?.version);
    return Number.isFinite(version) ? version : 0;
  } catch {
    return 0;
  }
}

function resolveDatabasePath(db: Connection): string {
  const raw = (db as { path?: string }).path;
  if (typeof raw !== "string") return "";
  const normalized = normalizePath(raw);
  if (!normalized) return "";
  const api = fileApi();
  return api ? api.absolute(normalized) : normalized;
}

async function readDatabaseBytes(
  db: Connection,
  path: string,
): Promise<number> {
  const api = fileApi();
  if (api && path && api.exists(path)) {
    // The size of the database file on disk.
    return api.size(path);
  }
  // Fall back to the logical size of the database when the file is unknown.
  try {
    const pages = (await db.queryAsync("PRAGMA page_count"))[0]?.page_count;
    const pageSize = (await db.queryAsync("PRAGMA page_size"))[0]?.page_size;
    if (typeof pages === "number" && typeof pageSize === "number")
      return pages * pageSize;
  } catch {
    // An unreadable database reports an unknown size.
  }
  return 0;
}

/**
 * Writes a consistent copy of the current database to targetPath.
 * VACUUM INTO takes a snapshot without changing the source database.
 */
export async function exportDatabase(
  db: Connection,
  targetPath: string,
): Promise<DatabaseExportResult> {
  const target = normalizePath(targetPath);
  if (!target) throw new Error("ZoTracer export requires a target file path");
  const api = fileApi();
  if (api?.exists(target)) {
    await api.remove(target);
    if (api.exists(target))
      throw new Error(
        `ZoTracer export failed: the existing file ${target} could not be replaced`,
      );
  }
  try {
    await db.queryAsync(`VACUUM INTO ${quote(target)}`);
  } catch (error) {
    throw new Error(`ZoTracer export failed: ${describeError(error)}`);
  }
  const path = api ? api.absolute(target) : target;
  return { path, bytes: api ? api.size(path) : 0 };
}

/**
 * Merges an exported database into the current one. Existing rows are kept,
 * duplicated rows are skipped and every new row is inserted with remapped
 * foreign keys. The whole merge runs in a single transaction.
 */
export async function importDatabase(
  db: Connection,
  sourcePath: string,
): Promise<DatabaseImportResult> {
  const source = normalizePath(sourcePath);
  if (!source) throw new Error("ZoTracer import requires a source file path");
  const api = fileApi();
  if (api && !api.exists(source))
    throw new Error(
      `ZoTracer import failed: the source file ${source} does not exist`,
    );
  await attachSource(db, source);
  try {
    await validateSource(db);
    try {
      return await db.executeTransaction(() => mergeSource(db));
    } catch (error) {
      throw new Error(`ZoTracer import failed: ${describeError(error)}`);
    }
  } finally {
    await detachSource(db);
  }
}

async function attachSource(db: Connection, path: string) {
  try {
    await db.queryAsync(`ATTACH DATABASE ${quote(path)} AS ${IMPORT_ALIAS}`);
  } catch (error) {
    throw new Error(
      `ZoTracer import failed: the source is not a readable SQLite database (${describeError(error)})`,
    );
  }
}

async function detachSource(db: Connection) {
  try {
    await db.queryAsync(`DETACH DATABASE ${IMPORT_ALIAS}`);
  } catch {
    // SQLite keeps the source attached when it refuses to detach.
  }
}

async function validateSource(db: Connection) {
  let tables: Set<string>;
  try {
    const rows = await db.queryAsync(
      `SELECT name FROM ${IMPORT_ALIAS}.sqlite_master WHERE type='table'`,
    );
    tables = new Set(rows.map((row: any) => row.name));
  } catch (error) {
    throw new Error(
      `ZoTracer import failed: the source is not a readable SQLite database (${describeError(error)})`,
    );
  }
  const missing = REQUIRED_TABLES.filter((table) => !tables.has(table));
  if (missing.length)
    throw new Error(
      `ZoTracer import failed: the source is not a ZoTracer database (missing tables: ${missing.join(", ")})`,
    );
  let version: number;
  try {
    const row = (
      await db.queryAsync(
        `SELECT max(version) version FROM ${IMPORT_ALIAS}.schema_migrations`,
      )
    )[0];
    const parsed = Number(row?.version);
    version = Number.isFinite(parsed) ? parsed : 0;
  } catch (error) {
    throw new Error(
      `ZoTracer import failed: the source schema version could not be read (${describeError(error)})`,
    );
  }
  if (version > SCHEMA_VERSION)
    throw new Error(
      `ZoTracer import failed: the source schema version ${version} is newer than the supported version ${SCHEMA_VERSION}`,
    );
}

async function mergeSource(db: Connection): Promise<DatabaseImportResult> {
  const result: DatabaseImportResult = {
    items: 0,
    articles: 0,
    journals: 0,
    authors: 0,
    contents: 0,
    activities: 0,
    skipped: 0,
  };
  const available = {
    items: await sourceColumns(db, "items"),
    journals: await sourceColumns(db, "journals"),
    authors: await sourceColumns(db, "authors"),
    articles: await sourceColumns(db, "articles"),
    activities: await sourceColumns(db, "activities"),
  };
  const itemColumns = ITEM_COLUMNS.filter((column) =>
    available.items.has(column),
  );
  const journalColumns = JOURNAL_COLUMNS.filter((column) =>
    available.journals.has(column),
  );
  const authorColumns = AUTHOR_COLUMNS.filter((column) =>
    available.authors.has(column),
  );
  const articleColumns = ARTICLE_COLUMNS.filter((column) =>
    available.articles.has(column),
  );
  const activityColumns = ACTIVITY_COLUMNS.filter((column) =>
    available.activities.has(column),
  );

  const sourceItems = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.items ORDER BY id`,
  );
  const localItems = await db.queryAsync(
    "SELECT id,identity_key,library_id,zotero_key,local_item_id FROM items",
  );
  const itemByIdentity = new Map<string, number>();
  const itemByLibraryKey = new Map<string, number>();
  const identityById = new Map<number, string>();
  const ownerByLocalItemId = new Map<number, string>();
  for (const row of localItems) {
    itemByIdentity.set(row.identity_key, row.id);
    const key = libraryKey(row.library_id, row.zotero_key);
    if (key) itemByLibraryKey.set(key, row.id);
    identityById.set(row.id, row.identity_key);
    if (row.local_item_id !== null && row.local_item_id !== undefined)
      ownerByLocalItemId.set(row.local_item_id, row.identity_key);
  }
  const itemMap = new Map<number, number>();
  const insertedItems = new Set<number>();
  for (const row of sourceItems) {
    let localId = itemByIdentity.get(row.identity_key);
    if (localId === undefined)
      localId = itemByLibraryKey.get(
        libraryKey(row.library_id, row.zotero_key),
      );
    if (localId !== undefined) {
      itemMap.set(row.id, localId);
      result.skipped++;
      continue;
    }
    const values = pick(row, itemColumns);
    if (itemColumns.includes("local_item_id")) {
      // A local item id of another machine can point at a different item of
      // this machine, so it is only kept while it is still unclaimed.
      const index = itemColumns.indexOf("local_item_id");
      const localItemId = values[index];
      const owner =
        localItemId === null ? undefined : ownerByLocalItemId.get(localItemId);
      if (owner !== undefined && owner !== row.identity_key)
        values[index] = null;
    }
    await db.queryAsync(insertStatement("items", itemColumns), values);
    localId = await lastInsertId(db);
    itemMap.set(row.id, localId);
    itemByIdentity.set(row.identity_key, localId);
    const key = libraryKey(row.library_id, row.zotero_key);
    if (key) itemByLibraryKey.set(key, localId);
    identityById.set(localId, row.identity_key);
    insertedItems.add(localId);
    result.items++;
  }
  // Parent links are applied once every item exists, so the order of the
  // source rows cannot break the items.parent_item_id foreign key.
  for (const row of sourceItems) {
    if (row.parent_item_id === null || row.parent_item_id === undefined)
      continue;
    const child = itemMap.get(row.id);
    const parent = itemMap.get(row.parent_item_id);
    if (child === undefined || parent === undefined || child === parent)
      continue;
    if (!insertedItems.has(child)) continue;
    await db.queryAsync("UPDATE items SET parent_item_id=? WHERE id=?", [
      parent,
      child,
    ]);
  }

  const sourceTags = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.tags ORDER BY id`,
  );
  const localTags = await db.queryAsync(
    "SELECT id,library_identity,name FROM tags",
  );
  const tagByKey = new Map<string, number>();
  for (const row of localTags)
    tagByKey.set(tagKey(row.library_identity, row.name), row.id);
  const tagMap = new Map<number, number>();
  for (const row of sourceTags) {
    const key = tagKey(row.library_identity, row.name);
    let localId = tagByKey.get(key);
    if (localId !== undefined) {
      tagMap.set(row.id, localId);
      result.skipped++;
      continue;
    }
    await db.queryAsync(
      "INSERT INTO tags (library_identity,library_id,name) VALUES (?,?,?)",
      [row.library_identity, row.library_id, row.name],
    );
    localId = await lastInsertId(db);
    tagByKey.set(key, localId);
    tagMap.set(row.id, localId);
  }

  const sourceJournals = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.journals ORDER BY id`,
  );
  const sourceIdentifiers = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.journal_identifiers`,
  );
  const localJournals = await db.queryAsync(
    "SELECT id,identity_key FROM journals",
  );
  const journalByIdentity = new Map<string, number>();
  for (const row of localJournals)
    journalByIdentity.set(row.identity_key, row.id);
  const identifiersByJournal = new Map<number, any[]>();
  for (const row of sourceIdentifiers) {
    const list = identifiersByJournal.get(row.journal_id) || [];
    list.push(row);
    identifiersByJournal.set(row.journal_id, list);
  }
  const localIdentifierKeys = new Set(
    (await db.queryAsync("SELECT scheme,value FROM journal_identifiers")).map(
      (row: any) => identifierKey(row.scheme, row.value),
    ),
  );
  const journalMap = new Map<number, number>();
  for (const row of sourceJournals) {
    let localId = journalByIdentity.get(row.identity_key);
    if (localId === undefined) {
      // An ISSN identifies the journal even when the identity key differs
      // between the two databases.
      const matches = new Set<number>();
      for (const identifier of identifiersByJournal.get(row.id) || []) {
        const match = (
          await db.queryAsync(
            "SELECT journal_id FROM journal_identifiers WHERE scheme=? AND value=?",
            [identifier.scheme, identifier.value],
          )
        )[0];
        if (match) matches.add(match.journal_id);
      }
      if (matches.size) {
        localId = Math.min.apply(null, Array.from(matches));
        journalByIdentity.set(row.identity_key, localId);
      }
    }
    if (localId === undefined) {
      await db.queryAsync(
        insertStatement("journals", journalColumns),
        pick(row, journalColumns),
      );
      localId = await lastInsertId(db);
      journalByIdentity.set(row.identity_key, localId);
      result.journals++;
    } else {
      result.skipped++;
    }
    journalMap.set(row.id, localId);
  }
  for (const row of sourceIdentifiers) {
    const key = identifierKey(row.scheme, row.value);
    if (localIdentifierKeys.has(key)) {
      result.skipped++;
      continue;
    }
    const journalId = journalMap.get(row.journal_id);
    if (journalId === undefined) continue;
    await db.queryAsync(
      "INSERT INTO journal_identifiers (journal_id,scheme,value) VALUES (?,?,?)",
      [journalId, row.scheme, row.value],
    );
    localIdentifierKeys.add(key);
  }

  const sourceAuthors = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.authors ORDER BY id`,
  );
  const localAuthors = await db.queryAsync(
    "SELECT id,identity_key,orcid FROM authors",
  );
  const authorByIdentity = new Map<string, number>();
  const authorByOrcid = new Map<string, number>();
  for (const row of localAuthors) {
    authorByIdentity.set(row.identity_key, row.id);
    if (row.orcid) authorByOrcid.set(row.orcid, row.id);
  }
  const authorMap = new Map<number, number>();
  for (const row of sourceAuthors) {
    let localId = authorByIdentity.get(row.identity_key);
    if (localId === undefined && row.orcid)
      localId = authorByOrcid.get(row.orcid);
    if (localId !== undefined) {
      authorMap.set(row.id, localId);
      result.skipped++;
      continue;
    }
    await db.queryAsync(
      insertStatement("authors", authorColumns),
      pick(row, authorColumns),
    );
    localId = await lastInsertId(db);
    authorByIdentity.set(row.identity_key, localId);
    if (row.orcid) authorByOrcid.set(row.orcid, localId);
    authorMap.set(row.id, localId);
    result.authors++;
  }

  const sourceContents = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.contents ORDER BY id`,
  );
  const localContents = await db.queryAsync(
    "SELECT id,content_hash,format,body FROM contents",
  );
  const contentByKey = new Map<string, { id: number; body: string }[]>();
  for (const row of localContents) {
    const key = contentKey(row.content_hash, row.format);
    const list = contentByKey.get(key) || [];
    list.push({ id: row.id, body: row.body });
    contentByKey.set(key, list);
  }
  const contentMap = new Map<number, number>();
  for (const row of sourceContents) {
    const key = contentKey(row.content_hash, row.format);
    const candidates = contentByKey.get(key) || [];
    // The same body shares one row. A different body under the same hash is
    // a collision and is stored separately.
    const match = candidates.find((candidate) => candidate.body === row.body);
    if (match) {
      contentMap.set(row.id, match.id);
      result.skipped++;
      continue;
    }
    await db.queryAsync(
      "INSERT INTO contents (content_hash,format,body) VALUES (?,?,?)",
      [row.content_hash, row.format, row.body],
    );
    const localId = await lastInsertId(db);
    contentMap.set(row.id, localId);
    const list = contentByKey.get(key) || [];
    list.push({ id: localId, body: row.body });
    contentByKey.set(key, list);
    result.contents++;
  }

  const sourceArticles = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.articles ORDER BY item_id`,
  );
  const localArticleItems = new Set(
    (await db.queryAsync("SELECT item_id FROM articles")).map(
      (row: any) => row.item_id,
    ),
  );
  const articleInsertColumns = ["item_id", "journal_id", ...articleColumns];
  for (const row of sourceArticles) {
    const itemId = itemMap.get(row.item_id);
    if (itemId === undefined) continue;
    if (localArticleItems.has(itemId)) {
      result.skipped++;
      continue;
    }
    const journalId =
      row.journal_id === null || row.journal_id === undefined
        ? null
        : (journalMap.get(row.journal_id) ?? null);
    await db.queryAsync(insertStatement("articles", articleInsertColumns), [
      itemId,
      journalId,
      ...pick(row, articleColumns),
    ]);
    localArticleItems.add(itemId);
    result.articles++;
  }

  const sourceArticleAuthors = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.article_authors`,
  );
  const localArticleAuthors = new Set(
    (
      await db.queryAsync("SELECT article_id,position FROM article_authors")
    ).map((row: any) => `${row.article_id}\u0000${row.position}`),
  );
  for (const row of sourceArticleAuthors) {
    const articleId = itemMap.get(row.article_id);
    const authorId = authorMap.get(row.author_id);
    if (articleId === undefined || authorId === undefined) continue;
    const key = `${articleId}\u0000${row.position}`;
    if (localArticleAuthors.has(key)) {
      result.skipped++;
      continue;
    }
    await db.queryAsync(
      "INSERT INTO article_authors (article_id,author_id,position,creator_type,source_name_json) VALUES (?,?,?,?,?)",
      [
        articleId,
        authorId,
        row.position,
        row.creator_type,
        row.source_name_json,
      ],
    );
    localArticleAuthors.add(key);
  }

  const sourceItemTags = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.item_tags`,
  );
  const localItemTags = new Set(
    (await db.queryAsync("SELECT item_id,tag_id FROM item_tags")).map(
      (row: any) => `${row.item_id}\u0000${row.tag_id}`,
    ),
  );
  for (const row of sourceItemTags) {
    const itemId = itemMap.get(row.item_id);
    const tagId = tagMap.get(row.tag_id);
    if (itemId === undefined || tagId === undefined) continue;
    const key = `${itemId}\u0000${tagId}`;
    if (localItemTags.has(key)) {
      result.skipped++;
      continue;
    }
    await db.queryAsync(
      "INSERT INTO item_tags (item_id,tag_id,tag_type) VALUES (?,?,?)",
      [itemId, tagId, row.tag_type],
    );
    localItemTags.add(key);
  }

  const sourceActivities = await db.queryAsync(
    `SELECT * FROM ${IMPORT_ALIAS}.activities ORDER BY id`,
  );
  const activityKeys = await loadActivityKeys(db, sourceActivities);
  const usedLegacyIds = new Set(
    (
      await db.queryAsync(
        "SELECT legacy_id FROM activities WHERE legacy_id IS NOT NULL",
      )
    ).map((row: any) => row.legacy_id),
  );
  const activityInsertColumns = [
    ...activityColumns,
    "subject_item_id",
    "article_id",
    "attachment_id",
    "content_id",
    "comment_content_id",
    "legacy_id",
  ];
  for (const row of sourceActivities) {
    const subjectItemId = remap(itemMap, row.subject_item_id);
    const articleId = remap(itemMap, row.article_id);
    const attachmentId = remap(itemMap, row.attachment_id);
    if (row.source_type === "chartero" && row.source_id) {
      const old = (
        await db.queryAsync(
          "SELECT id,details_json FROM activities WHERE source_type='chartero' AND source_id=?",
          [row.source_id],
        )
      )[0];
      if (old) {
        const previous = JSON.parse(old.details_json || "{}");
        const incoming = JSON.parse(row.details_json || "{}");
        const merged = mergeCharteroSegments([
          ...(previous.readingSegments || []),
          ...(incoming.readingSegments || []),
        ]);
        const details = stableJSON({
          ...previous,
          readingSeconds: merged.seconds,
          readingPages: merged.pages,
          readingSegments: merged.segments,
          readingEnd: Math.max(...merged.segments.map((s) => s.end)),
          attribution:
            previous.attribution === "personal" &&
            incoming.attribution === "personal"
              ? "personal"
              : "shared-unattributed",
        });
        if (merged.segments.length && details !== old.details_json) {
          const start = merged.segments[0].start;
          await db.queryAsync(
            "UPDATE activities SET occurred_at=?,timestamp=?,details_json=? WHERE id=?",
            [start, timestampText(start), details, old.id],
          );
          result.activities++;
        } else result.skipped++;
        continue;
      }
    }
    // A recovery cursor is installation-local and is deliberately not merged.
    // Recovered add events, however, share the same stable item identity as live adds.
    if (
      subjectItemId !== null &&
      row.source_type === "item" &&
      row.source_event === "add"
    ) {
      const details = JSON.parse(row.details_json || "{}");
      if (details.origin === "zotero-date-added") {
        const existing = await db.queryAsync(
          "SELECT id FROM activities WHERE subject_item_id=? AND ((source_type='item' AND source_event='add') OR event_type='add_item' OR json_extract(details_json,'$.legacyActivityType') IN ('add_item','add_annotation','highlight_annotation','image_annotation','underline_annotation','add_note')) LIMIT 1",
          [subjectItemId],
        );
        if (existing.length) {
          result.skipped++;
          continue;
        }
      } else {
        // A genuine observation takes precedence over an inferred addition.
        await db.queryAsync(
          "DELETE FROM activities WHERE subject_item_id=? AND json_extract(details_json,'$.origin')='zotero-date-added'",
          [subjectItemId],
        );
      }
    }
    const key = activityKey(
      row.timestamp,
      row.event_type,
      row.source_type,
      row.source_event,
      row.source_id,
      identityOf(identityById, subjectItemId),
      identityOf(identityById, articleId),
      identityOf(identityById, attachmentId),
      row.details_json,
    );
    if (activityKeys.has(key)) {
      result.skipped++;
      continue;
    }
    const contentId = remap(contentMap, row.content_id);
    const commentContentId = remap(contentMap, row.comment_content_id);
    let legacyId =
      row.legacy_id === null || row.legacy_id === undefined
        ? null
        : row.legacy_id;
    // The legacy id is unique, so a clash with a local row drops it.
    if (legacyId !== null && usedLegacyIds.has(legacyId)) legacyId = null;
    await db.queryAsync(insertStatement("activities", activityInsertColumns), [
      ...pick(row, activityColumns),
      subjectItemId,
      articleId,
      attachmentId,
      contentId,
      commentContentId,
      legacyId,
    ]);
    if (legacyId !== null) usedLegacyIds.add(legacyId);
    activityKeys.add(key);
    result.activities++;
  }
  // Insight snapshots contain only portable payload IDs, so no native item
  // remapping is required. Older exports legitimately have no history table.
  const insightColumns = await sourceColumns(db, "insight_runs");
  if (insightColumns.has("snapshot_json")) {
    const snapshots = await db.queryAsync(
      `SELECT id,snapshot_json FROM ${IMPORT_ALIAS}.insight_runs`,
    );
    for (const row of snapshots) {
      const existing = await db.queryAsync(
        "SELECT id FROM insight_runs WHERE id=?",
        [row.id],
      );
      if (existing.length) continue;
      const snapshot = validateInsightRun(JSON.parse(row.snapshot_json));
      if (snapshot.id !== row.id)
        throw new Error("Invalid imported Insight identity");
      await db.queryAsync(
        "INSERT INTO insight_runs (id,created_at,snapshot_json) VALUES (?,?,?)",
        [snapshot.id, snapshot.createdAt, stableJSON(snapshot)],
      );
    }
  }
  return result;
}

/**
 * Collects the natural identity of the local activities that could match the
 * imported ones. Only activities of the imported timestamps are read.
 */
async function loadActivityKeys(
  db: Connection,
  sourceActivities: any[],
): Promise<Set<string>> {
  const keys = new Set<string>();
  const timestamps = [
    ...new Set(
      sourceActivities
        .map((row) => row.timestamp)
        .filter((timestamp) => typeof timestamp === "string"),
    ),
  ];
  for (let start = 0; start < timestamps.length; start += 400) {
    const chunk = timestamps.slice(start, start + 400);
    const rows = await db.queryAsync(
      `SELECT a.timestamp,a.event_type,a.source_type,a.source_event,a.source_id,a.details_json,
        s.identity_key subject_key,p.identity_key article_key,f.identity_key attachment_key
        FROM activities a
        LEFT JOIN items s ON s.id=a.subject_item_id
        LEFT JOIN items p ON p.id=a.article_id
        LEFT JOIN items f ON f.id=a.attachment_id
        WHERE a.timestamp IN (${chunk.map(() => "?").join(",")})`,
      chunk,
    );
    for (const row of rows)
      keys.add(
        activityKey(
          row.timestamp,
          row.event_type,
          row.source_type,
          row.source_event,
          row.source_id,
          row.subject_key ?? "",
          row.article_key ?? "",
          row.attachment_key ?? "",
          row.details_json ?? "",
        ),
      );
  }
  return keys;
}
