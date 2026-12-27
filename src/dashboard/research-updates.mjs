import l10n from "./l10n.mjs";
import { connectorDates } from "./connector-controls.mjs";

const message = (key) => l10n.t("research-update-" + key);
const version = (value) => (value ? " v" + value : "");
const modes = ["manual", "notify", "auto"];

function statusText(action, data, issue) {
  if (action === "current") return l10n.t("settings-update-latest");
  if (action === "available") return message(action) + version(data.latest);
  // A failed feed check can apply to both rows. Announce it once above them.
  if (action === issue) return "";
  if (
    [
      "installed",
      "restored",
      "updating",
      "failed",
      "incompatible",
      "unpublished",
    ].includes(action)
  )
    return message(action);
  return "";
}

// Settings redraws the whole panel while background jobs progress. Reattach
// one live disclosure so open controls, pending actions and the subscription
// stay with this dashboard window rather than a transient panel.
export function createResearchUpdates(ui, service, win) {
  if (!service) return null;
  function element(tag, key, className, text) {
    const item = ui.node(tag, className, text);
    item.id = "research-" + key;
    return item;
  }
  const details = element("details", "updates", "settings-details");
  const summary = ui.node("summary");
  summary.append(ui.node("span", "", l10n.t("research-updates")));
  const indicator = element("span", "update-indicator");
  indicator.setAttribute("role", "status");
  summary.append(indicator);
  if (ui.icon) summary.append(ui.icon("chevron"));
  const header = ui.node("div", "research-update-header");
  const check = element("button", "update-check", "settings-button");
  check.type = "button";
  const last = element("span", "update-last", "settings-status");
  const errorLine = element(
    "span",
    "update-error",
    "settings-status settings-feedback",
  );
  errorLine.setAttribute("role", "status");
  header.append(check, last, errorLine);
  const list = element("div", "update-list");
  const help = element("details", "update-help", "settings-details");
  const helpTitle = ui.node("summary", "", message("help"));
  if (ui.icon) helpTitle.append(ui.icon("chevron"));
  help.append(
    helpTitle,
    element("p", "update-scope", "settings-description", message("scope")),
    element("p", "update-sync", "settings-description", message("sync")),
  );
  details.append(summary, header, list, help);

  let pending = "",
    error = "",
    closed = false;
  let parts = new Map();
  function summarize(rows, issue) {
    const statuses = rows.map((data) => data.status);
    const checkFailed = issue === "network" || issue === "invalid";
    const needsAttention =
      issue === "failed" ||
      statuses.includes("failed") ||
      statuses.includes("incompatible");
    const needsSync = rows.some(
      (data) => data.modified || data.status === "modified",
    );
    const summary = [
      checkFailed && message("check-failed"),
      !checkFailed && statuses.includes("available") && message("available"),
      needsAttention && message("attention"),
      needsSync && message("sync-needed"),
    ]
      .filter(Boolean)
      .join(" · ");
    indicator.setAttribute(
      "data-warning",
      String(checkFailed || needsAttention || needsSync),
    );
    if (indicator.textContent !== summary) indicator.textContent = summary;
  }
  function component(id) {
    const row = ui.node("div", "research-update-row");
    const label = ui.node("strong", "settings-version");
    const status = ui.node("span", "research-update-state");
    status.setAttribute("role", "status");
    const select = ui.node("select", "settings-select");
    const install = ui.node("button", "settings-button");
    const revert = ui.node("button", "settings-button");
    install.type = revert.type = "button";
    if (id !== "mcp") {
      select.setAttribute("aria-describedby", "research-update-sync");
      install.setAttribute("aria-describedby", "research-update-sync");
    }
    const current = () => parts.get(id)?.row === row;
    const options = modes.map((mode) => {
      const option = ui.node("option");
      option.value = mode;
      return option;
    });
    select.append(...options);
    const controls = ui.node("div", "research-update-controls");
    controls.append(select, install, revert);
    row.append(label, status, controls);
    select.addEventListener("change", () => {
      const value = select.value;
      if (current() && !select.disabled && modes.includes(value))
        return run("mode", () => service.setMode(id, value));
    });
    install.addEventListener("click", () => {
      if (current() && !install.disabled && !install.hidden)
        return run(id, () => service.install(id));
    });
    revert.addEventListener("click", () => {
      if (current() && !revert.disabled && !revert.hidden)
        return run(id, () => service.revert(id));
    });
    function render(data, busy, issue) {
      const language = /^zh/i.test(l10n.locale()) ? "zh" : "en";
      const name =
        id === "skill"
          ? l10n.t("research-skill")
          : id === "mcp"
            ? "ZoTracer MCP"
            : data.name?.[language] || data.name?.en || id;
      const action = pending === id ? "updating" : data.status;
      const modified = data.modified || action === "modified";
      label.textContent = name + version(data.version);
      const note = [
        statusText(action, data, issue),
        modified ? message("modified") : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (status.textContent !== note) status.textContent = note;
      row.setAttribute(
        "data-warning",
        String(!!modified || ["failed", "incompatible"].includes(action)),
      );
      select.setAttribute("aria-label", name + " · " + message("mode"));
      for (const option of options) {
        const text = message(option.value);
        if (option.textContent !== text) option.textContent = text;
      }
      if (select.value !== data.mode) select.value = data.mode;
      select.disabled = busy;
      install.textContent = l10n.t(
        action === "failed"
          ? "settings-update-retry"
          : "settings-update-download",
      );
      install.setAttribute(
        "aria-label",
        name + " · " + install.textContent + version(data.latest),
      );
      install.hidden =
        !["available", "failed"].includes(action) || !data.latest;
      install.disabled = busy || install.hidden;
      revert.textContent = message("revert");
      revert.title =
        name +
        " · " +
        revert.textContent +
        version(data.bundled) +
        " · " +
        message("manual");
      revert.setAttribute("aria-label", revert.title);
      revert.hidden = !data.bundled || !data.canRevert;
      revert.disabled = busy || revert.hidden;
    }
    return { id, row, render };
  }
  function display(state) {
    if (closed) return;
    // The Skills page owns initial downloads. Only downloaded add-ons and
    // the two bundled components have update preferences in Settings.
    const rows = new Map([
      ["mcp", state.mcp],
      ["skill", state.skill],
    ]);
    for (const item of state.skills || []) {
      if (item.version && !rows.has(item.id)) rows.set(item.id, item);
    }
    const next = new Map();
    for (const id of rows.keys()) next.set(id, parts.get(id) || component(id));
    const nodes = [...next.values()].map((part) => part.row);
    if (
      list.children.length !== nodes.length ||
      nodes.some((node, index) => list.children[index] !== node)
    )
      list.replaceChildren(...nodes);
    parts = next;
    const checking = state.checking || pending === "check";
    const visible = [...rows.values()];
    const busy = !!(
      pending ||
      checking ||
      visible.some((data) => data.status === "updating")
    );
    check.disabled = busy;
    check.textContent = l10n.t(
      checking ? "settings-update-checking" : "settings-update-check",
    );
    const dates = state.checkedAt && connectorDates();
    last.textContent = dates
      ? l10n.t("settings-update-last", { time: dates.short(state.checkedAt) })
      : "";
    last.title = dates ? dates.full(state.checkedAt) : "";
    const issue = ["network", "invalid", "unpublished"].includes(state.error)
      ? state.error
      : error;
    errorLine.textContent = !busy && issue ? message(issue) : "";
    summarize(visible, issue);
    for (const [id, part] of parts) part.render(rows.get(id), busy, issue);
  }
  function sync() {
    if (closed) return;
    try {
      display(service.getState());
    } catch {
      errorLine.textContent = message("failed");
      indicator.textContent = message("attention");
      indicator.setAttribute("data-warning", "true");
      check.disabled = !!pending;
      check.textContent = l10n.t("settings-update-check");
    }
  }
  async function run(action, fn) {
    if (closed || pending) return;
    pending = action;
    error = "";
    sync();
    try {
      await fn();
    } catch {
      error = "failed";
    } finally {
      pending = "";
      sync();
    }
  }
  check.addEventListener("click", () => {
    if (!check.disabled) return run("check", () => service.check());
  });
  const stop = service.subscribe((state) => {
    error = "";
    display(state);
  });
  win.addEventListener?.(
    "unload",
    () => {
      closed = true;
      stop?.();
    },
    { once: true },
  );
  return {
    mount(parent) {
      parent.append(details);
      sync();
    },
    open() {
      details.open = true;
      summary.focus?.({ preventScroll: true });
      details.scrollIntoView?.({ block: "nearest" });
    },
  };
}
