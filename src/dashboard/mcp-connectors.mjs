import l10n from "./l10n.mjs";

const guide = "https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md";
const clients = new Map([
  ["codex", "Codex"],
  ["claude-code", "Claude Code"],
  ["cursor", "Cursor"],
  ["antigravity", "Google Antigravity"],
  ["deepseek-harness", "DeepSeek Harness"],
  ["grok-build", "Grok Build"],
  ["gemini-cli", "Gemini CLI"],
  ["proxy", "MCP"],
]);

export function clientIcon(client) {
  const icon = clients.has(client) || client === "local-api" ? client : "proxy";
  return "chrome://zotracer/content/icons/clients/" + icon + ".svg";
}

export function clientName(client) {
  if (client === "unknown") return l10n.t("filter-agent-unknown");
  if (client === "local-api") return l10n.t("mcp-local-name");
  return client === "proxy"
    ? l10n.t("mcp-proxy")
    : clients.get(client) || "MCP";
}

function localState(info) {
  if (!info.localEnabled) return "mcp-off";
  if (info.localError === "storage") return "mcp-local-storage";
  if (!info.observing || info.localError === "unsupported")
    return "mcp-local-unsupported";
  if (!info.listening || !info.apiEnabled) return "mcp-local-paused";
  return "mcp-local-recording";
}

export function bindConnectors(ui, zotero) {
  const toggle = ui.byId("mcp-enabled"),
    local = ui.byId("mcp-local-enabled"),
    copy = ui.byId("mcp-copy"),
    list = ui.byId("mcp-clients"),
    reload = ui.byId("mcp-refresh");
  const receiver = zotero?.ZoTracer?.Mcp;
  let busy = false,
    revision = 0,
    devices = new Map();
  const message = (key) => ui.text("mcp-feedback", key ? l10n.t(key) : "");
  const open = (client) =>
    zotero.launchURL(guide + (client ? "#" + client : ""));

  function syncLocalState(info) {
    ui.text("mcp-local-state", l10n.t(localState(info)));
  }
  function sync() {
    toggle.checked = !!receiver?.isEnabled();
    toggle.disabled = busy || !receiver;
    copy.disabled = busy || !toggle.checked;
    reload.disabled = busy;
    const info = receiver?.diagnostics?.();
    local.checked = !!info?.localEnabled;
    local.disabled = busy || !info || !receiver?.setLocalEnabled;
    ui.byId("mcp-local").hidden = !info;
    if (!info) return;
    const address = "http://127.0.0.1:" + info.port;
    ui.text(
      "mcp-endpoint",
      l10n.t(info.listening ? "mcp-listening" : "mcp-not-listening", {
        address,
      }),
    );
    ui.text(
      "mcp-api-state",
      l10n.t(info.apiEnabled ? "mcp-api-enabled" : "mcp-api-disabled"),
    );
    syncLocalState(info);
    ui.text("mcp-skill-url", "ZOTERO_LOCAL_BASE_URL=" + address);
    ui.text("mcp-sync-error", info.syncFailed ? l10n.t("mcp-sync-error") : "");
  }
  async function change(action, client) {
    if (busy || !receiver) return;
    busy = true;
    revision++;
    const enabled = action === "local" ? local.checked : toggle.checked;
    sync();
    message("");
    try {
      if (action === "copy") {
        await receiver.copyToken();
        message("feedback-email-copied");
      } else if (action === "toggle") {
        await receiver.setEnabled(enabled);
        message(enabled ? "" : "mcp-disabled");
      } else if (action === "local") {
        await receiver.setLocalEnabled(enabled);
      } else if (action === "connect") {
        await receiver.connect(client);
        message(client === "codex" ? "mcp-review" : "mcp-next");
      } else if (action === "rename") {
        await receiver.updateCodexName();
        message("mcp-renamed");
      } else if (action === "disconnect") {
        const result = await receiver.disconnect(client);
        message(result === "revoked" ? "mcp-revoked" : "mcp-disconnected");
      }
    } catch {
      message("mcp-failed");
    } finally {
      busy = false;
      sync();
      if (action !== "copy" && ui.view === "connectors") await refresh();
    }
  }
  toggle.addEventListener("change", () => change("toggle"));
  local.addEventListener("change", () => change("local"));
  copy.addEventListener("click", () => change("copy"));
  ui.byId("mcp-guide").addEventListener("click", () => open());
  const manual = ui.byId("mcp-manual-links");
  const instructions = new Map();
  for (const client of clients.keys()) {
    const button = ui.node("button", "text-button", clientName(client));
    button.addEventListener("click", () => open(client));
    manual.append(button);
    instructions.set(client, button);
  }
  ui.byId("mcp-history").addEventListener("click", () => {
    ui.selectedClients.clear();
    ui.switchView("activity");
    ui.setActivityType("ai");
  });

  function renderClient(client, time, since, date) {
    const device = devices.get(client);
    const { managed, detected, issue, delivery } = device || {};
    const paired = Math.max(since, device?.since || 0);
    const received = time && time >= paired;
    const failed =
      managed &&
      toggle.checked &&
      delivery?.at >= paired &&
      delivery.at > (time || 0);
    const repair =
      issue === "repair" ||
      (failed && !issue && ["auth", "port", "token"].includes(delivery.error));
    let status = !toggle.checked ? "off" : received ? "received" : "waiting";
    if (device) {
      if (issue === "conflict" || issue === "repair") status = issue;
      else if (issue === "manual")
        status = received && toggle.checked ? "received" : "manual";
      else if (!managed && !detected) status = "missing";
      else if (issue === "node") status = "node";
      else if (!managed) status = "unpaired";
    }
    if (failed && !issue) status = "delivery-error";
    const row = ui.node("tr");
    const name = ui.node("td", "mcp-client", clientName(client));
    if (device && detected)
      name.append(ui.node("small", "", l10n.t("mcp-detected")));
    const action = ui.node("td");
    function button(key, handler, primary = false) {
      const b = ui.node(
        "button",
        primary ? "text-button mcp-primary" : "text-button",
        l10n.t("mcp-" + key),
      );
      b.setAttribute("aria-label", clientName(client) + " · " + b.textContent);
      b.addEventListener("click", handler);
      action.append(b);
    }
    if (detected && (repair || (!managed && !issue)))
      button(repair ? "fix" : "connect", () => change("connect", client), true);
    if (managed && client === "codex" && device.nameUpdate)
      button("rename", () => change("rename", client), !repair);
    if (managed) button("disconnect", () => change("disconnect", client));
    if (detected && issue === "node")
      button("runtime", () =>
        zotero.launchURL("https://nodejs.org/en/download"),
      );
    if (issue === "conflict" || issue === "manual" || !device || !detected)
      button("configure", () => {
        ui.byId("mcp-advanced").open = true;
        instructions.get(client).focus();
      });
    if (
      managed &&
      client === "codex" &&
      status === "waiting" &&
      !device.nameUpdate
    )
      button("trust", () => message("mcp-review"));

    const reason = failed ? l10n.t("mcp-delivery-" + delivery.error) : "";
    const state = ui.node(
      "td",
      "mcp-state mcp-" + status,
      status === "delivery-error" ? reason : l10n.t("mcp-" + status),
    );
    if (failed) {
      const when = date.format(delivery.at);
      const address = delivery.port ? " · 127.0.0.1:" + delivery.port : "";
      if (issue) state.append(ui.node("small", "", reason));
      state.append(ui.node("small", "", when + address));
    }
    row.append(
      name,
      state,
      ui.node("td", "", time ? date.format(time) : "—"),
      action,
    );
    return row;
  }

  let scanning;
  async function refresh(rescan = true) {
    if (busy) return;
    const request = ++revision;
    reload.disabled = true;
    ui.text("mcp-health", "");
    try {
      if (rescan && receiver?.inspectTracking) {
        scanning = receiver.inspectTracking().catch(() => null);
      }
      const [rows, states] = await Promise.all([
        ui.manager.getMcpConnectorStatus(),
        scanning,
      ]);
      if (request !== revision || ui.view !== "connectors") return;
      sync();
      if (states !== undefined)
        devices = new Map((states || []).map((s) => [s.client, s]));
      if (states === null) ui.text("mcp-health", l10n.t("mcp-failed"));
      const last = new Map(rows.map((row) => [row.client, row.lastReceived]));
      const since = receiver?.enabledSince?.() || 0;
      const date = new Intl.DateTimeFormat(l10n.locale(), {
        dateStyle: "medium",
        timeStyle: "medium",
      });
      const time = last.get("local-api");
      ui.text(
        "mcp-local-last",
        l10n.t("mcp-last") + " · " + (time ? date.format(time) : "—"),
      );
      const rank = (id) =>
        id === "proxy" ? 2 : devices.get(id)?.detected ? 0 : 1;
      const order = Array.from(clients.keys()).sort(
        (a, b) => rank(a) - rank(b),
      );
      list.replaceChildren(
        ...order.map((id) => renderClient(id, last.get(id), since, date)),
      );
      if (states !== null) {
        const updated = l10n.t("status-updated", {
          time: new Date().toLocaleTimeString(l10n.locale(), {
            hour: "numeric",
            minute: "2-digit",
          }),
        });
        reload.title = l10n.t("subs-refresh") + " · " + updated;
        reload.setAttribute("aria-label", reload.title);
      }
    } catch {
      if (request !== revision) return;
      list.replaceChildren();
      ui.text("mcp-local-last", "");
      ui.text("mcp-health", l10n.t("mcp-failed"));
    } finally {
      if (request === revision) {
        scanning = undefined;
        reload.disabled = false;
      }
    }
  }
  reload.addEventListener("click", () => refresh());
  const unsubscribe = receiver?.onReceipt?.(() => {
    ui.invalidateActivities?.();
    if (ui.view === "connectors") void refresh(false);
  });
  const stopLocalErrors = receiver?.onLocalErrorChange?.(() => {
    if (ui.view === "connectors") syncLocalState(receiver.diagnostics());
  });
  for (const off of [unsubscribe, stopLocalErrors])
    if (off) globalThis.window?.addEventListener("unload", off, { once: true });
  sync();
  return refresh;
}
