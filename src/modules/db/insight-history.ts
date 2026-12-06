import type { Connection } from "./types";
import { stableJSON } from "./model";

export interface InsightRun {
  id: string;
  createdAt: number;
  title: string;
  provider: string;
  model: string;
  endpoint: string;
  source: "personal" | "collaborative" | "subscriptions";
  sourceIds: string[] | null;
  sourceNames: string[];
  range: { period: string; start: string; end: string };
  records: {
    id: string;
    title: string;
    text: string;
    date: string;
    tags: string[];
    sourceType?: string;
    evidenceType?: string;
    attribution?: string;
  }[];
  results: { title: string; text: string; evidenceIds: string[] }[];
}
export type InsightRunSummary = Omit<InsightRun, "records" | "results"> & {
  recordCount: number;
  resultCount: number;
};
function object(value: any, keys: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new Error("Invalid Insight snapshot fields");
}
function string(value: any, max: number, empty = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!empty && !value.trim())
  )
    throw new Error("Invalid Insight snapshot string");
}
function strings(value: any, count: number, max: number, empty = false) {
  if (!Array.isArray(value) || value.length > count)
    throw new Error("Invalid Insight snapshot list");
  value.forEach((v) => string(v, max, empty));
}
function member(value: any, allowed: string[]) {
  if (!allowed.includes(value))
    throw new Error("Invalid Insight snapshot type");
}
export function validateInsightRun(value: any): InsightRun {
  object(value, [
    "id",
    "createdAt",
    "title",
    "provider",
    "model",
    "endpoint",
    "source",
    "sourceIds",
    "sourceNames",
    "range",
    "records",
    "results",
  ]);
  string(value.id, 200);
  if (
    !/^[a-zA-Z0-9_-]{8,200}$/.test(value.id) ||
    !Number.isSafeInteger(value.createdAt) ||
    value.createdAt < 0
  )
    throw new Error("Invalid Insight snapshot identity");
  string(value.title, 300);
  string(value.provider, 100);
  string(value.model, 200);
  string(value.endpoint, 2000);
  const url = new URL(value.endpoint);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Unsafe Insight endpoint");
  member(value.source, ["personal", "collaborative", "subscriptions"]);
  if (value.sourceIds !== null) strings(value.sourceIds, 200, 200);
  strings(value.sourceNames, 200, 300);
  object(value.range, ["period", "start", "end"]);
  string(value.range.period, 50);
  for (const date of [value.range.start, value.range.end]) {
    string(date, 50);
    if (!/^\d{4}-\d\d-\d\dT/.test(date) || !Number.isFinite(Date.parse(date)))
      throw new Error("Invalid Insight range");
  }
  if (Date.parse(value.range.start) > Date.parse(value.range.end))
    throw new Error("Invalid Insight range");
  if (
    !Array.isArray(value.records) ||
    value.records.length > 100 ||
    value.records.length < 1
  )
    throw new Error("Invalid Insight evidence count");
  const ids = new Set<string>();
  for (const record of value.records) {
    object(record, [
      "id",
      "title",
      "text",
      "date",
      "tags",
      "sourceType",
      "evidenceType",
      "attribution",
    ]);
    string(record.id, 200);
    string(record.title, 300, true);
    string(record.text, 64000);
    string(record.date, 50, true);
    strings(record.tags, 10, 80, true);
    if (ids.has(record.id)) throw new Error("Duplicate Insight evidence");
    ids.add(record.id);
    if (record.sourceType !== undefined)
      member(record.sourceType, ["personal", "collaborative", "subscriptions"]);
    if (record.evidenceType !== undefined)
      member(record.evidenceType, ["note", "annotation", "title-only"]);
    if (record.attribution !== undefined)
      member(record.attribution, ["personal", "shared-unattributed", "source"]);
  }
  if (
    encodeURIComponent(JSON.stringify({ records: value.records })).replace(
      /%[A-F\d]{2}/gi,
      "x",
    ).length > 64000
  )
    throw new Error("Insight evidence payload exceeds limit");
  if (
    !Array.isArray(value.results) ||
    value.results.length < 1 ||
    value.results.length > 5
  )
    throw new Error("Invalid Insight result count");
  for (const result of value.results) {
    object(result, ["title", "text", "evidenceIds"]);
    string(result.title, 300);
    string(result.text, 12000);
    strings(result.evidenceIds, 100, 200);
    if (
      !result.evidenceIds.length ||
      result.evidenceIds.some((id: string) => !ids.has(id))
    )
      throw new Error("Invalid Insight evidence reference");
  }
  return JSON.parse(JSON.stringify(value));
}
export class InsightHistoryRepository {
  constructor(private db: Connection) {}
  async save(input: InsightRun): Promise<InsightRun> {
    const snapshot = validateInsightRun(input),
      json = stableJSON(snapshot);
    return this.db.executeTransaction(async () => {
      const previous = await this.get(snapshot.id);
      if (previous) {
        if (stableJSON(previous) !== json)
          throw new Error("Insight run is immutable and already exists");
        return previous;
      }
      await this.db.queryAsync(
        "INSERT INTO insight_runs (id,created_at,snapshot_json) VALUES (?,?,?)",
        [snapshot.id, snapshot.createdAt, json],
      );
      return snapshot;
    });
  }
  async get(id: string): Promise<InsightRun | null> {
    string(id, 200);
    const rows = await this.db.queryAsync(
      "SELECT snapshot_json FROM insight_runs WHERE id=?",
      [id],
    );
    return rows.length ? JSON.parse(rows[0].snapshot_json) : null;
  }
  async list({
    limit = 50,
    offset = 0,
  }: { limit?: number; offset?: number } = {}): Promise<InsightRunSummary[]> {
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new Error("Invalid Insight history pagination");
    const rows = await this.db.queryAsync(
      "SELECT snapshot_json FROM insight_runs ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",
      [limit, offset],
    );
    return rows.map((row) => {
      const { records, results, ...metadata } = JSON.parse(row.snapshot_json);
      return {
        ...metadata,
        recordCount: records.length,
        resultCount: results.length,
      };
    });
  }
  async remove(id: string): Promise<boolean> {
    string(id, 200);
    return this.db.executeTransaction(async () => {
      const rows = await this.db.queryAsync(
        "SELECT id FROM insight_runs WHERE id=?",
        [id],
      );
      if (!rows.length) return false;
      await this.db.queryAsync("DELETE FROM insight_runs WHERE id=?", [id]);
      return true;
    });
  }
}
