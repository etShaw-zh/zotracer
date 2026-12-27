import L10n from "./l10n.mjs";
import { LANGUAGES, STATUS_METRICS } from "./settings-options.mjs";
import { prepareHistory } from "./onboarding-data.mjs";

const prefix = "extensions.zotero.zotracer.dashboard.";
const statusPrefix = "extensions.zotero.zotracer.statusWidget.";
const completed = prefix + "onboardingCompleted";
const tr = L10n.t;
const steps = [
  ["onboarding-step-data", "onboarding-title", "onboarding-subtitle"],
  [
    "onboarding-step-settings",
    "onboarding-settings-title",
    "onboarding-settings-subtitle",
  ],
  [
    "onboarding-step-telemetry",
    "onboarding-privacy-title",
    "onboarding-telemetry-subtitle",
  ],
];

function attach(ui, zotero, win) {
  const doc = win.document;
  const make = (tag, cls, text) => ui.node(tag, cls, text);
  const manager = () =>
    (ui.manager ||= zotero.ZoTracer.DatabaseManager.getInstance());
  let overlay = null;
  let recovery;
  let disposed = false;
  function read(key, fallback) {
    try {
      return zotero.Prefs.get(key, true) ?? fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      zotero.Prefs.set(key, value, true);
      return zotero.Prefs.get(key, true) === value;
    } catch {
      return false;
    }
  }
  function setInert(on) {
    const app = ui.byId("dashboard-app");
    if (!app) return;
    if (on) app.setAttribute("inert", "");
    else app.removeAttribute("inert");
  }
  function close() {
    recovery?.stop();
    overlay?.remove();
    overlay = null;
    ui.onboardingActive = false;
    setInert(false);
  }

  async function open(resume) {
    if (overlay || disposed) return;
    const review = !resume;
    const previousFocus = doc.activeElement;
    ui.onboardingActive = true;
    let step = 0;
    let pending = true;
    let failed = false;
    let leaving = false;
    const translations = [];
    function label(tag, cls, key) {
      const item = make(tag, cls, tr(key));
      translations.push([item, key]);
      return item;
    }
    function button(id, key, cls = "button") {
      const item = label("button", cls, key);
      item.type = "button";
      item.id = "onboarding-" + id;
      return item;
    }
    function icon(element, name) {
      if (ui.icon) element.append(ui.icon(name));
    }
    const backdrop = make("div", "dialog-backdrop onboarding-backdrop");
    const panel = make("section", "dashboard-dialog onboarding-dialog");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "onboarding-title");
    panel.setAttribute("aria-describedby", "onboarding-subtitle");
    panel.tabIndex = -1;
    const header = make("header", "onboarding-header");
    const mark = make("img", "onboarding-mark");
    mark.src = "chrome://zotracer/content/icons/zotracer-mark.svg";
    mark.alt = "";
    const heading = make("div", "");
    const title = make("h2", "");
    title.id = "onboarding-title";
    const subtitle = make("p", "onboarding-subtitle");
    subtitle.id = "onboarding-subtitle";
    heading.append(title, subtitle);
    header.append(mark, heading);
    const stepper = make("ol", "onboarding-steps");
    const panels = [];
    const stepItems = steps.map(([key], index) => {
      const item = make("li", "onboarding-step-item");
      item.id = "onboarding-step-" + (index + 1);
      const dot = make("span", "onboarding-step-dot");
      item.append(dot, label("span", "onboarding-step-label", key));
      stepper.append(item);
      const body = make("div", "onboarding-panel");
      body.id = "onboarding-panel-" + (index + 1);
      body.setAttribute("role", "group");
      body.setAttribute("aria-labelledby", item.id);
      body.setAttribute("aria-describedby", subtitle.id);
      body.tabIndex = -1;
      panels.push(body);
      return { item, dot };
    });
    const content = make("div", "onboarding-content");
    content.append(...panels);
    const [data, settings, privacy] = panels;
    const feedback = label("p", "onboarding-error", "settings-save-failed");
    feedback.id = "onboarding-error";
    feedback.setAttribute("role", "alert");
    feedback.hidden = true;
    const actions = make("div", "onboarding-actions");
    const back = button("back", "onboarding-back");
    const next = button("next", "onboarding-next", "button primary");
    const finish = button("finish", "onboarding-finish", "button primary");
    const footnote = make("p", "onboarding-footnote");
    footnote.id = "onboarding-footnote";
    actions.append(back, footnote, next, finish);
    panel.append(header, stepper, content, feedback, actions);

    // History is already being collected by plugin startup. Only failed jobs
    // need a separate retry. There is no need to wait to choose preferences.
    function jobRow(key, chartero) {
      const row = make("div", "onboarding-job");
      row.id = "onboarding-" + key;
      const head = make("div", "onboarding-job-head");
      const name = label(
        "span",
        "onboarding-job-label",
        "onboarding-data-" + key,
      );
      name.id = row.id + "-label";
      const status = make("span", "onboarding-job-status");
      status.id = row.id + "-status";
      status.setAttribute("role", "status");
      head.append(name, status);
      const bar = make("progress", "onboarding-progress");
      bar.id = row.id + "-progress";
      bar.setAttribute("aria-labelledby", name.id);
      row.append(head, bar);
      data.append(row);
      return {
        row,
        bar,
        status,
        chartero,
        start: (db) =>
          chartero ? db.startCharteroImport() : db.startHistoryBackfill(),
        read: (db) =>
          chartero
            ? db.getCharteroImportStatus()
            : db.getHistoryBackfillStatus(),
      };
    }
    const jobs = [jobRow("history", false), jobRow("chartero", true)];
    const retry = button("retry", "onboarding-data-retry");
    retry.hidden = true;
    const note = make("div", "onboarding-note");
    note.append(
      label("p", "onboarding-row-note", "onboarding-data-description"),
      retry,
    );
    data.append(note);
    function updateActions() {
      retry.hidden = !failed;
      if (step > 0) {
        const { item, dot } = stepItems[0];
        const state = failed ? "failed" : pending ? "pending" : "done";
        item.setAttribute("data-state", state);
        dot.textContent = failed ? "!" : pending ? "…" : "✓";
      }
      const key =
        step !== 0 || !pending
          ? "next"
          : failed
            ? "data-later"
            : "data-continue";
      next.textContent = tr("onboarding-" + key);
      if (step === 0) footnote.textContent = "";
      else if (step === 2)
        footnote.textContent = tr("onboarding-tour-hint", {
          tour: tr("page-tour-button"),
        });
      else
        footnote.textContent = tr("onboarding-finish-note", {
          settings: tr("nav-settings"),
        });
    }
    recovery = prepareHistory({
      ui,
      manager,
      win,
      jobs,
      review,
      update: (state) => {
        const finished = pending && state.done;
        pending = !state.done;
        failed = state.failed;
        updateActions();
        if (finished && step === 1 && status.checked) void updatePreview();
        if (finished && step === 2 && details.open) void refreshSnapshot();
      },
    });
    retry.addEventListener("click", async () => {
      if (retry.disabled || !failed) return;
      retry.disabled = true;
      await recovery.run(true);
      retry.disabled = false;
      if (overlay === backdrop && step === 0 && !failed) next.focus();
    });

    function row(parent, id, key, description) {
      const element = make("div", "onboarding-row");
      const caption = make("div", "onboarding-caption");
      const name = label(id ? "label" : "span", "onboarding-row-label", key);
      if (id) name.htmlFor = id;
      caption.append(name);
      if (description)
        caption.append(label("p", "onboarding-row-note", description));
      element.append(caption);
      parent.append(element);
      return { element, name, caption };
    }
    function toggle(parent, id, key, description, active, change) {
      const { element } = row(parent, id, key, description);
      const input = make("input", "onboarding-switch");
      input.type = "checkbox";
      input.id = id;
      input.setAttribute("role", "switch");
      input.checked = active;
      input.addEventListener("change", () => {
        const ok = change(input.checked);
        if (!ok) input.checked = !input.checked;
        feedback.hidden = ok;
      });
      element.append(input);
      return input;
    }
    const language = make("select", "settings-select");
    language.id = "onboarding-language";
    for (const [value, key] of LANGUAGES) {
      const item = label("option", "", key);
      item.value = value;
      language.append(item);
    }
    const initialLanguage = read(prefix + "language", "auto");
    language.value = initialLanguage;
    row(settings, language.id, "onboarding-settings-language").element.append(
      language,
    );
    language.addEventListener("change", () => {
      const ok = save(prefix + "language", language.value);
      feedback.hidden = ok;
      if (!ok) {
        language.value = read(prefix + "language", initialLanguage);
        return;
      }
      // Keep the same step, controls and jobs when the language changes.
      for (const [element, key] of translations) element.textContent = tr(key);
      panel.setAttribute("lang", L10n.locale());
      recovery.paint();
      setStep(step, false);
    });

    const theme = row(settings, null, "onboarding-settings-theme");
    theme.name.id = "onboarding-theme-label";
    const group = make("div", "onboarding-themes");
    group.setAttribute("role", "group");
    group.setAttribute("aria-labelledby", theme.name.id);
    const themeButtons = ["light", "dark", "system"].map((choice, index) => {
      const item = make("button", "");
      item.type = "button";
      item.dataset.themeChoice = choice;
      icon(item, ["sun", "moon", "monitor"][index]);
      item.append(label("span", "", "theme-" + choice));
      item.addEventListener("click", () => {
        const ok =
          ui.setTheme?.(choice) !== false && ui.getTheme?.() === choice;
        feedback.hidden = ok;
        selectTheme(ui.getTheme?.() || "system");
      });
      group.append(item);
      return item;
    });
    function selectTheme(value) {
      for (const item of themeButtons) {
        const active = item.dataset.themeChoice === value;
        item.className = active ? "selected" : "";
        item.setAttribute("aria-pressed", String(active));
      }
    }
    selectTheme(ui.getTheme?.() || "system");
    theme.element.append(group);

    const sample = make("div", "onboarding-preview-row");
    const preview = make("output", "status-preview");
    preview.id = "onboarding-status-preview";
    icon(preview, "book");
    const slots = [];
    for (const [key, fallback] of [
      ["primary", "today"],
      ["secondary", "streak"],
    ]) {
      const metric = read(statusPrefix + key, fallback);
      const caption = STATUS_METRICS.find(([id]) => id === metric)?.[1];
      if (!caption) continue;
      const slot = make("span", "settings-metric");
      const value = make("strong", "", "…");
      slot.append(value, label("span", "", caption));
      preview.append(slot);
      slots.push({ metric, value });
    }
    sample.append(label("span", "", "settings-preview"), preview);
    const status = toggle(
      settings,
      "onboarding-status-bar",
      "onboarding-settings-status-bar",
      "onboarding-status-note",
      read(statusPrefix + "enabled", true) !== false,
      (checked) => {
        if (!save(statusPrefix + "enabled", checked)) return false;
        sample.hidden = !checked;
        if (checked) void updatePreview();
        return true;
      },
    );
    sample.hidden = !status.checked;
    settings.append(sample);
    async function updatePreview() {
      let summary;
      try {
        summary = await manager().getActivitySummary?.();
      } catch {
        /* Keep unavailable counts distinct from zero. */
      }
      if (overlay !== backdrop) return;
      for (const { metric, value } of slots) {
        const n = summary?.[metric];
        value.textContent = Number.isFinite(n)
          ? (ui.compact?.(n) ?? ui.number(n))
          : "—";
      }
    }
    toggle(
      settings,
      "onboarding-auto-update",
      "onboarding-settings-updates",
      "settings-update-auto-description",
      read(prefix + "autoUpdate", false) === true,
      (checked) => save(prefix + "autoUpdate", checked),
    );

    const enabled = () => ui.telemetry?.isEnabled?.() === true;
    const optIn = toggle(
      privacy,
      "onboarding-telemetry",
      "settings-telemetry-enable",
      null,
      enabled(),
      () => true,
    );
    const details = make("details", "onboarding-preview");
    details.id = "onboarding-details";
    const summary = label("summary", "", "onboarding-telemetry-preview");
    const explanation = label(
      "p",
      "onboarding-row-note",
      "settings-telemetry-description",
    );
    const reason = make("p", "onboarding-row-note");
    const issue = label(
      "a",
      "onboarding-inline-link",
      "onboarding-telemetry-issue",
    );
    issue.href = "#";
    issue.addEventListener("click", (event) => {
      event.preventDefault();
      zotero.launchURL("https://github.com/etShaw-zh/zotracer/issues/49");
    });
    reason.append(label("span", "", "onboarding-telemetry-reason"), " ", issue);
    const destination = make("p", "onboarding-row-note");
    const address = make("code", "");
    address.id = "onboarding-endpoint";
    destination.append(
      label("span", "", "settings-telemetry-endpoint-label"),
      " ",
      address,
    );
    const snapshot = make("pre", "");
    snapshot.id = "onboarding-telemetry-preview";
    details.append(summary, explanation, reason, destination, snapshot);
    privacy.append(details);
    let previewRequest = 0;
    async function refreshSnapshot() {
      const id = ++previewRequest;
      if (!details.open) return;
      snapshot.textContent = tr("settings-stats-loading");
      try {
        address.textContent = ui.telemetry.getEndpoint();
        const payload = await ui.telemetry.previewSnapshot();
        if (!payload) throw new Error("Missing snapshot");
        if (id === previewRequest && overlay === backdrop)
          snapshot.textContent = JSON.stringify(payload, null, 2);
      } catch {
        if (id === previewRequest && overlay === backdrop)
          snapshot.textContent = tr("onboarding-telemetry-preview-failed");
      }
    }
    details.addEventListener("toggle", refreshSnapshot);

    const features = make("div", "onboarding-features");
    for (const [name, glyph, copy] of [
      ["nav-profile", "profile", "onboarding-profile"],
      ["nav-insights", "insights", "onboarding-radar"],
      ["nav-connectors", "plug", "onboarding-connectors"],
    ]) {
      const item = make("div", "onboarding-feature");
      icon(item, glyph);
      item.append(label("strong", "", name), label("span", "", copy));
      features.append(item);
    }
    privacy.append(features);

    function setStep(index, focus) {
      step = Math.max(0, Math.min(2, index));
      title.textContent = tr(steps[step][1]);
      subtitle.textContent = tr(steps[step][2]);
      panels.forEach((item, i) => {
        item.hidden = i !== step;
      });
      stepItems.forEach(({ item, dot }, i) => {
        const state = i < step ? "done" : i === step ? "current" : "todo";
        item.setAttribute("data-state", state);
        if (i === step) item.setAttribute("aria-current", "step");
        else item.removeAttribute("aria-current");
        dot.textContent = state === "done" ? "✓" : String(i + 1);
      });
      back.hidden = step === 0;
      next.hidden = step === 2;
      finish.hidden = step !== 2;
      feedback.hidden = true;
      updateActions();
      if (step === 1 && status.checked) void updatePreview();
      if (step === 2 && details.open) void refreshSnapshot();
      content.scrollTop = 0;
      if (focus) panels[step].focus();
    }

    function applyLanguage() {
      if (initialLanguage === language.value) return;
      L10n.applyAttributes(doc);
      L10n.applyMarkup(doc, { force: true });
      doc.title = tr("window-title");
      for (const item of doc.querySelectorAll?.("[data-view]") || []) {
        const badge = item.querySelector(".nav-beta")?.textContent;
        item.title = [tr("nav-" + item.dataset.view), badge]
          .filter(Boolean)
          .join(" ");
        item.setAttribute("aria-label", item.title);
      }
    }
    const runningJobs = () => jobs.some((job) => job.promise && !job.settled);
    const watchJobs = () =>
      ui.watchBackgroundRecovery?.(jobs.map((job) => job.promise));
    function dismiss() {
      close();
      applyLanguage();
      if (runningJobs()) void watchJobs();
      if (ui.view === "settings") ui.renderSettings?.();
      (ui.byId("settings-onboarding-reopen") || previousFocus)?.focus?.();
    }
    async function enter() {
      if (leaving || step !== 2 || overlay !== backdrop) return;
      try {
        if (optIn.checked !== enabled()) {
          ui.telemetry.setEnabled(optIn.checked);
          if (enabled() !== optIn.checked)
            throw new Error("Statistics preference not saved");
        }
        if (!review && !save(completed, true))
          throw new Error("Setup not saved");
      } catch {
        optIn.checked = enabled();
        feedback.hidden = false;
        return;
      }
      leaving = true;
      const running = runningJobs();
      const incomplete =
        failed ||
        jobs.some((job) => job.error || job.result?.status === "failed");
      close();
      applyLanguage();
      try {
        if (review) {
          await ui.loadData();
          if (ui.view === "settings") ui.renderSettings?.();
          ui.byId("settings-onboarding-reopen")?.focus?.();
        } else await resume();
        if (disposed) return;
        if (running) void watchJobs();
        else if (incomplete)
          ui.notice?.(
            tr("onboarding-incomplete-notice", {
              settings: tr("nav-settings") + " → " + tr("settings-tab-app"),
            }),
            "error",
          );
      } catch (error) {
        ui.debug?.("onboarding", error?.message);
      }
    }
    if (review) {
      const exit = button("close", "common-close", "text-button");
      exit.addEventListener("click", dismiss);
      header.append(exit);
      panel.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          dismiss();
        }
      });
    }
    back.addEventListener("click", () => setStep(step - 1, true));
    next.addEventListener("click", () => setStep(step + 1, true));
    finish.addEventListener("click", () => void enter());
    backdrop.append(panel);
    doc.documentElement.append(backdrop);
    overlay = backdrop;
    setInert(true);
    setStep(0, false);
    panel.focus();
    await recovery.run();
  }

  const init = ui.init;
  if (typeof init === "function") {
    ui.init = async function (...args) {
      ui.installDashboardRoute?.();
      setInert(true);
      try {
        await Promise.all([
          zotero.initializationPromise,
          zotero.unlockPromise,
          zotero.uiReadyPromise,
        ]);
        if (disposed) return;
        if (read(completed, false) !== true) {
          ui.onboardingActive = true;
          if (typeof ui.bind === "function" && !ui.bound) ui.bind();
          return await open(() => init.apply(this, args));
        }
      } catch (error) {
        ui.debug?.("onboarding", error?.message);
        close();
      }
      setInert(false);
      return init.apply(this, args);
    };
  }
  win.addEventListener?.("unload", () => {
    disposed = true;
    recovery?.stop();
  });
  const handle = { open, close };
  ui.onboardingGate = handle;
  return handle;
}
export { attach };
export default { attach };
