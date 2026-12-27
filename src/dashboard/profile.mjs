import l10n from "./l10n.mjs";
import { renderRadarOptions } from "./radar-options.mjs";

const label = (key) => l10n.t("radar-" + key);

// This page has its own form and lifecycle. Opening it must never open a
// digest, inspect subscriptions, or require a model.
export function attachProfile(
  ui,
  { node, div, button, service, active, changed },
) {
  const drafts = {};
  const host = () => ui.byId("discovery-profile");
  const toolbar = () => ui.byId("profile-toolbar");
  let scroll,
    notice,
    loading = false,
    positions;

  // The stacked layout scrolls the form, the wide layout scrolls each pane.
  function scrollAreas() {
    return [
      scroll,
      scroll.querySelector(".radar-option-main"),
      scroll.querySelector(".radar-option-side"),
    ];
  }
  function rememberPosition() {
    if (scroll) positions = scrollAreas().map((area) => area.scrollTop);
  }
  function restorePosition() {
    if (!positions) return;
    scrollAreas().forEach((area, index) => {
      area.scrollTop = positions[index];
    });
    positions = null;
  }

  function message(text, error = false) {
    notice.textContent = text;
    notice.hidden = !text;
    notice.className = "radar-notice" + (error ? " is-error" : "");
  }

  function show(data) {
    const tools = div("radar-tools profile-tools");
    const controls = div("radar-option-actions");
    const container = node(
      "section",
      "discovery-content-shell radar-shell profile-shell",
    );
    notice = div("radar-notice");
    notice.setAttribute("role", "status");
    notice.hidden = true;
    container.append(notice);
    const onError = (error) => {
      if (error?.message === "profile-settings-inline") return;
      message(
        label(error?.message === "busy" ? "busy" : "profile-save-failed"),
        true,
      );
    };
    renderRadarOptions(
      {
        ui,
        div,
        node,
        data,
        controls,
        drafts,
        button: (text, run, cls, icon) => button(text, run, cls, icon, onError),
        panel: "profile",
        profile: data.profile,
        tools,
        refreshProfile: () => load(true),
        onEdit: () => message(""),
        save: async (options) => {
          data.settings = await service().saveProfile(options);
          changed();
          message(label("profile-saved"));
        },
      },
      container,
    );
    tools.append(controls);
    rememberPosition();
    toolbar().replaceChildren(tools);
    host().replaceChildren(container);
    scroll = container.querySelector(".radar-options");
    restorePosition();
    ui.updatePageTour?.();
  }

  async function load(force = false) {
    if (!active() || loading || drafts.profile) return;
    loading = true;
    const root = host();
    root.setAttribute("aria-busy", "true");
    if (!scroll) {
      root.replaceChildren(
        node("p", "profile-loading", l10n.t("settings-stats-loading")),
      );
    }
    try {
      const data = await service().profileOverview(force);
      if (data.refreshed || force) changed();
      if (active() && !editing()) show(data);
    } catch (error) {
      if (!active()) return;
      const text = label(error?.message === "busy" ? "busy" : "profile-failed");
      if (scroll) message(text, true);
      else {
        const retry = div("radar-empty");
        retry.setAttribute("role", "status");
        retry.append(
          node("p", "", text),
          button(l10n.t("discovery-retry"), () => load(), "radar-primary"),
        );
        root.replaceChildren(retry);
      }
    } finally {
      loading = false;
      root.setAttribute("aria-busy", "false");
    }
  }

  function editing() {
    return drafts.profile || scroll?.querySelector(".radar-entry-input");
  }
  ui.suspendProfile = rememberPosition;
  ui.renderProfile = () => {
    // Keep a live draft, including incomplete inline edits and cursor state.
    restorePosition();
    if (editing()) return;
    return load();
  };
}
