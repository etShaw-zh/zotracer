import type {
  NavigationDocument,
  NavigationAnnotation,
  TitleGenerationResult,
} from "./researchNavigation";
import { createBrandOutlineIcon } from "./brandIcon";

export interface NavigationOptions {
  showUpdates?: () => void;
  pendingTitleCount?: () => Promise<number>;
  generateTitles?: (
    progress: (value: {
      done: number;
      total: number;
      generated: number;
    }) => void,
  ) => Promise<TitleGenerationResult>;
  getDocuments: () => Promise<NavigationDocument[]>;
  locate: (row: NavigationAnnotation) => Promise<void>;
  subscribe: (listener: () => void) => () => void;
  strings: Record<string, string>;
  read?: (key: string) => unknown;
  write?: (key: string, value: string) => void;
}
export function installNavigationView(
  doc: Document,
  host: Element,
  options: NavigationOptions,
) {
  const ns = "http://www.w3.org/1999/xhtml";
  const el = (tag: string, cls: string, text = "") => {
    const node = doc.createElementNS(ns, tag) as HTMLElement;
    node.className = cls;
    node.textContent = text;
    return node;
  };
  const t = (id: string) => options.strings[id] || id;
  const paths = {
    chevron: "M6 3.5 10.5 8 6 12.5",
    arrow: "M2 8h12M9 3l5 5-5 5",
    comment:
      "M3 2.5h10a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H7L3 14v-2.5A1.5 1.5 0 0 1 1.5 10V4A1.5 1.5 0 0 1 3 2.5Z",
  };
  const icon = (name: keyof typeof paths) => {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute(
      "class",
      "zotracer-nav-" + (name === "comment" ? "comment-icon" : name),
    );
    const size = name === "comment" ? "12" : "14";
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = doc.createElementNS(svgNS, "path");
    path.setAttribute("d", paths[name]);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  };
  const scope = el("select", "zotracer-nav-scope") as HTMLSelectElement;
  scope.setAttribute("aria-label", t("scope"));
  for (const value of ["open", "current"]) {
    const opt = el("option", "", t(value)) as HTMLOptionElement;
    opt.value = value;
    scope.append(opt);
  }
  const count = el("span", "zotracer-nav-count");
  const toolbar = el("div", "zotracer-nav-toolbar");
  toolbar.setAttribute("data-hidden", "true");
  toolbar.append(scope, count);
  const list = el("div", "zotracer-nav-list");
  const status = el("div", "zotracer-nav-message");
  status.setAttribute("role", "status");
  host.append(toolbar, list, status);
  let documents: NavigationDocument[] = [],
    disposed = false,
    loading = false,
    pending = false,
    signature = "",
    selected = "";
  const folds = new Map<number, boolean>(),
    expanded = new Set<string>();
  const rowKey = (row: NavigationAnnotation) => row.libraryId + ":" + row.key;
  const preview = (value: string) =>
    value
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  function renderEmpty(allLabel: string) {
    const filtered = documents.length > 0;
    const empty = el("div", "zotracer-nav-empty");
    const book = createBrandOutlineIcon(doc, "zotracer-nav-empty-icon");
    book.setAttribute("width", "28");
    book.setAttribute("height", "28");
    empty.append(
      book,
      el(
        "strong",
        "zotracer-nav-empty-title",
        t(filtered ? "noCurrent" : "empty"),
      ),
      el(
        "p",
        "zotracer-nav-empty-hint",
        t(filtered ? "noCurrentHint" : "emptyHint"),
      ),
    );
    if (filtered || options.showUpdates) {
      const action = el(
        "button",
        "zotracer-nav-empty-action",
        filtered ? allLabel : t("viewUpdates"),
      ) as HTMLButtonElement;
      action.type = "button";
      action.append(icon("arrow"));
      action.addEventListener("click", () => {
        if (!filtered) return options.showUpdates?.();
        scope.value = "open";
        render();
        scope.focus();
      });
      empty.append(action);
    }
    list.append(empty);
  }
  function render() {
    const old = list.scrollTop;
    const allLabel = t(
      documents.length && documents.every((d) => d.recent) ? "recent" : "open",
    );
    scope.options[0].textContent = allLabel;
    toolbar.setAttribute("data-hidden", String(!documents.length));
    const focus = (doc.activeElement as HTMLElement)?.getAttribute(
      "data-navigation-focus",
    );
    const rows =
      scope.value === "current"
        ? documents.filter((d) => d.current)
        : documents;
    list.replaceChildren();
    list.setAttribute("data-empty", String(!rows.length));
    if (!rows.length) {
      count.textContent = "";
      renderEmpty(allLabel);
      return;
    }
    count.textContent = t("counts")
      .replace("{documents}", String(rows.length))
      .replace(
        "{annotations}",
        String(rows.reduce((n, d) => n + d.annotations.length, 0)),
      );
    const active = rows.find((d) => d.current) || rows[0];
    for (const document of rows) {
      const group = el("details", "zotracer-nav-group") as HTMLDetailsElement;
      group.setAttribute("data-current", String(document.current));
      group.open = folds.get(document.id) ?? document === active;
      const heading = el("summary", "zotracer-nav-group-title");
      const titleText = document.title || t("untitled");
      const title = el("span", "zotracer-nav-document", titleText);
      title.title = titleText;
      heading.append(icon("chevron"), title);
      if (document.current)
        heading.append(el("span", "zotracer-nav-active", t("active")));
      heading.append(
        el("span", "zotracer-nav-count", String(document.annotations.length)),
      );
      group.append(heading);
      group.addEventListener("toggle", () => {
        folds.set(document.id, group.open);
      });
      if (!document.annotations.length)
        group.append(el("p", "zotracer-nav-message", t("noannotations")));
      for (const row of document.annotations) {
        const key = rowKey(row);
        const block = el("div", "zotracer-nav-annotation");
        block.setAttribute("data-selected", String(selected === key));
        block.style.setProperty(
          "--annotation-color",
          /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : "#b89d58",
        );
        const jump = el("button", "zotracer-nav-jump") as HTMLButtonElement;
        jump.type = "button";
        jump.setAttribute("data-navigation-focus", key);
        const head = el("span", "zotracer-nav-rowtitle");
        const text = row.text.trim();
        const comment = preview(row.comment);
        const ai = row.aiComment?.trim() || "";
        const sourceTitle =
          row.title.trim() || text || comment || ai || t("untitled");
        const shortTitle =
          !row.title && sourceTitle.length > 100
            ? sourceTitle.slice(0, 100) + "…"
            : sourceTitle;
        head.append(el("span", "zotracer-nav-shorttitle", shortTitle));
        if (row.page)
          head.append(el("span", "zotracer-nav-page", "p." + row.page));
        jump.append(head);
        // A quote or comment used in place of a title should appear only once.
        const excerpt = [ai, comment, text].find(
          (value) => value && value !== sourceTitle,
        );
        if (excerpt) {
          const line = el("span", "zotracer-nav-excerpt");
          const kind =
            excerpt === ai ? "ai" : excerpt === comment ? "comment" : "text";
          line.setAttribute("data-kind", kind);
          if (kind === "comment") {
            line.title = t("comment");
            line.append(icon("comment"), el("span", "", excerpt));
          } else line.textContent = kind === "ai" ? "AI · " + excerpt : excerpt;
          jump.append(line);
        }
        jump.title = t("locate") + "\n" + shortTitle;
        jump.addEventListener("click", () => {
          selected = key;
          status.textContent = "";
          render();
          void options.locate(row).catch(() => {
            if (!disposed) status.textContent = t("unavailable");
          });
        });
        block.append(jump);
        group.append(block);
        if (!text && !comment && !ai) continue;
        const more = el("button", "zotracer-nav-expand") as HTMLButtonElement;
        more.type = "button";
        more.append(icon("chevron"));
        more.title = t("preview");
        more.setAttribute("aria-label", t("preview"));
        more.setAttribute("aria-expanded", String(expanded.has(key)));
        more.setAttribute("data-navigation-focus", key + ":preview");
        more.addEventListener("click", () => {
          if (expanded.has(key)) expanded.delete(key);
          else expanded.add(key);
          render();
        });
        block.append(more);
        if (expanded.has(key)) {
          const full = el("div", "zotracer-nav-preview");
          for (const [kind, label, value] of [
            ["text", t("text"), text],
            ["comment", t("comment"), comment],
            ["ai", "AI · " + t("comment"), ai],
          ]) {
            if (!value) continue;
            const heading = el("small", "", label);
            heading.setAttribute("data-kind", kind);
            full.append(heading, el("p", "", value));
          }
          group.append(full);
        }
      }
      list.append(group);
    }
    list.scrollTop = old;
    if (focus)
      for (const node of Array.from(
        list.querySelectorAll("[data-navigation-focus]"),
      ) as HTMLElement[])
        if (node.getAttribute("data-navigation-focus") === focus)
          node.focus({ preventScroll: true });
  }
  scope.value = "open";
  scope.addEventListener("change", render);
  async function refresh() {
    if (disposed) return;
    if (loading) {
      pending = true;
      return;
    }
    loading = true;
    try {
      const next = await options.getDocuments();
      if (disposed) return;
      const nextSignature = JSON.stringify(next);
      if (nextSignature !== signature) {
        documents = next;
        status.textContent = "";
        render();
        signature = nextSignature;
      }
    } catch {
      signature = "";
      if (!disposed) status.textContent = t("failed");
    } finally {
      loading = false;
      if (pending && !disposed) {
        pending = false;
        void refresh();
      }
    }
  }
  status.textContent = t("loading");
  return {
    refresh,
    dispose() {
      disposed = true;
      host.replaceChildren();
    },
  };
}
