/** Recognize native storage identities without initializing either plugin. */
export function isPluginDataContainer(item: any): boolean {
  if (!item || item.itemType !== "computerProgram") return false;
  try {
    if (
      item.getField("shortTitle") === "chartero" &&
      item.getField("archiveLocation") &&
      item.getField("archiveLocation") ===
        Zotero.URI?.getLibraryURI(item.libraryID)
    )
      return true;
    // A title alone can also belong to a real bibliographic item.
    return (
      item.libraryID === 1 &&
      item.getField("title") === "Addon Item" &&
      !!item.key &&
      item.key === Zotero.Prefs?.get("Zotero.AddonItem.key")
    );
  } catch {
    return false;
  }
}

/** Descendant storage is identified by ancestry, never by note text. */
export async function isPluginDataItem(item: any): Promise<boolean> {
  const visited = new Set<number>();
  let current = item;
  while (current) {
    if (isPluginDataContainer(current)) return true;
    const parentID = current.parentID || current.parentItemID;
    if (!parentID || visited.has(parentID)) return false;
    visited.add(parentID);
    const parent = await Zotero.Items.getAsync(parentID);
    if (!parent || parent.libraryID !== item.libraryID) return false;
    await parent.loadAllData?.();
    current = parent;
  }
  return false;
}
