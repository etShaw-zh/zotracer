import { SaxesParser } from "saxes";
import { parseFragment } from "parse5";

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
function fieldName({ uri, local }) {
  if (!uri) return local;
  if (uri === "http://purl.org/dc/elements/1.1/" && local === "creator")
    return "dc:creator";
  if (uri === "http://purl.org/rss/1.0/modules/content/" && local === "encoded")
    return "content:encoded";
  return "";
}
function compact(value) {
  return value.replace(/\s+/gu, " ").trim();
}

// Some feeds use nested XML, others HTML inside CDATA. Extract visible
// text from both. Never insert any upstream tag or attribute into the output.
function plain(text) {
  if (!/[<&]/.test(text)) return compact(text);
  const pieces = [];
  function visit(node, depth) {
    if (depth > 32) throw Error("Deep HTML");
    const name = node.tagName;
    if (ignored.has(name)) return;
    if (node.nodeName === "#text") pieces.push(node.value);
    if (blocks.has(name)) pieces.push(" ");
    for (const child of node.childNodes ?? []) visit(child, depth + 1);
    if (blocks.has(name)) pieces.push(" ");
  }
  visit(parseFragment(text), 0);
  const decoded = compact(pieces.join(""));
  if (/[\p{Cc}\uFFFE\uFFFF]/u.test(decoded))
    throw Error("Invalid character in HTML");
  return decoded;
}

// Parse only direct channel/item fields. Unknown extension elements cannot
// supply a title, link or GUID. A partial parse must never replace a cache.
export function readRSS(xml, adapter) {
  const parser = new SaxesParser({ xmlns: true });
  const channel = Object.create(null);
  const entries = [];
  let depth = 0;
  let item,
    field,
    skip = 0,
    channels = 0,
    nodes = 0;
  const text = (part) => {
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
      item = { authors: [], creators: [] };
    } else if (
      (depth === 3 && ["title", "link"].includes(name)) ||
      (depth === 4 &&
        item &&
        (textFields.has(name) ||
          ["guid", "link", adapter.dateField].includes(name)))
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
      const record = item ?? channel;
      const v = textFields.has(name) ? plain(value) : value.trim();
      if (name === "author" || name === "dc:creator") {
        if (v) (name === "author" ? record.authors : record.creators).push(v);
      } else {
        if (Object.hasOwn(record, name)) throw Error("Ambiguous field");
        record[name] = v;
      }
      field = undefined;
    } else if (item && depth === 3) {
      if (!item.authors.length) item.authors = item.creators;
      item.description ||= item["content:encoded"];
      entries.push(item);
      item = undefined;
    } else if (blocks.has(tag.local)) text(" ");
    depth--;
  });
  parser.write(xml).close();
  if (!entries.length || !channel.title || !channel.link)
    throw Error("Empty RSS");
  return { channel, entries };
}
