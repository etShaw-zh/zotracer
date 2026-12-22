import { readRSS, type RSSEntry } from "./rss.ts";
import { resolveRule, type FeedSource } from "./rules.ts";

export type { FeedSource } from "./rules.ts";

// Use the publisher's calendar day. Converting the timestamp to UTC first
// can move an issue or online publication into the previous day.
function publicationDay(value?: string) {
  if (
    !value ||
    !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value))
  )
    throw Error("Invalid publication date");
  const day = value.slice(0, 10);
  if (new Date(day).toISOString().slice(0, 10) !== day)
    throw Error("Invalid calendar day");
  return day;
}

function frontiersDoi({ link, guid }: RSSEntry, code: string) {
  const match =
    /^https:\/\/www\.frontiersin\.org\/articles\/(10\.3389\/([a-z]+)\.[a-z0-9]+(?:[.-][a-z0-9]+)*)$/i.exec(
      link,
    );
  if (!match || guid !== link || match[2] !== code)
    throw Error("Invalid Frontiers article");
  return match[1];
}

function springerDoi({ link, guid }: RSSEntry, code: string) {
  const match =
    /^https:\/\/link\.springer\.com\/article\/([a-z0-9_-][a-z0-9._-]*(?:\/[a-z0-9_-][a-z0-9._-]*)?)$/i.exec(
      link,
    );
  if (!match) throw Error("Invalid Springer article");
  if (!/^10\.\d{4,9}\//.test(guid)) {
    // An opaque item key is not evidence for a DOI.
    if (
      match[1].includes("/") ||
      !/^(?:[a-z0-9][a-z0-9._-]*|urn:[a-z0-9-]+:[a-z0-9][a-z0-9._:-]*)$/i.test(
        guid,
      )
    )
      throw Error("Unexpected Springer identifier");
    return "";
  }
  const prefix = "10.1007/s" + code + "-";
  if (
    guid !== match[1] ||
    !guid.startsWith(prefix) ||
    !/^[a-z0-9]/i.test(guid.slice(prefix.length))
  )
    throw Error("Mismatched Springer DOI");
  return guid;
}

// Pure, all-or-nothing conversion. No XML serialization, I/O, clock, ID
// remapping or modification of the official subscription on this path.
export function normalizeFeed(
  source: FeedSource,
  input: string,
  template: unknown,
) {
  try {
    const rule = resolveRule(source, template);
    if (!rule) return null;
    const { fields, code, date } = rule;
    const { channel, entries } = readRSS(input, date.field);
    const frontiers = rule.platform === "frontiers";
    if (
      frontiers
        ? !channel.title.startsWith(source.journal + " |") ||
          channel.link !== source.homepage
        : channel.title !== "Latest Results" ||
          !/^https?:\/\/link\.springer\.com\/?$/.test(channel.link)
    )
      return null;
    const ids = new Set<string>(),
      links = new Set<string>();
    const items = entries.map((entry) => {
      const { guid, link: url, title, authors, description = "" } = entry;
      if (
        guid.length > 2048 ||
        title.length > 2048 ||
        url.length > 4096 ||
        authors.length > 128 ||
        authors.some((a) => a.length > 512) ||
        ids.has(guid) ||
        links.has(url)
      )
        throw Error("Invalid or duplicate article");
      ids.add(guid);
      links.add(url);
      // Validate the article identity even if a template omits DOI output.
      const doi = frontiers
        ? frontiersDoi(entry, code)
        : springerDoi(entry, code);
      return {
        guid,
        title,
        url,
        authors: fields.has("authors") ? authors : [],
        date: publicationDay(entry[date.field]),
        doi: fields.has("doi") ? doi : "",
        journal: fields.has("journal") ? source.journal : "",
        issn: fields.has("issn") ? source.issn : "",
        abstract:
          fields.has("abstract") && !/^null$/i.test(description)
            ? description
            : "",
      };
    });
    return {
      sourceId: source.sourceId,
      adapterId: rule.adapterId,
      version: rule.version,
      dateMeaning: date.meaning,
      items,
    };
  } catch {
    // The original feed remains the caller's fallback. Never expose raw XML
    // or exception messages from third-party parsers.
    return null;
  }
}
