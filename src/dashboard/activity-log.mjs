import { agentBreakdown, previousPeriod, trendRows } from "./overview.mjs";
import { renderAgentChart } from "./agent-activity.mjs";
import { readFlomoWebhook } from "./settings-flomo.mjs";
import defaultModel from "./model.mjs";
import { pageTurnBonus } from "./reading-sessions.mjs";
import { rankingIndex, readRankingChoices } from "./ranking-identities.mjs";
import { renderJournalTools } from "./journal-review.mjs";
import { appendIdentityAction } from "./ranking-dialog.mjs";
import { mountTreemap } from "./treemap.mjs";
import {
  buildDailyHeatmap,
  heatmapLabels,
  heatmapWeekdays,
} from "./heatmap.mjs";
import { releaseNotesFor, releaseNotesVersions } from "./release-notes.mjs";
import { bindSkills } from "./skills.mjs";
import { bindConnectors, clientIcon, clientName } from "./mcp-connectors.mjs";
import { featureLabelKey } from "./connector-features.mjs";
/* global Zotero, URLSearchParams */
import l10n from "./l10n.mjs";
const msg = (id, args) => (l10n ? l10n.t(id, args) : id);
const appLocale = () => (l10n ? l10n.locale() : "en-US");
// Older weekly links open the calendar month containing their anchor.
const reportKindForLink = (kind) => (kind === "year" ? "year" : "month");
const countId = (id, count) => id + (count === 1 ? "-one" : "-other");
const countActivities = (count, value = ZoTracerActivityLog.compact(count)) =>
  msg(countId("count-activities", count), { count: value });
const countArticles = (count, value = ZoTracerActivityLog.compact(count)) =>
  msg(countId("count-articles", count), { count: value });
const DASHBOARD_VIEWS = [
  "overview",
  "activity",
  "rankings",
  "milestones",
  "reports",
  "profile",
  "insights",
  "connectors",
  "skills",
  "settings",
];
const isAIType = (type) => type === "ai" || type.startsWith("mcp_");
const ACTION_IDS = {
  mcp_calls: "mcp-all-calls",
  mcp_auxiliary: "mcp-feature-auxiliary",
  ...Object.fromEntries(
    defaultModel.aiCategoryDefinitions.map(({ id, labelId }) => [id, labelId]),
  ),
  import_reading: "action-import-reading",
  highlight_annotation: "action-highlight-annotation",
  underline_annotation: "action-underline-annotation",
  image_annotation: "action-image-annotation",
  note_annotation: "action-note-annotation",
  text_annotation: "action-text-annotation",
  ink_annotation: "action-ink-annotation",
  modify_annotation: "action-modify-annotation",
  delete_annotation: "action-delete-annotation",
  add_note: "action-add-note",
  modify_note: "action-modify-note",
  trash_note: "action-trash-note",
  delete_note: "action-delete-note",
  select_tab: "action-select-tab",
  open_file: "action-open-file",
  close_tab: "action-close-tab",
  close_file: "action-close-file",
  pageChange_file: "action-page-change-file",
  add_item: "action-add-item",
  modify_item: "action-modify-item",
  trash_item: "action-trash-item",
  delete_item: "action-delete-item",
  modify_tags: "action-modify-tags",
  modify_collections: "action-modify-collections",
};
const ZoTracerActivityLog = {
  activities: [],
  relations: [],
  libraries: [],
  filtered: [],
  period: "month",
  rankingPeriod: "month",
  view: "overview",
  ranking: "articles",
  tags: new Set(),
  colors: new Set(),
  selectedClients: new Set(),
  page: 0,
  pageSize: 5,
  pageSizePresets: [5, 10, 20],
  ready: false,
  bound: false,
  whatsNewShown: false,
  /** Epoch-ms lower bound loaded from SQL; null means the whole timeline. */
  loadedFrom: null,
  loadRequestId: 0,
  activityRevision: 0,
  loadedActivityRevision: 0,
  /** Concurrent report, milestone and share requests use the same load. */
  allActivitiesLoad: null,
  milestoneOrder: "all",
  milestoneFocus: null,
  reportFocus: null,
  focusedArticles: null,
  focusArticleLabel: "",
  breakdown: "collections",
  collectionParent: null,
  collectionFocus: null,
  hourFocus: null,
  trendHidden: new Set(),
  trendLog: null,
  trendDetail: null,
  scope: "all",
  groupId: null,
  collections: [],
  publications: [],
  badgePubSource: null,
  publicationsRequestId: 0,
  periodAnchor: null,
  rankingPeriodAnchor: null,
  viewedDays: new Map(),
  rankingViewedDays: new Map(),
  customDateFrom: "",
  customDateTo: "",
  rankingDateFrom: "",
  rankingDateTo: "",
  get model() {
    return defaultModel;
  },
  byId(id) {
    return globalThis.document?.getElementById?.(id) || null;
  },
  node(tag, className, text) {
    const node = globalThis.document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      tag,
    );
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  },
  icon(name) {
    const paths = {
      route:
        "M7 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm14 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM7 5h9a3.5 3.5 0 1 1 0 7H8a3.5 3.5 0 1 0 0 7h9",
      external: "M6 18 18 6M7 6h11v11",
      check: "m5 12 4 4L19 6",
      upload: "M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5",
      eye: "M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
      chart: "M4 18V9m5 9V4m5 14v-7m5 7V7M3 21h18",
      history: "M3 10a9 9 0 1 1 2 9M3 4v6h6m3-4v6l4 2",
      trophy:
        "M8 3h8v7a4 4 0 0 1-8 0V3Zm0 2H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 2v5m-4 2h8",
      award:
        "M8 14 6 22l6-3 6 3-2-8M12 3l2 1 2-1 1 3 2 1-1 3 1 2-3 1-1 2-3-1-2 1-1-3-2-1 1-3-1-2 3-1 1-2Z",
      book: "M12 5C8 2 5 3 3 4v15c4-2 7-1 9 1m0-15c4-3 7-2 9-1v15c-4-2-7-1-9 1V5Z",
      person: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2",
      profile:
        "M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3m12-7a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM7 17a5.5 4 0 0 1 10 0",
      people:
        "M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-1a2 2 0 1 0 0-4m-14 15v-2a6 6 0 0 1 12 0v2m3-6c3 0 4 2 4 5",
      journal: "M5 3h14v18H5V3Zm4 5h6m-6 4h6m-6 4h4",
      sparkles:
        "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM4 3v4M2 5h4",
      insights: "M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 8-8M12 12v.1",
      arrow: "M5 12h14m-5-5 5 5-5 5",
      chevron: "m9 6 6 6-6 6",
      rss: "M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8M5 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
      sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
      moon: "M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5Z",
      tools:
        "M20.7 6.7a6 6 0 0 1-7.8 7.8l-6.4 6.4a2.4 2.4 0 0 1-3.4-3.4l6.4-6.4a6 6 0 0 1 7.8-7.8L13.5 7l3.5 3.5Z",
      globe:
        "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z",
      monitor: "M3 4h18v13H3V4Zm5 17h8m-4-4v4",
      feedback:
        "M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z",
      github:
        "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38v-1.49c-2.23.48-2.69-.94-2.69-.94-.36-.92-.89-1.16-.89-1.16-.73-.5.06-.49.06-.49.8.06 1.22.82 1.22.82.71 1.21 1.87.86 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.74.54 1.48v2.2c0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z",
      search: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 6 6",
      filter: "M4 6h16M7 12h10m-7 6h4",
      reset: "M3 4h18l-7 8v7l-4 2v-9L3 4Zm14 11 5 5m0-5-5 5",
      refresh:
        "M20 10a8 8 0 0 0-14-5L3 8m0-5v5h5m-4 6a8 8 0 0 0 14 5l3-3m0 5v-5h-5",
      info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5",
      video: "M3 5h12v14H3zM15 10l6-4v12l-6-4",
      download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
      share: "M14 3h7v7m0-7L10 14m0-9H3v16h16v-7",
      shareCard:
        "M12 3v12m-4-8 4-4 4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5",
      copy: "M9 9h10v10H9V9Zm-4 6H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
      pen: "m4 16 12-12 4 4L8 20l-5 1 1-5Zm10-10 4 4",
      note: "M5 3h14v18H5V3Zm4 5h6m-6 4h6m-6 4h4",
      calendar: "M4 5h16v16H4V5Zm0 5h16M8 3v4m8-4v4m-9 7h2m4 0h2m-8 3h2",
      layers: "m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5",
      spark: "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z",
      settings: "M4 7h9M15 5v4M17 7h3M4 17h3M9 15v4M11 17h9",
      plug: "M9 3v5m6-5v5M5 8h14M6 8v4a6 6 0 0 0 12 0V8m-6 10v4",
      reports: "M6 3h9l4 4v14H6V3Zm8 0v5h5M9 12h6m-6 4h6m-6-8h2",
      more: "M5 12a1 1 0 1 1 2 0 1 1 0 0 1-2 0Zm6 0a1 1 0 1 1 2 0 1 1 0 0 1-2 0Zm6 0a1 1 0 1 1 2 0 1 1 0 0 1-2 0Z",
    };
    const svg = globalThis.document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    for (const [key, value] of Object.entries({
      viewBox: "0 0 24 24",
      width: "18",
      height: "18",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    }))
      svg.setAttribute(key, value);
    if (name === "github") {
      svg.setAttribute("viewBox", "0 0 16 16");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("stroke", "none");
    }
    const path = globalThis.document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    path.setAttribute("d", paths[name] || paths.chart);
    svg.appendChild(path);
    return svg;
  },
  text(id, value) {
    const node = this.byId(id);
    if (node) node.textContent = value;
  },
  number(value) {
    return new Intl.NumberFormat(appLocale()).format(value);
  },
  compact(value) {
    return new Intl.NumberFormat(appLocale(), {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  },
  date(value, options = { month: "short", day: "numeric" }) {
    return this.model.dateOf(value).toLocaleDateString(appLocale(), options);
  },
  articleGroupKey(activity) {
    return `${activity.libraryId ?? "legacy"}:${activity.articleId ?? activity.articleKey ?? "other"}`;
  },
  getActivityCount() {
    return 1;
  },
  escape(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  },
  formatActivityDescription(activity) {
    return `<span class="activity-action">${this.escape(this.actionLabel(activity))}</span>${activity.annotationTitle ? '<strong class="annotation-heading">AI · ' + this.escape(activity.annotationTitle) + "</strong>" : ""}<span>${this.escape(activity.annotationText || activity.annotationComment || String(activity.noteText || "").replace(/<[^>]*>/g, " "))}</span>`;
  },
  actionLabel(row) {
    if (row.itemType === "attachment") {
      if (
        row.activityType === "add_item" ||
        row.activityType === "attachment_created"
      )
        return msg("action-add-attachment");
      if (
        row.activityType === "modify_item" ||
        row.activityType === "attachment_updated"
      )
        return msg("action-modify-attachment");
    }
    const id = ACTION_IDS[row.activityType];
    return id ? msg(id) : msg("action-fallback");
  },
  operationLabel(row) {
    const key =
      row.actor === "ai" &&
      featureLabelKey(
        row.client === "local-api" ? "local-api" : row.service,
        row.tool,
      );
    return key ? msg(key) : this.actionLabel(row);
  },
  exportActionLabel(row) {
    const label = this.actionLabel(row);
    if (row.actor !== "ai") return label;
    const operation = this.operationLabel(row);
    return operation === label ? label : label + " · " + operation;
  },
  mcpResultLabel(rows) {
    if (rows.some(defaultModel.isAuxiliary)) return "";
    // A visit can include reads alongside multiple batches of highlights,
    // underlines or note annotations. Old receipts have no reliable count.
    let created = 0;
    for (const row of rows) {
      if (
        row.event !== "write" ||
        !["create_highlight_annotations", "create_note_annotations"].includes(
          row.tool,
        )
      )
        continue;
      // A pre-attribution receipt in the visit makes the total uncertain.
      if (!row.service && rows.length > 1) return "";
      if (row.service !== "beaver") continue;
      if (!Number.isSafeInteger(row.resultCount) || row.resultCount <= 0)
        return "";
      created += row.resultCount;
      if (!Number.isSafeInteger(created)) return "";
    }
    if (created)
      return msg("mcp-annotations-added", { count: this.number(created) });
    return rows.length === 1 && rows[0].resultCount != null
      ? msg("mcp-results", { count: this.number(rows[0].resultCount) })
      : "";
  },
  originLabel(row) {
    if (row.actor === "ai") {
      const agent = defaultModel.activityClient(row);
      const details = [clientName(agent)];
      // Preserve the transport in the details when the caller is unknown.
      if (agent === "unknown" && ["local-api", "proxy"].includes(row.client))
        details.push(clientName(row.client));
      details.push(defaultModel.serviceName(row.service), row.tool);
      if (defaultModel.isAuxiliary(row)) {
        details.push(this.libraries?.find((l) => l.id === row.libraryId)?.name);
        return details.filter(Boolean).join(" · ");
      }
      details.push(this.mcpResultLabel([row]));
      if (
        row.articleKey &&
        row.event !== "search" &&
        row.event !== "write" &&
        row.firstOpenedAt != null &&
        row.firstOpenedAt <= +this.range?.end
      )
        details.push(msg("mcp-opened"));
      return details.filter(Boolean).join(" · ");
    }
    if (row.origin === "zotero-date-added")
      return msg(
        row.attribution === "shared-unattributed"
          ? "activity-origin-date-added-shared"
          : "activity-origin-date-added",
      );
    if (row.origin !== "chartero") return "";
    const details = [
      msg(
        row.attribution === "shared-unattributed"
          ? "activity-origin-chartero-shared"
          : "activity-origin-chartero",
      ),
    ];
    if (Number(row.readingSeconds) > 0)
      details.push(
        msg("activity-reading-seconds", {
          seconds: this.number(row.readingSeconds),
        }),
      );
    const pages = Array.isArray(row.readingPages)
      ? row.readingPages.length
      : Number(row.readingPages) || 0;
    if (pages > 0)
      details.push(
        msg("activity-reading-pages", { pages: this.number(pages) }),
      );
    return details.join(" · ");
  },
  parseAnchor(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;
    const date = new Date(+match[1], +match[2] - 1, +match[3]);
    return Number.isFinite(+date) ? date : null;
  },
  installDashboardRoute() {
    if (this.routeInstalled) return;
    this.routeInstalled = true;
    try {
      this.pendingView = Object.fromEntries(
        new URLSearchParams(globalThis.location?.search || ""),
      );
    } catch {
      this.pendingView = null;
    }
    globalThis.ZoTracerDashboardView = (request) => {
      // A newer notification supersedes the launch URL even during setup.
      if (!this.ready) {
        this.pendingView = request;
        return;
      }
      if (request?.view === "reports") {
        this.resetRecap?.();
        this.reportScope = "personal";
        this.reportGroupId = null;
      }
      if (request?.reportKind)
        this.reportKind = reportKindForLink(request.reportKind);
      if (request?.reportKind || request?.reportAnchor)
        this.reportArchive = false;
      if (request?.reportAnchor) {
        const anchor = this.parseAnchor(request.reportAnchor);
        if (anchor) this.reportAnchor = anchor;
      }
      if (request?.settingsTab) this.settingsTab = request.settingsTab;
      if (request?.view === "insights" && request.radarRun)
        this.radarFocus = String(request.radarRun);
      if (DASHBOARD_VIEWS.includes(request?.view))
        this.switchView(request.view);
      if (request?.releaseVersion) this.openRelease(request.releaseVersion);
    };
  },
  async init() {
    this.installDashboardRoute();
    if (!this.bound) this.bind();
    try {
      await Promise.all([
        Zotero.initializationPromise,
        Zotero.unlockPromise,
        Zotero.uiReadyPromise,
      ]);
      this.manager = Zotero.ZoTracer.DatabaseManager.getInstance();
      // Discovery views can be selected before Zotero finishes starting up.
      this.renderDiscovery();
      await this.loadData({
        allTime: ["milestones", "reports"].includes(this.pendingView?.view),
      });
      if (this.ready && this.pendingView) {
        const request = this.pendingView;
        this.pendingView = null;
        globalThis.ZoTracerDashboardView(request);
      }
    } catch (error) {
      Zotero.ZoTracer?.Diagnostics?.record("dashboard.failed", {
        code: error?.result,
      });
      this.notice("");
      this.syncActivityError(
        msg("status-load-failed", { error: error.message }),
      );
    }
  },
  bind() {
    this.bound = true;
    l10n?.applyAttributes();
    l10n?.applyMarkup?.();
    globalThis.document.title = msg("window-title");
    if (this.byId("ranking-summary"))
      this.byId("ranking-summary").hidden = this.view !== "rankings";
    const milestoneSummary = this.byId("milestone-summary");
    if (milestoneSummary) milestoneSummary.hidden = this.view !== "milestones";
    globalThis.document.querySelectorAll("[data-view]").forEach((el) => {
      const badge = el.querySelector?.(".nav-beta")?.textContent;
      const label = [msg("nav-" + el.dataset.view), badge]
        .filter(Boolean)
        .join(" ");
      el.setAttribute("aria-label", label);
      el.title = label;
    });
    globalThis.document
      .querySelectorAll("[data-breakdown]")
      .forEach((button) => {
        button.addEventListener("click", () =>
          this.setBreakdown(button.dataset.breakdown),
        );
        button.addEventListener("keydown", (event) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const next =
              event.key === "Home"
                ? "collections"
                : event.key === "End"
                  ? "daily"
                  : this.breakdown === "collections"
                    ? "daily"
                    : "collections";
            this.setBreakdown(next);
            this.byId("tab-" + next).focus();
          }
        });
      });
    this.periodAnchor = new Date();
    this.byId("period-previous").addEventListener("click", () =>
      this.shiftSelectedPeriod(-1),
    );
    this.byId("period-next").addEventListener("click", () =>
      this.shiftSelectedPeriod(1),
    );
    this.byId("period-current").addEventListener("click", () => {
      this.setPeriodAnchor(new Date());
      this.setPeriod(this.getPeriod());
    });
    globalThis.document
      .querySelectorAll("[data-icon]")
      .forEach((el) => el.appendChild(this.icon(el.dataset.icon)));
    globalThis.document
      .querySelectorAll("[data-view]")
      .forEach((el) =>
        el.addEventListener("click", () => this.switchView(el.dataset.view)),
      );
    globalThis.document
      .querySelectorAll("[data-go]")
      .forEach((el) =>
        el.addEventListener("click", () =>
          el.dataset.go === "activity"
            ? this.openActivityDetails(el.dataset.category)
            : this.switchView(el.dataset.go),
        ),
      );
    globalThis.document
      .querySelectorAll("[data-period]")
      .forEach((el) =>
        el.addEventListener("click", () => this.setPeriod(el.dataset.period)),
      );
    globalThis.document.querySelectorAll("[data-ranking]").forEach((el) =>
      el.addEventListener("click", () => {
        this.ranking = el.dataset.ranking;
        this.renderRankings();
      }),
    );
    globalThis.document
      .querySelectorAll("[data-badge-sort]")
      .forEach((button) =>
        button.addEventListener("click", () => {
          if (this.milestoneOrder === button.dataset.badgeSort) return;
          this.milestoneOrder = button.dataset.badgeSort;
          this.renderMilestones({ reorder: true });
        }),
      );
    this.byId("reset-btn").addEventListener("click", () =>
      this.resetDashboard(),
    );
    this.byId("refresh-btn").addEventListener("click", () =>
      this.refreshDashboard(),
    );
    this.byId("activity-retry").addEventListener("click", () =>
      this.refreshDashboard(),
    );
    this.refreshConnectors = bindConnectors(this, globalThis.Zotero);
    this.refreshSkills = bindSkills(this, globalThis.Zotero);
    for (const { id, labelId } of this.model.aiCategoryDefinitions) {
      const option = this.node("option", "", msg(labelId));
      option.value = id;
      this.byId("filter-type").append(option);
    }
    this.byId("activity-colors-toggle").addEventListener("click", () =>
      this.toggleActivityColors(),
    );
    this.byId("clear-colors").addEventListener("click", () => {
      this.colors.clear();
      this.page = 0;
      this.render();
    });
    this.byId("client-all").addEventListener("click", () => {
      if (!this.selectedClients.size) return;
      this.selectedClients.clear();
      this.page = 0;
      this.render();
    });
    this.byId("client-more-toggle").addEventListener("click", () =>
      this.setClientMoreOpen(this.byId("client-more-dropdown").hidden),
    );
    this.byId("activity-tags-toggle").addEventListener("click", () =>
      this.toggleActivityTags(),
    );
    this.byId("filter-type").addEventListener("change", (event) =>
      this.setActivityType(event.target.value),
    );
    for (const id of ["date-from", "date-to"])
      this.byId(id).addEventListener("change", () => {
        if (!this.isRankingView()) this.hourFocus = null;
        this.page = 0;
        this.render();
      });
    this.byId("clear-filters").addEventListener("click", () => {
      this.resetFilters();
      this.render();
    });
    this.byId("tag-search").addEventListener("input", () => {
      this.tagsExpanded = false;
      this.renderTagFilters();
    });
    this.byId("tag-show-more").addEventListener("click", () => {
      this.tagsExpanded = !this.tagsExpanded;
      this.renderTagFilters();
    });
    globalThis.window.addEventListener("resize", () => {
      if (this.ready && this.activityTagsOpen) this.renderTagFilters();
    });
    this.byId("return-to-report").addEventListener("click", () => {
      if (!this.reportFocus) return;
      const { scrollTop } = this.reportFocus;
      this.clearFocusFilters({ render: false });
      this.restoreReportDetails(scrollTop);
    });
    this.byId("clear-focus").addEventListener("click", () =>
      this.clearFocusFilters(),
    );
    globalThis.document
      .querySelectorAll("[data-scope]")
      .forEach((button) =>
        button.addEventListener("click", () =>
          this.setScope(button.dataset.scope),
        ),
      );
    this.byId("group-search").addEventListener("input", () =>
      this.renderScopeControls(),
    );
    this.byId("group-select").addEventListener("change", (event) =>
      this.setScope("collaborative", event.target.value || null),
    );
    this.byId("activity-sort").addEventListener("change", () => {
      this.page = 0;
      this.renderActivity();
    });
    this.byId("previous-page").addEventListener("click", () => {
      this.page = Math.max(0, this.page - 1);
      this.renderActivity();
    });
    this.byId("next-page").addEventListener("click", () => {
      this.page++;
      this.renderActivity();
    });
    this.initPageSizeControl();
    this.byId("activity-more-toggle")?.addEventListener("click", () =>
      this.toggleActivityMore(),
    );
    this.byId("syncToFlomo").addEventListener("click", () => {
      this.setActivityMoreOpen(false);
      this.sendToFlomo();
    });
    this.byId("export-csv").addEventListener("click", () => {
      this.setActivityMoreOpen(false);
      this.exportCSV();
    });
    for (const name of ["activity", "client"]) {
      const dropdown = this.byId(name + "-more-dropdown");
      const menu = this.byId(name + "-more-menu");
      const toggle = this.byId(name + "-more-toggle");
      globalThis.document.addEventListener("click", (event) => {
        if (!dropdown.hidden && !menu.contains(event.target))
          this.setDropdownOpen(name, false);
      });
      globalThis.document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || dropdown.hidden) return;
        const focusedInside = menu.contains(globalThis.document.activeElement);
        this.setDropdownOpen(name, false);
        if (focusedInside) toggle.focus();
      });
    }
    this.byId("open-zotero").addEventListener("click", () =>
      Zotero.getMainWindow()?.focus(),
    );
    const defaultFrom = this.model.dayKey(
      new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    );
    const defaultTo = this.model.dayKey(new Date());
    this.byId("date-from").value = defaultFrom;
    this.byId("date-to").value = defaultTo;
    this.customDateFrom = defaultFrom;
    this.customDateTo = defaultTo;
    this.rankingDateFrom = defaultFrom;
    this.rankingDateTo = defaultTo;
    if (this.model?.periodRange) {
      this.range = this.model.periodRange(this.period, this.periodAnchor);
      this.updatePeriodNavigation();
    }
  },
  notice(message, kind = "") {
    const notice = this.byId("dashboard-status");
    notice.hidden =
      !message ||
      this.isDiscoveryView() ||
      (kind === "loading" && !this.usesTimeline());
    notice.className = "notice" + (kind ? " " + kind : "");
    notice.textContent = message;
  },
  usesTimeline() {
    return [
      "overview",
      "activity",
      "rankings",
      "milestones",
      "reports",
    ].includes(this.view);
  },
  // Keep load failures separate from temporary messages and filter validation.
  syncActivityError(message) {
    const banner = this.byId("activity-load-error");
    if (!banner) return;
    const label = this.byId("activity-load-message");
    if (message !== undefined) label.textContent = message;
    banner.hidden = !this.usesTimeline() || !label.textContent;
  },
  selectedRange(view, now) {
    const ranking = this.isRankingView(view);
    try {
      const range = this.model.periodRange(
        this.getPeriod(view),
        now,
        ranking ? this.rankingDateFrom : this.customDateFrom,
        ranking ? this.rankingDateTo : this.customDateTo,
        this.getPeriodAnchor(view) || now,
      );
      if (!ranking && this.period === "custom" && this.hourFocus != null)
        range.hour = this.hourFocus;
      return range;
    } catch {
      return null;
    }
  },
  /** Invalid date inputs must not trigger a full-history fetch. */
  activityWindowStart(
    now = new Date(),
    range = this.selectedRange("activity", now),
    ranking = this.selectedRange("rankings", now),
  ) {
    const compare =
      this.view === "overview" && previousPeriod(this.period, range, now);
    const windowStart = this.model.activityWindow(now, {
      allTime:
        this.view === "milestones" ||
        this.view === "reports" ||
        Boolean(this.milestoneFocus),
      period: this.view === "overview" ? this.period : undefined,
      periodStart: range ? +range.start : undefined,
      rankingStart:
        this.isRankingView() && ranking ? +ranking.start : undefined,
    });
    return compare ? Math.min(+compare.start, windowStart) : windowStart;
  },
  // Bursts of tool calls should cause one refresh. A receipt on a settings
  // page is picked up when the user next opens a view that uses the timeline.
  invalidateActivities() {
    this.activityRevision++;
    if (
      this.activityRefreshTimer ||
      !["overview", "activity", "rankings", "milestones"].includes(this.view)
    )
      return;
    this.activityRefreshTimer = globalThis.window.setTimeout(() => {
      this.activityRefreshTimer = null;
      if (
        this.activityRevision !== this.loadedActivityRevision &&
        ["overview", "activity", "rankings", "milestones"].includes(this.view)
      )
        void this.loadData({
          keepPage: true,
          allTime: this.loadedFrom === null && this.ready,
        });
    }, 700);
  },
  async loadData({ allTime = false, keepPage = false } = {}) {
    this.debug?.("load activity data");
    if (!this.manager) return this.init();
    const refresh = this.byId("refresh-btn");
    refresh.disabled = true;
    const retry = this.byId("activity-retry");
    if (retry) retry.disabled = true;
    this.notice(msg("status-loading"), "loading");
    const requestId = ++this.loadRequestId;
    const revision = this.activityRevision;
    const needed = allTime ? 0 : this.activityWindowStart();
    const from = needed > 0 ? needed : undefined;
    const paged = typeof this.manager.getDashboardActivitiesPage === "function";
    try {
      await this.manager.init();
      if (requestId !== this.loadRequestId) return;
      const titleRevision = this.manager.annotationTitleRevision;
      const pubRequestId = ++this.publicationsRequestId;
      const [rows, relations, publications, annualItemUpdates] =
        await Promise.all([
          paged
            ? this.manager.getDashboardActivitiesPage({
                actor: "all",
                from:
                  from === undefined
                    ? undefined
                    : from - this.model.READING_SESSION_GAP_MS,
              })
            : this.manager.getDashboardActivities({ actor: "all" }),
          this.manager.getDashboardRelations(),
          this.manager.getDashboardPublications
            ? this.manager.getDashboardPublications().catch(() => [])
            : Promise.resolve([]),
          // Only full-history views need bibliographic edits. Keep them out
          // of the timeline, rankings, recommendations and reading sessions.
          (!paged || !from) && this.manager.getAnnualItemUpdates
            ? this.manager.getAnnualItemUpdates().catch(() => [])
            : [],
        ]);
      if (requestId !== this.loadRequestId) return;
      const lookup = new Map(
        relations.map((r) => [this.model.articleKey(r), r]),
      );
      // AI hits can predate the first saved snapshot. Read their current
      // memberships by identity, keeping any richer saved relation intact.
      for (const row of rows) {
        if (row.actor !== "ai") continue;
        for (const article of this.model.articleTargets(row)) {
          const { libraryId, articleId, articleKey } = article;
          if (!libraryId || !articleId || !articleKey) continue;
          const key = this.model.articleKey(article);
          if (!lookup.has(key))
            lookup.set(key, { libraryId, articleId, articleKey });
        }
      }
      const collectionData = await this.manager.getDashboardCollections([
        ...lookup.values(),
      ]);
      if (requestId !== this.loadRequestId) return;
      const withTopics = (article) => ({
        ...article,
        topicTags: lookup.get(this.model.articleKey(article))?.tags || [],
      });
      // The dashboard presents the same reading-session view as the status
      // bar; raw tab/file events stay untouched in the database.
      const activities = this.model
        .effectiveRows(rows)
        .filter(
          (row) => !paged || !from || +this.model.dateOf(row.timestamp) >= from,
        )
        .map((r) =>
          r.linkedArticles?.length
            ? {
                ...r,
                linkedArticles: this.model.articleTargets(r).map(withTopics),
              }
            : withTopics(r),
        );
      // Commit the window and its rows together. A report must not observe
      // full coverage while the previous (windowed) rows are still in use.
      this.activities = activities;
      this.loadedActivityRevision = revision;
      this.historyRequest = null;
      this.annualItemUpdates = annualItemUpdates;
      this.loadedFrom = paged ? (from ?? null) : null;
      this.titleRevision = titleRevision;
      if (pubRequestId === this.publicationsRequestId)
        this.publications = Array.isArray(publications) ? publications : [];
      this.relations = collectionData.relations;
      this.collections = collectionData.collections;
      this.libraries = collectionData.libraries || [];
      this.renderScopeControls();
      if (
        this.collectionParent &&
        !this.model.collectionIndex(this.collections).has(this.collectionParent)
      )
        this.collectionParent = null;
      this.ready = true;
      void this.refreshReportIndicator?.();
      if (!keepPage) this.page = 0;
      const list =
        keepPage && this.view === "activity"
          ? this.byId("activity-list")
          : null;
      const scrollTop = list?.scrollTop;
      this.syncActivityError("");
      this.notice("");
      this.render();
      if (scrollTop) list.scrollTop = scrollTop;
      this.maybeShowWhatsNew();
      const updated = msg("status-updated", {
        time: new Date().toLocaleTimeString(appLocale(), {
          hour: "numeric",
          minute: "2-digit",
        }),
      });
      refresh.title = msg("toolbar-refresh") + " · " + updated;
      refresh.setAttribute("aria-label", refresh.title);
    } catch (error) {
      if (requestId !== this.loadRequestId) return;
      Zotero.ZoTracer?.Diagnostics?.record("dashboard.failed", {
        code: error?.result,
      });
      this.notice("");
      this.syncActivityError(
        msg("status-refresh-failed", { error: error.message }),
      );
    } finally {
      if (requestId === this.loadRequestId) {
        refresh.disabled = false;
        if (retry) retry.disabled = false;
      }
    }
  },
  publicationsEqual(a, b) {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    return JSON.stringify(a) === JSON.stringify(b);
  },
  /** Load every activity for features that need the full timeline. */
  async ensureAllActivities({ refreshTitles = false } = {}) {
    if (this.allActivitiesLoad) return this.allActivitiesLoad;
    // An unloaded dashboard starts with loadedFrom === null too; only treat
    // that as "already full" once the first load has completed.
    if (
      !refreshTitles &&
      this.ready &&
      this.loadedFrom === null &&
      this.loadedActivityRevision === this.activityRevision
    )
      return;
    this.allActivitiesLoad = this.loadData({ allTime: true });
    try {
      await this.allActivitiesLoad;
    } finally {
      this.allActivitiesLoad = null;
    }
  },
  async refreshPublications() {
    if (!this.manager?.getDashboardPublications) return;
    const requestId = ++this.publicationsRequestId;
    try {
      const publications = await this.manager.getDashboardPublications();
      if (requestId !== this.publicationsRequestId || globalThis.window?.closed)
        return;
      const next = Array.isArray(publications) ? publications : [];
      if (this.publicationsEqual(this.publications, next)) return;
      this.publications = next;
      if (this.ready && this.view === "milestones") this.renderMilestones();
    } catch (error) {
      this.debug?.(
        "refresh publications failed",
        error?.message || String(error),
      );
    }
  },
  isDiscoveryView(view = this.view) {
    return view === "profile" || view === "insights";
  },
  renderDiscovery() {
    if (!this.manager) return;
    if (this.view === "profile") void this.renderProfile?.();
    if (this.view === "insights") void this.renderRadar?.();
  },
  isRankingView(view = this.view) {
    return view === "rankings";
  },
  // Views that show neither the period toolbar nor the activity filters.
  isStaticView(view = this.view) {
    return [
      "milestones",
      "settings",
      "reports",
      "connectors",
      "skills",
    ].includes(view);
  },
  getPeriod(view = this.view) {
    return this.isRankingView(view) ? this.rankingPeriod : this.period;
  },
  setPeriodValue(period, view = this.view) {
    if (this.isRankingView(view)) this.rankingPeriod = period;
    else this.period = period;
  },
  getPeriodAnchor(view = this.view) {
    return this.isRankingView(view)
      ? this.rankingPeriodAnchor
      : this.periodAnchor;
  },
  setPeriodAnchor(anchor, view = this.view) {
    if (this.isRankingView(view)) this.rankingPeriodAnchor = anchor;
    else this.periodAnchor = anchor;
  },
  getViewedDays(view = this.view) {
    return this.isRankingView(view) ? this.rankingViewedDays : this.viewedDays;
  },
  saveCustomDateInputs(view = this.view) {
    const dateFrom = this.byId?.("date-from");
    const dateTo = this.byId?.("date-to");
    if (this.isRankingView(view)) {
      if (dateFrom?.value !== undefined) this.rankingDateFrom = dateFrom.value;
      if (dateTo?.value !== undefined) this.rankingDateTo = dateTo.value;
    } else {
      if (dateFrom?.value !== undefined) this.customDateFrom = dateFrom.value;
      if (dateTo?.value !== undefined) this.customDateTo = dateTo.value;
    }
  },
  syncCustomDateInputs(view = this.view) {
    const dateFrom = this.byId?.("date-from");
    const dateTo = this.byId?.("date-to");
    const from = this.isRankingView(view)
      ? this.rankingDateFrom
      : this.customDateFrom;
    const to = this.isRankingView(view)
      ? this.rankingDateTo
      : this.customDateTo;
    if (dateFrom) dateFrom.value = from;
    if (dateTo) dateTo.value = to;
  },
  syncPeriodToolbar(view = this.view) {
    const period = this.getPeriod(view);
    globalThis.document?.querySelectorAll("[data-period]").forEach((el) => {
      const selected = el.dataset.period === period;
      el.classList.toggle("selected", selected);
      el.setAttribute("aria-pressed", String(selected));
    });
    const customRange = this.byId?.("custom-range");
    if (customRange)
      customRange.hidden =
        this.isStaticView(view) ||
        this.isDiscoveryView(view) ||
        period !== "custom";
    const periodNav = this.byId?.("period-navigation");
    if (periodNav)
      periodNav.hidden =
        !["today", "week", "month", "year"].includes(period) ||
        this.isStaticView(view) ||
        this.isDiscoveryView(view);
  },
  // Reports retain their human-only inputs. The dashboard uses the same
  // snapshot to switch sources without reloading on each click.
  workspaceRows(actor = "human") {
    const now = +this.model.localCutoff();
    if (
      this.workspaceSource !== this.activities ||
      this.workspaceLibraries !== this.libraries ||
      now < this.workspaceAsOf ||
      now >= this.workspaceNextEvent
    ) {
      this.workspaceSource = this.activities;
      this.workspaceLibraries = this.libraries;
      this.workspaceAsOf = now;
      this.workspaceNextEvent = Infinity;
      const rows = this.model
        .scopeActivities(this.activities, this.libraries)
        .filter((row) => {
          const time = +this.model.dateOf(row.timestamp);
          if (time > now)
            this.workspaceNextEvent = Math.min(this.workspaceNextEvent, time);
          return time <= now;
        });
      // Records is the only view that includes auxiliary receipts. All other
      // views, including reports and the sharing dialog, use research rows.
      this.workspaceByActor = new Map([
        ["records", rows],
        ["all", this.model.researchRows(rows)],
      ]);
    }
    if (!this.workspaceByActor.has(actor))
      this.workspaceByActor.set(
        actor,
        actor === "calls"
          ? this.model.filterActor(this.workspaceByActor.get("records"), "ai")
          : this.model.filterActor(this.workspaceByActor.get("all"), actor),
      );
    return this.workspaceByActor.get(actor);
  },
  // AI action breakdowns follow the visible Records category. There is no
  // second source selection to keep filtering the timeline after clearing it.
  activeActor() {
    return isAIType(this.activeType()) ? "ai" : "all";
  },
  activeType(view = this.view) {
    const type = this.byId?.("filter-type")?.value || "all";
    return view !== "activity" && isAIType(type) ? "all" : type;
  },
  scopedRows(actor = "all") {
    return this.model.scopeActivities(
      this.workspaceRows(actor),
      this.libraries,
      this.scope,
      this.groupId,
    );
  },
  setActivityType(type) {
    this.trendDetail = null;
    this.byId("filter-type").value = type;
    if (isAIType(type)) {
      this.colors.clear();
      this.activityColorsOpen = false;
    } else {
      this.selectedClients.clear();
    }
    this.page = 0;
    this.updateFilterPanel();
    this.render();
  },
  setScope(scope, groupId = null) {
    this.scope = scope;
    this.groupId = scope === "collaborative" ? groupId : null;
    this.reportFocus = null;
    this.milestoneFocus = null;
    this.focusedArticles = null;
    this.focusArticleLabel = "";
    this.collectionFocus = null;
    this.collectionParent = null;
    this.page = 0;
    this.renderScopeControls();
    this.render();
  },
  clearFocusFilters({ render = true } = {}) {
    this.trendDetail = null;
    this.hourFocus = null;
    this.reportFocus = null;
    this.milestoneFocus = null;
    this.focusedArticles = null;
    this.focusArticleLabel = "";
    this.collectionFocus = null;
    this.tags.clear();
    this.tagsExpanded = false;
    const tagSearch = this.byId?.("tag-search");
    if (tagSearch) tagSearch.value = "";
    this.colors.clear();
    this.selectedClients.clear();
    const filterType = this.byId?.("filter-type");
    if (filterType) filterType.value = "all";
    this.page = 0;
    this.updateFilterPanel();
    if (render) this.render();
  },
  renderFocusBanner(view = this.view) {
    const banner = this.byId?.("focus-filter");
    if (!banner) return;
    const type = this.activeType(view);
    const hasClients = isAIType(type) && this.selectedClients.size > 0;
    const hasType = type !== "all";
    const hasColors = Boolean(this.colors?.size);
    const hasTags = Boolean(this.tags?.size);
    const hasFocus = Boolean(
      this.reportFocus ||
        this.milestoneFocus ||
        this.focusedArticles ||
        this.collectionFocus ||
        this.hourFocus != null,
    );
    const hasTrend = view === "activity" && this.trendDetail?.size;
    const hasActivityFilter =
      hasType || hasColors || hasTags || hasClients || hasTrend;
    const active = hasFocus || hasActivityFilter;
    banner.hidden =
      !active ||
      this.isStaticView(view) ||
      this.isDiscoveryView(view) ||
      this.isRankingView(view);
    const back = this.byId?.("return-to-report");
    if (back) back.hidden = !this.reportFocus;
    const clearBtn = this.byId?.("clear-focus");
    if (clearBtn) {
      clearBtn.textContent = msg(
        hasActivityFilter ? "focus-clear-filters" : "focus-clear",
      );
    }
    if (!active) return;
    const parts = [];
    if (this.hourFocus != null) parts.push({ text: this.hourLabel() });
    if (hasTrend) {
      const labels = this.model.categoryDefinitions
        .filter((c) => !this.trendDetail.has(c.id))
        .map((c) => msg("category-" + c.id));
      parts.push({ text: msg("focus-type", { type: labels.join(" / ") }) });
    }
    if (this.reportFocus) {
      parts.push({
        text: msg("report-filter-label", { label: this.reportFocus.label }),
      });
    } else if (this.milestoneFocus) {
      parts.push({
        text: msg("focus-exploring", {
          label: msg("milestone-" + this.milestoneFocus + "-title"),
        }),
      });
    } else if (this.collectionFocus) {
      parts.push({
        text: msg("focus-collection", {
          label: this.collectionFocus.label || "",
        }),
      });
    } else if (this.focusedArticles && this.focusArticleLabel) {
      parts.push({
        text: msg("focus-exploring", { label: this.focusArticleLabel }),
      });
    }
    if (hasType) {
      parts.push({
        text: msg("focus-type", {
          type: msg(ACTION_IDS[type] || "filter-type-" + type),
        }),
      });
    }
    if (hasClients) {
      parts.push({
        text: msg("focus-clients", {
          clients: [...this.selectedClients].map(clientName).join(", "),
        }),
      });
    }
    if (hasColors) {
      parts.push({
        colors: [...this.colors],
        text: msg("focus-colors", { count: this.colors.size }),
      });
    }
    if (hasTags) {
      const sorted = [...this.tags].sort();
      const shown = sorted.slice(0, 3);
      const remaining = sorted.length - shown.length;
      const tagsText = remaining
        ? `${shown.join(", ")} +${remaining}`
        : shown.join(", ");
      parts.push({ text: msg("focus-tags", { tags: tagsText }) });
    }
    if (!parts.length) return;
    const labelEl = this.byId?.("focus-label");
    if (!labelEl) return;
    if (
      typeof labelEl.replaceChildren === "function" &&
      globalThis.document?.createElementNS
    ) {
      const nodes = [];
      parts.forEach((part, index) => {
        if (index > 0) nodes.push(this.node("span", "focus-filter-sep", "·"));
        if (part.colors) {
          const group = this.node("span", "focus-color-group");
          group.append(this.node("span", "", msg("focus-colors-prefix")));
          for (const color of part.colors) {
            const dot = this.node("span", "focus-color-dot");
            if (/^#[0-9a-f]{3,8}$/i.test(color))
              dot.style.backgroundColor = color;
            dot.title = color;
            dot.setAttribute("aria-label", color);
            group.append(dot);
          }
          nodes.push(group);
        } else {
          nodes.push(this.node("span", "", part.text));
        }
      });
      labelEl.replaceChildren(...nodes);
    } else {
      labelEl.textContent = parts.map((p) => p.text).join(" · ");
    }
  },
  resetFilters({ resetPeriod = false, collapseTags = false } = {}) {
    this.trendDetail = null;
    this.trendHidden.clear();
    this.trendLog = null;
    this.hourFocus = null;
    this.tags.clear();
    this.tagsExpanded = false;
    if (collapseTags) {
      this.activityTagsOpen = false;
      this.activityColorsOpen = false;
    }
    this.selectedClients.clear();
    const tagSearch = this.byId("tag-search");
    if (tagSearch) tagSearch.value = "";
    this.colors.clear();
    const filterType = this.byId("filter-type");
    if (filterType) filterType.value = "all";
    this.scope = "all";
    this.groupId = null;
    const groupSearch = this.byId("group-search");
    if (groupSearch) groupSearch.value = "";
    this.reportFocus = null;
    this.milestoneFocus = null;
    this.focusedArticles = null;
    this.focusArticleLabel = "";
    this.collectionFocus = null;
    this.collectionParent = null;
    this.page = 0;
    this.dailySort = null;
    const sort = this.byId("activity-sort");
    if (sort) sort.value = "recent";
    this.setActivityMoreOpen(false);
    if (resetPeriod) {
      const now = new Date();
      this.period = "month";
      this.periodAnchor = now;
      this.viewedDays.clear();
      this.customDateFrom = this.model.dayKey(
        new Date(now.getFullYear(), now.getMonth(), 1),
      );
      this.customDateTo = this.model.dayKey(now);
      if (!this.isRankingView()) {
        this.syncCustomDateInputs(this.view);
        this.syncPeriodToolbar(this.view);
      }
    }
    this.renderScopeControls();
    this.updateFilterPanel();
  },
  resetRankingFilters() {
    const now = new Date();
    this.rankingPeriod = "month";
    this.rankingPeriodAnchor = now;
    this.rankingViewedDays.clear();
    this.rankingDateFrom = this.model.dayKey(
      new Date(now.getFullYear(), now.getMonth(), 1),
    );
    this.rankingDateTo = this.model.dayKey(now);
    this.rankSort = null;
    if (this.isRankingView()) {
      this.syncCustomDateInputs("rankings");
      this.syncPeriodToolbar("rankings");
    }
  },
  refreshDashboard() {
    return this.loadData({ keepPage: true });
  },
  resetDashboard() {
    if (this.isRankingView()) {
      this.resetRankingFilters();
    } else if (["overview", "activity"].includes(this.view)) {
      this.resetFilters({ resetPeriod: true, collapseTags: true });
    }
    this.render();
  },
  activeFilterCount() {
    return (
      this.tags.size +
      this.colors.size +
      (this.milestoneFocus || this.reportFocus ? 1 : 0) +
      (this.activeActor() === "ai" ? this.selectedClients.size : 0) +
      (this.activeType() !== "all" || this.trendDetail?.size ? 1 : 0) +
      (["overview", "activity"].includes(this.view) && this.scope !== "all"
        ? 1
        : 0)
    );
  },
  renderScopeControls() {
    this.byId("workspace-scope").hidden = !["overview", "activity"].includes(
      this.view,
    );
    globalThis.document.querySelectorAll("[data-scope]").forEach((button) => {
      const selected = button.dataset.scope === this.scope;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    this.byId("group-filter").hidden =
      this.scope !== "collaborative" ||
      !["overview", "activity"].includes(this.view);
    const select = this.byId("group-select"),
      query = this.byId("group-search").value.trim().toLocaleLowerCase();
    const groups = this.libraries
      .filter((l) => l.type === "group")
      .sort((a, b) =>
        a.name.localeCompare(b.name, appLocale(), { numeric: true }),
      );
    if (
      this.groupId != null &&
      !groups.some((l) => String(l.id) === String(this.groupId))
    )
      this.groupId = null;
    select.replaceChildren(this.node("option", "", msg("group-all")));
    select.firstChild.value = "";
    for (const library of groups) {
      if (
        String(library.id) !== String(this.groupId) &&
        query &&
        !library.name.toLocaleLowerCase().includes(query)
      )
        continue;
      const option = this.node("option", "", library.name);
      option.value = String(library.id);
      select.append(option);
    }
    select.value = this.groupId == null ? "" : String(this.groupId);
    this.byId("group-search").hidden = groups.length <= 8;
    this.text(
      "group-count",
      msg(countId("group-count", groups.length), { count: groups.length }),
    );
  },
  switchView(view) {
    if (!DASHBOARD_VIEWS.includes(view)) return;
    if (this.view === "skills" && view !== "skills") this.leaveSkills?.();
    if (this.view === "insights" && view !== "insights")
      this.suspendRadar?.(view);
    if (this.view === "profile" && view !== "profile") this.suspendProfile?.();
    if (this.view === "reports" && view !== "reports") {
      this.resetRecap?.({
        keepPosition: view === "activity" && Boolean(this.reportFocus),
      });
    }
    if (view !== "activity") this.reportFocus = null;
    if (["overview", "activity", "rankings"].includes(this.view))
      this.saveCustomDateInputs(this.view);
    if (view !== "activity") this.trendDetail = null;
    this.view = view;
    this.debug?.("switch view", view);
    this.text("page-title", msg("view-" + view + "-title"));
    this.syncActivityError();
    const status = this.byId("dashboard-status");
    status.hidden = !this.usesTimeline() || !status.textContent;
    this.byId("page-subtitle").hidden = [
      "overview",
      "activity",
      "rankings",
      "milestones",
      "reports",
      "profile",
      "insights",
      "connectors",
      "skills",
      "settings",
    ].includes(view);
    this.text("page-subtitle", msg("view-" + view + "-subtitle"));
    if (this.byId("ranking-summary"))
      this.byId("ranking-summary").hidden = view !== "rankings";
    const milestoneSummary = this.byId("milestone-summary");
    if (milestoneSummary) milestoneSummary.hidden = view !== "milestones";
    const rankingControl = this.byId("ranking-control");
    if (rankingControl) rankingControl.hidden = view !== "rankings";
    for (const name of DASHBOARD_VIEWS) {
      const panel = this.byId("view-" + name);
      if (panel) panel.hidden = name !== view;
    }
    globalThis.document.querySelectorAll("[data-view]").forEach((el) => {
      const selected =
        el.dataset.view === (view === "reports" ? "milestones" : view);
      el.classList.toggle("selected", selected);
      if (selected) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
    this.renderScopeControls();
    if (["overview", "activity", "rankings"].includes(view))
      this.syncCustomDateInputs(view);
    this.syncPeriodToolbar(view);
    if (this.isRankingView(view) ? this.rankingRange : this.range)
      this.updatePeriodNavigation();
    globalThis.document.querySelector(".toolbar").hidden =
      this.isStaticView(view) || this.isDiscoveryView(view);
    const settingsToolbar = this.byId("settings-toolbar");
    if (settingsToolbar) settingsToolbar.hidden = view !== "settings";
    const recapActions = this.byId("recap-actions");
    if (recapActions) recapActions.hidden = view !== "reports";
    const reportsToolbar = this.byId("reports-toolbar");
    if (reportsToolbar) reportsToolbar.hidden = view !== "reports";
    for (const [id, destination] of [
      ["report-tools", "reports"],
      ["settings-tools", "settings"],
      ["milestones-toolbar", "milestones"],
      ["profile-open-radar", "profile"],
      ["profile-toolbar", "profile"],
      ["discovery-toolbar", "insights"],
      ["connectors-toolbar", "connectors"],
      ["skills-toolbar", "skills"],
    ]) {
      const bar = this.byId(id);
      if (bar) bar.hidden = view !== destination;
    }
    this.updateFilterPanel();
    this.setActivityMoreOpen(false);
    this.renderFocusBanner(view);
    // Milestones need the full timeline. Entering the view from a windowed
    // dashboard must fetch it; renderMilestones() paints once loadData() ends.
    if (view === "milestones" && this.manager) void this.ensureAllActivities();
    if (
      this.ready &&
      ((view === "activity" &&
        this.manager?.annotationTitleRevision !== this.titleRevision) ||
        (["overview", "activity", "rankings"].includes(view) &&
          this.activityRevision !== this.loadedActivityRevision))
    )
      void this.loadData({ keepPage: true });
    if (this.ready) {
      if (["overview", "activity", "rankings"].includes(view)) this.render();
      if (view === "milestones") {
        this.renderMilestones();
        void this.refreshPublications();
      }
      if (view === "reports") this.renderReports?.({ entering: true });
    }
    this.renderDiscovery();
    if (view === "settings") this.renderSettings?.();
    if (view === "connectors") void this.refreshConnectors?.();
    if (view === "skills") void this.refreshSkills?.();
    const workspaceScroll =
      globalThis.document.querySelector(".workspace-scroll");
    if (workspaceScroll) workspaceScroll.scrollTop = 0;
    const workspace = globalThis.document.querySelector(".workspace");
    if (workspace) workspace.scrollTop = 0;
    this.updatePageTour?.();
  },
  setPeriod(period) {
    const now = new Date();
    const activePeriod = this.getPeriod();
    let anchor = this.getPeriodAnchor() || now;
    const viewed = this.getViewedDays();
    if (period === "today" && activePeriod === "month") {
      const month = this.model.dayKey(anchor).slice(0, 7);
      anchor = this.model.dateOf(
        viewed.get(month) ||
          (month === this.model.dayKey(now).slice(0, 7)
            ? this.model.dayKey(now)
            : month + "-01"),
      );
    }
    if (period === "today")
      viewed.set(
        this.model.dayKey(anchor).slice(0, 7),
        this.model.dayKey(anchor),
      );
    this.setPeriodAnchor(anchor);
    this.setPeriodValue(period);
    if (!this.isRankingView()) {
      this.hourFocus = null;
      this.page = 0;
    }
    this.syncPeriodToolbar();
    this.render();
  },
  shiftSelectedPeriod(direction) {
    const activePeriod = this.getPeriod();
    if (!["today", "week", "month", "year"].includes(activePeriod)) return;
    this.setPeriodAnchor(
      this.model.shiftPeriod(
        activePeriod,
        this.getPeriodAnchor() || new Date(),
        direction,
      ),
    );
    this.setPeriod(activePeriod);
  },
  updatePeriodNavigation() {
    const activePeriod = this.getPeriod();
    const visible =
      ["today", "week", "month", "year"].includes(activePeriod) &&
      !this.isStaticView() &&
      !this.isDiscoveryView();
    this.byId("period-navigation").hidden = !visible;
    if (!visible) return;
    const now = new Date(),
      current = this.model.periodRange(activePeriod, now),
      range = this.isRankingView() ? this.rankingRange : this.range;
    if (!range) return;
    const same = +range.start === +current.start;
    const unit = msg(
      "unit-" +
        { today: "day", week: "week", month: "month", year: "year" }[
          activePeriod
        ],
    );
    this.byId("period-next").disabled = +range.start >= +current.start;
    this.byId("period-previous").setAttribute(
      "aria-label",
      msg("period-previous", { unit }),
    );
    this.byId("period-next").setAttribute(
      "aria-label",
      msg("period-next", { unit }),
    );
    this.text("period-current", "↺");
    this.byId("period-current").title = msg("period-current-" + activePeriod);
    this.byId("period-current").setAttribute(
      "aria-label",
      msg("period-return-" + activePeriod),
    );
    this.byId("period-current").disabled = same;
    const format = { year: "numeric", month: "short", day: "numeric" };
    const label =
      activePeriod === "today"
        ? this.date(range.start, format)
        : new Intl.DateTimeFormat(appLocale(), format).formatRange(
            range.start,
            range.end,
          );
    this.text("selected-period", label);
    this.text(
      "period-partial",
      same ? msg("period-partial-" + activePeriod) : "",
    );
  },
  toggleActivityTags() {
    this.activityTagsOpen = !this.activityTagsOpen;
    if (this.activityTagsOpen) this.activityColorsOpen = false;
    this.updateFilterPanel();
  },
  toggleActivityColors() {
    this.activityColorsOpen = !this.activityColorsOpen;
    if (this.activityColorsOpen) this.activityTagsOpen = false;
    this.updateFilterPanel();
  },
  setClientMoreOpen(open) {
    if (open) this.setActivityMoreOpen(false);
    this.setDropdownOpen("client", open);
  },
  setActivityMoreOpen(open) {
    if (open) this.setClientMoreOpen(false);
    this.setDropdownOpen("activity", open);
  },
  setDropdownOpen(name, open) {
    const dropdown = this.byId(name + "-more-dropdown");
    const toggle = this.byId(name + "-more-toggle");
    if (!dropdown || !toggle) return;
    dropdown.hidden = !open;
    toggle.setAttribute("aria-expanded", String(Boolean(open)));
  },
  toggleActivityMore() {
    const dropdown = this.byId("activity-more-dropdown");
    if (!dropdown) return;
    this.setActivityMoreOpen(dropdown.hidden);
  },
  updateFilterPanel() {
    this.setClientMoreOpen(false);
    const colorsToggle = this.byId("activity-colors-toggle");
    colorsToggle.hidden = this.activeActor() === "ai";
    colorsToggle.setAttribute(
      "aria-expanded",
      String(!!this.activityColorsOpen),
    );
    this.byId("activity-color-panel").hidden =
      !this.activityColorsOpen || colorsToggle.hidden;
    this.byId("filter-panel").hidden = this.view !== "activity";
    this.byId("activity-tag-panel").hidden = !this.activityTagsOpen;
    this.byId("activity-tags-toggle").setAttribute(
      "aria-expanded",
      String(!!this.activityTagsOpen),
    );
    if (this.ready && this.view === "activity" && this.activityTagsOpen)
      this.renderTagFilters();
  },
  appendNoteItem(parent, item) {
    const li = this.node("li", "");
    li.append(
      this.node("strong", "", item.title),
      this.node("span", "", item.text),
    );
    parent.append(li);
  },
  whatsNewNotes() {
    const version = String(Zotero.ZoTracer?.version || "");
    if (!version) return null;
    const notes = releaseNotesFor(version, appLocale());
    return notes ? { version, notes } : null;
  },
  maybeShowWhatsNew() {
    if (this.whatsNewShown) return;
    if (typeof this.manager?.takeWhatsNew !== "function") return;
    const data = this.whatsNewNotes();
    if (!data) return;
    if (!this.manager.takeWhatsNew(data.version)) return;
    this.whatsNewShown = true;
    this.renderWhatsNewBanner(data);
  },
  renderWhatsNewBanner(data) {
    const host = this.byId("workspace-scroll");
    if (!host) return;
    this.byId("whats-new-banner")?.remove();
    const banner = this.node("div", "whats-new-banner");
    banner.id = "whats-new-banner";
    const copy = this.node("div", "whats-new-banner-copy");
    const first = data.notes.items[0];
    copy.append(
      this.node(
        "strong",
        "whats-new-banner-title",
        msg("whats-new-banner-title", { version: data.version }),
      ),
      this.node("p", "whats-new-banner-text", `${first.title} · ${first.text}`),
    );
    const actions = this.node("div", "whats-new-banner-actions");
    const open = this.node("button", "settings-button", msg("whats-new-open"));
    open.type = "button";
    open.id = "whats-new-open";
    open.addEventListener("click", () => {
      banner.remove();
      this.openWhatsNew(data);
    });
    const dismiss = this.node(
      "button",
      "text-button",
      msg("whats-new-dismiss"),
    );
    dismiss.type = "button";
    dismiss.id = "whats-new-dismiss";
    dismiss.addEventListener("click", () => banner.remove());
    actions.append(open, dismiss);
    banner.append(copy, actions);
    host.insertBefore(banner, host.firstChild || null);
  },
  openRelease(version) {
    if (!releaseNotesVersions().includes(version)) return;
    this.byId("whats-new-banner")?.remove();
    this.openWhatsNew({
      version,
      notes: releaseNotesFor(version, appLocale()),
    });
  },
  openWhatsNewForCurrentVersion() {
    const data = this.whatsNewNotes();
    if (data) this.openWhatsNew(data);
  },
  openWhatsNew(data) {
    this.byId("whats-new-backdrop")?.remove();
    const doc = globalThis.document;
    if (!doc) return;
    const previousFocus = doc.activeElement;
    const backdrop = this.node("div", "dialog-backdrop");
    backdrop.id = "whats-new-backdrop";
    const panel = this.node("section", "dashboard-dialog whats-new-dialog");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "whats-new-heading");
    const heading = this.node("div", "dialog-heading");
    const title = this.node("h2", "", msg("whats-new-title"));
    title.id = "whats-new-heading";
    const close = this.node("button", "dialog-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", msg("whats-new-dismiss"));
    heading.append(title, close);
    const history = this.node("div", "whats-new-history");
    for (const version of releaseNotesVersions()) {
      const notes = releaseNotesFor(version, appLocale());
      if (!notes) continue;
      const details = this.node("details", "whats-new-version");
      details.open = version === data.version;
      const summary = this.node(
        "summary",
        "whats-new-version-head",
        "ZoTracer v" +
          version +
          (version === data.version ? " · " + msg("whats-new-current") : ""),
      );
      const list = this.node("ul", "whats-new-list");
      for (const item of notes.items) this.appendNoteItem(list, item);
      details.append(summary, list);
      history.append(details);
    }
    const actions = this.node("div", "whats-new-actions");
    const dismiss = this.node(
      "button",
      "settings-button",
      msg("whats-new-dismiss"),
    );
    dismiss.type = "button";
    actions.append(dismiss);
    panel.append(heading, history, actions);
    backdrop.append(panel);
    const closeDialog = () => {
      backdrop.remove();
      doc.removeEventListener("keydown", onKey);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
    const onKey = (event) => {
      if (event.key === "Escape") closeDialog();
    };
    close.addEventListener("click", closeDialog);
    dismiss.addEventListener("click", closeDialog);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeDialog();
    });
    doc.addEventListener("keydown", onKey);
    (doc.body || doc.documentElement).append(backdrop);
    close.focus?.();
  },
  focusedRows() {
    if (this.reportFocus) return this.reportActivityRows();
    const showRecords =
      this.view === "activity" &&
      !this.milestoneFocus &&
      !this.focusedArticles &&
      !this.collectionFocus &&
      !this.trendDetail?.size;
    const rows = this.scopedRows(showRecords ? "records" : "all");
    if (this.milestoneFocus) {
      // Refresh the contributing records with the full history, including new visits.
      const badge = this.getMilestones().find(
        (m) => m.id === this.milestoneFocus,
      );
      return badge ? this.model.milestoneEvidence(rows, badge).evidence : [];
    }
    if (this.focusedArticles)
      return this.model.filterArticleTargets(rows, (article) =>
        this.focusedArticles.has(this.model.articleKey(article)),
      );
    if (!this.collectionFocus) return rows;
    const focus = this.collectionFocus;
    const group = this.model
      .collectionBreakdown(rows, this.relations, this.collections, focus.parent)
      .find((g) => g.id === focus.id);
    const ids = new Set(group?.activityIDs || []);
    const articles = new Set(group?.articleIDs || []);
    return this.model.filterArticleTargets(
      rows.filter((row) => ids.has(row.id)),
      (article, row) =>
        !row.linkedArticles?.length ||
        articles.has(this.model.articleKey(article)),
    );
  },
  hourLabel() {
    const hour = String(this.hourFocus).padStart(2, "0");
    return hour + ":00–" + hour + ":59";
  },
  currentShareSelection() {
    const ranking = this.isRankingView();
    const range = ranking ? this.rankingRange : this.range;
    if (!range || this.filterValid === false)
      return { rows: [], periodLabel: "", valid: false };
    const period = this.getPeriod();
    const formatter = new Intl.DateTimeFormat(appLocale(), {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    let periodLabel =
      period === "all"
        ? msg("period-caption-all")
        : formatter.formatRange(range.start, range.end);
    if (!ranking && this.hourFocus != null)
      periodLabel += " · " + this.hourLabel();
    // Only broad filter names belong in an exported image. Exclude client,
    // collection and tag names, which can identify a private project.
    const detail = [];
    if (!ranking && ["personal", "collaborative"].includes(this.scope))
      detail.push(msg("scope-" + this.scope));
    const type = ranking ? "all" : this.activeType();
    const category = this.model.categoryDefinitions.find((c) => c.id === type);
    const action = this.model.aiCategoryDefinitions.find((c) => c.id === type);
    if (category && type !== "ai") detail.push(msg("category-" + type));
    if (action)
      detail.push(
        msg(
          ["mcp_notes", "mcp_annotations"].includes(type)
            ? "share-" + action.labelId
            : action.labelId,
        ),
      );
    const rows = ranking
      ? this.rankingRows
      : this.model.researchRows(this.filtered);
    return {
      rows,
      actor: ranking ? "all" : this.activeActor(),
      periodLabel,
      range: { start: range.start, end: range.end, period },
      filterLabel: detail.join(" · "),
      valid:
        type !== "mcp_auxiliary" && (rows.length > 0 || !this.filtered.length),
    };
  },
  clearInvalidRange() {
    this.page = 0;
    this.tagCounts = new Map();
    this.byId("client-filter-field").hidden = true;
    this.setClientMoreOpen(false);
    this.availableTags = new Set();
    this.renderFocusBanner();
    if (this.view === "overview") {
      this.renderHeatmap();
      this.renderHistory();
      this.renderCollections();
    }
    this.renderActivity();
    this.byId("tag-show-more").hidden = true;
    this.byId("overview-headline").replaceChildren("—");
    this.byId("agent-details").hidden = true;
    this.text("agent-summary", "");
    this.stopCategoryMap?.();
    this.stopCategoryMap = null;
    for (const id of [
      "stat-days",
      "stat-average",
      "stat-total",
      "stat-articles",
      "trend-caption",
      "tag-result-count",
    ]) {
      this.text(id, "—");
      this.byId(id)?.removeAttribute?.("title");
    }
    for (const id of [
      "category-keys",
      "category-cards",
      "agent-chart",
      "activity-trend",
      "trend-presets",
      "trend-legend",
      "stat-comparison",
      "delta-articles",
      "delta-total",
      "delta-days",
      "delta-average",
      "daily-rows",
      "activity-type-filters",
      "tag-filters",
      "selected-tags",
      "color-filters",
      "client-filters",
      "client-more-dropdown",
    ])
      this.byId(id)?.replaceChildren?.();
    const expand = this.byId("expand-trend");
    if (expand) expand.disabled = true;
  },
  render() {
    if (!this.ready) return;
    const now = new Date();
    if (["overview", "activity", "rankings"].includes(this.view))
      this.saveCustomDateInputs();
    const range = this.selectedRange("activity", now);
    const rankingRange = this.selectedRange("rankings", now);
    // Fetch a wider window before publishing any selection that depends on it.
    const needed = this.activityWindowStart(now, range, rankingRange);
    if (this.loadedFrom !== null && needed < this.loadedFrom) {
      this.filterValid = false;
      void this.loadData();
      return;
    }
    const ranking = this.isRankingView();
    this.range = range;
    this.rankingRange = rankingRange;
    this.filterValid = Boolean(ranking ? this.rankingRange : this.range);
    if (this.period === "custom" && this.range)
      this.periodAnchor = new Date(this.range.start);
    if (this.rankingPeriod === "custom" && this.rankingRange)
      this.rankingPeriodAnchor = new Date(this.rankingRange.start);
    // Top Focus uses its own period and all sources.
    this.rankingRows = this.rankingRange
      ? this.model.filterActivities(
          this.workspaceRows("all"),
          this.rankingRange,
        )
      : [];
    const options = {
      type: this.activeType(),
      clients: this.activeActor() === "ai" ? [...this.selectedClients] : [],
      tags: [...this.tags],
      colors: [...this.colors],
    };
    const focused = trendRows(this.focusedRows(), this.trendDetail);
    this.nonPeriodFiltered = this.model.filterActivities(focused, options);
    this.filtered = this.range
      ? this.model.filterActivities(this.nonPeriodFiltered, this.range)
      : [];
    // Independent pages should still load when a custom workspace date is missing.
    if (this.view === "milestones") this.renderMilestones();
    if (this.view === "reports") this.renderReports?.();
    if (!this.filterValid) {
      if (this.isStaticView() || this.isDiscoveryView()) return;
      if (ranking) this.renderRankings();
      else this.clearInvalidRange();
      this.notice(msg("error-invalid-range"), "error");
      return;
    }
    this.notice("");
    this.updatePeriodNavigation();
    if (ranking) {
      this.renderRankings();
      return;
    }
    const expand = this.byId("expand-trend");
    if (expand) expand.disabled = false;
    this.byId("clear-filters").disabled = !this.activeFilterCount();
    this.renderFocusBanner();
    this.renderFilters(focused, options);
    if (this.view === "overview") this.renderOverview();
    this.renderActivity();
    this.renderRankings();
  },
  renderFilters(focused, options) {
    // Each facet reflects the selected period and all the other filters.
    const without = (key, active) =>
      active
        ? this.model.filterActivities(focused, {
            ...this.range,
            ...options,
            [key]: undefined,
          })
        : this.filtered;
    this.tagCounts = this.model.tagActivityCounts(
      without("tags", this.tags.size),
    );
    this.availableTags = new Set(this.tagCounts.keys());
    this.renderTagFilters();
    // "All" also clears the agent filter. Its count previews that destination.
    const typeRows = without("type", options.type !== "all");
    const allCount = options.clients.length
      ? this.model.filterActivities(focused, {
          ...this.range,
          ...options,
          type: "all",
          clients: [],
        }).length
      : typeRows.length;
    this.renderActivityTypes(typeRows, allCount);
    if (this.view === "activity")
      this.renderClientFilters(
        this.activeActor() === "ai"
          ? without("clients", this.selectedClients.size)
          : [],
      );
    this.renderColorFilters(without("colors", this.colors.size));
  },
  renderClientFilters(rows) {
    const counts = this.model.clientActivityCounts(rows);
    // Leave a selected source removable if another filter empties its results.
    for (const client of this.selectedClients)
      if (!counts.has(client)) counts.set(client, 0);
    const field = this.byId("client-filter-field");
    const top = this.byId("client-filters");
    const more = this.byId("client-more-dropdown");
    const toggle = this.byId("client-more-toggle");
    this.setClientMoreOpen(false);
    top.replaceChildren();
    more.replaceChildren();
    field.hidden = this.activeActor() !== "ai" || counts.size === 0;
    toggle.hidden = counts.size <= 5;
    if (field.hidden) return;
    this.text("client-all-count", this.number(rows.length));
    this.byId("client-all").setAttribute(
      "aria-pressed",
      String(!this.selectedClients.size),
    );
    let hasMoreSelected = false;
    let position = 0;
    for (const [client, count] of counts) {
      const index = position++;
      const inline = index < 5;
      const name = clientName(client);
      const selected = this.selectedClients.has(client);
      const label = name + " · " + this.number(count);
      const button = this.node(
        "button",
        inline ? "client-filter" : "activity-more-item",
      );
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(selected));
      if (inline && client !== "unknown") {
        const icon = this.node("img");
        icon.setAttribute("src", clientIcon(client));
        icon.setAttribute("alt", "");
        button.append(icon);
      }
      if (!inline) hasMoreSelected ||= selected;
      button.append(this.node("span", "", name));
      button.append(this.node("strong", "", this.compact(count)));
      button.addEventListener("click", () => {
        if (selected) this.selectedClients.delete(client);
        else this.selectedClients.add(client);
        this.page = 0;
        this.render();
        (inline ? top.children[index] : toggle)?.focus?.();
      });
      (inline ? top : more).append(button);
    }
    toggle.classList.toggle("selected", hasMoreSelected);
  },
  renderColorFilters(rows) {
    const counts = new Map();
    for (const { annotationColor: color } of rows) {
      if (color) counts.set(color, (counts.get(color) || 0) + 1);
    }
    for (const color of this.colors)
      if (!counts.has(color)) counts.set(color, 0);
    const palette = this.byId("color-filters");
    palette.replaceChildren();
    this.byId("clear-colors").disabled = !this.colors.size;
    if (!counts.size)
      palette.appendChild(
        this.node("span", "subtle", msg("filter-colors-empty")),
      );
    for (const [color, count] of counts) {
      const selected = this.colors.has(color);
      const button = this.node(
        "button",
        "filter-chip color-choice" + (selected ? " selected" : ""),
      );
      button.type = "button";
      const dot = this.node("span", "color-filter");
      if (/^#[0-9a-f]{3,8}$/i.test(color)) dot.style.backgroundColor = color;
      button.append(dot, this.node("strong", "", this.compact(count)));
      button.title = color;
      button.setAttribute(
        "aria-label",
        msg("filter-color-aria", { color }) + " · " + this.number(count),
      );
      button.setAttribute("aria-pressed", String(selected));
      button.addEventListener("click", () => {
        if (selected) this.colors.delete(color);
        else this.colors.add(color);
        this.page = 0;
        this.render();
      });
      palette.appendChild(button);
    }
  },
  renderActivityTypes(rows, allCount = rows.length) {
    const parent = this.byId("activity-type-filters");
    parent.replaceChildren();
    const actor = this.activeActor();
    const counts = this.model.summarize(rows, actor);
    const choices = [{ id: "all", count: allCount }];
    const type = this.activeType();
    const auxiliary = rows.filter(this.model.isAuxiliary).length;
    const showCalls =
      auxiliary > 0 || type === "mcp_calls" || type === "mcp_auxiliary";
    if (showCalls)
      choices.push({
        id: "mcp_calls",
        labelId: "mcp-all-calls",
        count: counts.ai + auxiliary,
      });
    if (actor === "ai")
      choices.push({
        ...this.model.categoryDefinitions.find((c) => c.id === "ai"),
        count: counts.ai,
      });
    if (type !== "mcp_auxiliary" && type !== "mcp_calls")
      choices.push(...counts.categories);
    if (showCalls)
      choices.push({
        id: "mcp_auxiliary",
        labelId: "mcp-feature-auxiliary",
        color: "#4385ee",
        count: auxiliary,
      });
    for (const choice of choices) {
      const selected = this.byId("filter-type").value === choice.id;
      const button = this.node(
        "button",
        "activity-type-chip" + (selected ? " selected" : ""),
      );
      button.type = "button";
      button.setAttribute("aria-pressed", String(selected));
      button.setAttribute("data-activity-type", choice.id);
      const label = msg(
        choice.id === "all"
          ? "filter-type-all"
          : choice.labelId || "category-" + choice.id,
      );
      if (choice.id === "mcp_auxiliary" || choice.id === "ai") {
        button.title = msg(
          choice.id === "ai"
            ? "mcp-feature-research-hint"
            : "mcp-feature-auxiliary-hint",
        );
        button.setAttribute(
          "aria-label",
          label + " " + this.number(choice.count),
        );
      }
      const dot = this.node("i", "category-dot");
      dot.style.backgroundColor =
        choice.id === "ai" ? "var(--green)" : choice.color || "var(--muted)";
      button.append(
        dot,
        this.node("span", "", label),
        this.node("strong", "", this.compact(choice.count)),
      );
      button.addEventListener("click", () => {
        this.setActivityType(choice.id);
        parent.querySelector?.('[aria-pressed="true"]')?.focus();
      });
      parent.appendChild(button);
    }
  },
  tagFilterButton(tag, selected = false) {
    const button = this.node(
      "button",
      "filter-chip filter-tag-count" + (selected ? " selected" : ""),
    );
    button.type = "button";
    button.append(
      this.node("span", "filter-tag-name", tag),
      this.node(
        "span",
        "filter-tag-total",
        this.compact(this.tagCounts?.get(tag) || 0),
      ),
    );
    if (selected) button.append(this.node("span", "", "×"));
    return button;
  },
  renderTagFilters() {
    const parent = this.byId("tag-filters"),
      selected = this.byId("selected-tags");
    parent.replaceChildren();
    selected.replaceChildren();
    const toggle = (tag) => {
      if (this.tags.has(tag)) this.tags.delete(tag);
      else this.tags.add(tag);
      this.page = 0;
      this.render();
    };
    for (const tag of [...this.tags].sort()) {
      const button = this.tagFilterButton(tag, true);
      button.title = tag;
      button.setAttribute("aria-label", msg("filter-remove-tag", { tag }));
      button.addEventListener("click", () => toggle(tag));
      selected.append(button);
    }
    selected.hidden = !this.tags.size;
    const choices = this.model.tagChoices(
      this.availableTags || [],
      this.tags,
      this.byId("tag-search").value,
      this.tagCounts,
    );
    const width = parent.getBoundingClientRect().width || 720;
    const limit = Math.max(2, Math.floor(width / 180) * 2);
    parent.classList.toggle("expanded", !!this.tagsExpanded);
    for (const tag of choices.slice(
      0,
      this.tagsExpanded ? choices.length : limit,
    )) {
      const button = this.tagFilterButton(tag);
      button.title = tag;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => toggle(tag));
      parent.append(button);
    }
    if (!choices.length)
      parent.append(
        this.node(
          "span",
          "subtle",
          this.byId("tag-search").value.trim()
            ? msg("filter-tags-none-match")
            : this.tags.size
              ? msg("filter-tags-all-selected")
              : msg("filter-tags-empty"),
        ),
      );
    const more = this.byId("tag-show-more");
    more.hidden = choices.length <= limit;
    more.textContent = msg(
      this.tagsExpanded ? "filter-show-fewer" : "filter-show-more",
    );
    more.setAttribute("aria-expanded", String(!!this.tagsExpanded));
    this.text(
      "tag-result-count",
      msg(countId("filter-available-tags", choices.length), {
        count: choices.length,
      }),
    );
  },
  renderHistory() {
    const rows = this.workspaceRows("all");
    const { scope, groupId, loadedFrom } = this;
    const cached = this.historyRequest;
    if (
      cached?.rows === rows &&
      cached.scope === scope &&
      cached.groupId === groupId &&
      cached.loadedFrom === loadedFrom
    )
      return;
    const request = { rows, scope, groupId, loadedFrom };
    this.historyRequest = request;
    const paint = ({ first, activeDays }) => {
      if (request !== this.historyRequest || globalThis.window?.closed) return;
      this.text(
        "all-active-days",
        msg("overview-all-active-days", { count: this.compact(activeDays) }),
      );
      this.text(
        "first-activity",
        first
          ? this.date(first, {
              year: "numeric",
              month: "short",
              day: "numeric",
            })
          : msg("overview-not-yet"),
      );
    };
    if (loadedFrom === null) {
      const days = this.model.daily(this.scopedRows());
      paint({ first: days.at(-1)?.date || null, activeDays: days.length });
      return;
    }
    // A recent activity page cannot establish the first date or lifetime
    // total. Keep the page usable while the smaller scoped query runs.
    this.text("all-active-days", "—");
    this.text("first-activity", "—");
    this.manager
      ?.getActivityHistory?.(scope, groupId, "all")
      .then(paint)
      .catch((error) => {
        if (request === this.historyRequest) this.historyRequest = null;
        this.debug?.("load activity history failed", error?.message || error);
      });
  },
  renderOverviewStats(stats) {
    const period = previousPeriod(this.period, this.range);
    const previous =
      period &&
      this.model.summarize(
        this.model.filterActivities(this.nonPeriodFiltered, period),
      );
    const values = (s) => ({
      total: s.total,
      articles: s.articles,
      days: s.activeDays,
      average: s.activeDays ? s.total / s.activeDays : 0,
    });
    const prior = previous && values(previous);
    const changes = new Intl.NumberFormat(appLocale(), {
      signDisplay: "exceptZero",
      maximumFractionDigits: 1,
    });
    for (const [id, value] of Object.entries(values(stats))) {
      const node = this.byId("stat-" + id);
      const exact = this.number(id === "average" ? +value.toFixed(1) : value);
      node.title = exact;
      node.textContent = exact.length > 6 ? this.compact(value) : exact;
      node.dataset.length = node.textContent.length;
      const delta = this.byId("delta-" + id);
      const comparable =
        prior &&
        (id !== "average" || (previous.activeDays && stats.activeDays));
      const diff = comparable ? value - prior[id] : 0;
      delta.textContent = comparable ? changes.format(diff) : period ? "—" : "";
      delta.title = comparable ? this.number(+prior[id].toFixed(1)) : "";
    }
    const note = this.byId("stat-comparison");
    note.textContent = "";
    note.title = "";
    if (period) {
      const dates = new Intl.DateTimeFormat(appLocale(), {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      const label = msg(
        period.current ? "report-compare-to-date" : "report-compare-previous",
      );
      note.textContent =
        label + " · " + dates.formatRange(period.start, period.end);
      note.title =
        period.start.toLocaleString(appLocale()) +
        " – " +
        period.end.toLocaleString(appLocale());
    }
  },
  renderOverview() {
    const stats = this.model.summarize(this.filtered);
    this.renderHeatmap();
    this.renderHistory();
    this.renderOverviewStats(stats);
    // Retain the localized live summary for screen readers.
    const headline = msg("overview-summary", {
      activities: countActivities(stats.total, "{activities}"),
      articles: countArticles(stats.articles, "{articles}"),
    });
    this.byId("overview-headline").replaceChildren(
      ...headline.split(/(\{activities\}|\{articles\})/).map((part) => {
        if (part === "{activities}")
          return this.node("strong", "", this.number(stats.total));
        if (part === "{articles}")
          return this.node("strong", "", this.number(stats.articles));
        return part;
      }),
    );
    this.renderCategoryMap(stats.categories);
    const agents = agentBreakdown(this.filtered);
    this.text(
      "agent-summary",
      agents.total
        ? countArticles(agents.articles, this.number(agents.articles))
        : "",
    );
    this.byId("agent-details").hidden = !agents.total;
    renderAgentChart(this, agents);
    this.renderTrend();
    this.renderDaily();
    this.renderCollections();
  },
  renderCategoryMap(categories) {
    const cards = this.byId("category-cards");
    const keys = this.byId("category-keys");
    this.stopCategoryMap?.();
    this.stopCategoryMap = null;
    cards.replaceChildren();
    keys.replaceChildren();
    if (!categories.some((c) => c.count > 0)) {
      cards.appendChild(
        this.node("div", "empty-inline", msg("activity-no-match")),
      );
      return;
    }
    const percent = new Intl.NumberFormat(appLocale(), {
      style: "percent",
      maximumFractionDigits: 1,
    });
    const create = (c) => {
      const name = msg("category-" + c.id);
      const value = this.number(c.count);
      const count = countActivities(c.count, value);
      const share =
        c.percent < 0.05
          ? "<" + percent.format(0.001)
          : percent.format(c.percent / 100);
      const description = msg("category-card-aria", {
        name,
        count,
        percent: share,
      });
      const card = this.node("button", "category-card");
      card.id = "overview-category-" + c.id;
      card.type = "button";
      card.setAttribute("data-category", c.id);
      card.setAttribute("aria-label", description);
      card.addEventListener("click", () => this.openActivityDetails(c.id));
      this.categoryHint?.(card, name, count, share);
      const key = this.node("label", "category-key");
      key.setAttribute("for", card.id);
      for (const el of [card, key]) {
        el.style.setProperty("--category-color", c.color);
        el.append(
          this.node("span", "category-label", name),
          this.node("strong", "category-value", value),
          this.node("span", "category-share", share),
        );
      }
      card.addEventListener("focus", () =>
        key.classList.toggle("focused", true),
      );
      card.addEventListener("blur", () =>
        key.classList.toggle("focused", false),
      );
      return { card, key };
    };
    this.stopCategoryMap = mountTreemap(cards, keys, categories, create);
  },
  renderHeatmap() {
    const { cells, months, columns } = buildDailyHeatmap(
      this.model,
      this.model.daily(this.nonPeriodFiltered),
      new Date(),
    );
    const grid = this.byId("activity-grid");
    grid.replaceChildren();
    const locale = appLocale();
    for (const { row, label } of heatmapWeekdays(locale)) {
      const day = this.node("span", "heatmap-weekday", label);
      day.style.gridRow = row + 2;
      day.setAttribute("aria-hidden", "true");
      grid.appendChild(day);
    }
    const month = new Intl.DateTimeFormat(locale, { month: "short" });
    for (const { col, date } of months) {
      const label = this.node("span", "heatmap-month", month.format(date));
      label.style.gridColumn = col + 2;
      if (col >= columns - 2) label.style.justifySelf = "end";
      label.setAttribute("aria-hidden", "true");
      grid.appendChild(label);
    }
    this.byId("activity-legend").replaceChildren(
      ...heatmapLabels.map((text, level) => {
        const label = this.node("span", "heatmap-band", text);
        label.dataset.level = String(level);
        return label;
      }),
    );

    const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
    // Use one tab stop, initially today, with key movement matching the grid.
    let active = cells.length - 1;
    const buttons = cells.map(({ col, row, date, count, level }, index) => {
      const button = this.node("button", "heatmap-cell");
      button.dataset.level = String(level);
      button.style.gridColumn = col + 2;
      button.style.gridRow = row + 2;
      button.dataset.day = date;
      button.title = msg("heatmap-cell-title", {
        date: dateFormat.format(this.model.dateOf(date)),
        count,
      });
      button.setAttribute("aria-label", button.title);
      button.tabIndex = index === active ? 0 : -1;
      button.addEventListener("focus", () => {
        buttons[active].tabIndex = -1;
        active = index;
        button.tabIndex = 0;
      });
      button.addEventListener("keydown", (event) => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        const target = {
          ArrowUp: index - 1,
          ArrowDown: index + 1,
          ArrowLeft: index - 7,
          ArrowRight: index + 7,
          Home: 0,
          End: cells.length - 1,
        }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        buttons[target]?.focus();
      });
      button.addEventListener("click", () => this.focusDay(date));
      grid.appendChild(button);
      return button;
    });
  },
  rankingMetrics() {
    return ["focusScore", "count", "reading", "annotations", "notes", "ai"];
  },
  rankingSort() {
    return this.rankSort || { key: "focusScore", direction: "descending" };
  },
  dailyColumns() {
    return [
      "date",
      "total",
      "articles",
      "reading",
      "annotations",
      "notes",
      "ai",
    ];
  },
  renderDaily() {
    const parent = this.byId("daily-rows");
    const metrics = this.dailyColumns().slice(1);
    parent.replaceChildren();
    for (const day of this.model.sortRows(
      this.model.daily(this.filtered),
      this.dailySort?.key || "date",
      this.dailySort?.direction || "descending",
    )) {
      const row = this.node("tr"),
        cell = this.node("td"),
        button = this.node(
          "button",
          "table-date",
          this.date(day.date + "T12:00:00", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
        );
      button.addEventListener("click", () => this.focusDay(day.date));
      cell.appendChild(button);
      row.appendChild(cell);
      for (const key of metrics) {
        const td = this.node("td");
        const value = this.compact(day[key]);
        if (key === "ai" && day.ai > 0) {
          const ai = this.node("button", "daily-ai-count", value);
          ai.type = "button";
          ai.title = [
            button.textContent,
            msg("category-ai"),
            countActivities(day.ai, this.number(day.ai)),
          ].join(" · ");
          ai.setAttribute("aria-label", ai.title);
          ai.addEventListener("click", (event) => {
            event.stopPropagation();
            this.focusDay(day.date, "ai");
          });
          td.appendChild(ai);
        } else {
          td.appendChild(
            this.node(key === "total" ? "strong" : "span", "", value),
          );
        }
        row.appendChild(td);
      }
      parent.appendChild(row);
    }
    if (!parent.childElementCount) {
      const row = this.node("tr"),
        cell = this.node("td", "empty-state", msg("daily-empty"));
      cell.colSpan = metrics.length + 1;
      row.appendChild(cell);
      parent.appendChild(row);
    }
  },
  setBreakdown(kind) {
    this.breakdown = kind;
    globalThis.document
      .querySelectorAll("[data-breakdown]")
      .forEach((button) => {
        const selected = button.dataset.breakdown === kind;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-selected", String(selected));
        button.tabIndex = selected ? 0 : -1;
      });
    this.byId("daily-breakdown-panel").hidden = kind !== "daily";
    this.byId("collection-breakdown-panel").hidden = kind !== "collections";
    if (kind === "collections") this.renderCollections();
  },
  renderCollections() {
    const index = this.model.collectionIndex(this.collections),
      parent = this.collectionParent,
      groups = this.model
        .collectionBreakdown(
          this.filtered,
          this.relations,
          this.collections,
          parent,
        )
        .filter(
          (group) => !["unfiled", "other", "unavailable"].includes(group.id),
        ),
      chart = this.byId("collection-chart"),
      crumbs = this.byId("collection-breadcrumbs");
    chart.replaceChildren();
    crumbs.replaceChildren();
    const navigate = (id) => {
      this.collectionParent = id;
      this.renderCollections();
    };
    const home = this.node("button", "text-button", msg("collections-all"));
    home.addEventListener("click", () => navigate(null));
    crumbs.hidden = !parent;
    crumbs.append(home);
    for (const key of index.get(parent)?.chain || []) {
      crumbs.append(this.node("span", "", "/"));
      const node = index.get(key),
        button = this.node("button", "text-button", node.name);
      button.disabled = key === parent;
      button.title = node.path;
      button.addEventListener("click", () => navigate(key));
      crumbs.append(button);
    }
    const max = Math.max(1, ...groups.map((g) => g.total));
    for (const group of groups) {
      const row = this.node("div", "collection-row"),
        button = this.node("button", "collection-activity"),
        heading = this.node("span", "collection-row-heading"),
        special = {
          unfiled: "collection-name-unfiled",
          other: "collection-name-other",
          unavailable: "collection-name-unavailable",
        }[group.id],
        name = special
          ? msg(special)
          : group.id.startsWith("direct:")
            ? msg("collection-name-direct")
            : group.name,
        path = group.id.startsWith("direct:")
          ? (index.get(parent)?.path || "") +
            " / " +
            msg("collection-path-direct")
          : group.path;
      heading.append(
        this.node("span", "collection-name", name),
        this.node("strong", "", this.compact(group.total)),
      );
      const track = this.node("span", "collection-bar-track"),
        bar = this.node("span", "collection-bar");
      bar.style.width = (group.total / max) * 100 + "%";
      for (const c of this.model.categoriesFor(group, this.activeActor())) {
        const segment = this.node("span");
        segment.style.width = (group[c.id] / group.total) * 100 + "%";
        segment.style.backgroundColor = c.color;
        bar.append(segment);
      }
      track.append(bar);
      button.append(heading, track);
      button.setAttribute(
        "aria-label",
        msg("collections-row-aria", {
          path,
          activities: countActivities(group.total),
          articles: countArticles(group.articles),
        }),
      );
      this.collectionHint?.(button, group);
      button.addEventListener("click", () => {
        this.reportFocus = null;
        this.milestoneFocus = null;
        this.focusedArticles = null;
        this.focusArticleLabel = "";
        this.collectionFocus = { id: group.id, parent, label: path };
        this.text("focus-label", msg("focus-collection", { label: path }));
        this.page = 0;
        this.openActivityDetails();
      });
      row.append(button);
      if (group.hasChildren) {
        const drill = this.node("button", "collection-drill");
        drill.append(this.icon("chevron"));
        drill.setAttribute(
          "aria-label",
          msg("collections-drill-aria", { path }),
        );
        drill.title = msg("collections-drill-title");
        drill.addEventListener("click", () => navigate(group.id));
        row.append(drill);
      }
      chart.append(row);
    }
    if (!groups.length)
      chart.append(this.node("div", "empty-inline", msg("collections-empty")));
  },
  openActivityDetails(category, client) {
    if (this.view !== "activity") {
      this.selectedClients.clear();
      if (client) this.selectedClients.add(client);
      const type = this.byId("filter-type");
      if (type) type.value = category ?? this.activeType();
    }
    if (category) this.page = 0;
    this.switchView("activity");
    if (category) {
      this.byId("activity-type-filters")
        .querySelector?.('[aria-pressed="true"]')
        ?.focus();
    }
  },
  focusDay(day, category) {
    this.periodAnchor = this.model.dateOf(day);
    this.viewedDays.set(day.slice(0, 7), day);
    this.focusRange(day, day, null, category);
  },
  focusRange(start, end, hour = null, category) {
    this.page = 0;
    this.period = "custom";
    this.hourFocus = hour;
    this.byId("date-from").value = start;
    this.byId("date-to").value = end;
    this.openActivityDetails(category);
  },
  focusArticles(keys, label) {
    if (this.isRankingView()) {
      this.hourFocus = null;
      this.scope = "all";
      this.groupId = null;
      this.tags.clear();
      this.colors.clear();
      const filterType = globalThis.document ? this.byId("filter-type") : null;
      if (filterType) filterType.value = "all";
      const tagSearch = globalThis.document ? this.byId("tag-search") : null;
      if (tagSearch) tagSearch.value = "";
      const groupSearch = globalThis.document
        ? this.byId("group-search")
        : null;
      if (groupSearch) groupSearch.value = "";
      this.period = this.rankingPeriod;
      this.periodAnchor = this.rankingPeriodAnchor
        ? new Date(this.rankingPeriodAnchor)
        : null;
      this.viewedDays = new Map(this.rankingViewedDays);
      this.customDateFrom = this.rankingDateFrom;
      this.customDateTo = this.rankingDateTo;
      this.renderScopeControls();
    }
    this.collectionFocus = null;
    this.reportFocus = null;
    this.milestoneFocus = null;
    this.focusedArticles = new Set(keys);
    this.focusArticleLabel = label || "";
    this.text("focus-label", msg("focus-exploring", { label }));
    this.page = 0;
    this.openActivityDetails();
  },
  isAnnotationTarget(row) {
    if (!row) return false;
    if (row.activityType === "delete_annotation" || row.event === "delete")
      return false;
    if (
      row.itemType !== "annotation" &&
      row.kind !== "annotation" &&
      !row.annotationKey &&
      !row.annotationId
    )
      return false;
    return Boolean(row.annotationKey || row.annotationId);
  },
  focusMainWindow() {
    const win = Zotero.getMainWindow?.();
    if (!win) return;
    if (
      win.STATE_MINIMIZED !== undefined &&
      win.windowState === win.STATE_MINIMIZED
    )
      win.restore?.();
    win.focus?.();
  },
  async selectArticle(articleId) {
    if (!articleId) return false;
    const pane = Zotero.getActiveZoteroPane?.();
    this.focusMainWindow();
    return pane?.selectItem?.(articleId);
  },
  async itemByKey(libraryId, key) {
    if (!libraryId || !key || !Zotero.Items) return null;
    if (Zotero.Items.getByLibraryAndKeyAsync)
      return Zotero.Items.getByLibraryAndKeyAsync(libraryId, key);
    return Zotero.Items.getByLibraryAndKey?.(libraryId, key) || null;
  },
  async openAnnotation(row) {
    const getItem = async (id) => {
      if (!id || !Zotero.Items) return null;
      return Zotero.Items.getAsync
        ? Zotero.Items.getAsync(id)
        : Zotero.Items.get?.(id) || null;
    };
    const libraryId = row.libraryId ?? row.libraryID;
    let annotationItem;
    let attachmentItem = null;
    try {
      annotationItem =
        (await getItem(row.annotationId)) ||
        (await this.itemByKey(libraryId, row.annotationKey));
      if (
        annotationItem?.deleted ||
        (annotationItem?.isAnnotation && !annotationItem.isAnnotation())
      )
        return this.selectArticle(row.articleId);
      const annotationKey = annotationItem?.key || row.annotationKey || null;
      const attachmentId =
        annotationItem?.parentItemID ||
        annotationItem?.parentID ||
        row.attachmentId ||
        null;
      attachmentItem =
        (await getItem(attachmentId)) ||
        (await this.itemByKey(libraryId, row.attachmentKey));
      if (attachmentItem?.deleted) return this.selectArticle(row.articleId);
      if (annotationKey && (attachmentItem || attachmentId)) {
        const location = { annotationID: annotationKey };
        this.focusMainWindow();
        if (attachmentItem && Zotero.FileHandlers?.open) {
          const opened = await Zotero.FileHandlers.open(attachmentItem, {
            location,
          });
          if (opened !== false) return true;
        } else if (attachmentId && Zotero.Reader?.open) {
          await Zotero.Reader.open(attachmentId, location);
          return true;
        }
      }
    } catch (error) {
      this.debug?.("open annotation failed", error?.message || String(error));
    }
    return this.selectArticle(
      row.articleId ||
        attachmentItem?.parentItemID ||
        attachmentItem?.parentID ||
        null,
    );
  },
  async openArticle(row) {
    if (!row) return;
    if (this.isAnnotationTarget(row)) return this.openAnnotation(row);
    if (row.articleId) return this.selectArticle(row.articleId);
    try {
      const item = await this.itemByKey(row.libraryId, row.articleKey);
      if (item && !item.deleted) return this.selectArticle(item.id);
    } catch (error) {
      this.debug?.("open article failed", error?.message || String(error));
    }
    return false;
  },
  normalizePageSize(value) {
    const parsed = Number.parseInt(String(value ?? "").trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return null;
    return Math.min(500, parsed);
  },
  setPageSize(value, options = {}) {
    const { persist = true, render = true, keepCustom = false } = options;
    const normalized = this.normalizePageSize(value);
    if (!normalized) return false;
    this.pageSize = normalized;
    this.page = 0;
    if (persist) {
      try {
        Zotero.Prefs.set(
          "extensions.zotero.zotracer.dashboard.activityPageSize",
          normalized,
          true,
        );
      } catch {
        // Ignore when running outside Zotero prefs.
      }
    }
    this.syncPageSizeControl(keepCustom);
    if (render && this.ready) this.renderActivity();
    return true;
  },
  syncPageSizeControl(forceCustom = false) {
    const select = this.byId("activity-page-size");
    const customInput = this.byId("activity-page-size-custom");
    if (!select || !customInput) return;
    const isPreset =
      !forceCustom && this.pageSizePresets.includes(this.pageSize);
    select.value = isPreset ? String(this.pageSize) : "custom";
    customInput.hidden = isPreset;
    if (!forceCustom && String(customInput.value) !== String(this.pageSize)) {
      customInput.value = String(this.pageSize);
    }
  },
  initPageSizeControl() {
    let saved;
    try {
      saved = Zotero.Prefs.get(
        "extensions.zotero.zotracer.dashboard.activityPageSize",
        true,
      );
    } catch {
      saved = null;
    }
    const normalized = this.normalizePageSize(saved);
    if (normalized) this.pageSize = normalized;
    const select = this.byId("activity-page-size");
    const customInput = this.byId("activity-page-size-custom");
    if (!select || !customInput) return;
    this.syncPageSizeControl();
    select.addEventListener("change", () => {
      if (select.value === "custom") {
        customInput.value = String(this.pageSize);
        this.syncPageSizeControl(true);
        customInput.focus();
        customInput.select?.();
        return;
      }
      this.setPageSize(select.value);
    });
    const applyCustom = (restoreOnInvalid, keepCustom) => {
      if (
        !this.setPageSize(customInput.value, { keepCustom }) &&
        restoreOnInvalid
      ) {
        customInput.value = String(this.pageSize);
        this.syncPageSizeControl(false);
      }
    };
    customInput.addEventListener("input", () => applyCustom(false, true));
    customInput.addEventListener("change", () => applyCustom(true, false));
    customInput.addEventListener("blur", () => applyCustom(true, false));
  },
  activityTime(timestamp, { end = timestamp, precise = false } = {}) {
    const clock = (value) =>
      this.model.dateOf(value).toLocaleTimeString(appLocale(), {
        hour: "numeric",
        minute: "2-digit",
        ...(precise ? { second: "2-digit" } : {}),
      });
    const startTime = clock(timestamp);
    const endTime = end === timestamp ? startTime : clock(end);
    return (
      this.date(timestamp) +
      " · " +
      startTime +
      (endTime === startTime ? "" : " – " + endTime)
    );
  },
  activityTexts(row, limit) {
    return [
      ...new Set(
        [row.annotationText, row.annotationComment, row.noteText]
          .map((value) => this.model.excerpt(value, limit))
          .filter(Boolean),
      ),
    ];
  },
  createExcerptNode(text, sourceRow, withTitle = true) {
    if (this.isAnnotationTarget(sourceRow)) {
      const button = this.node(
        "button",
        "operation-excerpt operation-excerpt-link",
        text,
      );
      if (withTitle && sourceRow.annotationTitle) {
        button.textContent = "";
        button.append(
          this.node(
            "strong",
            "annotation-heading",
            "AI · " + sourceRow.annotationTitle,
          ),
          this.node("span", "annotation-original", text),
        );
      }
      button.type = "button";
      button.title = msg("open-annotation-title");
      button.setAttribute(
        "aria-label",
        [msg("open-annotation-title"), sourceRow.annotationTitle, text]
          .filter(Boolean)
          .join(" · "),
      );
      button.addEventListener("click", () => this.openArticle(sourceRow));
      return button;
    }
    return this.node("p", "operation-excerpt", text);
  },
  activityArticleTitle(row) {
    if (this.model.isAuxiliary(row)) return "";
    // A batch is navigated through its linked list, never through the first hit.
    if (row.linkedArticles?.length > 1) return "";
    if (row.linkedArticles?.length) {
      const first = row.linkedArticles[0];
      return first.articleTitle || first.articleKey || msg("article-untitled");
    }
    if (row.articleTitle) return row.articleTitle;
    if (this.model.category(row) === "ai")
      return (
        row.articleKey ||
        this.libraries.find((l) => l.id === row.libraryId)?.name ||
        ""
      );
    const typeKey =
      { note: "discovery-note", annotation: "discovery-annotation" }[
        row.itemType
      ] || "action-fallback";
    return msg("article-standalone", { type: msg(typeKey) });
  },
  linkedArticleList(row) {
    const articles = row.linkedArticles;
    const container = this.node("div", "activity-linked-articles");
    const list = this.node("ol");
    const more = this.node("button", "text-button", msg("filter-show-more"));
    more.type = "button";
    let offset = 0;
    const appendPage = () => {
      const limit = Math.min(offset + 20, articles.length);
      for (; offset < limit; offset++) {
        const article = articles[offset];
        const title =
          article.articleTitle || article.articleKey || msg("article-untitled");
        const item = this.node("li");
        const open = this.node("button", "article-link", title);
        open.type = "button";
        open.disabled =
          !article.articleId && !(article.articleKey && article.libraryId);
        open.setAttribute("aria-label", msg("open-article-aria", { title }));
        open.addEventListener("click", () => this.openArticle(article));
        item.append(open);
        const library = this.libraries.find((l) => l.id === article.libraryId);
        const labels = [library?.name];
        if (
          row.event !== "search" &&
          row.event !== "write" &&
          article.firstOpenedAt != null &&
          article.firstOpenedAt <= +this.range?.end
        )
          labels.push(msg("mcp-opened"));
        if (labels.some(Boolean))
          item.append(
            this.node(
              "span",
              "activity-origin",
              labels.filter(Boolean).join(" · "),
            ),
          );
        list.appendChild(item);
      }
      more.hidden = offset >= articles.length;
    };
    more.addEventListener("click", appendPage);
    appendPage();
    container.append(list, more);
    return container;
  },
  renderActivityGroup(group) {
    const row = group.rows[0],
      category = this.model.category(row);
    const entry = this.node("article", "activity-entry");
    entry.dataset.category = category;
    const ai = isAIType(category);
    const auxiliary = this.model.isAuxiliary(row);
    const symbol = this.node("span", "activity-symbol");
    symbol.appendChild(
      this.icon(
        ai
          ? "sparkles"
          : category === "annotations"
            ? "pen"
            : category === "notes"
              ? "note"
              : category === "reading"
                ? "book"
                : "layers",
      ),
    );
    const content = this.node("div", "activity-group-content");
    const actions = this.node("div", "activity-actions");
    if (ai) {
      // Visits can involve more than one client, even for a single article.
      for (const [client, count] of this.model.clientActivityCounts(
        group.rows,
      )) {
        const services = new Set(
          group.rows
            .filter((op) => defaultModel.activityClient(op) === client)
            .map((op) =>
              op.client === "local-api"
                ? msg("mcp-local-title")
                : defaultModel.serviceName(op.service),
            ),
        );
        // A mixed visit is broken down by service in its expanded operations.
        const service = services.size === 1 ? [...services][0] : "";
        actions.appendChild(
          this.node(
            "span",
            "activity-caller",
            clientName(client) +
              (service ? " · " + service : "") +
              " · " +
              msg(countId("activity-call-count", count), {
                count: this.number(count),
              }),
          ),
        );
      }
      const label = auxiliary
        ? "mcp-feature-auxiliary"
        : "mcp-feature-research";
      const tier = this.node("span", "activity-action-badge", msg(label));
      tier.dataset.category = category;
      tier.title = msg(label + "-hint");
      actions.appendChild(tier);
    }
    // Show a single tool's specific operation. Mixed visits retain their
    // action subtotals and reveal each tool in the expanded details.
    if (ai && (group.rows.length === 1 || group.byTool)) {
      const tool = this.node(
        "span",
        "activity-tool",
        row.service || row.client === "local-api" || auxiliary
          ? this.operationLabel(row)
          : this.actionLabel(row),
      );
      tool.title = row.tool || "";
      actions.appendChild(tool);
    } else {
      for (const { type, itemType, count } of group.types) {
        const action = { activityType: type, itemType };
        const badge = this.node(
          "span",
          "activity-action-badge",
          this.actionLabel(action) +
            (count > 1 ? " ×" + this.compact(count) : ""),
        );
        badge.dataset.category = this.model.category(action);
        actions.appendChild(badge);
      }
    }
    const resultLabel = ai && this.mcpResultLabel(group.rows);
    if (resultLabel)
      actions.appendChild(this.node("span", "activity-results", resultLabel));
    content.appendChild(actions);
    const annotationIds = [
      ...new Set(
        group.rows
          .filter((item) => this.isAnnotationTarget(item))
          .map((item) => item.annotationKey || item.annotationId),
      ),
    ];
    const singleAnnotation =
      group.rows.every((item) => this.isAnnotationTarget(item)) &&
      annotationIds.length === 1
        ? group.rows.find((item) => this.isAnnotationTarget(item))
        : null;
    const articleTitle = this.activityArticleTitle(row);
    if (articleTitle) {
      const title = this.node("button", "article-link", articleTitle);
      title.type = "button";
      const target = row.linkedArticles?.[0] || row;
      title.disabled =
        !target.articleId &&
        !singleAnnotation &&
        !(target.articleKey && target.libraryId);
      title.addEventListener("click", () =>
        this.openArticle(
          singleAnnotation ||
            (target.articleId ? { articleId: target.articleId } : target),
        ),
      );
      content.appendChild(title);
    }
    if (!ai) {
      for (const label of new Set(
        group.rows.map((row) => this.originLabel(row)).filter(Boolean),
      ))
        content.append(this.node("p", "activity-origin", label));
    }
    const previewLength = 175;
    const previewMap = new Map();
    for (const groupRow of group.rows) {
      for (const text of this.activityTexts(groupRow, previewLength)) {
        const key = groupRow.annotationTitle
          ? JSON.stringify([
              groupRow.libraryId,
              groupRow.annotationKey,
              groupRow.annotationTitle,
            ])
          : text;
        if (!previewMap.has(key)) previewMap.set(key, [text, groupRow]);
      }
    }
    for (const [text, sourceRow] of [...previewMap.values()].slice(0, 2))
      content.appendChild(this.createExcerptNode(text, sourceRow));
    const tags = [
      ...new Set(group.rows.flatMap((row) => this.model.tagNames(row))),
    ].slice(0, 5);
    if (tags.length) {
      const list = this.node("div", "activity-tags");
      for (const tag of tags) list.appendChild(this.node("span", "", tag));
      content.appendChild(list);
    }
    // Compare raw length so truncated HTML cannot hide a longer note.
    if (
      group.rows.length > 1 ||
      ai ||
      singleAnnotation ||
      row.annotationTitle ||
      row.annotationAIComment ||
      [row.annotationText, row.annotationComment, row.noteText].some(
        (text) => text?.length > previewLength,
      )
    )
      content.appendChild(this.activityDetails(group));
    const time = this.node(
      "time",
      "activity-time",
      this.activityTime(group.start, { end: group.end }),
    );
    entry.append(symbol, content, time);
    return entry;
  },
  activityDetails(group) {
    const row = group.rows[0];
    const details = this.node("details", "activity-group-details");
    const summary = this.node(
      "summary",
      "",
      row.linkedArticles?.length
        ? msg("mcp-linked-articles", {
            count: this.number(row.linkedArticles.length),
          })
        : group.rows.length === 1 || isAIType(this.model.category(row))
          ? msg("activity-show-details")
          : msg("activity-group-details", {
              count: this.compact(group.rows.length),
            }),
    );
    const operations = this.node("div", "activity-group-operations");
    details.append(summary, operations);
    let loaded = false;
    details.addEventListener("toggle", async () => {
      if (!details.open || loaded) return;
      loaded = true;
      operations.replaceChildren(
        this.node("p", "settings-note", msg("status-loading")),
      );
      try {
        const full = await this.fullRows(group.rows);
        const lookup = new Map(full.map((row) => [row.id, row]));
        operations.replaceChildren();
        for (const source of group.rows) {
          const operation = { ...source, ...(lookup.get(source.id) || {}) };
          const item = this.node("div", "activity-group-operation");
          item.append(
            this.node(
              "span",
              "activity-action",
              this.operationLabel(operation),
            ),
            this.node(
              "time",
              "activity-time",
              this.activityTime(operation.timestamp, { precise: true }),
            ),
          );
          if (this.isAnnotationTarget(operation)) {
            const locate = this.node(
              "button",
              "text-button operation-locate",
              msg("open-annotation-action"),
            );
            locate.type = "button";
            locate.title = msg("open-annotation-title");
            locate.setAttribute("aria-label", msg("open-annotation-title"));
            locate.addEventListener("click", () => this.openArticle(operation));
            item.append(locate);
          }
          const origin = this.originLabel(operation);
          if (origin) item.append(this.node("p", "activity-origin", origin));
          if (operation.linkedArticles?.length)
            item.appendChild(this.linkedArticleList(operation));
          this.activityTexts(operation, Infinity).forEach((text, i) =>
            item.appendChild(this.createExcerptNode(text, operation, i === 0)),
          );
          if (operation.annotationAIComment)
            item.append(
              this.node(
                "p",
                "operation-excerpt annotation-ai-note",
                "AI · " + operation.annotationAIComment,
              ),
            );
          operations.appendChild(item);
        }
      } catch (error) {
        loaded = false;
        operations.replaceChildren(
          this.node("p", "settings-note", String(error?.message || error)),
        );
      }
    });
    return details;
  },
  renderActivity() {
    const parent = this.byId("activity-list");
    parent.replaceChildren();
    parent.scrollTop = 0;
    const ordered =
      this.byId("activity-sort").value === "oldest"
        ? [...this.filtered].reverse()
        : this.filtered;
    const groups = this.model.groupActivities(
      ordered,
      this.workspaceRows(this.activeActor() === "ai" ? "calls" : "records"),
    );
    const pages = Math.max(1, Math.ceil(groups.length / this.pageSize));
    this.page = Math.min(this.page, pages - 1);
    const selected = groups.slice(
      this.page * this.pageSize,
      (this.page + 1) * this.pageSize,
    );
    for (const group of selected)
      parent.appendChild(this.renderActivityGroup(group));
    if (!ordered.length && this.filterValid !== false) {
      const empty = this.node("div", "empty-state");
      const noAI =
        this.activeActor() === "ai" && !this.workspaceRows("calls").length;
      const noMatch =
        this.loadedFrom !== null || this.workspaceRows("records").length > 0;
      empty.append(
        this.node(
          "strong",
          "",
          msg(noMatch ? "activity-no-match" : "activity-empty-title"),
        ),
        this.node(
          "span",
          "",
          noAI
            ? msg("mcp-empty", { connector: msg("nav-connectors") })
            : msg("activity-empty-hint"),
        ),
      );
      if (noMatch) {
        const reset = this.node("button", "text-button", msg("filter-reset"));
        reset.type = "button";
        reset.addEventListener("click", () => this.resetDashboard());
        empty.append(reset);
      }
      parent.appendChild(empty);
    }
    const auxiliary = ordered.filter(this.model.isAuxiliary).length;
    this.text(
      "activity-totals",
      ordered.length
        ? [
            msg(countId("activity-records", ordered.length), {
              count: this.number(ordered.length),
            }),
            msg(countId("activity-groups", groups.length), {
              count: this.number(groups.length),
            }),
            ...(auxiliary
              ? [msg("mcp-auxiliary-count", { count: this.number(auxiliary) })]
              : []),
          ].join(" · ")
        : "",
    );
    this.text(
      "activity-page-label",
      ordered.length
        ? msg("activity-page-number", {
            page: this.number(this.page + 1),
            pages: this.number(pages),
          })
        : "",
    );
    this.byId("previous-page").disabled = this.page === 0;
    this.byId("next-page").disabled = this.page >= pages - 1;
    this.byId("export-csv").disabled = !ordered.length;
    this.byId("syncToFlomo").disabled = !ordered.some(
      (r) => r.annotationText || r.annotationComment || r.noteText,
    );
  },
  renderRankings() {
    const invalid = this.rankingPeriod === "custom" && !this.rankingRange;
    let choices;
    try {
      choices = readRankingChoices(Zotero.Prefs);
    } catch {
      // Keep the unmodified ranking readable if preferences cannot be read.
    }
    // The catalog spans periods but follows the same library scope as the
    // ranking. Reuse it on sort and date changes until the snapshot changes.
    const cached = this.rankingIdentityCache;
    const signature = JSON.stringify(choices);
    if (
      cached?.relations !== this.relations ||
      cached.libraries !== this.libraries ||
      cached.signature !== signature
    ) {
      const scoped = this.model.scopeActivities(this.relations, this.libraries);
      this.rankingIdentityCache = {
        relations: this.relations,
        libraries: this.libraries,
        signature,
        index: rankingIndex(scoped, choices),
      };
    }
    const identities = this.rankingIdentityCache.index;
    const rows = invalid ? [] : this.rankingRows || this.filtered,
      kind = this.ranking,
      articleRanks = this.model.rankArticles(rows),
      authorRanks = this.model.rankEntities(
        rows,
        this.relations,
        "authors",
        identities,
      ),
      journalRanks = this.model.rankEntities(
        rows,
        this.relations,
        "journals",
        identities,
      ),
      ranksByDimension = {
        articles: articleRanks,
        authors: authorRanks,
        journals: journalRanks,
      },
      ranks = ranksByDimension[kind] || articleRanks,
      parent = this.byId("ranking-rows");
    for (const [dimension, items] of Object.entries(ranksByDimension)) {
      const count =
        dimension === "journals"
          ? this.model.countRankedEntities(items)
          : items.length;
      this.text(
        "ranking-count-" + dimension,
        invalid ? "—" : this.number(count),
      );
    }
    parent.replaceChildren();
    globalThis.document.querySelectorAll("[data-ranking]").forEach((el) => {
      el.classList.toggle("selected", el.dataset.ranking === kind);
      el.setAttribute("aria-pressed", String(el.dataset.ranking === kind));
    });
    this.text("ranking-title", msg("ranking-title-" + kind));
    const metrics = this.rankingMetrics();
    if (kind !== "articles") metrics.unshift("articles");
    else if (this.rankSort?.key === "articles") this.rankSort = null;
    const sort = this.rankingSort();
    const sorted = this.model.sortRows(
      ranks.map((r) => ({
        ...r,
        share: rows.length ? r.count / rows.length : 0,
      })),
      sort.key,
      sort.direction,
    );
    const scoreFormat = new Intl.NumberFormat(appLocale(), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    const scoreHint = msg("ranking-focus-hint");
    const percentFormat = new Intl.NumberFormat(appLocale(), {
      style: "percent",
    });
    const detailFormat = new Intl.NumberFormat(appLocale(), {
      style: "percent",
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    const formatShare = (value) =>
      value > 0 && value < 0.001
        ? "<" + detailFormat.format(0.001)
        : detailFormat.format(value);
    // The meter and rank numbers both follow the current order, including ties.
    renderJournalTools(this, kind, journalRanks, identities);
    const summary = this.byId("ranking-summary");
    if (summary) {
      summary.hidden = sorted.length < 3;
      if (!summary.hidden) {
        const coverage = this.model.topActivityCoverage(rows, sorted);
        this.text(
          "ranking-coverage",
          msg("ranking-coverage-" + kind, {
            percent:
              coverage < 0.01
                ? formatShare(coverage)
                : percentFormat.format(coverage),
          }),
        );
        this.byId("ranking-meter-fill").style.width = coverage * 100 + "%";
      }
    }
    const appendRank = (rank, index) => {
      const tr = this.node("tr"),
        number = this.node("td");
      number.appendChild(
        this.node(
          "span",
          "ranking-badge" + (index < 3 ? " top" : ""),
          index + 1,
        ),
      );
      const identity = this.node("td"),
        wrapper = this.node("div", "rank-name"),
        label = rank.untitled ? msg("article-untitled") : rank.title,
        avatar = this.node(
          "span",
          "rank-avatar",
          label
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase(),
        ),
        info = this.node("div"),
        title = this.node("button", "article-link rank-title", label);
      title.addEventListener("click", () =>
        this.focusArticles(
          kind === "articles" ? [rank.id] : rank.articleIDs,
          label,
        ),
      );
      info.append(title);
      wrapper.append(avatar, info);
      appendIdentityAction(this, wrapper, info, kind, rank, identities);
      identity.appendChild(wrapper);
      tr.append(number, identity);
      for (const key of metrics) {
        if (key === "focusScore") {
          const cell = this.node(
            "td",
            "rank-focus-score",
            scoreFormat.format(rank.focusScore),
          );
          const breakdown = msg("ranking-focus-breakdown", {
            count: this.number(rank.count),
            bonus: scoreFormat.format(pageTurnBonus(rank.pageTurnUnits)),
          });
          cell.title = breakdown + "\n" + scoreHint;
          tr.appendChild(cell);
          continue;
        }
        const cell = this.node("td", "", this.compact(rank[key] || 0));
        if (key === "count") {
          // Attachment and library activity contribute to totals as well.
          cell.title = this.model.categoryDefinitions
            .filter(({ id }) => rank[id] > 0)
            .map(
              ({ id }) => msg("category-" + id) + " " + this.number(rank[id]),
            )
            .join(" · ");
        }
        tr.appendChild(cell);
      }
      tr.appendChild(this.node("td", "last-seen", this.date(rank.lastSeen)));
      const share = this.node("td"),
        percent = rank.share * 100;
      share.appendChild(this.node("span", "", formatShare(rank.share)));
      const track = this.node("div", "rank-share"),
        bar = this.node("span");
      bar.style.width = Math.min(percent, 100) + "%";
      track.appendChild(bar);
      share.appendChild(track);
      tr.appendChild(share);
      parent.appendChild(tr);
    };
    const appendPage = (start) => {
      const next = start + 100;
      sorted
        .slice(start, next)
        .forEach((rank, offset) => appendRank(rank, start + offset));
      if (next >= sorted.length) return;
      const tr = this.node("tr"),
        td = this.node("td");
      td.colSpan = metrics.length + 4;
      const more = this.node("button", "text-button", msg("filter-show-more"));
      more.type = "button";
      more.addEventListener("click", () => {
        tr.remove();
        appendPage(next);
      });
      td.appendChild(more);
      tr.appendChild(td);
      parent.appendChild(tr);
    };
    appendPage(0);
    if (!invalid && !ranks.length) {
      const tr = this.node("tr"),
        td = this.node("td", "empty-state", msg("ranking-empty-" + kind));
      td.colSpan = metrics.length + 4;
      tr.appendChild(td);
      parent.appendChild(tr);
    }
  },
  openReportActivities(report, { start, end, categories, dimension, entry }) {
    const scroll = this.byId("workspace-scroll");
    this.resetFilters({ collapseTags: true });
    this.scope = report.scope;
    this.groupId = report.groupId ?? null;
    this.period = "custom";
    this.customDateFrom = start || report.coverage.rangeStartKey;
    this.customDateTo = end || report.coverage.rangeEndKey;
    this.periodAnchor = this.model.dateOf(this.customDateFrom);
    const all = this.model.categoriesFor({});
    const label = dimension
      ? [
          msg("report-focus-" + dimension),
          entry.path || entry.title || entry.name,
        ].join(" · ")
      : categories?.length && categories.length < all.length
        ? categories.map((id) => msg("category-" + id)).join(" / ")
        : msg("report-section-rhythm");
    this.reportFocus = {
      label,
      dimension,
      entry,
      categories,
      scrollTop: scroll?.scrollTop || 0,
    };
    this.openActivityDetails();
    if (scroll) scroll.scrollTop = 0;
    this.byId("return-to-report")?.focus?.({ preventScroll: true });
  },
  reportActivityRows() {
    const { dimension, entry, categories } = this.reportFocus;
    let rows = this.scopedRows("human");
    if (this.scope === "personal")
      rows = rows.filter((row) => row.attribution !== "shared-unattributed");
    if (!dimension)
      return categories
        ? rows.filter((row) => categories.includes(this.model.category(row)))
        : rows;
    // Report rankings count engaged activities only. File management and AI
    // calls for the same paper must not enter the detail list.
    rows = rows.filter((row) => this.model.isEngagedActivity(row, this.scope));
    if (dimension === "tags")
      return rows.filter((row) =>
        this.model.tagNames(row).includes(entry.name),
      );
    if (dimension === "collections") {
      const group = this.model
        .collectionBreakdown(rows, this.relations, this.collections)
        .find((item) => item.id === entry.id);
      const ids = new Set(group?.activityIDs || []);
      return rows.filter((row) => ids.has(row.id));
    }
    const keys = new Set(entry.articleIDs);
    return this.model.filterArticleTargets(rows, (article) =>
      keys.has(this.model.articleKey(article)),
    );
  },
  openMilestoneEvidence(m) {
    if (!m.evidenceIDs?.length) return;
    this.resetFilters({ collapseTags: true });
    this.period = "all";
    this.periodAnchor = null;
    this.milestoneFocus = m.id;
    this.openActivityDetails();
  },
  async openMilestonePublications() {
    // Use the existing virtual collection without changing Zotero's sidebar preferences.
    try {
      const win = Zotero.getMainWindow?.();
      win?.Zotero_Tabs?.selectLibraryTab?.();
      const pane = Zotero.getActiveZoteroPane?.() || win?.ZoteroPane;
      const selected = await pane?.collectionsView?.selectByID?.(
        "P" + Zotero.Libraries.userLibraryID,
      );
      if (selected) {
        this.focusMainWindow();
        return true;
      }
    } catch (error) {
      this.debug?.("open publications failed", error?.message || String(error));
    }
    this.notice(msg("milestone-publications-unavailable"), "error");
    return false;
  },
  milestoneGoal(m) {
    const tier = msg("milestone-tier-" + m.nextTier.toLowerCase());
    if (m.remaining === 1 && !/^(zh|ja|ko)/.test(appLocale()))
      return msg("milestone-more-to", { count: this.number(1), tier });
    return msg("milestone-goal", {
      tier,
      remaining: this.number(m.remaining),
      unit: msg("milestone-" + m.id + "-unit"),
    });
  },
  getMilestones() {
    const rows = this.workspaceRows("all");
    const now = +this.model.localCutoff();
    if (
      this.badgeSource !== rows ||
      this.badgePubSource !== this.publications ||
      now < this.badgeAsOf ||
      now >= this.nextPublication
    ) {
      this.badgeSource = rows;
      this.badgePubSource = this.publications;
      this.badgeAsOf = now;
      // A publication can become eligible without a write or an activity.
      this.nextPublication = Infinity;
      for (const pub of this.publications || []) {
        const at = +this.model.dateOf(
          pub?.timestamp || pub?.date || pub?.dateAdded,
        );
        if (at > now) this.nextPublication = Math.min(this.nextPublication, at);
      }
      this.badges = this.model.milestones(rows, {
        publications: this.publications,
        now,
      });
    }
    return this.badges;
  },
  syncBadgeUpdates(milestones) {
    if (this.loadedFrom !== null || !this.manager?.syncBadgeNotifications)
      return;
    const badges = (milestones || [])
      .filter((m) => m.tier > 0)
      .map((m) => ({
        id: m.id,
        tier: m.tier,
        title: msg("milestone-" + m.id + "-title"),
        tierName: msg("milestone-tier-" + String(m.tierName).toLowerCase()),
      }));
    void this.manager.syncBadgeNotifications(badges).catch(() => {});
  },
  badgeArtUrl(milestone) {
    if (!milestone?.art) return "";
    if (/^(chrome|https?|data):/.test(milestone.art)) return milestone.art;
    return globalThis.location?.protocol === "chrome:"
      ? "chrome://zotracer/content/" + milestone.art
      : milestone.art;
  },
  createMedallion(milestone, options = {}) {
    const { fill = false } = options;
    const medal = this.node(
      "span",
      "medallion" + (fill ? " medallion-fill" : ""),
    );
    medal.dataset.tier = String(milestone.tier || 0);
    const face = this.node("span", "medallion-face");
    const artUrl = this.badgeArtUrl(milestone);
    const attachFallback = () => {
      face.replaceChildren();
      const core = this.node("span", "medallion-fallback");
      core.append(this.icon(milestone.icon));
      face.append(core);
    };
    if (artUrl) {
      const img = this.node("img", "medallion-art");
      img.src = artUrl;
      img.alt = "";
      img.draggable = false;
      img.loading = fill ? "eager" : "lazy";
      img.addEventListener("error", attachFallback, { once: true });
      face.append(img);
    } else {
      attachFallback();
    }
    medal.append(face);
    return medal;
  },
  renderMilestones({ reorder = false } = {}) {
    if (this.loadedFrom !== null) return;
    const milestones = this.getMilestones();
    if (!reorder) {
      void this.syncBadgeUpdates(milestones);
      this.renderRecapCover?.();
      this.renderMilestoneSummary(milestones);
    }
    globalThis.document
      .querySelectorAll("[data-badge-sort]")
      .forEach((button) => {
        const selected = button.dataset.badgeSort === this.milestoneOrder;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
    const ordered = this.model.sortMilestones(milestones, this.milestoneOrder);
    const parent = this.byId("milestone-grid");
    parent.replaceChildren();
    ordered.forEach((m, index) => {
      const card = this.node(
        "button",
        "milestone" + (m.unlocked ? "" : " locked"),
      );
      card.type = "button";
      card.dataset.tier = String(m.tier);
      card.dataset.milestoneId = m.id;
      card.style.setProperty("--stagger-index", String(reorder ? 0 : index));
      const info = this.node("div", "milestone-info");
      const title = this.node("div", "milestone-heading");
      title.append(
        this.node("h3", "milestone-title", msg("milestone-" + m.id + "-title")),
        this.node(
          "span",
          "milestone-state",
          msg("milestone-tier-" + m.tierName.toLowerCase()),
        ),
      );
      const reached = m.levels[m.tier - 1]?.reachedAt;
      if (this.milestoneOrder === "recent" && reached != null) {
        const date = this.date(reached, { dateStyle: "medium" });
        title.append(this.node("span", "milestone-earned", date));
        card.setAttribute(
          "aria-description",
          msg("milestone-recorded", { date }),
        );
      }
      const metric =
        this.number(m.metric) +
        (m.nextTier ? " / " + this.number(m.target) : "");
      info.append(
        title,
        this.node(
          "p",
          "milestone-metric",
          metric + " " + msg("milestone-" + m.id + "-unit"),
        ),
      );
      if (m.nextTier) {
        const track = this.node("span", "progress-track");
        const bar = this.node("span");
        bar.style.width = m.progress * 100 + "%";
        track.append(bar);
        info.append(
          track,
          this.node("p", "milestone-goal", this.milestoneGoal(m)),
        );
      }
      card.append(this.createMedallion(m), info);
      parent.append(card);
    });
  },
  renderMilestoneSummary(milestones) {
    const unlocked = milestones.filter((m) => m.unlocked).length;
    const upgradable = milestones.filter(
      (m) => m.unlocked && m.nextTier,
    ).length;
    this.text("milestones-unlocked", unlocked);
    this.text("milestones-total", "/" + milestones.length);
    const status = this.byId("milestones-upgradable");
    status.hidden = !upgradable;
    status.textContent = upgradable
      ? msg("milestones-upgradable", { count: this.number(upgradable) })
      : "";
    const meter = this.byId("milestone-meter");
    const legend = this.byId("milestone-tier-counts");
    meter.replaceChildren();
    legend.replaceChildren();
    this.model.tierNames.forEach((tier, index) => {
      const count = milestones.filter((m) => m.tier === index + 1).length;
      if (!count) return;
      const label = msg("milestone-tier-" + tier.toLowerCase());
      const segment = this.node("span", "milestone-meter-segment");
      segment.dataset.tier = String(index + 1);
      segment.style.width = (count / milestones.length) * 100 + "%";
      segment.title = label + " · " + this.number(count);
      meter.append(segment);
      const pill = this.node("span", "tier-count-pill");
      pill.dataset.tier = String(index + 1);
      pill.append(
        this.node("span", "tier-count-dot"),
        this.node("span", "tier-count-label", label),
        this.node("strong", "tier-count-value", this.number(count)),
      );
      legend.append(pill);
    });
  },
  async fullRows(rows) {
    // Linked calls already include all display fields. Re-fetching them would
    // restore hits outside the selected library, article or search filter.
    const ids = rows
      .filter((row) => !row.linkedArticles?.length)
      .map((row) => row.id);
    if (!ids.length) return rows;
    const details = await this.manager.getDashboardDetails(ids);
    if (ids.length === rows.length) return details;
    const lookup = new Map(details.map((row) => [row.id, row]));
    return rows.map((row) => lookup.get(row.id) || row);
  },
  async sendToFlomo() {
    if (!this.filterValid) return;
    const selected = this.filtered.filter(
      (r) => r.annotationText || r.annotationComment || r.noteText,
    );
    if (!selected.length) return;
    // Configuration is separate from sending. Never queue the selected notes.
    if (!readFlomoWebhook(Zotero)) {
      this.openFlomoSettings();
      return;
    }
    const button = this.byId("syncToFlomo");
    button.disabled = true;
    this.notice(
      msg("flomo-preparing", { count: this.compact(selected.length) }),
    );
    try {
      const rows = await this.fullRows(selected);
      let text = "";
      for (const row of rows) {
        text += "## " + (row.articleTitle || msg("flomo-note-title")) + "\n";
        if (row.annotationText) text += "> " + row.annotationText + "\n";
        if (row.noteText)
          text += this.model.excerpt(row.noteText, Infinity) + "\n";
        if (row.annotationComment) text += row.annotationComment + "\n";
        text +=
          this.date(row.timestamp, {
            year: "numeric",
            month: "short",
            day: "numeric",
          }) + "\n\n";
      }
      text += "#zotero #research";
      await Zotero.ZoTracer.HttpClient.sendToFlomo(text);
      this.notice(
        msg("flomo-sent", { count: this.compact(rows.length) }),
        "success",
      );
    } catch {
      this.notice(
        msg("flomo-failed", { error: msg("flomo-send-error") }),
        "error",
      );
    } finally {
      button.disabled = false;
    }
  },
  async exportCSV() {
    if (!this.filterValid || !this.filtered.length) return;
    const button = this.byId("export-csv");
    button.disabled = true;
    try {
      const rows = await this.fullRows(this.filtered),
        headers = [
          "csv-date",
          "csv-activity",
          "mcp-source",
          "mcp-service-name",
          "csv-article",
          "csv-library",
          "csv-article-key",
          "csv-annotation",
          "csv-comment",
          "csv-note",
        ].map((id) => msg(id));
      const cell = (value) => {
        let text = String(value ?? "");
        if (/^[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
      };
      const csv =
        "\ufeff" +
        [
          headers,
          ...rows.map((r) => [
            r.timestamp,
            this.exportActionLabel(r),
            r.actor === "ai"
              ? msg("actor-ai") +
                " · " +
                clientName(defaultModel.activityClient(r))
              : msg("actor-human"),
            r.client === "local-api"
              ? msg("mcp-local-title")
              : defaultModel.serviceName(r.service),
            ...["articleTitle", "libraryId", "articleKey"].map((key) =>
              r.linkedArticles?.length
                ? r.linkedArticles.map((a) => a[key]).join(" | ")
                : r[key],
            ),
            r.annotationText,
            r.annotationComment,
            this.model.excerpt(r.noteText, Infinity),
          ]),
        ]
          .map((r) => r.map(cell).join(","))
          .join("\r\n");
      const picker = Zotero.ZoTracer.data?.ztoolkit?.FilePicker;
      if (!picker) throw new Error(msg("csv-picker-unavailable"));
      const path = await new picker(
        msg("csv-picker-title"),
        "save",
        [["CSV", "*.csv"]],
        "zotracer-activity.csv",
        globalThis.window,
      ).open();
      if (path) {
        await Zotero.File.putContentsAsync(path, csv);
        this.notice(
          msg("csv-exported", { count: this.compact(rows.length) }),
          "success",
        );
      }
    } catch (error) {
      this.notice(msg("csv-failed", { error: error.message }), "error");
    } finally {
      button.disabled = false;
    }
  },
};

export default ZoTracerActivityLog;

export function start() {
  globalThis.window.addEventListener("load", () => {
    void ZoTracerActivityLog.init();
  });
}
