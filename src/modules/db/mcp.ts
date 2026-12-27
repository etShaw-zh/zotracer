import { timestampText } from "./model";
import type { Connection } from "./types";

export const MCP_CLIENTS = [
  "codex",
  "claude-code",
  "cursor",
  "antigravity",
  "deepseek-harness",
  "grok-build",
  "gemini-cli",
  "minimax-code",
  "workbuddy",
  "trae",
  "proxy",
] as const;

export const MCP_SERVICES = [
  "54yyyu",
  "beaver",
  "cookjohn",
  "kujenga",
  "zotseek",
] as const;

// Only the five original adapters can submit signed third-party hook events.
export const ALL_MCP_SERVICES = [...MCP_SERVICES, "zotracer"] as const;
export type McpService = (typeof ALL_MCP_SERVICES)[number];

export function isMcpService(value: unknown): value is McpService {
  return ALL_MCP_SERVICES.some((id) => id === value);
}

export type McpAgent = Exclude<(typeof MCP_CLIENTS)[number], "proxy">;

export function isMcpAgent(value: unknown): value is McpAgent {
  return MCP_CLIENTS.some((id) => id !== "proxy" && id === value);
}

interface McpSource {
  agent?: McpAgent;
  service?: McpService;
}

// A local request can declare an agent but never an MCP service. For signed
// calls the client already identifies the agent, independently of the service.
export function mcpSourceFields(row: {
  client: string;
  agent?: unknown;
  service?: unknown;
}): McpSource {
  if (row.client === "local-api")
    return isMcpAgent(row.agent) ? { agent: row.agent } : {};
  return isMcpService(row.service) ? { service: row.service } : {};
}

export interface McpActivityInput extends McpSource {
  // Local observations are internal only, never accepted from an HTTP hook.
  client: (typeof MCP_CLIENTS)[number] | "local-api";
  callId: string;
  tool: string;
  action:
    | "search"
    | "metadata"
    | "fulltext"
    | "pages"
    | "annotations"
    | "notes"
    | "auxiliary"
    | "write";
  resultCount?: number;
  /** Null when a search or batch spans libraries or its scope is unknown. */
  libraryId: number | null;
  /** Resolved parent article key, if the call targets one article. */
  itemKey?: string;
  /** Search results or batch targets, in their original order. */
  articles?: { libraryId: number; itemKey: string }[];
}

export interface McpLinkedArticle {
  libraryId: number;
  articleKey: string;
  articleId: number | null;
  articleTitle: string | null;
  itemType: string | null;
  firstOpenedAt?: number | null;
  collectionIds?: string | null;
  subjectTags?: { tag: string; type: number }[];
}

export interface McpActivity
  extends Pick<
    McpActivityInput,
    "client" | "agent" | "service" | "tool" | "action" | "libraryId"
  > {
  id: number;
  timestamp: string;
  resultCount: number | null;
  itemKey: string | null;
  articleId: number | null;
  articleTitle: string | null;
  openedAfter: boolean;
  linkedArticles?: McpLinkedArticle[];
}

// Keep this predicate identical in the partial index and the existence check.
const READER_OPEN = `visible=1 AND ((source_type='file' AND source_event='open')
  OR (source_type='tab' AND source_event='select'))`;

// Older local observers labeled navigation as search and attachment URLs as
// metadata. Project those rows consistently without rewriting the original
// receipts. Keep the original scope available to the exclusion predicates.
export const RESEARCH_CALL = `(m.action<>'auxiliary' AND NOT
  (m.client='local-api' AND m.tool IN ('list_collections','list_groups','list_tags','get_file_url')))`;
const DISPLAY_ACTION = `CASE WHEN ${RESEARCH_CALL} THEN m.action ELSE 'auxiliary' END`;
const DISPLAY_KEY = `CASE WHEN ${RESEARCH_CALL} THEN m.item_key END`;
const DISPLAY_COUNT = `CASE WHEN ${RESEARCH_CALL} THEN m.result_count END`;
const MCP_JOIN = `FROM mcp_activities m LEFT JOIN items p
  ON p.library_id=m.library_id AND p.zotero_key=m.item_key
  AND ${RESEARCH_CALL}
  AND EXISTS (SELECT 1 FROM articles WHERE item_id=p.id)`;

interface McpScope {
  from?: number;
  to?: number;
  excludedItems?: string;
  excludedLibraryIDs?: number[];
  includedLibraryIDs?: number[];
  ids?: number[];
}

function articleScope(alias: "m" | "l", options: McpScope) {
  const { excludedItems, excludedLibraryIDs, includedLibraryIDs } = options;
  const params: unknown[] = [];
  const conditions: string[] = [];
  if (excludedItems) {
    // A call may predate the first local observation of this article.
    conditions.push(`(${alias}.item_key IS NULL OR 'library:' || ${alias}.library_id || ':key:' || ${alias}.item_key
      NOT IN (SELECT value FROM json_each(?)))`);
    params.push(excludedItems);
  }
  if (excludedLibraryIDs?.length) {
    conditions.push(
      `(${alias}.library_id IS NULL OR ${alias}.library_id NOT IN (SELECT value FROM json_each(?)))`,
    );
    params.push(JSON.stringify(excludedLibraryIDs));
  }
  if (includedLibraryIDs) {
    conditions.push(`${alias}.library_id IN (SELECT value FROM json_each(?))`);
    params.push(JSON.stringify(includedLibraryIDs));
  }
  return { sql: conditions.join(" AND "), params };
}

function filterCalls(options: McpScope) {
  const { from = 0, to = Date.now(), ids } = options;
  if (!Number.isFinite(from) || !Number.isFinite(to))
    throw new Error("Invalid MCP activity range");
  const params: unknown[] = [from, to];
  let where = "WHERE m.occurred_at BETWEEN ? AND ?";
  const direct = articleScope("m", options);
  if (direct.sql) {
    const links = articleScope("l", options);
    // Keep one row per call before LIMIT, COUNT and the day buckets. The
    // call's original scope is only a fallback if it never had any links.
    where += ` AND (
      (NOT EXISTS (SELECT 1 FROM mcp_activity_articles l WHERE l.activity_id=m.id) AND ${direct.sql})
      OR EXISTS (SELECT 1 FROM mcp_activity_articles l WHERE l.activity_id=m.id AND ${links.sql})
    )`;
    params.push(...direct.params, ...links.params);
  }
  if (ids) {
    where += " AND m.id IN (SELECT value FROM json_each(?))";
    params.push(JSON.stringify(ids));
  }
  return { where, params, to };
}

/** Match the packed dashboard projection, keeping the two ID spaces disjoint. */
export function mcpDashboardQuery(options: McpScope) {
  const { where, params, to } = filterCalls(options);
  return {
    sql: `SELECT json_object('id',-m.id,'timestamp',m.timestamp,'occurred_at',m.occurred_at,'source_type','mcp',
      'source_event',${DISPLAY_ACTION},'client',m.client,'agent',m.agent,'service',m.service,'tool',m.tool,'result_count',${DISPLAY_COUNT},
      'library_id',m.library_id,'article_key',${DISPLAY_KEY},'article_local_id',p.local_item_id,
      'article_title',p.title,'collection_ids',p.collection_ids,'item_type',p.item_type,
      'subject_tags',json((SELECT json_group_array(json_object('tag',t.name,'type',it.tag_type))
        FROM item_tags it JOIN tags t ON t.id=it.tag_id WHERE it.item_id=p.id)),
      'first_opened_at',(SELECT MIN(occurred_at) FROM activities WHERE article_id=p.id AND ${READER_OPEN}
        AND occurred_at>m.occurred_at AND occurred_at<=?)
    ) AS packed,m.timestamp AS sort_time,NULL AS sort_id,m.occurred_at AS sort_call_time,m.id AS sort_call_id
    ${MCP_JOIN} ${where}`,
    params: [to, ...params],
  };
}

export async function createMcpSchema(db: Connection) {
  await db.queryAsync(
    `CREATE TABLE IF NOT EXISTS mcp_activities (
      id INTEGER PRIMARY KEY, occurred_at INTEGER NOT NULL, timestamp TEXT NOT NULL,
      client TEXT NOT NULL, call_id TEXT NOT NULL, tool TEXT NOT NULL, action TEXT NOT NULL,
      result_count INTEGER, library_id INTEGER, item_key TEXT,
      CHECK(library_id IS NOT NULL OR item_key IS NULL),
      UNIQUE(client,call_id))`,
  );
  await db.queryAsync(
    "CREATE INDEX IF NOT EXISTS mcp_activities_time ON mcp_activities(occurred_at)",
  );
  await db.queryAsync(
    `CREATE INDEX IF NOT EXISTS activities_reader_opens ON activities(article_id,occurred_at) WHERE ${READER_OPEN}`,
  );
}

export async function createMcpArticleSchema(db: Connection) {
  // The article may not have a local snapshot yet. Retain only its
  // library-scoped identity, and pick up current metadata at read time.
  await db.queryAsync(
    `CREATE TABLE IF NOT EXISTS mcp_activity_articles (
      activity_id INTEGER NOT NULL REFERENCES mcp_activities(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, library_id INTEGER NOT NULL, item_key TEXT NOT NULL,
      PRIMARY KEY(activity_id,position), UNIQUE(activity_id,library_id,item_key)
    ) WITHOUT ROWID`,
  );
}

export class McpRepository {
  constructor(private db: Connection) {}

  /** Store one successful call, without touching item snapshots or research events. */
  async record(input: McpActivityInput, at: number): Promise<boolean> {
    // Auxiliary calls identify a client, tool and optional library only.
    // Never let a result payload produce a paper link or a result count.
    if (input.action === "auxiliary")
      return this.insertCall(
        {
          ...input,
          itemKey: undefined,
          resultCount: undefined,
          articles: undefined,
        },
        at,
      );
    if (!input.articles?.length) return this.insertCall(input, at);
    const articles = JSON.stringify(
      input.articles.map((a) => [a.libraryId, a.itemKey]),
    );
    return this.db.executeTransaction(async () => {
      if (!(await this.insertCall({ ...input, itemKey: undefined }, at)))
        return false;
      // A single JSON parameter works for large pages. The first occurrence
      // of each parent wins even when several returned PDFs refer to it.
      await this.db.queryAsync(
        `INSERT INTO mcp_activity_articles(activity_id,position,library_id,item_key)
        SELECT m.id, hit.key, json_extract(hit.value,'$[0]'), json_extract(hit.value,'$[1]')
        FROM mcp_activities m, json_each(?) hit WHERE m.client=? AND m.call_id=?
        ON CONFLICT(activity_id,library_id,item_key) DO NOTHING`,
        [articles, input.client, input.callId],
      );
      return true;
    });
  }

  private async insertCall(input: McpActivityInput, at: number) {
    const { agent, service } = mcpSourceFields(input);
    await this.db.queryAsync(
      `INSERT INTO mcp_activities
       (occurred_at,timestamp,client,call_id,tool,action,result_count,library_id,item_key,agent,service)
       VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(client,call_id) DO NOTHING`,
      [
        at,
        timestampText(at),
        input.client,
        input.callId,
        input.tool,
        input.action,
        input.resultCount ?? null,
        input.libraryId,
        input.libraryId === null ? null : (input.itemKey ?? null),
        agent ?? null,
        service ?? null,
      ],
    );
    // DatabaseManager serializes writes on this connection.
    return (
      (await this.db.queryAsync("SELECT changes() AS inserted"))[0].inserted ===
      1
    );
  }

  /** Fetch the links for an already paged call set in a single query. */
  async withArticles<
    T extends {
      id: number;
      action?: string;
      articleKey?: string | null;
      itemKey?: string | null;
    },
  >(
    rows: T[],
    options: McpScope,
    view: "dashboard" | "metrics" | "list",
  ): Promise<(T & { linkedArticles?: McpLinkedArticle[] })[]> {
    const calls = new Map<
      number,
      T & { linkedArticles?: McpLinkedArticle[] }
    >();
    for (const row of rows) {
      // Ignore human rows and calls already carrying a direct target.
      if (row.action === "auxiliary" || (view !== "list" && row.id >= 0))
        continue;
      if (!row.articleKey && !row.itemKey) calls.set(Math.abs(row.id), row);
    }
    if (!calls.size) return rows;
    const scope = articleScope("l", options);
    const details =
      view === "metrics"
        ? ""
        : `,
      'collectionIds',p.collection_ids,
      'subjectTags',json((SELECT json_group_array(json_object('tag',t.name,'type',it.tag_type))
        FROM item_tags it JOIN tags t ON t.id=it.tag_id WHERE it.item_id=p.id)),
      'firstOpenedAt',(SELECT MIN(occurred_at) FROM activities WHERE article_id=p.id AND ${READER_OPEN}
        AND occurred_at>m.occurred_at AND occurred_at<=?)`;
    const links = await this.db.queryAsync(
      `SELECT l.activity_id,json_object(
        'libraryId',l.library_id,'articleKey',l.item_key,
        'articleId',${view === "metrics" ? "p.id" : "p.local_item_id"},
        'articleTitle',p.title,'itemType',p.item_type${details}) AS packed
       FROM mcp_activity_articles l JOIN mcp_activities m ON m.id=l.activity_id
       LEFT JOIN items p ON p.library_id=l.library_id AND p.zotero_key=l.item_key
         AND EXISTS (SELECT 1 FROM articles WHERE item_id=p.id)
       WHERE l.activity_id IN (SELECT value FROM json_each(?))${scope.sql ? " AND " + scope.sql : ""}
       ORDER BY l.activity_id,l.position`,
      [
        ...(details ? [options.to ?? Date.now()] : []),
        JSON.stringify([...calls.keys()]),
        ...scope.params,
      ],
    );
    for (const link of links) {
      const call = calls.get(link.activity_id)!;
      (call.linkedArticles ??= []).push(JSON.parse(link.packed));
    }
    return rows;
  }

  /** Connection health is independent of research periods and paper metadata. */
  async connectorStatus() {
    const rows = await this.db.queryAsync(
      "SELECT client, MAX(occurred_at) AS last_received FROM mcp_activities WHERE service IS NULL OR service <> 'zotracer' GROUP BY client ORDER BY client",
    );
    return rows.map((row) => ({
      client: row.client,
      lastReceived: row.last_received,
    }));
  }

  /** Count identified calls across all clients, regardless of linked articles. */
  async serviceStats({ includeLocal = false } = {}): Promise<
    {
      service: McpService | "local-api";
      calls: number;
      auxiliary?: number;
      lastAt: number;
    }[]
  > {
    const rows = await this.db.queryAsync(
      `SELECT service,COUNT(*) AS calls,SUM(action='auxiliary') AS auxiliary,MAX(occurred_at) AS last_at
      FROM mcp_activities WHERE service IS NOT NULL AND client<>'local-api' AND service<>'local-api'
      GROUP BY service
      ${
        includeLocal
          ? `UNION ALL
        SELECT 'local-api',COUNT(*),SUM(NOT ${RESEARCH_CALL}),MAX(occurred_at)
        FROM mcp_activities m WHERE client='local-api' HAVING COUNT(*)>0`
          : ""
      }
      ORDER BY service`,
    );
    return rows
      .filter(
        (row) =>
          isMcpService(row.service) ||
          (includeLocal && row.service === "local-api"),
      )
      .map((row) => ({
        service: row.service,
        calls: row.calls,
        ...(row.auxiliary ? { auxiliary: row.auxiliary } : {}),
        lastAt: row.last_at,
      }));
  }

  // Match paginated details, including auxiliary calls. Day counts below
  // feed the status widget and research history and only include research.
  async count(options: McpScope) {
    const { where, params } = filterCalls(options);
    const [row] = await this.db.queryAsync(
      `SELECT count(*) AS n FROM mcp_activities m ${where}`,
      params,
    );
    return Number(row.n);
  }

  async dayCounts(
    options: McpScope,
  ): Promise<{ day: string; count: number }[]> {
    const { where, params } = filterCalls(options);
    return this.db.queryAsync(
      `SELECT substr(m.timestamp,1,10) AS day, COUNT(*) AS count
       FROM mcp_activities m ${where} AND ${RESEARCH_CALL} GROUP BY day`,
      params,
    );
  }

  async days(options: McpScope): Promise<string[]> {
    return (await this.dayCounts(options)).map((row) => row.day);
  }

  /** Metrics use the internal article ID, just like native reading sessions. */
  async metrics(options: McpScope) {
    const { where, params } = filterCalls(options);
    const rows = await this.db.queryAsync(
      `SELECT -m.id AS id,m.timestamp,m.action,m.client,m.agent,m.service,m.tool,m.result_count,
        m.library_id,m.item_key,p.id AS article_id,p.item_type
       ${MCP_JOIN} ${where} AND ${RESEARCH_CALL} ORDER BY m.timestamp,m.occurred_at,m.id`,
      params,
    );
    const results = rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      actor: "ai" as const,
      type: "mcp",
      event: r.action,
      action: r.action,
      client: r.client,
      ...mcpSourceFields(r),
      tool: r.tool,
      resultCount: r.result_count,
      articleId: r.article_id,
      articleKey: r.item_key,
      libraryId: r.library_id,
      itemType: r.item_type,
      activityType: "mcp_" + r.action,
      attribution: undefined,
    }));
    return this.withArticles(results, options, "metrics");
  }

  async list(
    range: { from?: number; to?: number },
    excludedItems: string,
    excludedLibraryIDs: number[],
  ): Promise<McpActivity[]> {
    const options = { ...range, excludedItems, excludedLibraryIDs };
    const { where, params, to } = filterCalls(options);
    const rows = await this.db.queryAsync(
      `SELECT m.id,m.timestamp,m.client,m.agent,m.service,m.tool,${DISPLAY_ACTION} AS action,
        ${DISPLAY_COUNT} AS result_count,m.library_id,${DISPLAY_KEY} AS item_key,
        p.local_item_id,p.title,EXISTS (
          SELECT 1 FROM activities WHERE article_id=p.id AND ${READER_OPEN}
          AND occurred_at>m.occurred_at AND occurred_at<=?
        ) AS opened_after
      ${MCP_JOIN} ${where}
      ORDER BY m.occurred_at DESC,m.id DESC`,
      [to, ...params],
    );
    const results = rows.map((row) => ({
      id: row.id,
      timestamp: row.timestamp,
      client: row.client,
      ...mcpSourceFields(row),
      tool: row.tool,
      action: row.action,
      resultCount: row.result_count,
      libraryId: row.library_id,
      itemKey: row.item_key,
      articleId: row.local_item_id,
      articleTitle: row.title,
      openedAfter: row.opened_after === 1,
    }));
    return this.withArticles(results, { ...options, to }, "list");
  }
}
