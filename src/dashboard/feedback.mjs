import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
const EMAIL = "et_shaw@126.com";
const root = globalThis;
const REPO = "https://github.com/etShaw-zh/zotracer";
const CATEGORIES = {
  bug: "bug_report.md",
  feature: "feature_request.md",
  migration: "migration_problem.md",
};
function versionText(value) {
  const text = String(value || "");
  return /^v?\d+(?:\.\d+)*(?:[-+.][\w.-]+)?$/.test(text) && text.length < 80
    ? text
    : "unavailable";
}
async function collectDiagnostics({
  zotero,
  version,
  manager,
  timeout = 3000,
}) {
  let schema = "unavailable";
  let timer;
  try {
    const source = manager || zotero.ZoTracer?.DatabaseManager?.getInstance();
    const stats = await Promise.race([
      source?.getStatistics(),
      new Promise((_, reject) => {
        timer = root.setTimeout(
          () => reject(new Error("Diagnostics timed out")),
          timeout,
        );
      }),
    ]);
    if (Number.isSafeInteger(stats?.schemaVersion))
      schema = stats.schemaVersion;
  } catch {
    zotero.ZoTracer?.Diagnostics?.record("feedback.schema.failed");
  } finally {
    root.clearTimeout(timer);
  }
  let entries = [];
  try {
    entries = zotero.ZoTracer?.Diagnostics?.snapshot() || [];
  } catch {
    /* unavailable */
  }
  // Reconstruct every line from safe fields; never serialize arbitrary objects,
  // raw exception messages, request payloads or Zotero's full debug output.
  const logs = entries.slice(-20).flatMap((entry) => {
    if (
      !/^(storage|history|chartero|metadata|dashboard|update|feedback)\.(starting|ready|failed|stopping|open|load|checking|downloading|installing|complete|schema\.failed)$/.test(
        entry.event,
      )
    )
      return [];
    const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(entry.at)
      ? entry.at
      : "";
    const code = Number.isSafeInteger(entry.code) ? ` code=${entry.code}` : "";
    return [`${time} ${entry.event}${code}`.trim()];
  });
  return `ZoTracer: ${versionText(version)}\nZotero: ${versionText(zotero.version)}\nSchema: ${schema}\n\nRecent technical events (this session):\n${logs.length ? logs.join("\n") : "unavailable"}`;
}
function issueURL(category, title, body) {
  if (!Object.hasOwn(CATEGORIES, category))
    throw new Error("Invalid feedback category");
  const query = `template=${encodeURIComponent(CATEGORIES[category])}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  const url = `${REPO}/issues/new?${query}`;
  if (url.length > 7500) throw new Error("Feedback draft too long");
  return url;
}
// Keep the repository's bilingual Issue headings out of the localized form.
const QUESTIONS = {
  bug: [
    ["problem", "What happened / 问题描述"],
    ["steps", "Steps to reproduce / 复现步骤", true],
    ["expected", "Expected behavior / 预期行为"],
  ],
  feature: [
    ["context", "Use case / 使用场景"],
    ["proposal", "Proposed behavior / 期望功能"],
    ["extra", "Additional information / 补充说明", true],
  ],
  migration: [
    ["source", "Source and previous version / 迁移来源与原版本"],
    ["migration", "Migration steps and failure stage / 操作步骤与失败阶段"],
    ["result", "Expected and actual result / 预期与实际结果"],
  ],
};
function draftBody(category, diagnostics, answers = []) {
  const sections = QUESTIONS[category].flatMap(([field, heading], index) => {
    const text = answers[index] || "";
    if (field === "extra" && !text.trim()) return [];
    return ["## " + heading + "\n\n" + text];
  });
  if (diagnostics?.trim()) {
    sections.push(
      "## Diagnostics / 诊断信息\n\n```text\n" + diagnostics + "\n```",
    );
  }
  return sections.join("\n\n") + "\n";
}
function newDraft() {
  return {
    kind: "bug",
    title: "",
    answers: ["", "", ""],
    include: true,
    original: null,
    diagnostics: "",
    manual: null,
    previewing: false,
  };
}

function hasEdits(draft) {
  return Boolean(
    draft.title ||
      draft.answers.some(Boolean) ||
      draft.manual !== null ||
      (draft.original !== null && draft.diagnostics !== draft.original),
  );
}

function attach(ui, zotero, win) {
  const doc = win.document;
  const tr = (key) => l10n.t("feedback-" + key);
  const make = (tag, cls, text) => ui.node(tag, cls, text);
  // A closed dialog can be reopened in this dashboard. No storage or cross-window state.
  let session = null;
  let modal = null;
  let restoreFocus;
  function close() {
    if (!modal) return;
    modal.remove();
    modal = null;
    if (session && !hasEdits(session) && session.include) session = null;
    ui.byId("dashboard-app")?.removeAttribute("inert");
    if (restoreFocus?.isConnected) restoreFocus.focus();
  }

  function button(id, key, icon, onClick, cls = "feedback-action") {
    const el = make("button", cls);
    el.type = "button";
    el.id = "feedback-" + id;
    if (icon && ui.icon) el.append(ui.icon(icon));
    el.append(make("span", "", tr(key)));
    el.addEventListener("click", onClick);
    return el;
  }
  function group(key) {
    const el = make("div", "feedback-segments");
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", tr(key));
    return el;
  }

  async function open() {
    if (modal) {
      ui.byId("feedback-summary")?.focus();
      return;
    }
    ui.dismissOverlays?.();
    restoreFocus = doc.activeElement;
    const restored = session && hasEdits(session);
    const draft = (session ??= newDraft());
    const version = versionText(
      ui.byId("dashboard-version")?.textContent?.trim(),
    );
    const backdrop = make("div", "dialog-backdrop feedback-backdrop");
    modal = backdrop;
    const panel = make("section", "dashboard-dialog feedback-dialog");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "feedback-heading");
    const heading = make("div", "dialog-heading");
    const title = make("h2", "", tr("title"));
    title.id = "feedback-heading";
    const modes = make("div", "feedback-mode");
    const formMode = button("mode-form", "form", "pen", () =>
      switchMode(false),
    );
    const previewMode = button("mode-preview", "preview", "eye", () =>
      switchMode(true),
    );
    modes.append(formMode, previewMode);
    const dismiss = make("button", "dialog-close", "×");
    dismiss.type = "button";
    dismiss.setAttribute("aria-label", l10n.t("dialog-close"));
    dismiss.addEventListener("click", close);
    heading.append(title, modes);
    if (ui.dialogGuide) heading.append(ui.dialogGuide("feedback"));
    heading.append(dismiss);

    const content = make("div", "feedback-content");
    const categories = group("category");
    categories.id = "feedback-category";
    const kindIcons = { bug: "info", feature: "spark", migration: "route" };
    const kindButtons = Object.keys(CATEGORIES).map((kind) =>
      button("kind-" + kind, "kind-" + kind, kindIcons[kind], () => {
        if (draft.kind === kind) return;
        draft.kind = kind;
        renderFields();
        update(
          draft.answers.some(Boolean) || draft.manual !== null
            ? "retained"
            : "",
        );
      }),
    );
    categories.append(...kindButtons);

    const titleRow = make("div", "feedback-label-row");
    const label = make("label", "feedback-label", tr("summary"));
    const summary = make("input", "feedback-input");
    summary.id = "feedback-summary";
    summary.type = "text";
    summary.required = true;
    summary.maxLength = 160;
    summary.value = draft.title;
    summary.autocomplete = "off";
    label.htmlFor = summary.id;
    const counter = make("span", "feedback-counter");
    counter.setAttribute("aria-hidden", "true");
    titleRow.append(label, counter);
    summary.addEventListener("input", () => {
      draft.title = summary.value;
      summary.removeAttribute("aria-invalid");
      update();
    });

    const manualNote = make("div", "feedback-manual");
    const reset = button("reset", "reset", "reset", () => ask("reset"));
    manualNote.append(make("span", "", tr("manual-note")), reset);
    const form = make("div", "feedback-form");
    const prompts = make("div", "feedback-prompts");
    let fields;
    function renderFields() {
      summary.placeholder = tr("title-" + draft.kind);
      kindButtons.forEach((el) =>
        el.setAttribute(
          "aria-pressed",
          String(el.id === "feedback-kind-" + draft.kind),
        ),
      );
      prompts.replaceChildren();
      fields = QUESTIONS[draft.kind].map(([name, , optional], index) => {
        const block = make("div", "feedback-question");
        const key = "field-" + name;
        const caption = make("label", "feedback-label", tr(key));
        if (optional)
          caption.append(make("span", "feedback-optional", tr("optional")));
        const input = make("textarea", "feedback-input");
        input.id = "feedback-" + key;
        caption.htmlFor = input.id;
        input.rows = index ? 3 : 4;
        input.value = draft.answers[index];
        input.addEventListener("input", () => {
          draft.answers[index] = input.value;
          update();
        });
        block.append(caption, input);
        prompts.append(block);
        return input;
      });
    }

    const diagnosticBox = make("div", "feedback-diagnostic-box");
    const details = make("div", "feedback-details");
    details.id = "feedback-details";
    const disclosure = button(
      "toggle-diagnostics",
      "diagnostics",
      "chevron",
      () => {
        showDiagnostics(details.hidden);
        if (!details.hidden) details.scrollIntoView?.({ block: "nearest" });
      },
    );
    disclosure.setAttribute("aria-controls", details.id);
    function showDiagnostics(open) {
      details.hidden = !open;
      disclosure.setAttribute("aria-expanded", String(open));
    }
    showDiagnostics(false);
    const versions = make(
      "span",
      "feedback-versions",
      "ZoTracer " + version + " · Zotero " + versionText(zotero.version),
    );
    disclosure.append(versions);
    const includeLabel = make("label", "feedback-include");
    const include = make("input");
    include.type = "checkbox";
    include.id = "feedback-include";
    include.checked = draft.include;
    include.addEventListener("change", () => {
      draft.include = include.checked;
      update();
    });
    includeLabel.append(include, make("span", "", tr("include")));
    const diagnostics = make("textarea", "feedback-input feedback-code");
    diagnostics.id = "feedback-diagnostics";
    diagnostics.setAttribute("aria-label", tr("diagnostics"));
    diagnostics.spellcheck = false;
    diagnostics.rows = 6;
    diagnostics.value = draft.diagnostics;
    diagnostics.addEventListener("input", () => {
      draft.diagnostics = diagnostics.value;
      update();
    });
    const detailActions = make("div", "feedback-detail-actions");
    const copyDiagnostics = button(
      "email-diagnostics",
      "email-diagnostics",
      "copy",
      () => copy(diagnostics.value, "copied-diagnostics"),
    );
    detailActions.append(
      make("span", "", tr("diagnostics-note")),
      copyDiagnostics,
    );
    details.append(detailActions, diagnostics);
    diagnosticBox.append(disclosure, includeLabel, details);
    form.append(prompts, diagnosticBox);

    const preview = make(
      "textarea",
      "feedback-input feedback-code feedback-preview",
    );
    preview.id = "feedback-preview";
    preview.rows = 14;
    preview.spellcheck = false;
    preview.setAttribute("aria-label", tr("preview"));
    preview.addEventListener("input", () => {
      // An exact manual revision takes precedence until the user restores the form.
      draft.manual = preview.value === generated() ? null : preview.value;
      update();
    });
    content.append(categories, titleRow, summary, manualNote, form, preview);

    const footer = make("div", "feedback-footer");
    const notice = make("p", "feedback-notice");
    notice.id = "feedback-notice";
    notice.setAttribute("role", "status");
    summary.setAttribute("aria-describedby", notice.id);
    const review = make("p", "feedback-review");
    const actions = make("div", "feedback-actions");
    const clear = button("clear", "clear", null, () => ask("clear"));
    const confirmation = make("div", "feedback-confirmation");
    confirmation.hidden = true;
    const question = make("p");
    question.id = "feedback-question";
    const cancel = make("button", "button", l10n.t("common-cancel"));
    const confirm = make("button", "button");
    cancel.type = confirm.type = "button";
    cancel.id = "feedback-cancel";
    confirm.id = "feedback-confirm";
    cancel.setAttribute("aria-describedby", question.id);
    confirm.setAttribute("aria-describedby", question.id);
    confirmation.append(question, cancel, confirm);
    let pending = null;
    function ask(action) {
      pending = action;
      question.textContent = tr("confirm-" + action);
      confirm.textContent = tr(action);
      notice.hidden = review.hidden = actions.hidden = true;
      confirmation.hidden = false;
      cancel.focus();
    }
    function dismissQuestion(restore = false) {
      if (!pending) return;
      const trigger = pending === "clear" ? clear : reset;
      pending = null;
      confirmation.hidden = true;
      notice.hidden = review.hidden = actions.hidden = false;
      if (restore) trigger.focus();
    }
    cancel.addEventListener("click", () => dismissQuestion(true));
    confirm.addEventListener("click", () => {
      if (!pending) return;
      draft.manual = null;
      if (pending === "reset") {
        update();
        (draft.previewing ? preview : fields[0]).focus();
        return;
      }
      draft.title = summary.value = "";
      draft.answers.fill("");
      draft.diagnostics = diagnostics.value = draft.original ?? "";
      showDiagnostics(false);
      summary.removeAttribute("aria-invalid");
      renderFields();
      switchMode(false);
      summary.focus();
    });
    const copyDraft = button(
      "copy-draft",
      "copy-draft",
      "copy",
      () =>
        copy(
          [summary.value.trim(), preview.value].filter(Boolean).join("\n\n"),
          "copied-draft",
        ),
      "button",
    );
    const openEmpty = button(
      "open-empty",
      "open-empty",
      "external",
      () => launch(REPO + "/issues/new"),
      "button primary",
    );
    const submit = button(
      "submit",
      "open-issue",
      "github",
      () => {
        if (!summary.value.trim()) {
          summary.setAttribute("aria-invalid", "true");
          message("title-required", true);
          summary.focus();
          return;
        }
        const url = draftURL();
        if (url) return launch(url);
      },
      "button primary",
    );
    actions.append(clear, copyDraft, openEmpty, submit);
    footer.append(notice, review, actions, confirmation);

    const other = make("div", "feedback-other");
    const channels = make("div", "feedback-channels");
    const address = make("span", "feedback-address", EMAIL);
    const copyEmail = button("email-copy", "email-copy", "copy", () =>
      copy(EMAIL, "email-copied"),
    );
    copyEmail.title = tr("email-copy");
    copyEmail.setAttribute("aria-label", tr("email-copy"));
    const email = button("email-send", "email-send", "external", () => {
      const suffix =
        version === "unavailable" ? "" : " v" + version.replace(/^v/, "");
      const subject = "[ZoTracer" + suffix + "] " + tr("email-subject");
      return launch(
        "mailto:" + EMAIL + "?subject=" + encodeURIComponent(subject),
        "email-unavailable",
      );
    });
    const discussions = button("discussions", "discussions", "feedback", () =>
      launch(REPO + "/discussions"),
    );
    const contact = make("span", "feedback-contact");
    contact.append(address, copyEmail);
    channels.append(contact, email, discussions);
    const emailNote = make("p", "feedback-email-note", tr("email-note"));
    emailNote.id = "feedback-email-note";
    email.setAttribute("aria-describedby", emailNote.id);
    other.append(channels, emailNote);
    other.setAttribute("role", "group");
    other.setAttribute("aria-label", tr("other"));
    panel.append(heading, content, footer, other);
    backdrop.append(panel);

    function message(key, error = false) {
      notice.textContent = key ? tr(key) : "";
      notice.dataset.error = String(error);
    }

    async function copy(value, success) {
      try {
        if (await copyTextToClipboard(value, zotero, win)) {
          message(success);
          return;
        }
      } catch {
        // Keep the selectable address, diagnostics and preview available.
      }
      message("email-failed", true);
    }

    async function launch(url, failure = "open-failed") {
      try {
        message("");
        if ((await zotero.launchURL(url)) === false) message(failure, true);
      } catch {
        message(failure, true);
      }
    }

    function generated() {
      return draftBody(
        draft.kind,
        draft.include ? draft.diagnostics : null,
        draft.answers,
      );
    }
    function draftURL() {
      try {
        return issueURL(draft.kind, summary.value.trim(), preview.value);
      } catch {
        // Check the actual encoded link, including Unicode and the selected template.
        return null;
      }
    }

    function switchMode(previewing) {
      draft.previewing = previewing;
      content.scrollTop = 0;
      update();
      (previewing ? formMode : previewMode).focus();
    }

    function update(hint = "") {
      dismissQuestion();
      message(hint);
      syncDraft();
    }

    function syncDraft() {
      const manual = draft.manual !== null;
      const loading = draft.original === null;
      const waiting = loading && draft.include && !manual;
      const body = draft.manual ?? generated();
      if (preview.value !== body) preview.value = body;
      preview.readOnly = waiting;
      form.hidden = draft.previewing;
      preview.hidden = !draft.previewing;
      formMode.hidden = !draft.previewing;
      previewMode.hidden = draft.previewing;
      manualNote.hidden = !manual;
      for (const field of fields) field.readOnly = manual;
      // In manual mode the body may no longer contain the generated diagnostics.
      diagnosticBox.hidden = manual;
      diagnostics.readOnly = manual || loading;
      copyDiagnostics.disabled = loading || !draft.diagnostics;
      counter.textContent = summary.value.length + " / " + summary.maxLength;
      clear.hidden = !hasEdits(draft);
      copyDraft.disabled = waiting;
      const tooLong = !waiting && !draftURL();
      submit.disabled = waiting || tooLong;
      submit.hidden = tooLong;
      openEmpty.hidden = !tooLong;
      review.textContent = tr(
        waiting ? "loading" : tooLong ? "too-long" : "review",
      );
      review.dataset.warning = String(tooLong);
    }

    panel.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (pending) dismissQuestion(true);
        else close();
      } else if (event.key === "Tab") {
        const first = draft.previewing ? formMode : previewMode;
        if (event.shiftKey && doc.activeElement === first) {
          event.preventDefault();
          discussions.focus();
        } else if (!event.shiftKey && doc.activeElement === discussions) {
          event.preventDefault();
          first.focus();
        }
      }
    });
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close();
    });
    renderFields();
    update(restored ? "restored" : "");
    ui.byId("dashboard-app")?.setAttribute("inert", "");
    doc.documentElement.append(backdrop);
    summary.focus();
    if (draft.original !== null) return;
    const result = await collectDiagnostics({
      zotero,
      version,
      manager: ui.manager,
    });
    if (modal !== backdrop || win.closed) return;
    draft.original = draft.diagnostics = diagnostics.value = result;
    // Background work must not dismiss a pending clear or reset confirmation.
    syncDraft();
  }

  const bind = ui.bind;
  ui.bind = function () {
    bind.call(this);
    this.byId("feedback-open")?.addEventListener("click", () => void open());
  };
  win.addEventListener("unload", close, { once: true });
  ui.openFeedback = open;
}

const api = { collectDiagnostics, issueURL, draftBody, attach };
export { collectDiagnostics, issueURL, draftBody, attach };
export default api;
