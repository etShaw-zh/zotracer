/* global module */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ZoTracerDiscoveryModel = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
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
  function buildEvidence(rows, { source = "personal" } = {}) {
    const seen = new Set(),
      result = [];
    for (const r of [...(rows || [])].sort(
      (a, b) =>
        String(b.timestamp).localeCompare(String(a.timestamp)) ||
        Number(b.id) - Number(a.id),
    )) {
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
      const identity =
        libraryID +
        ":" +
        (r.articleKey ? "article:" : "standalone:") +
        articleKey +
        ":" +
        text;
      if (seen.has(identity)) continue;
      seen.add(identity);
      result.push({
        id: String(r.id),
        articleKey,
        title: r.articleTitle || r.subjectTitle || "",
        text,
        timestamp: String(r.timestamp),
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
          kind === "annotation"
            ? r.annotationKey || key || undefined
            : undefined,
        itemID: r.articleId || r.noteId || r.annotationId,
      });
    }
    return result;
  }
  // Recorded activity time is independent of publication date. SQL timestamps
  // are UTC; unknown times remain empty so callers can exclude them by period.
  function recordedTimestamp(value) {
    if (value == null || value === "") return "";
    let input = value;
    if (typeof value === "string") {
      input = value.trim();
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(input))
        input = input.replace(" ", "T") + "Z";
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
  return {
    normalizeText,
    buildEvidence,
    buildSubscriptionEvidence,
    dailyPicks,
    wanderPool,
    nextWander,
  };
});
