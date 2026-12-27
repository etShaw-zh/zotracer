import l10n from "./l10n.mjs";

// Only fields produced by the local installer are displayed. No raw URLs,
// config fragments, commands or pairing folders belong in this dialog.
function previewMessage(name, preview) {
  const unknown = l10n.t("research-unknown");
  const { port, hookPort, queryPorts, previousPort, previousTransport } =
    preview;
  const query = [...queryPorts];
  if (preview.dynamic) query.push(l10n.t("research-dynamic"));
  if (preview.unknown) query.push(unknown);
  const mismatch =
    preview.otherProfile ||
    (hookPort && hookPort !== port) ||
    queryPorts.some((p) => p !== port);
  const previous =
    previousTransport === "stdio"
      ? "stdio"
      : previousPort
        ? "HTTP · 127.0.0.1:" + previousPort
        : "HTTP · " + unknown;
  return [
    name + " · ZoTracer MCP",
    l10n.t("research-target", { port: String(port) }),
    preview.fields.length
      ? l10n.t("research-fields", { fields: preview.fields.join(", ") })
      : l10n.t("research-current"),
    preview.disabled && l10n.t("research-disabled"),
    "",
    l10n.t("research-checked", {
      time: new Date(preview.checkedAt).toLocaleTimeString(l10n.locale()),
    }),
    l10n.t("research-ports", {
      query: query.join(", ") || unknown,
      hook: preview.otherProfile
        ? l10n.t("mcp-other-profile")
        : String(hookPort || unknown),
    }),
    mismatch && l10n.t("research-mismatch"),
    "",
    preview.fields.length > 0 && l10n.t("research-scope"),
    preview.fields.length > 0 && l10n.t("research-apply", { client: name }),
    preview.conflict && l10n.t("research-conflict", { previous }),
  ]
    .filter((line) => typeof line === "string")
    .join("\n")
    .trim();
}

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

  const native = (client) =>
    !!state?.configurable?.includes(client) &&
    typeof service.configure === "function";
  const canConfigure = (client) =>
    native(client) && !busy && enabled() && listening();
  const undoable = (client) =>
    paired(client) && state.undoable?.includes(client);
  // Older services only expose a last call, without a separate activity status.
  const reportsActivity = () => !!state?.diagnostics;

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

  // Never fall back silently to a different setup on error.
  async function run(action, updateRows = true, errorKey = "research-error") {
    if (busy || !state || ui.view !== "connectors") return;
    busy = true;
    let failed = false;
    text("error", "");
    text("feedback", "");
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
      if (failed) text("error", l10n.t(errorKey));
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
  function configure(client, wasPaired) {
    if (!canConfigure(client)) return;
    return run(
      async () => {
        if (!enabled() || !listening() || paired(client) !== wasPaired)
          throw new Error("Pairing changed");
        clearPrompt();
        const name = clientName(client);
        const result = await service.configure(
          client,
          (preview) =>
            ui.view === "connectors" &&
            globalThis.window.confirm(previewMessage(name, preview)),
        );
        if (result !== "cancelled" && ui.view === "connectors")
          text(
            "feedback",
            l10n.t(
              result === "current" ? "research-current" : "research-applied",
              { client: name },
            ),
          );
      },
      true,
      "research-config-error",
    );
  }
  function verify(client) {
    if (!canCopy(client) || !paired(client)) return;
    return run(
      () =>
        copyPrompt(client, clientName(client), () =>
          service.verification(client),
        ),
      false,
    );
  }
  function undo(client) {
    if (busy || !undoable(client)) return;
    return run(
      async () => {
        const name = clientName(client);
        if (
          !undoable(client) ||
          !globalThis.window.confirm(
            l10n.t("research-undo-confirm", { client: name }),
          )
        )
          return;
        clearPrompt();
        await service.undoConfiguration(client);
        text("feedback", l10n.t("research-undone", { client: name }));
      },
      true,
      "research-undo-error",
    );
  }
  function revoke(client) {
    if (!canRevoke(client)) return;
    return run(
      () => {
        if (!paired(client)) return;
        clearPrompt();
        return service.revoke(client);
      },
      true,
      "research-revoke-error",
    );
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
    native,
    canConfigure,
    configure,
    verify,
    undoable,
    undo,
    reportsActivity,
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
