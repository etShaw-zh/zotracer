import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";

export function connectorDates() {
  const locale = l10n.locale();
  const current = new Date().getFullYear();
  const options = {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  };
  const recent = new Intl.DateTimeFormat(locale, options);
  const older = new Intl.DateTimeFormat(locale, {
    ...options,
    year: "numeric",
  });
  const full = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return {
    short(time) {
      if (!time) return "—";
      return (new Date(time).getFullYear() === current ? recent : older).format(
        time,
      );
    },
    full: (time) => (time ? full.format(time) : ""),
  };
}

// These two controls only copy the visible local settings. The token stays
// behind its own receiver action under manual setup.
export function bindLocalCopy(ui, zotero) {
  let address = "";
  for (const key of ["url", "env"]) {
    ui.byId("mcp-copy-" + key).addEventListener("click", async () => {
      const value =
        key === "url" ? address : ui.byId("mcp-skill-url").textContent;
      if (!value) return;
      let copied = false;
      try {
        copied = await copyTextToClipboard(value, zotero, globalThis.window);
      } catch {
        // The selectable text remains available on hosts that deny clipboard access.
      }
      ui.text(
        "mcp-copy-status",
        l10n.t(copied ? "feedback-email-copied" : "feedback-email-failed"),
      );
    });
  }
  ui.byId("mcp-local-details").addEventListener("toggle", () =>
    ui.text("mcp-copy-status", ""),
  );
  return (next) => {
    if (address !== next) ui.text("mcp-copy-status", "");
    address = next;
    ui.text("mcp-skill-url", "ZOTERO_LOCAL_BASE_URL=" + address);
  };
}

// A disclosure keeps all actions as standard, keyboard-accessible buttons.
// There is at most one open disclosure, including after a live table refresh.
export function clientMenus(ui) {
  let open;
  function close(focus = false) {
    if (!open) return;
    const { button, panel } = open;
    open = null;
    button.setAttribute("aria-expanded", "false");
    panel.hidden = true;
    if (focus) button.focus();
  }
  const doc = ui.byId("mcp-clients").ownerDocument;
  for (const event of ["click", "focusin"]) {
    doc?.addEventListener(event, (e) => {
      if (open && !open.container.contains(e.target)) close();
    });
  }
  doc?.addEventListener("keydown", (e) => {
    if (open && e.key === "Escape") {
      e.preventDefault();
      close(true);
    }
  });
  function create(client, name, ...items) {
    const container = ui.node("div", "mcp-more");
    const button = ui.node("button", "text-button");
    button.type = "button";
    button.title = name + " · " + l10n.t("activity-more-actions");
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", "false");
    button.append(ui.icon("more"));
    const panel = ui.node("div", "mcp-popover");
    panel.id = "mcp-actions-" + client;
    panel.hidden = true;
    button.setAttribute("aria-controls", panel.id);
    button.addEventListener("click", () => {
      const active = open?.button === button;
      close();
      if (active) return;
      open = { container, button, panel };
      panel.hidden = false;
      button.setAttribute("aria-expanded", "true");
      // Keep keyboard focus on the trigger. A second press must never disconnect.
      button.focus?.({ preventScroll: true });
    });
    panel.append(...items);
    container.append(button, panel);
    return container;
  }
  return { create, close };
}
