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
      payload: null,
      result: [],
      aiError: "",
      busy: false,
    };
    // Secrets and selected records never enter preferences, exports or logs.
    const config = { period: "month", anchor: now(), from: "", to: "" };
    const periods = ui.model || root.ZoTracerDashboard;
    let preparePreview = null;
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
      state.payload = null;
      state.result = [];
      state.aiError = "";
      state.busy = false;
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
      if (!id) {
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
        () => ui.openArticle({ articleId: id }),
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
    function renderInsights(host) {
      if (status(host) || empty(host)) return;
      const panel = node("section", "discovery-insights-compose");
      const setup = aiConfig?.get() || { endpoint: "", model: "", apiKey: "" };
      const placeholder = node("div", "discovery-insights-placeholder");
      placeholder.append(
        node("h3", "", tr("discovery-start-title")),
        node("p", "muted", tr("discovery-start-description")),
      );
      placeholder.hidden =
        !!state.payload ||
        !!state.result.length ||
        state.busy ||
        !!state.aiError;
      panel.append(placeholder);
      const controls = node("div", "discovery-actions");
      const previewArea = node("div", "discovery-payload");
      const resultArea = node("div", "discovery-results");
      const message = node("p", "discovery-status");
      message.setAttribute("role", "status");
      message.textContent = state.aiError;
      function paintPreview() {
        previewArea.replaceChildren();
        if (!state.payload) return;
        const p = state.payload;
        previewArea.append(
          node(
            "p",
            "",
            tr("discovery-send-summary", {
              count: ui.number(p.count),
              endpoint: state.destination,
            }),
          ),
          node("p", "muted", tr("discovery-send-disclosure")),
        );
        if (p.truncated)
          previewArea.append(
            node("p", "muted", tr("discovery-payload-truncated")),
          );
        const details = node("details", "");
        details.append(
          node("summary", "", tr("discovery-exact-payload")),
          node("pre", "", p.serialized),
        );
        previewArea.append(details);
      }
      const previewAction = () => {
        clearAI();
        previewArea.replaceChildren();
        resultArea.replaceChildren();
        send.disabled = true;
        controls.hidden = true;
        let stage = "config";
        try {
          state.destination = insights.validateEndpoint(setup.endpoint);
          if (!setup.model.trim()) throw Error("model");
          const selected = selectedEvidence().map((e) => ({
            ...e,
            date: e.timestamp,
          }));
          if (!selected.length) {
            placeholder.hidden = true;
            message.hidden = false;
            message.textContent = tr("discovery-no-period-evidence");
            return;
          }
          stage = "payload";
          state.payload = insights.buildPayload(selected, {
            language: root.ZoTracerL10n?.locale?.() || "en-US",
          });
          message.textContent = "";
          message.hidden = true;
          placeholder.hidden = true;
          paintPreview();
          send.disabled = false;
          controls.hidden = false;
        } catch {
          state.payload = null;
          placeholder.hidden = true;
          message.hidden = false;
          message.textContent = tr(
            stage === "config"
              ? "discovery-preview-config-failed"
              : "discovery-preview-data-failed",
          );
        }
      };
      preparePreview = previewAction;
      const send = button(
        state.busy ? tr("discovery-generating") : tr("discovery-generate"),
        async () => {
          if (!state.payload || state.busy || state.disposed) return;
          const payload = state.payload,
            operation = ++state.operation;
          state.busy = true;
          state.aiError = "";
          draw();
          try {
            const result = await insights.generate({
              request: (...args) =>
                ui.aiRequest
                  ? ui.aiRequest(...args)
                  : zotero.HTTP.request(...args),
              endpoint: setup.endpoint,
              model: setup.model,
              apiKey: setup.apiKey,
              payload,
              language: root.ZoTracerL10n?.locale?.() || "en-US",
            });
            if (state.disposed || operation !== state.operation) return;
            state.result = result;
            state.payload = null;
          } catch {
            if (!state.disposed && operation === state.operation)
              state.aiError = tr("discovery-generation-failed");
          } finally {
            if (!state.disposed && operation === state.operation) {
              state.busy = false;
              draw();
            }
          }
        },
        "discovery-button discovery-primary",
      );
      send.id = "discovery-generate";
      send.disabled = !state.payload || state.busy;
      controls.hidden = !state.payload;
      controls.append(send);
      message.hidden = !state.aiError;
      panel.hidden = !!state.result.length && !state.payload && !state.aiError;
      panel.append(message, previewArea, controls);
      host.append(panel, resultArea);
      paintPreview();
      for (const result of state.result) {
        const card = node("article", "discovery-card discovery-insight");
        card.append(
          node("span", "discovery-chip", tr("discovery-ai-label")),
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
      }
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
        for (const name of ["from", "to"]) {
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
          custom.append(label);
        }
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
      preparePreview = null;
      const toolbar = ui.byId("discovery-toolbar");
      if (!toolbar) return;
      toolbar.replaceChildren();
      toolbar.hidden = false;
      if (ui.view === "insights") toolbar.append(timeControls());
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
            else if (ui.view === "insights") preparePreview?.();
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
            (ui.view === "insights" &&
              (!state.evidence.length || !validRange())));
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
        ui.view !== "wander" ||
        state.loading ||
        state.error ||
        !state.evidence.length;
      if (ui.view === "insights" && config.period === "custom" && !validRange())
        body.append(
          node("p", "discovery-range-error", tr("error-invalid-range")),
        );
      if (state.data?.issues?.length)
        body.append(node("p", "discovery-status", state.data.issues.join(" ")));
      if (ui.view === "rediscover") renderReview(body);
      else if (ui.view === "wander") renderWander(body, footer);
      else renderInsights(body);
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
