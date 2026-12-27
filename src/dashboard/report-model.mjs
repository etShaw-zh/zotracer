import defaultModel, { entityIndex } from "./model.mjs";
import { heatmapLabels, heatmapLevel } from "./heatmap.mjs";
import { trendAxis } from "./overview.mjs";
import { annualInsights } from "./recap-insights.mjs";
import {
  historyLabel,
  historyMetrics,
  historyMilestone,
} from "./recap-history.mjs";

// Pure dashboard logic, bundled as an ES module.
const PERIOD_KINDS = ["month", "year"];

function resolveModel(explicit) {
  return explicit || defaultModel;
}

function normalizeKind(kind) {
  return PERIOD_KINDS.includes(kind) ? kind : "month";
}

function utcDayNumber(date) {
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000,
  );
}

function inclusiveDays(start, end) {
  if (+end < +start) return 0;
  return utcDayNumber(end) - utcDayNumber(start) + 1;
}

function addDaysEnd(start, offsetDays) {
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + offsetDays,
    23,
    59,
    59,
    999,
  );
  return end;
}

function reportRange(kind, anchor, now = new Date(), modelInput) {
  const model = resolveModel(modelInput);
  const resolvedKind = normalizeKind(kind);
  const refAnchor = anchor ? model.dateOf(anchor) : new Date(now);
  const validAnchor = Number.isFinite(+refAnchor) ? refAnchor : new Date(now);
  const { start, end } = model.periodRange(
    resolvedKind,
    now,
    "",
    "",
    validAnchor,
  );
  const cutoff = model.localCutoff(now);
  const isCurrent = start <= cutoff && end >= cutoff;
  const effectiveEnd = new Date(Math.min(+end, +cutoff));
  const totalDays = inclusiveDays(start, end);
  const elapsedDays = inclusiveDays(start, effectiveEnd);
  return {
    kind: resolvedKind,
    start,
    end,
    effectiveEnd,
    isCurrent,
    totalDays,
    elapsedDays,
  };
}

function previousComparisonRange(kind, range) {
  const resolvedKind = normalizeKind(kind);
  const start = range.start;
  let prevStart;
  let prevFullEnd;
  if (resolvedKind === "year") {
    const prevYear = start.getFullYear() - 1;
    prevStart = new Date(prevYear, 0, 1, 0, 0, 0, 0);
    prevFullEnd = new Date(prevYear, 11, 31, 23, 59, 59, 999);
  } else {
    prevStart = new Date(
      start.getFullYear(),
      start.getMonth() - 1,
      1,
      0,
      0,
      0,
      0,
    );
    prevFullEnd = new Date(
      start.getFullYear(),
      start.getMonth(),
      0,
      23,
      59,
      59,
      999,
    );
  }
  const equalElapsed = Boolean(range.isCurrent);
  const end = equalElapsed
    ? new Date(
        Math.min(
          +prevFullEnd,
          +addDaysEnd(prevStart, Math.max(0, range.elapsedDays - 1)),
        ),
      )
    : new Date(prevFullEnd);
  return {
    start: prevStart,
    end,
    fullStart: prevStart,
    fullEnd: prevFullEnd,
    equalElapsed,
  };
}

const { isEngagedActivity } = defaultModel;

// The collection explains these same cutoffs in award priority order.
export const medalThresholds = Object.freeze({
  activeDays: 3,
  deepDays: 7,
  returnArticles: 3,
  returnDays: 3,
  months: 9,
  annotations: 20,
  curator: 100,
  collector: 300,
  articles: 10,
  minimum: 5,
  journals: 5,
  authors: 20,
});

export function revisitThreshold(kind) {
  return kind === "year" ? medalThresholds.returnDays : 2;
}

// Shared by the lightweight covers and full reports. Activity includes edits,
// but a creation is attributed to one identifiable library item only once.
function createEngagementStats(kind) {
  return {
    datesOnly: kind === "history",
    hasBackfill: false,
    days: new Set(),
    visits: new Map(),
    annotations: new Map(),
    notes: new Map(),
    added: new Map(),
    library: kind === "year" && {
      curationDays: new Set(),
      attachments: new Map(),
      curated: new Set(),
      tagged: new Set(),
      filed: new Set(),
      updated: new Set(),
    },
  };
}

function recordVisit(visits, key, day) {
  if (!visits.has(key)) visits.set(key, new Set());
  visits.get(key).add(day);
}

function recordEngagement(stats, row, key, day) {
  if (row.origin === "zotero-date-added") stats.hasBackfill = true;
  stats.days.add(day);
  if (key) recordVisit(stats.visits, key, day);
  if (row.event && row.event !== "add") return;
  const annotation =
    /^(add|highlight|image|underline|note|text|ink)_annotation$/.test(
      row.activityType,
    );
  if (!annotation && row.activityType !== "add_note") return;
  const keyValue = annotation ? row.annotationKey : row.noteKey;
  const id = annotation ? row.annotationId : row.noteId;
  if (!keyValue && id == null) return;
  const subject = `${row.libraryId ?? "legacy"}:${keyValue || "id:" + id}`;
  const items = annotation ? stats.annotations : stats.notes;
  // Earlier years need only the first local day, never a row with excerpts.
  if (stats.datesOnly) return recordAddition(items, subject, day);
  const seen = items.get(subject);
  if (!seen || row.timestamp < seen.timestamp) items.set(subject, row);
}

function recordAddition(items, key, day) {
  const first = items.get(key);
  if (!first || day < first) items.set(key, day);
}

// Child items carry their parent's article key too. Only an explicit creation
// of an identifiable attachment counts, never a file open or an inferred PDF.
function recordLibrary(stats, row, key, day, scope) {
  if (scope === "personal" && row.attribution === "shared-unattributed") return;
  const { activityType, itemType, attachmentKey, attachmentId } = row;
  if (["annotation", "note", "feedItem"].includes(itemType)) return;
  if (["delete", "trash", "restore"].includes(row.event)) return;
  const { library } = stats;
  const hasAttachment = attachmentKey || attachmentId != null;
  if (
    itemType === "attachment" ||
    activityType === "attachment_created" ||
    (!itemType && hasAttachment)
  ) {
    if (
      library &&
      hasAttachment &&
      (activityType === "add_item" || activityType === "attachment_created")
    ) {
      const subject = `${row.libraryId ?? "legacy"}:${attachmentKey || "id:" + attachmentId}`;
      recordAddition(library.attachments, subject, day);
    }
    return;
  }
  if (!key) return;
  if (activityType === "add_item") {
    if (row.origin === "zotero-date-added") stats.hasBackfill = true;
    return recordAddition(stats.added, key, day);
  }
  if (!library) return;
  // Tag and collection membership changes can have an original add/remove
  // event. Count the affected papers, not the number of changed memberships.
  if (activityType === "modify_tags") library.tagged.add(key);
  else if (activityType === "modify_collections") library.filed.add(key);
  else if (activityType === "modify_item") library.updated.add(key);
  else return;
  library.curated.add(key);
  library.curationDays.add(day);
}

function libraryDays({ added, library }) {
  const days = new Set(library.curationDays);
  for (const day of added.values()) days.add(day);
  for (const day of library.attachments.values()) days.add(day);
  return days.size;
}

function annualLibraryStory({ added, visits, library }) {
  let engaged = 0;
  for (const [key, first] of added) {
    for (const day of visits.get(key) || []) {
      if (day < first) continue;
      engaged++;
      break;
    }
  }
  const attachments = library.attachments.size;
  const articles = library.curated.size;
  return {
    libraryGrowth:
      added.size || attachments
        ? { added: added.size, attachments, engaged }
        : null,
    curation: articles
      ? {
          articles,
          tagged: library.tagged.size,
          filed: library.filed.size,
          updated: library.updated.size,
        }
      : null,
  };
}

function summarizeEngagement(stats, kind, scope, breadth) {
  let revisitedArticles = 0;
  let maxDays = 0;
  for (const days of stats.visits.values()) {
    if (days.size >= revisitThreshold(kind)) revisitedArticles++;
    maxDays = Math.max(maxDays, days.size);
  }
  const activeMonths = new Set(Array.from(stats.days, (day) => day.slice(0, 7)))
    .size;
  const activeDays = stats.days.size;
  const annotations = stats.annotations.size;
  const articles = stats.visits.size;
  const { library, added } = stats;
  // Give a single, reproducible distinction, paired with its actual evidence.
  // A batch import on one day should never be enough to characterize a year.
  let identity = null;
  const limits = medalThresholds;
  if (
    kind === "year" &&
    scope === "personal" &&
    activeDays >= limits.activeDays
  ) {
    if (maxDays >= limits.deepDays) identity = { id: "deep", count: maxDays };
    else if (revisitedArticles >= limits.returnArticles)
      identity = { id: "return", count: revisitedArticles };
    else if (activeMonths >= limits.months)
      identity = { id: "steady", count: activeMonths };
    else if (annotations >= limits.annotations)
      identity = { id: "ink", count: annotations };
    else if (library.curated.size >= limits.curator)
      identity = { id: "curator", count: library.curated.size };
    else if (added.size >= limits.collector)
      identity = { id: "collector", count: added.size };
    else if (articles >= limits.minimum) {
      // A large author list on one paper cannot earn the medal on its own.
      // Keep the original ten-paper route even if metadata is incomplete.
      const counts = breadth(stats.visits.keys());
      const dimension =
        counts.journals >= limits.journals
          ? "journals"
          : counts.authors >= limits.authors
            ? "authors"
            : null;
      if (dimension)
        identity = {
          id: "explorer",
          dimension,
          count: counts[dimension],
          articles,
        };
      else if (articles >= limits.articles)
        identity = { id: "explorer", count: articles };
    }
  }
  return {
    activeDays,
    ...(library && { libraryDays: libraryDays(stats) }),
    activeMonths,
    articles,
    annotations,
    notes: stats.notes.size,
    revisitedArticles,
    identity,
  };
}

function computeMetrics(model, rows, kind, scope, relations, updates = []) {
  const summary = model.summarize(rows);
  const stats = createEngagementStats(kind);
  const engagedRows = [];
  let charteroSeconds = 0;

  for (const row of rows) {
    const key = model.articleKey(row);
    const day = model.dayKey(row.timestamp);
    if (!isEngagedActivity(row, scope)) {
      recordLibrary(stats, row, key, day, scope);
      continue;
    }
    if (row.activityType === "import_reading") {
      const sec = Number(row.readingSeconds);
      if (Number.isFinite(sec) && sec > 0) charteroSeconds += sec;
    }
    engagedRows.push(row);
    recordEngagement(stats, row, key, day);
  }
  for (const row of updates)
    recordLibrary(stats, row, model.articleKey(row), row.timestamp, scope);

  // Only the current period needs rankings. Count all groups before limiting
  // the lists shown in the details to the top five.
  const index = relations && entityIndex(relations);
  const authors = relations
    ? model.rankEntities(engagedRows, relations, "authors", index)
    : [];
  const journals = relations
    ? model.rankEntities(engagedRows, relations, "journals", index)
    : [];
  const breadth = {
    authors: authors.length,
    journals: model.countRankedEntities(journals),
  };
  const { identity, activeMonths, ...engagement } = summarizeEngagement(
    stats,
    kind,
    scope,
    () => breadth,
  );
  return {
    stats,
    engagedRows,
    index,
    authors,
    journals,
    identity,
    activeMonths,
    metrics: {
      ...engagement,
      ...(relations && breadth),
      total: summary.total,
      recordedDays: summary.activeDays,
      engagedTotal: engagedRows.length,
      reading: summary.reading,
      library: summary.categories.find((c) => c.id === "library")?.count || 0,
      positiveArticles: engagement.articles,
      addedArticles: stats.added.size,
      charteroSeconds,
      categories: summary.categories,
    },
  };
}

function makeDelta(current, previous) {
  const delta = current - previous;
  const pct = previous > 0 ? Math.round((delta / previous) * 100) : null;
  return { current, previous, delta, pct };
}

function buildYearHeatmap(model, rows, year, now = new Date()) {
  // Match full-period trends, including their cutoff for events later today.
  const cutoff = model.localCutoff(now);
  const visible = rows.filter((row) => model.dateOf(row.timestamp) <= cutoff);
  const byDay = new Map(model.daily(visible).map((d) => [d.date, d]));
  const yearStart = new Date(year, 0, 1, 0, 0, 0, 0);
  const yearEnd = new Date(year, 11, 31, 0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const gridStart = new Date(yearStart);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());

  let maxCount = 0;
  for (const { date, total } of byDay.values()) {
    if (date.startsWith(`${year}-`) && total > maxCount) maxCount = total;
  }

  const cells = [];
  const months = [];
  let lastMonth = -1;
  let col = 0;
  const cursor = new Date(gridStart);

  while (cursor <= yearEnd || cursor.getDay() !== 0) {
    const inYear = cursor.getFullYear() === year;
    if (cursor.getDay() === 0 && inYear) {
      const m = cursor.getMonth();
      if (m !== lastMonth) {
        months.push({ col, month: m, date: new Date(cursor) });
        lastMonth = m;
      }
    }
    const key = model.dayKey(cursor);
    const future = cursor > today;
    const stats = inYear && !future ? byDay.get(key) : undefined;
    const count = stats?.total || 0;
    const level = !inYear ? -2 : future ? -1 : heatmapLevel(count);
    cells.push({
      col,
      row: cursor.getDay(),
      date: key,
      count,
      stats,
      level,
      future,
      inYear,
    });
    cursor.setDate(cursor.getDate() + 1);
    if (cursor.getDay() === 0) col++;
    if (col > 55) break;
  }

  return {
    year,
    columns: col,
    months,
    cells,
    maxCount,
  };
}

function computeLongestWeekStreak(model, cells) {
  const activeWeeks = new Set();
  for (const cell of cells) {
    if (!cell.count) continue;
    const mon = model.dateOf(cell.date);
    mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
    activeWeeks.add(model.dayKey(mon));
  }
  if (!activeWeeks.size) return 0;
  const sorted = [...activeWeeks].sort();
  let best = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = model.dateOf(sorted[i - 1]);
    const curr = model.dateOf(sorted[i]);
    const diffDays = utcDayNumber(curr) - utcDayNumber(prev);
    if (diffDays === 7) {
      run++;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }
  return best;
}

function buildRhythm(model, kind, currentRows, range, now) {
  if (kind === "month") {
    const buckets = model.trendBuckets(
      currentRows,
      { start: range.start, end: range.end },
      "day",
      { fullPeriod: true, now },
    );
    const weekdayBuckets = Array.from({ length: 7 }, (_, idx) => ({
      weekday: idx, // 0=Mon..6=Sun
      total: 0,
      reading: 0,
      annotations: 0,
      notes: 0,
      attachments: 0,
      library: 0,
    }));
    for (const b of buckets) {
      if (b.future || !b.total) continue;
      const d = model.dateOf(b.date);
      const idx = (d.getDay() + 6) % 7;
      const target = weekdayBuckets[idx];
      target.total += b.total;
      target.reading += b.reading;
      target.annotations += b.annotations;
      target.notes += b.notes;
      target.attachments += b.attachments || 0;
      target.library += b.library;
    }
    const peakDay =
      buckets
        .filter((b) => !b.future && b.total > 0)
        .sort((a, b) => b.total - a.total || a.date.localeCompare(b.date))[0] ||
      null;
    const peakWeekday =
      [...weekdayBuckets]
        .filter((w) => w.total > 0)
        .sort((a, b) => b.total - a.total || a.weekday - b.weekday)[0] || null;
    return {
      unit: "day",
      buckets,
      weekdayBuckets,
      peakDay,
      peakWeekday,
    };
  }
  const year = range.start.getFullYear();
  const buckets = model.trendBuckets(
    currentRows,
    { start: range.start, end: range.end },
    "month",
    { fullPeriod: true, now },
  );
  const heatmap = buildYearHeatmap(model, currentRows, year, now);
  const peakMonth =
    buckets
      .filter((b) => !b.future && b.total > 0)
      .sort((a, b) => b.total - a.total || a.date.localeCompare(b.date))[0] ||
    null;
  const longestWeekStreak = computeLongestWeekStreak(model, heatmap.cells);
  return {
    unit: "month",
    buckets,
    heatmap,
    peakMonth,
    longestWeekStreak,
  };
}

function buildZoteroUri(articleKey, libraryId, libraryMap) {
  if (!articleKey) return null;
  const lib = libraryMap.get(libraryId);
  if (lib?.type === "user" || (!lib && libraryId === 1)) {
    return `zotero://select/library/items/${articleKey}`;
  }
  if (lib?.type === "group" && lib.groupID != null) {
    return `zotero://select/groups/${lib.groupID}/items/${articleKey}`;
  }
  return null;
}

function safeColor(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

function articleMoment(model, row) {
  const category = model.category(row);
  const annotation = category === "annotations";
  const note = category === "notes";
  return {
    kind: annotation ? "annotation" : note ? "note" : "reading",
    ...(annotation && row.annotationTitle
      ? { annotationTitle: row.annotationTitle }
      : {}),
    text: model.excerpt(annotation ? row.annotationText : row.noteText, 220),
    comment: annotation ? model.excerpt(row.annotationComment, 220) : "",
    date: model.dayKey(row.timestamp),
    timestamp: row.timestamp,
    annotationId: row.annotationId ?? null,
    annotationKey: row.annotationKey ?? null,
    attachmentId: row.attachmentId ?? null,
    attachmentKey: row.attachmentKey ?? null,
    noteId: row.noteId ?? null,
    noteKey: row.noteKey ?? null,
    color: safeColor(row.annotationColor),
  };
}

// The report orders its current rows most recent first.
function extractArticleExcerpts(model, rows, limit = 3) {
  const seen = new Set();
  const excerpts = [];
  for (const row of rows) {
    if (model.category(row) === "reading") continue;
    const moment = articleMoment(model, row);
    if (!moment.text && !moment.comment) continue;
    const dedupeKey = `${moment.kind}:${moment.comment}|${moment.text}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    excerpts.push(moment);
    if (excerpts.length >= limit) break;
  }
  return excerpts;
}

// Show the first and last day and one meaningful entry in between. Prefer a
// reader's own comment or note over a quote, then a mark over a file opening.
function buildRevisit(model, article, rows) {
  const byDay = new Map();
  function priority(item) {
    if (item.comment) return 4;
    if (item.text) return item.kind === "note" ? 3 : 2;
    return item.kind === "reading" ? 0 : 1;
  }
  for (const row of rows) {
    const item = articleMoment(model, row);
    const previous = byDay.get(item.date);
    if (!previous || priority(item) > priority(previous))
      byDay.set(item.date, item);
  }
  const entries = [...byDay.values()].reverse();
  const first = entries[0];
  const last = entries.at(-1);
  const middle = entries
    .slice(1, -1)
    .sort((a, b) => priority(b) - priority(a))[0];
  return {
    ...article,
    firstDate: first.date,
    lastDate: last.date,
    spanDays:
      utcDayNumber(model.dateOf(last.date)) -
      utcDayNumber(model.dateOf(first.date)),
    moments: middle ? [first, middle, last] : [first, last],
  };
}

// A busy annotation session only accounts for one date in its hour.
// Chartero records represent whole days, even when stored with a time.
function timePreference(model, engagedRows) {
  const dates = new Set();
  const byHour = Array.from({ length: 24 }, () => new Set());
  const records = Array(24).fill(0);
  for (const { activityType, timestamp } of engagedRows) {
    if (
      activityType === "import_reading" ||
      (typeof timestamp === "string" && !/[T ]\d{2}:\d{2}/.test(timestamp))
    )
      continue;
    const date = model.dateOf(timestamp);
    const day = model.dayKey(date);
    const hour = date.getHours();
    dates.add(day);
    byHour[hour].add(day);
    records[hour]++;
  }
  if (dates.size < 3) return null;
  const daysByHour = byHour.map((days) => days.size);
  const days = Math.max(...daysByHour);
  if (days < 2) return null;
  let hour = daysByHour.indexOf(days);
  for (let h = hour + 1; h < 24; h++) {
    if (daysByHour[h] === days && records[h] > records[hour]) hour = h;
  }
  return { hour, days, daysByHour };
}

function visitBounds(days) {
  let first, last;
  for (const day of days) {
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;
  }
  return { first, last };
}

// Iterate the full focus ranking. Equal spans favor the more focused work.
// Only article references are needed here, never notes or excerpts.
function annualHistory(model, articles, visits, earlierVisits) {
  function longest(best, source, firstDate, lastDate) {
    const spanDays =
      utcDayNumber(model.dateOf(lastDate)) -
      utcDayNumber(model.dateOf(firstDate));
    if (spanDays <= (best?.spanDays ?? 0)) return best;
    const { id, title, untitled, libraryId, articleId, articleKey, zoteroUri } =
      source;
    return {
      article: {
        id,
        title,
        untitled,
        libraryId,
        articleId,
        articleKey,
        zoteroUri,
      },
      firstDate,
      lastDate,
      spanDays,
    };
  }

  let count = 0,
    threeYears = 0,
    crossYear = null,
    companion = null;
  for (const article of articles) {
    const days = visits.get(article.id);
    const before = earlierVisits.get(article.id);
    if (!before && days.size < 2) continue;
    const { first, last } = visitBounds(days);
    const prior = before && visitBounds(before);
    if (prior) {
      count++;
      if (prior.first.slice(0, 4) !== prior.last.slice(0, 4)) threeYears++;
      crossYear = longest(crossYear, article, prior.last, first);
    }
    companion = longest(companion, article, prior?.first ?? first, last);
  }
  if (crossYear) Object.assign(crossYear, { count, threeYears });
  if (companion) {
    const key = companion.article.id;
    const days = [...(earlierVisits.get(key) || []), ...visits.get(key)];
    companion.activeDays = days.length;
    companion.years = [...new Set(days.map((d) => Number(d.slice(0, 4))))].sort(
      (a, b) => a - b,
    );
  }
  return { crossYear, companion };
}

// Follow authors across papers using the same name and ORCID grouping as
// Top Focus. Two distinct earlier calendar years plus this one qualify.
function recurringAuthors(current, earlierVisits) {
  if (!current.authors.length) return 0;
  const authors = new Map();
  const keys = (id) => current.index.entities(id, "authors").keys();
  for (const id of current.stats.visits.keys())
    for (const key of keys(id)) authors.set(key, null);
  let count = 0;
  for (const [id, days] of earlierVisits) {
    const bounds = visitBounds(days);
    const first = bounds.first.slice(0, 4);
    const last = bounds.last.slice(0, 4);
    for (const key of keys(id)) {
      if (!authors.has(key)) continue;
      const seen = authors.get(key);
      if (first !== last || (seen && seen !== first)) {
        authors.delete(key);
        count++;
      } else {
        authors.set(key, first);
      }
    }
    if (!authors.size) break;
  }
  return count;
}

// Only the highest round number newly reached this year belongs in each
// chapter. These are narrative callouts, independent of badge tiers.
function crossedMilestone(before, after, minimum) {
  let reached;
  for (let step = minimum; step <= after; step *= 10) {
    for (const multiple of [1, 2, 5]) {
      const mark = step * multiple;
      if (before < mark && mark <= after) reached = mark;
    }
  }
  return reached;
}

// Count each paper, note and annotation in its first year only. Reuse the
// engagement maps needed for the year's story and cross-year visits rather
// than re-running a report (and its rankings) for each year of history.
function cumulativeHistory(earlier, current, year) {
  if (!earlier.days.size && !earlier.added.size) return;
  const empty = Object.fromEntries(historyMetrics.map((key) => [key, 0]));
  const increments = new Map();
  let first = year;
  function bucket(y) {
    if (!increments.has(y)) increments.set(y, { ...empty });
    first = Math.min(first, y);
    return increments.get(y);
  }
  const latest = bucket(year);
  latest.activeDays = current.days.size;
  const yearOfDay = (day) => Number(day.slice(0, -6));
  for (const day of earlier.days) bucket(yearOfDay(day)).activeDays++;
  function distinct(metric, source, firstYear = yearOfDay) {
    for (const value of earlier[source].values())
      bucket(firstYear(value))[metric]++;
    for (const key of current[source].keys())
      if (!earlier[source].has(key)) latest[metric]++;
  }
  distinct("addedArticles", "added");
  if (!latest.activeDays && !latest.addedArticles) return;
  distinct("articles", "visits", (days) => yearOfDay(visitBounds(days).first));
  distinct("annotations", "annotations");
  distinct("notes", "notes");

  const years = [];
  const totals = { ...empty };
  for (let y = first; y <= year; y++) {
    const gain = increments.get(y);
    if (gain)
      for (const metric of historyMetrics) totals[metric] += gain[metric];
    years.push({ year: y, ...totals });
  }
  const milestones = {};
  for (const metric of historyMetrics) {
    const reached = crossedMilestone(
      years.at(-2)[metric],
      totals[metric],
      metric === "notes" ? 10 : 100,
    );
    if (reached) milestones[metric] = reached;
  }
  return {
    years,
    milestones,
    hasBackfill: earlier.hasBackfill || current.hasBackfill,
  };
}

function buildStory(model, current, rows, revisit) {
  const dayKeys = [...current.stats.days].sort();
  const colorCounts = new Map();
  const monthlyAnnotations = Array(12).fill(0);
  const newlyAnnotated = new Set();
  for (const row of current.stats.annotations.values()) {
    newlyAnnotated.add(model.articleKey(row));
    const color = safeColor(row.annotationColor);
    if (color) colorCounts.set(color, (colorCounts.get(color) || 0) + 1);
    monthlyAnnotations[model.dateOf(row.timestamp).getMonth()]++;
  }
  const annotatedArticles = new Set();
  const noteDays = new Set();
  for (const row of current.engagedRows) {
    const category = model.category(row);
    const key = model.articleKey(row);
    if (category === "annotations" && key) annotatedArticles.add(key);
    if (category === "notes") noteDays.add(model.dayKey(row.timestamp));
  }
  return {
    revisit,
    colors: Array.from(colorCounts, ([color, count]) => ({
      color,
      count,
    })).sort((a, b) => b.count - a.count || a.color.localeCompare(b.color)),
    identity: current.identity,
    activeMonths: current.activeMonths,
    annotatedArticles: annotatedArticles.size,
    // A quote about new marks must not attribute edits or standalone marks to papers.
    newlyAnnotatedArticles: newlyAnnotated.has(null)
      ? null
      : newlyAnnotated.size,
    noteDays: noteDays.size,
    firstDate: dayKeys[0] || "",
    lastDate: dayKeys.at(-1) || "",
    hasBackfill: rows.some((row) => row.origin === "zotero-date-added"),
    dayKeys,
    monthlyAnnotations,
  };
}

function buildFocusedArticles(model, current, relations, libraries, kind) {
  const creations = new Set([
    ...current.stats.annotations.values(),
    ...current.stats.notes.values(),
  ]);
  const relationMap = new Map(relations.map((r) => [model.articleKey(r), r]));
  const libraryMap = new Map(libraries.map((l) => [l.id, l]));
  const groups = new Map();

  for (const row of current.engagedRows) {
    const key = model.articleKey(row);
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      const rel = relationMap.get(key);
      group = {
        id: key,
        articleId: row.articleId ?? rel?.articleId ?? null,
        articleKey: row.articleKey ?? rel?.articleKey ?? null,
        libraryId: row.libraryId ?? rel?.libraryId ?? null,
        title:
          row.articleTitle || rel?.title || row.title || "Untitled article",
        untitled: !(row.articleTitle || rel?.title),
        authors: (rel?.authors || [])
          .filter((a) => !a.role || a.role === "author")
          .map((a) => a.name)
          .filter(Boolean),
        journal: rel?.journal?.name || "",
        total: 0,
        reading: 0,
        annotations: 0,
        notes: 0,
        attachments: 0,
        rows: [],
        lastSeen: row.timestamp,
      };
      groups.set(key, group);
    }
    group.total++;
    const cat = model.category(row);
    if (cat === "reading") group.reading++;
    if (cat === "annotations" && creations.has(row)) group.annotations++;
    if (cat === "notes" && creations.has(row)) group.notes++;
    group.rows.push(row);
  }

  const mapped = [...groups.values()].map((group) => {
    const activeDays = current.stats.visits.get(group.id).size;
    const score =
      group.annotations * 3 + group.notes * 3 + activeDays * 2 + group.total;
    return {
      id: group.id,
      articleId: group.articleId,
      articleKey: group.articleKey,
      libraryId: group.libraryId,
      title: group.title,
      untitled: group.untitled,
      authors: group.authors,
      journal: group.journal,
      zoteroUri: buildZoteroUri(group.articleKey, group.libraryId, libraryMap),
      total: group.total,
      reading: group.reading,
      annotations: group.annotations,
      notes: group.notes,
      attachments: group.attachments,
      activeDays,
      score,
      lastSeen: group.lastSeen,
      excerpts: extractArticleExcerpts(model, group.rows, 3),
    };
  });

  const sorted = [...mapped].sort(
    (a, b) =>
      b.score - a.score || b.total - a.total || a.title.localeCompare(b.title),
  );
  const revisited = mapped
    .filter((item) => item.activeDays >= revisitThreshold(kind))
    .sort(
      (a, b) =>
        b.activeDays - a.activeDays ||
        b.score - a.score ||
        a.title.localeCompare(b.title),
    )[0];
  return {
    focusedArticles: sorted,
    mostRevisitedArticle: revisited
      ? buildRevisit(model, revisited, groups.get(revisited.id).rows)
      : null,
  };
}

function buildFocusBreakdown(
  model,
  currentRows,
  prevRows,
  relations,
  collections,
) {
  const currentCollections = collections.length
    ? model
        .collectionBreakdown(currentRows, relations, collections)
        .filter((entry) => entry.collectionId && entry.total > 0)
    : [];
  const prevCollectionMap = new Map(
    (collections.length
      ? model
          .collectionBreakdown(prevRows, relations, collections)
          .filter((entry) => entry.collectionId)
      : []
    ).map((entry) => [entry.id, entry.total]),
  );
  const topCollections = currentCollections.slice(0, 5).map((entry) => {
    const previousTotal = prevCollectionMap.get(entry.id) || 0;
    return {
      id: entry.id,
      collectionId: entry.collectionId,
      name: entry.name,
      path: entry.path,
      total: entry.total,
      articles: entry.articles,
      previousTotal,
      delta: entry.total - previousTotal,
    };
  });

  const tagCounts = model.tagActivityCounts(currentRows);
  const topTags = [...tagCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 6);

  return {
    collections: topCollections,
    tags: topTags,
  };
}

function filterPeriodMilestones(model, computed, range) {
  const reached = [];
  for (const badge of computed) {
    for (let i = 0; i < (badge.levels || []).length; i++) {
      const level = badge.levels[i];
      if (!level?.reachedAt) continue;
      const reachedDate = model.dateOf(level.reachedAt);
      if (
        Number.isFinite(+reachedDate) &&
        +reachedDate >= +range.start &&
        +reachedDate <= +range.effectiveEnd
      ) {
        reached.push({
          id: badge.id,
          title: badge.title,
          art: badge.art,
          tier: i + 1,
          tierName: level.name,
          threshold: level.threshold,
          reachedAt: level.reachedAt,
          reachedDate: model.dayKey(reachedDate),
        });
      }
    }
  }
  return reached.sort(
    (a, b) =>
      +model.dateOf(b.reachedAt) - +model.dateOf(a.reachedAt) ||
      b.tier - a.tier ||
      a.id.localeCompare(b.id),
  );
}

function filterAnnualPublications(model, publications, range) {
  if (!Array.isArray(publications)) return [];
  const seen = new Set();
  const list = [];
  for (const pub of publications) {
    if (!pub || typeof pub !== "object") continue;
    const key =
      pub.id != null ? `id:${pub.id}` : pub.key ? `key:${pub.key}` : "";
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    if (pub.dateSource === "dateAdded" || (!pub.date && pub.dateAdded))
      continue;
    const rawDate = pub.timestamp || pub.date;
    if (!rawDate) continue;
    const parsed = model.dateOf(
      /^\d{4}$/.test(rawDate)
        ? rawDate + "-01-01"
        : /^\d{4}-\d{2}$/.test(rawDate)
          ? rawDate + "-01"
          : rawDate,
    );
    if (
      !Number.isFinite(+parsed) ||
      parsed < range.start ||
      parsed > range.effectiveEnd
    )
      continue;
    // Zotero stores an unknown month or day as 00. The sorting timestamp
    // normalizes them to 01, which would invent a date in the report.
    const original = String(pub.date || rawDate).trim();
    const date = model.dayKey(parsed);
    const precision = /^\d{4}(?:$|-00)/.test(original)
      ? 4
      : /^\d{4}-\d{2}(?:$|-00)/.test(original)
        ? 7
        : 10;
    list.push({
      id: pub.id ?? null,
      key: pub.key ?? null,
      title: pub.title || "Untitled",
      itemType: pub.itemType || "",
      date: date.slice(0, precision),
      timestamp: String(rawDate),
    });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

function reportPool(model, options, scope) {
  if (Array.isArray(options.scopedRows))
    return defaultModel.filterActor(options.scopedRows, "human");
  const rows = defaultModel.filterActor(
    Array.isArray(options.allRows) ? options.allRows : [],
    "human",
  );
  const libraries = Array.isArray(options.libraries) ? options.libraries : [];
  const pool = libraries.length
    ? model.scopeActivities(rows, libraries, scope, options.groupId ?? null)
    : rows;
  if (scope !== "personal") return pool;
  return pool.filter(
    (row) =>
      row.attribution !== "shared-unattributed" &&
      (libraries.length || row.libraryId == null || row.libraryId === 1),
  );
}

// Date-only bibliographic changes are annual evidence, separate from the
// visible activity pool. Apply the same library and group filters to both.
function annualUpdates(model, options, scope) {
  if (!options.annualItemUpdates?.length) return [];
  return reportPool(
    model,
    {
      allRows: options.annualItemUpdates,
      libraries: options.libraries,
      groupId: options.groupId,
    },
    scope,
  );
}

/** Group session-normalized rows in one pass. Only candidate Explorer years
 * need to inspect the dashboard's existing article metadata. */
function groupedPeriods(options, kinds) {
  const model = resolveModel(options.model);
  const scope = options.scope || "personal";
  const now = model.localCutoff(options.now);
  const groups = new Map(kinds.map((kind) => [kind, new Map()]));
  function bucketFor(kind, day) {
    const periods = groups.get(kind);
    const startKey =
      kind === "year" ? day.slice(0, 4) + "-01-01" : day.slice(0, 7) + "-01";
    if (!periods.has(startKey))
      periods.set(startKey, { total: 0, stats: createEngagementStats(kind) });
    return periods.get(startKey);
  }
  for (const row of reportPool(model, options, scope)) {
    const date = model.dateOf(row.timestamp);
    if (!Number.isFinite(+date) || date > now) continue;
    const day = model.dayKey(date);
    const engaged = isEngagedActivity(row, scope);
    const key = model.articleKey(row);
    for (const kind of kinds) {
      const bucket = bucketFor(kind, day);
      bucket.total++;
      if (engaged) recordEngagement(bucket.stats, row, key, day);
      else if (kind === "year")
        recordLibrary(bucket.stats, row, key, day, scope);
    }
  }
  if (groups.has("year")) {
    for (const row of annualUpdates(model, options, scope)) {
      const date = model.dateOf(row.timestamp);
      if (!Number.isFinite(+date) || date > now) continue;
      const day = model.dayKey(date);
      recordLibrary(
        bucketFor("year", day).stats,
        row,
        model.articleKey(row),
        day,
        scope,
      );
    }
  }
  let countEntities;
  const breadth = (keys) => {
    if (!options.relations?.length) return { authors: 0, journals: 0 };
    countEntities ??= model.createEntityCounter(options.relations);
    return countEntities(keys);
  };
  const result = {};
  for (const [kind, periods] of groups) {
    result[kind + "s"] = Array.from(periods, ([startKey, bucket]) => {
      const { start, end } = model.periodRange(
        kind,
        now,
        "",
        "",
        model.dateOf(startKey),
      );
      return {
        startKey,
        start,
        end,
        current: start <= now && end >= now,
        total: bucket.total,
        ...summarizeEngagement(bucket.stats, kind, scope, breadth),
      };
    }).sort((a, b) => +b.start - +a.start);
  }
  return result;
}

function reportCovers(options = {}) {
  return groupedPeriods(options, PERIOD_KINDS);
}

function listReportPeriods(options = {}) {
  const kind = normalizeKind(options.kind);
  return groupedPeriods(options, [kind])[kind + "s"];
}

function selectPeriodRows(
  model,
  pool,
  scope,
  range,
  previousRange,
  now,
  updates,
) {
  // Select both periods in a single scan without parsing tags or sorting
  // activity outside the requested report.
  const inRange = [];
  const prevRows = [];
  const currentUpdates = [];
  const prevUpdates = [];
  const previousArticles = new Set();
  const earlier =
    range.kind === "year" ? createEngagementStats("history") : null;
  let first = Infinity;
  let last = -Infinity;
  // Edits extend the yearbook's coverage without entering the visible
  // timeline, reading rhythm or cross-year visit history.
  for (const row of updates) {
    const time = +model.dateOf(row.timestamp);
    if (!Number.isFinite(time) || time > now) continue;
    first = Math.min(first, time);
    last = Math.max(last, time);
    if (time >= range.start && time <= range.effectiveEnd)
      currentUpdates.push(row);
    else if (time >= previousRange.fullStart && time <= previousRange.end)
      prevUpdates.push(row);
  }
  for (const row of pool) {
    const date = model.dateOf(row.timestamp);
    const time = +date;
    if (!Number.isFinite(time) || time > now) continue;
    first = Math.min(first, time);
    last = Math.max(last, time);
    if (time >= range.start && time <= range.effectiveEnd) {
      inRange.push({ time, row });
    } else if (time < range.start) {
      // Carryover always checks the whole previous period, even when the
      // comparison below only covers the same number of elapsed days.
      const previous = time >= previousRange.fullStart;
      if (previous && time <= previousRange.end) prevRows.push(row);
      if (!previous && !earlier) continue;
      if (!isEngagedActivity(row, scope)) {
        if (earlier && row.activityType === "add_item")
          recordLibrary(
            earlier,
            row,
            model.articleKey(row),
            model.dayKey(date),
            scope,
          );
        continue;
      }
      const key = model.articleKey(row);
      if (previous && key) previousArticles.add(key);
      if (earlier) recordEngagement(earlier, row, key, model.dayKey(date));
    }
  }
  const currentRows = inRange
    .sort((a, b) => b.time - a.time || b.row.id - a.row.id)
    .map(({ row }) => row);
  const firstDate = model.dayKey(first);
  const lastDate = model.dayKey(last);
  const rangeStartKey = model.dayKey(range.start);
  const coverage = {
    firstDate,
    lastDate,
    rangeStartKey,
    rangeEndKey: model.dayKey(range.effectiveEnd),
    partialCoverage: Boolean(firstDate && firstDate > rangeStartKey),
    hasEarlierData: Boolean(firstDate && firstDate < rangeStartKey),
  };

  return {
    currentRows,
    prevRows,
    currentUpdates,
    prevUpdates,
    previousArticles,
    earlier,
    coverage,
  };
}

function buildPeriodicReport(options = {}) {
  const model = resolveModel(options.model);
  const kind = normalizeKind(options.kind);
  const scope = options.scope || "personal";
  const groupId = options.groupId ?? null;
  const now = model.localCutoff(options.now);
  const allRows = Array.isArray(options.allRows) ? options.allRows : [];
  const relations = Array.isArray(options.relations) ? options.relations : [];
  const collections = Array.isArray(options.collections)
    ? options.collections
    : [];
  const libraries = Array.isArray(options.libraries) ? options.libraries : [];
  const publications = Array.isArray(options.publications)
    ? options.publications
    : [];

  const pool = reportPool(model, options, scope);
  const range = reportRange(kind, options.anchor || now, now, model);
  const previousRange = previousComparisonRange(kind, range);

  const updates = kind === "year" ? annualUpdates(model, options, scope) : [];
  const {
    currentRows,
    prevRows,
    currentUpdates,
    prevUpdates,
    previousArticles,
    earlier,
    coverage,
  } = selectPeriodRows(model, pool, scope, range, previousRange, now, updates);
  const current = computeMetrics(
    model,
    currentRows,
    kind,
    scope,
    relations,
    currentUpdates,
  );
  const previous = computeMetrics(
    model,
    prevRows,
    kind,
    scope,
    undefined,
    prevUpdates,
  );
  const currentMetrics = current.metrics;
  const previousMetrics = previous.metrics;
  const history =
    earlier &&
    cumulativeHistory(earlier, current.stats, range.start.getFullYear());
  const deltas = {
    activeDays: makeDelta(
      currentMetrics.activeDays,
      previousMetrics.activeDays,
    ),
    positiveArticles: makeDelta(
      currentMetrics.positiveArticles,
      previousMetrics.positiveArticles,
    ),
    annotations: makeDelta(
      currentMetrics.annotations,
      previousMetrics.annotations,
    ),
    notes: makeDelta(currentMetrics.notes, previousMetrics.notes),
    total: makeDelta(currentMetrics.total, previousMetrics.total),
    addedArticles: makeDelta(
      currentMetrics.addedArticles,
      previousMetrics.addedArticles,
    ),
  };

  let continuedArticles = 0;
  let newArticles = 0;
  for (const key of current.stats.visits.keys()) {
    if (previousArticles.has(key)) continuedArticles++;
    else newArticles++;
  }

  // Rhythm follows the overview. Research days and reading insights keep
  // their narrower engagement criteria, and private edits stay in curation.
  const rhythm = buildRhythm(model, kind, currentRows, range, now);
  const { focusedArticles, mostRevisitedArticle } = buildFocusedArticles(
    model,
    current,
    relations,
    libraries,
    kind,
  );
  const focus = buildFocusBreakdown(
    model,
    current.engagedRows,
    previous.engagedRows,
    relations,
    collections,
  );
  // Cached dashboard badges may include MCP calls. Personal reports keep
  // the achievement dates derived from human evidence alone.
  const cachedMilestones = options.milestones?.some((badge) =>
    badge.evidenceIDs?.some((id) => id < 0),
  )
    ? undefined
    : options.milestones;
  const periodMilestones =
    scope === "collaborative"
      ? []
      : filterPeriodMilestones(
          model,
          cachedMilestones ??
            model.milestones(defaultModel.filterActor(allRows, "human"), {
              publications,
              now,
            }),
          range,
        );
  const periodPublications =
    kind === "year" && scope !== "collaborative"
      ? filterAnnualPublications(model, publications, range)
      : [];

  return {
    kind,
    scope,
    groupId,
    range,
    previousRange,
    coverage,
    metrics: currentMetrics,
    previousMetrics,
    story: {
      ...buildStory(model, current, currentRows, mostRevisitedArticle),
      ...(history && {
        history,
        recurringAuthors:
          history.years.length >= 3
            ? recurringAuthors(current, earlier.visits)
            : 0,
      }),
      ...(earlier && {
        ...annualLibraryStory(current.stats),
        timePreference: timePreference(model, current.engagedRows),
        ...annualHistory(
          model,
          focusedArticles,
          current.stats.visits,
          earlier.visits,
        ),
      }),
    },
    deltas,
    carryover: {
      continuedArticles,
      newArticles,
    },
    rhythm,
    focusedArticles: focusedArticles.slice(0, 5),
    mostRevisitedArticle,
    focus: {
      ...focus,
      authors: current.authors.slice(0, 5),
      journals: current.journals.slice(0, 5),
    },
    periodMilestones,
    periodPublications,
  };
}

function formatDurationMinutes(seconds, tr) {
  const mins = Math.round(Number(seconds || 0) / 60);
  if (mins < 60) {
    return tr("report-duration-minutes", { count: mins });
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem
    ? tr("report-duration-hours-minutes", { hours, minutes: rem })
    : tr("report-duration-hours", { hours });
}

function formatDeltaText(deltaObj) {
  if (!deltaObj) return "—";
  const sign = deltaObj.delta > 0 ? "+" : "";
  if (deltaObj.pct !== null) {
    return `${sign}${deltaObj.delta} (${sign}${deltaObj.pct}%)`;
  }
  return `${sign}${deltaObj.delta}`;
}

function escapeMarkdownLinkText(value) {
  return String(value || "").replace(/[[\]]/g, "\\$&");
}

function identityReason(identity, tr, locale) {
  const nf = new Intl.NumberFormat(locale);
  const count = nf.format(identity.count);
  return identity.dimension
    ? tr(`recap-why-explorer-${identity.dimension}`, {
        articles: nf.format(identity.articles),
        count,
      })
    : tr(`recap-why-${identity.id}`, { count });
}

function reportIntro(report, tr, locale) {
  const lines = [];
  const nf = new Intl.NumberFormat(locale);
  if (report.metrics.authors || report.metrics.journals)
    lines.push(
      ["articles", "authors", "journals"]
        .filter((kind) => report.metrics[kind] > 0)
        .map(
          (kind) =>
            tr("ranking-dimension-" + kind) +
            " " +
            nf.format(report.metrics[kind]),
        )
        .join(" · "),
    );
  const identity = report.story?.identity;
  if (identity) {
    const name = tr(`recap-name-${identity.id}`);
    const reason = identityReason(identity, tr, locale);
    lines.push(`${name} · ${reason}`);
  }
  if (report.story?.hasBackfill) lines.push(tr("recap-history"));
  return lines;
}

export function reportJournalTitle(journal, tr) {
  return journal.unresolved
    ? tr("journal-unresolved", { name: journal.title })
    : journal.title;
}

// The chart and both exports use the same exact numbers. A year's increase
// is the change in the deduplicated total, not its annual activity count.
export function historyChart(report, tr, locale) {
  const history = report.kind === "year" && report.story?.history;
  if (!history) return null;
  const { years, milestones } = history;
  const fmt = new Intl.NumberFormat(locale).format;
  const series = historyMetrics.map((key) => {
    const count = years.at(-1)[key];
    const gains = years.map(
      (entry, i) => entry[key] - (years[i - 1]?.[key] ?? 0),
    );
    const peak = Math.max(1, ...gains);
    return {
      key,
      label: historyLabel(key, tr),
      count,
      points: years.map((entry, i) => ({
        total: fmt(entry[key]),
        change: `(+${fmt(gains[i])})`,
        changeWidth: `${(gains[i] / peak) * 100}%`,
        width: `${count ? (entry[key] / count) * 100 : 0}%`,
      })),
    };
  });
  const hint = [tr("report-history-hint")];
  if (history.hasBackfill && !report.story.hasBackfill)
    hint.push(tr("recap-history"));
  return {
    title: tr("report-section-history"),
    years: years.map(({ year }) => year),
    series,
    hint: hint.join(" "),
    milestones: historyMetrics
      .filter((key) => milestones[key])
      .map((key) => historyMilestone(key, milestones[key], tr, locale)),
  };
}

function formatReportMarkdown(report, options = {}) {
  if (!report) return "";
  const locale = options.locale || "en-US";
  const tr = options.tr || ((id) => id);
  const includeExcerpts = options.includeExcerpts !== false;
  const includeZoteroLinks = options.includeZoteroLinks !== false;
  const fmt = (n) =>
    new Intl.NumberFormat(locale, {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(n);

  const titleKey = `report-md-title-${report.kind}`;
  const periodLabel =
    options.periodLabel ||
    `${report.coverage.rangeStartKey} – ${report.coverage.rangeEndKey}`;
  const lines = [`# ${tr(titleKey)} — ${periodLabel}`, ""];

  const rangeText = `${report.coverage.rangeStartKey} – ${report.coverage.rangeEndKey}`;
  lines.push(`- **${tr("report-md-range")}**: ${rangeText}`);
  if (options.scopeLabel) {
    lines.push(`- **${tr("report-md-scope")}**: ${options.scopeLabel}`);
  }
  if (report.coverage.partialCoverage) {
    lines.push(
      `- **${tr("report-md-coverage")}**: ${tr("report-coverage-notice", { date: report.coverage.firstDate })}`,
    );
  }
  for (const intro of reportIntro(report, tr, locale)) lines.push(`- ${intro}`);
  lines.push("");

  const prevHeader = report.previousRange.equalElapsed
    ? tr("report-compare-to-date")
    : tr("report-compare-previous");

  lines.push(`## ${tr("report-section-summary")}`, "");
  lines.push(
    `| ${tr("report-md-metric")} | ${tr("report-md-value")} | ${prevHeader} |`,
  );
  lines.push("| --- | ---: | ---: |");
  const summaryRows = [
    [
      tr("report-kpi-active-days"),
      fmt(report.metrics.activeDays),
      formatDeltaText(report.deltas.activeDays),
    ],
    [
      tr("report-kpi-articles"),
      fmt(report.metrics.positiveArticles),
      formatDeltaText(report.deltas.positiveArticles),
    ],
    [
      tr("report-kpi-annotations"),
      fmt(report.metrics.annotations),
      formatDeltaText(report.deltas.annotations),
    ],
    [
      tr("report-kpi-notes"),
      fmt(report.metrics.notes),
      formatDeltaText(report.deltas.notes),
    ],
    [
      tr("report-kpi-added"),
      fmt(report.metrics.addedArticles),
      formatDeltaText(report.deltas.addedArticles),
    ],
  ];
  if (report.metrics.charteroSeconds > 0) {
    summaryRows.push([
      tr("report-kpi-chartero"),
      formatDurationMinutes(report.metrics.charteroSeconds, tr),
      "—",
    ]);
  }
  for (const [label, value, delta] of summaryRows) {
    lines.push(`| ${label} | ${value} | ${delta} |`);
  }
  lines.push("");

  function articleMarkdown(article) {
    const title = escapeMarkdownLinkText(
      String(article.title)
        .replace(/[\r\n]+/g, " ")
        .replace(/[\\<>*_]/g, "\\$&"),
    );
    const uri = article.zoteroUri;
    return includeZoteroLinks && safeHref(uri) && !/[()\s]/.test(uri)
      ? `[${title}](${uri})`
      : title;
  }

  const insights = annualInsights(report, tr, locale);
  for (const { label, headline, copy, article, dates } of insights) {
    const source = article ? ` · ${articleMarkdown(article)} · ${dates}` : "";
    lines.push(`- **${label} · ${headline}** — ${copy}${source}`);
  }
  if (insights.length) lines.push("");

  const history = historyChart(report, tr, locale);
  if (history) {
    const { title, hint, years, series, milestones } = history;
    const headers = [tr("report-history-year"), ...series.map((s) => s.label)];
    lines.push(
      `## ${title}`,
      "",
      hint,
      "",
      `| ${headers.join(" | ")} |`,
      `| --- |${" ---: |".repeat(series.length)}`,
    );
    years.forEach((year, i) => {
      const cells = series.map(
        ({ points }) => `${points[i].total} ${points[i].change}`,
      );
      lines.push(`| ${year} | ${cells.join(" | ")} |`);
    });
    lines.push("");
    if (milestones.length)
      lines.push(
        `### ${tr("report-history-milestones")}`,
        "",
        ...milestones.map((text) => `- ${text}`),
        "",
      );
  }

  if (report.focusedArticles.length) {
    lines.push(`## ${tr("report-section-articles")}`, "");
    for (const article of report.focusedArticles) {
      const titlePart = articleMarkdown(article);
      lines.push(
        `- **${titlePart}** — ${tr("report-article-meta", {
          annotations: fmt(article.annotations),
          notes: fmt(article.notes),
          days: fmt(article.activeDays),
        })}`,
      );
      if (includeExcerpts && article.excerpts.length) {
        for (const ex of article.excerpts) {
          const text =
            ex.comment && ex.text
              ? `${ex.comment} — "${ex.text}"`
              : ex.comment || ex.text;
          if (ex.annotationTitle)
            lines.push(
              "  AI · " +
                escapeMarkdownLinkText(ex.annotationTitle)
                  .replace(/[\r\n]/g, " ")
                  .replace(/</g, "&lt;"),
            );
          if (text) lines.push(`  > ${text.replace(/\r?\n/g, " ")}`);
        }
      }
    }
    lines.push("");
  }

  if (Object.values(report.focus).some((entries) => entries.length)) {
    lines.push(`## ${tr("report-section-focus")}`, "");
    if (report.focus.collections.length) {
      const colText = report.focus.collections
        .map((c) => `${c.name} (${fmt(c.total)})`)
        .join(", ");
      lines.push(`- **${tr("report-focus-collections")}**: ${colText}`);
    }
    if (report.focus.tags.length) {
      const tagText = report.focus.tags
        .map((t) => `#${t.name} (${fmt(t.count)})`)
        .join(", ");
      lines.push(`- **${tr("report-focus-tags")}**: ${tagText}`);
    }
    if (report.focus.authors.length) {
      const authorText = report.focus.authors
        .map((a) => `${a.title} (${fmt(a.count)})`)
        .join(", ");
      lines.push(`- **${tr("report-focus-authors")}**: ${authorText}`);
    }
    if (report.focus.journals.length) {
      const journalText = report.focus.journals
        .map((j) => `${reportJournalTitle(j, tr)} (${fmt(j.count)})`)
        .join(", ");
      lines.push(`- **${tr("report-focus-journals")}**: ${journalText}`);
    }
    lines.push("");
  }

  if (report.periodMilestones.length) {
    lines.push(
      `## ${tr("report-section-milestones")}`,
      "",
      tr("report-milestone-scope"),
      "",
    );
    for (const m of report.periodMilestones) {
      lines.push(`- **${m.title}** · ${m.tierName} (${m.reachedDate})`);
    }
    lines.push("");
  }

  if (report.periodPublications.length) {
    lines.push(`## ${tr("report-section-publications")}`, "");
    for (const pub of report.periodPublications) {
      lines.push(`- **${pub.title}** (${pub.date})`);
    }
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}

// The interactive chart projects the report onto the enabled categories.
// Never mutate the report itself. Offline exports always use all categories.
export function rhythmChart(
  report,
  tr,
  locale,
  { hidden = new Set(), logarithmic } = {},
) {
  const { buckets, weekdayBuckets, heatmap } = report.rhythm;
  const fmt = new Intl.NumberFormat(locale).format;
  const categories = defaultModel.categoriesFor({}).map(({ id, color }) => ({
    id,
    color,
    label: tr(
      ["annotations", "notes", "attachments"].includes(id)
        ? "report-rhythm-" + id
        : "category-" + id,
    ),
    count: fmt(buckets.reduce((sum, b) => sum + (b[id] || 0), 0)),
  }));
  const shown = categories.filter(({ id }) => !hidden.has(id));
  const visibleTotal = (stats) =>
    shown.reduce((n, { id }) => n + (stats[id] || 0), 0);
  function breakdown(stats, total) {
    return shown
      .filter(({ id }) => stats[id] > 0)
      .map(({ id, color, label: name }) => {
        const percent = (stats[id] / total) * 100;
        const description = tr("breakdown-category", {
          name,
          count: fmt(stats[id]),
          percent: percent.toFixed(1),
        });
        return { id, color, percent, description };
      });
  }
  function titleFor(start, end, total, segments) {
    const heading =
      start === end
        ? tr("heatmap-cell-title", { date: start, count: fmt(total) })
        : tr("trend-bar-aria", { start, end, count: fmt(total) });
    return [heading, ...segments.map((s) => s.description)].join("\n");
  }
  function cellTitle({ date, count, stats }) {
    return titleFor(date, date, count, stats ? breakdown(stats, count) : []);
  }
  const totals = buckets.map(visibleTotal);
  const axis = trendAxis(totals, logarithmic);
  const cutoff = report.coverage.rangeEndKey;
  const bars = buckets.map((b, idx) => {
    const date = defaultModel.dateOf(b.date);
    const day = date.getDate();
    const label =
      report.kind === "year"
        ? date.toLocaleDateString(locale, { month: "short" })
        : day === 1 ||
            (day % 5 === 0 && day < buckets.length - 1) ||
            idx === buckets.length - 1
          ? String(day)
          : "";
    const total = totals[idx];
    const segments = breakdown(b, total);
    const end = !b.future && b.end > cutoff ? cutoff : b.end;
    return {
      label,
      start: b.start,
      end,
      total,
      future: b.future,
      height: axis.position(total) * 100,
      segments,
      title: b.future ? "" : titleFor(b.start, end, total, segments),
    };
  });
  const cells = heatmap?.cells.map((cell) => {
    if (!cell.stats || !hidden.size) return cell;
    const count = visibleTotal(cell.stats);
    return { ...cell, count, level: heatmapLevel(count) };
  });
  // Weekdays are Monday-first. Compare the sums, not the number of active days.
  const weekdays = weekdayBuckets?.map((w) => {
    const day = new Date(2026, 10, 30 + w.weekday);
    const total = visibleTotal(w);
    return {
      label: day.toLocaleDateString(locale, { weekday: "short" }),
      day,
      total,
      count: fmt(total),
    };
  });
  const meta = [];
  const peak = bars.find((bar) => bar.total && bar.total === axis.peak);
  if (peak && weekdays) {
    const max = Math.max(...weekdays.map((w) => w.total));
    const busiest = weekdays.find((w) => w.total === max);
    meta.push(
      tr("report-peak-day", { date: peak.start, count: fmt(peak.total) }),
      tr("report-peak-weekday", {
        day: busiest.day.toLocaleDateString(locale, { weekday: "long" }),
      }),
    );
  } else if (peak && cells) {
    const month = defaultModel
      .dateOf(peak.start)
      .toLocaleDateString(locale, { month: "long" });
    const weeks = hidden.size
      ? computeLongestWeekStreak(defaultModel, cells)
      : report.rhythm.longestWeekStreak;
    meta.push(
      tr("report-peak-month", { month, count: fmt(peak.total) }),
      tr("report-longest-streak", { weeks: fmt(weeks) }),
    );
  }
  return {
    bars,
    axis,
    categories,
    selected: shown.map(({ id }) => id),
    meta,
    cells,
    cellTitle,
    weekdays,
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(uri) {
  return typeof uri === "string" && /^zotero:\/\/select\//.test(uri)
    ? escapeHtml(uri)
    : "";
}

function formatReportHTML(report, options = {}) {
  if (!report) return "";
  const model = resolveModel(options.model);
  const locale = options.locale || "en-US";
  const tr = options.tr || ((id) => id);
  const includeExcerpts = options.includeExcerpts !== false;
  const includeZoteroLinks = options.includeZoteroLinks !== false;
  const theme = options.theme === "dark" ? "dark" : "light";
  const fmt = (n) =>
    new Intl.NumberFormat(locale, {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(n);

  const title = tr(`report-md-title-${report.kind}`);
  const periodLabel =
    options.periodLabel ||
    `${report.coverage.rangeStartKey} – ${report.coverage.rangeEndKey}`;
  const rangeText = `${report.coverage.rangeStartKey} – ${report.coverage.rangeEndKey}`;
  const compareLabel = report.previousRange.equalElapsed
    ? tr("report-compare-to-date")
    : tr("report-compare-previous");

  const deltaHtml = (d) => {
    const cls = d.delta > 0 ? "up" : d.delta < 0 ? "down" : "neutral";
    return `<span class="delta ${cls}">${escapeHtml(formatDeltaText(d))} · ${escapeHtml(compareLabel)}</span>`;
  };

  const kpiCards = [
    [
      tr("report-kpi-active-days"),
      fmt(report.metrics.activeDays),
      report.deltas.activeDays,
    ],
    [
      tr("report-kpi-articles"),
      fmt(report.metrics.positiveArticles),
      report.deltas.positiveArticles,
    ],
    [
      tr("report-kpi-annotations"),
      fmt(report.metrics.annotations),
      report.deltas.annotations,
    ],
    [tr("report-kpi-notes"), fmt(report.metrics.notes), report.deltas.notes],
  ]
    .map(
      ([label, val, delta]) =>
        `<div class="card kpi-card"><span class="kpi-label">${escapeHtml(label)}</span><strong class="kpi-value">${escapeHtml(val)}</strong>${deltaHtml(delta)}</div>`,
    )
    .join("");

  const metaPills = [
    `${tr("report-kpi-added")}: ${fmt(report.metrics.addedArticles)}`,
    `${tr("report-kpi-revisited")}: ${fmt(report.metrics.revisitedArticles)}`,
    tr("report-carryover-summary", {
      continued: fmt(report.carryover.continuedArticles),
      added: fmt(report.carryover.newArticles),
    }),
  ];
  if (report.metrics.charteroSeconds > 0) {
    metaPills.push(
      `${tr("report-kpi-chartero")}: ${formatDurationMinutes(report.metrics.charteroSeconds, tr)}`,
    );
  }

  const {
    bars,
    axis,
    categories,
    cellTitle,
    meta: rhythmMeta,
    weekdays,
  } = rhythmChart(report, tr, locale);
  if (axis.logarithmic) rhythmMeta.push(tr("trend-log"));
  const axisHtml = axis.ticks
    .map(
      (value) =>
        `<span style="bottom:${axis.position(value) * 100}%">${escapeHtml(fmt(value))}</span>`,
    )
    .join("");
  const barsHtml = bars
    .map(({ height, segments, label, title, future }) => {
      const segs = segments
        .map(
          ({ id, color, percent }) =>
            `<span class="bar-seg cat-${id}" style="background:${color};height:${percent}%"></span>`,
        )
        .join("");
      const tip = title
        ? ` title="${escapeHtml(title)}" role="img" aria-label="${escapeHtml(title)}"`
        : "";
      return `<div class="bar-col${future ? " is-future" : ""}"><div class="bar-track"${tip}><div class="bar-stack" style="height:${height}%">${segs}</div></div><span class="bar-label">${escapeHtml(label)}</span></div>`;
    })
    .join("");
  const legendHtml = categories
    .map(
      ({ color, label, count }) =>
        `<span><i style="background:${color}"></i>${escapeHtml(label)} <strong>${escapeHtml(count)}</strong></span>`,
    )
    .join("");

  let weekdayHtml = "";
  if (weekdays) {
    const wMax = Math.max(1, ...weekdays.map((w) => w.total));
    const cells = weekdays
      .map(({ label, total, count }) => {
        const pct = (total / wMax) * 100;
        return `<div class="weekday-cell"><span class="muted">${escapeHtml(label)}</span><div class="weekday-bar"><span style="width:${pct}%"></span></div><strong>${escapeHtml(count)}</strong></div>`;
      })
      .join("");
    weekdayHtml = `<h3 class="subheading">${escapeHtml(tr("report-weekday-distribution"))}</h3><div class="weekday-strip">${cells}</div>`;
  }

  let heatmapHtml = "";
  if (report.kind === "year" && report.rhythm.heatmap) {
    const hm = report.rhythm.heatmap;
    const monthHeaders = hm.months
      .map((m) => {
        const label = m.date.toLocaleDateString(locale, { month: "short" });
        return `<span class="hm-month" style="grid-column-start:${m.col + 1}">${escapeHtml(label)}</span>`;
      })
      .join("");
    const hmCells = hm.cells
      .map((c) => {
        const lvl = c.level < 0 ? "empty" : String(c.level);
        const cls = `hm-cell level-${lvl}${!c.inYear ? " is-outside" : c.future ? " is-future" : ""}`;
        const title = c.inYear && !c.future ? escapeHtml(cellTitle(c)) : "";
        const tip = title
          ? ` title="${title}" role="img" aria-label="${title}"`
          : "";
        return `<span class="${cls}" style="grid-column-start:${c.col + 1};grid-row-start:${c.row + 1}"${tip}></span>`;
      })
      .join("");
    const scale = heatmapLabels
      .map(
        (label, level) =>
          `<span><i class="hm-cell level-${level}"></i>${label}</span>`,
      )
      .join("");
    heatmapHtml = `<div class="heatmap"><div class="hm-months" style="grid-template-columns:repeat(${hm.columns},minmax(0,1fr))">${monthHeaders}</div><div class="hm-grid" style="grid-template-columns:repeat(${hm.columns},minmax(0,1fr))">${hmCells}</div><div class="hm-legend">${scale}</div></div>`;
  }

  function articleTitleHtml(article) {
    const uri = includeZoteroLinks ? safeHref(article.zoteroUri) : "";
    return uri
      ? `<a class="article-link" href="${uri}">${escapeHtml(article.title)}</a>`
      : `<span class="article-title">${escapeHtml(article.title)}</span>`;
  }

  const insightsHtml = annualInsights(report, tr, locale)
    .map(({ label, headline, copy, article, dates }) => {
      const source = article
        ? `${articleTitleHtml(article)}<span class="muted">${escapeHtml(dates)}</span>`
        : "";
      return `<section><h3 class="muted">${escapeHtml(label)}</h3><strong>${escapeHtml(headline)}</strong><span class="muted">${escapeHtml(copy)}</span>${source}</section>`;
    })
    .join("");

  let historyHtml = "";
  const history = historyChart(report, tr, locale);
  if (history) {
    const { title, hint, years, series, milestones } = history;
    const headers = [tr("report-history-year"), ...series.map((s) => s.label)];
    const rows = years.map((year, i) => {
      const cells = series.map(
        ({ points }) =>
          `<td>${points[i].total} <small>${points[i].change}</small></td>`,
      );
      return `<tr><th scope="row">${escapeHtml(year)}</th>${cells.join("")}</tr>`;
    });
    const awards = milestones.length
      ? `<h3 class="subheading">${escapeHtml(tr("report-history-milestones"))}</h3><ul class="rank-list">${milestones.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul>`
      : "";
    historyHtml = `<section class="card history"><h2>${escapeHtml(title)}</h2>
<div><table aria-label="${escapeHtml(title)}"><thead><tr>${headers.map((label) => `<th scope="col">${escapeHtml(label)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>
<p class="muted">${escapeHtml(hint)}</p>${awards}</section>`;
  }

  const articlesHtml = report.focusedArticles.length
    ? report.focusedArticles
        .map((article) => {
          const titleNode = articleTitleHtml(article);
          const metaParts = [];
          if (article.authors.length)
            metaParts.push(article.authors.slice(0, 2).join(", "));
          if (article.journal) metaParts.push(article.journal);
          metaParts.push(
            tr("report-article-meta", {
              annotations: fmt(article.annotations),
              notes: fmt(article.notes),
              days: fmt(article.activeDays),
            }),
          );
          const excerptsHtml =
            includeExcerpts && article.excerpts.length
              ? `<div class="excerpts">${article.excerpts
                  .map((ex) => {
                    const dot = ex.color
                      ? `<span class="color-dot" style="background:${escapeHtml(ex.color)}"></span>`
                      : "";
                    const body =
                      ex.comment && ex.text
                        ? `${ex.comment} — “${ex.text}”`
                        : ex.comment || ex.text;
                    return `<div class="excerpt">${dot}<blockquote>${ex.annotationTitle ? `<strong>AI · ${escapeHtml(ex.annotationTitle)}</strong><br>` : ""}${escapeHtml(body)}</blockquote></div>`;
                  })
                  .join("")}</div>`
              : "";
          return `<article class="article-item">${titleNode}<p class="article-meta">${escapeHtml(metaParts.join(" · "))}</p>${excerptsHtml}</article>`;
        })
        .join("")
    : `<p class="empty">${escapeHtml(tr("report-no-articles"))}</p>`;

  const collectionsHtml = report.focus.collections.length
    ? `<ul class="rank-list">${report.focus.collections
        .map((c) => {
          const d =
            c.delta !== 0
              ? `<span class="delta-inline ${c.delta > 0 ? "up" : "down"}">${c.delta > 0 ? "+" : ""}${escapeHtml(fmt(c.delta))}</span>`
              : "";
          return `<li><span>${escapeHtml(c.name)}</span><span class="rank-val"><strong>${escapeHtml(fmt(c.total))}</strong>${d}</span></li>`;
        })
        .join("")}</ul>`
    : `<p class="empty">${escapeHtml(tr("report-no-collections"))}</p>`;

  const tagsHtml = report.focus.tags.length
    ? `<div class="tag-cloud">${report.focus.tags
        .map(
          (t) =>
            `<span class="tag-pill">#${escapeHtml(t.name)} · ${escapeHtml(fmt(t.count))}</span>`,
        )
        .join("")}</div>`
    : `<p class="empty">${escapeHtml(tr("report-no-tags"))}</p>`;

  const extraFocusCards = `<div class="card"><h2>${escapeHtml(tr("report-focus-authors"))}</h2>${
    report.focus.authors.length
      ? `<ul class="rank-list">${report.focus.authors
          .map(
            (a) =>
              `<li><span>${escapeHtml(a.title)}</span><strong>${escapeHtml(fmt(a.count))}</strong></li>`,
          )
          .join("")}</ul>`
      : `<p class="empty">${escapeHtml(tr("report-no-entities"))}</p>`
  }</div><div class="card"><h2>${escapeHtml(tr("report-focus-journals"))}</h2>${
    report.focus.journals.length
      ? `<ul class="rank-list">${report.focus.journals
          .map(
            (j) =>
              `<li><span>${escapeHtml(reportJournalTitle(j, tr))}</span><strong>${escapeHtml(fmt(j.count))}</strong></li>`,
          )
          .join("")}</ul>`
      : `<p class="empty">${escapeHtml(tr("report-no-entities"))}</p>`
  }</div>`;

  const milestonesHtml = report.periodMilestones.length
    ? `<section class="card"><h2>${escapeHtml(tr("report-section-milestones"))}</h2><p class="muted">${escapeHtml(tr("report-milestone-scope"))}</p><ul class="rank-list">${report.periodMilestones
        .map(
          (m) =>
            `<li><span><strong>${escapeHtml(m.title)}</strong> · ${escapeHtml(m.tierName)}</span><span class="muted">${escapeHtml(m.reachedDate)}</span></li>`,
        )
        .join("")}</ul></section>`
    : "";

  const publicationsHtml =
    report.kind === "year" && report.periodPublications.length
      ? `<section class="card"><h2>${escapeHtml(tr("report-section-publications"))}</h2><ul class="rank-list">${report.periodPublications
          .map(
            (p) =>
              `<li><span>${escapeHtml(p.title)}</span><span class="muted">${escapeHtml(p.date)}</span></li>`,
          )
          .join("")}</ul></section>`
      : "";

  const intro = reportIntro(report, tr, locale);
  if (report.coverage.partialCoverage)
    intro.push(
      tr("report-coverage-notice", { date: report.coverage.firstDate }),
    );
  const banners = intro
    .map((text) => `<div class="banner">${escapeHtml(text)}</div>`)
    .join("");

  const mostRevisitedHtml = report.mostRevisitedArticle
    ? `<span class="muted">${escapeHtml(tr("report-most-revisited", { title: report.mostRevisitedArticle.title, days: fmt(report.mostRevisitedArticle.activeDays) }))}</span>`
    : "";

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}" data-theme="${theme}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)} — ${escapeHtml(periodLabel)}</title>
<style>
@media screen{:root{scrollbar-gutter:stable}}
:root{--bg:#f6f8f6;--surface:#fff;--ink:#1d2321;--muted:#6d7671;--line:#e3e7e3;--soft:#f2f5f2;--green:#078866;--empty:#edf1ed}
:root[data-theme="dark"]{--bg:#141c18;--surface:#1b2420;--ink:#e5eee8;--muted:#a5b5ab;--line:#35453b;--soft:#24342b;--green:#51c99b;--empty:var(--soft)}
*{box-sizing:border-box}
body{margin:0;padding:32px 20px 48px;background:var(--bg);color:var(--ink);font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
.page{max-width:960px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
.action-bar{display:flex;justify-content:flex-end}
.print-btn{border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:9px;padding:7px 14px;font:inherit;font-weight:600;cursor:pointer}
.print-btn:hover{background:var(--soft)}
.header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
h1{margin:0;font-size:28px;line-height:1.2}
.period{font-size:15px;color:var(--muted);margin-top:4px}
.header-meta{display:flex;flex-wrap:wrap;gap:8px}
.pill{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;background:var(--surface);border:1px solid var(--line);font-size:12px;color:var(--muted)}
.banner{padding:10px 14px;border-radius:10px;border:1px solid var(--line);background:var(--soft);color:var(--muted);font-size:13px}
.kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:18px 20px;break-inside:avoid}
.kpi-card{padding:14px 16px;display:flex;flex-direction:column;gap:5px}
.kpi-label{font-size:12px;color:var(--muted)}
.kpi-value{font-size:26px;line-height:1.15;font-weight:700}
.delta,.delta-inline{font-size:12px;color:var(--muted)}
.up{color:var(--green)}
.down{color:#c2574f}
.meta-strip{display:flex;flex-wrap:wrap;gap:8px}
.card-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:12px}
h2{margin:0 0 10px;font-size:15px;font-weight:650}
.card-head h2{margin:0}
.subheading{margin:14px 0 8px;font-size:12.5px;color:var(--muted)}
.muted,.empty{color:var(--muted);font-size:12.5px}
.insights{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(27%,218px)),1fr));gap:16px;margin-top:14px;border-top:1px solid var(--line);padding-top:14px}
.insights section{display:flex;flex-direction:column;gap:5px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.insights h3{margin:0}
.insights strong{color:var(--green);font-size:18px}
.insights :is(.article-link,.article-title){font-size:13px}
.history>div{overflow-x:auto}
.history table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:13px}
.history th,.history td{padding:6px;text-align:right;border-bottom:1px solid var(--line)}
.history th:first-child{text-align:left}
.history small{white-space:nowrap;color:var(--muted);font-size:12px}
.history tbody tr:last-child{background:var(--soft);color:var(--green);font-weight:650}
@media print{.history>div{overflow:visible}.history table{table-layout:fixed;overflow-wrap:anywhere}.history th:first-child{width:52px}.history tr{break-inside:avoid}}
.bars{display:flex;position:relative;isolation:isolate;align-items:flex-end;gap:5px;height:132px;margin:20px 0 0 42px}
.bar-axis{position:absolute;inset:0 0 19px;z-index:-1;pointer-events:none}
.bar-axis span{position:absolute;left:0;right:0;border-bottom:1px solid var(--line);line-height:0;text-indent:-42px;font-size:11px;color:var(--muted)}
.bar-col{flex:1 1 0;min-width:0;height:100%;display:flex;flex-direction:column;align-items:center;gap:5px}
.bar-col.is-future{opacity:.35}
.bar-track{width:100%;flex:1;min-height:0;display:flex;align-items:flex-end;justify-content:center}
.bar-stack{width:min(100%,22px);border-radius:4px 4px 2px 2px;overflow:hidden;display:flex;flex-direction:column-reverse}
.bar-seg{display:block;width:100%}
.bar-legend{display:flex;justify-content:center;flex-wrap:wrap;gap:6px 18px;margin-top:12px;font-size:12px;font-variant-numeric:tabular-nums;color:var(--muted)}
.bar-legend span{display:inline-flex;gap:6px;align-items:center}
.bar-legend i{width:7px;height:7px;border-radius:50%}
.bar-legend strong{color:var(--ink)}
.bar-label{font-size:11px;color:var(--muted);height:14px;line-height:14px}
.weekday-strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
.weekday-cell{display:flex;flex-direction:column;gap:4px;font-size:12px}
.weekday-bar{height:6px;border-radius:999px;background:var(--soft);overflow:hidden}
.weekday-bar>span{display:block;height:100%;background:var(--green);border-radius:999px}
.heatmap{display:flex;flex-direction:column;gap:4px;overflow-x:auto;margin-bottom:12px}
.hm-months,.hm-grid{display:grid;gap:3px}
.hm-month{font-size:11px;color:var(--muted);white-space:nowrap}
.hm-grid{grid-template-rows:repeat(7,11px)}
.hm-cell{height:11px;min-width:0;border-radius:2px;background:var(--empty)}
.hm-cell.is-outside{visibility:hidden}.hm-cell.is-future{opacity:.35}
.hm-cell.level-1{background:#c1ecd8}.hm-cell.level-2{background:#83d9b6}.hm-cell.level-3{background:#43c69a}.hm-cell.level-4{background:#10ad7e}
.hm-legend{display:flex;align-items:center;justify-content:flex-end;gap:4px;margin-top:4px;color:var(--muted);font-size:11px}
.hm-legend span{display:inline-flex;align-items:center;gap:4px;margin-left:6px}
.hm-legend i{width:9px;height:9px}
.article-item{padding:12px 0;border-bottom:1px solid var(--line);break-inside:avoid}
.article-item:last-child{padding-bottom:0;border-bottom:0}
.article-link,.article-title{font-size:15px;font-weight:650;color:var(--ink);text-decoration:none}
.article-link:hover{color:var(--green);text-decoration:underline}
.article-meta{margin:4px 0 0;font-size:12.5px;color:var(--muted)}
.excerpts{margin-top:8px;padding-left:10px;border-left:2px solid var(--line);display:flex;flex-direction:column;gap:6px}
.excerpt{display:flex;align-items:flex-start;gap:8px}
.color-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;margin-top:6px}
blockquote{margin:0;font-size:13px;color:var(--ink)}
.focus-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.rank-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.rank-list li{display:flex;justify-content:space-between;align-items:center;gap:10px}
.rank-val{display:inline-flex;align-items:center;gap:6px}
.tag-cloud{display:flex;flex-wrap:wrap;gap:8px}
.tag-pill{padding:4px 10px;border-radius:999px;background:var(--soft);border:1px solid var(--line);font-size:12px}
.footer{text-align:center;color:var(--muted);font-size:12px;margin-top:8px}
@media (max-width:720px){.kpi-grid,.focus-grid{grid-template-columns:1fr}}
@media print{.action-bar{display:none}:root,:root[data-theme="dark"]{--bg:#fff;--surface:#fff;--ink:#111;--muted:#555;--line:#ddd;--soft:#f4f4f4}body{padding:0;background:#fff}.card{border-color:#ddd}}
</style>
</head>
<body>
<main class="page">
<div class="action-bar"><button class="print-btn" type="button" onclick="window.print()">${escapeHtml(tr("report-html-print"))}</button></div>
<header class="header">
  <div><h1>${escapeHtml(title)}</h1><div class="period">${escapeHtml(periodLabel)}</div></div>
  <div class="header-meta"><span class="pill">${escapeHtml(rangeText)}</span>${options.scopeLabel ? `<span class="pill">${escapeHtml(options.scopeLabel)}</span>` : ""}</div>
</header>
${banners}
<section class="kpi-grid">${kpiCards}</section>
<div class="meta-strip">${metaPills.map((p) => `<span class="pill">${escapeHtml(p)}</span>`).join("")}</div>
<section class="card"><div class="card-head"><h2>${escapeHtml(tr("report-section-rhythm"))}</h2>${rhythmMeta.length ? `<span class="muted">${escapeHtml(rhythmMeta.join(" · "))}</span>` : ""}</div>${heatmapHtml}<div class="bars"><div class="bar-axis">${axisHtml}</div>${barsHtml}</div><div class="bar-legend">${legendHtml}</div>${weekdayHtml}${insightsHtml ? `<div class="insights">${insightsHtml}</div>` : ""}</section>
${historyHtml}
<section class="card"><div class="card-head"><h2>${escapeHtml(tr("report-section-articles"))}</h2>${mostRevisitedHtml}</div>${articlesHtml}</section>
<section class="focus-grid"><div class="card"><h2>${escapeHtml(tr("report-focus-collections"))}</h2>${collectionsHtml}</div><div class="card"><h2>${escapeHtml(tr("report-focus-tags"))}</h2>${tagsHtml}</div>${extraFocusCards}</section>
${milestonesHtml}
${publicationsHtml}
<footer class="footer">ZoTracer · ${escapeHtml(rangeText)}</footer>
</main>
</body>
</html>
`;
}

const api = {
  PERIOD_KINDS,
  reportRange,
  previousComparisonRange,
  isEngagedActivity,
  buildYearHeatmap,
  buildPeriodicReport,
  identityReason,
  reportCovers,
  listReportPeriods,
  formatReportMarkdown,
  formatReportHTML,
};
export {
  PERIOD_KINDS,
  reportRange,
  previousComparisonRange,
  isEngagedActivity,
  buildYearHeatmap,
  buildPeriodicReport,
  identityReason,
  reportCovers,
  listReportPeriods,
  formatReportMarkdown,
  formatReportHTML,
};
export default api;
