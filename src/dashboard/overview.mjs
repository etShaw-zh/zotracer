import {
  activityClient,
  aiCategoryDefinitions,
  articleKey,
  articleTargets,
  category,
  clientActivityCounts,
  researchRows,
  serviceName,
  shiftPeriod,
  localCutoff,
} from "./model.mjs";

// Count calls by source exactly as in Records. A multi-hit search contributes
// one call and can touch several papers, including papers seen by other agents.
export function agentBreakdown(rows) {
  rows = researchRows(rows);
  const counts = clientActivityCounts(rows);
  const groups = new Map();
  const papers = new Set();
  const routes = { local: 0, proxy: 0, missing: 0 };
  let total = 0;
  for (const [client, calls] of counts) {
    total += calls;
    groups.set(client, {
      papers: new Set(),
      actions: new Map(),
      services: new Map(),
    });
  }
  for (const row of rows) {
    const client = activityClient(row);
    const group = groups.get(client);
    if (!group) continue;
    if (client === "unknown") {
      if (row.client === "local-api") routes.local++;
      else if (row.client === "proxy") routes.proxy++;
      else routes.missing++;
    }
    const type = row.activityType;
    group.actions.set(type, (group.actions.get(type) || 0) + 1);
    const service = serviceName(row.service);
    if (service)
      group.services.set(service, (group.services.get(service) || 0) + 1);
    for (const target of articleTargets(row)) {
      const key = articleKey(target);
      if (!key) continue;
      group.papers.add(key);
      papers.add(key);
    }
  }
  const sources = Array.from(counts, ([client, calls]) => {
    const group = groups.get(client);
    const actions = aiCategoryDefinitions
      .filter(({ id }) => group.actions.has(id))
      .map(({ id, labelId }) => ({ labelId, count: group.actions.get(id) }))
      .sort((a, b) => b.count - a.count);
    return {
      client,
      calls,
      articles: group.papers.size,
      actions,
      ...(group.services.size
        ? { services: [...group.services].sort((a, b) => b[1] - a[1]) }
        : {}),
      ...(client === "unknown" ? { routes } : {}),
    };
  });
  return { total, articles: papers.size, sources };
}

// Calendar arithmetic preserves the wall clock across daylight saving changes.
export function previousPeriod(period, range, now = new Date()) {
  if (!range || period === "all" || range.start > now || range.hour != null)
    return null;
  const current = range.end > now;
  const end = new Date(+range.start - 1);
  let start, matching;
  if (period === "custom") {
    const days = Math.round((+range.end + 1 - range.start) / 86400000);
    start = new Date(range.start);
    start.setDate(start.getDate() - days);
    matching = new Date(now);
    matching.setDate(matching.getDate() - days);
  } else {
    start = shiftPeriod(period, range.start, -1, now);
    matching = shiftPeriod(period, now, -1, now);
    matching.setHours(
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
      now.getMilliseconds(),
    );
  }
  return { start, end: current ? localCutoff(matching) : end, current };
}

export function trendRows(rows, hidden) {
  return hidden?.size ? rows.filter((row) => !hidden.has(category(row))) : rows;
}
export function trendScale(peak) {
  if (peak <= 1) return 1;
  const step = 2 * 10 ** Math.max(0, Math.floor(Math.log10(peak)) - 1);
  return Math.ceil(peak / step) * step;
}

// The compact plot is about 100px tall. Switch automatically if a nonzero
// bucket would shrink below 1% of the plot. An explicit choice takes priority.
export function trendAxis(totals, logarithmic = null) {
  const peak = totals.reduce((max, value) => Math.max(max, value), 0);
  const top = trendScale(peak);
  logarithmic ??= totals.some((value) => value > 0 && value * 100 < top);
  if (!logarithmic) {
    return {
      peak,
      logarithmic,
      position: (value) => value / top,
      ticks: top === 1 ? [0, 1] : [0, top / 2, top],
    };
  }
  const span = Math.log1p(top);
  // Pick two readable whole counts near the thirds of the transformed axis.
  const tick = (fraction) =>
    Math.round(Number(Math.expm1(span * fraction).toPrecision(1)));
  return {
    peak,
    logarithmic,
    position: (value) => Math.log1p(value) / span,
    ticks: [...new Set([0, tick(1 / 3), tick(2 / 3), top])],
  };
}
