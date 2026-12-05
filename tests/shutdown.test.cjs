const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function loadModule(path, globals, imports = {}) {
  const context = {
    exports: {},
    ...globals,
    require: (name) => imports[name] || {},
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(path, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText,
    context,
  );
  return context.exports;
}

function setup() {
  const events = [];
  const listeners = [];
  const connections = [];
  let finishClose;
  const closed = new Promise((resolve) => {
    finishClose = resolve;
  });
  const Zotero = {
    DBConnection: class {
      constructor() {
        connections.push(this);
      }
      async queryAsync() {}
      async closeDatabase(permanent) {
        assert.equal(permanent, true);
        events.push("closing");
        await closed;
        events.push("closed");
      }
    },
    addShutdownListener: (listener) => listeners.push(listener),
    getMainWindows: () => [],
    Notifier: { registerObserver() {} },
    PreferencePanes: { register() {} },
  };
  const ztoolkit = {
    log() {},
    unregisterAll() {
      events.push("unregistered");
    },
  };
  const { DatabaseManager } = loadModule("src/modules/database.ts", {
    Zotero,
    ztoolkit,
  });
  const { default: hooks } = loadModule(
    "src/hooks.ts",
    {
      Zotero,
      ztoolkit,
      rootURI: "mock://",
      addon: { data: { alive: true, config: { addonInstance: "ZoTracer" } } },
    },
    {
      "./modules/database": { DatabaseManager },
      "./utils/locale": { initLocale() {}, getString() {} },
      "./modules/ui": {
        UIManager: { getInstance: () => ({ unregisterUI() {} }) },
      },
    },
  );
  return {
    hooks,
    Zotero,
    DatabaseManager,
    events,
    listeners,
    finishClose,
    connections,
  };
}

test("application quit closes the plugin database and waits for it", async () => {
  const env = setup();
  await env.hooks.onStartup();
  assert.equal(
    env.listeners.length,
    1,
    "must register application shutdown cleanup",
  );
  const closing = env.listeners[0]();
  await new Promise(setImmediate);
  assert.equal(typeof closing?.then, "function");
  assert.deepEqual(env.events, ["closing"]);
  env.finishClose();
  await closing;
  assert.deepEqual(env.events, ["closing", "closed"]);
  await env.DatabaseManager.getInstance().cleanup();
  assert.deepEqual(env.events, ["closing", "closed"]);
});

test("addon shutdown waits for database closure before removing resources", async () => {
  const env = setup();
  await env.hooks.onStartup();
  const closing = env.hooks.onShutdown();
  await new Promise(setImmediate);
  assert.deepEqual(env.events, ["closing"]);
  env.finishClose();
  await closing;
  assert.deepEqual(env.events, ["closing", "closed", "unregistered"]);
});

test("bootstrap waits for addon cleanup before unloading scripts", async () => {
  const events = [];
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const context = {
    APP_SHUTDOWN: 2,
    Zotero: {
      __addonInstance__: {
        hooks: {
          async onShutdown() {
            await pending;
            events.push("closed");
          },
        },
      },
    },
    Cc: {
      "@mozilla.org/intl/stringbundle;1": {
        getService: () => ({ flushBundles() {} }),
      },
    },
    Components: { interfaces: {} },
    Cu: {
      unload() {
        events.push("unloaded");
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync("addon/bootstrap.js", "utf8"), context);
  await context.shutdown({}, 2);
  assert.deepEqual(events, []);
  const stopping = context.shutdown({}, 4);
  assert.deepEqual(events, []);
  finish();
  await stopping;
  assert.deepEqual(events, ["closed", "unloaded"]);
});

test("opening activity log repeatedly reuses the startup connection", async () => {
  const env = setup();
  await env.hooks.onStartup();
  const manager = env.DatabaseManager.getInstance();
  await manager.init();
  await manager.init();
  assert.equal(
    env.connections.length,
    1,
    "must not orphan previous SQLite connections",
  );
  env.finishClose();
  await env.listeners[0]();
  assert.deepEqual(env.events, ["closing", "closed"]);
});

test("concurrent initialization shares one connection", async () => {
  const env = setup();
  const manager = env.DatabaseManager.getInstance();
  await Promise.all([manager.init(), manager.init(), manager.init()]);
  assert.equal(env.connections.length, 1);
  env.finishClose();
  await manager.cleanup();
});

test("overlapping shutdown paths close the connection only once", async () => {
  const env = setup();
  await env.hooks.onStartup();
  const first = env.listeners[0]();
  const second = env.DatabaseManager.getInstance().cleanup();
  env.finishClose();
  await Promise.all([first, second]);
  assert.deepEqual(env.events, ["closing", "closed"]);
});

test("initialization cannot reopen the database while Zotero is quitting", async () => {
  const env = setup();
  await env.hooks.onStartup();
  env.Zotero.closing = true;
  env.finishClose();
  await env.listeners[0]();
  await assert.rejects(
    env.DatabaseManager.getInstance().init(),
    /shutting down/,
  );
  assert.equal(env.connections.length, 1);
});

test("quit during startup waits for initialization and closes its connection", async () => {
  const env = setup();
  let finishQuery;
  const pending = new Promise((resolve) => {
    finishQuery = resolve;
  });
  env.Zotero.DBConnection.prototype.queryAsync = () => pending;
  const starting = env.hooks.onStartup();
  await new Promise(setImmediate);
  assert.equal(
    env.listeners.length,
    1,
    "cleanup must be registered before opening SQLite",
  );
  env.Zotero.closing = true;
  const stopping = env.listeners[0]();
  await new Promise(setImmediate);
  assert.deepEqual(
    env.events,
    [],
    "must not close an incompletely opened connection",
  );
  finishQuery();
  env.finishClose();
  await Promise.all([starting, stopping]);
  assert.deepEqual(env.events, ["closing", "closed"]);
});

test("failed initialization releases its connection and allows a retry", async () => {
  const env = setup();
  let fail = true;
  env.Zotero.DBConnection.prototype.queryAsync = async () => {
    if (fail) throw new Error("schema query failed");
  };
  env.finishClose();
  const manager = env.DatabaseManager.getInstance();
  await assert.rejects(manager.init(), /schema query failed/);
  assert.deepEqual(env.events, ["closing", "closed"]);
  fail = false;
  await manager.init();
  assert.equal(env.connections.length, 2);
  await manager.cleanup();
  assert.deepEqual(env.events, ["closing", "closed", "closing", "closed"]);
});

test("initialization after cleanup uses a fresh connection", async () => {
  const env = setup();
  const manager = env.DatabaseManager.getInstance();
  env.finishClose();
  await manager.init();
  await manager.cleanup();
  await manager.init();
  assert.equal(env.connections.length, 2);
  await manager.cleanup();
  assert.deepEqual(env.events, ["closing", "closed", "closing", "closed"]);
});
