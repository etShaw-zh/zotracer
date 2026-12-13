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
