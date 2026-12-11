/**
 * Title-bar status pill: two stacked slots in Zotero's top-right toolbar.
 * Each slot shows a number above its metric name, the left slot is the
 * primary metric and the right one the secondary.
 *
 * Left click opens a popover with the digest — headline numbers, a heatmap,
 * a trend chart, the latest articles and the busiest collections — while
 * right click configures both slots and the popover footer opens the
 * dashboard.
 *
 * The widget owns no data of its own. It renders whatever `getSummary()` and
 * `getDigest()` return, so the title bar and the dashboard cannot drift apart
 * as long as both read the same database.
 */

import type { ActivitySummary, MetricId } from "./activitySummary";
import {
  METRIC_IDS,
  buildTrend,
  compactNumber,
  dayKey,
  exactNumber,
  formatMetric,
  heatLevel,
  metricNumber,
  shiftDay,
} from "./activitySummary";
import type { ActivityDigest } from "./activityDigest";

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

const HEAT_WEEKS = 26;
const HEAT_DAYS = HEAT_WEEKS * 7;
/** Refresh quickly while recovery is still filling the database. */
const RECOVERY_POLL_MS = 4_000;
/** The first background tick catches a recovery that started after mounting. */
const FIRST_TICK_MS = 5_000;
const CHART_WIDTH = 252;
const CHART_HEIGHT = 56;

export type SlotId = "primary" | "secondary";
export type StatusUpdateKind = "badge" | "report" | "rediscover" | "system";

export interface StatusUpdate {
  id: string;
  kind: StatusUpdateKind;
  title: string;
  summary: string;
  time: string;
  unread: boolean;
  reportKind?: "week" | "month" | "year";
  periodStart?: string;
  articleKey?: string;
  libraryID?: number;
}

export interface StatusUpdateStrings {
  title: string;
  empty: string;
  markAll: string;
  /** Template containing {count}, used for the accessible label. */
  unread: string;
  settings: string;
  kinds: Record<StatusUpdateKind, string>;
}

export interface StatusSlots {
  primary: MetricId;
  /** null hides the right-hand slot and its divider. */
  secondary: MetricId | null;
}

export interface StatusPanelStrings {
  today: string;
  week: string;
  month: string;
  heat: string;
  trend: string;
  less: string;
  more: string;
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
  doc: Document;
  /** `#zotero-tabs-toolbar`, the container holding the sync button. */
  container: Element;
  /** Insert immediately before this node (the sync button) when possible. */
  anchor?: Element | null;
  getSummary: () => Promise<ActivitySummary>;
  getDigest: () => Promise<ActivityDigest>;
  /** Reports whether a recovery job is still writing activities. */
  getRecovery?: () => Promise<{ running: boolean }>;
  open: () => void;
  getUpdates?: () => Promise<{ items: StatusUpdate[]; unread: number }>;
  markAllUpdatesRead?: () => Promise<void>;
  openUpdate?: (update: StatusUpdate) => void | Promise<void>;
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

/** Column-major grid: 26 week columns, Monday at the top. */
export function heatGrid(
  days: Array<{ day: string; count: number }>,
  now: Date,
  weeks = HEAT_WEEKS,
) {
  const counts = new Map(days.map((entry) => [entry.day, entry.count]));
  const today = dayKey(now);
  const monday = shiftDay(now, -((now.getDay() + 6) % 7));
  const start = shiftDay(monday, -(weeks - 1) * 7);
  const total = weeks * 7;
  const max = [...counts.values()].reduce(
    (highest, count) => Math.max(highest, count),
    0,
  );
  const cells: Array<{ day: string; count: number; level: number }> = [];
  for (let index = 0; index < total; index++) {
    const day = dayKey(shiftDay(start, index));
    const future = day > today;
    const count = future ? 0 : (counts.get(day) ?? 0);
    cells.push({ day, count, level: future ? -1 : heatLevel(count, max) });
  }
  return cells;
}

/** Normalised polyline for the trend chart. */
export function chartPath(points: number[], width: number, height: number) {
  if (!points.length) return { line: "", area: "" };
  const source = points.length === 1 ? [points[0], points[0]] : points;
  const max = Math.max(1, ...source);
  const step = width / (source.length - 1);
  const top = 4;
  const usable = height - top - 4;
  const coords = source.map((value, index) => [
    index * step,
    top + usable - (value / max) * usable,
  ]);
  const line = coords
    .map(
      ([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`,
    )
    .join(" ");
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  return { line, area };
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
    container,
    anchor,
    getSummary,
    getDigest,
    getRecovery,
    open,
    getUpdates,
    markAllUpdatesRead,
    openUpdate,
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
    "aria-haspopup": "dialog",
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
  mark.append(dot);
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
  root.append(button, menu);

  // ---------------------------------------------------------------- panel
  const panel = create(doc, XUL_NS, "panel", {
    id: STATUS_WIDGET_PANEL_ID,
    type: "arrow",
    animate: "false",
    role: "dialog",
    "aria-label": strings.label,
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
  const updatesEmpty = create(doc, HTML_NS, "span", {
    class: "zotracer-updates-empty",
  });
  updatesSection.append(updatesHead, updatesList, updatesEmpty);

  const stats = create(doc, HTML_NS, "div", { class: "zotracer-panel-stats" });
  const stat = (caption: string) => {
    const box = create(doc, HTML_NS, "div", { class: "zotracer-panel-stat" });
    const value = create(doc, HTML_NS, "span", {
      class: "zotracer-panel-value",
    });
    const label = create(doc, HTML_NS, "span", {
      class: "zotracer-panel-caption",
    });
    label.textContent = caption;
    box.append(value, label);
    stats.append(box);
    return value;
  };
  const statToday = stat(strings.panel.today);
  const statWeek = stat(strings.panel.week);
  const statMonth = stat(strings.panel.month);

  const heatSection = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-block zotracer-panel-heat-block",
  });
  const heatHead = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-head",
  });
  const heatTitle = create(doc, HTML_NS, "span", {
    class: "zotracer-panel-kicker",
  });
  heatTitle.textContent = strings.panel.heat;
  heatHead.append(heatTitle);
  const heatMonths = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-heat-months",
    "aria-hidden": "true",
  });
  const heatMonthCells: Element[] = [];
  for (let index = 0; index < HEAT_WEEKS; index++)
    heatMonthCells.push(create(doc, HTML_NS, "span", { class: "" }));
  heatMonths.append(...heatMonthCells);
  const heatmap = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-heatmap",
    "aria-hidden": "true",
  });
  const heatCells: Element[] = [];
  for (let index = 0; index < HEAT_DAYS; index++)
    heatCells.push(
      create(doc, HTML_NS, "span", { class: "zotracer-panel-heat-cell" }),
    );
  heatmap.append(...heatCells);
  const heatLegend = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-heat-legend",
  });
  const lessLabel = create(doc, HTML_NS, "span", {});
  lessLabel.textContent = strings.panel.less;
  const moreLabel = create(doc, HTML_NS, "span", {});
  moreLabel.textContent = strings.panel.more;
  const legendSwatches: Element[] = [];
  for (let level = 0; level <= 4; level++) {
    const swatch = create(doc, HTML_NS, "i", {
      class: "zotracer-panel-heat-swatch",
      "data-level": String(level),
    });
    legendSwatches.push(swatch);
  }
  heatLegend.append(lessLabel, ...legendSwatches, moreLabel);
  heatSection.append(heatHead, heatMonths, heatmap, heatLegend);

  const trendSection = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-block",
  });
  const trendHead = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-head",
  });
  const trendTitle = create(doc, HTML_NS, "span", {
    class: "zotracer-panel-kicker",
  });
  trendTitle.textContent = strings.panel.trend;
  trendHead.append(trendTitle);
  const chartWrap = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-chart-wrap",
  });
  const axisMax = create(doc, HTML_NS, "span", {
    class: "zotracer-panel-axis-max",
  });
  const axisZero = create(doc, HTML_NS, "span", {
    class: "zotracer-panel-axis-zero",
  });
  axisZero.textContent = "0";
  const chart = create(doc, SVG_NS, "svg", {
    class: "zotracer-panel-chart",
    viewBox: `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`,
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  const grid = create(doc, SVG_NS, "g", { class: "zotracer-panel-chart-grid" });
  for (const y of [4, 28, 52]) {
    grid.append(
      create(doc, SVG_NS, "line", {
        x1: "0",
        x2: String(CHART_WIDTH),
        y1: String(y),
        y2: String(y),
      }),
    );
  }
  const chartArea = create(doc, SVG_NS, "path", {
    class: "zotracer-panel-chart-area",
    d: "",
  });
  const chartLine = create(doc, SVG_NS, "path", {
    class: "zotracer-panel-chart-line",
    d: "",
  });
  chart.append(grid, chartArea, chartLine);
  chartWrap.append(axisMax, axisZero, chart);
  const axisX = create(doc, HTML_NS, "div", {
    class: "zotracer-panel-axis-x",
  });
  const axisStart = create(doc, HTML_NS, "span", {});
  const axisMiddle = create(doc, HTML_NS, "span", {});
  const axisEnd = create(doc, HTML_NS, "span", {});
  axisX.append(axisStart, axisMiddle, axisEnd);
  trendSection.append(trendHead, chartWrap, axisX);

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
  footer.append(openButton, settingsButton);

  body.append(stats, heatSection, trendSection, updatesSection, footer);
  panel.append(body);
  (doc.documentElement ?? root).append(panel);

  let active = true;
  let summary: ActivitySummary | null = null;
  let digest: ActivityDigest | null = null;
  let updates: StatusUpdate[] = [];
  let unreadUpdates = 0;
  let failed = false;
  let recovering = false;
  let inflight: Promise<void> | null = null;
  let opening: Promise<void> | null = null;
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
      item.element.setAttribute(
        "checked",
        item.metric === current ? "true" : "false",
      );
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
    updatesTitle.textContent = copy.title;
    updatesMarkAll.textContent = copy.markAll;
    settingsButton.textContent = copy.settings;
    updatesMarkAll.setAttribute(
      "data-hidden",
      unreadUpdates > 0 ? "false" : "true",
    );
    updatesList.replaceChildren();
    updatesEmpty.setAttribute("data-hidden", updates.length ? "true" : "false");
    if (!updates.length) {
      updatesEmpty.textContent = copy.empty;
      return;
    }
    for (const update of updates.slice(0, 10)) {
      const row = create(doc, HTML_NS, "button", {
        type: "button",
        class: "zotracer-update",
        "data-unread": update.unread ? "true" : "false",
      });
      const kind = create(doc, HTML_NS, "span", {
        class: "zotracer-update-kind",
      });
      kind.textContent = copy.kinds[update.kind] || update.kind;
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
      summary.textContent = update.summary;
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
        closePanel();
        void Promise.resolve(openUpdate?.(update))
          .catch(() => {})
          .finally(() => void loadUpdates());
      });
      updatesList.append(row);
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

  function formatDayLabel(day: string) {
    const [year, month, date] = day.split("-").map(Number);
    const value = new Date(year, month - 1, date);
    try {
      return value.toLocaleDateString(locale || undefined, {
        month: "numeric",
        day: "numeric",
      });
    } catch {
      return `${month}/${date}`;
    }
  }

  function formatMonthLabel(day: string) {
    const [year, month] = day.split("-").map(Number);
    const value = new Date(year, month - 1, 1);
    try {
      return value.toLocaleDateString(locale || undefined, { month: "short" });
    } catch {
      return `${month}`;
    }
  }

  function renderHeat() {
    if (!digest) return;
    const cells = heatGrid(digest.days, new Date());
    cells.forEach((cell, index) => {
      const element = heatCells.at(index);
      if (!element) return;
      element.setAttribute("data-level", String(cell.level));
      element.setAttribute("title", `${cell.day} · ${cell.count}`);
    });
    // One month label per column, shown where the month changes.
    let previous = "";
    for (let week = 0; week < HEAT_WEEKS; week++) {
      const day = cells[week * 7]?.day || "";
      const month = day.slice(0, 7);
      const label = heatMonthCells.at(week);
      if (!label) continue;
      if (month && month !== previous) {
        label.textContent = formatMonthLabel(day);
        label.setAttribute("data-show", "true");
        previous = month;
      } else {
        label.textContent = "";
        label.setAttribute("data-show", "false");
      }
    }
  }

  function renderTrend() {
    if (!digest) return;
    const points = buildTrend(digest.days, "day", new Date());
    const counts = points.map((point) => point.count);
    const path = chartPath(counts, CHART_WIDTH, CHART_HEIGHT);
    chartLine.setAttribute("d", path.line);
    chartArea.setAttribute("d", path.area);
    axisMax.textContent = compactNumber(Math.max(0, ...counts), locale);
    if (points.length) {
      axisStart.textContent = formatDayLabel(points[0].key);
      axisMiddle.textContent = formatDayLabel(
        points[Math.floor((points.length - 1) / 2)].key,
      );
      axisEnd.textContent = formatDayLabel(points.at(-1)!.key);
    }
  }

  function renderPanel() {
    if (!active || !summary) return;
    statToday.textContent = compactNumber(summary.today, locale);
    statWeek.textContent = compactNumber(summary.week, locale);
    statMonth.textContent = compactNumber(summary.month, locale);
    renderHeat();
    renderTrend();
    renderUpdates();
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
      if (panel.state === "open") renderPanel();
    })().finally(() => {
      inflight = null;
      if (queued && active) {
        queued = false;
        void load();
      }
    });
    return inflight;
  }

  async function showPanel() {
    if (!active) return;
    if (opening) return opening;
    opening = (async () => {
      try {
        const [nextSummary, nextDigest, nextUpdates] = await Promise.all([
          getSummary(),
          getDigest(),
          getUpdates
            ? getUpdates().catch((error) => {
                ztoolkit.log("[ZoTracer] Unable to load updates", error);
                return { items: [], unread: 0 };
              })
            : Promise.resolve(null),
        ]);
        if (!active) return;
        summary = nextSummary;
        digest = nextDigest;
        if (nextUpdates) {
          updates = nextUpdates.items;
          unreadUpdates = nextUpdates.unread;
        }
        failed = false;
      } catch (error) {
        if (!active) return;
        failed = true;
        ztoolkit.log("[ZoTracer] Unable to load the status panel", error);
      }
      renderPill();
      renderPanel();
      if (panel.state !== "open")
        panel.openPopup?.(button, "after_start", 0, 6);
    })().finally(() => {
      opening = null;
    });
    return opening;
  }

  function closePanel() {
    if (panel.state === "open") panel.hidePopup?.();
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
    closePanel();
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
    closePanel();
    openSettings?.();
  };
  updatesMarkAll.addEventListener("click", onMarkAllUpdates);
  button.addEventListener("click", onButtonClick);
  button.addEventListener("keydown", onButtonKeyDown);
  button.addEventListener("contextmenu", onContextMenu);
  menu.addEventListener("command", onMenuCommand);
  openButton.addEventListener("click", onOpenClick);
  settingsButton.addEventListener("click", onSettingsClick);
  panel.addEventListener("popupshown", onPanelShown);
  panel.addEventListener("popuphidden", onPanelHidden);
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

  return {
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
      panel.removeEventListener("popupshown", onPanelShown);
      panel.removeEventListener("popuphidden", onPanelHidden);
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
