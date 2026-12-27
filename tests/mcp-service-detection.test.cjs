const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");

function fixture() {
  const addons = new Map();
  const endpoints = {};
  const prefs = new Map();
  const checked = [];
  const files = {};
  const python = {
    inspectPythonServices: async (f) => {
      assert.equal(f, files);
      return { "54yyyu": "undetected", kujenga: "installed" };
    },
  };
  const manager = {
    async getAddonByID(id) {
      checked.push(id);
      const addon = addons.get(id);
      if (addon instanceof Error) throw addon;
      return addon ? { id, ...addon } : null;
    },
  };
  const { McpReceiver } = loadTS("src/modules/mcpReceiver.ts", {
    Zotero: {
      Server: { Endpoints: endpoints },
      Prefs: {
        get: (key) => prefs.get(key),
        set: (key, value) => prefs.set(key, value),
      },
    },
    ChromeUtils: {
      importESModule(path) {
        assert.equal(path, "resource://gre/modules/AddonManager.sys.mjs");
        return { AddonManager: manager };
      },
    },
    __imports: { "./mcpPythonServices": python },
  });
  const receiver = new McpReceiver(
    () => assert.fail("library access"),
    {},
    files,
  );
  return { receiver, addons, endpoints, python, checked, prefs };
}

test("installation checks use exact add-on IDs and preserve the saved filters while tracking is off", async () => {
  const { receiver, addons, checked, prefs } = fixture();
  addons.set("beaver@jlegewie.com", { isActive: true, name: "PRIVATE" });
  addons.set("zotero-mcp-plugin@autoagent.my", { isActive: false });
  addons.set("unrelated", { name: "ZotSeek", isActive: true });
  await receiver.setServiceEnabled("beaver", false);
  const before = [...prefs];
  assert.equal(typeof receiver.inspectServices, "function");
  const status = await receiver.inspectServices();
  assert.deepEqual(
    { ...status },
    {
      beaver: "installed",
      cookjohn: "disabled",
      zotseek: "undetected",
      "54yyyu": "undetected",
      kujenga: "installed",
    },
  );
  assert.equal(checked.length, 3);
  assert.ok(checked.includes("zotseek@zotero.org"));
  assert.equal(receiver.isEnabled(), false);
  assert.equal(receiver.isServiceEnabled("beaver"), false);
  assert.equal(receiver.isServiceEnabled("zotseek"), true);
  addons.clear();
  addons.set("zotseek@zotero.org", { isActive: true });
  const refreshed = await receiver.inspectServices();
  assert.equal(refreshed.zotseek, "installed");
  assert.equal(refreshed.beaver, "undetected");
  assert.deepEqual([...prefs], before);
});

test("a failed check does not hide other installations or expose provider errors", async () => {
  const { receiver, addons, endpoints, python } = fixture();
  addons.set("beaver@jlegewie.com", Error("PRIVATE"));
  addons.set("zotero-mcp-plugin@autoagent.my", { isActive: true });
  python.inspectPythonServices = async () => {
    throw Error("PRIVATE");
  };
  for (const path of ["/mcp", "/zotracer/research/mcp", "/beaver/mcp-copy"])
    endpoints[path] = class {};
  const status = await receiver.inspectServices();
  assert.deepEqual(
    { ...status },
    {
      beaver: "unknown",
      cookjohn: "installed",
      zotseek: "undetected",
      "54yyyu": "unknown",
      kujenga: "unknown",
    },
  );
});

test("only dedicated registered routes provide fallback evidence and disabled add-ons stay disabled", async () => {
  const { receiver, addons, endpoints } = fixture();
  addons.set("beaver@jlegewie.com", Error("PRIVATE"));
  const route = class {
    constructor() {
      assert.fail("a passive check must never call the endpoint");
    }
  };
  endpoints["/beaver/mcp"] = route;
  endpoints["/zotseek/mcp"] = route;
  endpoints["/mcp"] = route;
  const status = await receiver.inspectServices();
  assert.equal(status.beaver, "installed");
  assert.equal(status.zotseek, "installed");
  assert.equal(status.cookjohn, "undetected");
  addons.set("beaver@jlegewie.com", { userDisabled: true, isActive: true });
  assert.equal((await receiver.inspectServices()).beaver, "disabled");
});
