const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
function setup() {
  const prefs = new Map();
  let listener,
    checks = 0,
    installs = 0;
  const install = {
    version: "2.0.8",
    progress: 0,
    maxProgress: 100,
    addListener(value) {
      listener = value;
    },
    removeListener(value) {
      if (listener === value) listener = null;
    },
    install() {
      installs++;
    },
  };
  const manager = {
    UPDATE_WHEN_USER_REQUESTED: 1,
    async getAddonByID() {
      return {
        findUpdates(events) {
          checks++;
          events.onUpdateAvailable({}, install);
          events.onUpdateFinished({}, 0);
        },
      };
    },
  };
  const { PluginUpdater } = loadTS("src/modules/pluginUpdater.ts");
  const options = {
    manager,
    addonID: "zotracer@test",
    getPref: (k) => prefs.get(k),
    setPref: (k, v) => prefs.set(k, v),
  };
  return {
    updater: new PluginUpdater(options),
    options,
    prefs,
    manager,
    install,
    get listener() {
      return listener;
    },
    get checks() {
      return checks;
    },
    get installs() {
      return installs;
    },
  };
}
test("one explicit update owns native download progress and prevents duplicate installs", async () => {
  const s = setup(),
    states = [];
  s.updater.subscribe((value) => states.push(value.status));
  await Promise.all([s.updater.install(), s.updater.install()]);
  assert.equal(s.checks, 1);
  assert.equal(s.installs, 1);
  assert.equal(s.updater.getState().status, "downloading");
  s.install.progress = 40;
  s.listener.onDownloadProgress(s.install);
  assert.equal(s.updater.getState().percent, 40);
  s.install.maxProgress = -1;
  s.listener.onDownloadProgress(s.install);
  assert.equal(s.updater.getState().percent, null);
  s.listener.onDownloadEnded(s.install);
  assert.equal(s.updater.getState().status, "installing");
  assert.equal(s.updater.takeDashboardRestore("2.0.7"), false);
  s.listener.onInstallStarted(s.install);
  const next = new s.updater.constructor(s.options);
  assert.equal(next.takeDashboardRestore("2.0.8"), true);
  assert.equal(next.takeDashboardRestore("2.0.8"), false);
  assert.ok(states.includes("checking"));
});
for (const event of [
  "onDownloadFailed",
  "onInstallFailed",
  "onDownloadCancelled",
  "onInstallCancelled",
]) {
  test(`${event} clears restoration and allows retry`, async () => {
    const s = setup();
    await s.updater.install();
    s.listener.onInstallStarted(s.install);
    s.listener[event]({ error: -3 });
    assert.equal(s.updater.getState().status, "failed");
    assert.equal(s.updater.takeDashboardRestore("2.0.8"), false);
    assert.equal(s.listener, null);
    await s.updater.install();
    assert.equal(s.installs, 2);
  });
}
test("missing compatible update and native discovery errors do not install", async () => {
  const s = setup();
  s.manager.getAddonByID = async () => ({
    findUpdates(events) {
      events.onUpdateFinished({}, 0);
    },
  });
  await s.updater.install();
  assert.equal(s.updater.getState().status, "failed");
  assert.equal(s.installs, 0);
  s.manager.getAddonByID = async () => {
    throw new Error("offline");
  };
  await s.updater.install();
  assert.equal(s.updater.getState().status, "failed");
});
test("restore expires, is consumed only by target version, and requires persistence before install", async () => {
  const s = setup();
  await s.updater.install();
  s.listener.onInstallStarted(s.install);
  assert.equal(s.updater.takeDashboardRestore("2.0.7"), false);
  const key = [...s.prefs.keys()][0];
  const value = JSON.parse(s.prefs.get(key));
  value.at = Date.now() - 3600000;
  s.prefs.set(key, JSON.stringify(value));
  assert.equal(s.updater.takeDashboardRestore("2.0.8"), false);
});
test("unsubscribe detaches window observer while update continues", async () => {
  const s = setup();
  let count = 0;
  const stop = s.updater.subscribe(() => count++);
  await s.updater.install();
  stop();
  const before = count;
  s.listener.onDownloadProgress(s.install);
  assert.equal(count, before);
  assert.equal(s.installs, 1);
});

test("native install rejection and a failed preference write never leave a restore request", async () => {
  const s = setup();
  s.install.install = () => Promise.reject(new Error("download refused"));
  await s.updater.install();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(s.updater.getState().status, "failed");
  assert.equal(s.updater.takeDashboardRestore("2.0.8"), false);
  const broken = new s.updater.constructor({
    ...s.options,
    setPref() {
      throw new Error("read only");
    },
  });
  let started = false;
  s.install.install = () => {
    started = true;
  };
  await broken.install();
  assert.equal(broken.getState().status, "failed");
  assert.equal(started, false);
});
test("successful new startup exposes the installed version for the confirmation message", async () => {
  const s = setup();
  await s.updater.install();
  const next = new s.updater.constructor(s.options);
  assert.equal(next.takeDashboardRestore("2.0.8"), true);
  assert.equal(next.getState().status, "complete");
  assert.equal(next.getState().version, "2.0.8");
});

test("a slow download refreshes the restoration window when installation begins", async () => {
  const s = setup();
  await s.updater.install();
  const key = [...s.prefs.keys()][0];
  const token = JSON.parse(s.prefs.get(key));
  token.at -= 3600000;
  s.prefs.set(key, JSON.stringify(token));
  s.listener.onInstallStarted(s.install);
  const next = new s.updater.constructor(s.options);
  assert.equal(next.takeDashboardRestore("2.0.8"), true);
});

test("late rejection from a failed download leaves its retry intact", async () => {
  const s = setup();
  let rejectFirst;
  s.install.install = () =>
    new Promise((_, reject) => {
      rejectFirst = reject;
    });
  await s.updater.install();
  s.listener.onDownloadFailed({ error: -3 });
  s.install.install = () => {};
  await s.updater.install();
  const retry = s.listener;
  rejectFirst(new Error("late failure"));
  await new Promise(setImmediate);
  assert.equal(s.updater.getState().status, "downloading");
  assert.equal(s.listener, retry);
  assert.equal(s.updater.takeDashboardRestore("2.0.8"), true);
});
