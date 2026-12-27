import { parseDocument } from "yaml";
import type { McpAgent } from "./db/mcp";
import { detectedAgents } from "./mcpConnectors";
import type { ConnectorFiles } from "./mcpFiles";
import { primarySkill } from "./researchUpdateFeed";
import { skillDirectory } from "./skillInstallations";

function checkEntry(path: string) {
  const entry = Zotero.File.pathToFile(path);
  if (!entry.exists() || entry.isSymlink() || !entry.isFile())
    throw new Error("No skill entry");
  for (let dir = entry.parent; dir; dir = dir.parent) {
    if (!dir.exists() || dir.isSymlink() || !dir.isDirectory())
      throw new Error("Invalid skill directory");
  }
}

// The dashboard supplies identifiers only. Resolve the personal copy again
// on click, including manual copies that have no ZoTracer receipt.
export async function openSkillFolder(
  files: ConnectorFiles,
  client: McpAgent,
  id: string,
  current = () => id === primarySkill,
): Promise<void> {
  const root = skillDirectory(files, client, id);
  if (!root || !current() || !(await detectedAgents(files)).includes(client))
    throw new Error("Skill unavailable");
  const path = files.join(root, "SKILL.md");
  checkEntry(path);
  const text = await files.read(path);
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text ?? "");
  if (!header || header[1].length > 4096)
    throw new Error("Missing skill metadata");
  const metadata = parseDocument(header[1], { prettyErrors: false });
  if (
    metadata.errors.length ||
    metadata.get("name") !== id ||
    !current() ||
    skillDirectory(files, client, id) !== root
  )
    throw new Error("Skill changed");
  checkEntry(path);
  // Reveal selects SKILL.md in its containing folder. Never launch the file.
  await Zotero.File.reveal(path);
}
