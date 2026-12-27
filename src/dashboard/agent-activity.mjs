import l10n from "./l10n.mjs";
import { clientIcon, clientName } from "./mcp-connectors.mjs";

// Keep a source's color stable as the date range and rank change.
const colors = new Map([
  ["codex", "#119a77"],
  ["antigravity", "#4d8ee6"],
  ["deepseek-harness", "#9376d9"],
  ["claude-code", "#dc7956"],
  ["cursor", "#57738d"],
  ["gemini-cli", "#27a8b8"],
  ["grok-build", "#d5a03a"],
  ["minimax-code", "#d95483"],
  ["workbuddy", "#5d64cf"],
  ["trae", "#6bae50"],
]);

export function renderAgentChart(ui, { total, sources }) {
  const chart = ui.byId("agent-chart");
  chart.replaceChildren();
  if (!total) {
    chart.append(ui.node("p", "agent-empty", l10n.t("agents-empty")));
    return;
  }
  const percent = new Intl.NumberFormat(l10n.locale(), {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const ring = ui.node("div", "agent-ring");
  const center = ui.node("div", "agent-center");
  center.append(
    ui.node("strong", "", ui.compact(total)),
    ui.node("span", "", l10n.t("ai-usage-calls")),
  );
  ring.title = l10n.t("ai-usage-calls") + " · " + ui.number(total);
  ring.append(center);

  const list = ui.node("div", "agent-list");
  const header = ui.node("div", "agent-row agent-columns");
  const labels = [
    "filter-clients-label",
    "agents-top-action",
    "table-articles",
    "ai-usage-calls",
    "ranking-col-share",
  ].map((id) => l10n.t(id));
  for (const label of labels) header.append(ui.node("span", "", label));
  list.append(header);
  const stops = [];
  let offset = 0;
  for (const {
    client,
    calls,
    articles,
    actions,
    routes,
    services = [],
  } of sources) {
    const color = colors.get(client) || "#98a69f";
    const start = (offset / total) * 100;
    offset += calls;
    const end = (offset / total) * 100;
    // Thin dividers never consume an entire segment, even for a single call.
    const gap = sources.length === 1 ? 0 : Math.min(0.45, (end - start) / 8);
    stops.push(color + " " + start + "% " + (end - gap) + "%");
    if (gap) stops.push("var(--surface) " + (end - gap) + "% " + end + "%");

    const row = ui.node("button", "agent-row");
    row.type = "button";
    row.dataset.client = client;
    row.style.setProperty("--agent-color", color);
    const name = clientName(client);
    const identity = ui.node("span", "agent-name");
    if (client !== "unknown") {
      const image = ui.node("img");
      image.setAttribute("src", clientIcon(client));
      image.setAttribute("alt", "");
      identity.append(image);
    }
    identity.append(ui.node("span", "", name));
    const share =
      calls / total < 0.0005
        ? "<" + percent.format(0.001)
        : percent.format(calls / total);
    const top =
      actions
        .filter((a) => a.count === actions[0].count)
        .map((a) => l10n.t(a.labelId))
        .join(" · ") || "—";
    row.append(
      identity,
      ui.node("span", "agent-action", top),
      ui.node("span", "", ui.number(articles)),
      ui.node("strong", "", ui.number(calls)),
      ui.node("span", "agent-share", share),
    );
    const channels = services.map(
      ([name, count]) => name + " · " + ui.number(count),
    );
    if (routes) {
      for (const [count, label] of [
        [routes.local, "mcp-local-name"],
        [routes.proxy, "mcp-proxy"],
        [routes.missing, "agents-missing-source"],
      ]) {
        if (count) channels.push(l10n.t(label) + " · " + ui.number(count));
      }
    }
    row.title = [
      name,
      ...channels,
      ...actions.map((a) => l10n.t(a.labelId) + " · " + ui.number(a.count)),
      ...(routes?.local ? [l10n.t("agents-local-hint")] : []),
    ].join("\n");
    row.setAttribute(
      "aria-label",
      [
        name,
        ...channels,
        labels[1] + " " + top,
        labels[2] + " " + ui.number(articles),
        labels[3] + " " + ui.number(calls),
        share,
        l10n.t("breakdown-view-activity"),
      ].join(" · "),
    );
    row.addEventListener("click", () => ui.openActivityDetails("ai", client));
    list.append(row);
  }
  ring.style.background = "conic-gradient(" + stops.join(", ") + ")";
  chart.append(ring, list);
}
