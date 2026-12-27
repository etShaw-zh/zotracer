# Activity database

ZoTracer stores its own `ZoTracer.sqlite` in Zotero's data directory. It does not change Zotero's library database.

## Model

- `items`: current identity, parent, title, collection membership and trash/deletion state of articles, attachments, annotations and notes. Known identities use `(library_id, zotero_key)`; local IDs are a lookup cache.
- `articles`, `authors`, `article_authors`, `journals`, `journal_identifiers`: current bibliographic facts and creator order/role. Names alone do not establish a shared author/journal identity. Valid ISSNs allow journal matching; conflicting identifiers are retained as an unresolved observation without merging journals.
- `tags`, `item_tags`: current library-scoped labels and their manual/automatic type.
- `activities`: append-only effective operations, reception time, original notification type/event, historical article association, and small operation details. Current metadata is joined when displaying article titles and bibliography.
- `mcp_activities`: [opt-in MCP calls and local API requests](mcp.md) with a unique client and call ID. The internal `local-api` source uses a random ID per successful request and cannot be submitted by an MCP client. The additive migration `2026-12-mcp-local-agent` adds a nullable `agent` column. A local API request can declare a supported agent without affecting the original `client`, connector receipt status, or deduplication. Older rows start with no declared agent. Migration `2026-12-mcp-service` adds the nullable `service` column and a partial service/time index. Only identified MCP calls contribute to service counts and last-receipt times. Local requests and earlier history keep a null service. Calls store receipt time, action, tool, optional hit count and, when identifiable, a library and parent item key. The dashboard joins current article metadata and checks for a later visible file open or tab selection through the period end. Recording a call creates no entry in `activities`.
- `mcp_activity_articles` stores the ordered links for searches and batches. The additive migration `2026-12-mcp-activity-articles` leaves direct calls and count-only history intact. Each link identifies a parent paper by library and item key, unique per call. The call and its links commit together. Queries count and page calls before loading their matching links. Full database exports include both MCP tables. Merge imports leave both tables alone.
- `contents`: deduplicated text/HTML. `content_id` references the operation's body and `comment_content_id` its comment. Hash matches are verified against the full text. `items.state_json` holds content references and a bounded current-state comparison cache, not a copy of the body.
- `schema_migrations`: completed schema migrations.

The dashboard groups unverified journal observations by normalized title when computing rankings, reports and medals. This leaves the original journal rows and source titles intact. The [dashboard guide](dashboard.md#what-the-numbers-mean) describes ambiguous matches and counting rules.

Literature Radar keeps secondary matching keys for DOI recommendations in `radar_recommendations` and for dismissals in `radar_feedback`. The key contains the normalized title and a first-author or year hint. Dismissals retain no abstract. Older issues can supply missing keys while the recommendation metadata remains available.

There are no item version or research session tables. Activities may reference an article even after the subject moves or is deleted. Parent/child identities are resolved per notification, without shared CURRENT\_\* globals.

## Recording rules

New download, redraw, refresh and index notifications are not persisted. Creating/loading a background tab is not counted as viewing an article. Selecting, opening, closing and page-change operations remain distinct evidence, not proof of reading duration. The implementation does not guess whether two different notification kinds represent the same user action.

Annotation/note add and modify operations capture text only when relevant. Modification events with no change in observed fields are suppressed. A comment-only edit stores its changed comment, not another copy of the quote; a color-only edit has no new text. Empty strings are preserved as explicit clearing operations. Article metadata changes update current facts and are retained as small hidden activities, rather than inflating the research timeline. Relation add/remove notifications retain their original source event while using change detection.

The existing timeline/statistics/Flomo interface is served through a compatibility projection; returned `annotationText`, `annotationComment` and `noteText` are the content of that operation, not a reconstruction of the entire item. This intentionally avoids attributing old text to unrelated operations. Legacy activity types are preserved in the projection.

The graph covers observed/tracked items. After the toolbar is ready, tracked identities are refreshed from Zotero in the background without creating fictitious reading or creation events. The scan yields between items, gives live notifications priority, and cancels remaining work on shutdown. This is not a full-library indexing pass. Historical labels and library identities missing from old records are not invented. Unresolved legacy identities are isolated by key/local ID and bound to live identities only when the local ID and key agree.

## Migration and recovery

On first initialization with the old `user_activities` table:

1. Await Zotero's SQLite backup API and require a successful result. The backup uses suffix `before-normalized-v1`, normally creating `ZoTracer.sqlite.before-normalized-v1.bak` next to the database. Failure aborts initialization before changing tables.
2. Create the new schema and migrate in batches of 250 within one transaction. Each batch reuses identical entity observations and content lookups, with bounded caches, rather than rewriting them for every historical event. All legacy activity rows are retained, including background noise; noise is hidden from the default research timeline but remains accessible through `getActivities()`.
3. Deduplicate operation text and extract whitelisted bibliographic fields when a legacy object's key matches the article. Full serialized objects and unrelated context are not copied. The backup retains the original representation.
4. Preserve original legacy timestamp strings and mark their epoch time as unknown (`occurred_at IS NULL`). No timezone or millisecond precision is invented. Equal timestamp strings sort by activity ID.
5. Check activity counts and foreign keys, remove the old table, and record schema completion. A failed transaction leaves the old schema/data intact; restarting can retry.

Keep the backup until the migrated timeline and exports have been checked. To restore an old-format database for an older plugin, quit Zotero fully and restore the backup using that older plugin; do not mix an old main database file with newer WAL/SHM sidecars. Migration consumes temporary disk space and can take time for a large history; it must complete before the plugin begins recording.

Zotero's database connection and in-flight notifier work are drained on app quit and plugin disable. Accepted writes are serialized; the connection is permanently retired after cleanup so late work cannot reopen it.

## Compatibility and additive migrations

`schema_migrations` records the base schema version (currently 6), not the newest object set. It is a contract with released plugin versions: an older release compares `MAX(version)` with its own `SCHEMA_VERSION` and rejects anything else.

Additive changes therefore ship as entries in `FEATURE_MIGRATIONS` (`src/modules/db/features.ts`) and are recorded in `feature_migrations`. They may add tables, indexes, and nullable or defaulted columns, and each entry must be idempotent. The base version does not move, so a database written by a newer plugin still opens in 2.0.8: that release ignores the extra table, index and ledger.

Every migration path takes one backup before changing data:

| Situation                                         | Backup suffix               |
| ------------------------------------------------- | --------------------------- |
| legacy `user_activities` import                   | `before-normalized-v1`      |
| base schema upgrade (v1–5 → 6)                    | `before-schema-v6`          |
| pending additive features on an existing database | `before-feature-migrations` |

The backup must succeed; otherwise initialization stops before any table is changed. A fresh database has nothing to lose and is not backed up, and a database that already recorded the pending features is not backed up again. Additive features run in one transaction together with their ledger rows, so a failed feature leaves no partial object and retries on the next start.

Dropping or rewriting existing objects is a breaking change: it raises the base version and closes the readable window for older releases. Reserve it for a new major version, with its own backup suffix and a migration note.

## Space reclamation

Dropping the old table frees SQLite pages for reuse, but does not necessarily shrink the file. Automatic VACUUM during startup or shutdown is deliberately avoided. After checking migration, explicit maintenance can be run from Zotero's JavaScript console:

```js
await Zotero.ZoTracer.DatabaseManager.getInstance().compactDatabase();
```

Compaction runs on the same serialized connection outside a transaction. It may take time and require temporary disk space. Backup files remain separate and are not removed automatically.

## Development verification

Use Node.js 24 or newer (`node:sqlite` is used only by tests, never bundled in the plugin).

```sh
npm ci
npm test
npm run build
```

Tests cover real SQLite schema/queries, migration rollback and backup refusal, operation/content deduplication, unresolved identities, tags/creators, deleted subject ancestry, notification draining and removal of toolkit protocol bridges. Zotero-specific UI behavior still requires manual validation with an actual Zotero installation.

## First-start performance

The first upgrade opens the old database, creates a SQLite backup, migrates all historical events, and validates the result. This one-time migration must finish before new writes begin; subsequent starts check the schema version and skip it. Initialization logs identify checking, backup, migration progress, and readiness with elapsed milliseconds. Background metadata synchronization reports its own duration separately.

For a synthetic 1,000-row history containing repeated snapshots, batching reduced migration SQL calls from 9,034 to 1,064. This measures redundant work, not a promise about wall-clock time on a real Zotero library; backup I/O, text sizes and unique entities still affect the first upgrade.

## Dashboard reads

Overview and Top Focus combine ordinary Zotero activity with calls from `mcp_activities`. In Records, **AI research** narrows results to calls. The source filter groups signed calls by client and local requests by their declared agent. Unattributed local requests and generic proxy calls share the **Unknown agent** filter. CSV exports and sharing follow the selected sources.

Each distinct paper linked to a call contributes once to article rankings. The dashboard looks up missing titles in Zotero in batches, even before the first local snapshot. Author and journal rankings require linked metadata. Coauthors can share the same evidence. Monthly and annual reports use ordinary Zotero activity.

Milestones use both sources across the full history. MCP and local API calls contribute to active dates and weeks. Only calls with a paper identity contribute to distinct papers or revisits. A call alone never creates a reading session, note or annotation. An actual Zotero change triggered by a tool can still produce its own native notification.

`getDashboardActivities()` returns every visible operation with text/comment previews limited to 280 SQLite characters, plus current subject tags. `getDashboardActivitiesPage({ from, to, limit, offset })` is the ranged variant: the dashboard asks for `min(period start, ranking start, 190 days ago)` so a multi-year library is not transferred on every open, and refetches only when navigation moves before the loaded window. `countActivities` returns the exact total for the same conditions. Milestones are all-time, so entering that view loads the full timeline once. `getDashboardRelations()` supplies current article, author, journal and article-tag relationships. Type/tag/color/text filters and page slicing still run in the browser over the loaded window. `getDashboardSummary({ from, to })` returns totals, category counts, distinct articles/active days and daily buckets from one aggregate query, for a first screen that does not need the rows.

The 26-week heatmap and rolling 7/30-day metrics apply the non-period filters; milestones explicitly use all-time activity. Older operations outside the loaded window are not considered for those filters until a period or view requires them.

`getDashboardDetails(ids)` fetches full operation contents only for the selected export IDs, in bounded query batches. CSV export uses Zotero's file picker. Flomo sending is triggered only by its explicit button. No sample data is included in the plugin; visual verification uses a separate temporary fixture.

Workspace chart interactions do not add database tables. Table sorting changes presentation only; trend charts include inactive dates and support calendar day/week/month buckets. Six four-tier badges derive deduplicated metrics, tier reached dates and related operation IDs from positive locally recorded activity. Calendar Day/Week/Month controls support previous, next and return-to-current navigation. See [dashboard rules](dashboard.md) for thresholds and counting rules. Theme preference (`light`, `dark`, or `system`) is stored in `extensions.zotero.zotracer.dashboard.theme` via Zotero preferences.

`getDashboardCollections(relations)` reads the current Zotero collection hierarchy and batched article memberships for the Collections breakdown. It checks article library/key identity before using a local ID, and represents unavailable membership as unknown rather than falling back to historical collection IDs. No schema change is required.

## Activity-based Subscriptions (schema v3)

`getSubscriptions()` reads recorded RSS activity and its existing item/article/author/journal relationships. Counts deduplicate recorded literature rather than counting operations. Source names and authoritative feed library IDs are read from Zotero metadata; native RSS items are never scanned and this view performs no inserts or metadata synchronization. Only literature associated with existing activities is included.

Schema v3 removes the six temporary `subscription_*` archive tables introduced by the development schema v2, in foreign-key-safe order. It preserves every activity, entity and content table. Normalized v1 databases advance directly without creating archive tables or repeating legacy migration. New and legacy databases create only the main normalized schema. This change does not automatically shrink SQLite files; freed pages remain reusable.

## Recovering Zotero additions (schema v4)

Schema v4 adds `history_backfill`, a single durable job record containing the recovery rule version, source-library signature, status, high-water item ID, cursor, counts, timestamps and last error. Existing activity and entity tables are preserved. Normalized v1–v3 databases upgrade without rerunning legacy migration.

After UI initialization, a background worker reads `items.dateAdded` from Zotero through read-only, keyset-paginated queries. It covers undeleted regular items, annotations and notes in personal and group libraries, excluding RSS, attachments, trashed/deleted items (including annotations or notes with a trashed/deleted ancestor), recognized plugin storage items, and importer-generated metadata child notes (Scopus citation counts, WoS conference dates/locations, Wayback Machine version URLs, and arXiv import comments; user notes and web-clipped notes remain included). UTC native dates become local activity timestamps, with the absolute instant in `occurred_at` and the actual recovery time in `recorded_at`. Modification timestamps (`dateModified`) are not reconstructed into edit activities. Current titles, creators, journals, tags, collection memberships and annotation/note text describe the current item, not its earlier states.

Each 25-item batch writes recovered `add` events (plus ancestor article/attachment links and MD5-deduplicated content rows for annotations and notes) and its cursor in one transaction. `Library + Item Key` identifies an item; existing native or recovered creation records are skipped. Recovered events have `details_json.origin = "zotero-date-added"` and a stable `history:<library>:<key>` source ID, and the Activity view labels them explicitly. Recovered annotations and notes record `details_json.attribution` as `"personal"` for personal libraries and `"shared-unattributed"` for group libraries. A genuine observed add takes precedence if it races with recovery. Existing tracked item metadata/state is left untouched by recovery; newly tracked annotations/notes seed their initial content references in `items.state_json` so later live edits detect changes accurately. Upgrading to a newer `HISTORY_RULE_VERSION` removes any previously inferred `zotero-date-added` rows for newly filtered importer metadata notes while leaving genuine live-observed activities untouched.

A completed job is checked cheaply on later starts. An interrupted or failed job resumes at its committed cursor; a changed recovery rule (`HISTORY_RULE_VERSION`) or source-library signature starts a fresh, idempotent scan. Dashboard Settings → Data → Library history exposes progress and **Recheck library history**. A recheck scans again without deleting history. Invalid/missing dates and items removed during the scan are skipped. Permanently deleted native items cannot be reconstructed.

Exports include the job marker because they are complete database snapshots. Merge imports preserve this installation's progress rather than copying another computer's cursor, and deduplicate inferred creation records against existing records. Shutdown invalidates pending native reads and drains accepted database batches without waiting for native reads to finish. Recovery is separate from schema migration and does not block startup. Older plugin versions cannot open schema v4; retain a pre-upgrade backup for downgrades.

Recovered document additions count as library activity, not as reading, annotation or note evidence for milestones. Recovered annotations and notes in the personal library count toward Milestones and can contribute to [review reminders](notifications.md#research-review). Recovered annotations and notes in group libraries carry `shared-unattributed` attribution and are excluded from both.

## Chartero reading history (schema 5)

Schema 5 adds installation-local `import_jobs` checkpoints and a unique Chartero source identity. Startup checks Chartero's storage-note revisions; Application settings also provides a manual recheck. Batches commit evidence and cursor together, and interrupted jobs resume. Backup merging preserves the local job state and unions matching Chartero evidence.

The adapter reads Zotero's native database and validates Chartero's `computerProgram` container using its `shortTitle` and library URI. It reads `chartero#ATTACHMENTKEY` notes without initializing Chartero or changing its items. Only timestamped `pages.*.p` intervals are imported; cumulative totals, user totals and note modification dates never become reading dates. Missing attachments and invalid, future or unresolvable records are skipped.

Reading evidence is stored as `reading_imported` / `source_type=chartero`, one row per article and local calendar day. Details retain page/attachment intervals and attribution. Overlapping intervals are unioned across pages and attachments; rechecking or merging a backup does not add the same time twice. These durations reflect Chartero's measurements, including any original compression, rather than reconstructed click events. Group-library evidence is marked shared and unattributed and is excluded from personal milestone evidence.

Recognized Chartero, Zotero Style (legacy and current), and Career Tracker storage containers, and their descendants, are excluded from historical additions and live activity recording. Previously recorded helper activities are retained but hidden. Ordinary notes are not excluded by title or note content alone. Style reading history is not imported.

The schema upgrade preserves existing activities. Older plugin versions that cannot read schema 5 should use a backup made before this upgrade.
