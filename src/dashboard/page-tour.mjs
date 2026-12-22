import l10n from "./l10n.mjs";

const tr = (key, args) => l10n.t("page-tour-" + key, args);
const period = ["period", ".period-control"];
const empty = ["empty", ".period-control"];
const profile = '[data-radar-tab="profile"]';
const settings = '[data-radar-tab="settings"]';
const latest = '[data-radar-tab="latest"]';
const yearReport = '#recap-cover [data-recap-issue^="report:year:"]';

// Each step names a message and its targets in preference order. Resolve them
// again after rendering: activity filters, report covers and radar tabs rebuild.
function steps(ui, doc) {
  switch (ui.view) {
    case "overview":
      return [
        period,
        ["distribution", "#category-cards", "#overview-summary"],
        ui.filtered.length
          ? [
              "category",
              "#category-cards .category-card:enabled",
              "#category-cards",
              "#activity-grid",
            ]
          : empty,
      ];
    case "activity":
      return [
        period,
        [
          "annotations",
          '#activity-type-filters [data-activity-type="annotations"]',
          '#activity-type-filters [data-activity-type="all"]',
          "#activity-type-filters",
        ],
        ["filter", "#activity-colors-toggle", "#activity-tags-toggle"],
        ui.filtered.length
          ? [
              "locate",
              "#activity-list .operation-locate",
              "#activity-list .operation-excerpt-link",
              "#activity-list .activity-group-details",
              "#activity-list",
            ]
          : empty,
      ];
    case "rankings":
      return [
        ["authors", '[data-ranking="authors"]', "#ranking-control"],
        period,
        ui.rankingRows?.length
          ? ["rank", "#ranking-rows .rank-title", "#ranking-rows"]
          : empty,
      ];
    case "milestones": {
      const hasReport = doc.querySelector(yearReport);
      return [
        hasReport
          ? ["years", ".rc-years", "#recap-cover"]
          : ["no-reports", "#recap-cover"],
        hasReport
          ? ["report", yearReport, "#recap-cover .rc-actions"]
          : ["badges", ".rc-gallery-label", "#milestone-grid"],
        ["share", "#share-milestones", "#share-dashboard"],
      ];
    }
    case "journal-radar": {
      const hasFeeds = doc.querySelector(".journal-summary");
      const canAdd =
        doc.querySelector(".journal-subscribe") ||
        doc.querySelector(".journal-manual");
      return [
        ["journal-search", "#journal-domains", "#journal-search"],
        ["journal-status", "#journal-status"],
        [
          "journal-recommendations",
          ".journal-only",
          "#journal-recommended-only",
        ],
        hasFeeds
          ? ["journal-details", ".journal-summary", "#journal-list"]
          : ["journal-reset", "#journal-reset", "#journal-search"],
        hasFeeds
          ? [
              canAdd ? "journal-subscribe" : "journal-review",
              ".journal-subscribe",
              ".journal-manual",
              ".journal-actions",
              "#journal-list",
            ]
          : ["journal-refresh", "#journal-refresh"],
      ];
    }
    case "connectors":
    case "skills": {
      const bar = "#" + ui.view + "-toolbar ";
      const first = "#view-" + ui.view + " .tool-main";
      const task = [
        ["tools-tabs", bar + ".tool-tabs"],
        ["tools-filter", bar + ".tool-filter"],
      ];
      if (doc.querySelector(first))
        task.push(["tools-details", first, bar + ".tool-search"]);
      if (ui.toolTab?.() !== "discover") {
        task.push(["tools-range", bar + ".tool-manage"]);
        if (ui.view === "connectors")
          task.push([
            "tools-tracking",
            "#mcp-tracking summary",
            bar + ".tool-mine",
          ]);
      } else if (task.length === 2)
        task.push(["tools-return", bar + ".tool-mine"]);
      return task;
    }
    case "insights": {
      // Read a snapshot only. Opening a report, even just to demonstrate it,
      // would mark it as read and could discard a work-in-progress profile.
      const { hasSources, hasModel, panel } = ui.radarTourState();
      return [
        hasSources === false
          ? ["no-feeds", ".radar-empty", ".radar-source-count", settings]
          : ["sources", ".radar-source-count", settings],
        ["profile", "#radar-profile-core", profile],
        [hasModel === false ? "local" : "mode", ".radar-modes", settings],
        hasSources === false
          ? ["check-feeds", ".radar-empty .radar-primary", latest]
          : panel === "latest"
            ? [
                "generate",
                ".radar-preview .radar-primary",
                ".radar-tools > .radar-primary",
                ".radar-empty .radar-primary",
                latest,
              ]
            : ["generate", latest],
      ];
    }
    default:
      return null;
  }
}

// Clip to the visible part of nested lists without scrolling a user's document.
function visibleBox(target, win) {
  const rect = target.getBoundingClientRect();
  let left = Math.max(0, rect.left);
  let top = Math.max(0, rect.top);
  let right = Math.min(win.innerWidth, rect.right);
  let bottom = Math.min(win.innerHeight, rect.bottom);
  for (
    let parent = target.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    if (
      parent.scrollHeight <= parent.clientHeight &&
      parent.scrollWidth <= parent.clientWidth
    )
      continue;
    const style = win.getComputedStyle(parent);
    const bounds = parent.getBoundingClientRect();
    if (style.overflowY !== "visible") {
      top = Math.max(top, bounds.top);
      bottom = Math.min(bottom, bounds.bottom);
    }
    if (style.overflowX !== "visible") {
      left = Math.max(left, bounds.left);
      right = Math.min(right, bounds.right);
    }
  }
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

function position(panel, ring, box, win) {
  const { width, height } = panel.getBoundingClientRect();
  const gap = 14;
  const maxLeft = win.innerWidth - width - gap;
  const maxTop = win.innerHeight - height - gap;
  let x = maxLeft,
    y = gap;
  ring.hidden = !box;
  if (box) {
    const { left, top, right, bottom } = box;
    Object.assign(ring.style, {
      left: left + "px",
      top: top + "px",
      width: right - left + "px",
      height: bottom - top + "px",
    });
    x = (left + right - width) / 2;
    if (bottom + gap <= maxTop) y = bottom + gap;
    else if (top - height - gap >= gap) y = top - height - gap;
    else {
      x = right + gap <= maxLeft ? right + gap : left - width - gap;
      y = (top + bottom - height) / 2;
    }
  }
  panel.style.left = Math.max(gap, Math.min(x, maxLeft)) + "px";
  panel.style.top = Math.max(gap, Math.min(y, maxTop)) + "px";
}

export function attach(ui, zotero, win) {
  const doc = win.document;
  const app = ui.byId("dashboard-app");
  const entry = ui.byId("page-tour-button");
  if (!entry || !app) return;
  const key = () =>
    ui.view === "insights"
      ? ui.view + "/" + ui.radarTab()
      : ["skills", "connectors"].includes(ui.view)
        ? ui.view + "/" + ui.toolTab?.()
        : ui.view;
  const blocked = () =>
    ui.onboardingActive || app.getAttribute("inert") != null;
  let tour = null;
  function close(restore) {
    if (!tour) return;
    const { panel, ring, mutations, sizes, frame } = tour;
    tour = null;
    mutations.disconnect();
    sizes.disconnect();
    if (frame != null) win.cancelAnimationFrame(frame);
    win.removeEventListener("keydown", onKey, true);
    win.removeEventListener("resize", schedule);
    win.removeEventListener("scroll", schedule, true);
    panel.remove();
    ring.remove();
    entry.setAttribute("aria-expanded", "false");
    if (restore) entry.focus({ preventScroll: true });
  }

  function onKey(event) {
    if (event.key !== "Escape" || blocked()) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }

  function schedule() {
    if (tour && tour.frame == null)
      tour.frame = win.requestAnimationFrame(() => {
        tour.frame = null;
        render();
      });
  }

  function render() {
    if (!tour) return;
    if (blocked() || tour.key !== key()) return close(false);
    const { index, panel, ring, progress, message, back, next, sizes } = tour;
    const task = steps(ui, doc);
    if (!task[index]) return close(true);
    const [hint, ...targets] = task[index];
    const text = tr(hint);
    if (message.textContent !== text) message.textContent = text;
    const count = tr("progress", { current: index + 1, total: task.length });
    if (progress.textContent !== count) progress.textContent = count;
    const label =
      index === task.length - 1 ? tr("finish") : l10n.t("onboarding-next");
    if (next.textContent !== label) next.textContent = label;
    back.disabled = index === 0;
    let target, box;
    for (const selector of targets) {
      const candidate = doc.querySelector(selector);
      if (!candidate || candidate.hidden) continue;
      box = visibleBox(candidate, win);
      if (box) {
        target = candidate;
        break;
      }
    }
    if (target !== tour.target) {
      sizes.disconnect();
      sizes.observe(panel);
      if (target) sizes.observe(target);
      tour.target = target;
    }
    position(panel, ring, box, win);
  }

  function start() {
    if (tour) return close(true);
    if (blocked() || !steps(ui, doc)) return;
    const make = (tag, id, cls, text) => {
      const element = ui.node(tag, cls, text);
      element.id = "page-tour" + (id ? "-" + id : "");
      return element;
    };
    const button = (id, cls, text, action) => {
      const el = make("button", id, cls, text);
      el.type = "button";
      el.addEventListener("click", action);
      return el;
    };
    const ring = make("div", "highlight", "page-tour-highlight");
    ring.setAttribute("aria-hidden", "true");
    const panel = make("section", "", "page-tour");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "page-tour-title");
    panel.setAttribute(
      "aria-describedby",
      "page-tour-progress page-tour-message",
    );
    const title = make("h2", "title", "", tr(ui.view));
    const progress = make("span", "progress", "page-tour-progress");
    const message = make("p", "message", "");
    message.setAttribute("aria-live", "polite");
    const header = ui.node("div", "page-tour-header");
    header.append(title, progress);
    const actions = ui.node("div", "page-tour-actions");
    const exit = button("exit", "text-button", tr("exit"), () => close(true));
    const back = button("back", "button", l10n.t("onboarding-back"), () => {
      tour.index--;
      render();
      if (back.disabled) next.focus();
    });
    const next = button("next", "button primary", "", () => {
      if (++tour.index === steps(ui, doc).length) return close(true);
      render();
    });
    actions.append(exit, back, next);
    panel.append(header, message, actions);
    doc.documentElement.append(ring, panel);
    const mutations = new win.MutationObserver(schedule);
    const sizes = new win.ResizeObserver(schedule);
    tour = {
      key: key(),
      index: 0,
      panel,
      ring,
      progress,
      message,
      back,
      next,
      mutations,
      sizes,
    };
    mutations.observe(app, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "open", "inert", "aria-pressed"],
    });
    sizes.observe(panel);
    win.addEventListener("resize", schedule);
    win.addEventListener("scroll", schedule, true);
    win.addEventListener("keydown", onKey, true);
    entry.setAttribute("aria-expanded", "true");
    render();
    next.focus({ preventScroll: true });
  }

  ui.updatePageTour = () => {
    if (tour && tour.key !== key()) close(false);
    entry.hidden = !steps(ui, doc);
  };
  entry.setAttribute("aria-haspopup", "dialog");
  entry.setAttribute("aria-expanded", "false");
  entry.addEventListener("click", start);
  ui.updatePageTour();
  win.addEventListener(
    "unload",
    () => {
      close(false);
      entry.removeEventListener("click", start);
    },
    { once: true },
  );
}

export default { attach };
