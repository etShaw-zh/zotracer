import {
  installSharedSidebar,
  type SharedSidebarOptions,
} from "./sharedSidebar";
import {
  installNavigationView,
  type NavigationOptions,
} from "./navigationView";
/**
 * Title-bar status pill: two stacked slots in Zotero's top-right toolbar.
 * Each slot shows a number above its metric name, the left slot is the
 * primary metric and the right one the secondary.
 *
 * Click to read research updates. Right-click to configure the two metrics.
 */

import type { ActivitySummary, MetricId } from "./activitySummary";
import type { ReportKind } from "./periodicReport";
import {
  METRIC_IDS,
  exactNumber,
  formatMetric,
  metricNumber,
} from "./activitySummary";
import { createBrandOutlineIcon } from "./brandIcon";

export const STATUS_WIDGET_ID = "zotracer-status-widget";
export const STATUS_WIDGET_PANEL_ID = "zotracer-status-panel";
export const STATUS_WIDGET_ENABLED_PREF = "statusWidget.enabled";
export const STATUS_WIDGET_PRIMARY_PREF = "statusWidget.primary";
export const STATUS_WIDGET_SECONDARY_PREF = "statusWidget.secondary";

const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";

/** The XUL popup members we use, kept out of the DOM typings. */
interface XulPopup extends Element {
  state?: string;
  openPopup?: (anchor: Element, position: string, x: number, y: number) => void;
  hidePopup?: () => void;
  openPopupAtScreen?: (x: number, y: number, parent: boolean) => void;
}

/** Refresh quickly while recovery is still filling the database. */
const RECOVERY_POLL_MS = 4_000;
/** The first background tick catches a recovery that started after mounting. */
const FIRST_TICK_MS = 5_000;

export type SlotId = "primary" | "secondary";
export type StatusUpdateKind =
  | "badge"
  | "report"
  | "radar"
  | "rediscover"
  | "system";

export interface StatusUpdate {
  id: string;
  kind: StatusUpdateKind;
  title: string;
  summary: string;
  time: string;
  unread: boolean;
  reportKind?: ReportKind;
  periodStart?: string;
  releaseVersion?: string;
  articleKey?: string;
  libraryID?: number;
  annotationKey?: string;
  legacyExcerpt?: string;
}

export interface StatusUpdateStrings {
  title: string;
  emptyTitle: string;
  markAll: string;
  /** Template containing {count}, used for the accessible label. */
  unread: string;
  settings: string;
  /** Accessible label for the action that hides a review for good. */
  dismiss: string;
  kinds: Record<StatusUpdateKind, string>;
}

export interface StatusSlots {
  primary: MetricId;
  /** null hides the right-hand slot and its divider. */
  secondary: MetricId | null;
}

export interface StatusPanelStrings {
  open: string;
}

export interface StatusWidgetStrings {
  label: string;
  /** Shown in place of the numbers while history recovery is still running. */
  preparing: string;
  metrics: Record<MetricId, string>;
  menuPrimary: string;
  menuSecondary: string;
  menuNone: string;
  menuOpen: string;
  panel: StatusPanelStrings;
  updates?: StatusUpdateStrings;
}

export interface StatusWidgetOptions {
  navigation?: NavigationOptions;
  sidebarHost?: Element;
  sharedSidebar?: SharedSidebarOptions;
  doc: Document;
  /** `#zotero-tabs-toolbar`, the container holding the sync button. */
  container: Element;
  /** Insert immediately before this node (the sync button) when possible. */
  anchor?: Element | null;
  getSummary: () => Promise<ActivitySummary>;
  /** Reports whether a recovery job is still writing activities. */
  getRecovery?: () => Promise<{ running: boolean }>;
  open: () => void;
  getUpdates?: () => Promise<{ items: StatusUpdate[]; unread: number }>;
  markAllUpdatesRead?: () => Promise<void>;
  openUpdate?: (update: StatusUpdate) => void | Promise<void>;
  /** Permanently hides a review; only offered for `rediscover` updates. */
  dismissUpdate?: (update: StatusUpdate) => void | Promise<void>;
  openSettings?: () => void;
  getSlots: () => StatusSlots;
  setSlot: (slot: SlotId, metric: MetricId | null) => void;
  subscribe?: (listener: () => void) => () => void;
  strings: StatusWidgetStrings;
  /** BCP 47 locale for number formatting; defaults to the app locale. */
  locale?: string;
  /** chrome:// URL of the widget stylesheet. */
  styleURL?: string;
  refreshIntervalMs?: number;
}

export interface StatusWidgetHandle {
  showNavigation?: () => void;
  refresh: () => Promise<void>;
  /** Repaint from the current preferences without another query. */
  render: () => void;
  dispose: () => void;
}

export function widgetValue(
  summary: ActivitySummary,
  metric: MetricId,
  locale?: string,
) {
  return formatMetric(summary, metric, locale);
}

export function metricCaption(strings: StatusWidgetStrings, metric: MetricId) {
  const label = strings.metrics;
  if (!label) return metric;
  switch (metric) {
    case "today":
      return label.today || metric;
    case "month":
      return label.month || metric;
    case "week":
      return label.week || metric;
    case "streak":
      return label.streak || metric;
    case "total":
      return label.total || metric;
    case "days":
      return label.days || metric;
  }
}

export function widgetTooltip(
  summary: ActivitySummary,
  slots: StatusSlots,
  strings: StatusWidgetStrings,
  locale?: string,
) {
  return [slots.primary, slots.secondary]
    .filter((metric): metric is MetricId => Boolean(metric))
    .map(
      (metric) =>
        // The pill is compact; the tooltip is where the exact figure lives.
        `${metricCaption(strings, metric)} ${exactNumber(metricNumber(summary, metric), locale)}`,
    )
    .join(" · ");
}

function create(
  doc: Document,
  namespace: string,
  name: string,
  attributes: Record<string, string> = {},
): Element {
  const element = doc.createElementNS(namespace, name);
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, value);
  return element;
}

interface MetricMenuItem {
  element: Element;
  slot: SlotId;
  metric: string;
}

function createMetricMenu(
  doc: Document,
  label: string,
  slot: SlotId,
  allowNone: boolean,
  strings: StatusWidgetStrings,
  items: MetricMenuItem[],
) {
  const menu = create(doc, XUL_NS, "menu", { label });
  const popup = create(doc, XUL_NS, "menupopup", { "data-slot-menu": slot });
  menu.append(popup);
  const add = (metric: string, text: string) => {
    const element = create(doc, XUL_NS, "menuitem", {
      type: "radio",
      "data-slot": slot,
      "data-metric": metric,
      label: text,
    });
    popup.append(element);
    items.push({ element, slot, metric });
  };
  for (const metric of METRIC_IDS) add(metric, metricCaption(strings, metric));
  if (allowNone) {
    popup.append(create(doc, XUL_NS, "menuseparator"));
    add("none", strings.menuNone);
  }
  return menu;
}

export function installStatusWidget(
  options: StatusWidgetOptions,
): StatusWidgetHandle {
  const {
    doc,
    navigation,
    sidebarHost,
    sharedSidebar,
    container,
    anchor,
    getSummary,
    getRecovery,
    open,
    getUpdates,
    markAllUpdatesRead,
    openUpdate,
    dismissUpdate,
    openSettings,
    getSlots,
    setSlot,
    subscribe,
    strings,
    locale,
    styleURL,
    refreshIntervalMs = 30_000,
  } = options;

  container.querySelector?.(`#${STATUS_WIDGET_ID}`)?.remove();
  doc.getElementById?.(STATUS_WIDGET_PANEL_ID)?.remove();

  const root = create(doc, XUL_NS, "hbox", {
    id: STATUS_WIDGET_ID,
    class: "zotracer-status",
    align: "center",
  });
  if (anchor?.parentNode === container) container.insertBefore(root, anchor);
  else container.append(root);

  const button = create(doc, HTML_NS, "button", {
    type: "button",
    class: "zotracer-status-button",
    "aria-controls": STATUS_WIDGET_PANEL_ID,
    "aria-expanded": "false",
  });

  const slot = (id: SlotId) => {
    const box = create(doc, HTML_NS, "span", {
      class: "zotracer-status-slot",
      "data-slot": id,
    });
    const value = create(doc, HTML_NS, "span", {
      class: "zotracer-status-value",
    });
    const label = create(doc, HTML_NS, "span", {
      class: "zotracer-status-label",
    });
    box.append(value, label);
    return { box, value, label };
  };
  const mark = create(doc, HTML_NS, "span", {
    class: "zotracer-status-mark",
    "aria-hidden": "true",
  });
  const primary = slot("primary");
  const secondary = slot("secondary");
  const divider = create(doc, HTML_NS, "span", {
    class: "zotracer-status-divider",
    "aria-hidden": "true",
  });
  const dot = create(doc, HTML_NS, "span", {
    class: "zotracer-status-dot",
    "aria-hidden": "true",
  });
  mark.append(createBrandOutlineIcon(doc, "zotracer-brand-icon"), dot);
  button.append(mark, primary.box, divider, secondary.box);

  const style = styleURL
    ? create(doc, HTML_NS, "link", { rel: "stylesheet", href: styleURL })
    : null;
  if (style) (doc.documentElement ?? root).append(style);

  const menu = create(doc, XUL_NS, "menupopup", {
    id: `${STATUS_WIDGET_ID}-menu`,
  }) as XulPopup;
  const metricItems: MetricMenuItem[] = [];
  menu.append(
    createMetricMenu(
      doc,
      strings.menuPrimary,
      "primary",
      false,
      strings,
      metricItems,
    ),
    createMetricMenu(
      doc,
      strings.menuSecondary,
      "secondary",
      true,
      strings,
      metricItems,
    ),
    create(doc, XUL_NS, "menuseparator"),
    create(doc, XUL_NS, "menuitem", {
      "data-action": "open",
      label: strings.menuOpen,
    }),
  );
  // Match the divider beside Zotero's List All Tabs button.
  const separator = create(doc, HTML_NS, "div", {
    class: "zotero-tb-separator",
    "aria-hidden": "true",
  });
  root.append(button, separator, menu);

  // ---------------------------------------------------------------- panel
  const panel = create(doc, HTML_NS, "aside", {
    id: STATUS_WIDGET_PANEL_ID,
    "data-hidden": "true",
    role: "complementary",
    "aria-label": strings.updates?.title ?? strings.label,
  }) as XulPopup;
  const body = create(doc, HTML_NS, "div", { class: "zotracer-panel" });

  const updatesSection = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-block zotracer-panel-updates",
  });
  const updatesHead = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-head",
  });
  const updatesTitle = create(doc, HTML_NS, "span", {
    class: "zotracer-panel-kicker",
  });
  const updatesMarkAll = create(doc, HTML_NS, "button", {
    type: "button",
    class: "zotracer-updates-mark-all",
  });
  updatesHead.append(updatesTitle, updatesMarkAll);

  const updatesList = create(doc, HTML_NS, "div", {
    class: "zotracer-updates-list",
  });
  const updatesEmpty = create(doc, HTML_NS, "div", {
    class: "zotracer-updates-empty",
  });
  const updatesEmptyTitle = create(doc, HTML_NS, "span", {
    class: "zotracer-updates-empty-title",
  });
  updatesEmpty.append(updatesEmptyTitle);
  updatesSection.append(updatesHead, updatesList, updatesEmpty);

  function panelIcon(name: "dashboard" | "settings") {
    const svg = create(doc, SVG_NS, "svg", {
      class: "zotracer-panel-icon",
      viewBox: "0 0 16 16",
      "aria-hidden": "true",
    });
    if (name === "dashboard") {
      svg.append(
        create(doc, SVG_NS, "path", {
          d: "M2 2.5h5v5H2zM9 2.5h5v5H9zM2 9h5v5H2zM9 9h5v5H9z",
          fill: "currentColor",
        }),
      );
      return svg;
    }
    for (const [y, x] of [
      [4, 6],
      [8, 10],
      [12, 4],
    ]) {
      svg.append(
        create(doc, SVG_NS, "line", {
          x1: "2",
          x2: "14",
          y1: String(y),
          y2: String(y),
          stroke: "currentColor",
          "stroke-width": "1.4",
          "stroke-linecap": "round",
        }),
        create(doc, SVG_NS, "circle", {
          cx: String(x),
          cy: String(y),
          r: "1.8",
          fill: "currentColor",
        }),
      );
    }
    return svg;
  }

  const footer = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-footer",
  });
  const openButton = create(doc, HTML_NS, "button", {
    type: "button",
    class: "zotracer-panel-open",
  });
  const openText = create(doc, HTML_NS, "span", {});
  openText.textContent = strings.panel.open;
  openButton.append(panelIcon("dashboard"), openText);
  const settingsButton = create(doc, HTML_NS, "button", {
    type: "button",
    class: "zotracer-panel-settings",
  });
  const settingsLabel = strings.updates?.settings || "Settings";
  settingsButton.setAttribute("aria-label", settingsLabel);
  settingsButton.setAttribute("title", settingsLabel);
  settingsButton.append(panelIcon("settings"));
  updatesHead.append(settingsButton);
  const generationStatus = create(doc, HTML_NS, "div", {
    class: "zotracer-nav-message",
    id: "zotracer-title-generation-result",
    role: "status",
  });
  if (navigation?.generateTitles) {
    const generate = create(doc, HTML_NS, "button", {
      type: "button",
      class: "zotracer-panel-generate",
    }) as HTMLButtonElement;
    const caption = navigation.strings.generate || "Generate titles";
    generate.textContent = caption;
    const message = (key: string, args: Record<string, unknown> = {}) =>
      (navigation.strings[key] || key).replace(
        /\{\s*\$?(\w+)\s*\}/g,
        (_, name) => String(args[name] ?? ""),
      );
    let running = false;
    generate.addEventListener("click", async () => {
      if (running) return;
      running = true;
      generate.disabled = true;
      generationStatus.textContent = message("generationPreparing");
      try {
        const result = await navigation.generateTitles!((value) => {
          if (!active) return;
          generationStatus.textContent = message("generationProgress", value);
        });
        if (!active) return;
        const key =
          result.status === "complete"
            ? "generationComplete"
            : result.status === "empty"
              ? "generationEmpty"
              : result.status === "configuration"
                ? "generationConfiguration"
                : result.status === "busy"
                  ? "generationBusy"
                  : result.status === "failed"
                    ? "generationFailed"
                    : "generationError";
        generationStatus.textContent = message(key, {
          count: result.generated,
          failed: result.failed,
        });
        if (result.reason) {
          const kind =
            result.reason === "output_limit"
              ? "Output"
              : ["invalid_response", "missing_titles"].includes(result.reason)
                ? "Response"
                : result.reason === "content_changed"
                  ? "Changed"
                  : /^http_\d{3}$/.test(result.reason)
                    ? "Http"
                    : "Connection";
          generationStatus.textContent +=
            " " +
            message("generationReason" + kind, {
              code: result.reason.slice(5),
            });
        }
        if (currentTab === "navigation") void navView?.refresh();
      } catch {
        if (active) generationStatus.textContent = message("generationError");
      } finally {
        running = false;
        if (active) generate.disabled = false;
      }
    });
    footer.append(generate);
  }
  footer.append(openButton);
  body.append(updatesSection, generationStatus, footer);
  panel.append(body);
  const mount = sidebarHost ?? doc.documentElement ?? root;
  mount.append(panel);
  const shared = sharedSidebar
    ? installSharedSidebar(panel, mount, sharedSidebar, () => closePanel(false))
    : undefined;
  panel.state = "closed";
  const text = (key: string, fallback: string) =>
    navigation?.strings[key] || fallback;
  const tabs = create(doc, HTML_NS, "div", {
    class: "zotracer-sidebar-tabs",
    role: "tablist",
  });
  const navTab = create(doc, HTML_NS, "button", {
    type: "button",
    role: "tab",
    id: "zotracer-nav-tab",
    "aria-controls": "zotracer-navigation",
  });
  const updatesTab = create(doc, HTML_NS, "button", {
    type: "button",
    role: "tab",
    id: "zotracer-updates-tab",
    "aria-controls": "zotracer-updates-section",
  });
  navTab.textContent = text("navigation", "Navigation");
  const close = create(doc, HTML_NS, "button", {
    type: "button",
    class: "zotracer-sidebar-close",
    "aria-label": text("close", "Close"),
  });
  close.textContent = "×";
  tabs.append(navTab, updatesTab);
  tabs.append(close);
  const navigationHost = create(doc, HTML_NS, "div", {
    id: "zotracer-navigation",
    class: "zotracer-navigation",
    role: "tabpanel",
    "aria-labelledby": "zotracer-nav-tab",
  });
  updatesSection.setAttribute("id", "zotracer-updates-section");
  updatesSection.setAttribute("role", "tabpanel");
  updatesSection.setAttribute("aria-labelledby", "zotracer-updates-tab");
  body.insertBefore(tabs, updatesSection);
  body.insertBefore(navigationHost, updatesSection);
  const navView = navigation
    ? installNavigationView(doc, navigationHost, navigation)
    : undefined;
  let currentTab =
    navigation?.read?.("tab") === "updates" || !navigation
      ? "updates"
      : "navigation";
  function setTab(value: string) {
    currentTab = value;
    navTab.setAttribute("aria-selected", String(value === "navigation"));
    updatesTab.setAttribute("aria-selected", String(value === "updates"));
    navTab.setAttribute("tabindex", value === "navigation" ? "0" : "-1");
    updatesTab.setAttribute("tabindex", value === "updates" ? "0" : "-1");
    navigationHost.setAttribute("data-hidden", String(value !== "navigation"));
    updatesSection.setAttribute("data-hidden", String(value !== "updates"));
    navigation?.write?.("tab", value);
    if (value === "navigation" && panel.state === "open")
      void navView?.refresh();
  }
  navTab.addEventListener("click", () => setTab("navigation"));
  updatesTab.addEventListener("click", () => setTab("updates"));
  close.addEventListener("click", () => closePanel());
  tabs.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    event.preventDefault();
    setTab(
      key === "Home"
        ? "navigation"
        : key === "End"
          ? "updates"
          : currentTab === "navigation"
            ? "updates"
            : "navigation",
    );
    (
      (currentTab === "navigation" ? navTab : updatesTab) as HTMLElement
    ).focus?.();
  });
  setTab(currentTab);
  const resize = create(doc, HTML_NS, "div", {
    class: "zotracer-sidebar-resize",
    role: "separator",
    tabindex: "0",
    "aria-orientation": "vertical",
    "aria-label": text("resize", "Resize sidebar"),
  });
  panel.insertBefore(resize, body);
  let panelWidth = Math.max(
    280,
    Math.min(480, Number(navigation?.read?.("width")) || 340),
  );
  const setWidth = (width: number) => {
    panelWidth = Math.max(280, Math.min(480, width));
    (panel as HTMLElement).style?.setProperty("width", panelWidth + "px");
    shared?.resize(panelWidth);
    resize.setAttribute("aria-valuenow", String(panelWidth));
    navigation?.write?.("width", String(panelWidth));
  };
  resize.setAttribute("aria-valuemin", "280");
  resize.setAttribute("aria-valuemax", "480");
  setWidth(panelWidth);
  let dragging = false,
    startX = 0,
    startWidth = 0;
  const stopResize = () => {
    dragging = false;
    doc.defaultView?.removeEventListener("pointermove", onResize);
    doc.defaultView?.removeEventListener("pointerup", stopResize);
  };
  const onResize = (event: Event) => {
    if (dragging)
      setWidth(startWidth + startX - (event as PointerEvent).clientX);
  };
  resize.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    dragging = true;
    startX = (event as PointerEvent).clientX;
    startWidth = panelWidth;
    doc.defaultView?.addEventListener("pointermove", onResize);
    doc.defaultView?.addEventListener("pointerup", stopResize);
  });
  resize.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      setWidth(panelWidth + (key === "ArrowLeft" ? 20 : -20));
    }
  });
  const unsubscribeNavigation = navigation?.subscribe(() => {
    if (panel.state === "open" && shared) setWidth(shared.show(panelWidth));
    if (panel.state === "open" && currentTab === "navigation")
      void navView?.refresh();
  });

  let active = true;
  let summary: ActivitySummary | null = null;
  let updates: StatusUpdate[] = [];
  let unavailableReview: string | undefined;
  let unreadUpdates = 0;
  let failed = false;
  let recovering = false;
  let inflight: Promise<void> | null = null;
  let queued = false;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstTick = true;

  /** Zeroes would read as "no activity" while recovery is still scanning. */
  function preparing() {
    return !failed && recovering && (summary?.total ?? 0) === 0;
  }

  function setChecked() {
    const slots = getSlots();
    for (const item of metricItems) {
      const current =
        item.slot === "primary" ? slots.primary : (slots.secondary ?? "none");
      // Zotero 11 treats the presence of checked as true, even for "false".
      if (item.metric === current) item.element.setAttribute("checked", "true");
      else item.element.removeAttribute("checked");
    }
  }

  function renderSlot(
    target: { box: Element; value: Element; label: Element },
    metric: MetricId | null,
  ) {
    target.box.setAttribute("data-hidden", metric ? "false" : "true");
    if (!metric) {
      target.value.textContent = "";
      target.label.textContent = "";
      return;
    }
    target.value.textContent = preparing()
      ? "…"
      : summary
        ? widgetValue(summary, metric, locale)
        : "–";
    target.label.textContent = metricCaption(strings, metric);
  }

  function renderUpdates() {
    if (!strings.updates || !getUpdates) return;
    const copy = strings.updates;
    updatesTitle.textContent =
      copy.title +
      (unreadUpdates > 0 ? " · " + exactNumber(unreadUpdates, locale) : "");
    updatesList.setAttribute("data-hidden", String(!updates.length));
    updatesMarkAll.textContent = copy.markAll;
    updatesMarkAll.setAttribute(
      "data-hidden",
      unreadUpdates > 0 ? "false" : "true",
    );
    updatesList.replaceChildren();
    updatesEmpty.setAttribute("data-hidden", updates.length ? "true" : "false");
    if (!updates.length) {
      updatesEmptyTitle.textContent = copy.emptyTitle;
      return;
    }
    for (const update of updates) {
      const row = create(doc, HTML_NS, "button", {
        type: "button",
        class: "zotracer-update",
        "data-unread": update.unread ? "true" : "false",
        "data-kind": update.kind,
      });
      const kind = create(doc, HTML_NS, "span", {
        class: "zotracer-update-kind",
      });
      const kindLabel = copy.kinds[update.kind] || update.kind;
      kind.setAttribute("title", kindLabel);
      kind.setAttribute("role", "img");
      kind.setAttribute("aria-label", kindLabel);
      kind.textContent = {
        badge: "◇",
        report: "▤",
        radar: "◎",
        rediscover: "◷",
        system: "ⓘ",
      }[update.kind];
      const content = create(doc, HTML_NS, "span", {
        class: "zotracer-update-content",
      });
      const title = create(doc, HTML_NS, "span", {
        class: "zotracer-update-title",
      });
      title.textContent = update.title;
      const summary = create(doc, HTML_NS, "span", {
        class: "zotracer-update-summary",
      });
      if (unavailableReview === update.id) {
        summary.setAttribute("role", "alert");
        summary.textContent = text(
          "reviewUnavailable",
          "Could not open this item.",
        );
      } else summary.textContent = update.summary;
      const meta = create(doc, HTML_NS, "span", {
        class: "zotracer-update-time",
      });
      meta.textContent = update.time;
      content.append(title, summary, meta);
      const state = create(doc, HTML_NS, "span", {
        class: "zotracer-update-dot",
        "aria-hidden": "true",
      });
      state.setAttribute("data-hidden", update.unread ? "false" : "true");
      row.append(kind, content, state);
      row.addEventListener("click", () => {
        unavailableReview = undefined;
        void Promise.resolve(openUpdate?.(update))
          .catch(() => {
            if (update.kind === "rediscover") unavailableReview = update.id;
          })
          .finally(() => void loadUpdates());
      });
      if (!dismissUpdate || update.kind !== "rediscover" || !copy.dismiss) {
        updatesList.append(row);
        continue;
      }
      // A button cannot nest, so the dismiss action sits beside the row.
      const wrap = create(doc, HTML_NS, "div", {
        class: "zotracer-update-row",
      });
      const dismiss = create(doc, HTML_NS, "button", {
        type: "button",
        class: "zotracer-update-dismiss",
        "aria-label": copy.dismiss,
        title: copy.dismiss,
      });
      dismiss.textContent = "\u00d7";
      dismiss.addEventListener("click", () => {
        dismiss.setAttribute("disabled", "true");
        void Promise.resolve(dismissUpdate(update))
          .catch(() => {})
          .finally(() => void loadUpdates());
      });
      wrap.append(row, dismiss);
      updatesList.append(wrap);
    }
  }

  async function loadUpdates() {
    if (!getUpdates || !strings.updates) return;
    try {
      const next = await getUpdates();
      if (!active) return;
      updates = Array.isArray(next.items) ? next.items : [];
      unreadUpdates = Number(next.unread) || 0;
    } catch {
      if (!active) return;
      updates = [];
      unreadUpdates = 0;
    }
    renderPill();
    if (panel.state === "open") renderUpdates();
  }

  function renderPill() {
    updatesTab.textContent =
      (navigation?.strings.updates || strings.updates?.title || "Updates") +
      (unreadUpdates > 0 ? " · " + unreadUpdates : "");
    if (!active) return;
    const slots = getSlots();
    renderSlot(primary, slots.primary);
    renderSlot(secondary, slots.secondary);
    divider.setAttribute("data-hidden", slots.secondary ? "false" : "true");
    button.setAttribute("data-error", failed ? "true" : "false");
    const waiting = preparing();
    button.setAttribute("data-preparing", waiting ? "true" : "false");
    if (waiting) {
      button.setAttribute("title", strings.preparing);
      button.setAttribute(
        "aria-label",
        `${strings.label}: ${strings.preparing}`,
      );
    } else if (summary) {
      const tooltip = widgetTooltip(summary, slots, strings, locale);
      button.setAttribute("title", tooltip);
      button.setAttribute("aria-label", `${strings.label}: ${tooltip}`);
    }
    setChecked();
    dot.setAttribute("data-hidden", unreadUpdates > 0 ? "false" : "true");
    const showCount = unreadUpdates > 1;
    dot.setAttribute("data-count", showCount ? "true" : "false");
    dot.textContent = showCount
      ? unreadUpdates > 9
        ? "9+"
        : String(unreadUpdates)
      : "";
    if (unreadUpdates > 0 && strings.updates) {
      const unread = strings.updates.unread.replace(
        /\{\s*\$?count\s*\}/g,
        String(unreadUpdates),
      );
      const base = button.getAttribute("aria-label") || strings.label;
      button.setAttribute("aria-label", `${base}, ${unread}`);
      const title = button.getAttribute("title");
      if (title) button.setAttribute("title", `${title}, ${unread}`);
    }
  }

  function load(): Promise<void> {
    if (!active) return Promise.resolve();
    if (inflight) {
      queued = true;
      return inflight;
    }
    inflight = (async () => {
      try {
        const [next, recovery, nextUpdates] = await Promise.all([
          getSummary(),
          getRecovery ? getRecovery().catch(() => null) : null,
          getUpdates
            ? getUpdates().catch((error) => {
                ztoolkit.log("[ZoTracer] Unable to load updates", error);
                return { items: [], unread: 0 };
              })
            : Promise.resolve(null),
        ]);
        if (!active) return;
        summary = next;
        recovering = recovery?.running === true;
        if (nextUpdates) {
          updates = nextUpdates.items;
          unreadUpdates = nextUpdates.unread;
        }
        failed = false;
      } catch (error) {
        if (!active) return;
        failed = true;
        ztoolkit.log("[ZoTracer] Unable to refresh the status widget", error);
      }
      renderPill();
      if (panel.state === "open") {
        renderUpdates();
        if (currentTab === "navigation") void navView?.refresh();
      }
    })().finally(() => {
      inflight = null;
      if (queued && active) {
        queued = false;
        void load();
      }
    });
    return inflight;
  }

  async function showPanel(restoring = false) {
    if (!active) return;
    if (shared && !shared.claim(restoring)) {
      navigation?.write?.("open", "false");
      return;
    }
    if (shared) setWidth(shared.show(panelWidth));
    panel.state = "open";
    panel.setAttribute("data-hidden", "false");
    onPanelShown();
    navigation?.write?.("open", "true");
    renderUpdates();
    await Promise.all([
      loadUpdates(),
      currentTab === "navigation" ? navView?.refresh() : undefined,
    ]);
  }
  function closePanel(focus = true) {
    panel.state = "closed";
    panel.setAttribute("data-hidden", "true");
    onPanelHidden();
    stopResize();
    shared?.hide();
    navigation?.write?.("open", "false");
    if (focus) (button as HTMLElement).focus?.({ preventScroll: true });
  }
  function togglePanel() {
    if (panel.state === "open") closePanel();
    else void showPanel();
  }

  function schedule() {
    if (!active) return;
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      void load();
    }, 400);
  }

  const onButtonClick = (event?: Event) => {
    event?.preventDefault?.();
    togglePanel();
  };
  const onButtonKeyDown = (event: Event) => {
    const key = (event as KeyboardEvent).key;
    if (key === "Enter" || key === " ") {
      event.preventDefault?.();
      togglePanel();
    }
  };
  const onContextMenu = (event: Event) => {
    event.preventDefault();
    const pointer = event as MouseEvent;
    try {
      menu.openPopupAtScreen?.(pointer.screenX, pointer.screenY, true);
    } catch (error) {
      ztoolkit.log("[ZoTracer] Unable to open the status menu", error);
    }
  };
  const onMenuCommand = (event: Event) => {
    const target = event.target as Element | null;
    if (!target) return;
    if (target.getAttribute("data-action") === "open") {
      open();
      return;
    }
    const slotId = target.getAttribute("data-slot");
    if (slotId !== "primary" && slotId !== "secondary") return;
    const metric = target.getAttribute("data-metric");
    if (slotId === "primary" && metric && metric !== "none")
      setSlot("primary", metric as MetricId);
    if (slotId === "secondary")
      setSlot("secondary", metric === "none" ? null : (metric as MetricId));
    renderPill();
  };
  const onOpenClick = () => {
    open();
  };
  const onPanelShown = () => {
    button.setAttribute("aria-expanded", "true");
  };
  const onPanelHidden = () => {
    button.setAttribute("aria-expanded", "false");
  };

  const onMarkAllUpdates = async () => {
    if (!markAllUpdatesRead) return;
    updatesMarkAll.setAttribute("disabled", "true");
    try {
      await markAllUpdatesRead();
    } catch {
      /* the next refresh retries */
    } finally {
      updatesMarkAll.removeAttribute("disabled");
    }
    await loadUpdates();
  };
  const onSettingsClick = () => {
    openSettings?.();
  };
  updatesMarkAll.addEventListener("click", onMarkAllUpdates);
  button.addEventListener("click", onButtonClick);
  button.addEventListener("keydown", onButtonKeyDown);
  button.addEventListener("contextmenu", onContextMenu);
  menu.addEventListener("command", onMenuCommand);
  openButton.addEventListener("click", onOpenClick);
  settingsButton.addEventListener("click", onSettingsClick);
  const unsubscribe = subscribe?.(schedule);

  const view = doc.defaultView;
  const onFocus = () => void load();
  view?.addEventListener("focus", onFocus);

  function armRefresh() {
    if (!active || refreshIntervalMs <= 0) return;
    if (timer !== undefined) clearTimeout(timer);
    const delay = Math.min(
      refreshIntervalMs,
      firstTick
        ? FIRST_TICK_MS
        : recovering
          ? RECOVERY_POLL_MS
          : refreshIntervalMs,
    );
    firstTick = false;
    timer = setTimeout(() => {
      timer = undefined;
      if (!active) return;
      if (view && !view.document.hasFocus()) {
        armRefresh();
        return;
      }
      void load().finally(armRefresh);
    }, delay);
  }

  renderPill();
  void load().finally(armRefresh);
  if (navigation?.read?.("open") === "true") void showPanel(true);

  return {
    showNavigation: () => {
      setTab("navigation");
      void showPanel();
    },
    refresh: () => load(),
    render: () => renderPill(),
    dispose() {
      if (!active) return;
      active = false;
      if (debounceTimer !== undefined) clearTimeout(debounceTimer);
      if (timer !== undefined) clearTimeout(timer);
      view?.removeEventListener("focus", onFocus);
      unsubscribe?.();
      updatesMarkAll.removeEventListener("click", onMarkAllUpdates);
      button.removeEventListener("click", onButtonClick);
      button.removeEventListener("keydown", onButtonKeyDown);
      button.removeEventListener("contextmenu", onContextMenu);
      menu.removeEventListener("command", onMenuCommand);
      openButton.removeEventListener("click", onOpenClick);
      settingsButton.removeEventListener("click", onSettingsClick);
      unsubscribeNavigation?.();
      navView?.dispose();
      stopResize();
      shared?.dispose();
      try {
        panel.hidePopup?.();
      } catch {
        /* the panel may never have been shown */
      }
      panel.remove();
      style?.remove();
      root.remove();
    },
  };
}
