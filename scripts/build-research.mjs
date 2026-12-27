import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

// Serve the same version of the skill that is offered for filesystem clients.
// Keep the index and files together, so an update cannot mix versions.
export async function researchSkill(
  root = process.cwd(),
  name = "zotracer-research",
) {
  if (name.length > 64 || !/^zotracer-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
    throw new Error("Invalid skill ID");
  const files = [];
  for (const path of ["SKILL.md", "agents/openai.yaml"]) {
    const bytes = await readFile(join(root, "skills", name, path));
    files.push({
      path,
      uri: "skill://" + name + "/" + path,
      mimeType: path === "SKILL.md" ? "text/markdown" : "application/yaml",
      digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
      size: bytes.length,
      text: bytes.toString("utf8"),
    });
  }
  const frontmatter = parse(files[0].text.split(/^---\s*$/m)[1]);
  if (frontmatter?.name !== name || !frontmatter.description)
    throw new Error("Missing research skill metadata");
  return { frontmatter, files };
}

export async function buildResearchSkill(dir, root = process.cwd()) {
  const bundle = await researchSkill(root);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "research-skill.json"), JSON.stringify(bundle));
}
