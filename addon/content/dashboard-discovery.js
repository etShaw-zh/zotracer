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
      sourceId: "",
      sourceQuery: "",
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
    const config = { days: 30 };
    const aiConfig = dependencies.aiConfig || ui.aiConfig;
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
    function sourceNote(host) {
      if (!state.data) return;
      const capped =
        state.data.capReached ?? state.data.total >= state.data.limit;
      host.append(
        node(
          "p",
          "discovery-footnote",
          tr(
            state.source === "subscriptions"
              ? capped
                ? "discovery-rss-count-capped"
                : "discovery-rss-count"
              : capped
                ? "discovery-data-capped"
                : "discovery-data-source",
            {
              count: ui.number(state.evidence.length),
              limit: ui.number(state.data.limit),
              source: sourceLabel(),
            },
          ),
        ),
      );
    }
    function renderReview(host) {
      const head = node("div", "discovery-toolbar");
      const label = node("div", "");
      label.append(
        node("h3", "", tr("discovery-today")),
        node(
          "span",
          "muted",
          now().toLocaleDateString(root.ZoTracerL10n?.locale?.() || "en-US"),
        ),
      );
      const refresh = button(tr("discovery-refresh"), () =>
        ui.renderDiscovery(true),
      );
      refresh.disabled = state.loading;
      head.append(label, refresh);
      host.append(head);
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
      sourceNote(host);
    }
    function renderWander(host) {
      const pool = model.wanderPool(state.evidence, state.tag);
      if (status(host) || empty(host)) return;
      const head = node("div", "discovery-toolbar");
      head.append(
        node(
          "span",
          "muted",
          tr(
            state.source === "subscriptions"
              ? "discovery-wander-subscriptions"
              : "discovery-wander-source",
          ),
        ),
      );
      const label = node("label", "discovery-range", tr("discovery-topic"));
      const select = node("select", "");
      select.setAttribute("aria-label", tr("discovery-topic"));
      for (const tag of [
        "",
        ...new Set(state.evidence.flatMap((e) => e.tags)),
      ].sort((a, b) => a.localeCompare(b))) {
        const option = node("option", "", tag || tr("discovery-all-topics"));
        option.value = tag;
        select.append(option);
      }
      select.value = state.tag;
      select.addEventListener("change", () => {
        state.tag = select.value;
        state.current = null;
        state.context = false;
        draw();
      });
      label.append(select);
      head.append(label);
      host.append(head);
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
      const actions = node("div", "discovery-actions");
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
      stage.append(actions);
      if (state.context) {
        const details = node("div", "discovery-wander-context");
        state.evidence
          .filter((e) => relatedTo(current, e))
          .slice(0, 8)
          .forEach((e) => details.append(fragment(e)));
        stage.append(details);
      }
      if (pool.length === 1)
        stage.append(node("p", "muted", tr("discovery-single-record")));
      host.append(stage);
      sourceNote(host);
    }
    function renderInsights(host) {
      if (status(host) || empty(host)) return;
      const panel = node("section", "discovery-card discovery-config");
      panel.append(
        node("h3", "", tr("discovery-model-title")),
        node("p", "muted", tr("discovery-model-description")),
      );
      const setup = aiConfig?.get() || { endpoint: "", model: "", apiKey: "" };
      const configured = aiConfig?.ready() || false;
      const summary = node("div", "discovery-toolbar discovery-model-summary");
      summary.append(
        node(
          "span",
          "",
          configured
            ? tr("discovery-model-configured", { model: setup.model })
            : tr("ai-not-configured"),
        ),
        button(tr("settings-tab-ai"), () => ui.openAISettings?.()),
      );
      panel.append(summary);
      const fields = node("div", "discovery-config-fields");
      const invalidate = () => {
        clearAI();
        previewArea.replaceChildren();
        resultArea.replaceChildren();
        send.disabled = true;
        preview.disabled = !configured;
        message.textContent = "";
      };
      const selectEvidence = () =>
        state.evidence.filter(
          (e) =>
            config.days === 0 ||
            (+new Date(String(e.timestamp).replace(" ", "T")) >=
              +now() - config.days * 86400000 &&
              +new Date(String(e.timestamp).replace(" ", "T")) <= +now()),
        );
      const range = node("label", "", tr("discovery-time-range"));
      const select = node("select", "");
      select.id = "discovery-evidence-period";
      for (const days of [30, 90, 365, 0]) {
        const option = node(
          "option",
          "",
          days === 0
            ? tr("discovery-all-history")
            : tr("discovery-last-days", { days }),
        );
        option.value = String(days);
        select.append(option);
      }
      select.value = String(config.days);
      select.disabled = state.busy;
      select.addEventListener("change", () => {
        config.days = Number(select.value);
        invalidate();
        updatePeriodInfo();
      });
      range.append(select);
      fields.append(range);
      const periodInfo = node("p", "discovery-period-info muted");
      periodInfo.setAttribute("role", "status");
      function updatePeriodInfo() {
        const timestamps = state.evidence
          .map((e) => +new Date(String(e.timestamp).replace(" ", "T")))
          .filter(Number.isFinite);
        const latest = timestamps.length
          ? date(new Date(Math.max(...timestamps)).toISOString())
          : tr("discovery-date-unknown");
        periodInfo.textContent = tr("discovery-period-count", {
          count: ui.number(selectEvidence().length),
          total: ui.number(state.evidence.length),
          date: latest,
        });
      }
      updatePeriodInfo();
      panel.append(fields, periodInfo);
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
      const preview = button(tr("discovery-preview"), () => {
        clearAI();
        previewArea.replaceChildren();
        resultArea.replaceChildren();
        send.disabled = true;
        let stage = "config";
        try {
          state.destination = insights.validateEndpoint(setup.endpoint);
          if (!setup.model.trim()) throw Error("model");
          const selected = selectEvidence().map((e) => ({
            ...e,
            date: e.timestamp,
          }));
          if (!selected.length) {
            message.textContent = tr("discovery-no-period-evidence");
            return;
          }
          stage = "payload";
          state.payload = insights.buildPayload(selected, {
            language: root.ZoTracerL10n?.locale?.() || "en-US",
          });
          message.textContent = "";
          paintPreview();
          send.disabled = false;
        } catch {
          state.payload = null;
          message.textContent = tr(
            stage === "config"
              ? "discovery-preview-config-failed"
              : "discovery-preview-data-failed",
          );
        }
      });
      preview.id = "discovery-preview";
      preview.disabled = state.busy || !configured;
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
      controls.append(preview, send);
      panel.append(controls, message, previewArea);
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
      sourceNote(host);
    }
    function draw() {
      if (state.disposed || !views.includes(ui.view)) return;
      const host = ui.byId("discovery-" + ui.view);
      if (!host) return;
      host.replaceChildren();
      const sources = node("div", "discovery-source-controls");
      const label = node("label", "", tr("discovery-material-source"));
      const select = node("select", "");
      select.id = "discovery-source";
      for (const source of ["personal", "collaborative", "subscriptions"]) {
        const option = node("option", "", tr("discovery-source-" + source));
        option.value = source;
        select.append(option);
      }
      select.value = state.source;
      select.addEventListener("change", () => {
        state.source = select.value;
        state.sourceId = "";
        state.sourceQuery = "";
        ui.invalidateDiscovery();
      });
      label.append(select);
      sources.append(label);
      if (state.source !== "personal") {
        const options =
          state.source === "collaborative" ? state.groups : state.feeds;
        const sourceLabel = node(
          "label",
          "",
          tr(
            state.source === "collaborative"
              ? "discovery-group-library"
              : "discovery-feed-source",
          ),
        );
        const filter = node("select", "");
        filter.id = "discovery-source-id";
        function paintOptions() {
          filter.replaceChildren();
          const all = node(
            "option",
            "",
            tr(
              state.source === "collaborative"
                ? "discovery-all-groups"
                : "discovery-all-feeds",
            ),
          );
          all.value = "";
          filter.append(all);
          for (const item of options) {
            if (
              String(item.id) !== state.sourceId &&
              state.sourceQuery &&
              !item.name
                .toLocaleLowerCase()
                .includes(state.sourceQuery.toLocaleLowerCase())
            )
              continue;
            const option = node("option", "", item.name);
            option.value = String(item.id);
            filter.append(option);
          }
          filter.value = state.sourceId;
        }
        paintOptions();
        filter.addEventListener("change", () => {
          state.sourceId = filter.value;
          ui.invalidateDiscovery();
        });
        sourceLabel.append(filter);
        sources.append(sourceLabel);
        if (options.length > 8) {
          const searchLabel = node("label", "", tr("discovery-find-source"));
          const search = node("input", "");
          search.type = "search";
          search.value = state.sourceQuery;
          search.placeholder = tr("discovery-find-source");
          search.addEventListener("input", () => {
            state.sourceQuery = search.value;
            paintOptions();
          });
          searchLabel.append(search);
          sources.append(searchLabel);
        }
      }
      host.append(sources);
      if (state.source !== "personal")
        host.append(
          node(
            "p",
            "discovery-provenance-note",
            tr(
              state.source === "collaborative"
                ? "discovery-shared-material"
                : "discovery-title-only-material",
            ),
          ),
        );
      if (state.data?.issues?.length)
        host.append(node("p", "discovery-status", state.data.issues.join(" ")));
      if (ui.view === "rediscover") renderReview(host);
      else if (ui.view === "wander") renderWander(host);
      else renderInsights(host);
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
            selectedID = state.sourceId;
          const data =
            selectedSource === "subscriptions"
              ? await ui.manager.getDiscoverySubscriptions(
                  selectedID || undefined,
                )
              : await ui.manager.getDiscoveryEvidence({
                  source: selectedSource,
                  ...(selectedID ? { groupId: selectedID } : {}),
                });
          if (state.disposed || revision !== state.revision) return;
          if (selectedSource === "subscriptions") {
            state.feeds = data.sources || [];
            state.evidence = model.buildSubscriptionEvidence(data, {
              sourceId: selectedID,
            });
            const candidateCount = data.articles.filter(
              (a) =>
                !selectedID ||
                a.sourceIds.some((id) => String(id) === selectedID),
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
