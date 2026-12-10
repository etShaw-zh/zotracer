const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let insights;
let api;
before(async () => {
  insights = (await import("../src/dashboard/insights.mjs")).default;
  api = (await import("../src/dashboard/ai-config.mjs")).default;
});
function setup() {
  let saved = "";
  const vault = new Map();
  const options = {
    read: () => saved,
    write: (v) => (saved = v),
    validateEndpoint: insights.validateEndpoint,
    readKey: async (p, e) => vault.get(p + e) || "",
    writeKey: async (p, e, k) => vault.set(p + e, k),
  };
  return {
    store: api.createStore(options),
    vault,
    options,
    get saved() {
      return saved;
    },
  };
}
test("domestic presets stay OpenAI-compatible and expose a default model", () => {
  const expected = {
    kimi: {
      endpoint: "https://api.moonshot.cn/v1/chat/completions",
      model: "kimi-k3.1-pro",
    },
    minimax: {
      endpoint: "https://api.minimax.cn/v1/chat/completions",
      model: "MiniMax-M3.1-Flash",
    },
    glm: {
      endpoint: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
      model: "glm-5.4",
    },
    hunyuan: {
      endpoint: "https://tokenhub.tencentmaas.com/v1/chat/completions",
      model: "hy4",
    },
  };
  for (const [id, want] of Object.entries(expected)) {
    const provider = api.providers.find((p) => p.id === id);
    assert.ok(provider, id);
    assert.equal(provider.endpoint, want.endpoint);
    assert.equal(provider.model, want.model);
    assert.ok(provider.models.includes(provider.model), id);
    assert.match(provider.docs, /^https:\/\//);
  }
});

test("saved and staged provider keys survive switching without entering preference JSON", async () => {
  const f = setup();
  f.store.update({ apiKey: "openai-secret" });
  await f.store.save();
  await f.store.selectProvider("deepseek");
  f.store.update({ apiKey: "deepseek-secret" });
  await f.store.save();
  await f.store.selectProvider("openai");
  assert.equal(f.store.get().apiKey, "openai-secret");
  await f.store.selectProvider("deepseek");
  assert.equal(f.store.get().apiKey, "deepseek-secret");
  assert.ok(!f.saved.includes("secret"));
  const reopened = api.createStore(f.options);
  await reopened.loadKey();
  assert.equal(reopened.get().apiKey, "deepseek-secret");
});
test("changing destinations isolates credentials and restoring an old endpoint recovers its key", async () => {
  const f = setup();
  const endpoint = f.store.get().endpoint;
  f.store.update({ apiKey: "original" });
  await f.store.save();
  f.store.update({ endpoint: "https://proxy.test/v1" });
  await f.store.loadKey();
  assert.equal(f.store.get().apiKey, "");
  f.store.update({ endpoint });
  await f.store.loadKey();
  assert.equal(f.store.get().apiKey, "original");
});
test("late vault reads cannot overwrite keys entered meanwhile or another provider", async () => {
  let resolve;
  const store = api.createStore({
    validateEndpoint: insights.validateEndpoint,
    readKey: () => new Promise((r) => (resolve = r)),
  });
  const pending = store.loadKey();
  store.update({ apiKey: "typed-new" });
  resolve("old-vault-key");
  await pending;
  assert.equal(store.get().apiKey, "typed-new");
});
test("profiles restore editable models and notify preview invalidation", async () => {
  const f = setup();
  let count = 0;
  f.store.subscribe(() => count++);
  await f.store.selectProvider("qwen");
  f.store.update({ model: "qwen-custom" });
  await f.store.save();
  await f.store.selectProvider("local");
  await f.store.selectProvider("qwen");
  assert.equal(f.store.get().model, "qwen-custom");
  assert.ok(count > 2);
  const restored = api.createStore(f.options);
  assert.equal(restored.get().model, "qwen-custom");
});
test("vault errors are visible and invalid persisted destinations are ignored", async () => {
  const store = api.createStore({
    validateEndpoint: insights.validateEndpoint,
    writeKey: async () => {
      throw Error("vault locked");
    },
  });
  store.update({ apiKey: "secret" });
  await assert.rejects(store.save());
  const bad = api.createStore({
    read: () =>
      JSON.stringify({
        provider: "custom",
        endpoint: "https://u:secret@bad.test/v1",
        model: "x",
        apiKey: "secret",
      }),
    validateEndpoint: insights.validateEndpoint,
  });
  assert.ok(!bad.get().endpoint.includes("secret"));
});

test("a slow vault read cannot turn a model edit or window close into deletion of the saved key", async () => {
  for (const action of ["edit", "close"]) {
    let resolve;
    const writes = [];
    const store = api.createStore({
      validateEndpoint: insights.validateEndpoint,
      readKey: () => new Promise((r) => (resolve = r)),
      writeKey: async (...args) => writes.push(args),
    });
    const saving = store.save();
    if (action === "edit") store.update({ model: "changed-during-save" });
    else store.dispose();
    resolve("existing-secret");
    await assert.rejects(saving);
    assert.deepEqual(writes, []);
  }
});

test("changing only the model does not discard a saved key that is still loading", async () => {
  let resolve;
  const store = api.createStore({
    validateEndpoint: insights.validateEndpoint,
    readKey: () => new Promise((r) => (resolve = r)),
  });
  const loading = store.loadKey();
  store.update({ model: "edited-model" });
  resolve("vault-key");
  await loading;
  assert.equal(store.get().apiKey, "vault-key");
  assert.equal(store.get().model, "edited-model");
});
