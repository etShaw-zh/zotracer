import { extraSkillId, primarySkill, stable } from "./researchUpdateFeed";
import { parseAllDocuments } from "yaml";
import { isMcpAgent, type McpAgent } from "./db/mcp";
import type { ConnectorFiles } from "./mcpFiles";
import type { SkillBundle } from "./researchSetup";

const documents = [
  { path: "SKILL.md", mimeType: "text/markdown", limit: 64 * 1024 },
  { path: "agents/openai.yaml", mimeType: "application/yaml", limit: 8 * 1024 },
] as const;

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid research skill package");
}

// Releases contain only data. Never accept a new file path, dependency,
// launcher, hook or an extra YAML document through the skill update channel.
function fields(
  value: unknown,
  allowed: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => allowed.includes(k))
  );
}

function label(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= max &&
    !!value.trim() &&
    !value.includes("\0")
  );
}

function metadata(source: string): unknown {
  const docs = parseAllDocuments(source, {
    prettyErrors: false,
  });
  check(docs.length === 1);
  const [doc] = docs;
  check(!doc.errors.length && !doc.warnings.length);
  return doc.toJS({ maxAliasCount: 0 });
}

function checkManifest(markdown: string, name: string, description: string) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(markdown);
  check(
    header &&
      header[1].length <= 4096 &&
      markdown.slice(header[0].length).trim(),
  );
  const front = metadata(header[1]);
  check(
    fields(front, ["name", "description"]) &&
      front.name === name &&
      front.description === description,
  );
}

function checkInterface(text: string) {
  const config = metadata(text);
  check(fields(config, ["interface", "policy"]));
  const ui = config.interface;
  check(
    fields(ui, ["display_name", "short_description", "default_prompt"]) &&
      label(ui.display_name, 128) &&
      label(ui.short_description, 512) &&
      (ui.default_prompt === undefined || label(ui.default_prompt, 2048)),
  );
  if (config.policy !== undefined) {
    check(
      fields(config.policy, ["allow_implicit_invocation"]) &&
        typeof config.policy.allow_implicit_invocation === "boolean",
    );
  }
}

export async function validateSkill(
  value: unknown,
  name = primarySkill,
): Promise<SkillBundle> {
  check(
    (name === primarySkill || extraSkillId(name)) &&
      fields(value, ["kind", "version", "api", "skill"]) &&
      value.kind === "skill" &&
      value.api === 1 &&
      typeof value.version === "string" &&
      stable.test(value.version),
  );
  const skill = value.skill;
  check(
    fields(skill, ["frontmatter", "files"]) &&
      fields(skill.frontmatter, ["name", "description"]) &&
      skill.frontmatter.name === name &&
      label(skill.frontmatter.description, 1024),
  );
  const description = skill.frontmatter.description;
  const entries = skill.files;
  check(Array.isArray(entries) && entries.length === documents.length);
  const { crypto, TextEncoder } = Zotero.getMainWindow();
  const encoder = new TextEncoder();
  const files = await Promise.all(
    documents.map(async ({ path, mimeType, limit }) => {
      const entry: unknown = entries.find((file) => file?.path === path);
      check(
        fields(entry, ["path", "uri", "mimeType", "size", "digest", "text"]),
      );
      const { uri, size, digest, text } = entry;
      check(
        uri === "skill://" + name + "/" + path &&
          entry.mimeType === mimeType &&
          label(text, limit) &&
          !/[\uD800-\uDFFF]/u.test(text),
      );
      const bytes = encoder.encode(text);
      check(
        typeof size === "number" && size === bytes.byteLength && size <= limit,
      );
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      const hex = Array.from(new Uint8Array(hash), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      check(digest === "sha256:" + hex && typeof digest === "string");
      return { path, uri, mimeType, size, digest, text };
    }),
  );
  checkManifest(files[0].text, name, description);
  checkInterface(files[1].text);
  return { frontmatter: { name, description }, files };
}

function linked(path: string) {
  // ConnectorFiles protects the file and immediate parent on write. Also
  // guard all staging ancestors before reads and rollback.
  for (let f = Zotero.File.pathToFile(path); f; f = f.parent) {
    if (f.exists() && f.isSymlink()) return true;
  }
  return false;
}

function copies(files: ConnectorFiles, clients: McpAgent[]) {
  const name = primarySkill;
  const roots = new Set<string>();
  for (const client of clients) {
    check(isMcpAgent(client));
    roots.add(files.join(files.profile, name, client, name));
  }
  // Personal skills require their own explicit installation and ownership
  // record. Pairing an MCP client only authorizes its profile staging area.
  return roots;
}

export async function syncSkillCopies(
  files: ConnectorFiles,
  clients: McpAgent[],
  previous: SkillBundle,
  next: SkillBundle,
): Promise<{ modified: boolean; rollback: () => Promise<void> }> {
  const changes: Array<{ path: string; before: string; after: string }> = [];
  const rollback = async () => {
    let failed = false;
    while (changes.length) {
      const { path, before, after } = changes.pop()!;
      try {
        if (linked(path)) throw new Error("Linked skill copy");
        await files.write(path, before, after);
      } catch {
        failed = true;
      }
    }
    if (failed) throw new Error("Could not restore every research skill copy");
  };

  // Treat each installation as a pair. A single user edit protects the
  // entire copy, even if the other file happens to match a known release.
  let modified = false;
  try {
    for (const root of copies(files, clients)) {
      const pair = documents.map(({ path }) => {
        const before = previous.files.find((f) => f.path === path)?.text;
        const after = next.files.find((f) => f.path === path)?.text;
        check(typeof before === "string" && typeof after === "string");
        return { path: files.join(root, ...path.split("/")), before, after };
      });
      if (pair.some((f) => linked(f.path))) {
        modified = true;
        continue;
      }
      const data = await Promise.all(pair.map((f) => files.read(f.path)));
      if (data.every((x) => x === undefined) && !(await files.exists(root)))
        continue;
      if (pair.every((f, i) => data[i] === f.after)) continue;
      if (!pair.every((f, i) => data[i] === f.before)) {
        modified = true;
        continue;
      }
      for (const change of pair) {
        const { path, before, after } = change;
        if (after === before) continue;
        if (linked(path)) throw new Error("Linked skill copy");
        await files.write(path, after, before);
        changes.push(change);
      }
    }
  } catch (error) {
    await rollback();
    throw error;
  }
  return { modified, rollback };
}
