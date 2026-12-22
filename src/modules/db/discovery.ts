import { collectionClause } from "../collectionScope";
import { REDISCOVER_SCAN_LIMIT } from "../rediscoverUpdates";
import type { Connection } from "./types";
import { previewBody, timestampText } from "./model";
import type { ActivityRepository } from "./repository";

interface DiscoveryOptions {
  excludedItems?: string;
  /** Resolve an inbox link using the article index before pagination. */
  articleKey?: string;
  /** For new recommendations only, skip recently active articles. */
  reviewCutoff?: number;
  limit?: number;
}

/** Read personal notes and annotations for new or previously delivered reviews. */
export class DiscoveryRepository {
  constructor(
    private db: Connection,
    private activities: ActivityRepository,
  ) {}
  async read(
    libraryID: number,
    {
      excludedItems = "",
      articleKey,
      reviewCutoff,
      limit = REDISCOVER_SCAN_LIMIT,
    }: DiscoveryOptions = {},
  ) {
    if (!Number.isSafeInteger(libraryID) || libraryID <= 0)
      throw new Error("Discovery library is unavailable");
    if (
      !Number.isSafeInteger(limit) ||
      limit < 0 ||
      limit > REDISCOVER_SCAN_LIMIT
    )
      throw new Error("Invalid discovery limit");
    const params: unknown[] = [libraryID];
    let filters = collectionClause(excludedItems, params);
    if (articleKey !== undefined) {
      if (!articleKey) throw new Error("Invalid review target");
      filters +=
        " AND a.article_id=(SELECT id FROM items WHERE library_id=? AND zotero_key=?)";
      params.push(libraryID, articleKey);
    }
    if (reviewCutoff !== undefined) {
      const before = timestampText(reviewCutoff);
      filters += ` AND a.article_id IS NOT NULL AND a.timestamp<?
        AND NOT EXISTS (SELECT 1 FROM activities recent INDEXED BY activities_article_time
          WHERE recent.article_id=a.article_id AND recent.visible=1 AND recent.timestamp>=?)`;
      params.push(before, before);
    }
    const rows: any[] = [];
    // Seek past each batch so eligibility and ancestry aren't recomputed
    // for earlier rows. Article links should never scan unrelated activity.
    let scanned = 0;
    let cursor: [string, number] | null = null;
    while (scanned < limit) {
      const batch = Math.min(200, limit - scanned);
      const candidates = await this.db.queryAsync(
        `SELECT a.id,a.timestamp,s.item_type discovery_kind,s.title subject_title,
        ${previewBody("c.body", 16000)} body,${previewBody("cc.body", 16000)} comment
        FROM activities a ${articleKey ? "INDEXED BY activities_article_time" : ""} JOIN items s ON s.id=a.subject_item_id
        LEFT JOIN contents c ON c.id=a.content_id LEFT JOIN contents cc ON cc.id=a.comment_content_id
        WHERE a.visible=1 AND a.source_type='item' AND a.source_event IN ('add','modify')
        AND s.item_type IN ('note','annotation') AND s.library_id=?
        AND coalesce(json_extract(a.details_json,'$.attribution'),'personal')='personal'
        AND json_extract(a.details_json,'$.excludedReason') IS NULL${filters}
        ${cursor ? "AND (a.timestamp,a.id)<(?,?)" : ""}
        AND (trim(coalesce(c.body,''))<>'' OR trim(coalesce(cc.body,''))<>'')
        AND NOT EXISTS (
          WITH RECURSIVE ancestors(id) AS (
            SELECT a.subject_item_id UNION SELECT a.article_id WHERE a.article_id IS NOT NULL
            UNION SELECT a.attachment_id WHERE a.attachment_id IS NOT NULL
            UNION SELECT i.parent_item_id FROM items i JOIN ancestors x ON x.id=i.id WHERE i.parent_item_id IS NOT NULL
          ) SELECT 1 FROM ancestors x JOIN items i ON i.id=x.id
          WHERE i.library_id IS NOT s.library_id OR i.deleted_at IS NOT NULL OR i.trashed_at IS NOT NULL
        ) ORDER BY a.timestamp DESC,a.id DESC LIMIT ?`,
        [...params, ...(cursor || []), batch],
      );
      if (!candidates.length) break;
      const eligible = candidates.filter(
        (r) =>
          this.hasText(r.body, r.discovery_kind) ||
          this.hasText(r.comment, r.discovery_kind),
      );
      if (eligible.length) {
        const projected = await this.activities.getActivities(
          undefined,
          0,
          false,
          { ids: eligible.map((r) => r.id), visibleOnly: true, summary: true },
        );
        const byID = new Map(eligible.map((r) => [r.id, r]));
        for (const row of projected) {
          const source = byID.get(row.id)!;
          rows.push({
            ...row,
            noteText: source.discovery_kind === "note" ? source.body : null,
            annotationText:
              source.discovery_kind === "annotation" ? source.body : null,
            annotationComment:
              source.discovery_kind === "annotation" ? source.comment : null,
            subjectTitle: source.subject_title,
          });
        }
      }
      scanned += candidates.length;
      if (candidates.length < batch) break;
      const last = candidates[candidates.length - 1];
      cursor = [last.timestamp, last.id];
    }
    return { rows };
  }
  private hasText(value: unknown, kind: string) {
    const text = String(value ?? "");
    if (kind === "annotation") return text.trim().length > 0;
    return (
      text
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
        .replace(/<!--[^]*?-->/g, "")
        .replace(/<[a-z!/][^>]*>?/gi, "")
        .replace(/&(?:nbsp|#160|#x0*a0);/gi, " ")
        .trim().length > 0
    );
  }
}
