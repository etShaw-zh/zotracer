const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");
function setup(prefs = new Map(), logins = []) {
  const manager = {
    findLogins: (origin, action, realm) =>
      logins.filter((x) => x.origin === origin && x.httpRealm === realm),
    addLoginAsync: async (x) => logins.push(x),
    modifyLogin: (old, value) => logins.splice(logins.indexOf(old), 1, value),
    removeLogin: (old) => logins.splice(logins.indexOf(old), 1),
  };
  const { AIStorage } = loadTS("src/modules/aiStorage.ts", { URL });
  return {
    store: new AIStorage({
      getLoginManager: () => manager,
      createLogin: () => ({
        init(origin, action, httpRealm, username, password) {
          Object.assign(this, { origin, httpRealm, username, password });
        },
      }),
      getPref: (key) => prefs.get(key),
      setPref: (key, value) => prefs.set(key, value),
    }),
    prefs,
    logins,
    manager,
  };
}
const endpoint = "https://api.example.com/v1/chat/completions";
function useAsyncVault(manager) {
  const { findLogins, modifyLogin, removeLogin } = manager;
  manager.findLogins = () => assert.fail("findLogins was removed");
  delete manager.modifyLogin;
  delete manager.removeLogin;
  manager.searchLoginsAsync = async ({ origin, httpRealm }) =>
    findLogins(origin, null, httpRealm);
  manager.modifyLoginAsync = async (...args) => {
    await new Promise(setImmediate);
    modifyLogin(...args);
  };
  manager.removeLoginAsync = async (old) => {
    await new Promise(setImmediate);
    removeLogin(old);
  };
}

test("Zotero 11 can read, replace and clear existing keys with the async vault", async () => {
  const { store, manager, prefs, logins } = setup();
  await store.saveAIKey("openai", endpoint, "original");
  useAsyncVault(manager);
  assert.equal(await store.getAIKey("openai", endpoint), "original");
  await store.saveAIKey("other", endpoint, "second");
  await store.saveAIKey("openai", endpoint, "updated");
  assert.equal(await store.getAIKey("openai", endpoint), "updated");
  await store.saveAIKey("openai", endpoint, "");
  assert.equal(await store.getAIKey("openai", endpoint), "");
  assert.equal(await store.getAIKey("other", endpoint), "second");
  assert.equal(logins.length, 1);
  assert.equal(prefs.size, 0);
});

test("Zotero 11 keeps manual and per-client MCP pairings separate from AI keys", async () => {
  const { store, manager, prefs } = setup();
  await store.saveAIKey("mcp", endpoint, "provider");
  await store.saveMcpToken("manual");
  await store.saveMcpToken("previous", "codex");
  useAsyncVault(manager);

  await store.saveMcpToken("second", "claude");
  await store.saveMcpToken("replacement", "codex");
  assert.equal(await store.getMcpToken("codex"), "replacement");
  await store.saveMcpToken("", "codex");
  assert.equal(await store.getMcpToken("codex"), "");
  assert.equal(await store.getMcpToken("claude"), "second");
  assert.equal(await store.getMcpToken(), "manual");
  assert.equal(await store.getAIKey("mcp", endpoint), "provider");
  assert.equal(prefs.size, 0);
});

test("vault preserves provider credentials, isolates exact endpoints, and never writes keys to preferences", async () => {
  const { store, prefs } = setup();
  await store.saveAIKey("openai", endpoint, "secret-one");
  await store.saveAIKey("other", endpoint, "secret-two");
  assert.equal(await store.getAIKey("openai", endpoint), "secret-one");
  assert.equal(await store.getAIKey("openai", endpoint + "/other"), "");
  await store.saveAIKey("openai", endpoint, "replacement");
  assert.equal(await store.getAIKey("openai", endpoint), "replacement");
  assert.equal(prefs.size, 0);
  await assert.rejects(
    store.saveAIKey("openai", "https://user:pass@example.com/path", "x"),
  );
});
test("usage restores actual independent token fields, preserves missing totals, and excludes models unknown usage", async () => {
  const { store, prefs } = setup();
  const event = {
    provider: "openai",
    endpoint,
    model: "model",
    kind: "generation",
  };
  await store.recordAIUsage({ ...event, phase: "start" });
  await store.recordAIUsage({
    ...event,
    phase: "finish",
    success: true,
    usage: { input: 3, output: 2, total: null },
    secret: "must-not-persist",
  });
  await store.recordAIUsage({ ...event, phase: "start" });
  await store.recordAIUsage({ ...event, phase: "finish", success: false });
  const restored = setup(prefs).store;
  const row = (await restored.getAIUsage()).rows[0];
  assert.equal(row.calls, 2);
  assert.equal(row.succeeded, 1);
  assert.equal(row.failed, 1);
  assert.equal(row.inputTokens, 3);
  assert.equal(row.outputTokens, 2);
  assert.equal(row.totalTokens, 0);
  assert.equal(row.knownTotal, 0);
  assert.equal(row.unknownUsage, 2);
  assert.ok(!JSON.stringify([...prefs]).includes("must-not-persist"));
  await store.recordAIUsage({
    ...event,
    kind: "models",
    phase: "finish",
    success: true,
  });
  assert.equal(
    (await store.getAIUsage()).rows.find((x) => x.kind === "models")
      .unknownUsage,
    0,
  );
});
test("rejects secret-bearing endpoints and invalid metadata; invalid token values remain unknown", async () => {
  const { store } = setup();
  await assert.rejects(
    store.recordAIUsage({
      provider: "x",
      endpoint: endpoint + "?key=secret",
      model: "m",
      kind: "generation",
      phase: "start",
    }),
  );
  await store.recordAIUsage({
    provider: "x",
    endpoint,
    model: "m",
    kind: "generation",
    phase: "finish",
    success: true,
    usage: { input: -1, output: 1.5, total: Number.MAX_SAFE_INTEGER + 1 },
  });
  const row = (await store.getAIUsage()).rows[0];
  assert.equal(row.knownInput, 0);
  assert.equal(row.knownOutput, 0);
  assert.equal(row.knownTotal, 0);
});

test("vault service creation is lazy and a locked/unavailable vault never falls back to prefs", async () => {
  const { AIStorage } = loadTS("src/modules/aiStorage.ts", { URL });
  let calls = 0;
  const store = new AIStorage({
    getLoginManager() {
      calls++;
      throw new Error("vault locked");
    },
    createLogin() {
      throw new Error("unexpected");
    },
    getPref() {},
    setPref() {
      throw new Error("must not persist secrets");
    },
  });
  assert.equal(calls, 0);
  await assert.rejects(
    store.saveAIKey("openai", endpoint, "secret"),
    /vault locked/,
  );
  await assert.rejects(store.getAIKey("openai", endpoint), /vault locked/);
  assert.equal(calls, 2);
});

test("canonical URLs restore credentials and explicit clearing only removes one destination", async () => {
  const { store } = setup();
  await store.saveAIKey(
    "openai",
    "https://API.EXAMPLE.COM:443/v1/chat/completions",
    "first",
  );
  await store.saveAIKey("openai", endpoint + "/other", "second");
  assert.equal(await store.getAIKey("openai", endpoint), "first");
  await store.saveAIKey("openai", endpoint, "");
  assert.equal(await store.getAIKey("openai", endpoint), "");
  assert.equal(await store.getAIKey("openai", endpoint + "/other"), "second");
});

test("MCP pairing uses an isolated login realm and revocation preserves provider keys", async () => {
  const { store, prefs } = setup();
  await store.saveAIKey("mcp", endpoint, "provider");
  await store.saveMcpToken("a".repeat(32));
  assert.equal(await store.getMcpToken(), "a".repeat(32));
  await store.saveMcpToken("");
  assert.equal(await store.getMcpToken(), "");
  assert.equal(await store.getAIKey("mcp", endpoint), "provider");
  assert.equal(prefs.size, 0);
});
