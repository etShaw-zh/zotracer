import { radarIdentity, radarTitleAlias } from "./radarIdentity";
import type { ProfileActivity, RadarPaper, RadarVote } from "./radarTypes";

type Entry = {
  paper: RadarPaper;
  signal?: ProfileActivity;
  at?: number;
  value?: RadarVote["value"];
};
const keyOf = (p: Pick<RadarPaper, "libraryId" | "key">) =>
  p.libraryId + ":" + p.key;
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])].sort();

function combine(a: ProfileActivity, b: ProfileActivity): ProfileActivity {
  const activeDays = union(a.activeDays, b.activeDays);
  const readingDays = union(a.readingDays, b.readingDays);
  const pageTurnUnitsByDay = { ...a.pageTurnUnitsByDay };
  for (const [day, units] of Object.entries(b.pageTurnUnitsByDay ?? {})) {
    pageTurnUnitsByDay[day] = Math.max(pageTurnUnitsByDay[day] ?? 0, units);
  }
  const agentDays = union(a.agentDays, b.agentDays);
  const agentDetailDays = union(a.agentDetailDays, b.agentDetailDays);
  // Older aggregate-only inputs cannot distinguish actions on overlapping
  // dates. Use the larger count or the number of known days as a lower bound.
  const detailed =
    (!a.agentReads || a.agentActions) && (!b.agentReads || b.agentActions);
  const actions = detailed
    ? union(a.agentActions ?? [], b.agentActions ?? [])
    : undefined;
  const overlap = agentDays.length < a.agentDays.length + b.agentDays.length;
  return {
    libraryId: a.libraryId,
    key: a.key,
    activeDays,
    readingDays,
    pageTurnUnitsByDay,
    days: activeDays.length,
    opens: readingDays.length,
    lastAt: Math.max(a.lastAt, b.lastAt),
    notes: a.notes + b.notes,
    highlights: a.highlights + b.highlights,
    comments: a.comments + b.comments,
    agentDays,
    agentDetailDays,
    agentDetails: agentDetailDays.length,
    agentActions: actions,
    agentReads:
      actions?.length ??
      (overlap
        ? Math.max(agentDays.length, a.agentReads, b.agentReads)
        : a.agentReads + b.agentReads),
  };
}

/** Merge duplicate evidence before the profile editor and Radar score interests. */
export function profilePapers(
  library: RadarPaper[],
  activity: ProfileActivity[],
  feedback: RadarVote[],
): Entry[] {
  const byKey = new Map(activity.map((s) => [keyOf(s), s]));
  const aliases = new Map<string, string | null>();
  function index(p: RadarPaper) {
    const alias = radarTitleAlias(p).slice("fallback:".length);
    if (!alias.startsWith("title:")) return;
    const id = radarIdentity(p);
    if (!aliases.has(alias)) aliases.set(alias, id);
    else if (aliases.get(alias) !== id) aliases.set(alias, null);
  }
  function identity(p: RadarPaper) {
    const id = radarIdentity(p);
    // A matching year without an author is insufficient to pool activity.
    if (id.startsWith("year:")) return "rss:" + keyOf(p);
    return aliases.get(id) ?? id;
  }
  // Look up DOI aliases before attaching votes or title-only copies. A
  // conflicting DOI makes that title + first-author alias ambiguous.
  for (const p of library) index(p);
  for (const { paper } of feedback) index(paper);
  const votes = new Map<string, RadarVote>();
  for (const vote of feedback) {
    const id = identity(vote.paper);
    if (vote.at > (votes.get(id)?.at ?? 0)) votes.set(id, vote);
  }
  const papers = new Map<string, Entry>();
  for (const paper of library) {
    const key = keyOf(paper);
    const signal = byKey.get(key);
    if (!signal && !votes.size) continue;
    byKey.delete(key);
    const id = identity(paper);
    const vote = votes.get(id);
    if (!signal && !vote) continue;
    votes.delete(id);
    const entry = papers.get(id);
    if (entry?.signal && signal) {
      entry.signal = combine(entry.signal, signal);
      entry.paper = {
        ...entry.paper,
        tags: union(entry.paper.tags, paper.tags),
        collections: union(entry.paper.collections, paper.collections),
      };
    } else {
      papers.set(id, {
        paper,
        signal,
        at: entry?.at ?? vote?.at,
        value: entry?.value ?? vote?.value,
      });
    }
  }
  return [...papers.values(), ...votes.values()];
}
