/** Read current collection metadata without storing another historical snapshot. */
export async function readDashboardCollections(relations: any[]) {
  const collections: {
    id: number;
    libraryId: number;
    parentId: number | null;
    name: string;
    libraryName: string;
  }[] = [];
  const nativeLibraries = new Map<
    number,
    ReturnType<typeof Zotero.Libraries.getAll>[number]
  >();
  try {
    for (const library of Zotero.Libraries.getAll?.() || [])
      nativeLibraries.set(library.libraryID, library);
  } catch (error) {
    ztoolkit.log("[ZoTracer] Library metadata unavailable", error);
  }
  const libraryIDs = new Set<number>([
    ...[...nativeLibraries.values()]
      .filter((library) =>
        ["user", "group", "feed"].includes(library.libraryType),
      )
      .map((library) => library.libraryID),
    ...relations
      .map((row) => row.libraryId)
      .filter((id) => Number.isInteger(id) && id > 0),
  ]);
  const trackedLibraryIDs = new Set(relations.map((row) => row.libraryId));
  const libraries: {
    id: number;
    name: string;
    type: string;
    available: boolean;
  }[] = [];
  for (const libraryId of libraryIDs) {
    const native = nativeLibraries.get(libraryId);
    let libraryName = native?.name || `Library ${libraryId}`,
      available = Boolean(native);
    try {
      libraryName = Zotero.Libraries.getName(libraryId) || libraryName;
      available = true;
    } catch {
      /* Removed libraries retain a separate identity. */
    }
    let type = native?.libraryType;
    if (!type) {
      try {
        type = Zotero.Libraries.getType?.(libraryId);
      } catch {
        /* Do not infer Group from an unknown library. */
      }
    }
    libraries.push({
      id: libraryId,
      name: libraryName,
      type:
        type ||
        (libraryId === Zotero.Libraries.userLibraryID ? "user" : "library"),
      available,
    });
    if (!trackedLibraryIDs.has(libraryId) || type === "feed") continue;
    try {
      for (const collection of Zotero.Collections.getByLibrary(
        libraryId,
        true,
      )) {
        if (collection.deleted) continue;
        collections.push({
          id: collection.id,
          libraryId,
          parentId: collection.parentID || null,
          name: collection.name,
          libraryName,
        });
      }
    } catch (error) {
      ztoolkit.log(
        "[ZoTracer] Collection metadata unavailable",
        libraryId,
        error,
      );
    }
  }
  const feedIDs = new Set(
    libraries
      .filter((library) => library.type === "feed")
      .map((library) => library.id),
  );
  const ids = [
    ...new Set<number>(
      relations
        .filter((row) => !feedIDs.has(row.libraryId))
        .map((row) => row.articleId)
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ];
  const items = new Map<number, Zotero.Item>();
  for (let start = 0; start < ids.length; start += 200) {
    try {
      const loaded = (
        await Zotero.Items.getAsync(ids.slice(start, start + 200))
      ).filter(Boolean);
      await Zotero.Items.loadDataTypes(loaded, ["collections"]);
      for (const item of loaded) items.set(item.id, item);
    } catch (error) {
      ztoolkit.log("[ZoTracer] Collection membership unavailable", error);
    }
  }
  return {
    collections,
    libraries,
    relations: relations.map((row) => {
      const item = items.get(row.articleId);
      let collectionIDs: number[] | null = null;
      if (
        item &&
        item.libraryID === row.libraryId &&
        item.key === row.articleKey
      ) {
        try {
          collectionIDs = item
            .getCollections()
            .filter((id) => Number.isInteger(id) && id > 0);
        } catch (error) {
          ztoolkit.log("[ZoTracer] Collection membership unavailable", error);
        }
      }
      return { ...row, collectionIDs };
    }),
  };
}
