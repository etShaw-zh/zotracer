import type { Connection } from "./types";
import type {
  SubscriptionMetadata,
  SubscriptionSources,
} from "../subscriptions";
export interface SubscriptionsData {
  sources: {
    id: number;
    libraryId: number;
    name: string;
    url: string;
    articleCount: number;
  }[];
  articles: (SubscriptionMetadata & {
    id: number;
    firstSeenAt: number | string;
    sourceIds: number[];
    localItemId?: number;
    libraryId?: number;
  })[];
  syncedAt: number;
  issues?: string[];
  limit?: number;
  capReached?: boolean;
}
export class SubscriptionsRepository {
  constructor(private db: Connection) {}
  async read(metadata: SubscriptionSources): Promise<SubscriptionsData> {
    return this.readData(metadata);
  }
  async readDiscovery(
    metadata: SubscriptionSources,
    sourceId?: number | string | (number | string)[],
  ): Promise<SubscriptionsData> {
    let ids = [...new Set(metadata.sources.map((source) => source.libraryId))];
    if (sourceId !== undefined) {
      const selected = [
        ...new Set(
          (Array.isArray(sourceId) ? sourceId : [sourceId]).map(Number),
        ),
      ];
      if (selected.some((id) => !Number.isSafeInteger(id) || !ids.includes(id)))
        throw new Error("Unknown Discovery subscription source");
      ids = selected;
    }
    return this.readData(metadata, ids);
  }
  private async readData(
    metadata: SubscriptionSources,
    discoveryIDs?: number[],
  ): Promise<SubscriptionsData> {
    // No visibility/event filter: background add/modify events are activity too.
    const rows = (discoveryIDs ? discoveryIDs.length : metadata.sources.length)
      ? await this.db.queryAsync(
          `SELECT i.id,i.library_id,i.local_item_id,i.title,a.doi,a.publication_date,
        j.name journal,MIN(v.timestamp) first_seen_at,
        (SELECT GROUP_CONCAT(display_name, '; ') FROM (
          SELECT u.display_name FROM article_authors aa JOIN authors u ON u.id=aa.author_id
          WHERE aa.article_id=a.item_id AND aa.creator_type='author' ORDER BY aa.position
        )) authors
      FROM activities v JOIN articles a ON a.item_id=v.article_id
      JOIN items i ON i.id=a.item_id LEFT JOIN journals j ON j.id=a.journal_id
      WHERE v.article_id IS NOT NULL
      ${discoveryIDs ? `AND i.library_id IN (${discoveryIDs.map(() => "?").join(",")})` : ""}
      GROUP BY i.id ORDER BY ${discoveryIDs ? "MIN(v.timestamp) DESC,i.id DESC LIMIT 2000" : "i.id"}`,
          discoveryIDs || [],
        )
      : [];
    const sources = metadata.sources.map((source) => ({
      ...source,
      id: source.libraryId,
      articleCount: 0,
    }));
    const bySource = new Map(sources.map((source) => [source.id, source]));
    const grouped = new Map<string, SubscriptionsData["articles"][number]>();
    for (const row of rows) {
      const source = bySource.get(row.library_id);
      if (!source) continue;
      const doi = String(row.doi || "")
        .trim()
        .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "")
        .toLowerCase();
      const identity = /^10\.\d{4,9}\/\S+$/i.test(doi)
        ? "doi:" + doi
        : "article:" + row.id;
      const existing = grouped.get(identity);
      if (existing) {
        if (!existing.sourceIds.includes(source.id)) {
          existing.sourceIds.push(source.id);
          source.articleCount++;
        }
        if (String(row.first_seen_at) < String(existing.firstSeenAt))
          existing.firstSeenAt = row.first_seen_at;
        continue;
      }
      source.articleCount++;
      grouped.set(identity, {
        id: row.id,
        title: row.title || "",
        authors: row.authors || "",
        journal: row.journal || "",
        publicationDate: row.publication_date || "",
        doi: row.doi || "",
        url: "",
        firstSeenAt: row.first_seen_at,
        sourceIds: [source.id],
        ...(row.local_item_id != null
          ? { localItemId: row.local_item_id }
          : {}),
        libraryId: row.library_id,
      });
    }
    return {
      sources,
      articles: Array.from(grouped.values()).sort(
        (a, b) =>
          String(b.firstSeenAt).localeCompare(String(a.firstSeenAt)) ||
          b.id - a.id,
      ),
      syncedAt: Date.now(),
      ...(discoveryIDs
        ? { limit: 2000, capReached: rows.length === 2000 }
        : {}),
      ...(metadata.issues.length ? { issues: metadata.issues } : {}),
    };
  }
}
