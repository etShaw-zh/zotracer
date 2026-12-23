/* global URL */
const maxBytes = 1024 * 1024;
const maxPapers = 5;

// Apply the catalog's public-address rules again before network or UI use.
// Only the user's clipboard and explicit article links may use plain HTTP.
function webURL(raw, allowHttp, article = false) {
  if (
    typeof raw !== "string" ||
    raw.length > 4096 ||
    !/^https?:\/\/[^/\\\s]/i.test(raw) ||
    /[\\\s\p{Cc}]/u.test(raw) ||
    (!article && raw.includes("#"))
  )
    return "";
  try {
    const url = new URL(raw);
    if (
      (!allowHttp && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) ||
      /\.(?:localhost|local|internal|lan|home|home\.arpa|onion)$/i.test(
        url.hostname,
      )
    )
      return "";
    for (const key of url.searchParams.keys()) {
      if (
        /^(?:(?:access[_-]?)?token|api[_-]?key|auth|password|secret|signature|x-amz-signature)$/i.test(
          key,
        )
      )
        return "";
    }
    return url.href;
  } catch {
    return "";
  }
}

export function safeFeedURL(raw, { allowHttp = false } = {}) {
  return webURL(raw, allowHttp);
}

// RSS descriptions often contain escaped HTML or CDATA. Never parse that
// markup as HTML, load its resources or pass nodes to the dashboard.
const entities = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function plain(value, limit) {
  return value
    .slice(0, limit * 8)
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi,
      (_, code) => {
        if (code[0] !== "#") return entities[code.toLowerCase()];
        const n = Number(code.slice(1).replace(/^x/i, "0x"));
        return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff)
          ? String.fromCodePoint(n)
          : " ";
      },
    )
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function paper(item) {
  const fields = Array.from(item.children);
  function text(limit, ...names) {
    for (const name of names) {
      const node = fields.find((field) => field.localName === name);
      if (node?.textContent.trim()) return plain(node.textContent, limit);
    }
    return "";
  }
  const authors = fields
    .filter((field) => ["creator", "author"].includes(field.localName))
    .slice(0, 12)
    .map((author) => {
      const name = Array.from(author.children).find(
        (c) => c.localName === "name",
      );
      return plain((name ?? author).textContent, 120);
    })
    .filter(Boolean);
  let url = "";
  for (const link of fields) {
    if (link.localName !== "link") continue;
    const rel = link.getAttribute("rel");
    if (rel && rel !== "alternate") continue;
    url = webURL(
      link.getAttribute("href") || link.textContent.trim(),
      true,
      true,
    );
    if (url) break;
  }
  let doi = "";
  for (const field of fields) {
    const local = String(field.localName ?? "")
      .split(":")
      .pop()
      .toLowerCase();
    if (!["doi", "identifier"].includes(local)) continue;
    const match = /10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/.exec(
      field.textContent.trim(),
    );
    if (match) {
      doi = plain(match[0], 256);
      break;
    }
  }
  return {
    title: text(300, "title"),
    authors: authors.join(", ").slice(0, 300),
    date: text(
      80,
      "published",
      "pubDate",
      "pubdate",
      "date",
      "publicationDate",
      "updated",
    ),
    abstract: text(
      600,
      "summary",
      "description",
      "abstract",
      "encoded",
      "content",
    ),
    ...(doi ? { doi } : {}),
    url,
  };
}

// Apply the same display and URL limits to an already parsed official feed.
// A Radar preview never needs a second publisher request.
export function previewItems(items) {
  const field = (value, limit) => plain(String(value ?? ""), limit);
  return items.slice(0, maxPapers).map((entry) => ({
    title: field(entry.title, 300),
    authors: entry.authors
      .slice(0, 12)
      .map((author) => field(author, 120))
      .join(", ")
      .slice(0, 300),
    date: field(entry.date, 80),
    abstract: field(entry.abstract, 600),
    doi: field(entry.doi, 4096),
    journal: field(entry.journal, 300),
    issn: field(entry.issn, 16),
    url: webURL(entry.url, false, true),
  }));
}

function parse(xml, win) {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) throw Error();
  const doc = new win.DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error();
  const root = doc.documentElement;
  let parent = root;
  if (root.localName === "rss")
    parent = Array.from(root.children).find(
      (node) => node.localName === "channel",
    );
  else if (root.localName !== "feed" && root.localName !== "RDF") throw Error();
  if (!parent) throw Error();
  const itemName = root.localName === "feed" ? "entry" : "item";
  const rows = [];
  let total = 0;
  for (const item of parent.children) {
    if (item.localName !== itemName) continue;
    total++;
    if (rows.length < maxPapers) rows.push(paper(item));
  }
  return { rows, total };
}

function previewError(code) {
  return Object.assign(new Error("Preview unavailable"), { code });
}

async function readXML(response, url, win, signal, classify = previewError) {
  if (response.redirected || (response.url && response.url !== url))
    throw classify("redirect");
  if (response.status === 429) throw classify("rate-limited");
  if ([401, 403].includes(response.status)) throw classify("login-page");
  if (response.status !== 200) throw classify("other");
  const type = response.headers?.get?.("content-type") ?? "";
  if (/\btext\/html\b/i.test(type)) throw classify("login-page");
  if (!response.body) throw classify("other");
  if (Number(response.headers.get("content-length")) > maxBytes)
    throw classify("too-large");
  // Count decoded response bytes even for compressed or chunked feeds.
  const reader = response.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const bytes = new Uint8Array(maxBytes);
    let size = 0;
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > maxBytes) {
        cancel();
        throw classify("too-large");
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    if (signal.aborted) throw classify("cancelled");
    let xml;
    try {
      xml = new win.TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, size),
      );
    } catch {
      throw classify("invalid-xml");
    }
    return xml;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function previewFeedDetails(raw, { win, signal }) {
  const url = safeFeedURL(raw);
  if (!url) throw previewError("invalid-url");
  if (signal?.aborted) throw previewError("cancelled");
  const controller = new win.AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  const timeout = () => {
    timedOut = true;
    controller.abort();
  };
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = win.setTimeout(timeout, 10_000);
  try {
    const response = await win.fetch(url, {
      method: "GET",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    const xml = await readXML(response, url, win, controller.signal);
    if (controller.signal.aborted)
      throw previewError(timedOut ? "timeout" : "cancelled");
    let parsed;
    try {
      parsed = parse(xml, win);
    } catch {
      // HTML login or error pages often arrive with an XML-ish parser root.
      throw previewError(
        /<\s*(?:html|!doctype\s+html)\b/i.test(xml)
          ? "login-page"
          : "invalid-xml",
      );
    }
    const items = parsed.rows;
    return {
      items,
      total: parsed.total,
      truncated: parsed.total > items.length,
    };
  } catch (error) {
    let failure;
    if (signal?.aborted) failure = "cancelled";
    else if (timedOut) failure = "timeout";
    else if (error?.code) failure = error.code;
    else if (/redirect/i.test(String(error?.message ?? "")))
      failure = "redirect";
    else failure = "network";
    throw previewError(failure);
  } finally {
    win.clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    cancel();
  }
}

export async function previewFeed(raw, options) {
  const result = await previewFeedDetails(raw, options);
  return result.items;
}
