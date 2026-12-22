import l10n from "./l10n.mjs";
import { clientIcon, clientName } from "./mcp-connectors.mjs";

const tr = (key, args) => l10n.t("tools-" + key, args);
const join = (...parts) => parts.filter(Boolean).join(" · ");
const pageSize = 60;
const classes = ["academic", "pending", "other", "included", "excluded"];

export function filterTools(
  data,
  { kind, discover, manage, search = "", agent, category },
) {
  const all = discover
    ? data.catalog
    : data.local.filter(
        (row) =>
          kind !== "skills" ||
          manage ||
          ["academic", "included"].includes(row.classification),
      );
  const query = search.trim().toLocaleLowerCase();
  const rows = all.filter((row) => {
    if (
      agent &&
      !row.instances.some((item) => item.client === agent) &&
      !row.clients?.includes(agent)
    )
      return false;
    if (
      category &&
      (discover
        ? !row.tasks?.some((task) => task.id === category)
        : row.classification !== category)
    )
      return false;
    return (
      !query ||
      [
        row.name,
        row.description,
        row.reason,
        row.source,
        row.maintainer,
        ...row.instances.flatMap((item) => [
          item.name,
          item.description,
          item.plugin?.name,
          item.plugin?.marketplace,
        ]),
      ].some((value) => value?.toLocaleLowerCase().includes(query))
    );
  });
  return { rows, total: all.length };
}

function instanceStatus(kind, item, shared) {
  if (item.disabled) return "disabled";
  if (item.plugin && item.plugin.state !== "enabled")
    return "plugin-" + item.plugin.state;
  if (item.runtimeMissing) return "runtime";
  if (kind === "connectors") return "configured";
  return (item.shared ?? shared)
    ? "shared"
    : item.scope === "plugin"
      ? "plugin"
      : "found";
}

function statusLabels(kind, instances, shared) {
  const keys = new Set();
  for (const item of instances) {
    const status = instanceStatus(kind, item, shared);
    if (status !== "shared" && !(status === "plugin" && item.plugin))
      keys.add(status);
    if (item.plugin) keys.add("plugin-" + item.plugin.state);
  }
  return [...keys].map((key) => tr(key));
}

function pluginName({ plugin }) {
  return plugin && plugin.name + "@" + plugin.marketplace;
}

export function agentStatus(kind, row, device) {
  const instances = row.instances.filter((x) => x.client === device.client);
  const item =
    instances.find(
      (x) => !x.disabled && (!x.plugin || x.plugin.state === "enabled"),
    ) ??
    instances.find((x) => !x.disabled && x.plugin?.state === "unknown") ??
    instances[0];
  if (item) return instanceStatus(kind, item, row.shared);
  if (device.skipped) return "skipped";
  return device.issues[0] || (device.detected ? "absent" : "missing");
}

function statusMarker(status, count) {
  if (count > 1) return "×" + count;
  if (status === "plugin-unknown") return "?";
  if (
    [
      "runtime",
      "permission",
      "invalid",
      "path",
      "limit",
      "unsupported",
    ].includes(status)
  )
    return "!";
  if (!count || status === "disabled" || status === "plugin-disabled")
    return "–";
  return "✓";
}

function options(ui, select, labels, value) {
  select.replaceChildren(
    ...labels.map(([id, label]) => {
      const option = ui.node("option", "", label);
      option.value = id;
      return option;
    }),
  );
  select.value = labels.some(([id]) => id === value) ? value : "";
  return select.value;
}

function scopeEditor(ui, kind, api, data, onSave, onCancel) {
  const panel = ui.node("details", "tool-scope");
  panel.open = kind === "connectors";
  panel.append(
    ui.node("summary", "", tr("scope")),
    ui.node("p", "tool-note", tr("privacy")),
  );
  const toggles = new Map();
  const fields = api.scope(kind).map(({ client, enabled, extra }) => {
    const row = ui.node("div", "tool-scope-row");
    const label = ui.node("label");
    const check = ui.node("input");
    check.type = "checkbox";
    check.checked = enabled;
    const device = data.clients.find((c) => c.client === client);
    const status =
      device?.issues[0] ||
      (device?.skipped ? "skipped" : device?.detected ? "detected" : "missing");
    label.append(
      check,
      ui.node("span", "", clientName(client)),
      ui.node("small", "", tr(status)),
    );
    const paths = ui.node("textarea");
    paths.rows = Math.max(1, extra.length);
    paths.placeholder = tr("path-" + kind);
    paths.setAttribute(
      "aria-label",
      join(clientName(client), paths.placeholder),
    );
    paths.value = extra.join("\n");
    paths.spellcheck = false;
    paths.disabled = !enabled;
    check.addEventListener("change", () => {
      paths.disabled = !check.checked;
    });
    toggles.set(client, { check, paths, enabled });
    row.append(label, paths);
    panel.append(row);
    return () => ({
      client,
      enabled: check.checked,
      extra: paths.value
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    });
  });
  const error = ui.node("p", "tool-alert");
  error.setAttribute("role", "alert");
  const controls = ui.node("div", "tool-actions");
  const cancel = ui.node("button", "button", l10n.t("common-cancel"));
  cancel.addEventListener("click", onCancel);
  const save = ui.node("button", "button primary", l10n.t("radar-save"));
  save.addEventListener("click", () => {
    if (save.disabled) return;
    try {
      api.saveScope(
        kind,
        fields.map((read) => read()),
      );
    } catch (e) {
      error.textContent = tr(
        e?.message === "Invalid scope" ? "invalid-path" : "save-error",
      );
      return;
    }
    return onSave();
  });
  controls.append(cancel, save);
  panel.append(error, controls);
  return {
    panel,
    save,
    sync() {
      for (const { client, enabled } of api.scope(kind)) {
        const field = toggles.get(client);
        if (field && field.enabled !== enabled) {
          field.enabled = enabled;
          field.check.checked = enabled;
          field.paths.disabled = !enabled;
        }
      }
    },
  };
}

function toolRow(ui, kind, row, devices, mode, choose) {
  const node = ui.node.bind(ui);
  const { discover, manage, expanded } = mode;
  const card = node("article", "tool-row");
  const main = node("button", "tool-main");
  const title = node("span", "tool-title");
  title.append(node("strong", "", row.name));
  if (row.shared) title.append(node("span", "tool-tag", tr("shared")));
  if (row.duplicate) title.append(node("span", "tool-tag", tr("duplicate")));
  if (manage && row.classification)
    title.append(node("span", "tool-tag", tr(row.classification)));
  if (row.status && row.status !== "active")
    title.append(node("span", "tool-tag", tr(row.status)));
  const version = row.version || row.instances[0]?.version;
  const summary = discover
    ? join(row.description, row.reason)
    : row.description;
  main.append(title);
  if (summary) main.append(node("span", "tool-description", summary));
  if (row.statusReason)
    main.append(node("span", "tool-description", row.statusReason));
  const plugins = [...new Set(row.instances.map(pluginName).filter(Boolean))];
  const source =
    row.source ||
    (!discover &&
      !plugins.length &&
      tr(kind === "skills" ? "installed" : "local"));
  const meta = join(
    ...statusLabels(kind, row.instances, row.shared),
    ...plugins,
    source,
    row.resourcePath,
    version,
    ...(row.tasks || []).map((task) => task.label),
    row.maintainer,
    row.verified,
  );
  if (meta) main.append(node("span", "tool-meta", meta));
  const agents = node("div", "tool-agents");
  const details = node("div", "tool-details");
  const arrow = node("button", "tool-arrow");
  arrow.setAttribute("aria-label", join(row.name, tr("details")));
  arrow.addEventListener("click", () => toggle(""));
  arrow.append(ui.icon("chevron"));
  const controls = [];
  const relevant = devices.filter(
    (d) =>
      row.instances.some((x) => x.client === d.client) ||
      (discover ? row.clients?.includes(d.client) : d.detected && !d.skipped),
  );
  const groups = new Map();
  function toggle(client) {
    const active = expanded.get(row.id);
    if (active === client || (!client && expanded.has(row.id)))
      expanded.delete(row.id);
    else expanded.set(row.id, client);
    sync();
  }
  function sync() {
    const open = expanded.has(row.id);
    const client = expanded.get(row.id);
    details.hidden = !open;
    main.setAttribute("aria-expanded", open);
    arrow.setAttribute("aria-expanded", open);
    card.dataset.open = String(open);
    for (const [id, control] of controls) {
      control.setAttribute("aria-expanded", open && id === client);
      groups.get(id).dataset.selected = String(client === id);
    }
  }
  main.addEventListener("click", () => toggle(""));
  if (row.affected)
    details.append(node("p", "", join(tr("affected"), row.affected)));
  if (discover) {
    for (const key of [
      "reason",
      "maintainer",
      "verified",
      "permissions",
      "dependencies",
    ]) {
      if (row[key]) details.append(node("p", "", join(tr(key), row[key])));
    }
  }
  for (const device of relevant) {
    const id = device.client;
    const status = agentStatus(kind, row, device);
    const name = clientName(id);
    const instances = row.instances.filter((item) => item.client === id);
    const label = join(
      row.name,
      name,
      tr(status),
      instances.length > 1 && "×" + instances.length,
    );
    const agent = node("button", "tool-agent");
    agent.dataset.status = status;
    agent.title = label;
    agent.setAttribute("aria-label", label);
    const icon = node("img");
    icon.src = clientIcon(id);
    icon.alt = "";
    const marker = statusMarker(status, instances.length);
    agent.append(icon, node("span", "tool-marker", marker));
    agent.addEventListener("click", () => toggle(id));
    agents.append(agent);
    controls.push([id, agent]);
    const group = node("div", "tool-instance");
    group.append(node("strong", "", name));
    const values = node("div");
    if (!instances.length) values.append(node("span", "", tr(status)));
    for (const item of instances) {
      const text = join(
        item.name,
        tr(item.scope),
        item.transport?.toUpperCase(),
        item.version,
        pluginName(item),
        item.plugin?.version,
        (item.shared ?? row.shared) && tr("shared"),
        ...statusLabels(kind, [item], row.shared),
      );
      values.append(node("p", "", text));
      if (item.description && item.description !== row.description)
        values.append(node("p", "", item.description));
    }
    group.append(values);
    groups.set(id, group);
    details.append(group);
  }
  if (row.duplicate)
    details.append(node("p", "tool-note", tr("duplicate-note")));
  if (kind === "skills" && row.instances.length)
    details.append(node("p", "tool-note", tr("unverified")));
  details.append(node("p", "tool-note", tr("read-only")));
  card.append(main, agents, arrow, details);
  if (!discover && kind === "skills") {
    const actions = node("div", "tool-actions");
    const add = (label, choice) => {
      const button = node("button", "text-button tool-" + label, tr(label));
      button.setAttribute("aria-label", join(tr(label), row.name));
      button.addEventListener("click", () => choose(row.id, choice));
      actions.append(button);
    };
    if (!["academic", "included"].includes(row.classification))
      add("include", "include");
    if (row.classification !== "excluded") add("exclude", "exclude");
    if (["included", "excluded"].includes(row.classification))
      add("restore", "auto");
    (manage ? card : details).append(actions);
  }
  sync();
  return { card, main };
}

export function bindToolList(ui, api, kind) {
  const node = ui.node.bind(ui);
  const bar = ui.byId(kind + "-toolbar");
  const panel = ui.byId(kind + "-inventory");
  const tracking = kind === "connectors" && ui.byId("mcp-tracking");
  const tabs = node("div", "tool-tabs");
  const mine = node("button", "tool-mine", tr("mine"));
  const discover = node("button", "tool-discover", tr("discover"));
  tabs.append(mine, discover);
  const agent = node("select", "tool-filter");
  agent.setAttribute("aria-label", tr("agents"));
  const category = node("select", "tool-category");
  category.setAttribute("aria-label", tr("category"));
  const search = node("label", "tool-search");
  const input = node("input", "tool-search-input");
  input.type = "search";
  input.placeholder = tr("search");
  input.setAttribute("aria-label", input.placeholder);
  search.append(ui.icon("search"), input);
  const manage = node("button", "page-help-button tool-manage");
  manage.append(
    ui.icon("settings"),
    node("span", "", tr(kind === "skills" ? "range" : "scope")),
  );
  const rescan = node("button", "page-help-button tool-rescan");
  const action = node("span");
  rescan.append(ui.icon("refresh"), action);
  const actions = node("div", "tool-actions");
  actions.append(manage, rescan);
  bar.replaceChildren(tabs, agent, category, search, actions);
  const scope = node("div");
  const feedback = node("div", "tool-alert");
  feedback.setAttribute("role", "status");
  const count = node("strong", "tool-count");
  count.setAttribute("aria-live", "polite");
  const intro = node("div", "tool-intro");
  const note = node("span", "", tr("privacy"));
  intro.append(count, note);
  const rows = node("div", "tool-rows");
  panel.replaceChildren(scope, feedback, intro, rows);
  const modes = [false, true].map((discover) => ({
    kind,
    discover,
    manage: false,
    agent: "",
    search: "",
    category: "",
    expanded: new Map(),
    limit: pageSize,
  }));
  let mode = modes[0];
  let data = { local: [], catalog: [], clients: [] };
  let revision = 0,
    busy = false,
    failure = "";
  let editor;
  const buttons = new Map();
  function resetEditor() {
    scope.replaceChildren();
    editor = undefined;
    if (!mode.manage) return;
    editor = scopeEditor(
      ui,
      kind,
      api,
      data,
      () => {
        setManage(false);
        return load("scan");
      },
      () => setManage(false),
    );
    scope.append(editor.panel);
  }
  function setManage(value, category = "") {
    mode.manage = value;
    mode.category = category;
    mode.limit = pageSize;
    resetEditor();
    render();
  }
  let unsubscribe, checkOnEntry;
  let catalogChanged = false;
  function stopWatching() {
    unsubscribe?.();
    unsubscribe = checkOnEntry = undefined;
    catalogChanged = false;
  }
  function watchCatalog() {
    if (!mode.discover || unsubscribe || !api?.onChange) return;
    let live = true;
    try {
      const off = api.onChange(() => {
        if (!live) return;
        // A check started in Journal Radar may finish while the tool page
        // is matching local instances. Coalesce notifications until idle.
        if (busy) {
          catalogChanged = true;
          return;
        }
        return load("view");
      });
      unsubscribe = () => {
        live = false;
        off?.();
      };
      checkOnEntry = () => {
        try {
          Promise.resolve(api.checkCatalog()).catch(failed);
        } catch {
          failed();
        }
      };
    } catch {
      failed();
    }
    function failed() {
      if (live) {
        failure = "offline";
        renderRows();
      }
    }
  }
  function tab(index) {
    if (mode === modes[index]) return;
    stopWatching();
    if (index === 0 && (busy === "refresh" || busy === "view")) {
      revision++;
      busy = false;
    }
    mode = modes[index];
    input.value = mode.search;
    scope.hidden = mode.discover;
    // Another window can refresh the shared registry while Mine is open.
    // A throttled enter check won't notify us, so read the local snapshot
    // before requesting an update. Agent files stay untouched.
    watchCatalog();
    // An in-flight Mine scan may already hold a snapshot from before we
    // subscribed. Recheck it after the scan just like a live notification.
    if (mode.discover && busy && unsubscribe) catalogChanged = true;
    const pending =
      mode.discover && data.canRefresh && !busy && unsubscribe
        ? load("view")
        : render();
    ui.updatePageTour?.();
    return pending;
  }
  function renderRows() {
    // On entry, never render cached recommendations before the current
    // snapshot has confirmed they are still available.
    const { rows: items, total } =
      busy && checkOnEntry && data.canRefresh
        ? { rows: [], total: 0 }
        : filterTools(data, mode);
    count.textContent = tr("count", {
      shown: ui.number(items.length),
      total: ui.number(total),
    });
    const errors = data.clients
      .filter((c) => c.issues.length)
      .map((c) =>
        join(clientName(c.client), ...c.issues.map((trKey) => tr(trKey))),
      );
    if (mode.discover && data.offline) errors.unshift(tr("offline"));
    if (failure) errors.unshift(tr(failure));
    feedback.textContent = errors.join("  ·  ");
    buttons.clear();
    if (items.length) {
      const cards = items.slice(0, mode.limit).map((row) => {
        const { card, main } = toolRow(
          ui,
          kind,
          row,
          data.clients,
          mode,
          choose,
        );
        buttons.set(row.id, main);
        return card;
      });
      if (items.length > mode.limit) {
        const more = node(
          "button",
          "text-button tool-more",
          l10n.t("radar-more"),
        );
        more.addEventListener("click", () => {
          const next = items[mode.limit].id;
          mode.limit += pageSize;
          renderRows();
          buttons.get(next)?.focus();
        });
        cards.push(more);
      }
      rows.replaceChildren(...cards);
      return;
    }
    let key;
    if (total || mode.agent || mode.search || mode.category) key = "no-match";
    else if (mode.discover)
      key = data.unavailable
        ? "unavailable"
        : data.canRefresh
          ? "empty-catalog"
          : "no-catalog";
    else if (!data.clients.some((c) => c.detected)) key = "no-agents";
    else key = "no-" + kind;
    const empty = node("div", "tool-empty");
    empty.append(ui.icon(kind === "skills" ? "layers" : "settings"));
    const failed = failure || (mode.discover ? data.offline : errors.length);
    if (busy || !failed || total)
      empty.append(
        node("p", "", busy ? l10n.t("settings-stats-loading") : tr(key)),
      );
    else if (!mode.discover || data.canRefresh) {
      const retry = node("button", "text-button", l10n.t("subs-retry"));
      retry.addEventListener("click", () =>
        load(mode.discover ? "refresh" : "scan"),
      );
      empty.append(retry);
    }
    if (
      !busy &&
      !failure &&
      kind === "skills" &&
      !mode.manage &&
      !mode.discover
    ) {
      const pending = filterTools(data, {
        ...mode,
        manage: true,
        category: "pending",
      }).rows.length;
      if (pending) {
        const review = node(
          "button",
          "text-button tool-pending",
          tr("pending-hint", { count: ui.number(pending) }),
        );
        review.addEventListener("click", () => {
          setManage(true, "pending");
          buttons.values().next().value?.focus();
        });
        empty.append(review);
      }
    }
    rows.replaceChildren(empty);
  }
  function render() {
    mine.setAttribute("aria-pressed", !mode.discover);
    discover.setAttribute("aria-pressed", mode.discover);
    manage.hidden = mode.discover;
    manage.setAttribute("aria-pressed", mode.manage);
    manage.disabled = !!busy || !api;
    if (editor) editor.save.disabled = !!busy;
    if (tracking) tracking.hidden = mode.discover;
    note.hidden = mode.discover;
    rescan.disabled = !!busy;
    rescan.hidden = mode.discover && !data.canRefresh;
    action.textContent = tr(mode.discover ? "refresh" : "rescan");
    const updated =
      !mode.discover &&
      data.scannedAt &&
      l10n.t("status-updated", {
        time: new Date(data.scannedAt).toLocaleTimeString(l10n.locale()),
      });
    rescan.title = join(action.textContent, updated);
    rescan.setAttribute("aria-label", rescan.title);
    panel.setAttribute("aria-busy", !!busy);
    mode.agent = options(
      ui,
      agent,
      [
        ["", tr("agent")],
        ...data.clients.map((c) => [c.client, clientName(c.client)]),
      ],
      mode.agent,
    );
    const categories = mode.discover
      ? [
          ...new Map(
            data.catalog.flatMap((row) =>
              (row.tasks || []).map(({ id, label }) => [id, label]),
            ),
          ),
        ]
      : mode.manage && kind === "skills"
        ? classes.map((c) => [c, tr(c)])
        : [];
    category.hidden = !categories.length;
    mode.category = options(
      ui,
      category,
      [["", tr("category")], ...categories],
      mode.category,
    );
    renderRows();
  }
  async function load(operation) {
    if (busy) return;
    const request = ++revision;
    const cancelled = () => request !== revision || ui.view !== kind;
    busy = operation;
    failure = "";
    watchCatalog();
    render();
    try {
      let result =
        operation === "open" && api.open
          ? await api.open(kind, cancelled)
          : operation === "scan" || operation === "open"
            ? await api.scan(kind, cancelled)
            : await api.view(kind, operation === "refresh", cancelled);
      while (!cancelled() && catalogChanged) {
        catalogChanged = false;
        result = await api.view(kind, false, cancelled);
      }
      if (!cancelled() && result) data = result;
    } catch {
      if (!cancelled())
        failure = operation === "refresh" ? "offline" : "failed";
    } finally {
      if (!cancelled()) {
        busy = false;
        render();
        const check = checkOnEntry;
        checkOnEntry = undefined;
        if (data.canRefresh) check?.();
      }
    }
  }
  async function choose(id, choice) {
    const original = mode;
    if (busy) return;
    try {
      api.setChoice(id, choice);
    } catch {
      failure = "save-error";
      renderRows();
      return;
    }
    await load("view");
    const doc = panel.ownerDocument;
    if (
      ui.view === kind &&
      mode === original &&
      (!doc?.activeElement ||
        doc.activeElement === doc.body ||
        doc.activeElement === doc.documentElement)
    )
      (buttons.get(id) ?? manage).focus({ preventScroll: true });
  }
  mine.addEventListener("click", () => tab(0));
  discover.addEventListener("click", () => tab(1));
  input.addEventListener("input", () => {
    mode.limit = pageSize;
    mode.search = input.value;
    renderRows();
  });
  agent.addEventListener("change", () => {
    mode.limit = pageSize;
    mode.agent = agent.value;
    renderRows();
  });
  category.addEventListener("change", () => {
    mode.limit = pageSize;
    mode.category = category.value;
    renderRows();
  });
  manage.addEventListener("click", () => setManage(!mode.manage));
  rescan.addEventListener("click", () =>
    load(mode.discover ? "refresh" : "scan"),
  );
  if (tracking)
    tracking.addEventListener("toggle", () => {
      if (tracking.open && ui.view === kind && !mode.discover)
        void ui.refreshConnectors?.();
    });
  return {
    enter() {
      editor?.sync();
      if (tracking?.open && !mode.discover) void ui.refreshConnectors?.();
      return load("open");
    },
    leave() {
      stopWatching();
      revision++;
      busy = false;
    },
    tab: () => (mode.discover ? "discover" : "mine"),
  };
}
