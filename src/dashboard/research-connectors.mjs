import l10n from "./l10n.mjs";

// Built-in access and third-party reporting use independent credentials and
// switches. Reading status must never create a pairing or install a client.
export function bindResearch(
  ui,
  zotero,
  { clients, clientName, copyPrompt, clearPrompt, refresh, syncRows },
) {
  const service = zotero?.ZoTracer?.Research;
  const field = (name) => ui.byId("research-" + name);
  const text = (name, value) => ui.text("research-" + name, value);
  const settings = ["enabled", "tracking", "context", "write"];
  let busy = false,
    state;
  const available = () => !!state;
  const enabled = () => !!state?.enabled;
  const listening = () => !!state?.listening;
  const tracking = () => !!state?.tracking;
  const paired = (client) =>
    clients.includes(client) && !!state?.paired.includes(client);
  const pairingLabel = (client) =>
    !state || !clients.includes(client)
      ? "—"
      : l10n.t(paired(client) ? "research-paired" : "research-unpaired");
  const active = (client) => enabled() && listening() && paired(client);
  const last = (client) => paired(client) && state.last?.[client];
  const canCopy = (client) =>
    !busy &&
    clients.includes(client) &&
    enabled() &&
    listening() &&
    typeof service[paired(client) ? "instructions" : "pair"] === "function";
  const canRevoke = (client) =>
    !busy && paired(client) && typeof service.revoke === "function";

  function sync() {
    const previous = state;
    try {
      state = service?.status();
      if (!Array.isArray(state?.paired)) state = undefined;
    } catch {
      state = undefined;
    }
    field("card").hidden = !service;
    text("mcp-version", state?.mcpVersion ? " v" + state.mcpVersion : "");
    for (const key of settings) {
      field(key).checked = !!state?.[key];
      field(key).disabled = !state || busy || (key !== "enabled" && !enabled());
    }
    field("hint").hidden = !state || (enabled() && listening());
    text(
      "hint",
      field("hint").hidden
        ? ""
        : l10n.t(enabled() ? "mcp-stopped" : "research-enable-hint"),
    );
    if (!state) {
      if (previous) clearPrompt();
      text("url", "");
      if (service) text("error", l10n.t("research-error"));
      return;
    }
    if (!previous) text("error", "");
    text(
      "url",
      state.enabled
        ? state.listening
          ? state.url
          : l10n.t("mcp-stopped")
        : "",
    );
  }

  // An instruction is always token-free. It tells this client's agent where to
  // find the package. Never fall back silently to a different setup on error.
  async function run(action, updateRows = true) {
    if (busy || !state || ui.view !== "connectors") return;
    busy = true;
    let failed = false;
    text("error", "");
    try {
      sync();
      syncRows?.();
      if (!state) throw new Error("Research service unavailable");
      await action();
    } catch {
      failed = true;
    } finally {
      busy = false;
      sync();
      if (failed) text("error", l10n.t("research-error"));
      if (ui.view === "connectors") {
        syncRows?.();
        if (updateRows || failed || !state) await refresh(false);
      }
    }
  }
  function copy(client, wasPaired = paired(client)) {
    if (!canCopy(client)) return;
    return run(() => {
      // Never turn a stale copy button into permission to pair a client.
      if (!enabled() || !listening() || paired(client) !== wasPaired)
        throw new Error("Pairing status changed");
      return copyPrompt(client, clientName(client), () =>
        wasPaired ? service.instructions(client) : service.pair(client),
      );
    }, !wasPaired);
  }
  function revoke(client) {
    if (!canRevoke(client)) return;
    return run(() => {
      if (!paired(client)) return;
      clearPrompt();
      return service.revoke(client);
    });
  }
  for (const key of settings) {
    const control = field(key);
    control.addEventListener("change", () => {
      if (control.disabled) return;
      const value = control.checked;
      if (key === "enabled") return run(() => service.setEnabled(value));
      return run(() => service.setPermission(key, value));
    });
  }
  return {
    sync,
    paired,
    pairingLabel,
    active,
    last,
    copy,
    revoke,
    canCopy,
    canRevoke,
    enabled,
    tracking,
    available,
    listening,
  };
}
