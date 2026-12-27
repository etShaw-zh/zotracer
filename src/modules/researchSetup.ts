import skillMetadata from "../../components/skill.json";
import type { ConnectorFiles } from "./mcpFiles";
import type { McpAgent } from "./db/mcp";

export const skillVersion = skillMetadata.version;
export const route = "/zotracer/research/mcp";
export interface SkillBundle {
  frontmatter: { name: string; description: string };
  files: Array<{
    path: string;
    uri: string;
    mimeType: string;
    size: number;
    digest: string;
    text: string;
  }>;
}
export type Assets = {
  skill: SkillBundle;
  bridge: string;
};

export async function packagedAssets(): Promise<Assets> {
  const read = (path: string) =>
    Zotero.File.getContentsFromURLAsync("chrome://zotracer/content/" + path);
  const [skill, bridge] = await Promise.all([
    read("research-skill.json"),
    read("zotracer-stdio.py"),
  ]);
  return { skill: JSON.parse(skill), bridge };
}

// A profile-scoped staging area. Only the user's agent (or the user) merges
// the fragments into the actual client. Nothing secret enters the clipboard.
const clients: Record<McpAgent, string> = {
  codex: "Codex",
  "claude-code": "Claude Code",
  cursor: "Cursor",
  antigravity: "Google Antigravity",
  "deepseek-harness": "DeepSeek Harness",
  "grok-build": "Grok Build",
  "gemini-cli": "Gemini CLI",
  "minimax-code": "MiniMax Code",
  workbuddy: "WorkBuddy",
  trae: "TRAE AI",
};

function directory(files: ConnectorFiles, client: McpAgent) {
  return files.join(files.profile, "zotracer-research", client);
}
export function setupGuide(
  files: ConnectorFiles,
  client: McpAgent,
  zh: boolean,
) {
  const target = JSON.stringify(directory(files, client));
  const name = clients[client];
  const fragment = client === "codex" ? "http.toml" : "http.json";
  const alt = client === "codex" ? "stdio.toml" : "stdio.json";
  return zh
    ? [
        "请帮我把 " +
          name +
          " 接入当前 Zotero 的 ZoTracer MCP。本机配对目录是 " +
          target +
          "。",
        "先备份，只合并 zotracer。同名服务地址不同时先问我。保留其他 MCP、钩子和工作区规则。核对已有第三方追踪钩子与其查询所用的 Zotero 实例和端口，发现不一致请告知我，不自行切换。",
        "在本机用程序合并 " +
          fragment +
          " 到客户端个人配置，按需调整格式。凭据不得显示、上传、提交、粘贴或放入共享项目。如不支持 HTTP 请求头，先检查 Python 3，再改用 " +
          alt +
          "。只选一种，内置服务无需额外追踪钩子。",
        "本次只配置 MCP。技能由我在 ZoTracer 的「工具 → 技能」里单独管理，不要安装或改动。",
        "遵循我和工作区指定的工具偏好。同一查询只走一个服务。讨论论文或研究想法时，先用已有材料。回顾研究记录、画像或保存笔记时优先用已授权的 ZoTracer 工具。写入须经我明确同意。目标不明时先给草稿并问我，不查最近条目猜测，也不转存其他服务。",
        "请我完成必要授权，检查 MCP 工具是否可用。经我同意后只调用一次 zotracer 的 search_papers，limit 设为 1。不要写入文库。说明验证结果和需重开客户端后再验证的项目。",
      ].join("\n")
    : [
        "Connect " +
          name +
          " to this Zotero profile's ZoTracer MCP. The local pairing folder is " +
          target +
          ".",
        "Back up settings and merge only zotracer. Ask before replacing a different endpoint. Keep other MCP servers, hooks and workspace rules intact. Check third-party hooks against their query service's Zotero profile and port. Report mismatches without switching.",
        "Merge " +
          fragment +
          " locally using code in the client's private settings format. Never print, upload, commit or paste credentials. If HTTP headers are unsupported, check local Python 3 and use " +
          alt +
          " instead. Choose one transport. Built-in tracking needs no extra hook.",
        "Configure MCP only. I manage skills separately under Tools → Skill in ZoTracer. Do not install or change skills.",
        "Respect my tool preferences and workspace rules. Use one service per lookup. For paper comparisons or research ideas, start with the supplied material. Prefer authorized ZoTracer tools for research history, profiles and notes. Get explicit consent before writing. If the destination is unclear, offer a draft and ask. Never guess from recent items or save elsewhere.",
        "Ask me to complete approvals. Check the MCP tool list. With my permission call search_papers on zotracer once with limit 1. Do not write to Zotero. Report results and any checks pending restart.",
      ].join("\n");
}

export async function stageSetup(
  files: ConnectorFiles,
  client: McpAgent,
  token: string,
  url: string,
  assets: Assets,
) {
  const root = directory(files, client);
  const authorization = "Bearer zt3." + client + "." + token;
  const headers = { Authorization: authorization };
  const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
  const command = files.win ? "python" : "python3";
  const args = ["-IB", files.join(root, "zotracer-stdio.py")];
  const http =
    client === "gemini-cli"
      ? { httpUrl: url, headers }
      : client === "antigravity"
        ? { serverUrl: url, headers }
        : { type: "http", url, headers };
  const contents: Record<string, string> = {
    "connection.json": json({ url, headers }),
    "zotracer-stdio.py": assets.bridge,
    "http.json": json({ mcpServers: { zotracer: http } }),
    "stdio.json": json({ mcpServers: { zotracer: { command, args } } }),
  };
  if (client === "codex") {
    const section = "[mcp_servers.zotracer]\n";
    contents["http.toml"] =
      section +
      "url = " +
      JSON.stringify(url) +
      "\nhttp_headers = { Authorization = " +
      JSON.stringify(authorization) +
      " }\n";
    contents["stdio.toml"] =
      section +
      "command = " +
      JSON.stringify(command) +
      "\nargs = " +
      JSON.stringify(args) +
      "\n";
  }
  // Pairing has no previous release to compare against. Install a fresh
  // pair only. Updates with a known baseline go through syncSkillCopies.
  const paths = ["SKILL.md", "agents/openai.yaml"];
  const skill = assets.skill.files;
  if (
    skill.length !== paths.length ||
    !paths.every((path) => skill.some((f) => f.path === path))
  )
    throw new Error("Unexpected skill resource");
  const resources = skill.map((file) => ({
    path: files.join(root, "zotracer-research", ...file.path.split("/")),
    text: file.text,
  }));
  const copies = await Promise.all(resources.map((f) => files.read(f.path)));
  const rollback: Array<() => Promise<void>> = [];
  try {
    for (const [name, value] of Object.entries(contents)) {
      const path = files.join(root, ...name.split("/"));
      const before = await files.read(path);
      if (before === value) continue;
      await files.write(path, value, before);
      rollback.push(() => files.write(path, before, value));
    }
    if (copies.every((value) => value === undefined)) {
      for (const { path, text } of resources) {
        await files.write(path, text, undefined);
        rollback.push(() => files.write(path, undefined, text));
      }
    }
  } catch (error) {
    for (const undo of rollback.reverse()) await undo().catch(() => {});
    throw error;
  }
}

export async function clearSecrets(files: ConnectorFiles, client: McpAgent) {
  let failed = false;
  for (const name of ["connection.json", "http.json", "http.toml"]) {
    const path = files.join(directory(files, client), name);
    try {
      const prev = await files.read(path);
      if (prev !== undefined) await files.write(path, undefined, prev);
    } catch {
      failed = true;
    }
  }
  if (failed) throw new Error("Some local files could not be removed");
}
