import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { bindServiceTracking } from "./mcp-services.mjs";
import { connectorRows } from "./connector-model.mjs";
import { bindResearch } from "./research-connectors.mjs";
import {
  bindLocalCopy,
  bindPromptCopy,
  clientList,
  clientMenus,
  connectorDates,
} from "./connector-controls.mjs";

const guide = "https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md";

const clients = new Map([
  ["codex", "Codex"],
  ["claude-code", "Claude Code"],
  ["cursor", "Cursor"],
  ["antigravity", "Google Antigravity"],
  ["deepseek-harness", "DeepSeek Harness"],
  ["grok-build", "Grok Build"],
  ["gemini-cli", "Gemini CLI"],
  ["minimax-code", "MiniMax Code"],
  ["workbuddy", "WorkBuddy"],
  ["trae", "TRAE AI"],
  ["proxy", "MCP"],
]);

// MCP transport and local API icons do not identify an agent.
export const agentClients = [...clients.keys()].filter((id) => id !== "proxy");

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
    curl = ui.byId("mcp-curl-enabled"),
    kujenga = ui.byId("mcp-kujenga-copy"),
    copy = ui.byId("mcp-copy"),
    reload = ui.byId("mcp-refresh");
  const receiver = zotero?.ZoTracer?.Mcp;
  const external = clientList(ui, "mcp", "mcp-clients");
  const agents = clientList(ui, "research", "research-agents");
  const agentButtons = new Map();
  const openDiagnostics = new Set();
  const services = bindServiceTracking(ui, receiver, (id) => {
    if (id === "kujenga") syncKujenga(receiver.diagnostics?.());
  });
  const setAddress = bindLocalCopy(ui, zotero);
  const { copy: copyPrompt, clear: clearPrompt } = bindPromptCopy(ui, zotero);
  const research = bindResearch(ui, zotero, {
    clients: agentClients,
    clientName,
    copyPrompt,
    clearPrompt,
    refresh,
    syncRows: syncAgentButtons,
  });
  const menus = clientMenus(ui);
  let notice;
  let busy = false,
    revision = 0,
    devices = new Map();
  const message = (key, client) => {
    notice = client ? { client, key } : null;
    ui.text("mcp-feedback", key && !client ? l10n.t(key) : "");
  };
  const open = (client) =>
    zotero.launchURL(guide + (client ? "#" + client : ""));

  let kujengaResult;
  function syncKujenga(info) {
    const both =
      local.checked &&
      toggle.checked &&
      !!receiver?.prepareKujenga &&
      receiver.isServiceEnabled?.("kujenga") !== false;
    ui.byId("mcp-kujenga").hidden = !both;
    const codex = devices?.get("codex");
    const paired = codex?.managed && !codex.issue && !codex.matcherUpdate;
    const ready = both && paired && localState(info) === "mcp-local-recording";
    kujenga.disabled = busy || !ready;
    if (!ready) kujengaResult = undefined;
    if (!both) return;
    const key = !paired
      ? "mcp-kujenga-pair"
      : !ready
        ? localState(info)
        : kujengaResult || "mcp-kujenga-info";
    const status = ui.byId("mcp-kujenga-info");
    status.className = key;
    const label = l10n.t(key);
    if (status.textContent !== label) status.textContent = label;
  }
  function syncLocalState(info) {
    syncKujenga(info);
    const key = localState(info);
    ui.text("mcp-local-state", l10n.t(key));
    ui.byId("mcp-local-state").className = "mcp-summary-state " + key;
  }
  function indicator(id, value, on = "mcp-on", off = "mcp-off") {
    ui.text(id, value ? l10n.t(on) : l10n.t(off));
    ui.byId(id).className = value ? "mcp-indicator on" : "mcp-indicator";
  }
  function sync() {
    research.sync();
    toggle.checked = !!receiver?.isEnabled();
    toggle.disabled = busy || !receiver;
    services.sync(toggle.checked, busy);
    copy.disabled = busy || !toggle.checked;
    reload.disabled = busy;
    const info = receiver?.diagnostics?.();
    local.checked = !!info?.localEnabled;
    local.disabled = busy || !info || !receiver?.setLocalEnabled;
    ui.byId("mcp-local").hidden = !info;
    ui.byId("mcp-curl").hidden = !info?.curlSupported;
    curl.checked = !!info?.curlEnabled;
    curl.disabled =
      busy ||
      !info?.curlSupported ||
      !local.checked ||
      !receiver?.setCurlEnabled;
    indicator("mcp-receiving", toggle.checked);
    ui.byId("mcp-curl-info").hidden = !info?.curlSupported;
    if (!info) return syncKujenga(info);
    indicator(
      "mcp-listening",
      info.listening,
      "mcp-listening-short",
      "mcp-stopped",
    );
    indicator("mcp-api-enabled", info.apiEnabled);
    ui.text("mcp-address", "127.0.0.1:" + info.port);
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
    setAddress(address);
    ui.byId("mcp-listening").title = ui.byId("mcp-endpoint").textContent;
    ui.byId("mcp-api-enabled").title = ui.byId("mcp-api-state").textContent;
    ui.text("mcp-sync-error", info.syncFailed ? l10n.t("mcp-sync-error") : "");
  }
  async function change(action, client) {
    if (busy || !receiver || (action === "kujenga" && kujenga.disabled)) return;
    menus.close();
    busy = true;
    revision++;
    const enabled = { toggle, local, curl }[action]?.checked;
    if (action === "kujenga") kujengaResult = undefined;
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
      } else if (action === "curl") {
        await receiver.setCurlEnabled(enabled);
      } else if (action === "kujenga") {
        const config = await receiver.prepareKujenga();
        if (ui.view !== "connectors") return;
        const copied =
          config &&
          (await copyTextToClipboard(config, zotero, globalThis.window));
        kujengaResult = copied ? "mcp-kujenga-copied" : "mcp-kujenga-failed";
      } else if (action === "connect" || action === "switch-profile") {
        if (action === "switch-profile") await receiver.switchProfile(client);
        else await receiver.connect(client);
        message(client === "codex" ? "mcp-review" : "mcp-next", client);
      } else if (action === "rename") {
        await receiver.updateCodexName();
        message("mcp-renamed", client);
      } else if (action === "matcher") {
        await receiver.updateMatcher(client);
        message("mcp-rules-updated", client);
      } else if (action === "disconnect") {
        const result = await receiver.disconnect(client);
        message(
          result === "revoked" ? "mcp-revoked" : "mcp-disconnected",
          client,
        );
      }
    } catch {
      if (action === "kujenga") kujengaResult = "mcp-kujenga-failed";
      else message("mcp-failed", client);
    } finally {
      busy = false;
      sync();
      if (action !== "copy" && ui.view === "connectors") {
        await refresh();
        if (client && notice?.client === client) external.select(client);
      }
    }
  }
  toggle.addEventListener("change", () => change("toggle"));
  local.addEventListener("change", () => change("local"));
  curl.addEventListener("change", () => change("curl"));
  kujenga.addEventListener("click", () => change("kujenga"));
  copy.addEventListener("click", () => change("copy"));
  ui.byId("mcp-guide").addEventListener("click", () => open());
  const manual = ui.byId("mcp-manual-links");
  for (const client of clients.keys()) {
    const button = ui.node("button", "text-button", clientName(client));
    button.addEventListener("click", () => open(client));
    manual.append(button);
  }
  function history(client) {
    // History includes the built-in service and tagged local calls. Only
    // third-party reports can change third-party connection status.
    ui.colors.clear();
    ui.activityColorsOpen = false;
    ui.openActivityDetails("mcp_calls", client);
  }
  ui.byId("mcp-history").addEventListener("click", () => history());

  function clientEntry(client, row, tone) {
    const [, state, last] = row.children;
    return {
      client,
      row,
      tone,
      name: clientName(client),
      icon: clientIcon(client),
      status: state.textContent,
      detail: last.title || last.textContent,
    };
  }

  function clientButton(client, key, handler, style = "") {
    const b = ui.node("button", "text-button " + style, l10n.t(key));
    b.type = "button";
    b.setAttribute("aria-label", clientName(client) + " · " + b.textContent);
    b.addEventListener("click", handler);
    return b;
  }

  function syncAgentButtons() {
    for (const [
      client,
      { prompt, revoke, manual, verify, undo },
    ] of agentButtons) {
      prompt.disabled = manual
        ? !research.canConfigure(client)
        : !research.canCopy(client);
      if (manual) manual.disabled = !research.canCopy(client);
      if (verify) verify.disabled = !research.canCopy(client);
      if (undo) undo.disabled = !research.canRevoke(client);
      if (revoke) revoke.disabled = !research.canRevoke(client);
    }
  }

  function showTracking(client) {
    const row = external.select(client) || ui.byId("mcp-third-party");
    row.scrollIntoView?.({ block: "center" });
    row.focus?.({ preventScroll: true });
  }

  // Pairing and built-in activity belong to the agent, regardless of whether
  // a third-party hook exists or points to a different Zotero profile.
  function renderAgent(client, date) {
    const row = ui.node("div", "mcp-detail");
    const paired = research.paired(client);
    const time = research.last(client);
    const diagnostics = research.diagnostics(client);
    const builtin = ui.node(
      "span",
      paired ? "mcp-builtin is-paired" : "mcp-builtin",
      research.pairingLabel(client),
    );
    builtin.setAttribute("data-label", l10n.t("research-builtin-column"));
    const last = ui.node(
      "span",
      "mcp-date",
      time
        ? date.short(time)
        : diagnostics
          ? l10n.t("research-unrecorded")
          : !paired
            ? "—"
            : l10n.t(
                !research.active(client) || !research.tracking()
                  ? "research-no-calls"
                  : "research-waiting",
              ),
    );
    last.title = date.full(time);
    last.setAttribute(
      "data-label",
      l10n.t(diagnostics ? "research-recorded" : "research-last"),
    );

    const button = (key, handler, style) =>
      clientButton(client, key, handler, style);
    const native = research.native(client);
    const prompt = button(
      native
        ? "research-preview"
        : paired
          ? "mcp-copy-prompt"
          : "research-pair",
      () =>
        native
          ? research.configure(client, paired)
          : research.copy(client, paired),
      native && paired ? "" : "mcp-primary mcp-prompt",
    );
    if (!native) prompt.append(ui.icon("copy"));
    prompt.title = !research.enabled()
      ? l10n.t("research-enable-hint")
      : !research.listening()
        ? l10n.t("mcp-stopped")
        : "ZoTracer MCP · " + prompt.textContent;

    const more = [
      button("mcp-activity", () => history(client), "mcp-activity"),
    ];
    let manual, verify, undo;
    if (native) {
      manual = button("research-manual", () => research.copy(client, paired));
      more.push(manual);
      if (paired) {
        verify = button(
          "research-verify",
          () => research.verify(client),
          "mcp-primary mcp-prompt",
        );
        verify.append(ui.icon("copy"));
      }
      if (research.undoable(client)) {
        undo = button("research-undo", () => research.undo(client));
        more.push(undo);
      }
    }
    const device = devices?.get(client);
    if (
      device?.detected &&
      !device.managed &&
      !device.issue &&
      receiver?.connect
    ) {
      more.push(
        button("mcp-external-connect", async () => {
          if (busy || devices?.get(client) !== device) return;
          await change("connect", client);
          if (ui.view === "connectors") showTracking(client);
        }),
      );
    }
    more.push(
      button("mcp-external-manage", () => showTracking(client)),
      button("mcp-copy-external", () => copyPrompt(client, clientName(client))),
      button("mcp-configure", () => open(client)),
    );
    let revoke;
    if (paired) {
      revoke = button(
        "research-revoke",
        () => research.revoke(client),
        "mcp-revoke",
      );
      more.push(revoke);
    }
    agentButtons.set(client, { prompt, revoke, manual, verify, undo });
    const action = ui.node("div", "mcp-actions");
    action.append(prompt);
    if (verify) action.append(verify);
    action.append(
      menus.create("research-" + client, clientName(client), ...more),
    );
    row.append(
      ui.node("strong", "mcp-client", clientName(client)),
      builtin,
      last,
      action,
    );
    if (diagnostics) {
      const panel = ui.node("details", "mcp-connection-stages");
      panel.open = openDiagnostics.has(client);
      panel.append(ui.node("summary", "", l10n.t("mcp-feature-diagnostics")));
      panel.addEventListener("toggle", () => {
        if (panel.isConnected === false) return;
        if (panel.open) openDiagnostics.add(client);
        else openDiagnostics.delete(client);
      });
      for (const [key, label] of [
        ["authenticatedAt", "research-authenticated"],
        ["listedAt", "research-listed"],
        ["calledAt", "research-called"],
      ]) {
        const at = diagnostics[key];
        const item = ui.node(
          "span",
          "",
          l10n.t(label) + " · " + date.short(at),
        );
        item.title = date.full(at);
        panel.append(item);
      }
      panel.append(ui.node("small", "", l10n.t("research-stages")));
      row.append(panel);
    }
    return clientEntry(client, row, paired ? "active" : "idle");
  }

  function renderAgents() {
    menus.close();
    agentButtons.clear();
    ui.byId("research-agents-card").hidden = !research.available();
    const visible = [],
      hidden = [];
    if (research.available()) {
      const date = connectorDates();
      const sorted = [...agentClients].sort(
        (a, b) =>
          Number(research.paired(b)) - Number(research.paired(a)) ||
          (research.last(b) || 0) - (research.last(a) || 0),
      );
      for (const client of sorted) {
        const device = devices?.get(client);
        const missing =
          device && !device.detected && !device.managed && !device.issue;
        (missing && !research.paired(client) ? hidden : visible).push(
          renderAgent(client, date),
        );
      }
    }
    agents.replace(visible, hidden);
    syncAgentButtons();
  }

  function renderClient(
    { client, device, time, status, failed, repair, previous },
    date,
  ) {
    const { detected, issue, delivery } = device || {};
    const otherProfile = issue === "other-profile";
    const managed = device?.managed && !otherProfile;
    const row = ui.node("div", "mcp-detail");
    row.setAttribute("tabindex", "-1");
    const action = ui.node("div", "mcp-actions");
    const button = (key, handler, style) =>
      clientButton(client, "mcp-" + key, handler, style);
    const reason = failed ? l10n.t("mcp-delivery-" + delivery.error) : "";
    const state = ui.node(
      "span",
      "mcp-state mcp-" + status,
      status === "delivery-error" ? reason : l10n.t("mcp-" + status),
    );
    state.setAttribute("data-label", l10n.t("mcp-state"));
    if (failed) {
      const address = delivery.port ? " · 127.0.0.1:" + delivery.port : "";
      if (issue) state.append(ui.node("small", "", reason));
      state.append(ui.node("small", "", date.full(delivery.at) + address));
    }
    if (managed && !failed && delivery?.at >= device.since) {
      const reason = l10n.t("mcp-delivery-" + delivery.error);
      const address = delivery.port ? " · 127.0.0.1:" + delivery.port : "";
      state.append(
        ui.node(
          "small",
          "",
          l10n.t("mcp-past-failure", { reason }) +
            " · " +
            date.full(delivery.at) +
            address,
        ),
      );
    }
    if (managed && device.skip?.at >= device.since) {
      state.append(
        ui.node(
          "small",
          "",
          l10n.t("mcp-skip-" + device.skip.reason) +
            " · " +
            date.full(device.skip.at),
        ),
      );
    }
    const report = ui.node("span", "mcp-date", date.short(time));
    report.title = date.full(time);
    report.setAttribute("data-label", l10n.t("mcp-external-last"));
    if (previous || (time && ["unpaired", "missing"].includes(status)))
      report.append(ui.node("small", "", l10n.t("mcp-previous")));

    function feedback(key) {
      const note = ui.node("small", "mcp-note " + key, l10n.t(key));
      note.setAttribute("role", "status");
      state.append(note);
    }
    if (notice?.client === client) feedback(notice.key);

    const more = [];
    // Leave one contextual shortcut beside the prompt. Less frequent
    // management actions stay available through the row's disclosure.
    let shortcut;
    if (detected && (repair || (!managed && !issue))) {
      const key = repair
        ? "fix"
        : toggle.checked
          ? "connect"
          : "enable-connect";
      shortcut = button(key, () => change("connect", client));
    }
    if (managed && device.matcherUpdate && !repair)
      shortcut = button("update-rules", () => change("matcher", client));
    if (
      managed &&
      client === "codex" &&
      device.nameUpdate &&
      !device.matcherUpdate
    )
      more.push(button("rename", () => change("rename", client)));
    if (detected && issue === "node")
      more.push(
        button("runtime", () =>
          zotero.launchURL("https://nodejs.org/en/download"),
        ),
      );
    const setup = button("configure", () => open(client));
    row.append(
      ui.node("strong", "mcp-client", clientName(client)),
      state,
      report,
      action,
    );
    if (client === "proxy") {
      action.append(setup);
      return row;
    }
    if (
      managed &&
      client === "codex" &&
      status === "waiting" &&
      !device.matcherUpdate &&
      !device.nameUpdate
    )
      shortcut = button("trust", () => {
        if (notice?.client === client && notice.key === "mcp-review") return;
        message("mcp-review", client);
        feedback("mcp-review");
      });
    if (issue === "hooks-disabled") shortcut = setup;
    if (otherProfile) {
      const win = globalThis.window;
      shortcut =
        detected && receiver?.switchProfile && win?.confirm
          ? button("switch-profile", () => {
              if (busy || devices?.get(client) !== device) return;
              if (
                win.confirm(
                  l10n.t("mcp-switch-confirm", { client: clientName(client) }),
                )
              )
                return change("switch-profile", client);
            })
          : setup;
    }
    if (managed || time) {
      const view = button("activity", () => history(client), "mcp-activity");
      if (shortcut || !time) more.push(view);
      else shortcut = view;
    }
    if (shortcut) action.append(shortcut);
    const prompt = button(
      "copy-tracking",
      () => copyPrompt(client, clientName(client)),
      "mcp-primary mcp-prompt",
    );
    prompt.append(ui.icon("copy"));
    action.append(prompt);
    if (shortcut !== setup) more.push(setup);
    if (managed) {
      const disconnect = button("disconnect", () =>
        change("disconnect", client),
      );
      disconnect.title = l10n.t("mcp-external-disconnect");
      disconnect.setAttribute(
        "aria-label",
        clientName(client) + " · " + disconnect.title,
      );
      more.push(disconnect);
    }
    action.append(menus.create(client, clientName(client), ...more));
    return row;
  }

  function renderRows(rows) {
    const last = new Map(rows.map((row) => [row.client, row.lastReceived]));
    const date = connectorDates();
    const time = last.get("local-api");
    ui.text(
      "mcp-local-last",
      l10n.t("mcp-local-last") + " · " + date.short(time),
    );
    ui.byId("mcp-local-last").title = date.full(time);

    // A failed inspection loses the per-client pairing boundary. Do not use
    // historical timestamps as proof of a current connection in that case.
    if (!devices) {
      clearClients();
      return;
    }
    const clientsByStatus = connectorRows({
      clients: [...clients.keys()],
      devices,
      last,
      since: receiver?.enabledSince?.() || 0,
      enabled: toggle.checked,
    });
    const current = clientsByStatus.filter(
      (row) => row.status === "received" && row.client !== "proxy",
    );
    ui.text("mcp-count", String(current.length));
    ui.text(
      "mcp-reported",
      toggle.checked
        ? l10n.t("mcp-reported-count", { count: current.length })
        : l10n.t("mcp-off"),
    );
    ui.byId("mcp-reported").title = current
      .map((row) => clientName(row.client))
      .join(", ");
    if (
      notice &&
      ["mcp-review", "mcp-next"].includes(notice.key) &&
      current.some((row) => row.client === notice.client)
    )
      notice = null;

    const visible = [],
      hidden = [];
    for (const model of clientsByStatus) {
      const row = renderClient(model, date);
      const warn =
        model.failed ||
        model.repair ||
        ["conflict", "hooks-disabled", "node", "other-profile"].includes(
          model.status,
        );
      const tone = warn
        ? "warning"
        : model.status === "received"
          ? "active"
          : "idle";
      (model.missing ? hidden : visible).push(
        clientEntry(model.client, row, tone),
      );
    }
    external.replace(visible, hidden);
  }

  function clearClients() {
    menus.close();
    external.replace([], []);
    ui.text("mcp-reported", "—");
    ui.text("mcp-count", "—");
    ui.byId("mcp-reported").title = "";
    ui.text("mcp-health", l10n.t("mcp-failed"));
  }

  let scanning;
  async function refresh(rescan = true) {
    if (busy) return;
    const request = ++revision;
    reload.disabled = true;
    ui.text("mcp-health", "");
    const inventory = rescan ? services.inspect() : undefined;
    try {
      if (rescan && receiver?.inspectTracking) {
        scanning = receiver.inspectTracking().catch(() => null);
      }
      const [rows, states, stats] = await Promise.all([
        ui.manager.getMcpConnectorStatus(),
        scanning,
        ui.manager
          .getMcpServiceStats?.({ includeLocal: true })
          .catch(() => null),
      ]);
      if (request !== revision || ui.view !== "connectors") return;
      if (states !== undefined)
        devices = states && new Map(states.map((s) => [s.client, s]));
      sync();
      renderAgents();
      renderRows(rows);
      services.history(stats);
      if (devices) {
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
      devices = null;
      sync();
      renderAgents();
      clearClients();
      services.history(null);
      ui.byId("mcp-local-last").title = "";
      ui.text("mcp-local-last", "");
    } finally {
      await inventory;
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
