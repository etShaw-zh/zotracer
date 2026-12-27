import {
  profileKey,
  radarText,
  profileTerms,
  knownProfileTerm,
  profileMatches,
  profileVariants,
} from "./profileTerms";
import { radarIdentity, radarTitleAlias } from "./radarIdentity";
import { profilePapers } from "./profilePapers";
import { pageTurnBonus } from "./readingSessions";
import type {
  ProfileActivity,
  RadarPaper,
  RadarProfile,
  RadarSettings,
  RadarVote,
} from "./radarTypes";

// The editor and Radar share this model. Never put the supporting dates,
// statistics or example titles into a RadarRun, an AI request or settings JSON.
type TopicKind = "core" | "recent" | "emerging";
type Kind = TopicKind | "methods" | "representatives";
type Paper = {
  title: string;
  signal?: ProfileActivity;
  dates: string[];
  feedback: boolean;
  score: number;
  topics: Set<string>;
};
type Topic = {
  key: string;
  label: string;
  members: Paper[];
  weight: number;
};
type Evidence = ReturnType<typeof summarize> & {
  kind: Kind;
  label: string;
  sources: string[];
};

function calendarDay(at: number) {
  const date = new Date(at);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
// Local dates are already resolved by the repository. Compare date boundaries,
// not 24-hour intervals through daylight saving transitions.
const ordinal = (day: string) => Date.parse(day + "T00:00:00Z") / 86400000;
const unique = (dates: string[]) => [...new Set(dates)].sort();

// Use the same three-day cap as ordinary reading. A day contributes at
// most one session's bonus, including when two copies share a DOI.
function readingDepth(signal: ProfileActivity) {
  const days = Math.min(3, signal.opens);
  const base = days * 2;
  if (!days || !signal.pageTurnUnitsByDay) return base;
  const units = Object.values(signal.pageTurnUnitsByDay)
    .sort((a, b) => b - a)
    .slice(0, days)
    .reduce((sum, n) => sum + n, 0);
  return base + pageTurnBonus(units);
}

function summarize(papers: Paper[]) {
  const signals = papers.flatMap((p) => (p.signal ? [p.signal] : []));
  const agentCounts = { fulltext: 0, annotations: 0, notes: 0 };
  for (const signal of signals) {
    for (const action of signal.agentActions ?? []) {
      const type = action.split(":")[1];
      if (type === "fulltext" || type === "annotations" || type === "notes")
        agentCounts[type]++;
    }
  }
  return {
    papers: papers.length,
    months: new Set(papers.flatMap((p) => p.dates.map((d) => d.slice(0, 7))))
      .size,
    days: new Set(signals.flatMap((s) => s.readingDays)).size,
    notes: signals.reduce((n, s) => n + s.notes, 0),
    annotations: signals.reduce((n, s) => n + s.comments + s.highlights, 0),
    agents: signals.reduce((n, s) => n + s.agentReads, 0),
    agentCounts,
    feedback: papers.filter((p) => p.feedback).length,
  };
}

function classify(
  topic: Topic,
  today: number,
  window: number,
): TopicKind | undefined {
  const dates = unique(topic.members.flatMap((p) => p.dates));
  const age = (date: string) => today - ordinal(date);
  const recent = dates.filter((d) => age(d) < window);
  const previous = dates.filter((d) => age(d) >= window && age(d) < 2 * window);
  const span = age(dates[0]) - age(dates[dates.length - 1]);
  // Calendar age alone never turns a single visit into long-term interest.
  if (
    span >= 30 &&
    dates[0].slice(0, 7) !== dates[dates.length - 1].slice(0, 7) &&
    (dates.length >= 3 || (dates.length >= 2 && topic.members.length >= 2))
  )
    return "core";
  if (!recent.length) return;
  const recentPapers = topic.members.filter((p) =>
    p.dates.some((d) => age(d) < window),
  ).length;
  const firstSeen = age(dates[0]) < Math.ceil(window / 2);
  const rising =
    previous.length > 0 &&
    recent.length >= 3 &&
    recent.length >= 2 * previous.length;
  if ((firstSeen && (recent.length >= 2 || recentPapers >= 2)) || rising)
    return "emerging";
  return "recent";
}

function representativePapers(papers: Paper[], topics: Set<string>) {
  const pool = papers.filter((p) => p.signal?.days || p.signal?.agentReads);
  const chosen: Paper[] = [];
  const coverage = new Map<string, number>();
  const titles = new Set<string>();
  // Prefer sustained, in-depth work, then reward uncovered directions.
  // Diminishing returns prevent a single prolific topic filling all eight slots.
  while (chosen.length < 8) {
    let winner: Paper | undefined,
      best = 0;
    for (const p of pool) {
      if (titles.has(p.title.toLowerCase())) continue;
      const matches = [...p.topics].filter((k) => topics.has(k));
      const overlap = matches.length
        ? Math.min(...matches.map((k) => coverage.get(k) || 0))
        : 0;
      const value =
        (p.score * (matches.length ? 1.3 : 1)) / (1 + overlap * 0.65);
      if (value > best) {
        winner = p;
        best = value;
      }
    }
    if (!winner) break;
    chosen.push(winner);
    titles.add(winner.title.toLowerCase());
    for (const k of winner.topics) coverage.set(k, (coverage.get(k) || 0) + 1);
  }
  return chosen;
}

function contains(text: string, word: string) {
  return (
    word &&
    (/[\u3400-\u9fff]/.test(word)
      ? text.includes(word)
      : (" " + text + " ").includes(" " + word + " "))
  );
}

// Keep matches against an excluded paper out of every interest signal, even
// when a previously recommended RSS copy has a different library and key.
export function permittedRadarVotes(
  votes: RadarVote[],
  library: RadarPaper[],
  owned: RadarPaper[],
  settings: RadarSettings,
  now: number,
) {
  if (!votes.length) return [];
  const blocked = new Set<string>();
  const titleAliases = new Set<string>();
  if (owned.length !== library.length) {
    const included = new Set(library);
    for (const paper of owned) {
      if (included.has(paper)) continue;
      const alias = radarTitleAlias(paper);
      blocked.add(radarIdentity(paper));
      if (alias) titleAliases.add(alias.slice("fallback:".length));
    }
  }
  const muted = settings.muted.flatMap(profileVariants);
  const today = ordinal(calendarDay(now));
  return votes.filter(({ paper, at }) => {
    if (!(at > 0 && at <= now) || today - ordinal(calendarDay(at)) >= 365)
      return false;
    const alias = radarTitleAlias(paper);
    const id = radarIdentity(paper);
    if (
      blocked.has(id) ||
      titleAliases.has(id) ||
      (alias && blocked.has(alias.slice("fallback:".length)))
    )
      return false;
    return (
      !muted.length ||
      ![paper.title, paper.abstract, paper.journal, ...paper.authors].some(
        (field) => profileMatches(radarText(field), muted),
      )
    );
  });
}
export function feedbackDecay(now: number, at: number, days: number) {
  const elapsed = ordinal(calendarDay(now)) - ordinal(calendarDay(at));
  return 2 ** (-Math.max(0, elapsed) / days);
}

export function buildResearchProfile(
  library: RadarPaper[],
  activity: ProfileActivity[],
  settings: RadarSettings,
  feedback: RadarVote[],
  now: number,
) {
  const today = ordinal(calendarDay(now));
  const age = (date: string) => today - ordinal(date);
  const recency = (dates: string[]) =>
    dates.length
      ? 0.25 + 0.75 * 2 ** (-age(dates[dates.length - 1]) / settings.days)
      : 0;
  const muted = settings.muted.flatMap(profileVariants);
  const hidden = new Set(
    [...settings.muted, ...settings.pinned].map(profileKey),
  );
  const mutedKeys = new Set(settings.muted.map(profileKey));
  const useful = feedback.filter(
    ({ at, value }) =>
      value !== "less" && at > 0 && at <= now && age(calendarDay(at)) < 365,
  );
  const papers: Paper[] = [];
  const topics = new Map<string, Topic>(),
    methods = new Map<string, Topic>();
  function include(
    p: RadarPaper,
    signal?: ProfileActivity,
    at?: number,
    value?: RadarVote["value"],
  ) {
    const title = p.title.trim().slice(0, 450);
    if (!title) return;
    const fields = [
      p.title,
      p.journal,
      ...p.authors,
      ...(!signal ? [p.abstract] : []),
    ];
    if (
      muted.length &&
      fields.some((value) => profileMatches(radarText(value), muted))
    )
      return;
    const human = signal?.activeDays || [];
    const agent = signal?.agentDays || [];
    const marked = at ? [calendarDay(at)] : [];
    const dates = unique([...human, ...agent, ...marked]);
    // Imported records, search hits and metadata lookups alone are never interests.
    if (!dates.some((d) => age(d) >= 0 && age(d) < 365)) return;
    const terms = profileTerms(title);
    if ([...terms.topics, ...terms.methods].some((t) => mutedKeys.has(t.key)))
      return;
    let score = at
      ? (value === "more" ? 5 : 3) * feedbackDecay(now, at, settings.days)
      : 0;
    if (signal) {
      const humanDepth =
        Math.min(2, signal.notes) * 6 +
        Math.min(2, signal.comments) * 5 +
        Math.min(3, signal.highlights) * 3 +
        readingDepth(signal);
      score +=
        (Math.min(humanDepth, signal.days * 8) +
          Math.min(3, Math.max(0, human.length - 1)) * 4) *
        recency(human);
      // Keep machine repetitions bounded and decay them independently so that
      // a recent metadata lookup cannot revive an old human reading session.
      score +=
        Math.min(
          4,
          Math.min(3, signal.agentReads) * 0.8 +
            Math.max(0, agent.length - 1) * 0.8,
        ) * recency(agent);
      score +=
        Math.min(2, signal.agentDetails) *
        0.1 *
        recency(signal.agentDetailDays);
    }
    const paper = {
      title,
      signal,
      dates,
      feedback: !!at,
      score,
      topics: new Set<string>(),
    };
    papers.push(paper);
    const tags = new Set([...p.tags, ...p.collections].map(profileKey));
    function add(index: Map<string, Topic>, descriptors: typeof terms.topics) {
      for (const { key, label } of descriptors) {
        if (hidden.has(key) || !key || label.length > 180) continue;
        const group = index.get(key) || { key, label, members: [], weight: 0 };
        group.members.push(paper);
        group.weight += score * (tags.has(key) ? 1.25 : 1);
        index.set(key, group);
        if (index === topics) paper.topics.add(key);
      }
    }
    add(topics, terms.topics);
    add(methods, terms.methods);
  }
  for (const { paper, signal, at, value } of profilePapers(
    library,
    activity,
    useful,
  ))
    include(paper, signal, at, value);
  papers.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const profile: Required<RadarProfile> = {
    core: [],
    recent: [],
    emerging: [],
    methods: [],
    representatives: [],
    updatedAt: now,
  };
  const entries: Evidence[] = [];
  function append(kind: Kind, label: string, members: Paper[]) {
    profile[kind].push(label);
    const sources =
      kind === "representatives"
        ? []
        : [
            ...new Set(
              [...members]
                .sort((a, b) => b.score - a.score)
                .map((p) => p.title),
            ),
          ].slice(0, 3);
    entries.push({ kind, label, ...summarize(members), sources });
  }
  const popular = (groups: Map<string, Topic>) =>
    [...groups.values()].sort(
      (a, b) =>
        b.weight - a.weight ||
        Number(knownProfileTerm(b.key)) - Number(knownProfileTerm(a.key)) ||
        b.key.length - a.key.length ||
        a.key.localeCompare(b.key),
    );
  const selected = new Set<string>();
  const singleSources = new Set<Paper>();
  for (const method of popular(methods).slice(0, 6))
    append("methods", method.label, method.members);
  for (const topic of popular(topics)) {
    const kind = classify(topic, today, settings.days);
    if (!kind || profile[kind].length >= 6 || methods.has(topic.key)) continue;
    // One heavily annotated article must not occupy an entire topic group.
    const single = topic.members.length === 1 ? topic.members[0] : undefined;
    if (single && singleSources.has(single)) continue;
    if (
      [...selected].some(
        (k) => contains(k, topic.key) || contains(topic.key, k),
      )
    )
      continue;
    selected.add(topic.key);
    if (single) singleSources.add(single);
    append(kind, topic.label, topic.members);
  }
  for (const p of representativePapers(papers, selected))
    append("representatives", p.title, [p]);
  const agentPapers = papers
    .filter((p) => p.signal?.agentReads)
    .map((p) => ({
      title: p.title,
      count: p.signal!.agentReads,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  return {
    profile,
    evidence: { summary: summarize(papers), agentPapers, entries },
  };
}
