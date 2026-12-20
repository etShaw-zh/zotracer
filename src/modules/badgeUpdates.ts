export interface BadgeUpdate {
  id: string;
  /** Highest unlocked tier, 0 when locked. */
  tier: number;
  /** Localized badge name. */
  title: string;
  /** Localized tier name, e.g. Gold. */
  tierName: string;
}

export interface BadgeUpdateSink {
  read(): unknown;
  write(value: string): void;
  add(input: {
    id: string;
    kind: "badge";
    payload: Record<string, unknown>;
  }): Promise<boolean>;
}

type Stored = { version: 1; tiers: Record<string, number> };

function parse(value: unknown): Stored | null {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (!parsed || typeof parsed !== "object" || parsed.version !== 1)
      return null;
    if (!parsed.tiers || typeof parsed.tiers !== "object") return null;
    const tiers: Record<string, number> = {};
    for (const [id, tier] of Object.entries(parsed.tiers)) {
      if (
        typeof id === "string" &&
        Number.isSafeInteger(tier) &&
        (tier as number) >= 0 &&
        (tier as number) <= 4
      )
        tiers[id] = tier as number;
    }
    return { version: 1, tiers };
  } catch {
    return null;
  }
}

/**
 * Compare the current badge tiers with the last stored snapshot.
 *
 * The first call establishes a baseline and never notifies historical badges.
 * A batch (history recovery or import) that advances more than three badges is
 * collapsed into one message so the inbox does not flood.
 */
export async function syncBadgeUpdates(
  badges: BadgeUpdate[],
  sink: BadgeUpdateSink,
  now = Date.now(),
  enabled = true,
): Promise<number> {
  const current: Record<string, number> = {};
  const highest = new Map<string, BadgeUpdate>();
  for (const badge of badges) {
    if (!badge || typeof badge.id !== "string" || !badge.id.trim()) continue;
    const tier = Math.max(0, Math.min(4, Number(badge.tier) || 0));
    if (tier < (current[badge.id] || 0)) continue;
    current[badge.id] = tier;
    highest.set(badge.id, badge);
  }
  const stored = parse(sink.read());
  if (!stored) {
    sink.write(JSON.stringify({ version: 1, tiers: current }));
    return 0;
  }
  const changed = [...highest.values()].filter(
    (badge) =>
      current[badge.id] > (stored.tiers[badge.id] || 0) &&
      current[badge.id] > 0,
  );
  if (!enabled) {
    // Keep the baseline current while alerts are off, so turning them back on
    // does not replay every tier reached in the meantime.
  } else if (changed.length > 3) {
    await sink.add({
      id: `badge:batch:${now}`,
      kind: "badge",
      payload: { batch: true, count: changed.length },
    });
  } else {
    for (const badge of changed) {
      const tier = current[badge.id];
      await sink.add({
        id: `badge:${badge.id}:${tier}`,
        kind: "badge",
        payload: {
          badge: badge.id,
          tier,
          title: badge.title,
          tierName: badge.tierName,
        },
      });
    }
  }
  const next: Record<string, number> = { ...stored.tiers };
  for (const [id, tier] of Object.entries(current))
    next[id] = Math.max(next[id] || 0, tier);
  sink.write(JSON.stringify({ version: 1, tiers: next }));
  return enabled ? changed.length : 0;
}
