import discoveryModel from "./discovery-model.mjs";
import { createRadar } from "./radar.mjs";
/* global URL */
import l10n from "./l10n.mjs";
const tr = (id, args) => l10n?.t(id, args) || id;
const views = ["rediscover", "insights", "wander"];
function attach(ui, zotero, win, dependencies = {}) {
  const compact = (value) =>
    ui.compact ? ui.compact(value) : ui.number(value);
  const model = dependencies.model || discoveryModel;
  const now = dependencies.now || (() => new Date());
  const state = {
    data: null,
    source: "personal",
    selectedSources: { collaborative: null, subscriptions: null },
    sourceQuery: "",
    pickerOpen: false,
    groups: [],
    feeds: [],
    evidence: [],
    reviewFocus: null,
    dismissed: new Set(),
    loading: false,
    error: false,
    disposed: false,
    revision: 0,
    promise: null,
    tag: "",
    current: null,
    steps: 0,
    context: false,
    resetWanderScroll: false,
  };
  win.addEventListener?.("click", (event) => {
    const host = ui.byId("discovery-toolbar");
    const picker = host?.querySelector?.(".discovery-source-picker");
    if (
      picker?.open &&
      !picker.contains(event.target) &&
      !event.target.closest?.(".discovery-source-picker")
    ) {
      picker.open = false;
      state.pickerOpen = false;
    }
  });
  const radar = createRadar(ui, zotero, win);
  ui.resetRadar = radar.reset;
  const node = (tag, cls, text) => ui.node(tag, cls, text);
  function wanderQuoteSizeClass(text) {
    const len = String(text || "").trim().length;
    if (len <= 90) return "is-short";
    if (len <= 260) return "is-medium";
    return "is-long";
  }
  function stepWander(pool, currentId) {
    state.current = model.nextWander(pool, currentId)?.id;
    state.steps++;
    state.context = false;
    state.resetWanderScroll = true;
  }
  const onKeydown = (event) => {
    if (
      ui.view === "wander" &&
      !state.loading &&
      !state.error &&
      !state.pickerOpen &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const target = event.target;
      const tag = target?.tagName?.toUpperCase?.() || "";
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(tag) ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.key === "ArrowRight") {
        const pool = model.wanderPool(state.evidence, state.tag);
        if (pool.length >= 2) {
          event.preventDefault?.();
          stepWander(pool, state.current);
          draw();
        }
      }
    }
  };
  win.addEventListener?.("keydown", onKeydown);
  const button = (text, action, cls = "discovery-button") => {
    const el = node("button", cls, text);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
  };
  const date = (timestamp) => {
    const d = new Date(String(timestamp).replace(" ", "T"));
    return Number.isFinite(+d)
      ? d.toLocaleDateString(l10n?.locale?.() || "en-US")
      : "";
  };
  const sourceLabel = () => tr("discovery-source-" + state.source);
  const kind = (e) =>
    tr(
      e.kind === "article"
        ? "discovery-subscription-title"
        : e.kind === "note"
          ? "discovery-note"
          : "discovery-annotation",
    );
  const relatedTo = (e, r) =>
    r.articleKey === e.articleKey && r.libraryID === e.libraryID;
  const bibliography = (e) =>
    [e.authors, e.journal, e.publicationDate].filter(Boolean).join(" · ");
  function appendAnnotationHeading(parent, e) {
    if (e?.annotationTitle)
      parent.append(
        node("strong", "annotation-heading", "AI · " + e.annotationTitle),
      );
  }
  function appendAnnotationNote(parent, e) {
    if (e.annotationAIComment)
      parent.append(
        node("p", "annotation-ai-note", "AI · " + e.annotationAIComment),
      );
  }
  function content(card, e, title = e.title) {
    if (e.kind === "article")
      card.append(
        node("h3", "discovery-article-heading", title),
        node("p", "muted", bibliography(e)),
      );
    else {
      appendAnnotationHeading(card, e);
      card.append(node("blockquote", "discovery-quote", e.text));
      appendAnnotationNote(card, e);
      if (title) card.append(node("h3", "discovery-source-title", title));
    }
    card.append(tags(e.tags));
  }
  win.addEventListener?.(
    "unload",
    () => {
      state.disposed = true;
      state.revision++;
      radar.dispose();
      win.removeEventListener?.("keydown", onKeydown);
      state.evidence = [];
      state.data = null;
    },
    { once: true },
  );
  function openSource(e) {
    const id = e.articleId || e.itemID;
    const isAnnotation =
      e.kind === "annotation" ||
      e.evidenceType === "annotation" ||
      Boolean(e.annotationKey || e.annotationId);
    if (!id && !isAnnotation) {
      if (e.kind !== "article") return null;
      let url = "";
      try {
        const candidate = new URL(e.url);
        if (["http:", "https:"].includes(candidate.protocol))
          url = candidate.href;
      } catch {
        /* Use a DOI when available. */
      }
      if (!url && /^10\.\d{4,9}\/\S+/i.test(e.doi || ""))
        url =
          "https://doi.org/" +
          e.doi.split("/").map(encodeURIComponent).join("/");
      return url
        ? button(
            tr("discovery-open-publication"),
            () => zotero.launchURL(url),
            "discovery-link",
          )
        : null;
    }
    const b = button(
      tr("discovery-open-source"),
      () =>
        ui.openArticle({
          articleId: e.articleId || (!isAnnotation ? id : undefined),
          libraryId: e.libraryID ?? e.libraryId,
          itemType: isAnnotation ? "annotation" : e.kind,
          attachmentId: e.attachmentId,
          attachmentKey: e.attachmentKey,
          annotationId: isAnnotation ? e.annotationId : undefined,
          annotationKey: isAnnotation ? e.annotationKey || e.key : undefined,
        }),
      "discovery-link",
    );
    b.setAttribute("data-discovery-source", e.id);
    return b;
  }
  function fragment(e) {
    const wrap = node("div", "discovery-fragment");
    wrap.append(
      node("p", "discovery-fragment-meta", kind(e) + " · " + date(e.timestamp)),
    );
    appendAnnotationHeading(wrap, e);
    wrap.append(node(e.kind === "article" ? "h4" : "blockquote", "", e.text));
    const source = openSource(e);
    if (source) wrap.append(source);
    return wrap;
  }
  function context(e, evidence = state.evidence) {
    const details = node("details", "discovery-context");
    details.append(node("summary", "", tr("discovery-context")));
    const related = evidence.filter((r) => relatedTo(e, r)).slice(0, 8);
    related.forEach((r) => details.append(fragment(r)));
    return details;
  }
  function tags(list) {
    return node(
      "div",
      "discovery-tags",
      list
        .slice(0, 6)
        .map((t) => "# " + t)
        .join("　"),
    );
  }
  function status(host) {
    const el = node("div", "discovery-status");
    el.setAttribute("role", "status");
    if (state.loading) el.append(node("p", "", tr("discovery-loading")));
    else if (state.error) {
      el.append(node("p", "", tr("discovery-load-failed")));
      const retry = button(tr("discovery-retry"), () =>
        ui.renderDiscovery(true),
      );
      retry.id = "discovery-retry";
      el.append(retry);
    } else return false;
    host.append(el);
    return true;
  }
  function empty(host) {
    if (state.evidence.length) return false;
    const el = node("div", "discovery-empty");
    el.append(
      node("h3", "", tr("discovery-empty-title")),
      node("p", "", tr("discovery-empty-" + state.source)),
    );
    host.append(el);
    return true;
  }
  function informationBar() {
    const bar = node("div", "discovery-info-bar");
    const count = state.evidence.length;
    const label = node(
      "span",
      "discovery-material-count",
      tr(
        state.source === "subscriptions"
          ? "discovery-material-articles"
          : "discovery-material-fragments",
        { count: state.loading ? "—" : compact(count) },
      ),
    );
    label.setAttribute("role", "status");
    bar.append(label);
    if (state.source !== "personal") {
      const badge = node(
        "span",
        "discovery-material-badge",
        tr(
          state.source === "collaborative"
            ? "discovery-shared-badge"
            : "discovery-title-badge",
        ),
      );
      badge.title = tr(
        state.source === "collaborative"
          ? "discovery-shared-material"
          : "discovery-title-only-material",
      );
      bar.append(badge);
    }
    if (state.data?.capReached) {
      const capped = node(
        "span",
        "discovery-cap-notice",
        tr("discovery-recent-material"),
      );
      capped.title = tr(
        state.source === "subscriptions"
          ? "discovery-rss-count-capped"
          : "discovery-data-capped",
        {
          count: compact(count),
          limit: compact(state.data.limit || 2000),
          source: sourceLabel(),
        },
      );
      bar.append(capped);
    }
    return bar;
  }
  function renderReview(host) {
    if (status(host)) return;
    const focus = state.reviewFocus;
    if (!focus && empty(host)) return;
    const useRanking = typeof model.reviewPicks === "function";
    const reviewEvidence = state.evidence.filter(
      (entry) =>
        entry.kind !== "article" &&
        !state.dismissed.has(String(entry.articleKey || "")),
    );
    let groups = useRanking
      ? model.reviewPicks(reviewEvidence, now(), 5)
      : model.dailyPicks(state.evidence, now(), 5);
    let focused = null;
    if (focus) {
      const key = String(focus.articleKey);
      const libraryID = Number(focus.libraryID) || undefined;
      const matches = (entry) =>
        String(entry?.articleKey || "") === key &&
        (!libraryID || Number(entry.libraryID) === libraryID);
      let evidence = reviewEvidence.filter(matches);
      if (
        !evidence.length &&
        !state.dismissed.has(key) &&
        state.data?.focusedRows?.length
      )
        evidence = model
          .buildEvidence(state.data.focusedRows, { source: "personal" })
          .filter(matches);
      const rank = model.reviewPicks || discoveryModel.reviewPicks;
      focused = rank(evidence, now(), 1, { includeAllDates: true })[0];
      if (focused) {
        host.append(
          node("p", "discovery-focus-note", tr("discovery-from-updates")),
        );
        groups = [
          focused,
          ...groups.filter((group) => !matches(group.evidence[0])),
        ];
      } else {
        host.append(
          node("p", "discovery-focus-note", tr("discovery-review-missing")),
        );
      }
      // A deep link focuses once; later renders behave like a normal visit.
      state.reviewFocus = null;
    }

    const why = (group) => {
      if (!group.reason) return "";
      const key = model.reviewWhy?.(group.reason) || "";
      if (!key) return "";
      return tr(key, {
        count: compact(
          group.reason.kind === "notes"
            ? group.reason.notes
            : group.reason.annotations,
        ),
        days: compact(group.reason.days || 1),
      });
    };
    const card = (group, isFocused = false, lead = false) => {
      const e = group.evidence[0];
      const nodeCard = node(
        "article",
        "discovery-card" +
          (isFocused ? " is-focused" : "") +
          (lead ? " discovery-lead-card" : ""),
      );
      nodeCard.setAttribute("data-article-key", group.articleKey);
      const top = node("div", "discovery-card-top");
      const reasonKind =
        typeof group.reason === "string"
          ? group.reason
          : group.reason?.kind || "";
      const chipKey =
        reasonKind === "comment"
          ? "discovery-chip-comment"
          : reasonKind === "annotations"
            ? "discovery-chip-annotations"
            : reasonKind === "notes"
              ? "discovery-chip-notes"
              : reasonKind === "article"
                ? "discovery-chip-article"
                : "discovery-reason-" + reasonKind;
      top.append(
        node("span", "discovery-chip", tr(chipKey)),
        node("span", "muted", kind(e) + " · " + date(e.timestamp)),
      );
      nodeCard.append(top);
      content(nodeCard, e, group.title);
      const explanation = why(group);
      const lastRead = group.reason?.lastDays
        ? tr("discovery-why-last-read", {
            days: compact(group.reason.lastDays),
          })
        : "";
      const whyText = [explanation, lastRead].filter(Boolean).join(" · ");
      if (whyText) nodeCard.append(node("p", "discovery-why", whyText));
      const source = openSource(e);
      if (source) nodeCard.append(source);
      nodeCard.append(context(e, isFocused ? group.evidence : undefined));
      return nodeCard;
    };
    for (const group of groups) {
      host.append(card(group, group === focused));
    }

    const leads =
      typeof model.leadPicks === "function"
        ? model.leadPicks(state.evidence, 4)
        : [];
    if (leads.length) {
      host.append(
        node("h3", "discovery-subheading", tr("discovery-saved-papers")),
      );
      for (const group of leads) host.append(card(group, false, true));
    }
    if (!groups.length && !leads.length && !focus) {
      host.append(node("div", "discovery-empty", tr("discovery-review-empty")));
    }
  }
  function renderWander(host, footer) {
    const pool = model.wanderPool(state.evidence, state.tag);
    if (status(host) || empty(host)) return;
    let current = pool.find((e) => e.id === state.current);
    if (!current) {
      current = model.nextWander(pool, null);
      state.current = current?.id;
      if (current) state.steps++;
    }
    if (!current) {
      host.append(node("p", "discovery-empty", tr("discovery-no-topic")));
      return;
    }
    const related = state.evidence.filter(
      (e) => relatedTo(current, e) && e.id !== current.id,
    );
    if (!related.length) state.context = false;
    const stage = node("div", "discovery-wander-stage");
    const card = node("article", "discovery-card discovery-wander-card");
    const head = node("div", "discovery-wander-head");
    const meta = node("div", "discovery-wander-meta");
    meta.append(
      node(
        "span",
        "discovery-chip discovery-chip-" + current.kind,
        kind(current),
      ),
    );
    const currentDate = date(current.timestamp);
    if (currentDate) {
      meta.append(node("span", "discovery-wander-date muted", currentDate));
    }
    head.append(
      meta,
      node(
        "span",
        "discovery-step",
        tr("discovery-encounter", { count: compact(state.steps) }),
      ),
    );
    card.append(head);

    const body = node("div", "discovery-wander-body");
    if (current.kind === "article") {
      body.append(node("h3", "discovery-article-heading", current.title));
      const bib = bibliography(current);
      if (bib) body.append(node("p", "discovery-wander-bib muted", bib));
    } else {
      appendAnnotationHeading(body, current);
      body.append(
        node(
          "blockquote",
          "discovery-quote " + wanderQuoteSizeClass(current.text),
          current.text,
        ),
      );
    }
    appendAnnotationNote(body, current);
    card.append(body);

    const sourceLink = openSource(current);
    const tagList = Array.isArray(current.tags) ? current.tags.slice(0, 6) : [];
    const hasSourceTitle = current.kind !== "article" && Boolean(current.title);
    if (hasSourceTitle || sourceLink || tagList.length) {
      const sourceStrip = node("div", "discovery-wander-source");
      if (hasSourceTitle || sourceLink) {
        const row = node("div", "discovery-wander-source-row");
        if (hasSourceTitle) {
          row.append(node("h3", "discovery-source-title", current.title));
        }
        if (sourceLink) row.append(sourceLink);
        sourceStrip.append(row);
      }
      if (tagList.length) {
        const pills = node("div", "discovery-wander-tags");
        for (const t of tagList) {
          pills.append(node("span", "discovery-tag-pill", "# " + t));
        }
        sourceStrip.append(pills);
      }
      card.append(sourceStrip);
    }
    stage.append(card);

    if (state.context && related.length) {
      const details = node("section", "discovery-wander-context");
      const ctxHead = node("div", "discovery-wander-context-head");
      const closeCtx = button(
        tr("common-close"),
        () => {
          state.context = false;
          draw();
        },
        "text-button",
      );
      ctxHead.append(
        node(
          "h4",
          "",
          tr("discovery-wander-context-heading", {
            count: compact(related.length),
          }),
        ),
        closeCtx,
      );
      const list = node("div", "discovery-wander-context-list");
      related.slice(0, 8).forEach((e) => {
        const wrap = node("div", "discovery-fragment");
        const fragHead = node("div", "discovery-fragment-head");
        const fragDate = date(e.timestamp);
        fragHead.append(
          node(
            "p",
            "discovery-fragment-meta",
            fragDate ? kind(e) + " · " + fragDate : kind(e),
          ),
        );
        const fragSource = openSource(e);
        if (fragSource) fragHead.append(fragSource);
        wrap.append(fragHead);
        appendAnnotationHeading(wrap, e);
        wrap.append(
          node(e.kind === "article" ? "h4" : "blockquote", "", e.text),
        );
        list.append(wrap);
      });
      details.append(ctxHead, list);
      stage.append(details);
    }
    host.append(stage);

    const actions = footer;
    const next = button(
      tr("discovery-next"),
      () => {
        stepWander(pool, current.id);
        draw();
      },
      "discovery-button discovery-primary",
    );
    next.id = "discovery-wander-next";
    next.title = tr("discovery-wander-next-hint");
    next.disabled = pool.length < 2;
    const contextBtn = button(
      related.length
        ? tr("discovery-wander-context-count", {
            count: compact(related.length),
          })
        : tr("discovery-context"),
      () => {
        state.context = !state.context;
        draw();
      },
      "discovery-button" +
        (state.context && related.length ? " is-active" : ""),
    );
    contextBtn.id = "discovery-wander-context-toggle";
    contextBtn.setAttribute(
      "aria-pressed",
      String(Boolean(state.context && related.length)),
    );
    contextBtn.disabled = !related.length;
    if (!related.length) {
      contextBtn.title = tr("discovery-wander-no-context");
    }
    actions.append(next, contextBtn);
  }
  function sourcePicker() {
    const options =
      state.source === "collaborative" ? state.groups : state.feeds;
    const selected = state.selectedSources[state.source];
    const chosen =
      selected == null ? options.map((item) => String(item.id)) : selected;
    const picker = node("details", "discovery-source-picker");
    picker.open = state.pickerOpen;
    picker.addEventListener("toggle", () => {
      if (picker.isConnected !== false) state.pickerOpen = picker.open;
    });
    const label = tr(
      state.source === "collaborative"
        ? "discovery-all-groups"
        : "discovery-all-feeds",
    );
    const summary = node(
      "summary",
      "",
      selected == null || (chosen.length === options.length && options.length)
        ? label
        : chosen.length === 1
          ? options.find((item) => String(item.id) === chosen[0])?.name ||
            tr("discovery-selected-sources", { count: 1 })
          : tr("discovery-selected-sources", { count: chosen.length }),
    );
    summary.append(ui.icon("chevron"));
    const popup = node("div", "discovery-source-menu");
    const search = node("input", "");
    search.type = "search";
    search.value = state.sourceQuery;
    search.placeholder = tr("discovery-find-source");
    search.setAttribute("aria-label", tr("discovery-find-source"));
    const actions = node("div", "discovery-source-menu-actions");
    const selectIDs = (ids) => {
      state.pickerOpen = true;
      state.selectedSources[state.source] = ids;
      ui.invalidateDiscovery();
    };
    const all = button(
      tr("discovery-select-all"),
      () => selectIDs(null),
      "text-button",
    );
    const clear = button(
      tr("discovery-clear-sources"),
      () => selectIDs([]),
      "text-button",
    );
    clear.id = "discovery-sources-clear";
    actions.append(
      node(
        "span",
        "muted",
        tr("discovery-selected-sources", { count: chosen.length }),
      ),
      all,
      clear,
    );
    const list = node("div", "discovery-source-options");
    const paint = () => {
      list.replaceChildren();
      for (const item of options.filter((item) =>
        item.name
          .toLocaleLowerCase()
          .includes(search.value.toLocaleLowerCase()),
      )) {
        const row = node("label", "discovery-source-option");
        const input = node("input", "");
        input.type = "checkbox";
        input.checked = chosen.includes(String(item.id));
        input.id = "discovery-source-option-" + item.id;
        input.addEventListener("change", () =>
          selectIDs(
            input.checked
              ? [...new Set([...chosen, String(item.id)])]
              : chosen.filter((id) => id !== String(item.id)),
          ),
        );
        row.append(input, node("span", "", item.name));
        list.append(row);
      }
    };
    search.addEventListener("input", () => {
      state.sourceQuery = search.value;
      paint();
    });
    paint();
    popup.append(search, actions, list);
    picker.append(summary, popup);
    picker.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        picker.open = false;
        summary.focus?.();
      }
    });
    return picker;
  }
  function draw() {
    if (state.disposed || !["rediscover", "wander"].includes(ui.view)) return;
    const host = ui.byId("discovery-" + ui.view);
    if (!host) return;
    const resetScroll =
      (ui.view === "wander" && state.resetWanderScroll) ||
      (ui.view === "rediscover" && state.reviewFocus);
    state.resetWanderScroll = false;
    const top = resetScroll
      ? 0
      : host.querySelector?.(".discovery-scroll")?.scrollTop || 0;
    const active = win.document?.activeElement;
    const focusId = active && host.contains?.(active) ? active.id : "";
    host.replaceChildren();
    const toolbar = ui.byId("discovery-toolbar");
    if (!toolbar) return;
    toolbar.replaceChildren();
    toolbar.hidden = false;

    const sources = node("div", "discovery-toolbar-right");
    if (state.source !== "personal") sources.append(sourcePicker());
    const segments = node("div", "scope-control toolbar-switch");
    segments.setAttribute("role", "group");
    segments.setAttribute("aria-label", tr("discovery-material-source"));
    for (const source of ["personal", "collaborative", "subscriptions"]) {
      const pick = button(
        "",
        () => {
          state.source = source;
          state.reviewFocus = null;
          state.pickerOpen = false;
          state.sourceQuery = "";
          ui.invalidateDiscovery();
        },
        source === state.source ? "selected" : "",
      );
      pick.id = "discovery-source-" + source;
      pick.setAttribute("aria-pressed", String(source === state.source));
      pick.append(
        ui.icon(
          { personal: "book", collaborative: "people", subscriptions: "rss" }[
            source
          ],
        ),
        node("span", "", tr("discovery-source-short-" + source)),
      );
      segments.append(pick);
    }
    sources.append(segments);
    toolbar.append(sources);
    const shell = node("section", "discovery-content-shell");
    shell.append(informationBar());
    const body = node("div", "discovery-scroll");
    body.id = "discovery-scroll-" + ui.view;
    body.setAttribute("role", "region");
    body.setAttribute("aria-label", tr("view-" + ui.view + "-title"));
    body.setAttribute("tabindex", "0");
    const footer = node("div", "discovery-content-actions");
    footer.hidden =
      state.loading ||
      state.error ||
      !state.evidence.length ||
      ui.view !== "wander";
    if (state.data?.issues?.length)
      body.append(node("p", "discovery-status", state.data.issues.join(" ")));
    if (ui.view === "rediscover") renderReview(body);
    else renderWander(body, footer);
    shell.append(body, footer);
    host.append(shell);
    if (focusId) {
      const target = Array.from(host.querySelectorAll?.("[id]") || []).find(
        (el) => el.id === focusId,
      );
      target?.focus?.({ preventScroll: true });
    }
    if (top) body.scrollTop = top;
  }

  function clearEvidence() {
    state.revision++;
    state.promise = null;
    state.loading = false;
    state.data = null;
    state.evidence = [];
    state.current = null;
    state.tag = "";
    state.context = false;
  }
  ui.invalidateDiscovery = function () {
    clearEvidence();
    if (views.includes(ui.view)) void ui.renderDiscovery();
  };
  let titleRevision;
  ui.renderDiscovery = function (force = false) {
    if (state.disposed) return Promise.resolve();
    // Keep the dashboard route stable for existing links. The radar owns
    // both the daily reader and its unavailable/retry state.
    if (ui.view === "insights") {
      const focus = ui.radarFocus;
      delete ui.radarFocus;
      return radar.open(focus);
    }
    if (ui.view === "rediscover" && ui.rediscoverFocus?.articleKey) {
      // Inbox suggestions always come from the personal library. A cached
      // source or an in-flight request cannot answer a new notification.
      clearEvidence();
      state.reviewFocus = ui.rediscoverFocus;
      delete ui.rediscoverFocus;
      state.source = "personal";
      state.pickerOpen = false;
      state.sourceQuery = "";
    }
    const revisionNow = ui.manager?.annotationTitleRevision;
    if (revisionNow !== titleRevision) {
      if (state.data) force = true;
      titleRevision = revisionNow;
    }
    if (force) {
      state.revision++;
      state.promise = null;
      state.data = null;
    }
    if (state.promise || state.data) draw();
    if (state.promise) return state.promise;
    if (state.data) return Promise.resolve();
    const revision = state.revision;
    state.loading = true;
    state.error = false;
    draw();
    const task = (async () => {
      try {
        if (!ui.manager)
          ui.manager = zotero.ZoTracer.DatabaseManager.getInstance();
        await ui.manager.init?.();
        if (state.disposed || revision !== state.revision) return;
        const selectedSource = state.source,
          selectedIDs = state.selectedSources[state.source];
        const data =
          selectedSource === "subscriptions"
            ? await ui.manager.getDiscoverySubscriptions(
                selectedIDs ?? undefined,
              )
            : await ui.manager.getDiscoveryEvidence({
                source: selectedSource,
                ...(state.reviewFocus ? { focus: state.reviewFocus } : {}),
                ...(selectedIDs !== null && selectedIDs !== undefined
                  ? { groupIds: selectedIDs }
                  : {}),
              });
        if (state.disposed || revision !== state.revision) return;
        if (selectedSource === "subscriptions") {
          state.feeds = data.sources || [];
          state.evidence = model.buildSubscriptionEvidence(data);
          const candidateCount = data.articles.filter(
            (a) =>
              selectedIDs == null ||
              a.sourceIds.some((id) => selectedIDs.includes(String(id))),
          ).length;
          state.data = {
            ...data,
            total: state.evidence.length,
            limit: 2000,
            capReached: data.capReached ?? candidateCount > 2000,
          };
        } else {
          state.groups = data.sources || [];
          state.data = data;
          state.evidence = model.buildEvidence(data.rows, {
            source: selectedSource,
          });
          state.dismissed = new Set(
            (data.dismissed || []).map((key) => String(key)),
          );
        }
        state.current = null;
      } catch {
        if (!state.disposed && revision === state.revision) state.error = true;
      } finally {
        if (!state.disposed && revision === state.revision) {
          state.loading = false;
          state.promise = null;
          draw();
        }
      }
    })();
    state.promise = task;
    return task;
  };
}

const api = { attach, views };
export { attach, views };
export default api;
