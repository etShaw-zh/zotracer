import {
  ResearchError,
  type ResearchContext,
  type ResearchTool,
} from "./researchTool";
import type { DatabaseManager } from "./database";
import type { RadarService } from "./radarService";
import type { ActivityActor } from "./db/types";
import { isMcpAgent, isMcpService, type McpService } from "./db/mcp";
import { matchingServices } from "./mcpReceiver";
import { doiValue } from "./radarIdentity";
import { libraryAction, libraryTools } from "./researchLibrary";
import { itemsById } from "./researchLibraryData";
// @ts-ignore - same session categories, article counts and ranking as Top Focus
import model from "../dashboard/model.mjs";

type Metric = Awaited<
  ReturnType<DatabaseManager["getResearchMetrics"]>
>[number];
type Target = { articleKey?: string | null; libraryId?: number | null };
type Paper = {
  articleKey: string;
  articleId: number;
  libraryId: number;
  articleTitle: string;
};
type CallDetails = {
  agent: string;
  service?: McpService;
  tool?: string;
  createdCount?: number;
};
type Event = {
  timestamp: string;
  actor: "human" | "ai";
  activityType: string;
  category: string;
  call?: CallDetails;
  pageTurnUnits?: number;
  linkedArticles: Paper[];
};
type Rank = {
  articleKey: string;
  title: string;
  count: number;
  focusScore: number;
  lastSeen: string;
  reading: number;
  annotations: number;
  notes: number;
  ai: number;
};

const paging = {
  query: {
    type: "string",
    maxLength: 160,
    description: "Case-insensitive paper title substring.",
  },
  offset: { type: "integer", minimum: 0, maximum: 100000 },
  limit: { type: "integer", minimum: 1, maximum: 20 },
};
const period = {
  days: {
    type: "integer",
    minimum: 1,
    maximum: 365,
    description: "Local calendar days including the end date. Defaults to 30.",
  },
  endDate: {
    type: "string",
    description: "Last local date (YYYY-MM-DD). Defaults to today.",
    pattern: "^\\d{4}-\\d{2}-\\d{2}$",
  },
};
const actor = { type: "string", enum: ["human", "ai", "all"] };
const itemKey = { type: "string", pattern: "^[A-Z0-9]{8}$" };
const issueOffset = {
  type: "integer",
  minimum: 0,
  maximum: 365,
  description: "0 for the latest saved issue, 1 for the previous one, etc.",
};

function invalid(): never {
  throw new ResearchError("Invalid research context arguments.");
}
function integer(value: unknown, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    invalid();
  return value;
}
function options(args: Record<string, unknown>) {
  const { actor = "all", query = "", endDate } = args;
  if (
    typeof query !== "string" ||
    query.length > 160 ||
    (actor !== "human" && actor !== "ai" && actor !== "all")
  )
    invalid();
  const days = integer(args.days, 30, 1, 365);
  const now = Date.now();
  let end = new Date(now);
  if (endDate !== undefined) {
    if (typeof endDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(endDate))
      invalid();
    end = model.dateOf(endDate);
    if (model.dayKey(end) !== endDate || +end > now) invalid();
  }
  const start = new Date(+end);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - days + 1);
  const needle = query.trim().toLocaleLowerCase();
  return {
    from: +start,
    to: Math.min(now, end.setHours(23, 59, 59, 999)),
    actor: actor as ActivityActor,
    query: needle,
    matches: (title: string) => title.toLocaleLowerCase().includes(needle),
    offset: integer(args.offset, 0, 0, 100000),
    limit: integer(args.limit, 5, 1, 20),
    issueOffset: integer(args.issueOffset, 0, 0, 365),
  };
}
type Options = ReturnType<typeof options>;

const aiActivityTypes = new Set(
  model.aiCategoryDefinitions.map(({ id }: { id: string }) => id),
);

function page<T>(values: T[], { offset, limit }: Options) {
  const end = offset + limit;
  return {
    items: values.slice(offset, end),
    total: values.length,
    nextOffset: end < values.length ? end : null,
  };
}

// Never send historical titles for removed items. Use the same live paper
// identity for AI search hits that arrived before their first local snapshot.
async function currentPapers(
  ctx: ResearchContext,
  keys: Set<string>,
  opt: Options,
) {
  const ids: number[] = [];
  for (const key of keys) {
    const id = Zotero.Items.getIDFromLibraryAndKey(ctx.libraryID, key);
    if (id) ids.push(id);
  }
  const papers = new Map<string, Paper>();
  for (let i = 0; i < ids.length; i += 200) {
    ctx.check();
    const items = await itemsById(ctx, ids.slice(i, i + 200));
    for (const item of items) {
      if (!keys.has(item.key) || item.parentID || !item.isRegularItem())
        continue;
      const title = String(item.getField("title") || "");
      if (opt.matches(title))
        papers.set(item.key, {
          articleKey: item.key,
          articleId: item.id,
          libraryId: item.libraryID,
          articleTitle: title.slice(0, 350),
        });
    }
  }
  return papers;
}

function targets(row: Metric): Target[] {
  if (row.actor === "ai" && row.linkedArticles?.length)
    return row.linkedArticles;
  return row.articleKey ? [row] : [];
}

function callDetails(
  row: Extract<Metric, { actor: "ai" }>,
  papers: Paper[],
): CallDetails {
  const agent = model.activityClient(row);
  const details: CallDetails = { agent: isMcpAgent(agent) ? agent : "unknown" };
  const { service, tool, action, resultCount } = row;
  // Keep legacy calls unattributed. Never return arbitrary historical tool text.
  if (!isMcpService(service)) return details;
  details.service = service;
  if (!aiActivityTypes.has(row.activityType)) return details;
  const known =
    service === "zotracer"
      ? libraryTools.some(
          (entry) => entry.name === tool && libraryAction(entry) === action,
        )
      : matchingServices(service, action, tool).length > 0;
  if (!known) return details;
  details.tool = tool;

  // A batch can include hidden targets even when only one visible link remains.
  // Only a direct Beaver annotation receipt belongs to a single visible paper.
  if (
    service === "beaver" &&
    action === "write" &&
    (tool === "create_highlight_annotations" ||
      tool === "create_note_annotations") &&
    papers.length === 1 &&
    row.libraryId === papers[0].libraryId &&
    row.articleKey === papers[0].articleKey &&
    Number.isSafeInteger(resultCount) &&
    resultCount > 0
  )
    details.createdCount = resultCount;
  return details;
}

async function timeline(
  ctx: ResearchContext,
  opt: Options,
  key?: string,
  readingOnly = false,
) {
  const db: DatabaseManager = ctx.db;
  const rows = await db.getResearchMetrics({
    from: opt.from,
    to: opt.to,
    actor: key || readingOnly ? "human" : opt.actor,
  });
  ctx.check();
  const keys = new Set<string>();
  for (const row of rows) {
    if (readingOnly && model.category(row) !== "reading") continue;
    for (const ref of targets(row)) {
      if (
        ref.libraryId === ctx.libraryID &&
        ref.articleKey &&
        (!key || key === ref.articleKey)
      )
        keys.add(ref.articleKey);
    }
  }
  const papers = await currentPapers(ctx, keys, opt);
  const events: Event[] = [];
  for (const row of rows) {
    const category = model.category(row);
    if (readingOnly && category !== "reading") continue;
    if (key && !["reading", "annotations", "notes"].includes(category))
      continue;
    const refs = targets(row);
    const linkedArticles: Paper[] = [];
    for (const ref of refs) {
      if (ref.libraryId !== ctx.libraryID || !ref.articleKey) continue;
      const paper = papers.get(ref.articleKey);
      if (paper) linkedArticles.push(paper);
    }
    if (
      !linkedArticles.length &&
      (refs.length || key || opt.query || row.libraryId !== ctx.libraryID)
    )
      continue;
    events.push({
      timestamp: row.timestamp,
      actor: row.actor,
      category,
      activityType:
        row.actor === "ai" && !aiActivityTypes.has(row.activityType)
          ? "mcp_unknown"
          : row.activityType,
      ...(row.actor === "ai"
        ? { call: callDetails(row, linkedArticles) }
        : { pageTurnUnits: row.pageTurnUnits }),
      linkedArticles,
    });
  }
  // readMetricRows returns one row per session or call, in ascending order.
  return events.reverse();
}

function describePaper(itemKey: string, title: string) {
  return {
    itemKey,
    title,
    zoteroUrl: "zotero://select/library/items/" + itemKey,
  };
}
function ranked(rows: Event[], opt: Options, recent = false) {
  const ranks: Rank[] = model.sortRows(
    model.rankArticles(rows),
    recent ? "lastSeen" : "focusScore",
    "descending",
  );
  const selected = page(ranks, opt);
  return {
    ...selected,
    items: selected.items.map((rank) => ({
      ...describePaper(rank.articleKey, rank.title),
      lastSeen: rank.lastSeen,
      reading: rank.reading,
      ...(!recent
        ? {
            count: rank.count,
            focusScore: rank.focusScore,
            annotations: rank.annotations,
            notes: rank.notes,
            ai: rank.ai,
          }
        : {}),
    })),
  };
}
function activity(events: Event[], opt: Options) {
  const selected = page(events, opt);
  return {
    ...selected,
    items: selected.items.map((row) => ({
      timestamp: row.timestamp,
      actor: row.actor,
      category: row.category,
      activityType: row.activityType,
      ...row.call,
      paperCount: row.linkedArticles.length,
      papers: row.linkedArticles
        .slice(0, 3)
        .map((paper) => describePaper(paper.articleKey, paper.articleTitle)),
    })),
  };
}

async function profile(ctx: ResearchContext) {
  const radar: RadarService = ctx.radar;
  const { profile: p, cached } = await radar.readProfileSnapshot();
  const labels = (values?: string[]) =>
    values
      ?.filter((value) => typeof value === "string")
      .slice(0, 12)
      .map((v) => v.slice(0, 450)) ?? [];
  return {
    cached,
    updatedAt: p.updatedAt ?? null,
    core: labels(p.core),
    recent: labels(p.recent),
    emerging: labels(p.emerging),
    methods: labels(p.methods),
    representatives: labels(p.representatives),
    ...(!cached
      ? {
          notice:
            "No current local snapshot. Only manual fields are available. Open Research Profile in ZoTracer to refresh.",
        }
      : {}),
  };
}

async function recommendations(ctx: ResearchContext, opt: Options) {
  const radar: RadarService = ctx.radar;
  const issue = await radar.readSavedRecommendations(opt.issueOffset);
  return {
    day: issue?.day ?? null,
    ...page(
      (issue?.items ?? [])
        .filter((entry) => opt.matches(entry.paper.title))
        .map(({ paper, tier }) => ({
          title: paper.title.slice(0, 350),
          authors: paper.authors.slice(0, 5).map((name) => name.slice(0, 120)),
          journal: paper.journal.slice(0, 180),
          date: paper.date.slice(0, 40),
          doi: doiValue(paper.doi) || undefined,
          tier,
        })),
      opt,
    ),
  };
}

function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  read: (
    ctx: ResearchContext,
    opt: Options,
    args: Record<string, unknown>,
  ) => Promise<unknown>,
): ResearchTool {
  const needsKey = "itemKey" in properties;
  return {
    name,
    description,
    permission: "context",
    inputSchema: {
      type: "object",
      properties,
      additionalProperties: false,
      ...(needsKey ? { required: ["itemKey"] } : {}),
    },
    async run(args, ctx) {
      if (
        !args ||
        Array.isArray(args) ||
        typeof args !== "object" ||
        Object.keys(args).some((k) => !Object.hasOwn(properties, k))
      )
        invalid();
      if (
        needsKey &&
        (typeof args.itemKey !== "string" ||
          !/^[A-Z0-9]{8}$/.test(args.itemKey))
      )
        invalid();
      ctx.check();
      const data = await read(ctx, options(args), args);
      ctx.check();
      // Context lookups are introspection, not extra paper hits.
      return { data };
    },
  };
}

export const contextTools: ResearchTool[] = [
  tool(
    "get_research_profile",
    "Read the saved personal research profile and methods. No regeneration or AI request.",
    {},
    profile,
  ),
  tool(
    "get_recent_reading",
    "List distinct personal papers opened by the user, newest session first. Excludes Agent activity.",
    { ...paging, ...period },
    async (ctx, opt) =>
      ranked(await timeline(ctx, opt, undefined, true), opt, true),
  ),
  tool(
    "get_top_focus",
    "Rank personal papers by ZoTracer focus score (event count plus weighted page turns). Each batch counts once per distinct paper.",
    { ...paging, ...period, actor },
    async (ctx, opt) => ranked(await timeline(ctx, opt), opt),
  ),
  tool(
    "get_reading_history",
    "Review a personal paper's human reading sessions, annotations and note events, newest first. No note contents.",
    { itemKey, ...period, limit: paging.limit, offset: paging.offset },
    async (ctx, opt, args) =>
      activity(await timeline(ctx, opt, args.itemKey as string), opt),
  ),
  tool(
    "get_research_activity",
    "Review events in the visible personal library, newest first. Each event includes paperCount and up to three matching papers. AI events may include service, tool and createdCount for confirmed annotation batches. With tracking enabled, this lookup is logged separately as an auxiliary call and excluded from research activity.",
    { ...paging, ...period, actor },
    async (ctx, opt) => activity(await timeline(ctx, opt), opt),
  ),
  tool(
    "get_radar_recommendations",
    "Read a saved Literature Radar issue without scanning sources or marking it read. Skips dismissed recommendations.",
    { ...paging, issueOffset },
    recommendations,
  ),
  tool(
    "get_research_context",
    "Resume research from the saved profile, recent human reading, high-focus papers and latest saved radar. The title filter and pagination apply to paper lists, dates to activity only.",
    { ...paging, ...period },
    async (ctx, opt) => {
      const events = await timeline(ctx, opt);
      ctx.check();
      return {
        profile: await profile(ctx),
        recentReading: ranked(
          events.filter((e) => e.category === "reading"),
          opt,
          true,
        ),
        topFocus: ranked(events, opt),
        radar: await recommendations(ctx, opt),
      };
    },
  ),
];
