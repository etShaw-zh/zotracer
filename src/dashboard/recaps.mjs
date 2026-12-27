import L10n from "./l10n.mjs";
import {
  identityReason,
  medalThresholds,
  reportCovers,
} from "./report-model.mjs";
import {
  drawCover,
  drawSeal,
  emblems,
  loadArt,
  createSculpture,
  ease,
} from "./recap-art.mjs";
import { annualInsights } from "./recap-insights.mjs";
import {
  historyLabel,
  historyMetrics,
  historyMilestone,
} from "./recap-history.mjs";
import { drawRecapScene, ringProgress } from "./recap-rings-art.mjs";
import { timeScenes } from "./recap-time-art.mjs";
import { libraryScenes } from "./recap-library-art.mjs";
import { movieFor, publicRecap } from "./recap-movie.mjs";
import { exportRecapVideo, recapVideoFormat } from "./recap-video.mjs";
import { createRecapSound } from "./recap-sound.mjs";
import { savePng } from "./share.mjs";

const tr = (key, args) => L10n.t(key, args);
const monthName = (date, year = false) =>
  date.toLocaleDateString(L10n.locale(), {
    month: "long",
    ...(year ? { year: "numeric" } : {}),
  });
const annual = (year) => tr("recap-year", { year });
const pad = (n) => String(n).padStart(2, "0");
const issueLabel = (p) =>
  tr("recap-month", { month: monthName(p.start, true) });
const titleFor = (identity) => tr("recap-name-" + identity.id);
const hasActivity = (period) => period.activeDays || period.libraryDays;
const libraryDays = (period) =>
  tr("recap-library-days", { count: period.libraryDays });

export function chooseCovers({ years, months }, now) {
  const available = years.filter(hasActivity);
  const year =
    (now.getMonth() === 0 &&
      available.find((y) => y.start.getFullYear() === now.getFullYear() - 1)) ||
    available[0];
  const month =
    months.find((m) => !m.current && m.activeDays) ||
    months.find((m) => m.activeDays);
  return {
    year,
    month,
    primary:
      year && (!month || [0, 11].includes(now.getMonth())) ? "year" : "month",
  };
}

export function chapters(report) {
  const { story, periodMilestones, periodPublications, metrics } = report;
  const pages = metrics.activeDays ? ["intro"] : [];
  const ending =
    report.kind === "year" && story.history ? ["rings", "seal"] : ["seal"];
  if (report.kind === "year") {
    if (story.libraryGrowth) pages.push("library");
    if (story.curation) pages.push("curation");
  }
  if (!metrics.activeDays) return pages.length ? [...pages, ...ending] : [];
  pages.push("calendar");
  if (story.timePreference) pages.push("hours");
  if (metrics.positiveArticles) pages.push("network");
  if (story.revisit) pages.push("revisit");
  if (story.crossYear) pages.push("cross-year");
  if (story.companion) pages.push("companion");
  if (
    metrics.annotations ||
    metrics.notes ||
    report.focusedArticles.some((item) => item.excerpts.length)
  )
    pages.push("ink");
  if (periodMilestones.length || periodPublications.length)
    pages.push("growth");
  return [...pages, ...ending];
}

export function createRecaps(ui, win, zotero) {
  const doc = win.document;
  const dialogHost = doc.body || doc.documentElement;
  const reduced = win.matchMedia?.("(prefers-reduced-motion: reduce)");
  const node = (tag, cls, text) => {
    const e = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = (text, fn, cls = "rc-link", label) => {
    const b = node("button", cls, text);
    b.type = "button";
    if (label) {
      b.setAttribute("aria-label", label);
      b.title = label;
    }
    b.addEventListener("click", fn);
    return b;
  };
  const div = (cls, ...kids) => {
    const e = node("div", cls);
    e.append(...kids);
    return e;
  };
  const tag = (text) => node("div", "rc-tag", text);
  const title = (text) => node("h2", "rc-title", text);
  const para = (text) => node("p", "rc-lead", text);
  const yearOf = (period) => period.start.getFullYear();
  const dayLabel = (count) => tr("recap-days", { count });
  const articleLabel = (count) => tr("recap-articles", { count });
  const focusHome = () => {
    ui.switchView("milestones");
    ui.byId("recap-cover")?.querySelector(".rc-actions button")?.focus();
  };
  const location = () => ui.byId("workspace-scroll");
  let cached,
    returnToYear = null,
    film = null,
    monthSound = null,
    cancelVideo = null,
    pending = null,
    lastPeriod = null,
    resumeScene = null,
    details = false;
  function stop() {
    cancelVideo?.();
    film?.close();
    monthSound?.dispose();
    monthSound = null;
  }
  ui.resetRecap = ({ keepPosition = false } = {}) => {
    stop();
    // Visiting the records should not discard the chart or chapter to resume.
    if (keepPosition) return;
    ui.reportRhythmState = null;
    pending = null;
    lastPeriod = null;
    resumeScene = null;
    returnToYear = null;
    details = false;
  };
  win.addEventListener?.("unload", stop, { once: true });

  function launch(kind, period) {
    ui.resetRecap();
    ui.reportKind = kind;
    ui.reportScope = "personal";
    ui.reportGroupId = null;
    ui.reportAnchor = period?.start || new Date();
    ui.reportArchive = !period;
    pending = { scene: "intro" };
    ui.switchView("reports");
  }
  function medallion(year, identity, size = 480) {
    const canvas = node("canvas", "rc-medal");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return canvas;
    const art = loadArt(ui, doc, identity?.id);
    const paint = () => {
      ctx.setTransform(1, 0, 0, 1, size / 2, size / 2);
      ctx.clearRect(-size / 2, -size / 2, size, size);
      drawSeal(ctx, art, year, size * 0.49);
    };
    art?.addEventListener("load", paint, { once: true });
    paint();
    return canvas;
  }

  const medalOrder = Object.keys(emblems);
  const coverSelection = { open: false };
  // Use one tab stop per row. Changing a selection never opens a report or
  // marks a notification as read.
  function picker(row, label, items, build, change) {
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    const buttons = items.map((item, index) => {
      const button = build(item, () => select(item, true));
      button.addEventListener("keydown", (event) => {
        const next = {
          ArrowRight: (index + 1) % items.length,
          ArrowLeft: (index + items.length - 1) % items.length,
          Home: 0,
          End: items.length - 1,
        }[event.key];
        if (
          !Number.isInteger(next) ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey
        )
          return;
        event.preventDefault();
        select(items[next], true);
        buttons[next].focus();
      });
      row.append(button);
      return button;
    });
    function select(item, manual = false) {
      buttons.forEach((button, index) => {
        const active = items[index] === item;
        button.tabIndex = active ? 0 : -1;
        button.setAttribute("aria-pressed", String(active));
      });
      change(item, manual);
    }
    return select;
  }

  ui.renderRecapCover = () => {
    const root = ui.byId("recap-cover");
    if (!root) return;
    const now = new Date(),
      day = ui.model.dayKey(now),
      rows = ui.workspaceRows();
    if (
      cached?.rows !== rows ||
      cached?.annualItemUpdates !== ui.annualItemUpdates ||
      cached?.relations !== ui.relations ||
      cached?.day !== day ||
      cached?.libraries !== ui.libraries
    ) {
      cached = {
        rows,
        annualItemUpdates: ui.annualItemUpdates,
        day,
        relations: ui.relations,
        libraries: ui.libraries,
        ...reportCovers({
          allRows: rows,
          annualItemUpdates: ui.annualItemUpdates,
          libraries: ui.libraries,
          relations: ui.relations || [],
          now,
        }),
      };
    }
    const preferred = chooseCovers(cached, now);
    const years = cached.years.filter(hasActivity);
    const selected =
      years.find((p) => yearOf(p) === coverSelection.year) || preferred.year;
    const gallery = node("details", "rc-gallery");
    gallery.open = coverSelection.open;
    gallery.addEventListener("toggle", () => {
      coverSelection.open = gallery.open;
    });

    // A year describes one award. A design can be earned in several years,
    // but only occupies one place in the collection.
    const awards = new Map();
    for (const period of years) {
      if (!period.identity) continue;
      const id = period.identity.id;
      if (!awards.has(id)) awards.set(id, []);
      awards.get(id).push(yearOf(period));
    }
    const heading = node("summary", "rc-gallery-label");
    heading.append(
      node("span", "", tr("recap-album")),
      node(
        "span",
        "rc-collected",
        tr("recap-collected", { count: awards.size, total: medalOrder.length }),
      ),
    );
    const strip = div("rc-collection");
    const name = node("strong", "rc-rule-name");
    const rule = node("span", "rc-rule");
    const earned = node("span", "rc-earned");
    const explanation = div("rc-condition", name, rule, earned);
    explanation.setAttribute("aria-live", "polite");
    explanation.setAttribute("aria-atomic", "true");
    const status = (id) =>
      awards.has(id)
        ? tr("recap-earned", {
            years: awards
              .get(id)
              .join(
                L10n.locale().startsWith("zh") || L10n.locale().startsWith("ja")
                  ? "、"
                  : ", ",
              ),
          })
        : tr("milestone-tier-locked");
    const showCondition = picker(
      strip,
      tr("recap-rules"),
      medalOrder,
      (id, select) => {
        const label = tr("recap-name-" + id);
        const button = btn("", select, "rc-edition");
        button.setAttribute("data-earned", String(awards.has(id)));
        button.setAttribute("aria-label", label + " · " + status(id));
        button.append(loadArt(ui, doc, id), node("span", "", label));
        return button;
      },
      (id, manual) => {
        if (manual) coverSelection.id = id;
        name.textContent = tr("recap-name-" + id);
        rule.textContent = tr("recap-rule-" + id, medalThresholds);
        earned.textContent = status(id);
        earned.setAttribute("data-earned", String(awards.has(id)));
      },
    );
    gallery.append(
      heading,
      node("p", "rc-album-hint", tr("recap-rule-intro", medalThresholds)),
      strip,
      explanation,
    );

    const engraving = node("canvas", "rc-engraving");
    drawCover(engraving);
    const switches = div("rc-years");
    const content = div("rc-feature");
    const cover = div(
      "rc-skin rc-cover",
      engraving,
      div("rc-cover-head", node("h2", "", tr("recap-gallery")), switches),
      content,
    );
    function renderYear(year) {
      const y = year ? yearOf(year) : now.getFullYear();
      const identity = year?.identity;
      const month =
        year === preferred.year
          ? preferred.month
          : cached.months.find((p) => p.activeDays && yearOf(p) === y);
      const primary = year === preferred.year ? preferred.primary : "year";
      const hero = identity
        ? btn(
            "",
            () => {
              gallery.open = true;
              coverSelection.id = null;
              showCondition(identity.id);
            },
            "rc-crest",
            titleFor(identity) + " · " + tr("recap-rules"),
          )
        : div("rc-crest");
      cover.setAttribute("data-medal", identity?.id || "none");
      if (identity) hero.append(medallion(y, identity));
      else {
        const book = node("canvas", "rc-placeholder");
        const ctx = book.getContext?.("2d");
        if (ctx) {
          book.width = book.height = 500;
          ctx.translate(250, 250);
          ctx.scale(0.83, 0.83);
          const months = Array(12).fill(0);
          for (const p of cached.months)
            if (yearOf(p) === y) months[p.start.getMonth()] = p.activeDays;
          createSculpture({ year: y, months, days: year?.activeDays || 0 })(
            ctx,
            { id: "intro" },
          );
        }
        hero.append(book);
      }
      const copy = div(
        "rc-cover-copy",
        node(
          "span",
          "rc-edition-name",
          [y, tr("scope-personal"), year?.current && tr("report-to-date")]
            .filter(Boolean)
            .join(" · "),
        ),
        node("h3", "rc-title", identity ? titleFor(identity) : annual(y)),
        para(
          identity
            ? identityReason(identity, tr, L10n.locale())
            : !year
              ? tr("recap-empty")
              : year.activeDays
                ? [dayLabel(year.activeDays), articleLabel(year.articles)].join(
                    " · ",
                  )
                : libraryDays(year),
        ),
      );
      const actions = div("rc-actions");
      function reportButton(kind, period, label) {
        const leading = primary === kind;
        const button = btn(
          label + (leading ? "  →" : "  ↗"),
          () => launch(kind, period),
          leading ? "rc-primary" : "rc-link",
        );
        ui.tagReportButton?.(button, kind, period.start);
        return button;
      }
      if (year) {
        const annualButton = reportButton("year", year, tr("recap-open"));
        if (month) {
          const monthlyButton = reportButton("month", month, issueLabel(month));
          if (primary === "year") actions.append(annualButton, monthlyButton);
          else actions.append(monthlyButton, annualButton);
        } else actions.append(annualButton);
      }
      actions.append(btn(tr("recap-shelf"), () => launch("month", null)));
      content.replaceChildren(hero, copy, actions);
    }
    const selectYear = picker(
      switches,
      tr("period-year"),
      years,
      (period, select) => btn(String(yearOf(period)), select, "rc-year"),
      (period, manual) => {
        if (manual) {
          coverSelection.year = yearOf(period);
          coverSelection.id = null;
        }
        renderYear(period);
        showCondition(
          coverSelection.id || period.identity?.id || medalOrder[0],
        );
      },
    );
    if (selected) selectYear(selected);
    else {
      renderYear(null);
      showCondition(coverSelection.id || medalOrder[0]);
    }
    root.replaceChildren(div("rc-album", cover, gallery));
  };

  function openMonth(report, date, scene, index = 0) {
    returnToYear = {
      start: report.range.start,
      scene,
      index,
      scope: ui.reportScope,
      group: ui.reportGroupId,
    };
    film?.close();
    ui.reportKind = "month";
    ui.reportAnchor = date;
    ui.reportArchive = false;
    ui.renderReports();
  }
  function resume() {
    const y = returnToYear;
    if (!y) return;
    ui.reportKind = "year";
    ui.reportAnchor = y.start;
    ui.reportArchive = false;
    ui.reportScope = y.scope;
    ui.reportGroupId = y.group;
    pending = y;
    returnToYear = null;
    details = false;
    ui.renderReports();
  }
  function backButton() {
    return btn(
      "←  " + tr(returnToYear ? "recap-back" : "recap-return"),
      returnToYear ? resume : focusHome,
      "rc-back",
    );
  }
  function counts(report, dimensions = null) {
    const m = report.metrics;
    const stats = div(dimensions ? "rc-counts rc-dimensions" : "rc-counts");
    for (const k of dimensions || ["articles", "annotations", "notes"]) {
      const n = k === "articles" ? m.positiveArticles : m[k];
      if (dimensions && !n) continue;
      const prefix =
        dimensions && ["articles", "authors", "journals"].includes(k)
          ? "ranking-dimension-"
          : "report-kpi-";
      stats.append(
        div(
          "",
          node("strong", "", ui.number(n)),
          node("span", "", tr(prefix + k)),
        ),
      );
    }
    return stats;
  }
  function datesOf(report) {
    const rows = report.focusedArticles.flatMap((article) =>
      article.excerpts.map((moment) => ({ article, moment })),
    );
    rows.sort(
      (a, b) =>
        Number(Boolean(b.moment.comment)) - Number(Boolean(a.moment.comment)) ||
        b.moment.date.localeCompare(a.moment.date),
    );
    // Each date button should open a distinct moment.
    const days = new Set();
    return rows
      .filter(({ moment }) => {
        if (days.has(moment.date)) return false;
        days.add(moment.date);
        return true;
      })
      .slice(0, 5);
  }
  function page(article, moment, show = true) {
    const sheet = div("rc-sheet");
    const kind = moment.kind === "reading" ? "reading" : moment.kind + "s";
    sheet.append(
      node("small", "", moment.date + "  ·  " + tr("category-" + kind)),
      node("h3", "", article.title),
    );
    if (show && moment.text) {
      const quote = node("mark", "", moment.text);
      if (moment.color) quote.style.setProperty("--rc-highlight", moment.color);
      sheet.append(div("rc-quote", quote));
    }
    if (show && moment.comment)
      sheet.append(node("p", "rc-comment", moment.comment));
    if (
      article.articleId ||
      moment.annotationKey ||
      moment.annotationId ||
      moment.noteId
    ) {
      const link = btn(tr("recap-source") + "  ↗", () => {
        film?.pause();
        if (moment.noteId && ui.selectArticle) ui.selectArticle(moment.noteId);
        else ui.openArticle({ ...article, ...moment });
      });
      sheet.append(link);
    }
    return sheet;
  }
  function colors(story) {
    const palette = div("rc-colors");
    for (const { color, count } of story.colors.slice(0, 9)) {
      const shade = node("span", "", count);
      shade.style.borderColor = color;
      palette.append(shade);
    }
    return palette;
  }
  function calendar(report, selected) {
    const start = report.range.start,
      active = new Set(report.story.dayKeys);
    const month = div("rc-calendar");
    for (let i = 0; i < 7; i++) {
      month.append(
        node(
          "small",
          "",
          new Date(2024, 0, 1 + i).toLocaleDateString(L10n.locale(), {
            weekday: "short",
          }),
        ),
      );
    }
    for (let d = 1; d <= report.range.totalDays; d++) {
      const date = new Date(yearOf(report.range), start.getMonth(), d);
      const key = ui.model.dayKey(date);
      const cls =
        key === selected
          ? "rc-chosen"
          : active.has(key)
            ? "rc-active"
            : date > report.range.effectiveEnd
              ? "rc-future"
              : "";
      const day = node("span", cls, d);
      if (d === 1)
        day.style.gridColumn = String(((start.getDay() + 6) % 7) + 1);
      day.title = key;
      month.append(day);
    }
    return month;
  }
  function monthSpread(report) {
    const left = div("rc-month-column"),
      right = div("rc-leaves");
    const rows = ui.reportIncludeExcerpts ? datesOf(report) : [];
    function leafAt(i, direction) {
      const item = rows[i];
      const m = report.metrics;
      left.replaceChildren(tag(issueLabel(report.range)));
      if (m.authors || m.journals)
        left.append(
          title(dayLabel(m.activeDays)),
          counts(report, ["articles", "authors", "journals"]),
        );
      else
        left.append(
          title(
            [
              dayLabel(m.activeDays),
              m.positiveArticles && articleLabel(m.positiveArticles),
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        );
      if (m.positiveArticles)
        left.append(
          para(
            tr("recap-continue", { count: report.carryover.continuedArticles }),
          ),
        );
      left.append(calendar(report, item?.moment.date));
      if (item) {
        const controls = div("rc-leaf-nav");
        if (rows.length > 1)
          controls.append(
            btn(
              "←",
              () => leafAt((i + rows.length - 1) % rows.length, -1),
              "rc-round",
              tr("activity-previous"),
            ),
            node("span", "", i + 1 + " / " + rows.length),
            btn(
              "→",
              () => leafAt((i + 1) % rows.length, 1),
              "rc-round",
              tr("activity-next"),
            ),
          );
        right.replaceChildren(page(item.article, item.moment), controls);
        if (direction)
          (direction < 0 ? controls.firstChild : controls.lastChild).focus({
            preventScroll: true,
          });
      } else {
        const art = node("canvas", "rc-still");
        const ctx = art.getContext?.("2d");
        if (ctx) {
          art.width = art.height = 600;
          ctx.translate(300, 300);
          createSculpture(publicRecap(report))(ctx, { id: "intro" });
        }
        right.replaceChildren(art, counts(report, ["annotations", "notes"]));
      }
    }
    leafAt(0);
    return div("rc-skin rc-month", left, right);
  }

  function equalizer() {
    const wave = node("span", "rc-eq");
    wave.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 5; i++) wave.append(node("i"));
    return wave;
  }
  function readerMusic(shortcut) {
    const sound = createRecapSound(win, 24000, () => update(true));
    const button = btn("", toggle, "rc-music");
    button.append(equalizer());
    function update(failed = false) {
      const label = failed
        ? tr("recap-music-unavailable")
        : tr(sound.enabled ? "recap-music-off" : "recap-music-on");
      button.title = label + (shortcut ? " (M)" : "");
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(sound.enabled));
    }
    function toggle() {
      const enabling = !sound.enabled;
      sound.set(enabling);
      if (sound.enabled === enabling) update();
    }
    if (shortcut) button.setAttribute("aria-keyshortcuts", "M");
    update();
    return { sound, button, toggle };
  }

  function openVideo(report) {
    if (cancelVideo) return;
    film?.pause();
    monthSound?.pause(true);
    const { activeElement } = doc;
    const parent = film?.root || ui.byId("dashboard-app");
    const overlay = div("dialog-backdrop rc-overlay");
    const dialog = node("section", "dashboard-dialog rc-export");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", tr("recap-video"));
    const canvas = node("canvas", "rc-preview");
    canvas.width = 720;
    canvas.height = 1280;
    const data = publicRecap(report);
    const image = loadArt(ui, doc, data.emblem);
    const silentFormat = recapVideoFormat(canvas);
    const musicFormat = recapVideoFormat(canvas, true);
    let withMusic = Boolean(
      musicFormat && (film?.sound || monthSound)?.enabled,
    );
    let format;
    const { draw, durationMs } = movieFor(
      data,
      canvas,
      image,
      tr,
      L10n.locale(),
    );
    const stop = new win.AbortController();
    const message = node("p", "rc-progress");
    const info = node("p");
    const sound = createRecapSound(win, durationMs, () => {
      message.textContent = tr("recap-music-unavailable");
    });
    const toggle = btn(
      "",
      () => {
        message.textContent = "";
        withMusic = !withMusic;
        refreshMusic();
      },
      "rc-music-switch",
      tr("recap-music-video"),
    );
    toggle.setAttribute("role", "switch");
    const label = node("span", "rc-music-status");
    toggle.append(
      equalizer(),
      node("span", "", tr("recap-music-video")),
      label,
      node("span", "rc-knob"),
    );
    toggle.hidden = !musicFormat;
    function refreshMusic() {
      format = withMusic ? musicFormat : silentFormat;
      info.textContent = format
        ? tr("recap-film-info", {
            format: format.toUpperCase(),
            seconds: durationMs / 1000,
          })
        : tr("recap-unsupported");
      start.disabled = !format;
      toggle.setAttribute("aria-checked", String(withMusic));
      label.textContent = tr(
        withMusic ? "recap-music-audible" : "recap-music-silent",
      );
      if (!withMusic && sound.enabled)
        origin = win.performance.now() - sound.elapsedMs;
      sound.set(withMusic);
    }
    let preview,
      previousFrame = 0,
      origin = 0;
    function playPreview(time) {
      if (stop.signal.aborted || start.disabled || start.hidden) return;
      preview = win.requestAnimationFrame(playPreview);
      if (doc.hidden || time - previousFrame < 50) return;
      previousFrame = time;
      if (!origin) origin = time;
      const elapsed = sound.enabled
        ? sound.elapsedMs
        : Math.max(0, time - origin);
      draw((elapsed % durationMs) / durationMs);
    }
    message.setAttribute("role", "status");
    const cancel = () => {
      stop.abort();
      sound.dispose();
      monthSound?.pause(false);
      win.cancelAnimationFrame(preview);
      overlay.remove();
      parent?.removeAttribute("inert");
      cancelVideo = null;
      if (activeElement?.isConnected) activeElement.focus();
    };
    const cancelBtn = btn(tr("common-cancel"), cancel, "action-button");
    const start = btn(
      tr("recap-encode"),
      async () => {
        if (start.disabled) return;
        win.cancelAnimationFrame(preview);
        cancelBtn.focus();
        start.disabled = true;
        toggle.disabled = true;
        sound.pause(true);
        message.textContent = "";
        try {
          const saved = await exportRecapVideo({
            canvas,
            draw,
            withMusic,
            durationMs,
            format,
            zotero,
            filename:
              "ZoTracer-" +
              data.year +
              (data.month ? "-" + pad(data.month) : ""),
            pickerTitle: tr("recap-video"),
            signal: stop.signal,
            onProgress: (p) => {
              message.textContent = tr("recap-rendering", {
                percent: Math.floor(p * 100),
              });
            },
          });
          if (stop.signal.aborted) return;
          if (saved) {
            message.textContent = tr("recap-saved");
            cancelBtn.textContent = tr("common-close");
            start.hidden = true;
            cancelBtn.focus();
          }
        } catch (e) {
          message.textContent =
            e.code === "unsupported"
              ? tr("recap-unsupported")
              : tr("report-export-failed", { error: e.message });
        } finally {
          start.disabled = false;
          if (!stop.signal.aborted && !start.hidden) {
            toggle.disabled = false;
            sound.pause(false);
            start.focus();
            if (!reduced?.matches)
              preview = win.requestAnimationFrame(playPreview);
          }
        }
      },
      "action-button rc-save",
    );
    refreshMusic();
    dialog.append(
      canvas,
      div(
        "rc-export-copy",
        node("h2", "", tr("recap-video")),
        info,
        toggle,
        node("p", "", tr("recap-private")),
        message,
        div("rc-actions", start, cancelBtn),
      ),
    );
    overlay.append(dialog);
    dialogHost.append(overlay);
    parent?.setAttribute("inert", "");
    cancelVideo = cancel;
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const controls = [toggle, start, cancelBtn].filter(
          (b) => !b.disabled && !b.hidden,
        );
        const index = controls.indexOf(doc.activeElement);
        controls[
          (index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length
        ].focus();
      }
    });
    draw((1.65 * 1000) / durationMs);
    if (format && !reduced?.matches)
      preview = win.requestAnimationFrame(playPreview);
    (format ? start : cancelBtn).focus();
  }

  function showYear(report, initial = {}) {
    stop();
    const pages = chapters(report),
      { story, metrics, range } = report;
    if (!pages.length) return;
    const y = yearOf(range);
    const publicData = publicRecap(report);
    const insights = new Map(
      annualInsights(report, tr, L10n.locale()).map((entry) => [
        entry.id,
        entry,
      ]),
    );
    const art = createSculpture(publicData, undefined, {
      ...timeScenes(publicData),
      ...libraryScenes(publicData),
    });
    const root = div("rc-skin rc-film");
    const app = ui.byId("dashboard-app");
    const opener = doc.activeElement;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", annual(y));
    const canvas = node("canvas", "rc-art");
    canvas.width = canvas.height = 1080;
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d");
    const contents = div("rc-scene");
    const stage = div("rc-stage", canvas, contents);
    let index = Math.max(0, pages.indexOf(initial.scene)),
      previous = "calendar",
      time = 0,
      elapsed = 0,
      transition = 0,
      raf,
      last = 0,
      playing = false,
      counters = [],
      updateRings,
      focus = initial.index || 0,
      tilt = 0,
      targetTilt = 0;
    const closing = () => index === pages.length - 1;
    const music = readerMusic(true);
    const duration = () =>
      insights.has(pages[index]) ||
      ["ink", "revisit", "rings"].includes(pages[index])
        ? 9
        : 6.5;
    function close() {
      win.cancelAnimationFrame(raf);
      music.sound.dispose();
      root.remove();
      app?.removeAttribute("inert");
      film = null;
      if (opener?.isConnected) opener.focus?.({ preventScroll: true });
    }
    const detailsButton = btn(tr("recap-detail"), () => {
      details = true;
      resumeScene = { year: y, scene: pages[index], index: focus };
      close();
      ui.byId("rc-reopen")?.focus();
    });
    const videoBtn = btn(tr("recap-video") + "  ↗", () => openVideo(report));
    const home = btn("←  " + tr("recap-return"), focusHome);
    const yearLabel = [
      annual(y),
      tr("scope-" + report.scope),
      range.isCurrent && tr("report-to-date"),
    ]
      .filter(Boolean)
      .join(" · ");
    const header = div(
      "rc-film-header",
      home,
      node("span", "rc-edition-name", yearLabel),
      music.button,
      detailsButton,
      videoBtn,
    );
    const play = btn(
      "",
      () => {
        if (closing()) change(0);
        setPlaying(!playing);
      },
      "rc-play",
    );
    function setPlaying(on) {
      playing = on;
      music.sound.pause(!playing);
      music.button.classList.toggle("rc-paused", !playing);
      play.textContent =
        (playing ? "Ⅱ  " : closing() ? "↻  " : "▶  ") +
        tr(
          playing ? "recap-pause" : closing() ? "recap-replay" : "recap-start",
        );
      play.setAttribute("aria-pressed", String(on));
    }
    const position = node("span", "rc-position");
    const nav = div("rc-chapters");
    nav.style.setProperty("--rc-half", Math.ceil(pages.length / 2));
    nav.setAttribute("role", "navigation");
    nav.setAttribute("aria-label", tr("recap-chapters"));
    const tabs = pages.map((id, n) => {
      const name = tr("recap-" + id);
      const b = btn("", () => change(n), "rc-tab", name);
      b.append(node("span", "rc-tab-name", name), node("span", "rc-track"));
      nav.append(b);
      return b;
    });
    const prev = btn(
      "←",
      () => change(index - 1),
      "rc-round",
      tr("recap-prev"),
    );
    const next = btn(
      "→",
      () => {
        if (!closing()) return change(index + 1);
        change(0);
        setPlaying(true);
      },
      "rc-round",
      tr("recap-next"),
    );
    const footer = div("rc-film-footer", play, position, nav, prev, next);
    const notices = [];
    if (report.coverage.partialCoverage)
      notices.push(
        tr("report-coverage-notice", { date: report.coverage.firstDate }),
      );
    if (story.hasBackfill || story.history?.hasBackfill)
      notices.push(tr("recap-history"));
    const note = node("p", "rc-film-note", notices.join("  ·  "));
    const live = node("span", "rc-sr");
    live.setAttribute("aria-live", "polite");
    root.append(header, stage, note, footer, live);

    function selectReading(left, right, entries, isRevisit) {
      const list = div("rc-moments");
      function choose(i) {
        focus = i;
        for (const [n, b] of [...list.children].entries())
          b.setAttribute("aria-pressed", String(n === i));
        const { article, moment } = entries[i];
        right.replaceChildren(page(article, moment, ui.reportIncludeExcerpts));
        if (isRevisit) {
          const date = ui.model.dateOf(moment.date);
          right.append(
            btn(issueLabel({ start: date }) + "  →", () =>
              openMonth(report, date, pages[index], focus),
            ),
          );
        }
      }
      entries.forEach(({ moment }, i) => {
        const date = ui.model
          .dateOf(moment.date)
          .toLocaleDateString(L10n.locale(), {
            month: "short",
            day: "numeric",
          });
        const b = btn(
          date,
          () => {
            setPlaying(false);
            choose(i);
          },
          "rc-date",
        );
        list.append(b);
      });
      left.append(list);
      choose(Math.min(focus, entries.length - 1));
    }
    function shelves(left, right) {
      const active = new Set(story.dayKeys);
      const peak = publicData.months.indexOf(Math.max(...publicData.months));
      left.append(
        tag(tr("recap-peak")),
        title(monthName(new Date(y, peak, 1))),
        para(dayLabel(publicData.months[peak])),
        btn(issueLabel({ start: new Date(y, peak, 1) }) + "  →", () =>
          openMonth(report, new Date(y, peak, 1), "calendar"),
        ),
      );
      const books = div("rc-shelf");
      publicData.months.forEach((n, m) => {
        const start = new Date(y, m, 1),
          days = new Date(y, m + 1, 0).getDate();
        const label = monthName(start) + " · " + dayLabel(n);
        const b = btn(
          "",
          () => openMonth(report, start, "calendar"),
          "rc-book",
          label,
        );
        b.disabled = !n;
        b.style.setProperty("--rc-days", n);
        b.style.setProperty("--rc-delay", m * 32 + "ms");
        if (m === peak) b.classList.add("rc-peak");
        const spine = node("span", "rc-spine");
        for (let d = 1; d <= days; d++) {
          const date = new Date(y, m, d);
          const key = ui.model.dayKey(date);
          spine.append(
            node(
              "i",
              active.has(key)
                ? "rc-mark"
                : date > range.effectiveEnd
                  ? "rc-unseen"
                  : "",
            ),
          );
        }
        b.append(spine, node("span", "", pad(m + 1)));
        books.append(b);
      });
      right.append(books, node("p", "", tr("recap-shelf-tip")));
    }
    function network(left, right) {
      const hasLinks = metrics.authors || metrics.journals;
      if (hasLinks) left.append(tag(tr("recap-connections")));
      left.append(title(articleLabel(metrics.positiveArticles)));
      if (hasLinks) left.append(counts(report, ["authors", "journals"]));
      const items = report.focusedArticles;
      // Actual co-occurrences only. Edges pair each title with its own byline.
      const group = div("rc-citations");
      for (const a of items.slice(0, 4)) {
        const link = btn(
          "",
          () => {
            setPlaying(false);
            ui.openArticle(a);
          },
          "rc-citation",
        );
        link.append(
          node("span", "", a.title),
          node(
            "small",
            "",
            [a.authors.slice(0, 2).join(", "), a.journal]
              .filter(Boolean)
              .join(" · ") || dayLabel(a.activeDays),
          ),
        );
        link.disabled = !a.articleId;
        group.append(link);
      }
      right.append(group);
    }
    function growth(left, right) {
      const levels = report.periodMilestones,
        pubs = report.periodPublications;
      if (levels.length) {
        left.append(title(tr("recap-upgrades", { count: levels.length })));
        const row = div("rc-awards");
        for (const m of levels.slice(0, 4)) {
          const name = tr("milestone-" + m.id + "-title");
          const item = div(
            "",
            ui.createMedallion(m),
            node("strong", "", name),
            node(
              "small",
              "",
              tr("milestone-tier-" + m.tierName.toLowerCase()) +
                " · " +
                m.reachedDate,
            ),
          );
          row.append(item);
        }
        right.append(row);
      }
      if (pubs.length) {
        left.append(tag(tr("report-section-publications")));
        for (const p of pubs.slice(0, 3))
          left.append(node("p", "rc-pub", p.title));
      }
    }
    function libraryChapter(left, entry) {
      const figures = (items, cls) => {
        const row = div(cls);
        for (const { label, total } of items) {
          const value = node("strong", "", ui.number(total));
          if (!reduced?.matches) {
            value.setAttribute("aria-label", value.textContent);
            value.textContent = ui.number(0);
            counters.push({ value, total });
          }
          row.append(div("", value, node("span", "", label)));
        }
        return row;
      };
      left.append(figures(entry.main, "rc-totals"));
      if (entry.breakdown) {
        left.append(
          figures(entry.breakdown, "rc-counts rc-breakdown"),
          node("p", "rc-dial-note", tr("recap-curation-copy")),
        );
      } else {
        if (entry.percent) {
          const bar = div("rc-ratio", div(""));
          const { added, engaged } = story.libraryGrowth;
          bar.firstChild.style.width = (100 * engaged) / added + "%";
          bar.setAttribute("aria-hidden", "true");
          left.append(bar);
        }
        left.append(para(entry.copy));
      }
    }
    function timeChapter(left, entry) {
      const { id, label, headline, copy, article, firstDate, lastDate } = entry;
      left.classList.add("rc-time");
      const heading = title(headline);
      left.append(node("p", "rc-kicker", label), heading, para(copy));
      if (id === "hours") {
        left.append(node("p", "rc-dial-note", tr("recap-hours-hint")));
        return;
      }
      const span = ui.number(entry.spanDays);
      const start = headline.indexOf(span);
      if (start >= 0 && !reduced?.matches) {
        const value = node("span", "", span);
        heading.setAttribute("aria-label", headline);
        heading.replaceChildren(
          headline.slice(0, start),
          value,
          headline.slice(start + span.length),
        );
        counters.push({ value, total: entry.spanDays });
        value.textContent = ui.number(0);
      }
      const dates =
        id === "cross-year"
          ? ["before-year", "year-return"]
          : ["first-seen", "last-seen"];
      const endpoint = (key, date) =>
        div(
          "rc-endpoint",
          node("small", "", tr("recap-" + key)),
          node("time", "", date),
        );
      const name = article.title;
      const source = article.articleId
        ? btn(
            "",
            () => {
              setPlaying(false);
              ui.openArticle(article);
            },
            "rc-work",
            tr("recap-source") + " · " + name,
          )
        : div("rc-work");
      source.append(node("span", "", name));
      if (article.articleId) source.append(node("span", "", "↗"));
      left.append(
        div(
          "rc-interval",
          endpoint(dates[0], firstDate),
          div("rc-thread"),
          endpoint(dates[1], lastDate),
        ),
        source,
      );
    }
    function ringsChapter(left) {
      const { years } = story.history;
      const totals = years.at(-1);
      const track = div("rc-ring-track");
      const end = node("span", "", totals.year);
      const dates = div(
        "rc-ring-range",
        node("span", "", years[0].year),
        track,
        end,
      );
      const stats = div("rc-ring-stats");
      const values = historyMetrics
        .filter((key) => totals[key])
        .map((key) => {
          const value = node("strong", "", ui.number(totals[key]));
          value.setAttribute("aria-label", value.textContent);
          stats.append(div("", value, node("span", "", historyLabel(key, tr))));
          return { key, value };
        });
      end.setAttribute("aria-label", String(totals.year));
      left.append(
        title(tr("recap-rings-span", { count: years.length })),
        para(tr("recap-rings-origin")),
        dates,
        stats,
      );
      // Advance one actual cumulative snapshot per ring. A gap year adds a
      // ring but keeps every counter still, even during the interpolation.
      updateRings = (progress) => {
        const cursor = ringProgress(years.length, progress);
        const index = Math.max(0, Math.ceil(cursor) - 1);
        const current = years[index];
        const prior = years[index - 1];
        const portion = cursor - index;
        track.style.setProperty("--rc-span", cursor / years.length);
        end.textContent = String(current.year);
        for (const { key, value } of values) {
          const start = prior?.[key] || 0;
          const total = start + Math.round((current[key] - start) * portion);
          const text = ui.number(total);
          if (value.textContent !== text) value.textContent = text;
        }
      };
      updateRings(reduced?.matches ? 1 : 0);
    }
    function showScene(backwards = false) {
      const restoreFocus =
        contents.contains(doc.activeElement) ||
        tabs.includes(doc.activeElement) ||
        (doc.activeElement === prev && !index);
      counters = [];
      updateRings = null;
      const id = pages[index],
        left = div("rc-left"),
        right = div("rc-right");
      left.append(tag(pad(index + 1) + "   /   " + tr("recap-" + id)));
      if (id === "intro") {
        const num = node("strong", "rc-number", ui.number(metrics.activeDays));
        if (!reduced?.matches) {
          num.setAttribute("aria-label", num.textContent);
          num.textContent = ui.number(0);
          counters.push({ value: num, total: metrics.activeDays });
        }
        left.append(
          div("rc-hero", num, node("span", "", tr("report-kpi-active-days"))),
          para(tr("recap-light")),
          counts(report),
        );
      } else if (id === "calendar") shelves(left, right);
      else if (id === "library" || id === "curation")
        libraryChapter(left, insights.get(id));
      else if (insights.has(id)) timeChapter(left, insights.get(id));
      else if (id === "network") network(left, right);
      else if (id === "revisit") {
        const a = story.revisit;
        left.append(title(tr("recap-revisit-count", { count: a.activeDays })));
        selectReading(
          left,
          right,
          a.moments.map((moment) => ({ article: a, moment })),
          true,
        );
      } else if (id === "ink") {
        left.append(title(tr("recap-margins")), counts(report), colors(story));
        const entries = ui.reportIncludeExcerpts ? datesOf(report) : [];
        if (entries.length) selectReading(left, right, entries, false);
      } else if (id === "growth") growth(left, right);
      else if (id === "rings") ringsChapter(left);
      else {
        const identity = story.identity;
        if (identity) {
          left.replaceChildren(
            tag(y + "   /   " + tr("recap-title")),
            title(titleFor(identity)),
            para(identityReason(identity, tr, L10n.locale())),
          );
          const seal = medallion(y, identity, 1024);
          right.append(seal);
          const save = btn(tr("recap-badge") + "  ↓", async () => {
            save.disabled = true;
            try {
              const result = await savePng(
                seal,
                "ZoTracer-" + y + ".png",
                zotero,
                win,
                tr,
              );
              if (!result.cancelled)
                live.textContent = tr("share-feedback-saved");
            } catch (e) {
              note.textContent = tr("share-feedback-error", {
                error: e.message,
              });
            } finally {
              save.disabled = false;
            }
          });
          left.append(
            counts(report),
            div(
              "rc-actions",
              btn(tr("recap-video"), () => openVideo(report), "rc-primary"),
              save,
            ),
          );
        } else
          left.append(
            title(annual(y)),
            para(
              metrics.activeDays
                ? dayLabel(metrics.activeDays)
                : libraryDays(metrics),
            ),
            ...(metrics.activeDays ? [counts(report)] : []),
            btn(
              tr("recap-video") + "  ↗",
              () => openVideo(report),
              "rc-primary",
            ),
          );
      }
      const marks = story.history?.milestones;
      if (marks) {
        const { years } = story.history;
        const context = {
          intro: ["recap-rings-intro", years.length],
          library: [
            "recap-rings-library",
            !marks.addedArticles && years.at(-1).addedArticles,
          ],
          network: ["recap-rings-authors", story.recurringAuthors],
          "cross-year": ["recap-rings-returns", story.crossYear?.threeYears],
        }[id];
        if (context?.[1]) {
          left.append(
            node(
              "p",
              "rc-dial-note",
              tr(context[0], { count: ui.number(context[1]) }),
            ),
          );
        }
        const keys = {
          calendar: ["activeDays"],
          library: ["addedArticles"],
          network: ["articles"],
          ink: ["annotations", "notes"],
        }[id];
        for (const key of keys || []) {
          if (!marks[key]) continue;
          left.append(
            node(
              "p",
              "rc-landmark",
              historyMilestone(key, marks[key], tr, L10n.locale()),
            ),
          );
        }
      }
      root.dataset.scene = id;
      const turning =
        insights.has(id) ||
        insights.has(previous) ||
        id === "rings" ||
        previous === "rings";
      if (contents.firstChild && !reduced?.matches && contents.animate) {
        stage.querySelector(".rc-out")?.remove();
        const outgoing = div("rc-scene rc-out", ...contents.children);
        outgoing.setAttribute("inert", "");
        stage.append(outgoing);
        const exit = outgoing.animate(
          [
            { opacity: 0.96, transform: "translateY(0)" },
            {
              opacity: 0,
              transform: turning
                ? "translateX(" + (backwards ? 32 : -32) + "px)"
                : "translateY(-20px)",
            },
          ],
          { duration: 260, easing: "ease-out", fill: "forwards" },
        );
        exit.onfinish = () => outgoing.remove();
        contents.animate(
          [
            {
              opacity: 0,
              transform: turning
                ? "translateX(" + (backwards ? -32 : 32) + "px)"
                : "none",
            },
            { opacity: 1, transform: "none" },
          ],
          {
            duration: turning ? 780 : 500,
            easing: "ease-out",
          },
        );
      }
      contents.replaceChildren(left, right);
      canvas.classList.toggle("rc-foreground", !right.firstChild);
      for (const [i, b] of tabs.entries()) {
        b.setAttribute("aria-current", i === index ? "step" : "false");
        b.style.setProperty("--rc-progress", i < index || closing() ? 1 : 0);
      }
      position.textContent = pad(index + 1) + " / " + pad(pages.length);
      live.textContent = tr("recap-" + id);
      prev.disabled = !index;
      next.title = tr(closing() ? "recap-replay" : "recap-next");
      next.setAttribute("aria-label", next.title);
      next.textContent = closing() ? "↻" : "→";
      if (closing()) setPlaying(false);
      if (restoreFocus) tabs[index].focus({ preventScroll: true });
    }
    function change(n) {
      if (n < 0 || n >= pages.length || n === index) return;
      const backwards = n < index;
      previous = pages[index];
      index = n;
      focus = 0;
      elapsed = 0;
      transition = 0;
      showScene(backwards);
      setPlaying(playing);
      music.sound.cue(index);
    }
    function tick(now) {
      if (!root.isConnected) return;
      raf = win.requestAnimationFrame(tick);
      if (doc.hidden || cancelVideo) {
        last = now;
        return;
      }
      if (now - last < 32) return;
      const delta = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playing) {
        elapsed += delta;
        if (elapsed >= duration()) change(index + 1);
        if (playing)
          tabs[index].style.setProperty("--rc-progress", elapsed / duration());
      }
      const still = reduced?.matches;
      // Pausing playback must freeze the timeline and the rings together.
      // A manual chapter selection (elapsed === 0) may still settle.
      if (!playing && updateRings && elapsed > 0 && !still) return;
      if ((still || !playing) && transition === 1 && !counters.length) return;
      if (!still) time += delta;
      const sweep = updateRings
        ? 7.5
        : insights.has(pages[index])
          ? 2.15
          : 1.24;
      transition = still ? 1 : Math.min(1, transition + delta / sweep);
      updateRings?.(transition);
      counters.forEach(({ value, total }, i) => {
        const delay = i * 0.1;
        value.textContent = ui.number(
          Math.round(ease((transition - delay) / (1 - delay)) * total),
        );
      });
      if (transition === 1) counters = [];
      tilt += (targetTilt - tilt) * 0.05;
      ctx.setTransform(1.8, 0, 0, 1.8, 540, 540);
      ctx.clearRect(-300, -300, 600, 600);
      drawRecapScene(ctx, art, publicData.rings?.count, {
        id: pages[index],
        previous,
        progress: transition,
        time,
        tilt: still ? 0 : tilt,
      });
    }
    root.addEventListener("pointermove", (e) => {
      targetTilt = (2 * e.clientX) / root.clientWidth - 1;
    });
    root.addEventListener("keydown", (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        focusHome();
      } else if (e.key.toLowerCase() === "m" && !e.repeat) {
        e.preventDefault();
        music.toggle();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        change(index + (e.key === "ArrowLeft" ? -1 : 1));
      } else if (e.key === "Tab") {
        const buttons = [
          ...root.querySelectorAll("button:not(:disabled)"),
        ].filter((button) => !button.closest("[inert]"));
        const head = buttons[0],
          tail = buttons.at(-1);
        if (
          (e.shiftKey && doc.activeElement === head) ||
          (!e.shiftKey && doc.activeElement === tail)
        ) {
          e.preventDefault();
          (e.shiftKey ? tail : head).focus();
        }
      }
    });
    film = {
      root,
      close,
      pause: () => setPlaying(false),
      sound: music.sound,
      report,
    };
    dialogHost.append(root);
    app?.setAttribute("inert", "");
    showScene();
    setPlaying(!reduced?.matches && index === 0);
    play.focus();
    raf = win.requestAnimationFrame(tick);
  }
  return {
    openVideo,
    viewDetails() {
      details = true;
    },
    reset() {
      ui.resetRecap();
    },
    before() {
      monthSound?.dispose();
      monthSound = null;
      const period = [
        ui.reportKind,
        +ui.reportAnchor,
        ui.reportArchive,
        ui.reportScope,
        ui.reportGroupId,
      ].join("/");
      if (period !== lastPeriod && location()) location().scrollTop = 0;
      lastPeriod = period;
      const nav = ui.byId("recap-actions");
      if (nav) {
        nav.hidden = false;
        nav.replaceChildren(backButton());
      }
    },
    show(host, report) {
      const active = hasActivity(report.metrics);
      const nav = ui.byId("recap-actions");
      if (nav && active && report.kind === "month") {
        const music = readerMusic(false);
        monthSound = music.sound;
        nav.append(music.button);
      }
      if (!active) {
        host.append(node("p", "report-banner", tr("recap-empty")));
        return;
      }
      if (report.kind === "month") host.append(monthSpread(report));
      else {
        const open = btn(
          tr("recap-open") + "  →",
          () => {
            details = false;
            showYear(
              report,
              resumeScene?.year === yearOf(report.range) ? resumeScene : {},
            );
          },
          "rc-primary",
        );
        open.id = "rc-reopen";
        host.append(
          div("rc-skin rc-strip", title(annual(yearOf(report.range))), open),
        );
        if (!details && !film && win.requestAnimationFrame)
          showYear(report, pending || {});
      }
      pending = null;
    },
  };
}
