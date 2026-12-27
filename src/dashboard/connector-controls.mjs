import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { agentPrompt } from "./agent-prompts.mjs";

// Await the selected setup instructions before copying. A newer click takes
// precedence, including while a built-in pairing is being prepared.
export function bindPromptCopy(ui, zotero) {
  const field = ui.byId("mcp-prompt-text");
  const status = ui.byId("mcp-prompt-status");
  let timer,
    request = 0;
  function clear() {
    ++request;
    globalThis.window?.clearTimeout?.(timer);
    field.hidden = true;
    field.value = "";
    status.textContent = "";
  }
  async function copy(client, name, prepare) {
    clear();
    const current = request;
    const text = prepare ? await prepare() : agentPrompt(client, l10n.locale());
    if (current !== request || ui.view !== "connectors") return;
    if (typeof text !== "string" || !text.trim()) {
      if (prepare) throw new Error("Missing setup prompt");
      return;
    }
    let copied = false;
    try {
      copied = await copyTextToClipboard(text, zotero, globalThis.window);
    } catch {
      // Some hosts throw instead of reporting clipboard access failure.
    }
    if (current !== request || ui.view !== "connectors") return;
    if (copied) {
      status.textContent = l10n.t("mcp-prompt-copied", { client: name });
      timer = globalThis.window?.setTimeout?.(() => {
        status.textContent = "";
      }, 2600);
      return;
    }
    status.textContent = name + " · " + l10n.t("mcp-prompt-failed");
    field.value = text;
    field.hidden = false;
    field.focus?.();
    field.select?.();
    field.scrollIntoView?.({ block: "nearest" });
  }
  return { copy, clear };
}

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

// Each picker follows live status ordering until a user chooses an agent.
// Selecting an icon changes only the visible detail, never its connection.
export function clientList(ui, prefix, listId) {
  const field = (name) => ui.byId(prefix + "-" + name);
  const list = ui.byId(listId);
  const missing = field("missing-list");
  const expand = field("show-missing");
  const icons = field("icons");
  const missingIcons = field("missing-icons");
  const group =
    prefix === "research" ? "research-builtin-column" : "mcp-third-party";
  let choices = [],
    selected;
  const available = () =>
    choices.filter((item) => !item.missing || !missing.hidden);

  function showMissing(show) {
    missing.hidden = missingIcons.hidden = !show;
    expand.setAttribute("aria-expanded", String(show));
    const visible = available();
    const chosen = visible.find((item) => item.client === selected);
    if (!chosen) selected = undefined;
    const current = chosen ?? visible[0];
    for (const item of choices) {
      item.row.hidden = item !== current;
      item.button.setAttribute("aria-pressed", String(item === current));
    }
  }
  showMissing(false);
  expand.addEventListener("click", () => showMissing(missing.hidden));

  function select(client) {
    const choice = choices.find((item) => item.client === client);
    if (!choice) return;
    selected = client;
    showMissing(choice.missing || !missing.hidden);
    return choice.row;
  }

  function logo({ client, name, icon, status, detail, tone, row }, hidden) {
    const button = ui.node("button", "mcp-logo is-" + tone);
    button.type = "button";
    const caption = [
      name,
      l10n.t(group),
      hidden && l10n.t("mcp-missing"),
      status,
      detail,
    ];
    button.title = [...new Set(caption.filter(Boolean))].join(" · ");
    button.setAttribute("aria-label", button.title);
    row.id ||= prefix + "-agent-" + client;
    button.setAttribute("aria-controls", row.id);
    const image = ui.node("img");
    image.setAttribute("src", icon);
    image.setAttribute("alt", "");
    button.append(image);
    const item = { client, row, button, missing: hidden };
    button.addEventListener("click", () => {
      if (available().includes(item)) select(client);
    });
    button.addEventListener("keydown", (event) => {
      const visible = available();
      const i = visible.indexOf(item);
      if (i < 0) return;
      const n = visible.length;
      const index = {
        ArrowLeft: (i + n - 1) % n,
        ArrowRight: (i + 1) % n,
        Home: 0,
        End: n - 1,
      }[event.key];
      if (!Number.isInteger(index)) return;
      event.preventDefault();
      select(visible[index].client);
      visible[index].button.focus?.();
    });
    return item;
  }

  function replace(visible, hidden) {
    const focused = choices.find(
      ({ button }) => button === icons.ownerDocument?.activeElement,
    );
    const main = visible.map((item) => logo(item, false));
    const extra = hidden.map((item) => logo(item, true));
    choices = [...main, ...extra];
    icons.replaceChildren(...main.map((item) => item.button));
    missingIcons.replaceChildren(...extra.map((item) => item.button));
    list.replaceChildren(...main.map((item) => item.row));
    missing.replaceChildren(...extra.map((item) => item.row));
    expand.hidden = field("missing-row").hidden = !hidden.length;
    ui.text(prefix + "-missing-count", String(hidden.length));
    showMissing(
      !!hidden.length &&
        (!missing.hidden || extra.some((item) => item.client === selected)),
    );
    if (focused) {
      const next =
        available().find((item) => item.client === focused.client) ??
        choices.find((item) => !item.row.hidden);
      next?.button.focus?.({ preventScroll: true });
    }
  }
  return { replace, showMissing, select };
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
    panel.addEventListener("click", () => close());
    button.setAttribute("aria-controls", panel.id);
    button.addEventListener("click", () => {
      const active = open?.button === button;
      close();
      if (active) return;
      open = { container, button, panel };
      panel.hidden = false;
      button.setAttribute("aria-expanded", "true");
      // A long menu in the first visible row may not fit above the button.
      const bounds = button.getBoundingClientRect?.();
      if (bounds) {
        const area = button
          .closest(".workspace-scroll")
          ?.getBoundingClientRect();
        const above = bounds.top - Math.max(0, area?.top || 0);
        const below = (area?.bottom ?? globalThis.innerHeight) - bounds.bottom;
        panel.style.maxHeight = Math.max(above, below, 80) - 8 + "px";
        panel.classList.toggle(
          "opens-down",
          above < panel.scrollHeight + 6 && below > above,
        );
      }
      // Keep keyboard focus on the trigger. A second press must never disconnect.
      button.focus?.({ preventScroll: true });
    });
    panel.append(...items);
    container.append(button, panel);
    return container;
  }
  return { create, close };
}
