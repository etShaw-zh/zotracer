// @ts-ignore - the dashboard model is plain ESM shared with the bundled window.
import { milestones } from "../dashboard/model.mjs";

export interface BadgeState {
  id: string;
  tier: number;
  title: string;
  tierName: string;
}

export function badgeStates(
  rows: unknown[],
  publications: unknown[],
): BadgeState[] {
  const list = milestones(rows, { publications }) as Array<{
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
