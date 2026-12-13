const { test } = require("node:test");
const assert = require("node:assert/strict");
test("development settings hydrate the dashboard, isolate keys by endpoint and reset on restart", async () => {
  const { createDevelopmentAI } = await import(
    "../src/modules/developmentAI.mjs"
  );
  const { createStore } = await import("../src/dashboard/ai-config.mjs");
  const { validateEndpoint } = await import("../src/dashboard/insights.mjs");
  const env = {
    get: (name) =>
      ({
        AI_TEST_ENDPOINT: "https://api.deepseek.com/v1",
        AI_TEST_MODEL: "dev-model",
        AI_TEST_API_KEY: "temporary",
      })[name],
  };
  const session = createDevelopmentAI(env);
  const store = createStore({ ...session, validateEndpoint });
  await store.loadKey();
  assert.equal(store.ready(), true);
  assert.equal(store.get().provider, "deepseek");
  assert.equal(store.get().apiKey, "temporary");
  assert.equal(session.read().includes("temporary"), false);
  store.update({ model: "second" });
  await store.save();
  assert.equal(JSON.parse(session.read()).profiles.deepseek.model, "second");
  assert.equal(
    JSON.parse(createDevelopmentAI(env).read()).profiles.deepseek.model,
    "dev-model",
  );
  store.update({ endpoint: "https://example.org/v1" });
  await store.loadKey();
  assert.equal(store.get().apiKey, "");
  assert.equal(createDevelopmentAI({ get: () => "" }), undefined);
});
