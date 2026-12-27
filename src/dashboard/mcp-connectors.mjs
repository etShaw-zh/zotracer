import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { aiCategoryDefinitions, serviceName } from "./model.mjs";
import { connectorRows } from "./connector-model.mjs";
import {
  bindLocalCopy,
  clientMenus,
  connectorDates,
} from "./connector-controls.mjs";

const guide = "https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md";
// These are tracked actions, independent of the client's connection state.
const allActions = aiCategoryDefinitions.map((category) => category.labelId);
export const serviceActions = new Map([
  ["beaver", allActions.filter((key) => key !== "mcp-fulltext")],
  ["54yyyu", allActions],
  ["cookjohn", allActions],
  ["kujenga", ["mcp-search", "mcp-metadata", "mcp-fulltext"]],
  ["zotseek", ["mcp-search"]],
]);

function renderServices(ui, stats) {
  const dates = connectorDates();
  const number = new Intl.NumberFormat(l10n.locale());
  const history = new Map(stats?.map((row) => [row.service, row]));
  const nodes = [];
  for (const [id, actions] of serviceActions) {
    const row = history.get(id);
    const item = ui.node("li", row ? "has-reports" : "");
    const name = ui.node("strong", "", serviceName(id));
    const count = ui.node(
      "span",
      "mcp-service-count",
      row
        ? l10n.t(
            row.calls === 1
              ? "activity-call-count-one"
              : "activity-call-count-other",
            { count: number.format(row.calls) },
          )
        : stats
          ? l10n.t("mcp-no-reports")
          : "—",
    );
    item.append(name, count);
    if (row?.lastAt) {
      const date = ui.node("span", "mcp-service-date", dates.short(row.lastAt));
      date.title = l10n.t("mcp-last") + " · " + dates.full(row.lastAt);
      date.setAttribute("aria-label", date.title);
      item.append(date);
    }
    item.append(
      ui.node(
        "span",
        "mcp-service-actions",
        actions.map((key) => l10n.t(key)).join(" · "),
      ),
    );
    nodes.push(item);
  }
  ui.byId("mcp-services").replaceChildren(...nodes);
  ui.text(
    "mcp-services-caption",
    l10n.t(stats ? "mcp-services-history" : "mcp-services-error"),
  );
}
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
    list = ui.byId("mcp-clients"),
    missing = ui.byId("mcp-missing-list"),
    expand = ui.byId("mcp-show-missing"),
    reload = ui.byId("mcp-refresh");
  const receiver = zotero?.ZoTracer?.Mcp;
  const coverage = ui.byId("mcp-scope-toggle");
  let expanded = false;
  coverage.addEventListener("click", () => {
    expanded = !expanded;
    coverage.setAttribute("aria-expanded", String(expanded));
    ui.byId("mcp-services").setAttribute("data-expanded", String(expanded));
  });
  const setAddress = bindLocalCopy(ui, zotero);
  const menus = clientMenus(ui);
  let notice;
  let busy = false,
    revision = 0,
    devices = new Map();
  const message = (key, client) => {
    notice = client ? { client, key } : null;
    ui.text("mcp-feedback", key && !client ? l10n.t(key) : "");
  };
  function showMissing(show) {
    missing.hidden = !show;
    expand.setAttribute("aria-expanded", String(show));
  }
  showMissing(false);
  expand.addEventListener("click", () => showMissing(missing.hidden));
  const open = (client) =>
    zotero.launchURL(guide + (client ? "#" + client : ""));

  // Keep the button outside the periodically rebuilt service list so live
  // receipts do not replace a focused button or clear its copy instructions.
  let kujengaResult;
  function syncKujenga(info) {
    const both = local.checked && toggle.checked && !!receiver?.prepareKujenga;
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
    ui.byId("mcp-local-state").className = key;
  }
  function indicator(id, value, on = "mcp-on", off = "mcp-off") {
    ui.text(id, value ? l10n.t(on) : l10n.t(off));
    ui.byId(id).className = value ? "mcp-indicator on" : "mcp-indicator";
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
      } else if (action === "connect") {
        await receiver.connect(client);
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
      if (action !== "copy" && ui.view === "connectors") await refresh();
    }
  }
  toggle.addEventListener("change", () => change("toggle"));
  local.addEventListener("change", () => change("local"));
  curl.addEventListener("change", () => change("curl"));
  kujenga.addEventListener("click", () => change("kujenga"));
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
  function history(client) {
    // Agent history includes tagged local calls, even though only signed
    // MCP reports can change the client's reception state.
    ui.colors.clear();
    ui.activityColorsOpen = false;
    ui.openActivityDetails("ai", client);
  }
  ui.byId("mcp-history").addEventListener("click", () => history());

  function renderClient(
    { client, device, time, status, failed, repair, previous },
    date,
  ) {
    const { managed, detected, issue, delivery } = device || {};
    const row = ui.node("tr");
    const name = ui.node("td", "mcp-client", clientName(client));
    const image = ui.node("img");
    image.setAttribute("src", clientIcon(client));
    image.setAttribute("alt", "");
    name.append(image);
    const action = ui.node("td", "mcp-actions");
    const button = (key, handler, style = "") => {
      const b = ui.node("button", "text-button " + style, l10n.t("mcp-" + key));
      b.type = "button";
      b.setAttribute("aria-label", clientName(client) + " · " + b.textContent);
      b.addEventListener("click", handler);
      return b;
    };
    const reason = failed ? l10n.t("mcp-delivery-" + delivery.error) : "";
    const state = ui.node(
      "td",
      "mcp-state mcp-" + status,
      status === "delivery-error" ? reason : l10n.t("mcp-" + status),
    );
    if (failed) {
      const address = delivery.port ? " · 127.0.0.1:" + delivery.port : "";
      if (issue) state.append(ui.node("small", "", reason));
      state.append(ui.node("small", "", date.full(delivery.at) + address));
    }
    const report = ui.node("td", "mcp-date", date.short(time));
    report.title = date.full(time);
    report.setAttribute("data-label", l10n.t("mcp-last"));
    if (previous || (time && ["unpaired", "missing"].includes(status)))
      report.append(ui.node("small", "", l10n.t("mcp-previous")));

    function feedback(key) {
      const note = ui.node("small", "mcp-note " + key, l10n.t(key));
      note.setAttribute("role", "status");
      state.append(note);
    }
    if (notice?.client === client) feedback(notice.key);

    if (detected && (repair || (!managed && !issue))) {
      const key = repair
        ? "fix"
        : toggle.checked
          ? "connect"
          : "enable-connect";
      action.append(
        button(key, () => change("connect", client), "mcp-primary"),
      );
    }
    if (managed && device.matcherUpdate && !repair)
      action.append(
        button("update-rules", () => change("matcher", client), "mcp-primary"),
      );
    if (
      managed &&
      client === "codex" &&
      device.nameUpdate &&
      !device.matcherUpdate
    )
      action.append(
        button(
          "rename",
          () => change("rename", client),
          repair ? "" : "mcp-primary",
        ),
      );
    if (detected && issue === "node")
      action.append(
        button("runtime", () =>
          zotero.launchURL("https://nodejs.org/en/download"),
        ),
      );
    if (
      issue === "conflict" ||
      issue === "manual" ||
      issue === "hooks-disabled" ||
      !device ||
      !detected
    )
      action.append(
        button("configure", () => {
          ui.byId("mcp-advanced").open = true;
          instructions.get(client).focus();
        }),
      );
    if (
      managed &&
      client === "codex" &&
      status === "waiting" &&
      !device.matcherUpdate &&
      !device.nameUpdate
    )
      action.append(
        button("trust", () => {
          if (notice?.client === client && notice.key === "mcp-review") return;
          message("mcp-review", client);
          feedback("mcp-review");
        }),
      );
    if (client !== "proxy" && (managed || time))
      action.append(button("activity", () => history(client), "mcp-activity"));
    if (managed)
      action.append(
        menus.create(
          client,
          clientName(client),
          button("disconnect", () => change("disconnect", client)),
        ),
      );
    row.append(name, state, report, action);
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
    ui.byId("mcp-count").title = current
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
      (model.missing ? hidden : visible).push(renderClient(model, date));
      if (model.missing && notice?.client === model.client) showMissing(true);
    }
    menus.close();
    list.replaceChildren(...visible);
    missing.replaceChildren(...hidden);
    expand.hidden = ui.byId("mcp-missing-row").hidden = !hidden.length;
    ui.text("mcp-missing-count", String(hidden.length));
    if (!hidden.length) showMissing(false);
  }

  function clearClients() {
    menus.close();
    list.replaceChildren();
    missing.replaceChildren();
    expand.hidden = ui.byId("mcp-missing-row").hidden = true;
    showMissing(false);
    ui.text("mcp-count", "—");
    ui.byId("mcp-count").title = "";
    ui.text("mcp-health", l10n.t("mcp-failed"));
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
      const [rows, states, stats] = await Promise.all([
        ui.manager.getMcpConnectorStatus(),
        scanning,
        ui.manager.getMcpServiceStats?.().catch(() => null),
      ]);
      if (request !== revision || ui.view !== "connectors") return;
      if (states !== undefined)
        devices = states && new Map(states.map((s) => [s.client, s]));
      sync();
      renderRows(rows);
      renderServices(ui, stats);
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
      clearClients();
      renderServices(ui, null);
      ui.byId("mcp-local-last").title = "";
      ui.text("mcp-local-last", "");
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
