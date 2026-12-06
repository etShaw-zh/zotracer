/* global module, ZoTracerActivityLog, Zotero, URL */
(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else api.attach(ZoTracerActivityLog, Zotero, root.window);
})(globalThis, function (root) {
  const tr = (id, args) => root.ZoTracerL10n?.t(id, args) || id;
  const views = ["rediscover", "insights", "wander"];
  function attach(ui, zotero, win, dependencies = {}) {
    const model = dependencies.model || root.ZoTracerDiscoveryModel;
    const insights = dependencies.insights || root.ZoTracerInsights;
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
      result: [],
      aiError: "",
      busy: false,
      busyCount: 0,
    };
    const periods = ui.model || root.ZoTracerDashboard;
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
    const button = (text, action, cls = "discovery-button") => {
      const el = node("button", cls, text);
      el.type = "button";
      el.addEventListener("click", action);
      return el;
    };
    const date = (timestamp) => {
      const d = new Date(String(timestamp).replace(" ", "T"));
      return Number.isFinite(+d)
        ? d.toLocaleDateString(root.ZoTracerL10n?.locale?.() || "en-US")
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
    function content(card, e, title = e.title) {
      if (e.kind === "article")
        card.append(
          node("h3", "discovery-article-heading", title),
          node("p", "muted", bibliography(e)),
        );
      else
        card.append(
          node("blockquote", "discovery-quote", e.text),
          node("h3", "discovery-source-title", title),
        );
      card.append(tags(e.tags));
    }
    const clearAI = () => {
      state.operation++;
      state.result = [];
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
        node(
          "p",
          "discovery-fragment-meta",
          kind(e) + " · " + date(e.timestamp),
        ),
        node(e.kind === "article" ? "h4" : "blockquote", "", e.text),
      );
      const source = openSource(e);
      if (source) wrap.append(source);
      return wrap;
    }
    function context(e) {
      const details = node("details", "discovery-context");
      details.append(node("summary", "", tr("discovery-context")));
      const related = state.evidence.filter((r) => relatedTo(e, r)).slice(0, 8);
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
          { count: state.loading ? "—" : ui.number(count) },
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
            count: ui.number(count),
            limit: ui.number(state.data.limit || 2000),
            source: sourceLabel(),
          },
        );
        bar.append(capped);
      }
      return bar;
    }
    function renderReview(host) {
      if (status(host) || empty(host)) return;
      for (const group of model.dailyPicks(state.evidence, now(), 5)) {
        const e = group.evidence[0];
        const card = node("article", "discovery-card");
        const top = node("div", "discovery-card-top");
        top.append(
          node(
            "span",
            "discovery-chip",
            tr("discovery-reason-" + group.reason),
          ),
          node("span", "muted", kind(e) + " · " + date(e.timestamp)),
        );
        card.append(top);
        content(card, e, group.title);
        const source = openSource(e);
        if (source) card.append(source);
        card.append(context(e));
        host.append(card);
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
      const stage = node("div", "discovery-wander-stage");
      stage.append(
        node(
          "div",
          "discovery-step",
          tr("discovery-encounter", { count: ui.number(state.steps) }),
        ),
      );
      const card = node("article", "discovery-card discovery-wander-card");
      card.append(
        node(
          "span",
          "discovery-chip",
          kind(current) + " · " + date(current.timestamp),
        ),
      );
      content(card, current);
      const source = openSource(current);
      if (source) card.append(source);
      stage.append(card);
      const actions = footer;
      const next = button(
        tr("discovery-next"),
        () => {
          state.current = model.nextWander(pool, current.id)?.id;
          state.steps++;
          state.context = false;
          draw();
        },
        "discovery-button discovery-primary",
      );
      next.disabled = pool.length < 2;
      actions.append(
        next,
        button(tr("discovery-context"), () => {
          state.context = !state.context;
          draw();
        }),
      );
      if (state.context) {
        const details = node("div", "discovery-wander-context");
        state.evidence
          .filter((e) => relatedTo(current, e))
          .slice(0, 8)
          .forEach((e) => details.append(fragment(e)));
        stage.append(details);
      }
      host.append(stage);
    }
    function computeInsightsPreview() {
      const setup = aiConfig?.get() || { endpoint: "", model: "", apiKey: "" };
      const configured = aiConfig?.ready() || false;
      if (!validRange()) {
        return {
          setup,
          configured,
          payload: null,
          destination: "",
          status: "",
          canGenerate: false,
        };
      }
      const selected = selectedEvidence().map((e) => ({
        ...e,
        date: e.timestamp,
      }));
      if (!selected.length) {
        return {
          setup,
          configured,
          payload: null,
          destination: "",
          status: tr("discovery-no-period-evidence"),
          canGenerate: false,
        };
      }
      let payload = null;
      try {
        payload = insights.buildPayload(selected, {
          language: root.ZoTracerL10n?.locale?.() || "en-US",
        });
      } catch {
        return {
          setup,
          configured,
          payload: null,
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
          destination,
          status: "",
          canGenerate: true,
        };
      } catch {
        return {
          setup,
          configured: true,
          payload,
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
      state.result = [];
      draw();
      try {
        const result = await insights.generate({
          request: (...args) =>
            ui.aiRequest ? ui.aiRequest(...args) : zotero.HTTP.request(...args),
          endpoint: preview.setup.endpoint,
          model: preview.setup.model,
          apiKey: preview.setup.apiKey,
          payload,
          language: root.ZoTracerL10n?.locale?.() || "en-US",
        });
        if (state.disposed || operation !== state.operation) return;
        state.result = result;
      } catch {
        if (!state.disposed && operation === state.operation)
          state.aiError = tr("discovery-generation-failed");
      } finally {
        if (!state.disposed && operation === state.operation) {
          state.busy = false;
          state.busyCount = 0;
          draw();
        }
      }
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
            tr("discovery-generating-detail", { count: ui.number(count) }),
          ),
          skeletons,
        );
        host.append(loading);
        return;
      }
      if (state.result.length && !state.aiError) {
        const resultArea = node("div", "discovery-results");
        state.result.forEach((result, idx) => {
          const card = node("article", "discovery-card discovery-insight");
          const top = node("div", "discovery-card-top");
          top.append(
            node("span", "discovery-chip", tr("discovery-ai-label")),
            node("span", "muted", String(idx + 1).padStart(2, "0")),
          );
          card.append(
            top,
            node("h3", "", result.title),
            node("p", "discovery-insight-text", result.text),
          );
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
            const e = state.evidence.find((e) => e.id === id);
            if (e) {
              const evidence = node("div", "discovery-evidence");
              evidence.append(node("h4", "", e.title), fragment(e));
              details.append(evidence);
            }
          }
          card.append(details);
          resultArea.append(card);
        });
        host.append(resultArea);
        return;
      }
      const statusText = state.aiError || preview?.status || "";
      const p = preview?.payload;
      if (!statusText && !p) return;
      const panel = node("section", "discovery-insights-compose");
      if (statusText) {
        const message = node("p", "discovery-status", statusText);
        message.setAttribute("role", "status");
        panel.append(message);
      }
      if (p) {
        const previewArea = node("div", "discovery-payload");
        const banner = node("div", "discovery-preview-banner");
        const head = node("div", "discovery-preview-head");
        head.append(
          node(
            "p",
            "discovery-preview-title",
            preview.destination
              ? tr("discovery-send-summary", {
                  count: ui.number(p.count),
                  endpoint: preview.destination,
                })
              : tr("discovery-preview-summary", {
                  count: ui.number(p.count),
                }),
          ),
        );
        if (p.truncated) {
          const badge = node(
            "span",
            "discovery-preview-badge",
            tr("discovery-truncated-badge"),
          );
          badge.title = tr("discovery-payload-truncated");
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
        const list = node("div", "discovery-preview-list");
        (p.records || []).forEach((rec, idx) => {
          const item = node("article", "discovery-preview-item");
          const itemHead = node("div", "discovery-preview-item-head");
          const typeKey =
            rec.evidenceType === "title-only"
              ? "discovery-subscription-title"
              : rec.evidenceType === "note"
                ? "discovery-note"
                : "discovery-annotation";
          const metaLeft = node("div", "discovery-preview-item-badges");
          metaLeft.append(
            node(
              "span",
              "discovery-preview-index",
              String(idx + 1).padStart(2, "0"),
            ),
            node("span", "discovery-chip", tr(typeKey)),
          );
          itemHead.append(metaLeft, node("span", "muted", date(rec.date)));
          item.append(itemHead);
          if (rec.evidenceType === "title-only") {
            item.append(
              node("h4", "discovery-preview-heading", rec.title || rec.text),
            );
          } else {
            item.append(node("blockquote", "discovery-preview-text", rec.text));
          }
          const itemMeta = node("div", "discovery-preview-item-meta");
          if (rec.title && rec.evidenceType !== "title-only") {
            itemMeta.append(
              node("span", "discovery-preview-source", rec.title),
            );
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
        panel.append(previewArea);
        if (footer) {
          const send = button(
            tr("discovery-generate"),
            () => void runGenerate(preview),
            "discovery-button discovery-primary",
          );
          send.id = "discovery-generate";
          send.disabled = !preview.canGenerate || state.busy;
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
            : new Intl.DateTimeFormat(
                root.ZoTracerL10n?.locale?.() || "en-US",
                { year: "numeric", month: "short", day: "numeric" },
              ).formatRange(range.start, range.end),
        );
        caption.setAttribute("aria-live", "polite");
        const reset = button(
          "↺",
          () => {
            config.anchor = now();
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
      if (state.disposed || !views.includes(ui.view)) return;
      const host = ui.byId("discovery-" + ui.view);
      if (!host) return;
      host.replaceChildren();
      const toolbar = ui.byId("discovery-toolbar");
      if (!toolbar) return;
      toolbar.replaceChildren();
      toolbar.hidden = false;
      if (ui.view === "insights") toolbar.append(timeControls());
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
      if (ui.view !== "wander") {
        const configured = aiConfig?.ready() || false;
        const setup = ui.view === "insights" && !configured;
        const title = tr(
          setup
            ? "settings-tab-ai"
            : ui.view === "insights"
              ? "discovery-generate"
              : "discovery-refresh",
        );
        const action = button(
          "",
          () => {
            if (setup) ui.openAISettings?.();
            else if (ui.view === "insights") void runGenerate(insightsPreview);
            else void ui.renderDiscovery(true);
          },
          "discovery-toolbar-action" +
            (setup ? " discovery-setup-action" : "") +
            (ui.view === "insights" && configured ? " discovery-primary" : ""),
        );
        action.id = "discovery-toolbar-action";
        action.setAttribute("aria-label", title);
        action.title = title;
        action.append(
          ui.icon(
            setup
              ? "settings"
              : ui.view === "insights"
                ? "sparkles"
                : "refresh",
          ),
        );
        if (setup) action.append(node("span", "", title));
        action.disabled =
          !setup &&
          (state.loading ||
            state.busy ||
            (ui.view === "insights" && !insightsPreview?.canGenerate));
        sources.append(action);
      }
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
        !(
          ui.view === "wander" ||
          (ui.view === "insights" &&
            !state.busy &&
            !(state.result.length && !state.aiError) &&
            Boolean(insightsPreview?.payload))
        );
      if (ui.view === "insights" && config.period === "custom" && !validRange())
        body.append(
          node("p", "discovery-range-error", tr("error-invalid-range")),
        );
      if (state.data?.issues?.length)
        body.append(node("p", "discovery-status", state.data.issues.join(" ")));
      if (ui.view === "rediscover") renderReview(body);
      else if (ui.view === "wander") renderWander(body, footer);
      else renderInsights(body, insightsPreview, footer);
      shell.append(body, footer);
      host.append(shell);
    }

    ui.invalidateDiscovery = function () {
      state.revision++;
      state.promise = null;
      state.loading = false;
      state.data = null;
      state.evidence = [];
      state.current = null;
      state.tag = "";
      state.context = false;
      clearAI();
      if (views.includes(ui.view)) void ui.renderDiscovery();
    };
    ui.renderDiscovery = function (force = false) {
      if (state.disposed) return Promise.resolve();
      if (force) {
        state.revision++;
        state.promise = null;
        state.data = null;
        clearAI();
      }
      draw();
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
          }
          state.current = null;
        } catch {
          if (!state.disposed && revision === state.revision)
            state.error = true;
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
  return { attach, views };
});
