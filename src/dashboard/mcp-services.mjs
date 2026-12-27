import l10n from "./l10n.mjs";
import { aiCategoryDefinitions, serviceName } from "./model.mjs";
import { connectorDates } from "./connector-controls.mjs";

// These are tracked actions, independent of the client's connection state.
const allActions = aiCategoryDefinitions.map((category) => category.labelId);
export const serviceActions = new Map([
  ["zotracer", allActions.filter((key) => key !== "mcp-pages")],
  ["beaver", allActions.filter((key) => key !== "mcp-fulltext")],
  ["54yyyu", allActions],
  ["cookjohn", allActions],
  ["kujenga", ["mcp-search", "mcp-metadata", "mcp-fulltext"]],
  ["zotseek", ["mcp-search"]],
]);

function capabilities(actions) {
  return [l10n.t("mcp-recordable"), ...actions.map((key) => l10n.t(key))].join(
    " · ",
  );
}

// Keep the switches mounted when a live receipt refreshes the counts. These
// preferences filter third-party deliveries, never the agent's MCP access.
export function bindServiceTracking(ui, receiver, afterChange) {
  const rows = new Map();
  const histories = new Map([["zotracer", ui.byId("research-history")]]);
  const dates = connectorDates();
  const number = new Intl.NumberFormat(l10n.locale());
  let receiving = false,
    busy = false;

  ui.text("research-actions", capabilities(serviceActions.get("zotracer")));
  ui.text(
    "mcp-local-actions",
    capabilities(["mcp-search", "mcp-metadata", "mcp-fulltext", "mcp-write"]),
  );

  for (const [id, actions] of serviceActions) {
    if (id === "zotracer") continue;
    const name = serviceName(id);
    const item = ui.node("li", "mcp-controls");
    item.id = "mcp-service-" + id;
    const label = ui.node("label");
    const input = ui.node("input");
    const scope = ui.node("span", "mcp-service-actions", capabilities(actions));
    scope.id = item.id + "-scope";
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.setAttribute(
      "aria-label",
      l10n.t("mcp-service-tracking", { service: name }),
    );
    input.setAttribute("aria-describedby", scope.id + " mcp-shared-tracking");
    label.append(input, ui.node("strong", "", name));
    const state = ui.node("span", "mcp-service-state");
    state.setAttribute("role", "status");
    const history = ui.node("span", "mcp-history-info");
    histories.set(id, history);
    item.append(label, state, history, scope);
    const row = { item, input, state, pending: false, failed: false };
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

  function sync(enabled, locked) {
    receiving = enabled;
    busy = locked;
    let active = 0;
    for (const [id, row] of rows) {
      const { input, state } = row;
      const saved = receiver?.isServiceEnabled?.(id) ?? true;
      if (saved) active++;
      if (!row.pending) input.checked = saved;
      input.disabled =
        !enabled ||
        locked ||
        row.pending ||
        !receiver?.setServiceEnabled ||
        !receiver?.isServiceEnabled;
      const message = row.failed
        ? l10n.t("mcp-service-failed", { service: serviceName(id) })
        : enabled && !saved
          ? l10n.t("mcp-service-paused")
          : "";
      state.hidden = !message;
      state.setAttribute("data-error", String(row.failed));
      if (state.textContent !== message) state.textContent = message;
    }
    const total = rows.size;
    ui.text(
      "mcp-services-count",
      enabled && active < total
        ? l10n.t("mcp-service-active-count", { active, total })
        : l10n.t("mcp-service-count", { count: total }),
    );
    ui.text(
      "mcp-shared-tracking",
      l10n.t(enabled ? "mcp-shared-tracking" : "mcp-service-master-off"),
    );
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
      if (row?.lastAt) {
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
    ui.text(
      "mcp-services-caption",
      l10n.t(stats ? "mcp-services-history" : "mcp-services-error"),
    );
  }
  return { sync, history };
}
