# ZoTracer · Zotero Skill, local API and MCP

[中文接入步骤](#中文接入步骤) · [English setup](#english-setup) · [Client configuration](#client-configuration)

## 中文接入步骤

打开 **工具 → 连接器 → 我的**，按 Agent 筛选或搜索服务，展开一行查看各实例的别名和配置范围。**已配置，待测试** 表示找到了配置。扫描不会启动服务、测试连接、安装或卸载服务，也不会改写客户端文件、读取密钥库或上传清单。

切换到 **发现** 查看社区推荐。点击 **刷新目录** 可手动检查更新，无需重新扫描 Agent。看到「社区目录暂无推荐」表示目录可用，但暂时没有可推荐的连接器。离线时可查看已有副本。即使没有可用副本，也能在 **我的** 中重新扫描。

Codex 和 Claude Code 的清单也包含本机缓存中由插件托管的 MCP 服务。可以搜索插件名和市场名。插件开关来自客户端设置。找不到明确的开关时显示“插件启用状态未知”。即使插件已启用，某个服务仍可能单独停用。

在 **扫描范围** 选择要检查的 Agent，必要时为指定 Agent 补充 MCP 配置文件的绝对路径。选择 **重新扫描** 可核对修改后的配置。若某个客户端的配置文件不可读或格式不受支持，其他客户端的结果和追踪设置仍可用。扫描范围也适用于 **工具 → 技能**，额外的技能目录在技能页单独填写。

展开 **活动追踪与本地 API**，查看 Zotero 的实际监听地址和本地 API 状态。页面会区分运行中的端口和离线时的配置值。两个记录开关默认关闭，可分别使用。调整扫描范围不会改变活动追踪设置。

### Zotero Skill 与本地 API

1. 在 Zotero 设置中允许本机应用通过本地 API 访问文献库。在 ZoTracer 中勾选 **记录 Zotero Skill 和本地 API 活动**。这条路径无需 Node.js 或 MCP 令牌。
2. 让 Skill 使用页面显示的地址。默认端口为 `23119`。若开发实例使用 `23124`，可在调用 Skill 的终端执行以下命令，将脚本路径换成实际路径。

   ```sh
   export ZOTERO_LOCAL_BASE_URL=http://127.0.0.1:23124
   python3 /path/to/zotero.py status --json
   python3 scripts/zotero_skill.py --agent codex /path/to/zotero.py search "learning" --json
   ```

3. 状态检查不会计数。检索后查看最近接收时间，或在 **活动明细 → AI 科研** 中按 Agent 查看调用。一次成功请求计一次，列表按当前页统计返回数量。跨页导出或先检索再逐条取详情会产生多条记录。

支持个人库与群组库的条目列表、检索、单条详情、子条目、全文、附件地址、集合、标签、群组列表、条目的新增、修改和删除，以及 Skill 通过 Connector 发起的导入。批量写入只统计成功的条目，全部失败时不记入。记录会保留操作类型、时间、可识别的 Agent、可用的结果数和文献标识。ZoTracer 不保存请求地址、搜索词、正文或附件路径。直接读取 SQLite、状态检查、失败请求和版本同步不会记入。关闭开关会停止观察，保留历史。

上例使用仓库中的 [启动脚本](../scripts/zotero_skill.py)，通过 `X-ZoTracer-Agent: codex` 标明发起请求的 Agent。它会调用原版 Skill，无需修改插件缓存。自定义本地客户端也可设置此请求头。支持 `codex`、`claude-code`、`cursor`、`antigravity`、`deepseek-harness`、`grok-build` 和 `gemini-cli`。该标识只用于显示和筛选，不会改变 MCP 接入状态。普通 Python 请求无法确定来源，插件不会按端口、安装目录或配对状态推断。

原版 Zotero Skill 的检索请求没有专用标识。其他程序访问这些接口也可能计入 AI 活动。ZoTracer 会忽略明确标识为 Zotero MCP 或 Beaver Zotero 的请求。若同一个工具同时经过 MCP 钩子和本地 API，且未标识来源，可在该工具的本地 API 请求上添加 `X-ZoTracer-Skip: 1`，或只开启一种记录方式。

### MCP 接入

请在运行 Zotero 的电脑上安装 Node.js，并使用下方七种客户端之一，或通过[通用代理接口](#proxy)上报。此功能默认关闭。先确认客户端已经能通过 Zotero MCP 或 Beaver 查询文献。ZoTracer 只接收接入后的调用，无需向它提供模型密钥或 Zotero Web API 密钥。

1. 打开 **ZoTracer → 工具 → 连接器 → 我的**，展开 **活动追踪与本地 API**。表格优先显示已检测到的客户端。
2. 在目标客户端旁点击 **接入活动追踪**。ZoTracer 会启用本机接收，部署内置脚本和客户端专用令牌，并向用户级配置添加追踪钩子。已有手动接入请勿重复配置。
3. 若提示需要 Node.js，请先安装 [Node.js](https://nodejs.org/en/download) 并刷新。若配置文件格式不兼容、已自行修改追踪钩子或安装在特殊位置，请查看 **高级设置**。DeepSeek Harness 使用实验性桥接插件，需要客户端提供该插件。
4. 重新打开客户端，按提示检查并信任钩子。保持 Zotero 主窗口打开，让客户端通过 MCP 检索一次，再调阅一篇已收录论文的附件。在 **活动追踪与本地 API** 中确认对应客户端从 **等待调用** 变为 **已收到活动**。最近接收时间包含历史记录，无法推断客户端当前是否在线。进入 **活动明细**，点击刷新，选择 **全部** 文库和相应日期，点击 **AI 科研**。两次调用都应出现在时间线中。
5. 在 Zotero 中打开同一篇论文，再刷新。选择涵盖调阅和打开操作的日期范围，查看调阅记录上的 **随后打开** 标记。

**管理追踪**　点击 **断开连接** 会移除该客户端的追踪钩子并撤销专用令牌，保留 MCP 服务、其他客户端的接入和历史活动。关闭 **接收 MCP 活动** 可暂停 MCP 接收，重新开启后自动接入的客户端可继续使用。若已接入的客户端丢失脚本或令牌文件，点击 **修复接入**。

**高级设置 · 手动接入**　仅在需要自定义路径、已有代理或自动检测不可用时使用。先打开 **接收 MCP 活动**，展开 **高级设置**，点击 **复制令牌**。

1. 把令牌单独保存为主目录下的纯文本文件 `~/.zotracer-mcp-token`，限制为仅本人可读写。也可以给客户端进程设置环境变量 `ZOTRACER_MCP_TOKEN`，它优先于文件。令牌可以签发活动记录，请勿放进聊天、项目或共享配置。
2. 将 [mcp-activity.cjs](../scripts/mcp-activity.cjs) 下载到本机的固定位置。此脚本无需安装 npm 包，可用 Node.js 24 运行。按下方[客户端配置](#client-configuration)添加钩子。请保留已有设置，把示例里的脚本路径换成本机绝对路径。

在 **活动明细** 中选择 **AI 科研**，可按检索文献、获取全文等七种操作筛选。点击类型栏的 **全部** 返回所有活动类型。**活动概览** 和 **高频关注** 合并统计 Zotero 常规活动、MCP 调用和本地 API 活动。

**AI 来源**　按 Agent 汇总调用次数。例如，Codex 发起的 MCP 调用和注明 Codex 来源的本地请求共用一个筛选项。缺少来源标识的调用显示为 **未识别的 Agent**。前五个来源按次数降序显示，展开 **更多** 查看其他来源。可同时选择多个 Agent。导出 CSV 和分享时沿用筛选结果。CSV 的 **活动来源** 列标明 Agent。筛选不影响接收设置。

**调用和文献怎样计数？** 一次检索或批量请求只记一次 AI 调用。每篇能识别的文献在 **高频关注** 中各加一次。同一请求同时返回论文、它的 PDF 和批注时，三条结果只关联一篇文献。一次检索命中 5 篇，随后再次调阅其中 1 篇，合计 2 次调用。这篇文献累计 2 次关注，其余 4 篇各 1 次。

在 **活动明细 → AI 科研** 中展开 **关联文献**，按返回顺序查看文章，点击标题可在 Zotero 中定位。筛选文库时，跨库调用只列出所选范围内的文献。同一次调用仍只显示一条记录。未返回可识别条目标识、条目标识对应多个文库且无法判断归属，或只有结果数的旧记录，都无法补出对应文献。手动接入 MCP 的用户需要更新 [上报脚本](../scripts/mcp-activity.cjs)，ZoTracer 托管的脚本随插件自动更新。

AI 科研活动可推进活跃日和文献相关徽章，徽章始终按全部历史计算。调用本身不增加阅读、笔记或批注次数，也不进入月报和年报。

**随后打开**　调阅之后、选定时段结束之前，Zotero 打开过这篇文献或选中过它的阅读标签页。这个标记只表示先后顺序，无法判断谁打开了文献、是否读完或是否引用。全文工具也可能只返回部分内容。

**隐私与停用**　脚本在本机内存中处理工具输入和结果，只向 Zotero 本地端口发送签名和必要字段。ZoTracer 的 MCP 记录不保存问题、搜索词、论文正文或模型回答。若工具实际在 Zotero 中写入笔记或打开阅读器，这些变化仍按原有规则记录，可能包含笔记正文。取消勾选后接收立即停止，保留历史记录。手动接入的客户端需自行移除钩子和令牌文件，重新启用接收后需更新手动令牌。

**端口与诊断**　启动已开启活动接收的 ZoTracer，或重新开启活动接收时，ZoTracer 会同步托管脚本的端口。查看、刷新追踪状态和重新扫描清单都不会改写脚本或端口文件。若端口已变化，可在提示时选择 **修复接入**。手动脚本默认使用 `23119`，其他端口请在客户端进程中设置 `ZOTRACER_MCP_PORT`。MCP 服务本身的地址需指向安装了该服务的实例，例如 `http://127.0.0.1:23124/beaver/mcp`。ZoTracer 不会改写第三方服务的地址。

点击 **刷新** 查看托管脚本最近一次失败的时间、端口和原因。连接失败或超时请检查监听地址。令牌无效或缺失时，请确认配对后使用 **修复接入**。若脚本已由用户修改，自动升级会保留文件并提示检查配置。钩子未执行时无法提供投递诊断，请检查服务名、脚本路径、Node.js 和客户端授权。钩子不会补录离线调用、直接执行的 CLI 命令或历史对话。超过 8 MiB 的钩子输入、已识别的失败、后台索引和未支持的工具会跳过，发送超时不重试。

## English setup

Open **Tools → MCP → Mine**. Filter by agent or search for a service, then open a row to check the name and scope of each instance. **Configured · untested** means ZoTracer found a configuration. Scans leave client files untouched, skip the credential vault and keep the inventory on this device. They never launch, test, install or remove services.

Open **Discover** for community recommendations. **Refresh catalog** checks for updates without rescanning agents. **No recommendations yet** means the catalog is available but has no connectors to recommend. You can browse the last available copy offline. Even without a copy, you can rescan in **Mine**.

For Codex and Claude Code, the list also includes services declared in the local plugin cache. Search by plugin name or marketplace. Plugin status comes from explicit client settings and remains unknown when the switch is missing. An enabled plugin can have an individually disabled service.

In **Scan scope**, select the agents to check. If needed, enter the absolute path to an extra MCP configuration file for a specific agent. Choose **Rescan** to pick up changes. If a client’s configuration is unreadable or unsupported, you can still check the other clients and manage tracking. The agent selection also applies to **Tools → Skill**, where you can specify extra skills folders separately.

Expand **Activity tracking and local API** to see Zotero’s listening address and local API status. An offline port is shown as configured only. Local API recording and MCP receipt are independent and off by default. Changing the scan scope leaves both settings unchanged.

### Zotero Skill and local API

Allow local API access in Zotero, then enable **Record Zotero Skill / Local API activity** in ZoTracer. No MCP token or Node.js installation is needed. Set `ZOTERO_LOCAL_BASE_URL` in the environment that launches the Skill when the address differs from its default. For example, a development profile on port 23124 can use the following commands.

```sh
export ZOTERO_LOCAL_BASE_URL=http://127.0.0.1:23124
python3 /path/to/zotero.py status --json
python3 scripts/zotero_skill.py --agent codex /path/to/zotero.py search "learning" --json
```

Check **Activity Details → AI research** for the calling agent. Each successful request counts once. A paginated export or a search followed by several item lookups can produce multiple calls. The count reflects the returned page when available. Supported requests include item lists, searches, metadata, children, full text, attachment URL lookups, collection, tag and group lists, item creation, edits, deletions and Skill imports via the Connector. For batch writes, ZoTracer counts only successful changes and skips batches with none. Status checks, failed requests, version sync and direct SQLite reads do not count.

The [launcher](../scripts/zotero_skill.py) calls the installed Skill with the header `X-ZoTracer-Agent: codex` and leaves the installed plugin intact. Use the ID of the calling agent. Supported IDs are `codex`, `claude-code`, `cursor`, `antigravity`, `deepseek-harness`, `grok-build` and `gemini-cli`. Custom local clients may send the same header. This is a display label and has no effect on signed MCP receipts. A generic Python user agent, the port, or an installed client cannot identify the caller.

The stock Skill sends ordinary HTTP requests. Other apps accessing those endpoints may count as AI activity. ZoTracer skips identifiable Zotero MCP and Beaver Zotero requests. When using an MCP hook with an unmarked local API client, send `X-ZoTracer-Skip: 1` on the underlying API requests or enable just one recording method. ZoTracer saves no search text, URLs, attachment paths or response bodies. Turning recording off keeps previous records.

### MCP setup

Use one of the seven clients below or the [proxy adapter](#proxy) on the same computer as Zotero. First check that your client can already search through [Zotero MCP](https://stevenyuyy.com/zotero-mcp/api.html) or Beaver. Recording is off by default.

1. Open **ZoTracer → Tools → MCP → Mine** and expand **Activity tracking and local API**. Detected clients appear first.
2. Choose **Connect tracking** beside a detected client. ZoTracer enables local receipt, deploys the bundled script and a client-specific token and adds a user-level hook. Avoid configuring a second hook if one is already installed manually.
3. Install [Node.js](https://nodejs.org/en/download) if prompted and refresh. For unusual locations or customized settings, use **Advanced settings**. DeepSeek Harness requires its experimental Claude Code bridge.
4. Restart the client and review the hook. With Zotero open, ask for one MCP search and one attachment retrieval. Under **Activity tracking and local API**, check that **Waiting for a call** changes to **Activity received**. The time shows the latest delivery across all pairings. Clients may have gone offline since then. Refresh **Activity Details**, choose **All** libraries and the current period, then choose **AI research**. Look for both calls in the timeline.
5. Open the same paper in Zotero and refresh. Choose a period that includes both actions. Look for **Opened later** on the retrieval.

**Tracking controls** Choose **Repair** to restore missing managed files. **Disconnect** removes the managed hook and revokes the client token. It leaves the MCP service, other clients and previous records in place. Turn off **Receive MCP activity** to pause receipt.

**Manual setup** For a custom setup or proxy, enable **Receive MCP activity**, then open **Advanced settings** and choose **Copy token**. Store it privately in `~/.zotracer-mcp-token` or set `ZOTRACER_MCP_TOKEN` for the client process. Keep tokens out of chat and shared files. Save the [reporting script](../scripts/mcp-activity.cjs) locally and follow the [client instructions](#client-configuration).

In **Activity Details**, choose **AI research** to see all calls and filter by seven actions, including search and full-text retrieval. Choose **All** to return to the full set of activity types. **Activity Overview** and **Top Focus** combine ordinary Zotero activity, MCP calls and local API requests.

The **AI sources** filter groups calls by agent. For example, Codex calls through MCP and tagged local requests from Codex share one count. Calls without an identifiable agent appear under **Unknown agent**. The first five sources appear in order of call count. Choose **More** for the remaining sources. Selecting several agents includes calls from any of them. CSV exports and sharing follow the selection. The **Activity source** column identifies the agent. Changing the selection leaves recording settings unchanged.

A search or batch counts as one AI call. Each distinct paper identified in the returned page or successful batch contributes once to **Top Focus**. A paper, its PDF and its annotations all count toward the same paper. For example, a search returning five papers followed by a lookup of one of them gives two calls. That paper receives two hits and the other four receive one each.

Expand **Linked articles** under **Activity Details → AI research** to see the papers in result order. Click a title to locate the paper in Zotero. A library filter keeps the matching papers within a single call. Historical calls that stored only a count retain that count. For manual MCP setups, update the [hook script](../scripts/mcp-activity.cjs) to report article identifiers. Managed hooks update automatically.

AI activity contributes to badges for active days, distinct papers and revisits. Badges use the full history regardless of the filter. A call alone adds no reading session, note or annotation. Monthly and annual reports exclude MCP calls.

**Opened later** means Zotero opened the paper or selected its reader tab after the retrieval and by the end of the selected period. This measures sequence only. It cannot tell who opened the paper, how much was read or whether a model cited it. Full-text tools can truncate their output.

ZoTracer synchronizes the managed port at startup when receipt is enabled, and when you re-enable receipt. Viewing tracking status, refreshing it or rescanning tools leaves the script and port file unchanged. If the port has changed, choose **Repair** when prompted. For a manual hook on a non-default port, set `ZOTRACER_MCP_PORT` in the client environment. Check that your MCP server URL points to the profile running that service. ZoTracer leaves that URL unchanged. Refresh **Activity tracking and local API** for the time, port and cause of the most recent managed delivery failure. Check the listener for timeouts and connection errors, or repair pairing for credential errors. Unapproved or missing hooks cannot report failures.

When disconnecting a manual integration, remove its hook and token file yourself. Disabling and re-enabling receipt rotates the manual token.

## Client configuration

本节示例仅供手动配置使用。自动接入会在 Zotero 配置目录的 `zotracer-mcp` 子目录保存脚本和各客户端独立的令牌文件。请勿分享、同步或上传这些文件。检测到客户端仅表示找到了本机安装或配置痕迹，卸载后留下的配置也有可能被识别。

The following examples are for manual setup. ZoTracer puts the managed script and one credential file per client under `zotracer-mcp` in the Zotero profile. Keep this directory private. A detected client can be an installation or a configuration left behind after uninstalling.

[Codex](#codex) · [Claude Code](#claude-code) · [Cursor](#cursor) · [Antigravity](#antigravity) · [DeepSeek Harness](#deepseek-harness) · [Grok Build](#grok-build) · [Gemini CLI](#gemini-cli) · [通用 MCP 代理 / Proxy](#proxy)

请将示例合并到已有配置，替换脚本绝对路径。若客户端找不到 Node.js，也请使用 Node.js 的绝对路径。每次调用只选一种上报方式，以免重复记录。支持的 MCP 服务名称为 `zotero`、`zotero-mcp`、`zotero_mcp`、`beaver`、`beaver-zotero` 和 `beaver_zotero`。

Merge the snippet with the existing settings. Use an absolute script path and, if necessary, an absolute path to Node. Use one reporting path per call to avoid duplicates. The script accepts only the server aliases above and the library tools listed in [the adapter](../scripts/mcp-activity.cjs).

### Codex

接入活动追踪后，Codex 的 **PostToolUse** 列表会显示 **ZoTracer · 记录 Zotero 文献操作**。如果旧版只显示「钩子 2」等编号，请在 **活动追踪与本地 API → Codex** 点击 **更新名称**。这只会补充显示文字。若 Codex 提示重新审核，请核对钩子后再信任。手动配置的用户可在自己的命令对象中加入下例的 `statusMessage`，无需重复添加钩子。

For an older managed hook with a generic numbered label, choose **Activity tracking and local API → Codex → Update name**. This only changes the display text. Review the hook again if Codex prompts you. For manual setups, add `statusMessage` to the existing command entry.

将 [Codex 钩子](https://learn.chatgpt.com/docs/hooks#where-codex-looks-for-hooks)加入 `~/.codex/hooks.json` 或 `$CODEX_HOME/hooks.json`，在设置或 `/hooks` 中审核。Review the hook in **Settings → Hooks** or `/hooks`.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)__.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" codex",
            "statusMessage": "ZoTracer · Record Zotero library activity",
            "timeout": 3,
            "async": true
          }
        ]
      }
    ]
  }
}
```

### Claude Code

将 [Claude Code 钩子](https://code.claude.com/docs/en/hooks#match-mcp-tools)加入 `~/.claude/settings.json`。Append to the existing `hooks.PostToolUse` array when present.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)__.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" claude-code",
            "timeout": 3,
            "async": true
          }
        ]
      }
    ]
  }
}
```

### Cursor

在 `~/.cursor/hooks.json` 添加 [afterMCPExecution](https://cursor.com/docs/hooks#afterMCPExecution)。脚本会在本机筛选 MCP 调用。The hook runs for MCP calls and filters them locally.

```json
{
  "version": 1,
  "hooks": {
    "afterMCPExecution": [
      {
        "command": "node \"/absolute/path/to/mcp-activity.cjs\" cursor"
      }
    ]
  }
}
```

### Antigravity

在 `~/.gemini/config/hooks.json` 顶层添加 [钩子组](https://antigravity.google/docs/hooks/)。请使用提供 `result` 的版本。The top-level group handles both [direct MCP tools and deferred calls](https://antigravity.google/docs/mcp/) through `call_mcp_tool`. The hook must include the tool result.

```json
{
  "zotracer": {
    "PostToolUse": [
      {
        "matcher": "^(call_mcp_tool|mcp_(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)_.*)$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" antigravity",
            "timeout": 3
          }
        ]
      }
    ]
  }
}
```

### DeepSeek Harness

自动接入会在 [Harness 主目录补丁](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/reference/README.md) `$DSH_HOME/cordis.patch.yml`（默认为 `~/.dsh/cordis.patch.yml`）中添加一个独立的 `insert` 条目，适用于使用该主目录的所有配置。Automatic setup inserts the bridge in the Harness home patch shared by all profiles.

使用 [DeepSeek 的实验性 Claude Code 钩子插件](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/hooks-claude-code/README.md)。在当前配置的插件列表中加入以下条目，并将后面的 JSON 单独保存到 `configPath` 对应的文件。使用独立配置可区分两个客户端的记录。

Add the experimental bridge to the profile’s plugin list. Point it to a separate hook file with the following JSON so the client is recorded as DeepSeek Harness.

```yaml
- name: "@deepseek-ai/dsh-hooks-claude-code"
  config:
    configPath: /absolute/path/to/zotracer-hooks.json
```

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)__.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" deepseek-harness",
            "timeout": 3
          }
        ]
      }
    ]
  }
}
```

### Grok Build

在 Grok Build 终端版的 `~/.grok/hooks/zotracer.json` 中配置 [PostToolUse](https://docs.grok.com/build/features/hooks)。此配置适用于使用 [server\_\_tool 名称](https://docs.grok.com/build/features/mcp-servers)的终端版，不覆盖 Grok 网页聊天。Use this configuration with Grok Build’s terminal UI.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)__.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" grok-build",
            "timeout": 3
          }
        ]
      }
    ]
  }
}
```

### Gemini CLI

在 `~/.gemini/settings.json` 添加 [AfterTool](https://geminicli.com/docs/hooks/reference/)。超时单位为毫秒。The timeout is in milliseconds.

```json
{
  "hooks": {
    "AfterTool": [
      {
        "matcher": "^mcp_(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)_.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" gemini-cli",
            "timeout": 3000,
            "name": "zotracer"
          }
        ]
      }
    ]
  }
}
```

### Proxy

通用 MCP 代理接口供已有代理调用。每次 [`tools/call`](https://modelcontextprotocol.io/specification/latest/server/tools) 完成后，运行 `node "/absolute/path/to/mcp-activity.cjs" proxy`，将下列格式的一个 JSON 对象写入标准输入并关闭输入。每条 MCP 连接使用独立的 `sessionId`，请求和响应的 `id` 必须相同。请勿直接向 Zotero 发送原始请求和响应。此接口只负责上报，转发请求仍由原代理完成。

An existing proxy can run the command above once per completed call. Write one JSON object to stdin and close it. Use a unique session ID per connection and pair each request with its final reply. The adapter filters and signs the event locally. The proxy remains responsible for transport.

```json
{
  "server": "zotero",
  "sessionId": "connection-1",
  "request": {
    "jsonrpc": "2.0",
    "method": "tools/call",
    "id": 7,
    "params": {
      "name": "zotero_get_item_metadata",
      "arguments": { "item_key": "ABCD1234" }
    }
  },
  "response": {
    "jsonrpc": "2.0",
    "id": 7,
    "result": { "content": [{ "type": "text", "text": "Example paper" }] }
  }
}
```

## Local data and limits

- The client passes tool inputs and results to the script on standard input. The script processes them in memory. It sends only the client, a digest identifying the call, the tool and action, and, when available, the result count and item keys with their library references. It sends no prompt, search text, paper content, transcript path, or model answer. The receiver adds the local time. Detailed Zotero debug logs may include the compact request.
- The receiver registers `POST /zotracer/mcp` on Zotero’s existing local server. The hook uses the loopback address and profile port, signs the compact JSON body with HMAC-SHA256 and sends the hex signature in `X-ZoTracer-Signature`. Zotero verifies signatures against its login vault. A managed hook reads its own token file and sets `X-ZoTracer-Managed: 1`. A manual hook uses the separate manual token. This endpoint returns no library content.
- A managed hook keeps the latest delivery failure time, port and reason code in the profile. It stores no event payload there. Each client and call ID pair is stored once. When a client provides no stable call ID, replaying a hook may count it twice. Only allowlisted calls with a result and no recognized failure are sent. Inputs above 8 MiB are skipped. Requests time out after 750 ms with no disk queue or retries. Leave the Zotero main window open. If no records appear, check the server name, hook approval, script path, Node availability, port and token.
- Where possible, the receiver resolves attachments, notes and annotations to their parent paper. Bare Zotero MCP keys must match a unique local library. An ambiguous key or a standalone attachment contributes no paper to the ranking. Other identifiable results in the same call still count. Calls with no identifiable library appear only under **All**. The dashboard uses a local title when available and otherwise displays the item key.
- ZoTracer stores MCP calls separately from Zotero notifications. Real changes such as creating a note or opening a reader can still trigger standard Zotero notifications and the normal content recording rules. Full database exports include both MCP tables. Merge imports leave both tables alone.
