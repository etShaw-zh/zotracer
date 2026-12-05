import { DatabaseManager } from "./database";
import { isIgnored } from "./db/repository";
import type { ActivityData, ItemData } from "./db/types";
export type ActivityType =
  | "file"
  | "tab"
  | "item"
  | "item-tag"
  | "collection-item";
export interface ActivityLogParams {
  event: string;
  type: ActivityType;
  ids: (string | number)[];
  timestamp?: number;
  extraData?: Record<string, any>;
}

export class ActivityLog {
  private static pending: Promise<void> = Promise.resolve();
  private static accepting = true;
  private static synchronization?: Promise<void>;
  private static activityEpoch = 0;
  private static tabs = new Map<string, number>();

  static logActivity(data: ActivityLogParams): Promise<void> {
    if (!this.accepting || isIgnored(data.event, data.type))
      return Promise.resolve();
    this.activityEpoch++;
    data = {
      ...data,
      ids: [...data.ids],
      timestamp: data.timestamp ?? Date.now(),
    };
    const task = this.pending.then(async () => {
      for (const id of data.ids) {
        try {
          await this.process(data, id);
        } catch (error) {
          ztoolkit.log("[ZoTracer] Failed to record activity", {
            event: data.event,
            type: data.type,
            id,
            error,
          });
        }
      }
    });
    this.pending = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  static async stop() {
    this.accepting = false;
    await Promise.all([this.pending, this.synchronization]);
    this.tabs.clear();
  }

  // Refresh only known identities, not fake user activities or historical content.
  static synchronize(): Promise<void> {
    if (!this.accepting) return Promise.resolve();
    if (this.synchronization) return this.synchronization;
    const task = (async () => {
      const started = Date.now();
      const ids = await DatabaseManager.getInstance().getTrackedItemIDs();
      let completed = 0;
      for (const id of ids) {
        if (!this.accepting) break;
        const epoch = this.activityEpoch;
        const step = this.pending.then(async () => {
          if (!this.accepting || epoch !== this.activityEpoch) return;
          try {
            await this.process(
              { event: "sync", type: "item", ids: [id] },
              id,
              false,
              epoch,
            );
            completed++;
          } catch (error) {
            ztoolkit.log(
              "[ZoTracer] Failed to synchronize tracked item",
              id,
              error,
            );
          }
        });
        this.pending = step.then(
          () => {},
          () => {},
        );
        await step;
        // Yield between items, so live notifications and UI work can run first.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      ztoolkit.log("[ZoTracer] Metadata synchronization finished", {
        completed,
        total: ids.length,
        elapsedMS: Date.now() - started,
      });
    })();
    this.synchronization = task
      .catch((error) => {
        ztoolkit.log("[ZoTracer] Metadata synchronization failed", error);
      })
      .finally(() => {
        this.synchronization = undefined;
      });
    return this.synchronization;
  }
  private static async getItem(id: number) {
    const item = await Zotero.Items.getAsync(id);
    if (item) await item.loadAllData?.();
    return item;
  }
  private static snapshot(item: any, includeText: boolean): ItemData {
    const field = (name: string): string => item.getField(name) || "";
    const type = item.itemType;
    const data: ItemData = {
      key: item.key,
      libraryID: item.libraryID,
      localID: item.id,
      itemType: type,
      title: field("title"),
      tags: item.getTags?.(),
      collectionIDs: item.getCollections?.(),
      trashed: !!item.deleted,
      deleted: false,
    };
    if (type === "annotation") {
      data.color = item.annotationColor;
      data.annotationType = item.annotationType;
      if (includeText) {
        data.body = item.annotationText ?? "";
        data.comment = item.annotationComment ?? "";
      }
    } else if (type === "note" && includeText) data.body = item.getNote();
    else if (!["attachment", "note", "annotation"].includes(type)) {
      const name = field("publicationTitle");
      data.article = {
        doi: field("DOI"),
        publicationDate: field("date"),
        volume: field("volume"),
        issue: field("issue"),
        pages: field("pages"),
        journal: name
          ? {
              name,
              abbreviation: field("journalAbbreviation"),
              issn: field("ISSN") || undefined,
            }
          : null,
        creators: (item.getCreatorsJSON?.() || item.getCreators?.())?.map(
          (c: any) => ({
            firstName: c.firstName,
            lastName: c.lastName,
            name: c.name,
            fieldMode: c.fieldMode,
            creatorType:
              c.creatorType ||
              (c.creatorTypeID !== undefined
                ? Zotero.CreatorTypes.getName(c.creatorTypeID)
                : "author"),
            creatorID: c.creatorID,
          }),
        ),
      };
    }
    return data;
  }
  private static async process(
    data: ActivityLogParams,
    id: string | number,
    record = true,
    synchronizationEpoch?: number,
  ) {
    const manager = DatabaseManager.getInstance();
    let localID: number | undefined;
    if (data.type === "tab") {
      const info = data.extraData?.[id] || {};
      localID =
        Zotero.Reader.getByTabID(String(id))?.itemID ||
        info.itemID ||
        this.tabs.get(String(id));
      if (localID) this.tabs.set(String(id), localID);
    } else if (data.type === "item-tag")
      localID = Number(String(id).split("-")[0]);
    else if (data.type === "collection-item")
      localID = Number(String(id).split("-")[1]);
    else localID = Number(id);
    if (!localID || !Number.isFinite(localID)) return;
    const item = await this.getItem(localID);
    let subject: ItemData | undefined,
      article: ItemData | undefined,
      attachment: ItemData | undefined;
    if (item) {
      subject = this.snapshot(
        item,
        record &&
          ["add", "modify"].includes(data.event) &&
          data.type === "item",
      );
      let current = item;
      const visited = new Set<number>([current.id]);
      while (current.parentID) {
        const parent = await this.getItem(current.parentID);
        if (!parent || visited.has(parent.id)) break;
        visited.add(parent.id);
        if (current.id === item.id) subject.parentKey = parent.key;
        const snapshot = this.snapshot(parent, false);
        if (snapshot.itemType === "attachment") attachment = snapshot;
        if (snapshot.article) article = snapshot;
        current = parent;
      }
      if (!item.parentID) subject.parentKey = null;
      if (subject.article) article = subject;
      if (attachment && article) attachment.parentKey = article.key;
      if (subject.itemType === "attachment") attachment = subject;
    } else {
      if (!["delete", "trash", "close"].includes(data.event)) return;
      subject = await manager.findItemByLocalID(localID);
      if (!subject) return;
      // Existing database relations supply article ancestry without guessing from global state.
      const ancestry = await this.cachedParents(subject);
      article = ancestry.article;
      attachment = ancestry.attachment;
    }
    if (!subject) return;
    if (data.event === "delete") subject.deleted = true;
    if (data.event === "trash") subject.trashed = true;
    const event =
      data.type === "item-tag" || data.type === "collection-item"
        ? "modify"
        : data.event;
    const activity: ActivityData = {
      event,
      sourceType: data.type,
      sourceID: String(id),
      subject,
      article,
      attachment,
      record,
      timestamp: data.timestamp,
      sourceEvent: data.event,
    };
    // A background observation must not consume a newly received user's change.
    if (
      !record &&
      (!this.accepting || synchronizationEpoch !== this.activityEpoch)
    )
      return;
    await manager.logActivity(activity);
    if (data.type === "tab" && data.event === "close")
      this.tabs.delete(String(id));
  }
  private static async cachedParents(subject: ItemData) {
    return (
      (await DatabaseManager.getInstance().getCachedParents?.(subject)) || {}
    );
  }
}
