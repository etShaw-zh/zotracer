import { createHash } from "node:crypto";
import { readRSS } from "./adapters/rss.mjs";
import { springer } from "./adapters/springer.mjs";
import { frontiers } from "./adapters/frontiers.mjs";

const adapters = new Map([
  ["springer", springer],
  ["frontiers", frontiers],
]);
function escape(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
function tag(key, value) {
  return value ? "<" + key + ">" + escape(value) + "</" + key + ">" : "";
}

function articleXML(item, source) {
  const { title, url, guid, authors, abstract, date, doi, journal, issn } =
    item;
  return [
    "<item>",
    tag("title", title),
    tag("link", url),
    '<guid isPermaLink="false">' + guid + "</guid>",
    tag("pubDate", new Date(date + "T00:00:00Z").toUTCString()),
    ...authors.map((name) => tag("dc:creator", name)),
    tag("dc:identifier", doi && "doi:" + doi),
    tag("dc:publisher", source.publisher),
    '<source url="' +
      escape(source.url).replaceAll('"', "&quot;") +
      '">' +
      escape(journal) +
      "</source>",
    tag("prism:publicationName", journal),
    tag("prism:issn", issn),
    // RSS descriptions are HTML in XML. Escape plain text for both layers.
    tag("description", escape(abstract)),
    "</item>",
  ]
    .filter(Boolean)
    .join("\n");
}

function publicationDay(raw) {
  // Preserve the publisher's calendar day, never substitute the fetch date.
  const day = raw?.slice(0, 10);
  if (
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(
      raw,
    ) ||
    !Number.isFinite(Date.parse(raw)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw Error("Invalid publication date");
  return day;
}

export function normalizeFeed(source, input) {
  const adapter = adapters.get(source.adapter);
  if (!adapter) throw Error("Unknown adapter");
  const { channel, entries } = readRSS(input, adapter);
  if (!adapter.channel(channel, source)) throw Error("Unexpected channel");
  const ids = new Set(),
    links = new Set();
  const { journal, issn, sourceId } = source;
  const items = entries.map((entry) => {
    const {
      title,
      link: url,
      guid: original,
      authors,
      description = "",
    } = entry;
    if (
      !title ||
      !url ||
      !original ||
      original.length > 2048 ||
      title.length > 2048 ||
      url.length > 4096 ||
      authors.length > 128 ||
      authors.some((a) => a.length > 512)
    )
      throw Error("Invalid article");
    const doi = adapter.article(entry, source);
    const date = publicationDay(entry[adapter.dateField]);
    // Zotero looks up GUIDs across all subscriptions. Keep an independent
    // namespace even if an official and an adapted feed coexist.
    const guid =
      "urn:zotracer:" +
      sourceId +
      ":" +
      createHash("sha256").update(original).digest("hex");
    if (ids.has(guid) || links.has(url)) throw Error("Duplicate article");
    ids.add(guid);
    links.add(url);
    return {
      guid,
      title,
      url,
      authors,
      date,
      doi,
      journal,
      issn,
      abstract: /^null$/i.test(description) ? "" : description,
    };
  });
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:prism="http://prismstandard.org/namespaces/basic/2.0/">',
    "<channel>",
    tag("title", journal),
    tag("link", source.homepage),
    tag("description", journal + " · RSS adapted by ZoTracer"),
    tag("generator", "ZoTracer"),
    "<ttl>60</ttl>",
    ...items.map((item) => articleXML(item, source)),
    "</channel>",
    "</rss>",
    "",
  ].join("\n");
  return { xml, items };
}
