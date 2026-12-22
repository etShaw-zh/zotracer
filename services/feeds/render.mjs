import { normalizeFeed } from "../../src/modules/feeds/normalize.ts";
import frontiers from "../../registry/adapters/frontiers-rss.json" with { type: "json" };
import springer from "../../registry/adapters/springer-rss.json" with { type: "json" };

// Only the service and the isolated replay probe serialize adapted XML.
const adapters = new Map(
  [frontiers, springer].map((rule) => [rule.platform, rule]),
);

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
    '<guid isPermaLink="false">' + escape(guid) + "</guid>",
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

// Only independent subscriptions change the upstream identifier.
export function renderFeed(source, input, guidFor) {
  const normalized = normalizeFeed(source, input, adapters.get(source.adapter));
  if (!normalized) throw Error("Invalid feed or incompatible adapter");
  const { journal } = source;
  const ids = new Set();
  const items = normalized.items.map((item) => {
    const guid = guidFor(item.guid);
    if (!guid || ids.has(guid)) throw Error("Invalid mapped GUID");
    ids.add(guid);
    return { ...item, guid };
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
