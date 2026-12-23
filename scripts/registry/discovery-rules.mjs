// Offline maintainer rules. A registry edit may narrow a platform's hosts,
// but extending that set or adding a new operation requires a code review.
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";
import { parseDocument } from "yaml";
import { normalizeIssn } from "./issn.mjs";
import { validator } from "./schema.mjs";
import { checkPublicUrl } from "./validate.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
const platforms = {
  springer: {
    operations: ["springer-search"],
    hosts: ["link.springer.com"],
  },
  frontiers: {
    operations: ["frontiers-rss"],
    hosts: ["www.frontiersin.org"],
  },
  ojs: {
    operations: ["ojs-alternate"],
    hosts: [
      "academic-publishing.org",
      "ajet.org.au",
      "cie.asu.edu",
      "cje-rce.ca",
      "cjlt.ca",
      "epaa.asu.edu",
      "jofdl.nz",
      "journal.alt.ac.uk",
      "jtl.uwindsor.ca",
      "ojs.lib.uwo.ca",
      "olj.onlinelearningconsortium.org",
      "revistas.um.es",
      "www.ijede.ca",
      "www.irrodl.org",
    ],
  },
  plos: {
    operations: [
      "path-template",
      "query-template",
      "issn-template",
      "html-alternate",
      "rss-directory",
    ],
    hosts: ["journals.plos.org"],
  },
  nature: {
    operations: [
      "path-template",
      "query-template",
      "issn-template",
      "html-alternate",
      "rss-directory",
    ],
    hosts: ["www.nature.com"],
  },
};

function records(root, folder, kind) {
  const directory = join(root, folder);
  if (!lstatSync(directory).isDirectory())
    throw Error(folder + " must be a directory");
  const check = validator("discovery");
  return readdirSync(directory)
    .sort()
    .map((file) => {
      const path = join(directory, file);
      const stat = lstatSync(path);
      if (!file.endsWith(".yaml") || !stat.isFile() || stat.size > 65536)
        throw Error("Invalid discovery file in " + folder);
      const doc = parseDocument(readFileSync(path, "utf8"), {
        prettyErrors: false,
      });
      if (doc.errors.length || doc.warnings.length)
        throw Error(file + " invalid YAML");
      const record = doc.toJS({ maxAliasCount: 0 });
      if (
        !check(record) ||
        record.kind !== kind ||
        file !== record.id + ".yaml"
      )
        throw Error(file + " invalid discovery record or ID");
      return record;
    });
}

const genericPlaceholders = ["slug", "journalId", "issn"];
const placeholderRules = {
  slug: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  journalId: /^[1-9][0-9]{0,11}$/,
  issn: /^[0-9]{4}-?[0-9]{3}[0-9Xx]$/,
};
const sensitiveParam =
  /^(?:(?:access[_-]?)?token|api[_-]?key|auth|password|secret|signature|session|key|user)$/i;

function splitPathPattern(pattern, allowed = genericPlaceholders) {
  if (typeof pattern !== "string" || !pattern.startsWith("/")) return null;
  if (pattern.length > 160) return null;
  if (/[?#\s\\<>"'\x60%]/.test(pattern)) return null;
  const parts = pattern.slice(1).split("/");
  if (!parts.length) return null;
  const placeholders = [];
  for (const part of parts) {
    if (!part) return null;
    const match = /^\{([a-zA-Z0-9]+)\}$/.exec(part);
    if (match) {
      if (!allowed.includes(match[1])) return null;
      placeholders.push(match[1]);
    } else if (
      !/^[A-Za-z0-9._~-]+$/.test(part) ||
      part === "." ||
      part === ".."
    ) {
      return null;
    }
  }
  return { parts, placeholders };
}

function genericPathRoute(rule) {
  if (rule.formats) return null;
  const allowed = ["slug", "journalId"];
  const home = splitPathPattern(rule.homepagePath, allowed);
  const feed = splitPathPattern(rule.feedPath, allowed);
  if (!home || !feed) return null;
  const captures = new Set(home.placeholders);
  if (!captures.size || captures.size !== home.placeholders.length) return null;
  const used = new Set(feed.placeholders);
  if ([...used].some((name) => !captures.has(name))) return null;
  if ([...captures].some((name) => !used.has(name))) return null;
  return { home, feed };
}

function queryRoute(rule) {
  if (rule.formats) return null;
  const allowed = ["slug", "journalId"];
  const home = splitPathPattern(rule.homepagePath, allowed);
  if (
    !home ||
    !home.placeholders.length ||
    home.placeholders.length !== new Set(home.placeholders).size
  )
    return null;
  if (
    typeof rule.feedPath !== "string" ||
    !rule.feedPath.startsWith("/") ||
    rule.feedPath.length > 160 ||
    /[#\s\\<>"'\x60%]/.test(rule.feedPath)
  )
    return null;
  const index = rule.feedPath.indexOf("?");
  if (index < 1 || rule.feedPath.indexOf("?", index + 1) >= 0) return null;
  const path = rule.feedPath.slice(0, index);
  const query = rule.feedPath.slice(index + 1);
  if (!query) return null;
  const feedPath = splitPathPattern(path, allowed);
  if (!feedPath) return null;
  const captures = new Set(home.placeholders);
  const used = new Set(feedPath.placeholders);
  if ([...used].some((name) => !captures.has(name))) return null;
  const keys = new Set();
  for (const pair of query.split("&")) {
    const eq = pair.indexOf("=");
    if (eq <= 0 || eq === pair.length - 1) return null;
    const key = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (
      !/^[a-z][a-z0-9-]{0,30}$/.test(key) ||
      sensitiveParam.test(key) ||
      keys.has(key)
    )
      return null;
    keys.add(key);
    const placeholder = /^\{([a-zA-Z0-9]+)\}$/.exec(value);
    if (placeholder) {
      if (!allowed.includes(placeholder[1])) return null;
      if (!captures.has(placeholder[1])) return null;
      used.add(placeholder[1]);
    } else if (!/^[A-Za-z0-9._~-]{1,64}$/.test(value)) return null;
  }
  if ([...captures].some((name) => !used.has(name))) return null;
  return { home, path: feedPath, query, captures: home.placeholders };
}

function issnRoute(rule) {
  if (rule.formats) return null;
  const home = splitPathPattern(rule.homepagePath, ["issn"]);
  const feed = splitPathPattern(rule.feedPath, ["issn"]);
  if (!home || !feed) return null;
  if (
    !home.placeholders.includes("issn") ||
    home.placeholders.length !== 1 ||
    !feed.placeholders.includes("issn") ||
    feed.placeholders.some((name) => name !== "issn")
  )
    return null;
  return { home, feed };
}

// A reviewed template may change literal path segments, never the authority,
// parameter names or the syntax of a captured value. No dynamic regexes.
function validRoute({ operation, homepagePath, feedPath, formats }) {
  switch (operation) {
    case "frontiers-rss":
      return (
        !formats &&
        /^\/[a-z-]+\/\{slug\}$/.test(homepagePath) &&
        feedPath?.startsWith(homepagePath + "/") &&
        /^\/[a-z-]+\/\{slug\}(?:\/[a-z-]+){0,2}\/rss$/.test(feedPath)
      );
    case "springer-search":
      return (
        !formats &&
        /^\/[a-z-]+\/\{journalId\}$/.test(homepagePath) &&
        /^\/[a-z-]+\.rss\?facet-journal-id=\{journalId\}$/.test(feedPath)
      );
    case "ojs-alternate":
      return (
        Array.isArray(formats) &&
        formats.length > 0 &&
        homepagePath === undefined &&
        feedPath === undefined
      );
    case "html-alternate":
    case "rss-directory":
      return (
        Array.isArray(formats) &&
        formats.length > 0 &&
        homepagePath === undefined &&
        feedPath === undefined
      );
    case "path-template":
      return Boolean(genericPathRoute({ homepagePath, feedPath }));
    case "query-template":
      return Boolean(queryRoute({ homepagePath, feedPath }));
    case "issn-template":
      return Boolean(issnRoute({ homepagePath, feedPath }));
  }
  return false;
}

export function readDiscoveryRules(root = registry) {
  const publishers = new Map();
  for (const record of records(root, "publishers", "publisher")) {
    const platform = platforms[record.id];
    if (
      !platform ||
      record.hosts.some((host) => !platform.hosts.includes(host))
    )
      throw Error(record.id + " unsupported host");
    publishers.set(record.id, record);
  }
  const rules = [];
  for (const rule of records(root, "discovery", "discovery")) {
    const publisher = publishers.get(rule.platform);
    const platform = platforms[rule.platform];
    if (
      !publisher ||
      !platform ||
      !platform.operations.includes(rule.operation) ||
      (rule.equivalence && rule.operation !== "springer-search") ||
      !validRoute(rule)
    )
      throw Error(rule.id + " incompatible discovery operation");
    checkPublicUrl(rule.evidence, "evidence");
    if (!publisher.hosts.includes(new URL(rule.evidence).host))
      throw Error(rule.id + " unsupported evidence host");
    if (rule.status === "withdrawn" || publisher.status === "withdrawn")
      continue;
    if (rules.some((r) => r.platform === rule.platform))
      throw Error("Conflicting discovery templates for " + rule.platform);
    const active = { ...rule, hosts: publisher.hosts };
    const { homepage, html, expected } = rule.example;
    const { links } = discoverPage(homepage, html, [active]);
    if (
      links.length !== expected.length ||
      links.some((link, i) => link.feedUrl !== expected[i])
    )
      throw Error(rule.id + " example mismatch");
    rules.push(active);
  }
  return rules;
}

// Expand only reviewed literal alternatives, never strip parameters from
// native subscription URLs. One required ID and at most two optional pairs
// yield at most ten additional addresses in the existing v1 aliases field.
export function subscriptionAliases(homepage, source, rules) {
  if (
    !source.verification?.official ||
    !["active", "degraded"].includes(source.status)
  )
    return [];
  for (const rule of rules) {
    if (rule.equivalence?.scope !== source.scope) continue;
    const [link] = discoverPage(homepage, "", [rule]).links;
    if (!link || link.feedUrl !== source.officialUrl) continue;
    const [base, required] = link.feedUrl.split("?");
    const queries = [[required]];
    for (const [name, value] of Object.entries(
      rule.equivalence.optionalQuery,
    )) {
      const pair = name + "=" + value;
      for (const query of queries.slice()) {
        for (let i = 0; i <= query.length; i++)
          queries.push([...query.slice(0, i), pair, ...query.slice(i)]);
      }
    }
    return queries
      .slice(1)
      .map((q) => base + "?" + q.join("&"))
      .sort();
  }
  return [];
}

function ojsPath(host, path) {
  if (host === "revistas.um.es") return path === "/red";
  if (host === "cie.asu.edu")
    return /^\/ojs\/index\.php\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(path);
  return /^\/index\.php\/[A-Za-z0-9][A-Za-z0-9_-]*(?:\/en)?$/.test(path);
}

// A base element appearing later in the body can also affect relative targets.
function hasBase(document) {
  const stack = [document];
  while (stack.length) {
    const node = stack.pop();
    if (node.tagName === "base") return true;
    for (const child of node.childNodes ?? []) stack.push(child);
  }
  return false;
}

function ojsLinks(html, homepage, path, formats) {
  if (typeof html !== "string" || !html || Buffer.byteLength(html) > 2000000)
    return [];
  // The parser builds an inert document. Ignore body, script and template content.
  const document = parse(html);
  const root = document.childNodes.find((node) => node.tagName === "html");
  const head = root?.childNodes.find((node) => node.tagName === "head");
  if (!head || hasBase(document)) return [];
  const found = new Set();
  for (const node of head.childNodes) {
    if (node.tagName !== "link") continue;
    const { rel, type, href } = Object.fromEntries(
      node.attrs.map(({ name, value }) => [name, value]),
    );
    if (rel?.toLowerCase() !== "alternate") continue;
    const mime = type?.toLowerCase();
    const format =
      mime === "application/rss+xml"
        ? "rss2"
        : mime === "application/atom+xml"
          ? "atom"
          : null;
    if (!format || !formats.includes(format)) continue;
    // Compare the raw target before any URL normalization or path resolution.
    const suffix = "/gateway/plugin/WebFeedGatewayPlugin/" + format;
    const feedUrl = homepage + suffix;
    if (href === feedUrl || href === path + suffix) found.add(feedUrl);
  }
  return [...found].map((feedUrl) => ({ feedUrl, method: "alternate" }));
}

function attrsOf(node) {
  return Object.fromEntries(
    (node.attrs ?? []).map(({ name, value }) => [name.toLowerCase(), value]),
  );
}

const feedPathHint = /(?:^|\/)(?:feed|rss2?|atom)\/*$|\.(?:rss2?|atom|xml)$/i;
const unsafeFeedPath =
  /(?:announcement|announcements|comment|comments|token|secret|password|session|login|user)/i;

function safeFeedUrl(href, homepageUrl, host) {
  if (typeof href !== "string" || !href || href.length > 1024) return null;
  if (/[\s\\\u0000-\u001f\u007f]/.test(href)) return null;
  if (href.startsWith("//") || href.includes("@")) return null;
  if (/^\.\.(?:\/|$)|(?:^|\/)\.\.(?:\/|$)|%2e|%2f|%5c/i.test(href)) return null;
  if (/[?#]/.test(href)) return null;
  if (href.toLowerCase().startsWith("http://")) return null;
  let url;
  try {
    url = new URL(href, homepageUrl);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.host !== host ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    return null;
  const path = url.pathname;
  if (
    !path.startsWith("/") ||
    path.includes("//") ||
    path.includes("%") ||
    unsafeFeedPath.test(path) ||
    !feedPathHint.test(path)
  )
    return null;
  // Reject normalization tricks that changed the visibly safe raw path.
  if (href.startsWith("/") && path !== href) return null;
  return url.href;
}

function feedFormatOf(type) {
  if (typeof type !== "string") return null;
  const mime = type.split(";")[0].trim().toLowerCase();
  if (mime === "application/rss+xml") return "rss2";
  if (mime === "application/atom+xml") return "atom";
  return null;
}

function collectAlternateLinks(html, homepage, host, formats, includeBody) {
  if (typeof html !== "string" || !html || Buffer.byteLength(html) > 2000000)
    return [];
  const document = parse(html);
  const root = document.childNodes.find((node) => node.tagName === "html");
  if (!root || hasBase(document)) return [];
  let homepageUrl;
  try {
    homepageUrl = new URL(homepage.endsWith("/") ? homepage : homepage + "/");
  } catch {
    return [];
  }
  const found = new Map();
  function inspect(node) {
    if (!node || !node.tagName) return;
    if (["script", "style", "template", "noscript"].includes(node.tagName))
      return;
    if (node.tagName === "link") {
      const attrs = attrsOf(node);
      if (attrs.rel?.toLowerCase() === "alternate") {
        const format = feedFormatOf(attrs.type);
        if (format && formats.includes(format)) {
          const feedUrl = safeFeedUrl(attrs.href, homepageUrl, host);
          if (feedUrl && !found.has(feedUrl))
            found.set(feedUrl, { feedUrl, method: "alternate" });
        }
      }
    } else if (includeBody && node.tagName === "a") {
      const attrs = attrsOf(node);
      const feedUrl = safeFeedUrl(attrs.href, homepageUrl, host);
      if (feedUrl && !found.has(feedUrl)) {
        const lower = new URL(feedUrl).pathname.toLowerCase();
        const format = /atom/.test(lower)
          ? "atom"
          : /rss|feed/.test(lower)
            ? "rss2"
            : null;
        if (!format || formats.includes(format))
          found.set(feedUrl, { feedUrl, method: "alternate" });
      }
    }
    const stack = [...(node.childNodes ?? [])];
    while (stack.length) inspect(stack.shift());
  }
  const head = root.childNodes.find((node) => node.tagName === "head");
  if (head) {
    for (const child of [...head.childNodes]) {
      if (child.tagName === "link") inspect(child);
    }
  }
  if (includeBody) {
    const body = root.childNodes.find((node) => node.tagName === "body");
    if (body) inspect(body);
  }
  return [...found.values()].slice(0, 20);
}

function matchPathParts(parts, path) {
  const segments = path.replace(/^\//, "").split("/");
  if (segments.length !== parts.length) return null;
  const captures = {};
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const placeholder = /^\{([a-zA-Z0-9]+)\}$/.exec(part);
    const segment = segments[i];
    if (placeholder) {
      const name = placeholder[1];
      if (!placeholderRules[name]?.test(segment)) return null;
      if (name === "issn") {
        const normalized = normalizeIssn(segment);
        if (!normalized) return null;
        if (captures[name] !== undefined && captures[name] !== normalized)
          return null;
        captures[name] = normalized;
      } else {
        if (captures[name] !== undefined && captures[name] !== segment)
          return null;
        captures[name] = segment;
      }
    } else if (part !== segment) return null;
  }
  return captures;
}

function renderTemplate(template, captures) {
  return template.replace(/\{([a-zA-Z0-9]+)\}/g, (_, name) => captures[name]);
}

export function discoverPage(homepage, html, rules = readDiscoveryRules()) {
  const none = { platform: null, ruleId: null, version: null, links: [] };
  if (typeof homepage !== "string" || homepage.length > 1024) return none;
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[A-Za-z0-9/_.-]+)$/.exec(homepage);
  if (!parts) return none;
  const host = parts[1];
  const path = parts[2].replace(/\/$/, "");
  if (!path) return none;
  const rule = rules.find(
    (r) => r.status === "active" && r.hosts?.includes(host),
  );
  const platform = platforms[rule?.platform];
  if (
    !platform?.hosts?.includes(host) ||
    !platform.operations.includes(rule?.operation) ||
    !validRoute(rule)
  )
    return none;
  const base = "https://" + host + path;
  let links = [];
  if (rule.operation === "ojs-alternate") {
    if (!ojsPath(host, path)) return none;
    links = ojsLinks(html, base, path, rule.formats);
  } else if (
    rule.operation === "html-alternate" ||
    rule.operation === "rss-directory"
  ) {
    links = collectAlternateLinks(
      html,
      base,
      host,
      rule.formats,
      rule.operation === "rss-directory",
    );
  } else if (rule.operation === "path-template") {
    const route = genericPathRoute(rule);
    const captures = route && matchPathParts(route.home.parts, path);
    if (!captures) return none;
    const rendered = renderTemplate(rule.feedPath, captures);
    links = [
      {
        feedUrl: "https://" + host + rendered,
        method: "template",
      },
    ];
  } else if (rule.operation === "query-template") {
    const route = queryRoute(rule);
    const captures = route && matchPathParts(route.home.parts, path);
    if (!captures) return none;
    let rendered;
    try {
      rendered = new URL(
        renderTemplate(rule.feedPath, captures),
        "https://" + host,
      );
    } catch {
      return none;
    }
    if (
      rendered.protocol !== "https:" ||
      rendered.host !== host ||
      rendered.username ||
      rendered.password ||
      rendered.port ||
      rendered.hash
    )
      return none;
    for (const [key, value] of rendered.searchParams) {
      if (!value || sensitiveParam.test(key)) return none;
    }
    links = [{ feedUrl: rendered.href, method: "template" }];
  } else if (rule.operation === "issn-template") {
    const route = issnRoute(rule);
    const captures = route && matchPathParts(route.home.parts, path);
    if (!captures) return none;
    const rendered = renderTemplate(rule.feedPath, captures);
    links = [
      {
        feedUrl: "https://" + host + rendered,
        method: "template",
      },
    ];
  } else {
    const prefix = rule.homepagePath.slice(0, rule.homepagePath.indexOf("{"));
    if (!path.startsWith(prefix)) return none;
    const value = path.slice(prefix.length);
    const format =
      rule.operation === "springer-search"
        ? /^[1-9]\d{0,11}$/
        : /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    if (!format.test(value)) return none;
    const feedUrl =
      "https://" +
      host +
      rule.feedPath.replace(rule.homepagePath.slice(prefix.length), value);
    links = [{ feedUrl, method: "template" }];
  }
  return {
    platform: rule.platform,
    ruleId: rule.id,
    version: rule.version,
    links,
  };
}
