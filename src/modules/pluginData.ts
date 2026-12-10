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

function isAddonItemParent(parent: any): boolean {
  return (
    !!parent &&
    parent.itemType === "computerProgram" &&
    parent.libraryID === 1 &&
    safeField(parent, "title") === "Addon Item"
  );
}

function hasLegacyReadingNoteBody(noteItem: any): boolean {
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

function isLegacyAddonReadingNote(noteItem: any, parent: any): boolean {
  if (!noteItem || noteItem.itemType !== "note" || !isAddonItemParent(parent))
    return false;
  return hasLegacyReadingNoteBody(noteItem);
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

/**
 * Ancestry verdicts stay stable while one read-only scan runs, so a scan can
 * reuse them instead of reloading the same attachment and article for every
 * annotation. Live notification paths keep using the uncached check above.
 */
export function createPluginDataClassifier(limit = 500) {
  const verdicts = new Map<
    number,
    { libraryID: any; verdict: boolean; isAddonItem: boolean }
  >();

  const readCached = (parentID: number, libraryID: any) => {
    const cached = verdicts.get(parentID);
    if (!cached || cached.libraryID !== libraryID) return undefined;
    verdicts.delete(parentID);
    verdicts.set(parentID, cached);
    return cached;
  };

  const remember = (
    parentID: number,
    entry: { libraryID: any; verdict: boolean; isAddonItem: boolean },
  ) => {
    if (verdicts.has(parentID)) verdicts.delete(parentID);
    else if (verdicts.size >= limit) {
      const oldest = verdicts.keys().next().value;
      if (oldest !== undefined) verdicts.delete(oldest);
    }
    verdicts.set(parentID, entry);
  };

  const chain = async (
    item: any,
    libraryID: any,
    visited: Set<number>,
  ): Promise<boolean> => {
    if (isPluginDataContainer(item)) return true;
    const parentID = item.parentID || item.parentItemID;
    if (!parentID || visited.has(parentID)) return false;
    visited.add(parentID);
    const cached = readCached(parentID, libraryID);
    if (cached) return cached.verdict;
    const parent = await Zotero.Items.getAsync(parentID);
    if (!parent || parent.libraryID !== libraryID) return false;
    await parent.loadAllData?.();
    const verdict = await chain(parent, libraryID, visited);
    remember(parentID, {
      libraryID: parent.libraryID,
      verdict,
      isAddonItem: isAddonItemParent(parent),
    });
    return verdict;
  };

  return async function isPluginDataItemCached(item: any): Promise<boolean> {
    if (!item) return false;
    if (isPluginDataContainer(item)) return true;
    const parentID = item.parentID || item.parentItemID;
    if (!parentID) return false;
    const cached = readCached(parentID, item.libraryID);
    if (cached) {
      if (
        item.itemType === "note" &&
        cached.isAddonItem &&
        hasLegacyReadingNoteBody(item)
      )
        return true;
      return cached.verdict;
    }
    const parent = await Zotero.Items.getAsync(parentID);
    if (!parent || parent.libraryID !== item.libraryID) return false;
    await parent.loadAllData?.();
    const isAddonItem = isAddonItemParent(parent);
    const verdict = await chain(parent, item.libraryID, new Set([parentID]));
    remember(parentID, {
      libraryID: parent.libraryID,
      verdict,
      isAddonItem,
    });
    if (
      item.itemType === "note" &&
      isAddonItem &&
      hasLegacyReadingNoteBody(item)
    )
      return true;
    return verdict;
  };
}
