import { matchJournalSources } from "./journalSources";
import type { JournalRow } from "./journalFilters";
import type { JournalSnapshot, JournalSource } from "./registryTypes";
import {
  readSubscriptionSources,
  refreshSubscription,
  type SubscriptionSources,
} from "./subscriptions";
// @ts-ignore Same public-address policy as the dashboard's preview action.
import { safeFeedURL } from "../dashboard/journal-preview.mjs";

type Registry = { snapshot(kind: "journals"): Promise<JournalSnapshot> };
interface Feed {
  readonly libraryID: number;
  readonly url: string;
  readonly lastCheckError?: string;
  saveTx(): Promise<unknown>;
  updateFeed(): Promise<void>;
}
interface Options {
  read?: () => Promise<SubscriptionSources>;
  selectedFeedIds?: () => Promise<readonly number[] | null>;
  stopped?: () => boolean;
  timeoutMs?: number;
}
type Result = {
  status:
    | "created"
    | "existing"
    | "refresh-failed"
    | "refreshed"
    | "unknown"
    | "failed"
    | "unsupported"
    | "unavailable"
    | "opened";
  libraryId?: number;
  selection?: "all" | "selected" | "excluded";
};
type Target =
  | { sourceId: string; url: string }
  | { sourceId: string; libraryId: number };
type State = { row: JournalRow; keys: string[] };
const unknown: Result = { status: "unknown" };
const unavailable: Result = { status: "unavailable" };

function addresses(source: JournalSource) {
  return [source.officialUrl, source.adaptedUrl, ...(source.aliases ?? [])]
    .filter((url): url is string => url !== undefined)
    .map((url) => new URL(url).href);
}

function validTarget(source: JournalSource, url: string) {
  const kind = source.preferred;
  return (
    !!kind &&
    !!source.verification?.[kind] &&
    !!safeFeedURL(url) &&
    url === (kind === "official" ? source.officialUrl : source.adaptedUrl)
  );
}

// One instance per plugin, shared by every dashboard window. Only an ID and
// the address the user saw cross the UI boundary. Re-resolve the full record
// locally, including withdrawals, on each read.
export function createJournalSubscriptions(
  registry: Registry,
  options: Options = {},
) {
  const host = Zotero as any;
  const stopped = () => !!host.closing || !!options.stopped?.();
  const read = options.read ?? readSubscriptionSources;
  const listeners = new Set<() => void>();
  const pending = new Map<string, Promise<Result>>();
  const pendingListeners = new Set<() => void>();
  const unconfirmed = new Set<string>();

  function notify(observers: Set<() => void>) {
    if (stopped()) return;
    for (const listener of observers) {
      try {
        listener();
      } catch {
        /* A closing window cannot invalidate a save. */
      }
    }
  }

  function supported() {
    return (
      !stopped() &&
      host.isMac === true &&
      host.version === "10.0.11" &&
      typeof host.Feed === "function" &&
      typeof host.Feed.prototype?.saveTx === "function" &&
      typeof host.Feed.prototype?.updateFeed === "function" &&
      typeof host.Feeds?.get === "function" &&
      typeof host.Feeds?.getAll === "function" &&
      typeof host.Libraries?.getAll === "function"
    );
  }

  // The metadata read itself can stall, including during a timeout recheck.
  // The detached read has no write side effects.
  async function inspect(
    target: Target,
    opening = false,
  ): Promise<State | Result> {
    let timer: ReturnType<typeof setTimeout>;
    const expired = new Promise<Result>((resolve) => {
      timer = setTimeout(() => resolve(unknown), options.timeoutMs ?? 5000);
    });
    try {
      return await Promise.race([resolveTarget(target, opening), expired]);
    } finally {
      clearTimeout(timer!);
    }
  }

  async function resolveTarget(
    target: Target,
    opening = false,
  ): Promise<State | Result> {
    const metadata = await read();
    const snapshot = await registry.snapshot("journals");
    if (stopped() || snapshot.origin === "none") return unavailable;
    const view = matchJournalSources(snapshot, metadata);
    const row = view
      .filter()
      .rows.find((r) => r.source.sourceId === target.sourceId);
    if (!row) return unavailable;
    const source = row.source;
    if (!opening && source.status !== "active" && source.status !== "degraded")
      return unavailable;
    if ("url" in target && !validTarget(source, target.url)) return unavailable;
    if (row.status === "unknown" || (view.incomplete && !opening))
      return unknown;
    const urls = addresses(source);
    // An ambiguous alias must not authorize a write, even if no local feed
    // matches it yet. Normally the registry validator rejects this up front.
    if (
      snapshot.entries.some((j) =>
        j.sources.some(
          (other) =>
            other !== source &&
            (other.sourceId === target.sourceId ||
              addresses(other).some((url) => urls.includes(url))),
        ),
      )
    )
      return unknown;
    if (
      "libraryId" in target &&
      !row.matches.some((m) => m.libraryId === target.libraryId)
    )
      return unknown;
    return { row, keys: [source.sourceId, ...urls] };
  }

  async function report(
    status: Result["status"],
    libraryId: number,
  ): Promise<Result> {
    const result: Result = { status, libraryId };
    if (stopped() || !options.selectedFeedIds) return result;
    try {
      const ids = await options.selectedFeedIds();
      result.selection =
        ids === null
          ? "all"
          : ids.includes(libraryId)
            ? "selected"
            : "excluded";
    } catch {
      // A settings read failure cannot undo a verified native subscription.
    }
    return result;
  }

  async function refresh(
    row: JournalRow,
    libraryId: number,
    created: boolean,
  ): Promise<Result> {
    const feed: Feed | undefined = host.Feeds.get(libraryId);
    if (
      !feed ||
      feed.libraryID !== libraryId ||
      !addresses(row.source).includes(new URL(feed.url).href)
    )
      return unknown;
    const ok = await refreshSubscription(feed);
    return report(
      ok ? (created ? "created" : "refreshed") : "refresh-failed",
      libraryId,
    );
  }

  async function perform(
    target: Target,
    keys: string[],
    expired: () => boolean,
  ): Promise<Result> {
    // Recheck after reserving every equivalent address. No await between
    // validating this state and asking Zotero to save the new feed.
    const check = await inspect(target);
    if (!("row" in check)) return check;
    if (
      expired() ||
      !supported() ||
      check.keys.some((key) => !keys.includes(key))
    )
      return unknown;
    const { row } = check;
    if ("libraryId" in target) return refresh(row, target.libraryId, false);
    if (row.matches.length)
      return { status: "existing", libraryId: row.matches[0].libraryId };
    let feed: Feed | undefined;
    let rejected = false;
    try {
      feed = new host.Feed({
        name: row.journal.title,
        url: target.url,
      }) as Feed;
      await feed.saveTx();
    } catch {
      // An exception can also mean a concurrent native creation won the race.
      rejected = true;
    }
    const after = await inspect(target);
    if (!("row" in after)) return unknown;
    const matches = after.row.matches;
    if (!matches.length) return rejected ? { status: "failed" } : unknown;
    const own = matches.find((m) => m.libraryId === feed?.libraryID);
    if (!own) return { status: "existing", libraryId: matches[0].libraryId };
    return refresh(after.row, own.libraryId, true);
  }

  async function submit(target: Target): Promise<Result> {
    if (!supported()) return { status: "unsupported" };
    try {
      const initial = await inspect(target);
      if (!("row" in initial)) return initial;
      const { keys, row } = initial;
      for (const key of keys) {
        const running = pending.get(key);
        if (running) return running;
      }
      if ("url" in target && row.matches.length)
        return { status: "existing", libraryId: row.matches[0].libraryId };
      // Creation locks all equivalent addresses. Two existing variants are
      // independent native feeds and must be retried by their own IDs.
      const locks =
        "libraryId" in target ? ["retry:" + target.libraryId] : keys;
      const retrying = pending.get(locks[0]);
      if (retrying) return retrying;
      let expired = false;
      let timer: ReturnType<typeof setTimeout>;
      const timeout = new Promise<Result>((resolve) => {
        timer = setTimeout(async () => {
          expired = true;
          try {
            const state = await inspect(target);
            if ("row" in state && state.row.matches.length && "url" in target) {
              resolve({
                status: "existing",
                libraryId: state.row.matches[0].libraryId,
              });
              return;
            }
          } catch {
            /* Raw errors may contain private feed URLs. */
          }
          resolve(unknown);
        }, options.timeoutMs ?? 30000);
      });
      // Returning control on timeout does not cancel a native transaction.
      // Keep the reservation until the actual operation settles.
      const work = perform(target, keys, () => expired)
        .catch(() => unknown)
        .then((outcome) => {
          clearTimeout(timer);
          for (const key of locks) pending.delete(key);
          if ("url" in target && outcome.status !== "unknown")
            unconfirmed.delete(target.sourceId);
          notify(listeners);
          return outcome;
        });
      const result = Promise.race([work, timeout]);
      for (const key of locks) pending.set(key, result);
      if ("url" in target) {
        unconfirmed.add(target.sourceId);
        notify(pendingListeners);
      }
      return result;
    } catch {
      return unknown;
    }
  }

  async function open(sourceId: string, libraryId: number): Promise<Result> {
    try {
      const state = await inspect({ sourceId, libraryId }, true);
      if (!("row" in state)) return state;
      const win = host.getMainWindow();
      const tree = win?.ZoteroPane?.collectionsView;
      if (!tree?.selectLibrary) return { status: "unsupported" };
      win.Zotero_Tabs?.select("zotero-pane");
      const parent = tree.getRowIndexByID?.("F1");
      if (
        Number.isInteger(parent) &&
        parent >= 0 &&
        !tree.isContainerOpen(parent)
      )
        await tree.toggleOpenState(parent);
      if (stopped() || !(await tree.selectLibrary(libraryId))) return unknown;
      win.focus();
      return { status: "opened", libraryId };
    } catch {
      return unknown;
    }
  }
  return {
    supported,
    subscribe: (sourceId: string, url: string) => submit({ sourceId, url }),
    retry: (sourceId: string, libraryId: number) =>
      submit({ sourceId, libraryId }),
    open,
    // Expose only catalog IDs. An explicit recheck cannot release a lock
    // while Zotero still owns a pending transaction.
    pendingSources: () => new Set(unconfirmed),
    acknowledge(sourceId: string) {
      if (!pending.has(sourceId) && unconfirmed.delete(sourceId))
        notify(listeners);
    },
    onPending(listener: () => void) {
      pendingListeners.add(listener);
      return () => pendingListeners.delete(listener);
    },
    onChange(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
