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
