import discoveryModel from "./discovery-model.mjs";
import defaultInsights from "./insights.mjs";
import defaultModel from "./model.mjs";
/* global Zotero, URL */
import l10n from "./l10n.mjs";
const root = globalThis;
const tr = (id, args) => l10n?.t(id, args) || id;
const views = ["rediscover", "insights", "wander"];
const INSIGHT_LIMIT_PRESETS = [20, 50, 100];
const INSIGHT_MAX_RECORDS = 100;
function attach(ui, zotero, win, dependencies = {}) {
  const compact = (value) =>
    ui.compact ? ui.compact(value) : ui.number(value);
  const model = dependencies.model || discoveryModel;
  const insights = dependencies.insights || defaultInsights;
  const now = dependencies.now || (() => new Date());
  const state = {
    history: [],
    historyLoaded: false,
    historyLoading: false,
    historyError: false,
    historyMore: false,
    selectedRun: null,
    selectedId: null,
    selection: 0,
    composerOpen: false,
    pendingRun: null,
    saveBusy: false,
    saveError: "",
    confirmDeleteId: null,
    deleteBusy: false,
    deleteError: "",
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
    operation: 0,
    promise: null,
    tag: "",
    current: null,
    steps: 0,
    context: false,
    aiError: "",
    busy: false,
    busyCount: 0,
    customSelection: null,
    previewVisible: 30,
    resetComposerScroll: false,
    resetReaderScroll: false,
    resetWanderScroll: false,
  };
  const periods = ui.model || defaultModel;
  const defaultCustomRange = () => {
    const today = now();
    const pad = (n) => String(n).padStart(2, "0");
    const fmt = (d) =>
      periods?.dayKey
        ? periods.dayKey(d)
        : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return {
      from: fmt(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: fmt(today),
    };
  };
  const initialCustom = defaultCustomRange();
  const config = {
    period: "month",
    anchor: now(),
    from: initialCustom.from,
    to: initialCustom.to,
    maxRecords: 20,
  };
  const resetSelection = () => {
    state.customSelection = null;
    state.previewVisible = Math.max(config.maxRecords, 30);
    state.resetComposerScroll = true;
  };
  const aiConfig = dependencies.aiConfig || ui.aiConfig;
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
  const unsubscribe = aiConfig?.subscribe(() => {
    clearAI();
    draw();
  });
  const node = (tag, cls, text) => ui.node(tag, cls, text);
  const manager = () => {
    if (!ui.manager) ui.manager = zotero.ZoTracer.DatabaseManager.getInstance();
    return ui.manager;
  };
  function openComposer() {
    state.confirmDeleteId = null;
    state.deleteError = "";
    state.composerOpen = true;
    draw();
    ui.byId("insights-composer-close")?.focus?.();
  }
  function closeComposer() {
    state.composerOpen = false;
    draw();
    ui.byId("discovery-toolbar-action")?.focus?.();
  }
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
    if (event.key === "Escape" && state.composerOpen) {
      event.preventDefault?.();
      closeComposer();
      return;
    }
    if (
      ui.view === "wander" &&
      !state.loading &&
      !state.error &&
      !state.pickerOpen &&
      !state.composerOpen &&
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
  const clearAI = () => {
    state.operation++;
    state.aiError = "";
    state.busy = false;
    state.busyCount = 0;
  };
  win.addEventListener?.(
    "unload",
    () => {
      state.disposed = true;
      state.revision++;
      clearAI();
      unsubscribe?.();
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
  function selectedEvidence() {
    const range = validRange();
    if (!range) return [];
    return state.evidence.filter((e) => {
      const timestamp = +new Date(String(e.timestamp).replace(" ", "T"));
      return (
        timestamp >= +range.start && timestamp <= Math.min(+range.end, +now())
      );
    });
  }
  function informationBar() {
    const bar = node("div", "discovery-info-bar");
    const count =
      ui.view === "insights"
        ? selectedEvidence().length
        : state.evidence.length;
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
        tr("insights-compose-close"),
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
  function computeInsightsPreview() {
    const setup = aiConfig?.get() || { endpoint: "", model: "", apiKey: "" };
    const configured = aiConfig?.ready() || false;
    if (!validRange()) {
      return {
        setup,
        configured,
        payload: null,
        candidates: [],
        selectedIds: new Set(),
        effectiveLimit: config.maxRecords,
        destination: "",
        status: "",
        canGenerate: false,
      };
    }
    const candidates = selectedEvidence().map((e) => ({
      ...e,
      date: e.timestamp,
    }));
    if (!candidates.length) {
      return {
        setup,
        configured,
        payload: null,
        candidates: [],
        selectedIds: new Set(),
        effectiveLimit: config.maxRecords,
        destination: "",
        status: tr("discovery-no-period-evidence"),
        canGenerate: false,
      };
    }
    const manual = state.customSelection !== null;
    const chosen = manual
      ? candidates.filter((e) => state.customSelection.has(e.id))
      : candidates.slice(0, config.maxRecords);
    const selectedIds = new Set(chosen.map((e) => e.id));
    const effectiveLimit = manual ? INSIGHT_MAX_RECORDS : config.maxRecords;
    if (!chosen.length) {
      return {
        setup,
        configured,
        payload: null,
        candidates,
        selectedIds,
        effectiveLimit,
        destination: "",
        status: tr("insights-none-selected"),
        canGenerate: false,
      };
    }
    let payload;
    try {
      payload = insights.buildPayload(manual ? chosen : candidates, {
        maxRecords: effectiveLimit,
        language: l10n?.locale?.() || "en-US",
      });
    } catch {
      return {
        setup,
        configured,
        payload: null,
        candidates,
        selectedIds,
        effectiveLimit,
        destination: "",
        status: tr("discovery-preview-data-failed"),
        canGenerate: false,
      };
    }
    if (!configured) {
      return {
        setup,
        configured: false,
        payload,
        candidates,
        selectedIds,
        effectiveLimit,
        destination: "",
        status: tr("ai-not-configured"),
        canGenerate: false,
      };
    }
    try {
      const destination = insights.validateEndpoint(setup.endpoint);
      if (!String(setup.model || "").trim()) throw Error("model");
      return {
        setup,
        configured: true,
        payload,
        candidates,
        selectedIds,
        effectiveLimit,
        destination,
        status: "",
        canGenerate: true,
      };
    } catch {
      return {
        setup,
        configured: true,
        payload,
        candidates,
        selectedIds,
        effectiveLimit,
        destination: "",
        status: tr("discovery-preview-config-failed"),
        canGenerate: false,
      };
    }
  }
  async function runGenerate(preview) {
    if (
      !preview?.canGenerate ||
      !preview.payload ||
      state.busy ||
      state.disposed
    )
      return;
    const payload = preview.payload,
      operation = ++state.operation;
    state.busy = true;
    state.busyCount = payload.count;
    state.aiError = "";
    const range = validRange();
    const options =
      state.source === "collaborative" ? state.groups : state.feeds;
    const selected = state.selectedSources[state.source] ?? null;
    const snapshot = {
      id:
        root.crypto?.randomUUID?.() ||
        `insight-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      createdAt: +now(),
      provider: String(preview.setup.provider || "custom"),
      model: String(preview.setup.model),
      endpoint: preview.destination,
      source: state.source,
      sourceIds: selected === null ? null : selected.map(String),
      sourceNames:
        state.source === "personal"
          ? []
          : options
              .filter(
                (item) =>
                  selected === null || selected.includes(String(item.id)),
              )
              .map((item) => item.name),
      range: {
        period: config.period,
        start: range.start.toISOString(),
        end: range.end.toISOString(),
      },
      records: JSON.parse(JSON.stringify(payload.records)),
    };
    draw();
    try {
      const result = await insights.generate({
        request: (...args) =>
          ui.aiRequest ? ui.aiRequest(...args) : zotero.HTTP.request(...args),
        endpoint: preview.setup.endpoint,
        model: preview.setup.model,
        apiKey: preview.setup.apiKey,
        payload,
        language: l10n?.locale?.() || "en-US",
      });
      const completed = {
        ...snapshot,
        title: result[0].title,
        results: result,
      };
      if (state.disposed || operation !== state.operation) {
        await manager().saveInsightRun(completed);
        return;
      }
      state.selection++;
      state.pendingRun = {
        ...snapshot,
        title: result[0].title,
        results: result,
      };
      state.selectedRun = state.pendingRun;
      state.selectedId = state.pendingRun.id;
      await savePending();
    } catch {
      if (!state.disposed && operation === state.operation) {
        state.aiError = tr("discovery-generation-failed");
        state.composerOpen = true;
      }
    } finally {
      if (!state.disposed && operation === state.operation) {
        state.busy = false;
        state.busyCount = 0;
        draw();
      }
    }
  }
  async function selectRun(id) {
    const selection = ++state.selection;
    state.selectedId = id;
    state.resetReaderScroll = true;
    state.confirmDeleteId = null;
    state.deleteError = "";
    state.historyError = false;
    draw();
    try {
      const run =
        state.pendingRun?.id === id
          ? state.pendingRun
          : await manager().getInsightRun(id);
      if (state.disposed || selection !== state.selection) return;
      if (!run) throw new Error("Missing Insight run");
      state.selectedRun = run;
    } catch {
      if (!state.disposed && selection === state.selection)
        state.historyError = true;
    }
    if (!state.disposed) draw();
  }
  async function loadHistory(append = false) {
    if (state.historyLoading || state.disposed) return;
    state.historyLoading = true;
    state.historyError = false;
    draw();
    try {
      const rows = await manager().listInsightRuns({
        limit: 30,
        offset: append ? state.history.length : 0,
      });
      if (state.disposed) return;
      state.history = append ? state.history.concat(rows) : rows;
      state.historyMore = rows.length === 30;
      state.historyLoaded = true;
      if (!state.selectedRun && rows.length) await selectRun(rows[0].id);
    } catch {
      if (!state.disposed) state.historyError = true;
    } finally {
      state.historyLoading = false;
      if (!state.disposed) draw();
    }
  }
  async function savePending() {
    if (!state.pendingRun || state.saveBusy) return;
    const pending = state.pendingRun;
    state.saveBusy = true;
    state.saveError = "";
    draw();
    try {
      await manager().saveInsightRun(pending);
      if (state.disposed) return;
      state.pendingRun = null;
      state.saveError = "";
      state.selectedRun = pending;
      state.selectedId = pending.id;
      state.composerOpen = false;
      await loadHistory();
    } catch {
      if (!state.disposed) {
        state.composerOpen = false;
        state.saveError = tr("insights-save-failed");
      }
    } finally {
      state.saveBusy = false;
      if (!state.disposed) draw();
    }
  }
  async function deleteRun(id) {
    if (state.deleteBusy || state.disposed) return;
    if (state.pendingRun?.id === id) {
      state.pendingRun = null;
      state.saveError = "";
      state.confirmDeleteId = null;
      state.deleteError = "";
      if (state.history.length) await selectRun(state.history[0].id);
      else {
        state.selectedRun = null;
        state.selectedId = null;
        draw();
      }
      return;
    }
    state.deleteBusy = true;
    state.deleteError = "";
    draw();
    try {
      await manager().deleteInsightRun(id);
      if (state.disposed) return;
      const removedIndex = state.history.findIndex((item) => item.id === id);
      state.history = state.history.filter((item) => item.id !== id);
      state.confirmDeleteId = null;
      if (state.selectedId === id) {
        const next =
          state.history[removedIndex] || state.history[removedIndex - 1];
        state.selectedRun = null;
        state.selectedId = null;
        if (next) await selectRun(next.id);
      }
    } catch {
      if (!state.disposed) state.deleteError = tr("insights-delete-failed");
    } finally {
      state.deleteBusy = false;
      if (!state.disposed) draw();
    }
  }
  function renderHistory(host) {
    const layout = node("div", "insights-history-layout");
    const list = node("aside", "insights-history-list");
    list.setAttribute("aria-label", tr("insights-history"));
    list.append(node("h3", "", tr("insights-history")));
    if (state.historyLoading)
      list.append(node("p", "muted", tr("discovery-loading")));
    if (state.historyError)
      list.append(
        button(tr("insights-history-retry"), () => void loadHistory()),
      );
    if (!state.history.length && !state.historyLoading)
      list.append(node("p", "muted", tr("insights-history-empty")));
    const pending = state.pendingRun;
    const visibleHistory =
      pending && !state.history.some((run) => run.id === pending.id)
        ? [
            {
              ...pending,
              recordCount: pending.records.length,
              resultCount: pending.results.length,
            },
            ...state.history,
          ]
        : state.history;
    for (const run of visibleHistory) {
      const item = button(
        "",
        () => void selectRun(run.id),
        "insights-history-item" +
          (run.id === state.selectedId ? " selected" : ""),
      );
      item.setAttribute("aria-pressed", String(run.id === state.selectedId));
      item.append(
        node("strong", "", run.title),
        node("span", "muted", date(new Date(run.createdAt).toISOString())),
        node(
          "span",
          "muted",
          `${run.model} · ${tr("insights-records", { count: compact(run.recordCount) })}`,
        ),
      );
      list.append(item);
    }
    if (state.historyMore)
      list.append(
        button(tr("insights-history-more"), () => void loadHistory(true)),
      );
    const reader = node("section", "insights-reader");
    reader.id = "insights-current-result";
    const run = state.selectedRun;
    if (!run) {
      const emptyState = node("div", "insights-reader-empty-state");
      const start = button(
        tr("insights-new-action"),
        openComposer,
        "discovery-button discovery-primary",
      );
      start.id = "insights-empty-new";
      start.disabled = state.busy || state.saveBusy;
      emptyState.append(
        node("p", "discovery-empty", tr("insights-reader-empty")),
        start,
      );
      reader.append(emptyState);
    } else {
      const header = node("div", "insights-reader-head");
      const actions = node("div", "insights-delete-controls");
      if (state.confirmDeleteId === run.id) {
        const confirmBtn = button(
          tr("insights-delete-confirm"),
          () => void deleteRun(run.id),
          "discovery-button insights-danger-button",
        );
        confirmBtn.id = "insights-delete-confirm";
        confirmBtn.disabled = state.deleteBusy;
        const cancelBtn = button(tr("insights-delete-cancel"), () => {
          state.confirmDeleteId = null;
          state.deleteError = "";
          draw();
        });
        cancelBtn.id = "insights-delete-cancel";
        cancelBtn.disabled = state.deleteBusy;
        actions.append(confirmBtn, cancelBtn);
      } else {
        const deleteBtn = button(
          tr("insights-delete"),
          () => {
            state.confirmDeleteId = run.id;
            state.deleteError = "";
            draw();
          },
          "text-button insights-delete-button",
        );
        deleteBtn.id = "insights-delete-run";
        deleteBtn.disabled = state.deleteBusy || state.saveBusy;
        actions.append(deleteBtn);
      }
      header.append(node("h2", "", run.title), actions);
      reader.append(
        header,
        node(
          "p",
          "insights-run-meta muted",
          `${date(new Date(run.createdAt).toISOString())} · ${run.provider} · ${run.model}`,
        ),
        node(
          "p",
          "insights-run-meta muted",
          `${run.sourceNames.length ? run.sourceNames.join(", ") : tr("discovery-source-" + run.source)} · ${date(run.range.start)} – ${date(run.range.end)}`,
        ),
      );
      if (state.deleteError) {
        const errorEl = node("p", "discovery-status", state.deleteError);
        errorEl.setAttribute("role", "status");
        reader.append(errorEl);
      }
      if (state.pendingRun?.id === run.id) {
        reader.append(
          node(
            "p",
            "discovery-status",
            state.saveError || tr("insights-unsaved"),
          ),
        );
        const retry = button(
          tr("insights-retry-save"),
          () => void savePending(),
        );
        retry.id = "insights-retry-save";
        retry.disabled = state.saveBusy;
        reader.append(retry);
      }
      const resultArea = node("div", "discovery-results");
      (run.results || []).forEach((result, index) => {
        const card = node("article", "discovery-card discovery-insight");
        const heading = node("div", "discovery-insight-head");
        heading.append(
          node(
            "span",
            "discovery-insight-index",
            String(index + 1).padStart(2, "0"),
          ),
          node("h3", "", result.title),
        );
        card.append(heading, node("p", "discovery-insight-text", result.text));
        const details = node("details", "discovery-context");
        details.append(
          node(
            "summary",
            "",
            tr("discovery-evidence-count", {
              count: result.evidenceIds.length,
            }),
          ),
        );
        for (const id of result.evidenceIds) {
          const record = run.records.find((item) => item.id === id);
          if (!record) continue;
          const evidence = node("div", "discovery-evidence");
          const live = state.evidence.find((item) => item.id === id);
          evidence.append(
            node("h4", "", record.title),
            node("p", "muted", date(record.date)),
          );
          if (
            live &&
            live.text.startsWith(record.text) &&
            live.title === record.title
          )
            appendAnnotationHeading(evidence, live);
          evidence.append(
            node("blockquote", "discovery-quote", record.text),
            tags(record.tags),
          );
          const source = live ? openSource(live) : null;
          if (source) evidence.append(source);
          details.append(evidence);
        }
        card.append(details);
        resultArea.append(card);
      });
      reader.append(resultArea);
    }
    layout.append(list, reader);
    host.append(layout);
  }
  function renderInsights(host, preview, footer) {
    if (status(host) || empty(host)) return;
    if (state.busy) {
      const loading = node("section", "discovery-insights-loading");
      loading.setAttribute("role", "status");
      loading.setAttribute("aria-live", "polite");
      const spinner = node("div", "discovery-spinner");
      spinner.setAttribute("aria-hidden", "true");
      const count = state.busyCount || preview?.payload?.count || 0;
      const skeletons = node("div", "discovery-skeleton-list");
      for (let i = 0; i < 2; i++) {
        const card = node("div", "discovery-skeleton-card");
        card.append(
          node("span", "discovery-skeleton-line discovery-skeleton-short"),
          node("span", "discovery-skeleton-line discovery-skeleton-long"),
          node("span", "discovery-skeleton-line discovery-skeleton-mid"),
        );
        skeletons.append(card);
      }
      loading.append(
        spinner,
        node("p", "discovery-loading-title", tr("discovery-generating")),
        node(
          "p",
          "discovery-loading-subtitle",
          tr("discovery-generating-detail", { count: compact(count) }),
        ),
        skeletons,
      );
      host.append(loading);
      return;
    }
    const statusText = state.aiError || preview?.status || "";
    const p = preview?.payload;
    const candidates = preview?.candidates || [];
    if (!statusText && !p && !candidates.length) return;
    const panel = node("section", "discovery-insights-compose");
    if (statusText) {
      const message = node("p", "discovery-status", statusText);
      message.setAttribute("role", "status");
      panel.append(message);
    }
    if (candidates.length) {
      const previewArea = node("div", "discovery-payload");
      if (p) {
        const banner = node("div", "discovery-preview-banner");
        const head = node("div", "discovery-preview-head");
        head.append(
          node(
            "p",
            "discovery-preview-title",
            preview.destination
              ? tr("discovery-send-summary", {
                  count: compact(p.count),
                  endpoint: preview.destination,
                })
              : tr("discovery-preview-summary", {
                  count: compact(p.count),
                }),
          ),
        );
        if (p.truncated) {
          const badge = node(
            "span",
            "discovery-preview-badge",
            tr("discovery-truncated-badge"),
          );
          badge.title = tr("discovery-payload-truncated", {
            limit: compact(preview.effectiveLimit || config.maxRecords),
          });
          head.append(badge);
        }
        banner.append(
          head,
          node("p", "discovery-preview-note", tr("discovery-send-disclosure")),
        );
        const details = node("details", "discovery-raw-payload");
        details.append(
          node("summary", "", tr("discovery-exact-payload")),
          node("pre", "", JSON.stringify({ records: p.records }, null, 2)),
        );
        banner.append(details);
        previewArea.append(banner);
      }

      const selectionBar = node("div", "discovery-selection-bar");
      const limitGroup = node("div", "discovery-limit-group");
      limitGroup.append(
        node("span", "discovery-limit-label", tr("insights-limit-label")),
      );
      const limitControl = node(
        "div",
        "period-control discovery-limit-control",
      );
      limitControl.setAttribute("aria-label", tr("insights-limit-label"));
      for (const preset of INSIGHT_LIMIT_PRESETS) {
        const active =
          state.customSelection === null && config.maxRecords === preset;
        const pick = button(
          tr("insights-limit-option", { count: compact(preset) }),
          () => {
            config.maxRecords = preset;
            resetSelection();
            clearAI();
            draw();
          },
          active ? "selected" : "",
        );
        pick.id = "insights-limit-" + preset;
        pick.setAttribute("aria-pressed", String(active));
        pick.disabled = state.busy;
        limitControl.append(pick);
      }
      limitGroup.append(limitControl);

      const selectionMeta = node("div", "discovery-selection-meta");
      const bytes =
        p?.bytes ??
        (p?.serialized
          ? encodeURIComponent(p.serialized).replace(/%[A-F\d]{2}/gi, "x")
              .length
          : 0);
      selectionMeta.append(
        node(
          "span",
          "muted",
          tr("insights-selected-count", {
            selected: compact(p ? p.count : 0),
            total: compact(candidates.length),
            kb: (bytes / 1024).toFixed(1),
          }),
        ),
      );
      const selectAllCount = Math.min(candidates.length, config.maxRecords);
      const selectAll = button(
        tr("insights-select-all", { count: compact(selectAllCount) }),
        () => {
          state.customSelection = new Set(
            candidates.slice(0, selectAllCount).map((item) => item.id),
          );
          clearAI();
          draw();
        },
        "text-button",
      );
      selectAll.id = "insights-select-all";
      selectAll.disabled = state.busy;
      const clearSel = button(
        tr("insights-clear-selection"),
        () => {
          state.customSelection = new Set();
          clearAI();
          draw();
        },
        "text-button",
      );
      clearSel.id = "insights-clear-selection";
      clearSel.disabled = state.busy || !preview.selectedIds?.size;
      selectionMeta.append(selectAll, clearSel);
      selectionBar.append(limitGroup, selectionMeta);
      previewArea.append(selectionBar);

      const payloadById = new Map(
        (p?.records || []).map((rec) => [rec.id, rec]),
      );
      const selectedIds = preview.selectedIds || new Set();
      const visibleCount = Math.min(candidates.length, state.previewVisible);
      const list = node("div", "discovery-preview-list");
      candidates.slice(0, visibleCount).forEach((candidate, idx) => {
        const isSelected = selectedIds.has(candidate.id);
        const rec = payloadById.get(candidate.id) || {
          id: candidate.id,
          title: candidate.title || "",
          text: candidate.text || "",
          date: candidate.timestamp || candidate.date || "",
          tags: Array.isArray(candidate.tags) ? candidate.tags : [],
          evidenceType: candidate.evidenceType,
        };
        const item = node(
          "article",
          isSelected
            ? "discovery-preview-item"
            : "discovery-preview-item is-unselected",
        );
        const itemHead = node("div", "discovery-preview-item-head");
        const typeKey =
          rec.evidenceType === "title-only"
            ? "discovery-subscription-title"
            : rec.evidenceType === "note"
              ? "discovery-note"
              : "discovery-annotation";
        const metaLeft = node("div", "discovery-preview-item-badges");
        const check = node("input", "discovery-preview-check");
        check.type = "checkbox";
        check.checked = isSelected;
        check.disabled =
          state.busy ||
          (!isSelected && selectedIds.size >= INSIGHT_MAX_RECORDS);
        check.setAttribute("data-preview-select", candidate.id);
        check.setAttribute(
          "aria-label",
          tr("insights-item-select-aria", { index: compact(idx + 1) }),
        );
        check.addEventListener("change", () => {
          const next = new Set(
            state.customSelection === null
              ? selectedIds
              : state.customSelection,
          );
          if (check.checked) {
            if (next.size < INSIGHT_MAX_RECORDS) next.add(candidate.id);
          } else {
            next.delete(candidate.id);
          }
          state.customSelection = next;
          clearAI();
          draw();
        });
        metaLeft.append(
          check,
          node(
            "span",
            "discovery-preview-index",
            String(idx + 1).padStart(2, "0"),
          ),
          node("span", "discovery-chip", tr(typeKey)),
        );
        if (isSelected && p && !payloadById.has(candidate.id)) {
          metaLeft.append(
            node(
              "span",
              "discovery-preview-omitted",
              tr("insights-omitted-by-size"),
            ),
          );
        }
        itemHead.append(metaLeft, node("span", "muted", date(rec.date)));
        item.append(itemHead);
        if (rec.evidenceType === "title-only") {
          item.append(
            node("h4", "discovery-preview-heading", rec.title || rec.text),
          );
        } else {
          appendAnnotationHeading(item, candidate);
          item.append(node("blockquote", "discovery-preview-text", rec.text));
        }
        const itemMeta = node("div", "discovery-preview-item-meta");
        if (rec.title && rec.evidenceType !== "title-only") {
          itemMeta.append(node("span", "discovery-preview-source", rec.title));
        }
        if (Array.isArray(rec.tags) && rec.tags.length) {
          itemMeta.append(
            node(
              "span",
              "discovery-preview-tags",
              rec.tags
                .slice(0, 4)
                .map((t) => "# " + t)
                .join("　"),
            ),
          );
        }
        if (itemMeta.children?.length) item.append(itemMeta);
        list.append(item);
      });
      previewArea.append(list);
      if (candidates.length > visibleCount) {
        const more = button(
          tr("insights-show-more-candidates", {
            remaining: compact(candidates.length - visibleCount),
          }),
          () => {
            state.previewVisible += 50;
            draw();
          },
          "discovery-button discovery-preview-more",
        );
        more.id = "insights-show-more-candidates";
        more.disabled = state.busy;
        previewArea.append(more);
      }
      panel.append(previewArea);
      if (footer) {
        const send = button(
          tr("discovery-generate"),
          () => void runGenerate(preview),
          "discovery-button discovery-primary",
        );
        send.id = "discovery-generate";
        send.disabled =
          !preview.canGenerate ||
          state.busy ||
          state.saveBusy ||
          !!state.pendingRun;
        footer.append(send);
      }
    }
    host.append(panel);
  }
  function validRange() {
    try {
      return periods.periodRange(
        config.period,
        now(),
        config.from,
        config.to,
        config.anchor,
      );
    } catch {
      return null;
    }
  }
  function timeControls() {
    const wrap = node("div", "discovery-time-controls");
    const control = node("div", "period-control");
    control.setAttribute("aria-label", tr("period-control-label"));
    for (const [period, label] of [
      ["today", "day"],
      ["week", "week"],
      ["month", "month"],
      ["all", "all"],
      ["custom", "custom"],
    ]) {
      const pick = button(
        tr("period-" + label),
        () => {
          config.period = period;
          if (period === "custom" && (!config.from || !config.to)) {
            const defaults = defaultCustomRange();
            if (!config.from) config.from = defaults.from;
            if (!config.to) config.to = defaults.to;
          }
          resetSelection();
          clearAI();
          draw();
        },
        config.period === period ? "selected" : "",
      );
      pick.id = "discovery-period-" + period;
      pick.setAttribute("aria-pressed", String(config.period === period));
      pick.disabled = state.busy;
      control.append(pick);
    }
    wrap.append(control);
    if (config.period === "custom") {
      const custom = node("div", "custom-dates");
      const buildInput = (name) => {
        const label = node("label", "");
        const input = node("input", "");
        input.type = "date";
        input.value = config[name];
        input.disabled = state.busy;
        input.id = "discovery-date-" + name;
        input.setAttribute("aria-label", tr("custom-" + name));
        input.addEventListener("change", () => {
          config[name] = input.value;
          resetSelection();
          clearAI();
          draw();
        });
        label.append(input);
        return label;
      };
      const sep = node("span", "custom-dates-sep", "—");
      sep.setAttribute("aria-hidden", "true");
      custom.append(buildInput("from"), sep, buildInput("to"));
      wrap.append(custom);
    } else if (config.period !== "all") {
      const navigation = node("div", "period-navigation");
      const range = validRange();
      const current = periods.periodRange(config.period, now());
      const shift = (direction) => {
        config.anchor = periods.shiftPeriod(
          config.period,
          config.anchor,
          direction,
          now(),
        );
        resetSelection();
        clearAI();
        draw();
      };
      const previous = button("‹", () => shift(-1), "period-arrow");
      previous.setAttribute(
        "aria-label",
        tr("period-previous", {
          unit: tr(
            "unit-" +
              { today: "day", week: "week", month: "month" }[config.period],
          ),
        }),
      );
      const next = button("›", () => shift(1), "period-arrow");
      next.setAttribute(
        "aria-label",
        tr("period-next", {
          unit: tr(
            "unit-" +
              { today: "day", week: "week", month: "month" }[config.period],
          ),
        }),
      );
      next.disabled = state.busy || +range.start >= +current.start;
      previous.disabled = state.busy;
      const caption = node(
        "span",
        "",
        config.period === "today"
          ? date(range.start.toISOString())
          : new Intl.DateTimeFormat(l10n?.locale?.() || "en-US", {
              year: "numeric",
              month: "short",
              day: "numeric",
            }).formatRange(range.start, range.end),
      );
      caption.setAttribute("aria-live", "polite");
      const reset = button(
        "↺",
        () => {
          config.anchor = now();
          resetSelection();
          clearAI();
          draw();
        },
        "text-button",
      );
      reset.setAttribute("aria-label", tr("period-return-" + config.period));
      reset.disabled = state.busy || +range.start === +current.start;
      navigation.append(previous, caption, next, reset);
      wrap.append(navigation);
    }
    return wrap;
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
    all.disabled = state.busy;
    clear.disabled = state.busy;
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
        input.disabled = state.busy;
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
    if (state.disposed || !views.includes(ui.view)) return;
    const host = ui.byId("discovery-" + ui.view);
    if (!host) return;
    const resetComposerScroll = state.resetComposerScroll;
    const resetReaderScroll = state.resetReaderScroll;
    const resetWanderScroll = state.resetWanderScroll;
    state.resetComposerScroll = false;
    state.resetReaderScroll = false;
    state.resetWanderScroll = false;
    const scrollSnapshot = {
      ".insights-composer-body": resetComposerScroll
        ? 0
        : host.querySelector?.(".insights-composer-body")?.scrollTop || 0,
      ".insights-history-list":
        host.querySelector?.(".insights-history-list")?.scrollTop || 0,
      ".insights-reader": resetReaderScroll
        ? 0
        : host.querySelector?.(".insights-reader")?.scrollTop || 0,
      ".discovery-scroll":
        (ui.view === "wander" && resetWanderScroll) ||
        (ui.view === "rediscover" && state.reviewFocus)
          ? 0
          : host.querySelector?.(".discovery-scroll")?.scrollTop || 0,
    };
    const rawPayloadOpen =
      !resetComposerScroll &&
      Boolean(host.querySelector?.(".discovery-raw-payload")?.open);
    const active = win.document?.activeElement;
    const focusedInHost = Boolean(active && host.contains?.(active));
    const focusSelect = focusedInHost
      ? active.getAttribute?.("data-preview-select") || ""
      : "";
    const focusId = focusedInHost && !focusSelect && active.id ? active.id : "";
    host.replaceChildren();
    const toolbar = ui.byId("discovery-toolbar");
    if (!toolbar) return;
    toolbar.replaceChildren();
    toolbar.hidden = false;

    const insightsPreview =
      ui.view === "insights" &&
      !state.loading &&
      !state.error &&
      state.evidence.length
        ? computeInsightsPreview()
        : null;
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
      pick.disabled = state.busy;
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
    if (ui.view === "insights") {
      const configured = aiConfig?.ready() || false;
      const title = tr("insights-new-action");
      const action = button(
        "",
        () => openComposer(),
        "discovery-toolbar-action discovery-compose-action" +
          (configured ? " discovery-primary" : ""),
      );
      action.id = "discovery-toolbar-action";
      action.setAttribute("aria-label", title);
      action.title = title;
      action.append(ui.icon("sparkles"), node("span", "", title));
      action.disabled = state.busy || state.saveBusy;
      const left = node("div", "insights-toolbar-left");
      if (state.busy) {
        const busyBanner = node("div", "insights-busy-banner");
        busyBanner.setAttribute("role", "status");
        const spinner = node("span", "insights-busy-spinner");
        spinner.setAttribute("aria-hidden", "true");
        busyBanner.append(
          spinner,
          node("span", "", tr("insights-generating-banner")),
        );
        if (!state.composerOpen) {
          const viewProgress = button(
            tr("insights-view-progress"),
            openComposer,
            "text-button",
          );
          viewProgress.id = "insights-view-progress";
          busyBanner.append(viewProgress);
        }
        left.append(busyBanner);
      } else {
        const unsaved =
          state.pendingRun &&
          !state.history.some((run) => run.id === state.pendingRun.id);
        const total = state.history.length + (unsaved ? 1 : 0);
        if (total > 0) {
          left.append(
            node(
              "span",
              "insights-toolbar-summary muted",
              tr("insights-history-count", { count: compact(total) }),
            ),
          );
        }
      }
      if (left.children.length) toolbar.append(left);
      if (action) toolbar.append(action);
    } else toolbar.append(sources);
    const shell = node("section", "discovery-content-shell");
    if (ui.view !== "insights") shell.append(informationBar());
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
    if (state.data?.issues?.length && ui.view !== "insights")
      body.append(node("p", "discovery-status", state.data.issues.join(" ")));
    if (ui.view === "rediscover") renderReview(body);
    else if (ui.view === "wander") renderWander(body, footer);
    else renderHistory(body);
    if (ui.view === "insights") footer.hidden = true;
    if (ui.view === "insights") shell.append(body);
    else shell.append(body, footer);
    host.append(shell);
    if (ui.view === "insights" && state.composerOpen) {
      const overlay = node("div", "insights-composer-overlay");
      const drawer = node("section", "insights-composer");
      drawer.id = "insights-composer";
      drawer.setAttribute("role", "dialog");
      drawer.setAttribute("aria-modal", "true");
      drawer.setAttribute("aria-label", tr("insights-compose-title"));
      const heading = node("div", "insights-composer-header");
      const close = button(tr("insights-compose-close"), closeComposer);
      close.id = "insights-composer-close";
      heading.append(node("h2", "", tr("insights-compose-title")), close);
      const controls = node("div", "insights-composer-controls");
      controls.append(timeControls(), sources);
      const draft = node("div", "insights-composer-body");
      if (config.period === "custom" && !validRange())
        draft.append(
          node("p", "discovery-range-error", tr("error-invalid-range")),
        );
      if (state.data?.issues?.length)
        draft.append(
          node("p", "discovery-status", state.data.issues.join(" ")),
        );
      const actions = node("div", "discovery-content-actions");
      actions.id = "insights-composer-actions";
      if (!aiConfig?.ready()) {
        const settings = button(tr("settings-tab-ai"), () =>
          ui.openAISettings?.(),
        );
        settings.id = "insights-ai-settings";
        actions.append(settings);
      }
      renderInsights(draft, insightsPreview, actions);
      actions.hidden = !actions.children.length;
      drawer.append(heading, controls, informationBar(), draft, actions);
      drawer.addEventListener("keydown", (event) => {
        if (event.key !== "Tab" || !drawer.querySelectorAll) return;
        const controls = Array.from(
          drawer.querySelectorAll(
            "button:not([disabled]), input:not([disabled]), summary, [tabindex='0']",
          ),
        );
        const first = controls[0],
          last = controls[controls.length - 1];
        const active = win.document?.activeElement;
        if (event.shiftKey && active === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first?.focus();
        }
      });
      overlay.append(drawer);
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) closeComposer();
      });
      host.append(overlay);
    }
    if (rawPayloadOpen) {
      const raw = host.querySelector?.(".discovery-raw-payload");
      if (raw) raw.open = true;
    }
    if (focusSelect) {
      const target = Array.from(
        host.querySelectorAll?.("[data-preview-select]") || [],
      ).find((el) => el.getAttribute?.("data-preview-select") === focusSelect);
      target?.focus?.({ preventScroll: true });
    } else if (focusId) {
      const target = Array.from(host.querySelectorAll?.("[id]") || []).find(
        (el) => el.id === focusId,
      );
      target?.focus?.({ preventScroll: true });
    }
    for (const [selector, top] of Object.entries(scrollSnapshot)) {
      if (!top) continue;
      const container = host.querySelector?.(selector);
      if (container) container.scrollTop = top;
    }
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
    resetSelection();
    clearAI();
  }
  ui.invalidateDiscovery = function () {
    clearEvidence();
    if (views.includes(ui.view)) void ui.renderDiscovery();
  };
  let titleRevision;
  ui.renderDiscovery = function (force = false) {
    if (state.disposed) return Promise.resolve();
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
      if (state.data && !state.busy && !state.composerOpen) force = true;
      if (!state.busy && !state.composerOpen) titleRevision = revisionNow;
    }
    if (force) {
      state.revision++;
      state.promise = null;
      state.data = null;
      clearAI();
    }
    if (state.promise || state.data) draw();
    if (state.promise) return state.promise;
    if (state.data)
      return ui.view === "insights" && !state.historyLoaded
        ? loadHistory()
        : Promise.resolve();
    const revision = state.revision;
    state.loading = true;
    state.error = false;
    draw();
    const task = (async () => {
      try {
        if (!ui.manager)
          ui.manager = zotero.ZoTracer.DatabaseManager.getInstance();
        await ui.manager.init?.();
        if (ui.view === "insights" && !state.historyLoaded) await loadHistory();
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
