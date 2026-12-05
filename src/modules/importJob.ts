import type { HistoryState } from "./db/history-backfill";
export interface ImportSource<T, C extends { id: number }> {
  sourceKey: string;
  describe(): Promise<{ upperBound: number; total: number }>;
  read(cursor: number, upperBound: number, limit: number): Promise<C[]>;
  prepare(candidate: C): Promise<T>;
}
export interface ImportStore<T> {
  read(): Promise<HistoryState | null>;
  save(state: HistoryState): Promise<HistoryState>;
  commit(entries: Array<{ cursor: number; value: T }>): Promise<HistoryState>;
}
export async function runImportJob<T, C extends { id: number }>(
  store: ImportStore<T>,
  source: ImportSource<T, C>,
  options: {
    force?: boolean;
    ruleVersion: number;
    isStopped?: () => boolean;
    yield?: () => Promise<void>;
  },
): Promise<HistoryState | null> {
  const stopped = options.isStopped || (() => false);
  const pause =
    options.yield ||
    (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  let state = await store.read();
  if (stopped()) return state;
  if (
    !options.force &&
    state?.ruleVersion === options.ruleVersion &&
    state.sourceKey === source.sourceKey &&
    state.status === "complete"
  )
    return state;
  try {
    if (
      options.force ||
      !state ||
      state.ruleVersion !== options.ruleVersion ||
      state.sourceKey !== source.sourceKey
    ) {
      const bounds = await source.describe();
      if (stopped()) return state;
      if (
        !Number.isSafeInteger(bounds.upperBound) ||
        bounds.upperBound < 0 ||
        !Number.isSafeInteger(bounds.total) ||
        bounds.total < 0
      )
        throw new Error("Invalid import source bounds");
      state = await store.save({
        ruleVersion: options.ruleVersion,
        sourceKey: source.sourceKey,
        status: "running",
        cursor: 0,
        ...bounds,
        processed: 0,
        imported: 0,
        skipped: 0,
        startedAt: Date.now(),
        updatedAt: Date.now(),
        completedAt: null,
        error: "",
      });
    } else
      state = await store.save({
        ...state,
        status: "running",
        error: "",
        updatedAt: Date.now(),
      });
    while (!stopped()) {
      const rows = await source.read(state.cursor, state.upperBound, 25);
      if (stopped()) return state;
      if (!rows.length)
        return store.save({
          ...state,
          status: "complete",
          completedAt: Date.now(),
          updatedAt: Date.now(),
        });
      const entries: Array<{ cursor: number; value: T }> = [];
      let cursor = state.cursor;
      for (const row of rows) {
        if (
          row.id <= cursor ||
          row.id > state.upperBound ||
          !Number.isSafeInteger(row.id)
        )
          throw new Error("Invalid history recovery cursor");
        const value = await source.prepare(row);
        if (stopped()) return state;
        entries.push({ cursor: row.id, value });
        cursor = row.id;
      }
      if (stopped()) return state;
      state = await store.commit(entries);
      await pause();
    }
    return state;
  } catch (error) {
    if (stopped()) return state;
    // A failed transaction leaves its cursor unchanged. Resume from durable state.
    const saved = (await store.read()) || {
      ruleVersion: 0,
      sourceKey: source.sourceKey,
      status: "failed" as const,
      cursor: 0,
      upperBound: 0,
      total: 0,
      imported: 0,
      skipped: 0,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null,
      error: "",
    };
    if (saved)
      await store.save({
        ...saved,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        updatedAt: Date.now(),
      });
    throw error;
  }
}
