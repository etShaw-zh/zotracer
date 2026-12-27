import type { ReadingSessionRow } from "../modules/readingSessions";

export const READING_SESSION_GAP_MS: number;
export function pageTurnBonus(units: number): number;
export function collapseReadingSessions<T extends ReadingSessionRow>(
  sorted: Iterable<T>,
  timeOf: (timestamp: string) => number,
  gapMs?: number,
  markStarts?: boolean,
): T[];
