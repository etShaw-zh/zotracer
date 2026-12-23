const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");
const { readCatalog } = require("../scripts/registry/catalog.mjs");
const {
  readDiscoveryRules,
} = require("../scripts/registry/discovery-rules.mjs");

const resourcesURL = "../site/scripts/resources.mjs";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const parseYaml = (path) => YAML.parse(readFileSync(path, "utf8"));
const taxonomy = {
  disciplines: parseYaml("registry/taxonomy/disciplines.yaml"),
  topics: parseYaml("registry/taxonomy/topics.yaml"),
  tasks: parseYaml("registry/taxonomy/tasks.yaml"),
  agents: parseYaml("registry/taxonomy/agents.yaml"),
};
const education = parseYaml(
  "registry/fixtures/journals/example-education.yaml",
);
const research = parseYaml(
  "registry/fixtures/journals/example-multidisciplinary.yaml",
);

function shard(kind, data) {
  const text = JSON.stringify(data) + "\n";
  const digest = sha(text);
  return {
    text,
    ref: {
      path: "v1/" + kind + "." + digest + ".json",
      sha256: digest,
      bytes: Buffer.byteLength(text),
    },
  };
}

function mockCatalog() {
  const pieces = {
    taxonomy: shard("taxonomy", taxonomy),
    journals: shard("journals", [education]),
    connectors: shard("connectors", []),
    skills: shard("skills", []),
  };
  const manifest = {
    schemaVersion: 1,
    minPluginVersion: "2.3.0",
    revision: "test-revision",
    generatedAt: "2026-12-23T00:00:00.000Z",
    files: Object.fromEntries(
      Object.entries(pieces).map(([kind, item]) => [kind, item.ref]),
    ),
  };
  const files = new Map([
    ["./registry/manifest.json", JSON.stringify(manifest) + "\n"],
    ...Object.values(pieces).map((item) => [
      "./registry/" + item.ref.path,
      item.text,
    ]),
  ]);
  return { manifest, files };
}

function rulesFixture(journalsSha256, ruleOverrides = {}, indexOverrides = {}) {
  const rule = {
    schemaVersion: 1,
    id: "example-rules",
    platform: "frontiers",
    version: 1,
    status: "active",
    bindings: [{ sourceId: "example-education-online", parameters: {} }],
    ...ruleOverrides,
  };
  const payloadText = JSON.stringify({ journalsSha256, rules: [rule] }) + "\n";
  const digest = sha(payloadText);
  const file = {
    path: "rss/rules." + digest + ".json",
    sha256: digest,
    bytes: Buffer.byteLength(payloadText),
  };
  const index = {
    schemaVersion: 1,
    generatedAt: "2026-12-23T00:00:00.000Z",
    journalsSha256,
    versions: { [rule.id]: rule.version },
    withdrawn: [],
    file,
    ...indexOverrides,
  };
  return {
    index,
    payload: { journalsSha256, rules: [rule] },
    payloadText,
    file,
  };
}

function mockRules(fixture) {
  return new Map([
    ["./registry/rss/manifest.json", JSON.stringify(fixture.index) + "\n"],
    ["./registry/" + fixture.file.path, fixture.payloadText],
  ]);
}

function mockFetch(files) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push([url, options]);
    if (!files.has(url))
      return { ok: false, status: 404, text: async () => "" };
    return { ok: true, status: 200, text: async () => files.get(url) };
  };
  return { fetchImpl, calls };
}

test("site platform metadata uses only reviewed, active and matching publisher hosts", async () => {
  const { buildSiteResources } = await import(
    "../scripts/registry/site-resources.mjs"
  );
  const result = buildSiteResources();
  assert.equal(result.schemaVersion, 1);
  assert.deepEqual(Object.keys(result.platforms).sort(), [
    "frontiers",
    "ojs",
    "springer",
  ]);
  assert.deepEqual(result.releasedClients, { localSupplement: [] });
  const rules = readDiscoveryRules();
  const hosts = new Map(
    rules.map((rule) => [rule.platform, new Set(rule.hosts)]),
  );
  const catalog = readCatalog();
  for (const [sourceId, platform] of Object.entries(result.sources)) {
    assert.ok(result.platforms[platform], sourceId + " unknown platform");
    const entry = catalog.journals
      .flatMap((journal) =>
        journal.sources.map((source) => ({ journal, source })),
      )
      .find(({ source }) => source.sourceId === sourceId);
    assert.ok(entry, sourceId);
    assert.ok(hosts.get(platform).has(new URL(entry.journal.homepage).host));
    assert.ok(hosts.get(platform).has(new URL(entry.source.officialUrl).host));
  }
  assert.equal(result.sources["frontiers-in-psychology-all"], "frontiers");
  assert.equal(result.sources["npj-science-of-learning-all"], undefined);
  assert.equal(result.sources["jime-all"], undefined);
  assert.equal(result.sources["open-praxis-all"], undefined);
});

test("public catalog view mirrors the plugin's search and classification rules", async () => {
  const { createCatalogView } = await import(resourcesURL);
  const capabilities = new Map([
    ["example-education-online", { state: "available", version: "2.4.0" }],
    ["example-education-issue", { state: "pending" }],
  ]);
  const view = createCatalogView({
    journals: [education, research],
    taxonomy,
    platforms: { frontiers: "Frontiers", springer: "Springer" },
    platformSources: { "example-education-online": "frontiers" },
    capabilities,
    lang: "en",
  });
  assert.equal(view.rows.length, 4);
  assert.equal(
    view.rows.some((row) => row.source.sourceId === "example-research-archive"),
    false,
  );
  const all = view.filter({});
  assert.equal(all.sources, 4);
  assert.equal(all.journals, 2);
  assert.equal(all.totalSources, 4);
  assert.equal(view.filter({ search: "Example Education Journal" }).sources, 2);
  assert.equal(view.filter({ search: "00000019" }).sources, 2);
  assert.equal(view.filter({ search: "0000-0019" }).sources, 2);
  assert.equal(view.filter({ search: "example press" }).sources, 4);
  assert.equal(view.filter({ search: "学习分析" }).sources, 3);
  assert.equal(view.filter({ search: "example-press" }).sources, 4);
  assert.equal(view.filter({ domain: "social-sciences" }).sources, 3);
  assert.equal(view.filter({ discipline: "education" }).sources, 3);
  assert.equal(view.filter({ topic: "learning-analytics" }).sources, 3);
  assert.equal(
    view.filter({
      discipline: "education",
      topic: "learning-analytics",
      search: "教育期刊",
    }).sources,
    2,
  );
  assert.equal(view.filter({ platform: "frontiers" }).sources, 1);
  assert.equal(view.filter({ platform: "unknown" }).sources, 3);
  assert.equal(view.filter({ capability: "available" }).sources, 1);
  assert.equal(view.filter({ capability: "pending" }).sources, 1);
  assert.equal(view.filter({ capability: "none" }).sources, 2);
  assert.equal(
    view.filter({ platform: "frontiers", capability: "available" }).sources,
    1,
  );
  assert.equal(
    view.filter({ platform: "frontiers", capability: "none" }).sources,
    0,
  );
  const online = view.rows.find(
    (row) => row.source.sourceId === "example-education-online",
  );
  const issue = view.rows.find(
    (row) => row.source.sourceId === "example-education-issue",
  );
  const topic = view.rows.find(
    (row) => row.source.sourceId === "example-research-education",
  );
  const whole = view.rows.find(
    (row) => row.source.sourceId === "example-research-all",
  );
  assert.equal(online.compatibility, "partial");
  assert.equal(issue.compatibility, "native");
  assert.equal(topic.compatibility, "partial");
  assert.equal(whole.compatibility, "native");
  assert.equal(online.platformName, "Frontiers");
  assert.equal(issue.platformName, null);
  assert.equal(online.verifiedAt, "2026-12-22T00:00:00Z");
  assert.ok(
    view.options.domains.some((item) => item.value === "social-sciences"),
  );
  assert.ok(
    view.options.disciplines.some((item) => item.value === "education"),
  );
  assert.ok(
    view.options.topics.some((item) => item.value === "learning-analytics"),
  );
  assert.equal(view.options.hasUnknownPlatform, true);
});

test("long titles and aliases remain searchable without truncating the source model", async () => {
  const { createCatalogView } = await import(resourcesURL);
  const longTitle = "Journal of ".repeat(20) + "Very Long Educational Research";
  const journal = {
    ...education,
    title: longTitle,
    aliases: ["超长刊名别名测试"],
    sources: education.sources.slice(0, 1).map((source) => ({
      ...source,
      sourceId: "long-source",
    })),
  };
  const view = createCatalogView({ journals: [journal], taxonomy, lang: "zh" });
  assert.equal(view.filter({ search: "超长刊名别名测试" }).sources, 1);
  assert.equal(view.filter({ search: "very long educational" }).sources, 1);
  assert.equal(view.rows[0].journal.title, longTitle);
  assert.equal(view.filter({ search: "missing" }).sources, 0);
});

test("capability markers require matching digests, active bindings and a released client", async () => {
  const { computeCapabilities, loadPublishedRules } = await import(
    resourcesURL
  );
  const { manifest } = mockCatalog();
  const journal = {
    journalId: "example-education",
    minPluginVersion: "2.3.0",
    sources: [{ sourceId: "example-education-online", status: "active" }],
  };
  const journalsSha = manifest.files.journals.sha256;

  // A rule exists, but version 2.3.0 has no capability-aware client.
  let fixture = rulesFixture(journalsSha);
  let cap = computeCapabilities([journal], manifest, fixture, {
    localSupplement: [],
  });
  assert.deepEqual(cap.get("example-education-online"), { state: "pending" });

  // After S3.15.6 records a released version, support can be shown.
  cap = computeCapabilities([journal], manifest, fixture, {
    localSupplement: ["2.4.0"],
  });
  assert.deepEqual(cap.get("example-education-online"), {
    state: "available",
    version: "2.4.0",
  });

  // A journal requiring a newer client stays pending.
  cap = computeCapabilities(
    [{ ...journal, minPluginVersion: "2.5.0" }],
    manifest,
    fixture,
    { localSupplement: ["2.4.0"] },
  );
  assert.deepEqual(cap.get("example-education-online"), { state: "pending" });

  // Digest mismatch hides the marker and keeps the official source visible.
  cap = computeCapabilities(
    [journal],
    manifest,
    {
      index: { ...fixture.index, journalsSha256: "0".repeat(64) },
      payload: { journalsSha256: "0".repeat(64), rules: fixture.payload.rules },
    },
    { localSupplement: ["2.4.0"] },
  );
  assert.equal(cap.size, 0);

  // Withdrawn template hides the marker even if a binding remains.
  cap = computeCapabilities(
    [journal],
    manifest,
    {
      index: { ...fixture.index, withdrawn: ["example-rules"] },
      payload: fixture.payload,
    },
    { localSupplement: ["2.4.0"] },
  );
  assert.equal(cap.size, 0);

  // Duplicate active bindings are ambiguous and never show support.
  const duplicated = rulesFixture(journalsSha, {
    bindings: [
      { sourceId: "example-education-online" },
      { sourceId: "example-education-online" },
    ],
  });
  cap = computeCapabilities([journal], manifest, duplicated, {
    localSupplement: ["2.4.0"],
  });
  assert.equal(cap.size, 0);

  // Missing or malformed rules simply produce no markers.
  assert.equal(
    computeCapabilities([journal], manifest, null, {
      localSupplement: ["2.4.0"],
    }).size,
    0,
  );

  // Runtime loader validates both index and shard and tolerates failures.
  const journals = readCatalog().journals;
  fixture = rulesFixture(
    journalsSha,
    JSON.parse(readFileSync("registry/adapters/frontiers-rss.json", "utf8")),
  );
  let mock = mockFetch(mockRules(fixture));
  const loaded = await loadPublishedRules({
    journals,
    fetchImpl: mock.fetchImpl,
    journalsSha256: journalsSha,
  });
  assert.equal(loaded.payload.rules.length, 1);
  for (const [, options] of mock.calls) {
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
  }
  mock = mockFetch(mockRules(fixture));
  assert.equal(
    await loadPublishedRules({
      journals,
      fetchImpl: mock.fetchImpl,
      journalsSha256: "f".repeat(64),
    }),
    null,
  );
  mock = mockFetch(new Map([["./registry/rss/manifest.json", "{broken"]]));
  assert.equal(
    await loadPublishedRules({
      journals,
      fetchImpl: mock.fetchImpl,
      journalsSha256: journalsSha,
    }),
    null,
  );
  const corrupt = mockRules(fixture);
  const firstKey = [...corrupt.keys()].find((key) => key.includes("rules."));
  corrupt.set(
    firstKey,
    corrupt.get(firstKey).replace("frontiers-rss", "frontiers-rsz"),
  );
  mock = mockFetch(corrupt);
  assert.equal(
    await loadPublishedRules({
      journals,
      fetchImpl: mock.fetchImpl,
      journalsSha256: journalsSha,
    }),
    null,
  );
});

test("site combines matching v1 and v2 releases without reactivating old or withdrawn bindings", async () => {
  const { computeCapabilities, loadPublishedRules } = await import(
    resourcesURL
  );
  const { rulePack, rulePackV2 } = require("./helpers/registry-platform.cjs");
  const journals = readCatalog().journals;
  const manifest = mockCatalog().manifest;
  const journalsSha256 = manifest.files.journals.sha256;
  const frontiers = JSON.parse(
    readFileSync("registry/adapters/frontiers-rss.json", "utf8"),
  );
  const springer = JSON.parse(
    readFileSync("registry/adapters/springer-rss.json", "utf8"),
  );
  const next = {
    ...frontiers,
    schemaVersion: 2,
    minEngineVersion: 2,
    version: 2,
    bindings: frontiers.bindings.slice(1),
  };
  const first = frontiers.bindings[0].sourceId;
  const second = frontiers.bindings[1].sourceId;
  const legacy = rulePack({ manifest }, [frontiers]);
  const files = new Map([
    ["./registry/rss/manifest.json", JSON.stringify(legacy.manifest)],
    ["./registry/" + legacy.manifest.file.path, legacy.text],
  ]);
  const load = async (rules, withdrawn = [], corruptPlatform) => {
    const v2 = rulePackV2({ manifest }, rules, withdrawn);
    files.set("./registry/rss/v2/manifest.json", JSON.stringify(v2.manifest));
    for (const [name, platform] of Object.entries(v2.manifest.platforms)) {
      files.set(
        "./registry/" + platform.file.path,
        name === corruptPlatform ? "{}" : v2.shards[name],
      );
    }
    const batch = await loadPublishedRules({
      journals,
      journalsSha256,
      fetchImpl: mockFetch(files).fetchImpl,
    });
    return (extra = {}) =>
      computeCapabilities(journals, manifest, batch, {
        localSupplement: ["2.4.0"],
        ...extra,
      });
  };
  const both = await load([frontiers]);
  assert.equal(both().size, frontiers.bindings.length);
  assert.equal(both().get(first).version, "2.4.0");
  const upgraded = await load([next]);
  assert.equal(upgraded().has(first), false);
  assert.equal(upgraded().get(second).state, "pending");
  assert.equal(
    upgraded({ localSupplementV2: ["2.5.0"] }).get(second).version,
    "2.5.0",
  );
  const broken = await load([next, springer], [], "frontiers");
  assert.equal(broken().has(first), false);
  assert.ok(broken().has(springer.bindings[0].sourceId));
  const retired = await load([], [frontiers.id]);
  assert.equal(retired().size, 0);
  files.delete("./registry/rss/manifest.json");
  assert.equal((await load([next]))().size, next.bindings.length);
});

test("catalog loading verifies digests, sizes and path names before parsing", async () => {
  const { loadCatalog } = await import(resourcesURL);
  let files = mockCatalog().files;
  let mock = mockFetch(files);
  const catalog = await loadCatalog({ fetchImpl: mock.fetchImpl });
  assert.equal(catalog.journals.length, 1);
  assert.equal(catalog.manifest.revision, "test-revision");
  assert.equal(mock.calls.length, 5);
  for (const [url, options] of mock.calls) {
    assert.match(url, /^\.\/registry\/(manifest\.json|v1\/)/);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
  }

  // Same length, different bytes: digest check must reject.
  const journalKey = [...files.keys()].find((key) => key.includes("journals."));
  const original = files.get(journalKey);
  files.set(journalKey, original.replace("示例教育期刊", "示例教育期刑"));
  mock = mockFetch(files);
  await assert.rejects(
    loadCatalog({ fetchImpl: mock.fetchImpl }),
    /digest|size|manifest/i,
  );

  // Manifest paths cannot escape the fixed registry folders.
  const broken = mockCatalog();
  files = broken.files;
  const manifest = broken.manifest;
  manifest.files.journals.path = "../evil.json";
  files.set("./registry/manifest.json", JSON.stringify(manifest));
  mock = mockFetch(files);
  await assert.rejects(
    loadCatalog({ fetchImpl: mock.fetchImpl }),
    /shard|unexpected/i,
  );
  assert.equal(
    mock.calls.some(([url]) => url.includes("evil")),
    false,
  );

  // Unreachable or HTTP failures surface as catalog load errors.
  mock = mockFetch(new Map());
  await assert.rejects(loadCatalog({ fetchImpl: mock.fetchImpl }), /HTTP 404/);
});

test("tool views list only active or degraded entries and filter by task and agent", async () => {
  const { createToolView } = await import(resourcesURL);
  const connector = parseYaml("registry/fixtures/connector.yaml");
  const skill = parseYaml("registry/fixtures/skill.yaml");
  const items = [
    { ...connector, tasks: ["literature-search"] },
    { ...skill, tasks: ["academic-writing"], agents: ["cursor"] },
    { ...connector, id: "pending-tool", status: "pending" },
    { ...connector, id: "withdrawn-tool", status: "withdrawn" },
    {
      ...connector,
      id: "degraded-tool",
      status: "degraded",
      statusReason: "Rate limited",
      affected: ["search"],
    },
  ];
  const view = createToolView({ items, taxonomy, lang: "zh" });
  assert.equal(view.rows.length, 3);
  assert.equal(view.filter({}).rows.length, 3);
  assert.equal(view.filter({ task: "literature-search" }).rows.length, 2);
  assert.equal(view.filter({ agent: "cursor" }).rows.length, 1);
  assert.equal(
    view.filter({ agent: "cursor", task: "academic-writing" }).rows.length,
    1,
  );
  assert.equal(view.filter({ search: "reference library" }).rows.length, 2);
  assert.equal(view.filter({ search: "写作" }).rows.length, 1);
  assert.ok(
    view.options.tasks.some((item) => item.value === "academic-writing"),
  );
  assert.equal(
    view.options.agents.some((item) => item.value === "codex"),
    true,
  );
  const empty = createToolView({ items: [], taxonomy, lang: "en" });
  assert.equal(empty.rows.length, 0);
  assert.deepEqual(empty.options, { tasks: [], agents: [] });
});

test("copy failures and unsafe destinations degrade without losing public links", async () => {
  const { copyText, safeHttpUrl, issueUrl, PUBLIC_LINKS } = await import(
    resourcesURL
  );
  assert.equal(
    await copyText("https://example.org/rss", { writeText: async () => {} }),
    true,
  );
  assert.equal(
    await copyText("x", {
      writeText: async () => {
        throw new Error("denied");
      },
    }),
    false,
  );
  assert.equal(await copyText("x", null), false);
  assert.equal(
    safeHttpUrl("https://journal.example/rss"),
    "https://journal.example/rss",
  );
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("https://user:pass@journal.example/rss"), null);
  assert.equal(safeHttpUrl("data:text/html,hi"), null);
  assert.equal(safeHttpUrl("not a url"), null);
  assert.equal(issueUrl(42), "https://github.com/etShaw-zh/zotracer/issues/42");
  for (const bad of [0, -1, 1.5, "42", NaN, 2147483648])
    assert.equal(issueUrl(bad), null);
  for (const link of Object.values(PUBLIC_LINKS))
    assert.match(link, /^https:\/\/github\.com\/etShaw-zh\/zotracer\//);
});

test("resource page assets cover bilingual navigation, keyboard tabs, themes and safe rendering", () => {
  const template = readFileSync("site/resources.html", "utf8");
  const script = readFileSync("site/scripts/resources.mjs", "utf8");
  const css = readFileSync("site/styles/resources.css", "utf8");
  const header = readFileSync("site/partials/header.html", "utf8");
  const footer = readFileSync("site/partials/footer.html", "utf8");
  const build = readFileSync("scripts/build-site.mjs", "utf8");
  const en = JSON.parse(readFileSync("site/content/en.json", "utf8"));
  const zh = JSON.parse(readFileSync("site/content/zh.json", "utf8"));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const match of template.matchAll(/\{\{t:([A-Za-z0-9_-]+)\}\}/g)) {
    assert.ok(match[1] in en, "missing en key " + match[1]);
    assert.ok(match[1] in zh, "missing zh key " + match[1]);
  }
  for (const key of ["navResources", "footerResources"])
    assert.ok(key in en && key in zh);
  assert.match(header, /./);
  assert.match(header, /href="\.\/\{\{RESOURCES\}\}"/);
  assert.match(footer, /href="\.\/\{\{RESOURCES\}\}"/);
  assert.match(template, /role="tablist"/);
  assert.equal((template.match(/role="tab"/g) || []).length, 4);
  for (const id of [
    "tab-journals",
    "tab-connectors",
    "tab-skills",
    "tab-contribute",
  ])
    assert.ok(template.includes('id="' + id + '"'));
  assert.match(template, /aria-selected="true"/);
  assert.match(template, /tabindex="-1"/);
  assert.match(template, /role="tabpanel"/);
  assert.match(script, /ArrowRight/);
  assert.match(script, /ArrowLeft/);
  assert.match(script, /"Home"/);
  assert.match(script, /"End"/);
  assert.match(script, /aria-selected/);
  assert.match(script, /tabIndex/);
  // No HTML sinks for registry or task data; all rendered through DOM APIs.
  assert.doesNotMatch(
    script,
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
  );
  // Fixed contribution forms and no install / subscribe / sync actions.
  for (const form of [
    "registry-journal-request.yml",
    "registry-journal.yml",
    "registry-problem.yml",
    "registry-tool.yml",
  ])
    assert.ok(template.includes(form));
  assert.doesNotMatch(template, /install\.yml|href="[^"]*(?:subscribe|sync)/i);
  // Browser only reads same-origin registry and task snapshot; search never leaves the page.
  assert.match(script, /credentials: "omit"/);
  assert.match(script, /redirect: "error"/);
  assert.doesNotMatch(script, /history\.pushState|location\.search\s*=/);
  assert.doesNotMatch(script, /XMLHttpRequest|WebSocket|sendBeacon/);
  // Theme tokens and narrow layout.
  assert.match(template, /id="theme-toggle"/);
  assert.match(template, /zotracer-site-theme/);
  assert.match(css, /var\(--ink\)/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /prefers-reduced-motion/);
  // Build wiring includes both language entries, scripts and independent snapshot.
  assert.match(build, /resources: "resources\.html"/);
  assert.match(build, /resources: "resources-zh\.html"/);
  assert.match(build, /"resources\.css"/);
  assert.match(build, /"scripts", "resources\.mjs"/);
  assert.match(build, /join\(outDir, "community", "tasks\.json"\)/);
  // Rollback path: removing the resources navigation/pages leaves the guide,
  // registry build and homepage build independent.
  const guide = readFileSync("site/guide.html", "utf8");
  assert.match(guide, /href="\.\/\{\{RESOURCES\}\}"/);
  assert.doesNotMatch(
    readFileSync("scripts/build-registry.mjs", "utf8"),
    /resources\.mjs|site-resources/,
  );
});

test("journal details use localized disciplines and topics for the selected source", async () => {
  const { createCatalogView } = await import(resourcesURL);
  const options = { journals: [education, research], taxonomy };
  const en = createCatalogView({ ...options, lang: "en" });
  const zh = createCatalogView({ ...options, lang: "zh" });
  assert.deepEqual(en.rows[0].disciplineLabels, [
    "Education",
    "Computing and information science",
  ]);
  assert.deepEqual(en.rows[0].topicLabels, [
    "Educational Technology",
    "Learning Analytics",
  ]);
  assert.deepEqual(zh.rows[0].disciplineLabels, ["教育学", "计算机与信息科学"]);
  assert.deepEqual(zh.rows[0].topicLabels, ["教育技术", "学习分析"]);
  const [whole, topic] = zh.rows.filter((row) => row.journal === research);
  assert.deepEqual(whole.disciplineLabels, ["综合性期刊"]);
  assert.deepEqual(topic.disciplineLabels, ["教育学", "心理学与认知科学"]);
  assert.deepEqual(topic.topicLabels, ["学习分析"]);
});

test("journal limits and evidence keep the verified fields and counts in both languages", async () => {
  const { createCatalogView, journalReviewNotes } = await import(resourcesURL);
  const en = JSON.parse(readFileSync("site/content/en.json", "utf8"));
  const t = (key, vars = {}) =>
    en[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
  const { journals } = readCatalog();
  const { rows } = createCatalogView({ taxonomy, journals });
  for (const row of rows) {
    const zh = journalReviewNotes(row, "zh", t);
    assert.equal(zh.limit, row.source.statusReason ?? "");
    assert.equal(zh.radar, row.evidence.radar);
    const notes = journalReviewNotes(row, "en", t);
    assert.doesNotMatch(notes.limit + notes.radar, /[\u4e00-\u9fff]|undefined/);
    assert.equal(Boolean(notes.limit), Boolean(row.source.statusReason));
    assert.ok(notes.radar);
  }
  const example = {
    source: {
      statusReason:
        "实测曾间歇性获取失败，稍后重试成功。原生条目缺少独立的 DOI 和刊名字段。",
    },
    evidence: {
      fields: { doi: "missing", journal: "missing", title: "native" },
      radar:
        "雷达读取 13 条，标题与链接均与原生条目一致。含作者 9 条、日期 7 条、摘要 3 条、DOI 0 条、刊名 0 条。作者按每篇前 8 位读取，共 17 人次，原生 29 人次。摘要字段为出版社简介。",
    },
  };
  const translated = journalReviewNotes(example, "en", t);
  assert.match(translated.limit, /retry/i);
  assert.match(translated.limit, /DOI.*journal/);
  assert.doesNotMatch(translated.limit, /title/i);
  assert.match(translated.radar, /13.*9.*7.*3.*0.*0.*8.*17.*29.*publisher/i);
  assert.deepEqual(translated.originals, []);
  const manual = "初审发现其他问题，等待进一步核验。";
  const unknown = journalReviewNotes(
    {
      source: { statusReason: manual },
      evidence: { radar: "Awaiting a retest." },
    },
    "en",
    t,
  );
  assert.doesNotMatch(unknown.limit, /[\u4e00-\u9fff]/);
  assert.deepEqual(unknown.originals, [manual]);
  assert.equal(unknown.radar, "Awaiting a retest.");
});
