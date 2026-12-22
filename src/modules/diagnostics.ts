// Feedback diagnostics deliberately do not collect raw Zotero logs. Only these
// technical events and integer fields may cross the feedback boundary.
const EVENTS = new Set([
  "storage.starting",
  "storage.ready",
  "storage.failed",
  "storage.stopping",
  "history.failed",
  "chartero.failed",
  "metadata.failed",
  "dashboard.open",
  "dashboard.load",
  "dashboard.failed",
  "feedback.schema.failed",
  "registry.failed",
  "update.checking",
  "update.downloading",
  "update.installing",
  "update.complete",
  "update.failed",
]);
type Entry = {
  at: string;
  event: string;
  code?: number;
  schemaVersion?: number;
};
export class DiagnosticLog {
  private entries: Entry[] = [];
  record(event: string, detail: Record<string, unknown> = {}): void {
    if (!EVENTS.has(event)) return;
    const entry: Entry = { at: new Date().toISOString(), event };
    for (const field of ["code", "schemaVersion"] as const) {
      const value = detail[field];
      if (typeof value === "number" && Number.isSafeInteger(value))
        entry[field] = value;
    }
    this.entries.push(entry);
    if (this.entries.length > 50) this.entries.shift();
  }
  snapshot(): Entry[] {
    return this.entries.slice(-20).map((entry) => ({ ...entry }));
  }
}
