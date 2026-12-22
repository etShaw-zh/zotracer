const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync, existsSync } = require("node:fs");
const Ajv = require("ajv");
const YAML = require("yaml");
const { loadTS } = require("./helpers/sqlite.cjs");

const kinds = ["disciplines", "topics", "tasks", "agents"];
function read(file) {
  const path = `registry/${file}`;
  assert.ok(existsSync(path), `Missing registry file: ${path}`);
  return readFileSync(path, "utf8");
}
function catalog() {
  return Object.fromEntries(
    kinds.map((kind) => [kind, YAML.parse(read(`taxonomy/${kind}.yaml`))]),
  );
}

test("four typed vocabularies publish only recognized Agent clients", () => {
  const taxonomy = catalog();
  const validate = new Ajv().compile(
    JSON.parse(read("schemas/taxonomy.schema.json")),
  );
  for (const [kind, data] of Object.entries(taxonomy)) {
    assert.equal(data.kind, kind);
    assert.ok(validate(data), JSON.stringify(validate.errors));
    assert.ok(data.entries.every(({ name }) => name["en-US"] && name["zh-CN"]));
  }
  const { MCP_CLIENTS, isMcpAgent } = loadTS("src/modules/db/mcp.ts");
  assert.deepEqual(
    taxonomy.agents.entries.map((entry) => entry.id).sort(),
    Array.from(MCP_CLIENTS).filter(isMcpAgent).sort(),
  );
  taxonomy.agents.entries[0].id = "proxy";
  assert.equal(validate(taxonomy.agents), false);
  delete taxonomy.tasks.entries[0].name["en-US"];
  assert.equal(validate(taxonomy.tasks), false);
});

test("the CRDC to FORD crosswalk distinguishes 2.10 and 2.1 and allows shared codes", () => {
  const { disciplines } = catalog();
  const validate = new Ajv().compile(
    JSON.parse(read("schemas/taxonomy.schema.json")),
  );
  const groups = disciplines.entries.filter((entry) => entry.parent);
  const mapped = (code) =>
    groups
      .filter((d) => d.ford.includes(code))
      .map((d) => d.crdc)
      .sort();
  assert.deepEqual(mapped("2.1"), ["RDF201"]);
  assert.deepEqual(mapped("2.10"), ["RDF211"]);
  assert.deepEqual(mapped("2.3"), ["RDF202", "RDF204"]);
  assert.equal(new Set(groups.flatMap((d) => d.ford)).size, 42);
  groups[0].ford = ["6.8"];
  assert.equal(validate(disciplines), false);
});

test("CRDC-FOR groups remain separate from domains and multidisciplinary browsing", async () => {
  const data = catalog();
  const { validateTaxonomy } = await import("../scripts/registry/taxonomy.mjs");
  const ids = validateTaxonomy(data);
  const { entries, multidisciplinary } = data.disciplines;
  assert.equal(entries.filter((entry) => !entry.parent).length, 6);
  assert.equal(ids.disciplines.size, 43);
  assert.equal(multidisciplinary["zh-CN"], "综合性期刊");
  assert.ok(!ids.disciplines.has("multidisciplinary"));
  assert.ok(!ids.disciplines.has("social-sciences"));
  const education = entries.find(({ id }) => id === "education");
  assert.equal(education.parent, "social-sciences");
  assert.equal(education.crdc, "RDF503");
  assert.deepEqual(education.ford, ["5.3"]);
  assert.deepEqual(education.openalex, ["3304"]);
  assert.ok(ids.topics.has("educational-technology"));
  assert.ok(ids.tasks.has("academic-writing"));
  assert.ok(ids.agents.has("codex"));
});

test("directions span disciplines, support search aliases and fall back to English", async () => {
  const data = catalog();
  const { taxonomyLabel, validateTaxonomy } = await import(
    "../scripts/registry/taxonomy.mjs"
  );
  const topic = data.topics.entries.find(
    ({ id }) => id === "learning-analytics",
  );
  assert.ok(topic.disciplines.includes("education"));
  assert.ok(topic.disciplines.includes("computer-science"));
  assert.ok(topic.aliases.includes("LA"));
  assert.equal(taxonomyLabel(topic, "zh-CN"), "学习分析");
  assert.equal(taxonomyLabel(topic, "ko-KR"), "Learning Analytics");
  topic.previousIds = ["old-learning-analytics"];
  validateTaxonomy(data);
  data.topics.entries.find((item) => item !== topic).previousIds = [
    "old-learning-analytics",
  ];
  assert.throws(() => validateTaxonomy(data), /topics\.yaml.*previousIds/);
});

test("taxonomy diagnostics identify the file and field of broken links and reused IDs", async () => {
  const data = catalog();
  const { validateTaxonomy } = await import("../scripts/registry/taxonomy.mjs");
  const entries = data.disciplines.entries;
  const education = entries.find(({ id }) => id === "education");
  for (const parent of [
    "education",
    "psychology",
    "missing",
    "natural-sciences",
  ]) {
    education.parent = parent;
    assert.throws(() => validateTaxonomy(data), /disciplines\.yaml.*parent/);
  }
  education.parent = "social-sciences";
  const [a, b] = data.topics.entries;
  for (const id of ["education", "social-sciences", b.id]) {
    const saved = a.id;
    a.id = id;
    assert.throws(() => validateTaxonomy(data), /topics\.yaml.*id/);
    a.id = saved;
  }
  a.disciplines = ["social-sciences"];
  assert.throws(() => validateTaxonomy(data), /topics\.yaml.*disciplines/);
  education.crdc = "RDF102";
  assert.throws(() => validateTaxonomy(data), /disciplines\.yaml.*crdc/);
});
