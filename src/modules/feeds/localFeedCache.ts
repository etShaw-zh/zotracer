import { normalizeFeed } from "./normalize.ts";
import { resolveRule } from "./rules.ts";
import type { FeedRule } from "./ruleWire.ts";
import {
  createLocalFeedPlatform,
  type FeedError,
  type LocalFeedPlatform,
} from "./localFeedPlatform.ts";

type Feed = NonNullable<ReturnType<typeof normalizeFeed>>;
export type LocalFeedResult = {
  state: "unchecked" | "fresh" | "stale" | "failed";
  error?: FeedError;
  checkedAt?: number;
  verifiedAt?: number;
  retryAt?: number;
  feed?: Feed;
};
type Consumer = { cancelled: () => boolean; allowed?: () => Promise<boolean> };
type Options = Consumer & { xml?: string; retry?: boolean };
type Snapshot = {
  checkedAt: number;
  verifiedAt?: number;
  feed?: Feed;
  failures: number;
  error?: FeedError;
  retryAt?: number;
};
type Entry = {
  key: string;
  snapshot: Promise<Snapshot | undefined>;
  pending?: Promise<void>;
  consumers: Set<Consumer>;
};
const hour = 3600000;
const day = 24 * hour;

// Recheck age again at the point of use. Other subscriptions can still be
// waiting for a network slot when the first one finishes.
export function usableAt(info: LocalFeedResult, now: number): LocalFeedResult {
  if (!info.feed) return info;
  const age = now - (info.verifiedAt ?? NaN);
  if (!Number.isFinite(age) || age < 0 || age >= day)
    return { ...info, state: "failed", feed: undefined };
  return age >= hour || info.error ? { ...info, state: "stale" } : info;
}

function result(record: Snapshot | undefined, now: number): LocalFeedResult {
  if (!record || record.checkedAt > now) return { state: "unchecked" };
  const { verifiedAt, checkedAt, retryAt, error, feed } = record;
  const info = usableAt(
    {
      checkedAt,
      verifiedAt,
      error,
      retryAt: retryAt && retryAt > now ? retryAt : undefined,
      state: feed ? "fresh" : "failed",
      feed,
    },
    now,
  );
  if (info.feed) info.feed = JSON.parse(JSON.stringify(info.feed));
  return info;
}

// Include all reviewed source metadata and the actual rule in the checksum.
// A cached result from another source, template revision or engine must miss.
function checksum(platform: LocalFeedPlatform, key: string, record: Snapshot) {
  return platform.digest(JSON.stringify([1, key, record]));
}

async function restore(
  platform: LocalFeedPlatform,
  binding: FeedRule,
  key: string,
) {
  try {
    const text = await platform.read(binding.source.sourceId);
    if (!text) return;
    const { record, hash }: { record: Snapshot; hash: string } =
      JSON.parse(text);
    const { checkedAt, verifiedAt, feed, failures, retryAt } = record;
    if (
      !Number.isSafeInteger(checkedAt) ||
      checkedAt < 0 ||
      checkedAt > platform.now() ||
      !Number.isSafeInteger(failures) ||
      failures < 0 ||
      (retryAt !== undefined &&
        (!Number.isSafeInteger(retryAt) ||
          retryAt < checkedAt ||
          retryAt > checkedAt + day)) ||
      (feed &&
        (!Number.isSafeInteger(verifiedAt) ||
          verifiedAt! < 0 ||
          verifiedAt! > checkedAt ||
          feed.sourceId !== binding.source.sourceId ||
          feed.adapterId !== binding.adapterId ||
          feed.version !== binding.version ||
          !Array.isArray(feed.items) ||
          !feed.items.length ||
          feed.items.length > 200)) ||
      hash !== (await checksum(platform, key, record))
    )
      return;
    return record;
  } catch {
    // A missing or damaged file is never a feed failure.
    return;
  }
}

export function createLocalFeedCache(platform = createLocalFeedPlatform()) {
  const entries = new Map<string, Entry>();
  const waiting: Array<() => void> = [];
  let stopped = false,
    running = 0;

  async function fetchFeed(
    binding: FeedRule,
    entry: Entry,
    active: () => boolean,
  ) {
    if (running >= 4) {
      if (waiting.length >= 16) return { error: "limited" as const };
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else running++;
    try {
      if (!active()) return;
      // Re-read permission after waiting. One still-valid participant
      // (including a user preview) suffices for a coalesced request.
      for (const consumer of entry.consumers) {
        if (consumer.cancelled()) continue;
        if (consumer.allowed && !(await consumer.allowed().catch(() => false)))
          continue;
        if (active() && !consumer.cancelled())
          return await platform.download(binding);
      }
      return;
    } catch {
      return { error: "network" as const };
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  }

  async function refresh(
    binding: FeedRule,
    entry: Entry,
    previous: Snapshot | undefined,
    xml?: string,
  ) {
    const id = binding.source.sourceId;
    const active = () =>
      !stopped &&
      entries.get(id) === entry &&
      Array.from(entry.consumers).some((c) => !c.cancelled());
    const response =
      xml === undefined ? await fetchFeed(binding, entry, active) : { xml };
    if (!response || !active()) return;
    const feed =
      "xml" in response
        ? normalizeFeed(binding.source, response.xml, binding.rule)
        : null;
    const checkedAt = platform.now();
    let record: Snapshot;
    if (feed) record = { feed, verifiedAt: checkedAt, checkedAt, failures: 0 };
    else {
      const failures = previous?.failures ?? 0;
      const delay = Math.min(hour, 60_000 * 2 ** failures);
      const wait = "wait" in response ? (response.wait ?? 0) : 0;
      record = {
        ...previous,
        checkedAt,
        failures: failures + 1,
        error: "error" in response ? response.error : "format",
        retryAt: checkedAt + Math.min(day, Math.max(delay, wait)),
      };
    }
    try {
      const hash = await checksum(platform, entry.key, record);
      if (active())
        await platform.write(id, JSON.stringify({ record, hash }), active);
    } catch {
      // Disk I/O never invalidates a verified in-memory result.
    }
    if (active()) entry.snapshot = Promise.resolve(record);
  }

  async function inspect(
    input: FeedRule,
    options?: Options,
  ): Promise<LocalFeedResult> {
    const cancelled = () => stopped || !!options?.cancelled();
    if (cancelled()) return { state: "unchecked" };
    // A detached copy also prevents the caller from changing a URL in
    // between validation, a queued download and the eventual atomic write.
    const key = JSON.stringify(input);
    const binding: FeedRule = JSON.parse(key);
    const { source, rule, adapterId, version } = binding;
    const match = resolveRule(source, rule);
    if (!match || match.adapterId !== adapterId || match.version !== version)
      return { state: "failed", error: "format" };
    const id = source.sourceId;
    let entry = entries.get(id);
    if (entry?.key !== key) {
      entry = {
        key,
        snapshot: restore(platform, binding, key),
        consumers: new Set(),
      };
      entries.set(id, entry);
    }
    // Status observers are never permission to finish a cancelled request.
    const consumer = { cancelled, allowed: options?.allowed };
    if (options) entry.consumers.add(consumer);
    try {
      const previous = await entry.snapshot;
      if (cancelled() || entries.get(id) !== entry)
        return { state: "unchecked" };
      const now = platform.now();
      if (!options) return result(previous, now);
      const valid =
        previous && previous.checkedAt <= now ? previous : undefined;
      const reusable =
        valid?.verifiedAt !== undefined &&
        now - valid.verifiedAt < hour &&
        !valid.error;
      if (
        !entry.pending &&
        options.xml === undefined &&
        ((reusable && !options.retry) ||
          (valid?.retryAt && valid.retryAt > now))
      )
        return result(valid, now);
      entry.pending ??= refresh(binding, entry, valid, options.xml).finally(
        () => {
          entry.pending = undefined;
        },
      );
      await entry.pending;
      const record = await entry.snapshot;
      if (cancelled() || entries.get(id) !== entry)
        return { state: "unchecked" };
      return result(record, platform.now());
    } finally {
      entry.consumers.delete(consumer);
      // Never evict in-flight work. Trim after a burst even when all
      // snapshots were busy at insertion time.
      if (
        entries.size > 12 &&
        !entry.consumers.size &&
        entries.get(id) === entry
      )
        entries.delete(id);
    }
  }

  return {
    read: (binding: FeedRule, options: Options) => inspect(binding, options),
    status: (binding: FeedRule) => inspect(binding),
    stop() {
      stopped = true;
      platform.stop();
      entries.clear();
      for (const wake of waiting.splice(0)) wake();
    },
  };
}
