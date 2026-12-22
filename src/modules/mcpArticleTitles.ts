type Article = {
  libraryId: number | null;
  articleKey?: string | null;
  itemKey?: string | null;
  articleId?: number | null;
  articleTitle?: string | null;
};
type Call = Article & {
  linkedArticles?: Article[];
};

// A paper can appear in a search before it has a ZoTracer snapshot. Look up
// missing display data outside the activity database queue, without creating
// human activity or retaining any metadata from the tool's response.
export async function withMcpArticleTitles<T extends Call>(
  rows: T[],
): Promise<T[]> {
  if (!Zotero.Items?.getIDFromLibraryAndKey) return rows;
  const missing = new Map<number, Article[]>();
  function collect(article: Article) {
    const key = article.articleKey ?? article.itemKey;
    if (
      !key ||
      !article.libraryId ||
      (article.articleId && article.articleTitle)
    )
      return;
    try {
      const id = Zotero.Items.getIDFromLibraryAndKey(article.libraryId, key);
      if (!id) return;
      const group = missing.get(id) ?? [];
      group.push(article);
      missing.set(id, group);
    } catch {
      // A library may have disappeared since the call was recorded.
    }
  }
  for (const row of rows) {
    // The direct AI projection also includes itemKey. Human rows do not.
    if (row.itemKey) collect(row);
    if (row.linkedArticles)
      for (const article of row.linkedArticles) collect(article);
  }
  const ids = [...missing.keys()];
  for (let i = 0; i < ids.length; i += 200) {
    try {
      const items = (await Zotero.Items.getAsync(ids.slice(i, i + 200))).filter(
        Boolean,
      );
      await Zotero.Items.loadDataTypes?.(items, ["itemData"]);
      for (const item of items) {
        if (item.deleted || item.isFeedItem || !item.isRegularItem()) continue;
        const title = item.getField("title") || item.getDisplayTitle?.();
        for (const ref of missing.get(item.id) || []) {
          if (
            item.libraryID !== ref.libraryId ||
            item.key !== (ref.articleKey ?? ref.itemKey)
          )
            continue;
          ref.articleId = item.id;
          if (title) ref.articleTitle = String(title);
        }
      }
    } catch {
      // Retain the stable key if a library is unavailable or being removed.
    }
  }
  return rows;
}
