/** Instance-scoped adapter for Zotero 10's virtualized collection tree.
 * Keep private native hooks here so version compatibility has one boundary.
 */
import { createBrandOutlineIcon } from "./brandIcon";

export const READING_HISTORY_ID = "zotracer-reading-history";
const MARKER = "data-zotracer-reading-history";

type EntryOptions = {
  view: any;
  document: Document;
  container: HTMLElement;
  userLibraryID: number;
  Row: new (...args: any[]) => any;
  open: () => void;
  styleURL: string;
  /** Localized row name; English is only a fallback for callers without l10n. */
  label?: string;
  /** Localized tooltip for the action button. */
  tooltip?: string;
};

export function installReadingHistoryEntry(options: EntryOptions): () => void {
  const {
    view,
    document: doc,
    container,
    userLibraryID,
    Row,
    open,
    label = "Reading History",
    tooltip = "Open ZoTracer reading history",
  } = options;
  const required = [
    "_expandRow",
    "_addSortedRow",
    "renderItem",
    "isSelectable",
    "getIconName",
    "handleKeyDown",
    "_refreshRowMap",
    "_removeRow",
    "forceUpdate",
  ];
  if (
    !Array.isArray(view._rows) ||
    required.some((key) => typeof view[key] !== "function")
  ) {
    throw new Error("Unsupported Zotero collection tree API");
  }
  let active = true;
  const patches: { key: string; original: any; wrapper: any; own: boolean }[] =
    [];
  const isEntry = (row: any) => row?.id === READING_HISTORY_ID;
  function patch(key: string, factory: (original: any) => any) {
    const original = view[key],
      own = Object.prototype.hasOwnProperty.call(view, key),
      // React invokes some hooks as properties of its own props object.
      wrapper = factory(original).bind(view);
    patches.push({ key, original, wrapper, own });
    view[key] = wrapper;
  }
  function place(rows: any[]) {
    const recent = rows.findIndex(
      (row) =>
        row.type === "recentlyRead" && row.ref?.libraryID === userLibraryID,
    );
    if (recent < 0) return { added: 0, index: -1 };
    const existing = rows.findIndex(isEntry);
    if (existing === recent + 1) return { added: 0, index: existing };
    let entry;
    if (existing >= 0) entry = rows.splice(existing, 1)[0];
    else {
      entry = new Row(
        view,
        "zotracer-history",
        { libraryID: userLibraryID, name: label },
        rows[recent].level,
        false,
      );
      Object.defineProperty(entry, "id", { get: () => READING_HISTORY_ID });
      // Zotero's native insertion scanner skips leading virtual rows using
      // this predicate. Keep our action ahead of collections AND searches.
      // It remains non-selectable and never supplies Recently Read results.
      entry.isRecentlyRead = () => true;
    }
    const anchor = rows.findIndex(
      (row) =>
        row.type === "recentlyRead" && row.ref?.libraryID === userLibraryID,
    );
    entry.level = rows[anchor].level;
    rows.splice(anchor + 1, 0, entry);
    return { added: existing < 0 ? 1 : 0, index: anchor + 1 };
  }
  const style = doc.createElementNS("http://www.w3.org/1999/xhtml", "link");
  style.setAttribute("rel", "stylesheet");
  style.setAttribute("href", options.styleURL);
  doc.documentElement.append(style);
  patch(
    "_expandRow",
    (original) =>
      async function (this: any, rows: any[], index: number, ...args: any[]) {
        const target = rows[index];
        const count = await original.call(this, rows, index, ...args);
        if (
          !active ||
          !target?.isLibrary(true) ||
          target.ref.libraryID !== userLibraryID ||
          typeof count !== "number" ||
          count <= 0
        )
          return count;
        return count + place(rows).added;
      },
  );
  patch(
    "_addSortedRow",
    (original) =>
      async function (this: any, ...args: any[]) {
        const at = await original.apply(this, args);
        if (!active || at === false || !Number.isInteger(at)) return at;
        const inserted = this._rows[at];
        place(this._rows);
        this._refreshRowMap();
        return this._rows.indexOf(inserted);
      },
  );
  patch(
    "isSelectable",
    (original) =>
      function (this: any, index: number, ...args: any[]) {
        return active && isEntry(this.getRow(index))
          ? false
          : original.call(this, index, ...args);
      },
  );
  patch(
    "getIconName",
    (original) =>
      function (this: any, index: number, ...args: any[]) {
        return active && isEntry(this.getRow(index))
          ? "recent"
          : original.call(this, index, ...args);
      },
  );
  patch(
    "renderItem",
    (original) =>
      function (this: any, index: number, ...args: any[]) {
        const node = original.call(this, index, ...args);
        if (!node) return node;
        if (!active || !isEntry(this.getRow(index))) {
          node.removeAttribute(MARKER);
          node.classList.remove("zotracer-history-row");
          return node;
        }
        const cell = node.querySelector(".cell");
        if (!cell) return node;
        const icon =
          typeof cell.querySelector === "function"
            ? (cell.querySelector(".cell-icon, .icon") as HTMLElement | null)
            : null;
        if (icon) {
          icon.classList.add("zotracer-history-icon");
          icon.style.setProperty("background-image", "none", "important");
          icon.style.setProperty(
            "background-color",
            "transparent",
            "important",
          );
          icon.style.setProperty("mask", "none", "important");
          icon.style.setProperty("-webkit-mask", "none", "important");
          icon.replaceChildren(
            createBrandOutlineIcon(doc, "zotracer-brand-icon"),
          );
        }
        const button = doc.createElementNS(
          "http://www.w3.org/1999/xhtml",
          "button",
        );
        button.className = cell.className + " zotracer-history-action";
        button.style.cssText = cell.style.cssText;
        button.setAttribute("type", "button");
        button.draggable = false;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-haspopup", "dialog");
        button.title = tooltip;
        while (cell.firstChild) button.append(cell.firstChild);
        node.replaceChildren(button);
        node.setAttribute(MARKER, "true");
        node.classList.add("zotracer-history-row");
        node.draggable = false;
        return node;
      },
  );
  function focusEntry() {
    const index = view._rows.findIndex(isEntry);
    if (index < 0) return false;
    view.ensureRowIsVisible?.(index);
    const focus = () => {
      if (active)
        container
          .querySelector<HTMLButtonElement>(".zotracer-history-action")
          ?.focus();
    };
    if (container.querySelector(".zotracer-history-action")) focus();
    else if (doc.defaultView?.requestAnimationFrame)
      doc.defaultView.requestAnimationFrame(focus);
    else return false;
    return true;
  }
  patch(
    "handleKeyDown",
    (original) =>
      function (this: any, event: KeyboardEvent, ...args: any[]) {
        if (
          active &&
          !this._editing &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          this.selection.count === 1 &&
          ["ArrowDown", "ArrowUp"].includes(event.key)
        ) {
          const next =
            this.selection.focused + (event.key === "ArrowDown" ? 1 : -1);
          if (isEntry(this.getRow(next)) && focusEntry()) {
            event.preventDefault();
            return false;
          }
        }
        return original.call(this, event, ...args);
      },
  );
  function onEvent(event: Event) {
    const target = event.target as Element | null;
    if (!active || !target?.closest?.(`[${MARKER}]`)) return;
    event.stopPropagation();
    if (event.type === "keydown") {
      const key = (event as KeyboardEvent).key;
      if (["Enter", " "].includes(key)) {
        event.preventDefault();
        open();
      } else if (["ArrowUp", "ArrowDown"].includes(key)) {
        event.preventDefault();
        let index = view._rows.findIndex(isEntry);
        const delta = key === "ArrowDown" ? 1 : -1;
        do {
          index += delta;
        } while (
          index >= 0 &&
          index < view._rows.length &&
          !view.isSelectable(index)
        );
        if (index >= 0 && index < view._rows.length) {
          view.selection.select(index);
          view.tree.focus();
        }
      }
      return;
    }
    event.preventDefault();
    if (event.type === "mousedown" && (event as MouseEvent).button === 0)
      focusEntry();
    if (
      event.type === "click" &&
      (event as MouseEvent).button === 0 &&
      (event as MouseEvent).detail <= 1
    )
      open();
  }
  const events = [
    "mousedown",
    "mouseup",
    "click",
    "dblclick",
    "auxclick",
    "contextmenu",
    "dragstart",
    "dragover",
    "drop",
    "keydown",
    "keyup",
  ];
  for (const event of events) container.addEventListener(event, onEvent, true);
  const initial = place(view._rows);
  if (initial.added) view.selection.adjustForRowInsertion(initial.index - 1, 1);
  view._refreshRowMap();
  view.forceUpdate(() => {
    if (active) view.tree?.invalidate();
  });
  return () => {
    if (!active) return;
    active = false;
    for (const event of events)
      container.removeEventListener(event, onEvent, true);
    for (let index = view._rows.length - 1; index >= 0; index--)
      if (isEntry(view._rows[index])) {
        if (view._uninitialized || !view.tree) view._rows.splice(index, 1);
        else view._removeRow(index);
      }
    for (const { key, original, wrapper, own } of patches.reverse())
      if (view[key] === wrapper) {
        if (own) view[key] = original;
        else delete view[key];
      }
    style.remove();
    if (!view._uninitialized && view.tree && !doc.defaultView?.closed) {
      view._refreshRowMap();
      view.forceUpdate(() => view.tree?.invalidate());
    }
  };
}
