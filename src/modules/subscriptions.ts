export interface SubscriptionMetadata {
  title: string;
  authors: string;
  journal: string;
  publicationDate: string;
  doi: string;
  url: string;
}
export interface SubscriptionSources {
  sources: {
    libraryId: number;
    name: string;
    url: string;
    updateFailed?: boolean;
  }[];
  issues: string[];
}
// Shared source metadata only. The caller chooses recorded activity or a feed scan.
export async function readSubscriptionSources(
  cancelled: () => boolean = () => false,
): Promise<SubscriptionSources> {
  const result: SubscriptionSources = { sources: [], issues: [] };
  const api = Zotero as any;
  try {
    const libraries = await api.Libraries.getAll();
    if (cancelled()) throw Error("Subscription metadata cancelled");
    let feeds: any[] = [];
    try {
      feeds = await api.Feeds.getAll();
    } catch (error) {
      if (cancelled()) throw error;
      result.issues.push(
        `Unable to read RSS source metadata: ${String(error)}`,
      );
    }
    if (cancelled()) throw Error("Subscription metadata cancelled");
    // Conflicting records for one library must not silently select the last
    // URL. Retain the authoritative library ID even without usable metadata.
    const metadata = new Map<
      number,
      { name: string; url: string; updateFailed: boolean } | null
    >();
    for (const feed of feeds) {
      try {
        const id = feed.libraryID;
        const url = String(feed.url || "");
        if (metadata.has(id) && metadata.get(id)?.url !== url) {
          metadata.set(id, null);
          continue;
        }
        // Keep the address even if a later native property is inaccessible.
        const record = { name: "", url, updateFailed: false };
        metadata.set(id, record);
        record.name = String(feed.name || "");
        record.updateFailed = !!feed.lastCheckError;
      } catch {
        result.issues.push("Unable to read RSS source metadata");
      }
    }
    const seen = new Set<number>();
    for (const library of libraries) {
      // The two native enumerations are not an atomic snapshot. A feed
      // without an authoritative library may have appeared during the read.
      const feed = metadata.get(library.libraryID);
      metadata.delete(library.libraryID);
      if (library.libraryType !== "feed" || seen.has(library.libraryID))
        continue;
      seen.add(library.libraryID);
      if (!feed)
        result.issues.push(
          `Unable to read RSS source metadata: ${library.libraryID}`,
        );
      result.sources.push({
        libraryId: library.libraryID,
        name: String(feed?.name || library.name || ""),
        url: String(feed?.url || ""),
        ...(feed?.updateFailed ? { updateFailed: true } : {}),
      });
    }
    if (metadata.size)
      result.issues.push("RSS sources changed while reading libraries");
  } catch (error) {
    if (cancelled()) throw error;
    result.issues.push(`Unable to enumerate RSS sources: ${String(error)}`);
  }
  return result;
}
