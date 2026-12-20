// Pure dashboard logic, bundled as an ES module and also published as a
// global for the classic scripts that still resolve it that way.
function normalizeText(value) {
  const entities = {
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
  return String(value || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[^]*?-->/g, " ")
    .replace(/<[a-z!/][^>]*>?/gi, " ")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, key) => {
      if (key[0] !== "#") return entities[key.toLowerCase()] ?? all;
      const n =
        key[1].toLowerCase() === "x"
          ? parseInt(key.slice(2), 16)
          : parseInt(key.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}
function tags(value) {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = [];
    }
  }
  return Array.isArray(value)
    ? value
        .map((t) => (typeof t === "string" ? t : t.tag))
        .filter((t) => typeof t === "string" && t.trim())
        .map((t) => t.trim())
    : [];
}
function newestFirst(a, b) {
  return (
    String(b.timestamp || "").localeCompare(String(a.timestamp || "")) ||
    Number(b.id) - Number(a.id)
  );
}
function buildEvidence(rows, { source = "personal" } = {}) {
  const seen = new Set(),
    result = [];
  for (const r of [...(rows || [])].sort(newestFirst)) {
    const kind = r.itemType === "note" || r.noteKey ? "note" : "annotation";
    const text = (
      kind === "note"
        ? normalizeText(r.noteText)
        : [r.annotationText, r.annotationComment]
            .filter(Boolean)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim()
    ).slice(0, 2000);
    const key = r.noteKey || r.annotationKey;
    const libraryID = Number(r.libraryId ?? r.libraryID);
    if (
      !text ||
      !key ||
      !Number.isInteger(libraryID) ||
      libraryID <= 0 ||
      (source !== "collaborative" &&
        r.attribution &&
        r.attribution !== "personal")
    )
      continue;
    const articleKey = r.articleKey || key;
    // Keep earlier text for context and Wander. Separate annotations can
    // quote the same passage, so text alone cannot identify a fragment.
    const identity = libraryID + ":" + kind + ":" + key + ":" + text;
    if (seen.has(identity)) continue;
    seen.add(identity);
    result.push({
      id: String(r.id),
      articleKey,
      title: r.articleTitle || r.subjectTitle || "",
      text,
      ...(kind === "annotation" && r.annotationTitle
        ? {
            annotationTitle: r.annotationTitle,
            annotationAIComment: r.annotationAIComment || "",
          }
        : {}),
      comment: kind === "annotation" ? normalizeText(r.annotationComment) : "",
      timestamp: String(r.timestamp || ""),
      tags: [...new Set([...tags(r.subjectTags), ...tags(r.annotationTags)])],
      kind,
      evidenceType: kind,
      sourceType: source === "collaborative" ? "collaborative" : "personal",
      attribution:
        source === "collaborative" ? "shared-unattributed" : "personal",
      key,
      libraryID,
      articleId: r.articleId || undefined,
      attachmentId: r.attachmentId || undefined,
      attachmentKey: r.attachmentKey || undefined,
      annotationId:
        kind === "annotation" ? r.annotationId || undefined : undefined,
      annotationKey:
        kind === "annotation" ? r.annotationKey || key || undefined : undefined,
      itemID: r.articleId || r.noteId || r.annotationId,
    });
  }
  return result;
}
// MIN(activities.timestamp) uses local wall time. Preserve offsets on external
// timestamps and keep unknown dates empty.
function recordedTimestamp(value) {
  if (value == null || value === "") return "";
  let input = value;
  if (typeof value === "string") {
    input = value.trim();
    input = input
      .replace(/^(\d{4}-\d{2}-\d{2})$/, "$1T00:00:00")
      .replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T");
  }
  const date = new Date(input);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}
function buildSubscriptionEvidence(data, { sourceId } = {}) {
  const sources = new Map(
    [...(data.archivedSources || []), ...(data.sources || [])].map((s) => [
      String(s.id),
      s.name,
    ]),
  );
  const seen = new Set();
  const articles = (data.articles || [])
    .map((article) => ({
      article,
      timestamp: recordedTimestamp(article.firstSeenAt),
    }))
    .sort(
      (a, b) =>
        b.timestamp.localeCompare(a.timestamp) ||
        Number(b.article.id) - Number(a.article.id),
    );
  const result = [];
  for (const { article: a, timestamp } of articles) {
    const title = String(a.title || "").trim();
    const sourceIds = [...new Set(a.sourceIds || [])];
    if (
      !title ||
      a.id == null ||
      seen.has(String(a.id)) ||
      (sourceId != null &&
        sourceId !== "" &&
        !sourceIds.some((id) => String(id) === String(sourceId)))
    )
      continue;
    seen.add(String(a.id));
    const sourceNames = [
      ...new Set(
        sourceIds.map((id) => sources.get(String(id))).filter(Boolean),
      ),
    ];
    const id = "rss:" + a.id;
    result.push({
      id,
      articleKey: id,
      key: id,
      title,
      text: title,
      timestamp,
      tags: sourceNames,
      kind: "article",
      evidenceType: "title-only",
      sourceType: "subscriptions",
      attribution: "source",
      libraryID: a.libraryId,
      articleId: a.localItemId,
      itemID: a.localItemId,
      sourceIds,
      sourceNames,
      publicationDate: a.publicationDate || "",
      authors: a.authors || "",
      journal: a.journal || "",
      url: a.url || "",
      doi: a.doi || "",
    });
    if (result.length === 2000) break;
  }
  return result;
}
function dailyPicks(evidence, now = new Date(), limit = 5) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const older = evidence.filter(
    (e) => new Date(e.timestamp).getTime() < day.getTime() - 7 * 86400000,
  );
  const groups = new Map();
  for (const e of older.length ? older : evidence) {
    const key = e.libraryID + ":" + e.articleKey;
    if (!groups.has(key))
      groups.set(key, {
        articleKey: e.articleKey,
        title: e.title,
        tags: [],
        evidence: [],
        reason: older.length
          ? "older-" + e.kind
          : e.kind === "article"
            ? "recorded-article"
            : "recorded-thought",
      });
    const g = groups.get(key);
    g.evidence.push(e);
    g.tags = [...new Set([...g.tags, ...e.tags])];
  }
  const seed = day.getFullYear() + "-" + day.getMonth() + "-" + day.getDate();
  const rank = (g) => {
    let h = 2166136261;
    for (const c of seed + g.evidence[0].libraryID + g.articleKey)
      h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  return [...groups.values()]
    .sort(
      (a, b) => rank(a) - rank(b) || a.articleKey.localeCompare(b.articleKey),
    )
    .slice(0, Math.max(0, limit));
}
const REVIEW_WEIGHT = {
  comment: 3,
  annotation: 2,
  note: 2,
  day: 1,
  recency: 2,
};
const REVIEW_MAX_DAYS = 7;
const DAY_MS = 86400000;

function evidenceTime(value) {
  const text = String(value || "");
  const local = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(
    text,
  );
  if (local)
    return +new Date(
      +local[1],
      +local[2] - 1,
      +local[3],
      +local[4],
      +local[5],
      +local[6],
    );
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : NaN;
}

function evidenceDay(value) {
  return String(value || "").slice(0, 10);
}

function reviewWhy(reason) {
  if (!reason) return "";
  if (reason.kind === "comment") return "discovery-why-comment";
  if (reason.kind === "notes") return "discovery-why-notes";
  if (reason.kind === "article") return "discovery-why-article";
  return "discovery-why-annotations";
}

function reviewReason(group, nowMs = Date.now()) {
  const latest = evidenceTime(group.latest);
  const lastDays =
    Number.isFinite(latest) && nowMs > latest
      ? Math.max(1, Math.round((nowMs - latest) / DAY_MS))
      : 1;
  const comments = group.evidence.filter((e) => e.comment).length;
  const annotations = group.evidence.filter(
    (e) => e.kind === "annotation",
  ).length;
  const notes = group.evidence.filter((e) => e.kind === "note").length;
  const kind = comments
    ? "comment"
    : annotations >= notes
      ? "annotations"
      : "notes";
  const countedKind = kind === "notes" ? "note" : "annotation";
  const days = new Set(
    group.evidence
      .filter((e) => e.kind === countedKind)
      .map((e) => evidenceDay(e.timestamp)),
  ).size;
  return {
    kind,
    comments,
    annotations,
    notes,
    days: Math.max(1, days),
    lastDays,
  };
}

function reviewScore(reason, evidence, latest, from, to) {
  const recency =
    Number.isFinite(latest) && to > from
      ? Math.min(1, Math.max(0, (latest - from) / (to - from)))
      : 0;
  // Ranking still rewards all return days, even when the explanation names
  // only the more frequent type of evidence.
  const days = new Set(evidence.map((e) => evidenceDay(e.timestamp))).size;
  return (
    reason.comments * REVIEW_WEIGHT.comment +
    reason.annotations * REVIEW_WEIGHT.annotation +
    reason.notes * REVIEW_WEIGHT.note +
    Math.min(days, REVIEW_MAX_DAYS) * REVIEW_WEIGHT.day +
    recency * REVIEW_WEIGHT.recency
  );
}

function groupReviewEvidence(
  evidence,
  now,
  { includeAllDates = false, from, to, related } = {},
) {
  const nowMs = +now;
  from ??= nowMs - 365 * DAY_MS;
  to ??= nowMs - 90 * DAY_MS;
  const groups = new Map();
  for (const e of evidence || []) {
    if (
      !e?.articleKey ||
      e.kind === "article" ||
      e.evidenceType === "title-only"
    )
      continue;
    const at = evidenceTime(e.timestamp);
    if (
      (!Number.isFinite(at) && !(includeAllDates && !e.timestamp)) ||
      (!includeAllDates && (at < from || at > to))
    )
      continue;
    const key = String(e.libraryID) + ":" + e.articleKey;
    let group = groups.get(key);
    if (!group) {
      group = {
        articleKey: e.articleKey,
        title: e.title || "",
        tags: [],
        evidence: [],
        latest: "",
      };
      groups.set(key, group);
    }
    group.evidence.push(e);
    group.tags = [...new Set([...group.tags, ...(e.tags || [])])];
    if (!group.title && e.title) group.title = e.title;
    if (String(e.timestamp) > group.latest) group.latest = String(e.timestamp);
  }
  return [...groups.values()]
    .map((group) => {
      // Keep the full context, but let just the latest eligible version of
      // each item contribute to the recommendation and its counts.
      const seen = new Set();
      const items = group.evidence.sort(newestFirst).filter((e) => {
        const key = e.kind + ":" + (e.key || e.id);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const reason = reviewReason(
        { latest: group.latest, evidence: items },
        nowMs,
      );
      const featuredKind = reason.kind === "notes" ? "note" : "annotation";
      const featured =
        items.find((e) => e.comment) ||
        items.find((e) => e.kind === featuredKind) ||
        items[0];
      const latest = evidenceTime(group.latest);
      return {
        ...group,
        evidence: [featured, ...group.evidence.filter((e) => e !== featured)],
        reason,
        score:
          reviewScore(reason, items, latest, from, to) +
          (related?.has(group.articleKey) ? 4 : 0),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(b.latest).localeCompare(String(a.latest)) ||
        String(a.articleKey).localeCompare(String(b.articleKey)),
    );
}

/**
 * Rank old notes and annotations with the same signals as inbox reviews.
 * Direct links can include dates outside the daily suggestions window.
 * Article-only subscription leads are deliberately excluded.
 */
function reviewPicks(evidence, now = new Date(), limit = 5, options) {
  return groupReviewEvidence(evidence, now, options).slice(
    0,
    Math.max(0, limit),
  );
}

/** Article-only subscription/saved leads, kept outside the review ranking. */
function leadPicks(evidence, limit = 4) {
  const groups = new Map();
  for (const e of evidence || []) {
    if (!e?.articleKey) continue;
    if (e.kind !== "article" && e.evidenceType !== "title-only") continue;
    const key = String(e.libraryID) + ":" + e.articleKey;
    let group = groups.get(key);
    if (!group) {
      group = {
        articleKey: e.articleKey,
        title: e.title || "",
        tags: [],
        evidence: [e],
        latest: String(e.timestamp || ""),
        reason: {
          kind: "article",
          comments: 0,
          annotations: 0,
          notes: 0,
          days: 1,
        },
      };
      groups.set(key, group);
    } else {
      group.evidence.push(e);
      group.tags = [...new Set([...group.tags, ...(e.tags || [])])];
      if (!group.title && e.title) group.title = e.title;
      if (String(e.timestamp) > group.latest)
        group.latest = String(e.timestamp);
    }
  }
  return [...groups.values()]
    .sort((a, b) => String(b.latest).localeCompare(String(a.latest)))
    .slice(0, Math.max(0, limit));
}

function wanderPool(evidence, tag = "") {
  return evidence.filter((e) => !tag || e.tags.includes(tag));
}
function nextWander(pool, currentID, random = Math.random) {
  const options =
    pool.length > 1 ? pool.filter((e) => e.id !== String(currentID)) : pool;
  return options.length
    ? options[
        Math.min(
          options.length - 1,
          Math.max(0, Math.floor(random() * options.length)),
        )
      ]
    : null;
}

const api = {
  normalizeText,
  buildEvidence,
  buildSubscriptionEvidence,
  dailyPicks,
  reviewPicks,
  leadPicks,
  reviewWhy,
  wanderPool,
  nextWander,
};
export {
  normalizeText,
  buildEvidence,
  buildSubscriptionEvidence,
  dailyPicks,
  reviewPicks,
  leadPicks,
  reviewWhy,
  wanderPool,
  nextWander,
};
export default api;
