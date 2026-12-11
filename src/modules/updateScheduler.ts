export interface UpdateCheckRequest {
  /**
   * Include the full-history badge pass. It reads every activity row and the
   * publication list, so callers throttle it; the other checks are aggregate
   * queries or a single index lookup.
   */
  badges: boolean;
}

export interface UpdateSchedulerOptions {
  /** Runs the idempotent update checks. */
  run: (request: UpdateCheckRequest) => void | Promise<void>;
  /** Fires after a batch of incoming activity has been written. */
  subscribe: (listener: () => void) => () => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Quiet period after the last activity batch before a check runs. */
  debounceMs?: number;
  /** Upper bound while activity keeps arriving without a quiet period. */
  maxWaitMs?: number;
  /** Minimum time between two full-history badge passes. */
  badgeIntervalMs?: number;
  /** Cadence of the period-boundary check while the app stays open. */
  boundaryIntervalMs?: number;
}

export interface UpdateScheduler {
  /** Run a check right now, including the badge pass. */
  flush: () => void;
  /** Stop every timer and unsubscribe. */
  stop: () => void;
}

/**
 * Drive the update checks from activity instead of from startup alone.
 *
 * A burst of activity collapses into one check after a quiet period, a long
 * session still checks at least every `maxWaitMs`, and a periodic tick catches
 * a week, month or year that ended while the app stayed open.
 */
export function startUpdateScheduler(
  options: UpdateSchedulerOptions,
): UpdateScheduler {
  const now = options.now ?? (() => Date.now());
  const setTimer =
    options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ??
    ((handle: unknown) =>
      clearTimeout(handle as ReturnType<typeof setTimeout>));
  const debounceMs = options.debounceMs ?? 60_000;
  const maxWaitMs = options.maxWaitMs ?? 5 * 60_000;
  const badgeIntervalMs = options.badgeIntervalMs ?? 10 * 60_000;
  const boundaryIntervalMs = options.boundaryIntervalMs ?? 60 * 60_000;

  let active = true;
  let debounceTimer: unknown;
  let boundaryTimer: unknown;
  let pending = false;
  let pendingSince = 0;
  let lastBadgesAt = Number.NEGATIVE_INFINITY;
  let running = false;
  let queued = false;

  function execute() {
    if (!active) return;
    if (running) {
      // Never run two checks at once; remember that more work arrived.
      queued = true;
      return;
    }
    running = true;
    const at = now();
    const badges = at - lastBadgesAt >= badgeIntervalMs;
    if (badges) lastBadgesAt = at;
    const done = () => {
      running = false;
      if (active && queued) {
        queued = false;
        execute();
      }
    };
    try {
      const result = options.run({ badges });
      if (result && typeof (result as Promise<void>).then === "function") {
        (result as Promise<void>).then(done, done);
        return;
      }
    } catch {
      /* a failing check must not stall the scheduler */
    }
    done();
  }

  function schedule() {
    if (!active) return;
    const at = now();
    if (!pending) {
      pending = true;
      pendingSince = at;
    }
    if (debounceTimer !== undefined) clearTimer(debounceTimer);
    const wait = Math.min(
      debounceMs,
      Math.max(0, pendingSince + maxWaitMs - at),
    );
    debounceTimer = setTimer(() => {
      debounceTimer = undefined;
      pending = false;
      execute();
    }, wait);
  }

  function armBoundary() {
    if (!active || boundaryIntervalMs <= 0) return;
    boundaryTimer = setTimer(() => {
      boundaryTimer = undefined;
      execute();
      armBoundary();
    }, boundaryIntervalMs);
  }

  const unsubscribe = options.subscribe(schedule);
  armBoundary();

  return {
    flush: () => execute(),
    stop() {
      if (!active) return;
      active = false;
      queued = false;
      if (debounceTimer !== undefined) clearTimer(debounceTimer);
      if (boundaryTimer !== undefined) clearTimer(boundaryTimer);
      debounceTimer = undefined;
      boundaryTimer = undefined;
      unsubscribe();
    },
  };
}
