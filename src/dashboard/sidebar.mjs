import L10n from "./l10n.mjs";
const tr = (id) => L10n.t(id);
const prefix = "extensions.zotero.zotracer.dashboard.";
const updatesRevision = "extensions.zotero.zotracer.updates.revision";

// Collapsed buttons use their accessible name as the immediate visual hint.
function setLabel(ui, button, label) {
  button.setAttribute("aria-label", label);
  if (ui.byId("dashboard-app")?.dataset.sidebar !== "collapsed")
    button.title = label;
}

function installSidebarHints(ui, app, win) {
  const rail = app.querySelector(".sidebar");
  const buttons = rail.querySelectorAll("button");
  const hint = ui.node("div", "sidebar-hint");
  hint.id = "sidebar-hint";
  hint.hidden = true;
  hint.setAttribute("aria-hidden", "true");
  app.append(hint);

  let active;
  function hide() {
    active = null;
    hint.hidden = true;
  }
  for (const button of buttons) {
    function show() {
      if (app.dataset.sidebar !== "collapsed" || app.inert) return;
      active = button;
      const rect = button.getBoundingClientRect();
      hint.textContent = button.getAttribute("aria-label");
      hint.style.left = rail.getBoundingClientRect().right + 8 + "px";
      hint.style.top = rect.top + rect.height / 2 + "px";
      hint.hidden = false;
    }
    function leave() {
      if (active === button) hide();
    }
    button.addEventListener("mouseenter", show);
    button.addEventListener("mouseleave", leave);
    button.addEventListener("focus", show);
    button.addEventListener("blur", leave);
  }
  rail.addEventListener("click", hide, true);
  rail.addEventListener("scroll", hide, true);
  win.addEventListener("resize", hide);
  win.addEventListener("blur", hide);
  win.addEventListener("focus", hide, true);
  win.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") hide();
    },
    true,
  );

  return () => {
    hide();
    for (const button of buttons) {
      if (app.dataset.sidebar === "collapsed") button.removeAttribute("title");
      else button.title = button.getAttribute("aria-label");
    }
  };
}

// The inbox owns read state, including changes made from another window.
// A month and its containing year have independent notification IDs.
export function installReportIndicator(ui, zotero, win) {
  const nav = ui.byId("nav-milestones");
  const indicator = ui.byId("nav-new-recap");
  if (!nav || !indicator) return;
  const label = tr("nav-milestones");
  const hint = tr("nav-new-recap");
  let unread,
    observer,
    disposed = false,
    revision = 0;
  const issue = (kind, date) =>
    "report:" +
    kind +
    ":" +
    (date ? ui.model.dayKey(date).slice(0, kind === "year" ? 4 : 7) : "");

  function paint(button) {
    const key = button.dataset.recapIssue;
    const marked = unread?.some((id) => id.startsWith(key)) || false;
    button.classList.toggle("rc-unread", marked);
    if (marked) button.setAttribute("title", hint);
    else button.removeAttribute("title");
  }
  ui.tagReportButton = (button, kind, date) => {
    button.dataset.recapIssue = issue(kind, date);
    paint(button);
  };
  function show(ids) {
    unread = ids;
    indicator.hidden = !ids.length;
    setLabel(ui, nav, ids.length ? label + " · " + hint : label);
    win.document.querySelectorAll("[data-recap-issue]").forEach(paint);
  }
  const refresh = async () => {
    if (disposed || !ui.manager?.unreadReportIds) return;
    const request = ++revision;
    try {
      const ids = await ui.manager.unreadReportIds();
      if (!disposed && request === revision) show(ids);
    } catch (error) {
      ui.debug?.("unread reports", error);
    }
  };
  ui.refreshReportIndicator = refresh;
  ui.markReportViewed = async (report) => {
    if (report.scope !== "personal" || !ui.manager?.markNotificationRead)
      return;
    const id = issue(report.kind, report.range.start);
    if (unread && !unread.includes(id)) return;
    try {
      const changed = await ui.manager.markNotificationRead(id);
      if (changed && !disposed) await refresh();
    } catch (error) {
      ui.debug?.("mark report read", error);
    }
  };
  try {
    observer = zotero.Prefs.registerObserver(updatesRevision, refresh, true);
  } catch {
    // Loading the dashboard still refreshes the indicator without an observer.
  }
  win.addEventListener(
    "unload",
    () => {
      disposed = true;
      if (observer != null) zotero.Prefs.unregisterObserver(observer);
    },
    { once: true },
  );
}

export function attach(ui, Zotero, win) {
  const app = ui.byId("dashboard-app");
  let disposed = false;
  let collapsed = false;
  try {
    collapsed = Zotero.Prefs.get(prefix + "sidebarCollapsed", true) === true;
  } catch {
    /* first launch */
  }
  function applyCollapsed() {
    app.dataset.sidebar = collapsed ? "collapsed" : "expanded";
    const button = ui.byId("sidebar-toggle"),
      label = tr(collapsed ? "sidebar-expand" : "sidebar-collapse");
    button.setAttribute("aria-expanded", String(!collapsed));
    setLabel(ui, button, label);
  }
  applyCollapsed();
  const bind = ui.bind;
  ui.bind = function () {
    bind.call(this);
    const syncHints = installSidebarHints(ui, app, win);
    function syncSidebar() {
      if (disposed) return;
      applyCollapsed();
      syncHints();
    }
    syncSidebar();
    // A language override reapplies native titles and the default toggle label.
    win.document.l10n?.ready?.then(syncSidebar, () => {});
    installReportIndicator(ui, Zotero, win);
    this.byId("sidebar-toggle").addEventListener("click", () => {
      ui.dismissOverlays?.();
      collapsed = !collapsed;
      syncSidebar();
      try {
        Zotero.Prefs.set(prefix + "sidebarCollapsed", collapsed, true);
      } catch {
        /* In-memory state remains usable. */
      }
    });
  };
  win.addEventListener(
    "unload",
    () => {
      disposed = true;
    },
    { once: true },
  );
}

export default { attach };
