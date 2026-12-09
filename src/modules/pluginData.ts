function safeField(item: any, name: string): string {
  try {
    return String(item?.getField?.(name) || "");
  } catch {
    return "";
  }
}

function hasCitationKey(item: any, expected: string): boolean {
  if (safeField(item, "citationKey") === expected) return true;
  const extra = safeField(item, "extra");
  const match = extra.match(/^Citation Key:\s*(.+)$/im);
  return !!match && match[1].trim() === expected;
}

/** Recognize native storage identities without initializing either plugin. */
export function isPluginDataContainer(item: any): boolean {
  if (!item || item.itemType !== "computerProgram") return false;
  try {
    const shortTitle = safeField(item, "shortTitle");
    const archiveLocation = safeField(item, "archiveLocation");
    const programmingLanguage = safeField(item, "programmingLanguage");
    const archive = safeField(item, "archive");
    const url = safeField(item, "url");
    const libraryURI = Zotero.URI?.getLibraryURI(item.libraryID);

    if (
      shortTitle === "chartero" &&
      archiveLocation &&
      archiveLocation === libraryURI
    )
      return true;

    if (
      programmingLanguage === "JSON" &&
      (archive === "ZoteroStyle" ||
        url === "https://github.com/MuiseDestiny/ZoteroStyle")
    )
      return true;

    if (
      shortTitle === "careertracker-readlog" &&
      ((archiveLocation && archiveLocation === libraryURI) ||
        programmingLanguage === "JSON" ||
        url === "https://github.com/etShaw-zh/zotero-career-tracker")
    )
      return true;

    // A title alone can also belong to a real bibliographic item.
    return (
      item.libraryID === 1 &&
      safeField(item, "title") === "Addon Item" &&
      ((!!item.key && item.key === Zotero.Prefs?.get("Zotero.AddonItem.key")) ||
        hasCitationKey(item, "AddonItem"))
    );
  } catch {
    return false;
  }
}

function isLegacyAddonReadingNote(noteItem: any, parent: any): boolean {
  if (
    !noteItem ||
    noteItem.itemType !== "note" ||
    !parent ||
    parent.itemType !== "computerProgram" ||
    parent.libraryID !== 1 ||
    safeField(parent, "title") !== "Addon Item"
  )
    return false;
  try {
    const raw = String(noteItem.getNote?.() || "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return /^[A-Z0-9]{8}\s+\{"readingTime"\s*:/.test(raw);
  } catch {
    return false;
  }
}

/** Descendant storage is identified by ancestry, never by note text. */
export async function isPluginDataItem(item: any): Promise<boolean> {
  const visited = new Set<number>();
  let current = item;
  let immediateParentChecked = false;
  while (current) {
    if (isPluginDataContainer(current)) return true;
    const parentID = current.parentID || current.parentItemID;
    if (!parentID || visited.has(parentID)) return false;
    visited.add(parentID);
    const parent = await Zotero.Items.getAsync(parentID);
    if (!parent || parent.libraryID !== item.libraryID) return false;
    await parent.loadAllData?.();
    if (!immediateParentChecked) {
      immediateParentChecked = true;
      if (isLegacyAddonReadingNote(item, parent)) return true;
    }
    current = parent;
  }
  return false;
}
