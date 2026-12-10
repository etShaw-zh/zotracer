/* global module, ZoTracerActivityLog, Zotero */
// Initialization gate: a three-step setup wizard that covers the dashboard until
// library history recovery finishes, then collects the few settings worth
// deciding up front.
(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else api.attach(ZoTracerActivityLog, Zotero, root.window);
})(globalThis, function (root) {
  const L10n = root.ZoTracerL10n || null;
  const tr = (id, args) => (L10n ? L10n.t(id, args) : id);
  const prefix = "extensions.zotero.zotracer.dashboard.";
  const STATUS_PREFIX = "extensions.zotero.zotracer.statusWidget.";
  const COMPLETED_KEY = "onboardingCompleted";
  const POLL_MS = 600;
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
  const STEPS = [
    "onboarding-step-data",
    "onboarding-step-settings",
    "onboarding-step-telemetry",
  ];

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
  // The title-bar summary lives outside the dashboard, so its preference sits
  // on the addon branch rather than the dashboard one.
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

  function attach(ui, zotero, win) {
    const doc = win.document;
    const make = (tag, cls, text) => ui.node(tag, cls, text);
    let overlay = null;
    let timer = null;
    let disposed = false;
    let step = 0;
    let dataDone = false;
    let anyFailed = false;
    let autoAdvanced = false;

    function clearTimer() {
      if (timer !== null) {
        win.clearTimeout(timer);
        timer = null;
      }
    }
    function setInert(on) {
      const app = ui.byId("dashboard-app");
      if (!app) return;
      if (on) app.setAttribute("inert", "");
      else app.removeAttribute("inert");
    }
    function close() {
      clearTimer();
      if (overlay) overlay.remove();
      overlay = null;
      ui.onboardingActive = false;
      setInert(false);
    }

    async function open() {
      if (overlay || disposed) return;
      ui.onboardingActive = true;
      step = 0;
      dataDone = false;
      anyFailed = false;
      autoAdvanced = false;
      const backdrop = make("div", "dialog-backdrop onboarding-backdrop");
      const panel = make("section", "dashboard-dialog onboarding-dialog");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "true");
      panel.setAttribute("aria-labelledby", "onboarding-title");

      const header = make("header", "onboarding-header");
      const title = make("h2", "", tr("onboarding-title"));
      title.id = "onboarding-title";
      header.append(
        title,
        make("p", "onboarding-subtitle", tr("onboarding-subtitle")),
      );
      panel.append(header);

      const stepper = make("ol", "onboarding-steps");
      const stepItems = STEPS.map((labelId, index) => {
        const item = make("li", "onboarding-step-item");
        item.id = "onboarding-step-" + (index + 1);
        const dot = make("span", "onboarding-step-dot", String(index + 1));
        const label = make("span", "onboarding-step-label", tr(labelId));
        item.append(dot, label);
        stepper.append(item);
        return { item, dot };
      });
      panel.append(stepper);

      // Step 1: prepare the data.
      const dataPanel = make("div", "onboarding-panel");
      dataPanel.id = "onboarding-panel-1";
      dataPanel.tabIndex = -1;
      function jobRow(parent, labelId, id) {
        const row = make("div", "onboarding-job");
        row.id = id;
        const head = make("div", "onboarding-job-head");
        const label = make("span", "onboarding-job-label", tr(labelId));
        const status = make("span", "onboarding-job-status");
        status.id = id + "-status";
        status.setAttribute("role", "status");
        head.append(label, status);
        const bar = make("progress", "onboarding-progress");
        bar.id = id + "-progress";
        bar.max = 1;
        bar.value = 0;
        row.append(head, bar);
        parent.append(row);
        return { row, bar, status };
      }
      const historyRow = jobRow(
        dataPanel,
        "onboarding-data-history",
        "onboarding-history",
      );
      const charteroRow = jobRow(
        dataPanel,
        "onboarding-data-chartero",
        "onboarding-chartero",
      );
      const jobActions = make("div", "onboarding-job-actions");
      const retry = make("button", "button", tr("onboarding-data-retry"));
      retry.type = "button";
      retry.id = "onboarding-retry";
      retry.hidden = true;
      const proceed = make("button", "button", tr("onboarding-data-continue"));
      proceed.type = "button";
      proceed.id = "onboarding-continue";
      proceed.hidden = true;
      jobActions.append(retry, proceed);
      jobActions.hidden = true;
      dataPanel.append(jobActions);

      // Step 2: the few settings worth deciding up front.
      const settingsPanel = make("div", "onboarding-panel");
      settingsPanel.id = "onboarding-panel-2";
      settingsPanel.tabIndex = -1;
      function switchRow(parent, labelId, checked, onChange, id) {
        const row = make("div", "onboarding-row");
        const label = make("label", "onboarding-row-label", tr(labelId));
        label.htmlFor = id;
        const input = make("input", "onboarding-switch");
        input.type = "checkbox";
        input.id = id;
        input.setAttribute("role", "switch");
        input.checked = !!checked;
        input.addEventListener("change", () => onChange(input.checked));
        row.append(label, input);
        parent.append(row);
        return input;
      }
      switchRow(
        settingsPanel,
        "onboarding-settings-updates",
        readPref(zotero, "autoUpdate", false) === true,
        (checked) => writePref(zotero, "autoUpdate", checked),
        "onboarding-auto-update",
      );
      const themeRow = make("div", "onboarding-row");
      themeRow.append(
        make("span", "onboarding-row-label", tr("onboarding-settings-theme")),
      );
      const themeGroup = make("div", "segmented");
      const themeButtons = [];
      const currentTheme = ui.getTheme ? ui.getTheme() : "system";
      for (const choice of ["light", "dark", "system"]) {
        const button = make("button", "", tr("theme-" + choice));
        button.type = "button";
        button.dataset.themeChoice = choice;
        const selected = currentTheme === choice;
        button.className = selected ? "selected" : "";
        button.setAttribute("aria-pressed", String(selected));
        button.addEventListener("click", () => {
          if (ui.setTheme) ui.setTheme(choice);
          for (const other of themeButtons) {
            const active = other === button;
            other.className = active ? "selected" : "";
            other.setAttribute("aria-pressed", String(active));
          }
        });
        themeButtons.push(button);
        themeGroup.append(button);
      }
      themeRow.append(themeGroup);
      settingsPanel.append(themeRow);

      switchRow(
        settingsPanel,
        "onboarding-settings-status-bar",
        readStatusPref(zotero, "enabled", true) !== false,
        (checked) => writeStatusPref(zotero, "enabled", checked),
        "onboarding-status-bar",
      );

      const languageRow = make("div", "onboarding-row");
      languageRow.append(
        make(
          "span",
          "onboarding-row-label",
          tr("onboarding-settings-language"),
        ),
      );
      const language = make("select", "settings-select");
      language.id = "onboarding-language";
      for (const [value, labelId] of LANGUAGES) {
        const option = make("option", "", tr(labelId));
        option.value = value;
        language.append(option);
      }
      language.value = readPref(zotero, "language", "auto");
      languageRow.append(language);
      settingsPanel.append(languageRow);
      const languageNote = make(
        "p",
        "onboarding-row-note",
        tr("onboarding-settings-language-note"),
      );
      languageNote.hidden = true;
      const reload = make(
        "button",
        "button",
        tr("onboarding-settings-language-reload"),
      );
      reload.type = "button";
      reload.hidden = true;
      reload.addEventListener("click", () => win.location.reload());
      language.addEventListener("change", () => {
        writePref(zotero, "language", language.value);
        languageNote.hidden = false;
        reload.hidden = false;
      });
      settingsPanel.append(languageNote, reload);

      // Step 3: anonymous usage statistics, off unless the user opts in.
      const telemetryPanel = make("div", "onboarding-panel");
      telemetryPanel.id = "onboarding-panel-3";
      telemetryPanel.tabIndex = -1;
      telemetryPanel.append(
        make(
          "p",
          "onboarding-row-note",
          tr("onboarding-telemetry-description"),
        ),
      );
      const telemetryEnabled =
        ui.telemetry && ui.telemetry.isEnabled
          ? ui.telemetry.isEnabled() === true
          : false;
      const telemetryToggle = switchRow(
        telemetryPanel,
        "onboarding-telemetry-enable",
        telemetryEnabled,
        () => {},
        "onboarding-telemetry",
      );
      const details = make("details", "onboarding-preview");
      details.append(make("summary", "", tr("onboarding-telemetry-preview")));
      const preview = make("pre", "");
      preview.id = "onboarding-telemetry-preview";
      details.append(preview);
      telemetryPanel.append(details);

      let previewRequestId = 0;
      async function refreshTelemetryPreview() {
        if (!ui.telemetry || !ui.telemetry.previewPayload) {
          preview.textContent = JSON.stringify({}, null, 2);
          return;
        }
        const requestId = ++previewRequestId;
        let stats = null;
        let historyStatus = null;
        let charteroStatus = null;
        try {
          const manager = await getManager();
          [stats, historyStatus, charteroStatus] = await Promise.all([
            manager.getStatistics
              ? manager.getStatistics().catch(() => null)
              : null,
            manager.getHistoryBackfillStatus
              ? manager.getHistoryBackfillStatus().catch(() => null)
              : null,
            manager.getCharteroImportStatus
              ? manager.getCharteroImportStatus().catch(() => null)
              : null,
          ]);
        } catch {
          /* Fall back to basic payload if storage stats are unavailable. */
        }
        if (requestId !== previewRequestId || disposed || !overlay) return;
        try {
          const payload = ui.telemetry.previewPayload({
            stats,
            historyStatus,
            charteroStatus,
          });
          preview.textContent = JSON.stringify(payload || {}, null, 2);
        } catch {
          preview.textContent = tr("onboarding-telemetry-preview-failed");
        }
      }
      details.addEventListener("toggle", () => {
        if (details.open) void refreshTelemetryPreview();
      });

      const panels = [dataPanel, settingsPanel, telemetryPanel];
      panel.append(...panels);

      const actions = make("div", "onboarding-actions");
      const back = make("button", "button", tr("onboarding-back"));
      back.type = "button";
      back.id = "onboarding-back";
      const nextButton = make(
        "button",
        "button primary",
        tr("onboarding-next"),
      );
      nextButton.type = "button";
      nextButton.id = "onboarding-next";
      const finish = make("button", "button primary", tr("onboarding-finish"));
      finish.type = "button";
      finish.id = "onboarding-finish";
      finish.disabled = true;
      actions.append(
        back,
        make("span", "onboarding-actions-spacer"),
        nextButton,
        finish,
      );
      const footnote = make(
        "p",
        "onboarding-footnote",
        tr("onboarding-finish-note"),
      );
      panel.append(actions, footnote);

      backdrop.append(panel);
      doc.documentElement.append(backdrop);
      overlay = backdrop;
      setInert(true);

      function setStep(next, focus) {
        step = Math.max(0, Math.min(panels.length - 1, next));
        panels.forEach((item, index) => {
          item.hidden = index !== step;
        });
        stepItems.forEach(({ item, dot }, index) => {
          const state =
            index < step ? "done" : index === step ? "current" : "todo";
          item.setAttribute("data-state", state);
          if (index === step) item.setAttribute("aria-current", "step");
          else item.removeAttribute("aria-current");
          dot.textContent = state === "done" ? "✓" : String(index + 1);
        });
        back.hidden = step === 0;
        nextButton.hidden = step === panels.length - 1;
        finish.hidden = step !== panels.length - 1;
        nextButton.disabled = step === 0 && !dataDone;
        footnote.hidden = step === 0;
        if (step === panels.length - 1) void refreshTelemetryPreview();
        if (focus && panels[step].focus) panels[step].focus();
      }

      const jobs = [
        {
          row: historyRow,
          start: (manager) => manager.startHistoryBackfill(),
          status: (manager) => manager.getHistoryBackfillStatus(),
          settled: false,
          error: null,
          done: false,
          failed: false,
        },
        {
          row: charteroRow,
          start: (manager) => manager.startCharteroImport(),
          status: (manager) => manager.getCharteroImportStatus(),
          settled: false,
          error: null,
          done: false,
          failed: false,
        },
      ];

      function progressOf(state) {
        const imported = Number(state && state.imported) || 0;
        const skipped = Number(state && state.skipped) || 0;
        const processed =
          state && state.processed !== undefined && state.processed !== null
            ? Number(state.processed) || 0
            : imported + skipped;
        return {
          status: (state && state.status) || "idle",
          total: Number(state && state.total) || 0,
          imported: imported,
          processed: processed,
        };
      }

      function renderJob(job, state) {
        const progress = progressOf(state);
        job.failed = progress.status === "failed" || !!job.error;
        job.done =
          !job.failed &&
          (progress.status === "complete" || (job.settled && !state));
        job.row.row.setAttribute(
          "data-state",
          job.failed ? "failed" : job.done ? "done" : "running",
        );
        job.row.bar.max = Math.max(1, progress.total);
        job.row.bar.value = job.done
          ? job.row.bar.max
          : Math.min(progress.processed, job.row.bar.max);
        if (job.failed)
          job.row.status.textContent = tr("onboarding-data-failed", {
            error: String(
              (job.error && job.error.message) || (state && state.error) || "",
            ),
          });
        else if (job.done)
          job.row.status.textContent =
            progress.total > 0
              ? tr("onboarding-data-complete", {
                  imported: ui.number(progress.imported),
                })
              : tr("onboarding-data-nothing");
        else if (progress.status === "running" || progress.total > 0)
          job.row.status.textContent = tr("onboarding-data-progress", {
            processed: ui.number(progress.processed),
            total: ui.number(progress.total),
            imported: ui.number(progress.imported),
          });
        else job.row.status.textContent = tr("onboarding-data-waiting");
      }

      function startJobs(manager) {
        for (const job of jobs) {
          job.error = null;
          job.settled = false;
          job.done = false;
          job.failed = false;
          try {
            Promise.resolve(job.start(manager)).then(
              () => {
                job.settled = true;
              },
              (error) => {
                job.settled = true;
                job.error = error;
              },
            );
          } catch (error) {
            job.settled = true;
            job.error = error;
          }
        }
      }

      async function tick() {
        clearTimer();
        if (disposed || !overlay) return;
        let manager = null;
        try {
          manager = await getManager();
        } catch (error) {
          for (const job of jobs) {
            job.error = error;
            job.settled = true;
          }
        }
        let allDone = true;
        anyFailed = false;
        for (const job of jobs) {
          let state = null;
          if (manager) {
            try {
              state = await job.status(manager);
            } catch (error) {
              job.error = error;
              state = null;
            }
          }
          renderJob(job, state);
          if (job.failed) anyFailed = true;
          if (!job.done) allDone = false;
        }
        retry.hidden = !anyFailed;
        proceed.hidden = !anyFailed;
        jobActions.hidden = !anyFailed;
        dataDone = allDone && !anyFailed;
        finish.disabled = !dataDone;
        nextButton.disabled = step === 0 && !dataDone;
        if (dataDone && step === 0 && !autoAdvanced) {
          autoAdvanced = true;
          setStep(1, false);
        }
        if (!dataDone && !disposed && overlay)
          timer = win.setTimeout(() => {
            void tick();
          }, POLL_MS);
      }

      async function enter(incomplete) {
        if (!incomplete && ui.telemetry && ui.telemetry.setEnabled)
          ui.telemetry.setEnabled(telemetryToggle.checked === true);
        writePref(zotero, COMPLETED_KEY, true);
        close();
        try {
          if (!ui.manager) {
            try {
              await getManager();
            } catch {
              /* Fallback to unwrapped init below if manager is unavailable. */
            }
          }
          if (ui.manager && ui.loadData) await ui.loadData();
          else if (typeof init === "function") await init.call(ui);
          if (incomplete && ui.notice)
            ui.notice(tr("onboarding-incomplete-notice"), "error");
        } catch (error) {
          if (ui.debug) ui.debug("onboarding", error && error.message);
        }
      }

      back.addEventListener("click", () => setStep(step - 1, true));
      nextButton.addEventListener("click", () => {
        if (step === 0 && !dataDone) return;
        setStep(step + 1, true);
      });
      finish.addEventListener("click", () => {
        if (!dataDone) return;
        void enter(false);
      });
      proceed.addEventListener("click", () => {
        if (!anyFailed) return;
        void enter(true);
      });
      retry.addEventListener("click", () => {
        if (retry.disabled) return;
        retry.disabled = true;
        void (async () => {
          try {
            const manager = await getManager();
            startJobs(manager);
          } catch (error) {
            for (const job of jobs) {
              job.error = error;
              job.settled = true;
            }
          }
          await tick();
          retry.disabled = false;
        })();
      });

      setStep(0, false);
      if (panel.focus) panel.focus();

      try {
        const manager = await getManager();
        startJobs(manager);
      } catch (error) {
        for (const job of jobs) {
          job.error = error;
          job.settled = true;
        }
      }
      await tick();
    }

    async function waitReady() {
      await Promise.all([
        zotero.initializationPromise,
        zotero.unlockPromise,
        zotero.uiReadyPromise,
      ]);
    }

    async function getManager() {
      if (!ui.manager)
        ui.manager = zotero.ZoTracer.DatabaseManager.getInstance();
      return ui.manager;
    }

    // The guide runs once. After that it only returns when the library data
    // is not ready again, so a finished setup never interrupts the dashboard.
    async function shouldOpen() {
      if (readPref(zotero, COMPLETED_KEY, false) !== true) return true;
      const manager = await getManager();
      const states = await Promise.all([
        manager.getHistoryBackfillStatus(),
        manager.getCharteroImportStatus(),
      ]);
      return states.some((state) => !state || state.status !== "complete");
    }

    const init = ui.init;
    if (typeof init === "function") {
      ui.init = async function (...args) {
        setInert(true);
        let show;
        try {
          await waitReady();
          show = await shouldOpen();
        } catch (error) {
          if (ui.debug) ui.debug("onboarding", error && error.message);
          show = false;
        }
        if (show) {
          ui.onboardingActive = true;
          if (typeof ui.bind === "function" && !ui.bound) ui.bind();
          const gate = open();
          if (gate && gate.catch)
            gate.catch((error) => {
              if (ui.debug) ui.debug("onboarding", error && error.message);
              close();
              void init.apply(this, args);
            });
          return gate;
        }
        setInert(false);
        return init.apply(this, args);
      };
    }

    if (win.addEventListener)
      win.addEventListener("unload", () => {
        disposed = true;
        clearTimer();
      });

    const handle = { open, close };
    // Settings reopens the guide in place, without closing the dashboard.
    ui.onboardingGate = handle;
    return handle;
  }

  return { attach };
});
