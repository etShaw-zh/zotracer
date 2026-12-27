import type { StatusUpdate, StatusWidgetOptions } from "./statusWidget";

const PAGE_SIZE = 25;
const paths = {
  badge: "M8 13l-2 8 6-3 6 3-2-8M19 9a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  report: "M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 17v-3m4 3v-6m4 6v-4",
  radar: "M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5m0 5 8-8",
  rediscover: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l3 2",
  system: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.5",
  sparkle:
    "M10 3c.9 6.5 2.5 8.1 9 9-6.5.9-8.1 2.5-9 9-.9-6.5-2.5-8.1-9-9 6.5-.9 8.1-2.5 9-9Zm9-1v6m-3-3h6",
  close: "M6 6l12 12M6 18 18 6",
};

export function statusIcon(doc: Document, name: keyof typeof paths) {
  const ns = "http://www.w3.org/2000/svg";
  const icon = doc.createElementNS(ns, "svg");
  for (const [key, value] of Object.entries({
    viewBox: "0 0 24 24",
    width: "16",
    height: "16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    icon.setAttribute(key, value);
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", paths[name]);
  icon.append(path);
  return icon;
}

/** The inbox keeps its own query and scroll state across sidebar tab changes. */
export function installStatusInbox(
  options: StatusWidgetOptions,
  onUnread: (count: number) => void,
) {
  const { doc, getUpdates, openUpdate, dismissUpdate, markAllUpdatesRead } =
    options;
  const copy = options.strings.updates;
  const text = (key: string, fallback: string) =>
    options.navigation?.strings[key] || fallback;
  function element(tag: string, name: string, label = "") {
    const node = doc.createElementNS(
      "http://www.w3.org/1999/xhtml",
      tag,
    ) as HTMLElement;
    node.setAttribute("class", "zotracer-" + name);
    if (label) node.textContent = label;
    if (tag === "button") node.setAttribute("type", "button");
    return node;
  }
  function hide(node: Element, value: boolean) {
    node.setAttribute("data-hidden", String(value));
  }
  const section = element("div", "panel-block zotracer-panel-updates");
  const head = element("div", "panel-head");
  const filter = element(
    "button",
    "updates-filter",
    text("unreadOnly", "Unread only"),
  );
  filter.setAttribute("aria-pressed", "false");
  const mark = element("button", "updates-mark-all", copy?.markAll);
  hide(mark, true);
  head.append(filter, mark);
  const error = element("div", "updates-error");
  error.setAttribute("role", "status");
  hide(error, true);
  const retry = element("button", "updates-retry", text("retry", "Retry"));
  error.append(
    element(
      "span",
      "updates-error-text",
      text("updatesFailed", "Could not refresh updates."),
    ),
    retry,
  );
  const empty = element("div", "updates-empty");
  const emptyTitle = element("span", "updates-empty-title");
  empty.append(emptyTitle);
  hide(empty, true);
  const list = element("div", "updates-list");
  const more = element(
    "button",
    "updates-more",
    text("moreUpdates", "Load more"),
  );
  section.append(head, error, list, empty);

  let unreadOnly = false,
    limit = PAGE_SIZE,
    request = 0,
    disposed = false;
  let unavailableReview: string | undefined;
  let rendered = "";

  function updateRow(item: StatusUpdate) {
    const row = element("button", "update");
    row.setAttribute("data-unread", String(item.unread));
    row.setAttribute("data-kind", item.kind);
    row.setAttribute("data-update-id", item.id);
    const kind = element("span", "update-kind");
    const kindLabel = copy?.kinds[item.kind] || item.kind;
    kind.setAttribute("role", "img");
    kind.setAttribute("aria-label", kindLabel);
    kind.setAttribute("title", kindLabel);
    kind.append(statusIcon(doc, item.kind));
    const content = element("span", "update-content");
    const heading = element("span", "update-heading");
    const title = element("span", "update-title", item.title);
    title.setAttribute("title", item.title);
    heading.append(title, element("span", "update-time", item.time));
    const summary = element("span", "update-summary");
    if (unavailableReview === item.id) {
      summary.setAttribute("role", "alert");
      summary.textContent = text(
        "reviewUnavailable",
        "Could not open this item.",
      );
    } else {
      const count = item.recommendationCount;
      const index = count ? item.summary.indexOf(count) : -1;
      if (count && index >= 0) {
        summary.append(
          element("span", "update-prefix", item.summary.slice(0, index)),
          element("strong", "update-number", count),
          element(
            "span",
            "update-suffix",
            item.summary.slice(index + count.length),
          ),
        );
      } else summary.textContent = item.summary;
      if (item.summary) summary.setAttribute("title", item.summary);
    }
    content.append(heading, summary);
    const dot = element("span", "update-dot");
    dot.setAttribute("aria-hidden", "true");
    hide(dot, !item.unread);
    row.append(kind, content, dot);
    row.addEventListener("click", () => {
      unavailableReview = undefined;
      void Promise.resolve(openUpdate?.(item))
        .catch(() => {
          if (item.kind === "rediscover") unavailableReview = item.id;
        })
        .finally(() => refresh());
    });

    if (!dismissUpdate || item.kind !== "rediscover" || !copy?.dismiss)
      return row;
    const wrap = element("div", "update-row");
    const dismiss = element("button", "update-dismiss");
    dismiss.setAttribute("aria-label", copy.dismiss);
    dismiss.setAttribute("title", copy.dismiss);
    dismiss.append(statusIcon(doc, "close"));
    dismiss.addEventListener("click", async () => {
      dismiss.setAttribute("disabled", "true");
      try {
        await dismissUpdate(item);
      } catch {
        dismiss.removeAttribute("disabled");
      }
      await refresh();
    });
    wrap.append(row, dismiss);
    return wrap;
  }

  async function refresh(nextFilter = unreadOnly, nextLimit = limit) {
    if (!getUpdates || !copy || disposed) return;
    const version = ++request;
    list.setAttribute("aria-busy", "true");
    try {
      const result = await getUpdates({
        unreadOnly: nextFilter,
        limit: nextLimit,
      });
      if (disposed || version !== request) return;
      if (nextLimit === 0) {
        onUnread(result.unread);
        return;
      }
      const reset = unreadOnly !== nextFilter;
      unreadOnly = nextFilter;
      limit = nextLimit;
      const unread = result.unread;
      onUnread(unread);
      hide(error, true);
      filter.setAttribute("aria-pressed", String(unreadOnly));
      hide(mark, unread <= 0);
      const signature = JSON.stringify([
        result.items,
        result.hasMore,
        unreadOnly,
        unavailableReview,
      ]);
      // A focus/clock tick should not rebuild the list or steal keyboard focus.
      if (signature === rendered) return;
      const prior = reset ? 0 : list.scrollTop;
      const focused = doc.activeElement?.getAttribute("data-update-id");
      const loadMoreFocused = doc.activeElement === more;
      const oldSize = list.querySelectorAll?.(".zotracer-update").length || 0;
      let restoreFocus: HTMLElement | undefined;
      let lastDay = "";
      const rows: HTMLElement[] = [];
      for (const [index, item] of result.items.entries()) {
        if (item.day && item.day !== lastDay) {
          rows.push(element("div", "update-day", item.day));
          lastDay = item.day;
        }
        const row = updateRow(item);
        if (focused === item.id || (loadMoreFocused && index === oldSize)) {
          restoreFocus = row.querySelector?.("button") ?? row;
        }
        rows.push(row);
      }
      if (result.hasMore) rows.push(more);
      list.replaceChildren(...rows);
      list.scrollTop = prior;
      if (restoreFocus) restoreFocus.focus({ preventScroll: !loadMoreFocused });
      else if (focused || loadMoreFocused)
        filter.focus({ preventScroll: true });
      hide(list, !result.items.length);
      hide(empty, !!result.items.length);
      emptyTitle.textContent = unreadOnly
        ? text("noUnread", "No unread updates")
        : copy.emptyTitle;
      rendered = signature;
    } catch (err) {
      if (disposed || version !== request) return;
      ztoolkit.log("[ZoTracer] Unable to load updates", err);
      hide(error, false);
      hide(empty, true);
      rendered = "";
    } finally {
      if (!disposed && version === request)
        list.setAttribute("aria-busy", "false");
    }
  }
  filter.addEventListener("click", () => void refresh(!unreadOnly, PAGE_SIZE));
  retry.addEventListener("click", () => void refresh());
  more.addEventListener(
    "click",
    () => void refresh(unreadOnly, limit + PAGE_SIZE),
  );
  mark.addEventListener("click", async () => {
    if (!markAllUpdatesRead) return;
    mark.setAttribute("disabled", "true");
    try {
      await markAllUpdatesRead();
    } catch {
      // Reconcile with storage even when only some messages were marked.
    } finally {
      mark.removeAttribute("disabled");
    }
    await refresh();
  });
  return {
    section,
    refresh,
    refreshCount: () => refresh(false, 0),
    dispose() {
      disposed = true;
    },
  };
}
