import type { Connection } from "./types";
// Keep short but substantive comments (e.g. "RCT", "偏差") intact.
function isPlaceholder(note: string) {
  return (
    !/[\p{L}\p{N}]/u.test(note) ||
    /^(?:todo|tbd|note|test|important|重点|重要|待看|待补充|标记|测试)[!！。.]*$/i.test(
      note,
    )
  );
}
export function needsComment(row: Pick<TitleSource, "text" | "comment">) {
  const note = row.comment.trim();
  const text = row.text.trim();
  return !!text && (isPlaceholder(note) || note === text);
}
export interface TitleSource {
  context?: string;
  libraryId: number;
  key: string;
  attachmentKey: string;
  text: string;
  comment: string;
  fingerprint: string;
  language: string;
}
export const TITLE_SCHEMA =
  "CREATE TABLE IF NOT EXISTS annotation_titles (library_id INTEGER NOT NULL,annotation_key TEXT NOT NULL,fingerprint TEXT NOT NULL,source_json TEXT NOT NULL,title TEXT NOT NULL DEFAULT '',attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,PRIMARY KEY(library_id,annotation_key))";
export class AnnotationTitles {
  constructor(private db: Connection) {}
  async initialize() {
    await this.db.queryAsync(TITLE_SCHEMA);
  }
  async observeMany(rows: TitleSource[]) {
    const cached = await this.get(rows);
    const byKey = new Map(cached.map((r) => [r.libraryId + ":" + r.key, r]));
    const changed = rows.filter(
      (r) =>
        byKey.get(r.libraryId + ":" + r.key)?.fingerprint !== r.fingerprint,
    );
    for (const row of changed) await this.observe(row);
    return changed.length ? this.get(rows) : cached;
  }
  async observe(row: TitleSource, now = Date.now()) {
    await this.db.queryAsync(
      "INSERT INTO annotation_titles(library_id,annotation_key,fingerprint,source_json,next_attempt,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(library_id,annotation_key) DO UPDATE SET fingerprint=excluded.fingerprint,source_json=excluded.source_json,title='',attempts=0,next_attempt=excluded.next_attempt,updated_at=excluded.updated_at WHERE annotation_titles.fingerprint<>excluded.fingerprint",
      [
        row.libraryId,
        row.key,
        row.fingerprint,
        JSON.stringify(row),
        now + 20000,
        now,
      ],
    );
  }
  async get(rows: Pick<TitleSource, "libraryId" | "key">[]) {
    const result: {
      libraryId: number;
      key: string;
      fingerprint: string;
      title: string;
      aiComment?: string;
    }[] = [];
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200);
      if (!batch.length) continue;
      result.push(
        ...(await this.db.queryAsync(
          `SELECT library_id AS libraryId,annotation_key AS key,fingerprint,title,json_extract(source_json,'$.aiComment') AS aiComment FROM annotation_titles WHERE (library_id,annotation_key) IN (${batch.map(() => "(?,?)").join(",")})`,
          batch.flatMap((r) => [r.libraryId, r.key]),
        )),
      );
    }
    return result.map((r) => ({
      libraryId: r.libraryId,
      key: r.key,
      fingerprint: r.fingerprint,
      title: r.title,
      aiComment: r.aiComment || "",
    }));
  }
  async pendingCount(): Promise<number> {
    // Match allPending without transferring any highlights. For titles predating
    // AI comments, classify distinct comments using the same Unicode rules as
    // needsComment. SQLite trim defaults to spaces only, unlike JS trim().
    const space =
      "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
    const rows = await this.db.queryAsync(
      `SELECT count(*) AS n,'' AS note FROM annotation_titles WHERE title=''
       UNION ALL
       SELECT count(*) AS n,CASE WHEN comment=quote THEN '' ELSE comment END AS note FROM (
         SELECT trim(json_extract(source_json,'$.text'),?) AS quote,
                trim(json_extract(source_json,'$.comment'),?) AS comment
         FROM annotation_titles WHERE title<>'' AND json_type(source_json,'$.aiComment') IS NULL
       ) WHERE quote<>'' GROUP BY note`,
      [space, space],
    );
    return rows.reduce(
      (count, row) => count + (isPlaceholder(row.note) ? row.n : 0),
      0,
    );
  }
  async allPending(): Promise<TitleSource[]> {
    // A manual run can also fill in comments for titles saved before comment support.
    const rows = await this.db.queryAsync(
      "SELECT title,source_json FROM annotation_titles WHERE title='' OR json_type(source_json,'$.aiComment') IS NULL ORDER BY updated_at DESC",
    );
    return rows.flatMap((r) => {
      const source = JSON.parse(r.source_json);
      return !r.title || needsComment(source) ? [source] : [];
    });
  }
  async pending(now = Date.now()): Promise<TitleSource[]> {
    return (
      await this.db.queryAsync(
        "SELECT source_json FROM annotation_titles WHERE title='' AND next_attempt<=? ORDER BY updated_at DESC LIMIT 8",
        [now],
      )
    ).map((r) => JSON.parse(r.source_json));
  }
  async save(row: TitleSource, title: string, aiComment = "") {
    await this.db.queryAsync(
      "UPDATE annotation_titles SET title=CASE WHEN title='' THEN ? ELSE title END,source_json=json_set(source_json,'$.aiComment',?),updated_at=? WHERE library_id=? AND annotation_key=? AND fingerprint=?",
      [
        title,
        needsComment(row) ? aiComment : "",
        Date.now(),
        row.libraryId,
        row.key,
        row.fingerprint,
      ],
    );
  }
  async retry(rows: TitleSource[], now = Date.now()) {
    for (const r of rows)
      await this.db.queryAsync(
        "UPDATE annotation_titles SET attempts=attempts+1,next_attempt=?+MIN(86400000,60000*(1 << MIN(attempts,10))) WHERE library_id=? AND annotation_key=? AND fingerprint=?",
        [now, r.libraryId, r.key, r.fingerprint],
      );
  }
  async remove(libraryId: number, key: string) {
    await this.db.queryAsync(
      "DELETE FROM annotation_titles WHERE library_id=? AND annotation_key=?",
      [libraryId, key],
    );
  }
}
