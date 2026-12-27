import type { Connection } from "./types";

export const NOTIFICATION_KINDS = [
  "badge",
  "report",
  "rediscover",
  "radar",
  "system",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface NotificationInput {
  /** Stable deduplication key, e.g. badge:reading:gold or report:month:2026-11. */
  id: string;
  kind: NotificationKind;
  createdAt?: number;
  periodStart?: string | null;
  periodEnd?: string | null;
  payload?: Record<string, unknown>;
  /** Usually null; historical/quiet updates can be born read. */
  readAt?: number | null;
}

export interface NotificationRecord {
  id: string;
  kind: NotificationKind;
  createdAt: number;
  readAt: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  payload: Record<string, unknown>;
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,199}$/;
const MAX_PAYLOAD = 4096;
const MAX_PERIOD = 40;
// Retain old weekly reports on disk, but exclude them before LIMIT and counts.
const VISIBLE_UPDATE = "instr(id, 'report:week:') <> 1";
// Dismissing an article hides its older issues too, even when still unread.
// Keep the daily delivery allowance independent of later dismissals.
const VISIBLE_INBOX = `${VISIBLE_UPDATE} AND (
  kind <> 'rediscover' OR NOT EXISTS (
    SELECT 1 FROM rediscover_dismissals d
    WHERE d.article_key = CASE WHEN json_valid(payload_json)
      THEN json_extract(payload_json,'$.articleKey') END
  )
)`;

function text(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max)
    throw new Error("Invalid notification text");
  return value;
}

function stamp(value: unknown): number {
  if (value === undefined) return Date.now();
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new Error("Invalid notification time");
  return value as number;
}

function payload(value: unknown): string {
  if (value === undefined) return "{}";
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid notification payload");
  const serialized = JSON.stringify(value);
  if (serialized.length > MAX_PAYLOAD)
    throw new Error("Notification payload is too large");
  return serialized;
}

function parsePayload(value: unknown): Record<string, unknown> {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function record(row: any): NotificationRecord {
  return {
    id: String(row.id),
    kind: NOTIFICATION_KINDS.includes(row.kind) ? row.kind : "system",
    createdAt: Number(row.created_at),
    readAt: row.read_at === null ? null : Number(row.read_at),
    periodStart: row.period_start === null ? null : String(row.period_start),
    periodEnd: row.period_end === null ? null : String(row.period_end),
    payload: parsePayload(row.payload_json),
  };
}

export class NotificationRepository {
  constructor(private db: Connection) {}

  // Count deliveries even after they are read. Quiet entries stay in the inbox.
  private async hasRoom(now: number) {
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const rows = await this.db.queryAsync(
      `SELECT count(*) AS n FROM notifications WHERE created_at>=? AND kind<>'radar' AND ${VISIBLE_UPDATE}`,
      [+midnight],
    );
    return Number(rows[0].n) < 2;
  }

  async reviewDue(now: number) {
    const recent = await this.db.queryAsync(
      "SELECT 1 AS found FROM notifications WHERE kind='rediscover' AND created_at>? LIMIT 1",
      [now - 4 * 86400000],
    );
    return !recent.length && this.hasRoom(now);
  }

  async addScheduled(input: NotificationInput) {
    const now = input.createdAt ?? Date.now();
    const quiet = !(await this.hasRoom(now));
    if (quiet && input.kind === "rediscover") return false;
    return this.add({
      ...input,
      createdAt: now,
      readAt: quiet ? now : input.readAt,
    });
  }

  async has(id: string) {
    const rows = await this.db.queryAsync(
      "SELECT 1 AS found FROM notifications WHERE id=?",
      [id],
    );
    return rows.length > 0;
  }

  /** Insert once; an existing stable key is left unchanged. */
  async add(input: NotificationInput): Promise<boolean> {
    if (!input || !ID_PATTERN.test(input.id))
      throw new Error("Invalid notification id");
    if (!NOTIFICATION_KINDS.includes(input.kind))
      throw new Error("Invalid notification kind");
    const createdAt = stamp(input.createdAt);
    const periodStart = text(input.periodStart, MAX_PERIOD);
    const periodEnd = text(input.periodEnd, MAX_PERIOD);
    const body = payload(input.payload);
    const readAt =
      input.readAt === undefined || input.readAt === null
        ? null
        : stamp(input.readAt);
    if (await this.has(input.id)) return false;
    await this.db.queryAsync(
      "INSERT INTO notifications (id,kind,created_at,read_at,period_start,period_end,payload_json) VALUES (?,?,?,?,?,?,?)",
      [input.id, input.kind, createdAt, readAt, periodStart, periodEnd, body],
    );
    return true;
  }

  async list({
    limit = 20,
    offset = 0,
    unreadOnly = false,
  }: {
    limit?: number;
    offset?: number;
    unreadOnly?: boolean;
  } = {}): Promise<NotificationRecord[]> {
    const size = Math.max(1, Math.min(50, Number(limit) || 20));
    const rows = await this.db.queryAsync(
      `SELECT id,kind,created_at,read_at,period_start,period_end,payload_json FROM notifications WHERE ${VISIBLE_INBOX}${
        unreadOnly ? " AND read_at IS NULL" : ""
      } ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      [size, Number.isSafeInteger(offset) && offset > 0 ? offset : 0],
    );
    return rows.map(record);
  }

  /**
   * True when a message of this kind already exists for a period key.
   *
   * The period key is the trailing segment of the stable id (`…:2026-W49`).
   * `instr` is used instead of `LIKE` because Zotero's connection rejects
   * unbound `LIKE` patterns.
   */
  async hasPeriod(kind: NotificationKind, periodKey: string): Promise<boolean> {
    if (!NOTIFICATION_KINDS.includes(kind))
      throw new Error("Invalid notification kind");
    if (typeof periodKey !== "string" || !periodKey)
      throw new Error("Invalid notification period");
    const rows = await this.db.queryAsync(
      "SELECT 1 AS n FROM notifications WHERE kind=? AND instr(id, ?) > 0 LIMIT 1",
      [kind, `:${periodKey}`],
    );
    return rows.length > 0;
  }

  async unreadCount(): Promise<number> {
    const rows = await this.db.queryAsync(
      `SELECT count(*) AS n FROM notifications WHERE read_at IS NULL AND ${VISIBLE_INBOX}`,
    );
    return Number(rows[0]?.n) || 0;
  }

  /** Unread issues can be older than the most recent inbox page. */
  async unreadReportIds(): Promise<string[]> {
    const rows = await this.db.queryAsync(
      "SELECT id FROM notifications WHERE kind='report' AND read_at IS NULL AND (instr(id, 'report:month:')=1 OR instr(id, 'report:year:')=1) ORDER BY created_at DESC, id DESC",
    );
    return rows.map((row) => String(row.id));
  }

  /** Replace the display payload while keeping the stable message identity. */
  async updatePayload(
    id: string,
    value: Record<string, unknown>,
  ): Promise<boolean> {
    if (!ID_PATTERN.test(id)) throw new Error("Invalid notification id");
    const existing = await this.db.queryAsync(
      "SELECT 1 AS n FROM notifications WHERE id=?",
      [id],
    );
    if (!existing.length) return false;
    await this.db.queryAsync(
      "UPDATE notifications SET payload_json=? WHERE id=?",
      [payload(value), id],
    );
    return true;
  }

  async markRead(id: string, at = Date.now()): Promise<boolean> {
    if (!ID_PATTERN.test(id)) throw new Error("Invalid notification id");
    const existing = await this.db.queryAsync(
      "SELECT read_at FROM notifications WHERE id=?",
      [id],
    );
    if (!existing.length || existing[0].read_at !== null) return false;
    await this.db.queryAsync(
      "UPDATE notifications SET read_at=? WHERE id=? AND read_at IS NULL",
      [at, id],
    );
    return true;
  }

  async markAllRead(at = Date.now()): Promise<void> {
    await this.db.queryAsync(
      "UPDATE notifications SET read_at=? WHERE read_at IS NULL",
      [at],
    );
  }

  /**
   * Read updates are kept for 90 days, except report issues, which are kept
   * for two years as a local archive. Unread updates are never pruned.
   */
  async prune(now = Date.now()): Promise<void> {
    const cutoff = now - 90 * 24 * 60 * 60 * 1000;
    const reportCutoff = now - 730 * 24 * 60 * 60 * 1000;
    await this.db.queryAsync(
      "DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ? AND (kind <> 'report' OR read_at < ?)",
      [cutoff, reportCutoff],
    );
  }
}
