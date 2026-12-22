import { SaxesParser, type SaxesTagNS } from "saxes";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

const ignored = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "svg",
  "math",
  "iframe",
  "object",
  "embed",
  "img",
  "picture",
  "video",
  "audio",
  "form",
]);
const blocks = new Set([
  "p",
  "div",
  "br",
  "li",
  "section",
  "h1",
  "h2",
  "h3",
  "h4",
  "tr",
  "td",
]);
const textFields = new Set([
  "title",
  "description",
  "author",
  "dc:creator",
  "content:encoded",
]);
function fieldName({ uri, local }: SaxesTagNS) {
  if (!uri) return local;
  if (uri === "http://purl.org/dc/elements/1.1/" && local === "creator")
    return "dc:creator";
  if (uri === "http://purl.org/rss/1.0/modules/content/" && local === "encoded")
    return "content:encoded";
  return "";
}
function compact(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

// Some feeds use nested XML, others HTML inside CDATA. Extract visible
// text from both. Never insert any upstream tag or attribute into the output.
function plain(text: string) {
  if (!/[<&]/.test(text)) return compact(text);
  const pieces: string[] = [];
  function visit(node: DefaultTreeAdapterTypes.Node, depth: number) {
    if (depth > 32) throw Error("Deep HTML");
    const name = "tagName" in node ? node.tagName : "";
    if (ignored.has(name)) return;
    if ("value" in node) pieces.push(node.value);
    if (blocks.has(name)) pieces.push(" ");
    if ("childNodes" in node)
      for (const child of node.childNodes) visit(child, depth + 1);
    if (blocks.has(name)) pieces.push(" ");
  }
  visit(parseFragment(text), 0);
  const decoded = compact(pieces.join(""));
  if (/[\p{Cc}\uFFFE\uFFFF]/u.test(decoded))
    throw Error("Invalid character in HTML");
  return decoded;
}

export const maxFeedBytes = 4 * 1024 * 1024;

// Zotero's extension sandbox need not provide TextEncoder. Count only when
// the UTF-16 length alone cannot establish the UTF-8 bound.
function fits(xml: string) {
  if (typeof xml !== "string" || xml.length > maxFeedBytes) return false;
  if (xml.length * 3 <= maxFeedBytes) return true;
  let bytes = xml.length;
  for (const char of xml) {
    const code = char.codePointAt(0)!;
    // A supplementary character already contributed two UTF-16 code units.
    if (code > 0x7f) bytes += code <= 0x7ff ? 1 : 2;
    if (bytes > maxFeedBytes) return false;
  }
  return true;
}

export type RSSEntry = {
  title: string;
  guid: string;
  link: string;
  authors: string[];
  description?: string;
  pubdate?: string;
  pubDate?: string;
};

type Fields = Record<string, string | undefined>;

// Read only direct channel and item fields. Extension elements cannot
// supply identifiers and the caller never receives a partial document.
export function readRSS(xml: string, dateField: "pubdate" | "pubDate") {
  if (!fits(xml)) throw Error("Oversized RSS");
  if (dateField !== "pubDate" && dateField !== "pubdate")
    throw Error("Unexpected RSS date field");
  const parser = new SaxesParser({ xmlns: true });
  const channel: Fields = {};
  const entries: RSSEntry[] = [];
  let item:
    | { fields: Fields; authors: string[]; creators: string[] }
    | undefined;
  let field: { name: string; depth: number; value: string } | undefined;
  let depth = 0,
    skip = 0,
    channels = 0,
    nodes = 0;
  const text = (part: string) => {
    if (!field || skip) return;
    field.value += part;
    if (field.value.length > 65536) throw Error("Oversized RSS field");
  };
  parser.on("doctype", () => {
    throw Error("DTD not supported");
  });
  parser.on("opentag", (tag) => {
    const name = fieldName(tag);
    depth++;
    if (++nodes > 50000 || depth > 32) throw Error("Too complex RSS");
    if (
      depth === 1 &&
      (name !== "rss" || tag.attributes.version?.value !== "2.0")
    )
      throw Error("Expected RSS 2.0");
    if (depth === 2 && (name !== "channel" || ++channels !== 1))
      throw Error("Expected one channel");
    if (field) {
      if (!textFields.has(field.name)) throw Error("Nested identifier");
      if (!skip && ignored.has(tag.local.toLowerCase())) skip = depth;
      if (blocks.has(tag.local)) text(" ");
    } else if (depth === 3 && name === "item") {
      if (entries.length >= 200) throw Error("Too many items");
      item = { fields: {}, authors: [], creators: [] };
    } else if (
      (depth === 3 && (name === "title" || name === "link")) ||
      (depth === 4 &&
        item &&
        (textFields.has(name) ||
          name === "guid" ||
          name === "link" ||
          name === dateField))
    ) {
      field = { name, depth, value: "" };
    }
  });
  parser.on("text", text);
  parser.on("cdata", text);
  parser.on("closetag", (tag) => {
    if (depth === skip) skip = 0;
    if (field?.depth === depth) {
      const { name, value } = field;
      const v = textFields.has(name) ? plain(value) : value.trim();
      if (item && (name === "author" || name === "dc:creator")) {
        if (v) (name === "author" ? item.authors : item.creators).push(v);
      } else {
        const record = item?.fields ?? channel;
        if (Object.hasOwn(record, name)) throw Error("Ambiguous field");
        record[name] = v;
      }
      field = undefined;
    } else if (item && depth === 3) {
      const { title, guid, link, description } = item.fields;
      if (!title || !link || !guid) throw Error("Invalid article");
      entries.push({
        title,
        link,
        guid,
        authors: item.authors.length ? item.authors : item.creators,
        description: description || item.fields["content:encoded"],
        [dateField]: item.fields[dateField],
      });
      item = undefined;
    } else if (blocks.has(tag.local)) text(" ");
    depth--;
  });
  parser.write(xml).close();
  const { title, link } = channel;
  if (!entries.length || !title || !link) throw Error("Empty RSS");
  return { channel: { title, link }, entries };
}
