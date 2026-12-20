/* global Zotero, PathUtils */
import L10n from "./l10n.mjs";
import ReportModel, {
  historyChart,
  reportJournalTitle,
  rhythmChart,
} from "./report-model.mjs";
import { createRecaps } from "./recaps.mjs";
import { annualInsights } from "./recap-insights.mjs";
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

function formatDeltaBadge(deltaObj, ui) {
  if (!deltaObj) return { text: "—", cls: "neutral" };
  const sign = deltaObj.delta > 0 ? "+" : "";
  const diff = `${sign}${ui.compact(deltaObj.delta)}`;
  const text =
    deltaObj.pct !== null ? `${diff} (${sign}${deltaObj.pct}%)` : diff;
  const cls =
    deltaObj.delta > 0 ? "up" : deltaObj.delta < 0 ? "down" : "neutral";
  return { text, cls };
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
      includeExcerpts: ui.reportIncludeExcerpts,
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

  function renderToolbar(report) {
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
      btn.addEventListener("click", () => {
        recaps.reset();
        ui.reportKind = kind;
        ui.renderReports();
      });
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
        recaps.reset();
        ui.reportScope = scopeKey;
        if (scopeKey !== "collaborative") ui.reportGroupId = null;
        ui.renderReports();
      });
      scopeControl.append(btn);
    }
    right.append(scopeControl);

    const shareBtn = el(doc, "button", "icon-button");
    shareBtn.id = "report-share-card";
    shareBtn.type = "button";
    shareBtn.title = tr("report-share-card");
    shareBtn.setAttribute("aria-label", tr("report-share-card"));
    shareBtn.hidden = Boolean(ui.reportArchive);
    shareBtn.disabled = !report?.metrics.total;
    shareBtn.append(ui.icon("shareCard"));
    shareBtn.addEventListener("click", () => {
      if (!ui.lastReport) return;
      ui.recordTelemetryFeature?.("report_share");
      void ui.openReportShareDialog?.(ui.lastReport, {
        periodLabel: formatPeriodLabel(ui.lastReport, appLocale()),
        scopeLabel: currentScopeLabel(),
      });
    });

    const openHtmlBtn = el(doc, "button", "icon-button");
    openHtmlBtn.id = "report-open-html";
    openHtmlBtn.type = "button";
    openHtmlBtn.title = tr("report-open-html");
    openHtmlBtn.setAttribute("aria-label", tr("report-open-html"));
    openHtmlBtn.hidden = Boolean(ui.reportArchive);
    openHtmlBtn.disabled =
      !report?.metrics.total && !report?.metrics.libraryDays;
    openHtmlBtn.append(ui.icon("share"));
    openHtmlBtn.addEventListener("click", handleOpenHTML);

    right.append(shareBtn, openHtmlBtn);
    toolbar.append(modeControl, kindControl, datesWrap, right);
  }

  function renderStackedBars({ bars, categories }) {
    const wrap = el(doc, "div", "report-bars");
    for (const { future, height, segments, label, title } of bars) {
      const col = el(doc, "div", "report-bar-col");
      if (future) col.classList.add("is-future");
      const track = el(doc, "div", "report-bar-track");
      if (title) {
        track.title = title;
        track.setAttribute("role", "img");
        track.setAttribute("aria-label", title);
      }
      const bar = el(doc, "div", "report-bar-stack");
      bar.style.height = `${height}%`;
      for (const { id, color, percent } of segments) {
        const seg = el(doc, "span", `report-bar-seg cat-${id}`);
        seg.style.backgroundColor = color;
        seg.style.height = `${percent}%`;
        bar.append(seg);
      }
      track.append(bar);
      col.append(track, el(doc, "span", "report-bar-label", label));
      wrap.append(col);
    }
    const legend = el(doc, "div", "report-bar-legend");
    for (const { color, label, count } of categories) {
      const item = el(doc, "span");
      const dot = el(doc, "i", "category-dot");
      dot.style.backgroundColor = color;
      item.append(
        dot,
        el(doc, "span", "", label),
        el(doc, "strong", "", count),
      );
      legend.append(item);
    }
    return [wrap, legend];
  }

  function renderWeekdayStrip(weekdayBuckets) {
    const strip = el(doc, "div", "report-weekday-strip");
    const maxTotal = Math.max(1, ...weekdayBuckets.map((w) => w.total || 0));
    const locale = appLocale();
    // Monday = 2026-11-30
    const baseMonday = new Date(2026, 10, 30);
    for (const bucket of weekdayBuckets) {
      const d = new Date(baseMonday);
      d.setDate(baseMonday.getDate() + bucket.weekday);
      const dayLabel = d.toLocaleDateString(locale, { weekday: "short" });
      const item = el(doc, "div", "report-weekday-cell");
      const barBg = el(doc, "div", "report-weekday-bar");
      const fill = el(doc, "span", "report-weekday-fill");
      fill.style.width = `${bucket.total ? Math.max(8, (bucket.total / maxTotal) * 100) : 0}%`;
      barBg.append(fill);
      item.append(
        el(doc, "span", "report-weekday-name", dayLabel),
        barBg,
        el(doc, "span", "report-weekday-count", ui.compact(bucket.total)),
      );
      strip.append(item);
    }
    return strip;
  }

  function renderYearHeatmap(heatmap, cellTitle) {
    const container = el(doc, "div", "report-year-heatmap");
    const locale = appLocale();
    const monthRow = el(doc, "div", "report-heatmap-months");
    monthRow.style.gridTemplateColumns = `repeat(${heatmap.columns}, minmax(0, 1fr))`;
    for (const m of heatmap.months) {
      const span = el(
        doc,
        "span",
        "report-heatmap-month",
        m.date.toLocaleDateString(locale, { month: "short" }),
      );
      span.style.gridColumnStart = String(m.col + 1);
      monthRow.append(span);
    }
    const grid = el(doc, "div", "report-heatmap-grid");
    grid.style.gridTemplateColumns = `repeat(${heatmap.columns}, minmax(0, 1fr))`;
    for (const cell of heatmap.cells) {
      const box = el(doc, "span", "heatmap-cell report-heatmap-cell");
      if (!cell.inYear) box.classList.add("is-outside");
      else if (cell.future) box.classList.add("is-future");
      box.style.gridColumnStart = String(cell.col + 1);
      box.style.gridRowStart = String(cell.row + 1);
      if (cell.inYear && !cell.future) {
        box.dataset.level = String(cell.level);
        box.title = cellTitle(cell);
        box.setAttribute("role", "img");
        box.setAttribute("aria-label", box.title);
      }
      grid.append(box);
    }
    const legend = el(doc, "div", "heatmap-legend");
    legend.append(el(doc, "span", "", tr("heatmap-less")));
    for (let level = 0; level <= 4; level++) {
      const swatch = el(doc, "i");
      swatch.dataset.level = String(level);
      legend.append(swatch);
    }
    legend.append(el(doc, "span", "", tr("heatmap-more")));
    container.append(monthRow, grid, legend);
    return container;
  }

  function articleLink(article) {
    const button = el(
      doc,
      "button",
      "article-link report-article-title",
      article.title,
    );
    button.type = "button";
    button.disabled = !article.articleId;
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

  function renderRhythmCard(report) {
    const card = el(doc, "section", "card report-card");
    const head = el(doc, "div", "card-heading");
    head.append(el(doc, "h2", "", tr("report-section-rhythm")));
    const meta = [];
    const locale = appLocale();
    if (report.kind === "month") {
      if (report.rhythm.peakDay) {
        meta.push(
          tr("report-peak-day", {
            date: report.rhythm.peakDay.date,
            count: ui.compact(report.rhythm.peakDay.total),
          }),
        );
      }
      if (report.rhythm.peakWeekday) {
        const baseMonday = new Date(2026, 10, 30);
        baseMonday.setDate(
          baseMonday.getDate() + report.rhythm.peakWeekday.weekday,
        );
        meta.push(
          tr("report-peak-weekday", {
            day: baseMonday.toLocaleDateString(locale, { weekday: "long" }),
          }),
        );
      }
    } else if (report.kind === "year") {
      if (report.rhythm.peakMonth) {
        const m = ui.model
          .dateOf(report.rhythm.peakMonth.date)
          .toLocaleDateString(locale, { month: "long" });
        meta.push(
          tr("report-peak-month", {
            month: m,
            count: ui.compact(report.rhythm.peakMonth.total),
          }),
        );
      }
      if (report.rhythm.longestWeekStreak > 0) {
        meta.push(
          tr("report-longest-streak", {
            weeks: ui.compact(report.rhythm.longestWeekStreak),
          }),
        );
      }
    }
    if (meta.length) {
      head.append(el(doc, "span", "subtle", meta.join(" · ")));
    }
    card.append(head);

    const chart = rhythmChart(report, tr, locale);
    if (report.kind === "year" && report.rhythm.heatmap) {
      card.append(renderYearHeatmap(report.rhythm.heatmap, chart.cellTitle));
    }
    card.append(...renderStackedBars(chart));
    if (report.kind === "month" && report.rhythm.weekdayBuckets) {
      card.append(
        el(doc, "h3", "report-subheading", tr("report-weekday-distribution")),
        renderWeekdayStrip(report.rhythm.weekdayBuckets),
      );
    }
    const insights = annualInsights(report, tr, locale);
    if (insights.length) {
      const strip = el(doc, "div", "report-insights");
      for (const { label, headline, copy, article, dates } of insights) {
        const item = el(doc, "section");
        item.append(
          el(doc, "h3", "report-subheading", label),
          el(doc, "strong", "", headline),
          el(doc, "p", "report-article-meta", copy),
        );
        if (article)
          item.append(
            articleLink(article),
            el(doc, "span", "report-article-meta", dates),
          );
        strip.append(item);
      }
      card.append(strip);
    }
    return card;
  }

  let historyMetric;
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
    function select(series) {
      historyMetric = series.key;
      metric.textContent = series.label;
      table.setAttribute("aria-label", chart.title + " · " + series.label);
      buttons.forEach((button, i) => {
        const selected = chart.series[i] === series;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      rows.forEach(({ bar, total, change }, i) => {
        const point = series.points[i];
        bar.style.width = point.width;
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

  function renderFocusedArticlesCard(report) {
    const card = el(doc, "section", "card report-card");
    const head = el(doc, "div", "card-heading");
    head.append(el(doc, "h2", "", tr("report-section-articles")));
    const headRight = el(doc, "div", "report-card-head-right");
    if (report.mostRevisitedArticle) {
      headRight.append(
        el(
          doc,
          "span",
          "subtle",
          tr("report-most-revisited", {
            title: report.mostRevisitedArticle.title,
            days: ui.compact(report.mostRevisitedArticle.activeDays),
          }),
        ),
      );
    }
    const excerptLabel = el(doc, "label", "report-excerpt-toggle");
    const excerptInput = el(doc, "input");
    excerptInput.id = "report-include-excerpts";
    excerptInput.type = "checkbox";
    excerptInput.checked = Boolean(ui.reportIncludeExcerpts);
    excerptInput.addEventListener("change", () => {
      ui.reportIncludeExcerpts = excerptInput.checked;
      ui.renderReports();
    });
    excerptLabel.append(
      excerptInput,
      el(doc, "span", "", tr("report-include-excerpts")),
    );
    headRight.append(excerptLabel);
    head.append(headRight);
    card.append(head);

    if (!report.focusedArticles.length) {
      card.append(el(doc, "p", "empty-note", tr("report-no-articles")));
      return card;
    }

    const list = el(doc, "div", "report-article-list");
    for (const article of report.focusedArticles) {
      const row = el(doc, "article", "report-article-item");
      const subMeta = [];
      if (article.authors.length) {
        subMeta.push(article.authors.slice(0, 2).join(", "));
      }
      if (article.journal) subMeta.push(article.journal);
      subMeta.push(
        tr("report-article-meta", {
          annotations: ui.compact(article.annotations),
          notes: ui.compact(article.notes),
          days: ui.compact(article.activeDays),
        }),
      );
      row.append(
        articleLink(article),
        el(doc, "p", "report-article-meta", subMeta.join(" · ")),
      );

      if (ui.reportIncludeExcerpts && article.excerpts.length) {
        const excerptsBox = el(doc, "div", "report-excerpts");
        for (const ex of article.excerpts) {
          const item = el(doc, "div", "report-excerpt");
          if (ex.color) {
            const dot = el(doc, "span", "report-color-dot");
            dot.style.background = ex.color;
            item.append(dot);
          }
          const labelText =
            ex.comment && ex.text
              ? `${ex.comment} — “${ex.text}”`
              : ex.comment || ex.text;
          const linked =
            ex.kind === "annotation" && (ex.annotationKey || ex.annotationId);
          const excerpt = el(
            doc,
            linked ? "button" : "p",
            linked
              ? "operation-excerpt operation-excerpt-link"
              : "operation-excerpt",
            labelText,
          );
          if (ex.annotationTitle) {
            excerpt.textContent = "";
            excerpt.append(
              el(
                doc,
                "strong",
                "annotation-heading",
                "AI · " + ex.annotationTitle,
              ),
              el(doc, "span", "annotation-original", labelText),
            );
          }
          if (linked) {
            excerpt.type = "button";
            excerpt.addEventListener("click", () =>
              ui.openArticle({
                articleId: article.articleId,
                articleKey: article.articleKey,
                libraryId: article.libraryId,
                attachmentId: ex.attachmentId,
                attachmentKey: ex.attachmentKey,
                annotationId: ex.annotationId,
                annotationKey: ex.annotationKey,
              }),
            );
          }
          item.append(excerpt);
          excerptsBox.append(item);
        }
        row.append(excerptsBox);
      }
      list.append(row);
    }
    card.append(list);
    return card;
  }

  function renderFocusGrid(report) {
    const grid = el(doc, "div", "report-focus-grid");

    const colCard = el(doc, "section", "card report-card");
    colCard.append(el(doc, "div", "card-heading"));
    colCard.firstChild.append(
      el(doc, "h2", "", tr("report-focus-collections")),
    );
    if (report.focus.collections.length) {
      const list = el(doc, "ul", "report-rank-list");
      for (const col of report.focus.collections) {
        const li = el(doc, "li", "report-rank-row");
        const left = el(doc, "span", "report-rank-name", col.name);
        const right = el(doc, "span", "report-rank-stats");
        right.append(el(doc, "strong", "", ui.compact(col.total)));
        if (col.delta !== 0) {
          const sign = col.delta > 0 ? "+" : "";
          right.append(
            el(
              doc,
              "span",
              `report-delta-inline ${col.delta > 0 ? "up" : "down"}`,
              `${sign}${ui.compact(col.delta)}`,
            ),
          );
        }
        li.append(left, right);
        list.append(li);
      }
      colCard.append(list);
    } else {
      colCard.append(el(doc, "p", "empty-note", tr("report-no-collections")));
    }

    const tagCard = el(doc, "section", "card report-card");
    tagCard.append(el(doc, "div", "card-heading"));
    tagCard.firstChild.append(el(doc, "h2", "", tr("report-focus-tags")));
    if (report.focus.tags.length) {
      const cloud = el(doc, "div", "report-tag-cloud");
      for (const t of report.focus.tags) {
        cloud.append(
          el(
            doc,
            "span",
            "report-tag-pill",
            `#${t.name} · ${ui.compact(t.count)}`,
          ),
        );
      }
      tagCard.append(cloud);
    } else {
      tagCard.append(el(doc, "p", "empty-note", tr("report-no-tags")));
    }

    grid.append(colCard, tagCard);

    for (const dimension of ["authors", "journals"]) {
      const card = el(doc, "section", "card report-card");
      const heading = el(doc, "div", "card-heading");
      heading.append(el(doc, "h2", "", tr("report-focus-" + dimension)));
      card.append(heading);
      const ranked = report.focus[dimension];
      if (ranked.length) {
        heading.append(
          el(
            doc,
            "span",
            "subtle",
            tr("ranking-dimension-" + dimension) +
              " · " +
              ui.number(report.metrics[dimension]),
          ),
        );
        const list = el(doc, "ul", "report-rank-list");
        for (const entry of ranked) {
          const li = el(doc, "li", "report-rank-row");
          const title =
            dimension === "journals"
              ? reportJournalTitle(entry, tr)
              : entry.title;
          li.append(
            el(doc, "span", "report-rank-name", title),
            el(doc, "strong", "", ui.compact(entry.count)),
          );
          list.append(li);
        }
        card.append(list);
      } else {
        card.append(el(doc, "p", "empty-note", tr("report-no-entities")));
      }
      grid.append(card);
    }

    return grid;
  }

  function renderMilestonesAndPublications(report) {
    const nodes = [];
    if (report.periodMilestones.length) {
      const card = el(doc, "section", "card report-card");
      const head = el(doc, "div", "card-heading");
      head.append(el(doc, "h2", "", tr("report-section-milestones")));
      card.append(head, el(doc, "p", "subtle", tr("report-milestone-scope")));
      const list = el(doc, "div", "report-milestones-list");
      for (const m of report.periodMilestones) {
        const item = el(doc, "div", `report-milestone-item tier-${m.tier}`);
        const img = el(doc, "img", "report-milestone-art");
        img.src = ui.badgeArtUrl?.(m) || m.art;
        img.alt = tr("milestone-" + m.id + "-title");
        img.width = 36;
        img.height = 36;
        const info = el(doc, "div", "report-milestone-info");
        info.append(
          el(doc, "strong", "", img.alt),
          el(
            doc,
            "span",
            "subtle",
            `${tr("milestone-tier-" + m.tierName.toLowerCase())} · ${m.reachedDate}`,
          ),
        );
        item.append(img, info);
        list.append(item);
      }
      card.append(list);
      nodes.push(card);
    }

    if (report.kind === "year" && report.periodPublications.length) {
      const pubCard = el(doc, "section", "card report-card");
      const head = el(doc, "div", "card-heading");
      head.append(el(doc, "h2", "", tr("report-section-publications")));
      pubCard.append(head);
      const list = el(doc, "ul", "report-rank-list");
      for (const pub of report.periodPublications) {
        const li = el(doc, "li", "report-rank-row");
        li.append(
          el(doc, "span", "report-rank-name", pub.title),
          el(doc, "span", "subtle", pub.date),
        );
        list.append(li);
      }
      pubCard.append(list);
      nodes.push(pubCard);
    }
    return nodes;
  }

  function renderArchive() {
    const host = ui.byId("reports-view");
    if (!host) return;
    const periods = reportModel.listReportPeriods({
      annualItemUpdates: ui.annualItemUpdates,
      model: ui.model,
      relations: ui.relations || [],
      kind: ui.reportKind,
      scope: ui.reportScope,
      groupId: ui.reportGroupId,
      allRows: ui.workspaceRows(),
      libraries: ui.libraries || [],
      now: new Date(),
    });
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
    const compareLabel = report.previousRange.equalElapsed
      ? tr("report-compare-to-date")
      : tr("report-compare-previous");

    const kpiGrid = el(doc, "div", "report-kpi-grid");
    for (const [labelKey, value, deltaObj] of [
      [
        "report-kpi-active-days",
        report.metrics.activeDays,
        report.deltas.activeDays,
      ],
      [
        "report-kpi-articles",
        report.metrics.positiveArticles,
        report.deltas.positiveArticles,
      ],
      [
        "report-kpi-annotations",
        report.metrics.annotations,
        report.deltas.annotations,
      ],
      ["report-kpi-notes", report.metrics.notes, report.deltas.notes],
    ]) {
      const card = el(doc, "div", "card report-kpi-card");
      const delta = formatDeltaBadge(deltaObj, ui);
      card.append(
        el(doc, "span", "report-kpi-label", tr(labelKey)),
        el(doc, "strong", "report-kpi-value", ui.compact(value)),
        el(
          doc,
          "span",
          `report-delta ${delta.cls}`,
          `${delta.text} · ${compareLabel}`,
        ),
      );
      kpiGrid.append(card);
    }
    host.append(kpiGrid);

    const metaStrip = el(doc, "div", "report-meta-strip");
    metaStrip.append(
      el(
        doc,
        "span",
        "report-meta-pill",
        `${tr("report-kpi-added")}: ${ui.compact(report.metrics.addedArticles)}`,
      ),
      el(
        doc,
        "span",
        "report-meta-pill",
        `${tr("report-kpi-revisited")}: ${ui.compact(report.metrics.revisitedArticles)}`,
      ),
      el(
        doc,
        "span",
        "report-meta-pill",
        tr("report-carryover-summary", {
          continued: ui.compact(report.carryover.continuedArticles),
          added: ui.compact(report.carryover.newArticles),
        }),
      ),
    );
    if (report.metrics.charteroSeconds > 0) {
      metaStrip.append(
        el(
          doc,
          "span",
          "report-meta-pill",
          `${tr("report-kpi-chartero")}: ${formatDuration(report.metrics.charteroSeconds)}`,
        ),
      );
    }
    host.append(metaStrip);

    host.append(renderRhythmCard(report));
    const history = historyChart(report, tr, appLocale());
    if (history) host.append(renderHistoryCard(history));
    host.append(
      renderFocusedArticlesCard(report),
      renderFocusGrid(report),
      ...renderMilestonesAndPublications(report),
    );
  };
}

const api = { attach, openReportHTML, formatPeriodLabel };
export { attach, openReportHTML, formatPeriodLabel };
export default api;
