const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Supply a fake kujenga package explicitly. -I keeps the real user site,
// PYTHONPATH and the launching directory out of Python's module lookup.
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zt-kujenga-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, "kujenga-mcp.py");
  fs.copyFileSync(
    path.join(__dirname, "../addon/content/kujenga-mcp.py"),
    script,
  );
  const pkg = path.join(root, "zotero_mcp");
  fs.mkdirSync(pkg);
  fs.writeFileSync(
    path.join(pkg, "__init__.py"),
    `import os
from types import SimpleNamespace as Obj

assert os.environ["PYTHON_DOTENV_DISABLED"] == "1"
assert "ZOTERO_API_KEY" not in os.environ
assert os.environ["ZOTERO_LOCAL"] == "true"
assert os.environ["ZOTERO_LIBRARY_ID"] == "0"
assert os.environ["ZOTERO_LIBRARY_TYPE"] == "user"

def get_zotero_client():
    return Obj(local=True, api_key=None, local_api_key=None,
               client=Obj(event_hooks={"request": []}))

original = get_zotero_client
`,
  );
  return (mock, args = []) => {
    fs.writeFileSync(path.join(pkg, "cli.py"), mock);
    return spawnSync(
      "python3",
      [
        "-IB",
        "-c",
        `import os, runpy, sys
from pathlib import Path
sys.argv.pop(0)
sys.path.insert(0, str(Path(sys.argv[0]).parent))
before = dict(os.environ)
runpy.run_path(sys.argv[0])
assert dict(os.environ) == before and "zotero_mcp" not in sys.modules
runpy.run_path(sys.argv[0], run_name="__main__")`,
        script,
        ...args,
      ],
      {
        encoding: "utf8",
        timeout: 10000,
        env: {
          ...process.env,
          ZOTERO_API_KEY: "not-a-real-key",
          ZOTERO_LOCAL: "false",
          ZOTERO_LIBRARY_ID: "99",
          ZOTERO_LIBRARY_TYPE: "group",
        },
      },
    );
  };
}

test("only kujenga reads use the profile port and both ZoTracer markers", (t) => {
  const launch = fixture(t);
  const run = launch(`import sys
from pathlib import Path
from types import SimpleNamespace as Obj
import zotero_mcp as server

def main():
    port = Path(sys.argv[0]).with_name("port")
    for p in ("23124", "24680"):
        port.write_text(p + "\\n")
        z = server.get_zotero_client()
        assert z.endpoint == "http://127.0.0.1:" + p + "/api"
        check, = z.client.event_hooks["request"]
        for suffix in ("items?q=two%20words", "items/ABCD1234/children", "items/ABCD1234/fulltext"):
            r = Obj(method="GET", url=z.endpoint + "/users/0/" + suffix, headers={})
            check(r)
            assert r.headers == {"X-ZoTracer-Skip":"1", "X-ZoTracer-MCP":"kujenga"}

        # The request hook also runs before every redirect.
        for method, url in (
            ("POST", z.endpoint + "/users/0/items"),
            ("GET", z.endpoint + "/users/1/items"),
            ("GET", z.endpoint + "/users/0/../2/items"),
            ("GET", "http://127.0.0.1:23119/api/users/0/items"),
            ("GET", "https://api.zotero.org/users/0/items"),
        ):
            try:
                check(Obj(method=method, url=url, headers={}))
            except ValueError:
                continue
            raise AssertionError(url)
        assert server.original().client.event_hooks["request"] == []
    print("ok")
`);
  if (run.error?.code === "ENOENT") return t.skip("Python 3 unavailable");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), "ok");
});

test("missing or invalid profile ports never fall back to Zotero's default port", (t) => {
  const launch = fixture(t);
  const mock = `import sys
from pathlib import Path
import zotero_mcp as server

def main():
    port = Path(sys.argv[0]).with_name("port")
    for value in (None, "", "0", "-1", "65536", "23119/anything", "23_124"):
        if value is not None:
            port.write_text(value)
        try:
            server.get_zotero_client()
        except (OSError, ValueError):
            continue
        raise AssertionError(value)
    print("ok")
`;
  const run = launch(mock);
  if (run.error?.code === "ENOENT") return t.skip("Python 3 unavailable");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), "ok");
  assert.notEqual(launch(mock, ["--transport", "sse"]).status, 0);
});
