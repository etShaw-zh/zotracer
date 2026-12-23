import {
  checkRuleManifest,
  checkRulePayload,
  checkRuleV2Manifest,
  checkRuleV2Payload,
} from "../../src/modules/feeds/ruleWire.ts";
import {
  createJournalSearch,
  normalizeText,
  selectTermIds,
  termNames,
} from "../../src/modules/journalSearch.ts";

export const ISSUE_BASE = "https://github.com/etShaw-zh/zotracer/issues/";
export const SNAPSHOT_MAX_AGE_MS = 30 * 86400 * 1000;
const SHARD_PATH =
  /^(v1\/(taxonomy|journals|connectors|skills)\.[a-f0-9]{64}\.json|rss\/(rules|v2\/[a-z][a-z0-9-]*)\.[a-f0-9]{64}\.json)$/;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const TASK_STATUSES = [
  "needs-source",
  "needs-verification",
  "needs-adaptation",
  "needs-fix",
];
const SCOPE_KEYS = {
  all: "resScopeAll",
  "online-first": "resScopeOnlineFirst",
  "current-issue": "resScopeCurrentIssue",
  topic: "resScopeTopic",
};
const FIELD_KEYS = [
  ["title", "resFieldTitle"],
  ["url", "resFieldUrl"],
  ["authors", "resFieldAuthors"],
  ["date", "resFieldDate"],
  ["abstract", "resFieldAbstract"],
  ["doi", "resFieldDoi"],
  ["journal", "resFieldJournal"],
  ["volume", "resFieldVolume"],
  ["issue", "resFieldIssue"],
  ["pages", "resFieldPages"],
];
const FIELD_STATE_KEYS = {
  native: "resFieldNative",
  corrected: "resFieldCorrected",
  missing: "resFieldMissing",
  invalid: "resFieldInvalid",
};
export const PUBLIC_LINKS = {
  journalRequest:
    "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal-request.yml",
  journal:
    "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal.yml",
  problem:
    "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-problem.yml",
  tool: "https://github.com/etShaw-zh/zotracer/issues/new?template=registry-tool.yml",
  guide:
    "https://github.com/etShaw-zh/zotracer/blob/main/registry/CONTRIBUTING.md",
  issues: "https://github.com/etShaw-zh/zotracer/issues",
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function safeHttpUrl(raw) {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function issueUrl(issueNumber) {
  if (
    !Number.isSafeInteger(issueNumber) ||
    issueNumber < 1 ||
    issueNumber > 2147483647
  )
    return null;
  return ISSUE_BASE + issueNumber;
}

export function humanizeId(id) {
  return String(id ?? "")
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

async function digestText(text, cryptoImpl) {
  const subtle = cryptoImpl && cryptoImpl.subtle;
  if (!subtle) return null;
  const bytes = new TextEncoder().encode(text);
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function fetchText(fetchImpl, url, timeoutMs = 15000) {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  let timer;
  try {
    if (controller) timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetchImpl(url, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: controller ? controller.signal : undefined,
    });
    if (!response || !response.ok)
      throw new Error("HTTP " + (response ? response.status : "error"));
    return await response.text();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function validateShardRef(ref, expectedKind) {
  assert(isObject(ref), "invalid shard reference");
  assert(
    typeof ref.path === "string" && SHARD_PATH.test(ref.path),
    "invalid shard path",
  );
  if (expectedKind) {
    assert(
      ref.path.startsWith("v1/" + expectedKind + "."),
      "unexpected shard kind",
    );
    assert(
      ref.path.endsWith("." + ref.sha256 + ".json"),
      "shard name mismatch",
    );
  }
  assert(
    typeof ref.sha256 === "string" && /^[a-f0-9]{64}$/.test(ref.sha256),
    "invalid digest",
  );
  assert(Number.isSafeInteger(ref.bytes) && ref.bytes >= 2, "invalid size");
}

async function readShard(base, ref, kind, fetchImpl, cryptoImpl) {
  validateShardRef(ref, kind);
  const text = await fetchText(fetchImpl, base + ref.path);
  const bytes = new TextEncoder().encode(text).length;
  assert(bytes === ref.bytes, "shard size mismatch");
  const digest = await digestText(text, cryptoImpl);
  if (digest !== null) assert(digest === ref.sha256, "shard digest mismatch");
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new Error("shard is not JSON", { cause });
  }
}

export function validateManifest(manifest) {
  assert(
    isObject(manifest) && manifest.schemaVersion === 1,
    "unsupported manifest",
  );
  assert(isObject(manifest.files), "manifest files missing");
  assert(
    typeof manifest.revision === "string" && manifest.revision,
    "manifest revision missing",
  );
  for (const kind of ["taxonomy", "journals", "connectors", "skills"])
    validateShardRef(manifest.files[kind], kind);
  return manifest;
}

export async function loadCatalog({
  base = "./registry/",
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
} = {}) {
  assert(typeof fetchImpl === "function", "fetch unavailable");
  const manifestText = await fetchText(fetchImpl, base + "manifest.json");
  let manifest;
  try {
    manifest = validateManifest(JSON.parse(manifestText));
  } catch (error) {
    throw new Error("invalid catalog manifest: " + error.message, {
      cause: error,
    });
  }
  const [taxonomy, journals, connectors, skills] = await Promise.all([
    readShard(base, manifest.files.taxonomy, "taxonomy", fetchImpl, cryptoImpl),
    readShard(base, manifest.files.journals, "journals", fetchImpl, cryptoImpl),
    readShard(
      base,
      manifest.files.connectors,
      "connectors",
      fetchImpl,
      cryptoImpl,
    ),
    readShard(base, manifest.files.skills, "skills", fetchImpl, cryptoImpl),
  ]);
  assert(
    isObject(taxonomy) &&
      Array.isArray(taxonomy.disciplines?.entries) &&
      Array.isArray(taxonomy.topics?.entries),
    "invalid taxonomy shard",
  );
  assert(
    Array.isArray(journals) &&
      Array.isArray(connectors) &&
      Array.isArray(skills),
    "invalid catalog shards",
  );
  return { manifest, taxonomy, journals, connectors, skills };
}

export async function loadPublishedRules({
  base = "./registry/",
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  journalsSha256,
  journals,
} = {}) {
  // Only validated indexes may supply fetch paths. Keep removals and version
  // floors even when the corresponding payload is temporarily unavailable.
  async function index(path, check) {
    const record = check(JSON.parse(await fetchText(fetchImpl, base + path)));
    assert(record.journalsSha256 === journalsSha256, "journal digest mismatch");
    return record;
  }
  const [v1, v2] = await Promise.all([
    index("rss/manifest.json", checkRuleManifest).catch(() => null),
    index("rss/v2/manifest.json", checkRuleV2Manifest).catch(() => null),
  ]);
  const withdrawn = new Set([
    ...(v1?.withdrawn ?? []),
    ...(v2?.withdrawn ?? []),
  ]);
  const versions = new Map();
  const shards = [...(v1 ? [v1] : []), ...Object.values(v2?.platforms ?? {})];
  for (const part of shards) {
    for (const id of part.withdrawn) withdrawn.add(id);
    for (const [id, version] of Object.entries(part.versions))
      versions.set(id, Math.max(versions.get(id) ?? 0, version));
  }
  const results = await Promise.allSettled(
    shards.map(async (part) => {
      const payload = await readShard(
        base,
        part.file,
        null,
        fetchImpl,
        cryptoImpl,
      );
      if (part === v1) {
        checkRulePayload(payload, v1, journals);
        assert(
          payload.rules.every((r) => r.schemaVersion === 1),
          "incompatible v1 rule",
        );
      } else checkRuleV2Payload(payload, v2, part.platform, journals);
      return payload.rules;
    }),
  );
  if (!results.some((result) => result.status === "fulfilled")) return null;
  const templates = new Map();
  const v1Ids = new Set();
  for (const [i, result] of results.entries()) {
    if (result.status !== "fulfilled") continue;
    for (const rule of result.value) {
      if (versions.get(rule.id) !== rule.version) continue;
      const existing = templates.get(rule.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(rule))
        withdrawn.add(rule.id);
      if (shards[i] === v1) v1Ids.add(rule.id);
      templates.set(rule.id, rule);
    }
  }
  return {
    index: { journalsSha256, withdrawn: [...withdrawn] },
    payload: { journalsSha256, rules: [...templates.values()] },
    v1Ids,
  };
}

export function computeCapabilities(
  journals,
  manifest,
  rules,
  releasedClients,
) {
  const result = new Map();
  if (!rules || !manifest?.files?.journals?.sha256) return result;
  const index = rules.index;
  const payload = rules.payload;
  if (
    !isObject(index) ||
    !isObject(payload) ||
    index.journalsSha256 !== manifest.files.journals.sha256 ||
    payload.journalsSha256 !== index.journalsSha256 ||
    !Array.isArray(payload.rules) ||
    !Array.isArray(index.withdrawn)
  )
    return result;
  const withdrawn = new Set(index.withdrawn);
  const supported = (versions) =>
    Array.isArray(versions)
      ? versions.filter(
          (version) =>
            typeof version === "string" && VERSION_PATTERN.test(version),
        )
      : [];
  const v2Clients = supported(releasedClients?.localSupplementV2).sort(
    compareVersions,
  );
  const released = [
    ...supported(releasedClients?.localSupplement),
    ...v2Clients,
  ].sort(compareVersions);
  const bindings = new Map();
  for (const rule of payload.rules) {
    if (
      !isObject(rule) ||
      typeof rule.id !== "string" ||
      rule.status !== "active"
    )
      continue;
    if (withdrawn.has(rule.id) || !Array.isArray(rule.bindings)) continue;
    for (const binding of rule.bindings) {
      if (!isObject(binding) || typeof binding.sourceId !== "string") continue;
      const list = bindings.get(binding.sourceId) ?? [];
      list.push(rule.id);
      bindings.set(binding.sourceId, list);
    }
  }
  for (const journal of Array.isArray(journals) ? journals : []) {
    const min =
      typeof journal.minPluginVersion === "string" &&
      VERSION_PATTERN.test(journal.minPluginVersion)
        ? journal.minPluginVersion
        : "2.3.0";
    for (const source of Array.isArray(journal.sources)
      ? journal.sources
      : []) {
      if (source.status !== "active" && source.status !== "degraded") continue;
      const bound = bindings.get(source.sourceId);
      if (!bound || bound.length !== 1) continue;
      const clients =
        rules.v1Ids && !rules.v1Ids.has(bound[0]) ? v2Clients : released;
      const version = clients.find((item) => compareVersions(item, min) >= 0);
      result.set(
        source.sourceId,
        version ? { state: "available", version } : { state: "pending" },
      );
    }
  }
  return result;
}

function compatible(source) {
  if (source.status !== "active") return "partial";
  const preferred = source.preferred === "adapted" ? "adapted" : "official";
  const evidence =
    source.verification?.[preferred] ?? source.verification?.official;
  const fields = evidence?.fields;
  if (!isObject(fields)) return "partial";
  return Object.values(fields).every((state) => state === "native")
    ? "native"
    : "partial";
}

function localizedName(term, lang) {
  if (!term) return "";
  const name = term.name ?? {};
  return (
    name[lang === "zh" ? "zh-CN" : "en-US"] ??
    name.en ??
    name["en-US"] ??
    Object.values(name)[0] ??
    term.id
  );
}

// v1 stores free text. Translate the existing review templates, not journal
// identities. Preserve unfamiliar notes verbatim in the expandable details.
const FIELD_SUMMARIES = new Set([
  "原生条目缺少独立的 DOI 和刊名字段",
  "原生条目可读作者和摘要，但日期未被识别，缺少独立的 DOI 和刊名字段",
  "原生条目可读作者和摘要，未识别日期，缺少独立的 DOI、刊名和卷期页码",
  "原生条目可读标题、链接和日期",
  "未读到作者、有效摘要、DOI 或刊名",
]);
const REVIEW_PHRASES = [
  [/^部分作者姓名解析不完整$/, "resAuthorParsing"],
  [/^实测曾间歇性获取失败，稍后重试成功$/, "resRetryWorked"],
  [/^抽查最新一期为 (?<year>\d+) 年 (?<month>\d+) 月$/, "resLatestIssue"],
  [
    /^本次抽查有 (?<missing>\d+) 条未提供作者，摘要为出版社提供的简介$/,
    "resSampleAuthorGap",
  ],
  [/^出版社跳转可能阻止预览$/, "resPublisherRedirect"],
  [
    /^雷达读取 (?<count>\d+) 条，标题与链接均与原生条目一致$/,
    "resRadarMatches",
  ],
  [
    /^含作者 (?<authors>\d+) 条、日期 (?<dates>\d+) 条、摘要 (?<abstracts>\d+) 条、DOI (?<doi>\d+) 条、刊名 (?<journals>\d+) 条$/,
    "resRadarCounts",
  ],
  [
    /^作者按每篇前 (?<cap>\d+) 位读取，共 (?<read>\d+) 人次，原生 (?<native>\d+) 人次$/,
    "resRadarAuthorCap",
  ],
  [/^摘要字段为出版社简介$/, "resPublisherSummary"],
];

export function journalReviewNotes({ source, evidence }, lang, t) {
  const originals = [];
  function translate(note, isLimit) {
    if (!note || lang === "zh" || !/\p{Script=Han}/u.test(note))
      return note || "";
    const fields = isLimit
      ? FIELD_KEYS.filter(([id]) =>
          ["missing", "invalid"].includes(evidence?.fields?.[id]),
        ).map(([id, key]) => (id === "doi" ? t(key) : t(key).toLowerCase()))
      : [];
    const parts = fields.length
      ? [
          t("resLimitedFields", {
            fields: new Intl.ListFormat("en").format(fields),
          }),
        ]
      : [];
    for (const sentence of note.split("。").filter(Boolean)) {
      // These statements describe the field states already shown above.
      if (
        fields.length &&
        (FIELD_SUMMARIES.has(sentence) ||
          /^原生条目部分字段缺失或受限：[、日期摘要DOI刊名卷页码作者]+$/.test(
            sentence,
          ))
      )
        continue;
      const phrase = REVIEW_PHRASES.find(([pattern]) => pattern.test(sentence));
      if (phrase) {
        parts.push(t(phrase[1], phrase[0].exec(sentence).groups));
      } else {
        originals.push(note);
        parts.push(t("resOriginalNoteHint"));
        break;
      }
    }
    return parts.join(" ");
  }
  return {
    limit: translate(source.statusReason, true),
    radar: translate(evidence?.radar, false),
    originals,
  };
}

export function createCatalogView({
  journals = [],
  taxonomy,
  platforms = {},
  platformSources = {},
  capabilities = new Map(),
  lang = "en",
}) {
  const search = createJournalSearch(taxonomy);
  const used = new Set();
  const rows = [];
  for (const journal of journals) {
    for (const source of journal.sources ?? []) {
      if (source.status !== "active" && source.status !== "degraded") continue;
      const classification = source.classification ?? journal.classification;
      const areas = search.areas(journal, source, classification);
      const directions = search.directions(journal, source, classification);
      for (const id of [...areas, ...directions]) used.add(id);
      const platform = platformSources[source.sourceId] ?? null;
      const platformName = platform ? (platforms[platform] ?? platform) : null;
      const keywords = [
        ...search.keywords(journal, source, classification),
        humanizeId(journal.publisher),
        platform ?? "",
        platformName ?? "",
      ];
      const preferred = source.preferred === "adapted" ? "adapted" : "official";
      const evidence =
        source.verification?.[preferred] ??
        source.verification?.official ??
        null;
      rows.push({
        journal,
        source,
        classification,
        areas,
        directions,
        disciplineLabels: (classification
          ? [classification.primary, ...(classification.secondary ?? [])]
          : areas
        ).map(termLabel),
        topicLabels: directions.map(termLabel),
        platform,
        platformName,
        text: normalizeText(keywords.filter(Boolean).join("\n")),
        capability: capabilities.get(source.sourceId) ?? { state: "none" },
        compatibility: compatible(source),
        verifiedAt: evidence?.verifiedAt ?? null,
        evidence,
      });
    }
  }
  const optionSet = search.usedOptions(used);
  const termOption = (term) => ({
    value: term.id,
    label: localizedName(term, lang),
  });
  const platformValues = [];
  const seenPlatform = new Set();
  let hasUnknown = false;
  for (const row of rows) {
    if (!row.platform) {
      hasUnknown = true;
      continue;
    }
    if (!seenPlatform.has(row.platform)) {
      seenPlatform.add(row.platform);
      platformValues.push({
        value: row.platform,
        label: platforms[row.platform] ?? row.platform,
      });
    }
  }
  const options = {
    domains: optionSet.domains.map(termOption),
    disciplines: optionSet.disciplines.map(termOption),
    topics: optionSet.topics.map(termOption),
    platforms: platformValues,
    hasUnknownPlatform: hasUnknown,
  };
  const subjectEntries = Array.from(search.subjects.values());
  const topicEntries = Array.from(search.topics.values());
  function termLabel(id) {
    const term = search.subjects.get(id) ?? search.topics.get(id);
    return term ? localizedName(term, lang) : id;
  }
  function filter(filters = {}) {
    const query = normalizeText(filters.search ?? "");
    const selectedAreas = selectTermIds(
      [filters.domain, filters.discipline].filter(Boolean),
      subjectEntries,
    );
    const selectedTopics = selectTermIds(
      [filters.topic].filter(Boolean),
      topicEntries,
    );
    const platform = filters.platform || "all";
    const capability = filters.capability || "all";
    const matched = rows.filter((row) => {
      if (selectedAreas.size && !row.areas.some((id) => selectedAreas.has(id)))
        return false;
      if (
        selectedTopics.size &&
        !row.directions.some((id) => selectedTopics.has(id))
      )
        return false;
      if (platform !== "all") {
        if (platform === "unknown" && row.platform !== null) return false;
        if (platform !== "unknown" && row.platform !== platform) return false;
      }
      if (capability !== "all" && row.capability.state !== capability)
        return false;
      if (query && !search.matchesText(row.text, query)) return false;
      return true;
    });
    const journalIds = new Set(matched.map((row) => row.journal.journalId));
    return {
      rows: matched,
      journals: journalIds.size,
      sources: matched.length,
      totalJournals: new Set(rows.map((row) => row.journal.journalId)).size,
      totalSources: rows.length,
      options,
    };
  }
  return { rows, options, filter, termLabel };
}

export function createToolView({ items = [], taxonomy, lang = "en" }) {
  const taskTerms = new Map(
    (taxonomy?.tasks?.entries ?? []).map((term) => [term.id, term]),
  );
  const agentTerms = new Map(
    (taxonomy?.agents?.entries ?? []).map((term) => [term.id, term]),
  );
  const usedTasks = new Set();
  const usedAgents = new Set();
  const rows = [];
  for (const item of items) {
    if (item.status !== "active" && item.status !== "degraded") continue;
    const tasks = Array.isArray(item.tasks) ? item.tasks : [];
    const agents = Array.isArray(item.agents) ? item.agents : [];
    tasks.forEach((id) => usedTasks.add(id));
    agents.forEach((id) => usedAgents.add(id));
    const vocabulary = [
      ...tasks.flatMap((id) => {
        const term = taskTerms.get(id);
        return term ? termNames(term) : [id];
      }),
      ...agents.flatMap((id) => {
        const term = agentTerms.get(id);
        return term ? termNames(term) : [id];
      }),
    ];
    rows.push({
      item,
      tasks,
      agents,
      taskLabels: tasks.map((id) =>
        taskTerms.has(id) ? localizedName(taskTerms.get(id), lang) : id,
      ),
      agentLabels: agents.map((id) =>
        agentTerms.has(id) ? localizedName(agentTerms.get(id), lang) : id,
      ),
      text: normalizeText(
        [
          item.name,
          item.description,
          item.maintainer,
          item.recommendation,
          ...vocabulary,
        ]
          .filter(Boolean)
          .join("\n"),
      ),
    });
  }
  const taskOptions = Array.from(taskTerms.values())
    .filter((term) => usedTasks.has(term.id))
    .map((term) => ({ value: term.id, label: localizedName(term, lang) }));
  const agentOptions = Array.from(agentTerms.values())
    .filter((term) => usedAgents.has(term.id))
    .map((term) => ({ value: term.id, label: localizedName(term, lang) }));
  for (const id of usedTasks)
    if (!taskTerms.has(id)) taskOptions.push({ value: id, label: id });
  for (const id of usedAgents)
    if (!agentTerms.has(id)) agentOptions.push({ value: id, label: id });
  function filter(filters = {}) {
    const query = normalizeText(filters.search ?? "");
    const matched = rows.filter((row) => {
      if (filters.task && !row.tasks.includes(filters.task)) return false;
      if (filters.agent && !row.agents.includes(filters.agent)) return false;
      if (query) {
        const tokens = query.split(/\s+/);
        const text = row.text;
        if (!tokens.every((token) => text.includes(token))) return false;
      }
      return true;
    });
    return {
      rows: matched,
      total: rows.length,
      options: { tasks: taskOptions, agents: agentOptions },
    };
  }
  return {
    rows,
    options: { tasks: taskOptions, agents: agentOptions },
    filter,
  };
}

function validTask(task) {
  if (!isObject(task)) return false;
  if (typeof task.taskId !== "string" || !ID_PATTERN.test(task.taskId))
    return false;
  if (!Number.isSafeInteger(task.revision) || task.revision < 1) return false;
  if (!issueUrl(task.issueNumber)) return false;
  if (typeof task.journal !== "string" || !task.journal.trim()) return false;
  if (!TASK_STATUSES.includes(task.status)) return false;
  if (
    !Array.isArray(task.participation) ||
    !task.participation.every((item) =>
      ["good-first-issue", "help-wanted", "no-code"].includes(item),
    )
  )
    return false;
  for (const field of ["summary", "instructions", "completion"]) {
    if (
      !isObject(task[field]) ||
      typeof task[field].en !== "string" ||
      typeof task[field].zh !== "string" ||
      !task[field].en.trim() ||
      !task[field].zh.trim()
    )
      return false;
  }
  if (
    typeof task.updatedAt !== "string" ||
    Number.isNaN(Date.parse(task.updatedAt))
  )
    return false;
  if (
    task.discipline !== undefined &&
    (typeof task.discipline !== "string" || !ID_PATTERN.test(task.discipline))
  )
    return false;
  if (
    task.platform !== undefined &&
    (typeof task.platform !== "string" || !ID_PATTERN.test(task.platform))
  )
    return false;
  return true;
}

export function validateTasksSnapshot(doc) {
  assert(isObject(doc) && doc.schemaVersion === 1, "unsupported task snapshot");
  assert(
    typeof doc.generatedAt === "string" &&
      !Number.isNaN(Date.parse(doc.generatedAt)),
    "invalid task snapshot time",
  );
  assert(Array.isArray(doc.tasks), "task list missing");
  for (const task of doc.tasks) assert(validTask(task), "invalid task summary");
  return doc;
}

export function createTaskView(
  doc,
  { lang = "en", taxonomy, platforms = {}, now = Date.now() } = {},
) {
  validateTasksSnapshot(doc);
  const subjects = new Map(
    (taxonomy?.disciplines?.entries ?? []).map((term) => [term.id, term]),
  );
  const disciplineOptions = [];
  const platformOptions = [];
  const seenDisciplines = new Set();
  const seenPlatforms = new Set();
  let hasUnknownDiscipline = false;
  let hasUnknownPlatform = false;
  const rows = doc.tasks.map((task) => {
    const disciplineId = task.discipline ?? null;
    const platformId = task.platform ?? null;
    if (!disciplineId) hasUnknownDiscipline = true;
    else if (!seenDisciplines.has(disciplineId)) {
      seenDisciplines.add(disciplineId);
      const term = subjects.get(disciplineId);
      disciplineOptions.push({
        value: disciplineId,
        label: term ? localizedName(term, lang) : disciplineId,
      });
    }
    if (!platformId) hasUnknownPlatform = true;
    else if (!seenPlatforms.has(platformId)) {
      seenPlatforms.add(platformId);
      platformOptions.push({
        value: platformId,
        label: platforms[platformId] ?? platformId,
      });
    }
    return {
      task,
      disciplineId,
      platformId,
      disciplineLabel: disciplineId
        ? subjects.has(disciplineId)
          ? localizedName(subjects.get(disciplineId), lang)
          : disciplineId
        : null,
      platformLabel: platformId ? (platforms[platformId] ?? platformId) : null,
      updatedMs: Date.parse(task.updatedAt),
    };
  });
  const generatedMs = Date.parse(doc.generatedAt);
  const stale =
    now - generatedMs > SNAPSHOT_MAX_AGE_MS ||
    generatedMs - now > 5 * 60 * 1000;
  function filter(filters = {}) {
    const status = filters.status || "all";
    const discipline = filters.discipline || "";
    const platform = filters.platform || "";
    const query = normalizeText(filters.search ?? "");
    const matched = rows.filter((row) => {
      const { task } = row;
      if (status !== "all" && task.status !== status) return false;
      if (discipline) {
        if (discipline === "unknown" && row.disciplineId) return false;
        if (discipline !== "unknown" && row.disciplineId !== discipline)
          return false;
      }
      if (platform) {
        if (platform === "unknown" && row.platformId) return false;
        if (platform !== "unknown" && row.platformId !== platform) return false;
      }
      if (filters.noCode && !task.participation.includes("no-code"))
        return false;
      if (query) {
        const text = normalizeText(
          [
            task.journal,
            task.taskId,
            task.summary.en,
            task.summary.zh,
            task.instructions.en,
            task.instructions.zh,
          ].join("\n"),
        );
        if (!query.split(/\s+/).every((token) => text.includes(token)))
          return false;
      }
      return true;
    });
    return {
      rows: matched,
      count: matched.length,
      total: rows.length,
      options: {
        disciplines: disciplineOptions,
        platforms: platformOptions,
        hasUnknownDiscipline,
        hasUnknownPlatform,
      },
      generatedAt: doc.generatedAt,
      stale,
    };
  }
  return {
    rows,
    generatedAt: doc.generatedAt,
    stale,
    options: {
      disciplines: disciplineOptions,
      platforms: platformOptions,
      hasUnknownDiscipline,
      hasUnknownPlatform,
    },
    filter,
  };
}

export async function copyText(
  text,
  clipboard = globalThis.navigator?.clipboard,
) {
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(String(text));
    return true;
  } catch {
    return false;
  }
}

// ---------- Browser rendering ----------

function start() {
  const payloadEl = document.getElementById("resources-payload");
  if (!payloadEl) return;
  let payload;
  try {
    payload = JSON.parse(payloadEl.textContent || "{}");
  } catch {
    payload = {};
  }
  const lang = payload.lang === "zh" ? "zh" : "en";
  const dict = payload.i18n || {};
  const config = payload.config || {};
  const guideFile = payload.guide || "guide.html";
  const locale = lang === "zh" ? "zh-CN" : "en-US";

  function t(key, vars) {
    let text = typeof dict[key] === "string" ? dict[key] : key;
    if (vars)
      text = text.replace(/\{(\w+)\}/g, (match, name) =>
        name in vars ? String(vars[name]) : match,
      );
    return text;
  }

  function make(tag, options = {}) {
    const node = document.createElement(tag);
    if (options.className) node.className = options.className;
    if (options.text !== undefined) node.textContent = options.text;
    if (options.attrs) {
      for (const [name, value] of Object.entries(options.attrs)) {
        if (value !== undefined && value !== null && value !== false)
          node.setAttribute(name, String(value));
      }
    }
    if (options.children) {
      for (const child of options.children) {
        if (child === null || child === undefined) continue;
        node.append(child);
      }
    }
    return node;
  }

  function externalLink(href, label, className) {
    const safe = safeHttpUrl(href);
    if (!safe) return null;
    return make("a", {
      className,
      text: label,
      attrs: { href: safe, target: "_blank", rel: "noopener" },
    });
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    try {
      return date.toLocaleDateString(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return String(value).slice(0, 10);
    }
  }

  function formatDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    try {
      return date.toLocaleString(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return String(value).slice(0, 16).replace("T", " ");
    }
  }

  const state = {
    catalogError: false,
    journalView: null,
    toolViews: { connectors: null, skills: null },
    capabilities: new Map(),
    tasks: null,
    taskView: null,
    tasksError: false,
    activeTab: "journals",
  };

  const $ = (id) => document.getElementById(id);
  const journalIds = {
    search: "journal-search",
    domain: "journal-domain",
    discipline: "journal-discipline",
    topic: "journal-topic",
    platform: "journal-platform",
    capability: "journal-capability",
    reset: "journal-reset",
    status: "journals-status",
    summary: "journals-summary",
    list: "journals-list",
  };
  const taskIds = {
    search: "task-search",
    status: "task-status",
    discipline: "task-discipline",
    platform: "task-platform",
    noCode: "task-nocode",
    reset: "task-reset",
    snapshot: "tasks-snapshot",
    statusLine: "tasks-status",
    list: "tasks-list",
  };

  function setLive(element, key, vars, kind = "info") {
    if (!element) return;
    element.textContent = t(key, vars);
    element.dataset.kind = kind;
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function messageBlock(titleKey, hintKey, action) {
    const children = [
      make("p", { className: "resources-empty-title", text: t(titleKey) }),
    ];
    if (hintKey)
      children.push(
        make("p", { className: "resources-empty-hint", text: t(hintKey) }),
      );
    if (action) {
      const button = make("button", {
        className: "glass-pill",
        text: t(action.key),
        attrs: { type: "button" },
      });
      button.addEventListener("click", action.run);
      children.push(button);
    }
    return make("div", { className: "resources-empty", children });
  }

  function populateSelect(select, options, placeholderKey, extra = []) {
    if (!select) return;
    const current = select.value;
    clearNode(select);
    select.append(
      make("option", { text: t(placeholderKey), attrs: { value: "" } }),
    );
    for (const item of [...extra, ...options])
      select.append(
        make("option", { text: item.label, attrs: { value: item.value } }),
      );
    if ([...select.options].some((option) => option.value === current))
      select.value = current;
  }

  function bindTabs() {
    const tabs = Array.from(
      document.querySelectorAll("[role='tab'][data-tab]"),
    );
    if (!tabs.length) return;
    function activate(name, focus) {
      const tab = tabs.find((item) => item.dataset.tab === name) || tabs[0];
      if (!tab) return;
      state.activeTab = tab.dataset.tab;
      const language = $("resources-language");
      if (language) language.hash = state.activeTab;
      for (const item of tabs) {
        const selected = item === tab;
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
        const panel = $("panel-" + item.dataset.tab);
        if (panel) panel.hidden = !selected;
      }
      if (focus) tab.focus();
      try {
        history.replaceState(null, "", "#" + tab.dataset.tab);
      } catch {
        /* Ignore restricted history. */
      }
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activate(tab.dataset.tab, false));
      tab.addEventListener("keydown", (event) => {
        let next;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft")
          next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        activate(tabs[next].dataset.tab, true);
      });
    });
    const hash = (typeof location !== "undefined" ? location.hash : "").replace(
      "#",
      "",
    );
    if (tabs.some((tab) => tab.dataset.tab === hash)) activate(hash, false);
  }

  function bindTheme() {
    const toggle = $("theme-toggle");
    if (!toggle) return;
    toggle.addEventListener("click", () => {
      const next =
        document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta)
        meta.setAttribute("content", next === "light" ? "#fafafa" : "#050807");
      try {
        localStorage.setItem("zotracer-site-theme", next);
      } catch {
        /* Ignore storage restrictions. */
      }
    });
  }

  function readJournalFilters() {
    return {
      search: $(journalIds.search)?.value ?? "",
      domain: $(journalIds.domain)?.value ?? "",
      discipline: $(journalIds.discipline)?.value ?? "",
      topic: $(journalIds.topic)?.value ?? "",
      platform: $(journalIds.platform)?.value ?? "",
      capability: $(journalIds.capability)?.value ?? "all",
    };
  }

  function readTaskFilters() {
    return {
      search: $(taskIds.search)?.value ?? "",
      status: $(taskIds.status)?.value ?? "all",
      discipline: $(taskIds.discipline)?.value ?? "",
      platform: $(taskIds.platform)?.value ?? "",
      noCode: Boolean($(taskIds.noCode)?.checked),
    };
  }

  function badge(textValue, kind) {
    return make("span", {
      className: "resources-badge" + (kind ? " resources-badge--" + kind : ""),
      text: textValue,
    });
  }

  function capabilityText(capability) {
    if (capability.state === "available")
      return t("resCapAvailableShort", { version: capability.version });
    if (capability.state === "pending") return t("resCapPendingShort");
    return t("resCapNoneShort");
  }

  function renderJournalCard(row) {
    const { journal, source, evidence } = row;
    const review = journalReviewNotes(row, lang, t);
    const separator = lang === "zh" ? "、" : ", ";
    const title = make("h3", {
      className: "resources-card-title",
      text: journal.title,
    });
    const aliases =
      Array.isArray(journal.aliases) && journal.aliases.length
        ? make("p", {
            className: "resources-aliases",
            text: t("resAliasLabel") + ": " + journal.aliases.join(" / "),
          })
        : null;
    const meta = make("p", {
      className: "resources-meta",
      children: [
        make("span", {
          text: t("resPublisher") + ": " + humanizeId(journal.publisher),
        }),
        " · ",
        make("span", {
          text:
            t("resPlatform") +
            ": " +
            (row.platformName ?? t("resFilterUnknown")),
        }),
        " · ",
        make("span", {
          text:
            t("resScope") + ": " + t(SCOPE_KEYS[source.scope] ?? "resScopeAll"),
        }),
      ],
    });
    const statusLabel =
      source.status === "degraded"
        ? t("resStatusDegraded")
        : t("resStatusActive");
    const compatLabel =
      row.compatibility === "native"
        ? t("resCompatNative")
        : t("resCompatPartial");
    const badges = make("div", {
      className: "resources-badges",
      children: [
        badge(statusLabel, source.status === "degraded" ? "warn" : "ok"),
        badge(compatLabel, row.compatibility === "native" ? "ok" : "warn"),
        badge(
          capabilityText(row.capability),
          row.capability.state === "available" ? "ok" : "neutral",
        ),
      ],
    });
    const limitLine = review.limit
      ? make("p", { className: "resources-limit", text: review.limit })
      : null;

    const copyButton = make("button", {
      className: "glass-pill",
      text: t("resCopyUrl"),
      attrs: { type: "button" },
    });
    copyButton.addEventListener("click", async () => {
      const ok = await copyText(source.officialUrl);
      setLive(
        $(journalIds.status),
        ok ? "resCopied" : "resCopyFailed",
        null,
        ok ? "ok" : "error",
      );
    });
    const homepage = externalLink(
      journal.homepage,
      t("resOpenHomepage"),
      "glass-pill",
    );
    const guideAnchor =
      source.scope === "all" ? "#journal-radar" : "#journal-radar";
    const subscribeGuide = make("a", {
      className: "glass-pill",
      text: t("resHowToSubscribe"),
      attrs: { href: "./" + guideFile + guideAnchor },
    });
    const actions = make("div", {
      className: "resources-actions",
      children: [copyButton, homepage, subscribeGuide].filter(Boolean),
    });

    const fieldRows = FIELD_KEYS.map(([field, labelKey]) => {
      const stateValue = evidence?.fields?.[field] ?? "missing";
      return make("li", {
        className: "resources-field-state resources-field-state--" + stateValue,
        children: [
          make("span", { text: t(labelKey) }),
          make("span", {
            text: t(FIELD_STATE_KEYS[stateValue] ?? "resFieldMissing"),
          }),
        ],
      });
    });
    const detailData = [
      [t("resStatus"), statusLabel],
      [t("resCompatibility"), compatLabel],
      [t("resFilterPlatform"), row.platformName ?? t("resFilterUnknown")],
      [t("resScope"), t(SCOPE_KEYS[source.scope] ?? "resScopeAll")],
      [
        t("resFilterDiscipline"),
        row.disciplineLabels.join(separator) || t("resFilterUnknown"),
      ],
      ...(row.topicLabels.length
        ? [[t("resFilterTopic"), row.topicLabels.join(separator)]]
        : []),
      [
        t("resVerifiedAt"),
        row.verifiedAt ? formatDate(row.verifiedAt) : t("resVerifiedUnknown"),
      ],
      [
        t("resLanguages"),
        Array.isArray(journal.languages) ? journal.languages.join(", ") : "",
      ],
      [t("resSourceId"), source.sourceId],
    ].map(([label, value]) =>
      make("div", {
        className: "resources-detail-row",
        children: [make("dt", { text: label }), make("dd", { text: value })],
      }),
    );
    const detailsBody = make("div", {
      className: "resources-details-body",
      children: [
        make("dl", {
          className: "resources-detail-grid",
          children: detailData,
        }),
        make("h4", { text: t("resLimits") }),
        make("p", { text: review.limit || t("resNoLimits") }),
        make("h4", { text: t("resFields") }),
        make("ul", { className: "resources-field-list", children: fieldRows }),
        make("h4", { text: t("resVerificationNote") }),
        make("p", {
          text:
            [
              review.radar,
              evidence?.zoteroVersion ? "Zotero " + evidence.zoteroVersion : "",
            ]
              .filter(Boolean)
              .join(" · ") || t("resVerifiedUnknown"),
        }),
        review.originals.length
          ? make("details", {
              children: [
                make("summary", { text: t("resOriginalNotes") }),
                ...review.originals.map((text) =>
                  make("p", { text, attrs: { lang: "zh-CN" } }),
                ),
              ],
            })
          : null,
        make("h4", { text: t("resCopyUrl") }),
        make("code", { className: "resources-url", text: source.officialUrl }),
      ],
    });
    const details = make("details", {
      className: "resources-journal-details",
      children: [make("summary", { text: t("resDetails") }), detailsBody],
    });

    return make("article", {
      className: "resources-card resources-journal",
      attrs: { "data-source-id": source.sourceId },
      children: [
        make("div", {
          className: "resources-card-head",
          children: [
            make("div", {
              className: "resources-card-heading",
              children: [title, aliases, meta].filter(Boolean),
            }),
            badges,
          ],
        }),
        limitLine,
        actions,
        details,
      ],
    });
  }

  function renderJournals() {
    const view = state.journalView;
    const list = $(journalIds.list);
    const summary = $(journalIds.summary);
    if (!list) return;
    clearNode(list);
    if (!view) {
      if (summary) summary.textContent = "";
      return;
    }
    const result = view.filter(readJournalFilters());
    if (summary)
      summary.textContent = t("resSummary", {
        journals: result.journals,
        sources: result.sources,
      });
    if (!result.rows.length) {
      if (result.totalSources === 0) {
        const link = externalLink(
          PUBLIC_LINKS.journalRequest,
          t("resContributeJournal"),
          "glass-pill",
        );
        const block = messageBlock("resCatalogEmpty", null);
        if (link) block.append(link);
        list.append(block);
      } else {
        list.append(
          messageBlock("resNoResults", "resNoResultsHint", {
            key: "resClearFilters",
            run: resetJournalFilters,
          }),
        );
      }
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const row of result.rows) fragment.append(renderJournalCard(row));
    list.append(fragment);
  }

  function resetJournalFilters() {
    if ($(journalIds.search)) $(journalIds.search).value = "";
    for (const id of [
      journalIds.domain,
      journalIds.discipline,
      journalIds.topic,
      journalIds.platform,
    ])
      if ($(id)) $(id).value = "";
    if ($(journalIds.capability)) $(journalIds.capability).value = "all";
    renderJournals();
  }

  function populateJournalFilters(view) {
    populateSelect($(journalIds.domain), view.options.domains, "resFilterAll");
    populateSelect(
      $(journalIds.discipline),
      view.options.disciplines,
      "resFilterAll",
    );
    populateSelect($(journalIds.topic), view.options.topics, "resFilterAll");
    const platformExtra = view.options.hasUnknownPlatform
      ? [{ value: "unknown", label: t("resFilterUnknown") }]
      : [];
    populateSelect(
      $(journalIds.platform),
      view.options.platforms,
      "resFilterAll",
      platformExtra,
    );
  }

  function renderCatalogError(messageId) {
    const list = $(messageId.list);
    if (list) {
      clearNode(list);
      list.append(
        messageBlock("resLoadError", null, {
          key: "resRetry",
          run: loadCatalogFlow,
        }),
      );
    }
    if (messageId.summary && $(messageId.summary))
      $(messageId.summary).textContent = "";
    if (messageId.status && $(messageId.status))
      setLive($(messageId.status), "resLoadError", null, "error");
  }

  async function loadCatalogFlow() {
    state.catalogError = false;
    state.journalView = null;
    state.toolViews = { connectors: null, skills: null };
    const journalList = $(journalIds.list);
    if (journalList) clearNode(journalList);
    if ($(journalIds.summary)) $(journalIds.summary).textContent = "";
    setLive($(journalIds.status), "resLoading");
    for (const kind of ["connectors", "skills"]) {
      const list = $(kind + "-list");
      if (list) clearNode(list);
      setLive($(kind + "-status"), "resLoading");
    }
    try {
      const catalog = await loadCatalog({
        base: config.base || "./registry/",
        fetchImpl: globalThis.fetch,
        cryptoImpl: globalThis.crypto,
      });
      const rules = await loadPublishedRules({
        base: config.base || "./registry/",
        fetchImpl: globalThis.fetch,
        cryptoImpl: globalThis.crypto,
        journalsSha256: catalog.manifest.files.journals.sha256,
        journals: catalog.journals,
      });
      state.capabilities = computeCapabilities(
        catalog.journals,
        catalog.manifest,
        rules,
        config.releasedClients,
      );
      state.journalView = createCatalogView({
        journals: catalog.journals,
        taxonomy: catalog.taxonomy,
        platforms: config.platforms || {},
        platformSources: config.sources || {},
        capabilities: state.capabilities,
        lang,
      });
      state.toolViews = {
        connectors: createToolView({
          items: catalog.connectors,
          taxonomy: catalog.taxonomy,
          lang,
        }),
        skills: createToolView({
          items: catalog.skills,
          taxonomy: catalog.taxonomy,
          lang,
        }),
      };
      setLive($(journalIds.status), "");
      populateJournalFilters(state.journalView);
      renderJournals();
      for (const kind of ["connectors", "skills"]) {
        populateToolFilters(kind);
        renderTools(kind);
      }
    } catch {
      state.catalogError = true;
      renderCatalogError({
        list: journalIds.list,
        status: journalIds.status,
        summary: journalIds.summary,
      });
      for (const kind of ["connectors", "skills"]) {
        clearNode($(kind + "-list"));
        $(kind + "-list").append(
          messageBlock("resLoadError", null, {
            key: "resRetry",
            run: loadCatalogFlow,
          }),
        );
        setLive($(kind + "-status"), "");
      }
    }
  }

  function toolFilterIds(kind) {
    return {
      search: kind + "-search",
      task: kind + "-task",
      agent: kind + "-agent",
      reset: kind + "-reset",
      status: kind + "-status",
      list: kind + "-list",
    };
  }

  function readToolFilters(kind) {
    const ids = toolFilterIds(kind);
    return {
      search: $(ids.search)?.value ?? "",
      task: $(ids.task)?.value ?? "",
      agent: $(ids.agent)?.value ?? "",
    };
  }

  function populateToolFilters(kind) {
    const view = state.toolViews[kind];
    if (!view) return;
    const ids = toolFilterIds(kind);
    populateSelect($(ids.task), view.options.tasks, "resFilterAll");
    populateSelect($(ids.agent), view.options.agents, "resFilterAll");
  }

  function renderTools(kind) {
    const view = state.toolViews[kind];
    const ids = toolFilterIds(kind);
    const list = $(ids.list);
    if (!list) return;
    clearNode(list);
    if (!view) return;
    setLive($(ids.status), "");
    const result = view.filter(readToolFilters(kind));
    if (!view.rows.length) {
      const block = messageBlock(
        kind === "connectors" ? "resConnectorsEmpty" : "resSkillsEmpty",
        null,
      );
      const link = externalLink(
        PUBLIC_LINKS.tool,
        t("resToolRecommend"),
        "glass-pill",
      );
      if (link) block.append(link);
      list.append(block);
      return;
    }
    if (!result.rows.length) {
      list.append(
        messageBlock("resToolNoResults", null, {
          key: "resClearFilters",
          run: () => {
            resetToolFilters(kind);
          },
        }),
      );
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const row of result.rows) fragment.append(renderToolCard(row, kind));
    list.append(fragment);
  }

  function resetToolFilters(kind) {
    const ids = toolFilterIds(kind);
    if ($(ids.search)) $(ids.search).value = "";
    if ($(ids.task)) $(ids.task).value = "";
    if ($(ids.agent)) $(ids.agent).value = "";
    renderTools(kind);
  }

  function renderToolCard(row, kind) {
    const item = row.item;
    const statusLabel =
      item.status === "degraded"
        ? t("resStatusDegraded")
        : t("resStatusActive");
    const title = make("h3", {
      className: "resources-card-title",
      text: item.name || item.id,
    });
    const meta = make("p", {
      className: "resources-meta",
      children: [
        make("span", {
          text:
            t("resToolMaintainer") +
            ": " +
            (item.maintainer || t("resTaskUnknown")),
        }),
        " · ",
        make("span", {
          text:
            t("resToolVersion") + ": " + (item.version || t("resTaskUnknown")),
        }),
        " · ",
        make("span", {
          text:
            t("resToolLicense") + ": " + (item.license || t("resTaskUnknown")),
        }),
      ],
    });
    const badges = make("div", {
      className: "resources-badges",
      children: [
        badge(statusLabel, item.status === "degraded" ? "warn" : "ok"),
        badge(
          kind === "connectors" ? t("resTabConnectors") : t("resTabSkills"),
          "neutral",
        ),
      ],
    });
    const description = make("p", {
      className: "resources-description",
      text: item.description || "",
    });
    const degraded =
      item.status === "degraded"
        ? make("p", {
            className: "resources-limit",
            text:
              (item.statusReason || t("resStatusDegraded")) +
              (Array.isArray(item.affected) && item.affected.length
                ? " · " + t("resToolAffected") + ": " + item.affected.join(", ")
                : ""),
          })
        : null;
    const links = make("div", { className: "resources-actions" });
    const homepageLink = externalLink(
      item.homepage,
      t("resToolHomepage"),
      "glass-pill",
    );
    if (homepageLink) links.append(homepageLink);
    const sourceLink = externalLink(
      item.source,
      t("resToolSource"),
      "glass-pill",
    );
    if (sourceLink) links.append(sourceLink);
    const detailRows = [
      [t("resToolPurpose"), item.description || t("resTaskUnknown")],
      [t("resToolRecommendation"), item.recommendation || t("resTaskUnknown")],
      [
        t("resToolCompatibleAgents"),
        row.agentLabels.join(", ") || t("resToolNoneListed"),
      ],
      [t("resToolTasks"), row.taskLabels.join(", ") || t("resToolNoneListed")],
      [
        t("resToolPermissions"),
        Array.isArray(item.permissions) && item.permissions.length
          ? item.permissions.join(", ")
          : t("resToolNoneListed"),
      ],
      [
        t("resToolDependencies"),
        Array.isArray(item.dependencies) && item.dependencies.length
          ? item.dependencies.join(", ")
          : t("resToolNoneListed"),
      ],
      [
        t("resToolVerification"),
        [item.verification, item.verifiedAt ? formatDate(item.verifiedAt) : ""]
          .filter(Boolean)
          .join(" · ") || t("resVerifiedUnknown"),
      ],
      [t("resToolMinPlugin"), item.minPluginVersion || t("resTaskUnknown")],
      [t("resSourceId"), item.id],
    ];
    if (item.resourcePath)
      detailRows.push([t("resToolSource"), item.resourcePath]);
    const details = make("details", {
      className: "resources-journal-details",
      children: [
        make("summary", { text: t("resDetails") }),
        make("div", {
          className: "resources-details-body",
          children: make("dl", {
            className: "resources-detail-grid",
            children: detailRows.map(([label, value]) =>
              make("div", {
                className: "resources-detail-row",
                children: [
                  make("dt", { text: label }),
                  make("dd", { text: value }),
                ],
              }),
            ),
          }),
        }),
      ],
    });
    return make("article", {
      className: "resources-card resources-tool",
      attrs: { "data-tool-id": item.id },
      children: [
        make("div", {
          className: "resources-card-head",
          children: [
            make("div", {
              className: "resources-card-heading",
              children: [title, meta],
            }),
            badges,
          ],
        }),
        description,
        degraded,
        links,
        details,
      ],
    });
  }

  function renderTaskCard(row) {
    const task = row.task;
    const summary = task.summary[lang] || task.summary.en;
    const instructions = task.instructions[lang] || task.instructions.en;
    const completion = task.completion[lang] || task.completion.en;
    const statusKey =
      {
        "needs-source": "resTaskSource",
        "needs-verification": "resTaskVerification",
        "needs-adaptation": "resTaskAdaptation",
        "needs-fix": "resTaskFix",
      }[task.status] || task.status;
    const hints = task.participation.map((item) => {
      const key =
        {
          "no-code": "resTaskNoCoding",
          "good-first-issue": "resTaskGoodFirst",
          "help-wanted": "resTaskHelpWanted",
        }[item] || item;
      return badge(t(key), "neutral");
    });
    const issueLink = issueUrl(task.issueNumber);
    const openLink = issueLink
      ? make("a", {
          className: "pill-cta resources-action",
          text: t("resTaskOpenIssue"),
          attrs: { href: issueLink, target: "_blank", rel: "noopener" },
        })
      : null;
    const copyButton = make("button", {
      className: "glass-pill",
      text: t("resTaskCopyId"),
      attrs: { type: "button" },
    });
    copyButton.addEventListener("click", async () => {
      const ok = await copyText(task.taskId);
      setLive(
        $(taskIds.statusLine),
        ok ? "resTaskIdCopied" : "resTaskCopyFailed",
        null,
        ok ? "ok" : "error",
      );
    });
    const meta = make("p", {
      className: "resources-meta",
      children: [
        make("span", {
          text: t("resTaskUpdated") + ": " + formatDate(task.updatedAt),
        }),
        " · ",
        make("span", {
          text:
            t("resTaskFilterDiscipline") +
            ": " +
            (row.disciplineLabel ?? t("resTaskUnknown")),
        }),
        " · ",
        make("span", {
          text:
            t("resTaskFilterPlatform") +
            ": " +
            (row.platformLabel ?? t("resTaskUnknown")),
        }),
      ],
    });
    return make("article", {
      className: "resources-card resources-task",
      attrs: { "data-task-id": task.taskId },
      children: [
        make("div", {
          className: "resources-card-head",
          children: [
            make("div", {
              className: "resources-card-heading",
              children: [
                make("h3", {
                  className: "resources-card-title",
                  text: task.journal,
                }),
                meta,
              ],
            }),
            make("div", {
              className: "resources-badges",
              children: [badge(t(statusKey), "warn"), ...hints],
            }),
          ],
        }),
        make("p", {
          className: "resources-task-id",
          children: [
            make("span", { text: t("resTaskId") + ": " }),
            make("code", { text: task.taskId }),
          ],
        }),
        make("dl", {
          className: "resources-task-answers",
          children: [
            ["resTaskNeed", summary],
            ["resTaskHow", instructions],
            ["resTaskDone", completion],
          ].map(([key, value]) =>
            make("div", {
              className: "resources-detail-row",
              children: [
                make("dt", { text: t(key) }),
                make("dd", { text: value }),
              ],
            }),
          ),
        }),
        make("div", {
          className: "resources-actions",
          children: [copyButton, openLink].filter(Boolean),
        }),
      ],
    });
  }

  function populateTaskFilters(view) {
    const disciplineExtra = view.options.hasUnknownDiscipline
      ? [{ value: "unknown", label: t("resTaskUnknown") }]
      : [];
    const platformExtra = view.options.hasUnknownPlatform
      ? [{ value: "unknown", label: t("resTaskUnknown") }]
      : [];
    populateSelect(
      $(taskIds.discipline),
      view.options.disciplines,
      "resFilterAll",
      disciplineExtra,
    );
    populateSelect(
      $(taskIds.platform),
      view.options.platforms,
      "resFilterAll",
      platformExtra,
    );
  }

  function renderTasks() {
    const list = $(taskIds.list);
    const snapshot = $(taskIds.snapshot);
    if (!list) return;
    clearNode(list);
    if (snapshot) snapshot.textContent = "";
    if (!state.taskView) return;
    const result = state.taskView.filter(readTaskFilters());
    if (snapshot) {
      snapshot.textContent =
        t("resTasksSnapshot", { time: formatDateTime(result.generatedAt) }) +
        (result.stale ? " " + t("resTasksStale") : "");
      snapshot.dataset.stale = String(result.stale);
    }
    if (!result.total) {
      const link = externalLink(
        PUBLIC_LINKS.journalRequest,
        t("resContributeJournal"),
        "glass-pill",
      );
      const block = messageBlock("resTasksEmpty", null);
      if (link) block.append(link);
      list.append(block);
      return;
    }
    if (!result.rows.length) {
      list.append(
        messageBlock("resTaskNoMatch", null, {
          key: "resClearFilters",
          run: resetTaskFilters,
        }),
      );
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const row of result.rows) fragment.append(renderTaskCard(row));
    list.append(fragment);
  }

  function resetTaskFilters() {
    if ($(taskIds.search)) $(taskIds.search).value = "";
    if ($(taskIds.status)) $(taskIds.status).value = "all";
    if ($(taskIds.discipline)) $(taskIds.discipline).value = "";
    if ($(taskIds.platform)) $(taskIds.platform).value = "";
    if ($(taskIds.noCode)) $(taskIds.noCode).checked = false;
    renderTasks();
  }

  async function loadTasksFlow() {
    state.tasksError = false;
    state.taskView = null;
    const list = $(taskIds.list);
    if (list) clearNode(list);
    setLive($(taskIds.statusLine), "resLoading");
    try {
      const text = await fetchText(
        globalThis.fetch,
        config.tasksUrl || "./community/tasks.json",
      );
      const doc = JSON.parse(text);
      const view = createTaskView(doc, {
        lang,
        taxonomy: config.taskTaxonomy,
        platforms: config.platforms || {},
        now: Date.now(),
      });
      state.tasks = doc;
      state.taskView = view;
      setLive($(taskIds.statusLine), "");
      populateTaskFilters(view);
      renderTasks();
    } catch {
      state.tasksError = true;
      setLive($(taskIds.statusLine), "");
      if ($(taskIds.snapshot)) $(taskIds.snapshot).textContent = "";
      if (list)
        list.append(
          messageBlock("resTasksLoadError", null, {
            key: "resRetry",
            run: loadTasksFlow,
          }),
        );
    }
  }

  function bindFilters() {
    const journalFilterIds = [
      journalIds.search,
      journalIds.domain,
      journalIds.discipline,
      journalIds.topic,
      journalIds.platform,
      journalIds.capability,
    ];
    for (const id of journalFilterIds) {
      const node = $(id);
      if (!node) continue;
      node.addEventListener("input", renderJournals);
      node.addEventListener("change", renderJournals);
    }
    if ($(journalIds.reset))
      $(journalIds.reset).addEventListener("click", resetJournalFilters);
    const journalForm = $("journal-filters");
    if (journalForm)
      journalForm.addEventListener("submit", (event) => event.preventDefault());

    for (const kind of ["connectors", "skills"]) {
      const ids = toolFilterIds(kind);
      for (const id of [ids.search, ids.task, ids.agent]) {
        const node = $(id);
        if (!node) continue;
        node.addEventListener("input", () => renderTools(kind));
        node.addEventListener("change", () => renderTools(kind));
      }
      if ($(ids.reset))
        $(ids.reset).addEventListener("click", () => resetToolFilters(kind));
    }

    for (const id of [
      taskIds.search,
      taskIds.status,
      taskIds.discipline,
      taskIds.platform,
      taskIds.noCode,
    ]) {
      const node = $(id);
      if (!node) continue;
      node.addEventListener("input", renderTasks);
      node.addEventListener("change", renderTasks);
    }
    if ($(taskIds.reset))
      $(taskIds.reset).addEventListener("click", resetTaskFilters);
    const taskForm = $("task-filters");
    if (taskForm)
      taskForm.addEventListener("submit", (event) => event.preventDefault());
  }

  bindTabs();
  bindTheme();
  bindFilters();
  loadBits();
  function loadBits() {
    loadCatalogFlow();
    loadTasksFlow();
  }
}

if (
  typeof document !== "undefined" &&
  typeof document.getElementById === "function" &&
  document.getElementById("resources-payload")
) {
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", () => start(), {
      once: true,
    });
  else start();
}
