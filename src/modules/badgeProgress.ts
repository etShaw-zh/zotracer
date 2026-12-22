// @ts-ignore - the dashboard model is plain ESM shared with the bundled window.
import { milestones, createMilestoneProgress } from "../dashboard/model.mjs";

import type { Connection } from "./db/types";
import { readMetricRows } from "./db/dashboard";
import { timestampText } from "./db/model";

export interface BadgeState {
  id: string;
  tier: number;
  title: string;
  tierName: string;
}

export function badgeStates(
  rows: unknown[],
  publications: unknown[],
  progress = createMilestoneProgress(),
  now = new Date(),
): BadgeState[] {
  const list = milestones(rows, { publications, progress, now }) as Array<{
    id: string;
    tier: number;
    title?: string;
    tierName?: string;
  }>;
  return list
    .filter((badge) => badge.tier > 0)
    .map((badge) => ({
      id: badge.id,
      tier: badge.tier,
      title: "",
      tierName: badge.tierName || "",
    }));
}

/** Retain distinct milestone keys only. Late events can merge old sessions,
 * so only chronological appends can extend the cached sets. */
export class BadgeProgressCache {
  private progress?: ReturnType<typeof createMilestoneProgress>;
  private scope = "";
  private latest = "";
  private next = "";
  private asOf = "";
  private from?: number;
  invalidate(append?: Date) {
    if (
      !append ||
      !Number.isFinite(+append) ||
      timestampText(+append) < this.latest
    ) {
      this.progress = undefined;
      this.from = undefined;
    } else if (this.progress) {
      this.from = Math.min(this.from ?? Infinity, +append);
    }
  }
  async read(
    db: Connection,
    excluded: number[],
    publications: unknown[],
    excludedItems = "",
    now = new Date(),
  ) {
    const scope = [...excluded].sort().join(",") + ":" + excludedItems;
    const cutoff = timestampText(+now);
    if (
      this.scope !== scope ||
      cutoff < this.asOf ||
      (this.next && cutoff >= this.next)
    )
      this.invalidate();
    if (this.progress && this.from === undefined)
      return badgeStates([], publications, this.progress, now);
    const rows = await readMetricRows(
      db,
      { from: this.from, to: +now, excludedItems, actor: "all" },
      excluded,
    );
    const [last] = await db.queryAsync(
      `SELECT MAX(latest) AS latest, MIN(pending) AS pending FROM (
         SELECT MAX(timestamp) AS latest,
           (SELECT MIN(timestamp) FROM activities WHERE visible=1 AND timestamp>?) AS pending
           FROM activities WHERE visible=1
         UNION ALL
         SELECT MAX(timestamp),
           (SELECT MIN(timestamp) FROM mcp_activities WHERE timestamp>?)
           FROM mcp_activities)`,
      [cutoff, cutoff],
    );
    const progress = this.progress ?? createMilestoneProgress();
    const badges = badgeStates(rows, publications, progress, now);
    this.asOf = cutoff;
    this.next = last.pending ?? "";
    this.latest = last.latest ?? "";
    this.scope = scope;
    this.progress = progress;
    this.from = undefined;
    return badges;
  }
}
