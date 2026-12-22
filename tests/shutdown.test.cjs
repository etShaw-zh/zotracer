const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");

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

function setup(activityOverrides = {}, prefs = new Map(), mainWindows = []) {
  const events = [];
  const listeners = [];
  const connections = [];
  const registry = {
    started: false,
    stopped: false,
    async start() {
      this.started = true;
    },
    stop() {
      this.stopped = true;
    },
  };
  let finishClose;
  const closed = new Promise((resolve) => {
    finishClose = resolve;
  });
  const Zotero = {
    DBConnection: class extends Connection {
      constructor() {
        super();
        connections.push(this);
      }
      async closeDatabase(permanent) {
        assert.equal(permanent, true);
        events.push("closing");
        await closed;
        events.push("closed");
      }
    },
    addShutdownListener: (listener) => listeners.push(listener),
    getMainWindows: () => mainWindows,
    Prefs: {
      get: (key) => prefs.get(key),
      set: (key, value) => prefs.set(key, value),
    },
    Notifier: { registerObserver() {} },
    PreferencePanes: { register() {} },
  };
  const ztoolkit = {
    log() {},
    unregisterAll() {
      events.push("unregistered");
    },
  };
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero,
    ztoolkit,
  });
  const { default: hooks } = loadModule(
    "src/hooks.ts",
    {
      Zotero,
      ztoolkit,
      rootURI: "mock://",
      addon: {
        data: { alive: true, config: require("../package.json").config },
      },
    },
    {
      "../package.json": require("../package.json"),
      "./modules/registry": { createRegistry: () => registry },
      "./modules/feeds/localAdapter": require("../src/modules/feeds/localAdapter.ts"),
      "./modules/feeds/localFeedCache": require("../src/modules/feeds/localFeedCache.ts"),
      "./modules/journalSources": loadTS("src/modules/journalSources.ts", {
        Zotero,
        URL,
      }),
      "./modules/journalSubscriptions": loadTS(
        "src/modules/journalSubscriptions.ts",
        {
          Zotero,
          URL,
        },
      ),
      "./modules/registryPlatform": { createRegistryPlatform: () => ({}) },
      "./modules/pluginUpdater": loadTS("src/modules/pluginUpdater.ts"),
      "./modules/mcpReceiver": loadTS("src/modules/mcpReceiver.ts", {
        Zotero,
        ztoolkit,
      }),
      "./modules/agents/inventory": loadTS("src/modules/agents/inventory.ts", {
        Zotero,
      }),
      "./modules/diagnostics": loadTS("src/modules/diagnostics.ts"),
      "./modules/database": { DatabaseManager },
      "./modules/whatsNew": { prepareWhatsNew() {} },
      "./modules/researchNavigation": {
        ResearchNavigation: {
          getInstance: () => ({ start() {}, async stop() {} }),
        },
      },
      "./modules/activitiesLog": {
        ActivityLog: {
          stop: async () => {},
          synchronize: async () => {},
          ...activityOverrides,
        },
      },
      // The real scheduler arms long timers; startup only needs the flush.
      "./modules/updateScheduler": {
        startUpdateScheduler: (options) => ({
          flush: () => options.run({ badges: true }),
          stop() {},
        }),
      },
      "./utils/locale": { initLocale() {}, getString() {} },
      "./utils/ztoolkit": { createZToolkit: () => ztoolkit },
      "./modules/ui": {
        ensureStatusWidgetDefaults() {},
        UIManager: {
          getInstance: () => ({
            unregisterUI() {},
            async registerStatusWidget() {},
            async registerReadingHistory() {
              events.push("entry-ready");
            },
            async openActivityLogWindow() {
              assert.ok(Zotero.ZoTracer.DatabaseManager);
              assert.equal(Zotero.ZoTracer.Registry, registry);
              assert.equal(
                typeof Zotero.ZoTracer.JournalSources.read,
                "function",
              );
              assert.equal(
                typeof Zotero.ZoTracer.JournalSubscriptions.subscribe,
                "function",
              );
              assert.ok(registry.started);
              events.push("dashboard-opened");
            },
          }),
        },
      },
    },
  );
  return {
    hooks,
    registry,
    Zotero,
    DatabaseManager,
    events,
    listeners,
    finishClose,
    connections,
  };
}

test("the tool pages use the application registry for checks and subscriptions", async () => {
  const env = setup();
  const events = [];
  env.registry.refresh = async (...args) => events.push(args);
  env.registry.onChange = (listener) => {
    events.push("listen");
    listener();
    return () => events.push("detach");
  };
  await env.hooks.onStartup();
  try {
    const { Tools } = env.Zotero.ZoTracer;
    assert.deepEqual(events, []);
    await Tools.checkCatalog();
    assert.deepEqual(events, [["enter", "catalog"]]);
    const off = Tools.onChange(() => events.push("changed"));
    off();
    assert.deepEqual(events, [
      ["enter", "catalog"],
      "listen",
      "changed",
      "detach",
    ]);
  } finally {
    env.finishClose();
    await env.hooks.onShutdown();
  }
  assert.equal(env.registry.stopped, true);
});

test("application quit closes the plugin database and waits for it", async () => {
  const env = setup();
  await env.hooks.onStartup();
  assert.equal(typeof env.Zotero.ZoTracer.Tools.scan, "function");
  assert.equal(
    env.listeners.length,
    1,
    "must register application shutdown cleanup",
  );
  const closing = env.listeners[0]();
  assert.equal(env.registry.stopped, true);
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
  assert.equal(env.registry.stopped, true);
  await new Promise(setImmediate);
  assert.deepEqual(env.events, ["closing"]);
  env.finishClose();
  await closing;
  assert.deepEqual(env.events, ["closing", "closed", "unregistered"]);
});

function loadBootstrap(onShutdown, Cu) {
  const context = vm.createContext({
    APP_SHUTDOWN: 2,
    Zotero: { __addonInstance__: { hooks: { onShutdown } } },
    Cc: {
      "@mozilla.org/intl/stringbundle;1": {
        getService: () => ({ flushBundles() {} }),
      },
    },
    Components: { interfaces: {} },
    Cu,
  });
  vm.runInContext(fs.readFileSync("addon/bootstrap.js", "utf8"), context);
  return context;
}

test("bootstrap waits for addon cleanup before unloading scripts", async () => {
  const events = [];
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const context = loadBootstrap(
    async () => {
      await pending;
      events.push("closed");
    },
    {
      unload() {
        events.push("unloaded");
      },
    },
  );
  await context.shutdown({}, 2);
  assert.deepEqual(events, []);
  const stopping = context.shutdown({}, 4);
  assert.deepEqual(events, []);
  finish();
  await stopping;
  assert.deepEqual(events, ["closed", "unloaded"]);
});

test("hot reload releases the chrome registration without Cu.unload", async () => {
  const events = [];
  const context = loadBootstrap(async () => {
    events.push("closed");
  }, {});
  context.chromeHandle = {
    destruct() {
      events.push("released");
    },
  };
  await context.shutdown({}, 4);
  assert.deepEqual(events, ["closed", "released"]);
  assert.equal(context.chromeHandle, null);
});

test("the main window does not retain template localization across hot reloads", async () => {
  const resources = new Set();
  const win = {
    closed: false,
    MozXULElement: { insertFTLIfNeeded: (file) => resources.add(file) },
  };
  const env = setup({}, new Map(), [win]);
  await env.hooks.onStartup();
  assert.ok(env.events.includes("entry-ready"));
  env.finishClose();
  await env.hooks.onShutdown();
  assert.equal(resources.has("zotracer-mainWindow.ftl"), false);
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
  const originalQuery = Connection.prototype.queryAsync;
  env.Zotero.DBConnection.prototype.queryAsync = async function (...args) {
    await pending;
    return originalQuery.apply(this, args);
  };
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
  env.Zotero.DBConnection.prototype.queryAsync = async function (...args) {
    if (fail) throw new Error("schema query failed");
    return Connection.prototype.queryAsync.apply(this, args);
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

test("application shutdown drains a queued write before closing SQLite", async () => {
  const env = setup();
  await env.hooks.onStartup();
  const connection = env.connections[0];
  let finish;
  const pending = new Promise((resolve) => (finish = resolve));
  const query = connection.queryAsync.bind(connection);
  connection.queryAsync = async (sql, params) => {
    if (sql.startsWith("INSERT INTO activities")) await pending;
    return query(sql, params);
  };
  const manager = env.DatabaseManager.getInstance();
  const writing = manager.logActivity({
    event: "select",
    sourceType: "tab",
    sourceID: "tab",
    subject: { key: "FILE0001", libraryID: 1, itemType: "attachment" },
  });
  await new Promise(setImmediate);
  const closing = env.listeners[0]();
  await new Promise(setImmediate);
  assert.deepEqual(env.events, []);
  finish();
  env.finishClose();
  await Promise.all([writing, closing]);
  assert.deepEqual(env.events, ["closing", "closed"]);
});

test("startup does not wait for all tracked metadata to synchronize", async () => {
  let finish;
  const sync = new Promise((resolve) => (finish = resolve));
  let started = false;
  const env = setup({
    synchronize: () => {
      started = true;
      return sync;
    },
  });
  let ready = false;
  const starting = env.hooks.onStartup().then(() => (ready = true));
  await new Promise(setImmediate);
  assert.equal(started, true);
  assert.equal(
    ready,
    true,
    "startup must be ready while metadata is still synchronizing",
  );
  finish();
  await starting;
  env.finishClose();
  await env.hooks.onShutdown();
});

test("shutdown cancels historical recovery without waiting for a pending native read", async () => {
  const connections = [];
  let finishRead;
  const nativeRead = new Promise((resolve) => {
    finishRead = resolve;
  });
  const Zotero = {
    DBConnection: class extends Connection {
      constructor() {
        super();
        connections.push(this);
      }
      async closeDatabase() {
        this.closed = true;
      }
    },
    Libraries: { getAll: () => [{ libraryID: 1, libraryType: "user" }] },
    DB: { queryAsync: () => nativeRead },
  };
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero,
    ztoolkit: { log() {} },
  });
  const manager = DatabaseManager.getInstance();
  await manager.init();
  const running = manager.startHistoryBackfill();
  assert.equal(manager.startHistoryBackfill(), running);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await manager.cleanup();
  assert.equal(connections[0].closed, true);
  finishRead([{ upperBound: 0, total: 0 }]);
  await running;
  assert.equal(
    (
      await connections[0].queryAsync("SELECT count(*) n FROM history_backfill")
    )[0].n,
    0,
  );
});

test("updated plugin restores Dashboard once after storage and window entry are ready", async () => {
  const prefs = new Map([
    [
      "extensions.zotero.zotracer.update.restoreDashboard",
      JSON.stringify({
        version: require("../package.json").version,
        at: Date.now(),
      }),
    ],
  ]);
  const env = setup({}, prefs, [{ closed: false }]);
  await env.hooks.onStartup();
  assert.equal(
    env.events.filter((value) => value === "dashboard-opened").length,
    1,
  );
  assert.ok(
    env.events.indexOf("entry-ready") < env.events.indexOf("dashboard-opened"),
  );
  await env.hooks.onMainWindowLoad({ closed: false });
  assert.equal(
    env.events.filter((value) => value === "dashboard-opened").length,
    1,
  );
});

test("startup exposes a safe diagnostic buffer without enabling verbose logging", async () => {
  const env = setup();
  await env.hooks.onStartup();
  const log = env.Zotero.ZoTracer.Diagnostics.snapshot();
  assert.deepEqual(
    Array.from(log, (entry) => entry.event),
    ["storage.starting", "storage.ready"],
  );
  assert.ok(
    log.every((entry) =>
      Object.keys(entry).every((key) =>
        ["at", "event", "code", "schemaVersion"].includes(key),
      ),
    ),
  );
});

test("an opted-in MCP receiver is registered during startup and retired before the database closes", async () => {
  const env = setup(
    {},
    new Map([["extensions.zotero.zotracer.mcp.enabled", true]]),
  );
  env.Zotero.Server = { Endpoints: {} };
  await env.hooks.onStartup();
  assert.equal(env.Zotero.ZoTracer.Mcp?.isEnabled(), true);
  assert.equal(typeof env.Zotero.Server.Endpoints["/zotracer/mcp"], "function");
  const closing = env.listeners[0]();
  assert.equal(env.Zotero.Server.Endpoints["/zotracer/mcp"], undefined);
  env.finishClose();
  await closing;
});
