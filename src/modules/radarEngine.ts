import { doiValue } from "./feeds/doi";
import type {
  RadarEntry,
  RadarPaper,
  RadarProfile,
  RadarReference,
  RadarScan,
  RadarSettings,
  RadarSignal,
  SupplementField,
} from "./radarTypes";

export { doiValue };

const DAY = 86400000;
const separators = new RegExp("[^\\p{L}\\p{N}]+", "gu");
function fold(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(separators, " ").trim();
}

function doiOf(paper: Pick<RadarPaper, "doi">) {
  const value = doiValue(paper.doi);
  return value && "doi:" + value;
}

// Prefer retaining two possible editions over fusing short generic titles.
function titleKey(paper: Pick<RadarPaper, "title" | "authors" | "date">) {
  const title = fold(paper.title);
  if (title.length < (/[\u3400-\u9fff]/.test(title) ? 4 : 8)) return "";
  const first = fold((paper.authors[0] || "").split(",")[0])
    .split(" ")
    .pop();
  if (first) return "title:" + title + ":" + first;
  const year = paper.date.match(/\b(?:19|20)\d{2}\b/)?.[0];
  return year && title.length >= 16 ? "year:" + title + ":" + year : "";
}

// A secondary match is valid for a later copy without a DOI only.
// Keep this namespace separate from primary title-only identities.
export function radarTitleAlias(
  paper: Pick<RadarPaper, "doi" | "title" | "authors" | "date">,
): string {
  const title = doiOf(paper) && titleKey(paper);
  return title ? "fallback:" + title : "";
}

// A publisher can correct a title or supply a DOI after Zotero has already
// created the item. The key is unique within its feed, not across feeds.
export function radarFeedAlias(paper: Pick<RadarPaper, "libraryId" | "key">) {
  return "feed:" + paper.libraryId + ":" + paper.key;
}

type FeedIdentity = Pick<RadarPaper, "libraryId" | "key" | "feedKeys" | "doi">;
function feedKeys(paper: FeedIdentity) {
  return paper.feedKeys ?? [radarFeedAlias(paper)];
}

// As with title aliases, a known DOI takes precedence over a local fallback.
// Older issues and single-source recommendations have only the primary key.
export function radarFeedAliases(paper: FeedIdentity) {
  const keys = feedKeys(paper);
  return doiOf(paper) ? keys.map((key) => "fallback:" + key) : keys;
}

export function radarIdentity(paper: RadarPaper): string {
  return (
    doiOf(paper) ||
    titleKey(paper) ||
    "rss:" + paper.libraryId + ":" + paper.key
  );
}

function mergeCopies(prev: RadarPaper, p: RadarPaper): RadarPaper {
  const [a, b] =
    p.abstract.length > prev.abstract.length ? [p, prev] : [prev, p];
  const merged: RadarPaper = {
    ...a,
    doi: doiOf(a) ? a.doi : b.doi,
    url: a.url || b.url,
    journal: a.journal || b.journal,
    authors: a.authors.length ? a.authors : b.authors,
    sources: [...new Set([...prev.sources, ...p.sources])],
    feedKeys: [...new Set([...feedKeys(prev), ...feedKeys(p)])],
    addedAt: Math.max(prev.addedAt, p.addedAt),
  };
  if (!a.supplement && !b.supplement) return merged;

  // Prefer native evidence from either copy. Keep provenance only for
  // values actually used, including fields borrowed from the shorter copy.
  delete merged.supplement;
  const fields = new Set<SupplementField>([
    ...(a.supplement?.fields ?? []),
    ...(b.supplement?.fields ?? []),
  ]);
  for (const field of fields) {
    const first = a.supplement?.fields.includes(field);
    const second = b.supplement?.fields.includes(field);
    const from =
      !a[field]?.length || (first && b[field]?.length && !second) ? b : a;
    if (field === "authors") merged.authors = from.authors;
    else merged[field] = from[field] ?? "";
    const info = from.supplement;
    if (!info?.fields.includes(field)) continue;
    const meta = (merged.supplement ??= {
      fields: [],
      verifiedAt: info.verifiedAt,
      stale: false,
    });
    meta.fields.push(field);
    meta.verifiedAt = Math.min(meta.verifiedAt, info.verifiedAt);
    meta.stale ||= info.stale;
    if (field === "date") meta.dateMeaning = info.dateMeaning;
  }
  return merged;
}

// Only rejoin current copies known to have appeared together in this issue.
// Their titles can change at different times. Never import old metadata from
// a deselected feed or use the link to override two distinct DOIs.
export function regroupRadarCopies(papers: RadarPaper[], prior: RadarEntry[]) {
  const links = new Map<string, string>();
  for (const { paper, id } of prior) {
    for (const key of paper.feedKeys ?? []) links.set(key, id);
  }
  if (!links.size) return papers;
  const groups = new Map<string, RadarPaper>();
  for (const paper of papers) {
    const key = radarFeedAlias(paper);
    const id = links.get(key);
    if (!id) {
      groups.set(key, paper);
      continue;
    }
    const prev = groups.get(id);
    const doi = doiOf(paper);
    const known = id.startsWith("doi:") ? id : prev && doiOf(prev);
    if (doi && known && known !== doi) {
      groups.set(key, paper);
    } else {
      groups.set(id, prev ? mergeCopies(prev, paper) : paper);
    }
  }
  return [...groups.values()];
}

// A title-only version can arrive from a second subscription, or precede a
// DOI. Index known DOIs first. Never merge two different DOIs by their title.
function eligiblePapers(
  scan: RadarScan,
  seen: Set<string>,
  useful: RadarPaper[],
  owned: RadarPaper[],
) {
  const excluded = new Set(seen);
  const libraryTitles = new Set<string>();
  for (const paper of [...owned, ...useful]) {
    const doi = doiOf(paper),
      title = titleKey(paper);
    if (title) libraryTitles.add(title);
    excluded.add(doi || title || radarIdentity(paper));
  }
  for (const paper of useful)
    for (const alias of radarFeedAliases(paper)) excluded.add(alias);
  const groups = new Map<string, RadarPaper>();
  const aliases = new Map<string, string>();
  const blocked = new Set<string>();
  const rows = scan.candidates
    .filter((p) => p.title.trim())
    .map((p) => ({ p, doi: doiOf(p), title: titleKey(p) }));
  for (const { doi, title } of rows) if (doi && title) aliases.set(title, doi);
  for (const { p, doi, title } of rows) {
    const id = doi || aliases.get(title) || title || radarIdentity(p);
    const keys = feedKeys(p);
    // A title match may have borrowed the DOI of a different paper.
    // Drop the known copy without blocking that explicit DOI.
    if (!doi && keys.some((key) => excluded.has("fallback:" + key))) {
      if (!id.startsWith("doi:")) blocked.add(id);
      continue;
    }
    if (
      excluded.has(id) ||
      keys.some((key) => excluded.has(key)) ||
      excluded.has(title) ||
      (!id.startsWith("doi:") &&
        (libraryTitles.has(title) || excluded.has("fallback:" + title)))
    ) {
      blocked.add(id);
      continue;
    }
    const prev = groups.get(id);
    groups.set(id, prev ? mergeCopies(prev, p) : p);
  }
  for (const id of blocked) groups.delete(id);
  return groups;
}

const stop = new Set(
  (
    "a an and or at by for from in of on to the with without within under into over between through during this that these those there we it its how where when why what which who " +
    "are was were has have been can may their our your you not among across use using based new paper research study studies results analysis evidence findings effects effect impact review case data " +
    "is as be but if also than more less so two three both do does did will could should all some each about other different abstract background introduction discussion conclusions conclusion methods method approach " +
    "研究 分析 基于 影响 综述 综述性 结果 探索 发现 方法 作用 本文 我们 相关 目的 结论 因素 进行 一个 一种"
  ).split(" "),
);
const han = /[\u3400-\u9fff]/;

// These words can be useful in a phrase but a single occurrence makes
// almost any two papers in the same field look related.
const generic = new Set(
  (
    "learning education online technology digital students student teachers teacher " +
    "development model models design framework system systems applications recent " +
    "学习 教育 学生 教学 教师 在线 数字 技术 模式 模型 设计 应用 发展 机制 系统"
  ).split(" "),
);

function broad(term: string) {
  if (generic.has(term)) return true;
  if (term.includes(" "))
    return term.split(" ").every((part) => generic.has(part));
  // Overlapping three-character fragments of a generic Han phrase also
  // carry little information on their own.
  return (
    han.test(term) &&
    term.length <= 4 &&
    [
      "在线学习",
      "在线教育",
      "在线教学",
      "教学设计",
      "教育技术",
      "数字教育",
    ].some((word) => word.includes(term))
  );
}

// Method names have to occur in the title. Shared aliases help retrieve a
// reference across languages without translating the library or its notes.
const methodNames = [
  /\b(?:social network analysis|sna)\b|社会网络分析/,
  /\b(?:stochastic actor (?:oriented|based) models?|saoms?)\b|随机行动者(?:导向|驱动)模型/,
  /\b(?:exponential random graph models?|ergms?)\b|指数随机图模型/,
  /\b(?:structural equation model(?:s|ling|ing)?)\b|结构方程模型/,
  /\b(?:mixed methods?|mixed methodology)\b|混合研究方法|混合方法/,
  /\b(?:meta analysis|meta analyses)\b|元分析|荟萃分析/,
  /\bsystematic (?:literature )?review\b|系统(?:性|文献)?综述/,
  /\b(?:randomized|randomised) controlled trials?\b|随机对照试验/,
  /\bquasi experimental\b|准实验/,
  /\blongitudinal (?:analysis|studies|study|design)\b|纵向研究|追踪研究/,
  /\b(?:discourse|conversation) analysis\b|话语分析|会话分析/,
  /\bcontent analysis\b|内容分析/,
  /\b(?:thematic analysis|theme analysis)\b|主题分析/,
  /\bgrounded theory\b|扎根理论/,
  /\b(?:qualitative research|qualitative studies|qualitative study)\b|质性研究/,
  /\b(?:ethnography|ethnographic)\b|民族志/,
  /\bcase stud(?:y|ies)\b|案例研究|个案研究/,
  /\b(?:logistic|linear|multiple|multilevel) regression\b|(?:多元|线性|逻辑|多层)回归/,
  /\b(?:topic modeling|topic modelling)\b|主题建模/,
  /\bmachine learning\b|机器学习/,
  /\b(?:natural language processing|nlp)\b|自然语言处理/,
];

function methods(title: string) {
  const found: [number, string][] = [];
  for (const [id, pattern] of methodNames.entries()) {
    const name = pattern.exec(title)?.[0];
    if (name) found.push([id, name]);
  }
  return found;
}

function isMuted(p: RadarPaper, muted: string[], feed = false) {
  if (!muted.length) return false;
  const fields = [p.title, p.journal, ...p.authors];
  if (feed) fields.push(p.abstract);
  return fields.some((field) => {
    const text = fold(field);
    return muted.some((word) => contains(text, word));
  });
}

// A small deterministic vocabulary also works on older Zotero releases
// without Intl.Segmenter. Keep adjacent Latin words and overlapping Han
// phrases. A term counts once per paper, regardless of abstract length.
function terms(text: string, labels?: Set<string>) {
  const words = new Set<string>();
  function add(word: string) {
    words.add(word);
    labels?.add(word);
  }
  let previous = "";
  let phrase = "";
  for (const token of text.replace(/([\u3400-\u9fff]+)/g, " $1 ").split(" ")) {
    if (han.test(token)) {
      // Fragments aid retrieval when a phrase has no whitespace boundaries.
      // Only complete phrases are eligible for the user's editable profile.
      for (const part of token.split(
        /[的与和及从了]|^在(?!线)|中的|关于|对于|基于|研究|探讨|通过|是否|影响/,
      )) {
        if (part.length >= 2 && part.length <= 10 && !stop.has(part)) add(part);
        for (const n of [2, 3, 4]) {
          for (let i = 0; i + n <= part.length; i++) {
            const term = part.slice(i, i + n);
            if (!stop.has(term)) words.add(term);
          }
        }
      }
    } else if (token.length > 1 && !stop.has(token) && !/^\d+$/.test(token)) {
      add(token);
      if (previous) add(previous + " " + token);
      if (labels) {
        phrase = phrase ? phrase + " " + token : token;
        // Keep intact short English concepts for display in the profile.
        if (phrase.length <= 52 && phrase.split(" ").length <= 4) add(phrase);
      }
      previous = token;
      continue;
    }
    previous = "";
    phrase = "";
  }
  return words;
}
function contains(text: string, term: string) {
  return (
    !!term &&
    (han.test(term)
      ? text.includes(term)
      : (" " + text + " ").includes(" " + term + " "))
  );
}

function weight(s: RadarSignal, age: number, days: number) {
  // Count a few deliberate gestures per day. Bulk imports and very large
  // highlighting sessions should not crowd out purposeful rereading.
  const gestures =
    Math.min(2, s.notes) * 6 +
    Math.min(2, s.comments) * 5 +
    Math.min(3, s.highlights) * 3 +
    Math.min(3, s.opens) * 2;
  const repeat = Math.max(0, Math.min(3, s.days - 1)) * 4;
  return (
    (Math.min(s.days * 8, gestures) + repeat) *
    (0.25 + 0.75 * 2 ** (-age / days))
  );
}

type Topic = {
  weight: number;
  recent: boolean;
  core: boolean;
  label: boolean;
};

function interestIndex(
  library: RadarPaper[],
  signals: RadarSignal[],
  settings: RadarSettings,
  useful: RadarPaper[],
  now: number,
) {
  const byKey = new Map(signals.map((s) => [s.libraryId + ":" + s.key, s]));
  const topics = new Map<string, Topic>();
  const authors = new Set<string>(),
    journals = new Set<string>();
  const pinned = settings.pinned.map(fold).filter(Boolean);
  const muted = settings.muted.map(fold).filter(Boolean);
  const methodLabels = new Map<number, string>();
  const representatives = new Set<string>();
  const recent = library
    .map((p) => {
      const signal = byKey.get(p.libraryId + ":" + p.key);
      const age = Math.max(0, (now - (signal?.lastAt || p.addedAt)) / DAY);
      const score = signal ? weight(signal, age, settings.days) : 1;
      return { p, signal, age, score };
    })
    .filter((r) => r.age <= 365 && r.score > 0 && !isMuted(r.p, muted))
    .sort((a, b) => b.score - a.score || a.age - b.age);

  function index(p: RadarPaper, score: number, core: boolean, active: boolean) {
    const complete = new Set<string>();
    const heading = fold(p.title);
    const title = terms(heading, complete);
    for (const [id, name] of methods(heading)) {
      if (!methodLabels.has(id)) methodLabels.set(id, name);
    }
    const labels = new Set(
      [...p.collections, ...p.tags].flatMap((t) => [...terms(fold(t))]),
    );
    for (const term of new Set([...title, ...labels])) {
      const topic = topics.get(term) || {
        weight: 0,
        core: false,
        recent: false,
        label: false,
      };
      const contribution = score * (labels.has(term) ? 1.3 : 1);
      topic.label ||= complete.has(term);
      topic.core ||= core || (topic.weight > 0 && active);
      topic.recent ||= active;
      topic.weight =
        Math.max(topic.weight, contribution) +
        Math.min(topic.weight, contribution) * 0.15;

      topics.set(term, topic);
    }
    if (p.journal) journals.add(fold(p.journal));
    for (const name of p.authors) authors.add(fold(name));
  }
  // Bound profiling separately from the full personal-library dedup index.
  for (const { p, signal, age, score } of recent.slice(0, 500)) {
    if (signal && p.title && representatives.size < 8)
      representatives.add(p.title.slice(0, 450));
    index(
      p,
      score,
      !!signal && (signal.days > 1 || age > settings.days),
      !!signal && age <= settings.days,
    );
  }
  for (const p of useful.slice(0, 100)) {
    if (!isMuted(p, muted, true)) index(p, 6, false, true);
  }
  const profile: RadarProfile = {
    core: [],
    recent: [],
    emerging: [],
    methods: [...methodLabels.values()].slice(0, 6),
    representatives: [...representatives],
    updatedAt: now,
  };
  const used = [...pinned, ...methodLabels.values()];
  const salience = (term: string, topic: Topic) =>
    topic.weight * (phrase(term) ? 1.4 : 1);
  // Raw tags/collections can boost a term but never become profile labels
  // unless the term also occurs in a title.
  const labels = [...topics].filter(
    ([term, topic]) => topic.label && !broad(term),
  );
  for (const [term, t] of labels.sort(
    ([x, a], [y, b]) => salience(y, b) - salience(x, a) || y.length - x.length,
  )) {
    const layer =
      t.recent && (!t.core || profile.core.length >= 6)
        ? profile.recent
        : t.core
          ? profile.core
          : profile.emerging;
    if (
      layer.length >= 6 ||
      muted.some((m) => contains(term, m)) ||
      used.some((w) => contains(w, term) || contains(term, w))
    )
      continue;
    layer.push(term);
    used.push(term);
    if (
      profile.core.length >= 6 &&
      profile.recent.length >= 6 &&
      profile.emerging.length >= 6
    )
      break;
  }
  return { topics, authors, journals, pinned, muted, profile, byKey };
}

export function buildRadarProfile(
  library: RadarPaper[],
  signals: RadarSignal[],
  settings: RadarSettings,
  useful: RadarPaper[],
  now: number,
): RadarProfile {
  return interestIndex(library, signals, settings, useful, now).profile;
}

function phrase(term: string) {
  return term.includes(" ") || (han.test(term) && term.length > 2);
}

// Retrieve against all permitted library titles, including older papers
// outside the profiling window. Activity breaks ties but cannot turn a
// frequently read paper into an automatic match for unrelated titles.
function referenceIndex(
  library: RadarPaper[],
  byKey: Map<string, RadarSignal>,
  muted: string[],
  now: number,
) {
  const postings = new Map<string, RadarReference[]>();
  for (const p of library) {
    if (!p.title || isMuted(p, muted)) continue;
    const signal = byKey.get(p.libraryId + ":" + p.key);
    const ref: RadarReference = {
      libraryId: p.libraryId,
      key: p.key,
      itemId: p.itemId,
      title: p.title,
      days: signal?.days || 0,
      notes: signal?.notes || 0,
      comments: signal?.comments || 0,
      opens: signal?.opens || 0,
      highlights: signal?.highlights || 0,
      lastAt: signal?.lastAt || p.addedAt,
    };
    const title = fold(p.title);
    const words = terms(title);
    for (const [id] of methods(title)) words.add("#" + id);
    if (now - ref.lastAt <= 365 * DAY) {
      for (const tag of [...p.tags, ...p.collections]) {
        const label = fold(tag);
        if (phrase(label)) words.add(label);
      }
    }
    for (const term of words) {
      if ((han.test(term) && term.length < 3) || broad(term)) continue;
      const docs = postings.get(term);
      if (!docs) postings.set(term, [ref]);
      else docs.push(ref);
    }
  }
  return postings;
}

function related(
  postings: Map<string, RadarReference[]>,
  librarySize: number,
  title: string,
  titleTerms: Set<string>,
  allTerms: Set<string>,
) {
  const scores = new Map<RadarReference, number>();
  function add(term: string, inTitle: boolean) {
    const docs = postings.get(term);
    if (!docs) return;
    const specific = phrase(term) || term.startsWith("#");
    // Ignore broad overlaps before iterating postings. Long abstracts
    // need rarer terms than titles, especially in very large libraries.
    const max = inTitle ? 200 : 20;
    if (
      docs.length >
      Math.min(max, Math.max(3, librarySize * (specific ? 0.4 : 0.15)))
    )
      return;
    const rarity =
      1 + Math.min(2, Math.log((librarySize + 1) / (docs.length + 1)));
    const score = rarity * (specific ? 2 : 1) * (inTitle ? 1 : 0.3);
    for (const ref of docs) scores.set(ref, (scores.get(ref) || 0) + score);
  }
  for (const term of allTerms) add(term, titleTerms.has(term));
  for (const [id] of methods(title)) add("#" + id, true);
  const selected: RadarReference[] = [];
  for (const [ref, score] of [...scores].sort(
    ([a, x], [b, y]) => y - x || b.days - a.days || b.lastAt - a.lastAt,
  )) {
    if (score < 1) break;
    if (selected.some((r) => r.title === ref.title)) continue;
    selected.push(ref);
    if (selected.length === 5) break;
  }
  return selected;
}

export function rankRadar(
  scan: RadarScan,
  signals: RadarSignal[],
  settings: RadarSettings,
  seen: Set<string>,
  useful: RadarPaper[],
  now: number,
  owned: RadarPaper[] = scan.library,
) {
  const { topics, authors, journals, pinned, muted, profile, byKey } =
    interestIndex(scan.library, signals, settings, useful, now);
  // Use deliberate edits as an extra local signal. They don't overwrite
  // generated suggestions or prevent discovery outside those interests.
  const edits = settings.profileEdits;
  const preferences = [
    ...new Set(
      [
        ...(edits?.core ?? []),
        ...(edits?.recent ?? []),
        ...(edits?.methods ?? []),
        ...(edits?.emerging ?? []),
      ]
        .map(fold)
        .filter((t) => t && !pinned.includes(t)),
    ),
  ];
  const cold = !topics.size && !pinned.length;
  const ranked: { entry: RadarEntry; score: number }[] = [];
  const candidates: RadarEntry[] = [];
  const pool = eligiblePapers(scan, seen, useful, owned);
  const postings = pool.size
    ? referenceIndex(scan.library, byKey, muted, now)
    : new Map<string, RadarReference[]>();
  for (const [id, paper] of pool) {
    const title = fold(paper.title),
      abstract = fold(paper.abstract);
    const fields = [
      title,
      abstract,
      fold(paper.journal),
      ...paper.authors.map(fold),
    ];
    if (muted.some((m) => fields.some((field) => contains(field, m)))) continue;

    const pins = pinned.filter((m) =>
      fields.some((field) => contains(field, m)),
    );
    const titleTerms = terms(title);
    const allTerms = new Set([...titleTerms, ...terms(abstract)]);
    const hits: { term: string; weight: number }[] = [];
    for (const term of allTerms) {
      const topic = topics.get(term);
      if (!topic || broad(term)) continue;
      const weight =
        topic.weight *
        (titleTerms.has(term) ? 1 : 0.45) *
        (phrase(term) ? 1.5 : 1) *
        (topic.label ? 1 : term.length < 3 ? 0.33 : 0.75);
      hits.push({ term, weight });
    }
    const boosts = preferences.filter(
      (word) => contains(title, word) || contains(abstract, word),
    );
    const matches = [...pins, ...boosts];
    let score = pins.length * 100 + Math.min(3, boosts.length) * 8;
    const chosen: string[] = [];
    for (const { term, weight } of hits.sort(
      (a, b) => b.weight - a.weight || b.term.length - a.term.length,
    )) {
      if (chosen.some((w) => contains(w, term) || contains(term, w))) continue;
      chosen.push(term);
      if (!matches.some((w) => contains(w, term))) matches.push(term);
      score += weight;
      if (chosen.length === 3) break;
    }
    // Authors and venues can break a tie, but are never sufficient on their own.
    const bonus =
      (journals.has(fold(paper.journal)) ? 0.4 : 0) +
      (paper.authors.some((a) => authors.has(fold(a))) ? 0.8 : 0);
    const priority = pins.length > 0 || score >= 6;
    const entry: RadarEntry = {
      id,
      paper,
      matches: matches.slice(0, 4),
      references: related(
        postings,
        scan.library.length,
        title,
        titleTerms,
        allTerms,
      ),
      tier:
        cold && !boosts.length
          ? "explore"
          : priority
            ? "priority"
            : score >= 1
              ? "watch"
              : "explore",
    };
    // AI triage sees all eligible arrivals in source order, including novel
    // methods and cross-language titles with no local lexical match.
    candidates.push(entry);
    if (cold || pins.length || hits.length || boosts.length)
      ranked.push({ entry, score: score + bonus });
  }
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.entry.paper.addedAt - a.entry.paper.addedAt ||
      a.entry.id.localeCompare(b.entry.id),
  );
  const sources = new Set<string>();
  const shortlist: RadarEntry[] = [];
  for (const { entry } of ranked) {
    const source = entry.paper.sources[0] || String(entry.paper.libraryId);
    if (cold && entry.tier === "explore" && sources.has(source)) continue;
    shortlist.push({ ...entry, references: entry.references.slice(0, 3) });
    sources.add(source);
    if (shortlist.length >= Math.min(cold ? 3 : 20, settings.aiLimit)) break;
  }
  return { profile, candidates, shortlist, eligible: candidates.length };
}
