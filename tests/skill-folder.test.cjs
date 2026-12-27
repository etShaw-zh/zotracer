const { test } = require("node:test");
const assert = require("node:assert/strict");
const { posix: path } = require("node:path");
const { loadTS } = require("./helpers/sqlite.cjs");

const id = "zotracer-research";
const extra = "zotracer-extra";
const home = "/home/reader";
const client = path.join(home, ".codex");
const folder = path.join(client, "skills", id);
const entry = path.join(folder, "SKILL.md");
const markdown = (name) => "---\nname: " + name + "\n---\n# Personal notes\n";

function fixture() {
  const directories = new Set();
  const links = new Set();
  const files = new Map();
  const opened = [];
  const env = {};
  const detected = new Set([client]);
  function install(file, name) {
    files.set(file, markdown(name));
    for (let p = path.dirname(file); ; p = path.dirname(p)) {
      directories.add(p);
      if (p === "/") break;
    }
  }
  install(entry, id);
  function pathToFile(p) {
    return {
      exists: () => directories.has(p) || files.has(p),
      isFile: () => files.has(p),
      isDirectory: () => directories.has(p),
      isSymlink: () => links.has(p),
      get parent() {
        return p === "/" ? null : pathToFile(path.dirname(p));
      },
    };
  }
  const adapter = {
    home,
    profile: "/profile",
    join: path.join,
    env: (key) => env[key] || "",
    exists: async (p) => detected.has(p),
    read: async (p) => files.get(p),
  };
  const Zotero = {
    Prefs: { get: () => undefined },
    File: { pathToFile, reveal: async (p) => opened.push(p) },
    launchFile: () => assert.fail("Must never launch a file"),
  };
  const { ResearchServer } = loadTS("src/modules/researchServer.ts", {
    Zotero,
  });
  const server = new ResearchServer({}, {}, "test", { files: () => adapter });
  const open = (agent = "codex", name = id) =>
    server.openSkillFolder(agent, name);
  return {
    open,
    opened,
    directories,
    files,
    links,
    detected,
    install,
    server,
    adapter,
    env,
  };
}

test("the dashboard can reveal a manual skill without pairing, enabling MCP or changing the file", async () => {
  const { open, files, opened, env, install, detected } = fixture();
  await open();
  assert.deepEqual(opened, [entry]);
  assert.deepEqual([...files], [[entry, markdown(id)]]);
  env.CODEX_HOME = "/alternate profile";
  detected.add(env.CODEX_HOME);
  const other = path.join(env.CODEX_HOME, "skills", id, "SKILL.md");
  install(other, id);
  await open();
  assert.deepEqual(opened, [entry, other]);
});

test("only a detected client and an exact current catalog entry can be revealed", async () => {
  const { open, opened, detected, server, install } = fixture();
  const target = path.join(client, "skills", extra, "SKILL.md");
  install(target, extra);
  for (const [agent, name] of [
    ["proxy", id],
    ["other", id],
    ["codex", extra],
    ["codex", entry],
    ["codex", "../" + id],
    ["codex", "zotracer-other/../../" + id],
  ])
    await assert.rejects(open(agent, name));
  detected.clear();
  await assert.rejects(open());
  assert.deepEqual(opened, []);
  detected.add(client);
  server.updates.getState = () => ({
    skills: [{ id: extra, version: "1.0.0" }],
  });
  await open("codex", extra);
  assert.deepEqual(opened, [target]);
  server.stop();
  await assert.rejects(open());
  assert.deepEqual(opened, [target]);
});

test("no symlink, missing or unrelated skill entry can resolve to a folder action", async () => {
  const { open, opened, directories, files, links } = fixture();
  for (const p of [home, client, path.dirname(folder), folder, entry]) {
    links.add(p);
    await assert.rejects(open());
    links.clear();
  }
  files.set(entry, markdown(extra));
  await assert.rejects(open());
  files.delete(entry);
  await assert.rejects(open());
  directories.add(entry);
  await assert.rejects(open());
  assert.deepEqual(opened, []);
});

test("a stale request cannot reveal a target changed during inspection", async () => {
  const { open, opened, links, adapter, server } = fixture();
  await server.updates.ready;
  const read = adapter.read;
  adapter.read = async (p) => {
    links.add(folder);
    return read(p);
  };
  await assert.rejects(open());
  links.clear();
  adapter.read = async (p) => {
    server.stop();
    return read(p);
  };
  await assert.rejects(open());
  assert.deepEqual(opened, []);
});
