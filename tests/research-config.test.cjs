const { TextEncoder } = require("node:util");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { webcrypto } = require("node:crypto");
const { parse } = require("smol-toml");
const jsonc = require("jsonc-parser");
const { loadTS } = require("./helpers/sqlite.cjs");

const url = "http://127.0.0.1:23119/zotracer/research/mcp";
const personal = {
  codex: "/home/u/.codex/config.toml",
  workbuddy: "/home/u/.workbuddy/mcp.json",
};
const original = [
  'model = "model" # preserve',
  "[mcp_servers.beaver-zotero]",
  'url = "http://127.0.0.1:23124/PRIVATE"',
  "[mcp_servers.zotracer] # comment",
  'url = "http://127.0.0.1:23124/PRIVATE" # link',
  'http_headers = { Authorization = "PRIVATE" } # keep',
  'enabled_tools = ["get_paper"]',
  '[projects."/my project"]',
  'trust_level = "trusted"',
  "",
].join("\r\n");
function setup(
  client = "codex",
  source = client === "codex" ? original : undefined,
  clock = Date,
) {
  const file = personal[client],
    dir = path.dirname(file);
  const disk = new Map(),
    writes = [],
    secrets = new Map(),
    prefs = new Map(),
    previews = [];
  if (source !== undefined) disk.set(file, source);
  const Zotero = {
    Server: { Endpoints: {}, port: 23119 },
    Prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    getMainWindow: () => ({ crypto: webcrypto, TextEncoder }),
    locale: "zh-CN",
  };
  const files = {
    home: "/home/u",
    root: "/profile/zotracer-mcp",
    profile: "/profile",
    join: path.posix.join,
    parent: path.posix.dirname,
    env: () => "",
    exists: async (p) => p === dir || disk.has(p),
    read: async (p) => disk.get(p),
    write: async (p, v, before) => {
      if (disk.get(p) !== before) throw Error("PRIVATE");
      writes.push(p);
      if (v === undefined) disk.delete(p);
      else disk.set(p, v);
    },
  };
  const vault = {
    getMcpToken: async (k) => secrets.get(k) || "",
    saveMcpToken: async (v, k) => (v ? secrets.set(k, v) : secrets.delete(k)),
  };
  const { ResearchServer } = loadTS("src/modules/researchServer.ts", {
    Zotero,
    Date: clock,
  });
  const server = new ResearchServer({}, {}, "test", {
    files: () => files,
    vault,
    assets: async () => {
      throw Error("No staged assets");
    },
  });
  const configure = async (approve = () => true) => {
    await server.setEnabled(true);
    return server.configure(client, (preview) => {
      previews.push(preview);
      return approve(preview);
    });
  };
  return {
    client,
    server,
    Zotero,
    files,
    disk,
    vault,
    file,
    previews,
    writes,
    secrets,
    configure,
  };
}

test("Codex previews a redacted conflict before any changes, preserves other settings and restores an exact backup", async () => {
  const f = setup();
  assert.equal(await f.configure(() => false), "cancelled");
  assert.equal(f.secrets.size, 0);
  assert.equal(f.writes.length, 0);
  assert.equal(f.previews[0].conflict, true);
  assert.equal(f.previews[0].previousPort, 23124);
  assert.equal(f.previews[0].port, 23119);
  assert.deepEqual([...f.previews[0].queryPorts], [23124]);
  assert.equal(await f.configure(), "applied");
  const [backup, config] = f.writes;
  assert.equal(f.writes.length, 2);
  assert.match(backup, /^\/profile\/zotracer-research\/backups\/codex-/);
  assert.equal(f.disk.get(backup), original);
  assert.equal(config, f.file);
  const output = f.disk.get(config);
  assert.equal(
    output
      .replace(url, "http://127.0.0.1:23124/PRIVATE")
      .replace(/Bearer [^"]+/, "PRIVATE"),
    original,
  );
  const credential =
    parse(output).mcp_servers.zotracer.http_headers.Authorization;
  assert.ok(credential.endsWith(f.secrets.get("research/codex")));
  assert.doesNotMatch(
    JSON.stringify([f.server.status(), f.previews]),
    /PRIVATE|Bearer|profile\/|[0-9a-f]{32}/,
  );
  assert.equal(await f.configure(), "current");
  assert.equal(f.writes.length, 2);
  assert.ok(f.server.status().undoable.includes("codex"));
  await f.server.undoConfiguration("codex");
  assert.equal(f.disk.get(config), original);
  assert.equal(f.server.status().paired.length, 0);
  assert.equal(f.secrets.size, 0);
});

test("WorkBuddy edits JSONC leaves only, recognizes dynamic routing and preserves hooks, comments and unrelated headers", async () => {
  const f = setup(
    "workbuddy",
    `{
    // PRIVATE
    "mcpServers": {
      "beaver-zotero": {"command":"python3","args":["/PRIVATE/beaver_proxy.py"]},
      "zotracer":{"type":"http","url":"${url}","headers":{"X-Custom":"keep","Authorization":"PRIVATE"}, "disabled":true}
    },
    "rules": ["private"],
  }`,
  );
  const { hookConfig } = loadTS("src/modules/mcpConfig.ts");
  const hook = hookConfig(
    "workbuddy",
    undefined,
    f.files.root + "/mcp-activity.cjs",
  ).change(true, "/bin/node");
  f.disk.set("/home/u/.workbuddy/settings.json", hook);
  f.disk.set(f.files.root + "/port", "23124");
  assert.equal(await f.configure(), "applied");
  const preview = f.previews[0];
  assert.equal(preview.dynamic, true);
  assert.equal(preview.hookPort, 23124);
  assert.equal(preview.disabled, true);
  assert.doesNotMatch(JSON.stringify(preview), /PRIVATE|Bearer/);
  const out = f.disk.get(f.file);
  assert.match(out, /\/\/ PRIVATE/);
  const config = jsonc.parse(out);
  assert.equal(config.mcpServers.zotracer.headers["X-Custom"], "keep");
  assert.equal(config.mcpServers.zotracer.disabled, true);
  assert.deepEqual(config.rules, ["private"]);
  assert.equal(f.disk.get("/home/u/.workbuddy/settings.json"), hook);
  assert.equal(f.writes.length, 2);
});

test("new personal file is the only write, rollback refuses edits, revocation invalidates rollback", async () => {
  const f = setup("workbuddy");
  await f.configure();
  assert.deepEqual(f.writes, [f.file]);
  const out = f.disk.get(f.file);
  assert.equal(JSON.parse(out).mcpServers.zotracer.type, "http");
  f.disk.set(f.file, out + " ");
  await assert.rejects(f.server.undoConfiguration(f.client));
  assert.equal(f.disk.get(f.file), out + " ");
  f.disk.set(f.file, out);
  await f.server.revoke(f.client);
  await assert.rejects(f.server.undoConfiguration(f.client));
  assert.equal(f.disk.get(f.file), out);
  assert.equal(f.secrets.size, 0);
});

test("switch from stdio needs explicit approval and leaves one transport", async () => {
  for (const [client, source] of [
    [
      "codex",
      '[mcp_servers.zotracer]\ncommand = "PRIVATE"\nargs = ["-IB","PRIVATE"]\n',
    ],
    [
      "workbuddy",
      '{"mcpServers":{"zotracer":{"command":"PRIVATE","args":["PRIVATE"],"type":"stdio"}}}',
    ],
  ]) {
    const f = setup(client, source);
    await f.configure(() => false);
    assert.equal(f.writes.length, 0);
    assert.equal(f.previews[0].conflict, true);
    assert.equal(f.previews[0].previousTransport, "stdio");
    assert.doesNotMatch(JSON.stringify(f.previews), /PRIVATE/);
    await f.configure();
    assert.doesNotMatch(f.disk.get(f.file), /PRIVATE|command|args|stdio/);
    assert.ok(f.disk.get(f.file).includes(url));
  }
});

test("unrecognized, ambiguous, linked, or redirected settings fail closed without disclosing the source", async () => {
  for (const [client, source] of [
    ["codex", "malformed PRIVATE"],
    ["codex", '[mcp_servers.zotracer]\nurl="PRIVATE"\nurl="other"'],
    ["codex", '[mcp_servers.zotracer]\nbearer_token_env_var="PRIVATE"'],
    ["codex", '[mcp_servers.zotracer]\ncommand="PRIVATE"\nurl="PRIVATE"'],
    ["codex", '[mcp_servers.zotracer]\ncommand="old"\nenv_vars=["PRIVATE"]'],
    ["workbuddy", '{"mcpServers": {"zotracer": {}, "zotracer":"PRIVATE"}}'],
    ["workbuddy", '{"mcpServers": ["PRIVATE"]}'],
    [
      "workbuddy",
      '{"mcpServers":{"zotracer":{"headers":{"authorization":"PRIVATE","Authorization":"PRIVATE"}}}}',
    ],
  ]) {
    const f = setup(client, source);
    await assert.rejects(f.configure(), (e) => !String(e).includes("PRIVATE"));
    assert.equal(f.writes.length + f.previews.length + f.secrets.size, 0);
  }
  for (const change of [
    (f) => (f.files.env = () => "/shared/project"),
    (f) =>
      (f.files.read = async () => {
        throw Error("PRIVATE");
      }),
    (f) => (f.files.exists = async () => false),
    (f) => f.disk.set("/home/u/.codex/.git", "repo"),
  ]) {
    const f = setup();
    change(f);
    await assert.rejects(f.configure(), (e) => !String(e).includes("PRIVATE"));
    assert.equal(f.writes.length + f.previews.length + f.secrets.size, 0);
  }
});

test("a change during approval, backup failure or changed server prevents installation", async () => {
  for (const change of [
    (f) => f.disk.set(f.file, "changed"),
    (f) => (f.Zotero.Server.port = 23124),
    (f) =>
      (f.files.write = async () => {
        throw Error("PRIVATE");
      }),
  ]) {
    const f = setup();
    await assert.rejects(
      f.configure(() => {
        change(f);
        return true;
      }),
      (e) => !String(e).includes("PRIVATE"),
    );
    assert.equal(f.secrets.size, 0);
    assert.equal(f.server.status().paired.length, 0);
    assert.ok([original, "changed"].includes(f.disk.get(f.file)));
  }
});

test("a nested Git worktree cannot receive personal configuration or private backups", async () => {
  for (const marker of [
    "/home/u/.git",
    "/profile/.git",
    "/profile/zotracer-research/.git",
    "/profile/zotracer-research/backups/.git",
  ]) {
    const f = setup();
    f.disk.set(marker, "gitdir: PRIVATE");
    await assert.rejects(
      f.configure(),
      (error) => !String(error).includes("PRIVATE"),
      marker,
    );
    assert.equal(f.writes.length, 0);
    assert.equal(f.secrets.size, 0);
    assert.equal(f.disk.get(f.file), original);
  }
});

test("recheck project boundaries after approval and when restoring backups", async () => {
  const f = setup();
  const marker = "/profile/zotracer-research/.git";
  await assert.rejects(
    f.configure(() => {
      f.disk.set(marker, "worktree");
      return true;
    }),
  );
  assert.equal(f.writes.length, 0);
  f.disk.delete(marker);
  await f.configure();
  const after = f.disk.get(f.file);
  f.disk.set(marker, "worktree");
  await assert.rejects(f.server.undoConfiguration("codex"));
  assert.equal(f.disk.get(f.file), after);
  assert.equal(f.secrets.size, 1);
});

test("a changed backup or drift after backup never overwrites the user's file", async () => {
  const f = setup();
  await f.configure();
  f.disk.set(f.writes[0], "PRIVATE");
  const after = f.disk.get(f.file);
  await assert.rejects(f.server.undoConfiguration("codex"));
  assert.equal(f.disk.get(f.file), after);
  const g = setup(),
    write = g.files.write;
  g.files.write = async (...args) => {
    await write(...args);
    if (args[0] !== g.file) g.disk.set(g.file, "changed");
  };
  await assert.rejects(g.configure());
  assert.equal(g.disk.get(g.file), "changed");
  assert.equal(g.secrets.size, 0);
});

test("losing the backup during setup prevents publication and rolls back only our own change", async () => {
  for (const concurrent of [false, true]) {
    const f = setup();
    const save = f.vault.saveMcpToken;
    f.vault.saveMcpToken = async (token, id) => {
      await save(token, id);
      if (!token) return;
      f.disk.set(f.writes[0], "changed backup");
      if (concurrent) f.disk.set(f.file, "new settings");
    };
    await assert.rejects(f.configure());
    assert.equal(f.disk.get(f.file), concurrent ? "new settings" : original);
    assert.equal(f.disk.get(f.writes[0]), "changed backup");
    assert.equal(f.secrets.size, 0);
    assert.equal(f.server.status().paired.length, 0);
  }
});

test("native verification is a permission-gated, path-free prompt with no staging or library access", async () => {
  const f = setup("workbuddy");
  await f.configure();
  const writes = [...f.writes];
  for (const locale of ["zh-CN", "en-US"]) {
    f.Zotero.locale = locale;
    const prompt = f.server.verification("workbuddy");
    assert.match(prompt, /tools\/list/);
    assert.match(prompt, /search_papers\(\{"limit":1\}\)/);
    assert.match(prompt, /单独同意|separate approval/);
    assert.doesNotMatch(
      prompt,
      /profile\/|Bearer|[0-9a-f]{32}|http\.json|http\.toml/,
    );
  }
  assert.deepEqual(f.writes, writes);
  await f.server.undoConfiguration("workbuddy");
  assert.equal(f.disk.has(f.file), false);
  assert.throws(() => f.server.verification("workbuddy"));
});

test("Codex accepts a separate header table while preserving custom fields, comments, dates and the prior pairing", async () => {
  const base = [
    "updated = 2026-12-10",
    "[mcp_servers.zotracer]",
    'url = "http://127.0.0.1:23124/PRIVATE" # endpoint',
    "[mcp_servers.zotracer.http_headers]",
    'X-Tag = "custom" # tag',
    'authorization = "PRIVATE#old" # preserve this comment',
    "[mcp_servers.another]",
    'url = "https://example.org/PRIVATE"',
  ].join("\n");
  const f = setup("codex", base);
  await f.configure();
  const out = f.disk.get(f.file);
  const headers = parse(out).mcp_servers.zotracer.http_headers;
  assert.equal(headers["X-Tag"], "custom");
  assert.ok(headers.authorization.endsWith(f.secrets.get("research/codex")));
  assert.match(out, /# preserve this comment/);
  const oldPair = new Map(f.secrets);
  f.Zotero.Server.port = 23124;
  await f.configure();
  assert.equal(f.previews[1].conflict, true);
  assert.deepEqual([...f.previews[1].fields], ["url"]);
  await f.server.undoConfiguration("codex");
  assert.equal(f.disk.get(f.file), out);
  assert.equal(f.server.status().paired.length, 1);
  assert.deepEqual(f.secrets, oldPair);
});

test("Codex updates only the exact inline authorization key, including quoted keys", async () => {
  for (const [key, name] of [
    ['"Authorization"', "Authorization"],
    ["'authorization'", "authorization"],
    ["AUTHORIZATION", "AUTHORIZATION"],
  ]) {
    const source = [
      "[mcp_servers.zotracer]",
      'url = "' + url + '"',
      'http_headers = { X-Authorization = "keep", Other = ", Authorization = \'keep\'", ' +
        key +
        " = 'old#value' } # trailing comment",
      "",
    ].join("\r\n");
    const f = setup("codex", source);
    assert.equal(await f.configure(), "applied");
    const after = f.disk.get(f.file);
    const headers = parse(after).mcp_servers.zotracer.http_headers;
    assert.ok(headers[name].endsWith(f.secrets.get("research/codex")));
    assert.equal(
      after.replace(JSON.stringify(headers[name]), "'old#value'"),
      source,
    );
    assert.equal(f.disk.get(f.writes[0]), source);
  }
});

test("third-party query diagnostics never infer a local target from a conflicting remote host", async () => {
  const f = setup(
    "workbuddy",
    JSON.stringify({
      mcpServers: {
        "zotero-mcp": {
          command: "example",
          env: {
            ZOTERO_LOCAL_BASE_URL: "https://example.org/PRIVATE",
            ZOTERO_PORT: "23119",
          },
        },
        "54yyyu-zotero": {
          command: "example",
          env: {
            ZOTERO_HOST: "remote.example.org",
            ZOTERO_PORT: "23124",
          },
        },
      },
    }),
  );
  await f.configure(() => false);
  const [preview] = f.previews;
  assert.deepEqual([...preview.queryPorts], []);
  assert.equal(preview.unknown, true);
  assert.doesNotMatch(JSON.stringify(preview), /PRIVATE|example.org/);
  assert.equal(f.writes.length, 0);
});

test("two confirmed changes in one clock tick keep independent backups and undo the latest change", async () => {
  const clock = { now: () => 1800000000000 };
  for (const [client, source] of [
    ["codex", original],
    ["workbuddy", '{"mcpServers":{}}'],
  ]) {
    const f = setup(client, source, clock);
    assert.equal(await f.configure(), "applied");
    const first = f.disk.get(f.file);
    f.Zotero.Server.port = 23124;
    assert.equal(await f.configure(), "applied");
    const [beforeFirst, , beforeSecond] = f.writes;
    assert.notEqual(beforeFirst, beforeSecond);
    assert.equal(f.disk.get(beforeFirst), source);
    assert.equal(f.disk.get(beforeSecond), first);
    await f.server.undoConfiguration(client);
    assert.equal(f.disk.get(f.file), first);
    assert.equal(f.disk.get(beforeFirst), source);
  }
});

test("loss of pairing storage rolls back the matching snapshot and never clobbers a concurrent edit", async () => {
  for (const concurrent of [false, true]) {
    const f = setup();
    f.vault.saveMcpToken = async (token) => {
      if (!token) return;
      if (concurrent) f.disk.set(f.file, "new settings");
      throw Error("PRIVATE");
    };
    await assert.rejects(f.configure(), (e) => !String(e).includes("PRIVATE"));
    assert.equal(f.disk.get(f.file), concurrent ? "new settings" : original);
    assert.equal(f.disk.get(f.writes[0]), original);
    assert.equal(f.server.status().paired.length, 0);
  }
});

test("personal setup verifies the target is still unlinked after preview and never follows a linked backup directory", async () => {
  for (const link of [
    "/home/u/.codex",
    personal.codex,
    "/profile/zotracer-research",
    "/profile/zotracer-research/backups",
  ]) {
    const f = setup();
    await assert.rejects(
      f.configure(() => {
        f.files.checkPath = (p) => {
          if (p === link) throw Error("PRIVATE");
        };
        return true;
      }),
      (e) => !String(e).includes("PRIVATE"),
    );
    assert.equal(f.writes.length, 0);
  }
});

test("a fake service section in a multiline TOML string cannot receive a credential", async () => {
  const f = setup(
    "codex",
    'description = """\n[mcp_servers.zotracer]\nurl = "PRIVATE"\n"""\n' +
      original.replaceAll("\r\n", "\n"),
  );
  await assert.rejects(f.configure(), (e) => !String(e).includes("PRIVATE"));
  assert.equal(f.writes.length + f.previews.length, 0);
});

test("changed pairing or personal file during confirmation cannot be reported as current or propagated", async () => {
  for (const change of [
    (f) => f.secrets.set("research/workbuddy", "b".repeat(32)),
    (f) => f.disk.set(f.file, "{}"),
  ]) {
    const f = setup("workbuddy");
    await f.configure();
    await assert.rejects(
      f.configure(() => {
        change(f);
        return true;
      }),
    );
    assert.equal(f.writes.length, 1);
  }
});

test("a fresh Codex profile uses the listening endpoint and only the new client credential works until undo", async () => {
  const f = setup();
  f.disk.delete(f.file);
  await f.configure();
  assert.deepEqual(f.writes, [f.file]);
  const config = parse(f.disk.get(f.file)).mcp_servers.zotracer;
  assert.equal(config.url, url);
  const Endpoint = f.Zotero.Server.Endpoints["/zotracer/research/mcp"];
  const ping = async (authorization) =>
    new Endpoint().init({
      method: "POST",
      headers: { host: "127.0.0.1:23119", authorization },
      data: { id: 1, jsonrpc: "2.0", method: "ping" },
    });
  assert.equal((await ping(config.http_headers.Authorization))[0], 200);
  await f.server.undoConfiguration("codex");
  assert.equal(f.disk.has(f.file), false);
  assert.equal(await ping(config.http_headers.Authorization), 401);
});
