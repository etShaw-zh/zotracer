/** Timestamp-backed Chartero evidence. Aggregate counters cannot establish dates. */
export interface CharteroRecord {
  numPages?: number;
  pages: Record<string, { p: Record<string, number> }>;
}
export interface ParsedCharteroNote {
  attachmentKey: string;
  record: CharteroRecord;
}
export interface CharteroSegment {
  start: number;
  end: number;
  page: number;
}
export interface CharteroDay {
  day: string;
  start: number;
  end: number;
  seconds: number;
  pages: number[];
  segments: CharteroSegment[];
}
const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const MAX_SECONDS = 24 * 60 * 60;
function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (all, entity: string) => {
      const named: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
      };
      if (entity[0] !== "#") return named[entity.toLowerCase()] ?? all;
      const n =
        entity[1].toLowerCase() === "x"
          ? parseInt(entity.slice(2), 16)
          : Number(entity.slice(1));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : all;
    },
  );
}
export function parseCharteroNote(note: string): ParsedCharteroNote | null {
  if (typeof note !== "string") return null;
  // Only recognized formatting wrappers are removed, before entity decoding.
  const text = decodeEntities(
    note
      .replace(/<br\s*\/?\s*>|<\/(?:p|div|pre)>/gi, "\n")
      .replace(
        /<\/?(?:p|div|pre|span|strong|em|b|i|code)(?:\s+[^<>]*)?>/gi,
        "",
      ),
  ).trim();
  const match = /^chartero#([A-Z0-9]{8})\s*\n\s*([\s\S]+)$/.exec(text);
  if (!match) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(match[2]);
  } catch {
    return null;
  }
  if (!object(raw) || !object(raw.pages)) return null;
  const record: CharteroRecord = { pages: {} };
  if (
    typeof raw.numPages === "number" &&
    Number.isSafeInteger(raw.numPages) &&
    raw.numPages > 0
  )
    record.numPages = raw.numPages;
  for (const [page, data] of Object.entries(raw.pages)) {
    if (
      !/^(0|[1-9]\d*)$/.test(page) ||
      !Number.isSafeInteger(Number(page)) ||
      !object(data) ||
      !object(data.p)
    )
      continue;
    const p: Record<string, number> = {};
    for (const [stamp, seconds] of Object.entries(data.p)) {
      if (
        !/^[1-9]\d*$/.test(stamp) ||
        !Number.isSafeInteger(Number(stamp)) ||
        Number(stamp) > 8640000000000 ||
        typeof seconds !== "number" ||
        !Number.isFinite(seconds) ||
        seconds <= 0 ||
        seconds > MAX_SECONDS
      )
        continue;
      p[stamp] = seconds;
    }
    if (Object.keys(p).length) record.pages[page] = { p };
  }
  return { attachmentKey: match[1], record };
}
/** Intervals use milliseconds; seconds is their union, including split-pane overlap. */
export function charteroDays(
  parsed: ParsedCharteroNote,
  nowMS = Date.now(),
): CharteroDay[] {
  if (!Number.isFinite(nowMS)) return [];
  const days = new Map<string, CharteroDay>();
  for (const [page, data] of Object.entries(parsed.record.pages)) {
    for (const [stamp, duration] of Object.entries(data.p)) {
      let start = Number(stamp) * 1000;
      if (
        !Number.isFinite(start) ||
        start <= 0 ||
        start > nowMS ||
        !Number.isFinite(duration) ||
        duration <= 0 ||
        duration > MAX_SECONDS
      )
        continue;
      const end = Math.min(start + duration * 1000, nowMS);
      while (start < end) {
        const date = new Date(start);
        const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        const midnight = new Date(
          date.getFullYear(),
          date.getMonth(),
          date.getDate() + 1,
        ).getTime();
        const stop = Math.min(end, midnight);
        if (!Number.isFinite(stop) || stop <= start) break;
        let entry = days.get(day);
        if (!entry) {
          entry = {
            day,
            start,
            end: stop,
            seconds: 0,
            pages: [],
            segments: [],
          };
          days.set(day, entry);
        }
        entry.start = Math.min(entry.start, start);
        entry.end = Math.max(entry.end, stop);
        entry.segments.push({ start, end: stop, page: Number(page) });
        start = stop;
      }
    }
  }
  for (const day of days.values()) {
    day.segments.sort(
      (a, b) => a.start - b.start || a.end - b.end || a.page - b.page,
    );
    day.pages = [...new Set(day.segments.map((s) => s.page))].sort(
      (a, b) => a - b,
    );
    let end = -Infinity;
    for (const segment of day.segments) {
      day.seconds +=
        Math.max(0, segment.end - Math.max(segment.start, end)) / 1000;
      end = Math.max(end, segment.end);
    }
  }
  return [...days.values()].sort((a, b) => a.start - b.start);
}

export interface StoredCharteroSegment extends CharteroSegment {
  attachmentKey: string;
}
/** Compact same-page segments, then union all pages/attachments for elapsed time. */
export function mergeCharteroSegments(segments: StoredCharteroSegment[]) {
  const pages = new Map<string, StoredCharteroSegment[]>();
  for (const segment of segments) {
    if (
      !Number.isFinite(segment.start) ||
      !Number.isFinite(segment.end) ||
      segment.end <= segment.start
    )
      continue;
    const key = `${segment.attachmentKey}:${segment.page}`;
    if (!pages.has(key)) pages.set(key, []);
    pages.get(key)!.push({ ...segment });
  }
  const compact: StoredCharteroSegment[] = [];
  for (const list of pages.values()) {
    list.sort((a, b) => a.start - b.start || a.end - b.end);
    let last: StoredCharteroSegment | undefined;
    for (const segment of list) {
      if (last && segment.start <= last.end)
        last.end = Math.max(last.end, segment.end);
      else {
        last = { ...segment };
        compact.push(last);
      }
    }
  }
  compact.sort(
    (a, b) =>
      a.start - b.start ||
      a.end - b.end ||
      a.attachmentKey.localeCompare(b.attachmentKey) ||
      a.page - b.page,
  );
  let end = -Infinity,
    seconds = 0;
  for (const segment of compact) {
    seconds += Math.max(0, segment.end - Math.max(segment.start, end)) / 1000;
    end = Math.max(end, segment.end);
  }
  return {
    segments: compact,
    seconds,
    pages: [...pages.values()]
      .map((list) => ({
        attachmentKey: list[0].attachmentKey,
        page: list[0].page,
      }))
      .sort(
        (a, b) =>
          a.attachmentKey.localeCompare(b.attachmentKey) || a.page - b.page,
      ),
  };
}
