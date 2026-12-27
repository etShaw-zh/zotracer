# ZoTracer · Zotero Skill, local API and MCP

[中文接入步骤](#中文接入步骤) · [English setup](#english-setup) · [Client configuration](#client-configuration)

## 中文接入步骤

在 **工具 → 连接器** 顶部查看 Zotero 服务、本地 API、MCP 接收状态和已上报活动的客户端数量。Zotero 未监听时，页面显示的地址仅为配置值。两个记录开关默认关闭，可分别使用。

### Zotero Skill 与本地 API

1. 在 Zotero 设置中允许本机应用通过本地 API 访问文献库。在 ZoTracer 中开启 **本地 API 活动追踪**。这条路径无需 Node.js 或 MCP 令牌。
2. 展开 **配置说明**，复制 Zotero 地址或 Skill 环境变量。默认端口为 `23119`。若开发实例使用 `23124`，可在调用 Skill 的终端执行以下命令，将脚本路径换成实际路径。

   ```sh
   export ZOTERO_LOCAL_BASE_URL=http://127.0.0.1:23124
   python3 /path/to/zotero.py status --json
   python3 scripts/zotero_skill.py --agent codex /path/to/zotero.py search "learning" --json
   ```

3. 状态检查不会计数。检索后查看 **最近本地调用**，或在 **活动明细 → AI 科研** 中按 Agent 查看调用。一次成功请求计一次，列表按当前页统计返回数量。跨页导出或先检索再逐条取详情会产生多条记录。

支持个人库与群组库的条目列表、检索、单条详情、子条目、全文、附件地址、集合、标签、群组列表、条目的新增、修改和删除，以及 Skill 通过 Connector 发起的导入。批量写入只统计成功的条目，全部失败时不记入。记录会保留操作类型、时间、可识别的 Agent、可用的结果数和文献标识。ZoTracer 不保存请求地址、搜索词、正文或附件路径。直接读取 SQLite、状态检查、失败请求和版本同步不会记入。关闭开关会停止观察，保留历史。

上例使用仓库中的 [启动脚本](../scripts/zotero_skill.py)，通过 `X-ZoTracer-Agent: codex` 标明发起请求的 Agent。它会调用原版 Skill，无需修改插件缓存。自定义本地客户端也可设置此请求头。支持 `codex`、`claude-code`、`cursor`、`antigravity`、`deepseek-harness`、`grok-build`、`gemini-cli`、`minimax-code`、`workbuddy` 和 `trae`。请求头中的 `workbd` 也会归入 WorkBuddy。该标识只用于显示和筛选，不会改变 MCP 接入状态。普通 Python 请求无法确定来源，插件不会按端口、安装目录或配对状态推断。

#### 直接读取本地 API

在本仓库根目录运行以下命令。使用连接器显示的端口，示例沿用上面的开发实例。第一条仅检查服务状态，第二条读取最近添加的 3 条记录并计入一次检索。直接读取无需安装 Zotero Skill。

```sh
python3 -B scripts/zotero_skill.py --get /api/
python3 -B scripts/zotero_skill.py --get '/api/users/0/items/top?sort=dateAdded&direction=desc&limit=3'
```

省略 `--agent` 时，启动脚本检查当前命令环境中的 Codex 和 DeepSeek Harness 标记。只有一个来源且标记完整时，它会在这次请求中自动添加 Agent 名称。标记不完整或相互冲突时保留未识别状态。脚本不发送会话编号。使用原版 Skill 的启动方式也支持这一行为。明确指定的 `--agent` 优先。

`--get` 限于本机的 `/api/` 路径，不跟随重定向。自定义 Python 调用可用 `from scripts.zotero_skill import local_get` 并调用 `local_get("/api/")`，返回字节串。该脚本不会修改系统网络设置或读取 Agent 历史记录。

#### 用 curl 自动识别 Agent（macOS 实验功能）

在 Zotero 11 的 **工具 → 连接器** 中开启 **本地 API 活动追踪**，再勾选 **自动识别 curl 来源（实验性）**。此选项默认关闭。让 Agent 直接执行下面的命令即可，无需启动脚本或自定义请求头。请将端口换成连接器显示的实际端口。成功后在 **活动明细 → AI 科研** 查看这次检索。

```sh
curl 'http://127.0.0.1:23124/api/users/0/items/top?limit=1'
```

ZoTracer 只对符合记录条件且未声明来源的标准 `curl` 请求进行识别。它用 macOS 的 `nettop` 在 curl 的回环连接中匹配本次请求的两个端口，再用 `ps` 核对 curl 和父进程的程序名。程序名能明确指向 Codex 等客户端时才会标注。插件不读取命令参数、环境变量或会话历史，也不保存进程号、路径、端口或终端信息。

**DeepSeek Harness 桌面版**　使用内置 Bash 工具直接运行上面的命令。ZoTracer 会核对工作进程和主程序是否来自同一个 `DeepSeek Harness.app`，并检查 curl 是否连接了交互终端。来自交互终端的请求不会自动标为 DeepSeek Harness。通过 npm 安装的 `dsh` 如果只显示为 `node`，可在 curl 命令中添加 `-H 'X-ZoTracer-Agent: deepseek-harness'` 明确标注。

识别最多等待 120 毫秒，同时最多处理 4 次识别。遇到通用的 `node`、Python、普通终端、连接不明确、超时或系统不支持时，成功请求仍计一次，来源保留为 **未识别的 Agent**。显式 `X-ZoTracer-Agent` 优先。识别结果仅用于统计，不作为身份验证依据。

原版 Zotero Skill 的检索请求没有专用标识。其他程序访问这些接口也可能计入 AI 活动。ZoTracer 会忽略明确标识为 Zotero MCP 或 Beaver Zotero 的请求。若同一个工具同时经过 MCP 钩子和本地 API，且未标识来源，可在该工具的本地 API 请求上添加 `X-ZoTracer-Skip: 1`，或只开启一种记录方式。

原版 Skill 导入时会默认生成以 `codex-` 开头的会话编号，其他 Agent 也能使用同一脚本。仅凭这个前缀无法判断来源。未提供有效来源标识时，导入仍可计入 AI 活动，来源显示为 **未识别的 Agent**。旧记录保持原样。

#### kujenga 与 Codex

1. 在连接器中接入 Codex，按提示更新并信任钩子。开启 MCP 接收、本地 API 和本地活动记录。
2. 在 **支持的 MCP 服务 → kujenga 去重** 点击 **复制 Codex 配置**。这会将只读启动器放入当前 Zotero 配置的 `zotracer-mcp` 目录。ZoTracer 不会修改 Codex 配置或安装 Python 依赖。
3. 在 Codex 的 `config.toml` 中用复制的 `[mcp_servers.kujenga-zotero]` 段替换原来的 kujenga 服务。避免保留两个别名。将 `command` 指向已安装 [kujenga/zotero-mcp](https://github.com/kujenga/zotero-mcp) 的 Python 解释器，保留启动参数并重启 Codex。原有其他服务不需要调整。
4. 通过该服务检索一次。即使底层有多个请求，也应只增加一次 Codex 调用。此启动器只读取当前配置端口上的个人文库，不支持群组库或云端。使用原始启动命令的服务不会自动切换。

独立 Python 脚本继续按成功的本地 API 请求计数。可用 `X-ZoTracer-Agent` 标注实际来源。暂停 MCP 接收或在连接器中断开 Codex 后，启动器的请求也会回到本地 API 计数。若客户端内的钩子未获信任、未执行或上报失败，请先修复接入，避免漏记。

### MCP 接入

本节介绍 **第三方 MCP 追踪**。要使用内置 **ZoTracer MCP**，请查看[首次接入](research-mcp.md#首次接入)。Codex 和 WorkBuddy 可直接在插件中 **预览接入**，确认后由插件在本机合并个人配置。内置服务自行记录调用，无需添加追踪钩子。

**让 Agent 帮你配置**　打开[客户端列表](#client-configuration)，选择你正在使用的 Agent，展开该客户端的配置指令，复制中文代码块并发给它。首次验证只做一次只读检索。已验证成功后，可跳过下面的接入步骤。

请在运行 Zotero 的电脑上安装 Node.js，并使用下方列出的客户端之一，或通过[通用代理接口](#proxy)上报。此功能默认关闭。先确认客户端已经能通过下表中的服务查询文献。ZoTracer 只接收接入后的调用，无需向它提供模型密钥或 Zotero Web API 密钥。

**安装与追踪**　打开连接器或点击 **刷新** 时，ZoTracer 会检查本机安装情况。**已检测到** 包含已安装但被禁用的插件。**追踪中** 只统计检测到、插件未禁用、总开关和服务开关都开启的服务。安装状态不代表服务在线、已登录或钩子已获授权。

ZoTracer 检查当前 Zotero 实例中的 Beaver、cookjohn 和 ZotSeek 插件。对于 [54yyyu](https://github.com/54yyyu/zotero-mcp/blob/main/pyproject.toml) 和 [kujenga](https://github.com/kujenga/zotero-mcp/blob/main/pyproject.toml)，它在常见的 uv、pipx、用户级 pip 安装目录及当前配置的 kujenga 虚拟环境中核对发行包、模块和启动程序。两者都可使用 `zotero-mcp` 命令，仅凭命令名无法区分。检查不会运行这些程序或向服务发请求。

**未检测到** 表示在上述范围内没有找到匹配安装。自定义虚拟环境、容器和远程服务可能属于这种情况。**无法确认安装状态** 表示检测未能完成。两种情况都保留追踪开关和历史记录，仍按原设置接收有效上报。

**查看功能**　点击每个连接器的功能数，按用途查看清单。选择层级可筛选并查看统计口径。点 **显示工具名** 或 **显示接口** 核对实际名称。查看或筛选不会发起调用，也不会改变权限。

| 层级     | 例子                                                                       | 如何统计                                                                     |
| -------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 科研追踪 | 查找文献、查重、查找相似论文、获取引文、读 PDF、添加批注、合并重复文献     | 每次成功调用计一次。能可靠关联的文献按原有规则参与关注度统计                 |
| 辅助记录 | 列出文库、分类或标签，管理分类，导出书目，查询附件路径，回顾研究画像或历史 | 仅计入连接器和明细。保留工具和来源等必要信息，不保存结果、文献关联或文件路径 |
| 不记录   | 系统状态、索引维护、切换文库、授权、底层文件传输                           | 不生成活动记录                                                               |

同一操作按用途划分。列出分类属于辅助记录，查询某个分类中的文献属于科研追踪。明确导出书目属于辅助记录，读取具体文献的引文属于科研追踪。旧版本地 API 的分类、群组、标签列表及文件地址查询按辅助记录展示，不改写原始数据。旧记录没有保存导出格式，无法区分的请求沿用原分类。以前未上报的调用不会补录。

清单离线提供，包含已知的可选和兼容工具。实际可用项由版本、授权和服务设置决定，第三方动态扩展不在清单内。追踪标记表示 ZoTracer 能识别符合条件的调用。调用是否入账还取决于开关、执行结果与上报情况。例如 cookjohn 的全文数据库统计请求不计入活动。

**连接器** 按服务累计各文库的科研与辅助调用。本地 API 独立汇总。**活动明细** 按时段、文库和可见范围筛选。未能确定文库的调用只在全部文库下显示。

| 服务                                                                  | 推荐服务名        | 可记录的主要操作                                                 |
| --------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------- |
| [Beaver](https://www.beaverapp.ai/docs/mcp-server)                    | `beaver-zotero`   | 检索、详情、附件、批注、笔记、写入与文库导航                     |
| [Zotero MCP · 54yyyu](https://stevenyuyy.com/zotero-mcp/api.html)     | `54yyyu-zotero`   | 检索、查重、全文、PDF、批注、笔记、引文分析、文库更新与书目导出  |
| [Zotero MCP · cookjohn](https://github.com/cookjohn/zotero-mcp)       | `cookjohn-zotero` | 检索、详情、全文、PDF 分页、批注、笔记、文库更新、引文与书目导出 |
| [Zotero MCP · kujenga](https://github.com/kujenga/zotero-mcp)         | `kujenga-zotero`  | 检索、详情与全文                                                 |
| [ZotSeek](https://github.com/introfini/ZotSeek/blob/main/docs/MCP.md) | `zotseek`         | 检索、查找相似文献                                               |

已有 `zotero` 等通用名称可继续使用。54yyyu 的兼容工具 `search` 和 `fetch` 只在服务名明确为 54yyyu 时识别，避免混入其他服务的同名调用。部分服务的工具同名，无法从工具与结果区分时会保留相应调用但不标注服务。多套服务并用时，建议采用表中的专用名称。旧版一键接入的客户端如显示 **更新规则**，点击后重新打开客户端，按需重新信任钩子。手动接入请同步更新脚本和匹配规则。

1. 打开 **ZoTracer → 工具 → 连接器**。页面根据本机的可执行文件、应用目录和配置文件识别客户端，优先显示需要处理的项目。未检测到的客户端默认折叠。仅打开页面不会改动客户端设置。
2. 若 MCP 接收已开启，在目标客户端旁点击 **一键接入**，否则点击 **开启并接入**。ZoTracer 会部署内置脚本和客户端专用令牌，并向用户级配置添加追踪钩子。已有手动接入请勿重复配置。
3. 若提示需要 Node.js，请先安装 [Node.js](https://nodejs.org/en/download) 并刷新。若配置文件格式不兼容、已自行修改追踪钩子或安装在特殊位置，请查看 **手动接入与高级设置**。DeepSeek Harness 使用实验性桥接插件，需要客户端提供该插件。
4. 重新打开客户端，按提示检查并信任钩子。保持 Zotero 主窗口打开，用客户端原生 MCP 工具做一次获准的只读检索。在 **连接器** 中确认对应客户端从 **等待调用** 变为 **已收到活动**。点击该客户端的 **查看活动**，确认时间线新增一条。若找不到记录，请选择 **全部** 文库和相应日期。
5. 如需检查 **随后打开**，在 Zotero 中打开检索命中的一篇论文，再刷新。选择涵盖检索和打开操作的日期范围，查看该标记。

**最近 MCP 上报** 显示该客户端上一次成功上报的时间。早于本次接入或恢复接收的记录会标注 **上次接入期间**。这个时间无法说明客户端当前是否在线。例如，Codex 直接通过本地 API 检索时，只会更新 **最近本地调用**。若已识别出 Codex，可在 **查看活动** 中看到这两种渠道的记录。

**管理连接**　点击客户端旁的 **更多操作 → 断开连接** 会移除该客户端的追踪钩子并撤销专用令牌，其他客户端和历史活动不受影响。关闭 **接收 MCP 活动** 可暂停 MCP 接收，重新开启后自动接入的客户端可继续使用。若已接入的客户端丢失脚本或令牌文件，点击 **修复接入**。

**手动接入**　仅在需要自定义路径、已有代理或自动检测不可用时使用。先打开 **接收 MCP 活动**，展开 **手动接入与高级设置**，点击 **复制令牌**。

1. 把令牌单独保存为主目录下的纯文本文件 `~/.zotracer-mcp-token`，限制为仅本人可读写。也可以给客户端进程设置环境变量 `ZOTRACER_MCP_TOKEN`，它优先于文件。令牌可以签发活动记录，请勿放进聊天、项目或共享配置。
2. 将 [mcp-activity.cjs](../scripts/mcp-activity.cjs) 下载到本机的固定位置。此脚本无需安装 npm 包，可用 Node.js 24 运行。按下方[客户端配置](#client-configuration)添加钩子。请保留已有设置，把示例里的脚本路径换成本机绝对路径。

在 **活动明细** 中选择 **全部调用** 核对科研和辅助两类调用。选择 **AI 科研** 可按七种科研操作筛选，选择 **辅助记录** 可单独查看辅助调用。点击 **全部** 还可查看人工活动。辅助记录不影响科研次数、活跃日、Agent 统计图、高频关注、里程碑和研究画像。

**AI 来源**　按 Agent 汇总调用次数。例如，Codex 发起的 MCP 调用和注明 Codex 来源的本地请求共用一个筛选项。缺少来源标识的调用显示为 **未识别的 Agent**。前五个来源按次数降序显示，展开 **更多** 查看其他来源。可同时选择多个 Agent。导出 CSV 时保留筛选出的辅助记录。分享统计时只使用人工活动和科研追踪。CSV 的 **活动来源** 列标明 Agent，**MCP 服务** 列记录可识别的服务。筛选不影响接收设置。

**调用和文献怎样计数？** 一次检索或批量请求只记一次 AI 调用。每篇能识别的文献在 **高频关注** 中各加一次。同一请求同时返回论文、它的 PDF 和批注时，三条结果只关联一篇文献。一次检索命中 5 篇，随后再次调阅其中 1 篇，合计 2 次调用。这篇文献累计 2 次关注，其余 4 篇各 1 次。

在 **活动明细 → AI 科研** 中展开 **关联文献**，按返回顺序查看文章，点击标题可在 Zotero 中定位。筛选文库时，跨库调用只列出所选范围内的文献。同一次调用仍只显示一条记录。未返回可识别条目标识、条目标识对应多个文库且无法判断归属，或只有结果数的旧记录，都无法补出对应文献。手动接入 MCP 的用户需要更新 [上报脚本](../scripts/mcp-activity.cjs)，一键接入的脚本随插件自动更新。

AI 科研活动可推进活跃日和文献相关徽章，徽章始终按全部历史计算。调用本身不增加阅读、笔记或批注次数，也不进入月报和年报。

**重复投递与批量操作**　同一 Agent 在同一会话中重复上报相同调用编号，只计一次。并行调用即使参数相同也分别计数。缺少稳定调用编号时，重复投递仍可能多计。成功删除文献或批注计一次写入，不给其他文库中恰好同键的文献增加关注次数。

**批注数量**　Beaver 一批新增 7 条批注、失败 2 条时，活动明细显示 1 次写入、新增 7 条批注。明确零新增或全部失败时不计写入。旧回执缺少数量时保留调用，省略未知的新增数和分组合计。批注条数不增加该文献的 AI 调用次数。

**客户端限制**　正常检索即使返回 0 条也计一次。明确的参数错误不计成功。WorkBuddy 只向钩子提供超长结果的错误提示时，ZoTracer 无法确认读取成功，会跳过该次上报，不访问客户端的缓存文件。使用原生工具并按需分段读取附件。脚本直连第三方服务可能绕过追踪钩子。

**随后打开**　调阅之后、选定时段结束之前，Zotero 打开过这篇文献或选中过它的阅读标签页。这个标记只表示先后顺序，无法判断谁打开了文献、是否读完或是否引用。全文工具也可能只返回部分内容。

**隐私与停用**　脚本在本机内存中处理工具输入和结果，只向 Zotero 本地端口发送签名和必要字段。ZoTracer 的 MCP 记录不保存问题、搜索词、论文正文或模型回答。若工具实际在 Zotero 中写入笔记或打开阅读器，这些变化仍按原有规则记录，可能包含笔记正文。取消勾选后接收立即停止，保留历史记录。手动接入的客户端需自行移除钩子和令牌文件，重新启用接收后需更新手动令牌。

**端口与诊断**　已一键接入的上报脚本随当前 Zotero 实例自动更新端口。手动脚本默认使用 `23119`，其他端口请在客户端进程中设置 `ZOTRACER_MCP_PORT`。MCP 服务本身的地址需指向安装了该服务的实例，例如 `http://127.0.0.1:23124/beaver/mcp`。ZoTracer 不会改写第三方服务的地址。

点击 **刷新**，分别查看托管钩子的 **最近投递失败** 和 **最近跳过**。

- **投递失败** 保留最近一次失败的时间、端口和原因。连接失败或超时请核对监听地址。令牌无效或缺失时，请确认配对后使用 **修复接入**。
- **跳过** 仅保留该客户端最近一次跳过的时间和原因，不保存工具内容或文件路径。Codex、WorkBuddy、Cursor、Antigravity、MiniMax Code 和 DeepSeek Harness 的托管钩子收到 Beaver 明确要求登录的错误响应时，会记录这一原因，调用不计成功。WorkBuddy 还会提示已识别的 Beaver 参数错误，以及因附件响应过长而无法确认读取成功的情况。手动钩子、超过 8 MiB 的钩子输入、未支持的工具和后台索引都不会生成这条提示。

客户端进程退出码为 `0` 时，仍需查看工具响应。若提示登录，请在处理查询的 Zotero 实例中登录 Beaver。若没有记录或提示，请核对查询地址和钩子上报端口是否指向同一实例，再检查服务名、脚本路径、Node.js 和客户端是否已信任并执行钩子。

**有限重投**　遇到超时、瞬时网络错误或 HTTP 5xx，钩子在时间允许时最多重投一次相同的签名摘要，沿用调用编号、端口和凭据。每次发送最多 750 毫秒，两次之间等待 75 毫秒，从开始读入到发送共预留 2 秒。端口或凭据发生变化、凭据失效或收到 HTTP 4xx 时停止。重投不执行原工具，不会再次检索或写入。钩子不保存待发队列，不补录离线调用、直接执行的 CLI 命令或历史对话。

托管脚本随插件更新。若脚本已由用户修改，自动升级会保留文件并提示检查配置。手动安装的副本请自行更新[上报脚本](../scripts/mcp-activity.cjs)和匹配规则。

## English setup

Open **Tools → MCP** to check the Zotero service, local API, MCP receiver and number of clients reporting via MCP. When Zotero is offline, the address is the configured value only. Local API recording and MCP receipt are independent and off by default.

### Zotero Skill and local API

Allow local API access in Zotero, then enable **Local API tracking** in ZoTracer. No MCP token or Node.js installation is needed. Expand **Setup details** to copy the address or Skill environment variable. Set `ZOTERO_LOCAL_BASE_URL` in the environment that launches the Skill when the address differs from its default. For example, a development profile on port 23124 can use the following commands.

```sh
export ZOTERO_LOCAL_BASE_URL=http://127.0.0.1:23124
python3 /path/to/zotero.py status --json
python3 scripts/zotero_skill.py --agent codex /path/to/zotero.py search "learning" --json
```

Check **Last local call** after the search. Open **Activity Details → AI research** to see the calling agent. Each successful request counts once. A paginated export or a search followed by several item lookups can produce multiple calls. The count reflects the returned page when available. Supported requests include item lists, searches, metadata, children, full text, attachment URL lookups, collection, tag and group lists, item creation, edits, deletions and Skill imports via the Connector. For batch writes, ZoTracer counts only successful changes and skips batches with none. Status checks, failed requests, version sync and direct SQLite reads do not count.

The [launcher](../scripts/zotero_skill.py) calls the installed Skill with the header `X-ZoTracer-Agent: codex` and leaves the installed plugin intact. Use the ID of the calling agent. Supported IDs are `codex`, `claude-code`, `cursor`, `antigravity`, `deepseek-harness`, `grok-build`, `gemini-cli`, `minimax-code`, `workbuddy` and `trae`. The header value `workbd` also counts toward WorkBuddy. Custom local clients may send the same header. This is a display label and has no effect on signed MCP receipts. A generic Python user agent, the port, or an installed client cannot identify the caller.

#### Direct local API reads

Run these commands from the checkout with the base URL set to the address shown in Connectors. The first checks server status. The second reads the three most recently added items and counts as a single search. Direct reads do not require the Zotero Skill.

```sh
python3 -B scripts/zotero_skill.py --get /api/
python3 -B scripts/zotero_skill.py --get '/api/users/0/items/top?sort=dateAdded&direction=desc&limit=3'
```

Omit `--agent` to let the launcher detect Codex or DeepSeek Harness from the current shell. It sends only the agent name when one complete set of markers is present. Missing or conflicting markers leave the request unlabelled. No session ID is sent. This works for both direct reads and the installed Skill. An explicit `--agent` takes precedence.

`--get` accepts only loopback `/api/` paths and does not follow redirects. Python clients can import `local_get` from `scripts.zotero_skill` and call `local_get("/api/")` to receive bytes. The launcher leaves network settings alone and does not inspect agent histories.

#### Automatic curl attribution on macOS (experimental)

In Zotero 11, open **Tools → MCP**, turn on **Local API tracking**, then select **Identify curl sources (experimental)**. This setting is off by default. Have the agent run curl directly with the port shown in Connectors. No launcher or custom header is required. Check **Activity Details → AI research** for the search.

```sh
curl 'http://127.0.0.1:23124/api/users/0/items/top?limit=1'
```

For eligible requests with a standard curl user agent and no explicit label, ZoTracer uses macOS `nettop` to match both ports of the live curl loopback connection. It then checks the executable names of curl and its parent processes with `ps`. A recognizable agent executable such as Codex supplies a display label. ZoTracer reads no command arguments, environment variables or session history and keeps no process IDs, paths, ports or terminal details from this check.

**DeepSeek Harness desktop**　Run the command above with the built-in Bash tool. ZoTracer checks that the worker and its parent use the same `DeepSeek Harness.app` executable and that curl has no controlling terminal. Commands from an interactive terminal do not receive this label automatically. For npm installations of `dsh` that appear only as `node`, add `-H 'X-ZoTracer-Agent: deepseek-harness'` to the curl command to supply the label.

Each lookup has a 120 ms timeout, with up to four lookups in flight. Generic runtimes such as Node and Python, ordinary terminals, ambiguous connections, timeouts and unsupported systems leave the source unknown. Successful requests still count once. An explicit `X-ZoTracer-Agent` takes precedence. These labels are for statistics only and cannot authenticate a caller.

The stock Skill sends ordinary HTTP requests. Other apps accessing those endpoints may count as AI activity. ZoTracer skips identifiable Zotero MCP and Beaver Zotero requests. When using an MCP hook with an unmarked local API client, send `X-ZoTracer-Skip: 1` on the underlying API requests or enable just one recording method. ZoTracer saves no search text, URLs, attachment paths or response bodies. Turning recording off keeps previous records.

The stock Skill uses a `codex-` session prefix for imports even when another agent runs it. Without an agent label or recognizable client name, imports can still count as AI activity under **Unknown agent**. Existing records keep their original attribution.

#### kujenga with Codex

1. Connect Codex, update its hook rules if prompted, and trust the hook in Codex. Enable MCP receiving, the local API and local activity recording.
2. Under **Supported MCP services → kujenga deduplication**, choose **Copy Codex configuration**. This installs a read-only launcher in the current Zotero profile’s `zotracer-mcp` directory. ZoTracer leaves Codex settings and Python dependencies untouched.
3. Replace the existing kujenga entry in Codex’s `config.toml` with the copied `[mcp_servers.kujenga-zotero]` section. Keep just one name for this service. Set `command` to the Python interpreter with [kujenga/zotero-mcp](https://github.com/kujenga/zotero-mcp) installed, keep the supplied arguments and restart Codex.
4. Run a search. Multiple underlying requests should produce one Codex activity. The launcher only reads the personal library on the current profile’s local port. Existing servers using their original command must switch to this launcher to use this feature.

Independent Pyzotero scripts still count per successful request. Use `X-ZoTracer-Agent` to label their source. Pausing MCP receiving or disconnecting Codex in ZoTracer restores per-request local API tracking for the launcher. An untrusted or failing hook can still lose a report while paired. Check the connector before relying on the counts.

### MCP setup

This section covers **Third-party MCP tracking**. For the built-in **ZoTracer MCP**, see [Pair and verify](research-mcp.md#pair-and-verify). Codex and WorkBuddy users can choose **Preview setup** and confirm a local update to personal settings. The built-in service tracks calls directly and needs no reporting hook.

**Ask your agent to set up tracking.** Choose your agent in the [client list](#client-configuration). Expand its setup prompt and copy the English block into that client. The prompt checks one read-only search. Once you verify the activity, you can skip the connection steps below.

Use one of the clients below or the [proxy adapter](#proxy) on the same computer as Zotero. First check that your client can already search through a supported service. Recording is off by default.

**Installation and tracking**　Open Connectors or choose **Refresh** to check local installations. **Detected** includes disabled add-ons. **Tracking** counts detected services with both tracking switches on, excluding disabled add-ons. Installation does not confirm that a service is online, signed in or reporting through a trusted hook.

ZoTracer checks the current Zotero instance for Beaver, cookjohn and ZotSeek. For [54yyyu](https://github.com/54yyyu/zotero-mcp/blob/main/pyproject.toml) and [kujenga](https://github.com/kujenga/zotero-mcp/blob/main/pyproject.toml), it checks distribution metadata, the module and the launcher in common uv, pipx and user pip locations and the current profile's kujenga environment. Both projects can provide the same `zotero-mcp` command. The check runs no commands and sends no requests to the services.

**Not detected** means no matching installation was found in those locations. Custom environments, containers and remote services can fall outside the scan. **Installation unknown** means the check could not be completed. Both states preserve switches and history. Valid reports still follow your saved settings.

**View features**　Expand the count beside each connector. Filter by tier to read how it is counted, and select **Show tool names** or **Show endpoints** to check identifiers. Browsing the catalog never calls a tool or changes permissions.

| Tier         | Examples                                                                                                           | Counting                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Research     | Search, duplicate detection, similar papers, citations, PDF reads, annotations, confirmed merges                   | Each successful call counts once. Only reliably identified papers can receive focus credit         |
| Auxiliary    | Library, collection and tag lists, collection management, bibliography exports, attachment paths, research reviews | Included in connector totals and activity details. No paper links, results or file paths are saved |
| Not recorded | Status checks, index maintenance, switching libraries, authorization and file transfers                            | No activity record                                                                                 |

Listing collections is auxiliary. Looking up papers in a collection counts as research. Explicit bibliography exports are auxiliary, while a citation lookup counts as research. Earlier local API calls for collections, groups, tag lists and attachment URLs are classified as auxiliary when read. The original rows are preserved. Old requests without a recorded export format keep their existing classification. Unreported calls cannot be recovered.

This offline catalog includes known optional and legacy tools. Availability depends on version, permissions and service settings. Dynamically registered extensions are outside its scope. Recording also depends on the switches, result and successful reporting. For example, cookjohn full-text database statistics do not count as activity.

**Connectors** counts research and auxiliary calls across all libraries by service. Local API requests have a separate total. **Activity Details** applies period, library and visibility filters. Calls without a known library appear only in the all-libraries view.

Use `beaver-zotero` for Beaver, `zotseek` for ZotSeek, and `54yyyu-zotero`, `cookjohn-zotero` or `kujenga-zotero` to distinguish the three Zotero MCP implementations. The existing `zotero` alias still works. For the generic `search` and `fetch` compatibility tools, use the explicit `54yyyu-zotero` name to avoid ambiguous attribution. Shared tools with ambiguous results can count without a service label. If a connected client shows **Update rules**, select it, reopen the client and approve the hook if prompted. For manual setups, update both the script and matcher.

1. Open **ZoTracer → Tools → MCP**. The dashboard checks known binaries, app directories and configuration files locally. Clients needing attention appear first. Undetected clients are collapsed by default. Viewing the list leaves client settings untouched.
2. Choose **Connect** beside a detected client. If the receiver is off, choose **Enable and connect** to turn it on at the same time. ZoTracer deploys the bundled script and a client-specific token and adds a user-level hook. Avoid configuring a second hook if one is already installed manually.
3. Install [Node.js](https://nodejs.org/en/download) if prompted and refresh. For unusual locations or customized settings, use **Manual setup and advanced settings**. DeepSeek Harness requires its experimental Claude Code bridge.
4. Restart the client and review the hook. With Zotero open, approve one read-only search through the client's native MCP tools. Under **Tools → MCP**, check that **Waiting for a call** changes to **Activity received**. Choose **View activity** beside that client and look for one new call in the timeline. If it is missing, select **All** libraries and check the date range.
5. To check **Opened later**, open a paper from the results in Zotero and refresh. Choose a period that includes both the search and the open.

**Last MCP report** shows the client’s last successful MCP delivery. Reports from before the latest pairing or resume are marked **Previous connection**. The timestamp cannot tell you whether the client is online. For example, a direct local API search from Codex updates only **Last local call**. When ZoTracer identifies Codex, **View activity** shows both channels together.

In **Activity Details**, **All calls** includes both research and auxiliary records. Filter by **AI research** for seven research actions or **Auxiliary** for supporting operations. **All** also includes human activity. Auxiliary calls stay out of research totals, active days, agent charts, paper rankings, milestones and research profiles.

The **AI sources** filter groups calls by agent. For example, Codex calls through MCP and tagged local requests from Codex share one count. Calls without an identifiable agent appear under **Unknown agent**. The first five sources appear in order of call count. Choose **More** for the remaining sources. Selecting several agents includes calls from any of them. CSV exports include selected auxiliary calls. Shared research statistics exclude them. The **Activity source** column identifies the agent. Changing the selection leaves recording settings unchanged.

A search or batch counts as one AI call. Each distinct paper identified in the returned page or successful batch contributes once to **Top Focus**. A paper, its PDF and its annotations all count toward the same paper. For example, a search returning five papers followed by a lookup of one of them gives two calls. That paper receives two hits and the other four receive one each.

Expand **Linked articles** under **Activity Details → AI research** to see the papers in result order. Click a title to locate the paper in Zotero. A library filter keeps the matching papers within a single call. Historical calls that stored only a count retain that count. For manual MCP setups, update the [hook script](../scripts/mcp-activity.cjs) to report article identifiers. Managed hooks update automatically.

**Retries and batches**　Repeated deliveries of a call ID from the same agent and session count once. Parallel calls with different IDs count separately even with identical arguments. Without a stable ID, a replay may count twice. Deleting an item or annotation counts as a write without crediting a paper with the same key in another library.

**Annotation counts**　If Beaver creates seven annotations and two fail, Activity Details shows one write and seven added annotations. Explicit zero additions or total failures do not count as writes. Older successful receipts without counts retain the call, with the unknown quantity and group total omitted. Batch size does not increase a paper’s AI call count.

**Client limits**　A successful search with no matches counts once. Explicit input errors are skipped. If WorkBuddy passes only an oversized-result error to the hook, ZoTracer skips that unconfirmed read and leaves the client cache untouched. Use native tools and read attachments in short sections. Scripts calling third-party services directly may bypass tracking.

AI activity contributes to badges for active days, distinct papers and revisits. Badges use the full history regardless of the filter. A call alone adds no reading session, note or annotation. Monthly and annual reports exclude MCP calls.

**Opened later** means Zotero opened the paper or selected its reader tab after the retrieval and by the end of the selected period. This measures sequence only. It cannot tell who opened the paper, how much was read or whether a model cited it. Full-text tools can truncate their output.

Managed hooks follow the instance’s listening port automatically. For a manual hook on a non-default port, set `ZOTRACER_MCP_PORT` in the client environment. Check that your MCP server URL points to the profile running that service. ZoTracer leaves that URL unchanged.

Choose **Refresh** to check two separate diagnostics for managed hooks.

- **Last delivery failure** shows the time, port and reason. Check the listener for timeouts and connection errors, or repair pairing for credential errors.
- **Last skip** keeps only the time and reason for the most recent skip per client. It stores no tool content or file paths. When Beaver explicitly asks the user to sign in, managed hooks for Codex, WorkBuddy, Cursor, Antigravity, MiniMax Code and DeepSeek Harness record that reason. The call does not count as successful. WorkBuddy also reports recognized Beaver argument errors and oversized responses that leave attachment reads unconfirmed. Manual hooks, inputs over 8 MiB, unsupported tools and background indexing do not produce this notice.

Check the tool response even when the client exits with code `0`. If prompted, sign in to Beaver in the Zotero instance handling the query. If both the activity and the notice are missing, check that the query URL and hook delivery port point to the same instance. Verify the server name, script path and Node.js installation, then confirm the client approved and ran the hook.

**Delivery retry**　After a timeout, a transient network error or an HTTP 5xx response, the hook can resend the same signed summary once, using the original call ID, port and credential. It waits 75 ms between attempts. Each attempt has a 750 ms limit within a two-second budget starting when the hook begins reading input. An HTTP 4xx response or a changed port, changed credential or revoked pairing stops the retry. The hook never reruns the tool or queues deliveries on disk. It cannot reconstruct offline calls, direct CLI commands or past conversations.

Managed hooks update with the plugin. ZoTracer preserves locally modified scripts and prompts you to review them. For manual copies, update the [hook script](../scripts/mcp-activity.cjs) and matcher yourself.

To disconnect a managed client, choose **More actions → Disconnect** in its row. Previous activity remains available. For a manual integration, remove its hook and token file yourself. Disabling and re-enabling receipt rotates the manual token.

## Client configuration

每个客户端都有中英文配置指令。展开后任选一段发给对应的 Agent。下方 JSON 和 YAML 示例仅供手动接入使用。自动接入会在 Zotero 配置目录的 `zotracer-mcp` 子目录保存脚本和各客户端独立的令牌文件。请勿分享、同步或上传这些文件。检测到客户端仅表示找到了本机安装或配置痕迹，卸载后留下的配置也有可能被识别。

Each client has a prompt in English and Chinese. Expand the prompt and send one block to that client. The JSON and YAML examples are for manual setup only. ZoTracer puts the managed script and one credential file per client under `zotracer-mcp` in the Zotero profile. Keep this directory private. A detected client can be an installation or a configuration left behind after uninstalling.

[Codex](#codex) · [Claude Code](#claude-code) · [Cursor](#cursor) · [Antigravity](#antigravity) · [DeepSeek Harness](#deepseek-harness) · [Grok Build](#grok-build) · [Gemini CLI](#gemini-cli) · [MiniMax Code](#minimax-code) · [WorkBuddy](#workbuddy) · [TRAE AI](#trae) · [通用 MCP 代理 / Proxy](#proxy)

请将示例合并到已有配置，替换脚本绝对路径。若客户端找不到 Node.js，也请使用 Node.js 的绝对路径。每次调用只选一种上报方式，以免重复记录。除上表中的服务名外，支持 `zotero`、`zotero-mcp` 和 `beaver`。三种专用的 Zotero MCP 名称也可以带 `-mcp` 后缀。连字符可以换成下划线。

Merge the snippet with the existing settings. Use an absolute script path and, if necessary, an absolute path to Node. Use one reporting path per call to avoid duplicates. The script accepts only the server aliases above and the library tools listed in [the adapter](../scripts/mcp-activity.cjs).

### Codex

<details>
<summary>复制给 Codex 的配置指令 · Copy the Codex setup prompt</summary>

```text zh
请帮我把 Codex 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查 $CODEX_HOME/hooks.json（默认 ~/.codex/hooks.json）的 PostToolUse。提醒我在设置或 /hooks 中核对 ZoTracer 脚本路径并亲自信任。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#codex
```

```text en
Set up ZoTracer tracking for Codex’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check PostToolUse in $CODEX_HOME/hooks.json (default ~/.codex/hooks.json). Ask me to review the ZoTracer script path and approve it in Settings or /hooks.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#codex
```

</details>

一键接入后，Codex 的 **PostToolUse** 列表会显示 **ZoTracer · 记录 Zotero 文献操作**。如果旧版只显示「钩子 2」等编号，请在 **工具 → 连接器 → Codex** 点击 **更新名称**。这只会补充显示文字。若 Codex 提示重新审核，请核对钩子后再信任。手动配置的用户可在自己的命令对象中加入下例的 `statusMessage`，无需重复添加钩子。

For an older managed hook with a generic numbered label, choose **Tools → MCP → Codex → Update name**. This only changes the display text. Review the hook again if Codex prompts you. For manual setups, add `statusMessage` to the existing command entry.

将 [Codex 钩子](https://learn.chatgpt.com/docs/hooks#where-codex-looks-for-hooks)加入 `~/.codex/hooks.json` 或 `$CODEX_HOME/hooks.json`，在设置或 `/hooks` 中审核。Review the hook in **Settings → Hooks** or `/hooks`.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)__.*$",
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

<details>
<summary>复制给 Claude Code 的配置指令 · Copy the Claude Code setup prompt</summary>

```text zh
请帮我把 Claude Code 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查 $CLAUDE_CONFIG_DIR/settings.json（默认 ~/.claude/settings.json）的 hooks.PostToolUse。保留已有规则，排查项目配置是否重复上报。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#claude-code
```

```text en
Set up ZoTracer tracking for Claude Code’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check hooks.PostToolUse in $CLAUDE_CONFIG_DIR/settings.json (default ~/.claude/settings.json). Preserve existing rules and check for duplicate reporting from project hooks.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#claude-code
```

</details>

将 [Claude Code 钩子](https://code.claude.com/docs/en/hooks#match-mcp-tools)加入 `~/.claude/settings.json`。Append to the existing `hooks.PostToolUse` array when present.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)__.*$",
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

<details>
<summary>复制给 Cursor 的配置指令 · Copy the Cursor setup prompt</summary>

```text zh
请帮我把 Cursor 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查 ~/.cursor/hooks.json 的 version 是否为 1，并确认 hooks.afterMCPExecution 只调用一次 ZoTracer，客户端标识为 cursor。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#cursor
```

```text en
Set up ZoTracer tracking for Cursor’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check that ~/.cursor/hooks.json uses version 1 and hooks.afterMCPExecution runs ZoTracer once with the cursor client ID.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#cursor
```

</details>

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

<details>
<summary>复制给 Antigravity 的配置指令 · Copy the Antigravity setup prompt</summary>

```text zh
请帮我把 Antigravity 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查 ~/.gemini/config/hooks.json 顶层的 zotracer.PostToolUse，确认可匹配直接调用和 call_mcp_tool，且回调含 result。别改 Gemini CLI 的配置。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#antigravity
```

```text en
Set up ZoTracer tracking for Antigravity’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check the top-level zotracer.PostToolUse in ~/.gemini/config/hooks.json. Verify direct MCP calls and call_mcp_tool both match and the hook receives result. Leave Gemini CLI settings alone.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#antigravity
```

</details>

在 `~/.gemini/config/hooks.json` 顶层添加 [钩子组](https://antigravity.google/docs/hooks/)。请使用提供 `result` 的版本。The top-level group handles both [direct MCP tools and deferred calls](https://antigravity.google/docs/mcp/) through `call_mcp_tool`. The hook must include the tool result.

```json
{
  "zotracer": {
    "PostToolUse": [
      {
        "matcher": "^(call_mcp_tool|mcp_(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)_.*)$",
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

<details>
<summary>复制给 DeepSeek Harness 的配置指令 · Copy the DeepSeek Harness setup prompt</summary>

```text zh
请帮我把 DeepSeek Harness 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
核对当前运行时与实际使用的配置（桌面版选 desktop）。检查 @deepseek-ai/dsh-hooks-claude-code 和 @deepseek-ai/dsh-hook-protocol 的兼容性，升级前征得我同意，保留兼容性检查。
检查 $DSH_HOME/cordis.patch.yml（默认 ~/.dsh/cordis.patch.yml）中的 zotracer-mcp 是否指向当前实例的 deepseek-hooks.json。保留其他桥接，重开后确认 PostToolUse 已加载。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#deepseek-harness
```

```text en
Set up ZoTracer tracking for DeepSeek Harness’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Identify the active runtime and profile (desktop for the desktop app). Check compatibility of @deepseek-ai/dsh-hooks-claude-code and @deepseek-ai/dsh-hook-protocol. Ask before updating either. Keep compatibility checks enabled.
In $DSH_HOME/cordis.patch.yml (default ~/.dsh/cordis.patch.yml), verify that zotracer-mcp points to this profile’s deepseek-hooks.json. Preserve other bridges and check PostToolUse after reopening.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#deepseek-harness
```

</details>

如果升级 Harness 后能查到文献却没有新记录，请检查当前配置中的桥接插件和协议包是否都兼容运行时。桌面版要核对 `desktop` 配置。版本不兼容时，连接器可能显示「等待调用」，但 Harness 已停用钩子。更新兼容组件后，完全退出并重开 Harness，再检索一次。

If searches still work after a Harness update but tracking stops, check the bridge and protocol packages against the active runtime. Check the `desktop` profile for the desktop app. Harness can disable an incompatible hook while ZoTracer still shows **Waiting for a call**. After updating the affected components, quit and reopen Harness and try one search.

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
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)__.*$",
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

<details>
<summary>复制给 Grok Build 的配置指令 · Copy the Grok Build setup prompt</summary>

```text zh
请帮我把 Grok Build 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查终端版 ~/.grok/hooks/zotracer.json 的 PostToolUse 是否按 server__tool 匹配。若是网页版，请说明需要终端版。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#grok-build
```

```text en
Set up ZoTracer tracking for Grok Build’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check PostToolUse in the terminal app’s ~/.grok/hooks/zotracer.json. Match server__tool names. If this is web chat, tell me I need the terminal app.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#grok-build
```

</details>

在 Grok Build 终端版的 `~/.grok/hooks/zotracer.json` 中配置 [PostToolUse](https://docs.grok.com/build/features/hooks)。此配置适用于使用 [server\_\_tool 名称](https://docs.grok.com/build/features/mcp-servers)的终端版，不覆盖 Grok 网页聊天。Use this configuration with Grok Build’s terminal UI.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)__.*$",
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

<details>
<summary>复制给 Gemini CLI 的配置指令 · Copy the Gemini CLI setup prompt</summary>

```text zh
请帮我把 Gemini CLI 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查 ~/.gemini/settings.json 的 hooks.AfterTool，确认 zotracer 规则使用毫秒超时（3000）。别改 Antigravity 的 hooks.json。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#gemini-cli
```

```text en
Set up ZoTracer tracking for Gemini CLI’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check hooks.AfterTool in ~/.gemini/settings.json. Verify the zotracer rule uses a 3000 ms timeout. Leave Antigravity’s hooks.json alone.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#gemini-cli
```

</details>

在 `~/.gemini/settings.json` 添加 [AfterTool](https://geminicli.com/docs/hooks/reference/)。超时单位为毫秒。The timeout is in milliseconds.

```json
{
  "hooks": {
    "AfterTool": [
      {
        "matcher": "^mcp_(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)_.*$",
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

### MiniMax Code

<details>
<summary>复制给 MiniMax Code 的配置指令 · Copy the MiniMax Code setup prompt</summary>

```text zh
请帮我把 MiniMax Code 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查 $MINIMAX_DATA_DIR/hooks.json（默认 ~/.minimax/hooks.json）的 JSON 格式和 PostToolUse。分别核对全局及 ZoTracer 命令的 enabled。若未启用，先让我审核受影响的命令。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#minimax-code
```

```text en
Set up ZoTracer tracking for MiniMax Code’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check strict JSON and PostToolUse in $MINIMAX_DATA_DIR/hooks.json (default ~/.minimax/hooks.json). Check enabled globally and on the ZoTracer command. Let me review affected commands before enabling hooks.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#minimax-code
```

</details>

将 [MiniMax Code 命令钩子](https://github.com/MiniMax-AI/minimax-code/blob/main/docs/hooks.md)加入 `~/.minimax/hooks.json`。自定义数据目录时使用 `$MINIMAX_DATA_DIR/hooks.json`。下例适用于新建文件。已有配置的顶层 `enabled` 若为 `false` 或缺失，请先审核全部命令，再决定是否设为 `true`。若 ZoTracer 命令本身设了 `enabled: false`，也需要单独审核并启用。

Add the command hook to `~/.minimax/hooks.json` or `$MINIMAX_DATA_DIR/hooks.json`. The example is for a new file. If the top-level `enabled` is missing or false, review all commands before setting it to `true`. This can activate other hooks. If the ZoTracer command itself is disabled, review and enable it separately.

```json
{
  "enabled": true,
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero|(54yyyu|cookjohn|kujenga)[-_]zotero[-_]mcp)__",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" minimax-code",
            "timeout": 3
          }
        ]
      }
    ]
  }
}
```

### WorkBuddy

<details>
<summary>复制给 WorkBuddy 的配置指令 · Copy the WorkBuddy setup prompt</summary>

```text zh
请帮我把 WorkBuddy 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
检查桌面版 $WORKBUDDY_CONFIG_DIR/settings.json（默认 ~/.workbuddy/settings.json）的 hooks.PostToolUse。WorkBd 是同一客户端的简称，只保留一条 ZoTracer 上报路径。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#workbuddy
```

```text en
Set up ZoTracer tracking for WorkBuddy’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Check hooks.PostToolUse in the desktop app’s $WORKBUDDY_CONFIG_DIR/settings.json (default ~/.workbuddy/settings.json). WorkBd is an alias. Use a single ZoTracer reporting path.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#workbuddy
```

</details>

WorkBuddy 桌面版使用 `~/.workbuddy/settings.json`，自定义配置目录时使用 `$WORKBUDDY_CONFIG_DIR/settings.json`。将下例中的规则追加到已有的 `hooks.PostToolUse` 数组。WorkBd 是同一客户端的简称，只需接入一次。[腾讯的 Hook 参考](https://cloud.tencent.com/document/product/1831/137030)介绍了 MCP 工具名称的匹配方式。

For WorkBuddy desktop, add this rule to `hooks.PostToolUse` in `~/.workbuddy/settings.json` or `$WORKBUDDY_CONFIG_DIR/settings.json`. WorkBd is an alias for WorkBuddy. Configure the hook only once.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)__.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" workbuddy",
            "timeout": 3
          }
        ]
      }
    ]
  }
}
```

### TRAE

<details>
<summary>复制给 TRAE AI 的配置指令 · Copy the TRAE AI setup prompt</summary>

```text zh
请帮我把 TRAE AI 的 Zotero MCP 活动接入 ZoTracer。先检查 Node.js 和可用的 Zotero MCP 服务，缺少时告诉我如何补齐。
核对目标 Zotero 配置目录和「工具 → 连接器」的监听端口，优先一键接入或修复。需要我操作时告诉我点哪里。
修改前备份，保留其他钩子和检索设置，避免重复上报，不索取或显示令牌。
确认当前 IDE 版本，国内版查 ~/.trae-cn/hooks.json，国际版查 ~/.trae/hooks.json。只配置所用版本的 PostToolUse，使用 trae 标识，检查导入的 Claude 钩子是否重复上报。
授权并重开后，从本客户端只做一次 MCP 只读检索（Beaver 用 list_items），不要追加详情查询。在「查看活动」核对时间、来源和新增 1 条记录。无法核实时请标明待验证。
配置参考 https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#trae
```

```text en
Set up ZoTracer tracking for TRAE AI’s Zotero MCP calls. Check Node.js and an available Zotero MCP service first. Tell me if either is missing.
Check the target Zotero profile and the port in Tools → MCP. Use Connect or Repair if needed. Tell me where to click if you need my help.
Back up before editing. Keep other hooks and search settings. Avoid duplicate reporting. Never request or display tokens.
Identify the active IDE. Check ~/.trae-cn/hooks.json for TRAE CN or ~/.trae/hooks.json for the international edition. Configure PostToolUse only for that IDE using the trae ID. Check for duplicate reports from imported Claude hooks.
After approval and reopening, run one read-only MCP search from this client (list_items for Beaver). Skip follow-up lookups. In View activity verify the time, source and exactly one new entry. Say if verification is pending.
Setup guide https://github.com/etShaw-zh/zotracer/blob/main/doc/mcp.md#trae
```

</details>

TRAE AI 的 [国内版 IDE](https://docs.trae.cn/ide_hook-configuration-reference) 使用 `~/.trae-cn/hooks.json`，[国际版 IDE](https://docs.trae.ai/ide/hook-configuration-reference) 使用 `~/.trae/hooks.json`。一键接入优先沿用已配置的版本。首次接入时若两个版本都已安装，默认选国内版。请使用下方的 `trae` 命令记录 TRAE 调用。即使已在 TRAE 中导入 Claude Code 钩子，也需要单独接入 TRAE。

Use `~/.trae-cn/hooks.json` for TRAE CN IDE or `~/.trae/hooks.json` for the international IDE. Managed setup keeps the existing connection. If both editions are detected on first setup, it selects TRAE CN. Use the `trae` command below even if you have imported Claude Code hooks into the IDE. TRAE CLI has a separate configuration.

```json
{
  "version": 1,
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)__.*$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/mcp-activity.cjs\" trae",
            "timeout": 3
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
- Managed hooks store the most recent delivery failure in `<client>.failure.json` under the profile’s `zotracer-mcp` directory. The six clients listed under **Last skip** keep the time and reason for the last recognized skip in `<client>.skip.json`. The reason is `beaver-login` for a sign-in error. WorkBuddy also supports `validation` and `oversize`. Neither file contains an event payload. Only allowlisted calls with a result and no recognized failure are sent. Inputs above 8 MiB are skipped.
- The receiver stores each client and call ID pair once. A transient delivery failure allows one retry of the same signed event, including its original ID. A separate replay by a client without a stable call ID can still count twice. No deliveries are queued on disk. Leave the Zotero main window open.
- Where possible, the receiver resolves attachments, notes and annotations to their parent paper. Bare Zotero MCP keys must match a unique local library. An ambiguous key or a standalone attachment contributes no paper to the ranking. Other identifiable results in the same call still count. Calls with no identifiable library appear only under **All**. The dashboard uses a local title when available and otherwise displays the item key.
- ZoTracer stores MCP calls separately from Zotero notifications. Real changes such as creating a note or opening a reader can still trigger standard Zotero notifications and the normal content recording rules. Full database exports include both MCP tables. Merge imports leave both tables alone.
