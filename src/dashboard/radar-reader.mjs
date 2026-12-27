import { isMetadataOnly } from "./radar-story.mjs";

// Show what the stored scan actually covered. Today's subscription list
// can label a failed source, but its size is not a historical denominator.
export function scanSummary({ run, data, node, div, label, number, state }) {
  const stats = div("radar-overview");
  stats.setAttribute("role", "group");
  stats.setAttribute("aria-label", label("overview"));
  for (const [key, value] of [
    ["feeds", run.feedCount],
    ["total", run.total],
    ["eligible", run.eligible ?? run.total],
    ["picks", run.items.length],
  ]) {
    const stat = div("radar-stat");
    stat.append(
      node("span", "", label("stat-" + key)),
      node("strong", "radar-stat-value", number(value)),
    );
    stats.append(stat);
  }
  const parts = [stats];
  if (run.failed?.length) {
    const detail = node("details", "radar-failures");
    const why = node(
      "summary",
      "",
      label("failed-sources", { count: number(run.failed.length) }),
    );
    const names = new Map(data.sources.map((s) => [s.libraryId, s.name]));
    const list = node("ul", "radar-failed-list");
    for (const id of run.failed)
      list.append(
        node("li", "", names.get(id) || label("source-unknown", { id })),
      );
    detail.append(why, list, node("p", "", label("failed-tip")));
    detail.open = !!state.sourceDetail;
    detail.addEventListener("toggle", () => {
      state.sourceDetail = detail.open;
    });
    parts.push(detail);
  }
  if (data.issues)
    parts.push(node("p", "radar-warning", label("metadata-warning")));
  return parts;
}

// Move only the reading pane. The sticky toolbar can wrap at narrow widths.
export function sectionBar({ node, div, button, label, controls, reader }) {
  const bar = div("radar-section-bar");
  const nav = node("nav", "radar-contents");
  nav.setAttribute("aria-label", label("section-links"));
  bar.append(nav, controls);
  const sections = [];
  let requested;
  const stickyHeight = () =>
    reader.ownerDocument?.defaultView.getComputedStyle(bar).position ===
    "sticky"
      ? bar.offsetHeight
      : 0;
  function link(heading, key, count) {
    heading.tabIndex = -1;
    heading.id = "radar-section-" + key;
    const jump = button(
      label(key),
      () => {
        const offset =
          heading.getBoundingClientRect().top -
          reader.getBoundingClientRect().top;
        reader.scrollTop += offset - stickyHeight() - 10;
        // Short closing sections can share the same final scroll position.
        requested = { jump, top: reader.scrollTop };
        highlight();
        heading.focus?.({ preventScroll: true });
      },
      "radar-jump",
    );
    jump.setAttribute("aria-controls", heading.id);
    if (count) jump.append(node("strong", "", String(count)));
    nav.append(jump);
    sections.push({ heading, jump });
  }
  let active;
  function highlight() {
    if (!sections.length || !bar.getBoundingClientRect) return;
    const edge = reader.getBoundingClientRect().top + stickyHeight() + 20;
    let selected = sections[0];
    for (const entry of sections) {
      if (entry.heading.getBoundingClientRect().top > edge) break;
      selected = entry;
    }
    if (
      reader.scrollTop > 0 &&
      reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1
    )
      selected = sections.at(-1);
    if (requested?.top === reader.scrollTop)
      selected = sections.find((s) => s.jump === requested.jump);
    else requested = null;
    if (active === selected) return;
    active?.jump.removeAttribute("aria-current");
    selected.jump.setAttribute("aria-current", "location");
    active = selected;
  }
  function mount() {
    nav.hidden = sections.length < 2;
    if (!nav.hidden) {
      reader.onscroll = highlight;
      highlight();
    }
  }
  return { bar, link, mount };
}

// This is a local view over the model's preview. Filters never rewrite the
// prepared request, the authorization token or the confirmation action.
export function previewPapers({
  box,
  controls,
  papers,
  button,
  node,
  div,
  briefLine,
  label,
  tr,
  reader,
  number,
}) {
  const count = node("span", "radar-preview-count");
  count.setAttribute("role", "status");
  controls.append(count);
  const filters = div("radar-preview-filters");
  const search = node("input", "radar-preview-search");
  search.type = "search";
  search.placeholder = label("preview-search");
  search.setAttribute("aria-label", search.placeholder);
  const toggles = ["abstract", "related"].map((key) => {
    const toggle = button(
      label("preview-" + key),
      () => {
        toggle.setAttribute(
          "aria-pressed",
          String(toggle.getAttribute("aria-pressed") !== "true"),
        );
        filter();
      },
      "radar-preview-toggle",
    );
    toggle.setAttribute("aria-pressed", "false");
    return toggle;
  });
  const reset = button(tr("filter-reset"), () => {
    search.value = "";
    for (const t of toggles) t.setAttribute("aria-pressed", "false");
    filter();
    search.focus?.();
  });
  const empty = node("p", "radar-hint", label("preview-empty"));
  filters.append(search, ...toggles, reset);
  box.append(filters, empty);
  const entries = papers.map((paper) => {
    const details = node("details", "radar-preview-entry");
    const title = node("summary", "", paper.id + ". " + paper.title);
    if (paper.journal)
      title.append(node("span", "radar-hint", " · " + paper.journal));
    const citation = isMetadataOnly(paper.abstract);
    details.append(title);
    if (citation)
      details.append(node("p", "radar-hint", label("publication-only")));
    details.append(node("p", "", paper.abstract || label("no-abstract")));
    if (paper.references?.length)
      details.append(briefLine("related", paper.references.join("\n")));
    box.append(details);
    return {
      details,
      match: [
        !!paper.abstract?.trim() && !citation,
        !!paper.references?.length,
      ],
      text: [paper.title, paper.journal].join(" ").toLowerCase(),
    };
  });
  function filter() {
    const q = search.value.trim().toLowerCase();
    const enabled = toggles.map(
      (t) => t.getAttribute("aria-pressed") === "true",
    );
    let shown = 0;
    for (const entry of entries) {
      entry.details.hidden =
        !entry.text.includes(q) ||
        enabled.some((on, i) => on && !entry.match[i]);
      if (!entry.details.hidden) shown++;
    }
    empty.hidden = shown !== 0;
    reset.disabled = !q && !enabled.some(Boolean);
    count.textContent = label("preview-count", {
      shown: number(shown),
      total: number(entries.length),
    });
    if (
      filters.isConnected &&
      reader.scrollTop > filters.offsetTop - controls.offsetHeight
    )
      reader.scrollTop = Math.max(0, filters.offsetTop - controls.offsetHeight);
  }
  search.addEventListener("input", filter);
  filter();
}
