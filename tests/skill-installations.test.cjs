const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { webcrypto } = require("node:crypto");
const { TextEncoder, structuredClone } = global;
const { loadTS } = require("./helpers/sqlite.cjs");
const { researchSkill } = require("../scripts/build-research.mjs");
const id = "zotracer-research";
const marker = ".zotracer-managed.json";
const yaml = "agents/openai.yaml";

function pathToFile(p) {
  return {
    exists: () => fs.existsSync(p),
    isDirectory: () => fs.statSync(p).isDirectory(),
    isSymlink: () => fs.lstatSync(p).isSymbolicLink(),
    remove(recursive) {
      assert.equal(recursive, false);
      fs.rmdirSync(p);
    },
    get parent() {
      return path.dirname(p) === p ? null : pathToFile(path.dirname(p));
    },
  };
}

const {
  changeSkill,
  inspectSkill,
  inspectSkillState,
  skillFingerprint,
  skillDirectory,
  supportsSkill,
} = loadTS("src/modules/skillInstallations.ts", {
  Zotero: {
    File: { pathToFile },
    getMainWindow: () => ({ crypto: webcrypto, TextEncoder }),
  },
});

// Exercise the real connector adapter, including its conditional writes,
// private temp files and non-recursive cleanup, on an isolated home.
async function fixture(t) {
  const home = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "zt-skill-")),
  );
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = {};
  const io = {
    exists: async (p) => fs.existsSync(p),
    getChildren: async (p) => fs.readdirSync(p).map((n) => path.join(p, n)),
    readUTF8: (p) => fs.promises.readFile(p, "utf8"),
    writeUTF8: (p, text) => fs.promises.writeFile(p, text),
    makeDirectory: (p, opts) =>
      fs.promises.mkdir(p, {
        recursive: opts.createAncestors,
        mode: opts.permissions,
      }),
    async createUniqueFile(p, name, mode) {
      const file = path.join(p, name);
      await fs.promises.writeFile(file, "", { flag: "wx", mode });
      return file;
    },
    async move(from, to, options) {
      if (options.noOverwrite) assert.equal(fs.existsSync(to), false);
      return fs.promises.rename(from, to);
    },
    async stat(p) {
      const stat = fs.lstatSync(p);
      return { type: stat.isFile() ? "regular" : "other", size: stat.size };
    },
    async remove(p, options) {
      if (options?.ignoreAbsent && !fs.existsSync(p)) return;
      fs.unlinkSync(p);
    },
  };
  const { localConnectorFiles } = loadTS("src/modules/mcpFiles.ts", {
    Zotero: {
      File: { pathToFile },
      getMainWindow: () => ({
        PathUtils: {
          join: path.join,
          parent: path.dirname,
          filename: path.basename,
        },
        IOUtils: io,
      }),
    },
    Components: {
      interfaces: {},
      classes: {
        "@mozilla.org/file/directory_service;1": {
          getService: () => ({
            get: (k) => ({
              path: k === "Home" ? home : path.join(home, "profile"),
            }),
          }),
        },
        "@mozilla.org/process/environment;1": {
          getService: () => ({ get: (key) => env[key] }),
        },
      },
    },
  });
  const files = localConnectorFiles();
  const skill = await researchSkill();
  const root = skillDirectory(files, "codex", id);
  const check = (bundle = skill) => inspectSkill(files, "codex", bundle);
  const run = (action, bundle = skill) =>
    changeSkill(files, "codex", bundle, action);
  const before = () =>
    ["SKILL.md", yaml, marker].map((n) =>
      fs.readFileSync(path.join(root, n), "utf8"),
    );
  const updated = structuredClone(skill);
  for (const f of updated.files) f.text += "\n# New version\n";
  return { files, io, env, home, skill, updated, root, run, check, before };
}

test("ten clients use individual user skill roots, including TRAE CN and configured homes", async (t) => {
  const { files, home, env } = await fixture(t);
  const locations = {
    codex: ".codex",
    "claude-code": ".claude",
    cursor: ".cursor",
    antigravity: ".gemini/config",
    "deepseek-harness": ".dsh",
    "grok-build": ".grok",
    "gemini-cli": ".gemini",
    "minimax-code": ".minimax",
    workbuddy: ".workbuddy",
    trae: ".trae",
  };
  for (const [client, dir] of Object.entries(locations)) {
    assert.equal(supportsSkill(files, client), true);
    assert.equal(
      skillDirectory(files, client, id),
      path.join(home, dir, "skills", id),
    );
  }
  fs.mkdirSync(path.join(home, ".trae-cn"));
  assert.equal(
    skillDirectory(files, "trae", id),
    path.join(home, ".trae-cn", "skills", id),
  );
  const custom = {
    codex: "CODEX_HOME",
    "claude-code": "CLAUDE_CONFIG_DIR",
    "deepseek-harness": "DSH_HOME",
    workbuddy: "WORKBUDDY_CONFIG_DIR",
    "minimax-code": "MINIMAX_DATA_DIR",
  };
  for (const [client, key] of Object.entries(custom)) {
    env[key] = path.join(home, key);
    assert.equal(
      skillDirectory(files, client, id),
      path.join(home, key, "skills", id),
    );
    env[key] = "../project";
    assert.equal(supportsSkill(files, client), false);
    env[key] = path.join(home, "unsafe") + "/..";
    assert.equal(supportsSkill(files, client), false);
  }
  const win = {
    ...files,
    win: true,
    home: "C:\\Users\\u",
    join: path.win32.join,
  };
  env.CODEX_HOME = "D:\\personal skills";
  assert.equal(
    skillDirectory(win, "codex", id),
    "D:\\personal skills\\skills\\" + id,
  );
  assert.equal(
    skillDirectory(win, "antigravity", id),
    "C:\\Users\\u\\.gemini\\config\\skills\\" + id,
  );
  assert.equal(supportsSkill(files, "proxy"), false);
});

test("installation, updates and removal are scoped to one agent and one skill", async (t) => {
  const { files, skill, updated, root, run, check, before } = await fixture(t);
  assert.equal(await check(), "available");
  assert.equal(fs.existsSync(root), false);
  assert.equal(await run("install"), "installed");
  assert.equal(await check(), "installed");
  const old = before();
  assert.deepEqual(
    old.slice(0, 2),
    skill.files.map((f) => f.text),
  );
  assert.equal(old[2].includes(root), false);
  assert.equal(await check(updated), "update");
  const other = structuredClone(skill);
  other.frontmatter.name = "zotracer-example-two";
  await changeSkill(files, "cursor", skill, "install");
  await run("install", other);
  await run("update", updated);
  assert.equal(await check(updated), "installed");
  assert.deepEqual(
    before().slice(0, 2),
    updated.files.map((f) => f.text),
  );
  assert.equal(await run("remove", updated), "available");
  assert.equal(fs.existsSync(root), false);
  assert.equal(await inspectSkill(files, "cursor", skill), "installed");
  assert.equal(await check(other), "installed");
  await run("remove", other);
  await changeSkill(files, "cursor", updated, "remove");
  assert.equal(await inspectSkill(files, "cursor", skill), "available");
});

test("manual copies are protected until explicit adoption; OS metadata survives removal", async (t) => {
  const { root, run, skill, check, updated } = await fixture(t);
  fs.mkdirSync(path.join(root, "agents"), { recursive: true });
  for (const file of skill.files)
    fs.writeFileSync(path.join(root, file.path), file.text);
  fs.writeFileSync(path.join(root, ".DS_Store"), "keep");
  assert.equal(await check(), "existing");
  assert.equal(await check(updated), "modified");
  for (const op of ["install", "update", "remove"])
    await assert.rejects(run(op));
  assert.equal(fs.existsSync(path.join(root, marker)), false);
  assert.equal(await run("adopt"), "installed");
  await assert.rejects(run("adopt"));
  await run("remove");
  assert.equal(fs.readFileSync(path.join(root, ".DS_Store"), "utf8"), "keep");
  assert.deepEqual(fs.readdirSync(root), [".DS_Store"]);
  assert.equal(await check(), "available");
});

test("adoption of a verified older version writes only the receipt and checks concurrent edits", async (t) => {
  const { root, skill, updated, files, before } = await fixture(t);
  fs.mkdirSync(path.join(root, "agents"), { recursive: true });
  for (const file of skill.files)
    fs.writeFileSync(path.join(root, file.path), file.text);
  const versions = new Map([
    [await skillFingerprint(skill), "1.0.0"],
    [await skillFingerprint(updated), "1.1.0"],
  ]);
  const read = () => inspectSkillState(files, "codex", updated, versions);
  const adopt = () =>
    changeSkill(files, "codex", updated, "adopt", versions, "1.0.0");
  const write = files.write;
  const writes = [];
  files.write = async (p, ...args) => {
    writes.push(path.basename(p));
    await write(p, ...args);
  };
  assert.deepEqual(
    { ...(await read()) },
    { status: "existing", version: "1.0.0" },
  );
  assert.equal(await adopt(), "update");
  assert.deepEqual(writes, [marker]);
  assert.deepEqual(
    before().slice(0, 2),
    skill.files.map((f) => f.text),
  );
  assert.deepEqual(
    { ...(await read()) },
    { status: "update", version: "1.0.0" },
  );
  fs.unlinkSync(path.join(root, marker));
  files.write = async (p, value, old) => {
    await write(p, value, old);
    if (value)
      fs.writeFileSync(path.join(root, "SKILL.md"), "independent edit");
  };
  await assert.rejects(adopt());
  assert.equal(fs.existsSync(path.join(root, marker)), false);
  assert.equal(
    fs.readFileSync(path.join(root, "SKILL.md"), "utf8"),
    "independent edit",
  );
  assert.equal((await read()).status, "modified");
});

test("local edits, unrecognized files, partial copies and tampered receipts block writes", async (t) => {
  const { root, run, check, updated, before } = await fixture(t);
  await run("install");
  const baseline = before();
  for (const [name, value] of [
    ["SKILL.md", "new notes"],
    [yaml, "edit"],
    [marker, "{}"],
    [yaml, null],
    ["local.txt", "mine"],
  ]) {
    const target = path.join(root, name);
    const old = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
    if (value === null) fs.unlinkSync(target);
    else fs.writeFileSync(target, value);
    assert.equal(await check(), "modified");
    for (const op of ["install", "update", "adopt", "remove"])
      await assert.rejects(run(op, updated));
    assert.equal(
      fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null,
      value,
    );
    if (old === null) fs.unlinkSync(target);
    else fs.writeFileSync(target, old);
    assert.deepEqual(before(), baseline);
  }
});

test("malformed skill names and extra files never become filesystem paths", async (t) => {
  const { files, home, run, skill, check } = await fixture(t);
  for (const name of [
    "../escape",
    "zotracer-../target",
    "zotracer-bad\\x",
    ".agents",
    "zotracer-x--y",
    "zotracer-" + "a".repeat(60),
  ]) {
    const bad = { ...skill, frontmatter: { name } };
    assert.equal(skillDirectory(files, "codex", name), undefined);
    assert.equal(await check(bad), "unsupported");
    await assert.rejects(run("install", bad));
  }
  for (const path of [
    marker,
    "../SKILL.md",
    "scripts/setup.sh",
    "agents/openai.yaml",
  ]) {
    const bad = structuredClone(skill);
    bad.files.push({ path, text: "unexpected" });
    await assert.rejects(run("install", bad));
  }
  assert.deepEqual(fs.readdirSync(home), []);
});

test("linked ancestors, files and dangling targets are never changed", async (t) => {
  const { home, root, run, check } = await fixture(t);
  const external = path.join(home, "other");
  fs.mkdirSync(external);
  fs.symlinkSync(external, path.join(home, ".codex"), "junction");
  assert.equal(await check(), "modified");
  await assert.rejects(run("install"));
  assert.deepEqual(fs.readdirSync(external), []);
  if (process.platform === "win32") return;
  fs.unlinkSync(path.join(home, ".codex"));
  await run("install");
  fs.unlinkSync(path.join(root, "SKILL.md"));
  fs.symlinkSync(path.join(external, "missing"), path.join(root, "SKILL.md"));
  assert.equal(await check(), "modified");
  await assert.rejects(run("remove"));
  assert.equal(
    fs.lstatSync(path.join(root, "SKILL.md")).isSymbolicLink(),
    true,
  );
});

test("a failed install, update or removal rolls back only the attempted writes", async (t) => {
  const { run, root, check, updated, files, before } = await fixture(t);
  const write = files.write;
  files.write = async (p, ...args) => {
    if (p === path.join(root, marker)) throw new Error("write denied");
    return write(p, ...args);
  };
  await assert.rejects(run("install"), /denied/);
  assert.equal(await check(), "available");
  files.write = write;
  await run("install");
  const initial = before();
  files.write = async (p, ...args) => {
    if (p === path.join(root, marker)) throw new Error("disk full");
    return write(p, ...args);
  };
  await assert.rejects(run("update", updated), /disk full/);
  assert.deepEqual(before(), initial);
  await assert.rejects(run("remove"), /disk full/);
  assert.deepEqual(before(), initial);
});

test("a concurrent edit survives rollback; a second operation on the same directory is rejected", async (t) => {
  const { root, run, files, check, updated } = await fixture(t);
  const write = files.write;
  const suspended = Promise.withResolvers();
  const resume = Promise.withResolvers();
  await run("install");
  files.write = async (p, ...args) => {
    if (p === path.join(root, marker)) {
      suspended.resolve();
      await resume.promise;
    }
    return write(p, ...args);
  };
  const update = run("update", updated);
  await suspended.promise;
  await assert.rejects(run("remove"), /unavailable/);
  fs.writeFileSync(path.join(root, "SKILL.md"), "changed while copying");
  resume.resolve();
  await assert.rejects(update);
  assert.equal(
    fs.readFileSync(path.join(root, "SKILL.md"), "utf8"),
    "changed while copying",
  );
  assert.equal(await check(), "modified");
});
