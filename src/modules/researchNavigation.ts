import { DatabaseManager } from "./database";
import { needsComment, type TitleSource } from "./db/annotation-titles";
import { generateTitles } from "./annotationTitleWorker";
// @ts-ignore - shared request accounting
import { createTrackedRequest } from "../dashboard/ai-client.mjs";
export interface NavigationAnnotation {
  key: string;
  libraryId: number;
  attachmentId: number;
  title: string;
  text: string;
  comment: string;
  aiComment?: string;
  page: string;
  color: string;
}
export interface NavigationDocument {
  id: number;
  title: string;
  current: boolean;
  recent?: boolean;
  annotations: NavigationAnnotation[];
}
const PREFIX = "extensions.zotero.zotracer.dashboard.";
export interface TitleGenerationResult {
  status:
    | "complete"
    | "empty"
    | "configuration"
    | "busy"
    | "failed"
    | "stopped";
  generated: number;
  total: number;
  failed: number;
  reason?: string;
}
export class ResearchNavigation {
  private static instance: ResearchNavigation;
  static getInstance() {
    return (this.instance ??= new ResearchNavigation());
  }
  aiSession?: {
    read(): string;
    write(value: string): void;
    readKey(provider: string, endpoint: string): Promise<string>;
    writeKey(provider: string, endpoint: string, key: string): Promise<void>;
  };
  private stopped = false;
  private timer?: ReturnType<typeof setTimeout>;
  private working = false;
  private manualTask?: Promise<TitleGenerationResult>;
  private workerTask?: Promise<void>;
  private listeners = new Set<() => void>();
  private observer?: string;
  private preferenceObserver?: symbol;
  private activity = new Set<Promise<unknown>>();
  private background(task: Promise<unknown>) {
    this.activity.add(task);
    void task
      .catch(() => ztoolkit.log("[ZoTracer] Navigation refresh failed"))
      .finally(() => this.activity.delete(task));
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit() {
    if (!this.stopped) for (const listener of this.listeners) listener();
  }
  private language() {
    return String(
      Zotero.Prefs.get(PREFIX + "language", true) || Zotero.locale || "en-US",
    ).replace(/^auto$/i, Zotero.locale || "en-US");
  }
  private source(item: Zotero.Item): TitleSource {
    const language = this.language(),
      text = item.annotationText || "",
      comment = item.annotationComment || "";
    return {
      libraryId: item.libraryID,
      key: item.key,
      attachmentKey: item.parentKey || "",
      text,
      comment,
      language,
      fingerprint: Zotero.Utilities.Internal.md5(
        JSON.stringify([text, comment, language]),
      ),
    };
  }
  async observe(items: Zotero.Item[]) {
    const rows = items
      .filter(
        (i) =>
          i.isAnnotation() &&
          !i.deleted &&
          (i.annotationText || i.annotationComment),
      )
      .map((i) => this.source(i));
    if (this.stopped || !rows.length) return [];
    return DatabaseManager.getInstance().observeNavigationAnnotations(rows);
  }
  start() {
    this.stopped = false;
    this.observer = Zotero.Notifier.registerObserver(
      {
        notify: (event, type, ids, extra) => {
          if (this.stopped) return;
          if (type === "tab") {
            this.emit();
            return;
          }
          this.background(
            (async () => {
              if (event === "delete") {
                for (const id of ids) {
                  const old = extra?.[id];
                  if (old?.libraryID && old?.key)
                    await DatabaseManager.getInstance().removeAnnotationTitle(
                      old.libraryID,
                      old.key,
                    );
                }
              } else if (["add", "modify", "trash"].includes(event)) {
                const items = (
                  await Zotero.Items.getAsync(ids.map(Number))
                ).filter(Boolean);
                await this.observe(items);
              }
              this.emit();
            })(),
          );
        },
      },
      ["item", "tab"],
      "zotracer-navigation",
    );
    this.preferenceObserver = Zotero.Prefs.registerObserver(
      PREFIX + "aiConfiguration",
      () => {
        this.emit();
      },
      true,
    );
    this.arm(1000);
  }
  private arm(delay = 20000) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.workerTask = this.work()
        .then(() => {})
        .catch(() => ztoolkit.log("[ZoTracer] Title generation deferred"))
        .finally(() => this.arm());
    }, delay);
  }
  private async work(manualRows?: TitleSource[]): Promise<{
    status: TitleGenerationResult["status"];
    generated: number;
    reason?: string;
  }> {
    if (
      this.stopped ||
      this.working ||
      (!manualRows &&
        (this.manualTask ||
          Zotero.Prefs.get(PREFIX + "autoAnnotationTitles", true) === false))
    )
      return { status: this.stopped ? "stopped" : "busy", generated: 0 };
    let saved: any;
    try {
      saved = JSON.parse(
        this.aiSession?.read() ??
          String(Zotero.Prefs.get(PREFIX + "aiConfiguration", true) || ""),
      );
    } catch {
      return { status: "configuration", generated: 0 };
    }
    const profile = saved?.profiles?.[saved.provider] || saved;
    if (!profile?.endpoint || !profile.model)
      return { status: "configuration", generated: 0 };
    this.working = true;
    try {
      const db = DatabaseManager.getInstance();
      const pending = manualRows ?? (await db.pendingAnnotationTitles());
      if (!pending.length) return { status: "empty", generated: 0 };
      const apiKey = this.aiSession
        ? await this.aiSession.readKey(saved.provider, profile.endpoint)
        : await db.getAIKey(saved.provider, profile.endpoint);
      if (
        !apiKey &&
        !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(profile.endpoint)
      )
        return { status: "configuration", generated: 0 };
      const rows: TitleSource[] = [];
      const pages = new Map<number, Zotero.Item[]>();
      for (const row of pending) {
        if (this.stopped) return { status: "stopped", generated: 0 };
        const item = await Zotero.Items.getByLibraryAndKeyAsync(
          row.libraryId,
          row.key,
        );
        if (!item || item.deleted || !item.isAnnotation()) {
          await db.removeAnnotationTitle(row.libraryId, row.key);
          continue;
        }
        const current = this.source(item);
        if (current.fingerprint !== row.fingerprint) {
          await this.observe([item]);
          continue;
        }
        if (needsComment(row)) {
          try {
            const pdf = item.parentItem;
            if (pdf && item.annotationPageLabel) {
              let annotations = pages.get(pdf.id);
              if (!annotations) {
                annotations = pdf
                  .getAnnotations()
                  .filter((a) => !a.deleted && !!a.annotationText)
                  .sort((a, b) =>
                    (a.annotationSortIndex || "").localeCompare(
                      b.annotationSortIndex || "",
                    ),
                  );
                pages.set(pdf.id, annotations);
              }
              const index = annotations.findIndex((a) => a.key === item.key);
              if (index >= 0)
                row.context = [annotations[index - 1], annotations[index + 1]]
                  .filter(
                    (a) =>
                      a && a.annotationPageLabel === item.annotationPageLabel,
                  )
                  .map((a) => a.annotationText.slice(0, 320))
                  .join("\n");
            }
          } catch {
            /* The quote alone is enough when the attachment isn't loaded. */
          }
        }
        rows.push(row);
      }
      if (!rows.length || this.stopped)
        return { status: this.stopped ? "stopped" : "empty", generated: 0 };
      const request = createTrackedRequest(
        (method: string, url: string, opts: any) =>
          Zotero.HTTP.request(method as any, url, opts),
        (event: any) =>
          this.stopped ? Promise.resolve() : db.recordAIUsage(event),
        {
          provider: saved.provider,
          endpoint: profile.endpoint,
          model: profile.model,
          kind: "generation",
        },
      );
      try {
        const result = await generateTitles(
          rows,
          { ...profile, apiKey },
          request,
        );
        if (this.stopped) return { status: "stopped", generated: 0 };
        let generated = 0;
        // Recheck current content even if its notifier has not reached the database yet.
        for (const value of result) {
          const item = await Zotero.Items.getByLibraryAndKeyAsync(
            value.source.libraryId,
            value.source.key,
          );
          if (
            item &&
            !item.deleted &&
            this.source(item).fingerprint === value.source.fingerprint
          ) {
            await db.saveAnnotationTitle(
              value.source,
              value.title,
              value.aiComment,
            );
            generated++;
          }
        }
        await db.retryAnnotationTitles(rows);
        this.emit();
        return {
          status: "complete",
          generated,
          reason:
            result.failures[0]?.code ??
            (generated < rows.length ? "content_changed" : undefined),
        };
      } catch (error) {
        if (!this.stopped) await db.retryAnnotationTitles(rows);
        return {
          status: this.stopped ? "stopped" : "failed",
          generated: 0,
          reason: (error as any)?.code || "network",
        };
      }
    } finally {
      this.working = false;
    }
  }
  async pendingTitleCount(): Promise<number> {
    return DatabaseManager.getInstance().countPendingAnnotationTitles();
  }
  async generateNow(
    win: Window,
    onProgress?: (progress: {
      done: number;
      total: number;
      generated: number;
    }) => void,
  ): Promise<TitleGenerationResult> {
    if (this.stopped)
      return { status: "stopped", generated: 0, total: 0, failed: 0 };
    if (this.manualTask || this.working)
      return { status: "busy", generated: 0, total: 0, failed: 0 };
    const task = (async (): Promise<TitleGenerationResult> => {
      const docs = await this.documents(win);
      const priority = new Set(
        docs
          .filter((d) => !d.recent)
          .flatMap((d) => d.annotations.map((r) => r.libraryId + ":" + r.key)),
      );
      if (this.stopped)
        return { status: "stopped", generated: 0, total: 0, failed: 0 };
      const pending =
        await DatabaseManager.getInstance().allPendingAnnotationTitles();
      pending.sort(
        (a, b) =>
          Number(priority.has(b.libraryId + ":" + b.key)) -
          Number(priority.has(a.libraryId + ":" + a.key)),
      );
      let generated = 0,
        failed = 0;
      let reason: string | undefined;
      const progress = (done: number) => {
        try {
          onProgress?.({ done, total: pending.length, generated });
        } catch {
          /* The originating settings window may have closed. */
        }
      };
      progress(0);
      for (let start = 0; start < pending.length; start += 8) {
        const batch = pending.slice(start, start + 8),
          result = await this.work(batch);
        generated += result.generated;
        reason ??= result.reason;
        if (["configuration", "busy", "stopped"].includes(result.status))
          return {
            status: result.status,
            generated,
            total: pending.length,
            failed,
          };
        failed += batch.length - result.generated;
        progress(Math.min(start + 8, pending.length));
        if (
          /^(http_(401|403|429)|network|timeout)$/.test(result.reason || "")
        ) {
          failed += pending.length - start - batch.length;
          break;
        }
      }
      return {
        status: pending.length ? (failed ? "failed" : "complete") : "empty",
        generated,
        total: pending.length,
        failed,
        reason,
      };
    })();
    this.manualTask = task;
    try {
      return await task;
    } finally {
      this.manualTask = undefined;
    }
  }
  async documents(win: Window): Promise<NavigationDocument[]> {
    const tabs = (win as any).Zotero_Tabs;
    const open = tabs?._tabs || tabs?.getState?.() || [];
    const readers = open
      .filter((t: any) => t.type === "reader" || t.type === "reader-unloaded")
      .map((t: any) => ({
        id:
          t.data?.itemID ||
          (t.id ? Zotero.Reader.getByTabID(t.id)?.itemID : undefined),
        current: t.selected || t.id === tabs.selectedID,
      }))
      .filter((r: any) => Number.isSafeInteger(r.id));
    const ids = new Map<number, boolean>();
    for (const r of readers) ids.set(r.id, !!ids.get(r.id) || r.current);
    const db = DatabaseManager.getInstance();
    const recent = ids.size ? null : await db.recentNavigationItems();
    const candidates =
      recent?.rows ??
      Array.from(ids.keys(), (id) => ({ id, key: "", libraryId: null }));
    const result: NavigationDocument[] = [];
    for (const row of candidates) {
      if (recent && result.length >= 5) break;
      let id: number, title: string, items: Zotero.Item[];
      try {
        // IDs can change across imports. Prefer the library/key pair when known.
        const stableKey = row.key && row.key !== `legacy-id-${row.id}`;
        const itemID =
          row.libraryId && stableKey
            ? Zotero.Items.getIDFromLibraryAndKey?.(row.libraryId, row.key) ||
              row.id
            : row.id;
        if (!itemID) continue;
        const item = await Zotero.Items.getAsync(itemID);
        if (
          !item ||
          item.deleted ||
          (stableKey && item.key !== row.key) ||
          (row.libraryId && row.libraryId !== item.libraryID)
        )
          continue;
        // Some historical reading events only retained the parent article.
        const file = item.isAttachment()
          ? item
          : recent && (await item.getBestAttachment());
        if (!file || file.deleted) continue;
        id = file.id;
        if (
          recent &&
          (!file.attachmentReaderType ||
            result.some((doc) => doc.id === id) ||
            recent.feeds.includes(file.libraryID) ||
            recent.excluded.has(
              `library:${file.libraryID}:key:${file.parentKey || file.key}`,
            ))
        )
          continue;
        await file.loadAllData();
        const parent = file.parentID
          ? await Zotero.Items.getAsync(file.parentID)
          : null;
        if (recent && file.parentID && (!parent || parent.deleted)) continue;
        if (recent && parent)
          await Zotero.Items.loadDataTypes?.([parent], ["itemData"]);
        title = String(
          (parent && parent.getField("title")) || file.getField("title") || "",
        );
        items = file
          .getAnnotations()
          .filter((i) => !i.deleted)
          .sort((a, b) =>
            (a.annotationSortIndex || "").localeCompare(
              b.annotationSortIndex || "",
            ),
          );
      } catch (error) {
        // A removed library or inaccessible fallback file should not hide the rest.
        if (!recent) throw error;
        continue;
      }
      // Browsing recent history must not enqueue new AI work for closed files.
      const titles = !items.length
        ? []
        : recent
          ? await db.cachedNavigationTitles(
              items.map((item) => ({
                libraryId: item.libraryID,
                key: item.key,
              })),
            )
          : await this.observe(items);
      const byKey = new Map(titles.map((r) => [r.key, r]));
      result.push({
        id,
        current: ids.get(id) ?? false,
        recent: !!recent,
        title,
        annotations: items.map((item) => {
          const source = this.source(item),
            cached = byKey.get(item.key);
          return {
            key: item.key,
            libraryId: item.libraryID,
            attachmentId: id,
            title:
              cached?.fingerprint === source.fingerprint ? cached.title : "",
            text: source.text,
            comment: source.comment,
            aiComment:
              cached?.fingerprint === source.fingerprint
                ? cached.aiComment
                : "",
            page: item.annotationPageLabel || "",
            color: item.annotationColor || "#b89d58",
          };
        }),
      });
    }
    return result.sort((a, b) => Number(b.current) - Number(a.current));
  }
  async openReview(win: Window, articleKey: string, annotationKey?: string) {
    const libraryID = Zotero.Libraries.userLibraryID;
    const article = await Zotero.Items.getByLibraryAndKeyAsync(
      libraryID,
      articleKey,
    );
    if (!article || article.deleted) throw Error("Review item unavailable");
    const pane =
      (win as Window & { ZoteroPane?: _ZoteroTypes.ZoteroPane }).ZoteroPane ??
      Zotero.getActiveZoteroPane();
    if (!pane) throw Error("Zotero pane unavailable");
    if (annotationKey) {
      try {
        const annotation = await Zotero.Items.getByLibraryAndKeyAsync(
          libraryID,
          annotationKey,
        );
        if (
          annotation &&
          !annotation.deleted &&
          annotation.isAnnotation() &&
          annotation.parentID
        ) {
          // The annotated PDF may differ from the item's preferred attachment.
          // Recheck its current parent in case the file has since been moved.
          const file = await Zotero.Items.getAsync(annotation.parentID);
          if (
            file &&
            !file.deleted &&
            file.isAttachment() &&
            file.parentID === article.id
          ) {
            await pane.viewAttachment(file.id, null, false, {
              location: { annotationID: annotation.key },
            });
            return;
          }
        }
      } catch (error) {
        ztoolkit.log("[ZoTracer] Could not open review annotation", error);
      }
    }
    try {
      const file = await article.getBestAttachment();
      if (file && !file.deleted) {
        await pane.viewAttachment(file.id);
        return;
      }
    } catch (error) {
      ztoolkit.log("[ZoTracer] Could not open review attachment", error);
    }
    if ((await pane.selectItem(article.id)) === false)
      throw Error("Review item unavailable");
  }
  async locate(win: Window, row: NavigationAnnotation) {
    const item = await Zotero.Items.getByLibraryAndKeyAsync(
      row.libraryId,
      row.key,
    );
    if (!item || item.deleted || !item.isAnnotation() || !item.parentID)
      throw Error("Annotation unavailable");
    const tabs = (win as any).Zotero_Tabs;
    const tabID = tabs?.getTabIDByItemID?.(item.parentID);
    const reader = tabID ? Zotero.Reader.getByTabID(tabID) : undefined;
    if (reader) {
      tabs.select(tabID);
      await reader.navigate({
        id: item.key,
        annotationID: item.key,
      } as _ZoteroTypes.Reader.Location & { annotationID: string });
    } else
      await Zotero.Reader.open(item.parentID, {
        id: item.key,
        annotationID: item.key,
      } as _ZoteroTypes.Reader.Location & { annotationID: string });
  }
  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.observer) Zotero.Notifier.unregisterObserver(this.observer);
    if (this.preferenceObserver)
      Zotero.Prefs.unregisterObserver(this.preferenceObserver);
    await Promise.allSettled([
      ...this.activity,
      ...(this.workerTask ? [this.workerTask] : []),
      ...(this.manualTask ? [this.manualTask] : []),
    ]);
    this.listeners.clear();
  }
}
