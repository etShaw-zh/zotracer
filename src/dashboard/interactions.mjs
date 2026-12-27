import { trendRows, trendAxis } from "./overview.mjs";
import l10n from "./l10n.mjs";
import { openRankingDialog } from "./ranking-dialog.mjs";
/* global Zotero */
// UI-only interactions; activity evidence and filtering remain in the dashboard model.
export function install(ui) {
  const doc = globalThis.document,
    win = globalThis.window;
  const make = (tag, cls, text) => ui.node(tag, cls, text);
  const tr = (id, args) => (l10n ? l10n.t(id, args) : id);
  const compact = (value) =>
    ui.compact ? ui.compact(value) : ui.number(value);
  const countId = (id, count) => id + (count === 1 ? "-one" : "-other");
  const activities = (count) =>
    tr(countId("count-activities", count), { count: compact(count) });
  const articles = (count) =>
    tr(countId("count-articles", count), { count: compact(count) });
  const tier = (name) => tr("milestone-tier-" + String(name).toLowerCase());
  const milestoneTitle = (m) => tr("milestone-" + m.id + "-title");
  const milestoneDescription = (m) => tr("milestone-" + m.id + "-description");
  const milestoneUnit = (m) => tr("milestone-" + m.id + "-unit");
  const root = doc.documentElement;
  let tooltip,
    pinned = false,
    anchor,
    modal,
    modalCleanup,
    restoreFocus,
    menu;
  const reducedMotion = () =>
    win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  function dismissTooltip() {
    if (anchor?.getAttribute("aria-describedby") === "dashboard-tooltip")
      anchor.removeAttribute("aria-describedby");
    tooltip?.remove();
    tooltip = null;
    pinned = false;
    anchor = null;
  }
  function place(panel, target, above = false) {
    const r = target.getBoundingClientRect(),
      box = panel.getBoundingClientRect();
    const width = win.innerWidth,
      height = win.innerHeight,
      margin = 12;
    let top = above ? r.top - box.height - 10 : r.bottom + 10;
    if (top + box.height > height - margin) top = r.top - box.height - 10;
    panel.style.left =
      Math.max(margin, Math.min(r.left, width - box.width - margin)) + "px";
    panel.style.top =
      Math.max(margin, Math.min(top, height - box.height - margin)) + "px";
  }
  function showTooltip(target, heading, lines, action) {
    if (pinned && anchor !== target) return;
    dismissTooltip();
    anchor = target;
    pinned = Boolean(action);
    tooltip = make("div", "dashboard-tooltip" + (action ? " pinned" : ""));
    tooltip.id = "dashboard-tooltip";
    if (!action) target.setAttribute("aria-describedby", tooltip.id);
    tooltip.setAttribute("role", action ? "dialog" : "tooltip");
    tooltip.setAttribute("aria-label", heading);
    tooltip.append(make("strong", "", heading));
    for (const line of lines) tooltip.append(make("div", "tooltip-line", line));
    if (action) {
      const button = make(
        "button",
        "tooltip-action",
        tr("tooltip-view-activities"),
      );
      button.addEventListener("click", () => {
        dismissTooltip();
        action();
      });
      tooltip.append(button);
      const close = make("button", "tooltip-close", "×");
      close.setAttribute("aria-label", tr("tooltip-close"));
      close.addEventListener("click", () => {
        dismissTooltip();
        target.focus();
      });
      tooltip.append(close);
    }
    root.append(tooltip);
    place(tooltip, target);
    if (action) tooltip.querySelector("button").focus();
  }
  function hint(target, heading, lines, action) {
    target.removeAttribute("title");
    target.addEventListener("pointerenter", () => {
      if (!pinned) showTooltip(target, heading, lines);
    });
    target.addEventListener("focus", () => {
      if (!pinned) showTooltip(target, heading, lines);
    });
    target.addEventListener("pointerleave", () => {
      if (!pinned) dismissTooltip();
    });
    target.addEventListener("blur", () => {
      if (!pinned) dismissTooltip();
    });
    if (action)
      target.addEventListener("click", () => {
        if (pinned && anchor === target) {
          dismissTooltip();
          return;
        }
        dismissTooltip();
        showTooltip(target, heading, lines, action);
      });
  }
  function breakdown(stats) {
    return [
      activities(stats.total),
      ...(stats.articles !== undefined ? [articles(stats.articles)] : []),
      ...ui.model.categoriesFor(stats, ui.activeActor()).map((c) =>
        tr("breakdown-category", {
          name: tr(c.labelId || "category-" + c.id),
          count: compact(stats[c.id] || 0),
          percent: stats.total
            ? (((stats[c.id] || 0) / stats.total) * 100).toFixed(1)
            : "0",
        }),
      ),
    ];
  }
  function closeModal() {
    if (modalCleanup) {
      modalCleanup();
      modalCleanup = null;
    }
    if (!modal) return;
    modal.remove();
    modal = null;
    doc.querySelector(".app-shell").removeAttribute("inert");
    if (restoreFocus?.isConnected) restoreFocus.focus();
  }
  function dialog(title) {
    closeModal();
    dismissTooltip();
    restoreFocus = doc.activeElement;
    modal = make("div", "dialog-backdrop");
    const panel = make("section", "dashboard-dialog");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", title);
    panel.tabIndex = -1;
    const header = make("div", "dialog-heading"),
      close = make("button", "dialog-close", "×");
    close.setAttribute("aria-label", tr("dialog-close"));
    close.addEventListener("click", closeModal);
    header.append(make("h2", "", title), close);
    panel.append(header);
    modal.append(panel);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });
    modal.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const items = [
        ...panel.querySelectorAll(
          'button,[tabindex="0"],a[href],select,input,summary',
        ),
      ].filter(
        (el) =>
          !el.disabled &&
          !el.hidden &&
          !el.closest?.("details:not([open]) input"),
      );
      if (!items.length) {
        e.preventDefault();
        panel.focus();
        return;
      }
      if (
        e.shiftKey &&
        (doc.activeElement === items[0] || doc.activeElement === panel)
      ) {
        e.preventDefault();
        items.at(-1).focus();
      } else if (!e.shiftKey && doc.activeElement === items.at(-1)) {
        e.preventDefault();
        items[0].focus();
      }
    });
    doc.querySelector(".app-shell").setAttribute("inert", "");
    root.append(modal);
    close.focus();
    return panel;
  }
  ui.openRankingDialog = (kind, rank, index) =>
    openRankingDialog(
      ui,
      { dialog, closeModal, prefs: Zotero.Prefs },
      kind,
      rank,
      index,
    );
  function drawTrend(chart, unit, scaleControl, legend, redraw) {
    const model = ui.model;
    const options = model.overviewTrendOptions(ui.period, unit);
    const compare = Boolean(options.contextDays || options.contextMonths);
    const source = compare ? ui.nonPeriodFiltered : ui.filtered;
    const hidden = ui.trendHidden;
    const categories = model.categoryDefinitions;
    const shown = categories.filter((c) => !hidden.has(c.id));
    const entries = model.trendBuckets(
      trendRows(source, hidden),
      ui.range,
      unit,
      options,
    );
    const { peak, ticks, position, logarithmic } = trendAxis(
      entries.map((b) => b.total),
      ui.trendLog,
    );
    const plot = make("div", "trend-plot");
    const density = entries.length;
    chart.dataset.density =
      density > 400
        ? "dense"
        : density > 150
          ? "tight"
          : density > 62
            ? "compact"
            : "normal";
    chart.replaceChildren(plot);
    const scale = make("button", "trend-log", tr("trend-log"));
    scale.type = "button";
    scale.title = tr("trend-log-hint");
    scale.setAttribute("aria-pressed", String(logarithmic));
    scale.addEventListener("click", () => {
      dismissTooltip();
      ui.trendLog = !logarithmic;
      redraw();
      scaleControl.querySelector(".trend-log")?.focus();
    });
    scaleControl.replaceChildren(scale);
    legend.replaceChildren();
    for (const { id, color } of categories) {
      const button = make("button", "trend-key", tr("category-" + id));
      button.dataset.key = id;
      button.style.setProperty("--series", color);
      button.setAttribute("aria-pressed", String(!hidden.has(id)));
      button.disabled = shown.length === 1 && shown[0].id === id;
      button.addEventListener("click", () => {
        dismissTooltip();
        const next = new Set(hidden);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        ui.trendHidden = next;
        redraw();
        legend.querySelector('[data-key="' + id + '"]')?.focus();
      });
      legend.append(button);
    }
    // Context bars share the scale but belong to an earlier period.
    const total = entries.reduce(
      (n, entry) => (entry.context ? n : n + entry.total),
      0,
    );
    const visibleTotal = make(
      "strong",
      "trend-total",
      tr(countId("count-activities", total), { count: ui.number(total) }),
    );
    visibleTotal.setAttribute("aria-live", "polite");
    if (compare)
      legend.append(make("span", "trend-context-label", tr("trend-context")));
    legend.append(visibleTotal);
    if (!entries.length) {
      plot.append(make("div", "empty-inline", tr("trend-empty")));
      return;
    }
    for (const value of ticks) {
      const line = make("span", "trend-line", ui.number(value));
      line.style.bottom = position(value) * 100 + "%";
      line.setAttribute("aria-hidden", "true");
      plot.append(line);
    }
    const axis = make("div", "trend-axis");
    chart.append(axis);
    const maxIndex = entries.findIndex((b) => b.total === peak);
    const last = density - 1;
    const labels = new Set([0, last]);
    const steps = density < 5 ? 1 : density < 12 ? 2 : 4;
    for (let i = 1; i < steps; i++) labels.add(Math.round((last * i) / steps));
    entries.forEach((bucket, index) => {
      const bar = make("button", "trend-bar");
      bar.type = "button";
      if (bucket.context) bar.classList.add("is-context");
      if (index && entries[index - 1].context && !bucket.context)
        bar.classList.add("trend-boundary");
      if (bucket.future) {
        bar.classList.add("is-future");
        bar.disabled = true;
      }
      bar.setAttribute(
        "aria-label",
        tr("trend-bar-aria", {
          start: bucket.start,
          end: bucket.end,
          count: bucket.total,
        }),
      );
      const stack = make("span", "trend-stack");
      // Transform each total once. Segment proportions still reflect raw counts.
      stack.style.height = position(bucket.total) * 100 + "%";
      if (bucket.total) {
        for (const c of shown) {
          if (!bucket[c.id]) continue;
          const segment = make("span");
          segment.style.backgroundColor = c.color;
          segment.style.height = (bucket[c.id] / bucket.total) * 100 + "%";
          stack.append(segment);
        }
      }
      bar.append(stack);
      if (index === maxIndex && peak > 0) {
        const badge = make("span", "trend-peak", ui.number(peak));
        badge.style.bottom = position(peak) * 100 + "%";
        badge.dataset.edge =
          index < density * 0.1 ? "start" : index >= density * 0.9 ? "end" : "";
        bar.append(badge);
      }
      const heading =
        unit === "hour"
          ? bucket.focusStart + " · " + bucket.start + "–" + bucket.end
          : bucket.start === bucket.end
            ? bucket.start
            : bucket.start + " — " + bucket.end;
      const lines = [
        activities(bucket.total),
        ...shown
          .filter((c) => bucket[c.id])
          .map((c) =>
            tr("breakdown-category", {
              name: tr("category-" + c.id),
              count: ui.number(bucket[c.id]),
              percent: ((bucket[c.id] / bucket.total) * 100).toFixed(1),
            }),
          ),
      ];
      if (!bucket.future)
        hint(bar, heading, lines, () => {
          closeModal();
          const single = shown.length === 1 && ui.activeType() === "all";
          ui.trendDetail = hidden.size && !single ? new Set(hidden) : null;
          ui.focusRange(
            bucket.focusStart || bucket.start,
            bucket.focusEnd || bucket.end,
            unit === "hour" ? index : null,
            single ? shown[0].id : undefined,
          );
        });
      plot.append(bar);
      if (labels.has(index)) {
        const value =
          index === last && density > 1
            ? bucket.axisLabel || bucket.end
            : bucket.start;
        const label = make(
          "span",
          "",
          unit === "hour"
            ? value
            : ui.date(
                value,
                unit === "month"
                  ? { year: "2-digit", month: "short" }
                  : { month: "numeric", day: "numeric" },
              ),
        );
        label.style.left = ((index + 0.5) / density) * 100 + "%";
        if (density > 5 && index === 0) label.className = "axis-start";
        else if (density > 5 && index === last) label.className = "axis-end";
        else if (steps === 4 && index !== Math.round(last / 2))
          label.className = "axis-minor";
        axis.append(label);
      }
    });
  }
  function expandTrend() {
    const panel = dialog(tr("trend-dialog-title")),
      controls = make("div", "segmented"),
      scaleControl = make("div", "trend-presets"),
      legend = make("div", "trend-legend"),
      chart = make("div", "trend-chart expanded-trend");
    const buttons = [];
    const defaultUnit = ui.model.recommendedTrendUnit(
      ui.period,
      ui.range,
      ui.filtered,
    );
    const units =
      defaultUnit === "hour" ? ["hour", "day"] : ["day", "week", "month"];
    function render(unit) {
      buttons.forEach((b) => {
        b.classList.toggle("selected", b.dataset.unit === unit);
        b.setAttribute("aria-pressed", String(b.dataset.unit === unit));
      });
      drawTrend(chart, unit, scaleControl, legend, () => {
        ui.renderTrend();
        render(unit);
      });
    }
    for (const unit of units) {
      const button = make("button", "", tr("trend-unit-" + unit));
      button.dataset.unit = unit;
      button.addEventListener("click", () => {
        dismissTooltip();
        render(unit);
      });
      buttons.push(button);
      controls.append(button);
    }
    const tools = make("div", "trend-tools");
    tools.append(controls, scaleControl);
    panel.append(
      tools,
      legend,
      chart,
      make("p", "subtle", tr("trend-dialog-note")),
    );
    render(defaultUnit);
  }
  function milestoneDetail(m) {
    const reached = m.levels[m.tier - 1]?.reachedAt,
      publication = ["publications", "formats", "coauthors"].includes(m.id),
      dateLabel = (value) =>
        ui.date(value, {
          year: "numeric",
          month: "short",
          day: "numeric",
        }),
      title = milestoneTitle(m),
      description = milestoneDescription(m),
      unitLabel = milestoneUnit(m),
      tierLabel = tier(m.tierName),
      panel = dialog(title),
      heading = panel.querySelector(".dialog-heading"),
      titleEl = heading?.querySelector("h2"),
      reachedText = reached != null ? dateLabel(reached) : null;
    panel.classList.add("badge-detail-dialog");
    panel.dataset.tier = String(m.tier || 0);
    if (heading && titleEl) {
      const copyBox = make("div", "badge-detail-heading-copy");
      titleEl.replaceWith(copyBox);
      copyBox.append(titleEl, make("p", "badge-detail-desc", description));
    }

    const stage = make("div", "coin-stage"),
      tilt = make("div", "coin-tilt"),
      coin = make("div", "badge-coin" + (m.unlocked ? "" : " locked"));
    stage.tabIndex = 0;
    stage.setAttribute("role", "button");
    stage.setAttribute("aria-label", tr("milestone-rotate"));
    stage.title = tr("milestone-instruction");
    coin.dataset.tier = String(m.tier || 0);

    for (const z of [-3, -1.5, 0, 1.5, 3]) {
      const edge = make("span", "coin-edge");
      edge.setAttribute("aria-hidden", "true");
      edge.style.transform = `translateZ(${z}px)`;
      coin.append(edge);
    }

    const front = make("span", "coin-face coin-front"),
      medal = ui.createMedallion
        ? ui.createMedallion(m, { fill: true })
        : (() => {
            const fallback = make("span", "medallion medallion-fill");
            fallback.append(ui.icon(m.icon));
            return fallback;
          })(),
      studioFront = make("span", "coin-studio-light"),
      sheenFront = make("span", "coin-sheen"),
      shadeFront = make("span", "coin-shade");
    studioFront.setAttribute("aria-hidden", "true");
    sheenFront.setAttribute("aria-hidden", "true");
    shadeFront.setAttribute("aria-hidden", "true");
    front.append(medal, studioFront, sheenFront, shadeFront);

    const back = make("span", "coin-face coin-back"),
      lathe = make("span", "coin-lathe"),
      watermark = make("span", "coin-watermark"),
      studioBack = make("span", "coin-studio-light coin-studio-light-back"),
      engrave = make("span", "coin-engrave"),
      sheenBack = make("span", "coin-sheen coin-sheen-back"),
      shadeBack = make("span", "coin-shade");
    lathe.setAttribute("aria-hidden", "true");
    watermark.setAttribute("aria-hidden", "true");
    watermark.append(ui.icon(m.icon));
    studioBack.setAttribute("aria-hidden", "true");
    sheenBack.setAttribute("aria-hidden", "true");
    shadeBack.setAttribute("aria-hidden", "true");
    engrave.append(
      make("span", "coin-engrave-kicker", tierLabel.toUpperCase()),
      make(
        "strong",
        "coin-engrave-value",
        m.unlocked ? compact(m.metric) : "···",
      ),
      make(
        "span",
        "coin-engrave-sub",
        m.unlocked && reachedText ? reachedText : title,
      ),
    );
    back.append(lathe, watermark, studioBack, engrave, sheenBack, shadeBack);
    coin.append(front, back);

    const groundShadow = make("span", "coin-ground-shadow");
    groundShadow.setAttribute("aria-hidden", "true");
    tilt.append(coin);
    stage.append(tilt, groundShadow);

    let rotation = 0,
      drag = null,
      moved = false,
      interacted = false,
      rafId = 0;

    const stopAnim = () => {
      if (rafId) {
        win.cancelAnimationFrame?.(rafId);
        rafId = 0;
      }
    };

    const paint = (deg = rotation) => {
      rotation = deg;
      coin.style.transform = `rotateY(${deg}deg)`;
      const norm = ((deg % 360) + 360) % 360;
      sheenFront.style.transform = `translateX(${(norm / 360) * 160 - 80}%)`;
      sheenBack.style.transform = `translateX(${80 - (norm / 360) * 160}%)`;
      const sin = Math.abs(Math.sin((deg * Math.PI) / 180));
      const shade = Math.max(0, (sin - 0.35) / 0.65) * 0.3;
      shadeFront.style.opacity = shade.toFixed(3);
      shadeBack.style.opacity = shade.toFixed(3);
      const flipped = norm > 90 && norm < 270;
      front.setAttribute("aria-hidden", String(flipped));
      back.setAttribute("aria-hidden", String(!flipped));
    };

    const springTo = (target, initialVelocity = 0) => {
      stopAnim();
      if (reducedMotion() || !win.requestAnimationFrame) {
        paint(target);
        return;
      }
      let pos = rotation,
        vel = initialVelocity,
        last = win.performance?.now() ?? Date.now();
      const stiffness = 58,
        damping = 13.5;
      const step = (now) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
        last = now;
        const accel = -stiffness * (pos - target) - damping * vel;
        vel += accel * dt;
        pos += vel * dt;
        if (Math.abs(pos - target) < 0.08 && Math.abs(vel) < 0.08) {
          rafId = 0;
          paint(target);
          return;
        }
        paint(pos);
        rafId = win.requestAnimationFrame(step);
      };
      rafId = win.requestAnimationFrame(step);
    };

    const startIdleSway = () => {
      if (interacted || reducedMotion() || !win.requestAnimationFrame) return;
      const start = win.performance?.now() ?? Date.now();
      const sway = (now) => {
        if (interacted) {
          rafId = 0;
          return;
        }
        const elapsed = (now - start) / 1000;
        paint(Math.sin((elapsed * Math.PI * 2) / 4.5) * 14);
        rafId = win.requestAnimationFrame(sway);
      };
      rafId = win.requestAnimationFrame(sway);
    };

    const runEntrance = () => {
      if (reducedMotion() || !win.requestAnimationFrame) {
        paint(0);
        return;
      }
      const start = win.performance?.now() ?? Date.now(),
        duration = 900;
      paint(-360);
      const spin = (now) => {
        if (interacted) {
          rafId = 0;
          return;
        }
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3.6);
        paint(-360 + 360 * eased);
        if (t < 1) {
          rafId = win.requestAnimationFrame(spin);
        } else {
          rafId = 0;
          paint(0);
          startIdleSway();
        }
      };
      rafId = win.requestAnimationFrame(spin);
    };

    stage.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      interacted = true;
      stopAnim();
      drag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startRot: rotation,
        samples: [{ t: e.timeStamp, x: e.clientX }],
      };
      moved = false;
      stage.setPointerCapture?.(e.pointerId);
    });
    stage.addEventListener("pointermove", (e) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dx = e.clientX - drag.startX;
      moved ||= Math.abs(dx) > 4;
      drag.samples.push({ t: e.timeStamp, x: e.clientX });
      if (drag.samples.length > 5) drag.samples.shift();
      paint(drag.startRot + dx * 0.55);
    });
    const settle = (e) => {
      if (!drag || (e.pointerId != null && drag.pointerId !== e.pointerId))
        return;
      const samples = drag.samples;
      drag = null;
      const first = samples[0],
        last = samples.at(-1),
        dt = last.t - first.t;
      const velocity = dt > 0 ? ((last.x - first.x) * 0.55 * 1000) / dt : 0;
      const projected = reducedMotion()
        ? rotation
        : rotation + Math.max(-360, Math.min(360, velocity * 0.35));
      const target = Math.round(projected / 180) * 180;
      springTo(target, velocity);
    };
    stage.addEventListener("pointerup", settle);
    stage.addEventListener("pointercancel", settle);
    stage.addEventListener("lostpointercapture", settle);
    stage.addEventListener("click", () => {
      if (moved) {
        moved = false;
        return;
      }
      interacted = true;
      const target = Math.round(rotation / 180) * 180 + 180;
      springTo(target, 0);
    });
    stage.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        interacted = true;
        springTo(Math.round(rotation / 180) * 180 + 180, 0);
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        interacted = true;
        springTo(rotation + (e.key === "ArrowLeft" ? -30 : 30), 0);
      }
    });

    modalCleanup = stopAnim;
    runEntrance();

    const tierRow = make("div", "badge-tier-row"),
      tierPill = make(
        "span",
        "badge-tier-pill" + (m.unlocked ? "" : " locked"),
        tierLabel.toUpperCase(),
      );
    tierPill.dataset.tier = String(m.tier || 0);
    tierRow.append(tierPill);
    if (m.unlocked && reachedText) {
      tierRow.append(make("span", "badge-tier-date", reachedText));
    }

    const specs = make("div", "badge-specs");
    const valueRow = make("dl", "badge-spec-row");
    const label = m.nextTier
      ? ui.milestoneGoal(m)
      : tr("milestone-recorded-label");
    const value = m.nextTier
      ? `${ui.number(m.metric)} / ${ui.number(m.target)}`
      : `${ui.number(m.metric)} ${unitLabel}`;
    valueRow.append(
      make("dt", "", label),
      make(
        "dd",
        m.nextTier
          ? "badge-spec-value badge-progress-ratio"
          : "badge-spec-value",
        value,
      ),
    );
    specs.append(valueRow);

    if (m.nextTier) {
      const progressTrack = make("div", "badge-progress-track"),
        progressFill = make("span", "badge-progress-fill"),
        percent = Math.round(m.progress * 1000) / 10;
      progressFill.dataset.tier = String(m.tier);
      progressFill.style.width = percent + "%";
      progressTrack.setAttribute("role", "progressbar");
      progressTrack.setAttribute("aria-valuemin", "0");
      progressTrack.setAttribute("aria-valuemax", "100");
      progressTrack.setAttribute("aria-valuenow", String(percent));
      progressTrack.setAttribute("aria-label", label);
      progressTrack.append(progressFill);
      specs.append(progressTrack);
    }

    const levels = make("ol", "milestone-levels");
    levels.setAttribute("aria-label", tr("milestone-tier-history"));
    m.levels.forEach((level, index) => {
      // Publications without a known date can still qualify for a tier.
      const earned = index < m.tier;
      const row = make("li", earned ? "reached" : "");
      row.dataset.tier = String(index + 1);
      const nameWrap = make("span", "milestone-level-name");
      nameWrap.append(
        make("span", "tier-count-dot"),
        make("strong", "", tier(level.name)),
      );
      row.append(
        nameWrap,
        make(
          "span",
          "milestone-level-target",
          `${ui.number(level.threshold)} ${unitLabel}`,
        ),
        make(
          "small",
          "",
          !earned
            ? tr("milestone-not-reached")
            : level.reachedAt == null
              ? tr("milestone-date-unknown")
              : dateLabel(level.reachedAt),
        ),
      );
      levels.append(row);
    });

    const actions = make("div", "badge-detail-actions");
    if (publication || m.evidenceIDs?.length) {
      const open = make(
        "button",
        "button badge-detail-action badge-view-action",
        tr(
          publication
            ? "milestone-view-publications"
            : "milestone-view-records",
        ),
      );
      open.type = "button";
      open.addEventListener("click", () => {
        closeModal();
        if (publication) ui.openMilestonePublications();
        else ui.openMilestoneEvidence(m);
      });
      actions.append(open);
    }
    const action = make(
      "button",
      "tooltip-action badge-detail-action badge-share-action",
      m.unlocked ? tr("milestone-share-badge") : tr("milestone-share-locked"),
    );
    action.type = "button";
    action.disabled = !m.unlocked;
    action.addEventListener("click", () => {
      closeModal();
      ui.openBadgeShareDialog?.(m);
    });

    actions.append(action);

    panel.append(
      stage,
      tierRow,
      specs,
      levels,
      make(
        "p",
        "subtle badge-detail-footnote",
        tr(
          publication ? "milestone-publications-note" : "milestone-detail-note",
        ),
      ),
      actions,
    );
  }
  const pref = "extensions.zotero.zotracer.dashboard.theme";
  let theme = "system";
  try {
    theme = Zotero.Prefs.get(pref, true) || "system";
  } catch {
    /* first launch */
  }
  if (!["light", "dark", "system"].includes(theme)) theme = "system";
  function applyTheme() {
    ui.byId("theme-symbol")?.replaceChildren(
      ui.icon(
        theme === "system" ? "monitor" : theme === "dark" ? "moon" : "sun",
      ),
    );
    root.dataset.theme =
      theme === "system"
        ? win.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    const themeName = tr("theme-" + theme);
    ui.byId("theme-toggle")?.setAttribute(
      "title",
      tr("theme-title", { theme: themeName }),
    );
    ui.byId("theme-toggle")?.setAttribute(
      "aria-label",
      tr("theme-aria", { theme: themeName }),
    );
  }
  applyTheme();
  win
    .matchMedia?.("(prefers-color-scheme: dark)")
    .addEventListener("change", applyTheme);
  function setTheme(choice) {
    if (!["light", "dark", "system"].includes(choice)) return;
    try {
      if (typeof Zotero !== "undefined") Zotero.Prefs.set(pref, choice, true);
    } catch {
      return false;
    }
    theme = choice;
    applyTheme();
    return true;
  }
  // Shared with the settings view so both controls stay in sync.
  ui.getTheme = () => theme;
  ui.setTheme = setTheme;
  function closeMenu() {
    menu?.remove();
    menu = null;
    ui.byId("theme-toggle")?.setAttribute("aria-expanded", "false");
  }
  function toggleTheme() {
    if (menu) {
      closeMenu();
      return;
    }
    const trigger = ui.byId("theme-toggle");
    if (!trigger) return;
    menu = make("div", "theme-menu");
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", tr("theme-menu-label"));
    for (const choice of ["light", "dark", "system"]) {
      const button = make(
        "button",
        "",
        `${theme === choice ? "✓" : "　"} ${tr("theme-" + choice)}`,
      );
      button.setAttribute("role", "menuitemradio");
      button.setAttribute("aria-checked", String(theme === choice));
      button.addEventListener("click", () => {
        setTheme(choice);
        closeMenu();
        trigger.focus();
      });
      menu.append(button);
    }
    menu.addEventListener("keydown", (e) => {
      const buttons = [...menu.children],
        i = buttons.indexOf(doc.activeElement);
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        buttons[
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? buttons.length - 1
              : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                buttons.length
        ].focus();
      }
      if (e.key === "Tab") {
        closeMenu();
        trigger.focus();
      }
    });
    root.append(menu);
    place(menu, trigger, true);
    trigger.setAttribute("aria-expanded", "true");
    menu.children[["light", "dark", "system"].indexOf(theme)].focus();
  }
  function sortHeaders(id, keys, stateName, render) {
    const table = ui.byId(id).closest("table");
    [...table.querySelectorAll("thead th")].forEach((th, i) => {
      const key = keys[i];
      if (!key) return;
      if (stateName === "rankSort" && key === "articles")
        th.hidden = ui.ranking === "articles";
      // Fluent may still be applying, so read the label from the message id.
      const label = th.dataset.l10nId
        ? tr(th.dataset.l10nId.replace(/^zotracer-/, ""))
        : th.textContent;
      let button = th.querySelector("button");
      if (!button) {
        button = make("button", "sort-heading", label);
        if (th.id) {
          const span = make("span", "", label);
          span.id = th.id;
          th.removeAttribute("id");
          button.replaceChildren(span);
        }
        th.replaceChildren(button);
        button.addEventListener("click", () => {
          const old = ui[stateName] || {
            key: stateName === "dailySort" ? "date" : "count",
            direction: "descending",
          };
          ui[stateName] = {
            key,
            direction:
              old?.key === key && old.direction === "descending"
                ? "ascending"
                : old?.key === key
                  ? "descending"
                  : ["title", "date"].includes(key)
                    ? "ascending"
                    : "descending",
          };
          render();
        });
      } else if (th.dataset.l10nId) button.textContent = label;
      const selected =
        (ui[stateName]?.key ||
          (stateName === "dailySort" ? "date" : "count")) === key;
      const direction = ui[stateName]?.direction || "descending";
      th.setAttribute("aria-sort", selected ? direction : "none");
      button.dataset.direction = selected ? direction : "";
    });
  }
  ui.dismissOverlays = () => {
    dismissTooltip();
    closeMenu();
  };
  const bind = ui.bind;
  ui.bind = function () {
    bind.call(this);
    this.byId("theme-toggle")?.addEventListener("click", toggleTheme);
    this.byId("github-link").addEventListener("click", () =>
      Zotero.launchURL("https://github.com/etShaw-zh/zotracer"),
    );
    this.byId("expand-trend").addEventListener("click", expandTrend);
    doc.addEventListener("pointerdown", (e) => {
      if (tooltip && !tooltip.contains(e.target) && !anchor?.contains(e.target))
        dismissTooltip();
      if (
        menu &&
        !menu.contains(e.target) &&
        !ui.byId("theme-toggle")?.contains(e.target)
      )
        closeMenu();
    });
    doc.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (tooltip) {
          const previous = anchor;
          dismissTooltip();
          previous?.focus();
          dismissTooltip();
        } else if (menu) {
          closeMenu();
          ui.byId("theme-toggle")?.focus();
        } else closeModal();
      }
    });
    win.addEventListener("resize", () => {
      dismissTooltip();
      closeMenu();
    });
    doc.addEventListener(
      "scroll",
      (e) => {
        if (tooltip && !tooltip.contains(e.target)) dismissTooltip();
        if (menu) closeMenu();
      },
      true,
    );
  };
  ui.collectionHint = function (target, group) {
    hint(target, group.path, [
      ...breakdown(group),
      tr("share-of-filtered", {
        percent: ui.filtered.length
          ? ((group.total / ui.filtered.length) * 100).toFixed(1)
          : 0,
      }),
    ]);
  };
  ui.categoryHint = function (segment, name, count, percent) {
    hint(segment, name, [count, tr("category-share", { percent })]);
  };
  const heatmap = ui.renderHeatmap;
  ui.renderHeatmap = function () {
    heatmap.call(this);
    const stats = new Map(
      this.model.daily(this.nonPeriodFiltered).map((d) => [d.date, d]),
    );
    for (const cell of this.byId("activity-grid").querySelectorAll(
      ".heatmap-cell",
    )) {
      // The localized aria-label is not machine readable, so the day key is stored.
      const key =
        cell.dataset.day ||
        this.model.dayKey(
          new Date(cell.getAttribute("aria-label").split(" · ")[0]),
        );
      hint(cell, key, breakdown(stats.get(key) || { total: 0, articles: 0 }));
    }
  };
  ui.renderTrend = function () {
    const unit = this.model.recommendedTrendUnit(
      this.period,
      this.range,
      this.filtered,
    );
    this.text("trend-caption", tr("trend-caption-" + unit));
    drawTrend(
      this.byId("activity-trend"),
      unit,
      this.byId("trend-presets"),
      this.byId("trend-legend"),
      () => this.renderTrend(),
    );
  };
  const daily = ui.renderDaily;
  ui.renderDaily = function () {
    daily.call(this);
    sortHeaders("daily-rows", this.dailyColumns(), "dailySort", () =>
      this.renderDaily(),
    );
  };
  const rankings = ui.renderRankings;
  ui.renderRankings = function () {
    rankings.call(this);
    sortHeaders(
      "ranking-rows",
      [
        null, // Position in the current sort order.
        "title",
        "articles",
        ...this.rankingMetrics(),
        "lastSeen",
        "share",
      ],
      "rankSort",
      () => {
        this.renderRankings();
        this.byId("ranking-rows").closest(".table-scroll").scrollTop = 0;
      },
    );
  };
  const milestones = ui.renderMilestones;
  ui.renderMilestones = function (options) {
    if (this.loadedFrom != null) return;
    milestones.call(this, options);
    const byId = new Map(this.getMilestones().map((m) => [m.id, m]));
    for (const card of this.byId("milestone-grid").children) {
      const m = byId.get(card.dataset.milestoneId);
      if (!m) continue;
      card.setAttribute(
        "aria-label",
        tr("milestone-card-aria", {
          title: milestoneTitle(m),
          tier: tier(m.tierName),
          metric: this.number(m.metric),
          unit: milestoneUnit(m),
          next: m.nextTier
            ? this.milestoneGoal(m)
            : tr("milestone-highest-tier"),
        }),
      );
      card.addEventListener("click", () => milestoneDetail(m));
    }
  };
  const render = ui.render;
  ui.render = function () {
    dismissTooltip();
    render.call(this);
  };
  const switchView = ui.switchView;
  ui.switchView = function (view) {
    dismissTooltip();
    closeMenu();
    switchView.call(this, view);
  };
}
