const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { Connection, hash, loadTS } = require("./helpers/sqlite.cjs");

const tick = () => new Promise(setImmediate);
const port = 23124;
const path = "/api/users/:userID/items";
const socket = (client, pid) =>
  "curl." +
  pid +
  ",,\ntcp4 127.0.0.1:" +
  client +
  "<->127.0.0.1:" +
  port +
  ",Established,\n";
const codex =
  "100 /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex\n";

function fixture(run, mac = true) {
  const events = [],
    calls = [];
  const prefs = new Map([["httpServer.localAPI.enabled", true]]);
  class Endpoint {
    init(request) {
      request.headers = {};
      return request.response;
    }
  }
  class RequestHandler {
    _processEndpoint(method, response) {
      return new this.endpoint().init({
        method,
        response,
        headers: this.headers,
        pathParams: {},
        libraryID: 5,
        searchParams: this.searchParams,
      });
    }
  }
  const original = RequestHandler.prototype._processEndpoint;
  const Server = { Endpoints: { [path]: Endpoint }, RequestHandler, port };
  const Zotero = {
    isMac: mac,
    Server,
    getMainWindow: () => ({ crypto: webcrypto }),
    Prefs: { get: (key) => prefs.get(key), set: (key, v) => prefs.set(key, v) },
  };
  const Subprocess = {
    async call(options) {
      calls.push(options);
      const stdout = await run(options.command, options.arguments);
      let sent = false;
      return {
        stdout: {
          async readString() {
            if (sent) return "";
            sent = true;
            return stdout;
          },
        },
        wait: async () => ({ exitCode: 0 }),
        kill: async () => {},
      };
    },
  };
  const { McpReceiver } = loadTS("src/modules/mcpReceiver.ts", {
    Zotero,
    ChromeUtils: { importESModule: () => ({ Subprocess }) },
  });
  const receiver = new McpReceiver(async (event) => {
    events.push(event);
    return true;
  }, {});
  function request(
    client = 50000,
    {
      headers = {},
      address = "127.0.0.1",
      query = "",
      response = [200, { "Total-Results": "1" }],
      server = port,
    } = {},
  ) {
    const handler = new RequestHandler();
    handler.pathname = "/api/users/0/items";
    handler.endpoint = Server.Endpoints[path];
    handler.headers = { "user-agent": "curl/8.7.1", ...headers };
    handler.searchParams = new global.URLSearchParams(query);
    handler.response = {
      _connection: {
        port: server,
        _outgoingPort: client,
        transport: {
          getScriptablePeerAddr: () => ({ address, port: client }),
          getScriptableSelfAddr: () => ({ address: "127.0.0.1", port: server }),
        },
      },
    };
    return handler._processEndpoint("GET", response);
  }
  async function enable() {
    await receiver.setLocalEnabled(true);
    await receiver.setCurlEnabled(true);
  }
  return {
    receiver,
    Server,
    calls,
    events,
    prefs,
    request,
    enable,
    proto: RequestHandler.prototype,
    original,
  };
}

test("curl discovery is an independent macOS opt-in and releases only its own hook", async () => {
  const { receiver, proto, original, calls, request } = fixture(() => {
    throw new Error("disabled");
  });
  await receiver.setLocalEnabled(true);
  assert.equal(receiver.diagnostics().curlSupported, true);
  assert.equal(receiver.diagnostics().curlEnabled, false);
  await request();
  assert.equal(proto._processEndpoint, original);
  await receiver.setCurlEnabled(true);
  assert.notEqual(proto._processEndpoint, original);
  await receiver.setLocalEnabled(false);
  assert.equal(proto._processEndpoint, original);
  await receiver.setLocalEnabled(true);
  assert.notEqual(proto._processEndpoint, original);
  await receiver.setCurlEnabled(false);
  assert.equal(proto._processEndpoint, original);
  await receiver.setCurlEnabled(true);
  const other = () => {};
  proto._processEndpoint = other;
  receiver.stop();
  assert.equal(proto._processEndpoint, other);
  assert.equal(calls.length, 0);
  const otherOS = fixture(() => "", false);
  assert.equal(otherOS.receiver.diagnostics().curlSupported, false);
  await otherOS.receiver.setLocalEnabled(true);
  assert.equal(otherOS.proto._processEndpoint, otherOS.original);
  assert.equal(otherOS.calls.length, 0);
});

test("parallel curls match only their own loopback socket, never an unrelated terminal or a generic runtime", async () => {
  const { enable, request, events, calls } = fixture(async (cmd, args) => {
    if (cmd === "/usr/bin/nettop") {
      assert.equal(
        args.join(" "),
        "-n -m tcp -t loopback -p curl -L 1 -J state",
      );
      return ",state,\n" + socket(50001, 201) + socket(50000, 301);
    }
    assert.equal(cmd, "/bin/ps");
    assert.equal(args.at(-1), "ppid=,comm=");
    if (args.includes("201")) return "200 /usr/bin/curl\n";
    if (args.includes("301")) {
      await tick();
      return "300 curl\n";
    }
    if (args.includes("200")) return "1 /usr/local/bin/node\n";
    if (args.includes("300")) return "400 /bin/zsh\n";
    if (args.includes("400")) return codex;
    throw new Error("unrelated process");
  });
  await enable();
  const result = [200, { "Total-Results": "3" }];
  const [first] = await Promise.all([
    request(50000, { response: result }),
    request(50001),
  ]);
  assert.equal(first, result);
  await tick();
  assert.equal(calls.length, 7);
  assert.equal(events.length, 2);
  assert.equal(events.find((e) => e.resultCount === 3).agent, "codex");
  assert.equal(events.find((e) => e.resultCount === 1).agent, undefined);
  for (const e of events) assert.equal(e.client, "local-api");
  assert.doesNotMatch(
    JSON.stringify(events.map(({ callId, ...fields }) => fields)),
    /5000|curl|zsh|ChatGPT|127\.0\.0\.1/,
  );
});

test("explicit labels, skips, browsers, sync, foreign sockets and other clients bypass discovery", async () => {
  const { enable, request, calls, events } = fixture(() => socket(50000, 100));
  await enable();
  for (const headers of [
    { "x-zotracer-agent": "cursor" },
    { "x-zotracer-agent": "bogus" },
    { "X-ZoTracer-Agent": "codex" },
    { "X-ZoTracer-Agent": "unsupported" },
    { "X-ZoTracer-Skip": "1" },
    { "x-zotracer-skip": "1" },
    { origin: "http://localhost" },
    { "user-agent": "Python-urllib/3.14" },
  ])
    await request(50000, { headers });
  await request(50000, { query: "since=10" });
  await request(50000, { address: "192.0.2.2" });
  await request(50000, { server: 23119 });
  await request(65536);
  await tick();
  assert.equal(calls.length, 0);
  assert.equal(events.length, 8);
  assert.deepEqual(events.map((e) => e.agent).filter(Boolean), [
    "cursor",
    "codex",
  ]);
});

test("Codex curl calls keep their local transport and count once under the agent in SQLite and the dashboard", async (t) => {
  const { DatabaseManager } = loadTS("src/modules/database.ts", {
    Zotero: {
      DBConnection: Connection,
      Libraries: { getAll: () => [] },
      Utilities: { Internal: { md5: hash } },
    },
  });
  const db = DatabaseManager.getInstance();
  const { enable, request, receiver, events } = fixture((cmd, args) => {
    if (cmd === "/usr/bin/nettop") return socket(50000, 101);
    if (args.includes("101")) return "102 /usr/bin/curl";
    return codex;
  });
  t.after(() => {
    receiver.stop();
    return db.cleanup();
  });
  await enable();
  await request();
  await tick();
  assert.equal(events.length, 1);
  assert.equal(await db.recordMcpActivity(events[0]), true);
  assert.equal(await db.recordMcpActivity(events[0]), false);
  const rows = await db.getDashboardActivitiesPage({ actor: "ai" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].client, "local-api");
  assert.equal(rows[0].agent, "codex");
  assert.equal(rows[0].service, undefined);
  const model = await import("../src/dashboard/model.mjs");
  assert.deepEqual([...model.clientActivityCounts(rows)], [["codex", 1]]);
  assert.equal(
    model.filterActivities(rows, { clients: ["unknown"] }).length,
    0,
  );
});

test("ambiguous pairs, wrong ports, helper failures and timeouts leave successful requests unlabelled", async () => {
  for (const result of [
    socket(50001, 10),
    socket(50000, 10).replace("Established", "TimeWait"),
    socket(50000, 10).replace("curl.", "other."),
    socket(50000, 10).replace("23124", "23119"),
    socket(50000, 10).replace("curl.10", "curl.10 bad"),
    socket(50000, 10) + socket(50000, 20),
    new Error("denied"),
    new Promise(() => {}),
  ]) {
    const { enable, request, events, calls } = fixture(() => {
      if (result instanceof Error) throw result;
      return result;
    });
    await enable();
    const response = [200, {}];
    assert.equal(await request(50000, { response }), response);
    await tick();
    assert.equal(events.length, 1);
    assert.equal(events[0].agent, undefined);
    assert.equal(calls.length, 1);
  }
});

test("failed requests stay uncounted and disabling discovery discards pending attribution", async () => {
  let finish;
  const { enable, request, events, receiver } = fixture((cmd) =>
    cmd === "/bin/ps"
      ? codex
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  await enable();
  const pending = request();
  await receiver.setCurlEnabled(false);
  finish(socket(50000, 100));
  await pending;
  await request(50000, { response: [403] });
  await tick();
  assert.equal(events.length, 1);
  assert.equal(events[0].agent, undefined);
});

test("a slow local endpoint cannot reuse a curl attribution across listener or opt-in changes", async () => {
  for (const change of ["port", "permission", "unchanged"]) {
    const { enable, request, receiver, events, Server, calls } = fixture(
      (cmd, args) => {
        if (cmd === "/usr/bin/nettop") return socket(50000, 100);
        if (args.includes("100")) return "200 /usr/bin/curl";
        return codex;
      },
    );
    await enable();
    let finish;
    const pending = request(50000, {
      response: new Promise((resolve) => {
        finish = resolve;
      }),
    });
    await tick();
    assert.equal(calls.length, 3);
    if (change === "port") Server.port = 23119;
    if (change === "permission") {
      await receiver.setCurlEnabled(false);
      await receiver.setCurlEnabled(true);
    }
    finish([200, {}]);
    await pending;
    await tick();
    assert.deepEqual(
      events.map((e) => [e.client, e.agent]),
      [["local-api", change === "unchanged" ? "codex" : undefined]],
    );
    receiver.stop();
  }
});

test("private server hooks may be locked before or after enabling without breaking local recording", async () => {
  const { receiver, request, events, prefs, proto, original } = fixture(
    () => "",
  );
  const pref = "extensions.zotero.zotracer.localAPI.identifyCurl";
  Object.defineProperty(proto, "_processEndpoint", { writable: false });
  assert.equal(receiver.diagnostics().curlSupported, false);
  await receiver.setLocalEnabled(true);
  await assert.rejects(receiver.setCurlEnabled(true));
  assert.equal(prefs.has(pref), false);
  prefs.set(pref, true);
  await receiver.setLocalEnabled(false);
  await receiver.setLocalEnabled(true);
  assert.equal(proto._processEndpoint, original);
  await request();
  await tick();
  assert.equal(events.length, 1);
  Object.defineProperty(proto, "_processEndpoint", { writable: true });
  await receiver.setCurlEnabled(true);
  Object.defineProperty(proto, "_processEndpoint", { writable: false });
  receiver.stop();
  await request();
  await tick();
  assert.equal(events.length, 1);
});

test("saturated discovery falls back to normal recording and stopping cancels pending probes", async () => {
  const { receiver, request, events, calls, enable } = fixture(
    () => new Promise(() => {}),
  );
  await enable();
  const running = [1, 2, 3, 4].map((i) => request(50500 + i));
  const expected = [200, { "Total-Results": "2" }];
  assert.equal(request(50505, { response: expected }), expected);
  await tick();
  assert.equal(calls.length, 4);
  assert.equal(events.length, 1);
  assert.equal(events[0].resultCount, 2);
  assert.equal(events[0].agent, undefined);
  receiver.stop();
  await Promise.all(running);
  await tick();
  assert.equal(events.length, 1);
});

test("recognition stops at unknown launchers and never changes a rejection or a failed status", async () => {
  let parent = "1 /Applications/Terminal.app/Contents/MacOS/Terminal";
  const { enable, request, events } = fixture((cmd, args) => {
    if (cmd === "/usr/bin/nettop") return socket(50000, 101);
    if (args.includes("101")) return "102 curl";
    return parent;
  });
  await enable();
  for (const name of [
    "Terminal",
    "node",
    "python3",
    "dsh",
    "codex-helper",
    "Cursor",
  ]) {
    parent = "1 /bin/" + name;
    await request();
  }
  parent = "1 /opt/bin/claude";
  await request();
  parent = "1 /opt/bin/deepseek-harness";
  await request();
  parent = codex;
  await request(50000, { response: [403] });
  const error = new Error("Original error");
  await assert.rejects(
    request(50000, { response: Promise.reject(error) }),
    (e) => e === error,
  );
  await tick();
  assert.equal(events.length, 8);
  assert.deepEqual(events.map((e) => e.agent).filter(Boolean), [
    "claude-code",
    "deepseek-harness",
  ]);
});

const desktop =
  "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness";

function harnessCommands({
  host = desktop,
  owner = desktop,
  tty = "??",
  shell = false,
} = {}) {
  return (cmd, args) => {
    if (cmd === "/usr/bin/nettop") return socket(50000, 100);
    assert.equal(cmd, "/bin/ps");
    const pid = args[args.indexOf("-p") + 1];
    if (args.at(-1) === "tty=" && pid === "100") return tty + "\n";
    if (args.at(-1) === "comm=" && pid === "400") return owner + "\n";
    if (args.at(-1) === "ppid=,comm=") {
      if (pid === "100") return (shell ? "200" : "300") + " /usr/bin/curl\n";
      if (pid === "200") return "300 /bin/bash\n";
      if (pid === "300") return "400 " + host + "\n";
    }
    throw new Error("Unexpected process lookup");
  };
}

test("DeepSeek Harness desktop needs its paired app and worker, with or without an intermediate bash", async () => {
  for (const shell of [false, true]) {
    const { enable, request, events, calls } = fixture(
      harnessCommands({ shell }),
    );
    await enable();
    await request();
    await tick();
    assert.equal(events.length, 1);
    assert.equal(events[0].client, "local-api");
    assert.equal(events[0].agent, "deepseek-harness");
    assert.doesNotMatch(
      JSON.stringify(events),
      /DeepSeek Harness\.app|\/bin\/|tty/,
    );
    assert.equal(calls.length, shell ? 6 : 5);
  }
});

test("manual terminals, a lone desktop binary, lookalikes and npm Node never claim a Harness label", async () => {
  for (const options of [
    { tty: "ttys002", shell: true },
    { tty: "" },
    { owner: "" },
    { owner: "/Applications/Terminal.app/Contents/MacOS/Terminal" },
    { owner: "/different" + desktop },
    { host: "/usr/bin/node" },
    { host: "/tmp/DeepSeek Harness", owner: "/tmp/DeepSeek Harness" },
    { host: "DeepSeek Harness", owner: "DeepSeek Harness" },
    { host: desktop + " Helper", owner: desktop + " Helper" },
  ]) {
    const { enable, request, events } = fixture(harnessCommands(options));
    await enable();
    await request();
    await tick();
    assert.equal(events.length, 1);
    assert.equal(events[0].agent, undefined);
  }
});
