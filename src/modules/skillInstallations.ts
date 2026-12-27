import { isMcpAgent, type McpAgent } from "./db/mcp";
import type { ConnectorFiles } from "./mcpFiles";
import type { SkillBundle } from "./researchSetup";
import { extraSkillId, primarySkill } from "./researchUpdateFeed";

export type SkillStatus =
  | "available"
  | "installed"
  | "update"
  | "existing"
  | "modified"
  | "unsupported"
  | "error";

type Action = "install" | "adopt" | "update" | "remove";

// Each target is the client's personal scope. Never install into a project,
// an application-managed built-in directory, or a shared .agents directory.
const homes: Record<McpAgent, [string, string?]> = {
  codex: [".codex", "CODEX_HOME"],
  "claude-code": [".claude", "CLAUDE_CONFIG_DIR"],
  cursor: [".cursor"],
  antigravity: [".gemini/config"],
  "deepseek-harness": [".dsh", "DSH_HOME"],
  "grok-build": [".grok"],
  "gemini-cli": [".gemini"],
  "minimax-code": [".minimax", "MINIMAX_DATA_DIR"],
  workbuddy: [".workbuddy", "WORKBUDDY_CONFIG_DIR"],
  trae: [".trae"],
};

export function skillDirectory(
  files: ConnectorFiles,
  client: McpAgent,
  id: string,
): string | undefined {
  if (!isMcpAgent(client) || (id !== primarySkill && !extraSkillId(id)))
    return undefined;
  const [folder, key] = homes[client];
  const override = key && files.env(key);
  if (override) {
    const absolute = files.win ? /^[a-z]:[\\/]/i : /^\//;
    if (
      !absolute.test(override) ||
      override.includes("\0") ||
      override.split(/[\\/]/).includes("..")
    )
      return undefined;
    return files.join(override, "skills", id);
  }
  // Like connector discovery, prefer the Chinese edition on a dual install.
  // A bare ~/.trae is not enough to tell whether the international IDE exists.
  if (client === "trae") {
    const locations = [files.join(files.home, ".trae-cn")];
    if (files.mac)
      locations.push(
        "/Applications/Trae CN.app",
        files.join(files.home, "Applications", "Trae CN.app"),
      );
    if (files.win)
      locations.push(
        files.join(
          files.home,
          "AppData",
          "Local",
          "Programs",
          "Trae CN",
          "Trae CN.exe",
        ),
      );
    if (locations.some((p) => Zotero.File.pathToFile(p).exists()))
      return files.join(files.home, ".trae-cn", "skills", id);
  }
  return files.join(files.home, ...folder.split("/"), "skills", id);
}

export function supportsSkill(files: ConnectorFiles, client: McpAgent) {
  return !!skillDirectory(files, client, primarySkill);
}

// Only these two package files may be installed. The local receipt binds their
// exact bytes to one client and one skill and contains no paths or commands.
const marker = ".zotracer-managed.json";
const directoryMetadata = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
const writing = new Set<string>();
export class SkillConflict extends Error {}
function guard(path: string) {
  for (let file = Zotero.File.pathToFile(path); file; file = file.parent) {
    // A dangling link may report exists() = false. isSymlink() uses the
    // link itself, but may throw on genuinely missing paths.
    let linked;
    try {
      linked = file.isSymlink();
    } catch (error) {
      if (file.exists()) throw error;
      continue;
    }
    if (linked) throw new SkillConflict("Linked skill");
  }
}

async function fingerprint(md: string, yaml: string) {
  const { crypto, TextEncoder } = Zotero.getMainWindow();
  const data = new TextEncoder().encode(JSON.stringify([md, yaml]));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

function receipt(client: McpAgent, id: string, sha256: string) {
  return JSON.stringify({ schema: 1, client, id, sha256 }) + "\n";
}

function resources(bundle: SkillBundle) {
  const md = bundle.files.find((f) => f.path === "SKILL.md")?.text;
  const yaml = bundle.files.find((f) => f.path === "agents/openai.yaml")?.text;
  if (
    bundle.files.length !== 2 ||
    typeof md !== "string" ||
    !md ||
    typeof yaml !== "string" ||
    !yaml
  )
    throw new Error("Invalid skill resources");
  return { md, yaml };
}

export function skillFingerprint(bundle: SkillBundle) {
  const { md, yaml } = resources(bundle);
  return fingerprint(md, yaml);
}

type Versions = ReadonlyMap<string, string>;
async function snapshot(
  files: ConnectorFiles,
  client: McpAgent,
  bundle: SkillBundle,
  root: string,
  versions?: Versions,
) {
  const { name } = bundle.frontmatter;
  const { md, yaml } = resources(bundle);
  const paths = [
    files.join(root, "SKILL.md"),
    files.join(root, "agents", "openai.yaml"),
    files.join(root, marker),
  ];
  guard(root);
  const present = !files.childNames || (await files.exists(root));
  if (present) paths.forEach(guard);
  const before = present
    ? await Promise.all(paths.map((path) => files.read(path)))
    : [undefined, undefined, undefined];
  const [currentMd, currentYaml, stamp] = before;
  let status: SkillStatus = "modified";
  let version: string | undefined;
  // Do not merge an installation into an unrelated directory. In particular,
  // an unknown configuration file may change how a client loads this skill.
  if (present && files.childNames) {
    const agents = files.join(root, "agents");
    for (const [dir, allowed] of [
      [root, ["SKILL.md", "agents", marker]],
      [agents, ["openai.yaml"]],
    ] as const) {
      guard(dir);
      if (
        (await files.childNames(dir)).some(
          (entry) =>
            !directoryMetadata.has(entry) &&
            !allowed.some((name) => name === entry),
        )
      )
        throw new SkillConflict("Unrecognized skill files");
    }
  }
  if (before.every((value) => value === undefined)) status = "available";
  else if (currentMd !== undefined && currentYaml !== undefined) {
    const matches = currentMd === md && currentYaml === yaml;
    const hash = await fingerprint(currentMd, currentYaml);
    const known = versions?.get(hash);
    if (stamp === undefined && (matches || known)) status = "existing";
    else if (
      stamp === receipt(client, name, hash) &&
      (matches || known || !versions)
    )
      status = matches ? "installed" : "update";
    if (status !== "modified") version = known;
  }
  return { status, version, paths, before, md, yaml };
}

export async function inspectSkillState(
  files: ConnectorFiles,
  client: McpAgent,
  bundle: SkillBundle,
  versions?: Versions,
): Promise<{ status: SkillStatus; version?: string }> {
  try {
    const root = skillDirectory(files, client, bundle.frontmatter.name);
    if (!root) return { status: "unsupported" };
    const { status, version } = await snapshot(
      files,
      client,
      bundle,
      root,
      versions,
    );
    return { status, version };
  } catch (error) {
    return { status: error instanceof SkillConflict ? "modified" : "error" };
  }
}

export async function inspectSkill(
  files: ConnectorFiles,
  client: McpAgent,
  bundle: SkillBundle,
  versions?: Versions,
): Promise<SkillStatus> {
  return (await inspectSkillState(files, client, bundle, versions)).status;
}

export async function changeSkill(
  files: ConnectorFiles,
  client: McpAgent,
  bundle: SkillBundle,
  action: Action,
  versions?: Versions,
  expectedVersion?: string,
): Promise<SkillStatus> {
  const root = skillDirectory(files, client, bundle.frontmatter.name);
  if (!root || writing.has(root)) throw new Error("Skill unavailable");
  writing.add(root);
  try {
    const { status, version, paths, before, md, yaml } = await snapshot(
      files,
      client,
      bundle,
      root,
      versions,
    );
    if (expectedVersion !== undefined && version !== expectedVersion)
      throw new SkillConflict("Skill version changed");
    const remove = action === "remove";
    if (
      !(action === "install" && status === "available") &&
      !(action === "adopt" && status === "existing") &&
      !(action === "update" && status === "update") &&
      !(remove && (status === "installed" || status === "update"))
    )
      throw new SkillConflict("Skill state changed");
    // Adoption only adds the receipt for the verified copy on disk. An
    // update to the active component is a separate, explicit operation.
    const target: (string | undefined)[] = [undefined, undefined, undefined];
    if (!remove) {
      target[0] = action === "adopt" ? before[0]! : md;
      target[1] = action === "adopt" ? before[1]! : yaml;
      target[2] = receipt(
        client,
        bundle.frontmatter.name,
        await fingerprint(target[0], target[1]),
      );
    }
    const undo: number[] = [];
    try {
      // Publish the entry point last, and remove it first. In both directions
      // the receipt is changed only after the data files are complete.
      for (const i of remove ? [0, 1, 2] : [1, 0, 2]) {
        if (target[i] === before[i]) continue;
        guard(paths[i]);
        await files.write(paths[i], target[i], before[i]);
        undo.push(i);
      }
      // Include files that needed no write, e.g. an existing manual copy
      // explicitly adopted by the user, in the final concurrent-edit check.
      for (const [i, path] of paths.entries()) {
        guard(path);
        if ((await files.read(path)) !== target[i])
          throw new SkillConflict("Skill changed during write");
      }
    } catch (error) {
      let failed = false;
      for (const i of undo.reverse()) {
        try {
          guard(paths[i]);
          await files.write(paths[i], before[i], target[i]);
        } catch {
          failed = true;
        }
      }
      if (failed)
        throw new Error("Could not roll back skill changes", { cause: error });
      throw error;
    }
    if (remove && files.removeEmptyDirectory) {
      for (const path of [files.join(root, "agents"), root]) {
        try {
          guard(path);
          await files.removeEmptyDirectory(path);
        } catch {
          // A concurrent addition must survive; never retry recursively.
        }
      }
    }
    return remove
      ? "available"
      : target[0] !== md || target[1] !== yaml
        ? "update"
        : "installed";
  } finally {
    writing.delete(root);
  }
}
