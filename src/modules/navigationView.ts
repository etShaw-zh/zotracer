import type {
  NavigationDocument,
  NavigationAnnotation,
  TitleGenerationResult,
} from "./researchNavigation";
export interface NavigationOptions {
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
  const scope = el("select", "zotracer-nav-scope") as HTMLSelectElement;
  scope.setAttribute("aria-label", t("scope"));
  for (const value of ["open", "current"]) {
    const opt = el("option", "", t(value)) as HTMLOptionElement;
    opt.value = value;
    scope.append(opt);
  }
  const count = el("span", "zotracer-nav-count");
  const toolbar = el("div", "zotracer-nav-toolbar");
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
  function render() {
    const old = list.scrollTop;
    (scope.options[0] as HTMLOptionElement).textContent = t(
      documents.length && documents.every((d) => d.recent) ? "recent" : "open",
    );
    const focus = (doc.activeElement as HTMLElement)?.getAttribute(
      "data-navigation-focus",
    );
    const rows =
      scope.value === "current"
        ? documents.filter((d) => d.current)
        : documents;
    count.textContent = t("counts")
      .replace("{documents}", String(rows.length))
      .replace(
        "{annotations}",
        String(rows.reduce((n, d) => n + d.annotations.length, 0)),
      );
    list.replaceChildren();
    if (!rows.length) {
      list.append(el("p", "zotracer-nav-message", t("empty")));
      return;
    }
    for (const document of rows) {
      const group = el("details", "zotracer-nav-group") as HTMLDetailsElement;
      group.open =
        folds.get(document.id) ??
        (document.current ||
          (!rows.some((d) => d.current) && document.id === rows[0]?.id));
      const heading = el("summary", "zotracer-nav-group-title");
      heading.append(
        el("span", "zotracer-nav-document", document.title || t("untitled")),
        el(
          "span",
          "zotracer-nav-count",
          document.current ? t("active") : String(document.annotations.length),
        ),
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
        head.append(
          el(
            "span",
            "zotracer-nav-shorttitle",
            row.title ||
              preview(row.text || row.comment).slice(0, 60) ||
              t("untitled"),
          ),
          el("span", "zotracer-nav-page", row.page ? "p." + row.page : ""),
        );
        jump.append(
          head,
          el(
            "span",
            "zotracer-nav-excerpt",
            row.aiComment
              ? "AI · " + row.aiComment
              : row.comment
                ? "💬 " + preview(row.comment)
                : preview(row.text),
          ),
        );
        jump.title = t("locate");
        jump.addEventListener("click", () => {
          selected = key;
          status.textContent = "";
          render();
          void options.locate(row).catch(() => {
            if (!disposed) status.textContent = t("unavailable");
          });
        });
        const more = el(
          "button",
          "zotracer-nav-expand",
          expanded.has(key) ? "⌃" : "⌄",
        ) as HTMLButtonElement;
        more.type = "button";
        more.setAttribute("aria-label", t("preview"));
        more.setAttribute("aria-expanded", String(expanded.has(key)));
        more.setAttribute("data-navigation-focus", key + ":preview");
        more.addEventListener("click", () => {
          if (expanded.has(key)) expanded.delete(key);
          else expanded.add(key);
          render();
        });
        block.append(jump, more);
        group.append(block);
        if (expanded.has(key)) {
          const full = el("div", "zotracer-nav-preview");
          if (row.text)
            full.append(el("small", "", t("text")), el("p", "", row.text));
          if (row.comment)
            full.append(
              el("small", "", t("comment")),
              el("p", "", preview(row.comment)),
            );
          if (row.aiComment)
            full.append(
              el("small", "", "AI · " + t("comment")),
              el("p", "", row.aiComment),
            );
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
        signature = nextSignature;
        documents = next;
        status.textContent = "";
        render();
      }
    } catch {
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
