export interface SubscriptionMetadata {
  title: string;
  authors: string;
  journal: string;
  publicationDate: string;
  doi: string;
  url: string;
}
export interface SubscriptionSources {
  sources: { libraryId: number; name: string; url: string }[];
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
    const metadata = new Map<number, any>(
      feeds.map((feed: any) => [feed.libraryID, feed]),
    );
    for (const library of libraries) {
      if (library.libraryType !== "feed") continue;
      const feed = metadata.get(library.libraryID);
      if (!feed)
        result.issues.push(
          `Unable to read RSS source metadata: ${library.libraryID}`,
        );
      result.sources.push({
        libraryId: library.libraryID,
        name: String(feed?.name || library.name || ""),
        url: String(feed?.url || ""),
      });
    }
  } catch (error) {
    if (cancelled()) throw error;
    result.issues.push(`Unable to enumerate RSS sources: ${String(error)}`);
  }
  return result;
}
