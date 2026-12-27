import l10n from "./l10n.mjs";
import { profileEvidence } from "./profile-evidence.mjs";

const label = (key) => l10n.t("radar-" + key);
const split = (value, separator = /[,，;\n；]/u) => [
  ...new Set(
    value
      .split(separator)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

export function renderRadarOptions(
  {
    ui,
    div,
    node,
    button,
    data,
    panel,
    controls,
    profile,
    drafts = {},
    tools = controls,
    onEdit,
    refreshProfile,
    save,
  },
  container,
) {
  const settings = { ...data.settings, ...drafts[panel] };
  const pending = node("span", "radar-hint radar-unsaved", label("unsaved"));
  pending.setAttribute("role", "status");
  pending.hidden = true;
  const scroll = div("radar-options radar-options-" + panel);
  const page = node("fieldset", "radar-option-page");
  const primary = div("radar-option-main");
  const secondary = div("radar-option-side");
  page.append(primary, secondary);
  let onSave;
  const commit = button(
    label("save"),
    async (el) => {
      const [value, authorization] = read();
      const submitted = drafts[panel];
      page.disabled = el.disabled = true;
      try {
        await save(value, authorization);
        // A different tab may already have opened a fresh editor for this panel.
        if (drafts[panel] !== submitted) return;
        delete drafts[panel];
        pending.hidden = true;
        onSave();
      } finally {
        page.disabled = false;
        el.disabled = pending.hidden;
      }
    },
    "radar-primary",
    "check",
  );
  commit.disabled = true;
  controls.append(pending, commit);
  function track(value, dirty) {
    if (dirty) drafts[panel] = value;
    else delete drafts[panel];
    pending.textContent = label("unsaved");
    pending.hidden = !dirty;
    commit.disabled = !dirty;
  }
  scroll.append(page);
  container.append(scroll);
  function group(parent, icon, title, aside) {
    const section = node("section", "radar-block");
    const heading = div("radar-row radar-block-heading");
    const caption = node("h3", "");
    caption.append(ui.icon(icon), node("span", "", label(title)));
    heading.append(caption);
    if (aside) heading.append(aside);
    section.append(heading);
    parent.append(section);
    return section;
  }
  const hint = (key) => node("p", "radar-hint", label(key));
  function field(parent, title, el) {
    const row = node("label", "radar-field radar-field-" + title);
    row.append(node("span", "", label(title)), el);
    parent.append(row);
    return el;
  }
  function input(type, value) {
    const el = node("input", "");
    el.type = type;
    el.value = value;
    return el;
  }
  function check(parent, title, on) {
    const row = node("label", "radar-check");
    const el = input("checkbox", "");
    el.checked = on;
    row.append(el, node("span", "", title));
    parent.append(row);
    return el;
  }
  function dropdown(values, current) {
    const select = node("select", "");
    for (const [value, text] of values) {
      const option = node("option", "", text);
      option.value = value;
      select.append(option);
    }
    select.value = current;
    return select;
  }
  function number(value, min, max) {
    const el = input("number", value);
    el.min = String(min);
    el.max = String(max);
    return el;
  }

  let updateProvider;
  function destination(parent) {
    const section = group(
      parent,
      "sparkles",
      "guide",
      button(
        l10n.t("ai-settings-title"),
        () => ui.openAISettings?.(),
        "radar-link",
        "settings",
      ),
    );
    const provider = div("radar-destination");
    updateProvider = () => {
      if (data.target)
        provider.replaceChildren(
          node("strong", "", data.target.model),
          node("span", "radar-hint", data.target.endpoint),
        );
      else
        provider.replaceChildren(node("span", "", l10n.t("ai-not-configured")));
    };
    updateProvider();
    section.append(provider, hint("ai-data"));
    return section;
  }

  let read;
  if (panel === "profile") {
    const evidence = profileEvidence({ data, ui, node, button });
    commit.id = "profile-save";
    const update = div("radar-row profile-updated");
    if (profile?.updatedAt)
      update.append(
        ui.icon("history"),
        node(
          "span",
          "",
          l10n.t("radar-profile-updated", {
            date: new Date(profile.updatedAt).toLocaleDateString(
              l10n.locale(),
              { dateStyle: "medium" },
            ),
          }),
        ),
      );
    const refresh = button(
      label("refresh-profile"),
      async () => {
        page.disabled = commit.disabled = refresh.disabled = true;
        try {
          await refreshProfile();
        } finally {
          page.disabled = refresh.disabled = false;
          commit.disabled = pending.hidden;
        }
      },
      "radar-link",
      "refresh",
    );
    update.append(refresh);
    tools.append(update);
    const grid = div("radar-profile-grid");
    primary.append(grid);
    // Chips, numbered titles and the multiline editor share one value.
    // Never split research subjects or paper titles on punctuation.
    function editor(parent, kind, defaults) {
      const titles = kind === "representatives";
      const automatic = defaults !== undefined;
      const custom = automatic ? settings.profileEdits?.[kind] : settings[kind];
      const name = label(
        titles || kind === "methods" ? "profile-" + kind : kind,
      );
      const cell = node("section", "radar-profile-cell");
      cell.id = "radar-profile-" + kind;
      cell.setAttribute("aria-label", name);
      const caption = div("radar-row");
      const area = node("textarea", automatic ? cell.id : "radar-" + kind);
      area.id = cell.id + "-text";
      area.rows = titles ? 6 : 4;
      area.value = (custom ?? defaults).join("\n");
      area.placeholder = label("bulk-hint");
      area.setAttribute("aria-label", name);
      const list = node(
        titles ? "ol" : "div",
        titles ? "radar-title-list" : "radar-tags",
      );
      const values = () => split(area.value, automatic ? "\n" : undefined);
      const status = node("span", "radar-auto");
      const restore = button(
        label("restore"),
        () => {
          area.value = defaults.join("\n");
          update();
          draw();
          bulk.focus?.();
        },
        "radar-link radar-restore",
      );
      restore.setAttribute("aria-label", label("restore") + " · " + name);
      const bulk = button(
        label("bulk-edit"),
        () => {
          evidence.close();
          area.hidden = !area.hidden;
          list.hidden = !area.hidden;
          bulk.setAttribute("aria-expanded", String(!area.hidden));
          bulk.replaceChildren(
            node("span", "", label(area.hidden ? "bulk-edit" : "bulk-done")),
          );
          if (area.hidden) draw();
          else area.focus?.();
        },
        "radar-link radar-bulk",
      );
      bulk.setAttribute("aria-controls", area.id);
      bulk.setAttribute("aria-expanded", "false");
      area.hidden = true;
      const heading = node("h3", "profile-heading");
      const icon = {
        core: "layers",
        recent: "history",
        emerging: "sparkles",
        methods: "tools",
        representatives: "book",
      }[kind];
      if (icon) heading.append(ui.icon(icon));
      heading.append(node("span", "", name));
      caption.append(heading);
      if (automatic) caption.append(status, restore);
      caption.append(bulk);
      cell.append(caption, list, area);
      const explanation =
        automatic && !titles && data.evidence
          ? evidence.slot(cell, cell.id)
          : null;
      parent.append(cell);

      function paint(manual) {
        restore.hidden = !manual;
        status.textContent = label(manual ? "profile-manual" : "profile-auto");
        area.setAttribute("data-edited", String(manual));
        cell.setAttribute("data-edited", String(manual));
      }
      function update() {
        onEdit?.();
        if (automatic) paint(values().join("\n") !== defaults.join("\n"));
        changed();
      }
      function draw() {
        evidence.close();
        list.replaceChildren();
        const entries = values();
        function edit(index) {
          evidence.close();
          const original = area.value;
          const field = node(
            titles ? "textarea" : "input",
            "radar-entry-input",
          );
          if (titles) field.rows = 3;
          else field.type = "text";
          field.value = entries[index] || "";
          field.setAttribute("aria-label", name);
          const change = () => {
            const next = entries.slice();
            next[index] = field.value;
            area.value = next.join("\n");
            update();
          };
          function finish(cancel) {
            if (cancel) {
              area.value = original;
              update();
            } else change();
            draw();
            list.querySelector(".radar-add")?.focus?.();
          }
          field.addEventListener("input", change);
          field.addEventListener("keydown", (event) => {
            if (event.isComposing || !["Enter", "Escape"].includes(event.key))
              return;
            event.preventDefault();
            finish(event.key === "Escape");
          });
          const row = node(titles ? "li" : "div", "radar-entry-edit");
          row.append(
            field,
            button(label("bulk-done"), () => finish(false)),
            button(l10n.t("common-cancel"), () => finish(true)),
          );
          list.replaceChildren(row);
          field.focus?.();
        }
        for (const [i, text] of entries.entries()) {
          const row = node(
            titles ? "li" : "span",
            titles ? "radar-title-item" : "radar-tag",
          );
          const modify = evidence.entry(
            kind,
            text,
            () => edit(i),
            row,
            explanation,
            i,
          );
          const remove = button(
            "×",
            () => {
              entries.splice(i, 1);
              area.value = entries.join("\n");
              update();
              draw();
              list.querySelector(".radar-add")?.focus?.();
            },
            "radar-remove-entry",
          );
          remove.setAttribute("aria-label", label("delete") + " · " + text);
          remove.title = label("delete");
          row.append(modify, remove);
          list.append(row);
        }
        if (!entries.length && automatic && restore.hidden)
          list.append(
            node(
              titles ? "li" : "span",
              "radar-hint radar-no-entries",
              label("pending"),
            ),
          );
        const add = button(
          "+ " + label("add-entry"),
          () => edit(entries.length),
          "radar-link radar-add",
        );
        add.setAttribute("aria-label", label("add-entry") + " · " + name);
        if (titles) {
          const item = node("li", "radar-title-add");
          item.append(add);
          list.append(item);
        } else list.append(add);
      }
      area.addEventListener("input", update);
      paint(custom != null);
      draw();
      return { kind, area, values, restore, titles, draw, bulk };
    }
    const editors = [
      "core",
      "recent",
      "emerging",
      "methods",
      "representatives",
    ].map((kind) => editor(grid, kind, profile?.[kind] || []));
    const basis = group(secondary, "info", "profile-basis");
    evidence.basis(basis);
    const topics = group(secondary, "filter", "filter");
    topics.id = "profile-preferences";
    const ranges = [7, 14, 30, 60, 90];
    if (!ranges.includes(settings.days)) ranges.push(settings.days);
    const days = field(
      topics,
      "days",
      dropdown(
        ranges
          .sort((a, b) => a - b)
          .map((days) => [days, l10n.t("discovery-last-days", { days })]),
        settings.days,
      ),
    );
    const pinned = editor(topics, "pinned");
    const muted = editor(topics, "muted");
    topics.append(hint("terms"));
    if (settings.mode !== "local") {
      const privacy = node("details", "profile-privacy");
      privacy.open = settings.mode === "auto";
      privacy.append(
        node("summary", "", label(settings.mode)),
        hint("ai-data"),
      );
      topics.append(privacy);
    }
    const edits = () =>
      Object.fromEntries(
        editors
          .filter((e) => !e.restore.hidden)
          .map((e) => [e.kind, e.values()]),
      );
    const current = () => ({
      days: Number(days.value),
      profileEdits: edits(),
      pinned: pinned.values(),
      muted: muted.values(),
    });
    const snapshot = (value) =>
      JSON.stringify([
        value.days,
        ...editors.map(({ kind }) => value.profileEdits?.[kind]),
        value.pinned,
        value.muted,
      ]);
    let saved = snapshot(data.settings);
    function changed() {
      const value = current();
      refresh.disabled = snapshot(value) !== saved;
      track(value, refresh.disabled);
      if (refresh.disabled) pending.title = label("save-first");
    }
    days.addEventListener("change", () => {
      onEdit?.();
      changed();
    });
    changed();
    onSave = () => {
      saved = snapshot(current());
      changed();
      for (const editor of [...editors, pinned, muted]) editor.draw();
    };
    read = () => {
      const options = current();
      function validate({ area, values, bulk }, max, width) {
        const entries = values();
        if (entries.length > max || entries.some((v) => v.length > width)) {
          pending.textContent = l10n.t("radar-profile-invalid", { max, width });
          pending.hidden = false;
          if (area.hidden) bulk.click();
          area.focus?.();
          throw new Error("profile-settings-inline");
        }
      }
      for (const editor of editors)
        if (!editor.restore.hidden)
          validate(editor, editor.titles ? 8 : 12, editor.titles ? 450 : 180);
      validate(pinned, 30, 80);
      validate(muted, 30, 80);
      // Saving a profile never approves a provider or a broader sharing scope.
      return [options, null];
    };
    return;
  }

  const model = group(primary, "reports", "mode");
  const modes = div("radar-modes");
  modes.setAttribute("role", "radiogroup");
  modes.setAttribute("aria-label", label("mode"));
  model.append(modes);
  const limit = field(model, "limit", number(settings.limit, 1, 5));
  const aiLimit = field(model, "ai-limit", number(settings.aiLimit, 20, 40));
  const guide = hint("ai-guide");
  model.append(guide);
  const scope = destination(primary);
  const approval = div("radar-approval");
  // Never store consent, credentials or the destination in drafts. Existing
  // grants remain the service's responsibility. Only new consent sends a target.
  let granted =
    data.settings.mode === "auto" &&
    !!data.target &&
    !data.approvalNeeded &&
    !drafts.settings?.requireApproval;
  const accept = check(
    approval,
    label("auto-accept"),
    settings.mode === "auto" && granted,
  );
  accept.disabled = !data.target;
  const warning = node("p", "radar-warning", label("ai-change"));
  warning.hidden = !data.approvalNeeded;
  approval.append(warning);
  scope.append(approval);
  let mode = settings.mode;
  function selectMode(key) {
    mode = key;
    scope.hidden =
      guide.hidden =
      aiLimit.parentElement.hidden =
        mode === "local";
    approval.hidden = mode !== "auto";
    accept.checked = !approval.hidden && granted;
  }
  for (const key of ["confirm", "auto", "local"]) {
    const item = node("label", "radar-mode-option");
    const radio = input("radio", key);
    radio.name = "radar-mode";
    radio.checked = mode === key;
    radio.addEventListener("change", () => {
      if (radio.checked) {
        selectMode(key);
        changed();
      }
    });
    item.append(radio, node("span", "", label(key)));
    modes.append(item);
  }
  selectMode(mode);

  const schedule = group(secondary, "calendar", "timing");
  schedule.id = "radar-schedule";
  const frequency = field(
    schedule,
    "frequency",
    dropdown(
      [
        ["manual", label("manual-only")],
        ["daily", label("daily")],
        ["weekdays", label("weekdays")],
      ],
      settings.frequency,
    ),
  );
  const time = field(schedule, "time", input("time", settings.time));
  const notify = check(schedule, label("alert"), settings.notify);
  const catchup = hint("catchup");
  const runTimes = div("radar-run-times");
  schedule.append(runTimes, catchup);
  const renderTimes = () => {
    const format = (value) =>
      new Date(value).toLocaleString(l10n.locale(), {
        dateStyle: "medium",
        timeStyle: "short",
      });
    const last = data.lastRun ?? data.history?.[0]?.createdAt;
    const next =
      data.settings.frequency === "manual"
        ? label("manual-only")
        : data.nextRun
          ? format(data.nextRun)
          : label("inactive");
    runTimes.replaceChildren();
    if (last)
      runTimes.append(
        node("span", "", label("last-run")),
        node("strong", "", format(last)),
      );
    runTimes.append(
      node("span", "", label("next-run")),
      node("strong", "", next),
    );
  };
  const syncSchedule = () => {
    time.disabled =
      notify.disabled =
      catchup.hidden =
        frequency.value === "manual";
  };
  frequency.addEventListener("change", () => {
    syncSchedule();
    changed();
  });
  syncSchedule();
  renderTimes();

  const count = node("span", "radar-hint radar-source-count");
  count.setAttribute("aria-live", "polite");
  const feeds = group(secondary, "rss", "source", count);
  const all = check(
    feeds,
    l10n.t("discovery-all-feeds"),
    settings.feedIds === null,
  );
  const picker = div("radar-picker");
  const query = input("search", "");
  query.placeholder = l10n.t("discovery-find-source");
  query.setAttribute("aria-label", query.placeholder);
  const filters = div("radar-row");
  const choices = div("radar-sources");
  const boxes = data.sources.map((source) => [
    source,
    check(
      choices,
      source.name,
      settings.feedIds === null || settings.feedIds.includes(source.libraryId),
    ),
  ]);
  const failed = new Set(data.failedSources);
  const failures = [];
  for (const [source, box] of boxes) {
    if (!failed.delete(source.libraryId)) continue;
    failures.push(source.name);
    box.parentElement.append(
      node("span", "radar-feed-failure", label("source-failed")),
    );
  }
  // Some feeds may have disappeared since the last scan.
  const unavailable = [...failed].map((id) =>
    l10n.t("radar-source-unknown", { id }),
  );
  const failureDetails = node("details", "radar-failures radar-hint");
  const failedCount = node("summary", "");
  const failureText = node("ul", "radar-failed-list");
  failureDetails.append(failedCount, failureText);
  const matches = node("span", "radar-hint radar-source-matches");
  matches.setAttribute("aria-live", "polite");
  const required = node("p", "radar-warning", label("source-required"));
  const selected = () =>
    boxes.filter(([, box]) => box.checked).map(([source]) => source.libraryId);
  const syncSources = () => {
    picker.hidden = all.checked || !boxes.length;
    const failedNames = all.checked
      ? [...failures, ...unavailable]
      : unavailable;
    failureDetails.hidden = !failedNames.length;
    failedCount.textContent =
      label("source-failed") + " · " + failedNames.length;
    failureText.replaceChildren(
      ...failedNames.map((name) => node("li", "radar-failed-name", name)),
    );
    const total = all.checked ? boxes.length : selected().length;
    required.hidden = all.checked || total > 0;
    count.textContent = l10n.t("discovery-selected-sources", { count: total });
    const visible = boxes.filter(([, box]) => !box.parentElement.hidden);
    matches.hidden = !query.value.trim();
    selectAll.textContent = matches.hidden
      ? l10n.t("discovery-select-all")
      : label("select-matches");
    clear.textContent = label(matches.hidden ? "clear" : "clear-matches");
    matches.textContent = l10n.t("radar-source-matches", {
      matched: visible.length,
      selected: visible.filter(([, box]) => box.checked).length,
    });
    selectAll.disabled = clear.disabled = visible.length === 0;
  };
  const toggle = (value) => {
    for (const [, box] of boxes)
      if (!box.parentElement.hidden) box.checked = value;
    changed();
  };
  const selectAll = button(l10n.t("discovery-select-all"), () => toggle(true));
  const clear = button(label("clear"), () => toggle(false));
  filters.append(query, selectAll, clear);
  query.addEventListener("input", () => {
    for (const [source, box] of boxes)
      box.parentElement.hidden = !source.name
        .toLowerCase()
        .includes(query.value.trim().toLowerCase());
    syncSources();
  });
  all.addEventListener("change", changed);
  for (const [, box] of boxes) box.addEventListener("change", changed);
  picker.append(filters, matches, choices);
  feeds.append(picker, required, failureDetails);
  if (!boxes.length) feeds.append(hint("feeds-tip"));

  const current = () => ({
    frequency: frequency.value,
    time: time.value,
    notify: notify.checked,
    feedIds: all.checked ? null : selected(),
    limit: Number(limit.value),
    mode,
    aiLimit: Number(aiLimit.value),
  });
  const snapshot = (value) =>
    JSON.stringify([
      value.frequency,
      value.time,
      value.notify,
      value.feedIds && [...value.feedIds].sort((a, b) => a - b),
      value.limit,
      value.mode,
      value.mode === "local" ? null : value.aiLimit,
    ]);
  const available = new Set(data.sources.map(({ libraryId }) => libraryId));
  let saved = snapshot({
    ...data.settings,
    feedIds: data.settings.feedIds?.filter((id) => available.has(id)) ?? null,
  });
  function changed() {
    syncSources();
    const value = current();
    const requireApproval = mode === "auto" && !granted;
    const dirty =
      snapshot(value) !== saved || (requireApproval && accept.checked);
    track({ ...value, requireApproval }, dirty);
    if (!required.hidden) commit.disabled = true;
  }
  for (const field of [limit, aiLimit, time])
    field.addEventListener("input", changed);
  notify.addEventListener("change", changed);
  accept.addEventListener("change", () => {
    if (!accept.checked) granted = false;
    changed();
  });
  changed();
  read = () => {
    if (mode === "auto" && (!accept.checked || !data.target))
      throw new Error("approval");
    const value = current();
    if (mode === "local") value.aiLimit = data.settings.aiLimit;
    return [value, mode === "auto" && !granted ? data.target : null];
  };
  onSave = () => {
    warning.hidden = true;
    data.approvalNeeded = false;
    granted = mode === "auto";
    saved = snapshot(current());
    renderTimes();
  };
  return (destinationChanged) => {
    updateProvider();
    accept.disabled = !data.target;
    if (destinationChanged || data.approvalNeeded || !data.target) {
      granted = false;
    }
    // A checkbox in a suspended form does not grant permission on its own.
    accept.checked = mode === "auto" && granted;
    warning.hidden = !(destinationChanged || data.approvalNeeded);
    renderTimes();
    changed();
  };
}
