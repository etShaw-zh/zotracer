import l10n from "./l10n.mjs";
import { clientName, clientIcon } from "./mcp-connectors.mjs";
import { skillMenu } from "./skill-menu.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { coverage, recoveryTargets, skillTargets } from "./skill-model.mjs";

export { skillTargets };
const tr = (key, args) => l10n.t("skills-" + key, args);
const primary = "zotracer-research";
const batchActions = ["install", "update", "adopt", "remove"];
const localized = (value) => (/^zh/i.test(l10n.locale()) ? value.zh : value.en);
const title = (skill) =>
  skill.id === primary ? tr("research") : localized(skill.name);

function releaseLabel(skill) {
  if (!skill.target) return l10n.t("research-update-incompatible");
  if (!skill.version) return tr("remote");
  if (skill.target !== skill.version)
    return tr("ready") + " · v" + skill.target;
  return skill.builtin ? tr("builtin") : "";
}

export function bindSkills(ui, zotero) {
  const service = zotero?.ZoTracer?.Research;
  const manager = service?.skills;
  const field = (key) => ui.byId("skills-" + key);
  const make = (...args) => ui.node(...args);
  const reload = field("refresh");
  const settings = field("settings");
  const connectors = field("connectors");
  const all = field("all");
  const mode = field("mode");
  const menus = skillMenu(ui);
  // Each selection belongs to exactly one skill and one client.
  const selected = new Set();
  const picks = new Map();
  const groups = [];
  let bulk = false;
  let catalog = { skills: [], clients: [] };
  let pending = false,
    closed = false,
    revision = 0,
    visit = 0;
  let copyTimer,
    copyRequest = 0;
  const active = () => !closed && ui.view === "skills";

  function feedbackLine(text, warn = false) {
    const output = field("feedback");
    output.textContent = text;
    output.setAttribute("data-error", String(warn));
    return output;
  }

  function setBusy(busy) {
    pending = busy;
    reload.disabled = busy;
    settings.disabled = busy || !service?.updates;
    field("catalog").setAttribute("aria-busy", String(busy));
    mode.disabled = busy;
    if (busy) {
      menus.close();
      for (const control of field("catalog").querySelectorAll?.(
        "button, input",
      ) || [])
        control.disabled = true;
      feedbackLine(tr("processing"));
    }
    connectors.disabled = busy;
  }

  function selection(control, items) {
    const n = items.filter((x) => selected.has(x)).length;
    control.checked = n > 0 && n === items.length;
    control.indeterminate = n > 0 && n < items.length;
    control.disabled = pending || !items.length;
  }

  function button(label, style, handler) {
    const control = make("button", "text-button skill-" + style, label);
    control.type = "button";
    const generation = revision;
    control.addEventListener("click", () => {
      if (
        !active() ||
        pending ||
        control.disabled ||
        control.isConnected === false ||
        generation !== revision
      )
        return;
      return handler?.();
    });
    return control;
  }

  function clearCopy() {
    ++copyRequest;
    globalThis.window?.clearTimeout?.(copyTimer);
    field("copy-status").textContent = "";
    field("copy-text").value = "";
    field("copy-text").hidden = true;
  }

  async function copyExample() {
    clearCopy();
    const request = copyRequest;
    const text = tr("example");
    let copied = false;
    try {
      copied = await copyTextToClipboard(text, zotero, globalThis.window);
    } catch {
      // Keep a selectable copy in the panel on hosts that block the clipboard.
    }
    if (!active() || request !== copyRequest) return;
    field("copy-status").textContent = tr(copied ? "copied" : "copy-failed");
    if (copied) {
      copyTimer = globalThis.window?.setTimeout?.(clearCopy, 2200);
    } else {
      const box = field("copy-text");
      box.value = text;
      box.hidden = false;
      box.focus?.();
      box.select?.();
    }
  }

  const pairKey = ({ id, client }) => id + "/" + client;

  function select(keys, checked) {
    if (!active() || !bulk || pending) return;
    for (const key of keys) {
      if (checked) selected.add(key);
      else selected.delete(key);
    }
    feedbackLine("");
    batchControls();
  }

  function batchControls() {
    for (const key of selected) if (!picks.has(key)) selected.delete(key);
    const clients = new Set(),
      skills = new Set();
    for (const [key, { control, pair }] of picks) {
      const checked = selected.has(key);
      control.setAttribute("aria-pressed", String(checked));
      if (checked) {
        clients.add(pair.client);
        skills.add(pair.id);
      }
    }
    for (const { input, keys } of groups) selection(input, keys);
    selection(all, [...picks.keys()]);
    field("selected").textContent = !selected.size
      ? tr("choose")
      : skills.size === 1
        ? tr("selected", { count: clients.size })
        : tr("selection", { agents: clients.size, skills: skills.size });

    const actions = [];
    if (selected.size) {
      for (const action of batchActions) {
        const pairs = skillTargets(catalog.skills, clients, action).filter(
          (pair) => selected.has(pairKey(pair)),
        );
        if (!pairs.length) continue;
        const label =
          tr(action) + " (" + tr("copies", { count: pairs.length }) + ")";
        actions.push(operationButton(action, pairs, label));
      }
    }
    const batch = field("batch");
    batch.hidden = !actions.length;
    batch.replaceChildren(...actions);
  }

  function secondaryActions(skill, agent, upgrade) {
    const items = [];
    if (upgrade) {
      items.push(
        operationButton(
          "update",
          [upgrade],
          tr("update") + " · v" + upgrade.version,
          { skill },
        ),
      );
    }
    if (
      service?.openSkillFolder &&
      ["installed", "update", "existing", "modified"].includes(agent.status)
    ) {
      const show = button(tr("folder"), "folder", async () => {
        const session = visit;
        try {
          await service.openSkillFolder(agent.client, skill.id);
        } catch {
          if (active() && session === visit)
            feedbackLine(tr("folder-failed"), true);
        }
      });
      if (agent.path) show.title = agent.path;
      items.push(show);
    }
    return items;
  }

  function cardActions(skill, card, tools, input) {
    const clients = new Set(catalog.clients);
    const targets = (action) => skillTargets([skill], clients, action);
    const install = targets("install");
    const remove = targets("remove");
    const update = targets("update");
    const upgrades = new Map(update.map((pair) => [pair.client, pair]));
    const byClient = new Map();
    for (const [action, pairs] of [
      ["install", install],
      ["remove", remove],
      ["adopt", targets("adopt")],
    ]) {
      for (const pair of pairs) byClient.set(pair.client, { action, pair });
    }

    const logos = make("div", "skill-logos");
    logos.setAttribute("role", "group");
    logos.setAttribute("aria-label", title(skill));
    const keys = [];
    for (const agent of skill.agents) {
      const { client, status, version } = agent;
      const target = byClient.get(client);
      const style = "logo is-" + status;
      const upgrade = upgrades.get(client);
      const more = bulk ? [] : secondaryActions(skill, agent, upgrade);
      let control;
      if (target && bulk) {
        const key = pairKey(target.pair);
        control = button("", style, () => select([key], !selected.has(key)));
        keys.push(key);
        picks.set(key, { control, pair: target.pair });
      } else if (target) {
        control = operationButton(target.action, [target.pair], "", {
          skill,
          style,
        });
      } else {
        control = button("", style);
        // Modified files are read-only, but their folder is still accessible.
        if (more.length) control.setAttribute("aria-disabled", "true");
        else control.disabled = true;
      }
      const caption = [
        clientName(client),
        title(skill),
        tr(status === "update" ? "ready" : status) +
          (version ? " v" + version : "") +
          (upgrade ? " → v" + upgrade.version : ""),
        !bulk && target && tr(target.action),
        more.length > 0 && tr("more"),
      ]
        .filter(Boolean)
        .join(" · ");
      control.title = caption;
      control.setAttribute("aria-label", caption);
      if (more.length) menus.bind(control, ...more);
      const icon = make("img");
      icon.setAttribute("src", clientIcon(client));
      icon.setAttribute("alt", "");
      control.append(icon);
      logos.append(control);
    }
    card.append(logos);
    if (bulk) {
      groups.push({ input, keys });
      input.addEventListener("change", () => {
        if (input.isConnected !== false && !input.disabled)
          select(keys, input.checked);
      });
      return;
    }
    const shortcuts = make("div", "skill-shortcuts");
    for (const [action, pairs] of [
      ["install", install],
      ["update", update],
      ["remove", remove],
    ]) {
      if (!pairs.length) continue;
      const key = action + "-all";
      const count =
        pairs.length === skill.agents.length ? "" : " (" + pairs.length + ")";
      shortcuts.append(
        operationButton(action, pairs, tr(key) + count, { skill, style: key }),
      );
    }
    if (install.length || update.length || remove.length)
      tools.append(shortcuts);
  }

  function renderCatalog() {
    menus.close();
    picks.clear();
    groups.length = 0;
    const hasClients = !!catalog.clients.length && !!catalog.skills.length;
    const clients = new Set(catalog.clients);
    const canManage = batchActions.some(
      (action) => skillTargets(catalog.skills, clients, action).length > 0,
    );
    if (!canManage) {
      bulk = false;
      selected.clear();
    }
    field("none").hidden = hasClients || !catalog.skills.length;
    mode.hidden = !canManage;
    mode.textContent = tr(bulk ? "batch-done" : "batch-mode");
    mode.setAttribute("aria-pressed", String(bulk));
    field("selection").hidden = !bulk;
    const entries = catalog.skills.map((skill) => {
      const card = make("div", "skill-entry");
      const label = make(bulk ? "label" : "div", "skill-info");
      const input = bulk ? make("input") : null;
      if (input) {
        input.type = "checkbox";
        input.disabled = true;
        input.setAttribute(
          "aria-label",
          l10n.t("discovery-select-all") + " · " + title(skill),
        );
        label.append(input);
      }
      const mark = make("span", "skill-symbol");
      mark.append(ui.icon(skill.id === primary ? "sparkles" : "layers"));
      const info = make("span", "skill-intro");
      const version = skill.version || skill.target;
      const status = releaseLabel(skill);
      const name = make("span", "skill-title");
      name.append(make("strong", "", title(skill)));
      if (version) name.append(make("span", "skill-version", "v" + version));
      if (status) name.append(make("span", "skill-tag", status));
      info.append(
        name,
        make(
          "span",
          "skill-description",
          skill.id === primary
            ? tr("research-description")
            : localized(skill.description),
        ),
      );
      label.append(mark, info);
      label.title = skill.id;
      card.append(label);
      const tools = make("div", "skill-tools");
      const count = coverage([skill]);
      if (count.total) {
        const progress = make("span", "skill-coverage");
        if (count.installed === count.total) progress.append(ui.icon("check"));
        progress.append(make("span", "", tr("coverage", count)));
        tools.append(progress);
        cardActions(skill, card, tools, input);
      }
      if (!bulk && skill.id === primary) {
        const copy = button(tr("try"), "try", copyExample);
        copy.append(ui.icon("copy"));
        copy.title = tr("example");
        tools.append(copy);
      }
      const scope = make(
        "span",
        "skill-recording",
        tr(skill.id === primary ? "recording-research" : "recording"),
      );
      const modified = skill.agents.filter(
        (a) => a.status === "modified",
      ).length;
      if (modified) {
        scope.append(
          make(
            "span",
            "skill-protected",
            tr("modified") + " (" + tr("copies", { count: modified }) + ")",
          ),
        );
      }
      card.append(tools, scope);
      return card;
    });
    if (!entries.length) entries.push(make("p", "", tr("empty")));
    field("list").replaceChildren(...entries);
    if (bulk) batchControls();
    else field("batch").replaceChildren();
  }

  function describe(pair) {
    const skill = catalog.skills.find((s) => s.id === pair.id);
    return clientName(pair.client) + " · " + (skill ? title(skill) : pair.id);
  }

  function operationButton(
    action,
    pairs,
    label,
    { skill, style = action } = {},
  ) {
    const names = pairs.map(describe);
    const control = button(label, style, () => {
      if (
        ["remove", "adopt"].includes(action) &&
        !globalThis.window?.confirm?.(
          tr(action + "-confirm") + "\n\n" + names.join("\n"),
        )
      )
        return;
      return perform(action, pairs, skill?.id);
    });
    control.title = names.join("\n");
    control.setAttribute(
      "aria-label",
      skill ? title(skill) + " · " + label : label,
    );
    return control;
  }

  function report(action, results, cardId) {
    const counts = { done: 0, skipped: 0, failed: 0 };
    for (const { result } of results) counts[result]++;
    const issues = results.filter((item) => item.result !== "done");
    const output = feedbackLine(
      tr("result", counts) + (!issues.length ? " " + tr("apply-hint") : ""),
      !!issues.length,
    );
    if (!issues.length) return;
    const list = make("div", "skill-failures");
    for (const item of issues) {
      const reason =
        item.reason || (item.result === "skipped" ? "changed" : "io");
      list.append(
        make("div", "", describe(item) + " · " + tr("reason-" + reason)),
      );
    }
    output.append(list);
    const card = catalog.skills.find((s) => s.id === cardId);
    const { retry, local } = recoveryTargets(catalog.skills, action, issues);
    if (!retry.length) return;
    const controls = make("div", "skill-recovery");
    const key = issues.every((item) => item.reason === "download")
      ? "retry-download"
      : "retry";
    controls.append(operationButton(action, retry, tr(key), { skill: card }));
    for (const pairs of local.values()) {
      if (!pairs.length) continue;
      const skill = catalog.skills.find((s) => s.id === pairs[0].id);
      const name = catalog.skills.length > 1 ? title(skill) + " · " : "";
      const label =
        name +
        tr("install-local") +
        " v" +
        pairs[0].version +
        " (" +
        tr("copies", { count: pairs.length }) +
        ")";
      controls.append(
        operationButton("installLocal", pairs, label, { skill: card }),
      );
    }
    output.append(controls);
  }

  async function perform(action, pairs, cardId) {
    if (!active() || pending) return;
    const session = visit;
    ++revision;
    setBusy(true);
    let results, error;
    try {
      if (action === "refresh") {
        await service.updates.checkSkills();
        if (service.updates.getState().error) error = "refresh-failed";
      } else if (pairs) {
        results = await manager.apply(action, pairs);
      }
    } catch {
      error = action === "refresh" ? "refresh-failed" : "failed";
    }
    try {
      const snapshot = await manager.list();
      if (closed) return;
      catalog = snapshot;
    } catch {
      catalog = { clients: [], skills: [] };
      error = "failed";
    } finally {
      if (!closed) {
        const sameVisit = session === visit && active();
        if (results && sameVisit && !cardId) {
          for (const item of results)
            if (item.result === "done") selected.delete(pairKey(item));
        }
        setBusy(false);
        renderCatalog();
        if (!sameVisit) feedbackLine("");
        else if (error) feedbackLine(tr(error), true);
        else if (results) report(action, results, cardId);
        else feedbackLine("");
        ui.updatePageTour?.();
      }
    }
  }

  mode.addEventListener("click", () => {
    if (!active() || pending || mode.hidden) return;
    ++revision;
    bulk = !bulk;
    selected.clear();
    clearCopy();
    feedbackLine("");
    renderCatalog();
  });
  all.addEventListener("change", () => select(picks.keys(), all.checked));
  reload.addEventListener("click", () => perform("refresh"));
  settings.addEventListener("click", () => ui.openComponentUpdates?.());
  connectors.addEventListener("click", () => ui.switchView("connectors"));
  ui.leaveSkills = () => {
    ++visit;
    ++revision;
    bulk = false;
    selected.clear();
    menus.close();
    clearCopy();
    feedbackLine("");
    if (!pending) renderCatalog();
  };
  const stop = service?.updates?.subscribe?.((state) => {
    if (
      !state.checking &&
      ![state.skill, ...(state.skills || [])].some(
        (row) => row.status === "updating",
      ) &&
      active() &&
      !pending
    )
      void perform();
  });
  globalThis.window?.addEventListener?.(
    "unload",
    () => {
      closed = true;
      globalThis.window?.clearTimeout?.(copyTimer);
      stop?.();
    },
    { once: true },
  );
  return () => perform();
}
