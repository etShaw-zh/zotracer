/* global ZoTracerActivityLog, Zotero */
// UI-only interactions; activity evidence and filtering remain in the dashboard model.
(() => {
  const ui = ZoTracerActivityLog,
    doc = globalThis.document,
    win = globalThis.window;
  const make = (tag, cls, text) => ui.node(tag, cls, text);
  const root = doc.documentElement;
  let tooltip,
    pinned = false,
    anchor,
    modal,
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
      const button = make("button", "tooltip-action", "View activities →");
      button.addEventListener("click", () => {
        dismissTooltip();
        action();
      });
      tooltip.append(button);
      const close = make("button", "tooltip-close", "×");
      close.setAttribute("aria-label", "Close tooltip");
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
      ui.number(stats.total) + " activities",
      ...(stats.articles !== undefined
        ? [ui.number(stats.articles) + " articles"]
        : []),
      ...ui.model.categoryDefinitions.map(
        (c) =>
          `${c.name}: ${ui.number(stats[c.id] || 0)} · ${stats.total ? (((stats[c.id] || 0) / stats.total) * 100).toFixed(1) : "0"}%`,
      ),
    ];
  }
  function closeModal() {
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
    close.setAttribute("aria-label", "Close dialog");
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
        ...panel.querySelectorAll('button,[tabindex="0"],a[href],select'),
      ].filter((el) => !el.disabled && !el.hidden);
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
  function focusRange(start, end) {
    ui.byId("date-from").value = start;
    ui.byId("date-to").value = end;
    ui.setPeriod("custom");
    ui.switchView("activity");
  }
  function drawTrend(parent, unit) {
    parent.replaceChildren();
    const entries = ui.model.trendBuckets(ui.filtered, ui.range, unit),
      max = Math.max(1, ...entries.map((r) => r.total));
    if (!entries.length) {
      parent.append(make("div", "empty-inline", "No activity in this period"));
      return entries;
    }
    for (const bucket of entries) {
      const bar = make("button", "trend-bar");
      bar.style.height = Math.max(2, (bucket.total / max) * 100) + "%";
      bar.setAttribute(
        "aria-label",
        `${bucket.start} to ${bucket.end}: ${bucket.total} activities`,
      );
      for (const c of ui.model.categoryDefinitions) {
        const segment = make("span");
        segment.style.backgroundColor = c.color;
        segment.style.height =
          (bucket.total ? (bucket[c.id] / bucket.total) * 100 : 0) + "%";
        bar.append(segment);
      }
      hint(
        bar,
        bucket.start === bucket.end
          ? bucket.start
          : `${bucket.start} — ${bucket.end}`,
        breakdown(bucket),
        () => {
          closeModal();
          focusRange(bucket.start, bucket.end);
        },
      );
      parent.append(bar);
    }
    return entries;
  }
  function expandTrend() {
    const panel = dialog("Activity trend"),
      controls = make("div", "segmented"),
      chart = make("div", "trend-chart expanded-trend"),
      axis = make("div", "trend-footer");
    const buttons = [];
    function render(unit) {
      buttons.forEach((b) => {
        b.classList.toggle("selected", b.dataset.unit === unit);
        b.setAttribute("aria-pressed", String(b.dataset.unit === unit));
      });
      const entries = drawTrend(chart, unit) || [];
      axis.replaceChildren(
        make("span", "", entries[0]?.start || "—"),
        make("span", "", entries.at(-1)?.end || "—"),
      );
    }
    for (const unit of ["day", "week", "month"]) {
      const button = make("button", "", unit[0].toUpperCase() + unit.slice(1));
      button.dataset.unit = unit;
      button.addEventListener("click", () => {
        dismissTooltip();
        render(unit);
      });
      buttons.push(button);
      controls.append(button);
    }
    panel.append(
      controls,
      chart,
      axis,
      make(
        "p",
        "subtle",
        "Click a bar to inspect its activity. Empty periods are included.",
      ),
    );
    render("day");
  }
  function milestoneDetail(m) {
    const { evidence, reached } = ui.model.milestoneEvidence(ui.activities, m),
      panel = dialog(m.title),
      stage = make("div", "coin-stage"),
      coin = make("div", "badge-coin" + (m.unlocked ? "" : " locked"));
    coin.dataset.tier = String(m.tier);
    coin.tabIndex = 0;
    coin.setAttribute("role", "button");
    coin.setAttribute(
      "aria-label",
      "Rotate badge. Use left and right arrow keys.",
    );
    const front = make("span", "coin-face coin-front"),
      medal = make("span", "medallion"),
      core = make("span", "medallion-core");
    core.append(ui.icon(m.icon));
    medal.append(core);
    front.append(medal);
    const back = make("span", "coin-face coin-back");
    back.append(
      make("strong", "", m.title + " · " + m.tierName),
      make("span", "", m.description),
      make(
        "small",
        "",
        reached ? "Recorded milestone: " + ui.date(reached) : "In progress",
      ),
    );
    coin.append(front, back);
    stage.append(coin);
    let rotation = 0,
      drag = null,
      moved = false;
    const paint = () => {
      coin.style.transform = `rotateY(${rotation}deg)`;
      const flipped =
        ((rotation % 360) + 360) % 360 > 90 &&
        ((rotation % 360) + 360) % 360 < 270;
      front.setAttribute("aria-hidden", String(flipped));
      back.setAttribute("aria-hidden", String(!flipped));
    };
    coin.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = {
        x: e.clientX,
        rotation,
        lastX: e.clientX,
        lastTime: e.timeStamp,
        velocity: 0,
      };
      moved = false;
      coin.style.transition = "none";
      coin.setPointerCapture(e.pointerId);
    });
    coin.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      drag.velocity =
        ((e.clientX - drag.lastX) * 0.6) /
        Math.max(1, e.timeStamp - drag.lastTime);
      drag.lastX = e.clientX;
      drag.lastTime = e.timeStamp;
      moved ||= Math.abs(dx) > 4;
      rotation = drag.rotation + dx * 0.6;
      paint();
    });
    const settle = () => {
      if (!drag) return;
      const projection = reducedMotion()
        ? 0
        : Math.max(-180, Math.min(180, drag.velocity * 100));
      drag = null;
      coin.style.transition = reducedMotion()
        ? "none"
        : "transform .35s ease-out";
      rotation = Math.round((rotation + projection) / 180) * 180;
      paint();
    };
    coin.addEventListener("pointerup", settle);
    coin.addEventListener("pointercancel", settle);
    coin.addEventListener("lostpointercapture", settle);
    coin.addEventListener("click", () => {
      if (moved) {
        moved = false;
        return;
      }
      rotation += 180;
      paint();
    });
    coin.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        rotation += 180;
        paint();
      }

      if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        rotation += e.key === "ArrowLeft" ? -30 : 30;
        paint();
      }
    });
    paint();
    panel.append(
      stage,
      make(
        "p",
        "coin-instruction",
        "Drag to rotate · click to flip · ← → to turn",
      ),
      make("p", "milestone-detail-description", m.description),
      make(
        "strong",
        "milestone-detail-progress",
        `${ui.number(m.metric)} ${m.unit}`,
      ),
    );
    const progress = make("progress");
    progress.max = 1;
    progress.value = m.progress;
    progress.setAttribute(
      "aria-label",
      m.nextTier ? "Progress to " + m.nextTier : "Highest tier reached",
    );
    panel.append(
      progress,
      make(
        "p",
        "milestone-next",
        m.nextTier
          ? `${ui.number(m.remaining)} more to ${m.nextTier}`
          : "Highest tier reached",
      ),
    );
    const levels = make("ol", "milestone-levels");
    for (const level of m.levels) {
      const row = make("li", level.reachedAt ? "reached" : "");
      row.dataset.tier = String(m.levels.indexOf(level) + 1);
      row.append(
        make("strong", "", level.name),
        make("span", "", `${ui.number(level.threshold)} ${m.unit}`),
        make(
          "small",
          "",
          level.reachedAt
            ? ui.date(level.reachedAt, {
                year: "numeric",
                month: "short",
                day: "numeric",
              })
            : "Not reached",
        ),
      );
      levels.append(row);
    }
    panel.append(
      levels,
      make(
        "p",
        "subtle",
        "Calculated from positive activity recorded on this device; earlier history may be unavailable. Deleting an item does not erase its recorded activity.",
      ),
    );
    const action = make(
      "button",
      "tooltip-action",
      "View related activities →",
    );
    action.disabled = !evidence.length;
    action.addEventListener("click", () => {
      closeModal();
      ui.tags.clear();
      ui.colors.clear();
      ui.focusedArticles = null;
      ui.collectionFocus = null;
      ui.scope = "all";
      ui.groupId = null;
      ui.renderScopeControls();
      ui.byId("filter-type").value = "all";
      ui.evidenceIDs = new Set(evidence.map((row) => row.id));
      ui.text("focus-label", "Milestone: " + m.title);
      ui.setPeriod("all");
      ui.switchView("activity");
    });
    panel.append(action);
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
    ui.byId("theme-toggle")?.setAttribute("title", `Theme: ${theme}`);
    ui.byId("theme-toggle")?.setAttribute(
      "aria-label",
      `Theme: ${theme}. Choose theme`,
    );
  }
  applyTheme();
  win
    .matchMedia?.("(prefers-color-scheme: dark)")
    .addEventListener("change", applyTheme);
  function closeMenu() {
    menu?.remove();
    menu = null;
    ui.byId("theme-toggle").setAttribute("aria-expanded", "false");
  }
  function toggleTheme() {
    if (menu) {
      closeMenu();
      return;
    }
    const trigger = ui.byId("theme-toggle");
    menu = make("div", "theme-menu");
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Theme");
    for (const choice of ["light", "dark", "system"]) {
      const button = make(
        "button",
        "",
        `${theme === choice ? "✓" : "　"} ${choice[0].toUpperCase() + choice.slice(1)}`,
      );
      button.setAttribute("role", "menuitemradio");
      button.setAttribute("aria-checked", String(theme === choice));
      button.addEventListener("click", () => {
        theme = choice;
        try {
          Zotero.Prefs.set(pref, theme, true);
        } catch {
          /* preview without native preferences */
        }
        applyTheme();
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
      let button = th.querySelector("button");
      if (!button) {
        button = make("button", "sort-heading", th.textContent);
        if (th.id) {
          const label = make("span", "", th.textContent);
          label.id = th.id;
          th.removeAttribute("id");
          button.replaceChildren(label);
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
      }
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
    this.byId("theme-toggle").addEventListener("click", toggleTheme);
    this.byId("github-link").addEventListener("click", () =>
      Zotero.launchURL("https://github.com/etShaw-zh/zotracer"),
    );
    this.byId("milestone-suggest").addEventListener("click", (event) => {
      event.preventDefault();
      Zotero.launchURL("https://github.com/etShaw-zh/zotracer/issues/new");
    });
    this.byId("expand-trend").addEventListener("click", expandTrend);
    doc.addEventListener("pointerdown", (e) => {
      if (tooltip && !tooltip.contains(e.target) && !anchor?.contains(e.target))
        dismissTooltip();
      if (
        menu &&
        !menu.contains(e.target) &&
        !ui.byId("theme-toggle").contains(e.target)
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
          ui.byId("theme-toggle").focus();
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
      `${ui.filtered.length ? ((group.total / ui.filtered.length) * 100).toFixed(1) : 0}% of filtered activity`,
    ]);
  };
  const overview = ui.renderOverview;
  ui.renderOverview = function () {
    overview.call(this);
    const ranked = this.model.rankArticles(this.filtered);
    [...this.byId("top-articles").querySelectorAll(".top-article")].forEach(
      (button, index) => {
        const rank = ranked[index];
        hint(button, rank.title, [
          `${rank.count} activities`,
          "Last activity " + this.date(rank.lastSeen),
        ]);
        const wrapper = make("div", "top-article-row"),
          open = make("button", "open-article", "↗");
        open.setAttribute("aria-label", "Open " + rank.title + " in Zotero");
        hint(open, "Open in Zotero", [rank.title]);
        open.addEventListener("click", () => {
          const row = this.filtered.find(
            (r) => this.model.articleKey(r) === rank.id,
          );
          if (row) this.openArticle(row);
        });
        button.replaceWith(wrapper);
        wrapper.append(button, open);
      },
    );
    const stats = this.model.summarize(this.filtered);
    [...this.byId("category-meter").children].forEach((segment, index) => {
      const c = stats.categories[index];
      segment.tabIndex = 0;
      segment.setAttribute("role", "button");
      segment.setAttribute(
        "aria-label",
        `${c.name}: ${c.count} activities, ${c.percent.toFixed(1)}%`,
      );
      hint(segment, c.name, [
        `${c.count} activities`,
        `${c.percent.toFixed(1)}% of activities`,
      ]);
      const select = () => {
        dismissTooltip();
        this.byId("filter-type").value = c.id;
        this.render();
        this.switchView("activity");
      };
      segment.addEventListener("click", select);
      segment.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select();
        }
      });
    });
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
      const label = cell.getAttribute("aria-label"),
        date = new Date(label.split(" · ")[0]),
        key = this.model.dayKey(date);
      hint(cell, key, breakdown(stats.get(key) || { total: 0, articles: 0 }));
    }
  };
  ui.renderTrend = function () {
    const unit =
      this.range.end - this.range.start > 62 * 86400000 ? "month" : "day";
    const entries = drawTrend(this.byId("activity-trend"), unit) || [];
    this.text("trend-caption", `Activities by ${unit} · click to inspect`);
    this.text("trend-start", entries[0]?.start || "—");
    this.text("trend-end", entries.at(-1)?.end || "—");
  };
  const daily = ui.renderDaily;
  ui.renderDaily = function () {
    daily.call(this);
    sortHeaders(
      "daily-rows",
      ["date", "total", "articles", "annotations", "notes"],
      "dailySort",
      () => this.renderDaily(),
    );
  };
  const rankings = ui.renderRankings;
  ui.renderRankings = function () {
    rankings.call(this);
    sortHeaders(
      "ranking-rows",
      [
        "canonicalRank",
        "title",
        "articles",
        "count",
        "annotations",
        "notes",
        "lastSeen",
        "share",
      ],
      "rankSort",
      () => this.renderRankings(),
    );
  };
  const milestones = ui.renderMilestones;
  ui.renderMilestones = function () {
    milestones.call(this);
    const list = this.getMilestones();
    [...this.byId("milestone-grid").children].forEach((card, index) => {
      const m = list[index];
      card.setAttribute(
        "aria-label",
        `${m.title}. ${m.tierName}. ${m.metric} ${m.unit}. ${m.nextTier ? `${m.remaining} more to ${m.nextTier}` : "Highest tier reached"}. View details`,
      );
      card.addEventListener("click", () => milestoneDetail(m));
    });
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
})();
