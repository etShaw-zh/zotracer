import type { ItemData } from "./types";

export const ignoredEvents = new Set([
  "download",
  "redraw",
  "refresh",
  "index",
]);
export function isIgnored(event: string, type: string) {
  return (
    ignoredEvents.has(event) ||
    (type === "tab" && ["add", "load"].includes(event))
  );
}
export function stableJSON(value: any): string {
  const normalize = (v: any): any => {
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .filter((k) => v[k] !== undefined)
          .map((k) => [k, normalize(v[k])]),
      );
    return v;
  };
  return JSON.stringify(normalize(value));
}
export function tagsJSON(tags: ItemData["tags"]) {
  return [
    ...new Map(
      (tags || []).map((t) => [t.tag, { tag: t.tag, type: t.type ?? 0 }]),
    ).values(),
  ].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}
/**
 * Bounded preview of a content body for list views.
 *
 * Zotero notes can open with a citation `<div data-citation-items="…">` whose
 * attribute alone runs to hundreds of kilobytes. A fixed window cut before the
 * first ">" contains no closing tag, so every text helper keeps the raw markup
 * and its percent-encoded payload. Starting the window after the leading tag
 * keeps the preview readable; callers still strip tags and decode entities.
 */
export function previewBody(column: string, limit: number) {
  return `substr(${column},CASE WHEN substr(${column},1,2) GLOB '<[a-zA-Z!/]' AND instr(${column},'>')>0 THEN instr(${column},'>')+1 ELSE 1 END,${limit})`;
}

export function timestampText(ms: number) {
  const d = new Date(ms),
    pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function identity(item: ItemData) {
  return `${item.libraryID === undefined ? "legacy:" + String(item.localID ?? "unknown") : "library:" + item.libraryID}:key:${item.key}`;
}
export function state(item: ItemData) {
  const {
    body,
    comment,
    color,
    annotationType,
    parentKey,
    title,
    tags,
    trashed,
    deleted,
    article,
    collectionIDs,
  } = item;
  return {
    color,
    annotationType,
    parentKey,
    title,
    tags: tags === undefined ? undefined : tagsJSON(tags),
    trashed,
    deleted,
    article,
    collectionIDs: collectionIDs?.slice().sort((a, b) => a - b),
  };
}
export const operationNames: Record<string, string> = {
  add: "created",
  modify: "updated",
  delete: "deleted",
  trash: "trashed",
  restore: "restored",
  select: "selected",
  open: "opened",
  close: "closed",
  pageChange: "page_changed",
  move: "moved",
  remove: "removed",
};

export function activityTypeFor(
  type: string,
  event: string,
  kind: string,
  d: Record<string, any>,
): string {
  let activityType = d.legacyActivityType || `${event}_${type}`;
  if (!d.legacyActivityType && type === "item" && kind === "annotation")
    activityType =
      event === "add"
        ? `${d.annotationType || "highlight"}_annotation`
        : `${event}_annotation`;
  if (!d.legacyActivityType && type === "item" && kind === "note")
    activityType = `${event}_note`;
  if (type === "chartero") activityType = "import_reading";
  if (!d.legacyActivityType && type === "item-tag")
    activityType = "modify_tags";
  if (!d.legacyActivityType && type === "collection-item")
    activityType = "modify_collections";
  return activityType;
}
