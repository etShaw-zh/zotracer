/* global Zotero, PathUtils */
import L10n from "./l10n.mjs";
import ReportModel, {
  historyChart,
  revisitThreshold,
} from "./report-model.mjs";
import { createRecaps } from "./recaps.mjs";
import { renderRhythmCard } from "./report-rhythm.mjs";
import { renderReportSections } from "./report-sections.mjs";
const tr = (id, args) => (L10n ? L10n.t(id, args) : id);
const appLocale = () => (L10n ? L10n.locale() : "en-US");

function resolveReportModel() {
  return ReportModel;
}

function formatDuration(seconds) {
  const mins = Math.round(Number(seconds || 0) / 60);
  if (mins < 60) return tr("report-duration-minutes", { count: mins });
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem
    ? tr("report-duration-hours-minutes", { hours, minutes: rem })
    : tr("report-duration-hours", { hours });
}

function formatPeriodLabel(report, locale = appLocale()) {
  const { kind, range } = report;
  const { start, isCurrent } = range;
  const base =
    kind === "year"
      ? String(start.getFullYear())
      : start.toLocaleDateString(locale, { year: "numeric", month: "long" });
  return isCurrent ? `${base} · ${tr("report-to-date")}` : base;
}

async function openReportHTML(report, html, zotero) {
  const filename = `zotracer-${report.kind}-report-${report.coverage.rangeStartKey}.html`;
  let filePath = "";
  const tempDir = zotero?.getTempDirectory?.();
  if (tempDir?.clone) {
    const target = tempDir.clone();
    target.append(filename);
    filePath = target.path;
  } else if (
    typeof PathUtils !== "undefined" &&
    PathUtils?.tempDir &&
    PathUtils?.join
  ) {
    filePath = PathUtils.join(PathUtils.tempDir, filename);
  }
  if (!filePath || typeof zotero?.File?.putContentsAsync !== "function") {
    throw new Error("Temporary file export is unavailable");
  }
  await zotero.File.putContentsAsync(filePath, html);
  if (typeof zotero.launchFile === "function") {
    zotero.launchFile(filePath);
  } else if (
    typeof zotero.launchURL === "function" &&
    typeof PathUtils !== "undefined" &&
    typeof PathUtils?.toFileURI === "function"
  ) {
    zotero.launchURL(PathUtils.toFileURI(filePath));
  } else {
    throw new Error("Unable to launch browser for HTML report");
  }
  return filePath;
}

function el(doc, tag, className, text) {
  const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function attach(ui, zotero, win) {
  const doc = win?.document || globalThis.document;
  const reportModel = resolveReportModel();
  const recaps = createRecaps(ui, win, zotero);
  let rendering = 0;

  if (!ui.reportKind) ui.reportKind = "month";
  if (!ui.reportAnchor) ui.reportAnchor = null;
  if (!ui.reportScope) ui.reportScope = "personal";
  if (ui.reportGroupId === undefined) ui.reportGroupId = null;
  if (ui.reportIncludeExcerpts === undefined) ui.reportIncludeExcerpts = true;
  ui.reportExportExcerpts ??= ui.reportIncludeExcerpts;
  ui.lastReport = null;
  if (ui.reportArchive === undefined) ui.reportArchive = false;

  function currentScopeLabel() {
    if (ui.reportScope === "personal") return tr("scope-personal");
    if (ui.reportScope === "all") return tr("scope-all");
    const group = (ui.libraries || []).find(
      (l) => String(l.id) === String(ui.reportGroupId),
    );
    return group
      ? `${tr("scope-collaborative")} (${group.name})`
      : tr("scope-collaborative");
  }

  function currentReportHTML() {
    if (!ui.lastReport) return "";
    const locale = appLocale();
    const theme =
      doc?.documentElement?.dataset?.theme === "dark" ? "dark" : "light";
    return reportModel.formatReportHTML(ui.lastReport, {
      model: ui.model,
      locale,
      tr,
      periodLabel: formatPeriodLabel(ui.lastReport, locale),
      scopeLabel: currentScopeLabel(),
      includeExcerpts: ui.reportExportExcerpts,
      includeZoteroLinks: true,
      theme,
    });
  }

  async function handleOpenHTML() {
    if (!ui.lastReport) return;
    ui.recordTelemetryFeature?.("report_html");
    const button = ui.byId("report-open-html");
    if (button) button.disabled = true;
    try {
      const html = currentReportHTML();
      await openReportHTML(ui.lastReport, html, zotero);
      ui.notice(tr("report-opened-html"), "success");
    } catch (error) {
      ui.notice(
        tr("report-export-failed", {
          error: error?.message || String(error),
        }),
        "error",
      );
    } finally {
      if (button) button.disabled = false;
    }
  }

  function shiftReportPeriod(direction) {
    const now = new Date();
    const base = ui.reportAnchor || now;
    ui.reportAnchor = ui.model.shiftPeriod(ui.reportKind, base, direction, now);
    ui.renderReports();
  }

  function resetReportToCurrent() {
    ui.reportAnchor = new Date();
    ui.renderReports();
  }

  let activePanel;
  function closePanel(focus = false) {
    if (!activePanel) return;
    const { trigger, panel } = activePanel;
    activePanel = null;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (focus) trigger.focus?.();
  }
  doc.addEventListener?.(
    "pointerdown",
    (event) => {
      if (activePanel && !activePanel.wrap.contains(event.target)) closePanel();
    },
    true,
  );
  function disclosure(id, label, icon, compact = false) {
    const wrap = el(doc, "div", "report-disclosure");
    const trigger = el(
      doc,
      "button",
      compact ? "icon-button" : "action-button",
    );
    trigger.type = "button";
    trigger.id = id;
    trigger.title = label;
    trigger.setAttribute("aria-label", label);
    trigger.setAttribute("aria-expanded", "false");
    trigger.append(ui.icon(icon));
    if (!compact) trigger.append(el(doc, "span", "", label));
    const panel = el(doc, "div", "report-popover");
    panel.id = id + "-panel";
    panel.hidden = true;
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", label);
    trigger.setAttribute("aria-controls", panel.id);
    trigger.addEventListener("click", () => {
      const open = panel.hidden;
      closePanel();
      if (!open) return;
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      activePanel = { wrap, panel, trigger };
    });
    wrap.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || panel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      closePanel(true);
    });
    wrap.addEventListener("focusout", (event) => {
      if (
        event.relatedTarget &&
        !wrap.contains(event.relatedTarget) &&
        activePanel?.wrap === wrap
      )
        closePanel();
    });
    wrap.append(trigger, panel);
    return { wrap, panel, trigger };
  }
  function reportActions(report, right) {
    const info = disclosure(
      "report-info",
      tr("report-data-info"),
      "info",
      true,
    );
    const notes = [
      tr("report-data-scope"),
      tr("report-data-actions"),
      tr("report-revisit-hint", { days: revisitThreshold(report.kind) }),
      tr("report-carryover-hint"),
    ];
    if (report.story.hasBackfill || report.story.history?.hasBackfill)
      notes.push(tr("recap-history"));
    for (const text of notes) info.panel.append(el(doc, "p", "", text));
    info.trigger.title = notes.join("\n");
    const menu = disclosure(
      "report-export",
      tr("report-export-actions"),
      "shareCard",
    );
    const action = (id, label, icon, run, disabled) => {
      const button = el(doc, "button", "report-export-action");
      button.type = "button";
      button.id = id;
      button.disabled = disabled;
      button.setAttribute("aria-label", label);
      button.append(ui.icon(icon), el(doc, "span", "", label));
      button.addEventListener("click", () => {
        closePanel(true);
        if (ui.lastReport === report) run();
      });
      menu.panel.append(button);
    };
    const empty = !report.metrics.total && !report.metrics.libraryDays;
    menu.trigger.disabled = empty;
    action(
      "report-save-video",
      tr("recap-video"),
      "video",
      () => recaps.openVideo(report),
      !report.metrics.activeDays && !report.metrics.libraryDays,
    );
    action(
      "report-share-card",
      tr("report-share-card"),
      "shareCard",
      () => {
        ui.recordTelemetryFeature?.("report_share");
        void ui.openReportShareDialog?.(report, {
          periodLabel: formatPeriodLabel(report),
          scopeLabel: currentScopeLabel(),
        });
      },
      !report.metrics.total,
    );
    action(
      "report-open-html",
      tr("report-open-html"),
      "share",
      handleOpenHTML,
      empty,
    );
    const label = el(doc, "label", "report-export-excerpts");
    const toggle = el(doc, "input");
    toggle.id = "report-include-excerpts";
    toggle.type = "checkbox";
    toggle.checked = ui.reportExportExcerpts;
    toggle.addEventListener("change", () => {
      ui.reportExportExcerpts = toggle.checked;
    });
    label.append(toggle, el(doc, "span", "", tr("report-export-excerpts")));
    menu.panel.append(label);
    right.append(info.wrap, menu.wrap);
  }

  function periodsFor(kind) {
    return reportModel.listReportPeriods({
      annualItemUpdates: ui.annualItemUpdates,
      model: ui.model,
      relations: ui.relations || [],
      kind,
      scope: ui.reportScope,
      groupId: ui.reportGroupId,
      allRows: ui.workspaceRows(),
      libraries: ui.libraries || [],
      now: new Date(),
    });
  }
  function switchKind(kind) {
    if (ui.reportKind === kind) return;
    recaps.reset();
    if (kind === "month" && !ui.reportArchive && ui.lastReport) {
      const year = ui.lastReport.range.start.getFullYear();
      const now = new Date();
      ui.reportAnchor =
        year === now.getFullYear()
          ? now
          : periodsFor("month").find((p) => p.start.getFullYear() === year)
              ?.start || ui.lastReport.range.start;
    }
    ui.reportKind = kind;
    ui.renderReports();
  }

  function renderToolbar(report) {
    closePanel();
    const toolbar = ui.byId("reports-toolbar");
    if (!toolbar) return;
    toolbar.hidden = ui.view !== "reports";
    toolbar.replaceChildren();

    const modeControl = el(doc, "div", "period-control report-mode-control");
    modeControl.setAttribute("role", "group");
    modeControl.setAttribute("aria-label", tr("report-mode-label"));
    for (const [mode, labelKey] of [
      ["current", "report-mode-current"],
      ["archive", "report-mode-archive"],
    ]) {
      const btn = el(doc, "button", "", tr(labelKey));
      btn.type = "button";
      btn.id = `report-mode-${mode}`;
      btn.dataset.reportMode = mode;
      const selected = Boolean(ui.reportArchive) === (mode === "archive");
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
      btn.addEventListener("click", () => {
        if (selected) return;
        recaps.reset();
        ui.reportArchive = mode === "archive";
        ui.renderReports();
      });
      modeControl.append(btn);
    }

    const kindControl = el(doc, "div", "period-control report-kind-control");
    kindControl.setAttribute("role", "group");
    kindControl.setAttribute("aria-label", tr("report-kind-label"));
    for (const kind of reportModel.PERIOD_KINDS) {
      const btn = el(doc, "button", "", tr("report-kind-" + kind));
      btn.type = "button";
      btn.dataset.reportKind = kind;
      if (ui.reportArchive && ui.reportScope === "personal")
        ui.tagReportButton?.(btn, kind);
      const selected = ui.reportKind === kind;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
      btn.addEventListener("click", () => switchKind(kind));
      kindControl.append(btn);
    }

    const datesWrap = el(doc, "div", "toolbar-dates");
    const nav = el(doc, "div", "period-navigation report-navigation");
    const prevBtn = el(doc, "button", "period-arrow", "‹");
    prevBtn.id = "report-prev";
    prevBtn.type = "button";
    prevBtn.setAttribute("aria-label", tr("report-prev"));
    prevBtn.title = tr("report-prev");
    prevBtn.addEventListener("click", () => shiftReportPeriod(-1));

    const periodLabel = el(
      doc,
      "span",
      "report-period-label",
      report ? formatPeriodLabel(report) : "",
    );
    periodLabel.id = "report-period-label";

    const nextBtn = el(doc, "button", "period-arrow", "›");
    nextBtn.id = "report-next";
    nextBtn.type = "button";
    nextBtn.setAttribute("aria-label", tr("report-next"));
    nextBtn.title = tr("report-next");
    const now = new Date();
    const currentRange = ui.model.periodRange(ui.reportKind, now);
    nextBtn.disabled = !report || +report.range.start >= +currentRange.start;
    nextBtn.addEventListener("click", () => shiftReportPeriod(1));

    const currentBtn = el(doc, "button", "text-button", "↺");
    currentBtn.id = "report-current";
    currentBtn.type = "button";
    const currentTitle = tr("report-current-" + ui.reportKind);
    currentBtn.setAttribute("aria-label", currentTitle);
    currentBtn.title = currentTitle;
    currentBtn.disabled =
      !report || +report.range.start === +currentRange.start;
    currentBtn.addEventListener("click", resetReportToCurrent);

    nav.append(prevBtn, periodLabel, nextBtn, currentBtn);
    datesWrap.append(nav);

    const right = el(doc, "div", "toolbar-actions reports-toolbar-right");
    datesWrap.hidden = Boolean(ui.reportArchive);
    const groups = (ui.libraries || []).filter((l) => l.type === "group");
    if (ui.reportScope === "collaborative" && groups.length) {
      const select = el(doc, "select", "report-group-select");
      select.id = "report-group-select";
      select.setAttribute("aria-label", tr("group-select-label"));
      const allOpt = el(doc, "option", "", tr("group-all"));
      allOpt.value = "";
      select.append(allOpt);
      for (const lib of groups) {
        const opt = el(doc, "option", "", lib.name);
        opt.value = String(lib.id);
        select.append(opt);
      }
      select.value = ui.reportGroupId == null ? "" : String(ui.reportGroupId);
      select.addEventListener("change", () => {
        recaps.reset();
        recaps.viewDetails();
        ui.reportGroupId = select.value ? Number(select.value) : null;
        ui.renderReports();
      });
      right.append(select);
    }

    const scopeControl = el(
      doc,
      "div",
      "scope-control toolbar-switch report-scope-control",
    );
    scopeControl.setAttribute("role", "group");
    scopeControl.setAttribute("aria-label", tr("filter-scope-group-label"));
    for (const [scopeKey, iconName, labelKey] of [
      ["all", "layers", "scope-all"],
      ["personal", "book", "scope-personal-short"],
      ["collaborative", "people", "scope-collaborative-short"],
    ]) {
      const btn = el(doc, "button");
      btn.type = "button";
      btn.dataset.reportScope = scopeKey;
      const selected = ui.reportScope === scopeKey;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
      btn.append(ui.icon(iconName), el(doc, "span", "", tr(labelKey)));
      btn.addEventListener("click", () => {
        if (selected) return;
        recaps.reset();
        recaps.viewDetails();
        ui.reportScope = scopeKey;
        if (scopeKey !== "collaborative") ui.reportGroupId = null;
        ui.renderReports();
      });
      scopeControl.append(btn);
    }
    right.append(scopeControl);

    if (report) reportActions(report, right);
    toolbar.append(modeControl, kindControl, datesWrap, right);
  }

  function articleLink(article) {
    const button = el(
      doc,
      "button",
      "article-link report-article-title",
      article.title,
    );
    button.type = "button";
    button.disabled =
      !article.articleId && !(article.articleKey && article.libraryId);
    button.title = article.title;
    button.addEventListener("click", () =>
      ui.openArticle({
        articleId: article.articleId,
        articleKey: article.articleKey,
        libraryId: article.libraryId,
      }),
    );
    return button;
  }

  function renderSummary(host, report) {
    const { metrics, deltas, previousRange, coverage } = report;
    const locale = appLocale();
    const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    const compare = previousRange.equalElapsed
      ? tr("report-compare-to-date")
      : tr("report-compare-previous");
    const comparable =
      coverage.firstDate &&
      coverage.firstDate <= ui.model.dayKey(previousRange.end);
    const comparedWith = comparable
      ? compare +
        " · " +
        dates.formatRange(previousRange.start, previousRange.end)
      : tr("report-no-comparison");
    const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" })
      .format;
    const grid = el(doc, "div", "report-kpi-grid");
    for (const [name, key, unit] of [
      ["active-days", "activeDays", "days"],
      ["articles", "positiveArticles", "articles"],
      ["annotations", "annotations", "annotations"],
      ["notes", "notes", "notes"],
    ]) {
      const card = el(doc, "div", "card report-kpi-card");
      const value = metrics[key];
      const { delta, pct, previous } = deltas[key];
      const exact = ui.number(value);
      const title = tr("report-kpi-" + name);
      const change = comparable
        ? tr("report-change-" + unit, { count: ui.number(Math.abs(delta)) })
        : "—";
      const arrow = comparable && delta ? (delta > 0 ? "↑ " : "↓ ") : "";
      const direction = arrow ? (delta > 0 ? "up" : "down") : "neutral";
      const comparison = comparable
        ? comparedWith +
          " · " +
          ui.number(previous) +
          " → " +
          exact +
          (pct === null ? "" : " (" + signed(pct) + "%)")
        : comparedWith;
      card.title = title + " · " + exact + "\n" + comparison;
      card.setAttribute("aria-description", comparison);
      card.tabIndex = 0;
      card.append(
        el(doc, "span", "report-kpi-label", title),
        el(
          doc,
          "strong",
          "report-kpi-value",
          exact.length > 7 ? ui.compact(value) : exact,
        ),
        el(doc, "span", "report-delta " + direction, arrow + change),
      );
      grid.append(card);
    }
    const strip = el(doc, "div", "report-meta-strip");
    const stat = (label, value, hint) => {
      const piece = el(doc, "span", "report-meta-stat", label);
      if (value != null) piece.append(el(doc, "strong", "", value));
      if (hint) {
        piece.title = hint;
        piece.setAttribute("aria-description", hint);
      }
      strip.append(piece);
    };
    stat(tr("report-kpi-added"), ui.number(metrics.addedArticles));
    stat(
      tr("report-revisited-label"),
      ui.number(metrics.revisitedArticles),
      tr("report-revisit-hint", { days: revisitThreshold(report.kind) }),
    );
    if (metrics.positiveArticles && comparable)
      stat(
        tr("report-carryover-summary", {
          continued: ui.number(report.carryover.continuedArticles),
          added: ui.number(report.carryover.newArticles),
        }),
        null,
        tr("report-carryover-hint"),
      );
    if (metrics.charteroSeconds > 0)
      stat(tr("report-kpi-chartero"), formatDuration(metrics.charteroSeconds));
    strip.append(el(doc, "span", "report-compare", comparedWith));
    host.append(grid, strip);
  }

  let historyMetric;
  let historyScale = "total";
  function renderHistoryCard(chart) {
    const card = el(doc, "section", "card report-card report-history");
    const head = el(doc, "div", "card-heading");
    const controls = el(doc, "div", "period-control");
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", chart.title);
    head.append(el(doc, "h2", "", chart.title), controls);

    const scroll = el(doc, "div", "report-history-scroll");
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", chart.title);
    const table = el(doc, "table");
    const header = el(doc, "thead");
    const labels = el(doc, "tr");
    const metric = el(doc, "th");
    labels.append(
      el(doc, "th", "", tr("report-history-year")),
      metric,
      el(doc, "th", "", tr("report-history-total")),
      el(doc, "th", "", tr("report-history-change")),
    );
    header.append(labels);
    const body = el(doc, "tbody");
    const rows = chart.years.map((year, i) => {
      const row = el(doc, "tr");
      if (i === chart.years.length - 1)
        row.setAttribute("aria-current", "true");
      const name = el(doc, "th", "", year);
      name.setAttribute("scope", "row");
      const track = el(doc, "td", "report-history-track");
      const bar = el(doc, "span");
      track.append(bar);
      const total = el(doc, "td");
      const change = el(doc, "td");
      row.append(name, track, total, change);
      body.append(row);
      return { bar, total, change };
    });
    table.append(header, body);
    scroll.append(table);
    card.append(head, scroll, el(doc, "p", "report-article-meta", chart.hint));
    if (chart.milestones.length) {
      const list = el(doc, "ul", "report-history-milestones");
      list.setAttribute("aria-label", tr("report-history-milestones"));
      for (const text of chart.milestones) list.append(el(doc, "li", "", text));
      card.append(list);
    }

    // Keep keyboard focus and the scrolled years in place when switching metrics.
    const buttons = chart.series.map((series) => {
      const button = el(doc, "button", "", series.label);
      button.type = "button";
      button.addEventListener("click", () => select(series));
      controls.append(button);
      return button;
    });
    const scale = el(doc, "div", "period-control report-history-scale");
    scale.setAttribute("role", "group");
    scale.setAttribute("aria-label", tr("report-history-scale"));
    const modes = ["total", "change"];
    const toggles = modes.map((mode) => {
      const button = el(doc, "button", "", tr("report-history-" + mode));
      button.type = "button";
      button.addEventListener("click", () => {
        historyScale = mode;
        select(chart.series.find((s) => s.key === historyMetric));
      });
      scale.append(button);
      return button;
    });
    head.append(scale);
    function select(series) {
      card.dataset.scale = historyScale;
      toggles.forEach((b, i) => {
        const selected = modes[i] === historyScale;
        b.classList.toggle("selected", selected);
        b.setAttribute("aria-pressed", String(selected));
      });
      historyMetric = series.key;
      metric.textContent =
        series.label + " · " + tr("report-history-" + historyScale);
      table.setAttribute("aria-label", chart.title + " · " + series.label);
      buttons.forEach((button, i) => {
        const selected = chart.series[i] === series;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      rows.forEach(({ bar, total, change }, i) => {
        const point = series.points[i];
        bar.style.width =
          historyScale === "total" ? point.width : point.changeWidth;
        total.textContent = point.total;
        change.textContent = point.change;
      });
    }
    select(
      chart.series.find(({ key }) => key === historyMetric) ||
        chart.series.find(({ count }) => count > 0) ||
        chart.series[0],
    );
    return card;
  }

  function renderArchive() {
    const host = ui.byId("reports-view");
    if (!host) return;
    const periods = periodsFor(ui.reportKind);
    const card = el(doc, "section", "card report-archive");
    const head = el(doc, "div", "report-archive-head");
    const title = el(doc, "div", "report-archive-title-wrap");
    title.append(
      el(doc, "h2", "", tr("report-archive-title")),
      el(doc, "p", "report-archive-subtitle", tr("report-archive-subtitle")),
    );
    head.append(title);
    if (periods.length) {
      head.append(
        el(
          doc,
          "span",
          "report-archive-count",
          tr("report-archive-count", { count: ui.compact(periods.length) }),
        ),
      );
    }
    card.append(head);
    if (!periods.length) {
      card.append(el(doc, "p", "empty-note", tr("report-archive-empty")));
      host.append(card);
      return;
    }
    const list = el(doc, "div", "report-archive-list");
    let lastYear = "";
    for (const period of periods) {
      const year = period.startKey.slice(0, 4);
      if (year !== lastYear) {
        lastYear = year;
        list.append(el(doc, "h3", "report-archive-year", year));
      }
      const label = formatPeriodLabel({
        kind: ui.reportKind,
        range: {
          start: period.start,
          end: period.end,
          isCurrent: period.current,
        },
      });
      const row = el(doc, "button", "report-archive-row");
      row.type = "button";
      row.id = `report-archive-${period.startKey}`;
      if (ui.reportScope === "personal")
        ui.tagReportButton?.(row, ui.reportKind, period.start);
      row.setAttribute("aria-label", `${label}: ${tr("report-archive-open")}`);
      const info = el(doc, "span", "report-archive-info");
      info.append(
        el(doc, "span", "report-archive-period", label),
        el(
          doc,
          "span",
          "report-archive-summary",
          !period.activeDays && period.libraryDays
            ? tr("recap-library-days", {
                count: ui.compact(period.libraryDays),
              })
            : tr("report-archive-summary", {
                count: ui.compact(period.total),
                days: ui.compact(period.activeDays),
                articles: ui.compact(period.articles),
              }),
        ),
      );
      if (period.current) {
        info.append(
          el(
            doc,
            "span",
            "report-archive-current",
            tr("report-archive-current"),
          ),
        );
      }
      row.append(
        info,
        el(doc, "span", "report-archive-open", tr("report-archive-open")),
      );
      row.addEventListener("click", () => {
        recaps.reset();
        ui.reportArchive = false;
        ui.reportAnchor = new Date(+period.start);
        ui.renderReports();
      });
      list.append(row);
    }
    card.append(list);
    host.append(card);
  }

  let returnScroll = null;
  ui.restoreReportDetails = (scrollTop) => {
    recaps.viewDetails();
    returnScroll = scrollTop;
    ui.switchView("reports");
  };
  ui.renderReports = async function ({ entering = false } = {}) {
    // Reports compare against the whole history and derive period milestones.
    const run = ++rendering;
    if (entering) {
      // Don't expose the previous period or its export actions while loading.
      ui.lastReport = null;
      ui.byId("reports-view")?.replaceChildren();
      ui.byId("reports-toolbar")?.replaceChildren();
      recaps.before();
    }
    const refreshTitles =
      entering && ui.manager?.annotationTitleRevision !== ui.titleRevision;
    if (entering && ui.ready && ui.loadedFrom === null && !refreshTitles)
      await ui.refreshPublications?.();
    else await ui.ensureAllActivities?.({ refreshTitles });
    if (
      run !== rendering ||
      ui.view !== "reports" ||
      ui.ready === false ||
      ui.loadedFrom != null ||
      (refreshTitles &&
        ui.manager?.annotationTitleRevision !== ui.titleRevision)
    )
      return;
    const host = ui.byId("reports-view");
    if (!host) return;
    recaps.before();
    host.replaceChildren();
    if (ui.reportArchive) {
      ui.lastReport = null;
      renderToolbar(null);
      renderArchive();
      return;
    }
    const report = reportModel.buildPeriodicReport({
      annualItemUpdates: ui.annualItemUpdates,
      model: ui.model,
      kind: ui.reportKind,
      anchor: ui.reportAnchor || new Date(),
      scope: ui.reportScope,
      groupId: ui.reportGroupId,
      allRows: ui.workspaceRows(),
      relations: ui.relations || [],
      collections: ui.collections || [],
      libraries: ui.libraries || [],
      publications: ui.publications || [],
      milestones: ui.getMilestones?.(),
      now: new Date(),
    });
    ui.lastReport = report;
    renderToolbar(report);

    if (report.coverage.partialCoverage) {
      const banner = el(
        doc,
        "div",
        "report-banner",
        tr("report-coverage-notice", { date: report.coverage.firstDate }),
      );
      host.append(banner);
    }

    if (!report.metrics.total && !report.metrics.libraryDays) {
      const empty = el(doc, "section", "card report-empty");
      empty.append(
        el(doc, "h2", "", tr("report-empty-title")),
        el(doc, "p", "empty-note", tr("report-empty-body")),
      );
      if (report.coverage.hasEarlierData) {
        const prevBtn = el(
          doc,
          "button",
          "action-button",
          tr("report-jump-previous"),
        );
        prevBtn.type = "button";
        prevBtn.addEventListener("click", () => shiftReportPeriod(-1));
        empty.append(prevBtn);
      }
      host.append(empty);
      void ui.markReportViewed?.(report);
      return;
    }

    recaps.show(host, report);
    void ui.markReportViewed?.(report);
    renderSummary(host, report);
    const context = { ui, doc, report, tr, articleLink, locale: appLocale() };
    if (report.metrics.total) host.append(renderRhythmCard(context));
    const history = historyChart(report, tr, appLocale());
    if (history) host.append(renderHistoryCard(history));
    host.append(...renderReportSections(context));
    if (returnScroll != null) {
      const scroll = ui.byId("workspace-scroll");
      if (scroll) scroll.scrollTop = returnScroll;
      returnScroll = null;
    }
  };
}

const api = { attach, openReportHTML, formatPeriodLabel };
export { attach, openReportHTML, formatPeriodLabel };
export default api;
