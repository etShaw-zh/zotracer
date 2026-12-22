import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { safeFeedURL } from "./journal-preview.mjs";

const tr = (key, args) => l10n.t("journal-" + key, args);
const issueForm =
  "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-";

// One expanded source at a time. Changing variants must not leave a preview
// beneath the wrong address, even if a native fetch ignores cancellation.
export function journalDetails({ node, button, zotero, win, preview }) {
  let pending;

  function cancel() {
    if (!pending) return;
    pending.controller.abort();
    pending.output.replaceChildren();
    pending.trigger.setAttribute("aria-expanded", "false");
    pending = null;
  }

  async function open(url) {
    try {
      if ((await zotero.launchURL(url)) !== false) return;
    } catch {
      // Offer a selectable link if the system has no browser handler.
    }
    if (!win.closed) win.prompt(l10n.t("feedback-email-failed"), url);
  }
  function contribution(sourceId) {
    const form = sourceId
      ? "problem.yml&resource=" + encodeURIComponent(sourceId)
      : "journal.yml";
    return button(
      tr(sourceId ? "feedback" : "suggest"),
      () => open(issueForm + form),
      sourceId ? "journal-link journal-feedback" : "journal-link",
      "external",
    );
  }

  async function load(url, output, trigger) {
    const collapse = pending?.trigger === trigger;
    cancel();
    if (collapse) return;
    const controller = new win.AbortController();
    pending = { controller, output, trigger };
    trigger.setAttribute("aria-expanded", "true");
    output.textContent = l10n.t("settings-stats-loading");
    try {
      const papers = await preview(url, { win, signal: controller.signal });
      if (controller.signal.aborted) return;
      output.replaceChildren();
      if (!papers.length) output.textContent = tr("preview-empty");
      for (const paper of papers) {
        const item = node("article", "journal-paper");
        const title = paper.title || paper.url || tr("title");
        item.append(
          paper.url
            ? button(
                title,
                () => open(paper.url),
                "journal-link journal-article",
                "external",
              )
            : node("strong", "", title),
        );
        const byline = [paper.authors, paper.date].filter(Boolean).join(" · ");
        if (byline) item.append(node("p", "journal-meta", byline));
        if (paper.abstract) item.append(node("p", "", paper.abstract));
        output.append(item);
      }
    } catch {
      if (controller.signal.aborted) return;
      pending = null;
      trigger.setAttribute("aria-expanded", "false");
      output.replaceChildren(
        node("span", "journal-warning", tr("preview-error")),
        button(
          l10n.t("discovery-retry"),
          () => load(url, output, trigger),
          "journal-link",
        ),
      );
    }
  }
  function coverage(section, evidence) {
    const fields = evidence.fields;
    for (const state of ["native", "corrected", "missing", "invalid"]) {
      const labels = Object.keys(fields)
        .filter((key) => fields[key] === state)
        .map((key) => (key === "doi" ? "DOI" : tr(key)));
      if (!labels.length) continue;
      const line = node("div", "journal-coverage");
      line.append(
        node("span", "journal-" + state, tr(state)),
        node("span", "", labels.join(" · ")),
      );
      section.append(line);
    }
  }

  function address(source, kind) {
    const url = safeFeedURL(source[kind + "Url"], { allowHttp: true });
    const evidence = source.verification?.[kind];
    if (!url || !evidence) return null;
    const section = node("section", "journal-address");
    const heading = node("div", "journal-line");
    heading.append(node("strong", "", tr(kind)));
    heading.append(
      node(
        "span",
        "journal-meta",
        tr("verified", { date: evidence.verifiedAt.slice(0, 10) }),
      ),
    );
    section.append(heading);
    section.append(node("p", "journal-url", url));
    coverage(section, evidence);
    const actions = node("div", "journal-line");
    const output = node("div", "journal-papers");
    output.setAttribute("aria-live", "polite");
    const notice = node("span", "journal-meta");
    notice.setAttribute("role", "status");
    const copy = button(
      tr("copy"),
      async () => {
        try {
          if (await copyTextToClipboard(url, zotero, win)) {
            notice.textContent = l10n.t("feedback-email-copied");
            return;
          }
        } catch {
          // The feed URL is public. Native clipboard access can be unavailable.
        }
        if (!win.closed) win.prompt(l10n.t("feedback-email-failed"), url);
      },
      "button journal-copy",
      "copy",
    );
    actions.append(copy);
    if (safeFeedURL(url)) {
      const trigger = button(
        tr("preview"),
        () => load(url, output, trigger),
        "button journal-preview",
        "eye",
      );
      trigger.setAttribute("aria-expanded", "false");
      actions.append(trigger);
    } else actions.append(node("span", "journal-meta", tr("http")));
    actions.append(notice);
    section.append(actions, output);
    return section;
  }

  function render(
    { source, journal, matches, recommendation },
    { manual, controls } = {},
  ) {
    const body = node("div", "journal-details");
    if (recommendation)
      body.append(node("p", "journal-reason", tr("reason", recommendation)));
    const identifiers = [
      journal.issn && "ISSN " + journal.issn,
      journal.eissn && "eISSN " + journal.eissn,
      source.sourceId,
    ];
    const header = node("div", "journal-line");
    header.append(
      node("span", "journal-meta", identifiers.filter(Boolean).join(" · ")),
      contribution(source.sourceId),
    );
    body.append(header);
    if (matches.length) {
      const local = node("div", "journal-native-feeds");
      local.append(
        node("strong", "", tr("matches", { count: matches.length })),
      );
      for (const match of matches) {
        const entry = node("div", "journal-line");
        const label =
          tr(match.via) +
          " #" +
          match.libraryId +
          (match.updateFailed ? " · " + tr("failed") : "");
        entry.append(
          node(
            "span",
            match.updateFailed ? "journal-warning" : "journal-meta",
            label,
          ),
        );
        if (controls) entry.append(...controls(match));
        local.append(entry);
      }
      body.append(local);
    }
    if (source.statusReason)
      body.append(node("p", "journal-warning", source.statusReason));
    if (["active", "degraded"].includes(source.status)) {
      if (manual)
        body.append(node("p", "journal-manual-help", tr("manual-help")));
      const variants = node("div", "journal-variants");
      for (const kind of ["official", "adapted"]) {
        const variant = address(source, kind);
        if (variant) variants.append(variant);
      }
      if (variants.children.length) body.append(variants);
    }
    return body;
  }
  return { render, cancel, contribution };
}
