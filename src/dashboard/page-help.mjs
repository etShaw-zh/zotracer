import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";

// Fragments are shared by the two handbooks. Only these constants may reach
// the browser, even when a route was opened with an article or report ID.
const chapters = new Map([
  ["overview", "overview"],
  ["activity", "activity"],
  ["rankings", "rankings"],
  ["milestones", "milestones"],
  ["reports", "reports"],
  ["insights", "radar"],
  ["journal-radar", "journal-radar"],
  ["connectors", "connectors"],
  ["skills", "skills"],
  ["settings", "settings"],
]);
const radar = new Map([
  ["profile", "radar-profile"],
  ["settings", "radar-settings"],
]);
const settings = new Map([
  ["personal", "settings-general"],
  ["status", "settings-status"],
  ["app", "settings-data"],
  ["ai", "settings-ai"],
  ["developer", "settings-advanced"],
]);

export function guideURL(view, tab, locale = l10n.locale()) {
  const tabs =
    view === "insights" ? radar : view === "settings" ? settings : null;
  const chapter = tabs?.get(tab) ?? chapters.get(view) ?? "dashboard";
  const file = /^zh(?:[-_]|$)/i.test(locale) ? "guide-zh.html" : "guide.html";
  return "https://zotracer.xiaojianjun.cn/" + file + "#" + chapter;
}

export function attach(ui, zotero, win) {
  async function openGuide() {
    const tab =
      ui.view === "insights"
        ? ui.radarTab?.()
        : ui.view === "settings"
          ? ui.currentSettingsTab?.()
          : null;
    const url = guideURL(ui.view, tab);
    try {
      if ((await zotero.launchURL(url)) !== false) return;
    } catch {
      // A missing browser handler should not replace an open form or draft.
    }
    if (win.closed || !win.confirm(l10n.t("page-manual-copy"))) return;
    try {
      if (await copyTextToClipboard(url, zotero, win)) return;
    } catch {
      // Some hosts deny clipboard access.
    }
    if (!win.closed) win.prompt(l10n.t("feedback-email-failed"), url);
  }

  const bind = ui.bind;
  ui.bind = function () {
    bind.call(this);
    this.byId("page-manual-button")?.addEventListener("click", openGuide);
  };
}

export default { attach };
