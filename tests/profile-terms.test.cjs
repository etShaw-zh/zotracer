const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { profileTerms, profileKey } = loadTS("src/modules/profileTerms.ts");
const labels = (title, kind = "topics") =>
  Array.from(profileTerms(title)[kind], (term) => term.label);

test("acronyms, full terms and translations contribute only once per title", () => {
  const title =
    "Artificial Intelligence (AI) in Computer-Supported Collaborative Learning (CSCL) — 人工智能与计算机支持的协作学习";
  assert.deepEqual(labels(title), ["AI", "CSCL"]);
  for (const alias of [
    "ai",
    "ＡＩ",
    "A.I.",
    "人工智能",
    "Artificial intelligence",
  ])
    assert.equal(profileKey(alias), "ai");
  assert.equal(profileKey("计算机支持的协作学习"), profileKey("cscl"));
  assert.equal(profileKey(" Peer–feedback "), profileKey("同伴反馈"));
  assert.notEqual(profileKey("同伴互评"), profileKey("同伴反馈"));
});

test("the longest matching phrase wins and no arbitrary word pairs leak into topics", () => {
  const title =
    "The role of AI in collaborative problem-solving: a systematic educational design research study";
  assert.deepEqual(labels(title), [
    "AI",
    "collaborative problem solving",
    "educational design research",
  ]);
  assert.deepEqual(
    labels("role, space, systematic educational, students, education"),
    [],
  );
  assert.ok(!labels("Training in Spain and CSCLab").includes("AI"));
  assert.ok(!labels("Training in Spain and CSCLab").includes("CSCL"));
});

test("methods merge by concept rather than becoming overlapping partial labels", () => {
  const title =
    "Social network analysis (SNA) with stochastic actor-oriented models (SAOMs) and mixed methods";
  assert.deepEqual(labels(title), []);
  assert.deepEqual(labels(title, "methods"), [
    "social network analysis",
    "SAOM",
    "mixed methods",
  ]);
  assert.deepEqual(labels("随机行动者导向模型与社会网络分析", "methods"), [
    "SAOM",
    "社会网络分析",
  ]);
  assert.equal(profileKey("社会网络分析"), profileKey("SNA"));
  assert.equal(profileKey("stochastic actor-based models"), profileKey("SAOM"));
  assert.equal(profileKey("Meta-analyses"), profileKey("荟萃分析"));
  assert.notEqual(profileKey("会话分析"), profileKey("话语分析"));
});

test("title chunks generalize outside the alias vocabulary and keep complete Chinese words", () => {
  assert.deepEqual(
    labels("Ocean acidification and marine biodiversity: a systematic review"),
    ["ocean acidification", "marine biodiversity"],
  );
  assert.deepEqual(labels("Effects of DNA repair on genome stability"), [
    "DNA repair",
    "genome stability",
  ]);
  assert.deepEqual(labels("在线讨论中的同伴选择与关系演化研究"), [
    "在线讨论",
    "同伴选择",
    "关系演化",
  ]);
  assert.deepEqual(labels("课堂参与和学习动机的影响因素"), [
    "课堂参与",
    "学习动机",
  ]);
  assert.deepEqual(labels(""), []);
});

test("headings, generic fragments, and long identifiers do not crowd out the subject", () => {
  assert.deepEqual(labels("人工智能支持下的协作学习研究现状与展望"), [
    "AI",
    "协作学习",
  ]);
  assert.deepEqual(
    labels("Analyzing idea development in asynchronous discussion forums"),
    ["idea development", "asynchronous discussion forums"],
  );
  assert.deepEqual(
    labels("A conceptual analysis: ROLE and SPACE in marine ecosystems"),
    ["marine ecosystems"],
  );
  assert.deepEqual(labels("x".repeat(300)), []);
});

test("bilingual subtitles and hyphenated modifiers do not generate duplicate or broken concepts", () => {
  assert.deepEqual(labels("Dialogic intelligence / inteligencia dialógica"), [
    "dialogic intelligence",
  ]);
  assert.deepEqual(
    labels(
      "Idea development in creativity-oriented text-based discussion forums",
    ),
    ["idea development", "discussion forums"],
  );
  assert.deepEqual(labels("联通主义学习中教学交互研究的价值与关键问题"), [
    "联通主义",
    "教学交互",
  ]);
  assert.deepEqual(labels("Design-based research with ChatGPT", "methods"), [
    "design-based research",
  ]);
});

test("keys round-trip from displayed labels and extraction is deterministic", () => {
  const title =
    "Artificial intelligence in 同伴互评: 自然语言处理与协作学习 (LLMs)";
  const a = profileTerms(title);
  assert.deepEqual(a, profileTerms(title));
  for (const terms of [a.topics, a.methods]) {
    assert.equal(new Set(terms.map((t) => t.key)).size, terms.length);
    for (const { key, label } of terms) assert.equal(profileKey(label), key);
  }
});

test("a broken hyphenated modifier or generic theory is not a topic", () => {
  assert.deepEqual(labels("GenAI-augmented embodied learning"), [
    "GenAI",
    "embodied learning",
  ]);
  assert.deepEqual(labels("AI-infused interactive systems"), [
    "AI",
    "interactive systems",
  ]);
  assert.deepEqual(labels("教学交互理论"), ["教学交互"]);
});
