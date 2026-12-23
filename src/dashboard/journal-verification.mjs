import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { previewFeedDetails, safeFeedURL } from "./journal-preview.mjs";
// @ts-ignore The shared TypeScript module has no runtime dependencies on Zotero.
import {
  buildVerificationReport,
  confirmCurrentTarget,
  findVerificationTarget,
  isTargetActive,
  loadVerificationManifest,
  localizedVerificationText,
  verificationErrorCategory,
  verificationReportText,
} from "../modules/journalVerification.ts";

const tr = (key, args) => l10n.t(key, args);
const ISSUE_BASE = "https://github.com/etShaw-zh/zotracer/issues/";

// The review panel reads only the published verification manifest on demand.
// Nothing is cached, uploaded or subscribed; results stay local until copied.
export function createVerificationPanel({
  node,
  win,
  zotero,
  loadManifest = ({ signal } = {}) => loadVerificationManifest({ win, signal }),
  previewDetails = previewFeedDetails,
} = {}) {
  const element = node("section", "journal-verification");
  element.hidden = true;
  element.setAttribute("aria-label", tr("verify-title"));
  const header = node("div", "journal-line journal-verify-header");
  const heading = node("h3", "journal-verify-heading", tr("verify-title"));
  const closeButton = node("button", "button journal-verify-close");
  closeButton.type = "button";
  closeButton.append(node("span", "", tr("verify-close")));
  header.append(heading, closeButton);
  const status = node("p", "journal-meta journal-verify-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const searchRow = node("div", "journal-line journal-verify-search");
  const searchLabel = node("label", "journal-verify-search-label");
  const searchText = node("span", "", tr("verify-task-id"));
  const input = node("input", "journal-verify-input");
  input.type = "text";
  input.maxLength = 100;
  input.autocomplete = "off";
  input.placeholder = tr("verify-task-placeholder");
  input.setAttribute("aria-label", tr("verify-task-placeholder"));
  const find = node("button", "button journal-verify-find");
  find.type = "button";
  find.append(node("span", "", tr("verify-find")));
  searchLabel.append(searchText, input, find);
  searchRow.append(searchLabel);
  const content = node("div", "journal-verify-content");
  element.append(header, status, searchRow, content);

  let isOpen = false;
  let opener = null;
  let generation = 0;
  let manifest = null;
  let selected = null;
  let loading = false;
  let checking = false;
  let controller = null;
  let lastQuery = { source: null, taskId: null };
  let result = null;
  let reportVisible = false;
  let reportMessage = "";
  let messageKey = "";

  function setStatus(key, args) {
    const text = key ? tr(key, args) : "";
    status.textContent = text;
    status.hidden = !text;
  }

  function setMessage(key, args) {
    messageKey = key ? { key, args } : "";
  }

  function focusIf(nodeValue) {
    try {
      nodeValue?.focus?.({ preventScroll: true });
    } catch {
      try {
        nodeValue?.focus?.();
      } catch {
        /* Ignore focus restrictions. */
      }
    }
  }

  function makeButton(label, action, cls) {
    const el = node("button", cls || "button");
    el.type = "button";
    el.append(node("span", "", label));
    el.addEventListener("click", action);
    return el;
  }

  function openUrl(url) {
    try {
      const opened = zotero?.launchURL?.(url);
      if (opened && typeof opened.then === "function") opened.catch(() => {});
      else if (opened !== false) return;
    } catch {
      /* Offer a selectable address below. */
    }
    if (!win.closed) win.prompt(l10n.t("feedback-email-failed"), url);
  }

  function platformName() {
    const platform = win.navigator?.platform || zotero?.platform || "";
    return String(platform).slice(0, 100) || "Unknown system";
  }

  function issueLink(target) {
    const number = Number(target.issueNumber);
    return Number.isSafeInteger(number) && number > 0
      ? ISSUE_BASE + number
      : "";
  }

  function manualGuide() {
    const section = node("section", "journal-verify-manual");
    section.append(
      node("h4", "", tr("verify-manual-title")),
      node("p", "", tr("verify-manual-steps")),
    );
    return section;
  }

  function selectTarget(target, sourceFocus) {
    selected = target;
    result = null;
    reportVisible = false;
    reportMessage = "";
    setMessage("");
    if (target && !isTargetActive(target, Date.now())) {
      setMessage("verify-expired");
    } else {
      setStatus("");
    }
    render(sourceFocus);
  }

  function render(preferFocus) {
    content.replaceChildren();
    if (loading) {
      setStatus("verify-loading");
      return;
    }
    if (messageKey && !selected) setStatus(messageKey.key, messageKey.args);
    if (!manifest) {
      if (!loading) {
        setStatus("");
        const block = node("div", "journal-verify-empty");
        block.append(node("p", "journal-warning", tr("verify-load-error")));
        const retry = makeButton(l10n.t("discovery-retry"), () =>
          reload(lastQuery),
        );
        block.append(retry, manualGuide());
        content.append(block);
      }
      return;
    }
    if (!selected) {
      const block = node("div", "journal-verify-list");
      if (manifest.targets.length) {
        block.append(node("h4", "", tr("verify-list-title")));
        for (const target of manifest.targets) {
          const active = isTargetActive(target, Date.now());
          const scope = l10n.t(
            "journal-" + (target.scope === "all" ? "scope-all" : target.scope),
          );
          const label =
            target.journal +
            " · " +
            target.taskId +
            " · " +
            scope +
            (active ? "" : " · " + tr("verify-expired-short"));
          const choice = makeButton(
            label,
            () => {
              if (!active) {
                selected = target;
                setMessage("verify-expired");
                render();
                return;
              }
              selectTarget(target);
            },
            "journal-link journal-verify-task",
          );
          choice.disabled = !active;
          block.append(choice);
        }
      } else {
        block.append(node("p", "journal-meta", tr("verify-empty-list")));
      }
      block.append(manualGuide());
      content.append(block);
      return;
    }
    renderSelected(preferFocus);
  }

  function renderSelected(preferFocus) {
    const target = selected;
    const lang = l10n.locale();
    const active = isTargetActive(target, Date.now());
    const details = node("div", "journal-verify-details");
    const title = node("h4", "journal-verify-journal", target.journal);
    const meta = node("p", "journal-meta journal-verify-meta");
    meta.textContent = [
      tr("verify-task-id") + " " + target.taskId,
      tr("verify-revision") + " " + target.revision,
      l10n.t(
        "journal-" + (target.scope === "all" ? "scope-all" : target.scope),
      ),
    ].join(" · ");
    details.append(title, meta);
    const parts = [
      ["verify-problem", "summary"],
      ["verify-steps", "instructions"],
      ["verify-done", "completion"],
    ];
    for (const [labelKey, field] of parts) {
      const part = node("div", "journal-verify-part");
      part.append(
        node("strong", "", tr(labelKey)),
        node("p", "", localizedVerificationText(target, field, lang)),
      );
      details.append(part);
    }
    const method = node("p", "journal-meta journal-verify-method");
    method.textContent =
      tr("verify-method") + ": " + tr("verify-method-anonymous");
    const address = node("div", "journal-verify-address");
    address.append(
      node("strong", "", tr("verify-address")),
      node("code", "journal-url", target.url),
    );
    const ip = node(
      "p",
      "journal-warning journal-verify-ip",
      tr("verify-ip-notice"),
    );
    const expires = node(
      "p",
      "journal-meta journal-verify-expires",
      tr("verify-expires", {
        date: new Date(target.expiresAt).toLocaleString(lang),
      }),
    );
    details.append(method, address, ip, expires);
    if (messageKey) {
      const note = node(
        "p",
        "journal-warning journal-verify-note",
        tr(messageKey.key, messageKey.args),
      );
      note.setAttribute("role", "alert");
      details.append(note);
    }
    const actions = node("div", "journal-line journal-verify-actions");
    let startButton = null;
    if (checking) {
      const cancel = makeButton(
        tr("verify-cancel"),
        cancelCheck,
        "button journal-verify-cancel",
      );
      actions.append(cancel);
    } else {
      startButton = makeButton(
        tr("verify-start"),
        () => startCheck(),
        "button journal-verify-start journal-start",
      );
      startButton.disabled = !active || !safeFeedURL(target.url);
      actions.append(startButton);
    }
    details.append(actions, manualGuide());
    content.append(details);
    if (result) renderResult(details, target);
    if (preferFocus === "start") focusIf(startButton);
    else if (preferFocus === "cancel")
      focusIf(actions.querySelector?.("button"));
  }

  function renderResult(container, target) {
    const section = node("section", "journal-verify-result");
    section.setAttribute("aria-live", "polite");
    const outcome = result.report.result.outcome;
    section.append(node("h4", "", tr("verify-result-title")));
    if (outcome === "parsed") {
      section.append(node("p", "", tr("verify-access-ok")));
      const sample = result.report.result.sampleSize;
      section.append(
        node("p", "journal-meta", tr("verify-sample-count", { count: sample })),
      );
      section.append(
        node(
          "p",
          "journal-meta",
          result.report.result.truncated
            ? tr("verify-truncated")
            : tr("verify-not-truncated"),
        ),
      );
      const list = node("ul", "journal-verify-fields");
      const fields = result.report.result.fields;
      const labels = [
        ["title", "title"],
        ["authors", "authors"],
        ["date", "date"],
        ["doi", "doi"],
        ["url", "url"],
        ["abstract", "abstract"],
      ];
      for (const [field, labelKey] of labels) {
        const stat = fields[field];
        if (!stat) continue;
        const row = node("li", "journal-verify-field");
        row.append(
          node(
            "span",
            "",
            field === "doi" ? "DOI" : l10n.t("journal-" + labelKey),
          ),
          node(
            "span",
            "",
            tr("verify-field-ratio", {
              valid: stat.valid,
              denominator: stat.denominator,
            }),
          ),
        );
        list.append(row);
      }
      section.append(list);
    } else {
      const category = result.report.result.error || "other";
      section.append(
        node(
          "p",
          "journal-warning",
          tr("verify-access-failed", {
            category: tr("verify-error-" + category),
          }),
        ),
      );
      section.append(node("p", "journal-meta", tr("verify-error-note")));
    }
    section.append(
      node(
        "p",
        "journal-meta",
        tr("verify-untested-title") + ": " + tr("verify-untested-items"),
      ),
    );
    const actions = node("div", "journal-line journal-verify-report-actions");
    const preview = node("pre", "journal-verify-report-text");
    const reportText = verificationReportText(result.report);
    preview.textContent = reportText;
    const view = node("button", "button journal-verify-view-report");
    view.type = "button";
    const viewLabel = node("span");
    view.append(viewLabel);
    function setReportVisible(visible) {
      reportVisible = visible;
      viewLabel.textContent = reportVisible
        ? tr("verify-hide-report")
        : tr("verify-view-report");
      view.setAttribute("aria-expanded", String(reportVisible));
      preview.hidden = !reportVisible;
    }
    setReportVisible(reportVisible);
    view.addEventListener("click", () => setReportVisible(!reportVisible));
    const token = generation;
    const copy = makeButton(
      tr("verify-copy-report"),
      async () => {
        if (token !== generation) return;
        const ok = await copyTextToClipboard(reportText, zotero, win).catch(
          () => false,
        );
        if (token !== generation) return;
        if (!ok) setReportVisible(true);
        reportMessage = ok ? "verify-report-copied" : "verify-copy-failed";
        copyStatus.textContent = tr(reportMessage);
      },
      "button journal-verify-copy",
    );
    const link = issueLink(target);
    const open = link
      ? makeButton(
          tr("verify-open-issue"),
          () => openUrl(link),
          "button journal-verify-open",
        )
      : null;
    actions.append(view, copy, ...(open ? [open] : []));
    const copyStatus = node(
      "p",
      "journal-meta journal-verify-copy-status",
      reportMessage ? tr(reportMessage) : "",
    );
    copyStatus.setAttribute("role", "status");
    section.append(
      actions,
      copyStatus,
      node("p", "journal-meta", tr("verify-report-local")),
      preview,
    );
    container.append(section);
  }

  function abortCheck() {
    if (controller) {
      try {
        controller.abort();
      } catch {
        /* Ignore already finished requests. */
      }
      controller = null;
    }
  }

  function cancelCheck() {
    generation++;
    abortCheck();
    checking = false;
    loading = false;
    result = null;
    reportVisible = false;
    reportMessage = "";
    setStatus("verify-cancelled");
    setMessage("");
    render("start");
  }

  async function startCheck() {
    if (!selected || checking || !isTargetActive(selected, Date.now())) return;
    const chosen = selected;
    checking = true;
    result = null;
    reportVisible = false;
    reportMessage = "";
    setMessage("");
    setStatus("verify-rechecking");
    render();
    const token = ++generation;
    controller = new win.AbortController();
    const confirmation = await confirmCurrentTarget({
      selected: chosen,
      loadManifest: () =>
        loadManifest({ signal: controller?.signal }).catch((error) => {
          throw error;
        }),
      now: Date.now(),
    }).catch(() => ({ status: "unavailable" }));
    if (token !== generation) return;
    if (confirmation.status !== "ok") {
      checking = false;
      abortCheck();
      if (confirmation.status === "changed") {
        selected = null;
        setMessage("verify-changed");
        setStatus("verify-changed");
        render();
      } else {
        setStatus(
          confirmation.status === "expired"
            ? "verify-expired"
            : "verify-recheck-failed",
        );
        setMessage(
          confirmation.status === "expired"
            ? "verify-expired"
            : "verify-recheck-failed",
        );
        render("start");
      }
      return;
    }
    selected = confirmation.target;
    manifest = confirmation.manifest;
    setStatus("verify-running");
    render();
    try {
      const details = await previewDetails(selected.url, {
        win,
        signal: controller.signal,
      });
      if (token !== generation || controller?.signal?.aborted) return;
      result = {
        report: buildVerificationReport({
          target: selected,
          details,
          now: new Date(),
          system: platformName(),
          zoteroVersion: String(zotero?.version || ""),
          pluginVersion: String(zotero?.ZoTracer?.version || ""),
        }),
      };
      setStatus("");
    } catch (error) {
      if (token !== generation || controller?.signal?.aborted) return;
      try {
        result = {
          report: buildVerificationReport({
            target: selected,
            error,
            now: new Date(),
            system: platformName(),
            zoteroVersion: String(zotero?.version || ""),
            pluginVersion: String(zotero?.ZoTracer?.version || ""),
          }),
        };
      } catch {
        result = null;
        setStatus("verify-error-context");
      }
      if (result) setStatus("");
    } finally {
      if (token === generation) {
        checking = false;
        controller = null;
        render("start");
      }
    }
  }

  async function reload(query) {
    lastQuery = query;
    const token = ++generation;
    abortCheck();
    loading = true;
    checking = false;
    manifest = null;
    selected = null;
    result = null;
    reportVisible = false;
    reportMessage = "";
    setMessage("");
    setStatus("verify-loading");
    render();
    let fresh;
    try {
      fresh = await loadManifest();
    } catch {
      if (token !== generation) return;
      loading = false;
      manifest = null;
      setStatus("");
      render();
      return;
    }
    if (token !== generation) return;
    manifest = fresh;
    loading = false;
    if (query.source) {
      const found = findVerificationTarget(manifest, {
        sourceId: query.source.sourceId,
        officialUrl: query.source.officialUrl,
        now: Date.now(),
        requireActive: false,
      });
      if (found) {
        selected = found;
        if (!isTargetActive(found, Date.now())) setMessage("verify-expired");
      } else {
        setMessage("verify-no-match");
      }
    } else if (query.taskId) {
      const found = findVerificationTarget(manifest, {
        taskId: query.taskId,
        now: Date.now(),
        requireActive: false,
      });
      if (found) {
        selected = found;
        if (!isTargetActive(found, Date.now())) setMessage("verify-expired");
      } else {
        setMessage("verify-no-match");
      }
    }
    setStatus("");
    render();
  }

  function openPanel(trigger, query) {
    opener = trigger || null;
    isOpen = true;
    element.hidden = false;
    input.value = "";
    if (query?.taskId) input.value = query.taskId;
    void reload(query || { source: null, taskId: null });
  }

  closeButton.addEventListener("click", () => close());
  find.addEventListener("click", () => {
    const taskId = input.value.trim().toLowerCase();
    if (!taskId) {
      void reload({ source: null, taskId: null });
      return;
    }
    void reload({ source: null, taskId });
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      find.click();
    }
  });
  element.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });

  function close() {
    generation++;
    abortCheck();
    checking = false;
    loading = false;
    isOpen = false;
    result = null;
    reportVisible = false;
    reportMessage = "";
    selected = null;
    manifest = null;
    element.hidden = true;
    content.replaceChildren();
    setStatus("");
    const target = opener;
    opener = null;
    focusIf(target);
  }

  return {
    element,
    openForSource(source, trigger) {
      openPanel(trigger, { source, taskId: null });
    },
    openGeneral(trigger) {
      openPanel(trigger, { source: null, taskId: null });
    },
    close,
    cancel: close,
    isOpen: () => isOpen,
  };
}
