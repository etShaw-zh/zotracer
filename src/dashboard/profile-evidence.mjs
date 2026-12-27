import l10n from "./l10n.mjs";

const label = (key) => l10n.t("radar-evidence-" + key);

// One open explanation per page. All content comes from the local summary,
// never from additional queries or the editable form's submitted values.
export function profileEvidence({ data, ui, node, button }) {
  const evidence = data.evidence;
  const number = (n) => ui.number?.(n) ?? String(n);
  let open;
  function metrics(value, agentPanel) {
    const list = node("dl", "profile-metrics");
    for (const key of [
      "papers",
      "months",
      "days",
      "notes",
      "annotations",
      "agents",
    ]) {
      const item = node("div", "profile-metric-" + key);
      const amount = node("dd", "", number(value[key]));
      if (key === "agents" && agentPanel) {
        const show = button(
          number(value.agents),
          () => {
            agentPanel.hidden = !agentPanel.hidden;
            show.setAttribute("aria-expanded", String(!agentPanel.hidden));
            if (!agentPanel.hidden)
              agentPanel.scrollIntoView?.({ block: "nearest" });
          },
          "profile-agent-toggle",
        );
        show.append(ui.icon("chevron"));
        show.title = label("show") + " · " + label("agents");
        show.setAttribute(
          "aria-label",
          show.title + " " + number(value.agents),
        );
        show.setAttribute("aria-controls", agentPanel.id);
        show.setAttribute("aria-expanded", "false");
        amount.replaceChildren(show);
      }
      item.append(node("dt", "", label(key)), amount);
      list.append(item);
    }
    return list;
  }
  function basis(parent) {
    if (!evidence) return;
    parent.className += " profile-basis";
    let panel;
    if (evidence.agentPapers?.length) {
      panel = node("div", "profile-agent-panel");
      panel.id = "profile-agent-breakdown";
      panel.hidden = true;
      const actions = node("div", "profile-agent-actions");
      for (const key of ["fulltext", "annotations", "notes"]) {
        const item = node("span", "", l10n.t("mcp-" + key));
        item.append(
          node("strong", "", number(evidence.summary.agentCounts[key])),
        );
        actions.append(item);
      }
      const papers = node("ul", "profile-agent-papers");
      for (const { title, count } of evidence.agentPapers) {
        const item = node("li", "");
        item.append(node("span", "", title), node("strong", "", number(count)));
        papers.append(item);
      }
      panel.append(actions, node("h4", "", label("sources")), papers);
    }
    parent.append(metrics(evidence.summary, panel));
    if (panel) parent.append(panel);
    const explanation = node("details", "profile-privacy");
    explanation.append(node("summary", "", label("more")));
    for (const key of [
      "profile-info",
      "language",
      "evidence-info",
      "evidence-page-turns",
      "evidence-classification",
      "evidence-local",
    ]) {
      explanation.append(node("p", "radar-hint", l10n.t("radar-" + key)));
    }
    parent.append(explanation);
  }
  function close(focus = false) {
    if (!open) return;
    const { panel, trigger } = open;
    open = null;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (focus) trigger.focus?.({ preventScroll: true });
  }
  function slot(parent, id) {
    const panel = node("section", "profile-detail");
    panel.id = id + "-evidence";
    panel.hidden = true;
    panel.addEventListener("keydown", escape);
    parent.append(panel);
    return panel;
  }
  function escape(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close(true);
    }
  }
  function entry(kind, text, edit, row, shared, index) {
    const result = evidence?.entries.find(
      (item) => item.kind === kind && item.label === text,
    );
    if (!result) {
      const modify = button(text, edit, "radar-edit-entry");
      modify.title = l10n.t("radar-edit-entry");
      modify.setAttribute("aria-label", modify.title + " · " + text);
      return modify;
    }
    const panel = shared || slot(row, "profile-title-" + index);
    const trigger = button(
      text,
      () => {
        if (open?.trigger === trigger) return close();
        close();
        const header = node("div", "profile-detail-header");
        header.append(
          node("strong", "", shared ? text : label("why-" + kind)),
          button(
            l10n.t("radar-edit-entry"),
            () => {
              close();
              edit();
            },
            "radar-link profile-detail-edit",
            "pen",
          ),
          button(l10n.t("common-close"), () => close(true), "radar-link"),
        );
        panel.replaceChildren(header);
        if (shared) panel.append(node("p", "radar-hint", label("why-" + kind)));
        panel.append(metrics(result));
        if (result.agents && result.agentCounts) {
          const actions = Object.entries(result.agentCounts)
            .filter(([, n]) => n > 0)
            .map(([key, n]) => l10n.t("mcp-" + key) + " " + number(n));
          if (actions.length)
            panel.append(
              node(
                "p",
                "radar-hint",
                label("agents") + " · " + actions.join(" / "),
              ),
            );
        }
        if (result.feedback)
          panel.append(
            node(
              "p",
              "radar-hint",
              label("feedback") + " · " + number(result.feedback),
            ),
          );
        if (result.sources.length) {
          const titles = node("ul", "profile-sources");
          for (const source of result.sources)
            titles.append(node("li", "", source));
          panel.append(node("h4", "", label("sources")), titles);
        }
        panel.setAttribute("aria-label", label("show") + " · " + text);
        open = { panel, trigger };
        trigger.setAttribute("aria-expanded", "true");
        panel.hidden = false;
        panel.tabIndex = -1;
        panel.focus?.({ preventScroll: true });
        panel.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      },
      "radar-edit-entry profile-show",
    );
    trigger.title =
      label("show") + " · " + label("papers") + " " + number(result.papers);
    trigger.setAttribute("aria-label", text + " · " + trigger.title);
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", panel.id);
    trigger.addEventListener("keydown", escape);
    if (shared)
      trigger.append(node("span", "profile-support", number(result.papers)));
    else trigger.append(ui.icon("chart"));
    return trigger;
  }
  return { basis, slot, entry, close };
}
