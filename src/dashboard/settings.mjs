/* global Zotero, Cc, Ci */
const root = globalThis;
import L10n from "./l10n.mjs";
const tr = (id, args) => (L10n ? L10n.t(id, args) : id);
const prefix = "extensions.zotero.zotracer.dashboard.";
const RELEASES =
  "https://api.github.com/repos/etShaw-zh/zotracer/releases/latest";
const THEMES = ["light", "dark", "system"];
const LANGUAGES = [
  ["auto", "settings-language-auto"],
  ["en-US", "settings-language-en"],
  ["zh-CN", "settings-language-zh"],
  ["ja-JP", "settings-language-ja"],
  ["de-DE", "settings-language-de"],
  ["es-ES", "settings-language-es"],
  ["ko-KR", "settings-language-ko"],
  ["fr-FR", "settings-language-fr"],
  ["pt-BR", "settings-language-pt"],
];
const TABS = ["personal", "status", "app", "ai", "developer"];
// The title-bar pill lives outside the dashboard, so its prefs sit on the
// addon branch rather than the dashboard one.
const STATUS_PREFIX = "extensions.zotero.zotracer.statusWidget.";
const UPDATES_PREFIX = "extensions.zotero.zotracer.updates.";
const STATUS_METRICS = [
  ["today", "settings-status-metric-today"],
  ["week", "settings-status-metric-week"],
  ["month", "settings-status-metric-month"],
  ["streak", "settings-status-metric-streak"],
  ["total", "settings-status-metric-total"],
  ["days", "settings-status-metric-days"],
];
const STAT_ROWS = [
  ["settings-stats-activities", "activities"],
  ["settings-stats-items", "items"],
  ["settings-stats-articles", "articles"],
  ["settings-stats-journals", "journals"],
  ["settings-stats-authors", "authors"],
  ["settings-stats-contents", "contents"],
];

function validCheckTime(value) {
  const time = Number(value);
  return Number.isFinite(time) &&
    time >= Date.UTC(2020, 0, 1) &&
    time <= Date.now() + 86400000
    ? time
    : 0;
}

function parseVersion(value) {
  const match = /^v?(\d+(?:\.\d+)*)/.exec(String(value || "").trim());
  return match ? match[1].split(".").map(Number) : null;
}
function isNewer(latest, current) {
  const a = parseVersion(latest),
    b = parseVersion(current);
  if (!a || !b) return false;
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const x = a[index] || 0,
      y = b[index] || 0;
    if (x !== y) return x > y;
  }
  return false;
}
function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024)
    return tr("settings-size-mb", { size: (value / 1048576).toFixed(1) });
  if (value >= 1024)
    return tr("settings-size-kb", { size: Math.round(value / 1024) });
  return tr("settings-size-bytes", { size: value });
}
function readPref(zotero, key, fallback) {
  try {
    const value = zotero.Prefs.get(prefix + key, true);
    return value === undefined || value === null ? fallback : value;
  } catch {
    return fallback;
  }
}
function writePref(zotero, key, value) {
  try {
    zotero.Prefs.set(prefix + key, value, true);
    return true;
  } catch {
    return false;
  }
}
function readStatusPref(zotero, key, fallback) {
  try {
    const value = zotero.Prefs.get(STATUS_PREFIX + key, true);
    return value === undefined || value === null ? fallback : value;
  } catch {
    return fallback;
  }
}
function writeStatusPref(zotero, key, value) {
  try {
    zotero.Prefs.set(STATUS_PREFIX + key, value, true);
    return true;
  } catch {
    return false;
  }
}
function readUpdatesPref(zotero, key, fallback) {
  try {
    const value = zotero.Prefs.get(UPDATES_PREFIX + key, true);
    return value === undefined || value === null ? fallback : value;
  } catch {
    return fallback;
  }
}
function writeUpdatesPref(zotero, key, value) {
  try {
    zotero.Prefs.set(UPDATES_PREFIX + key, value, true);
    return true;
  } catch {
    return false;
  }
}
async function fetchLatestRelease(zotero) {
  const xhr = await zotero.HTTP.request("GET", RELEASES, {
    responseType: "json",
    timeout: 8000,
    headers: { Accept: "application/vnd.github+json" },
  });
  const release = xhr && xhr.response;
  if (!release || typeof release.tag_name !== "string")
    throw new Error("Invalid release response");
  return {
    version: release.tag_name,
    url:
      release.html_url ||
      "https://github.com/etShaw-zh/zotracer/releases/latest",
  };
}

function attach(ui, zotero, win) {
  const state = {
    tab: "personal",
    languagePending: false,
    history: { loaded: false, busy: false, value: null, error: "" },
    chartero: { loaded: false, busy: false, value: null, error: "" },
    update: { status: "idle", version: "", url: "", error: "", checkedAt: 0 },
    data: { status: "idle", mode: "", message: "", error: "" },
    stats: { status: "idle", value: null, error: "" },
    telemetry: { status: "idle", error: "", sentAt: 0 },
  };
  const updater = zotero.ZoTracer?.Updater;
  let installState = updater?.getState() || { status: "idle" };
  const updateBusy = () =>
    ["checking", "downloading", "installing"].includes(installState.status);
  const folds = {};
  const scrollPositions = new Map();
  const controlLabels = new WeakMap();
  const node = (tag, cls, text) => ui.node(tag, cls, text);
  const button = (text, action, cls = "") => {
    const element = node("button", cls, text);
    element.type = "button";
    element.addEventListener("click", action);
    return element;
  };
  function currentVersion() {
    const text = ui.byId("dashboard-version")?.textContent || "";
    return text.replace(/^v/i, "").trim();
  }
  async function getManager() {
    if (!ui.manager) ui.manager = zotero.ZoTracer.DatabaseManager.getInstance();
    await ui.manager.init();
    return ui.manager;
  }
  function pickFile(mode) {
    const title = tr(
      mode === "save" ? "settings-data-export" : "settings-data-import",
    );
    const Picker = zotero.FilePicker;
    if (typeof Picker === "function") {
      const picker = new Picker();
      picker.init(
        win,
        title,
        mode === "save" ? picker.modeSave : picker.modeOpen,
      );
      picker.appendFilter("ZoTracer data (*.sqlite)", "*.sqlite");
      if (mode === "save") picker.defaultString = "zotracer-data.sqlite";
      return Promise.resolve(picker.pick()).then((file) => file || null);
    }
    return new Promise((resolve, reject) => {
      try {
        const picker = Cc["@mozilla.org/filepicker;1"].createInstance(
          Ci.nsIFilePicker,
        );
        picker.init(
          win.browsingContext || win,
          title,
          mode === "save"
            ? Ci.nsIFilePicker.modeSave
            : Ci.nsIFilePicker.modeOpen,
        );
        picker.appendFilter("ZoTracer data (*.sqlite)", "*.sqlite");
        if (mode === "save") picker.defaultString = "zotracer-data.sqlite";
        picker.open({
          done: (result) =>
            resolve(
              result === Ci.nsIFilePicker.returnOK ||
                result === Ci.nsIFilePicker.returnReplace
                ? picker.file
                : null,
            ),
        });
      } catch (error) {
        reject(error);
      }
    });
  }
  function redraw() {
    const active = win.document?.activeElement?.id || "";
    draw();
    if (active) ui.byId(active)?.focus?.({ preventScroll: true });
  }
  function card(parent, titleId, descriptionId) {
    const section = node("section", "settings-setting");
    const label = node("div", "settings-setting-label");
    const icons = {
      "settings-appearance-title": "sun",
      "settings-language-title": "people",
      "settings-update-title": "refresh",
      "settings-data-title": "download",
      "settings-history-title": "history",
      "settings-chartero-title": "book",
      "settings-debug-title": "settings",
      "settings-telemetry-title": "share",
      "settings-stats-title": "layers",
      "settings-updates-title": "award",
    };
    if (ui.icon) label.append(ui.icon(icons[titleId] || "settings"));
    label.append(node("h3", "", tr(titleId)));
    const body = node("div", "settings-setting-controls");
    section.append(label, body);
    controlLabels.set(body, label);
    if (titleId === "settings-data-title")
      label.append(
        node("small", "settings-setting-note", tr("settings-data-merge-note")),
      );
    if (
      descriptionId &&
      titleId !== "settings-appearance-title" &&
      titleId !== "settings-language-title" &&
      ![
        "settings-history-title",
        "settings-chartero-title",
        "settings-data-title",
      ].includes(titleId)
    ) {
      const help = disclosure(
        "settings-more-info",
        "settings-details settings-row-help",
        "settings-help-" + titleId,
      );
      help.append(node("p", "settings-description", tr(descriptionId)));
      body.append(help);
    }
    parent.append(section);
    return body;
  }
  function disclosure(labelId, cls, id) {
    const details = node("details", cls);
    details.id = id;
    details.open = !!folds[id];
    const summary = node("summary", "", tr(labelId));
    if (ui.icon) summary.append(ui.icon("chevron"));
    details.append(summary);
    details.addEventListener("toggle", () => {
      if (details.isConnected !== false) folds[id] = details.open;
    });
    return details;
  }
  function iconButton(element, labelId, iconName) {
    element.className = "settings-icon-button";
    element.textContent = "";
    element.setAttribute("aria-label", tr(labelId));
    element.title = tr(labelId);
    if (ui.icon) element.append(ui.icon(iconName));
    return element;
  }
  function sectionHeading(panel, id) {
    panel.append(node("h3", "settings-section-heading", tr(id)));
  }
  function switchRow(
    parent,
    labelId,
    checked,
    onChange,
    id,
    visibleLabel = true,
  ) {
    const label = node("label", "settings-switch");
    const input = node("input", "");
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.checked = !!checked;
    input.id = id;
    input.addEventListener("change", () => onChange(input.checked));
    label.append(node("span", "", tr(labelId)), input);
    if (id.startsWith("settings-updates-") || id === "settings-status-enabled")
      label.className += " settings-switch-labeled";
    parent.append(label);
    return input;
  }
  function statusLine(parent) {
    const status = node("p", "settings-status");
    status.setAttribute("role", "status");
    const label = controlLabels.get(parent);
    if (label && !parent.className.includes("settings-version-controls"))
      label.append(status);
    else parent.append(status);
    return status;
  }

  let collectionDraft;
  let collectionSearch = "";
  let collectionsSaved = false;
  function buildCollectionPicker(panel) {
    const pref = "excludedCollections";
    if (!collectionDraft) {
      let saved;
      try {
        saved = JSON.parse(readPref(zotero, pref, "[]"));
      } catch {
        saved = [];
      }
      collectionDraft = new Set(Array.isArray(saved) ? saved : []);
    }
    const details = disclosure(
      "settings-collections-title",
      "settings-details settings-collections",
      "settings-collections",
    );
    panel.append(details);
    let built = false;
    function populate() {
      if (!details.open || built) return;
      built = true;
      const search = node("input", "settings-select");
      search.type = "search";
      search.placeholder = tr("settings-collections-search");
      search.setAttribute("aria-label", search.placeholder);
      search.id = "settings-collections-search";
      search.value = collectionSearch;
      const list = node("div", "settings-collection-list");
      const status = node("span", "settings-note");
      status.setAttribute("role", "status");
      if (collectionsSaved) status.textContent = tr("settings-updates-saved");
      const entries = [];
      for (const lib of zotero.Libraries?.getAll?.() || []) {
        if (!["user", "group"].includes(lib.libraryType)) continue;
        try {
          const items = zotero.Collections.getByLibrary(
            lib.libraryID,
            true,
          ).filter((c) => !c.deleted);
          const byId = new Map(items.map((c) => [c.id, c]));
          for (const c of items) {
            const names = [],
              seen = new Set();
            for (
              let parent = c;
              parent && !seen.has(parent.id);
              parent = byId.get(parent.parentID)
            ) {
              names.unshift(parent.name);
              seen.add(parent.id);
            }
            const path = [
              lib.name || zotero.Libraries.getName(lib.libraryID),
              ...names,
            ].join(" / ");
            const ancestors = [...seen]
              .slice(1)
              .map((id) => lib.libraryID + ":" + byId.get(id).key);
            entries.push({ key: lib.libraryID + ":" + c.key, path, ancestors });
          }
        } catch (error) {
          ui.debug?.("collections", String(error));
          status.textContent = tr("settings-updates-failed");
        }
      }
      entries.sort((a, b) => a.path.localeCompare(b.path));
      const visible = new Map();
      const syncChecks = () => {
        for (const [check, { key, ancestors }] of visible) {
          check.disabled = ancestors.some((k) => collectionDraft.has(k));
          check.checked = check.disabled || collectionDraft.has(key);
        }
        clear.disabled = !collectionDraft.size;
        apply.disabled =
          JSON.stringify([...collectionDraft].sort()) ===
          readPref(zotero, pref, "[]");
      };
      function render() {
        visible.clear();
        const query = collectionSearch.trim().toLocaleLowerCase();
        const labels = [];
        for (const { key, path, ancestors } of entries) {
          if (query && !path.toLocaleLowerCase().includes(query)) continue;
          const label = node("label", "settings-collection-option");
          const check = node("input");
          check.type = "checkbox";
          check.value = key;
          visible.set(check, { key, ancestors });
          check.addEventListener("change", () => {
            if (check.checked) collectionDraft.add(key);
            else collectionDraft.delete(key);
            collectionsSaved = false;
            syncChecks();
            status.textContent = "";
          });
          label.append(check, node("span", "", path));
          labels.push(label);
        }
        syncChecks();
        list.replaceChildren(
          ...(labels.length
            ? labels
            : [node("p", "settings-note", tr("settings-collections-empty"))]),
        );
      }
      search.addEventListener("input", () => {
        collectionSearch = search.value;
        render();
      });
      const clear = button(
        tr("settings-collections-clear"),
        () => {
          collectionDraft.clear();
          collectionsSaved = false;
          collectionSearch = search.value = "";
          status.textContent = "";
          render();
        },
        "settings-button",
      );
      clear.id = "settings-collections-clear";
      const apply = button(
        tr("settings-collections-apply"),
        async () => {
          if (
            !writePref(
              zotero,
              pref,
              JSON.stringify([...collectionDraft].sort()),
            )
          ) {
            status.textContent = tr("settings-updates-failed");
            return;
          }
          collectionSearch = search.value = "";
          collectionsSaved = true;
          status.textContent = tr("settings-updates-saved");
          render();
          await ui.loadData?.();
        },
        "button primary",
      );
      apply.id = "settings-collections-apply";
      const actions = node("div", "settings-row");
      actions.append(status, clear, apply);
      details.append(
        node("p", "settings-description", tr("settings-collections-note")),
        search,
        list,
        actions,
      );
      render();
    }
    details.addEventListener("toggle", populate);
    populate();
  }

  function buildPersonal(panel) {
    sectionHeading(panel, "settings-section-interface");
    const appearance = card(
      panel,
      "settings-appearance-title",
      "settings-appearance-description",
    );
    const group = node("div", "settings-segmented");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", tr("settings-appearance-title"));
    const current = ui.getTheme?.() || "system";
    for (const choice of THEMES) {
      const segment = button(
        tr("theme-" + choice),
        () => {
          ui.setTheme?.(choice);
          ui.debug?.("theme", choice);
          redraw();
        },
        "settings-segment",
      );
      if (ui.icon)
        segment.append(
          ui.icon({ light: "sun", dark: "moon", system: "monitor" }[choice]),
        );
      segment.dataset.themeChoice = choice;
      segment.setAttribute("aria-pressed", String(current === choice));
      group.append(segment);
    }
    appearance.append(group);

    const language = card(
      panel,
      "settings-language-title",
      "settings-language-description",
    );
    const row = node("div", "settings-row");
    const select = node("select", "settings-select");
    select.id = "settings-language";
    select.setAttribute("aria-label", tr("settings-language-title"));
    for (const [value, labelId] of LANGUAGES) {
      const option = node("option", "", tr(labelId));
      option.value = value;
      select.append(option);
    }
    select.value = readPref(zotero, "language", "auto");
    select.addEventListener("change", () => {
      writePref(zotero, "language", select.value);
      state.languagePending = true;
      ui.debug?.("language", select.value);
      redraw();
    });
    const reload = button(
      tr("settings-language-reload"),
      () => win.location.reload(),
      "settings-button",
    );
    reload.id = "settings-language-reload";
    reload.hidden = !state.languagePending;
    row.append(select, reload);
    language.append(row);
    if (state.languagePending)
      language.append(
        node("p", "settings-note", tr("settings-language-pending")),
      );
  }

  function buildStatusPanel(panel) {
    buildStatusBar(panel);
    buildUpdates(panel);
  }

  function settingRow(parent, labelId, noteId = "") {
    const row = node("section", "settings-setting");
    const label = node("div", "settings-setting-label");
    label.append(node("h3", "", tr(labelId)));
    if (noteId) label.append(node("span", "settings-setting-note", tr(noteId)));
    const controls = node("div", "settings-setting-controls");
    row.append(label, controls);
    parent.append(row);
    return controls;
  }

  function settingSwitch(parent, labelId, checked, onChange, id, noteId = "") {
    const controls = settingRow(parent, labelId, noteId);
    return switchRow(controls, labelId, checked, onChange, id, false);
  }

  function settingSelect(
    parent,
    labelId,
    values,
    fallback,
    key,
    renderPreview,
  ) {
    const controls = settingRow(parent, labelId);
    const select = node("select", "settings-select");
    select.id = "settings-status-" + key;
    select.setAttribute("aria-label", tr(labelId));
    for (const [value, optionId] of values) {
      const option = node("option", "", tr(optionId));
      option.value = value;
      select.append(option);
    }
    select.value = readStatusPref(zotero, key, fallback);
    select.addEventListener("change", () => {
      writeStatusPref(zotero, key, select.value);
      ui.debug?.("status bar " + key, select.value);
      renderPreview();
    });
    controls.append(select);
    return select;
  }

  function buildStatusBar(panel) {
    sectionHeading(panel, "settings-section-status");
    settingSwitch(
      panel,
      "settings-status-title",
      readStatusPref(zotero, "enabled", true) !== false,
      (checked) => {
        writeStatusPref(zotero, "enabled", checked);
        ui.debug?.("status bar visible", checked);
      },
      "settings-status-enabled",
      "settings-status-description",
    );
    const preview = node("output", "status-preview");
    let summary;
    function renderPreview() {
      preview.textContent = [primary, secondary]
        .filter((s) => s.value !== "none")
        .map((s) => {
          const label = STATUS_METRICS.find(([k]) => k === s.value)?.[1];
          return label
            ? tr(label) + " " + (summary ? ui.compact(summary[s.value]) : "…")
            : "";
        })
        .join("  ·  ");
    }
    const primary = settingSelect(
      panel,
      "settings-status-primary",
      STATUS_METRICS,
      "today",
      "primary",
      renderPreview,
    );
    const secondary = settingSelect(
      panel,
      "settings-status-secondary",
      [...STATUS_METRICS, ["none", "settings-status-metric-none"]],
      "streak",
      "secondary",
      renderPreview,
    );
    panel.append(preview);
    preview.hidden = true;
    ui.manager
      ?.getActivitySummary?.()
      .then((data) => {
        summary = data;
        renderPreview();
        preview.hidden = false;
      })
      .catch(() => {});
  }

  function buildUpdates(panel) {
    sectionHeading(panel, "settings-section-updates");
    settingSwitch(
      panel,
      "settings-updates-badges",
      readUpdatesPref(zotero, "badges", true) !== false,
      (checked) => {
        writeUpdatesPref(zotero, "badges", checked);
        ui.debug?.("badge alerts", checked);
      },
      "settings-updates-badges",
    );
    settingSwitch(
      panel,
      "settings-updates-rediscover",
      readUpdatesPref(zotero, "rediscover", true) !== false,
      async (checked) => {
        writeUpdatesPref(zotero, "rediscover", checked);
        if (!checked) return;
        status.textContent = tr("settings-updates-saving");
        try {
          const manager = await getManager();
          await manager.ensureRediscoverNotification?.();
          status.textContent = tr("settings-updates-saved");
        } catch {
          status.textContent = tr("settings-updates-failed");
        }
      },
      "settings-updates-rediscover",
      "settings-updates-rediscover-note",
    );
    settingSwitch(
      panel,
      "settings-updates-related",
      readUpdatesPref(zotero, "related", false) === true,
      (checked) => writeUpdatesPref(zotero, "related", checked),
      "settings-updates-related",
    );
    const status = node("p", "settings-status");
    status.setAttribute("role", "status");
    const reportToggle = (kind, labelId, key, fallback) => {
      settingSwitch(
        panel,
        labelId,
        readUpdatesPref(zotero, key, fallback) === true,
        async (checked) => {
          writeUpdatesPref(zotero, key, checked);
          if (!checked) return;
          status.textContent = tr("settings-updates-saving");
          try {
            const manager = await getManager();
            await manager.ensureReportNotification?.(kind);
            status.textContent = tr("settings-updates-saved");
          } catch {
            status.textContent = tr("settings-updates-failed");
          }
        },
        labelId,
      );
    };
    reportToggle("month", "settings-updates-monthly", "monthlyReview", true);
    reportToggle("year", "settings-updates-annual", "annualReview", true);

    settingSwitch(
      panel,
      "settings-updates-releases",
      readUpdatesPref(zotero, "releases", true) !== false,
      (checked) => writeUpdatesPref(zotero, "releases", checked),
      "settings-updates-releases",
    );
    panel.append(status);
  }

  function buildUpdate(panel) {
    sectionHeading(panel, "settings-section-registry");
    settingSwitch(
      panel,
      "settings-registry-auto",
      readPref(zotero, "registryAutoUpdate", true) !== false,
      (checked) => writePref(zotero, "registryAutoUpdate", checked),
      "settings-registry-auto",
      "settings-registry-auto-description",
    );
    const recommendations = settingSwitch(
      panel,
      "settings-journal-recommendations",
      readPref(zotero, "journalRecommendations", true) !== false,
      (checked) => {
        if (writePref(zotero, "journalRecommendations", checked)) return;
        recommendations.checked =
          readPref(zotero, "journalRecommendations", true) !== false;
        ui.notice?.(tr("settings-updates-failed"), "error");
      },
      "settings-journal-recommendations",
      "settings-journal-recommendations-description",
    );
    sectionHeading(panel, "settings-section-update");
    const update = card(panel, "settings-update-auto", null);
    switchRow(
      update,
      "settings-update-auto",
      readPref(zotero, "autoUpdate", false) === true,
      (checked) => {
        writePref(zotero, "autoUpdate", checked);
        ui.debug?.("automatic update checks", checked);
      },
      "settings-auto-update",
    );
    const versionRow = card(panel, "settings-current-version", null);
    versionRow.className += " settings-version-controls";
    const actions = node("div", "settings-row");
    const check = button(
      state.update.status === "checking"
        ? tr("settings-update-checking")
        : tr("settings-update-check"),
      () => void checkUpdate(),
      "settings-button",
    );
    check.id = "settings-check-update";
    iconButton(check, "settings-update-check", "refresh");
    check.disabled = state.update.status === "checking" || updateBusy();
    const whatsNew = button(
      tr("whats-new-settings"),
      () => ui.openWhatsNewForCurrentVersion?.(),
      "settings-button",
    );
    whatsNew.id = "settings-whats-new";
    actions.append(check, whatsNew);
    versionRow.append(actions);
    const updateStatus = statusLine(versionRow);
    updateStatus.textContent = "ZoTracer v" + currentVersion();
    updateStatus.setAttribute("aria-live", "polite");
    if (updateBusy()) {
      const key =
        installState.status === "checking"
          ? "settings-update-checking"
          : installState.status === "installing"
            ? "settings-update-installing"
            : "settings-update-downloading";
      updateStatus.textContent = tr(key, {
        progress:
          installState.percent === null ? "" : installState.percent + "%",
      });
      if (installState.status === "downloading") {
        const progress = node("progress");
        progress.id = "settings-update-progress";
        progress.max = 100;
        if (installState.percent !== null)
          progress.value = installState.percent;
        progress.setAttribute("aria-label", tr("settings-update-download"));
        updateStatus.append(" ", progress);
      }
    } else if (installState.status === "complete") {
      updateStatus.textContent = tr("settings-update-complete", {
        version: installState.version,
      });
    } else if (state.update.status === "checking") {
      updateStatus.textContent = tr("settings-update-checking");
    } else if (
      installState.status === "failed" ||
      state.update.status === "available"
    ) {
      updateStatus.textContent =
        installState.status === "failed"
          ? tr("settings-update-install-failed", {
              error: installState.error,
            })
          : tr("settings-update-available", {
              version: state.update.version,
            });
      const download = button(
        tr(
          installState.status === "failed"
            ? "settings-update-retry"
            : "settings-update-download",
        ),
        () =>
          updater ? void updater.install() : zotero.launchURL(state.update.url),
        "settings-button",
      );
      download.id = "settings-update-download";
      updateStatus.append(" ", download);
      if (updater && state.update.url) {
        const manual = button(
          tr("settings-update-manual"),
          () => zotero.launchURL(state.update.url),
          "settings-button",
        );
        manual.id = "settings-update-manual";
        updateStatus.append(" ", manual);
      }
    } else if (state.update.status === "failed") {
      updateStatus.textContent = tr("settings-update-failed", {
        error: state.update.error,
      });
    } else if (state.update.status === "current") {
      updateStatus.textContent = tr("settings-update-current", {
        version: state.update.version,
      });
    }
    if (state.update.checkedAt)
      check.title = tr("settings-update-last", {
        time: new Date(state.update.checkedAt).toLocaleString(
          L10n?.locale?.() || "en-US",
        ),
      });
  }
  function buildApp(panel) {
    sectionHeading(panel, "settings-section-backup");
    const data = card(
      panel,
      "settings-data-title",
      "settings-data-description",
    );
    const dataRow = node("div", "settings-row");
    const exportButton = button(
      tr("settings-data-export"),
      () => void exportData(),
      "settings-button",
    );
    exportButton.id = "settings-data-export";
    if (ui.icon) exportButton.append(ui.icon("download"));
    exportButton.disabled = state.data.status === "busy";
    const importButton = button(
      tr("settings-data-import"),
      () => void importData(),
      "settings-button",
    );
    importButton.id = "settings-data-import";
    if (ui.icon) importButton.append(ui.icon("upload"));
    importButton.disabled = state.data.status === "busy";
    dataRow.append(exportButton, importButton);
    data.append(dataRow);
    const dataStatus = statusLine(data);
    if (state.data.status === "busy")
      dataStatus.textContent = tr(
        state.data.mode === "import"
          ? "settings-data-importing"
          : "settings-data-exporting",
      );
    else if (state.data.status === "failed")
      dataStatus.textContent = tr("settings-data-failed", {
        error: state.data.error,
      });
    else if (state.data.message) dataStatus.textContent = state.data.message;

    sectionHeading(panel, "settings-section-recovery");
    const history = card(
      panel,
      "settings-history-title",
      "settings-history-description",
    );
    const recheck = button(
      tr("settings-history-check"),
      () => void recheckHistory(),
      "settings-button",
    );
    recheck.id = "settings-history-check";
    iconButton(recheck, "settings-history-check", "refresh");
    recheck.disabled =
      state.history.busy || state.history.value?.status === "running";
    history.append(recheck);
    const recoveryStatus = statusLine(history);
    const value = state.history.value;
    if (state.history.error || value?.status === "failed")
      recoveryStatus.textContent = tr("settings-history-failed", {
        error: state.history.error || value.error,
      });
    else if (state.history.busy || value?.status === "running")
      recoveryStatus.textContent = tr("settings-history-running", {
        processed: ui.compact((value?.imported || 0) + (value?.skipped || 0)),
        total: ui.compact(value?.total || 0),
      });
    else if (value?.status === "complete")
      recoveryStatus.textContent = tr("settings-history-complete", {
        imported: ui.compact(value.imported),
        skipped: ui.compact(value.skipped),
      });
    else recoveryStatus.textContent = tr("settings-history-pending");

    {
      const chartero = card(
        panel,
        "settings-chartero-title",
        "settings-chartero-description",
      );
      const recheck = button(
        tr("settings-chartero-check"),
        () => void recheckChartero(),
        "settings-button",
      );
      recheck.id = "settings-chartero-check";
      iconButton(recheck, "settings-chartero-check", "refresh");
      recheck.disabled =
        state.chartero.busy || state.chartero.value?.status === "running";
      chartero.append(recheck);
      const recoveryStatus = statusLine(chartero);
      const value = state.chartero.value;
      if (state.chartero.error || value?.status === "failed")
        recoveryStatus.textContent = tr("settings-chartero-failed", {
          error: state.chartero.error || value.error,
        });
      else if (state.chartero.busy || value?.status === "running")
        recoveryStatus.textContent = tr("settings-chartero-running", {
          processed: ui.compact(
            value?.processed ?? (value?.imported || 0) + (value?.skipped || 0),
          ),
          total: ui.compact(value?.total || 0),
        });
      else if (value?.status === "complete")
        recoveryStatus.textContent = tr("settings-chartero-complete", {
          imported: ui.compact(value.imported),
          skipped: ui.compact(value.skipped),
        });
      else recoveryStatus.textContent = tr("settings-chartero-pending");
    }
  }

  function buildDeveloper(panel) {
    const debug = card(
      panel,
      "settings-debug-title",
      "settings-debug-description",
    );
    switchRow(
      debug,
      "settings-debug-enable",
      readPref(zotero, "debugLogging", false) === true,
      (checked) => {
        writePref(zotero, "debugLogging", checked);
        ui.debug?.("debug logging", checked);
      },
      "settings-debug-logging",
    );
    buildTelemetry(panel);
    buildOnboarding(panel);
  }

  function buildOnboarding(panel) {
    const guide = card(
      panel,
      "settings-onboarding-title",
      "settings-onboarding-description",
    );
    const status = node("p", "settings-status");
    status.id = "settings-onboarding-status";
    status.setAttribute("role", "status");
    status.hidden = true;
    const reopen = button(
      tr("settings-onboarding-reopen"),
      () => {
        writePref(zotero, "onboardingCompleted", false);
        const gate = ui.onboardingGate;
        if (gate && typeof gate.open === "function") {
          // The guide covers the dashboard; no status line is needed.
          status.hidden = true;
          status.textContent = "";
          void Promise.resolve(gate.open()).catch(() => {
            status.hidden = false;
            status.textContent = tr("settings-onboarding-reopened");
          });
          return;
        }
        status.hidden = false;
        status.textContent = tr("settings-onboarding-reopened");
      },
      "settings-button",
    );
    reopen.id = "settings-onboarding-reopen";
    guide.append(reopen, status);
  }

  async function sendTelemetrySnapshot() {
    if (!ui.telemetry) return;
    state.telemetry = { status: "sending", error: "", sentAt: 0 };
    redraw();
    try {
      let stats = state.stats.value;
      let historyStatus = state.history.value;
      let charteroStatus = state.chartero.value;
      try {
        const manager = await getManager();
        if (!stats) stats = await manager.getStatistics();
        if (!historyStatus)
          historyStatus = await manager.getHistoryBackfillStatus?.();
        if (!charteroStatus)
          charteroStatus = await manager.getCharteroImportStatus?.();
      } catch {
        /* Telemetry preview falls back cleanly if storage stats fail. */
      }
      await ui.telemetry.sendNow({ stats, historyStatus, charteroStatus });
      state.telemetry = {
        status: "sent",
        error: "",
        sentAt: ui.telemetry.getLastSentAt?.() || Date.now(),
      };
    } catch (error) {
      state.telemetry = {
        status: "failed",
        error: error?.message || String(error),
        sentAt: 0,
      };
    }
    if (!win.closed && ui.view === "settings") redraw();
  }

  function buildTelemetry(panel) {
    const tel = card(
      panel,
      "settings-telemetry-title",
      "settings-telemetry-description",
    );
    const telPrefix = "extensions.zotero.zotracer.telemetry.";
    const enabled = ui.telemetry
      ? ui.telemetry.isEnabled()
      : (() => {
          try {
            return zotero.Prefs.get(telPrefix + "enabled", true) === true;
          } catch {
            return false;
          }
        })();
    const endpoint = ui.telemetry
      ? ui.telemetry.getEndpoint()
      : (() => {
          try {
            return String(zotero.Prefs.get(telPrefix + "endpoint", true) || "");
          } catch {
            return "";
          }
        })();
    const lastSentAt = ui.telemetry
      ? ui.telemetry.getLastSentAt()
      : Number(
          (() => {
            try {
              return zotero.Prefs.get(telPrefix + "lastSentAt", true) || 0;
            } catch {
              return 0;
            }
          })(),
        ) || 0;

    switchRow(
      tel,
      "settings-telemetry-enable",
      enabled,
      (checked) => {
        if (ui.telemetry) ui.telemetry.setEnabled(checked);
        else {
          try {
            zotero.Prefs.set(telPrefix + "enabled", Boolean(checked), true);
          } catch {
            /* Ignore pref write errors in partial mocks. */
          }
        }
        state.telemetry = { status: "idle", error: "", sentAt: 0 };
        ui.debug?.("telemetry enabled", checked);
        redraw();
      },
      "settings-telemetry-enabled",
    );

    let validEndpoint = Boolean(endpoint.trim());
    if (validEndpoint && ui.telemetry?.validateEndpoint) {
      try {
        ui.telemetry.validateEndpoint(endpoint);
      } catch {
        validEndpoint = false;
      }
    }
    const sendBtn = button(
      tr("settings-telemetry-send"),
      () => void sendTelemetrySnapshot(),
      "settings-button",
    );
    sendBtn.id = "settings-telemetry-send";
    sendBtn.disabled =
      !enabled || !validEndpoint || state.telemetry.status === "sending";
    tel.append(sendBtn);

    const status = statusLine(tel);
    if (state.telemetry.status === "sending") {
      status.textContent = tr("settings-telemetry-sending");
    } else if (state.telemetry.status === "failed") {
      status.textContent = tr("settings-telemetry-failed", {
        error: state.telemetry.error,
      });
    } else if (state.telemetry.status === "sent") {
      status.textContent = tr("settings-telemetry-sent");
    } else if (!enabled) {
      status.textContent = tr("settings-telemetry-disabled");
    } else if (!endpoint.trim()) {
      status.textContent = tr("settings-telemetry-no-endpoint");
    } else if (lastSentAt > 0) {
      status.textContent = tr("settings-telemetry-last-sent", {
        date: ui.date
          ? ui.date(lastSentAt, {
              year: "numeric",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          : new Date(lastSentAt).toLocaleString(),
      });
    } else {
      status.textContent = tr("settings-telemetry-enabled-never");
    }

    const details = disclosure(
      "settings-telemetry-details",
      "settings-details settings-telemetry-details",
      "settings-telemetry-details",
    );
    const endpointWrap = node("div", "settings-telemetry-endpoint-row");
    const endpointLabel = node(
      "label",
      "settings-telemetry-endpoint-label",
      tr("settings-telemetry-endpoint-label"),
    );
    endpointLabel.setAttribute("for", "settings-telemetry-endpoint");
    const endpointInput = node("input", "settings-select");
    endpointInput.id = "settings-telemetry-endpoint";
    endpointInput.type = "url";
    endpointInput.value = endpoint;
    endpointInput.placeholder = tr("settings-telemetry-endpoint-placeholder");
    endpointInput.addEventListener("change", () => {
      try {
        if (ui.telemetry) {
          ui.telemetry.setEndpoint(endpointInput.value);
        } else {
          zotero.Prefs.set(
            telPrefix + "endpoint",
            String(endpointInput.value || "").trim(),
            true,
          );
        }
        state.telemetry = { status: "idle", error: "", sentAt: 0 };
      } catch (error) {
        state.telemetry = {
          status: "failed",
          error: tr("settings-telemetry-endpoint-invalid"),
          sentAt: 0,
        };
        ui.debug?.("telemetry endpoint", error?.message || String(error));
      }
      redraw();
    });
    endpointWrap.append(endpointLabel, endpointInput);
    details.append(endpointWrap);

    const preview = node("pre", "settings-telemetry-preview");
    preview.id = "settings-telemetry-preview";
    if (ui.telemetry?.previewPayload) {
      const renderPreview = (allTime) => {
        const payload = ui.telemetry.previewPayload({
          allTime,
          stats: state.stats.value,
          historyStatus: state.history.value,
          charteroStatus: state.chartero.value,
        });
        preview.textContent = JSON.stringify(payload, null, 2);
      };
      renderPreview();
      if (ui.manager?.getTelemetrySummary)
        details.addEventListener("toggle", () => {
          if (details.open)
            void ui.manager
              .getTelemetrySummary()
              .then(renderPreview)
              .catch(() => {});
        });
    }
    details.append(preview);
    tel.append(details);
  }
  function buildStatistics(panel, technical = false) {
    const stats = disclosure(
      technical ? "settings-technical-title" : "settings-stats-title",
      "settings-details settings-statistics",
      technical ? "settings-technical-details" : "settings-statistics-details",
    );
    panel.append(stats);

    const refresh = button(
      tr("settings-stats-refresh"),
      () => void loadStats(),
      "settings-button",
    );
    refresh.id = "settings-stats-refresh";
    if (!technical) stats.append(refresh);
    iconButton(refresh, "settings-stats-refresh", "refresh");
    const status = statusLine(stats);
    if (state.stats.status === "loading")
      status.textContent = tr("settings-stats-loading");
    else if (state.stats.status === "failed")
      status.textContent = tr("settings-stats-failed", {
        error: state.stats.error,
      });
    const value = state.stats.value;
    if (!value) return;
    const list = node("dl", "settings-stats");
    for (const [labelId, key] of technical ? [] : STAT_ROWS) {
      const row = node("div", "settings-stat");
      row.append(
        node("dt", "", tr(labelId)),
        node("dd", "", ui.compact(Number(value[key]) || 0)),
      );
      list.append(row);
    }
    const unknown = tr("settings-stats-unknown");
    const extras = [
      ["settings-stats-schema", String(value.schemaVersion ?? unknown)],
      ["settings-stats-size", value.bytes ? formatBytes(value.bytes) : unknown],
      ["settings-stats-path", value.path || unknown],
    ];
    for (const [labelId, text] of technical
      ? extras.filter(([id]) => id !== "settings-stats-size")
      : extras.filter(([id]) => id === "settings-stats-size")) {
      const row = node("div", "settings-stat");
      row.append(node("dt", "", tr(labelId)), node("dd", "", text));
      list.append(row);
    }
    stats.append(list);
  }

  function draw() {
    if (ui.settingsTab && TABS.includes(ui.settingsTab)) {
      state.tab = ui.settingsTab;
      delete ui.settingsTab;
    }
    const host = ui.byId("settings-view");
    if (!host) return;
    for (const panel of host.querySelectorAll?.(".settings-panel") || []) {
      if (!panel.hidden)
        scrollPositions.set(panel.dataset.settingsPanel, panel.scrollTop);
    }
    host.replaceChildren();
    const layout = node("div", "settings-layout");
    const tabs = ui.byId("settings-toolbar") || node("div", "settings-tabs");
    tabs.replaceChildren();
    tabs.hidden = ui.view !== "settings";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", tr("settings-nav-label"));
    const panels = node("div", "settings-panels");
    for (const name of TABS) {
      const tab = button(
        tr("settings-tab-" + name),
        () => {
          state.tab = name;
          redraw();
        },
        "settings-tab",
      );
      if (ui.icon)
        tab.append(
          ui.icon(
            {
              personal: "settings",
              status: "monitor",
              app: "layers",
              ai: "sparkles",
              developer: "settings",
            }[name],
          ),
        );
      tab.id = "settings-tab-" + name;
      tab.dataset.settingsTab = name;
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
          return;
        event.preventDefault();
        const index = TABS.indexOf(state.tab);
        state.tab =
          event.key === "Home"
            ? TABS[0]
            : event.key === "End"
              ? TABS.at(-1)
              : TABS[
                  (index +
                    (event.key === "ArrowRight" ? 1 : -1) +
                    TABS.length) %
                    TABS.length
                ];
        redraw();
        ui.byId("settings-tab-" + state.tab)?.focus?.();
      });
      tab.setAttribute("role", "tab");
      tab.setAttribute("tabindex", state.tab === name ? "0" : "-1");
      tab.setAttribute("aria-selected", String(state.tab === name));
      tab.setAttribute("aria-controls", "settings-panel-" + name);
      tabs.append(tab);
      const panel = node("section", "settings-panel");
      panel.id = "settings-panel-" + name;
      panel.dataset.settingsPanel = name;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
      panel.hidden = state.tab !== name;
      panels.append(panel);
    }
    if (!ui.byId("settings-toolbar")) layout.append(tabs);
    layout.append(panels);
    host.append(layout);
    buildPersonal(panels.children[0]);
    buildCollectionPicker(panels.children[0]);
    buildUpdate(panels.children[0]);
    buildStatusPanel(panels.children[1]);
    buildApp(panels.children[2]);
    const recoveryHelp = disclosure(
      "settings-recovery-scope",
      "settings-details",
      "settings-recovery-help",
    );
    recoveryHelp.append(
      node("p", "settings-description", tr("settings-recovery-description")),
    );
    panels.children[2].append(recoveryHelp);
    buildStatistics(panels.children[2]);
    ui.renderAISettings?.(panels.children[3]);
    buildDeveloper(panels.children[4]);
    buildStatistics(panels.children[4], true);
    for (const panel of panels.children) {
      if (!panel.hidden)
        panel.scrollTop = scrollPositions.get(panel.dataset.settingsPanel) || 0;
    }
    const back = ui.byId("return-to-radar");
    if (back) back.hidden = !ui.hasSuspendedRadar?.();
  }

  async function checkUpdate({ silent = false } = {}) {
    if (updateBusy() || state.update.status === "checking") return;
    installState = { status: "idle" };
    state.update = { ...state.update, status: "checking", error: "" };
    if (!silent) redraw();
    try {
      const release = await fetchLatestRelease(zotero);
      const newer = isNewer(release.version, currentVersion());
      state.update = {
        status: newer ? "available" : "current",
        version: release.version,
        url: release.url,
        error: "",
        checkedAt: Date.now(),
      };
      // Gecko integer preferences are signed 32-bit; epoch milliseconds must be text.
      writePref(zotero, "lastUpdateCheck", String(state.update.checkedAt));
      ui.debug?.("update check", state.update.status, release.version);
      if (newer && silent)
        ui.notice?.(
          tr("settings-update-available", { version: release.version }),
          "success",
        );
    } catch (error) {
      state.update = {
        ...state.update,
        status: "failed",
        error: error?.message || String(error),
        checkedAt: Date.now(),
      };
      ui.debug?.("update check failed", state.update.error);
    }
    if (ui.view === "settings") redraw();
  }

  let historyTimer;
  win.addEventListener?.("unload", () => root.clearTimeout(historyTimer), {
    once: true,
  });
  async function loadHistory() {
    state.history.loaded = true;
    root.clearTimeout(historyTimer);
    try {
      const manager = await getManager();
      state.history.value = await manager.getHistoryBackfillStatus();
      state.history.error = "";
    } catch (error) {
      state.history.error = error?.message || String(error);
    }
    if (!win.closed && ui.view === "settings") {
      redraw();
      if (state.history.busy || state.history.value?.status === "running")
        historyTimer = root.setTimeout(() => void loadHistory(), 1000);
    }
  }
  async function recheckHistory() {
    state.history.busy = true;
    state.history.error = "";
    redraw();
    try {
      const manager = await getManager();
      const pending = manager.startHistoryBackfill(true);
      void loadHistory();
      state.history.value = await pending;
      await ui.loadData?.();
      await loadStats();
    } catch (error) {
      state.history.error = error?.message || String(error);
    } finally {
      state.history.busy = false;
      redraw();
    }
  }

  let charteroTimer;
  win.addEventListener?.("unload", () => root.clearTimeout(charteroTimer), {
    once: true,
  });
  async function loadChartero() {
    state.chartero.loaded = true;
    root.clearTimeout(charteroTimer);
    try {
      const manager = await getManager();
      state.chartero.value = await manager.getCharteroImportStatus();
      state.chartero.error = "";
    } catch (error) {
      state.chartero.error = error?.message || String(error);
    }
    if (!win.closed && ui.view === "settings") {
      redraw();
      if (state.chartero.busy || state.chartero.value?.status === "running")
        charteroTimer = root.setTimeout(() => void loadChartero(), 1000);
    }
  }
  async function recheckChartero() {
    state.chartero.busy = true;
    state.chartero.error = "";
    redraw();
    try {
      const manager = await getManager();
      const pending = manager.startCharteroImport(true);
      void loadChartero();
      state.chartero.value = await pending;
      await ui.loadData?.();
      await loadStats();
    } catch (error) {
      state.chartero.error = error?.message || String(error);
    } finally {
      state.chartero.busy = false;
      redraw();
    }
  }

  async function loadStats() {
    state.stats = { status: "loading", value: state.stats.value, error: "" };
    redraw();
    try {
      const manager = await getManager();
      state.stats = {
        status: "idle",
        value: await manager.getStatistics(),
        error: "",
      };
    } catch (error) {
      state.stats = {
        status: "failed",
        value: null,
        error: error?.message || String(error),
      };
    }
    redraw();
  }

  async function exportData() {
    let file;
    try {
      file = await pickFile("save");
    } catch (error) {
      state.data = {
        status: "failed",
        mode: "export",
        message: "",
        error: error?.message || String(error),
      };
      redraw();
      return;
    }
    if (!file) {
      state.data = {
        status: "idle",
        mode: "",
        message: tr("settings-data-cancelled"),
        error: "",
      };
      redraw();
      return;
    }
    const path = file.path || String(file);
    state.data = { status: "busy", mode: "export", message: "", error: "" };
    redraw();
    try {
      // The database layer replaces an existing target after the save picker
      // confirmed the overwrite.
      const manager = await getManager();
      const result = await manager.exportDatabase(path);
      ui.debug?.("exported", result.path || path);
      state.data = {
        status: "idle",
        mode: "",
        message: tr("settings-data-exported", {
          size: formatBytes(result.bytes),
          path: result.path || path,
        }),
        error: "",
      };
    } catch (error) {
      state.data = {
        status: "failed",
        mode: "export",
        message: "",
        error: error?.message || String(error),
      };
    }
    redraw();
  }

  async function importData() {
    let file;
    try {
      file = await pickFile("open");
    } catch (error) {
      state.data = {
        status: "failed",
        mode: "import",
        message: "",
        error: error?.message || String(error),
      };
      redraw();
      return;
    }
    if (!file) {
      state.data = {
        status: "idle",
        mode: "",
        message: tr("settings-data-cancelled"),
        error: "",
      };
      redraw();
      return;
    }
    state.data = { status: "busy", mode: "import", message: "", error: "" };
    redraw();
    try {
      const manager = await getManager();
      const result = await manager.importDatabase(file.path || String(file));
      const added =
        (result.activities || 0) + (result.items || 0) + (result.articles || 0);
      ui.debug?.("imported", JSON.stringify(result));
      state.data = {
        status: "idle",
        mode: "",
        message: added
          ? tr("settings-data-imported", {
              activities: ui.compact(result.activities || 0),
              items: ui.compact(result.items || 0),
              skipped: ui.compact(result.skipped || 0),
            })
          : tr("settings-data-nothing", {
              skipped: ui.compact(result.skipped || 0),
            }),
        error: "",
      };
      await ui.loadData?.();
    } catch (error) {
      state.data = {
        status: "failed",
        mode: "import",
        message: "",
        error: error?.message || String(error),
      };
    }
    redraw();
  }

  ui.debug = (message, ...args) => {
    if (message === "load activity data")
      zotero.ZoTracer?.Diagnostics?.record("dashboard.load");
    if (readPref(zotero, "debugLogging", false) !== true) return;
    try {
      zotero.debug?.("[ZoTracer] " + message, ...args);
    } catch {
      /* logging must never break the dashboard */
    }
  };
  ui.currentSettingsTab = () => state.tab;
  ui.openAISettings = function () {
    state.tab = "ai";
    ui.switchView("settings");
  };
  ui.renderSettings = function () {
    draw.call(this);
    void loadHistory();
    void loadChartero();
    if (state.stats.status === "idle" && !state.stats.value) void loadStats();
    if (state.update.status === "idle") {
      state.update = {
        ...state.update,
        checkedAt: validCheckTime(readPref(zotero, "lastUpdateCheck", 0)),
      };
      redraw();
    }
  };
  const unsubscribeUpdate = updater?.subscribe((value) => {
    installState = value;
    if (!win.closed && ui.view === "settings" && value.status !== "idle")
      redraw();
  });
  win.addEventListener?.("unload", () => unsubscribeUpdate?.(), {
    once: true,
  });
  const bind = ui.bind;
  ui.bind = function () {
    bind.call(this);
    if (installState.status === "complete")
      ui.notice?.(
        tr("settings-update-complete", { version: installState.version }),
        "success",
      );
    // Ensure a newly opened dashboard gains recovered rows once startup work ends.
    // When the onboarding gate is active, it owns recovery and the initial loadData().
    if (!ui.onboardingActive) {
      void (async () => {
        const manager = await getManager();
        const before = await manager.getHistoryBackfillStatus();
        const charteroBefore = await manager.getCharteroImportStatus();
        const [result, charteroResult] = await Promise.all([
          manager.startHistoryBackfill(),
          manager.startCharteroImport(),
        ]);
        if (
          !win.closed &&
          ((result && before?.status !== "complete") ||
            (charteroResult && charteroBefore?.status !== "complete"))
        ) {
          await ui.loadData?.();
          if (ui.view === "settings") {
            await loadHistory();
            await loadChartero();
          }
        }
      })().catch((error) =>
        ui.debug?.("history recovery", error?.message || String(error)),
      );
    }
    if (readPref(zotero, "autoUpdate", false) === true)
      void checkUpdate({ silent: true });
    if (ui.telemetry?.isEnabled?.()) {
      const telemetryTimer = root.setTimeout(() => {
        if (win.closed) return;
        void (async () => {
          try {
            const manager = await getManager();
            const [stats, historyStatus, charteroStatus] = await Promise.all([
              manager.getStatistics?.(),
              manager.getHistoryBackfillStatus?.(),
              manager.getCharteroImportStatus?.(),
            ]);
            await ui.telemetry.maybeSendWeekly({
              stats,
              historyStatus,
              charteroStatus,
            });
          } catch {
            /* Weekly opt-in telemetry silently ignores background failures. */
          }
        })();
      }, 10000);
      win.addEventListener?.(
        "unload",
        () => root.clearTimeout(telemetryTimer),
        { once: true },
      );
    }
  };
}

const api = { parseVersion, isNewer, formatBytes, fetchLatestRelease, attach };
export { parseVersion, isNewer, formatBytes, fetchLatestRelease, attach };
export default api;
