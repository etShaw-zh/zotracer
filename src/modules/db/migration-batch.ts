import { ActivityRepository } from "./repository";
import { identity, stableJSON } from "./model";
import type { Connection, ItemData } from "./types";

// This cache exists for one migration batch only. It never retains raw extraData
// and is discarded before the next batch, keeping migration memory bounded.
export class MigrationBatch {
  private entities = new Map<string, { signature: string; id: number }>();
  private scopes = new Map<number, string>();
  private contents = new Map<string, number>();
  private contentBytes = 0;
  private states = new Map<number, string | null>();
  constructor(
    private db: Connection,
    private repository: ActivityRepository,
  ) {}
  async sync(item: ItemData, parentID?: number | null) {
    const key = identity(item);
    if (item.localID !== undefined) {
      const scope = this.scopes.get(item.localID);
      if (scope !== undefined && scope !== key) {
        this.entities.clear();
        this.states.clear();
      }
      this.scopes.set(item.localID, key);
    }
    const signature = stableJSON({ item, parentID });
    const previous = this.entities.get(key);
    if (previous?.signature === signature) return previous.id;
    const id = await this.repository.syncItem(item, parentID);
    this.entities.set(key, { signature, id });
    return id;
  }
  async content(body: string, format: string) {
    const key = format + "\0" + body;
    const cached = this.contents.get(key);
    if (cached !== undefined) return cached;
    const id = await this.repository.putContent(body, format);
    // Large unique notes continue through SQLite rather than filling memory.
    if (this.contentBytes + key.length * 2 <= 2 * 1024 * 1024) {
      this.contents.set(key, id);
      this.contentBytes += key.length * 2;
    }
    return id;
  }
  async updateState(id: number, changes: Record<string, any>) {
    if (!this.states.has(id)) {
      this.states.set(
        id,
        (
          await this.repository.one("SELECT state_json FROM items WHERE id=?", [
            id,
          ])
        ).state_json,
      );
    }
    const previous = this.states.get(id) ?? null;
    const next = stableJSON({ ...JSON.parse(previous || "{}"), ...changes });
    if (next !== previous) {
      await this.db.queryAsync("UPDATE items SET state_json=? WHERE id=?", [
        next,
        id,
      ]);
      this.states.set(id, next);
    }
  }
}
