import { features } from "./connector-features.mjs";
import { serviceName } from "./model.mjs";
import l10n from "./l10n.mjs";

const tr = (key, args) => l10n.t("mcp-feature-" + key, args);

// A disclosure is a sibling of the tracking switch. Neither the filter nor
// the technical-name toggle changes permissions or calls the service.
export function featureList(ui, id) {
  const groups = features[id];
  const all = Object.values(groups).flat();
  const tracked = all.filter((item) => item.tracked).length;
  const local = id === "local";
  const name = local ? l10n.t("mcp-local-title") : serviceName(id);
  const label = tr("summary", { total: all.length, tracked });
  const button = ui.node("button", "mcp-feature-toggle", label);
  const panel = ui.node("div", "mcp-feature-panel");
  button.type = "button";
  button.id = "mcp-service-" + id + "-scope";
  panel.id = button.id + "-panel";
  button.append(ui.icon("chevron"));
  button.setAttribute("aria-label", name + " · " + label);
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", panel.id);
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-labelledby", button.id);
  panel.hidden = true;
  let mounted = false;
  button.addEventListener("click", () => {
    if (!mounted) {
      populate(ui, panel, id, groups, tracked !== all.length);
      mounted = true;
    }
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });
  return { button, panel };
}

function populate(ui, panel, id, groups, mixed) {
  const bar = ui.node("div", "mcp-feature-bar");
  const sections = [];
  const names = [];
  function marker(recordable) {
    const symbol = ui.node("span", recordable ? "feature-yes" : "feature-no");
    symbol.setAttribute("aria-hidden", "true");
    if (recordable) symbol.append(ui.icon("check"));
    else symbol.textContent = "–";
    return symbol;
  }
  for (const value of mixed ? [true, false] : [true]) {
    const legend = ui.node("span", "mcp-feature-legend");
    legend.append(marker(value), ui.node("span", "", tr(value ? "yes" : "no")));
    bar.append(legend);
  }
  function option(key, change) {
    const control = ui.node("button", "mcp-feature-option", tr(key));
    control.type = "button";
    let active = false;
    control.setAttribute("aria-pressed", "false");
    control.addEventListener("click", () => {
      active = !active;
      control.setAttribute("aria-pressed", String(active));
      change(active);
    });
    bar.append(control);
  }
  if (mixed) {
    option("only", (only) => {
      for (const { section, items } of sections) {
        for (const { row, tracked } of items) row.hidden = only && !tracked;
        section.hidden = items.every(({ row }) => row.hidden);
      }
    });
  }
  option(id === "local" ? "routes" : "ids", (show) => {
    for (const code of names) code.hidden = !show;
  });
  panel.append(bar);
  for (const [category, tools] of Object.entries(groups)) {
    const section = ui.node("div", "mcp-feature-group");
    const list = ui.node("div", "mcp-feature-grid");
    list.setAttribute("role", "list");
    const items = [];
    for (const tool of tools) {
      const row = ui.node("div", "mcp-feature");
      row.setAttribute("role", "listitem");
      const status = tr(tool.tracked ? "yes" : "no");
      const title = tr(tool.label);
      row.title = [title, status, tool.id].join(" · ");
      const code = ui.node("code", "", tool.id);
      code.hidden = true;
      names.push(code);
      const description = ui.node("span", "", title);
      description.append(
        ui.node("span", "visually-hidden", " · " + status),
        code,
      );
      row.append(marker(tool.tracked), description);
      list.append(row);
      items.push({ row, tracked: tool.tracked });
    }
    section.append(ui.node("h3", "", tr(category)), list);
    sections.push({ section, items });
    panel.append(section);
  }
  const note =
    id === "local" ? "local-note" : id === "zotracer" ? "native-note" : "note";
  panel.append(
    ui.node(
      "p",
      "mcp-feature-note",
      tr(note) + (id === "cookjohn" ? " " + tr("database-note") : ""),
    ),
  );
}
