const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const YAML = require("yaml");

const root = path.resolve(__dirname, "../registry");
const fixtures = path.join(root, "fixtures");
const registry = () => import("../scripts/registry/catalog.mjs");
const validation = () => import("../scripts/registry/validate.mjs");

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-registry-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(root, "taxonomy"), path.join(dir, "taxonomy"), {
    recursive: true,
  });
  function put(rel, data) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof data === "string" ? data : YAML.stringify(data),
    );
  }
  function addJournal(id = "example-education", edit = () => {}) {
    const data = YAML.parse(
      fs.readFileSync(path.join(fixtures, "journals", id + ".yaml"), "utf8"),
    );
    edit(data);
    put("journals/" + data.publisher + "/" + data.journalId + ".yaml", data);
    return data;
  }
  return { dir, put, addJournal };
}

test("continuity reads accept older taxonomy snapshots without newer evidence fields", async (t) => {
  const { readCatalog } = await registry();
  const ws = workspace(t);
  for (const folder of ["journals", "connectors", "skills"])
    fs.mkdirSync(path.join(ws.dir, folder), { recursive: true });
  const taxonomy = YAML.parse(
    fs.readFileSync(path.join(root, "taxonomy", "disciplines.yaml"), "utf8"),
  );
  for (const entry of taxonomy.entries) {
    delete entry.openalexScope;
    delete entry.openalexBasis;
  }
  ws.put("taxonomy/disciplines.yaml", taxonomy);
  assert.throws(() => readCatalog(ws.dir), /openalexBasis/);
  const old = readCatalog(ws.dir, undefined, { legacyTaxonomy: true });
  assert.equal(old.taxonomy.disciplines.entries.length, 49);
  assert.equal(
    old.taxonomy.disciplines.entries.find((entry) => entry.id === "education")
      .openalexBasis,
    undefined,
  );
});

test("registry declares all five data contracts for offline validation", () => {
  for (const key of ["journal", "connector", "skill", "taxonomy", "manifest"]) {
    assert.ok(
      fs.existsSync(path.join(root, "schemas", key + ".schema.json")),
      key,
    );
  }
});

test("tool metadata is declarative, versioned and checked against traversal", async () => {
  const { validateRecord } = await validation();
  for (const kind of ["connector", "skill"]) {
    const tool = YAML.parse(
      fs.readFileSync(path.join(fixtures, kind + ".yaml"), "utf8"),
    );
    const check = (patch) =>
      validateRecord(kind, { ...tool, ...patch }, "test.yaml");
    check({});
    for (const field of [
      "command",
      "args",
      "env",
      "script",
      "installPath",
      "token",
    ]) {
      assert.throws(() => check({ [field]: "unsafe" }), /test\.yaml/);
    }
    for (const version of ["main", "latest", "^1.1", "*"])
      assert.throws(() => check({ version }), /version/);
    for (const source of [
      "file:///home/user",
      "https://secret@host.example/org/repo",
      "https://host.example/org/repo?token=x",
    ])
      assert.throws(() => check({ source }), /source/);
    assert.throws(() => check({ status: "degraded" }), /statusReason|affected/);
    assert.throws(
      () => check({ status: "withdrawn", statusReason: "removed" }),
      /test\.yaml/,
    );
    assert.throws(
      () =>
        check({
          artifact: { method: "shell", url: "file:///tmp/bin", sha256: "bad" },
        }),
      /artifact/,
    );
    if (kind === "skill") {
      for (const resourcePath of [
        "../draft",
        "/skills/x",
        "~/private",
        "skills/../other",
        "C:\\docs",
        "a//b",
        "skills/%2e%2e",
        "skills/.",
        "",
      ]) {
        assert.throws(() => check({ resourcePath }), /resourcePath/);
      }
      check({ resourcePath: "." });
      assert.throws(() => check({ target: "npm:unwanted" }), /test\.yaml/);
    } else {
      for (const target of [
        "npm:example@latest",
        "node run.js",
        "https://a.example/api?secret=x",
      ]) {
        assert.throws(() => check({ target }), /target/);
      }
    }
  }
});

test("manifest identifies every shard, rejects mismatched paths and unknown schemas", async () => {
  const { validateRecord } = await validation();
  const hash = "b".repeat(64);
  const files = Object.fromEntries(
    ["taxonomy", "journals", "connectors", "skills"].map((kind) => [
      kind,
      { path: "v1/" + kind + "." + hash + ".json", sha256: hash, bytes: 2 },
    ]),
  );
  const manifest = {
    schemaVersion: 1,
    revision: "r1",
    generatedAt: "2026-12-22T00:00:00Z",
    minPluginVersion: "2.3.0",
    files,
  };
  const check = (patch) =>
    validateRecord("manifest", { ...manifest, ...patch });
  check({});
  assert.throws(() => check({ schemaVersion: 2 }), /schemaVersion/);
  assert.throws(() => check({ files: {} }), /files/);
  for (const patch of [
    { path: "../escape.json" },
    { path: files.taxonomy.path },
    { bytes: -1 },
    { sha256: "a".repeat(64) },
  ]) {
    assert.throws(
      () =>
        check({ files: { ...files, skills: { ...files.skills, ...patch } } }),
      /skills/,
    );
  }
});

test("only production resources enter the catalog, even when fixtures are valid", async (t) => {
  const { readCatalog } = await registry();
  const { dir, addJournal, put } = workspace(t);
  fs.cpSync(fixtures, path.join(dir, "fixtures"), { recursive: true });
  const empty = readCatalog(dir);
  assert.deepEqual(
    [empty.journals, empty.connectors, empty.skills],
    [[], [], []],
  );
  addJournal();
  addJournal("example-multidisciplinary");
  for (const kind of ["connector", "skill"]) {
    const tool = YAML.parse(
      fs.readFileSync(path.join(fixtures, kind + ".yaml"), "utf8"),
    );
    put(kind + "s/" + tool.id + ".yaml", tool);
    put(kind + "s/draft.yaml", {
      ...tool,
      id: "draft",
      status: "pending",
      source: "https://public.example/author/draft",
    });
  }
  const data = readCatalog(dir);
  assert.equal(data.journals.length, 2);
  assert.equal(data.connectors.length, 1);
  assert.equal(data.skills.length, 1);
  assert.equal(
    data.journals.find((j) => j.journalId === "example-education").sources
      .length,
    2,
  );
});

test("the checked-in catalog validates and contains no reserved example hosts", async () => {
  const { readCatalog } = await registry();
  const { journals, connectors, skills } = readCatalog();
  assert.doesNotMatch(
    JSON.stringify({ journals, connectors, skills }),
    /\.example[/?"]/i,
  );
});

test("proposed sources are not published and known withdrawals survive rollback", async (t) => {
  const { readCatalog } = await registry();
  const { dir, put, addJournal } = workspace(t);
  const skill = YAML.parse(
    fs.readFileSync(path.join(fixtures, "skill.yaml"), "utf8"),
  );
  const file = "skills/" + skill.id + ".yaml";
  put(file, skill);
  const { id, source, resourcePath } = skill;
  addJournal("example-education", (j) => {
    j.sources[0].status = "pending";
  });
  const initial = readCatalog(dir);
  assert.equal(initial.journals[0].sources.length, 1);
  put(file, {
    id,
    source,
    resourcePath,
    status: "withdrawn",
    statusReason: "Retired",
  });
  const retired = readCatalog(dir, initial);
  put(file, skill);
  assert.throws(() => readCatalog(dir, retired), /identity/);
  put(file, {
    id,
    source,
    resourcePath,
    status: "withdrawn",
    statusReason: "Retired",
  });
  addJournal("example-education", (j) => {
    const { sourceId, scope } = j.sources[1];
    j.sources[1] = {
      sourceId,
      scope,
      status: "withdrawn",
      statusReason: "Retired",
    };
  });
  const after = readCatalog(dir, retired);
  addJournal();
  assert.throws(() => readCatalog(dir, after), /sourceId/);
});

test("matching never confuses two tools with the same public identity", async (t) => {
  const { readCatalog } = await registry();
  const { dir, put } = workspace(t);
  const tool = YAML.parse(
    fs.readFileSync(path.join(fixtures, "connector.yaml"), "utf8"),
  );
  put("connectors/" + tool.id + ".yaml", tool);
  const other = {
    ...tool,
    id: "second",
    source: "https://code.example/other/repo",
  };
  put("connectors/second.yaml", other);
  assert.throws(() => readCatalog(dir), /target/);
  put("connectors/second.yaml", {
    ...other,
    target: "npm:other",
    source: tool.source + ".git",
  });
  assert.throws(() => readCatalog(dir), /source/);
  put("connectors/second.yaml", { ...other, target: "npm:other" });
  assert.equal(readCatalog(dir).connectors.length, 2);
  put("connectors/second.yaml", {
    id: "second",
    source: other.source,
    status: "deprecated",
    statusReason: "Use another service",
    replacementId: "missing",
  });
  assert.throws(() => readCatalog(dir), /replacementId/);
});

test("S4 display examples match source metadata without install instructions", async () => {
  const { validateRecord } = await validation();
  for (const kind of ["connector", "skill"]) {
    const [{ tasks, ...first }] = JSON.parse(
      fs.readFileSync(path.join(fixtures, "tools", kind + "s.json"), "utf8"),
    );
    const source = YAML.parse(
      fs.readFileSync(path.join(fixtures, kind + ".yaml"), "utf8"),
    );
    validateRecord(kind, source);
    const { minPluginVersion, license, artifact, ...publicFields } = source;
    assert.deepEqual(publicFields, { ...first, tasks: tasks.map((t) => t.id) });
    assert.equal(artifact.sha256.length, 64);
    for (const property of ["license", "version"]) {
      assert.throws(
        () => validateRecord(kind, { ...source, [property]: undefined }),
        new RegExp(property),
      );
    }
  }
});

test("public source validation reports the location without disclosing private URLs", async () => {
  const { validateRecord } = await validation();
  const journal = YAML.parse(
    fs.readFileSync(
      path.join(fixtures, "journals/example-education.yaml"),
      "utf8",
    ),
  );
  const source = journal.sources[0];
  for (const url of [
    "https://host.local/x",
    "https://publisher.example/feed?%54oKen=private",
    "https://host.internal/secret",
  ]) {
    source.aliases = [url];
    assert.throws(
      () => validateRecord("journal", journal),
      (e) => e.message.includes("aliases") && !e.message.includes(url),
    );
  }
});

test("diagnostics pinpoint the conflicting feed, including aliases and schema fields", async (t) => {
  const { readCatalog } = await registry();
  const { dir, addJournal } = workspace(t);
  addJournal();
  addJournal("example-conflict");
  assert.throws(
    () => readCatalog(dir),
    (error) =>
      /\.yaml.*sources/.test(error.message) &&
      /aliases/.test(error.message) &&
      /example-education/.test(error.message),
  );
  addJournal("example-education", (j) => {
    j.sources[0].sourceId = "";
  });
  assert.throws(
    () => readCatalog(dir),
    /example-education\.yaml.*sources.*sourceId/,
  );
});

test("classifications and tools must reference the shared vocabulary", async (t) => {
  const { readCatalog } = await registry();
  const { dir, put, addJournal } = workspace(t);
  for (const patch of [
    { primary: "missing" },
    { secondary: ["education"] },
    { topics: ["missing"] },
  ]) {
    addJournal("example-education", (j) =>
      Object.assign(j.classification, patch),
    );
    assert.throws(
      () => readCatalog(dir),
      /example-education\.yaml.*classification/,
    );
  }
  addJournal("example-education", (j) => {
    j.sources[0].classification = { primary: "missing" };
  });
  assert.throws(() => readCatalog(dir), /sources.*classification/);
  addJournal();
  const skill = YAML.parse(
    fs.readFileSync(path.join(fixtures, "skill.yaml"), "utf8"),
  );
  for (const field of ["agents", "tasks"]) {
    put("skills/" + skill.id + ".yaml", { ...skill, [field]: ["unknown"] });
    assert.throws(() => readCatalog(dir), new RegExp("yaml.*" + field));
  }
});

test("releases preserve stable IDs and reject silent reassignment after retirement", async (t) => {
  const { readCatalog } = await registry();
  const { dir, put, addJournal } = workspace(t);
  const skill = YAML.parse(
    fs.readFileSync(path.join(fixtures, "skill.yaml"), "utf8"),
  );
  const file = "skills/" + skill.id + ".yaml";
  put(file, skill);
  addJournal();
  const previous = readCatalog(dir);
  put(file, { ...skill, version: "2.0.0", name: "New title" });
  readCatalog(dir, previous);
  put(file, { ...skill, source: "https://example.org/other/project" });
  assert.throws(() => readCatalog(dir, previous), /identity/);
  put(file, skill);
  addJournal("example-education", (j) => {
    j.sources.reverse();
    const [a, b] = j.sources;
    [a.sourceId, b.sourceId] = [b.sourceId, a.sourceId];
  });
  assert.throws(() => readCatalog(dir, previous), /sourceId/);
  addJournal("example-education", (j) => {
    j.sources[1].sourceId = j.sources[0].sourceId;
  });
  assert.throws(() => readCatalog(dir), /sourceId/);
});

test("malformed or duplicate YAML keys never silently replace a resource", async (t) => {
  const { readCatalog } = await registry();
  const { dir, put } = workspace(t);
  put("skills/broken.yaml", "id: a\nid: b\n");
  assert.throws(() => readCatalog(dir), /broken\.yaml/);
});
