import { AnnotationTitles, type TitleSource } from "./db/annotation-titles";
import { AIStorage, type AIUsageEvent } from "./aiStorage";
import { DiscoveryRepository } from "./db/discovery";
import { RadarRepository } from "./db/radar";
import { RadarService } from "./radarService";
import { CharteroImportRepository } from "./db/chartero-import";
import { ZoteroCharteroSource, CHARTERO_RULE_VERSION } from "./charteroImport";
import { runImportJob } from "./importJob";
import { HistoryBackfillRepository } from "./db/history-backfill";
import { runHistoryBackfill, ZoteroHistorySource } from "./historyBackfill";
import { readSubscriptionSources } from "./subscriptions";
import {
  SubscriptionsRepository,
  type SubscriptionsData,
} from "./db/subscriptions";
import { excludedItemKeys, filterMembers } from "./collectionScope";
import { readDashboardCollections } from "./dashboardCollections";
import { readDashboardPublications } from "./dashboardPublications";
import { initializeDatabase } from "./db/migration";
import { ActivityRepository } from "./db/repository";
import { McpRepository, type McpActivityInput } from "./db/mcp";
import { withMcpArticleTitles } from "./mcpArticleTitles";
import {
  NotificationRepository,
  type NotificationInput,
} from "./db/notifications";
import {
  ActivitySummaryCache,
  historyOfDays,
  type ActivitySummary,
} from "./activitySummary";
import { takeWhatsNew } from "./whatsNew";
import { readActivityDigest, type ActivityDigest } from "./activityDigest";
import {
  readDashboardSummary,
  readMetricRows,
  readPersonalReportSummary,
} from "./db/dashboard";
import { syncBadgeUpdates, type BadgeUpdate } from "./badgeUpdates";
import { BadgeProgressCache } from "./badgeProgress";
import { DismissalRepository } from "./db/dismissals";
import {
  matchReviewAnnotation,
  selectRediscover,
  REDISCOVER_SCAN_LIMIT,
} from "./rediscoverUpdates";

import {
  exportDatabase,
  importDatabase,
  readStatistics,
  type DatabaseExportResult,
  type DatabaseImportResult,
  type DatabaseStatistics,
} from "./db/transfer";
import type { ActivityActor, ActivityData, ItemData } from "./db/types";
import { config } from "../../package.json";
import {
  ANNUAL_REVIEW_PREF,
  MONTHLY_REVIEW_PREF,
  REPORT_KINDS,
  ensureReport,
  previousPeriod,
  type ReportKind,
} from "./periodicReport";

export const UPDATES_REVISION_PREF =
  "extensions.zotero.zotracer.updates.revision";

interface DashboardActivityRange {
  actor?: ActivityActor;
  from?: number;
  to?: number;
}

export class DatabaseManager {
  private static instance: DatabaseManager;
  private db: any;
  private initPromise?: Promise<void>;
  private cleanupPromise?: Promise<void>;

  private constructor() {}

  public static getInstance(): DatabaseManager {
    if (!DatabaseManager.instance) {
      DatabaseManager.instance = new DatabaseManager();
    }
    return DatabaseManager.instance;
  }

  public async init() {
    if (Zotero.closing || this.cleanupPromise) {
      throw new Error("ZoTracer database is shutting down");
    }
    // The activity log window also calls init(). Reuse both an in-flight
    // initialization and an initialized connection instead of leaking the old one.
    if (!this.initPromise) {
      this.stopping = false;
      this.initPromise = this.initialize();
    }
    return this.initPromise;
  }

  private async initialize() {
    try {
      this.db = new Zotero.DBConnection("ZoTracer");
      await initializeDatabase(this.db, (progress) => {
        ztoolkit.log("[ZoTracer] Database initialization", progress);
      });
      this.repository = new ActivityRepository(this.db);
      ztoolkit.log("ZoTracer database initialized successfully");
    } catch (error) {
      await this.cleanupConnection();
      this.initPromise = undefined;
      ztoolkit.log("Error initializing ZoTracer database:", error);
      throw error;
    }
  }

  private repository!: ActivityRepository;
  private work: Promise<void> = Promise.resolve();
  private stopping = false;

  private run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.stopping)
      return Promise.reject(new Error("ZoTracer database is shutting down"));
    const task = this.work.then(async () => {
      if (!this.initPromise) await this.init();
      else await this.initPromise;
      return operation();
    });
    this.work = task.then(
      () => {},
      () => {},
    );
    return task;
  }

  private aiStorage = new AIStorage();

  // Only short database operations enter the shared queue. Feed scans and
  // HTTP requests run outside it so navigation and usage accounting keep up.
  public readonly radar = new RadarService(
    (work) => this.run(() => work(new RadarRepository(this.db))),
    this,
    () => this.bumpUpdatesRevision(),
  );

  public getAIKey(provider: string, endpoint: string): Promise<string> {
    return this.run(() => this.aiStorage.getAIKey(provider, endpoint));
  }

  public saveAIKey(
    provider: string,
    endpoint: string,
    key: string,
  ): Promise<void> {
    return this.run(() => this.aiStorage.saveAIKey(provider, endpoint, key));
  }

  public getAIUsage() {
    return this.run(() => this.aiStorage.getAIUsage());
  }

  public recordAIUsage(event: AIUsageEvent) {
    return this.run(() => this.aiStorage.recordAIUsage(event));
  }

  public recordMcpActivity(event: McpActivityInput) {
    const at = Date.now();
    return this.run(async () => {
      const added = await new McpRepository(this.db).record(event, at);
      if (added && event.action !== "auxiliary") {
        this.activityCache.invalidateCalls(at);
        this.badgeCache.invalidate(new Date(at));
      }
      return added;
    });
  }

  public getMcpConnectorStatus() {
    return this.run(() => new McpRepository(this.db).connectorStatus());
  }

  public getMcpServiceStats(options?: { includeLocal?: boolean }) {
    return this.run(() => new McpRepository(this.db).serviceStats(options));
  }

  public getMcpActivities(options: { from?: number; to?: number } = {}) {
    return this.run(async () =>
      new McpRepository(this.db).list(
        options,
        await excludedItemKeys(),
        this.feedLibraryIDs(),
      ),
    ).then(withMcpArticleTitles);
  }

  private readonly badgeCache = new BadgeProgressCache();
  private readonly activityCache = new ActivitySummaryCache();
  private mutateActivities<T>(operation: () => Promise<T>, appendFrom?: Date) {
    return this.run(async () => {
      const revision = this.repository.identityRevision;
      try {
        return await operation();
      } finally {
        const from =
          this.repository.identityRevision === revision
            ? appendFrom
            : undefined;
        this.activityCache.invalidate(from);
        this.badgeCache.invalidate(from);
      }
    });
  }
  public observeNavigationAnnotations(rows: TitleSource[]) {
    return this.run(async () => {
      const repo = new AnnotationTitles(this.db);
      return repo.observeMany(rows);
    });
  }
  public allPendingAnnotationTitles() {
    return this.run(() => new AnnotationTitles(this.db).allPending());
  }
  public countPendingAnnotationTitles() {
    return this.run(() => new AnnotationTitles(this.db).pendingCount());
  }
  public cachedNavigationTitles(
    rows: Pick<TitleSource, "libraryId" | "key">[],
  ) {
    return this.run(() => new AnnotationTitles(this.db).get(rows));
  }
  public recentNavigationItems() {
    return this.run(async () => {
      const excluded = await excludedItemKeys();
      const feeds = this.feedLibraryIDs();
      return {
        rows: await this.repository.recentNavigationItems(excluded, feeds),
        excluded: new Set<string>(excluded ? JSON.parse(excluded) : []),
        feeds,
      };
    });
  }
  public pendingAnnotationTitles() {
    return this.run(() => new AnnotationTitles(this.db).pending());
  }
  public annotationTitleRevision = 0;
  public saveAnnotationTitle(
    row: TitleSource,
    title: string,
    aiComment?: string,
  ) {
    return this.run(async () => {
      await new AnnotationTitles(this.db).save(row, title, aiComment);
      this.annotationTitleRevision++;
    });
  }
  public retryAnnotationTitles(rows: TitleSource[]) {
    return this.run(() => new AnnotationTitles(this.db).retry(rows));
  }
  public removeAnnotationTitle(libraryId: number, key: string) {
    return this.run(() => new AnnotationTitles(this.db).remove(libraryId, key));
  }
  public logActivity(data: ActivityData) {
    const append = data.sourceType === "file" || data.sourceType === "tab";
    return this.mutateActivities(
      () => this.repository.record(data),
      append ? new Date(data.timestamp ?? Date.now()) : undefined,
    );
  }

  public syncItem(data: ItemData) {
    return this.mutateActivities(() =>
      this.db.executeTransaction(() => this.repository.syncItem(data)),
    );
  }

  public ignorePluginData(item: ItemData) {
    return this.mutateActivities(() => this.repository.ignorePluginData(item));
  }

  public findItemByLocalID(id: number) {
    return this.run(() => this.repository.findLocalItem(id));
  }

  public getCachedParents(item: ItemData) {
    return this.run(() => this.repository.getCachedParents(item));
  }

  public getTrackedItemIDs(): Promise<number[]> {
    return this.run(async () =>
      (
        await this.db.queryAsync(
          "SELECT DISTINCT local_item_id FROM items WHERE local_item_id IS NOT NULL AND deleted_at IS NULL",
        )
      ).map((r: any) => r.local_item_id),
    );
  }

  public getActivities(limit?: number, offset = 0) {
    return this.run(() => this.repository.getActivities(limit, offset));
  }

  private feedLibraryIDs(): number[] {
    try {
      return Zotero.Libraries.getAll()
        .filter((library) => library.libraryType === "feed")
        .map((library) => library.libraryID)
        .filter((id) => Number.isSafeInteger(id) && id > 0);
    } catch {
      return [];
    }
  }

  /** The title bar and its settings preview always use all activity sources. */
  public getActivitySummary(now: Date = new Date()): Promise<ActivitySummary> {
    return this.run(async () =>
      this.activityCache.read(
        this.db,
        now,
        this.feedLibraryIDs(),
        await excludedItemKeys(),
        new McpRepository(this.db),
      ),
    );
  }

  public getActivityHistory(
    scope: "all" | "personal" | "collaborative" = "all",
    groupId: number | string | null = null,
    actor: ActivityActor = "human",
  ) {
    return this.run(async () => {
      const included =
        scope === "personal"
          ? [Zotero.Libraries.userLibraryID]
          : scope === "collaborative"
            ? Zotero.Libraries.getAll()
                .filter(
                  (library) =>
                    library.libraryType === "group" &&
                    (groupId == null ||
                      String(groupId) === String(library.libraryID)),
                )
                .map((library) => library.libraryID)
            : undefined;
      const now = new Date();
      const excludedItems = await excludedItemKeys();
      const excludedLibraryIDs = this.feedLibraryIDs();
      const calls =
        actor !== "ai" && actor !== "all"
          ? []
          : await new McpRepository(this.db).days({
              to: +now,
              excludedItems,
              excludedLibraryIDs,
              includedLibraryIDs: included,
            });
      if (actor === "ai") return historyOfDays(calls);
      return this.activityCache.history(
        this.db,
        now,
        excludedLibraryIDs,
        excludedItems,
        included,
        calls,
      );
    });
  }

  /** Latest activity and top tags for the title-bar popover. */
  public getActivityDigest(now: Date = new Date()): Promise<ActivityDigest> {
    return this.run(async () =>
      readActivityDigest(this.db, now, {
        excludedItems: await excludedItemKeys(),
        excludeLibraryIDs: this.feedLibraryIDs(),
      }),
    );
  }

  /** Whether an existing install already has recorded activity. */
  public hasStoredHistory(): Promise<boolean> {
    return this.run(async () => {
      const rows = await this.db.queryAsync(
        "SELECT 1 AS present FROM activities LIMIT 1",
      );
      return rows.length > 0;
    });
  }

  /** Consume the one-time update notice for this version. */
  public takeWhatsNew(version: string): boolean {
    return takeWhatsNew(version);
  }

  public getActivitiesSimple() {
    return this.run(() => this.repository.getActivities(undefined, 0, true));
  }

  public getDashboardActivities(options: DashboardActivityRange = {}) {
    return this.getDashboardActivitiesPage(options);
  }

  public getAnnualItemUpdates() {
    return this.run(async () =>
      this.repository.getAnnualItemUpdates(await excludedItemKeys()),
    );
  }

  /** One page of visible dashboard activities with the range pushed to SQL. */
  public getDashboardActivitiesPage(
    options: DashboardActivityRange & {
      limit?: number;
      offset?: number;
    } = {},
  ) {
    return this.run(async () =>
      this.repository.getActivities(options.limit, options.offset ?? 0, false, {
        excludedItems: await excludedItemKeys(),
        actor: options.actor,
        excludedLibraryIDs: this.feedLibraryIDs(),
        summary: true,
        visibleOnly: true,
        from: options.from,
        to: options.to,
      }),
    ).then(withMcpArticleTitles);
  }

  public countDashboardActivities(options: DashboardActivityRange = {}) {
    return this.run(async () =>
      this.repository.countActivities(false, {
        excludedItems: await excludedItemKeys(),
        actor: options.actor,
        excludedLibraryIDs: this.feedLibraryIDs(),
        visibleOnly: true,
        from: options.from,
        to: options.to,
      }),
    );
  }

  /** First-screen totals and daily buckets without transferring the rows. */
  public getDashboardSummary(options: DashboardActivityRange = {}) {
    return this.run(async () =>
      readDashboardSummary(
        this.db,
        { ...options, excludedItems: await excludedItemKeys() },
        this.feedLibraryIDs(),
      ),
    );
  }

  /** Use the dashboard's session and batch rules without reading note or annotation contents. */
  public getResearchMetrics(options: DashboardActivityRange) {
    return this.run(async () =>
      readMetricRows(this.db, {
        ...options,
        libraryId: Zotero.Libraries.userLibraryID,
        excludedItems: await excludedItemKeys(),
      }),
    );
  }

  public getDashboardRelations() {
    return this.run(async () =>
      filterMembers(
        await this.repository.getDashboardRelations(),
        await excludedItemKeys(),
      ),
    );
  }

  public getDashboardCollections(relations: any[]) {
    return this.run(() => readDashboardCollections(relations));
  }

  public getDashboardPublications() {
    return this.run(async () =>
      filterMembers(
        await readDashboardPublications(),
        await excludedItemKeys(),
      ),
    );
  }

  public getDashboardDetails(ids: number[]) {
    return this.run(async () => {
      if (ids.some((id) => !Number.isSafeInteger(id) || !id))
        throw new Error("Invalid activity IDs");
      const excludedItems = await excludedItemKeys();
      const excludedLibraryIDs = this.feedLibraryIDs();
      const result: any[] = [];
      for (const actor of ["human", "ai"] as const) {
        const selected = ids
          .filter((id) => (actor === "ai" ? id < 0 : id > 0))
          .map(Math.abs);
        for (let start = 0; start < selected.length; start += 400)
          result.push(
            ...(await this.repository.getActivities(undefined, 0, false, {
              ids: selected.slice(start, start + 400),
              actor,
              summary: actor === "ai",
              excludedItems,
              excludedLibraryIDs,
              visibleOnly: true,
            })),
          );
      }
      return result.sort(
        (a, b) => b.timestamp.localeCompare(a.timestamp) || b.id - a.id,
      );
    }).then(withMcpArticleTitles);
  }

  private subscriptionEpoch = 0;
  private subscriptionsPromise?: Promise<SubscriptionsData>;
  public getSubscriptions(): Promise<SubscriptionsData> {
    if (this.stopping || Zotero.closing)
      return Promise.reject(new Error("ZoTracer database is shutting down"));
    if (!this.subscriptionsPromise) {
      const epoch = this.subscriptionEpoch;
      this.subscriptionsPromise = (async () => {
        const metadata = await readSubscriptionSources(
          () =>
            this.stopping ||
            !!Zotero.closing ||
            epoch !== this.subscriptionEpoch,
        );
        if (this.stopping || Zotero.closing || epoch !== this.subscriptionEpoch)
          throw new Error("ZoTracer database is shutting down");
        return this.run(async () => {
          const repository = new SubscriptionsRepository(this.db);
          const data = await repository.read(metadata);
          if (metadata.issues.length) data.issues = metadata.issues;
          return data;
        });
      })().finally(() => {
        this.subscriptionsPromise = undefined;
      });
    }
    return this.subscriptionsPromise;
  }

  public getTags() {
    return this.run(
      async () =>
        await this.db.queryAsync(
          "SELECT DISTINCT json_extract(details_json, '$.annotationTags') annotationTags FROM activities WHERE json_type(details_json, '$.annotationTags')='array'",
        ),
    );
  }

  public getColors() {
    return this.run(
      async () =>
        await this.db.queryAsync(
          "SELECT DISTINCT json_extract(details_json, '$.annotationColor') annotationColor FROM activities WHERE json_type(details_json, '$.annotationColor')='text'",
        ),
    );
  }

  // Explicit maintenance only: SQLite reuses freed pages without shrinking the file.
  public compactDatabase() {
    return this.run(() => this.db.queryAsync("VACUUM"));
  }

  public ensureReportNotification(kind: ReportKind): Promise<boolean> {
    if (!REPORT_KINDS.includes(kind)) return Promise.resolve(false);
    const prefs: Record<ReportKind, string> = {
      month: MONTHLY_REVIEW_PREF,
      year: ANNUAL_REVIEW_PREF,
    };
    const key = `${config.prefsPrefix}.${prefs[kind]}`;
    return this.run(async () => {
      const value = Zotero.Prefs.get(key, true);
      if (value === false) return false;
      const repo = new NotificationRepository(this.db);
      const now = new Date();
      if (await repo.has(`report:${kind}:${previousPeriod(kind, now).key}`))
        return false;
      const libraryId = Zotero.Libraries.userLibraryID;
      const excludedItems = await excludedItemKeys();
      const added = await ensureReport(kind, {
        now,
        enabled: () => true,
        summary: (from, to) =>
          readPersonalReportSummary(this.db, {
            excludedItems,
            from,
            to,
            libraryId,
          }),
        hasLibraryUpdates: async (from, to) =>
          (
            await this.repository.getAnnualItemUpdates(excludedItems, {
              from,
              to,
              libraryId,
            })
          ).length > 0,
        add: (input) => repo.addScheduled(input),
      });
      if (added) this.bumpUpdatesRevision();
      return added;
    });
  }

  public async ensurePeriodicReportNotifications(): Promise<number> {
    let added = 0;
    for (const kind of REPORT_KINDS) {
      try {
        if (await this.ensureReportNotification(kind)) added++;
      } catch {
        /* one disabled or failed period must not block the others */
      }
    }
    return added;
  }

  /** One-time inbox introduction, so the feature is discoverable. */
  public ensureUpdatesIntroNotification(): Promise<boolean> {
    return this.run(async () => {
      const key = `${config.prefsPrefix}.updates.introShown`;
      if (Zotero.Prefs.get(key, true) === true) return false;
      const repo = new NotificationRepository(this.db);
      if ((await repo.list({ limit: 1 })).length) {
        Zotero.Prefs.set(key, true, true);
        return false;
      }
      const added = await repo.addScheduled({
        id: "system:updates-intro",
        kind: "system",
        payload: { intro: true },
      });
      if (added) {
        Zotero.Prefs.set(key, true, true);
        this.bumpUpdatesRevision();
      }
      return added;
    });
  }

  /** Surface one old annotation or note that has not been shown recently. */
  public ensureRediscoverNotification(): Promise<boolean> {
    return this.run(async () => {
      const key = `${config.prefsPrefix}.updates.rediscover`;
      if (Zotero.Prefs.get(key, true) === false) return false;
      const repo = new NotificationRepository(this.db);
      const now = Date.now();
      if (!(await repo.reviewDue(now))) return false;
      const excludedItems = await excludedItemKeys();
      const rows = await this.repository.reviewRows(
        now,
        REDISCOVER_SCAN_LIMIT,
        excludedItems,
        Zotero.Libraries.userLibraryID,
      );
      if (!rows.length) return false;
      const related =
        Zotero.Prefs.get(`${config.prefsPrefix}.updates.related`, true) === true
          ? await this.repository.relatedArticleKeys(now, excludedItems)
          : undefined;
      // Recently surfaced articles are skipped for now; dismissed ones forever.
      const excluded = new Set<string>(
        (await repo.list({ limit: 50 }))
          .filter((row) => row.kind === "rediscover")
          .map((row) => String(row.payload.articleKey || "")),
      );
      for (const dismissed of await new DismissalRepository(this.db).list())
        excluded.add(dismissed);
      const candidate = selectRediscover(rows, excluded, {
        now,
        from: now - 365 * 86400000,
        to: now - 30 * 86400000,
        related,
      });
      if (!candidate) return false;
      const added = await repo.addScheduled({
        id: `rediscover:${candidate.articleKey}:${Math.floor(now / 86400000)}`,
        createdAt: now,
        kind: "rediscover",
        payload: {
          title: candidate.title,
          summary: candidate.excerpt,
          articleKey: candidate.articleKey,
          libraryID: candidate.libraryID,
          annotationKey: candidate.annotationKey,
          reason: candidate.reason,
        },
      });
      if (added) this.bumpUpdatesRevision();
      return added;
    });
  }

  /** Recover an old review's missing annotation key only when the reader opens it. */
  public findReviewAnnotation(articleKey: string, excerpt: string) {
    return this.run(async () => {
      const { rows } = await new DiscoveryRepository(
        this.db,
        this.repository,
      ).read(Zotero.Libraries.userLibraryID, {
        articleKey,
        excludedItems: await excludedItemKeys(),
      });
      return matchReviewAnnotation(rows, excerpt);
    });
  }

  /** Add recommendation reasons to reviews created before they were stored. */
  public backfillRediscoverReasons(): Promise<number> {
    return this.run(async () => {
      const repo = new NotificationRepository(this.db);
      const rows = await repo.list({ limit: 50 });
      const targets = rows.filter(
        (row) =>
          row.kind === "rediscover" &&
          !(
            row.payload.reason &&
            typeof row.payload.reason === "object" &&
            typeof (row.payload.reason as any).kind === "string" &&
            Number.isFinite((row.payload.reason as any).lastDays)
          ),
      );
      if (!targets.length) return 0;
      const now = Date.now();
      const from = now - 365 * 24 * 60 * 60 * 1000;
      const to = now - 90 * 24 * 60 * 60 * 1000;
      const activities = await this.repository.getActivities(
        REDISCOVER_SCAN_LIMIT,
        0,
        false,
        {
          from,
          to,
          visibleOnly: true,
          excludedItems: await excludedItemKeys(),
        },
      );
      let updated = 0;
      for (const target of targets) {
        const payload = target.payload as Record<string, unknown>;
        const articleKey = String(payload.articleKey || "");
        if (!articleKey) continue;
        const libraryID = Number(payload.libraryID) || undefined;
        const matching = activities.filter(
          (row) =>
            row.articleKey === articleKey &&
            (!libraryID || Number(row.libraryId) === libraryID),
        );
        if (!matching.length) continue;
        const candidate = selectRediscover(matching, new Set(), {
          from,
          to,
          now,
        });
        if (!candidate) continue;
        if (
          await repo.updatePayload(target.id, {
            ...payload,
            reason: candidate.reason,
          })
        )
          updated++;
      }
      if (updated) this.bumpUpdatesRevision();
      return updated;
    });
  }

  /** Never offer this article again, and mark its review read. */
  public dismissRediscover(
    articleKey: string,
    notificationId?: string,
  ): Promise<void> {
    return this.run(async () => {
      await new DismissalRepository(this.db).dismiss(articleKey);
      if (notificationId)
        await new NotificationRepository(this.db).markRead(notificationId);
      this.bumpUpdatesRevision();
    });
  }

  /** Update badge tiers from local history, for startup alerts. */
  public syncBadgeProgress(): Promise<number> {
    return this.run(async () => {
      const excludedItems = await excludedItemKeys();
      const publications = filterMembers(
        await readDashboardPublications(),
        excludedItems,
      );
      const badges = await this.badgeCache.read(
        this.db,
        this.feedLibraryIDs(),
        publications,
        excludedItems,
      );
      const tiersKey = `${config.prefsPrefix}.updates.badgeTiers`;
      const alertsKey = `${config.prefsPrefix}.updates.badges`;
      const enabled = Zotero.Prefs.get(alertsKey, true) !== false;
      const changed = await syncBadgeUpdates(
        badges,
        {
          read: () => Zotero.Prefs.get(tiersKey, true),
          write: (value) => Zotero.Prefs.set(tiersKey, value, true),
          add: (input) =>
            new NotificationRepository(this.db).addScheduled(input),
        },
        Date.now(),
        enabled,
      );
      if (changed) this.bumpUpdatesRevision();
      return changed;
    });
  }

  public syncBadgeNotifications(badges: BadgeUpdate[]): Promise<number> {
    const key = `${config.prefsPrefix}.updates.badgeTiers`;
    return this.run(async () => {
      const alertsKey = `${config.prefsPrefix}.updates.badges`;
      const enabled = Zotero.Prefs.get(alertsKey, true) !== false;
      const changed = await syncBadgeUpdates(
        badges,
        {
          read: () => Zotero.Prefs.get(key, true),
          write: (value) => Zotero.Prefs.set(key, value, true),
          add: (input) =>
            new NotificationRepository(this.db).addScheduled(input),
        },
        Date.now(),
        enabled,
      );
      if (changed) this.bumpUpdatesRevision();
      return changed;
    });
  }

  public addNotification(input: NotificationInput): Promise<boolean> {
    return this.run(async () => {
      const added = await new NotificationRepository(this.db).addScheduled(
        input,
      );
      if (added) this.bumpUpdatesRevision();
      return added;
    });
  }

  public listNotifications(
    options?: Parameters<NotificationRepository["list"]>[0],
  ) {
    return this.run(() => new NotificationRepository(this.db).list(options));
  }

  public countUnreadNotifications(): Promise<number> {
    return this.run(() => new NotificationRepository(this.db).unreadCount());
  }

  public unreadReportIds(): Promise<string[]> {
    return this.run(() =>
      new NotificationRepository(this.db).unreadReportIds(),
    );
  }

  public markNotificationRead(id: string): Promise<boolean> {
    return this.run(async () => {
      const changed = await new NotificationRepository(this.db).markRead(id);
      if (changed) this.bumpUpdatesRevision();
      return changed;
    });
  }

  public markAllNotificationsRead(): Promise<void> {
    return this.run(async () => {
      await new NotificationRepository(this.db).markAllRead();
      this.bumpUpdatesRevision();
    });
  }

  private bumpUpdatesRevision() {
    try {
      Zotero.Prefs.set(UPDATES_REVISION_PREF, String(Date.now()), true);
    } catch {
      /* preferences may be unavailable during shutdown */
    }
  }

  public pruneNotifications(): Promise<void> {
    return this.run(() => new NotificationRepository(this.db).prune());
  }

  /**
   * Run every idempotent update check. The cheap steps always run; the
   * full-history badge pass only runs when the caller asks for it.
   */
  public async runUpdateChecks(
    request: { badges?: boolean } = {},
  ): Promise<void> {
    const steps: Array<[string, () => Promise<unknown>]> = [
      ["reasons", () => this.backfillRediscoverReasons()],
    ];
    if (request.badges !== false)
      steps.push(["badges", () => this.syncBadgeProgress()]);
    steps.push(
      ["reports", () => this.ensurePeriodicReportNotifications()],
      ["rediscover", () => this.ensureRediscoverNotification()],
      ["intro", () => this.ensureUpdatesIntroNotification()],
      ["prune", () => this.pruneNotifications()],
    );
    for (const [name, step] of steps) {
      try {
        await step();
      } catch (error) {
        // One failing step must not block the others.
        (Zotero as any).ZoTracer?.Diagnostics?.record?.(
          `updates.${name}.failed`,
          { code: (error as any)?.result },
        );
      }
    }
  }

  public getStatistics(): Promise<DatabaseStatistics> {
    return this.run(() => readStatistics(this.db));
  }

  public exportDatabase(targetPath: string): Promise<DatabaseExportResult> {
    return this.run(() => exportDatabase(this.db, targetPath));
  }

  public importDatabase(sourcePath: string): Promise<DatabaseImportResult> {
    return this.mutateActivities(async () => {
      const result = await importDatabase(this.db, sourcePath);
      // The merged rows have to be read again by the panels.
      this.subscriptionEpoch++;
      return result;
    });
  }

  private historyWork?: Promise<
    import("./db/history-backfill").HistoryState | null
  >;
  private historyEpoch = 0;

  public getHistoryBackfillStatus() {
    return this.run(() => new HistoryBackfillRepository(this.db).read());
  }

  public startHistoryBackfill(force = false) {
    if (this.stopping || Zotero.closing)
      return Promise.reject(new Error("ZoTracer database is shutting down"));
    if (this.historyWork) return this.historyWork;
    const epoch = this.historyEpoch;
    const stopped = () =>
      this.stopping || !!Zotero.closing || epoch !== this.historyEpoch;
    const task = (async () => {
      await this.init();
      if (stopped()) return null;
      const repository = new HistoryBackfillRepository(this.db);
      return runHistoryBackfill(
        {
          read: () => this.run(() => repository.read()),
          save: (state) => this.run(() => repository.save(state)),
          commit: (entries) =>
            this.mutateActivities(() => repository.commit(entries)),
        },
        new ZoteroHistorySource((item) => this.ignorePluginData(item)),
        { force, isStopped: stopped },
      );
    })();
    this.historyWork = task;
    void task.then(
      () => {
        if (this.historyWork === task) this.historyWork = undefined;
      },
      () => {
        if (this.historyWork === task) this.historyWork = undefined;
      },
    );
    return task;
  }

  private charteroWork?: Promise<
    import("./db/history-backfill").HistoryState | null
  >;
  public getCharteroImportStatus() {
    return this.run(() => new CharteroImportRepository(this.db).read());
  }
  public startCharteroImport(force = false) {
    if (this.stopping || Zotero.closing)
      return Promise.reject(new Error("ZoTracer database is shutting down"));
    if (this.charteroWork) return this.charteroWork;
    const epoch = this.historyEpoch;
    const stopped = () =>
      this.stopping || !!Zotero.closing || epoch !== this.historyEpoch;
    const task = (async () => {
      await this.init();
      if (stopped()) return null;
      const source = await ZoteroCharteroSource.create(stopped, (item) =>
        this.ignorePluginData(item),
      );
      if (stopped()) return null;
      const repository = new CharteroImportRepository(this.db);
      return runImportJob(
        {
          read: () => this.run(() => repository.read()),
          save: (state) => this.run(() => repository.save(state)),
          commit: (entries) =>
            this.mutateActivities(() =>
              repository.commit(
                entries.map((entry) => ({
                  cursor: entry.cursor,
                  ...entry.value,
                })),
              ),
            ),
        },
        source,
        { force, isStopped: stopped, ruleVersion: CHARTERO_RULE_VERSION },
      );
    })();
    this.charteroWork = task;
    void task.then(
      () => {
        if (this.charteroWork === task) this.charteroWork = undefined;
      },
      () => {
        if (this.charteroWork === task) this.charteroWork = undefined;
      },
    );
    return task;
  }

  public async cleanup() {
    this.radar.stop();
    this.stopping = true;
    this.historyEpoch++;
    // Native reads may still be resolving. Invalidate them without delaying quit;
    // accepted database writes are drained by the existing queue below.
    this.historyWork = undefined;
    this.charteroWork = undefined;
    this.subscriptionEpoch++;
    if (!this.cleanupPromise) {
      this.cleanupPromise = (async () => {
        try {
          await this.work;
          // A quit can arrive while the initial query is opening SQLite.
          await this.initPromise;
        } catch {
          // Failed initialization already closes its connection.
        }
        await this.cleanupConnection();
        this.initPromise = undefined;
      })();
    }
    try {
      await this.cleanupPromise;
    } finally {
      this.cleanupPromise = undefined;
    }
  }

  private async cleanupConnection() {
    this.activityCache.invalidate();
    this.badgeCache.invalidate();
    if (this.db) {
      // Retire this DBConnection, including its backup idle observer, so late
      // queries cannot reopen it. A later init() creates a fresh DBConnection.
      await this.db.closeDatabase(true);
      this.db = null;
    }
  }
}
