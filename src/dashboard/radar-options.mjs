import l10n from "./l10n.mjs";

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
    refreshProfile,
    save,
  },
  container,
) {
  const settings = data.settings;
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
      page.disabled = el.disabled = true;
      try {
        await save(value, authorization);
        onSave?.();
      } finally {
        page.disabled = el.disabled = false;
      }
    },
    "radar-primary",
    "check",
  );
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
    const tools = div("radar-row");
    if (profile?.updatedAt)
      tools.append(
        node(
          "span",
          "radar-hint",
          label("scan-time") +
            " " +
            new Date(profile.updatedAt).toLocaleDateString(l10n.locale()),
        ),
      );
    const refresh = button(
      label("refresh-profile"),
      async () => {
        page.disabled = commit.disabled = true;
        try {
          await refreshProfile();
        } finally {
          page.disabled = commit.disabled = false;
        }
      },
      "radar-link",
      "refresh",
    );
    tools.append(refresh);
    const interest = group(primary, "insights", "profile", tools);
    interest.append(hint("profile-info"));
    const grid = div("radar-profile-grid");
    interest.append(grid);
    const editors = [];
    for (const kind of [
      "core",
      "recent",
      "methods",
      "emerging",
      "representatives",
    ]) {
      const suggested = profile?.[kind] || [];
      const custom = settings.profileEdits?.[kind];
      const titles = kind === "representatives";
      const area = node("textarea", "radar-profile-" + kind);
      area.id = "radar-profile-" + kind;
      area.rows = titles ? 5 : 3;
      area.value = (custom ?? suggested).join("\n");
      const caption = div("radar-row");
      const title = node(
        "label",
        "",
        label(titles || kind === "methods" ? "profile-" + kind : kind),
      );
      title.setAttribute("for", area.id);
      const automatic = node("span", "radar-auto", label("profile-auto"));
      const restore = button(
        label("restore"),
        () => {
          area.value = suggested.join("\n");
          paint(false);
          changed();
          area.focus?.();
        },
        "radar-link radar-restore",
      );
      restore.setAttribute(
        "aria-label",
        label("restore") + " · " + title.textContent,
      );
      caption.append(title, automatic, restore);
      const cell = div("radar-profile-cell");
      cell.append(caption, area);
      grid.append(cell);
      // Edited subjects and paper titles may contain punctuation.
      const values = () => split(area.value, "\n");
      function paint(edited) {
        automatic.hidden = edited;
        restore.hidden = !edited;
        area.placeholder = edited ? "" : label("pending");
        area.setAttribute("data-edited", String(edited));
      }
      area.addEventListener("input", () => {
        paint(values().join("\n") !== suggested.join("\n"));
        changed();
      });
      paint(custom != null);
      editors.push({ kind, area, values, restore, titles });
    }

    interest.append(hint("language"));
    const topics = group(secondary, "filter", "filter");
    const days = field(
      topics,
      "days",
      dropdown(
        [7, 14, 30, 60, 90].map((days) => [
          days,
          l10n.t("discovery-last-days", { days }),
        ]),
        settings.days,
      ),
    );
    const pinned = field(
      topics,
      "pinned",
      input("text", settings.pinned.join(", ")),
    );
    const muted = field(
      topics,
      "muted",
      input("text", settings.muted.join(", ")),
    );
    pinned.className = "radar-pinned";
    muted.className = "radar-muted";
    topics.append(hint("terms"));
    let warning;
    if (settings.mode !== "local") {
      const scope = destination(secondary);
      warning = node("p", "radar-warning", label("ai-change"));
      warning.hidden = !data.approvalNeeded;
      scope.append(warning);
    }
    const pending = node("span", "radar-hint", label("save-first"));
    pending.setAttribute("role", "status");
    pending.hidden = true;
    controls.append(pending, commit);
    const edits = () =>
      Object.fromEntries(
        editors
          .filter((e) => !e.restore.hidden)
          .map((e) => [e.kind, e.values()]),
      );
    const current = () => ({
      days: Number(days.value),
      profileEdits: edits(),
      pinned: split(pinned.value),
      muted: split(muted.value),
    });
    let saved = JSON.stringify(current());
    function changed() {
      pending.textContent = label("save-first");
      refresh.disabled = JSON.stringify(current()) !== saved;
      pending.hidden = !refresh.disabled;
    }
    days.addEventListener("change", changed);
    pinned.addEventListener("input", changed);
    muted.addEventListener("input", changed);
    onSave = () => {
      saved = JSON.stringify(current());
      changed();
    };
    read = () => {
      const options = current();
      function validate(el, entries, max, width) {
        if (entries.length > max || entries.some((v) => v.length > width)) {
          pending.textContent = l10n.t("radar-profile-invalid", { max, width });
          pending.hidden = false;
          el.focus?.();
          throw new Error("settings");
        }
      }
      for (const { area, titles, values, restore } of editors)
        if (!restore.hidden)
          validate(area, values(), titles ? 8 : 12, titles ? 450 : 180);
      validate(pinned, options.pinned, 30, 80);
      validate(muted, options.muted, 30, 80);
      // Saving a profile never approves a provider or a broader sharing scope.
      return [{ ...data.settings, ...options }, null];
    };
    return () => {
      updateProvider?.();
      if (warning) warning.hidden = !data.approvalNeeded;
    };
  }

  controls.append(commit);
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
  const accept = check(
    approval,
    label("auto-accept"),
    settings.mode === "auto" && !!data.target && !data.approvalNeeded,
  );
  accept.disabled = !data.target;
  const warning = node("p", "radar-warning", label("ai-change"));
  warning.hidden = !data.approvalNeeded;
  approval.append(warning);
  onSave = () => {
    warning.hidden = true;
  };
  scope.append(approval);
  let mode = settings.mode;
  function selectMode(key) {
    mode = key;
    scope.hidden =
      guide.hidden =
      aiLimit.parentElement.hidden =
        mode === "local";
    approval.hidden = mode !== "auto";
    if (approval.hidden) accept.checked = false;
  }
  for (const key of ["confirm", "auto", "local"]) {
    const item = node("label", "radar-mode-option");
    const radio = input("radio", key);
    radio.name = "radar-mode";
    radio.checked = mode === key;
    radio.addEventListener("change", () => {
      if (radio.checked) selectMode(key);
    });
    item.append(radio, node("span", "", label(key)));
    modes.append(item);
  }
  selectMode(mode);

  const schedule = group(secondary, "calendar", "timing");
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
  schedule.append(hint("catchup"));
  const syncSchedule = () => {
    time.disabled = notify.disabled = frequency.value === "manual";
  };
  frequency.addEventListener("change", syncSchedule);
  syncSchedule();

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
  const empty = hint("feeds-tip");
  let boxes = [];
  const syncSources = () => {
    picker.hidden = all.checked || !boxes.length;
    count.textContent = l10n.t("discovery-selected-sources", {
      count: all.checked
        ? boxes.length
        : boxes.filter(([, box]) => box.checked).length,
    });
  };
  const toggle = (value) => {
    for (const [, box] of boxes)
      if (!box.parentElement.hidden) box.checked = value;
    syncSources();
  };
  filters.append(
    query,
    button(l10n.t("discovery-select-all"), () => toggle(true)),
    button(label("clear"), () => toggle(false)),
  );
  const filterSources = () => {
    for (const [source, box] of boxes)
      box.parentElement.hidden = !source.name
        .toLowerCase()
        .includes(query.value.trim().toLowerCase());
  };
  function refreshSources() {
    // Keep the user's checkbox edits when a new feed appears during a visit
    // to Journal Radar. An explicit selection never expands automatically.
    const draft = new Map(
      boxes.map(([source, box]) => [source.libraryId, box.checked]),
    );
    choices.replaceChildren();
    boxes = data.sources.map((source) => {
      const selected =
        draft.get(source.libraryId) ??
        (all.checked || !!settings.feedIds?.includes(source.libraryId));
      const box = check(choices, source.name, selected);
      box.addEventListener("change", syncSources);
      return [source, box];
    });
    empty.hidden = !!boxes.length;
    filterSources();
    syncSources();
  }
  query.addEventListener("input", filterSources);
  all.addEventListener("change", syncSources);
  refreshSources();
  picker.append(filters, choices);
  feeds.append(picker, empty);
  read = () => {
    if (mode === "auto" && (!accept.checked || !data.target))
      throw new Error("approval");
    return [
      {
        ...data.settings,
        frequency: frequency.value,
        time: time.value,
        notify: notify.checked,
        feedIds: all.checked
          ? null
          : boxes
              .filter(([, box]) => box.checked)
              .map(([source]) => source.libraryId),
        limit: Number(limit.value),
        mode,
        aiLimit:
          mode === "local" ? data.settings.aiLimit : Number(aiLimit.value),
      },
      mode === "auto" ? data.target : null,
    ];
  };
  return (changed) => {
    if (!data.issues) refreshSources();
    updateProvider();
    accept.disabled = !data.target;
    if (changed || data.approvalNeeded || !data.target) accept.checked = false;
    warning.hidden = !(changed || data.approvalNeeded);
  };
}
