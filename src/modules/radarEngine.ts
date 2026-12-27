import type {
  ProfileActivity,
  RadarEntry,
  RadarPaper,
  RadarProfile,
  RadarReference,
  RadarScan,
  RadarSettings,
  RadarSignal,
  RadarVote,
  RadarReason,
} from "./radarTypes";
import { eligiblePapers } from "./radarIdentity";
import {
  matchedConcepts,
  knownProfileTerm,
  profileMatches,
  profileTerms,
  profileVariants,
  profileKey,
  radarText,
} from "./profileTerms";
import {
  buildResearchProfile,
  feedbackDecay,
  permittedRadarVotes,
} from "./researchProfile";
export { doiValue, radarIdentity, radarTitleAlias } from "./radarIdentity";

const DAY = 86400000;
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

function isMuted(p: RadarPaper, muted: string[], feed = false) {
  if (!muted.length) return false;
  const fields = [p.title, p.journal, ...p.authors];
  if (feed) fields.push(p.abstract);
  return fields.some((field) => profileMatches(radarText(field), muted));
}

// A small deterministic vocabulary also works on older Zotero releases
// without Intl.Segmenter. Keep adjacent Latin words and overlapping Han
// phrases. A term counts once per paper, regardless of abstract length.
function terms(text: string) {
  const words = new Set<string>();

  let previous = "";

  for (const token of text.replace(/([\u3400-\u9fff]+)/g, " $1 ").split(" ")) {
    if (han.test(token)) {
      // Fragments aid retrieval when a phrase has no whitespace boundaries.
      // Only complete phrases are eligible for the user's editable profile.
      for (const part of token.split(
        /[的与和及从了]|^在(?!线)|中的|关于|对于|基于|研究|探讨|通过|是否|影响/,
      )) {
        if (part.length >= 2 && part.length <= 10 && !stop.has(part))
          words.add(part);
        for (const n of [2, 3, 4]) {
          for (let i = 0; i + n <= part.length; i++) {
            const term = part.slice(i, i + n);
            if (!stop.has(term)) words.add(term);
          }
        }
      }
    } else if (token.length > 1 && !stop.has(token) && !/^\d+$/.test(token)) {
      words.add(token);
      if (previous) words.add(previous + " " + token);
      previous = token;
      continue;
    }
    previous = "";
  }
  for (const key of matchedConcepts(text)) words.add(key);
  return words;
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
    const title = radarText(p.title);
    const words = terms(title);

    if (now - ref.lastAt <= 365 * DAY) {
      for (const tag of [...p.tags, ...p.collections]) {
        const label = radarText(tag);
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
  titleTerms: Set<string>,
  allTerms: Set<string>,
) {
  const scores = new Map<RadarReference, number>();
  function add(term: string, inTitle: boolean) {
    const docs = postings.get(term);
    if (!docs) return;
    const specific = phrase(term) || knownProfileTerm(term);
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

// These are ceilings, not multipliers per match. Repetitions, translations
// and overlapping fragments never earn several votes for the same interest.
const weights = {
  pinned: 100,
  recent: 30,
  core: 25,
  representatives: 15,
  methods: 10,
  emerging: 10,
  feedback: 10,
};
type Kind = RadarReason["kind"];
type Hit = RadarReason & { key: string; strength: number };
type LocalProfile = ReturnType<typeof buildResearchProfile>;

function interests(
  generated: LocalProfile,
  profile: RadarProfile,
  settings: RadarSettings,
  votes: RadarVote[],
  now: number,
) {
  const phrases: (Hit & { variants: string[] })[] = [];
  const indexed = new Map<string, Hit[]>();
  const negative = new Map<string, number>();
  const longPhrases = new Set<string>();
  let positive = false;
  function add(kind: Kind, label: string, confidence: number, direct: boolean) {
    const key = profileKey(label);
    if (!key || confidence <= 0) return;
    const hit = { kind, key, label, strength: confidence };
    if (direct) phrases.push({ ...hit, variants: profileVariants(label) });
    else {
      const hits = indexed.get(key) ?? [];
      const old = hits.find((h) => h.kind === kind);
      if (!old) hits.push(hit);
      else old.strength = Math.max(old.strength, confidence);
      indexed.set(key, hits);
    }
    positive = true;
  }
  function confidence(
    kind: Exclude<Kind, "pinned" | "feedback">,
    label: string,
  ) {
    if (settings.profileEdits[kind]) return 1;
    const e = generated.evidence.entries.find(
      (r) => r.kind === kind && r.label === label,
    );
    if (!e) return 1;
    if (e.days || e.annotations || e.notes) return 1;
    // Agent-only engagement can suggest a topic but is never as strong as
    // personal engagement. A vote alone is weighted exclusively as feedback.
    return e.agents ? 0.3 : 0;
  }
  for (const pin of settings.pinned) add("pinned", pin, 1, true);
  for (const kind of ["recent", "core", "emerging", "methods"] as const) {
    for (const label of profile[kind] ?? [])
      add(kind, label, confidence(kind, label), true);
  }
  // Extract concepts from titles without carrying a title, activity or a
  // library tag into a reason. Method overlap alone is never topic similarity.
  for (const title of profile.representatives ?? []) {
    const strength = confidence("representatives", title);
    for (const term of profileTerms(title).topics) {
      if (broad(term.key)) continue;
      add("representatives", term.label, strength, true);
      for (const part of distinctiveParts(term.key))
        add("representatives", part, strength * 0.4, false);
    }
  }
  for (const { paper, at, value } of votes) {
    const decay = feedbackDecay(now, at, settings.days);
    if (decay < 0.05) continue;
    const { topics, methods } = profileTerms(paper.title);
    const methodsOnly = !topics.length;
    for (const term of methodsOnly ? methods : topics) {
      if (broad(term.key)) continue;
      // The normal retrieval index only keeps single terms, adjacent pairs
      // and short Han fragments. Also check longer phrases from feedback.
      if (
        term.key.split(" ").length > 2 ||
        (han.test(term.key) && term.key.length > 4)
      )
        longPhrases.add(term.key);
      if (value === "less") {
        negative.set(
          term.key,
          Math.max(
            negative.get(term.key) ?? 0,
            decay * (methodsOnly ? 0.5 : 1),
          ),
        );
        continue;
      }
      const strength =
        decay * (value === "more" ? 1 : 0.6) * (methodsOnly ? 0.4 : 1);
      add("feedback", term.label, strength, false);
      if (methodsOnly) continue;
      for (const part of distinctiveParts(term.key))
        add("feedback", part, strength * 0.4, false);
    }
  }
  function match(
    paper: RadarPaper,
    title: string,
    abstract: string,
    titleTerms: Set<string>,
    allTerms: Set<string>,
  ) {
    const best = new Map<Kind, Hit>();
    function record(hit: Hit, factor: number) {
      const strength = hit.strength * factor;
      if (strength > (best.get(hit.kind)?.strength ?? 0))
        best.set(hit.kind, {
          kind: hit.kind,
          label: hit.label,
          key: hit.key,
          strength,
        });
    }
    const extra = settings.pinned.length
      ? [paper.journal, ...paper.authors].map(radarText)
      : [];
    for (const h of phrases) {
      if (profileMatches(title, h.variants)) record(h, 1);
      else if (profileMatches(abstract, h.variants))
        record(h, h.kind === "pinned" ? 1 : 0.6);
      else if (
        h.kind === "pinned" &&
        extra.some((f) => profileMatches(f, h.variants))
      )
        record(h, 1);
    }
    let penalty = 0;
    for (const key of longPhrases) {
      if (profileMatches(title, [key])) titleTerms.add(key);
      if (titleTerms.has(key) || profileMatches(abstract, [key]))
        allTerms.add(key);
    }
    for (const key of allTerms) {
      const factor = titleTerms.has(key) ? 1 : 0.6;
      for (const hit of indexed.get(key) ?? []) record(hit, factor);
      penalty = Math.max(penalty, (negative.get(key) ?? 0) * factor);
    }
    const pins = best.has("pinned");
    // Show the topic category before secondary support from a representative
    // title or past feedback, even when the latter scored slightly higher.
    const secondary = (h: Hit) =>
      Number(h.kind === "representatives" || h.kind === "feedback");
    const hits = [...best.values()].sort(
      (a, b) =>
        secondary(a) - secondary(b) ||
        weights[b.kind] * b.strength - weights[a.kind] * a.strength,
    );
    const topic = hits.find((h) => h.kind !== "methods")?.key ?? "";
    const seenKeys = new Set<string>();
    let score = 0;
    const reasons: RadarReason[] = [];
    for (const hit of hits) {
      // One concept in two manual groups is still just one topic. Similarity
      // to a representative and explicit feedback are independent dimensions.
      const repeat = seenKeys.has(hit.key);
      if (!repeat || hit.kind === "representatives" || hit.kind === "feedback")
        score += hit.strength * weights[hit.kind];
      if (!repeat && reasons.length < 3)
        reasons.push({ kind: hit.kind, label: hit.label });
      seenKeys.add(hit.key);
    }
    const reduced = !pins && penalty >= 0.25;
    if (!pins) score *= 1 - 0.85 * penalty;
    return { reasons, topic, score, pinned: pins, reduced };
  }
  return { match, positive };
}

// Single fragments only help when they can distinguish a subject.
function distinctiveParts(key: string) {
  return [...terms(key)].filter(
    (t) => t !== key && !broad(t) && t.length >= (han.test(t) ? 3 : 4),
  );
}

// Use title and label overlap for recall and tie-breaking. Cap each term at
// the strongest single paper, regardless of the size of a batch import.
function background(
  library: RadarPaper[],
  byKey: Map<string, RadarSignal>,
  muted: string[],
  now: number,
  days: number,
) {
  const tokens = new Map<string, number>();
  const journals = new Set<string>(),
    authors = new Set<string>();
  for (const p of library) {
    const signal = byKey.get(p.libraryId + ":" + p.key);
    const age = Math.max(
      0,
      Math.floor((now - (signal?.lastAt || p.addedAt)) / DAY),
    );
    if (age >= 365 || isMuted(p, muted)) continue;
    const depth = signal
      ? Math.min(
          10,
          signal.days * 1.5 +
            signal.notes * 2 +
            signal.comments * 1.5 +
            Math.min(3, signal.highlights),
        )
      : 0;
    const weight = depth
      ? (1 + depth * 0.55) * (0.25 + 0.75 * 2 ** (-age / days))
      : 0.3;
    const fields = depth ? [p.title, ...p.collections, ...p.tags] : [p.title];
    for (const field of fields)
      for (const t of terms(radarText(field))) {
        if (broad(t)) continue;
        const value = weight * (phrase(t) ? 1 : 0.6);
        if (value > (tokens.get(t) ?? 0)) tokens.set(t, value);
      }
    if (depth) {
      if (p.journal) journals.add(radarText(p.journal));
      for (const a of p.authors) authors.add(radarText(a));
    }
  }
  return { tokens, journals, authors };
}

type Ranked = RadarEntry & { ranking: NonNullable<RadarEntry["ranking"]> };
function diverseShortlist(pool: Ranked[], cold: boolean, limit: number) {
  const topics = new Map<string, number>();
  const sources = new Map<string, number>();
  const shortlist: RadarEntry[] = [];
  pool.sort(
    (a, b) => b.paper.addedAt - a.paper.addedAt || a.id.localeCompare(b.id),
  );
  const source = (entry: RadarEntry) =>
    entry.paper.sources[0] || String(entry.paper.libraryId);
  while (pool.length && shortlist.length < Math.min(cold ? 3 : 20, limit)) {
    let best = -1,
      bestScore = -Infinity;
    for (const [i, entry] of pool.entries()) {
      const { score, topic, pinned } = entry.ranking;
      const from = sources.get(source(entry)) ?? 0;
      if (cold && from) continue;
      const repeated = (topic && topics.get(topic)) || 0;
      const boost = pinned ? weights.pinned : 0;
      const adjusted =
        boost + (score - boost) / (1 + 0.55 * repeated + 0.08 * from);
      if (adjusted > bestScore) {
        best = i;
        bestScore = adjusted;
      }
    }
    if (best < 0) break;
    const [entry] = pool.splice(best, 1);
    const { ranking, ...display } = entry;
    sources.set(source(entry), (sources.get(source(entry)) ?? 0) + 1);
    if (ranking.topic)
      topics.set(ranking.topic, (topics.get(ranking.topic) ?? 0) + 1);
    shortlist.push({ ...display, references: display.references.slice(0, 3) });
  }
  return shortlist;
}

export function rankRadar(
  scan: RadarScan,
  activity: ProfileActivity[],
  settings: RadarSettings,
  seen: Set<string>,
  feedback: RadarVote[],
  now: number,
  owned: RadarPaper[] = scan.library,
  prior: RadarPaper[] = feedback.map((v) => v.paper),
) {
  const votes = permittedRadarVotes(
    feedback,
    scan.library,
    owned,
    settings,
    now,
  );
  const generated = buildResearchProfile(
    scan.library,
    activity,
    settings,
    votes,
    now,
  );
  const profile = { ...generated.profile, ...settings.profileEdits };
  const muted = settings.muted.flatMap(profileVariants);
  // A saved override can include a formerly automatic title. Apply the
  // current scope to this issue without modifying the user's original list.
  if (settings.profileEdits.representatives) {
    const included = new Set(scan.library);
    const excluded = new Set(
      owned
        .filter((p) => !included.has(p))
        .map((p) => radarText(p.title.trim().slice(0, 450))),
    );
    profile.representatives = profile.representatives.filter((t) => {
      const title = radarText(t);
      return !excluded.has(title) && !profileMatches(title, muted);
    });
  }
  const index = interests(generated, profile, settings, votes, now);
  const byKey = new Map(
    activity
      .filter((s) => s.days > 0)
      .map((s) => [s.libraryId + ":" + s.key, s]),
  );
  const pool = eligiblePapers(scan, seen, prior, owned);
  const postings = pool.size
    ? referenceIndex(scan.library, byKey, muted, now)
    : new Map<string, RadarReference[]>();
  const { tokens, journals, authors } = background(
    scan.library,
    byKey,
    muted,
    now,
    settings.days,
  );
  const candidates: Ranked[] = [],
    ranked: Ranked[] = [];
  const { days, notes, annotations } = generated.evidence.summary;
  const cold = !index.positive && !days && !notes && !annotations;
  for (const [id, paper] of pool) {
    if (isMuted(paper, muted, true)) continue;
    const title = radarText(paper.title),
      abstract = radarText(paper.abstract);
    const titleTerms = terms(title);
    const allTerms = new Set([...titleTerms, ...terms(abstract)]);
    const { reasons, ...ranking } = index.match(
      paper,
      title,
      abstract,
      titleTerms,
      allTerms,
    );
    let weak = 0,
      word = "";
    for (const term of allTerms) {
      const value = (tokens.get(term) ?? 0) * (titleTerms.has(term) ? 1 : 0.45);
      if (value > weak || (value === weak && term.length > word.length)) {
        weak = value;
        word = term;
      }
    }
    if (!ranking.topic && weak) ranking.topic = word;
    if (ranking.score || weak) {
      const bonus =
        (journals.has(radarText(paper.journal)) ? 0.4 : 0) +
        (paper.authors.some((a) => authors.has(radarText(a))) ? 0.8 : 0);
      ranking.score += (weak + bonus) * (ranking.reduced ? 0.15 : 1);
    }
    const priority =
      ranking.pinned ||
      (!ranking.reduced &&
        ranking.score >= 16 &&
        reasons.some((r) => r.kind !== "methods"));
    const matches = Array.from(
      new Set([
        ...reasons.map((r) => radarText(r.label)),
        ...(weak ? [word] : []),
      ]),
    );
    const entry: Ranked = {
      id,
      paper,
      ranking,
      reasons,
      matches,
      references: related(postings, scan.library.length, titleTerms, allTerms),
      tier: priority ? "priority" : ranking.score >= 1 ? "watch" : "explore",
    };
    candidates.push(entry);
    if (ranking.reduced ? ranking.score >= 1 : cold || ranking.score > 0)
      ranked.push(entry);
  }
  const shortlist = diverseShortlist(ranked, cold, settings.aiLimit);
  return {
    generated,
    profile,
    candidates,
    shortlist,
    eligible: candidates.length,
  };
}
