/* global URL */
import l10n from "./l10n.mjs";
import { copyTextToClipboard } from "./clipboard.mjs";
import { previewItems, safeFeedURL } from "./journal-preview.mjs";

const tr = (key, args) => l10n.t("journal-" + key, args);
const issueForm =
  "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-";

// Only a successful check with a known item count can diagnose an empty feed.
// A second address alone does not prove that Zotero skipped any articles.
export function subscriptionHint(matches) {
  const empty = matches.some((m) => !m.updateFailed && m.itemCount === 0);
  if (matches.length > 1) {
    const populated = matches.find((m) => !m.updateFailed && m.itemCount > 0);
    return {
      label: tr("duplicate"),
      detail:
        empty && populated
          ? tr("duplicate-empty", { id: String(populated.libraryId) })
          : tr("duplicate-help"),
      warning: true,
    };
  }
  if (empty)
    return {
      label: tr("no-items"),
      detail: tr("no-items-help"),
      warning: true,
    };
  if (matches[0]?.via === "alias")
    return { label: tr("alias"), detail: tr("alias-help"), warning: false };
}

// One expanded source at a time. Changing variants must not leave a preview
// beneath the wrong address, even if a native fetch ignores cancellation.
export function journalDetails({
  node,
  button,
  zotero,
  win,
  preview,
  adaptation,
  watchAdaptation,
  verify,
}) {
  let pending,
    unwatch,
    generation = 0;

  function cancel() {
    generation++;
    unwatch?.();
    unwatch = undefined;
    cancelPreview();
  }
  function cancelPreview() {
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

  // Build the public draft only on an explicit click. Never serialize the
  // recommendation object (it also contains private library counts).
  function suggestJournal({ title, issn }) {
    const draft = new URL(issueForm + "journal-request.yml");
    draft.searchParams.set("title", "[期刊推荐] " + title);
    draft.searchParams.set("journal", title);
    if (issn) draft.searchParams.set("issn", issn);
    return open(draft.href);
  }

  async function load(url, output, trigger, local, retry = false) {
    if (trigger.disabled) return;
    const collapse = !retry && pending?.trigger === trigger;
    cancelPreview();
    if (collapse) return;
    const controller = new win.AbortController();
    pending = { controller, output, trigger };
    trigger.setAttribute("aria-expanded", "true");
    output.textContent = l10n.t("settings-stats-loading");
    try {
      const papers = local
        ? await local(controller.signal, retry)
        : await preview(url, { win, signal: controller.signal });
      if (controller.signal.aborted) return;
      output.replaceChildren();
      // A failed local check has its own status and retry action. It must
      // never appear as an empty feed or a failed native subscription.
      if (!papers) {
        pending = null;
        trigger.setAttribute("aria-expanded", "false");
        return;
      }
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
        const citation = [
          paper.journal,
          paper.issn && "ISSN " + paper.issn,
          paper.doi && "DOI " + paper.doi,
        ].filter(Boolean);
        if (citation.length)
          item.append(node("p", "journal-meta", citation.join(" · ")));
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
          () => load(url, output, trigger, local, true),
          "journal-link",
        ),
      );
    }
  }

  function fieldLabel(key) {
    return key === "doi" || key === "issn" ? key.toUpperCase() : tr(key);
  }
  function coverage(section, evidence) {
    const fields = evidence.fields;
    for (const state of ["native", "corrected", "missing", "invalid"]) {
      const labels = Object.keys(fields)
        .filter((key) => fields[key] === state)
        .map(fieldLabel);
      if (!labels.length) continue;
      const line = node("div", "journal-coverage");
      line.append(
        node("span", "journal-" + state, tr(state)),
        node("span", "", labels.join(" · ")),
      );
      section.append(line);
    }
  }

  // The catalog describes what Zotero read during verification. The switch
  // and access report below it concern only this profile's Radar reader.
  function localReader(section, source, url, trigger, output) {
    const ticket = generation;
    const gone = () => ticket !== generation || win.closed;
    const request = (action, cancelled = gone) =>
      adaptation(source.sourceId, source.officialUrl, action, cancelled);
    const panel = node("div", "journal-adaptation");
    panel.hidden = true;
    const label = node("label");
    const toggle = node("input", "journal-optimize");
    toggle.type = "checkbox";
    label.append(toggle, node("strong", "", tr("optimize")));
    const hint = node("p", "journal-meta", tr("optimize-hint"));
    hint.id = "journal-optimize-hint-" + source.sourceId;
    toggle.setAttribute("aria-describedby", hint.id);
    const fields = node("p", "journal-supplements");
    const access = node("div", "journal-line journal-access");
    access.setAttribute("role", "status");
    const error = node("p", "journal-warning");
    error.setAttribute("role", "alert");
    const content = [label, fields, hint, access, error];
    section.append(panel);
    let current,
      revision = 0;

    function show(value) {
      error.textContent = "";
      if (!value) {
        if (current) {
          panel.replaceChildren(
            node("p", "journal-warning", tr("rule-unavailable")),
          );
        }
        current = null;
        return;
      }
      if (!current) panel.replaceChildren(...content);
      current = value;
      panel.hidden = false;
      toggle.checked = value.enabled;
      const names = value.fields
        .filter((key) => source.verification.official.fields[key] !== "native")
        .map(fieldLabel);
      fields.textContent = names.length
        ? [tr("supplements"), ...names].join(" · ")
        : "";
      const { state, checkedAt, verifiedAt, retryAt } = value;
      const recheck = state === "stale" || state === "failed";
      const stamp = (ms) => new Date(ms).toLocaleString(l10n.locale());
      const report = [tr("access")];
      if (!recheck) report.push(tr(state));
      else if (value.error) report.push(tr("check-" + value.error));
      else if (state === "failed") report.push(tr("expired"));
      if (checkedAt && (state !== "stale" || value.error))
        report.push(stamp(checkedAt));
      if (state === "stale")
        report.push(tr("cached", { date: stamp(verifiedAt) }));
      if (recheck && retryAt)
        report.push(tr("retry-at", { date: stamp(retryAt) }));
      access.replaceChildren(
        node(
          "span",
          recheck ? "journal-warning" : "journal-meta",
          report.join(" · "),
        ),
      );
      if (recheck)
        access.append(
          button(
            l10n.t("discovery-retry"),
            () => load(url, output, trigger, read, true),
            "journal-link journal-check-retry",
          ),
        );
    }

    toggle.addEventListener("change", async () => {
      if (toggle.disabled || gone() || !current) return;
      if (pending?.trigger === trigger) cancelPreview();
      const token = revision;
      const stale = () => gone() || token !== revision;
      const focused = win.document.activeElement === toggle;
      toggle.disabled = trigger.disabled = true;
      try {
        const next = await request(
          toggle.checked ? "enable" : "disable",
          stale,
        );
        if (!stale()) show(next);
      } catch {
        if (stale()) return;
        toggle.checked = current.enabled;
        error.textContent = tr("optimize-error");
      } finally {
        if (!stale()) {
          toggle.disabled = trigger.disabled = false;
          if (focused && win.document.activeElement === win.document.body)
            (current ? toggle : trigger).focus({ preventScroll: true });
        }
      }
    });

    async function read(signal, retry) {
      const cancelled = () => gone() || signal.aborted;
      const value = await request(retry ? "retry" : "preview", cancelled);
      if (cancelled()) return;
      if (!value && !current) return preview(url, { win, signal });
      show(value);
      if (value?.state === "fresh" || value?.state === "stale")
        return previewItems(value.items ?? []);
    }
    // Only inspect a single expanded source. Opening the list does not
    // inspect every cache or visit any publisher.
    async function status(choice) {
      if (gone()) return;
      // The window saving the choice already awaits its own readback.
      if (typeof choice === "boolean" && current && toggle.checked === choice)
        return;
      const token = ++revision;
      const stale = () => gone() || token !== revision;
      if (pending?.trigger === trigger) cancelPreview();
      output.replaceChildren();
      toggle.disabled = trigger.disabled = true;
      try {
        const value = await request("status", stale);
        if (!stale()) show(value);
      } catch {
        // The official preview and subscription controls remain available.
        if (!stale()) show(null);
      } finally {
        if (!stale()) toggle.disabled = trigger.disabled = false;
      }
    }
    unwatch = watchAdaptation?.(source.sourceId, source.officialUrl, status);
    void status();
    return read;
  }

  function address(source, kind, journal) {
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
      let local;
      const trigger = button(
        tr("preview"),
        () => load(url, output, trigger, local),
        "button journal-preview",
        "eye",
      );
      trigger.setAttribute("aria-expanded", "false");
      if (kind === "official" && adaptation)
        local = localReader(section, source, url, trigger, output);
      actions.append(trigger);
    } else actions.append(node("span", "journal-meta", tr("http")));
    if (
      kind === "official" &&
      verify &&
      ["active", "degraded"].includes(source.status) &&
      safeFeedURL(source.officialUrl)
    ) {
      const help = button(
        l10n.t("verify-open"),
        () =>
          verify(
            { sourceId: source.sourceId, officialUrl: source.officialUrl },
            help,
          ),
        "button journal-verify-source",
      );
      actions.append(help);
    }
    const homepage = kind === "official" && safeFeedURL(journal.homepage);
    if (homepage)
      actions.append(
        button(
          tr("homepage"),
          () => open(homepage),
          "journal-link journal-homepage",
          "external",
        ),
      );
    actions.append(notice);
    section.append(actions, output);
    return section;
  }

  function render(
    { source, journal, matches, recommendation },
    { manualReason, controls } = {},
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
      const hint = subscriptionHint(matches);
      if (hint)
        local.append(
          node(
            "div",
            hint.warning ? "journal-warning" : "journal-meta",
            hint.detail,
          ),
        );
      for (const match of matches) {
        const entry = node("div", "journal-line");
        const label =
          tr(match.via) +
          " #" +
          match.libraryId +
          (!match.updateFailed && Number.isSafeInteger(match.itemCount)
            ? " · " + tr("item-count", { count: match.itemCount })
            : "") +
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
      if (manualReason)
        body.append(
          node(
            "div",
            "journal-manual-help",
            manualReason + " " + tr("manual-help"),
          ),
        );
      const variants = node("div", "journal-variants");
      for (const kind of ["official", "adapted"]) {
        const variant = address(source, kind, journal);
        if (variant) variants.append(variant);
      }
      if (variants.children.length) body.append(variants);
    }
    return body;
  }
  return { render, cancel, contribution, suggestJournal };
}
