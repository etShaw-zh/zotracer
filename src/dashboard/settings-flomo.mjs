/* global URL */
import l10n from "./l10n.mjs";

// Reuse HttpClient's add-on preference so existing URLs need no migration.
const pref = "extensions.zotero.zotracer.flomo.webhook.url";
const helpURL = "https://flomoapp.com/mine?source=incoming_webhook";
const tr = (key) => l10n.t("settings-flomo-" + key);

export function readFlomoWebhook(zotero) {
  try {
    return String(zotero.Prefs.get(pref, true) || "").trim();
  } catch {
    return null;
  }
}

function validWebhook(value) {
  if (!/^https:\/\//i.test(value) || /[\s\\#]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && url.pathname.length > 1;
  } catch {
    return false;
  }
}

export function createFlomoSettings({
  ui,
  zotero,
  win,
  node,
  card,
  button,
  statusLine,
}) {
  // Recovery and update checks can rebuild the whole panel while typing.
  let draft;
  let message = "";
  function build(parent) {
    let saved = readFlomoWebhook(zotero);
    const controls = card(
      parent,
      "settings-flomo-webhook",
      "share",
      "settings-flomo-note",
    );
    const status = statusLine(controls);
    status.id = "settings-flomo-status";
    const field = node("div", "settings-flomo-field");
    const input = node("input", "settings-select");
    input.id = "settings-flomo-webhook";
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = "https://flomoapp.com/iwh/…";
    input.setAttribute("aria-label", tr("webhook"));
    input.setAttribute("aria-describedby", status.id);
    input.value = draft ?? saved ?? "";
    input.disabled = saved === null;
    const reveal = button(
      "",
      () => {
        input.type = input.type === "password" ? "text" : "password";
        reveal.setAttribute("aria-pressed", String(input.type === "text"));
      },
      "settings-icon-button",
    );
    reveal.id = "settings-flomo-visibility";
    reveal.title = tr("visibility");
    reveal.setAttribute("aria-label", reveal.title);
    reveal.setAttribute("aria-controls", input.id);
    reveal.setAttribute("aria-pressed", "false");
    if (ui.icon) reveal.append(ui.icon("eye"));
    field.append(input, reveal);

    const save = button(
      tr("save"),
      () => {
        const value = input.value.trim();
        if (!validWebhook(value)) {
          show("settings-flomo-invalid");
          input.focus();
          return;
        }
        persist(value);
      },
      "settings-button",
    );
    save.id = "settings-flomo-save";
    const clear = button(
      tr("clear"),
      () => {
        if (saved && !win.confirm(tr("confirm"))) return;
        persist("");
      },
      "settings-button",
    );
    clear.id = "settings-flomo-clear";
    const help = button(
      tr("help"),
      () => zotero.launchURL(helpURL),
      "text-button",
    );
    help.id = "settings-flomo-help";
    if (ui.icon) help.append(ui.icon("external"));
    const actions = node("div", "settings-flomo-actions");
    actions.append(help, clear, save);
    controls.append(field, actions);

    function show(key) {
      message = key;
      status.textContent = key ? l10n.t(key) : "";
      input.setAttribute(
        "aria-invalid",
        String(key === "settings-flomo-invalid"),
      );
      status.classList?.toggle(
        "settings-feedback",
        [
          "settings-flomo-invalid",
          "settings-save-failed",
          "settings-flomo-unavailable",
        ].includes(key),
      );
    }
    function update() {
      if (!input.value) {
        input.type = "password";
        reveal.setAttribute("aria-pressed", "false");
      }
      reveal.disabled = !input.value || saved === null;
      clear.disabled = saved === null || (!saved && !input.value);
      save.disabled =
        saved === null || !input.value.trim() || input.value.trim() === saved;
    }
    function persist(value) {
      if (saved === null) return;
      try {
        if (value) zotero.Prefs.set(pref, value, true);
        else if (saved) zotero.Prefs.clear(pref, true);
      } catch {
        show("settings-save-failed");
        return;
      }
      draft = undefined;
      saved = input.value = value;
      input.type = "password";
      reveal.setAttribute("aria-pressed", "false");
      update();
      show(value ? "settings-flomo-saved" : "settings-flomo-cleared");
    }
    input.addEventListener("input", () => {
      draft = input.value;
      show("");
      update();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing && !save.disabled) {
        event.preventDefault();
        save.click();
      }
    });
    update();
    if (saved === null) show("settings-flomo-unavailable");
    else show(message === "settings-flomo-unavailable" ? "" : message);
  }
  ui.openFlomoSettings = () => {
    message = "settings-flomo-required";
    ui.settingsTab = "app";
    ui.switchView("settings");
    ui.byId("settings-group-flomo")?.scrollIntoView?.({ block: "nearest" });
    ui.byId("settings-flomo-webhook")?.focus({ preventScroll: true });
  };
  return build;
}
