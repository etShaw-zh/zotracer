// Manual live check in an isolated profile. Only the published ID, counts
// and fixed state labels may leave this process, never native item values.
import { fileURLToPath } from "node:url";
import { readAdapters } from "./adapters.mjs";
import { readCatalog } from "./catalog.mjs";
import { readCommunityTasks } from "./community-tasks.mjs";
import { readVerificationTargets } from "./verification-targets.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
export const RADAR_PILOT_IDS = Object.freeze([
  "frontiers-in-psychology-all",
  "springer-10639-all",
  "frontiers-in-computer-science-all",
  "frontiers-in-artificial-intelligence-all",
  "frontiers-in-robotics-and-ai-all",
  "frontiers-in-virtual-reality-all",
]);

export function radarSourceIds(ids, { approved = [] } = {}) {
  const extra = new Set(approved);
  if (extra.size !== approved.length)
    throw Error("Duplicate approved radar source IDs");
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => !RADAR_PILOT_IDS.includes(id) && !extra.has(id))
  )
    throw Error("Expected a reviewed radar pilot source ID");
  return ids.length ? ids : [...RADAR_PILOT_IDS];
}

// New sources may only be exercised in isolation when an open reviewed task
// binds one exact official address, that address belongs to an available
// catalog source and an active reviewed adapter binding exists. The default
// six pilot sources stay the fixed regression sample when nothing is selected.
export function approvedRadarBindings({
  root = registry,
  now = new Date(),
  catalog,
} = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Number(new Date(now));
  const tasks = new Map(
    readCommunityTasks(root).map((task) => [task.taskId, task]),
  );
  const targets = readVerificationTargets(root);
  const { rules } = readAdapters(root);
  const activeBindings = new Map();
  for (const rule of rules) {
    if (rule.status !== "active") continue;
    for (const binding of rule.bindings ?? []) {
      const list = activeBindings.get(binding.sourceId) ?? [];
      list.push(rule.id);
      activeBindings.set(binding.sourceId, list);
    }
  }
  const sources = new Map();
  for (const journal of catalog ?? readCatalog(root).journals)
    for (const source of journal.sources) sources.set(source.sourceId, source);
  const approved = new Map();
  const ambiguous = new Set();
  for (const target of targets) {
    const task = tasks.get(target.taskId);
    if (
      !task ||
      task.open !== true ||
      task.public !== true ||
      !Number.isSafeInteger(task.issueNumber) ||
      task.revision !== target.revision ||
      Date.parse(target.expiresAt) <= nowMs ||
      !target.sourceId ||
      !target.officialUrl ||
      target.url !== target.officialUrl
    )
      continue;
    const source = sources.get(target.sourceId);
    if (
      !source ||
      !["active", "degraded"].includes(source.status) ||
      source.officialUrl !== target.officialUrl
    )
      continue;
    const bindings = activeBindings.get(target.sourceId) ?? [];
    if (bindings.length !== 1) continue;
    if (RADAR_PILOT_IDS.includes(target.sourceId)) continue;
    const previous = approved.get(target.sourceId);
    if (previous && previous.url !== target.url) {
      ambiguous.add(target.sourceId);
      continue;
    }
    approved.set(target.sourceId, {
      sourceId: target.sourceId,
      taskId: target.taskId,
      revision: target.revision,
      url: target.url,
      ruleId: bindings[0],
    });
  }
  for (const id of ambiguous) approved.delete(id);
  return approved;
}

const fields = [
  "title",
  "url",
  "authors",
  "date",
  "doi",
  "journal",
  "issn",
  "abstract",
  "volume",
  "issue",
  "pages",
];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function check(ok) {
  if (!ok) throw Error("Radar adapter probe failed");
}

// A verified fallback is useful evidence, but does not qualify the source
// for the next release. Require a fresh, measurable gain on both passes.
export function radarOutcome({ first, second }) {
  const passes = [first, second];
  if (passes.some((p) => p.state === "failed")) return "native-fallback";
  return passes.every(
    (p) =>
      p.state === "fresh" &&
      fields.some((field) => p.radar[field] > p.baseline[field]),
  )
    ? "supplemented"
    : "needs-review";
}

export async function checkRadarAdapters(sources, rows, api) {
  const { zotero, guard, save, inspect, refresh, coverage } = api;
  const { JournalSources, Registry } = zotero.ZoTracer;
  radarSourceIds(sources.map(({ id }) => id));
  for (const { id, url } of sources) {
    const row = { id, stage: "binding" };
    rows.push(row);
    guard();
    await save();
    const adapt = (action) => {
      guard();
      return JournalSources.adaptation(id, url, action);
    };
    try {
      const binding = await Registry.feedRule(id, url);
      check(binding?.source.sourceId === id && binding.source.url === url);
      row.stage = "subscription";
      guard();
      const feed = new zotero.Feed({ name: id, url });
      await feed.saveTx();
      const libraryId = feed.libraryID;
      const scan = async (native) => {
        guard();
        const metadata = await api.readSubscriptionSources();
        const selected = metadata.sources.filter(
          (s) => s.libraryId === libraryId,
        );
        check(selected.length === 1 && selected[0].url === url);
        const now = Date.now();
        const result = await api.scanRadarSources(
          selected,
          {},
          now,
          () => false,
          now,
          JournalSources,
        );
        const papers = result.candidates;
        check(
          result.scanned === 1 &&
            !result.failed.length &&
            api.sameTitlesAndLinks(native, papers) &&
            native.every((item) =>
              papers.some((p) => p.itemId === item.id && p.key === item.key),
            ),
        );
        return papers;
      };

      let first;
      for (const pass of ["first", "second"]) {
        row.stage = pass + " native";
        await save();
        const native = await refresh(feed);
        const unread = feed.unreadCount;
        if (!first) first = native;
        else {
          Object.assign(row, api.compareRefreshes(first, native));
          check(
            row.stableIds &&
              row.deduplicated &&
              first.every((old) =>
                native.some(
                  (item) =>
                    item.id === old.id &&
                    item.key === old.key &&
                    item.read === old.read,
                ),
              ),
          );
        }
        row.stage = pass + " baseline";
        check((await adapt("status"))?.enabled === false);
        const baseline = await scan(native);
        row.stage = pass + " supplement";
        check((await adapt("enable"))?.enabled);
        const papers = await scan(native);
        const info = await adapt("status");
        check(
          info?.enabled && ["fresh", "failed", "stale"].includes(info.state),
        );
        const result = {
          state: info.state,
          count: native.length,
          native: coverage(native, fields),
          baseline: coverage(baseline, fields),
          radar: coverage(papers, fields),
        };
        row[pass] = result;
        if (
          [
            "access",
            "network",
            "format",
            "limited",
            "timeout",
            "oversize",
          ].includes(info.error)
        )
          result.error = info.error;
        row.stage = pass + " restore";
        check((await adapt("disable"))?.enabled === false);
        row.restored =
          same(baseline, await scan(native)) &&
          feed.url === url &&
          feed.unreadCount === unread &&
          same(native, await inspect(feed));
        check(row.restored);
        row.stage = pass + " fields";
        if (info.state === "failed") check(same(baseline, papers));
        else if (
          id.startsWith("frontiers-") &&
          result.baseline.doi < result.count
        )
          // A successful Frontiers download alone does not prove that
          // Radar actually received a verified article identifier.
          check(result.radar.doi > result.baseline.doi);
      }
      row.outcome = radarOutcome(row);
      row.stage = "verified";
    } catch {
      row.failed = true;
    }
    await save();
  }
}
