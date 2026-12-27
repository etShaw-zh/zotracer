const { test, before } = require("node:test");
let api;
before(async () => {
  api = (await import("../src/dashboard/ai-config.mjs")).default;
});
const assert = require("node:assert/strict");
class El {
  constructor(tag, text = "") {
    this.tag = tag;
    this.textContent = text;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.isConnected = true;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  addEventListener(k, f) {
    this.listeners[k] = f;
  }
  setAttribute(k, v) {
    this.attributes[k] = v;
  }
  all() {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  querySelector(s) {
    return this.all().find((n) => n.id === s.slice(1));
  }
  focus() {}
}
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
test("key entry enables models, saves via vault, preserves switching and tracks explicit model listing", async () => {
  {
    const host = new El("section"),
      prefs = new Map(),
      vault = new Map(),
      events = [],
      requests = [];
    const manager = {
      getAIKey: async (p, e) => vault.get(p + e) || "",
      saveAIKey: async (p, e, k) => vault.set(p + e, k),
      getAIUsage: async () => ({ rows: [] }),
      recordAIUsage: async (e) => events.push(e),
    };
    const ui = {
      view: "settings",
      manager,
      number: String,
      node: (tag, cls, text) =>
        Object.assign(new El(tag, text), { className: cls }),
    };
    let generated = 0;
    const zotero = {
      getMainWindow: () => ({ id: "main" }),
      ZoTracer: {
        ResearchNavigation: {
          generateNow: async (win, onProgress) => {
            generated++;
            assert.equal(win.id, "main");
            onProgress({ done: 2, total: 2, generated: 2 });
            return { status: "complete", generated: 2, total: 2, failed: 0 };
          },
        },
      },
      Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
      HTTP: {
        request: async (...args) => {
          requests.push(args);
          return { status: 200, response: { data: [{ id: "account-model" }] } };
        },
      },
    };
    api.attach(ui, zotero, { addEventListener() {} });
    ui.renderAISettings(host);
    await flush();
    const find = (id) => host.querySelector("#" + id);
    const automatic = find("settings-annotation-titles");
    assert.ok(automatic);
    assert.equal(automatic.checked, true);
    automatic.checked = false;
    automatic.listeners.change();
    assert.equal(
      prefs.get("extensions.zotero.zotracer.dashboard.autoAnnotationTitles"),
      false,
    );
    ui.renderAISettings(host);
    assert.equal(find("settings-annotation-titles").checked, false);
    prefs.delete("extensions.zotero.zotracer.dashboard.autoAnnotationTitles");
    await find("settings-annotation-titles-run").listeners.click();
    assert.equal(generated, 1);
    assert.equal(find("settings-annotation-titles-run").disabled, false);
    assert.match(find("settings-annotation-titles-result").textContent, /2/);
    assert.equal(requests.length, 0);
    assert.ok(find("ai-connection-options"));
    assert.equal(find("ai-connection-options").open, false);
    find("ai-key-visibility").listeners.click();
    assert.equal(find("ai-api-key").type, "text");
    find("ai-key-visibility").listeners.click();
    assert.equal(find("ai-api-key").type, "password");
    assert.equal(find("ai-model-select").disabled, true);
    find("ai-api-key").value = "secret";
    find("ai-api-key").listeners.input();
    assert.equal(find("ai-model-select").disabled, false);
    await find("ai-fetch-models").listeners.click();
    await flush();
    assert.ok(
      find("ai-model-select").children.some((o) => o.value === "account-model"),
    );
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, "models");
    assert.equal(requests[0][0], "GET");
    find("ai-model-select").value = "account-model";
    find("ai-model-select").listeners.change();
    await find("ai-save").listeners.click();
    assert.ok([...prefs.values()].every((v) => !v.includes("secret")));
    find("ai-provider").value = "deepseek";
    await find("ai-provider").listeners.change();
    find("ai-provider").value = "openai";
    await find("ai-provider").listeners.change();
    assert.equal(find("ai-api-key").value, "secret");
    assert.equal(find("ai-model-select").value, "account-model");
  }
});
test("partial token counts show a lower bound, complete and zero totals stay exact", async () => {
  const { formatUsage } = await import("../src/dashboard/ai-config.mjs");
  assert.equal(formatUsage(573, 1, 31, String), "≥ 573");
  assert.equal(formatUsage(573, 31, 31, String), "573");
  assert.equal(formatUsage(0, 1, 1, String), "0");
});

async function renderAI({ rows = [], generateNow } = {}) {
  const host = new El("section"),
    prefs = new Map();
  const ui = {
    view: "settings",
    manager: {
      getAIUsage: async () => ({ rows }),
      getAIKey: async () => "",
      saveAIKey: async () => {},
    },
    number: (v) => v.toLocaleString("en-US"),
    node: (tag, cls, text) =>
      Object.assign(new El(tag, text), { className: cls }),
  };
  const zotero = {
    getMainWindow: () => ({}),
    ZoTracer: { ResearchNavigation: { generateNow } },
    Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
  };
  api.attach(ui, zotero, { addEventListener() {} });
  ui.renderAISettings(host);
  await flush();
  const find = (id) => host.querySelector("#" + id);
  return { ui, host, find };
}

test("model edits change only the draft, clear old success and preserve the saved choice across renders", async () => {
  const { ui, host, find } = await renderAI();
  assert.equal(find("ai-save").disabled, true);
  assert.ok(find("ai-fetch-models").textContent);
  assert.equal(find("ai-unsaved").hidden, true);
  find("ai-api-key").value = "secret";
  find("ai-api-key").listeners.input();
  assert.equal(find("ai-save").disabled, false);
  assert.equal(find("ai-unsaved").hidden, false);
  await find("ai-save").listeners.click();
  assert.equal(find("ai-save").disabled, true);
  assert.ok(find("ai-save-status").textContent);
  const saved = find("ai-active-model").textContent;
  assert.match(saved, /OpenAI/);
  assert.ok(saved.includes(ui.aiConfig.get().model));
  assert.doesNotMatch(saved, /secret/);
  find("ai-model-select").value = "other";
  find("ai-model-select").listeners.change();
  assert.equal(find("ai-save-status").textContent, "");
  assert.equal(find("ai-unsaved").hidden, false);
  assert.equal(find("ai-active-model").textContent, saved);
  ui.renderAISettings(host);
  assert.equal(find("ai-unsaved").hidden, false);
  assert.equal(find("ai-active-model").textContent, saved);
  assert.equal(find("ai-save").disabled, false);
  find("ai-model-select").value = ui.aiConfig.savedModel().model;
  find("ai-model-select").listeners.change();
  assert.equal(find("ai-save").disabled, true);
  assert.equal(find("ai-unsaved").hidden, true);
});

test("generation usage counts only settled requests for success, keeps exact lower bounds and exposes failures per model", async () => {
  const { find, host } = await renderAI({
    rows: [
      {
        kind: "generation",
        provider: "openai",
        model: "o",
        endpoint: "endpoint",
        calls: 8,
        succeeded: 3,
        failed: 1,
        knownTotal: 3,
        totalTokens: 299260,
      },
      {
        kind: "generation",
        provider: "local",
        model: "l",
        endpoint: "endpoint",
        calls: 1,
        succeeded: 1,
        failed: 0,
        knownTotal: 1,
        totalTokens: 15,
      },
      { kind: "models", calls: 20, failed: 10 },
    ],
  });
  assert.equal(find("ai-usage-calls").textContent, "9");
  assert.equal(find("ai-usage-rate").textContent, "80%");
  assert.equal(find("ai-usage-failed").textContent, "1");
  const total = find("ai-usage-total");
  assert.equal(total.title, "≥ 299,275");
  assert.match(total.textContent, /^≥ 299\.2K$/);
  const rows = host.all().find((n) => n.tag === "tbody").children;
  assert.deepEqual(
    rows.map((n) => n.children[3].textContent),
    ["1", "0"],
  );
  const pending = await renderAI({
    rows: [{ kind: "generation", calls: 1, succeeded: 0, failed: 0 }],
  });
  assert.equal(pending.find("ai-usage-rate").textContent, "—");
  assert.notEqual(pending.find("ai-usage-total").textContent, "0");
});

test("manual title generation shows real progress and partial completion without claiming a skipped count", async () => {
  const done = Promise.withResolvers();
  const { find } = await renderAI({
    generateNow: (_, onProgress) => {
      onProgress({ total: 8, done: 4, generated: 3 });
      return done.promise;
    },
  });
  const run = find("settings-annotation-titles-run");
  const task = run.listeners.click();
  assert.equal(run.disabled, true);
  const progress = find("ai-title-progress");
  assert.equal(progress.hidden, false);
  assert.equal(progress.max, 8);
  assert.equal(progress.value, 4);
  done.resolve({ status: "failed", total: 8, generated: 5, failed: 3 });
  await task;
  assert.equal(find("ai-title-progress").hidden, true);
  assert.match(find("settings-annotation-titles-result").textContent, /5.*3/);
  assert.equal(find("settings-annotation-titles-run").disabled, false);
});
