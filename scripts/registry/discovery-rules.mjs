// Offline maintainer rules. A registry edit may narrow a platform's hosts,
// but extending that set or adding a new operation requires a code review.
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";
import { parseDocument } from "yaml";
import { validator } from "./schema.mjs";
import { checkPublicUrl } from "./validate.mjs";

const registry = fileURLToPath(new URL("../../registry/", import.meta.url));
const platforms = {
  springer: { operation: "springer-search", hosts: ["link.springer.com"] },
  frontiers: { operation: "frontiers-rss", hosts: ["www.frontiersin.org"] },
  ojs: {
    operation: "ojs-alternate",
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
        homepagePath === undefined &&
        feedPath === undefined
      );
  }
  return false;
}

export function readDiscoveryRules(root = registry) {
  const publishers = new Map();
  for (const record of records(root, "publishers", "publisher")) {
    if (record.hosts.some((host) => !platforms[record.id].hosts.includes(host)))
      throw Error(record.id + " unsupported host");
    publishers.set(record.id, record);
  }
  const rules = [];
  for (const rule of records(root, "discovery", "discovery")) {
    const publisher = publishers.get(rule.platform);
    if (
      !publisher ||
      rule.operation !== platforms[rule.platform].operation ||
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

export function discoverPage(homepage, html, rules = readDiscoveryRules()) {
  const none = { platform: null, ruleId: null, version: null, links: [] };
  if (typeof homepage !== "string" || homepage.length > 1024) return none;
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[A-Za-z0-9/_.-]+)$/.exec(homepage);
  if (!parts) return none;
  const host = parts[1];
  const path = parts[2].replace(/\/$/, "");
  const rule = rules.find(
    (r) => r.status === "active" && r.hosts.includes(host),
  );
  const platform = platforms[rule?.platform];
  if (
    !platform?.hosts?.includes(host) ||
    rule.operation !== platform.operation ||
    !validRoute(rule)
  )
    return none;
  const base = "https://" + host + path;
  let links;
  if (rule.operation === "ojs-alternate") {
    if (!ojsPath(host, path)) return none;
    links = ojsLinks(html, base, path, rule.formats);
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
