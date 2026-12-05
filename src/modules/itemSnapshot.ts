import type { ItemData } from "./db/types";
export function snapshotItem(item: any, includeText: boolean): ItemData {
  const field = (name: string): string => item.getField(name) || "";
  const type = item.itemType;
  const data: ItemData = {
    key: item.key,
    libraryID: item.libraryID,
    localID: item.id,
    itemType: type,
    title: field("title"),
    tags: item.getTags?.(),
    collectionIDs: item.getCollections?.(),
    trashed: !!item.deleted,
    deleted: false,
  };
  if (type === "annotation") {
    data.color = item.annotationColor;
    data.annotationType = item.annotationType;
    if (includeText) {
      data.body = item.annotationText ?? "";
      data.comment = item.annotationComment ?? "";
    }
  } else if (type === "note" && includeText) data.body = item.getNote();
  else if (!["attachment", "note", "annotation"].includes(type)) {
    const name = field("publicationTitle");
    data.article = {
      doi: field("DOI"),
      publicationDate: field("date"),
      volume: field("volume"),
      issue: field("issue"),
      pages: field("pages"),
      journal: name
        ? {
            name,
            abbreviation: field("journalAbbreviation"),
            issn: field("ISSN") || undefined,
          }
        : null,
      creators: (item.getCreatorsJSON?.() || item.getCreators?.())?.map(
        (c: any) => ({
          firstName: c.firstName,
          lastName: c.lastName,
          name: c.name,
          fieldMode: c.fieldMode,
          creatorType:
            c.creatorType ||
            (c.creatorTypeID !== undefined
              ? Zotero.CreatorTypes.getName(c.creatorTypeID)
              : "author"),
          creatorID: c.creatorID,
        }),
      ),
    };
  }
  return data;
}
