import {
  collapseReadingSessions,
  pageTurnBonus,
  READING_SESSION_GAP_MS,
} from "./reading-sessions.mjs";

// Dashboard model: pure activity grouping, filtering and analytics.
const humanCategories = [
  { id: "reading", name: "Opening and paging", color: "#12b981" },
  { id: "annotations", name: "Annotations", color: "#4385ee" },
  { id: "notes", name: "Notes", color: "#8874dc" },
  { id: "attachments", name: "Attachments", color: "#4f9f95" },
  { id: "library", name: "Library activity", color: "#d9a349" },
];
const categoryDefinitions = [
  ...humanCategories,
  { id: "ai", name: "AI activity", color: "#cc5f88" },
];
const aiCategoryDefinitions = [
  { id: "mcp_search", name: "Search", color: "#4385ee" },
  { id: "mcp_metadata", name: "Paper details", color: "#4f9f95" },
  { id: "mcp_fulltext", name: "Full text", color: "#12b981" },
  { id: "mcp_pages", name: "Pages or sections", color: "#8874dc" },
  { id: "mcp_annotations", name: "Annotations", color: "#d9a349" },
  { id: "mcp_notes", name: "Notes", color: "#cc5f88" },
  { id: "mcp_write", name: "Library update", color: "#dc784d" },
].map((c) => ({ ...c, labelId: c.id.replace("_", "-") }));
const aiTypes = new Set(aiCategoryDefinitions.map((c) => c.id));
aiTypes.add("mcp_auxiliary");
// A successful call can be useful in Records without being research evidence.
// Keep these rows out of the seven research categories and all paper metrics.
function isAuxiliary(row) {
  return row.activityType === "mcp_auxiliary" || row.action === "auxiliary";
}
function researchRows(rows) {
  return rows.some(isAuxiliary)
    ? rows.filter((row) => !isAuxiliary(row))
    : rows;
}
const countFields = [...categoryDefinitions, ...aiCategoryDefinitions].map(
  (c) => c.id,
);
const emptyCounts = Object.fromEntries(countFields.map((id) => [id, 0]));

function categoriesFor(stats, actor = "all") {
  if (actor === "ai") return aiCategoryDefinitions;
  if (actor === "human") return humanCategories;
  return stats.ai > 0 ? categoryDefinitions : humanCategories;
}

function actorOf(row) {
  return row.actor === "ai" ||
    row.type === "mcp" ||
    aiTypes.has(row.activityType)
    ? "ai"
    : "human";
}

function filterActor(rows, actor = "all") {
  if (actor !== "human" && actor !== "ai") return rows;
  return rows.filter((row) => actorOf(row) === actor);
}

// Totals count calls once. The seven action fields are a breakdown of ai.
function countActivity(group, row) {
  const key = category(row);
  group[key]++;
  if (key === "ai" && aiTypes.has(row.activityType)) group[row.activityType]++;
}

function addCounts(group, source) {
  for (const key of countFields) group[key] += source[key];
}

function dateOf(value) {
  if (value instanceof Date) return value;
  if (typeof value === "string")
    return new Date(
      value
        .replace(/^(\d{4}-\d{2}-\d{2})$/, "$1T00:00:00")
        .replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T"),
    );
  return new Date(value ?? NaN);
}
// Activity timestamps store local calendar time without an offset. During
// the repeated DST hour use the same occurrence as dateOf(timestamp) and SQL.
function localCutoff(value = new Date()) {
  const d = dateOf(value);
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
    d.getMilliseconds(),
  );
}
function dayKey(value) {
  const d = dateOf(value),
    pad = (n) => String(n).padStart(2, "0");
  return Number.isFinite(d.getTime())
    ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    : "";
}
function articleKey(row) {
  if (row.articleId == null && !row.articleKey) return null;
  return `${row.libraryId ?? "legacy"}:${row.articleId ?? row.articleKey}`;
}
// Keep the event as the counting unit. Only article-based views visit its hits.
function articleTargets(row) {
  if (isAuxiliary(row)) return [];
  if (!row.linkedArticles?.length) return [row];
  const seen = new Set();
  return row.linkedArticles.filter((article) => {
    const key = milestoneArticleKey(article);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function filterArticleTargets(rows, matches) {
  const result = [];
  for (const row of rows) {
    if (!row.linkedArticles?.length) {
      if (matches(row, row)) result.push(row);
      continue;
    }
    const linkedArticles = articleTargets(row).filter((article) =>
      matches(article, row),
    );
    if (linkedArticles.length)
      result.push(
        linkedArticles.length === row.linkedArticles.length
          ? row
          : { ...row, linkedArticles },
      );
  }
  return result;
}
// Auxiliary calls deliberately have no paper. For these and other unlinked
// calls, group by operation without conflating the caller and its transport.
function toolVisitKey(row) {
  if (
    actorOf(row) !== "ai" ||
    row.linkedArticles?.length ||
    typeof row.client !== "string" ||
    !row.client.trim() ||
    typeof row.tool !== "string" ||
    !row.tool.trim()
  )
    return null;
  return JSON.stringify([
    row.libraryId,
    row.client,
    activityClient(row),
    row.service,
    row.activityType ?? row.event ?? row.action,
    row.tool,
  ]);
}
function groupActivities(rows, sourceRows = rows) {
  const visits =
    sourceRows === rows
      ? null
      : new Map(
          groupActivities(sourceRows).flatMap((group, index) =>
            group.rows.map((row) => [row.id, index]),
          ),
        );
  const targetKey = (row) =>
    row.linkedArticles?.length
      ? null
      : articleKey(row) ||
        (row.noteKey != null || row.noteId != null
          ? `${row.libraryId ?? "legacy"}:note:${row.noteKey ?? row.noteId}`
          : null);
  const groups = [];
  let previous = null;
  let previousKey = null;
  for (const row of rows) {
    const target = targetKey(row);
    const key = target || toolVisitKey(row);
    const time = dateOf(row.timestamp).getTime();
    let group = groups[groups.length - 1];
    const gap = previous
      ? Math.abs(time - dateOf(previous.timestamp).getTime())
      : Infinity;
    const sameVisit =
      !visits ||
      (visits.has(row.id) && visits.get(row.id) === visits.get(previous?.id));
    if (
      !group ||
      !key ||
      key !== previousKey ||
      actorOf(row) !== actorOf(previous) ||
      isAuxiliary(row) !== isAuxiliary(previous) ||
      !dayKey(row.timestamp) ||
      dayKey(row.timestamp) !== dayKey(previous.timestamp) ||
      gap > 30 * 60000 ||
      !Number.isFinite(gap) ||
      !sameVisit
    ) {
      group = {
        rows: [],
        types: [],
        byTool: !target && !!key,
        start: row.timestamp,
        end: row.timestamp,
      };
      groups.push(group);
    }
    group.rows.push(row);
    const type = group.types.find(
      (type) =>
        type.type === row.activityType &&
        type.itemType === (row.itemType || undefined),
    );
    if (type) type.count++;
    else
      group.types.push({
        type: row.activityType,
        ...(row.itemType ? { itemType: row.itemType } : {}),
        count: 1,
      });
    if (time < dateOf(group.start).getTime()) group.start = row.timestamp;
    if (time > dateOf(group.end).getTime()) group.end = row.timestamp;
    previous = row;
    previousKey = key;
  }
  return groups;
}
function category(row) {
  if (isAuxiliary(row)) return "mcp_auxiliary";
  if (actorOf(row) === "ai") return "ai";
  if (
    row.itemType === "annotation" ||
    String(row.activityType).includes("annotation")
  )
    return "annotations";
  if (row.itemType === "note" || String(row.activityType).includes("note"))
    return "notes";
  if (
    row.activityType === "import_reading" ||
    /^(select_tab|open_file|close_tab|close_file|pageChange_file)$/.test(
      row.activityType,
    )
  )
    return "reading";
  if (row.itemType === "attachment") return "attachments";
  return "library";
}
function tagNames(row) {
  if (row.linkedArticles?.length)
    return [...new Set(row.linkedArticles.flatMap(tagNames))];
  let tags = [];
  try {
    const parsed =
      typeof row.annotationTags === "string"
        ? JSON.parse(row.annotationTags)
        : row.annotationTags;
    if (Array.isArray(parsed)) tags = parsed;
  } catch {
    // Malformed historical tags do not discard current subject/article tags.
  }
  return [
    ...new Set(
      [...tags, ...(row.subjectTags || []), ...(row.topicTags || [])]
        .map((t) => (typeof t === "string" ? t : t.tag))
        .filter(Boolean),
    ),
  ];
}
function activityOrder(a, b) {
  const delta = dateOf(a.timestamp) - dateOf(b.timestamp);
  if (Number.isFinite(delta) && delta !== 0) return delta;
  // Negative dashboard IDs identify MCP calls. Match SQL receipt order
  // within the displayed second. Older snapshots without a receipt time
  // retain their existing relative order.
  if (a.id < 0 && b.id < 0 && (a.occurredAt != null || b.occurredAt != null))
    return (
      (a.occurredAt ?? -Infinity) - (b.occurredAt ?? -Infinity) || b.id - a.id
    );
  return Number(a.id || 0) - Number(b.id || 0);
}
function filterActivities(rows, options = {}) {
  const {
    start,
    end,
    hour = null,
    type = "all",
    clients = [],
    tags = [],
    colors = [],
    search = "",
  } = options;
  const text = search.trim().toLocaleLowerCase();
  let filtered = filterActor(rows, options.actor).filter((row) => {
    if (clients.length) {
      const client = activityClient(row);
      if (!client || !clients.includes(client)) return false;
    }
    const date = dateOf(row.timestamp);
    if (
      !Number.isFinite(date.getTime()) ||
      (start && date < start) ||
      (end && date > end) ||
      // Match trendBuckets even when daylight saving skips or repeats an hour.
      (hour != null && date.getHours() !== hour)
    )
      return false;
    if (
      type === "mcp_calls"
        ? actorOf(row) !== "ai"
        : type !== "all" && category(row) !== type && row.activityType !== type
    )
      return false;
    return !colors.length || colors.includes(row.annotationColor);
  });
  if (tags.length || text)
    filtered = filterArticleTargets(filtered, (article, row) => {
      const names = tagNames(article);
      if (tags.length && !tags.some((tag) => names.includes(tag))) return false;
      return (
        !text ||
        [
          article.articleTitle,
          article.articleKey,
          row.annotationTitle,
          row.annotationText,
          row.annotationComment,
          row.noteText,
          activityClient(row),
          row.client,
          serviceName(row.service),
          row.tool,
          ...names,
        ].some((v) =>
          String(v || "")
            .toLocaleLowerCase()
            .includes(text),
        )
      );
    });
  return filtered.sort((a, b) => activityOrder(b, a));
}
function countRankActivity(group, row) {
  group.count++;
  countActivity(group, row);
  group.pageTurnUnits += row.pageTurnUnits ?? 0;
  group.focusScore = group.count + pageTurnBonus(group.pageTurnUnits);
}

function rankArticles(rows) {
  const groups = new Map();
  for (const row of rows) {
    for (const article of articleTargets(row)) {
      const key = articleKey(article);
      if (!key) continue;
      let group = groups.get(key);
      if (!group) {
        const title =
          article.articleTitle || (actorOf(row) === "ai" && article.articleKey);
        group = {
          id: key,
          title: title || "Untitled article",
          untitled: !title,
          articleId: article.articleId,
          articleKey: article.articleKey,
          libraryId: article.libraryId,
          count: 0,
          pageTurnUnits: 0,
          ...emptyCounts,
          lastSeen: row.timestamp,
        };
        groups.set(key, group);
      }

      countRankActivity(group, row);
      if (dateOf(row.timestamp) > dateOf(group.lastSeen))
        group.lastSeen = row.timestamp;
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.count - a.count ||
      dateOf(b.lastSeen) - dateOf(a.lastSeen) ||
      a.id.localeCompare(b.id),
  );
}
function effectiveRows(rows) {
  const sorted = [...(rows || [])].sort(activityOrder);
  return collapseReadingSessions(
    sorted,
    (value) => +dateOf(value),
    READING_SESSION_GAP_MS,
    true,
  );
}
function summarize(rows, actor = "all") {
  const effective = effectiveRows(researchRows(filterActor(rows, actor)));
  const counts = { total: effective.length, ...emptyCounts };
  const days = new Set();
  const articles = new Set();
  for (const row of effective) {
    countActivity(counts, row);
    const day = dayKey(row.timestamp);
    if (day) days.add(day);
    for (const article of articleTargets(row)) {
      const key = articleKey(article);
      if (key) articles.add(key);
    }
  }
  return {
    ...counts,
    articles: articles.size,
    activeDays: days.size,
    categories: categoriesFor(counts, actor).map((c) => ({
      ...c,
      count: counts[c.id],
      percent: effective.length ? (counts[c.id] / effective.length) * 100 : 0,
    })),
  };
}
function daily(rows) {
  const groups = new Map();
  for (const row of effectiveRows(researchRows(rows))) {
    const day = dayKey(row.timestamp);
    if (!day) continue;
    let group = groups.get(day);
    if (!group) {
      group = {
        date: day,
        total: 0,
        articleIDs: new Set(),
        ...emptyCounts,
      };
      groups.set(day, group);
    }
    group.total++;
    countActivity(group, row);
    for (const article of articleTargets(row)) {
      const key = articleKey(article);
      if (key) group.articleIDs.add(key);
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(({ articleIDs, ...g }) => ({ ...g, articles: articleIDs.size }));
}
export function entityIndex(relations) {
  const lookup = new Map(relations.map((r) => [articleKey(r), r]));
  // This is a display grouping, not a permanent database identity merge.
  const cleanName = (value) =>
    String(value || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/gu, " ");
  const displayAuthorName = (entity) => {
    const given = cleanName(entity.givenName);
    const family = cleanName(entity.familyName);
    // Zotero's single-field mode is not proof of an institutional author.
    // Reorder only explicitly split Han names; never guess a reversed name.
    const han = /^[\p{Script=Han}]+$/u;
    const name =
      given && family && han.test(given) && han.test(family)
        ? family + given
        : cleanName(entity.name);
    return name.replace(/([\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, "$1");
  };
  const authorName = (entity) => displayAuthorName(entity).toLowerCase();
  // The repository keeps unverified observations separate. Resolve titles
  // only for display, using the aliases of journals with validated identifiers.
  const journalName = (value) => cleanName(value).toLowerCase();
  const identified = (j) =>
    j?.id != null && (!j.identityStatus || j.identityStatus === "identified");
  const knownJournals = new Map();
  const knownOrcids = new Map();
  for (const relation of relations) {
    const journal = relation.journal;
    if (identified(journal)) {
      for (const alias of [journal.name, journal.sourceName]) {
        const name = journalName(alias);
        if (!name) continue;
        if (!knownJournals.has(name)) knownJournals.set(name, new Map());
        knownJournals.get(name).set(journal.id, journal);
      }
    }
    for (const author of relation.authors || []) {
      if ((author.role && author.role !== "author") || !author.orcid) continue;
      const name = authorName(author);
      if (!knownOrcids.has(name)) knownOrcids.set(name, new Set());
      knownOrcids.get(name).add(author.orcid);
    }
  }
  const authorKey = (entity) => {
    const name = authorName(entity);
    const candidates = knownOrcids.get(name);
    const orcid =
      entity.orcid || (candidates?.size === 1 ? [...candidates][0] : null);
    if (orcid) return "orcid:" + orcid;
    return name ? "name:" + name : "id:" + entity.id;
  };
  function entities(id, kind) {
    const related = lookup.get(id);
    const result = new Map();
    if (kind === "authors") {
      for (const author of related?.authors || [])
        if (!author.role || author.role === "author")
          result.set(authorKey(author), author);
    } else if (related?.journal) {
      const journal = related.journal;
      const name = journalName(journal.name);
      const matches = knownJournals.get(name);
      const conflict = journal.identityStatus === "conflict";
      if (identified(journal)) result.set(journal.id, journal);
      else if (!conflict && matches?.size === 1) {
        const match = matches.values().next().value;
        result.set(match.id, match);
      } else if (name) {
        const unresolved = conflict || matches?.size > 1;
        const id = (unresolved ? "ambiguous:" : "name:") + name;
        result.set(id, { id, name: cleanName(journal.name), unresolved });
      }
    }
    return result;
  }
  return {
    entities,
    displayAuthorName,
    authorKey,
    identified,
    journalName,
    lookup,
    ambiguousAuthor: (author) =>
      !author.orcid && knownOrcids.get(authorName(author))?.size > 1,
  };
}

// The archive needs only distinct counts for candidate years. Reuse one
// lookup across those years without ranking or sorting the activity again.
function createEntityCounter(relations) {
  const { entities } = entityIndex(relations);
  return (articleKeys) => {
    const authors = new Set();
    const journals = new Set();
    for (const id of articleKeys) {
      for (const key of entities(id, "authors").keys()) authors.add(key);
      for (const [key, journal] of entities(id, "journals"))
        if (!journal.unresolved) journals.add(key);
    }
    return { authors: authors.size, journals: journals.size };
  };
}

function countRankedEntities(ranks) {
  return ranks.reduce(
    (count, group) => (group.unresolved ? count : count + 1),
    0,
  );
}

// Coauthors and multi-paper searches can hit several of the displayed leaders.
// Count each activity once, keeping untargeted calls in the denominator.
function topActivityCoverage(rows, sortedRanks) {
  rows = researchRows(rows);
  if (!rows.length || !sortedRanks.length) return 0;
  const ids = new Set(
    sortedRanks.slice(0, 3).flatMap((rank) => rank.articleIDs ?? [rank.id]),
  );
  let covered = 0;
  for (const row of rows) {
    if (articleTargets(row).some((target) => ids.has(articleKey(target))))
      covered++;
  }
  return covered / rows.length;
}

function rankEntities(rows, relations, kind, index = entityIndex(relations)) {
  const { entities, displayAuthorName } = index;
  const groups = new Map();
  const byArticle = new Map();
  for (const row of rows) {
    const seen = new Set();
    for (const article of articleTargets(row)) {
      const id = articleKey(article);
      if (!id) continue;
      if (!byArticle.has(id)) byArticle.set(id, entities(id, kind));
      for (const [key, entity] of byArticle.get(id)) {
        let group = groups.get(key);
        if (!group) {
          group = {
            id: entity.id,
            ...(index.ranking && { identityKey: key }),
            ...(entity.unresolved ? { unresolved: true } : {}),
            title: kind === "authors" ? displayAuthorName(entity) : entity.name,
            count: 0,
            pageTurnUnits: 0,
            ...emptyCounts,
            articleIDs: new Set(),
          };
          groups.set(key, group);
        }
        group.articleIDs.add(id);
        if (seen.has(key)) continue;
        seen.add(key);

        if (!group.lastSeen || dateOf(row.timestamp) > dateOf(group.lastSeen))
          group.lastSeen = row.timestamp;
        countRankActivity(group, row);
      }
    }
  }
  return [...groups.values()]
    .map(({ articleIDs, ...group }) => ({
      ...group,
      articles: articleIDs.size,
      articleIDs: [...articleIDs],
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.articles - a.articles ||
        a.title.localeCompare(b.title),
    );
}
function libraryStats(relations, libraries = []) {
  const countEntities = createEntityCounter(relations);
  const groups = new Map(
    libraries.map((library) => [
      library.id,
      {
        ...library,
        articleIDs: new Set(),
      },
    ]),
  );
  for (const relation of relations) {
    const id = relation.libraryId ?? null;
    if (!groups.has(id))
      groups.set(id, {
        id,
        name: id === null ? "Unresolved library" : `Library ${id}`,
        type: "unavailable",
        available: false,
        articleIDs: new Set(),
      });
    const group = groups.get(id),
      article = articleKey(relation);
    if (article) group.articleIDs.add(article);
  }
  return [...groups.values()]
    .map(({ articleIDs, ...group }) => ({
      ...group,
      articles: articleIDs.size,
      ...countEntities(articleIDs),
    }))
    .sort(
      (a, b) =>
        (a.type === "user" ? -1 : 0) - (b.type === "user" ? -1 : 0) ||
        a.name.localeCompare(b.name, "en", {
          numeric: true,
          sensitivity: "base",
        }) ||
        String(a.id).localeCompare(String(b.id)),
    );
}
const serviceNames = new Map([
  ["zotracer", "ZoTracer MCP"],
  ["beaver", "Beaver"],
  ["54yyyu", "Zotero MCP · 54yyyu"],
  ["cookjohn", "Zotero MCP · cookjohn"],
  ["kujenga", "Zotero MCP · kujenga"],
  ["zotseek", "ZotSeek"],
]);
function serviceName(id) {
  return serviceNames.get(id) || "";
}
function activityClient(row) {
  if (actorOf(row) !== "ai") return "";
  const client = typeof row.client === "string" ? row.client.trim() : "";
  // A recorded call without a source must still be reachable from its slice.
  if (!client && (row.type === "mcp" || aiTypes.has(row.activityType)))
    return "unknown";
  // Only a local request may declare a separate agent. A signed client's
  // identity is authoritative. An unlabelled transport is not an agent.
  if (client === "local-api") return row.agent || "unknown";
  return client === "proxy" ? "unknown" : client;
}
function clientActivityCounts(rows) {
  const counts = new Map();
  for (const row of rows) {
    const client = activityClient(row);
    if (client) counts.set(client, (counts.get(client) || 0) + 1);
  }
  return new Map(
    [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b, "en")),
  );
}
function tagActivityCounts(rows) {
  const counts = new Map();
  for (const row of rows)
    for (const tag of tagNames(row))
      counts.set(tag, (counts.get(tag) || 0) + 1);
  return counts;
}
function tagChoices(tags, selected, query = "", counts = new Map()) {
  const needle = query.trim().toLocaleLowerCase();
  return [...new Set(tags)]
    .filter(
      (tag) => !selected.has(tag) && tag.toLocaleLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        (counts.get(b) || 0) - (counts.get(a) || 0) || a.localeCompare(b),
    );
}
function scopeActivities(rows, libraries, scope = "all", groupId = null) {
  const types = new Map(libraries.map((library) => [library.id, library.type]));
  return filterArticleTargets(rows, (row) => {
    const type = types.get(row.libraryId);
    if (scope === "personal") return type === "user";
    if (scope === "collaborative")
      return (
        type === "group" &&
        (groupId == null || String(row.libraryId) === String(groupId))
      );
    return type !== "feed";
  });
}
function collectionIndex(collections) {
  const index = new Map(
    collections.map((c) => [
      `${c.libraryId}:${c.id}`,
      { ...c, key: `${c.libraryId}:${c.id}` },
    ]),
  );
  for (const node of index.values()) {
    const chain = [],
      seen = new Set();
    let current = node;
    while (current && !seen.has(current.key)) {
      seen.add(current.key);
      chain.unshift(current.key);
      if (
        current.parentId == null ||
        current.parentId === false ||
        current.parentId === 0
      ) {
        current = null;
        break;
      }
      current = index.get(`${current.libraryId}:${current.parentId}`);
      if (!current) {
        chain.length = 0;
        break;
      }
    }
    node.chain = current ? [] : chain;
    node.path = [
      node.libraryName || `Library ${node.libraryId}`,
      ...node.chain.map((key) => index.get(key).name),
    ].join(" / ");
  }
  return index;
}
function collectionBreakdown(rows, relations, collections, parent = null) {
  const index = collectionIndex(collections),
    lookup = new Map(relations.map((r) => [articleKey(r), r])),
    groups = new Map();
  function add(id, row, article, seen) {
    let group = groups.get(id);
    if (!group) {
      const node = index.get(id),
        special = {
          unfiled: "Unfiled",
          other: "Other activity",
          unavailable: "Unavailable collections",
        };
      group = {
        id,
        name:
          node?.name ||
          (id.startsWith("direct:")
            ? "Directly in this collection"
            : special[id]),
        path:
          node?.path ||
          (id.startsWith("direct:")
            ? index.get(parent)?.path + " / Direct items"
            : special[id]),
        collectionId: node?.key || null,
        hasChildren: Boolean(
          node &&
            [...index.values()].some(
              (c) =>
                c.chain.length &&
                c.chain.includes(node.key) &&
                c.key !== node.key,
            ),
        ),
        total: 0,
        ...emptyCounts,
        articleKeys: new Set(),
        activityIDs: [],
      };
      groups.set(id, group);
    }
    if (article) group.articleKeys.add(article);
    if (seen.has(id)) return;
    seen.add(id);
    group.total++;
    countActivity(group, row);
    group.activityIDs.push(row.id);
  }
  for (const row of rows) {
    const seen = new Set();
    for (const target of articleTargets(row)) {
      const article = articleKey(target),
        relation = lookup.get(article);
      if (!article) {
        if (!parent) add("other", row, article, seen);
        continue;
      }
      if (!relation || !Array.isArray(relation.collectionIDs)) {
        if (!parent) add("unavailable", row, article, seen);
        continue;
      }
      if (!relation.collectionIDs.length) {
        if (!parent) add("unfiled", row, article, seen);
        continue;
      }
      const branches = new Set();
      let direct = false,
        descendant = false;
      for (const id of relation.collectionIDs) {
        const node = index.get(`${relation.libraryId}:${id}`);
        if (!node?.chain.length) {
          if (!parent) branches.add("unavailable");
          continue;
        }
        if (!parent) branches.add(node.chain[0]);
        else {
          const at = node.chain.indexOf(parent);
          if (at < 0) continue;
          if (at === node.chain.length - 1) direct = true;
          else {
            branches.add(node.chain[at + 1]);
            descendant = true;
          }
        }
      }
      if (parent && direct && !descendant) branches.add("direct:" + parent);
      for (const id of branches) add(id, row, article, seen);
    }
  }
  return [...groups.values()]
    .map(({ articleKeys, ...group }) => ({
      ...group,
      articles: articleKeys.size,
      articleIDs: [...articleKeys],
    }))
    .sort(
      (a, b) =>
        b.total - a.total ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}
const tierNames = ["Bronze", "Silver", "Gold", "Diamond"];
const milestoneDefinitions = [
  {
    id: "rhythm",
    title: "Research Rhythm",
    description: "Days with positive reading, annotation or note activity.",
    unit: "active days",
    icon: "calendar",
    art: "badges/rhythm.png",
    thresholds: [7, 30, 100, 365],
  },
  {
    id: "papers",
    title: "Paper Trail",
    description:
      "Distinct articles with positive reading, annotation or note activity.",
    unit: "articles",
    icon: "book",
    art: "badges/papers.png",
    thresholds: [10, 50, 200, 800],
  },
  {
    id: "return",
    title: "Return to Ideas",
    description: "Articles revisited on at least three distinct dates.",
    unit: "revisited articles",
    icon: "history",
    art: "badges/return.png",
    thresholds: [3, 15, 50, 150],
  },
  {
    id: "reading",
    title: "Close Reading",
    description: "Distinct articles where you created or updated annotations.",
    unit: "annotated articles",
    icon: "pen",
    art: "badges/reading.png",
    thresholds: [5, 25, 100, 300],
  },
  {
    id: "ink",
    title: "Thinking in Ink",
    description: "Distinct dates when you created or updated a note.",
    unit: "note days",
    icon: "note",
    art: "badges/ink.png",
    thresholds: [3, 15, 60, 180],
  },
  {
    id: "practice",
    title: "Steady Practice",
    description:
      "Calendar weeks with at least three active days. Weeks need not be consecutive.",
    unit: "active weeks",
    icon: "award",
    art: "badges/practice.png",
    thresholds: [2, 8, 26, 78],
  },
  {
    id: "publications",
    title: "In Print",
    description: "Works listed in your Zotero My Publications.",
    unit: "publications",
    icon: "award",
    art: "badges/publications.png",
    thresholds: [1, 3, 10, 25],
  },
  {
    id: "formats",
    title: "Across Forms",
    description: "Distinct work types listed in your Zotero My Publications.",
    unit: "work types",
    icon: "journal",
    art: "badges/formats.png",
    thresholds: [2, 3, 4, 6],
  },
  {
    id: "coauthors",
    title: "Co-Authors",
    description: "Distinct collaborators across your Zotero My Publications.",
    unit: "coauthors",
    icon: "people",
    art: "badges/coauthors.png",
    thresholds: [2, 6, 15, 35],
  },
];
const milestoneOrder = new Map(
  milestoneDefinitions.map((def, index) => [def.id, index]),
);
function sortMilestones(list, mode = "all") {
  const reachedTime = (badge) => {
    const time = +dateOf(badge?.levels?.[badge.tier - 1]?.reachedAt);
    return Number.isFinite(time) ? time : -Infinity;
  };
  return [...(list || [])].sort((a, b) => {
    if (mode === "next") {
      const aProgress = a?.tier === tierNames.length ? -1 : (a?.progress ?? 0);
      const bProgress = b?.tier === tierNames.length ? -1 : (b?.progress ?? 0);
      if (aProgress !== bProgress) return bProgress - aProgress;
    } else if (mode === "recent") {
      const aTime = reachedTime(a);
      const bTime = reachedTime(b);
      if (aTime !== bTime) return bTime - aTime;
    }
    // Default ordering also breaks ties and keeps undated badges predictable.
    const earnedDiff = (b?.tier > 0 ? 1 : 0) - (a?.tier > 0 ? 1 : 0);
    if (earnedDiff !== 0) return earnedDiff;
    const tierDiff = (b?.tier || 0) - (a?.tier || 0);
    if (tierDiff !== 0) return tierDiff;
    return (
      (milestoneOrder.get(a?.id) ?? 99) - (milestoneOrder.get(b?.id) ?? 99)
    );
  });
}
function isEngagedActivity(row, scope) {
  if (!row || isAuxiliary(row)) return false;
  if (scope === "personal" && row.attribution === "shared-unattributed")
    return false;
  if (actorOf(row) === "ai") return true;
  if (row.activityType === "import_reading")
    return scope !== "personal" || row.attribution === "personal";
  return (
    /^(select_tab|open_file|pageChange_file)$/.test(row.activityType) ||
    /^(add|modify|highlight|image|underline|note|text|ink)_annotation$/.test(
      row.activityType,
    ) ||
    /^(add|modify)_note$/.test(row.activityType)
  );
}

function positiveActivity(row) {
  return isEngagedActivity(row, "personal");
}
function weekKey(value) {
  const date = new Date(dateOf(value));
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return dayKey(date);
}
function normalizePublications(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const list = [];
  raw.forEach((pub, index) => {
    if (!pub || typeof pub !== "object") return;
    const dedupeKey =
      pub.id != null
        ? "id:" + pub.id
        : pub.key
          ? "key:" + pub.key
          : "idx:" + index;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    const rawTimestamp = pub.timestamp || pub.date || pub.dateAdded || "";
    const parsed = rawTimestamp ? dateOf(rawTimestamp) : null;
    const validTime = parsed && Number.isFinite(+parsed) ? +parsed : null;
    list.push({
      ...pub,
      timestamp: validTime !== null ? String(rawTimestamp) : null,
      _time: validTime,
    });
  });
  return list.sort((a, b) => {
    if (a._time !== null && b._time !== null && a._time !== b._time)
      return a._time - b._time;
    if (a._time !== null && b._time === null) return -1;
    if (a._time === null && b._time !== null) return 1;
    return String(a.id ?? a.key ?? "").localeCompare(
      String(b.id ?? b.key ?? ""),
    );
  });
}
function publicationCreatorKey(creator) {
  if (typeof creator === "string") {
    return creator
      .normalize("NFKC")
      .trim()
      .replace(/\s+/gu, " ")
      .replace(/([\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, "$1")
      .toLowerCase();
  }
  if (!creator || typeof creator !== "object") return "";
  const clean = (v) =>
    String(v || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/gu, " ");
  const first = clean(creator.firstName ?? creator.givenName);
  const last = clean(creator.lastName ?? creator.familyName);
  const han = /^[\p{Script=Han}]+$/u;
  let raw;
  if (first && last) {
    raw = han.test(first) && han.test(last) ? last + first : `${first} ${last}`;
  } else {
    raw = clean(creator.name || last || first);
  }
  return raw
    .replace(/([\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, "$1")
    .toLowerCase();
}
export function createMilestoneProgress() {
  return {
    days: new Set(),
    papers: new Set(),
    annotated: new Set(),
    noteDays: new Set(),
    returns: new Set(),
    weeks: new Set(),
    visits: new Map(),
    weekDays: new Map(),
  };
}

// An MCP call can arrive before ZoTracer has assigned an article ID.
// Keep its key stable when a later reader event extends the badge cache.
function milestoneArticleKey(row) {
  return row.articleKey && row.libraryId != null
    ? `${row.libraryId}:key:${row.articleKey}`
    : articleKey(row);
}

function milestones(rows, options = {}) {
  // Background checks need only distinct counts, not dates or evidence IDs.
  const tiersOnly = !!options.progress;
  const cutoff = +localCutoff(options.now ?? new Date());
  const ordered = (rows || []).filter(
    (row) => positiveActivity(row) && +dateOf(row.timestamp) <= cutoff,
  );
  if (!tiersOnly)
    ordered.sort((a, b) => dateOf(a.timestamp) - dateOf(b.timestamp));
  const pubs = normalizePublications(options?.publications).filter(
    (pub) => pub._time === null || pub._time <= cutoff,
  );
  const {
    days,
    papers,
    annotated,
    noteDays,
    returns,
    weeks,
    visits,
    weekDays,
  } = options.progress ?? createMilestoneProgress();
  const dates = Object.fromEntries(
    milestoneDefinitions.map((def) => [def.id, []]),
  );
  const pubTypes = new Set();
  const coauthorSet = new Set();
  const pubCreatorLists = pubs.map((pub) => {
    const seen = new Set();
    const keys = [];
    for (const creator of Array.isArray(pub.creators) ? pub.creators : []) {
      const key = publicationCreatorKey(creator);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    return keys;
  });
  const creatorFreq = new Map();
  const soloFreq = new Map();
  const firstOrder = new Map();
  pubCreatorLists.forEach((keys, pubIndex) => {
    if (keys.length === 1) {
      soloFreq.set(keys[0], (soloFreq.get(keys[0]) || 0) + 1);
    }
    keys.forEach((key, pos) => {
      creatorFreq.set(key, (creatorFreq.get(key) || 0) + 1);
      if (!firstOrder.has(key)) {
        firstOrder.set(key, pubIndex * 1000 + pos);
      }
    });
  });
  let selfKey = null;
  if (pubs.length >= 2 && creatorFreq.size) {
    let bestScore = null;
    for (const [key, count] of creatorFreq.entries()) {
      if (count < 2) continue;
      const solo = soloFreq.get(key) || 0;
      const order = firstOrder.get(key) ?? 999999;
      if (
        !bestScore ||
        count > bestScore.count ||
        (count === bestScore.count && solo > bestScore.solo) ||
        (count === bestScore.count &&
          solo === bestScore.solo &&
          order < bestScore.order)
      ) {
        bestScore = { key, count, solo, order };
      }
    }
    selfKey = bestScore?.key || null;
  }

  const defById = Object.fromEntries(
    milestoneDefinitions.map((def) => [def.id, def]),
  );
  pubs.forEach((pub, index) => {
    const count = index + 1;
    defById.publications?.thresholds.forEach((target, tierIdx) => {
      if (!dates.publications[tierIdx] && count >= target) {
        dates.publications[tierIdx] = pub.timestamp || null;
      }
    });
    const itemType = String(pub.itemType || "").trim();
    if (itemType) pubTypes.add(itemType);
    defById.formats?.thresholds.forEach((target, tierIdx) => {
      if (!dates.formats[tierIdx] && pubTypes.size >= target) {
        dates.formats[tierIdx] = pub.timestamp || null;
      }
    });
    const keys = pubCreatorLists[index] || [];
    if (keys.length >= 2) {
      const collaborators =
        selfKey && keys.includes(selfKey)
          ? keys.filter((k) => k !== selfKey)
          : keys.slice(1);
      for (const key of collaborators) coauthorSet.add(key);
    }
    defById.coauthors?.thresholds.forEach((target, tierIdx) => {
      if (!dates.coauthors[tierIdx] && coauthorSet.size >= target) {
        dates.coauthors[tierIdx] = pub.timestamp || null;
      }
    });
  });

  function metrics() {
    return {
      rhythm: days.size,
      papers: papers.size,
      return: returns.size,
      reading: annotated.size,
      ink: noteDays.size,
      practice: weeks.size,
      publications: pubs.length,
      formats: pubTypes.size,
      coauthors: coauthorSet.size,
    };
  }
  const publicationBadgeIds = new Set(["publications", "formats", "coauthors"]);
  for (const row of ordered) {
    const day = dayKey(row.timestamp),
      week = weekKey(row.timestamp);
    days.add(day);
    if (!weekDays.has(week)) weekDays.set(week, new Set());
    weekDays.get(week).add(day);
    if (weekDays.get(week).size >= 3) weeks.add(week);
    for (const target of articleTargets(row)) {
      const article = milestoneArticleKey(target);
      if (!article) continue;
      papers.add(article);
      if (!visits.has(article)) visits.set(article, new Set());
      visits.get(article).add(day);
      if (visits.get(article).size >= 3) returns.add(article);
      if (String(row.activityType).endsWith("_annotation"))
        annotated.add(article);
    }
    if (/^(add|modify)_note$/.test(row.activityType)) noteDays.add(day);
    if (tiersOnly) continue;
    const values = metrics();
    for (const def of milestoneDefinitions) {
      if (publicationBadgeIds.has(def.id)) continue;
      def.thresholds.forEach((target, index) => {
        if (!dates[def.id][index] && values[def.id] >= target)
          dates[def.id][index] = row.timestamp;
      });
    }
  }
  const values = metrics();
  return milestoneDefinitions.map((def) => {
    const metric = values[def.id],
      tier = def.thresholds.filter((target) => metric >= target).length;
    if (tiersOnly)
      return {
        id: def.id,
        tier,
        tierName: tier ? tierNames[tier - 1] : "Locked",
      };
    const target = def.thresholds[Math.min(tier, 3)];
    const evidence = publicationBadgeIds.has(def.id)
      ? []
      : ordered.filter((row) => {
          if (def.id === "papers")
            return articleTargets(row).some(milestoneArticleKey);
          if (def.id === "return")
            return articleTargets(row).some((article) =>
              returns.has(milestoneArticleKey(article)),
            );
          if (def.id === "reading")
            return (
              String(row.activityType).endsWith("_annotation") &&
              articleTargets(row).some(milestoneArticleKey)
            );
          if (def.id === "ink")
            return /^(add|modify)_note$/.test(row.activityType);
          if (def.id === "practice") return weeks.has(weekKey(row.timestamp));
          return true;
        });
    return {
      ...def,
      metric,
      tier,
      tierName: tier ? tierNames[tier - 1] : "Locked",
      unlocked: tier > 0,
      target,
      remaining: tier === 4 ? 0 : target - metric,
      nextTier: tier < 4 ? tierNames[tier] : null,
      progress: Math.min(1, metric / target),
      levels: def.thresholds.map((threshold, index) => ({
        name: tierNames[index],
        threshold,
        reachedAt: dates[def.id][index] || null,
      })),
      evidenceIDs: evidence.map((row) => row.id),
    };
  });
}
function periodRange(
  period,
  now = new Date(),
  from = "",
  to = "",
  anchor = now,
) {
  const start = new Date(anchor),
    end = new Date(anchor);
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);
  if (period === "week") {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    end.setTime(+start);
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);
  } else if (period === "rolling-week") {
    start.setTime(+now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    end.setTime(+now);
  } else if (period === "month") {
    start.setDate(1);
    end.setMonth(end.getMonth() + 1, 0);
  } else if (period === "year") {
    start.setMonth(0, 1);
    end.setMonth(11, 31);
  } else if (period === "all") {
    start.setTime(0);
    end.setTime(+now);
  } else if (period === "custom") {
    const a = dateOf(from + "T00:00:00"),
      b = dateOf(to + "T23:59:59.999");
    if (
      !Number.isFinite(+a) ||
      !Number.isFinite(+b) ||
      dayKey(a) !== from ||
      dayKey(b) !== to ||
      a > b
    )
      throw new Error("Choose a valid start and end date.");
    return { start: a, end: b };
  }
  return { start, end };
}
/**
 * Earliest timestamp the dashboard needs in memory for the current view.
 * The heatmap always covers 190 days, a selected period may reach further
 * back, and the Rankings view adds its own range. `0` means the whole
 * timeline is required (all-time periods and Milestones).
 */
function activityWindow(
  now = new Date(),
  { period, periodStart, rankingStart, allTime = false, heatDays = 190 } = {},
) {
  if (allTime) return 0;
  const heat = new Date(now);
  heat.setHours(0, 0, 0, 0);
  heat.setDate(heat.getDate() - heatDays);
  let start = +heat;
  if (Number.isFinite(periodStart))
    start = Math.min(
      start,
      +trendStart(periodStart, overviewTrendOptions(period)),
    );
  if (Number.isFinite(rankingStart)) start = Math.min(start, rankingStart);
  return Math.max(0, start);
}
function shiftPeriod(period, anchor, direction, now = new Date()) {
  const date = new Date(anchor);
  if (period === "month") {
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + direction);
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, last));
  } else if (period === "year") {
    const month = date.getMonth();
    const day = date.getDate();
    date.setDate(1);
    date.setFullYear(date.getFullYear() + direction);
    date.setMonth(month, 1);
    const last = new Date(date.getFullYear(), month + 1, 0).getDate();
    date.setDate(Math.min(day, last));
  } else date.setDate(date.getDate() + direction * (period === "week" ? 7 : 1));
  date.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return date > today ? today : date;
}
function milestoneEvidence(rows, milestone) {
  const badge = milestone.evidenceIDs
    ? milestone
    : milestones(rows).find((b) => b.id === milestone.id);
  const ids = new Set(badge?.evidenceIDs || []);
  return {
    evidence: rows.filter((row) => ids.has(row.id)),
    reached: badge?.tier ? badge.levels[badge.tier - 1].reachedAt : null,
  };
}
function sortRows(rows, key, direction = "descending") {
  const sign = direction === "ascending" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const x = a.row[key] ?? "",
        y = b.row[key] ?? "";
      const comparison =
        key === "lastSeen"
          ? (+dateOf(x) || 0) - (+dateOf(y) || 0)
          : typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y), "en", {
                numeric: true,
                sensitivity: "base",
              });
      return sign * comparison || a.index - b.index;
    })
    .map((entry) => entry.row);
}
function recommendedTrendUnit(period, range, rows = [], now = new Date()) {
  if (period === "today") return "hour";
  if (period === "week" || period === "month") return "day";
  if (period === "year") return "month";
  const days = daily(rows);
  const startRaw = dateOf(range?.start);
  if (+startRaw === 0 && !days.length) return "day";
  const start = new Date(
    +startRaw === 0 ? +dateOf(days.at(-1).date) : +startRaw,
  );
  const end = new Date(Math.min(+dateOf(range?.end), +now));
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  const spanDays = Math.max(1, Math.round((end - start) / 86400000) + 1);
  if (spanDays <= 1) return "hour";
  if (spanDays <= 62) return "day";
  if (spanDays <= 210) return "week";
  return "month";
}
// The overview loads the default comparison even before its chart is drawn.
// Switching units in the expanded chart only compares matching calendar units.
function overviewTrendOptions(period, unit) {
  if (period === "week" && (!unit || unit === "day"))
    return { fullPeriod: true, contextDays: 21 };
  if (period === "year" && (!unit || unit === "month"))
    return { fullPeriod: true, contextMonths: 12 };
  return { fullPeriod: period === "month" && unit === "day" };
}
function trendStart(selectedStart, { contextDays, contextMonths }) {
  const start = new Date(selectedStart);
  if (contextDays > 0) start.setDate(start.getDate() - contextDays);
  if (contextMonths > 0) start.setMonth(start.getMonth() - contextMonths, 1);
  return start;
}
function trendBuckets(rows, range, unit = "day", options = {}) {
  rows = researchRows(rows);
  const { fullPeriod = false } = options;
  const now = localCutoff(options.now);
  if (!rows.length && +dateOf(range.start) === 0) return [];
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);
  if (unit === "hour") {
    const startDate = new Date(
      +dateOf(range.start) === 0 && rows.length
        ? +dateOf(rows[0].timestamp)
        : +dateOf(range.start),
    );
    if (!Number.isFinite(startDate.getTime())) return [];
    const day = dayKey(startDate),
      isToday = day === dayKey(now),
      isFutureDay = startDate > todayEnd,
      currentHour = now.getHours(),
      pad = (n) => String(n).padStart(2, "0");
    const buckets = Array.from({ length: 24 }, (_, hour) => ({
      date: `${day} ${pad(hour)}:00`,
      start: `${pad(hour)}:00`,
      end: `${pad(hour)}:59`,
      axisLabel: `${pad(hour)}:00`,
      focusStart: day,
      focusEnd: day,
      future: isFutureDay || (isToday && hour > currentHour),
      total: 0,
      ...emptyCounts,
    }));
    for (const row of rows) {
      const d = dateOf(row.timestamp);
      if (!Number.isFinite(d.getTime()) || d > now || dayKey(d) !== day)
        continue;
      const bucket = buckets[d.getHours()];
      bucket.total++;
      countActivity(bucket, row);
    }
    return buckets;
  }
  // Comparison rows bypass the period filter. Keep future slots on the axis
  // without counting future events, including those later today.
  const days = daily(rows.filter((row) => dateOf(row.timestamp) <= now)),
    groups = new Map();
  const selectedStart = new Date(
    +dateOf(range.start) === 0 && days.length
      ? +dateOf(days.at(-1).date)
      : +dateOf(range.start),
  );
  selectedStart.setHours(0, 0, 0, 0);
  const start = trendStart(selectedStart, options);
  const rangeEnd = dateOf(range.end);
  const end = new Date(fullPeriod ? +rangeEnd : Math.min(+rangeEnd, +now));
  const lookup = new Map(days.map((day) => [day.date, day]));
  for (
    const date = new Date(start);
    date <= end;
    date.setDate(date.getDate() + 1)
  ) {
    const first = new Date(date);
    if (unit === "month") first.setDate(1);
    if (unit === "week")
      first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
    const key = dayKey(first),
      dayStr = dayKey(date),
      source = lookup.get(dayStr),
      isFuture = date > todayEnd,
      isContext = date < selectedStart;
    const group = groups.get(key) || {
      date: key,
      start: dayStr,
      end: dayStr,
      future: isFuture,
      context: isContext,
      total: 0,
      ...emptyCounts,
    };
    group.end = dayStr;
    if (!isFuture) group.future = false;
    if (!isContext) group.context = false;
    if (source) {
      group.total += source.total;
      addCounts(group, source);
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}
const ENTITIES = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};
// A stored note can be cut inside a tag, e.g. a leading Zotero citation
// <div data-citation-items="…"> truncated before its ">". Requiring a
// tag-like start drops such leftovers without eating a stray "<" in text.
function stripTags(html) {
  return String(html || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[^]*?-->/g, " ")
    .replace(/<[a-z!/][^>]*>?/gi, " ");
}
function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, key) => {
    if (key[0] !== "#") return ENTITIES[key.toLowerCase()] ?? all;
    const n =
      key[1].toLowerCase() === "x"
        ? parseInt(key.slice(2), 16)
        : parseInt(key.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
      ? String.fromCodePoint(n)
      : " ";
  });
}
function excerpt(html, limit = 150) {
  return decodeEntities(stripTags(html))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

const api = {
  serviceName,
  groupActivities,
  scopeActivities,
  activityClient,
  clientActivityCounts,
  tagChoices,
  tagActivityCounts,
  libraryStats,
  collectionIndex,
  collectionBreakdown,
  tierNames,
  sortMilestones,
  isEngagedActivity,
  positiveActivity,
  shiftPeriod,
  milestoneEvidence,
  sortRows,
  recommendedTrendUnit,
  overviewTrendOptions,
  trendBuckets,
  READING_SESSION_GAP_MS,
  categoryDefinitions,
  aiCategoryDefinitions,
  isAuxiliary,
  researchRows,
  categoriesFor,
  filterActor,
  dateOf,
  localCutoff,
  dayKey,
  articleKey,
  articleTargets,
  filterArticleTargets,
  category,
  tagNames,
  filterActivities,
  rankArticles,
  effectiveRows,
  summarize,
  daily,
  createEntityCounter,
  countRankedEntities,
  topActivityCoverage,
  rankEntities,
  milestones,
  periodRange,
  activityWindow,
  excerpt,
};
export {
  serviceName,
  groupActivities,
  scopeActivities,
  activityClient,
  clientActivityCounts,
  tagChoices,
  tagActivityCounts,
  libraryStats,
  collectionIndex,
  collectionBreakdown,
  tierNames,
  sortMilestones,
  isEngagedActivity,
  positiveActivity,
  shiftPeriod,
  milestoneEvidence,
  sortRows,
  recommendedTrendUnit,
  overviewTrendOptions,
  trendBuckets,
  categoryDefinitions,
  aiCategoryDefinitions,
  isAuxiliary,
  researchRows,
  categoriesFor,
  filterActor,
  dateOf,
  localCutoff,
  dayKey,
  articleKey,
  articleTargets,
  filterArticleTargets,
  category,
  tagNames,
  filterActivities,
  rankArticles,
  effectiveRows,
  summarize,
  daily,
  createEntityCounter,
  countRankedEntities,
  topActivityCoverage,
  rankEntities,
  milestones,
  periodRange,
  activityWindow,
  excerpt,
};
export default api;
