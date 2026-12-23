import l10n from "./l10n.mjs";
import { previewFeed, safeFeedURL } from "./journal-preview.mjs";
import { journalDetails, subscriptionHint } from "./journal-details.mjs";
import { createVerificationPanel } from "./journal-verification.mjs";

const tr = (key, args) => l10n.t("journal-" + key, args);
const batch = 50;
const statuses = ["all", "subscribed", "unsubscribed", "unknown", "unlisted"];
const name = (term) =>
  term.name[l10n.locale()] || term.name["en-US"] || term.id;
const emptyFilters = () => ({
  domains: [],
  disciplines: [],
  topics: [],
  status: "all",
  search: "",
  recommendedOnly: false,
});

function resultMessage({ status, selection }, method, reason) {
  if (["created", "existing", "refreshed"].includes(status)) {
    const hint =
      selection === "excluded"
        ? "selection-excluded"
        : selection === "all" || selection === "selected"
          ? "selection-all"
          : "";
    return tr(status) + (hint ? " " + tr(hint) : "");
  }
  if (status === "refresh-failed") return tr(status);
  if (status === "unavailable") return tr("changed");
  if (status === "unknown") return tr("unconfirmed");
  if (method !== "subscribe") return tr("use-zotero");
  if (status === "unsupported") return reason + " " + tr("manual-help");
  return tr("action-failed");
}

// A tools-only update changes the shared revision. Compare the visible
// journal data before discarding an open preview. Native matches, reading
// counts and locally retained withdrawals can change at the same revision.
function sameSources(before, after, { rows, unlisted }, topics) {
  if (!before || before.recommendationState !== after.recommendationState)
    return false;
  const changed = before.revision !== after.revision;
  if (
    changed &&
    JSON.stringify(before.options) !== JSON.stringify(after.options)
  )
    return false;
  const { rows: previous, unlisted: oldLocal } = before.filter();
  if (JSON.stringify(oldLocal) !== JSON.stringify(unlisted)) return false;
  // Topic feeds cannot be recommended in the default (unfiltered) view.
  if (topics.length) {
    const reasons = (view) =>
      view
        .filter({ topics, recommendedOnly: true })
        .rows.map((r) => [r.source.sourceId, r.recommendation]);
    if (JSON.stringify(reasons(before)) !== JSON.stringify(reasons(after)))
      return false;
  }
  return (
    previous.length === rows.length &&
    rows.every((row, i) => {
      const old = previous[i];
      if (changed || row.source.status === "withdrawn")
        return JSON.stringify(row) === JSON.stringify(old);
      return (
        row.source.sourceId === old.source.sourceId &&
        row.source.status === old.source.status &&
        row.status === old.status &&
        row.recommendation?.collected === old.recommendation?.collected &&
        row.recommendation?.read === old.recommendation?.read &&
        JSON.stringify(row.matches) === JSON.stringify(old.matches)
      );
    })
  );
}

// Public taxonomy IDs may be renamed between catalog releases.
function reconcile(filters, options) {
  for (const key of ["domains", "disciplines", "topics"]) {
    const selected = new Set(filters[key]);
    filters[key] = options[key]
      .filter(
        (term) =>
          selected.has(term.id) ||
          term.previousIds?.some((id) => selected.has(id)),
      )
      .map((term) => term.id);
  }
}

export function attach(
  ui,
  zotero,
  win,
  { preview = previewFeed, verification } = {},
) {
  const node = (...args) => ui.node(...args);
  const div = (cls, text) => node("div", cls, text);
  function button(text, action, cls = "button", icon) {
    const el = node("button", cls);
    el.type = "button";
    if (icon) el.append(ui.icon(icon));
    if (text) el.append(node("span", "", text));
    el.addEventListener("click", action);
    return el;
  }
  function control(key, el) {
    el.id = "journal-" + key;
    return el;
  }
  function search(key) {
    const input = control(key, node("input"));
    input.type = "search";
    input.placeholder = tr(key);
    input.setAttribute("aria-label", input.placeholder);
    input.maxLength = 160;
    return input;
  }
  let filters = emptyFilters();
  let leave;
  let closeVerification = null;
  ui.closeJournalRadar = () => {
    leave?.();
    leave = null;
    closeVerification?.();
    closeVerification = null;
  };

  ui.renderJournalRadar = async () => {
    const host = ui.byId("journal-radar");
    if (!host || ui.view !== "journal-radar") return;
    ui.closeJournalRadar();
    const registry = zotero.ZoTracer?.Registry;
    const service = zotero.ZoTracer?.JournalSources;
    const verificationPanel = createVerificationPanel({
      node,
      win,
      zotero,
      ...(verification || {}),
    });
    closeVerification = () => verificationPanel.cancel();
    const details = journalDetails({
      node,
      button,
      zotero,
      win,
      preview,
      adaptation: service?.adaptation?.bind(service),
      watchAdaptation: service?.watchAdaptation?.bind(service),
      verify: (source, trigger) =>
        verificationPanel.openForSource(source, trigger),
    });
    const subscriptions = zotero.ZoTracer?.JournalSubscriptions;
    const busy = new Map(),
      unconfirmed = new Set(),
      // Keep the reservation visible in this window until its own native
      // metadata catches up, even if the user filters between the two.
      awaitingReadback = new Set(subscriptions?.pendingSources?.()),
      unavailableAddresses = new Map(),
      manualOnly = new Set();
    let stopped = false,
      sequence = 0,
      needsRender = false,
      stale,
      acknowledging = false,
      view,
      lastAction,
      expanded,
      off;
    let limit = batch;
    let terms = new Map();
    const active = () => !stopped && !win.closed && ui.view === "journal-radar";

    const toolbar = div("journal-toolbar");
    const picker = div("journal-picker");
    const domains = control(
      "domains",
      button("", () => toggle(fields.hidden), "button", "filter"),
    );
    const caption = node("span", "", tr("domains"));
    domains.append(caption, ui.icon("chevron"));
    domains.setAttribute("aria-controls", "journal-fields");
    domains.setAttribute("aria-expanded", "false");
    const fields = control("fields", div("journal-fields"));
    fields.hidden = true;
    fields.setAttribute("role", "group");
    fields.setAttribute("aria-label", tr("disciplines"));
    const find = search("find-field");
    const tree = div("journal-tree");
    fields.append(find, tree);
    picker.append(domains, fields);
    const status = control("status", node("select"));
    status.setAttribute("aria-label", tr("status"));
    const choices = statuses.map((value) => {
      const option = node("option", "", tr(value));
      option.value = value;
      status.append(option);
      return option;
    });
    const query = search("search");
    const searchBox = node("label", "journal-search");
    searchBox.append(ui.icon("search"), query);
    const reset = control("reset", button("", clear, "icon-button", "reset"));
    reset.title = l10n.t("filter-reset");
    reset.setAttribute("aria-label", reset.title);
    const refresh = control(
      "refresh",
      button(tr("refresh"), () => update("manual"), "button", "refresh"),
    );
    const verifyButton = control(
      "verify",
      button(
        l10n.t("verify-open"),
        () => verificationPanel.openGeneral(verifyButton),
        "journal-link",
      ),
    );
    toolbar.append(picker, status, searchBox, reset, refresh, verifyButton);
    const topics = div("journal-topics");
    topics.setAttribute("role", "group");
    topics.setAttribute("aria-label", tr("topics"));
    const alert = div("journal-alert");
    alert.setAttribute("role", "status");
    const panel = div("journal-panel");
    const summary = div("journal-line journal-info");
    const count = control("count", node("strong"));
    count.setAttribute("aria-live", "polite");
    const onlyLabel = node("label", "journal-only");
    const only = control("recommended-only", node("input"));
    only.type = "checkbox";
    only.disabled = true;
    only.addEventListener("change", () => {
      filters.recommendedOnly = only.checked;
      render();
    });
    onlyLabel.append(only, node("span", "", tr("recommended-only")));
    const recheck = control(
      "recheck",
      button(tr("recheck"), check, "journal-link", "refresh"),
    );
    const suggest = control("suggest", details.contribution());
    const privacy = control(
      "privacy",
      node("span", "journal-meta", tr("privacy")),
    );
    privacy.hidden = true;
    const requestNote = control(
      "request-note",
      div("journal-meta", tr("request-note")),
    );
    summary.append(count, onlyLabel, recheck, suggest, privacy);
    const libraryInfo = div("journal-library-info");
    libraryInfo.setAttribute("role", "status");
    const notice = control("notice", div("journal-notice"));
    notice.setAttribute("role", "status");
    const list = control("list", div("journal-list"));
    panel.append(summary, libraryInfo, notice, list);
    host.replaceChildren(
      toolbar,
      topics,
      alert,
      verificationPanel.element,
      panel,
    );
    topics.hidden = alert.hidden = true;
    domains.disabled =
      status.disabled =
      query.disabled =
      reset.disabled =
      recheck.disabled =
        true;
    list.textContent = l10n.t("settings-stats-loading");

    function toggle(show) {
      fields.hidden = !show;
      domains.setAttribute("aria-expanded", String(show));
      if (show) find.focus();
    }
    function outside(event) {
      if (!fields.hidden && !picker.contains(event.target)) toggle(false);
    }
    fields.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        toggle(false);
        domains.focus();
      }
    });
    win.document.addEventListener("pointerdown", outside);
    win.document.addEventListener("focusin", outside);
    function choose(key, id, checked) {
      filters[key] = checked
        ? [...filters[key], id]
        : filters[key].filter((value) => value !== id);
      render();
    }
    function hierarchy() {
      const accepts = (term) => view.matchesTerm(term, find.value);
      const option = (term, key) => {
        const label = node("label", key === "domains" ? "journal-parent" : "");
        const box = node("input", "journal-field");
        box.type = "checkbox";
        box.value = term.id;
        box.checked = filters[key].includes(term.id);
        box.addEventListener("change", () => choose(key, term.id, box.checked));
        label.append(box, node("span", "", name(term)));
        return label;
      };
      tree.replaceChildren();
      for (const group of view.options.domains) {
        const all = accepts(group);
        const children = view.options.disciplines.filter(
          (d) => d.parent === group.id && (all || accepts(d)),
        );
        if (!all && !children.length) continue;
        tree.append(option(group, "domains"));
        for (const item of children) tree.append(option(item, "disciplines"));
      }
      if (!tree.children.length) tree.textContent = tr("no-results");
    }
    function topicButtons() {
      topics.replaceChildren();
      const items = view.options.topics;
      topics.hidden = !items.length;
      if (!items.length) return;
      topics.append(node("span", "journal-meta", tr("topics")));
      const extra = [];
      for (const term of items) {
        const chip = button(
          name(term),
          () => {
            const pressed = !filters.topics.includes(term.id);
            chip.setAttribute("aria-pressed", String(pressed));
            choose("topics", term.id, pressed);
          },
          "journal-topic",
        );
        chip.setAttribute(
          "aria-pressed",
          String(filters.topics.includes(term.id)),
        );
        if (topics.children.length > 4) {
          extra.push(chip);
          chip.hidden = !filters.topics.includes(term.id);
        }
        topics.append(chip);
      }
      if (extra.length) {
        const more = button(
          l10n.t("filter-show-more"),
          () => {
            const open = more.getAttribute("aria-expanded") !== "true";
            more.setAttribute("aria-expanded", String(open));
            more.textContent = l10n.t(
              open ? "filter-show-fewer" : "filter-show-more",
            );
            for (const chip of extra)
              chip.hidden =
                !open && chip.getAttribute("aria-pressed") !== "true";
          },
          "journal-link",
        );
        more.setAttribute("aria-expanded", "false");
        topics.append(more);
      }
    }
    function clear() {
      toggle(false);
      filters = emptyFilters();
      query.value = find.value = "";
      status.value = "all";
      hierarchy();
      topicButtons();
      render();
      query.focus();
    }
    find.addEventListener("input", hierarchy);
    status.addEventListener("change", () => {
      filters.status = status.value;
      render();
    });
    query.addEventListener("input", () => {
      filters.search = query.value;
      render();
    });

    function check() {
      return read({ recheckStatus: true });
    }

    function unsupportedMessage() {
      const reason = subscriptions?.unsupportedReason?.() ?? "api";
      return tr("manual-" + reason, { version: zotero.version || "?" });
    }

    function filterRows() {
      // A timed-out transaction can outlive both its caller and a recheck.
      return view.filter({
        ...filters,
        unconfirmed: new Set([
          ...unconfirmed,
          ...awaitingReadback,
          ...(stale ?? []),
          ...(subscriptions?.pendingSources?.() ?? []),
        ]),
        unavailable: new Set(unavailableAddresses.keys()),
      });
    }

    // The source may no longer be in the filtered batch. Route actions back
    // through S2 with the exact native ID confirmed by the latest local read.
    function showResult() {
      notice.replaceChildren();
      if (!lastAction) return;
      const { id, title, method, result } = lastAction;
      const row = view.filter().rows.find((r) => r.source.sourceId === id);
      let match =
        result.libraryId != null
          ? row?.matches.find((m) => m.libraryId === result.libraryId)
          : row?.matches.length === 1
            ? row.matches[0]
            : undefined;
      if (method === "subscribe" && result.status === "unknown" && match) {
        result.status = match.updateFailed ? "refresh-failed" : "existing";
        result.libraryId = match.libraryId;
      }
      if (
        match &&
        ["created", "existing", "refreshed", "refresh-failed"].includes(
          result.status,
        )
      ) {
        if (match.updateFailed) result.status = "refresh-failed";
        else if (
          result.status === "refresh-failed" &&
          !stale &&
          !view.incomplete
        )
          result.status = "refreshed";
      }
      // S2 has already verified this ID. A failed or incomplete follow-up
      // cannot revoke it. Open and retry both revalidate the exact target.
      if (!match && row && result.libraryId != null) {
        if (
          stale ||
          view.incomplete ||
          row.status === "unknown" ||
          unconfirmed.has(id)
        ) {
          match = {
            libraryId: result.libraryId,
            updateFailed: result.status === "refresh-failed",
          };
        } else {
          lastAction = undefined;
          return;
        }
      }
      const message = resultMessage(
        result,
        method,
        result.status === "unsupported" ? unsupportedMessage() : "",
      );
      notice.append(node("span", "", title + " · " + message));
      if (!match) return;
      if (["created", "existing", "refreshed"].includes(result.status)) {
        const hint = subscriptionHint(row.matches);
        if (hint)
          notice.append(
            node("span", hint.warning ? "journal-warning" : "", hint.detail),
          );
      }
      const visible = row.matches.length && ui.byId("journal-summary-" + id);
      const add = (action) => {
        const el = button(
          tr(action),
          () => perform(row, action, match.libraryId, el),
          "journal-link journal-" + action,
        );
        el.disabled = busy.has(id);
        notice.append(el);
      };
      if (!visible && subscriptions?.open) add("open");
      if (
        (match.updateFailed || result.status === "refresh-failed") &&
        !(visible && match.updateFailed) &&
        ["active", "degraded"].includes(row.source.status) &&
        subscriptions?.supported?.() &&
        subscriptions.retry
      )
        add("retry");
    }

    async function perform(row, method, value, control) {
      const id = row.source.sourceId;
      if (
        !active() ||
        busy.has(id) ||
        (!list.contains(control) && !notice.contains(control))
      )
        return;
      const focused = win.document.activeElement === control;
      const previous = notice.contains(control) && lastAction;
      if (focused && method === "subscribe" && filters.recommendedOnly)
        only.focus({ preventScroll: true });
      busy.set(id, method);
      control.disabled = true;
      control.setAttribute("aria-busy", "true");
      control.textContent = tr("busy");
      if (method !== "open" && list.contains(control)) {
        lastAction = undefined;
        notice.textContent = "";
      }
      let result;
      try {
        result = await subscriptions[method](id, value);
      } catch {
        // A rejected save can still have created a feed. Never show the
        // native error text, which can contain a private subscription URL.
        result = { status: "unknown" };
      } finally {
        busy.delete(id);
        control.disabled = false;
        control.textContent = tr(method);
        control.removeAttribute("aria-busy");
      }
      if (!active()) return;
      if (result.status === "opened") {
        if (view && !host.contains(control)) render(true);
        return;
      }
      if (
        method === "subscribe" &&
        (result.status !== "unknown" || !subscriptions.pendingSources) &&
        ["unknown", "created", "existing", "refresh-failed"].includes(
          result.status,
        )
      )
        unconfirmed.add(id);
      if (result.status === "unsupported" && method !== "open")
        manualOnly.add(id);
      if (method === "subscribe" && result.status === "unavailable")
        unavailableAddresses.set(id, value);
      // A failed revalidation cannot replace a confirmed native ID with
      // an unknown target. Keep its actions until a complete read resolves it.
      if (
        result.status === "unknown" &&
        previous &&
        previous === lastAction &&
        previous.result.libraryId === value
      ) {
        await read({ force: true });
        return;
      }
      lastAction = {
        id,
        title: row.journal.title,
        method,
        result: { ...result },
      };
      if (
        focused &&
        win.document.activeElement === win.document.body &&
        list.contains(control)
      )
        control.focus({ preventScroll: true });
      // S2 already read back the save. A slow directory refresh should not
      // leave a removed row with no result or usable action.
      if (view && method === "subscribe" && filters.recommendedOnly)
        render(true);
      await read({ force: true });
    }

    function collapse() {
      details.cancel();
      if (expanded) {
        expanded.trigger.setAttribute("aria-expanded", "false");
        expanded.toggle?.setAttribute("aria-expanded", "false");
        expanded.container.replaceChildren();
        expanded = null;
      }
    }
    function localElement(journal) {
      const article = node("article", "journal-row journal-unlisted");
      const summary = div("journal-local-summary");
      const description = div("journal-description");
      const title = node("strong", "", journal.title);
      title.append(node("span", "journal-recommended", tr("recommended")));
      const reason = tr("reason", journal);
      description.append(
        title,
        node(
          "span",
          "journal-meta",
          journal.issn ? "ISSN " + journal.issn + " · " + reason : reason,
        ),
      );
      summary.append(
        description,
        node("span", "journal-state", tr("unlisted")),
      );
      const actions = div("journal-actions");
      const trigger = button(
        tr("request"),
        () => {
          if (active() && list.contains(trigger))
            return details.suggestJournal(journal);
        },
        "button journal-request",
        "external",
      );
      trigger.setAttribute(
        "aria-label",
        [tr("request"), journal.title, journal.issn]
          .filter(Boolean)
          .join(" · "),
      );
      trigger.setAttribute("aria-describedby", requestNote.id);
      trigger.title = requestNote.textContent;
      actions.append(trigger);
      article.append(summary, actions);
      return { article, trigger };
    }
    function rowElement(row) {
      const { journal, source, classification, status: state } = row;
      const article = node("article", "journal-row");
      const container = div("journal-body");
      const available = ["active", "degraded"].includes(source.status);
      const url = source[source.preferred + "Url"];
      const supported =
        subscriptions?.supported?.() && !manualOnly.has(source.sourceId);
      const verified =
        source.verification?.[source.preferred] && safeFeedURL(url);
      const canSubscribe =
        available && supported && subscriptions.subscribe && verified;
      const manual =
        state === "unsubscribed" &&
        !row.matches.length &&
        available &&
        !canSubscribe &&
        ["official", "adapted"].some(
          (kind) =>
            source.verification?.[kind] &&
            safeFeedURL(source[kind + "Url"], { allowHttp: true }),
        );
      const manualReason = manual
        ? verified
          ? unsupportedMessage()
          : tr("manual-address")
        : "";
      const needsCompare = state === "official-only" || row.matches.length > 1;
      let toggle;
      function action(method, value) {
        const el = button(
          busy.has(source.sourceId) ? tr("busy") : tr(method),
          () => perform(row, method, value, el),
          "button journal-" + method,
        );
        el.disabled = busy.has(source.sourceId);
        if (method === "subscribe" && source.preferred === "adapted")
          el.setAttribute("aria-describedby", privacy.id);
        if (el.disabled) el.setAttribute("aria-busy", "true");
        const target =
          method === "subscribe" ? tr(source.preferred) : "#" + value;
        el.setAttribute(
          "aria-label",
          [tr(method), journal.title, scope, target].join(" · "),
        );
        return el;
      }
      function controls(match) {
        const buttons = [];
        if (subscriptions?.open) buttons.push(action("open", match.libraryId));
        if (available && match.updateFailed && supported && subscriptions.retry)
          buttons.push(action("retry", match.libraryId));
        return buttons;
      }
      const expand = () => {
        const open = expanded?.trigger !== trigger;
        collapse();
        if (open) {
          expanded = { trigger, toggle, container, id: source.sourceId };
          trigger.setAttribute("aria-expanded", "true");
          toggle?.setAttribute("aria-expanded", "true");
          container.append(details.render(row, { manualReason, controls }));
        }
      };
      const trigger = button("", expand, "journal-summary");
      trigger.id = "journal-summary-" + source.sourceId;
      container.id = "journal-detail-" + source.sourceId;
      trigger.setAttribute("aria-controls", container.id);
      trigger.setAttribute("aria-expanded", "false");
      const description = node("span", "journal-description");
      const scope = tr(source.scope === "all" ? "scope-all" : source.scope);
      const term = terms.get(classification?.primary ?? "multidisciplinary");
      const subject =
        classification?.topics?.[0] && terms.get(classification.topics[0]);
      const meta = [
        scope,
        subject ? name(subject) : term && name(term),
        journal.publisher,
      ].filter(Boolean);
      const title = node("strong", "", journal.title);
      if (row.recommendation)
        title.append(node("span", "journal-recommended", tr("recommended")));
      description.append(title, node("span", "journal-meta", meta.join(" · ")));
      const kind = node("span", "journal-kind");
      if (source.preferred) kind.append(node("span", "", tr(source.preferred)));
      if (source.status !== "active")
        kind.append(node("span", "journal-warning", tr(source.status)));
      const subscription = node("span", "journal-state journal-" + state);
      subscription.append(node("span", "", tr(state)));
      const hint = subscriptionHint(row.matches);
      if (hint)
        subscription.append(
          node(
            "span",
            hint.warning ? "journal-warning" : "journal-meta",
            hint.label,
          ),
        );
      if (row.matches.some((hit) => hit.updateFailed))
        subscription.append(node("span", "journal-warning", tr("failed")));
      trigger.append(description, kind, subscription, ui.icon("chevron"));
      const actions = div("journal-actions");
      let primary;
      if (needsCompare || manual) {
        const key = needsCompare ? "compare" : "manual";
        toggle = button(tr(key), expand, "button journal-" + key);
        if (manualReason) {
          toggle.title = manualReason;
          toggle.setAttribute(
            "aria-label",
            [tr(key), journal.title, manualReason].join(" · "),
          );
        }
        toggle.setAttribute("aria-controls", container.id);
        toggle.setAttribute("aria-expanded", "false");
        primary = toggle;
      } else if (row.matches.length) {
        primary = controls(row.matches[0]).at(-1);
      } else if (state === "unknown") {
        primary = button(tr("recheck"), check, "button journal-check");
      } else if (canSubscribe) {
        primary = action("subscribe", url);
      }
      if (primary) {
        primary.id = "journal-action-" + source.sourceId;
        actions.append(primary);
      }
      article.append(trigger, actions, container);
      return { article, trigger, expand };
    }
    function render(keep = false) {
      const scroll = keep ? list.scrollTop : 0;
      const open = keep && expanded?.id;
      collapse();
      if (!keep) limit = batch;
      const selected = [...filters.domains, ...filters.disciplines];
      caption.textContent =
        selected.length === 1
          ? name(terms.get(selected[0]))
          : selected.length
            ? tr("disciplines") + " · " + selected.length
            : tr("domains");
      domains.title =
        selected.map((id) => name(terms.get(id))).join(" · ") ||
        tr("disciplines");
      reset.disabled = !(
        selected.length ||
        filters.recommendedOnly ||
        filters.topics.length ||
        filters.search ||
        filters.status !== "all"
      );
      only.checked = filters.recommendedOnly;
      const { rows, counts, unlisted, unlistedCount } = filterRows();
      // Give actionable recommendations priority. Missing journals follow
      // them in the same paginated list, ahead of ordinary catalog entries.
      const firstOrdinary = rows.findIndex((row) => !row.recommendation);
      const split = firstOrdinary < 0 ? rows.length : firstOrdinary;
      const items = unlisted.length
        ? rows.slice(0, split).concat(unlisted, rows.slice(split))
        : rows;
      privacy.hidden = !rows.some(
        ({ source }) =>
          source.adaptedUrl &&
          source.verification?.adapted &&
          ["active", "degraded"].includes(source.status),
      );
      const totals = {
        ...counts,
        all: counts.all + unlistedCount,
        unlisted: unlistedCount,
      };
      for (const option of choices) {
        option.hidden = option.value === "unlisted" && !localCount;
        option.textContent =
          option.value === filters.status
            ? tr(option.value)
            : tr(option.value) + " · " + ui.number(totals[option.value]);
      }
      status.value = filters.status;
      const labels = [];
      if (rows.length || (!unlisted.length && filters.status !== "unlisted"))
        labels.push(tr("count", { count: ui.number(rows.length) }));
      if (unlisted.length || filters.status === "unlisted")
        labels.push(
          tr("unlisted-count", { count: ui.number(unlisted.length) }),
        );
      count.textContent = labels.join(" · ");
      list.replaceChildren();
      if (!items.length) {
        const empty = div("journal-empty");
        const message = filters.recommendedOnly
          ? filters.status === "subscribed"
            ? "recommendations-unsubscribed"
            : "no-recommendations"
          : total
            ? "no-results"
            : "empty";
        empty.append(ui.icon("rss"), node("p", "", tr(message)));
        if (filters.recommendedOnly)
          empty.append(
            control(
              "clear-recommended",
              button(tr("clear-recommended"), () => {
                filters.recommendedOnly = false;
                render();
                only.focus();
              }),
            ),
          );
        else if (total) empty.append(button(tr("clear"), clear, "button"));
        list.append(empty);
        showResult();
        return;
      }
      function append(start) {
        for (
          let index = start;
          index < Math.min(items.length, limit);
          index++
        ) {
          const row = items[index];
          if (index === split && unlisted.length) list.append(requestNote);
          const { article, trigger, expand } = row.source
            ? rowElement(row)
            : localElement(row);
          list.append(article);
          if (open && open === row.source?.sourceId) expand();
          if (start > 0 && index === start)
            trigger.focus({ preventScroll: true });
        }
        if (limit < items.length) {
          const more = control(
            "more",
            button(
              tr("more"),
              () => {
                const start = limit;
                limit += batch;
                more.remove();
                append(start);
              },
              "button",
            ),
          );
          list.append(more);
        }
        showResult();
      }
      append(0);
      list.scrollTop = scroll;
    }

    let total = 0,
      localCount = 0;
    function warn(failed = false) {
      const messages = [];
      if (failed || view?.issue) messages.push(tr("stale"));
      if (view?.incomplete) messages.push(tr("incomplete"));
      alert.hidden = !messages.length;
      alert.textContent = messages.join(" ");
    }
    function unavailable() {
      collapse();
      toggle(false);
      view = null;
      only.disabled = true;
      libraryInfo.textContent = notice.textContent = "";
      topics.hidden = alert.hidden = true;
      domains.disabled =
        status.disabled =
        query.disabled =
        reset.disabled =
        recheck.disabled =
          true;
      count.textContent = "";
      privacy.hidden = true;
      refresh.title = tr("refresh");
      const empty = div("journal-empty");
      empty.append(
        ui.icon("rss"),
        node("p", "", tr("unavailable")),
        button(l10n.t("discovery-retry"), () => update("manual"), "button"),
      );
      list.replaceChildren(empty);
    }

    async function read({ recheckStatus = false, force = false } = {}) {
      // A local or registry notification may supersede an action read.
      // Carry its repaint forward, but never its authority to clear a lock.
      needsRender ||= force || recheckStatus;
      const revision = subscriptions?.pendingRevision?.();
      const ticket = ++sequence;
      const cancelled = () => !active() || ticket !== sequence;
      recheck.disabled = true;
      try {
        const next = await service.read(cancelled);
        if (cancelled()) return;
        if (next.origin === "none") return unavailable();
        const all = next.filter();
        const { rows } = all;
        const pending = subscriptions?.pendingSources?.();
        for (const { source, matches, status } of rows) {
          const id = source.sourceId;
          if (matches.length || (recheckStatus && status === "unsubscribed")) {
            if (pending?.has(id)) {
              acknowledging = true;
              try {
                subscriptions.acknowledge?.(id, revision);
              } finally {
                acknowledging = false;
              }
            }
            if (unconfirmed.delete(id)) needsRender = true;
          }
          if (unavailableAddresses.get(id) !== source[source.preferred + "Url"])
            unavailableAddresses.delete(id);
        }
        const locked = subscriptions?.pendingSources?.();
        for (const id of awaitingReadback) {
          if (!locked?.has(id) && !busy.has(id)) {
            awaitingReadback.delete(id);
            needsRender = true;
          }
        }
        const unchanged =
          !needsRender &&
          !stale &&
          sameSources(view, next, all, filters.topics);
        stale = undefined;
        if (
          lastAction?.result.status === "unknown" &&
          !unconfirmed.has(lastAction.id) &&
          !subscriptions?.pendingSources?.().has(lastAction.id) &&
          rows.some(
            (r) =>
              r.source.sourceId === lastAction.id &&
              r.status === "unsubscribed",
          )
        )
          lastAction = undefined;
        view = next;
        refresh.title = view.checkedAt
          ? tr("checked", {
              date: new Date(view.checkedAt).toLocaleString(l10n.locale()),
            })
          : tr("refresh");
        warn();
        if (unchanged) return;
        const focused = win.document.activeElement;
        const restore = list.contains(focused) && focused?.id;
        localCount = all.unlisted.length;
        if (!localCount && filters.status === "unlisted")
          filters.status = "all";
        total = rows.length + localCount;
        const state = view.recommendationState;
        only.disabled = !total || state === "disabled" || state === "error";
        if (only.disabled) filters.recommendedOnly = false;
        libraryInfo.textContent =
          total && state !== "ready" ? tr("recommendations-" + state) : "";
        reconcile(filters, view.options);
        terms = new Map(
          Object.values(view.options)
            .flat()
            .map((term) => [term.id, term]),
        );
        domains.disabled = !view.options.domains.length;
        status.disabled = query.disabled = !total;
        query.value = filters.search;
        hierarchy();
        topicButtons();
        render(true);
        needsRender = false;
        if (restore)
          (ui.byId(restore) ?? (filters.recommendedOnly ? only : query)).focus({
            preventScroll: true,
          });
      } catch {
        if (!cancelled()) {
          if (view) {
            warn(true);
            // The stale catalog stays readable, but its negative matches no
            // longer prove that a native feed can safely be created.
            stale = view
              .filter({ status: "unsubscribed" })
              .rows.map((row) => row.source.sourceId);
            render(true);
          } else unavailable();
        }
      } finally {
        if (!cancelled()) recheck.disabled = !view || total === localCount;
      }
    }
    async function update(reason) {
      if (!active() || refresh.disabled) return;
      refresh.disabled = true;
      refresh.setAttribute("aria-busy", "true");
      const before = sequence;
      try {
        // A completed registry check calls onChange. A throttled entry check
        // leaves the initial local view intact and performs no second scan.
        await registry.refresh(reason, "catalog");
        if (active() && reason === "manual" && before === sequence)
          await read();
      } catch {
        if (active() && view) warn(true);
      } finally {
        refresh.disabled = false;
        refresh.setAttribute("aria-busy", "false");
      }
    }
    const offLocal = service?.onChange?.((state) => {
      if (!active()) return;
      if (state === "disabled" && view) {
        // Clear reasons synchronously, without waiting for native metadata.
        view.clearRecommendations();
        localCount = 0;
        if (filters.status === "unlisted") filters.status = "all";
        total = view.filter().rows.length;
        filters.recommendedOnly = false;
        only.disabled = true;
        libraryInfo.textContent = total ? tr("recommendations-disabled") : "";
        render(true);
      }
      void read();
    });
    const offPending = subscriptions?.onPending?.(() => {
      if (!active()) return;
      for (const id of subscriptions.pendingSources()) awaitingReadback.add(id);
      if (!view) return;
      const focused = list.contains(win.document.activeElement);
      render(true);
      if (focused)
        (filters.recommendedOnly ? only : query).focus({ preventScroll: true });
    });
    const offSubscriptions = subscriptions?.onChange?.((id) => {
      // A write also notifies its originating window. Its completion handler
      // already rechecks the whole list and restores the focused action.
      if (
        !active() ||
        acknowledging ||
        [...busy].some(
          ([sourceId, method]) => method !== "open" && (!id || sourceId === id),
        )
      )
        return;
      void read({ force: true });
    });
    leave = () => {
      stopped = true;
      offLocal?.();
      offPending?.();
      offSubscriptions?.();
      off?.();
      collapse();
      win.document.removeEventListener("pointerdown", outside);
      win.document.removeEventListener("focusin", outside);
      host.replaceChildren();
    };
    off = registry?.onChange(() => {
      if (active()) void read();
    });
    await read();
    if (active() && registry) void update("enter");
  };
}
export default { attach };
