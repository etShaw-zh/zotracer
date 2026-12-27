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
function verificationSteps(zh: boolean) {
  return zh
    ? [
        "请我完成必要授权，先查客户端原生工具目录（tools/list）。未加载时请说明如何重开客户端并停止，不用脚本直连代验。遇到错误请报告失败阶段。",
        '经我单独同意后，仅通过原生 zotracer 调用一次 search_papers({"limit":1})。不重试、不补查、不写入。若已验证请跳过。',
      ].join("\n")
    : [
        "Request any necessary approvals, then check the native client tool list (tools/list). If not loaded, tell me to reopen the client and stop. Do not substitute a direct scripted request. Report the stage of any failure.",
        'With my separate approval, use native zotracer just once to call search_papers({"limit":1}). No retries, follow-up queries or writes. Skip this if already verified.',
      ].join("\n");
}
export function verificationGuide(zh: boolean) {
  const scope = zh
    ? "仅验证已配置的 ZoTracer MCP，保留配置、技能、钩子和工作区规则。不读取配对文件或输出凭据。"
    : "Only verify the configured ZoTracer MCP. Keep settings, skills, hooks and workspace rules unchanged. Never read pairing files or display credentials.";
  return scope + "\n" + verificationSteps(zh);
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
        `请将 ${name} 接入当前 Zotero 的 ZoTracer MCP。本机配对目录为 ${target}。`,
        "只配置 MCP。技能由我在「工具 → 技能」管理，不要安装或改动。保留其他 MCP、钩子、工作区规则和工具偏好。核对第三方追踪与查询的实例和端口，报告差异，不自行切换或添加钩子。",
        `先备份客户端个人配置，用本机程序从 ${fragment} 只合并 zotracer。同名服务地址不同先问我。若不支持 HTTP 请求头，先检查 Python 3，经我同意后改用 ${alt}。只选一种传输。`,
        "不输出配置原文，凭据不得进入命令参数、日志、聊天或项目，不上传、不提交、不粘贴。目标不清时先给脱敏草稿并问我。",
        verificationSteps(true),
      ].join("\n")
    : [
        `Connect ${name} to this Zotero profile's ZoTracer MCP using the local pairing folder ${target}.`,
        "Configure MCP only. I manage skills under Tools → Skill. Do not install or change skills. Keep other servers, hooks, workspace rules and tool preferences. Compare third-party tracking and query profiles and ports. Report mismatches without switching or adding hooks.",
        `Back up my personal settings and use local code to merge only zotracer from ${fragment}. Ask before replacing a different endpoint. If HTTP headers are unsupported, check Python 3 and get my approval before using ${alt}. Choose one transport.`,
        "Never print raw settings or put credentials in command arguments, logs, chat or projects. Never upload, commit or paste them. If the target is unclear, show a redacted draft and ask.",
        verificationSteps(false),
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
