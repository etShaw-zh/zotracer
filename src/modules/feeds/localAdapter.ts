import { doiValue } from "./doi.ts";
import { usableAt } from "./localFeedCache.ts";
import type { RadarPaper, SupplementField } from "../radarTypes";
import type { FeedRule } from "./ruleWire.ts";
import type {
  createLocalFeedCache,
  LocalFeedResult,
} from "./localFeedCache.ts";
import { resolveRule } from "./rules.ts";

type Registry = {
  feedRule(id: string, url: string): Promise<FeedRule | null>;
  onFeedRuleChange?(id: string, url: string, listener: () => void): () => void;
};
type Preferences = {
  get(id: string): unknown;
  set(id: string, url: string): void;
};
type Target = { sourceId: string; url: string; libraryId: number };
type Action = "status" | "enable" | "disable" | "preview" | "retry";
type Article = NonNullable<LocalFeedResult["feed"]>["items"][number];
type Cache = ReturnType<typeof createLocalFeedCache>;
type Cancelled = () => boolean;

function missing(paper: RadarPaper, field: SupplementField) {
  if (field === "authors") return !paper.authors.length;
  const value = paper[field];
  return !value || /^(?:null|invalid date|0000-00-00)$/i.test(value.trim());
}

function fieldsFor(binding: FeedRule) {
  const resolved = resolveRule(binding.source, binding.rule);
  if (
    !resolved ||
    binding.version !== resolved.version ||
    binding.adapterId !== resolved.adapterId
  )
    return [];
  return ["date", ...resolved.fields] as SupplementField[];
}

// The GUID belongs to a specific native feed. A changed title is harmless,
// but another link or a conflicting DOI must never borrow these fields.
function fill(
  paper: RadarPaper,
  article: Article,
  fields: SupplementField[],
  info: LocalFeedResult,
): RadarPaper {
  if (
    paper.url !== article.url ||
    (paper.doi &&
      article.doi &&
      paper.doi.toLowerCase() !== article.doi.toLowerCase())
  )
    return paper;
  const added: SupplementField[] = [];
  const copy = { ...paper };
  for (const field of fields) {
    if (!missing(paper, field)) continue;
    if (field === "authors") {
      if (!article.authors.length) continue;
      copy.authors = article.authors
        .slice(0, 8)
        .map((author) => author.slice(0, 200));
    } else {
      if (!article[field] || (field === "doi" && !doiValue(article.doi)))
        continue;
      copy[field] = article[field].slice(
        0,
        field === "abstract" ? 4000 : field === "journal" ? 300 : 512,
      );
    }
    added.push(field);
  }
  if (!added.length) return paper;
  copy.supplement = {
    fields: added,
    verifiedAt: info.verifiedAt!,
    stale: info.state === "stale",
    ...(added.includes("date") ? { dateMeaning: info.feed!.dateMeaning } : {}),
  };
  return copy;
}

export function createLocalAdapter(
  registry: Registry,
  cache: Cache,
  preferences: Preferences,
  now: () => number = Date.now,
) {
  let stopped = false;
  const revisions = new Map<string, number>();
  const choices = new Set<(id: string) => void>();
  const enabled = (id: string, url: string) =>
    !stopped && preferences.get(id) === url;

  async function bindingFor(id: string, url: string) {
    if (stopped) return null;
    const binding = await registry.feedRule(id, url);
    return binding &&
      binding.source.sourceId === id &&
      binding.source.url === url &&
      fieldsFor(binding).length
      ? binding
      : null;
  }
  async function unchanged(binding: FeedRule) {
    const latest = await bindingFor(
      binding.source.sourceId,
      binding.source.url,
    );
    return latest && JSON.stringify(latest) === JSON.stringify(binding);
  }

  // Details may inspect the cache before subscribing. Only explicit preview
  // and retry actions may fetch here. Never return XML, GUIDs or local IDs.
  async function adaptation(
    id: string,
    url: string,
    action: Action = "status",
    cancelled: Cancelled = () => false,
  ) {
    const binding = await bindingFor(id, url);
    if (!binding || stopped || cancelled()) return null;
    if (action === "enable" || action === "disable") {
      preferences.set(id, action === "enable" ? url : "");
      revisions.set(id, (revisions.get(id) ?? 0) + 1);
      for (const listener of choices) {
        try {
          listener(id);
        } catch {
          // A closed dashboard cannot undo a saved preference.
        }
      }
    }
    const preview = action === "preview" || action === "retry";
    const info = preview
      ? await cache.read(binding, {
          cancelled,
          allowed: async () => !!(await unchanged(binding)),
          retry: action === "retry",
        })
      : await cache.status(binding);
    if (!(await unchanged(binding)) || stopped || cancelled()) return null;
    const { feed, ...status } = usableAt(info, now());
    const items =
      preview && feed
        ? feed.items
            .slice(0, 5)
            .map(
              ({
                title,
                url,
                authors,
                date,
                doi,
                journal,
                issn,
                abstract,
              }) => ({
                title: title.slice(0, 300),
                url,
                authors: authors.slice(0, 12),
                date,
                doi,
                journal,
                issn,
                abstract: abstract.slice(0, 600),
              }),
            )
        : undefined;
    return {
      ...status,
      enabled: enabled(id, url),
      fields: fieldsFor(binding),
      items,
    };
  }

  async function supplement(
    targets: () => Promise<Target[]>,
    papers: RadarPaper[],
    guids: ReadonlyMap<number, string>,
    cancelled: Cancelled,
    cachedOnly: boolean,
  ) {
    if (stopped || cancelled() || !papers.length) return papers;
    const initial = await targets();
    const results = await Promise.all(
      initial.map(async ({ sourceId, url, libraryId }) => {
        try {
          const revision = revisions.get(sourceId);
          const invalid = () =>
            stopped ||
            cancelled() ||
            revisions.get(sourceId) !== revision ||
            !enabled(sourceId, url);
          if (invalid()) return;
          const binding = await bindingFor(sourceId, url);
          if (!binding || invalid()) return;
          const fields = fieldsFor(binding);
          const needed = papers.some(
            (p) =>
              p.libraryId === libraryId &&
              guids.get(p.itemId) &&
              fields.some((f) => missing(p, f)),
          );
          if (!needed) return;
          const info = cachedOnly
            ? await cache.status(binding)
            : await cache.read(binding, {
                cancelled: invalid,
                allowed: async () =>
                  (await targets()).some(
                    (t) =>
                      t.libraryId === libraryId &&
                      t.sourceId === sourceId &&
                      t.url === url,
                  ) && !!(await unchanged(binding)),
              });
          const { feed } = info;
          if (
            invalid() ||
            !feed ||
            info.verifiedAt === undefined ||
            (info.state !== "fresh" && info.state !== "stale") ||
            feed.sourceId !== sourceId ||
            feed.adapterId !== binding.adapterId ||
            feed.version !== binding.version
          )
            return;
          const articles = new Map(feed.items.map((item) => [item.guid, item]));
          if (articles.size !== feed.items.length) return;
          return { binding, libraryId, fields, articles, info, invalid };
        } catch {
          // Preserve the native candidates and cursor for this source.
          return;
        }
      }),
    );
    if (stopped || cancelled() || !results.some(Boolean)) return papers;

    // Wait for *all* downloads before rechecking. A slower feed must not
    // keep a now-disabled binding from an earlier response alive.
    const latest = await targets();
    const byLibrary = new Map<number, NonNullable<(typeof results)[number]>>();
    await Promise.all(
      results.map(async (batch) => {
        if (!batch) return;
        const { sourceId, url } = batch.binding.source;
        if (
          latest.some(
            (t) =>
              t.libraryId === batch.libraryId &&
              t.sourceId === sourceId &&
              t.url === url,
          ) &&
          (await unchanged(batch.binding))
        )
          byLibrary.set(batch.libraryId, batch);
      }),
    );
    const instant = now();
    for (const [id, batch] of byLibrary) {
      batch.info = usableAt(batch.info, instant);
      if (batch.invalid() || !batch.info.feed) byLibrary.delete(id);
    }
    return papers.map((paper) => {
      const batch = byLibrary.get(paper.libraryId);
      if (!batch) return paper;
      const article = batch.articles.get(guids.get(paper.itemId) || "");
      return article ? fill(paper, article, batch.fields, batch.info) : paper;
    });
  }

  return {
    adaptation,
    watchAdaptation(
      id: string,
      url: string,
      refresh: (choice?: boolean) => void,
    ) {
      const notify = (changed: string) => {
        if (changed === id) refresh(enabled(id, url));
      };
      const off = registry.onFeedRuleChange?.(id, url, refresh);
      if (!stopped) choices.add(notify);
      return () => {
        choices.delete(notify);
        off?.();
      };
    },
    enabled,
    supplement,
    stop() {
      stopped = true;
      choices.clear();
      cache.stop();
    },
  };
}

export type LocalAdapter = ReturnType<typeof createLocalAdapter>;
