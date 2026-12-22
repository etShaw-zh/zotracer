import { bindToolList } from "./tool-list.mjs";

// Both tools use the same page lifecycle, with independent filters and rows.
export function attach(ui, zotero, win) {
  const pages = new Map();
  let current;
  ui.toolTab = () => current?.tab();
  ui.activateTools = (view) => {
    current?.leave();
    current = undefined;
    if (view !== "skills" && view !== "connectors") return;
    if (!pages.has(view))
      pages.set(view, bindToolList(ui, zotero?.ZoTracer?.Tools, view));
    current = pages.get(view);
    return current.enter();
  };
  win.addEventListener("unload", () => current?.leave(), { once: true });
}

export default { attach };
