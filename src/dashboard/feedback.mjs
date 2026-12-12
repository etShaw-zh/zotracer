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
function draftBody(category, diagnostics) {
  const sections = {
    bug: [
      "What happened / 问题描述",
      "Steps to reproduce / 复现步骤",
      "Expected behavior / 预期行为",
    ],
    feature: ["Use case / 使用场景", "Proposed behavior / 期望功能"],
    migration: [
      "Source and previous version / 迁移来源与原版本",
      "Migration steps and failure stage / 操作步骤与失败阶段",
      "Expected and actual result / 预期与实际结果",
    ],
  };
  return (
    sections[category].map((title) => `## ${title}\n\n`).join("\n") +
    `\n## Diagnostics / 诊断信息\n\n\`\`\`text\n${diagnostics}\n\`\`\`\n`
  );
}
function attach(ui, zotero, win) {
  const doc = win.document;
  const tr = (id) => l10n?.t(id) || id;
  const make = (tag, cls, text) => ui.node(tag, cls, text);
  let modal = null;
  let restoreFocus;
  function close() {
    if (!modal) return;
    modal.remove();
    modal = null;
    ui.byId("dashboard-app")?.removeAttribute("inert");
    if (restoreFocus?.isConnected) restoreFocus.focus();
  }
  async function open() {
    if (modal) {
      modal.querySelector("select")?.focus();
      return;
    }
    ui.dismissOverlays?.();
    restoreFocus = doc.activeElement;
    const backdrop = make("div", "dialog-backdrop feedback-backdrop");
    modal = backdrop;
    const panel = make("section", "dashboard-dialog feedback-dialog");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "feedback-heading");
    const heading = make("div", "dialog-heading");
    const title = make("h2", "", tr("feedback-title"));
    title.id = "feedback-heading";
    const dismiss = make("button", "dialog-close", "×");
    dismiss.type = "button";
    dismiss.setAttribute("aria-label", tr("dialog-close"));
    dismiss.addEventListener("click", close);
    heading.append(title, dismiss);
    const note = make("p", "settings-note", tr("feedback-privacy"));
    const category = make("select");
    category.id = "feedback-category";
    for (const key of Object.keys(CATEGORIES)) {
      const option = make("option", "", tr("feedback-kind-" + key));
      option.value = key;
      category.append(option);
    }
    category.value = "bug";
    const summary = make("input");
    summary.id = "feedback-summary";
    summary.type = "text";
    summary.maxLength = 160;
    const preview = make("textarea");
    preview.id = "feedback-preview";
    preview.rows = 14;
    preview.readOnly = true;
    const row = (labelKey, control) => {
      const label = make("label", "feedback-field", tr(labelKey));
      label.htmlFor = control.id;
      panel.append(label, control);
    };
    panel.append(heading, note);
    row("feedback-category", category);
    row("feedback-summary", summary);
    row("feedback-preview", preview);
    const status = make("p", "settings-note", tr("feedback-loading"));
    status.setAttribute("role", "status");
    const actions = make("div", "feedback-actions");
    const discussions = make(
      "button",
      "settings-button",
      tr("feedback-discussions"),
    );
    discussions.type = "button";
    discussions.addEventListener("click", () =>
      zotero.launchURL(REPO + "/discussions"),
    );
    const submit = make("button", "button primary", tr("feedback-open-issue"));
    submit.type = "button";
    submit.disabled = true;
    actions.append(discussions, submit);
    panel.append(status, actions);
    let diagnostics = "";
    const version = versionText(
      ui.byId("dashboard-version")?.textContent?.trim(),
    );
    const email = make("section", "feedback-email");
    const address = make("span", "feedback-address", EMAIL);
    const controls = make("div", "feedback-actions");
    const message = make("span", "feedback-email-status");
    message.setAttribute("role", "status");
    function emailButton(action, handler) {
      const button = make(
        "button",
        "settings-button",
        tr("feedback-email-" + action),
      );
      button.id = "feedback-email-" + action;
      button.type = "button";
      button.addEventListener("click", handler);
      controls.append(button);
      return button;
    }
    async function copy(value) {
      try {
        if (await copyTextToClipboard(value, zotero, win)) {
          message.textContent = tr("feedback-email-copied");
          return;
        }
      } catch {
        /* The address and preview remain selectable. */
      }
      message.textContent = tr("feedback-email-failed");
    }
    controls.append(address);
    const copyEmail = emailButton("copy", () => copy(EMAIL));
    const copyDiagnostics = emailButton("diagnostics", () => copy(diagnostics));
    copyDiagnostics.disabled = true;
    const send = emailButton("send", async () => {
      const suffix =
        version === "unavailable" ? "" : " v" + version.replace(/^v/, "");
      const subject =
        "[ZoTracer" + suffix + "] " + tr("feedback-email-subject");
      message.textContent = "";
      try {
        await zotero.launchURL(
          "mailto:" + EMAIL + "?subject=" + encodeURIComponent(subject),
        );
      } catch {
        message.textContent = tr("feedback-email-unavailable");
      }
    });
    email.append(
      make("h3", "", tr("feedback-email-title")),
      make("p", "settings-note", tr("feedback-email-note")),
      controls,
      message,
    );
    panel.append(email);
    backdrop.append(panel);
    const focusable = () =>
      [
        dismiss,
        category,
        summary,
        preview,
        discussions,
        submit,
        copyEmail,
        copyDiagnostics,
        send,
      ].filter((el) => !el.disabled);
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      if (event.key === "Tab") {
        const nodes = focusable(),
          first = nodes[0],
          last = nodes.at(-1);
        if (event.shiftKey && doc.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && doc.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close();
    });
    ui.byId("dashboard-app")?.setAttribute("inert", "");
    doc.documentElement.append(backdrop);
    category.focus();
    let generatedDraft = "";
    category.addEventListener("change", () => {
      // Refresh untouched scaffolding, but never replace user edits.
      if (preview.value === generatedDraft) {
        generatedDraft = draftBody(category.value, diagnostics);
        preview.value = generatedDraft;
      }
      status.textContent = tr("feedback-review");
    });
    submit.addEventListener("click", () => {
      if (!summary.value.trim()) {
        status.textContent = tr("feedback-title-required");
        summary.focus();
        return;
      }
      try {
        const url = issueURL(
          category.value,
          summary.value.trim(),
          preview.value,
        );
        zotero.launchURL(url);
        status.textContent = tr("feedback-review");
      } catch {
        status.textContent = tr("feedback-too-long");
      }
    });
    diagnostics = await collectDiagnostics({
      zotero,
      version,
      manager: ui.manager,
    });
    if (modal !== backdrop || win.closed) return;
    generatedDraft = draftBody(category.value, diagnostics);
    preview.value = generatedDraft;
    preview.readOnly = false;
    submit.disabled = false;
    copyDiagnostics.disabled = false;
    status.textContent = tr("feedback-review");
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
