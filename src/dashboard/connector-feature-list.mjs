import { features } from "./connector-features.mjs";
import { serviceName } from "./model.mjs";
import l10n from "./l10n.mjs";

const tr = (key, args) => l10n.t("mcp-feature-" + key, args);
const tiers = ["research", "auxiliary", "none"];

// A disclosure is a sibling of the tracking switch. Neither the filter nor
// the technical-name toggle changes permissions or calls the service.
export function featureList(ui, id) {
  const groups = features[id];
  const all = Object.values(groups).flat();
  const counts = new Map();
  for (const tier of tiers) {
    const n = all.filter((item) => item.tier === tier).length;
    if (n) counts.set(tier, n);
  }
  const name = id === "local" ? l10n.t("mcp-local-title") : serviceName(id);
  const label = tr("summary", { total: all.length });
  const button = ui.node("button", "mcp-feature-toggle", label);
  const panel = ui.node("div", "mcp-feature-panel");
  button.type = "button";
  button.id = "mcp-service-" + id + "-scope";
  panel.id = button.id + "-panel";
  button.title = Array.from(counts, ([tier, n]) => tr(tier) + " " + n).join(
    " · ",
  );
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
      populate(ui, panel, id, groups, counts, all.length);
      mounted = true;
    }
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });
  return { button, panel };
}

function marker(ui, tier) {
  const symbol = ui.node("span", "feature-" + tier);
  symbol.setAttribute("aria-hidden", "true");
  if (tier === "research") symbol.append(ui.icon("check"));
  else if (tier === "none") symbol.textContent = "–";
  return symbol;
}

function populate(ui, panel, id, groups, counts, total) {
  const bar = ui.node("div", "mcp-feature-bar");
  const sections = [];
  const names = [];
  const filters = new Map();
  const note = ui.node("p", "mcp-feature-note");
  note.setAttribute("aria-live", "polite");
  function explain(selected) {
    const overview =
      id === "local"
        ? "local-note"
        : id === "zotracer"
          ? "native-note"
          : "note";
    const databaseNote =
      id === "cookjohn" && (selected === "all" || selected === "research");
    note.textContent =
      tr(selected === "all" ? overview : selected + "-hint") +
      (databaseNote ? " " + tr("database-note") : "");
  }
  function filter(selected) {
    for (const [tier, control] of filters)
      control.setAttribute("aria-pressed", String(tier === selected));
    for (const { section, items } of sections) {
      for (const { row, tier } of items)
        row.hidden = selected !== "all" && tier !== selected;
      section.hidden = items.every(({ row }) => row.hidden);
    }
    explain(selected);
  }

  const mixed = counts.size > 1;
  for (const [tier, count] of mixed ? [["all", total], ...counts] : counts) {
    const control = ui.node(mixed ? "button" : "span", "mcp-feature-filter");
    if (tier !== "all") {
      control.title = tr(tier + "-hint");
      control.append(marker(ui, tier));
    }
    const label = tr(tier) + " " + count;
    control.append(ui.node("span", "", label));
    if (mixed) {
      filters.set(tier, control);
      control.type = "button";
      control.setAttribute("aria-label", label);
      control.setAttribute("aria-pressed", String(tier === "all"));
      control.addEventListener("click", () => filter(tier));
    }
    bar.append(control);
  }
  const option = ui.node(
    "button",
    "mcp-feature-option",
    tr(id === "local" ? "routes" : "ids"),
  );
  option.type = "button";
  let show = false;
  option.setAttribute("aria-pressed", "false");
  option.addEventListener("click", () => {
    show = !show;
    option.setAttribute("aria-pressed", String(show));
    for (const code of names) code.hidden = !show;
  });
  bar.append(option);
  panel.append(bar);
  for (const [category, tools] of Object.entries(groups)) {
    const section = ui.node("div", "mcp-feature-group");
    const list = ui.node("div", "mcp-feature-grid");
    list.setAttribute("role", "list");
    const items = [];
    for (const tool of tools) {
      const row = ui.node("div", "mcp-feature");
      row.setAttribute("role", "listitem");
      const status = tr(tool.tier);
      const title = tr(tool.label);
      const identifier = tool.route ?? tool.id;
      row.title =
        [title, status, identifier].join(" · ") +
        "\n" +
        tr(tool.tier + "-hint");
      const code = ui.node("code", "", identifier);
      code.hidden = true;
      names.push(code);
      const description = ui.node("span", "", title);
      description.append(
        ui.node("span", "visually-hidden", " · " + status),
        code,
      );
      row.append(marker(ui, tool.tier), description);
      list.append(row);
      items.push({ row, tier: tool.tier });
    }
    section.append(ui.node("h3", "", tr(category)), list);
    sections.push({ section, items });
    panel.append(section);
  }
  explain("all");
  panel.append(note);
}
