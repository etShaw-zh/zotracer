# ZoTracer MCP · 文献随记 / Research Notes

**3.0 开发预览，尚未发布。** · **Unreleased 3.0 development preview.**

[中文](#中文) · [English](#english) · [工具清单 / Tools](#tools)

## 中文

**ZoTracer MCP** 让本机 Agent 访问个人文库和获准使用的研究记录。**文献随记 Skill** 帮 Agent 判断何时适合查重、回顾旧笔记或提出保存建议。Agent 仍可在库外检索。**ZoTracer** 可以记录实际的文库操作，普通聊天和外网检索不会自动归档。

### 首次接入

1. 保持目标 Zotero 实例运行。打开 **研究面板 → 工具 → 连接器**，在 **ZoTracer MCP** 卡片顶部开启服务。两张卡片各自默认选中一个 Agent，点击图标只切换选择。
2. 选择 **Codex** 或 **WorkBuddy**，点 **预览接入**。核对目标端口和拟修改字段，在本机确认后，插件才会通过 HTTP 配置 `zotracer`。若同名服务指向其他地址或使用 stdio，请确认是否切换。已禁用的服务保留禁用状态。其他 MCP、钩子、工作区规则和技能保持原样。其他客户端或不支持的配置可用下方的手动接入方式。
3. 预览中的第三方查询端口和追踪端口来自本机配置，核对时间随预览显示。**调用时动态选择** 表示代理需在发起查询时决定实例。显示 **未知** 或指向其他实例时，请在查询客户端核对实际连接。预览不会探测第三方服务或切换追踪目标。
4. 重新打开客户端，按提示授权。Codex 或 WorkBuddy 配对后，点 **预览接入** 旁的 **复制验证指令**，将指令发给对应客户端。指令不含凭据和路径。
5. 在客户端自己的工具目录（`tools/list`）中查看 `zotracer` 提供的工具。脚本直连无法验证客户端是否已加载工具。若仍无法连接，请到该客户端的 MCP 设置中核对 `zotracer` 是否已启用，并按提示完成信任或授权后再验证。回到连接器点 **刷新**，核对下面的状态。
6. 如需测试检索，请确认目标实例并单独授权一次只读查询。已验证过就跳过。开启 **记录内置调用** 时，可在 **最近入账** 和 **活动明细 → AI 科研** 核对记录。

> 我同意仅通过客户端原生 ZoTracer MCP 调用一次 `search_papers`，参数用 `{"limit":1}`。告诉我最近添加的文献题名，不重试、不补查、不写入文库。

**怎样看状态**　**已配对** 表示该客户端有专用凭据。**认证成功**、**已返回工具目录** 和 **工具调用成功** 分别表示本次运行中服务端观察到的步骤，仅保存在内存中。工具目录返回后，仍需在客户端确认工具可用。**最近入账** 显示实际记入活动的时间。成功回顾研究记录也会更新这个时间。列工具和关闭记录期间的调用不会更新时间。

#### 个人配置、备份与撤回

预览接入仅支持本机默认个人目录。目录须已存在，路径不能重定向。插件只配置 HTTP。写入个人配置、备份或手动配对文件前，插件会检查路径及其上级目录。遇到符号链接或 Git 工作区标记（`.git`）时停止接入。

| 客户端    | 个人配置                | 支持的格式                                                                                                                                             |
| --------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Codex     | `~/.codex/config.toml`  | TOML。修改现有服务时需使用显式 `[mcp_servers.zotracer]` 段和单行赋值                                                                                   |
| WorkBuddy | `~/.workbuddy/mcp.json` | JSON 或带注释的 JSONC，参见 [WorkBuddy 接入文档](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide) |

没有原文件时，插件创建个人配置。修改已有文件时，先在当前 Zotero 配置目录的 `zotracer-research/backups` 下保存私有备份。**备份可能包含其他服务的凭据**，请勿分享、上传或提交到项目。

**⋯ → 撤回接入** 仅可撤回本次运行中该客户端最近一次成功应用的更改。当前配置和已有备份须与当时的快照一致。撤回会恢复原文件，或移除本次新建的文件，并撤销本次新建的配对。撤回后请重开客户端。**撤销配对** 会使凭据失效，恢复备份无法重新激活它。

#### 手动接入

Codex 和 WorkBuddy 使用自定义目录或其他不支持的格式时，选 **⋯ → 复制手动接入指令**。其他客户端选 **配对并复制指令**，已配对时选 **复制配置指令**。每个客户端单独配对，只将含本机配对目录的指令发给对应客户端。先备份个人配置，在本机用程序只合并 `zotracer`。同名服务地址不同时先确认。请勿显示原始配置，或把凭据放进命令参数、日志、聊天或共享项目。

优先使用 HTTP。若客户端无法设置请求头，先检查 Python 3，确认后可改用随包提供的 stdio 桥接。只用一种传输，内置服务无需额外钩子。按上面的步骤在客户端验证。技能由你在 **工具 → 学术技能** 单独管理。

### 调整权限和撤销配对

在 **ZoTracer MCP** 卡片顶部调整权限和调用记录开关。已配对的 Agent 可读取个人文库中的可见文献、PDF 文本、批注和笔记。群组库和已排除的条目不在范围内。服务在本机运行，工具返回的内容会交给所选 Agent 处理。

- **读取研究画像、活动和文献雷达** 与 **新增文献和笔记** 默认关闭，分别授权，对所有已配对的 Agent 生效。更改后可让客户端刷新工具列表。写入还需在 Zotero 中逐次确认。若结果不明，先核对文库再决定是否重试。
- 关闭服务可暂停访问并保留配对。选中 Agent，点 **⋯ → 撤销配对** 可使其凭据失效，服务关闭时也可操作。撤销配对会保留已安装的技能。若要清理客户端中的 MCP 配置，请在该客户端移除。
- 撤销时，插件只自动删除与原始模板一致的手动配对凭据文件。若提示撤销或清理未完成，请检查本机配对目录中保留的文件，并在重启 Zotero 后复核配对状态。请勿分享文件内容。
- 若凭据曾出现在会话或日志中，请单独撤销受影响的 Agent，再重新配对并更新客户端个人配置。仍处于配对状态时，预览接入或复制手动指令会沿用现有凭据。第三方追踪使用独立凭据，无需一起切换。

### 为选定的 Agent 安装、更新或移除技能

打开 **研究面板 → 工具 → 学术技能**。当前只内置 **文献随记**。点 **刷新** 可重新检测 Agent 并从 GitHub 获取技能目录，不会下载或安装技能。

- **单个 Agent**　在技能卡片上单击 Agent 图标即可安装。已由 ZoTracer 管理时，单击会提示确认移除，即使有新版也是如此。右键点击图标可单独 **更新** 或 **查看安装目录**。
- **整张卡片**　**一键安装** 补齐缺少的副本，**一键更新** 升级可更新的副本，**一键移除** 只移除未经修改的受管副本。操作仅限这张卡片的技能。
- **自选范围**　点 **批量管理**，在不同卡片上点击要处理的 Agent 图标。勾选卡片可选中该卡所有可管理的 Agent，顶部 **全选** 覆盖所有卡片。用顶部按钮批量操作，点 **完成** 退出。

**手动安装的副本**　对于可验证的副本（含旧版），单击图标会提示确认 **纳入管理**。确认后保留原版本，需要升级时再右键点 **更新**。ZoTracer 会保留本地改动和 MCP 配对。部分客户端需重启才能生效。

**安装或更新失败**　按提示点 **重试失败项** 或 **重试下载**，只重试状态和版本仍符合条件的失败项。仅当新安装时下载或校验失败，且本机已有可用技能包，才会显示 **安装本地版本**。更新失败会保留已安装版本。

### 文献随记什么时候出现

安装技能不会自动连接 Zotero。尚未连接时，点 **配置连接器**，可使用内置 MCP、第三方 MCP 或本地 API。在 **文献随记** 卡片点 **复制体验指令**，粘贴到 Agent 中发送，试着只读回顾近期阅读并找出值得深入的问题。

ZoTracer 通过 MCP 或本地 API 记录实际调用。可记录的操作包括检索、阅读、查看批注和笔记、添加文献和笔记，具体取决于所用工具和追踪设置。

不需要在问题里写出 Zotero。可以从「这两项研究评估的都是写作能力，为什么结论相反？」开始。Agent 会优先比较你提供的材料。有值得回看的发现时，它可以建议整理一条对照笔记。只要成稿、翻译或润色时，一般不会附加保存建议。

想找旧文章时，提供题名片段或 DOI。希望保留想法时，可以说「这个疑问下次做综述时还有用，帮我记一下」。去向不明确时，先在对话里看草稿。确认存到 Zotero 后才写入。不同客户端对自动触发的支持各异。

### 管理技能和 MCP 的组件更新

在 **偏好设置 → 常规 → 版本更新** 展开 **组件更新**，或在 **学术技能** 页点 **组件更新** 直达。可分别为 ZoTracer MCP、文献随记和已下载的其他技能选择更新方式。

启用内置服务后，默认 **每天检查** 并提示新版。选择 **自动更新** 会立即检查并安装兼容的新版，之后每天检查。选择 **手动** 可停止该组件的后台检查。需要手动升级时，在 **组件更新** 中点 **检查更新**，再点目标组件的 **立即更新**。

从设置更新技能或自动更新时，ZoTracer 会同步所有已纳入管理且未经修改的副本。若只想更新部分 Agent，请在 **工具 → 学术技能 → 批量管理** 中选中对应图标并点 **更新**。若希望其他客户端保持原版本，请将该技能设为 **手动**。只有随插件提供的组件可 **恢复内置版**，恢复后该组件切回手动模式。

检查更新从项目的 GitHub 获取版本清单，不发送文库数据、对话或配对凭据。MCP 可更新工具定义、说明、提示和受限配置，执行代码仍随 ZoTracer 升级。网络或校验失败会保留当前可用版本。第三方 MCP 不受影响。更新后可在 Agent 中刷新工具或重开会话。[组件维护与发布](research-component-updates.md)

### 与第三方 MCP 共用

检索遵循你和工作区的设置。已有 Beaver 偏好时可继续用它找文献，用授权的 ZoTracer 工具回顾阅读或研究画像。没有指定偏好时，优先使用已配对的内置服务。同一次查询不用再换服务重复执行。

在 **第三方 MCP 追踪** 卡片顶部开启接收，选择 Agent，点 **复制追踪指令** 发给它，或点 **一键接入** 并按提示授权。每个 Agent 接入一次即可追踪 Beaver、ZotSeek 和 54yyyu、cookjohn、kujenga 的 Zotero MCP。

打开连接器或点击 **刷新** 可查看[本机安装检测范围](mcp.md#mcp-接入)内的服务状态。未检测到、无法确认或插件已禁用的服务不计入 **追踪中**。现有追踪偏好和历史记录都会保留。

在所选 Agent 旁查看接入状态和最近上报时间。点内置 MCP 的 **连接诊断** 查看本次运行的认证、工具目录和调用时间。点各服务的 **功能** 计数查看[所有已知功能及追踪标记](mcp.md#mcp-接入)。每项服务分别统计科研和辅助调用，涵盖所有文库和 Agent。本地 API 单独汇总。**活动明细** 按所选时段和可见范围筛选。脚本直连第三方 MCP 可能绕过钩子。

点击 **刷新**，分别查看 **最近投递失败** 和 **最近跳过**。即使客户端退出码为 `0`，Beaver 明确要求登录的错误响应也不计成功。仅 Codex、WorkBuddy、Cursor、Antigravity、MiniMax Code 和 DeepSeek Harness 的托管钩子会为此保存最近一次跳过的时间和原因。WorkBuddy 还会提示已识别的 Beaver 参数错误，以及因附件响应过长而无法确认读取成功的情况。请在处理查询的 Zotero 实例中登录 Beaver，核对钩子授权和上报端口，详见[第三方追踪与诊断](mcp.md#mcp-接入)。

`get_research_activity` 仅返回个人文库可见范围内的科研活动，辅助记录不会出现在回顾结果中。每条记录的 `paperCount` 为可见关联文献数，最多展示 3 篇。AI 活动可包含 `service` 和 `tool`。仅当 Beaver 的高亮或笔记批注回执直接关联一篇可见文献且新增数已确认时，才返回 `createdCount`。缺少该字段不能推断新增数为零。

- 关闭某个第三方服务的追踪开关，会暂停记录所有 Agent 对它的新调用。历史记录保留，Agent 仍可正常调用，MCP 配置和访问权限不变。
- 卡片顶部总开关优先。关闭后暂停全部第三方追踪，重新开启时沿用各服务的设置。内置 MCP 和独立的本地 API 追踪不受影响。
- 旧版钩子上报时若未注明服务，且可能的来源中包含已暂停的服务，ZoTracer 会跳过这次记录。

如果显示 **追踪指向其他实例**，先核对查询服务使用的 Zotero。仅在需要把该客户端的第三方追踪移到当前实例时，点 **切换第三方追踪** 并确认。原实例将停止通过这条钩子接收活动。内置配对、文库和查询服务保持不变，历史调用不会补记。核对客户端的钩子信任提示和自定义规则，必要时重新打开客户端。

按需展开下方的 **Zotero 本地 API** 和 **手动接入与高级设置**。同时开启本地 API 和第三方 MCP 追踪后，Codex 用户可在高级设置的 **kujenga 去重** 中配置启动器。

内置调用由服务直接计数，无需另装钩子。一次检索返回多篇文献仍计一次，追加详情查询会另计。7 个读取研究画像、活动和雷达的工具只生成辅助记录。可在 **活动明细 → 辅助记录** 核对，不影响科研统计和推荐。列出工具、取消保存或因重复而未新增的操作不生成记录。关闭 **记录内置调用** 可停止统计，服务仍可使用。

## English

**ZoTracer MCP** gives a local agent access to your personal library and permitted research history. The optional **Research Notes Skill** suggests when to check duplicates, revisit notes or save an idea. Your agent can still search outside Zotero. **ZoTracer** tracks library operations without automatically archiving chats or web searches.

### Pair and verify

1. Keep the intended Zotero instance open. In the dashboard, go to **Tools → MCP** and enable the service at the top of the **ZoTracer MCP** card. Each card starts with one agent selected. Clicking a logo only changes the selection.
2. Select **Codex** or **WorkBuddy** and choose **Preview setup**. Check the target port and fields to change. Confirm locally to configure `zotracer` over HTTP. If the existing service uses another endpoint or stdio, confirm the switch first. A disabled service stays disabled. Other MCP servers, hooks, workspace rules and skills stay intact. For other clients or unsupported settings, use the manual steps below.
3. The preview shows when ZoTracer checked the local settings for third-party query and tracking ports. **Routed at call time** means a proxy selects the instance for each query. If you see **Unknown** or a different instance, check the actual connection in the client. The preview does not probe third-party services or switch tracking to another instance.
4. Reopen the client and approve access when prompted. After pairing Codex or WorkBuddy, choose **Copy verification prompt** next to **Preview setup** and send the prompt to that client. It contains no credentials or paths.
5. Check the client’s native tool list (`tools/list`) for tools from `zotracer`. A direct scripted request cannot verify that the client loaded the tools. If the connection fails, open the client’s MCP settings. Confirm that `zotracer` is enabled and that the client trusts it or has authorized access, then verify again. Return to the connector page and choose **Refresh** to review the status.
6. To test a search, confirm the intended instance and authorize one read-only query separately. Skip this step if already verified. With **Track built-in calls** enabled, check **Last activity recorded** and **Activity Details → AI research**.

> I approve one native ZoTracer MCP call to `search_papers` with `{"limit":1}`. Give me the title of my most recently added paper. No retries, follow-up lookups or writes.

**Reading the status**　**Paired** means the agent has a dedicated credential. **Authenticated**, **Tool list returned** and **Tool call succeeded** show the steps observed by the server during this session. These indicators live only in memory. Check the client itself to confirm that it loaded the tools. **Last activity recorded** shows the latest call recorded in activity history. Successful history lookups also update this time. Listing tools and calling tools with tracking off leave it unchanged.

#### Personal settings, backups and undo

Preview setup supports HTTP in the default personal locations below. The client directory must already exist and the path must not be redirected. Before writing personal settings, backups or manual pairing files, ZoTracer checks the path and its parent directories. A symbolic link or Git worktree marker (`.git`) stops setup.

| Client    | Personal settings       | Supported format                                                                                                                                                  |
| --------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex     | `~/.codex/config.toml`  | TOML. Editing an existing service requires an explicit `[mcp_servers.zotracer]` section with single-line assignments.                                             |
| WorkBuddy | `~/.workbuddy/mcp.json` | JSON or JSONC with comments. See the [WorkBuddy MCP guide](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide). |

ZoTracer creates a missing file. Before editing an existing file, it saves a private backup under `zotracer-research/backups` in the current Zotero profile. **Backups may contain credentials for other services.** Keep them out of chats, uploads and shared projects.

**⋯ → Undo setup** restores only the most recent successful change for that client during the current session. The settings and any backup must still match the snapshots from setup. Undo restores the previous file or removes a newly created one, and revokes any pairing created by that change. Reopen the client afterward. Restoring a backup cannot reactivate a credential invalidated by **Revoke access**.

#### Manual setup

For Codex or WorkBuddy with a custom directory or unsupported format, choose **⋯ → Copy manual setup prompt**. For other clients, choose **Pair and copy setup prompt** or, if already paired, **Copy setup prompt**. Pair each client separately. The prompt contains a local pairing directory, so send it only to the matching client. Back up personal settings and merge only `zotracer` using local code. Confirm any change of endpoint. Keep raw settings out of tool output and credentials out of command arguments, logs, chats and shared projects.

Prefer HTTP. If the client cannot set request headers, check Python 3 and confirm before switching to the bundled stdio adapter. Configure one transport. Built-in tracking needs no extra hook. Verify the client using the steps above. Manage skills separately under **Tools → Academic Skills**.

### Permissions and revocation

Set permissions and call logging at the top of the **ZoTracer MCP** card. Paired agents can read visible personal papers, PDF text, annotations and notes. Group libraries and excluded items are out of scope. The service runs locally. Your selected agent receives the tool results.

- **Read profile, activity and radar** and **Add papers and notes** start off. Both permissions apply to every paired agent. Refresh the client’s tool list after changes. Confirm each write in Zotero. If the result is unclear, check the library before retrying.
- Turning off the service preserves pairings. Open the client’s **⋯** menu and choose **Revoke access** to invalidate its credential, even while the service is off. Revoking access leaves installed skills in place. Remove any remaining MCP configuration in the client itself.
- Revocation automatically removes manual credential files only if they still match the original template. If ZoTracer cannot confirm revocation or cleanup, check any files left in the local pairing folder and verify the pairing status again after restarting Zotero. Keep file contents private.
- If a credential appears in a transcript or log, revoke access for that agent, pair it again and update its personal settings. Preview setup and manual setup prompts reuse existing pairings. Third-party tracking uses a separate credential.

### Install, update or remove skills for selected agents

Open **Tools → Academic Skills** in the dashboard. **Research Notes** is the only bundled skill. **Refresh** detects agents again and fetches the catalog from GitHub without downloading or installing skills.

- **One agent** — Click an agent’s logo on a skill card to install a missing copy. For a managed copy, clicking asks you to confirm removal, even when an update is available. Right-click the logo to **Update** just that copy or **Show installation folder**.
- **One card** — **Install on all** adds missing copies. **Update on all** upgrades eligible copies. **Remove from all** removes only unmodified copies managed by ZoTracer. Each action applies only to that card’s skill.
- **Custom selection** — Choose **Bulk actions** and click agent logos across cards. A card’s checkbox selects all eligible agents on that card. **Select all** at the top covers every card. Apply actions from the top bar, then choose **Done** to exit.

**Manual copies** — For a verified manual installation, including an older version, click the logo and confirm **Manage with ZoTracer**. This keeps the installed version. To upgrade it, right-click the logo and choose **Update**. ZoTracer preserves local edits and MCP pairings. Some clients need a restart.

**Failed installations or updates** — Choose **Retry failed items** or **Retry download**. Only failed items that still qualify for the same versions are retried. **Install local version** appears only when a new installation fails during download or verification and a local package is available. Failed updates keep the installed version.

### When Research Notes helps

Installing a skill does not connect to Zotero automatically. If needed, choose **Configure connectors** to set up the built-in MCP, a third-party MCP or the local API. On the **Research Notes** card, choose **Copy sample prompt** and send it to your agent for a read-only review of recent papers and possible follow-up questions.

ZoTracer records calls via MCP or the local API. Depending on the tool and tracking settings, this can include searches, reading, viewing annotations and notes, and adding papers and notes.

Try “These two studies both measure writing ability. Why do they disagree?” Your agent can compare the material you provide and offer a single note about the disagreement. A request for translation, proofreading or just the finished paragraph generally needs no save prompt.

Give a title fragment or DOI to revisit a paper. If you say “Keep this question for my next review” without naming a destination, expect a draft in chat first. Confirm the destination before saving to Zotero. Automatic invocation depends on your client.

### Manage skill and MCP component updates

Go to **Settings → General → Version updates** and expand **Component updates**, or choose **Component updates** on the **Academic Skills** page. Set a separate update mode for ZoTracer MCP, Research Notes and each additional skill you have downloaded.

With the built-in service enabled, **Check daily** shows available updates here by default. **Update automatically** checks and installs compatible updates immediately and then daily. **Manual** disables background checks for that component. Choose **Check for updates** and then **Update now** to install a specific update.

Automatic updates and updates from Settings sync all unmodified copies managed by ZoTracer. To update just a few agents, select their logos under **Tools → Academic Skills → Bulk actions** and choose **Update**. Set the skill to **Manual** to keep other agents on their current versions. **Restore built-in version** is available for bundled components only and switches that component to manual mode.

Checks request the project’s GitHub manifest without sending library data, conversations or pairing credentials. MCP updates cover tool definitions, descriptions, instructions and limited settings. Executable code ships with ZoTracer. A failed download or validation keeps the working version. Third-party MCP services are unaffected. Refresh the client’s tools or start a new session after updating.

### Using third-party MCP services

Your agent follows your tool and workspace preferences. You can keep Beaver for paper searches and use authorized ZoTracer tools for reading history or research profiles. With no preference set, the paired built-in service is preferred. Reuse results across services.

Enable **Third-party MCP tracking** at the top of the card and select an agent. Choose **Copy tracking prompt** and send the prompt to your agent, or choose **Connect** and follow the authorization prompts. Connect each agent once to track Beaver, ZotSeek and the Zotero MCP implementations by 54yyyu, cookjohn and kujenga.

Open Connectors or choose **Refresh** to [check local installations](mcp.md#mcp-setup). **Tracking** excludes undetected services, unknown installations and disabled add-ons. Your tracking preferences and history are preserved.

The selected agent’s status and last report time appear beside the agent. Expand **Connection details** for authentication, tool listing and call times in this session. Select **Features** on a service to see its [known operations and tracking support](mcp.md#mcp-setup). The cards separate research and auxiliary calls across all libraries and agents. Local API requests have their own totals. **Activity Details** applies the selected period and visibility filters. Scripts calling third-party services directly may bypass the hook.

Choose **Refresh** to check **Last delivery failure** and **Last skip** separately. An explicit Beaver sign-in error does not count as a successful call, even if the client exits with code `0`. Only managed hooks for Codex, WorkBuddy, Cursor, Antigravity, MiniMax Code and DeepSeek Harness save the time and reason for the latest such skip. WorkBuddy also reports recognized Beaver argument errors and oversized responses that leave attachment reads unconfirmed. Sign in to Beaver in the Zotero instance handling the query and check hook approval and the delivery port. See [Third-party tracking and diagnostics](mcp.md#mcp-setup).

`get_research_activity` returns research activity visible in the personal library. It excludes auxiliary records. Each event reports the number of visible linked papers in `paperCount` and lists up to three. AI events may include `service` and `tool`. Only confirmed Beaver highlight or note annotation batches linked directly to a single visible paper include `createdCount`. An absent field does not imply zero additions.

- Turn off a service’s switch to stop tracking new calls to it from all agents. Past activity stays visible. Agents can still call the service with the same MCP configuration and permissions.
- The top switch overrides individual switches. Turn it off to pause all third-party tracking. Turn it back on to resume with your saved choices. Built-in MCP tracking and independent local API tracking are unaffected.
- If an older hook omits the service name and a paused service is among the possible sources, ZoTracer skips that report.

If you see **Tracking points to another instance**, check which Zotero instance handles your queries. Choose **Switch third-party tracking** and confirm only if you want to move this client's third-party tracking here. The previous instance stops receiving events through that hook. Switching preserves built-in pairing, library data and query services. Past activity is not replayed. Review trust prompts and custom hooks, then reopen the client if needed.

Expand **Zotero local API** or **Manual setup and advanced settings** below as needed. With both local API and third-party tracking enabled, Codex users can configure the launcher under **kujenga deduplication** in advanced settings.

The built-in service counts calls directly. Skip extra reporting hooks. A search counts once regardless of result count. A follow-up lookup counts separately. The seven history, profile and Radar tools appear under **Activity Details → Auxiliary** without affecting research statistics or recommendations. Listing tools, cancelled saves and duplicate saves that add nothing create no records. Turning off **Track built-in calls** leaves the service available.

## Tools

| 工具 / Tool                     | 用途                               | Purpose                                                         |
| ------------------------------- | ---------------------------------- | --------------------------------------------------------------- |
| **默认只读 / Read only**        |                                    |                                                                 |
| `search_papers`                 | 检索文献，省略关键词按添加时间倒序 | Search metadata or omit the query for recent additions          |
| `get_paper`                     | 查看元数据、摘要和 PDF 键          | Get metadata, abstract and PDF keys                             |
| `read_pdf`                      | 按字符偏移读取 PDF 文本            | Read PDF text by character offset                               |
| `get_annotations`               | 查看高亮、批注和评论               | Read attachment annotations and comments                        |
| `get_notes`                     | 按文献键或笔记键读取笔记           | Read notes by paper or note key                                 |
| `find_related_notes`            | 按文本查找笔记                     | Find notes by text                                              |
| `check_duplicates`              | 按 DOI 或题名查重                  | Check DOI or title matches                                      |
| **研究记录 / Research history** |                                    |                                                                 |
| `get_research_profile`          | 读取已保存的研究画像和方法         | Read the saved profile and methods                              |
| `get_recent_reading`            | 查看本人近期阅读                   | List papers you recently opened                                 |
| `get_top_focus`                 | 按关注分查看高频文献               | Rank papers by focus score                                      |
| `get_reading_history`           | 回顾单篇文献的阅读、批注和笔记活动 | Review your reading, annotation and note activity for one paper |
| `get_research_activity`         | 按时间和参与者回顾活动             | Review activity by period and actor                             |
| `get_radar_recommendations`     | 查看已保存的雷达推荐               | Read a saved radar issue                                        |
| `get_research_context`          | 汇总画像、近期阅读、高频关注和雷达 | Combine profile, recent reading, focus and radar                |
| **新增 / Additions**            |                                    |                                                                 |
| `save_paper`                    | 按核实的书目信息新增文献           | Add a paper from verified metadata                              |
| `save_note`                     | 新建独立笔记或子笔记               | Create a standalone or child note                               |
| `save_research_idea`            | 保存研究灵感                       | Save an idea as a note                                          |
| `save_research_question`        | 保存待验证的问题                   | Save a question to revisit                                      |
| `save_literature_synthesis`     | 在一条笔记中综合多篇文献           | Save a synthesis with source links                              |

**研究回顾 / Research example** · `get_research_context` · `{"days":14,"limit":3}`

**确认后新增笔记 / Create a note after approval** · `save_research_question` · `{"title":"观察期与研究结果","content":"观察期长短是否会影响结果？"}`

笔记使用纯文本。填写 `itemKey` 可将笔记附在指定文献下，省略则新建独立笔记。`sourceKeys` 最多可关联 12 篇已核实的文库文献。

Notes accept plain text. Set `itemKey` for a child note or omit it for a standalone note. Use `sourceKeys` to link up to 12 verified papers in your library.
