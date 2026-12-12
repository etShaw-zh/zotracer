/** Membership is evaluated in Zotero, not in the plugin's historical snapshots. */
export const COLLECTION_PREF =
  "extensions.zotero.zotracer.dashboard.excludedCollections";

export async function excludedItemKeys(): Promise<string> {
  const raw = Zotero.Prefs?.get?.(COLLECTION_PREF, true);
  if (!raw || raw === "[]") return "";
  let selected: unknown;
  try {
    selected = JSON.parse(String(raw));
  } catch {
    return "";
  }
  if (!Array.isArray(selected)) return "";
  const keys = selected.filter(
    (k) => typeof k === "string" && /^\d+:[a-z0-9]+$/i.test(k),
  );
  if (!keys.length) return "";
  // Keep SELECT at the start for DBConnection's statement classifier.
  const rows = await Zotero.DB.queryAsync(
    `SELECT json_group_array(identityKey) AS members FROM (
 WITH RECURSIVE excluded(id) AS (
 SELECT collectionID FROM collections WHERE collectionID NOT IN (SELECT collectionID FROM deletedCollections) AND libraryID || ':' || key IN (SELECT value FROM json_each(?))
 UNION SELECT c.collectionID FROM collections c JOIN excluded e ON c.parentCollectionID=e.id WHERE c.collectionID NOT IN (SELECT collectionID FROM deletedCollections)
 )
 SELECT DISTINCT 'library:' || i.libraryID || ':key:' || i.key AS identityKey
 FROM excluded e JOIN collectionItems ci ON ci.collectionID=e.id JOIN items i ON i.itemID=ci.itemID
 ORDER BY identityKey)`,
    [JSON.stringify(keys)],
  );
  const row = rows?.[0];
  if (typeof row?.members !== "string")
    throw new Error("Collection membership unavailable");
  return row.members === "[]" ? "" : row.members;
}

/** Filter before grouping or pagination. Child events follow the parent article.
 * Bind one JSON value even for very large collections. */
export function collectionClause(keys: string | undefined, params: unknown[]) {
  if (!keys) return "";
  params.push(keys);
  return " AND COALESCE(a.article_id,a.subject_item_id,a.attachment_id,-1) NOT IN (SELECT id FROM items WHERE identity_key IN (SELECT value FROM json_each(?)))";
}
export function filterMembers<
  T extends { libraryId?: number; articleKey?: string; key?: string },
>(rows: T[], keys: string) {
  if (!keys) return rows;
  const blocked = new Set<string>(JSON.parse(keys));
  return rows.filter(
    (r) => !blocked.has(`library:${r.libraryId}:key:${r.articleKey ?? r.key}`),
  );
}
