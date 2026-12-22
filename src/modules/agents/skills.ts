import { isMap, parseDocument } from "yaml";
import type { Client } from "../mcpConfig";
import { clientPaths } from "./clients";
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
  /\b(scholar(ly)?|academic|bibliograph\w*|citations?|manuscripts?|dissertations?|thesis|theses|peer review|systematic review|meta analysis)\b/,
  /\b(literature (review|radar|search|survey)|(scientific|research) (writing|articles?|papers?|data|analysis|research|publishing|publications?)|papers? (reader|review|search|summary|writing|analysis)|read papers?)\b/,
  /\b(wissenschaftlich\w*|literatur(recherche|verzeichnis)|zitat\w*|academi(co|ca|que)s?|citas|citacoes|\w+ cientific[oa]s?|revue de litterature)\b/,
  /论文|学术|科研|文献|引文|引证|期刊|书目|論文|学術|査読|引用文|학술|논문|문헌|인용/,
];

// Explicit local choices and source matches are applied by the inventory.
// General research, document and analysis tools need a human decision.
export function academicScope(name: string, description: string) {
  const text = (name + " " + description)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[-_]/g, " ");
  if (academicSignals.some((pattern) => pattern.test(text))) return "academic";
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

  // Depth 0 starts a skills tree. The plugin cache has three additional
  // levels above that tree, so cached package roots start at depth -3.
  async function visit(
    dir: string,
    scope: LocalInstance["scope"],
    depth: number,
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
      if (depth >= 0 && (linked || children.includes(file))) {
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
          id: await files.digest(JSON.stringify([client, scope, file])),
          physicalId: await files.digest(file),
        });
        return;
      }
      if (children.length > maxVisits) issues.add("limit");
      const candidates = children.slice(0, maxVisits).filter((path) => {
        const name = filename(path);
        return !name.startsWith(".") && name !== "node_modules";
      });
      if (depth === maxDepth) {
        if (candidates.length) issues.add("limit");
        return;
      }
      // Plugin cache layout: marketplace/package/version/skills. Inspect
      // just the latest version folder, with no claim about activation.
      if (depth === -1) {
        candidates.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
        const latest =
          candidates.find((path) => /^v?\d/.test(filename(path))) ??
          candidates[0];
        if (latest) await visit(join(latest, "skills"), scope, 0);
        return;
      }
      for (const path of candidates) {
        if (cancelled()) break;
        if (remaining <= 0) {
          issues.add("limit");
          break;
        }
        await visit(path, scope, depth + 1);
      }
    } catch (error) {
      issues.add(scanIssue(error));
    }
  }

  const root = roots[client];
  await visit(join(root, "skills"), "user", 0);
  if (client !== "claude-code" && (detected || instances.length))
    await visit(shared, "shared", 0);
  for (const dir of extra) await visit(dir, "extra", 0);
  if (client === "codex" || client === "claude-code")
    await visit(join(root, "plugins", "cache"), "plugin", -3);
  return { instances, issues: [...issues] };
}
