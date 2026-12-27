import l10n from "./l10n.mjs";
import { serviceName } from "./model.mjs";
import { connectorDates } from "./connector-controls.mjs";
import { features } from "./connector-features.mjs";
import { featureList } from "./connector-feature-list.mjs";

// Keep the switches mounted when a live receipt refreshes the counts. These
// preferences filter third-party deliveries, never the agent's MCP access.
export function bindServiceTracking(ui, receiver, afterChange) {
  const rows = new Map();
  const histories = new Map([["zotracer", ui.byId("research-history")]]);
  const dates = connectorDates();
  const number = new Intl.NumberFormat(l10n.locale());
  let scan = 0;
  let receiving = false,
    busy = false;

  for (const id of Object.keys(features)) {
    const { button, panel } = featureList(ui, id);
    if (id === "zotracer" || id === "local") {
      const summary = ui.byId(
        id === "local" ? "mcp-local-actions" : "research-actions",
      );
      if (id === "local") {
        const history = ui.node("span", "mcp-history-info");
        histories.set("local-api", history);
        summary.append(history);
      }
      summary.append(button, panel);
      continue;
    }
    const name = serviceName(id);
    const item = ui.node("li", "mcp-controls");
    item.id = "mcp-service-" + id;
    const label = ui.node("label");
    const input = ui.node("input");
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.setAttribute(
      "aria-label",
      l10n.t("mcp-service-tracking", { service: name }),
    );
    const installation = ui.node("span", "mcp-service-installation");
    installation.id = item.id + "-installation";
    input.setAttribute(
      "aria-describedby",
      [installation.id, button.id, "mcp-shared-tracking"].join(" "),
    );
    label.append(input, ui.node("strong", "", name));
    const state = ui.node("span", "mcp-service-state");
    state.setAttribute("role", "status");
    const history = ui.node("span", "mcp-history-info");
    histories.set(id, history);
    item.append(label, installation, state, history, button, panel);
    const row = {
      item,
      input,
      state,
      installation,
      status: "unknown",
      pending: false,
      failed: false,
    };
    rows.set(id, row);
    input.addEventListener("change", async () => {
      if (
        input.disabled ||
        row.pending ||
        ui.view !== "connectors" ||
        !receiver?.isEnabled()
      ) {
        sync(receiving, busy);
        return;
      }
      row.failed = false;
      row.pending = true;
      input.disabled = true;
      try {
        await receiver.setServiceEnabled(id, input.checked);
      } catch {
        row.failed = true;
      } finally {
        row.pending = false;
        // Re-read the saved value even if writing a preference failed.
        sync(!!receiver?.isEnabled(), busy);
        afterChange(id);
      }
    });
  }
  ui.byId("mcp-services").replaceChildren(
    ...Array.from(rows.values(), (row) => row.item),
  );

  // A live receipt refreshes history only. A new inventory supersedes an
  // older one even if their add-on or filesystem lookups finish out of order.
  async function inspect() {
    const request = ++scan;
    for (const row of rows.values()) row.status = "checking";
    sync(receiving, busy);
    let result;
    try {
      result = await receiver?.inspectServices?.();
    } catch {
      // A failed inventory never disables tracking or exposes local paths.
    }
    if (request !== scan || ui.view !== "connectors") return;
    for (const [id, row] of rows) {
      const status = result?.[id];
      row.status = ["installed", "disabled", "undetected"].includes(status)
        ? status
        : "unknown";
    }
    sync(receiving, busy);
  }

  function sync(enabled, locked) {
    receiving = enabled;
    busy = locked;
    let active = 0,
      total = 0,
      checking = false,
      known = false;
    for (const [id, row] of rows) {
      const { input, state, installation, status } = row;
      const saved = receiver?.isServiceEnabled?.(id);
      if (status === "checking") checking = true;
      else if (status !== "unknown") known = true;
      if (status === "installed" || status === "disabled") total++;
      if (enabled && saved === true && status === "installed") active++;
      installation.setAttribute("data-installation", status);
      const label = l10n.t("mcp-service-" + status);
      if (installation.textContent !== label) installation.textContent = label;
      if (!row.pending) input.checked = saved ?? true;
      input.disabled =
        !enabled ||
        locked ||
        row.pending ||
        !receiver?.setServiceEnabled ||
        !receiver?.isServiceEnabled;
      const message = row.failed
        ? l10n.t("mcp-service-failed", { service: serviceName(id) })
        : enabled && saved === false
          ? l10n.t("mcp-service-paused")
          : "";
      state.hidden = !message;
      state.setAttribute("data-error", String(row.failed));
      if (state.textContent !== message) state.textContent = message;
    }
    ui.text(
      "mcp-services-count",
      checking
        ? l10n.t("mcp-service-checking")
        : known
          ? l10n.t("mcp-service-active-count", { active, total })
          : l10n.t("mcp-service-unknown"),
    );
    ui.byId("mcp-service-master-off").hidden = enabled;
  }

  function history(stats) {
    const reports = new Map(stats?.map((row) => [row.service, row]));
    for (const [id, holder] of histories) {
      const row = reports.get(id);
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
      holder.replaceChildren(count);
      if (row) {
        const auxiliary = row.auxiliary ?? 0;
        const breakdown = l10n.t("mcp-feature-history", {
          research: number.format(row.calls - auxiliary),
          auxiliary: number.format(auxiliary),
        });
        count.title = breakdown;
        holder.append(
          ui.node(
            "span",
            auxiliary ? "mcp-service-split" : "visually-hidden",
            breakdown,
          ),
        );
      }
      // The local API card already shows the latest request next to its switch.
      if (id !== "local-api" && row?.lastAt) {
        const date = ui.node(
          "span",
          "mcp-service-date",
          dates.short(row.lastAt),
        );
        date.title = l10n.t("mcp-last") + " · " + dates.full(row.lastAt);
        date.setAttribute("aria-label", date.title);
        holder.append(date);
      }
    }
    ui.text("mcp-services-caption", stats ? "" : l10n.t("mcp-services-error"));
  }
  return { inspect, sync, history };
}
