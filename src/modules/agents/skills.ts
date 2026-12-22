import { isMap, parseDocument } from "yaml";
import type { Client } from "../mcpConfig";
import { clientPaths } from "./clients";
import { scanPlugins } from "./plugins";
import {
  type InventoryFiles,
  type LocalInstance,
  type ScanIssue,
  type ScanResult,
  projectSource,
  resourcePath,
  safeText,
  scanIssue,
} from "./types";

const academicSignals = [
  /\b(zotero|bibtex|biblatex|pubmed|arxiv|crossref|openalex|orcid|doi)\b/,
  /\b(scholar(ly)?|academic|bibliograph\w*|citations?|manuscripts?|dissertations?|peer review|systematic review|meta analysis)\b/,
  /\b(literature (review|radar|search|survey)|scientific research|(scientific|research) (writing|articles?|papers?|data|analysis|publishing|publications?)|papers? (reader|review|search|summary|writing|analysis)|read papers?)\b/,
  /\b(wissenschaftlich\w*|literatur(recherche|verzeichnis)|zitat\w*|academi(co|ca|que)s?|citas|citacoes|\w+ cientific[oa]s?|revue de litterature)\b/,
  /论文|学术|科研|文献|引文|引证|期刊|书目|論文|学術|査読|引用文|학술|논문|문헌|인용/,
];

// Explicit local choices and source matches are applied by the inventory.
// General research, document and analysis tools need a human decision.
export function academicScope(name: string, description: string) {
  // A phrase must occur within one field, not across its boundary.
  const text = (name + "\n" + description)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[-_]/g, " ");
  if (academicSignals.some((pattern) => pattern.test(text))) return "academic";
  // "Thesis" can describe an investment rationale. Only discount this one
  // term, never the other evidence for a paper or a degree in finance.
  if (/\bthes(is|es)\b/.test(text)) {
    const financial =
      /\b(investments?|investors?|financial analys(is|es)|equity valuation|stock portfolios?)\b/.test(
        text,
      );
    const degree =
      /\b(doctoral|doctorate|ph\.?\s?d|masters?|bachelors?|degree|undergraduate|postgraduate)\b/.test(
        text,
      );
    if (!financial || degree) return "academic";
  }
  if (
    /\b(research|papers?|literature|references?|journals?|latex|pdf|statistics|statistical|data analysis|experiments?)\b|研究|分析数据|数据分析|統計|统计|実験|实验/.test(
      text,
    )
  )
    return "pending";
  return "other";
}

const maxHeader = 16 * 1024;
const maxVisits = 1024;
const maxDepth = 4;
const filename = (path: string) => path.split(/[\\/]/).pop() || "";

// The adapter reads one byte past the UTF-8 budget and preserves the BOM.
// Count that mark before removing it, and never compare a decoded prefix
// or a replacement character as if it were a complete, lossless file.
function contentDigest(files: InventoryFiles, raw: string) {
  let bytes = 0;
  for (const char of raw) {
    const cp = char.codePointAt(0)!;
    if (cp === 0xfffd || (cp >= 0xd800 && cp <= 0xdfff)) return;
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes > maxHeader) return;
  }
  const text = raw.replace(/^\uFEFF/, "");
  if (text) return files.digest(text);
}

function metadata(raw: string, folder: string, issues: Set<ScanIssue>) {
  // Never use prose as a description or look up resources named in the body.
  const prefix = raw.slice(0, maxHeader).replace(/^\uFEFF/, "");
  const start = /^---[ \t]*\r?\n/.exec(prefix);
  const header = prefix.slice(start?.[0].length);
  const end = /^---[ \t]*\r?$/m.exec(header);
  if (start && !end) {
    issues.add(raw.length > maxHeader ? "limit" : "invalid");
    return;
  }
  const doc =
    end && start
      ? parseDocument(header.slice(0, end.index), {
          schema: "failsafe",
          logLevel: "silent",
        })
      : undefined;
  if (doc && (doc.errors.length || !isMap(doc.contents))) {
    issues.add("invalid");
    return;
  }
  // Access known scalar fields directly. Do not materialize YAML aliases.
  const field = (key: string) => doc?.getIn(["metadata", key]) ?? doc?.get(key);
  const name = safeText(doc?.get("name") ?? folder);
  if (!name) {
    issues.add("invalid");
    return;
  }
  return {
    name,
    description: safeText(doc?.get("description")),
    version: safeText(field("version")),
    source: projectSource(field("source") ?? field("repository")),
    resourcePath: resourcePath(field("resourcePath") ?? field("path")),
  };
}

export async function scanSkills(
  files: InventoryFiles,
  client: Client,
  extra: string[] = [],
  cancelled: () => boolean = () => false,
  detected = true,
): Promise<ScanResult> {
  const { roots, absolute } = clientPaths(files);
  const { join, home } = files;
  const issues = new Set<ScanIssue>();
  const instances: LocalInstance[] = [];
  const visited = new Set<string>();
  const shared = join(home, ".agents", "skills");
  let remaining = maxVisits;

  async function visit(
    dir: string,
    scope: LocalInstance["scope"],
    depth: number,
    plugin?: LocalInstance["plugin"],
  ): Promise<void> {
    if (cancelled()) return;
    if (remaining-- <= 0) {
      issues.add("limit");
      return;
    }
    try {
      if (
        !absolute(dir) ||
        (scope === "extra" && depth === 0 && !(await files.exists(dir)))
      ) {
        issues.add("path");
        return;
      }
      const real = await files.realPath(dir);
      if (
        !absolute(real) ||
        // A plugin can redirect its version, skills root or a nested entry.
        // Never treat a redirected cache path as a new scan root.
        (scope === "plugin" && real !== dir) ||
        real === home ||
        home.startsWith(real + (files.win ? "\\" : "/")) ||
        /^([a-z]:)?[\\/]+$/i.test(real)
      ) {
        issues.add("path");
        return;
      }
      if (visited.has(real) || cancelled()) return;
      const file = join(real, "SKILL.md");
      // A linked entry can identify a shared skill. Never recurse through
      // a child link to discover additional trees outside the selected root.
      const linked = depth !== 0 && real !== dir;
      if (linked && !(await files.exists(file))) {
        issues.add("path");
        return;
      }
      visited.add(real);
      const children = linked ? [] : await files.children(real);
      if (cancelled()) return;
      if (linked || children.includes(file)) {
        if ((await files.realPath(file)) !== file) {
          issues.add("path");
          return;
        }
        const raw = await files.read(file);
        if (raw === undefined || cancelled()) return;
        const fields = metadata(raw, filename(real), issues);
        if (!fields) return;
        instances.push({
          ...fields,
          client,
          scope,
          plugin,
          id: await files.digest(JSON.stringify([client, scope, file])),
          physicalId: await files.digest(file),
          contentId: await contentDigest(files, raw),
        });
        return;
      }
      if (children.length > maxVisits) issues.add("limit");
      const candidates = children.slice(0, maxVisits).filter((path) => {
        const name = filename(path);
        if (name.startsWith(".") || name === "node_modules") return false;
        if (plugin && (!name || join(real, name) !== path)) {
          issues.add("path");
          return false;
        }
        return true;
      });
      if (depth === maxDepth) {
        if (candidates.length) issues.add("limit");
        return;
      }
      for (const path of candidates) {
        if (cancelled()) break;
        if (remaining <= 0) {
          issues.add("limit");
          break;
        }
        await visit(path, scope, depth + 1, plugin);
      }
    } catch (error) {
      issues.add(scanIssue(error));
    }
  }

  const root = roots[client];
  await visit(join(root, "skills"), "user", 0);
  if (client !== "claude-code" && (detected || instances.length))
    await visit(shared, "shared", 0);
  if (!cancelled())
    await scanPlugins(
      files,
      client,
      cancelled,
      issues,
      async (plugin) =>
        visit(join(plugin.root, "skills"), "plugin", 0, plugin.info),
      false,
    );
  // An extra root may point into the cache. Preserve plugin provenance.
  for (const dir of extra) await visit(dir, "extra", 0);
  return { instances, issues: [...issues] };
}
