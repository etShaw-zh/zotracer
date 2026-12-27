const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadTS } = require("./helpers/sqlite.cjs");
const { inspectPythonServices } = loadTS("src/modules/mcpPythonServices.ts");
const absent = { "54yyyu": "undetected", kujenga: "undetected" };

function fixture(os = "linux") {
  const win = os === "win";
  const { join, dirname, basename } = win ? path.win32 : path.posix;
  const home = win ? "C:\\Users\\test" : "/home/test";
  const profile = join(home, "profile");
  const contents = new Map();
  const blocked = new Set();
  const visited = [];
  function add(file, value = "") {
    contents.set(file, value);
    while (file !== dirname(file)) {
      file = dirname(file);
      contents.set(file, null);
    }
  }
  function install(prefix, pkg, pip = false) {
    const root = join(home, ...prefix.split("/"));
    const site = win
      ? pip
        ? join(root, "site-packages")
        : join(root, "Lib", "site-packages")
      : join(
          root,
          "lib",
          pip && os === "mac" ? "python" : "python3.12",
          "site-packages",
        );
    const executable = win
      ? join(root, "Scripts", "zotero-mcp.exe")
      : join(root, "bin", "zotero-mcp");
    const metadata = join(
      site,
      pkg.replaceAll("-", "_") + "-1.2.0.dist-info",
      "METADATA",
    );
    const module = join(site, "zotero_mcp", "__init__.py");
    add(executable, "executable");
    add(module);
    add(
      metadata,
      "Metadata-Version: 2.4\nName: " + pkg + "\nVersion: 1.2.0\n\nPRIVATE",
    );
    return { executable, metadata, module, site };
  }
  const files = {
    home,
    profile,
    win,
    mac: os === "mac",
    join,
    checkPath(file) {
      if (blocked.has(file)) throw Error("PRIVATE link");
    },
    async exists(file) {
      visited.push(file);
      return contents.has(file);
    },
    async childNames(dir) {
      visited.push(dir);
      return [...contents.keys()]
        .filter((p) => dirname(p) === dir)
        .map((p) => basename(p));
    },
    async executable(file) {
      visited.push(file);
      return contents.get(file) === "executable";
    },
    async read(file) {
      visited.push(file);
      if (basename(file) !== "METADATA") throw Error("Unexpected read");
      return contents.get(file);
    },
  };
  return {
    add,
    install,
    contents,
    blocked,
    visited,
    files,
    scan: async () => ({ ...(await inspectPythonServices(files)) }),
  };
}

test("uv, pipx and the profile environment identify only the matching Python distribution", async () => {
  for (const [os, prefix, id] of [
    ["linux", ".local/share/uv/tools/zotero-mcp-server", "54yyyu"],
    ["linux", ".local/share/pipx/venvs/zotero-mcp", "kujenga"],
    ["mac", ".local/pipx/venvs/zotero-mcp-server", "54yyyu"],
    ["mac", "profile/kujenga-mcp/venv", "kujenga"],
    ["win", "AppData/Roaming/uv/tools/zotero-mcp-server", "54yyyu"],
    ["win", "pipx/venvs/zotero-mcp", "kujenga"],
  ]) {
    const f = fixture(os);
    f.install(prefix, id === "kujenga" ? "zotero-mcp" : "zotero-mcp-server");
    assert.deepEqual(await f.scan(), { ...absent, [id]: "installed" }, prefix);
  }
});

test("user pip sites on Linux, macOS and Windows require a matching package and launcher", async () => {
  for (const [os, prefix] of [
    ["linux", ".local"],
    ["mac", "Library/Python/3.12"],
    ["win", "AppData/Roaming/Python/Python312"],
  ]) {
    const f = fixture(os);
    const { executable } = f.install(prefix, "zotero-mcp-server", true);
    assert.deepEqual(
      await f.scan(),
      { ...absent, "54yyyu": "installed" },
      prefix,
    );
    f.contents.delete(executable);
    assert.deepEqual(await f.scan(), absent);
  }
});

test("a shared launcher, profile wrapper or stale distribution directory cannot prove installation", async () => {
  const f = fixture();
  f.add("/home/test/.local/bin/zotero-mcp", "executable");
  f.add("/home/test/profile/zotracer-mcp/kujenga-mcp.py");
  assert.deepEqual(await f.scan(), absent);
  const { metadata, module } = f.install(
    ".local/share/uv/tools/zotero-mcp",
    "zotero-mcp",
  );
  f.contents.set(
    metadata,
    "Name: unrelated\nVersion: 1.2.0\n\nName: zotero-mcp",
  );
  assert.deepEqual(await f.scan(), absent);
  f.contents.set(metadata, "Name: zotero-mcp\nVersion: 1.2.0");
  f.contents.delete(module);
  assert.deepEqual(await f.scan(), absent);
  assert.ok(!f.visited.includes(f.files.home));
});

test("unsafe paths and unreadable metadata affect only their package, with independent positive evidence taking precedence", async () => {
  const f = fixture();
  const { metadata } = f.install("profile/kujenga-mcp/venv", "zotero-mcp");
  f.blocked.add(metadata);
  f.install(".local/share/pipx/venvs/zotero-mcp-server", "zotero-mcp-server");
  assert.deepEqual(await f.scan(), {
    "54yyyu": "installed",
    kujenga: "unknown",
  });
  assert.ok(!f.visited.includes(metadata));
  f.install(".local/share/uv/tools/zotero-mcp", "zotero-mcp");
  assert.deepEqual(await f.scan(), {
    "54yyyu": "installed",
    kujenga: "installed",
  });
});

test("a shared pip launcher affects only the distribution present in that site", async () => {
  const f = fixture();
  const { executable } = f.install(".local", "zotero-mcp-server", true);
  f.blocked.add(executable);
  assert.deepEqual(await f.scan(), { ...absent, "54yyyu": "unknown" });
  assert.ok(!f.visited.includes(executable));
});

test("a failed metadata read cannot hide a working installation or leak its error", async () => {
  const f = fixture();
  const { metadata, site } = f.install(".local", "zotero-mcp-server", true);
  const read = f.files.read;
  f.files.read = async (p) => {
    if (p === metadata) throw Error("PRIVATE");
    return read(p);
  };
  assert.deepEqual(await f.scan(), { ...absent, "54yyyu": "unknown" });
  f.add(
    site + "/zotero_mcp_server-1.3.0.dist-info/METADATA",
    "Name: zotero-mcp-server\r\nVersion: 1.3.0\r\n",
  );
  assert.deepEqual(await f.scan(), { ...absent, "54yyyu": "installed" });
});
