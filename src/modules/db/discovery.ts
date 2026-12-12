import { collectionClause } from "../collectionScope";
import type { Connection } from "./types";
import { previewBody, type ActivityRepository } from "./repository";

export const DISCOVERY_LIMIT = 2000;
/** Read only: selection uses current item/ancestor state, content stays on demand. */
export class DiscoveryRepository {
  constructor(
    private db: Connection,
    private activities: ActivityRepository,
  ) {}
  async read(
    libraryIDs: number | number[],
    { shared = false, excludedItems = "" } = {},
  ) {
    const ids = [
      ...new Set(Array.isArray(libraryIDs) ? libraryIDs : [libraryIDs]),
    ];
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
      throw new Error("Discovery library is unavailable");
    const rows: any[] = [];
    let offset = 0;
    while (ids.length && offset < DISCOVERY_LIMIT) {
      const params: unknown[] = [...ids];
      const candidates = await this.db.queryAsync(
        `SELECT a.id,s.item_type discovery_kind,s.title subject_title,s.library_id discovery_library_id,
        ${previewBody("c.body", 16000)} body,${previewBody("cc.body", 16000)} comment,
        (SELECT json_group_array(t.name) FROM item_tags it JOIN tags t ON t.id=it.tag_id WHERE it.item_id=s.id) discovery_tags
        FROM activities a JOIN items s ON s.id=a.subject_item_id
        LEFT JOIN contents c ON c.id=a.content_id LEFT JOIN contents cc ON cc.id=a.comment_content_id
        WHERE a.visible=1 AND a.source_type='item' AND a.source_event IN ('add','modify')
        AND s.item_type IN ('note','annotation') AND s.library_id IN (${ids.map(() => "?").join(",")})
        AND ${shared ? "coalesce(json_extract(a.details_json,'$.attribution'),'shared-unattributed') ='shared-unattributed'" : "coalesce(json_extract(a.details_json,'$.attribution'),'personal')='personal'"}
        AND json_extract(a.details_json,'$.excludedReason') IS NULL${collectionClause(excludedItems, params)}
        AND (trim(coalesce(c.body,''))<>'' OR trim(coalesce(cc.body,''))<>'')
        AND NOT EXISTS (
          WITH RECURSIVE ancestors(id) AS (
            SELECT a.subject_item_id UNION SELECT a.article_id WHERE a.article_id IS NOT NULL
            UNION SELECT a.attachment_id WHERE a.attachment_id IS NOT NULL
            UNION SELECT i.parent_item_id FROM items i JOIN ancestors x ON x.id=i.id WHERE i.parent_item_id IS NOT NULL
          ) SELECT 1 FROM ancestors x JOIN items i ON i.id=x.id
          WHERE i.library_id IS NOT s.library_id OR i.deleted_at IS NOT NULL OR i.trashed_at IS NOT NULL
        ) ORDER BY a.timestamp DESC,a.id DESC LIMIT 200 OFFSET ?`,
        [...params, offset],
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
            attribution: shared ? "shared-unattributed" : "personal",
            sourceType: shared ? "collaborative" : "personal",
            noteText: source.discovery_kind === "note" ? source.body : null,
            annotationText:
              source.discovery_kind === "annotation" ? source.body : null,
            annotationComment:
              source.discovery_kind === "annotation" ? source.comment : null,
            libraryId: source.discovery_library_id,
            subjectTitle: source.subject_title,
            subjectTags: JSON.parse(source.discovery_tags || "[]"),
          });
          if (rows.length === DISCOVERY_LIMIT) break;
        }
      }
      offset += candidates.length;
      if (candidates.length < 200) break;
    }
    return {
      rows,
      total: rows.length,
      limit: DISCOVERY_LIMIT,
      scanned: offset,
      capReached: offset >= DISCOVERY_LIMIT,
    };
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
