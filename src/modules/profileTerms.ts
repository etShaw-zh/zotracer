// Profile labels are for people to read. Radar's broader, overlapping search
// terms stay in radarEngine and are never used as display labels here.
type Term = { key: string; label: string };
type Kind = "topics" | "methods";
const aliases = new Map<string, Term & { kind: Kind }>();
const han = /[\u3400-\u9fff]/;
const separators = new RegExp("[^\\p{L}\\p{M}\\p{N}]+", "gu");
function normalize(text: string) {
  return text
    .normalize("NFKC")
    .replace(/\b(?:[a-z]\.){2,}/gi, (s) => s.replace(/\./g, ""));
}
function fold(text: string) {
  return normalize(text).toLowerCase().replace(separators, " ").trim();
}

// Match a small set of unambiguous translations and alternate spellings.
// Preserve Chinese labels when available, and use standard acronym casing.
function vocabulary(kind: Kind, entries: string[][]) {
  for (const [canonical, ...other] of entries) {
    const key = fold(canonical);
    for (const name of [canonical, ...other]) {
      const label =
        han.test(name) && !/^[A-Z]+$/.test(canonical) ? name : canonical;
      aliases.set(fold(name), { key, label, kind });
    }
  }
}
vocabulary("topics", [
  ["AI", "artificial intelligence", "人工智能"],
  [
    "GenAI",
    "generative AI",
    "generative artificial intelligence",
    "生成式人工智能",
  ],
  [
    "LLM",
    "LLMs",
    "large language model",
    "large language models",
    "大语言模型",
    "大型语言模型",
  ],
  [
    "CSCL",
    "computer supported collaborative learning",
    "计算机支持的协作学习",
    "计算机支持的合作学习",
  ],
  ["collaborative problem solving", "协作问题解决", "协同问题解决"],
  ["collaborative learning", "协作学习"],
  ["educational design research", "教育设计研究"],
  ["self-regulated learning", "自我调节学习"],
  ["peer assessment", "同伴互评", "同伴评价"],
  ["peer feedback", "同伴反馈"],
  ["dialogic teaching", "对话式教学", "对话教学"],
  ["dialogic intelligence", "inteligencia dialógica", "对话智能", "对话式智能"],
  ["teaching interaction", "教学交互"],
  ["embodied learning", "具身学习"],
  ["epistemic co-agency"],
  ["ChatGPT"],
  ["learning analytics", "学习分析"],
  ["connectivism", "联通主义"],
  ["climate change", "气候变化"],
  ["biodiversity", "生物多样性"],
  ["public health", "公共卫生"],
]);
vocabulary("methods", [
  ["design-based research", "DBR", "基于设计的研究", "设计型研究"],
  ["social network analysis", "SNA", "社会网络分析"],
  [
    "SAOM",
    "SAOMs",
    "stochastic actor oriented model",
    "stochastic actor oriented models",
    "stochastic actor based model",
    "stochastic actor based models",
    "随机行动者导向模型",
    "随机行动者驱动模型",
  ],
  [
    "ERGM",
    "ERGMs",
    "exponential random graph model",
    "exponential random graph models",
    "指数随机图模型",
  ],
  [
    "structural equation modeling",
    "structural equation modelling",
    "structural equation model",
    "structural equation models",
    "结构方程模型",
  ],
  [
    "mixed methods",
    "mixed method",
    "mixed methodology",
    "混合研究方法",
    "混合方法",
  ],
  ["meta-analysis", "meta analyses", "元分析", "荟萃分析"],
  [
    "systematic review",
    "systematic reviews",
    "systematic literature review",
    "systematic literature reviews",
    "系统综述",
    "系统性综述",
    "系统文献综述",
  ],
  [
    "randomized controlled trial",
    "randomised controlled trial",
    "randomized controlled trials",
    "randomised controlled trials",
    "随机对照试验",
  ],
  ["quasi-experimental design", "quasi experimental", "准实验设计", "准实验"],
  [
    "longitudinal study",
    "longitudinal studies",
    "longitudinal design",
    "longitudinal analysis",
    "纵向研究",
    "追踪研究",
  ],
  ["discourse analysis", "话语分析"],
  ["conversation analysis", "会话分析"],
  ["content analysis", "内容分析"],
  ["thematic analysis", "theme analysis", "主题分析"],
  ["grounded theory", "扎根理论"],
  [
    "qualitative research",
    "qualitative study",
    "qualitative studies",
    "质性研究",
  ],
  ["ethnography", "ethnographic", "民族志"],
  ["case study", "case studies", "案例研究", "个案研究"],
  ["cohort study", "cohort studies", "队列研究"],
  ["logistic regression", "逻辑回归"],
  ["linear regression", "线性回归"],
  ["multiple regression", "多元回归"],
  ["multilevel regression", "多层回归"],
  ["topic modeling", "topic modelling", "主题建模"],
  ["machine learning", "机器学习"],
  ["NLP", "natural language processing", "自然语言处理"],
]);

// The folded dictionary contains only letters, digits and spaces. Match whole
// Latin words but allow Chinese phrases in text without whitespace.
// Ordinary nouns such as "biodiversity" should merge only as a whole term
// ("marine biodiversity" still names a distinct subject).
const names = [...aliases]
  .filter(
    ([name, entry]) =>
      entry.kind === "methods" ||
      han.test(name) ||
      entry.label !== name ||
      name.endsWith(" research"),
  )
  .map(([name]) => name)
  .sort((a, b) => b.length - a.length);
function conceptPattern(names: string[], flags: string) {
  return new RegExp(
    "\\b(?:" +
      names.filter((s) => !han.test(s)).join("|") +
      ")\\b|" +
      names.filter((s) => han.test(s)).join("|"),
    flags,
  );
}
const known = conceptPattern(names, "giu");

export function profileKey(label: string): string {
  const key = fold(label);
  return aliases.get(key)?.key ?? key;
}

// Prefer a recognized concept over remaining words from the same title.
export function knownProfileTerm(key: string) {
  return aliases.has(key);
}

const boundary = new Set(
  (
    "a an and or at by for from in of on to the with without within under into over between through during this that these those there we it its how where when why what which who " +
    "are was were has have been can may their our your you not among across use using based new paper research study studies results analysis evidence findings effects effect impact case " +
    "is as be but if also than more less so two three both do does did will could should all some each about other different abstract background introduction conclusions conclusion methods method approach " +
    "exploring examining understanding rethinking analyzing analysing investigating evaluating comparing studying designing towards toward beyond via driven powered assisted versus vs"
  ).split(" "),
);
const generic = new Set(
  (
    "role roles space learning education online technology digital students student teachers teacher development model models design framework system systems applications recent data " +
    "teaching interaction interactions collaboration performance factors challenges implications practice theory perspective perspectives approach trends future support systematic educational " +
    "iso standard semantically conceptual discussion practices review reviews age differences situations augmented classroom classrooms " +
    "研究 分析 影响 综述 结果 探索 发现 方法 作用 本文 我们 相关 目的 结论 因素 一个 一种 现状 进展 新进展 发展 学习 教育 学生 教学 教师 在线 数字 技术 模式 模型 设计 应用 机制 系统 " +
    "支持 价值 关键问题 环境 时代 理论 技术理论 发展 脉络 展望 启示 挑战 对策"
  ).split(" "),
);

function phrases(part: string, add: (label: string) => void) {
  if (han.test(part)) {
    for (const phrase of part.split(
      /中的|中$|下的|关于|对于|基于|研究|探讨|通过|是否|影响|^在(?!线)|[的和及]|(?<!参)与/,
    )) {
      if (phrase.length >= 2 && phrase.length <= 12 && !generic.has(phrase))
        add(phrase);
    }
    return;
  }
  const words: string[] = [];
  function flush() {
    if (
      words.length &&
      words.length <= 5 &&
      words.some((word) => !generic.has(word.toLowerCase())) &&
      !/^(systematic|educational|collaborative|social|oriented|augmented)$/i.test(
        words[words.length - 1],
      )
    )
      add(words.join(" "));
    words.length = 0;
  }
  for (const token of part.split(" ")) {
    const word = token.toLowerCase();
    if (word.length < 2 || boundary.has(word) || /^\d+$/.test(word)) flush();
    else words.push(/^[A-Z]{2,6}$/.test(token) ? token : word);
  }
  flush();
}

export function profileTerms(title: string): Record<Kind, Term[]> {
  const topics = new Map<string, Term>();
  const methods = new Map<string, Term>();
  function add(label: string) {
    if (label.length > 72) return;
    const raw = fold(label);
    const alias = aliases.get(raw);
    const key = alias?.key ?? raw;
    const group = alias?.kind === "methods" ? methods : topics;
    if (!group.has(key)) group.set(key, { key, label: alias?.label ?? label });
  }

  // Extract complete clauses, never prefixes or overlapping word pairs. Keep
  // punctuation as a boundary so a subtitle cannot finish the preceding phrase.
  for (const clause of normalize(title).split(
    /[?!:;,.()[\]{}。！？、—/|]|\btext[- ]based\b/i,
  )) {
    const text = clause.replace(separators, " ").trim();
    const chunks = text.replace(known, "|$&|").split("|");
    for (const [i, chunk] of chunks.entries()) {
      if (i % 2) {
        add(chunk);
        continue;
      }
      // An acronym can be the first half of a hyphenated modifier, e.g.
      // “AI-augmented”. Do not turn its suffix into the next topic.
      const rest = i
        ? chunk.replace(
            /^\s+(augmented|infused|enabled|generated|supported)\s+/i,
            "",
          )
        : chunk;
      for (const part of rest.split(/([\u3400-\u9fff]+)/)) phrases(part, add);
    }
  }
  return { topics: [...topics.values()], methods: [...methods.values()] };
}

// Match the same concepts in both directions, including dictionary entries
// that the editor only abbreviates when a whole title clause is a match.
const variants = new Map<string, string[]>();
for (const [name, { key }] of aliases) {
  const list = variants.get(key) ?? [];
  list.push(name);
  variants.set(key, list);
}
// Keep Zotero identity keys unchanged. Matching, unlike deduplication, needs
// word boundaries for Chinese titles such as "使用SAOM模型" and dotted acronyms.
export function radarText(text: string) {
  return fold(text)
    .replace(/([\u3400-\u9fff]+)(?=[a-z0-9])/g, "$1 ")
    .replace(/([a-z0-9])(?=[\u3400-\u9fff])/g, "$1 ");
}
export function profileVariants(label: string) {
  const key = profileKey(label);
  return variants.get(key) ?? [radarText(key)];
}
export function profileMatches(text: string, words: string[]) {
  return words.some(
    (word) =>
      word &&
      (han.test(word)
        ? text.includes(word)
        : (" " + text + " ").includes(" " + word + " ")),
  );
}
export function matchedConcepts(text: string) {
  const matches = new Set<string>();
  // Keep longer concepts intact, e.g. generative AI and artificial intelligence.
  for (const name of text.match(concepts) ?? [])
    matches.add(aliases.get(name)!.key);
  return matches;
}
const dictionary = [...aliases.keys()].sort((a, b) => b.length - a.length);
const concepts = conceptPattern(dictionary, "gu");
