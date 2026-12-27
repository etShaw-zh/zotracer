import aiClient from "./ai-client.mjs";
import insights from "./insights.mjs";
/* global Zotero */
import l10n from "./l10n.mjs";
const providers = Object.freeze([
  {
    id: "openai",
    name: "OpenAI",
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-5.4-mini",
    models: ["gpt-5.4-mini", "gpt-5.4"],
    docs: "https://developers.openai.com/api/docs/models/gpt-5.4-mini",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    endpoint: "https://api.deepseek.com/chat/completions",
    model: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-v4-pro"],
    docs: "https://api-docs.deepseek.com/",
  },
  {
    id: "qwen",
    name: "Qwen / 阿里云百炼",
    endpoint:
      "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    model: "qwen-plus",
    models: ["qwen-plus", "qwen-turbo", "qwen-max"],
    docs: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key",
  },
  {
    id: "kimi",
    name: "Kimi / 月之暗面",
    endpoint: "https://api.moonshot.cn/v1/chat/completions",
    model: "kimi-k3.1-pro",
    models: ["kimi-k3.1-pro", "kimi-k3.1-pro-highspeed", "kimi-k3"],
    docs: "https://platform.kimi.com/docs/get-api-key",
  },
  {
    id: "minimax",
    name: "MiniMax",
    endpoint: "https://api.minimax.cn/v1/chat/completions",
    model: "MiniMax-M3.1-Flash",
    models: ["MiniMax-M3.1-Flash"],
    docs: "https://platform.minimaxi.com/docs/guides/text-generation",
  },
  {
    id: "glm",
    name: "GLM / 智谱",
    endpoint: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    model: "glm-5.4",
    models: ["glm-5.4", "glm-5.3"],
    docs: "https://docs.bigmodel.cn/cn/guide/develop/http/introduction",
  },
  {
    id: "hunyuan",
    name: "Hunyuan Hy4 / 腾讯混元",
    endpoint: "https://tokenhub.tencentmaas.com/v1/chat/completions",
    model: "hy4",
    models: ["hy4", "hy4-flash", "hy3"],
    docs: "https://cloud.tencent.com/document/product/1823/130078",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    endpoint:
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    model: "gemini-4-hydrogen",
    models: ["gemini-4-hydrogen"],
    docs: "https://ai.google.dev/gemini-api/docs/openai",
  },
  {
    id: "local",
    name: "ai-provider-local",
    endpoint: "http://127.0.0.1:11434/v1/chat/completions",
    model: "",
    models: [],
  },
  {
    id: "custom",
    name: "ai-provider-custom",
    endpoint: "",
    model: "",
    models: [],
  },
]);
export function formatUsage(value, known, finished, format) {
  return (known < finished ? "≥ " : "") + format(value);
}
function createStore({
  read = () => null,
  write = () => {},
  validateEndpoint,
  readKey = async () => "",
  writeKey = async () => {},
} = {}) {
  const profiles = new Map(
    providers.map((p) => [p.id, { endpoint: p.endpoint, model: p.model }]),
  );
  const secrets = new Map(),
    listeners = new Set();
  let applied = null,
    provider = "openai",
    revision = 0,
    disposed = false;
  const validProfile = (input) => {
    if (!input || typeof input.model !== "string" || input.model.length > 200)
      return null;
    try {
      return {
        endpoint: validateEndpoint(input.endpoint),
        model: input.model.trim(),
      };
    } catch {
      return null;
    }
  };
  try {
    const saved = JSON.parse(read() || "null");
    if (saved) {
      for (const p of providers) {
        const profile = validProfile(saved.profiles?.[p.id]);
        if (profile) profiles.set(p.id, profile);
      }
      if (profiles.has(saved.provider)) {
        provider = saved.provider;
        const legacy = validProfile(saved);
        if (legacy) profiles.set(provider, legacy);
        const source = legacy || validProfile(saved.profiles?.[provider]);
        if (source?.model) applied = { provider, ...source };
      }
    }
  } catch {
    /* Keep defaults for unreadable metadata. */
  }
  const initial = { provider, ...profiles.get(provider) };
  const notify = () => {
    if (!disposed) listeners.forEach((fn) => fn());
  };
  const identity = (p = provider, endpoint = profiles.get(p).endpoint) => {
    try {
      return p + ":" + validateEndpoint(endpoint);
    } catch {
      return p + ":" + endpoint;
    }
  };
  const get = () => ({
    ...profiles.get(provider),
    provider,
    apiKey: secrets.get(identity())?.key || "",
  });
  async function loadKey() {
    const snapshot = get(),
      id = identity();
    if (secrets.has(id) || disposed) return;
    let endpoint;
    try {
      endpoint = validateEndpoint(snapshot.endpoint);
    } catch {
      return;
    }
    const key = await readKey(snapshot.provider, endpoint);
    if (disposed || identity() !== id) return;
    // A vault read may resolve after typing or even after a newer save.
    // Keep the draft intact and only fill in a missing comparison value.
    const staged = secrets.get(id);
    if (staged?.baseline !== undefined) return;
    const baseline = typeof key === "string" ? key : "";
    secrets.set(id, { key: staged?.key ?? baseline, baseline });
    notify();
  }
  return {
    get,
    loadKey,
    savedModel() {
      return applied
        ? { provider: applied.provider, model: applied.model }
        : null;
    },
    hasChanges() {
      const previous = applied || initial;
      const profile = profiles.get(provider);
      const secret = secrets.get(identity());
      return (
        provider !== previous.provider ||
        profile.model.trim() !== previous.model ||
        identity() !== identity(previous.provider, previous.endpoint) ||
        secret?.key !== secret?.baseline ||
        (!applied && !!secret?.key)
      );
    },
    update(patch) {
      revision++;
      const profile = { ...profiles.get(provider) };
      for (const k of ["endpoint", "model"])
        if (typeof patch[k] === "string")
          profile[k] = patch[k].slice(0, k === "model" ? 200 : 2000);
      profiles.set(provider, profile);
      if (typeof patch.apiKey === "string")
        secrets.set(identity(), {
          key: patch.apiKey.slice(0, 4096),
          baseline: secrets.get(identity())?.baseline,
        });
      notify();
    },
    async selectProvider(id) {
      if (!profiles.has(id) || disposed) return;
      revision++;
      provider = id;
      notify();
      await loadKey();
    },
    async save() {
      if (disposed) throw Error("Settings closed");
      const token = revision,
        id = identity();
      const current = () =>
        !disposed && revision === token && identity() === id;
      await loadKey();
      if (!current() || !secrets.has(id))
        throw Error("Settings changed during save");
      const snapshot = get();
      const endpoint = validateEndpoint(snapshot.endpoint);
      if (!snapshot.model.trim()) throw Error("Missing model");
      await writeKey(snapshot.provider, endpoint, snapshot.apiKey);
      if (!current()) throw Error("Settings changed during save");
      const saved = {};
      for (const [id, p] of profiles) {
        const profile = validProfile(p);
        if (profile) saved[id] = profile;
      }
      write(
        JSON.stringify({
          version: 2,
          provider: snapshot.provider,
          profiles: saved,
        }),
      );
      applied = { provider, ...saved[provider] };
      secrets.get(id).baseline = snapshot.apiKey;
    },
    ready() {
      try {
        const value = get();
        const endpoint = validateEndpoint(value.endpoint);
        return (
          !!value.model.trim() &&
          (!!value.apiKey.trim() || endpoint.startsWith("http://"))
        );
      } catch {
        return false;
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      disposed = true;
      revision++;
      secrets.clear();
      listeners.clear();
    },
  };
}
function attach(ui, zotero, win) {
  const tr = (id, args) => l10n?.t(id, args) || id;
  const pref = "extensions.zotero.zotracer.dashboard.aiConfiguration";
  const client = aiClient;
  const getManager = () =>
    ui.manager || zotero.ZoTracer.DatabaseManager.getInstance();
  const store = createStore({
    read: () => zotero.Prefs.get(pref, true),
    write: (v) => zotero.Prefs.set(pref, v, true),
    validateEndpoint: insights.validateEndpoint,
    readKey: (p, e) => getManager().getAIKey(p, e),
    writeKey: (p, e, k) => getManager().saveAIKey(p, e, k),
    ...zotero.ZoTracer?.ResearchNavigation?.aiSession,
  });
  ui.aiConfig = store;
  const state = {
    disposed: false,
    parent: null,
    revision: 0,
    models: new Map(),
    loading: false,
    saving: false,
    error: "",
    usage: null,
    usageLoading: false,
    usageError: false,
    titles: { running: false, key: "", args: {} },
  };
  const identity = (v) => v.provider + ":" + v.endpoint;
  const node = (tag, cls, text) => ui.node(tag, cls, text);
  const button = (text, action, id) => {
    const b = node("button", "settings-button", text);
    b.type = "button";
    if (id) b.id = id;
    b.addEventListener("click", action);
    return b;
  };
  const folds = new Map();
  const disclosure = (label, id, defaultOpen = false) => {
    const details = node("details", "settings-details");
    details.id = id;
    details.open = folds.has(id) ? folds.get(id) : defaultOpen;
    const summary = node("summary", "", tr(label));
    if (ui.icon) summary.append(ui.icon("chevron"));
    details.append(summary);
    details.addEventListener("toggle", () => {
      if (details.isConnected !== false) folds.set(id, details.open);
    });
    return details;
  };
  const compactButton = (element, label, icon) => {
    element.className = "settings-icon-button";
    element.textContent = "";
    element.setAttribute("aria-label", tr(label));
    element.title = tr(label);
    if (ui.icon) element.append(ui.icon(icon));
    return element;
  };
  const format = (v) => (ui.number ? ui.number(v) : String(v));
  const canFetch = (v) => {
    try {
      const endpoint = insights.validateEndpoint(v.endpoint);
      return !!v.apiKey.trim() || endpoint.startsWith("http://");
    } catch {
      return false;
    }
  };
  const repaint = () => {
    if (
      !state.disposed &&
      ui.view === "settings" &&
      state.parent?.isConnected !== false
    )
      ui.renderAISettings(state.parent);
  };
  function paintTitleGeneration() {
    if (state.disposed) return;
    const run = state.parent?.querySelector?.(
      "#settings-annotation-titles-run",
    );
    if (run) run.disabled = state.titles.running;
    const progress = state.parent?.querySelector?.("#ai-title-progress");
    if (progress) {
      const { done, total } = state.titles.args;
      progress.hidden = !state.titles.running || !(total > 0);
      if (!progress.hidden) {
        progress.max = total;
        progress.value = done;
      }
    }
    const message = state.parent?.querySelector?.(
      "#settings-annotation-titles-result",
    );
    if (message) {
      message.className = ["failed", "error", "configuration"].includes(
        state.titles.key,
      )
        ? "settings-status ai-warning"
        : "settings-status";
      message.textContent = state.titles.key
        ? tr(
            "settings-annotation-titles-" + state.titles.key,
            state.titles.args,
          ) +
          (state.titles.reason
            ? " " + generationReason(state.titles.reason)
            : "")
        : "";
    }
  }
  function generationReason(reason) {
    if (!reason) return "";
    const kind =
      reason === "output_limit"
        ? "output"
        : ["invalid_response", "missing_titles"].includes(reason)
          ? "response"
          : reason === "content_changed"
            ? "changed"
            : /^http_\d{3}$/.test(reason)
              ? "http"
              : "connection";
    return tr("settings-annotation-titles-reason-" + kind, {
      code: reason.slice(5),
    });
  }
  async function generateTitlesNow() {
    if (state.titles.running) return;
    state.titles = { running: true, key: "preparing", args: {} };
    paintTitleGeneration();
    try {
      const navigation = zotero.ZoTracer?.ResearchNavigation;
      if (!navigation?.generateNow) throw Error("Navigation unavailable");
      const result = await navigation.generateNow(
        zotero.getMainWindow(),
        (progress) => {
          state.titles.key = "progress";
          state.titles.args = progress;
          paintTitleGeneration();
        },
      );
      state.titles.key = ["configuration", "busy", "empty"].includes(
        result.status,
      )
        ? result.status
        : result.failed || result.status !== "complete"
          ? "failed"
          : "complete";
      state.titles.args = { count: result.generated, failed: result.failed };
      state.titles.reason = result.reason;
    } catch {
      state.titles.key = "error";
      state.titles.args = {};
    } finally {
      state.titles.running = false;
      paintTitleGeneration();
      if (["complete", "failed"].includes(state.titles.key)) void loadUsage();
    }
  }
  async function loadUsage() {
    if (state.usageLoading || state.disposed) return;
    state.usageLoading = true;
    try {
      state.usage = await getManager().getAIUsage();
      state.usageError = false;
    } catch {
      state.usageError = true;
    } finally {
      state.usageLoading = false;
      repaint();
    }
  }
  ui.aiRequest = function (method, url, options) {
    const value = store.get();
    const kind = method === "GET" ? "models" : "generation";
    const request = client.createTrackedRequest(
      (...args) => zotero.HTTP.request(...args),
      (event) => getManager().recordAIUsage(event),
      {
        provider: value.provider,
        endpoint: insights.validateEndpoint(value.endpoint),
        model: kind === "models" ? "(models)" : value.model,
        kind,
      },
    );
    return request(method, url, options).finally(() => {
      state.usage = null;
    });
  };
  win.addEventListener?.(
    "unload",
    () => {
      state.disposed = true;
      state.revision++;
      state.parent = null;
      state.models.clear();
      store.dispose();
    },
    { once: true },
  );
  void store.loadKey().then(repaint, () => {
    state.error = "ai-key-load-failed";
    repaint();
  });
  function providerName(id) {
    const name = providers.find((p) => p.id === id)?.name;
    return name?.startsWith("ai-") ? tr(name) : name || id;
  }
  function renderUsage(parent) {
    const card = node("section", "settings-card ai-usage-card");
    const usageHeading = node("div", "settings-usage-heading");
    usageHeading.append(
      node("h3", "settings-section-heading", tr("ai-usage-title")),
      node("span", "ai-usage-period", tr("ai-usage-cumulative")),
    );
    card.append(usageHeading);
    const usageDetails = disclosure("ai-usage-details", "ai-usage-details");
    usageDetails.append(
      node("p", "settings-description", tr("ai-usage-description")),
    );
    const rows = state.usage?.rows || [],
      generation = rows.filter((r) => r.kind === "generation");
    const sum = (key) => generation.reduce((n, r) => n + (r[key] || 0), 0);
    const stats = node("div", "ai-usage-summary");
    const completed = sum("succeeded") + sum("failed");
    const rate = completed
      ? new Intl.NumberFormat(l10n.locale(), {
          style: "percent",
          maximumFractionDigits: 1,
        }).format(sum("succeeded") / completed)
      : "—";
    const known = sum("knownTotal");
    const tokens = sum("totalTokens");
    const exact = known
      ? formatUsage(tokens, known, completed, format)
      : sum("calls")
        ? tr("ai-usage-unknown")
        : "0";
    let short = exact;
    if (known && tokens >= 10000) {
      const partial = known < completed;
      const compact = new Intl.NumberFormat(l10n.locale(), {
        notation: "compact",
        maximumFractionDigits: 1,
        roundingMode: partial ? "trunc" : "halfExpand",
      });
      // A lower bound must never be rounded upward on older Gecko versions.
      if (!partial || compact.resolvedOptions().roundingMode === "trunc")
        short = formatUsage(tokens, known, completed, compact.format);
    }
    for (const [id, value, hint] of [
      ["ai-usage-calls", format(sum("calls"))],
      ["ai-usage-rate", rate, tr("ai-usage-rate-note")],
      ["ai-usage-failed", format(sum("failed"))],
      ["ai-usage-total", short, exact],
    ]) {
      const item = node("div", "");
      const amount = node(
        "strong",
        id === "ai-usage-failed" && sum("failed") ? "ai-warning" : "",
        state.usage ? value : "—",
      );
      amount.id = id;
      if (hint && state.usage) {
        amount.title = hint;
        amount.setAttribute(
          "aria-label",
          id === "ai-usage-total" ? exact : value + " · " + hint,
        );
      }
      item.append(node("span", "settings-description", tr(id)), amount);
      stats.append(item);
    }
    card.append(stats);
    if (state.usageError)
      card.append(node("p", "settings-status", tr("ai-usage-failed-load")));
    const refresh = button(tr("ai-usage-refresh"), () => void loadUsage());
    refresh.disabled = state.usageLoading;
    compactButton(refresh, "ai-usage-refresh", "refresh");
    usageHeading.append(refresh);
    if (generation.length) {
      const wrap = node("div", "ai-usage-table");
      const table = node("table", "");
      const head = node("thead", "");
      const header = node("tr", "");
      for (const label of [
        "ai-provider",
        "ai-model",
        "ai-usage-calls",
        "ai-usage-failed",
        "ai-usage-input",
        "ai-usage-output",
        "ai-usage-total",
      ])
        header.append(node("th", "", tr(label)));
      head.append(header);
      table.append(head);
      const body = node("tbody", "");
      for (const row of generation) {
        const line = node("tr", "");
        const token = (field, known) =>
          row[known]
            ? formatUsage(
                row[field],
                row[known],
                row.succeeded + row.failed,
                format,
              )
            : tr("ai-usage-unknown");
        const providerCell = node("td", "", providerName(row.provider));
        providerCell.append(node("small", "ai-usage-endpoint", row.endpoint));
        line.append(
          providerCell,
          node("td", "", row.model),
          node("td", "", format(row.calls)),
          node("td", row.failed ? "ai-warning" : "", format(row.failed || 0)),
        );
        for (const text of [
          token("inputTokens", "knownInput"),
          token("outputTokens", "knownOutput"),
          token("totalTokens", "knownTotal"),
        ])
          line.append(node("td", "", text));
        body.append(line);
      }
      table.append(body);
      wrap.append(table);
      usageDetails.append(wrap);
    }
    usageDetails.append(
      node(
        "p",
        "settings-description",
        tr("ai-model-list-calls", {
          count: format(
            rows
              .filter((r) => r.kind === "models")
              .reduce((n, r) => n + r.calls, 0),
          ),
        }),
      ),
    );
    card.append(usageDetails);
    parent.append(card);
  }
  ui.renderAISettings = function (parent) {
    const scrollTop = parent.scrollTop || 0;
    const focused = win.document?.activeElement;
    const activeID = focused && parent.contains?.(focused) ? focused.id : "";
    state.parent = parent;
    parent.replaceChildren();
    const value = store.get(),
      provider = providers.find((p) => p.id === value.provider);
    const card = node("section", "settings-card ai-settings-card");
    const heading = node("div", "ai-config-heading");
    const saved = store.savedModel();
    const active = node(
      "span",
      "ai-active-model",
      saved
        ? [
            tr("ai-active-model"),
            providerName(saved.provider),
            saved.model,
          ].join(" · ")
        : tr("ai-no-model"),
    );
    active.id = "ai-active-model";
    heading.append(
      node("h3", "settings-section-heading", tr("ai-settings-title")),
      active,
    );
    card.append(heading);
    const connection = disclosure(
      "ai-connection-options",
      "ai-connection-options",
      ["custom", "local"].includes(value.provider),
    );
    const fields = node("div", "ai-settings-fields"),
      status = node("p", "settings-status");
    status.id = "ai-save-status";
    status.setAttribute("role", "status");
    if (state.saving) status.textContent = tr("ai-saving");
    else if (state.error) {
      status.textContent = tr(state.error);
      status.className += " ai-warning";
    }
    const pending = node("span", "ai-warning", tr("radar-unsaved"));
    pending.id = "ai-unsaved";
    pending.setAttribute("role", "status");
    const syncDraft = () => {
      const dirty = store.hasChanges();
      pending.hidden = !dirty || state.saving;
      save.disabled = !dirty || state.saving;
    };
    const edit = (patch) => {
      state.error = "";
      status.textContent = "";
      store.update(patch);
      syncDraft();
    };
    function field(id, labelId = id) {
      const row = node("div", "ai-field");
      const label = node("label", "", tr(labelId));
      label.setAttribute("for", id);
      row.append(label);
      return row;
    }
    const providerLabel = field("ai-provider"),
      select = node("select", "settings-select");
    select.id = "ai-provider";
    for (const p of providers) {
      const option = node("option", "", providerName(p.id));
      option.value = p.id;
      select.append(option);
    }
    select.value = value.provider;
    select.addEventListener("change", async () => {
      state.revision++;
      state.loading = false;
      state.error = "";
      try {
        const pending = store.selectProvider(select.value);
        ui.renderAISettings(parent);
        await pending;
      } catch {
        state.error = "ai-key-load-failed";
      }
      repaint();
    });
    providerLabel.append(select);
    fields.append(providerLabel);
    let fetchModels, modelSelect, manual;
    const refreshAvailability = () => {
      const enabled = canFetch(store.get());
      if (fetchModels) fetchModels.disabled = !enabled || state.loading;
      if (modelSelect) modelSelect.disabled = !enabled;
      if (manual) manual.disabled = !enabled;
    };
    for (const [key, id, type] of [
      ["endpoint", "ai-endpoint", "url"],
      ["apiKey", "ai-api-key", "password"],
    ]) {
      const label = field(id),
        input = node("input", "settings-input");
      input.id = id;
      input.type = type;
      input.value = value[key];
      input.autocomplete = "off";
      input.placeholder =
        key === "apiKey"
          ? tr("ai-key-placeholder")
          : "https://…/v1/chat/completions";
      input.addEventListener("input", () => {
        state.revision++;
        state.loading = false;
        edit({ [key]: input.value });
        if (key === "endpoint") {
          const secret = parent.querySelector?.("#ai-api-key");
          if (secret) secret.value = store.get().apiKey;
        }
        refreshAvailability();
      });
      if (key === "endpoint")
        input.addEventListener("change", async () => {
          try {
            await store.loadKey();
          } catch {
            state.error = "ai-key-load-failed";
          }
          repaint();
        });
      label.append(input);
      if (key === "apiKey") {
        const reveal = button(
          "",
          () => {
            input.type = input.type === "password" ? "text" : "password";
            reveal.setAttribute("aria-pressed", String(input.type === "text"));
          },
          "ai-key-visibility",
        );
        compactButton(reveal, "ai-key-visibility", "eye");
        reveal.setAttribute("aria-pressed", "false");
        label.append(reveal);
      }
      if (key === "endpoint") connection.append(label);
      else fields.append(label);
    }
    const modelLabel = field("ai-model-select", "ai-model");
    modelSelect = node("select", "settings-select");
    modelSelect.id = "ai-model-select";
    const cached = state.models.get(identity(value));
    const available =
      cached?.key === value.apiKey ? cached.models : provider.models;
    for (const name of [
      ...new Set([...(value.model ? [value.model] : []), ...available]),
    ]) {
      const option = node("option", "", name);
      option.value = name;
      modelSelect.append(option);
    }
    const custom = node("option", "", tr("ai-model-manual"));
    custom.value = "__custom__";
    modelSelect.append(custom);
    modelSelect.value = value.model || "__custom__";
    manual = node("input", "settings-input");
    manual.id = "ai-model";
    manual.setAttribute("aria-label", tr("ai-model"));
    manual.value = value.model;
    manual.hidden = modelSelect.value !== "__custom__";
    manual.placeholder = tr("discovery-model-placeholder");
    modelSelect.addEventListener("change", () => {
      manual.hidden = modelSelect.value !== "__custom__";
      if (!manual.hidden) {
        edit({ model: "" });
        manual.value = "";
        manual.focus?.();
      } else {
        edit({ model: modelSelect.value });
        manual.value = modelSelect.value;
      }
    });
    manual.addEventListener("input", () => edit({ model: manual.value }));
    fetchModels = button(
      state.loading ? tr("ai-models-loading") : tr("ai-models-fetch"),
      async () => {
        const snapshot = store.get(),
          token = ++state.revision;
        state.loading = true;
        state.error = "";
        ui.renderAISettings(parent);
        try {
          const models = await client.listModels({
            request: (...args) => ui.aiRequest(...args),
            endpoint: snapshot.endpoint,
            apiKey: snapshot.apiKey,
          });
          if (state.disposed || token !== state.revision) return;
          state.models.set(identity(snapshot), {
            key: snapshot.apiKey,
            models,
          });
        } catch {
          if (!state.disposed && token === state.revision)
            state.error = "ai-models-failed";
        } finally {
          if (!state.disposed && token === state.revision) {
            state.loading = false;
            repaint();
          }
        }
      },
      "ai-fetch-models",
    );
    if (ui.icon) fetchModels.append(ui.icon("refresh"));
    modelLabel.append(modelSelect, manual, fetchModels);
    fields.append(modelLabel);
    refreshAvailability();
    const help = disclosure("settings-more-info", "ai-settings-help");
    for (const id of ["ai-key-persistent", "ai-models-help"])
      help.append(node("p", "settings-description", tr(id)));
    card.append(fields, connection, help);
    if (value.provider === "qwen")
      connection.append(
        node("p", "settings-description", tr("ai-qwen-region")),
      );
    const actions = node("div", "settings-row");
    const save = button(
      tr("ai-save"),
      async () => {
        if (state.saving || !store.hasChanges()) return;
        state.saving = true;
        syncDraft();
        status.className = "settings-status";
        status.textContent = tr("ai-saving");
        try {
          await store.save();
          state.error = "";
        } catch {
          state.error = "ai-save-failed";
        } finally {
          state.saving = false;
          repaint();
          if (!state.error && !store.hasChanges()) {
            const message = state.parent?.querySelector?.("#ai-save-status");
            if (message) message.textContent = tr("ai-saved");
          }
        }
      },
      "ai-save",
    );
    syncDraft();
    if (ui.icon) save.append(ui.icon("check"));
    actions.append(pending, status, save);
    if (provider.docs)
      actions.append(
        button(tr("ai-provider-docs"), () => zotero.launchURL(provider.docs)),
      );
    actions.className += " ai-config-actions";
    card.append(actions);
    parent.append(card);
    const automatic = node("section", "settings-setting");
    const label = node("div", "settings-setting-label");
    const title = node("h3", "", tr("settings-annotation-titles"));
    title.id = "settings-annotation-titles-label";
    const note = node(
      "span",
      "settings-setting-note",
      tr("settings-annotation-titles-note"),
    );
    note.id = "settings-annotation-titles-description";
    label.append(title, note);
    const controls = node("div", "settings-setting-controls"),
      toggleLabel = node("label", "settings-switch"),
      toggle = node("input", "");
    const pref = "extensions.zotero.zotracer.dashboard.autoAnnotationTitles";
    toggle.id = "settings-annotation-titles";
    toggle.type = "checkbox";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-labelledby", title.id);
    toggle.setAttribute("aria-describedby", note.id);
    toggle.checked = zotero.Prefs.get(pref, true) !== false;
    const message = node("span", "settings-status");
    message.setAttribute("role", "status");
    toggle.addEventListener("change", () => {
      try {
        zotero.Prefs.set(pref, toggle.checked, true);
        message.textContent = "";
      } catch {
        toggle.checked = !toggle.checked;
        message.textContent = tr("settings-updates-failed");
      }
    });
    toggleLabel.append(toggle);
    const run = button(
      tr("settings-annotation-titles-run"),
      generateTitlesNow,
      "settings-annotation-titles-run",
    );
    const result = node("span", "settings-status");
    result.id = "settings-annotation-titles-result";
    result.setAttribute("role", "status");
    const manualTitles = node("div", "ai-title-manual");
    const scope = node(
      "span",
      "settings-setting-note",
      tr("settings-annotation-titles-run-note"),
    );
    scope.id = "ai-title-scope";
    const progress = node("progress", "");
    progress.id = "ai-title-progress";
    progress.setAttribute("aria-labelledby", "settings-annotation-titles-run");
    run.setAttribute("aria-describedby", scope.id);
    run.title = scope.textContent;
    manualTitles.append(scope, run, progress, result);
    controls.append(toggleLabel, message);
    automatic.className += " ai-titles";
    automatic.append(label, controls, manualTitles);
    parent.append(automatic);
    paintTitleGeneration();
    renderUsage(parent);
    if (!state.usage && !state.usageLoading && !state.usageError)
      void loadUsage();
    parent.scrollTop = scrollTop;
    if (activeID)
      parent.querySelector?.("#" + activeID)?.focus?.({ preventScroll: true });
  };
}

const api = { providers, createStore, attach };
export { providers, createStore, attach };
export default api;
