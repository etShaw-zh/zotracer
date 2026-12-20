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
  { ui, div, node, button, data, panel, profile, refreshProfile, save },
  container,
) {
  const settings = data.settings;
  const scroll = div("radar-options");
  const page = node("fieldset", "radar-option-page");
  let onSave;
  const controls = div("radar-option-footer");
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
  container.append(scroll, controls);
  function group(title, description, aside) {
    const section = node("section", "radar-block");
    const heading = div("radar-row");
    heading.append(node("h3", "", label(title)));
    if (aside) heading.append(aside);
    section.append(heading);
    if (description)
      section.append(node("p", "radar-hint", label(description)));
    page.append(section);
    return section;
  }
  function field(parent, title, el) {
    const row = node("label", "radar-field");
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

  const destination = () => {
    const provider = div("radar-destination");
    provider.append(
      node(
        "strong",
        "",
        data.target
          ? data.target.model + " · " + data.target.endpoint
          : l10n.t("ai-not-configured"),
      ),
      button(
        l10n.t("ai-settings-title"),
        () => ui.openAISettings?.(),
        "radar-link",
        "settings",
      ),
    );
    return provider;
  };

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
    const interest = group("profile", "profile-info", tools);
    interest.append(node("p", "radar-hint", label("language")));
    const days = field(
      interest,
      "days",
      dropdown(
        [7, 14, 30, 60, 90].map((days) => [
          days,
          l10n.t("discovery-last-days", { days }),
        ]),
        settings.days,
      ),
    );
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
      const automatic = node("span", "radar-hint", label("profile-auto"));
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

    const topics = group("filter", "terms");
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
    if (settings.mode !== "local") {
      topics.append(destination(), node("p", "radar-hint", label("ai-data")));
      if (data.approvalNeeded)
        topics.append(node("p", "radar-warning", label("ai-change")));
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
    return;
  }

  controls.append(commit);
  const model = group("settings");
  const mode = field(
    model,
    "mode",
    dropdown(
      ["confirm", "auto", "local"].map((key) => [key, label(key)]),
      settings.mode,
    ),
  );
  const limit = field(model, "limit", number(settings.limit, 1, 5));
  const details = div("radar-model");
  const aiLimit = field(details, "ai-limit", number(settings.aiLimit, 20, 40));
  details.append(node("p", "radar-hint radar-model-guide", label("ai-guide")));
  const scope = div("radar-scope");
  scope.append(destination(), node("p", "radar-hint", label("ai-data")));
  const approval = div("radar-approval");
  const accept = check(
    approval,
    label("auto-accept"),
    settings.mode === "auto" && !!data.target && !data.approvalNeeded,
  );
  accept.disabled = !data.target;
  if (data.approvalNeeded) {
    const warning = node("p", "radar-warning", label("ai-change"));
    approval.append(warning);
    onSave = () => {
      warning.hidden = true;
    };
  }
  scope.append(approval);
  details.append(scope);
  model.append(details);
  const syncMode = () => {
    details.hidden = mode.value === "local";
    approval.hidden = mode.value !== "auto";
    if (approval.hidden) accept.checked = false;
  };
  mode.addEventListener("change", syncMode);
  syncMode();

  const schedule = group("timing", "catchup");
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
  const syncSchedule = () => {
    time.disabled = notify.disabled = frequency.value === "manual";
  };
  frequency.addEventListener("change", syncSchedule);
  syncSchedule();

  const feeds = group("source");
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
  const toggle = (value) => {
    for (const [, box] of boxes)
      if (!box.parentElement.hidden) box.checked = value;
  };
  filters.append(
    query,
    button(l10n.t("discovery-select-all"), () => toggle(true)),
    button(label("clear"), () => toggle(false)),
  );
  query.addEventListener("input", () => {
    for (const [source, box] of boxes)
      box.parentElement.hidden = !source.name
        .toLowerCase()
        .includes(query.value.trim().toLowerCase());
  });
  all.addEventListener("change", () => {
    picker.hidden = all.checked;
  });
  picker.hidden = all.checked;
  picker.append(filters, choices);
  feeds.append(picker);
  if (!boxes.length) feeds.append(node("p", "radar-hint", label("feeds-tip")));
  read = () => {
    if (mode.value === "auto" && (!accept.checked || !data.target))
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
        mode: mode.value,
        aiLimit:
          mode.value === "local"
            ? data.settings.aiLimit
            : Number(aiLimit.value),
      },
      mode.value === "auto" ? data.target : null,
    ];
  };
}
