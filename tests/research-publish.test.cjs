const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { TextEncoder } = require("node:util");
const { createHash } = require("node:crypto");
const { parse } = require("yaml");
const buildComponents = async (...args) =>
  (await import("../scripts/build-components.mjs")).buildComponents(...args);
const { buildResearchSkill } = require("../scripts/build-research.mjs");
const { loadTS } = require("./helpers/sqlite.cjs");

const repo = path.resolve(__dirname, "..");
const workflow = parse(
  fs.readFileSync(
    path.join(repo, ".github/workflows/research-components.yml"),
    "utf8",
  ),
);
const { build, publish } = workflow.jobs;
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const packaged = (out, kind, version) =>
  path.join(out, kind, version + ".json");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-feed-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const folder of ["components", "skills/zotracer-research"]) {
    fs.cpSync(path.join(repo, folder), path.join(root, folder), {
      recursive: true,
    });
  }
  const out = path.join(root, "feed");
  const update = (kind, fields) => {
    const file = path.join(root, "components", kind + ".json");
    fs.writeFileSync(file, JSON.stringify({ ...read(file), ...fields }));
  };
  return {
    root,
    out,
    update,
    build: (target) => buildComponents(out, target, root),
  };
}

// Run only the JSON verifier, with the temporary feed as its working directory.
// No repository checkout, remote, credentials or Git commands are involved.
function verify(out) {
  const step = publish.steps.find((s) => s.name === "Verify data tree");
  const node = /^node --input-type=commonjs <<'NODE'\n([\s\S]+)\nNODE\s*$/.exec(
    step.run,
  );
  assert.ok(node);
  return spawnSync(process.execPath, ["--input-type=commonjs"], {
    cwd: out,
    input: node[1],
    encoding: "utf8",
  });
}

test("manual main-only workflow isolates publication from plugin builds, tags and credentials", () => {
  assert.deepEqual(Object.keys(workflow.on), ["workflow_dispatch"]);
  assert.deepEqual(workflow.on.workflow_dispatch.inputs.target.options, [
    "all",
    "mcp",
    "skill",
  ]);
  assert.equal(workflow.permissions.contents, "read");
  assert.equal(workflow.concurrency["cancel-in-progress"], false);
  for (const job of [build, publish]) {
    assert.match(job.if, /github\.ref == 'refs\/heads\/main'/);
    assert.match(job.if, /github\.repository == 'etShaw-zh\/zotracer'/);
  }
  assert.equal(publish.needs, "build");
  assert.deepEqual(publish.permissions, { contents: "write" });
  assert.equal(build.steps[0].with["persist-credentials"], false);
  const prep = build.steps.map((s) => s.run).join("\n");
  assert.match(prep, /find .* -type l/);
  assert.match(prep, /100644/);
  assert.ok(prep.indexOf("git ls-tree") < prep.indexOf("git archive"));
  assert.match(prep, /node scripts\/build-components\.mjs "\$TARGET"/);
  assert.doesNotMatch(prep, /github\.token|secrets\.|git push/);
  const commands = publish.steps.map((s) => s.run).join("\n");
  assert.doesNotMatch(
    commands,
    /npm |--force|refs\/tags|--tags|release|\+HEAD/,
  );
  assert.match(commands, /git init --initial-branch=component-updates/);
  assert.match(commands, /test "\$\(git rev-parse FETCH_HEAD\)" = "\$BASE"/);
  assert.match(commands, /--diff-filter=a -- mcp\/ skill\//);
  assert.equal(
    publish.steps.filter((s) => s.uses?.startsWith("actions/checkout")).length,
    0,
  );
  assert.ok(
    !JSON.stringify(publish.steps.slice(0, -1)).includes("github.token"),
  );
  const push = publish.steps.at(-1);
  assert.match(push.env.GH_TOKEN, /github\.token/);
  assert.match(push.run, / push origin HEAD:refs\/heads\/component-updates$/);
});

test("production component CLI emits the XPI's Skill and MCP definitions with exact byte digests", async (t) => {
  const { out, root } = fixture(t);
  const cli = spawnSync(
    process.execPath,
    ["scripts/build-components.mjs", "all", out],
    { cwd: repo, encoding: "utf8" },
  );
  assert.equal(cli.status, 0, cli.stderr);
  const index = read(path.join(out, "manifest.json"));
  assert.equal(index.schema, 1);
  assert.deepEqual(Object.keys(index.components).sort(), ["mcp", "skill"]);
  const addon = path.join(root, "content");
  await buildResearchSkill(addon);
  const { bundledDefinitions } = loadTS("src/modules/researchDefinitions.ts");
  const { validateSkill } = loadTS("src/modules/researchSkillUpdate.ts", {
    Zotero: {
      getMainWindow: () => ({
        crypto: require("node:crypto").webcrypto,
        TextEncoder: require("node:util").TextEncoder,
      }),
    },
  });
  for (const [kind, metadata] of Object.entries(index.components)) {
    const file = packaged(out, kind, metadata.version);
    const source = read(path.join(repo, "components", kind + ".json"));
    assert.deepEqual(metadata, {
      version: source.version,
      api: 1,
      sha256: digest(fs.readFileSync(file)),
    });
    if (kind === "mcp") {
      assert.deepEqual(
        read(file),
        JSON.parse(JSON.stringify(bundledDefinitions)),
      );
    } else {
      await validateSkill(read(file));
      assert.deepEqual(read(file), {
        ...source,
        skill: read(path.join(addon, "research-skill.json")),
      });
    }
  }
  const result = verify(out);
  assert.equal(result.status, 0, result.stderr);
});

test(
  "component CLI rejects linked output directories and files",
  { skip: process.platform === "win32" },
  async (t) => {
    const { out, root, build } = fixture(t);
    fs.mkdirSync(out);
    const other = path.join(root, "outside");
    fs.mkdirSync(other);
    const dest = path.join(out, "mcp");
    fs.symlinkSync(other, dest);
    await assert.rejects(build("mcp"), /output path/);
    assert.deepEqual(fs.readdirSync(other), []);
    fs.unlinkSync(dest);
    fs.symlinkSync(path.join(other, "file"), path.join(out, "manifest.json"));
    await assert.rejects(build("skill"), /output path/);
  },
);

test("each component can publish first, retain old packages and leave the other component unchanged", async (t) => {
  for (const kind of ["mcp", "skill"]) {
    const { out, build, update } = fixture(t);
    const other = kind === "mcp" ? "skill" : "mcp";
    update(kind, { version: "1.9.0" });
    const first = await build(kind);
    assert.deepEqual(Object.keys(first.components), [kind]);
    assert.ok(!fs.existsSync(path.join(out, other)));
    assert.equal(verify(out).status, 0);
    const oldFile = packaged(out, kind, "1.9.0");
    const old = fs.readFileSync(oldFile);
    const second = await build(other);
    const otherFile = packaged(out, other, second.components[other].version);
    const otherBytes = fs.readFileSync(otherFile);
    update(kind, { version: "1.10.0" });
    update(other, { version: "9.9.9" });
    const next = await build(kind);
    assert.equal(next.components[kind].version, "1.10.0");
    assert.deepEqual(next.components[other], second.components[other]);
    assert.deepEqual(fs.readFileSync(oldFile), old);
    assert.deepEqual(fs.readFileSync(otherFile), otherBytes);
    assert.equal(fs.existsSync(packaged(out, other, "9.9.9")), false);
    assert.deepEqual(await build(kind), next);
    assert.equal(verify(out).status, 0);
  }
});

test("a changed issued version, rollback or invalid target leaves data intact", async (t) => {
  const { root, out, update, build } = fixture(t);
  for (const kind of ["skill", "mcp"]) update(kind, { version: "2.0.0" });
  await build("all");
  const snapshot = () =>
    Object.fromEntries(
      ["manifest.json", "mcp/2.0.0.json", "skill/2.0.0.json"].map((f) => [
        f,
        digest(fs.readFileSync(path.join(out, f))),
      ]),
    );
  const before = snapshot();
  fs.appendFileSync(
    path.join(root, "skills/zotracer-research/SKILL.md"),
    "\nLocal change\n",
  );
  await assert.rejects(build("skill"), /version/);
  update("skill", { version: "2.0.1" });
  update("mcp", { title: "Changed" });
  await assert.rejects(build("all"), /version/);
  assert.ok(!fs.existsSync(packaged(out, "skill", "2.0.1")));
  update("mcp", { version: "1.99.99" });
  await assert.rejects(build("mcp"), /version/);
  update("mcp", { version: "../../other" });
  await assert.rejects(build("mcp"), /metadata/);
  await assert.rejects(build("plugin"));
  assert.deepEqual(snapshot(), before);
  assert.equal(verify(out).status, 0);
});

test("publication gate rejects symlinks, extra paths, stale metadata and altered bytes", async (t) => {
  const { out, build } = fixture(t);
  const manifest = await build("all");
  const file = packaged(out, "mcp", manifest.components.mcp.version);
  const original = fs.readFileSync(file);
  fs.appendFileSync(file, " ");
  assert.notEqual(verify(out).status, 0);
  await assert.rejects(build("mcp"), /version/);
  fs.writeFileSync(file, original);
  const extra = path.join(out, "unexpected.js");
  fs.writeFileSync(extra, "");
  assert.notEqual(verify(out).status, 0);
  fs.unlinkSync(extra);
  if (process.platform !== "win32") {
    fs.symlinkSync(file, packaged(out, "mcp", "0.0.0"));
    assert.notEqual(verify(out).status, 0);
    fs.unlinkSync(packaged(out, "mcp", "0.0.0"));
  }
  delete manifest.components.skill;
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest));
  assert.notEqual(verify(out).status, 0);
});

test("an optional multi-skill catalog builds real, separately versioned data without altering the bundled skill", async (t) => {
  const { out, root, build } = fixture(t);
  const before = await build("all");
  assert.equal(before.skills, undefined);
  const config = path.join(root, "components", "skills.json");
  const catalog = {};
  for (const id of ["zotracer-one", "zotracer-two"]) {
    catalog[id] = {
      api: 1,
      version: "1.0.0",
      name: { en: id, zh: "示例" },
      description: { en: "Test only", zh: "仅供测试" },
    };
    const folder = path.join(root, "skills", id);
    fs.cpSync(path.join(root, "skills/zotracer-research"), folder, {
      recursive: true,
    });
    const md = path.join(folder, "SKILL.md");
    fs.writeFileSync(
      md,
      fs.readFileSync(md, "utf8").replaceAll("zotracer-research", id),
    );
  }
  fs.writeFileSync(config, JSON.stringify(catalog));
  const index = await build("skill");
  assert.deepEqual(index.components, before.components);
  assert.deepEqual(Object.keys(index.skills), Object.keys(catalog));
  const { manifest, verifyPayload } = loadTS(
    "src/modules/researchUpdateFeed.ts",
    {
      Zotero: {
        getMainWindow: () => ({
          crypto: require("node:crypto").webcrypto,
          TextEncoder,
        }),
      },
    },
  );
  const { validateSkill } = loadTS("src/modules/researchSkillUpdate.ts", {
    Zotero: {
      getMainWindow: () => ({
        crypto: require("node:crypto").webcrypto,
        TextEncoder,
      }),
    },
  });
  const parsed = manifest(
    fs.readFileSync(path.join(out, "manifest.json"), "utf8"),
  );
  for (const [id, release] of Object.entries(parsed.skills)) {
    const text = fs.readFileSync(
      packaged(out, "skills/" + id, release.version),
      "utf8",
    );
    const value = await verifyPayload("skill", release, text);
    const checked = await validateSkill(value, id);
    assert.equal(checked.frontmatter.name, id);
    await assert.rejects(validateSkill(value));
  }
  assert.equal(verify(out).status, 0);
  const oldFile = packaged(out, "skills/zotracer-one", "1.0.0");
  const old = fs.readFileSync(oldFile);
  fs.appendFileSync(
    path.join(root, "skills/zotracer-one/SKILL.md"),
    "\nA fresh revision\n",
  );
  await assert.rejects(build("skill"), /version/);
  catalog["zotracer-one"].version = "1.1.0";
  catalog["zotracer-two"].version = "1.2.0";
  fs.writeFileSync(config, JSON.stringify(catalog));
  const updated = await build("zotracer-one");
  assert.equal(updated.skills["zotracer-one"].version, "1.1.0");
  assert.equal(updated.skills["zotracer-two"].version, "1.0.0");
  assert.deepEqual(old, fs.readFileSync(oldFile));
  const result = verify(out);
  assert.equal(result.status, 0, result.stderr);
  fs.appendFileSync(packaged(out, "skills/zotracer-one", "1.1.0"), " ");
  assert.notEqual(verify(out).status, 0);
  fs.writeFileSync(
    config,
    JSON.stringify({ "zotracer-../unsafe": catalog["zotracer-two"] }),
  );
  await assert.rejects(build("skill"), /metadata/);
});
