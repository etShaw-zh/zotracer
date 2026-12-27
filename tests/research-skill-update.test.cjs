const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const { TextEncoder } = require("node:util");
const path = require("node:path").posix;
const fs = require("node:fs");
const os = require("node:os");
const { loadTS } = require("./helpers/sqlite.cjs");
const { buildResearchSkill } = require("../scripts/build-research.mjs");

const name = "zotracer-research";
const md = "SKILL.md";
const yaml = "agents/openai.yaml";
const codex = "/dev profile/" + name + "/codex/" + name;
const cursor = "/dev profile/" + name + "/cursor/" + name;
const personal = "/home/user/.codex/skills/" + name;

function moduleFor(links = new Set()) {
  const pathToFile = (p) => ({
    exists: () => true,
    isSymlink: () => links.has(p),
    get parent() {
      return p === path.dirname(p) ? null : pathToFile(path.dirname(p));
    },
  });
  return loadTS("src/modules/researchSkillUpdate.ts", {
    Zotero: {
      File: { pathToFile },
      getMainWindow: () => ({ crypto: webcrypto, TextEncoder }),
    },
  });
}

function file(path, text) {
  return {
    path,
    text,
    uri: "skill://" + name + "/" + path,
    mimeType: path === md ? "text/markdown" : "application/yaml",
    size: Buffer.byteLength(text),
    digest: "sha256:" + createHash("sha256").update(text).digest("hex"),
  };
}
function bundle(label) {
  return {
    frontmatter: { name, description: label },
    files: [
      file(
        md,
        "---\nname: " + name + "\ndescription: " + label + "\n---\n# 研究\n",
      ),
      file(
        yaml,
        "interface:\n  display_name: 文献随记\n  short_description: " +
          label +
          "\n",
      ),
    ],
  };
}
const release = (skill) => ({ kind: "skill", api: 1, version: "1.1.0", skill });

test("the actual packaged skill validates, preserving UTF-8 and canonical resource order", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-content-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await buildResearchSkill(dir);
  const packaged = JSON.parse(
    fs.readFileSync(path.join(dir, "research-skill.json"), "utf8"),
  );
  const { validateSkill } = moduleFor();
  const input = global.structuredClone(packaged);
  input.files.reverse();
  const checked = await validateSkill(release(input));
  input.files[0].text = "tampered";
  assert.deepEqual(JSON.parse(JSON.stringify(checked)), packaged);
});

test("reject unknown releases, noncanonical resources, bad hashes, sizes and unsafe metadata", async () => {
  const { validateSkill } = moduleFor();
  const changes = [
    (r) => {
      r.api = 2;
    },
    (r) => {
      r.kind = "hook";
    },
    (r) => {
      r.version = "../1.2";
    },
    (r) => {
      r.skill.files.pop();
    },
    (r) => {
      r.skill.files.push(file("scripts/x.py", "x"));
    },
    (r) => {
      r.skill.files[1] = r.skill.files[0];
    },
    (r) => {
      r.skill.files[0].path = "../SKILL.md";
    },
    (r) => {
      r.skill.files[1].path = "agents\\openai.yaml";
    },
    (r) => {
      r.skill.files[0].uri = "file:///SKILL.md";
    },
    (r) => {
      r.skill.files[0].mimeType = "text/html";
    },
    (r) => {
      r.skill.files[0].text += "!";
      r.skill.files[0].size++;
    },
    (r) => {
      r.skill.files[0].size = r.skill.files[0].text.length;
    },
    (r) => {
      r.skill.files[0].digest = "sha256:" + "0".repeat(64);
    },
    (r) => {
      r.skill.files[0] = file(md, r.skill.files[0].text + "文".repeat(30000));
    },
    (r) => {
      r.skill.frontmatter.name = "other";
    },
    (r) => {
      r.skill.frontmatter.description = "inconsistent";
    },
    (r) => {
      r.skill.files[0] = file(
        md,
        r.skill.files[0].text.replace(
          "description:",
          "hooks: {}\ndescription:",
        ),
      );
    },
    (r) => {
      r.skill.files[1] = file(
        yaml,
        r.skill.files[1].text + "dependencies:\n  tools: []\n",
      );
    },
    (r) => {
      r.skill.files[1] = file(
        yaml,
        r.skill.files[1].text + "  command: whoami\n",
      );
    },
    (r) => {
      r.skill.files[1] = file(
        yaml,
        r.skill.files[1].text +
          "policy:\n  allow_implicit_invocation: 'true'\n",
      );
    },
    (r) => {
      r.skill.files[1] = file(
        yaml,
        r.skill.files[1].text + "---\ndependencies: {}\n",
      );
    },
    (r) => {
      r.skill.files[1] = file(yaml, r.skill.files[1].text + "#".repeat(9000));
    },
  ];
  for (const change of changes) {
    const r = release(bundle("测试"));
    change(r);
    await assert.rejects(validateSkill(r), String(change));
  }
});

function fixture(customHome = "") {
  const links = new Set(),
    disk = new Map(),
    writes = [];
  const previous = bundle("旧版"),
    next = bundle("新版");
  const { syncSkillCopies } = moduleFor(links);
  const files = {
    join: path.join,
    parent: path.dirname,
    home: "/home/user",
    profile: "/dev profile",
    env: (key) => (key === "CODEX_HOME" ? customHome : ""),
    exists: async (p) =>
      disk.has(p) || [...disk.keys()].some((k) => k.startsWith(p + "/")),
    read: async (p) => disk.get(p),
    write: async (p, value, expected) => {
      assert.equal(disk.get(p), expected);
      assert.equal(typeof value, "string");
      writes.push(p);
      disk.set(p, value);
    },
  };
  const put = (root, source = previous) => {
    for (const { path: f, text } of source.files)
      disk.set(path.join(root, f), text);
  };
  const sync = (clients = ["codex", "cursor"]) =>
    syncSkillCopies(files, clients, previous, next);
  return { links, disk, writes, files, previous, next, put, sync };
}

test("sync only complete profile copies, never personal installs, with idempotent rollback", async () => {
  const { disk, put, sync, next, writes } = fixture();
  for (const directory of [codex, personal, cursor]) put(directory);
  disk.set(path.join(codex, "../connection.json"), "private");
  const initial = new Map(disk);
  const { modified, rollback } = await sync(["codex", "codex", "cursor"]);
  assert.equal(modified, false);
  assert.equal(writes.length, 4);
  assert.equal(
    disk.get(path.join(personal, md)),
    initial.get(path.join(personal, md)),
  );
  for (const dir of [codex, cursor])
    for (const f of next.files)
      assert.equal(disk.get(path.join(dir, f.path)), f.text);
  assert.equal((await sync()).modified, false);
  assert.equal(writes.length, 4);
  await rollback();
  await rollback();
  assert.deepEqual(disk, initial);
});

test("leave incomplete, edited or linked folders untouched and never create missing installs", async () => {
  for (const alter of [
    (f) => f.disk.delete(path.join(cursor, yaml)),
    (f) => f.disk.set(path.join(cursor, md), "user edits"),
    (f) => f.disk.set(path.join(cursor, md), f.next.files[0].text),
    (f) => f.links.add(path.join(cursor, yaml)),
    (f) => f.links.add(path.join(cursor, "agents")),
    (f) => f.links.add(path.dirname(cursor)),
  ]) {
    const f = fixture();
    f.put(cursor);
    f.put(codex);
    alter(f);
    const before = new Map(f.disk);
    assert.equal((await f.sync()).modified, true);
    assert.deepEqual(f.writes, [path.join(codex, md), path.join(codex, yaml)]);
    for (const file of [md, yaml])
      assert.equal(
        f.disk.get(path.join(cursor, file)),
        before.get(path.join(cursor, file)),
      );
  }
  const f = fixture();
  f.put(personal);
  assert.equal((await f.sync(["cursor"])).modified, false);
  assert.deepEqual(f.writes, []);
  await assert.rejects(f.sync(["../escape"]));
});

test("ignore personal CODEX_HOME and roll back other copies on I/O errors without clobbering concurrent edits", async () => {
  const alternate = "/custom/skills/" + name;
  const f = fixture("/custom");
  for (const dir of [personal, alternate, codex, cursor]) f.put(dir);
  const initial = new Map(f.disk);
  const write = f.files.write;
  f.files.write = async (p, ...args) => {
    if (p === path.join(cursor, yaml)) throw new Error("I/O");
    await write(p, ...args);
  };
  await assert.rejects(f.sync());
  assert.deepEqual(f.disk, initial);
  f.files.write = write;
  const { rollback } = await f.sync();
  assert.equal(f.disk.get(path.join(alternate, md)), f.previous.files[0].text);
  assert.equal(f.disk.get(path.join(cursor, md)), f.next.files[0].text);
  assert.equal(f.disk.get(path.join(personal, md)), f.previous.files[0].text);
  f.disk.set(path.join(cursor, md), "concurrent");
  await assert.rejects(rollback());
  initial.set(path.join(cursor, md), "concurrent");
  assert.deepEqual(f.disk, initial);
});

test("recopying a setup guide keeps edited and incomplete bundles intact while refreshing the connection", async () => {
  const { stageSetup } = loadTS("src/modules/researchSetup.ts");
  for (const existing of [[md, yaml], [md], [yaml], []]) {
    const f = fixture();
    const old = path.join(codex, "../connection.json");
    f.disk.set(old, "old");
    for (const pathPart of existing)
      f.disk.set(path.join(codex, pathPart), "my edits");
    const stage = () =>
      stageSetup(f.files, "codex", "example", "http://127.0.0.1:23124/", {
        skill: f.next,
        bridge: "adapter",
      });
    await stage();
    assert.notEqual(f.disk.get(old), "old");
    for (const file of f.next.files)
      assert.equal(
        f.disk.get(path.join(codex, file.path)),
        !existing.length
          ? file.text
          : existing.includes(file.path)
            ? "my edits"
            : undefined,
      );
    const count = f.writes.length;
    await stage();
    assert.equal(f.writes.length, count);
  }
});

test("a conflicting edit during first-time staging preserves that edit and restores setup files", async () => {
  const { stageSetup } = loadTS("src/modules/researchSetup.ts");
  const f = fixture();
  const old = path.join(codex, "../connection.json");
  const userFile = path.join(codex, yaml);
  f.disk.set(old, "old");
  f.files.write = async (p, v, before) => {
    if (p === path.join(codex, md) && v !== undefined)
      f.disk.set(userFile, "concurrent");
    if (f.disk.get(p) !== before) throw new Error("Configuration changed");
    if (v === undefined) f.disk.delete(p);
    else f.disk.set(p, v);
  };
  await assert.rejects(
    stageSetup(f.files, "codex", "example", "http://127.0.0.1:23124/", {
      skill: f.next,
      bridge: "adapter",
    }),
    /Configuration changed/,
  );
  assert.deepEqual(
    f.disk,
    new Map([
      [old, "old"],
      [userFile, "concurrent"],
    ]),
  );
});
