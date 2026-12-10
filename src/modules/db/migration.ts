import { MigrationBatch } from "./migration-batch";
import {
  createSchema,
  createInsightSchema,
  createHistorySchema,
  createImportSchema,
  createFeatureSchema,
  SCHEMA_VERSION,
} from "./schema";
import { FEATURE_MIGRATIONS, type FeatureMigration } from "./features";
import { ActivityRepository, isIgnored, stableJSON } from "./repository";
import type { Connection, ItemData } from "./types";
function parse(value: any, fallback: any) {
  try {
    return typeof value === "string" ? JSON.parse(value) : (value ?? fallback);
  } catch {
    return fallback;
  }
}
function legacyItem(
  r: any,
  prefix: string,
  type: string,
): ItemData | undefined {
  const key = r[prefix + "Key"],
    localID = r[prefix + "Id"];
  if (!key && !localID) return undefined;
  return {
    key: key || `legacy-id-${localID}`,
    libraryID: r.libraryId ?? undefined,
    localID: localID ?? undefined,
    itemType: type,
    ...(prefix === "article"
      ? {
          title: r.articleTitle ?? undefined,
          collectionIDs: parse(r.collectionIds, undefined),
          tags: parse(r.articleTags, undefined),
          article: {},
        }
      : {}),
    ...(prefix === "annotation"
      ? { tags: parse(r.annotationTags, undefined) }
      : {}),
  };
}
export interface MigrationProgress {
  stage:
    | "checking"
    | "backup-started"
    | "backup-finished"
    | "migrating"
    | "ready";
  elapsedMS: number;
  processed?: number;
  total?: number;
}

/** One backup before any migration: legacy import, base upgrade or feature. */
async function backupBeforeMigration(db: Connection, suffix: string) {
  const options = { suffix, force: true };
  const success = db.backUpDatabase
    ? await db.backUpDatabase(options)
    : await db.backupDatabase?.(options.suffix, true);
  if (success !== true)
    throw new Error(
      "ZoTracer migration backup failed; database was not changed",
    );
}

async function pendingFeatureMigrations(
  db: Connection,
): Promise<FeatureMigration[]> {
  const exists = (
    await db.queryAsync(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='feature_migrations'",
    )
  ).length;
  const applied = exists
    ? new Set(
        (await db.queryAsync("SELECT id FROM feature_migrations")).map(
          (row: any) => row.id,
        ),
      )
    : new Set<string>();
  return FEATURE_MIGRATIONS.filter((feature) => !applied.has(feature.id));
}

async function applyFeatureMigrations(
  db: Connection,
  pending: FeatureMigration[],
) {
  await createFeatureSchema(db);
  await db.executeTransaction(async () => {
    for (const feature of pending) {
      await feature.apply(db);
      await db.queryAsync(
        "INSERT INTO feature_migrations (id,applied_at) VALUES (?,?)",
        [feature.id, Date.now()],
      );
    }
  });
}

export async function initializeDatabase(
  db: Connection,
  onProgress: (progress: MigrationProgress) => void = () => {},
) {
  const started = Date.now();
  const report = (
    stage: MigrationProgress["stage"],
    processed?: number,
    total?: number,
  ) => onProgress({ stage, elapsedMS: Date.now() - started, processed, total });
  // Feature migrations are additive and keep the base version untouched, so
  // they run after every base path; only an existing database needs a backup.
  const migrateFeatures = async (backup: boolean) => {
    const pending = await pendingFeatureMigrations(db);
    if (!pending.length) return;
    if (backup) {
      report("backup-started");
      await backupBeforeMigration(db, "before-feature-migrations");
      report("backup-finished");
    }
    await applyFeatureMigrations(db, pending);
  };
  report("checking");
  await db.queryAsync("PRAGMA foreign_keys=ON");
  const tables = await db.queryAsync(
    "SELECT name FROM sqlite_master WHERE type='table'",
  );
  const names = new Set(tables.map((r) => r.name));
  if (names.has("schema_migrations")) {
    const rows = await db.queryAsync(
      "SELECT MAX(version) version FROM schema_migrations",
    );
    if (rows[0]?.version === SCHEMA_VERSION) {
      await migrateFeatures(true);
      report("ready");
      return;
    }
    if ([1, 2, 3, 4, 5].includes(rows[0]?.version)) {
      report("backup-started");
      await backupBeforeMigration(db, "before-schema-v6");
      report("backup-finished");
      await db.executeTransaction(async () => {
        if (rows[0]?.version < 5)
          for (const table of [
            "subscription_aliases",
            "subscription_identities",
            "subscription_provenance",
            "subscription_articles",
            "subscription_sources",
            "subscription_state",
          ])
            await db.queryAsync("DROP TABLE IF EXISTS " + table);
        await createInsightSchema(db);
        await createHistorySchema(db);
        await createImportSchema(db);
        await db.queryAsync(
          "INSERT INTO schema_migrations (version,applied_at) VALUES (?,?)",
          [SCHEMA_VERSION, Date.now()],
        );
      });
      await migrateFeatures(false);
      report("ready");
      return;
    }
    throw new Error("Unsupported ZoTracer schema version");
  }
  const legacy = names.has("user_activities");
  if (legacy) {
    report("backup-started");
    await backupBeforeMigration(db, "before-normalized-v1");
    report("backup-finished");
  }
  await db.executeTransaction(async () => {
    await createSchema(db);
    if (legacy) {
      const repo = new ActivityRepository(db);
      const total = (
        await db.queryAsync("SELECT count(*) n FROM user_activities")
      )[0].n;
      report("migrating", 0, total);
      let lastID = -1,
        migrated = 0;
      while (true) {
        // Preserve source ordering without converting timezone-free local timestamps.
        const rows = await db.queryAsync(
          "SELECT * FROM user_activities WHERE id>? ORDER BY id LIMIT 250",
          [lastID],
        );
        if (!rows.length) break;
        const batch = new MigrationBatch(db, repo);
        for (const r of rows) {
          const article = legacyItem(r, "article", "journalArticle");
          const source = parse(r.extraData, {})?.articleItem;
          if (article && source && source.key === article.key) {
            // Only explicit fields from a matching source object; never retain the object itself.
            const journal =
              typeof source.publicationTitle === "string"
                ? {
                    name: source.publicationTitle,
                    abbreviation: source.journalAbbreviation,
                    issn: source.ISSN,
                  }
                : undefined;
            article.article = {
              ...article.article,
              ...(typeof source.DOI === "string" ? { doi: source.DOI } : {}),
              ...(typeof source.date === "string"
                ? { publicationDate: source.date }
                : {}),
              ...(journal ? { journal } : {}),
              ...(Array.isArray(source.creators)
                ? {
                    creators: source.creators.map((c: any) => ({
                      firstName: c.firstName,
                      lastName: c.lastName,
                      name: c.name,
                      fieldMode: c.fieldMode,
                      creatorType: c.creatorType || "unknown",
                    })),
                  }
                : {}),
            };
          }
          const articleID = article ? await batch.sync(article) : null;
          const attachment = legacyItem(r, "attachment", "attachment");
          const attachmentID = attachment
            ? await batch.sync(attachment, articleID)
            : null;
          const kind = String(r.activityType).includes("annotation")
            ? "annotation"
            : String(r.activityType).includes("note")
              ? "note"
              : r.itemType;
          const subject =
            kind === "annotation"
              ? legacyItem(r, "annotation", "annotation")
              : kind === "note"
                ? legacyItem(r, "note", "note")
                : kind === "attachment"
                  ? attachment
                  : article;
          if (subject && ["delete", "trash", "restore"].includes(r.event)) {
            if (r.event === "delete") subject.deleted = true;
            else subject.trashed = r.event === "trash";
          }
          const subjectID = subject
            ? await batch.sync(
                subject,
                kind === "annotation"
                  ? attachmentID
                  : kind === "note"
                    ? articleID
                    : undefined,
              )
            : null;
          const body =
            kind === "annotation"
              ? r.annotationText
              : kind === "note"
                ? r.noteText
                : null;
          const contentID =
            body !== null && body !== undefined
              ? await batch.content(body, kind === "note" ? "html" : "text")
              : null;
          const commentID =
            kind === "annotation" &&
            r.annotationComment !== null &&
            r.annotationComment !== undefined
              ? await batch.content(r.annotationComment, "text")
              : null;
          if (subject && subjectID !== null) {
            const state: Record<string, any> = {};
            if (contentID !== null) state.bodyRef = contentID;
            if (commentID !== null) state.commentRef = commentID;
            if (r.annotationColor !== null && kind === "annotation")
              state.color = r.annotationColor;
            if (subject.tags !== undefined) state.tags = subject.tags;
            if (subject.trashed !== undefined) state.trashed = subject.trashed;
            if (subject.deleted !== undefined) state.deleted = subject.deleted;
            await batch.updateState(subjectID, state);
          }
          const details = {
            legacyActivityType: r.activityType,
            itemType: kind,
            annotationTags: parse(r.annotationTags, undefined),
            annotationColor: r.annotationColor ?? undefined,
            collectionIds: r.collectionIds ?? undefined,
          };
          await db.queryAsync(
            `INSERT INTO activities (occurred_at,timestamp,recorded_at,event_type,subject_item_id,article_id,attachment_id,source_type,source_event,source_id,details_json,content_id,comment_content_id,legacy_id,visible)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [
              null,
              r.timestamp,
              Date.now(),
              r.activityType,
              subjectID,
              articleID,
              attachmentID,
              r.type || "unknown",
              r.event || "unknown",
              String(r.activityId ?? ""),
              stableJSON(details),
              contentID,
              commentID,
              r.id,
              isIgnored(r.event, r.type) ? 0 : 1,
            ],
          );
          migrated++;
          lastID = r.id;
        }
        if (migrated % 1000 === 0 || migrated === total)
          report("migrating", migrated, total);
      }
      const stored = (
        await db.queryAsync("SELECT count(*) n FROM activities")
      )[0].n;
      if (migrated !== total || stored !== total)
        throw new Error("Legacy migration activity count mismatch");
      const violations = await db.queryAsync("PRAGMA foreign_key_check");
      if (violations.length)
        throw new Error("Legacy migration foreign key check failed");
      await db.queryAsync("DROP TABLE user_activities");
    }
    await db.queryAsync(
      "INSERT INTO schema_migrations (version,applied_at) VALUES (?,?)",
      [SCHEMA_VERSION, Date.now()],
    );
  });
  await migrateFeatures(false);
  report("ready");
}
