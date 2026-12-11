import type { Connection } from "./types";

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,199}$/;

/**
 * Articles the reader explicitly dismissed from research reviews.
 *
 * This is deliberately separate from the notification table: a dismissal has
 * to outlive the 50-row list window and the retention pruning, otherwise the
 * same article comes back a few weeks later.
 */
export class DismissalRepository {
  constructor(private db: Connection) {}

  /** Exclude an article permanently. Returns false when it already was. */
  async dismiss(articleKey: string, at = Date.now()): Promise<boolean> {
    if (typeof articleKey !== "string" || !KEY_PATTERN.test(articleKey))
      throw new Error("Invalid article key");
    const existing = await this.db.queryAsync(
      "SELECT 1 AS n FROM rediscover_dismissals WHERE article_key=?",
      [articleKey],
    );
    if (existing.length) return false;
    await this.db.queryAsync(
      "INSERT INTO rediscover_dismissals (article_key, dismissed_at) VALUES (?,?)",
      [articleKey, at],
    );
    return true;
  }

  async list(): Promise<string[]> {
    const rows = await this.db.queryAsync(
      "SELECT article_key FROM rediscover_dismissals ORDER BY dismissed_at DESC",
    );
    return rows.map((row: any) => String(row.article_key));
  }
}
