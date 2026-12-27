import { heatmapLabels } from "./heatmap.mjs";
import { annualInsights } from "./recap-insights.mjs";
import { rhythmChart } from "./report-model.mjs";

// Keep the entire plot on one tab stop. Native buttons handle Enter and Space;
// the calendar is laid out in columns, one week per column.
function navigate(items, calendar = false) {
  if (!items.length) return;
  const keys = calendar
    ? { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }
    : { ArrowLeft: -1, ArrowRight: 1 };
  let current = items.find((item) => item.tabIndex === 0) || items[0];
  for (const [index, item] of items.entries()) {
    item.tabIndex = item === current ? 0 : -1;
    item.addEventListener("focus", () => {
      current.tabIndex = -1;
      current = item;
      item.tabIndex = 0;
    });
    item.addEventListener("keydown", (event) => {
      let target;
      if (event.key === "Home") target = items[0];
      else if (event.key === "End") target = items.at(-1);
      else if (keys[event.key]) target = items[index + keys[event.key]];
      else return;
      event.preventDefault();
      target?.focus();
    });
  }
}

export function renderRhythmCard({ ui, doc, report, tr, locale, articleLink }) {
  function make(tag, className, text) {
    const el = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    if (tag === "button") el.type = "button";
    return el;
  }
  const card = make("section", "card report-card report-rhythm");
  const head = make("div", "card-heading");
  const meta = make("span", "subtle");
  const controls = make("div", "trend-presets");
  const reset = make("button", "", tr("filter-reset"));
  const scale = make("button", "trend-log", tr("trend-log"));
  scale.title = tr("trend-log-hint");
  controls.append(reset, scale);
  head.append(make("h2", "", tr("report-section-rhythm")), meta, controls);

  // Keep just the current chart while visiting its records. The report itself
  // and all exported formats always describe the complete period.
  const key = [
    report.kind,
    report.coverage.rangeStartKey,
    report.scope,
    report.groupId,
  ].join(":");
  if (ui.reportRhythmState?.key !== key) {
    ui.reportRhythmState = { key, hidden: new Set(), logarithmic: null };
  }
  const state = ui.reportRhythmState;
  const { hidden } = state;
  let chart;
  const legend = make("div", "report-bar-legend");
  legend.setAttribute("role", "group");
  legend.setAttribute("aria-label", tr("report-rhythm-categories"));
  legend.title = tr("report-rhythm-hint");
  const total = make("strong", "trend-total");
  total.setAttribute("aria-live", "polite");
  const plots = make("div", "report-rhythm-plots");
  card.append(head, legend, plots);

  function mark(el, title, count, start, end, categories) {
    el.title = title;
    el.setAttribute("aria-label", title);
    el.tabIndex = count ? 0 : -1;
    if (!count) {
      el.setAttribute("aria-disabled", "true");
      return;
    }
    el.setAttribute("aria-description", tr("breakdown-view-activity"));
    el.addEventListener("click", () =>
      ui.openReportActivities(report, { start, end, categories }),
    );
  }

  function stackedBars({ bars, axis, selected }) {
    const wrap = make("div", "report-bars");
    const grid = make("div", "report-bar-axis");
    grid.setAttribute("aria-hidden", "true");
    for (const value of axis.ticks) {
      const line = make("span", "trend-line", ui.compact(value));
      line.style.bottom = `${axis.position(value) * 100}%`;
      grid.append(line);
    }
    const buttons = [];
    for (const {
      future,
      height,
      segments,
      label,
      title,
      total,
      start,
      end,
    } of bars) {
      const col = make("div", "report-bar-col");
      if (future) col.classList.add("is-future");
      const track = make(future ? "div" : "button", "report-bar-track");
      if (!future) {
        mark(track, title, total, start, end, selected);
        buttons.push(track);
      }
      const bar = make("span", "report-bar-stack");
      bar.style.height = `${height}%`;
      for (const { id, color, percent } of segments) {
        const seg = make("span", `report-bar-seg cat-${id}`);
        seg.style.backgroundColor = color;
        seg.style.height = `${percent}%`;
        bar.append(seg);
      }
      track.append(bar);
      col.append(track, make("span", "report-bar-label", label));
      wrap.append(col);
    }
    navigate(buttons);
    wrap.append(grid);
    if (!axis.peak)
      wrap.append(make("span", "report-rhythm-empty", tr("trend-empty")));
    return wrap;
  }

  function weekdayStrip(weekdays) {
    const strip = make("div", "report-weekday-strip");
    const max = Math.max(1, ...weekdays.map((w) => w.total));
    for (const { label, total, count } of weekdays) {
      const item = make("div", "report-weekday-cell");
      const bg = make("div", "report-weekday-bar");
      const fill = make("span", "report-weekday-fill");
      fill.style.width = `${(total / max) * 100}%`;
      bg.append(fill);
      item.append(
        make("span", "report-weekday-name", label),
        bg,
        make("span", "report-weekday-count", count),
      );
      strip.append(item);
    }
    return strip;
  }

  function yearHeatmap({ bars, cells, cellTitle, selected }) {
    const { columns, months } = report.rhythm.heatmap;
    const container = make("div", "report-year-heatmap");
    const monthRow = make("div", "report-heatmap-months");
    const grid = make("div", "report-heatmap-grid");
    monthRow.style.gridTemplateColumns =
      grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    for (const { month, col } of months) {
      const { title, total, start, end, label } = bars[month];
      const item = make(
        total ? "button" : "span",
        "report-heatmap-month",
        label,
      );
      item.style.gridColumnStart = String(col + 1);
      if (total) mark(item, title, total, start, end, selected);
      monthRow.append(item);
    }
    const buttons = [];
    for (const cell of cells) {
      const active = cell.inYear && !cell.future;
      const box = make(
        active ? "button" : "span",
        "heatmap-cell report-heatmap-cell",
      );
      if (!cell.inYear) box.classList.add("is-outside");
      else if (cell.future) box.classList.add("is-future");
      box.style.gridColumnStart = String(cell.col + 1);
      box.style.gridRowStart = String(cell.row + 1);
      if (active) {
        box.dataset.level = String(cell.level);
        mark(box, cellTitle(cell), cell.count, cell.date, cell.date, selected);
        buttons.push(box);
      }
      grid.append(box);
    }
    navigate(buttons, true);
    const key = make("div", "heatmap-legend");
    for (const [level, label] of heatmapLabels.entries()) {
      const swatch = make("i");
      swatch.dataset.level = String(level);
      key.append(swatch, make("span", "", label));
    }
    container.append(monthRow, grid, key);
    return container;
  }

  function draw() {
    chart = rhythmChart(report, tr, locale, state);
    const { meta: headline, selected, axis, weekdays } = chart;
    meta.textContent = headline.join(" · ");
    scale.setAttribute("aria-pressed", String(axis.logarithmic));
    reset.disabled = !hidden.size && state.logarithmic == null;
    if (!legend.firstChild) {
      for (const { id, color, label, count } of chart.categories) {
        const item = make("button");
        const dot = make("i", "category-dot");
        dot.style.backgroundColor = color;
        item.append(dot, make("span", "", label), make("strong", "", count));
        item.addEventListener("click", () => {
          if (hidden.has(id)) hidden.delete(id);
          else hidden.add(id);
          draw();
        });
        legend.append(item);
      }
      legend.append(total);
    }
    chart.categories.forEach(({ id }, i) => {
      const item = legend.children[i];
      item.setAttribute("aria-pressed", String(!hidden.has(id)));
      item.disabled = selected.length === 1 && selected[0] === id;
    });
    const count = chart.bars.reduce((sum, bar) => sum + bar.total, 0);
    total.textContent = tr(
      count === 1 ? "count-activities-one" : "count-activities-other",
      { count: count.toLocaleString(locale) },
    );
    plots.replaceChildren();
    if (chart.cells) plots.append(yearHeatmap(chart));
    plots.append(stackedBars(chart));
    if (weekdays) {
      plots.append(
        make("h3", "report-subheading", tr("report-weekday-distribution")),
        weekdayStrip(weekdays),
      );
    }
  }

  scale.addEventListener("click", () => {
    state.logarithmic = !chart.axis.logarithmic;
    draw();
  });
  reset.addEventListener("click", () => {
    hidden.clear();
    state.logarithmic = null;
    draw();
  });
  draw();
  const insights = annualInsights(report, tr, locale);
  if (insights.length) {
    const strip = make("div", "report-insights");
    for (const { label, headline, copy, article, dates } of insights) {
      const item = make("section");
      item.append(
        make("h3", "report-subheading", label),
        make("strong", "", headline),
        make("p", "report-article-meta", copy),
      );
      if (article)
        item.append(
          articleLink(article),
          make("span", "report-article-meta", dates),
        );
      strip.append(item);
    }
    card.append(strip);
  }
  return card;
}
