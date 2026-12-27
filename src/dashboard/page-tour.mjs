import l10n from "./l10n.mjs";

const tr = (key, args) => l10n.t("page-tour-" + key, args);
const period = ["page-tour-period", ".period-control"];
const empty = ["page-tour-empty", ".period-control"];
const settings = '[data-radar-tab="settings"]';
const latest = '[data-radar-tab="latest"]';
const yearReport = '#recap-cover [data-recap-issue^="report:year:"]';

const settingsSteps = {
  personal: [
    [
      "settings-language-description",
      "#settings-language",
      "#settings-group-interface",
    ],
    ["settings-collections-note", "#settings-group-scope"],
    ["settings-update-auto-description", "#settings-group-update"],
  ],
  status: [
    ["settings-status-description", "#settings-group-status"],
    ["settings-updates-description", "#settings-group-updates"],
  ],
  app: [
    ["settings-data-description", "#settings-group-backup"],
    ["settings-recovery-description", "#settings-group-recovery"],
    ["settings-flomo-note", "#settings-group-flomo"],
  ],
  ai: [
    ["page-tour-settings-ai", "#ai-provider", ".ai-settings-card"],
    [
      "settings-annotation-titles-note",
      "#settings-annotation-titles",
      ".ai-titles",
    ],
    ["ai-usage-description", ".ai-usage-card"],
  ],
  developer: [
    ["settings-debug-description", "#settings-group-diagnostics"],
    [
      "settings-onboarding-description",
      "#settings-onboarding-reopen",
      "#settings-group-help",
    ],
  ],
};

function radarSteps(ui, doc) {
  // Never select an issue for the tour. That would mark it as read.
  const { hasSources, hasModel, panel } = ui.radarTourState();
  const emptyRadar = "#view-insights .radar-empty";
  const emptyAction = emptyRadar + " .radar-primary";
  const profile = [
    "page-tour-open-profile",
    "#radar-open-profile",
    '[data-view="profile"]',
  ];
  const mode = [
    hasModel === false ? "page-tour-local" : "page-tour-mode",
    ".radar-modes",
    settings,
  ];
  const sources =
    hasSources === false
      ? ["page-tour-no-feeds", emptyRadar, ".radar-source-count", settings]
      : ["page-tour-sources", ".radar-source-count", settings];
  if (panel === "settings") {
    return [
      mode,
      sources,
      [
        "page-tour-timing",
        "#radar-schedule",
        "#discovery-toolbar .radar-primary",
      ],
      [
        hasSources === false ? "page-tour-check-feeds" : "page-tour-generate",
        latest,
      ],
    ];
  }
  if (doc.querySelector(".radar-preview")) {
    return [
      ["page-tour-preview", ".radar-preview strong", ".radar-preview"],
      [
        "radar-ai-data",
        ".radar-preview-profile",
        ".radar-preview .radar-primary",
      ],
    ];
  }
  const generate =
    hasSources === false
      ? ["page-tour-check-feeds", emptyAction, settings]
      : [
          "page-tour-generate",
          "#discovery-toolbar .radar-tools > .radar-primary",
          emptyAction,
          latest,
        ];
  if (doc.querySelector(".radar-dates")) {
    const feedback = ".radar-reader .radar-feedback";
    return [
      ["page-tour-dates", "#radar-unread", ".radar-dates"],
      profile,
      doc.querySelector(feedback) ? ["page-tour-feedback", feedback] : sources,
      generate,
    ];
  }
  return hasSources === false
    ? [sources, generate]
    : [sources, profile, mode, generate];
}

// Resolve targets again after rendering. Tabs, lists and report covers rebuild.
// Reuse the labels on the actual controls where they already explain an action.
function steps(ui, doc) {
  switch (ui.view) {
    case "overview": {
      if (!ui.filtered.length) return [empty];
      const agent = "#agent-chart button.agent-row";
      return [
        period,
        ["page-tour-distribution", "#category-cards", "#overview-summary"],
        [
          "page-tour-category",
          "#category-cards .category-card:enabled",
          "#category-cards",
          "#activity-grid",
        ],
        ...(doc.querySelector(agent)
          ? [["page-tour-agents", agent, ".agent-card"]]
          : []),
      ];
    }
    case "activity": {
      if (!ui.filtered.length) return [empty];
      const types = "#activity-type-filters";
      if (ui.activeActor?.() === "ai") {
        const field = doc.querySelector("#client-filter-field");
        return [
          period,
          ["page-tour-ai-actions", types],
          field && !field.hidden
            ? ["page-tour-clients", "#client-filter-field"]
            : empty,
        ];
      }
      return [
        period,
        [
          "page-tour-annotations",
          '#activity-type-filters [data-activity-type="annotations"]',
          types,
        ],
        [
          "page-tour-filter",
          "#activity-colors-toggle",
          "#activity-tags-toggle",
        ],
        [
          "page-tour-locate",
          "#activity-list .operation-excerpt-link",
          "#activity-list .operation-locate",
          "#activity-list .activity-group-details",
          "#activity-list",
        ],
      ];
    }
    case "rankings":
      if (!ui.rankingRows?.length) return [empty];
      return [
        ["page-tour-ranking-type", "#ranking-control"],
        period,
        ["page-tour-rank", "#ranking-rows .rank-title", "#ranking-rows"],
      ];
    case "milestones": {
      const hasReport = doc.querySelector(yearReport);
      return [
        hasReport
          ? ["page-tour-years", ".rc-years", "#recap-cover"]
          : ["page-tour-no-reports", "#recap-cover"],
        ...(hasReport
          ? [["page-tour-report", yearReport, "#recap-cover .rc-actions"]]
          : []),
        ["page-tour-badges", "#milestone-grid .milestone", "#milestone-grid"],
        ["page-tour-share", "#share-milestones", "#share-dashboard"],
      ];
    }
    case "reports":
      return [
        ["view-reports-subtitle", ".report-mode-control", "#reports-toolbar"],
        ["page-tour-reports-kind", ".report-kind-control", "#reports-toolbar"],
        [
          "page-tour-reports-scope",
          ".report-scope-control",
          "#reports-toolbar",
        ],
        ui.reportArchive
          ? ["report-archive-subtitle", ".report-archive-row", "#reports-view"]
          : [
              "page-tour-reports-export",
              "#report-export",
              ".reports-toolbar-right",
            ],
      ];
    case "profile":
      return [
        ["page-tour-profile-topics", "#radar-profile-core"],
        ["page-tour-profile-papers", "#radar-profile-representatives"],
        ["radar-evidence-info", ".profile-basis"],
        ["page-tour-profile-preferences", "#profile-preferences"],
        ["page-tour-profile-save", "#profile-save"],
      ];
    case "insights":
      return radarSteps(ui, doc);
    case "skills": {
      const updates = ["page-tour-skills-settings", "#skills-settings"];
      if (
        doc.querySelector("#skills-mode")?.getAttribute("aria-pressed") ===
        "true"
      )
        return [
          ["page-tour-skills-agents", ".skill-logos", "#skills-selection"],
          updates,
        ];
      if (doc.querySelector("#skills-none")?.hidden === false)
        return [["skills-none", "#skills-refresh", "#skills-none"]];
      const trial = [];
      if (doc.querySelector(".skill-logo.is-available:enabled"))
        trial.push([
          "page-tour-skills-catalog",
          ".skill-logos",
          "#skills-catalog",
        ]);
      if (doc.querySelector(".skill-try"))
        trial.push(["page-tour-skills-try", ".skill-try"]);
      return [
        ...(trial.length ? trial : [updates]),
        ["skills-hint", "#skills-connectors"],
      ];
    }
    case "connectors": {
      const setup = [];
      const builtin = doc.querySelector("#research-card")?.hidden === false;
      if (builtin) setup.push(["page-tour-research", "#research-card"]);
      if (doc.querySelector("#research-agents-card")?.hidden === false) {
        const action =
          "#research-agents-card .mcp-detail:not([hidden]) .mcp-primary";
        const hint =
          doc.querySelector(action)?.getAttribute("data-tour") ||
          "page-tour-mcp";
        setup.push([hint, action, "#research-agents-card"]);
      }
      if (!builtin || doc.querySelector("#mcp-third-party details[open]"))
        setup.push(["page-tour-services", "#mcp-third-party"]);
      if (!builtin || doc.querySelector("#mcp-extras details[open]"))
        setup.push(["page-tour-advanced", "#mcp-extras"]);
      return [...setup, ["page-tour-history", "#mcp-history"]];
    }
    case "settings":
      return [
        ["page-tour-settings-tabs", "#settings-toolbar"],
        ...(settingsSteps[ui.currentSettingsTab?.()] ?? settingsSteps.personal),
      ];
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
  const key = () => {
    if (ui.view === "insights") return ui.view + "/" + ui.radarTab();
    if (ui.view === "settings")
      return ui.view + "/" + ui.currentSettingsTab?.();
    return ui.view;
  };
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

  function render(reveal = false) {
    if (!tour) return;
    if (blocked() || tour.key !== key()) return close(false);
    const task = steps(ui, doc);
    // A filter can remove a step while the tour is open.
    tour.index = Math.min(tour.index, task.length - 1);
    const { index, panel, ring, progress, message, back, next, sizes } = tour;
    const [hint, ...targets] = task[index];
    const text = l10n.t(hint);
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
      if (
        !candidate ||
        candidate.hidden ||
        candidate.closest?.("[hidden], [inert]")
      )
        continue;
      box = visibleBox(candidate, win);
      // Reveal a step on request only. A scroll or redraw must never pull
      // the reader back, open a disclosure or move focus into a form.
      if (reveal && !box && candidate.getBoundingClientRect().height > 0) {
        candidate.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        box = visibleBox(candidate, win);
      }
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
    const title = make(
      "h2",
      "title",
      "",
      ["reports", "connectors", "skills", "settings"].includes(ui.view)
        ? l10n.t("view-" + ui.view + "-title")
        : tr(ui.view),
    );
    const progress = make("span", "progress", "page-tour-progress");
    const message = make("p", "message", "");
    message.setAttribute("aria-live", "polite");
    const header = ui.node("div", "page-tour-header");
    header.append(title, progress);
    const actions = ui.node("div", "page-tour-actions");
    const exit = button("exit", "text-button", tr("exit"), () => close(true));
    const back = button("back", "button", l10n.t("onboarding-back"), () => {
      tour.index--;
      render(true);
      if (back.disabled) next.focus();
    });
    const next = button("next", "button primary", "", () => {
      if (++tour.index >= steps(ui, doc).length) return close(true);
      render(true);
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
    render(true);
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
