/* global module, ZoTracerActivityLog, Zotero */
// Sidebar state, library presentation and anonymous public repository metadata.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else api.attach(ZoTracerActivityLog, Zotero, root.window);
})(globalThis, function () {
  const L10n = globalThis.ZoTracerL10n || null;
  const tr = (id, args) => (L10n ? L10n.t(id, args) : id);
  const prefix = "extensions.zotero.zotracer.dashboard.";
  const starTTL = 6 * 60 * 60 * 1000;
  function starCache(raw) {
    try {
      const value = typeof raw === "string" ? JSON.parse(raw) : raw;
      return value &&
        Number.isSafeInteger(value.count) &&
        value.count >= 0 &&
        Number.isFinite(value.fetchedAt) &&
        value.fetchedAt > 0
        ? { count: value.count, fetchedAt: value.fetchedAt }
        : null;
    } catch {
      return null;
    }
  }
  async function getStarCount({ read, write, request, now = Date.now }) {
    let cache = null;
    try {
      cache = starCache(read());
    } catch {
      /* Preferences may be unavailable. */
    }
    if (cache && cache.fetchedAt <= now() && now() - cache.fetchedAt < starTTL)
      return { ...cache, stale: false };
    try {
      const result = await request();
      if (
        !Number.isSafeInteger(result?.stargazers_count) ||
        result.stargazers_count < 0
      )
        throw new Error("Invalid GitHub star count");
      const value = { count: result.stargazers_count, fetchedAt: now() };
      try {
        write(JSON.stringify(value));
      } catch {
        /* A valid response is still useful without caching. */
      }
      return { ...value, stale: false };
    } catch {
      return { ...(cache || { count: null, fetchedAt: null }), stale: true };
    }
  }
  function attach(ui, Zotero, win) {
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
      button.setAttribute("aria-label", label);
      button.title = label;
    }
    applyCollapsed();
    function showStars(value) {
      const button = ui.byId("github-link"),
        count = value.count;
      ui.text("github-stars", count === null ? "—" : ui.number(count));
      const label =
        count === null
          ? tr("sidebar-github-unavailable")
          : tr(
              value.stale
                ? "sidebar-github-stars-cached"
                : "sidebar-github-stars",
              { count: ui.number(count) },
            );
      button.setAttribute("aria-label", label);
      button.title = label;
      button.dataset.starState =
        count === null ? "unavailable" : value.stale ? "cached" : "live";
    }
    function loadStars() {
      const read = () => Zotero.Prefs.get(prefix + "githubStars", true);
      let cached = null;
      try {
        cached = starCache(read());
      } catch {
        /* first launch */
      }
      showStars({ ...cached, count: cached?.count ?? null, stale: true });
      void getStarCount({
        read,
        write: (value) => Zotero.Prefs.set(prefix + "githubStars", value, true),
        request: async () => {
          const xhr = await Zotero.HTTP.request(
            "GET",
            "https://api.github.com/repos/etShaw-zh/zotracer",
            {
              responseType: "json",
              timeout: 5000,
              headers: { Accept: "application/vnd.github+json" },
            },
          );
          return xhr.response;
        },
      }).then((value) => {
        if (!disposed && !win.closed) showStars(value);
      });
    }
    const bind = ui.bind;
    ui.bind = function () {
      bind.call(this);
      this.byId("sidebar-toggle").addEventListener("click", () => {
        ui.dismissOverlays?.();
        collapsed = !collapsed;
        applyCollapsed();
        try {
          Zotero.Prefs.set(prefix + "sidebarCollapsed", collapsed, true);
        } catch {
          /* In-memory state remains usable. */
        }
      });
      loadStars();
    };
    win.addEventListener(
      "unload",
      () => {
        disposed = true;
      },
      { once: true },
    );
  }
  return { starCache, getStarCount, attach };
});
