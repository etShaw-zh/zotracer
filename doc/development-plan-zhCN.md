# ZoTracer 分阶段开发计划

**计划草案 · 2026-12-22**　配套文档为 [ZoTracer 产品设计](product-design-zhCN.md)。这里的阶段是可单独验证、可回退的交付范围。阶段编号用于跟踪依赖，不等同于发行版本号或交付日期。

**S0 先交付现有用户可以独立使用的 Dashboard 改版。** 统一页面布局、官网操作手册和分步引导，打通从活动概览到明细的查看路径。S1 至 S2 再让首次接触 RSS 的用户从文献雷达找到期刊，在 Zotero 建立订阅，随后使用本地筛选生成日报。优化源服务、连接器安装、技能同步都可以独立开发。每个阶段先做能复现问题的测试，再实现最小改动，用各阶段的验收条件决定是否开放给用户。

## 从哪里开始

核对基线为 `main` 的 `cccf6ea0e8` 加 2026-12-22 工作区修订，包含尚未提交的活动、AI 记录和 MCP 接入代码。单独检出该提交不能复现全部状态。在 S0 开发前复核，Node.js 24.13.1 下 `npm test` 通过 926 项，`./node_modules/.bin/tsc --noEmit --pretty false` 无诊断，`npm run build` 成功。下表记录开发起点，交付与验收进度见各阶段。

| 基线位置                                                                                                                          | 可复用内容                                   | 开工前应了解的约束                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [面板结构](../addon/content/activityLog.xhtml)、[控制器](../src/dashboard/activity-log.mjs)、[前端说明](frontend.md)              | 视图路由、筛选、工具栏、构建与多语言         | `insights` 是文献雷达的现有路由。当前“发现”判断还会触发日报渲染                                       |
| [活动模型](../src/dashboard/model.mjs)、[明细与排行](dashboard.md#workspace-and-discovery)                                        | 明细已有七类 AI 操作、Agent 多选和跨渠道汇总 | 概览与排行合并统计常规和 AI 活动。仅在明细按 AI 操作和 Agent 筛选，改版时保留这套行为                 |
| [首次使用向导](../src/dashboard/onboarding.mjs)、[中文手册](guide-zhCN.md)、[英文手册](guide.md)                                  | 已有初始化流程和双语手册来源                 | 首次向导涉及数据准备和偏好写入。官网目前按二级标题文本生成锚点，改名后旧链接可能失效                  |
| [订阅读取](../src/modules/subscriptions.ts)、[文献雷达](../src/modules/radarService.ts)、[扫描器](../src/modules/radarSources.ts) | 读取原生 Feed、按文库 ID 选源、增量扫描      | `radar.overview()` 省略 URL。`src/modules/db/subscriptions.ts` 对应活动投影，不能用来判断用户是否订阅 |
| [状态栏](../src/modules/statusWidget.ts)、[导航](../src/modules/researchNavigation.ts)、[动态规则](notifications.md)              | 未读、回顾定位、日报和报告入口               | 保留 `insights + radarRun`、历史批注定位和已读规则                                                    |
| 工作区中的 `src/modules/mcpConnectors.ts`、`mcpConfig.ts`、`mcpFiles.ts`、`src/dashboard/mcp-connectors.mjs` 及 `doc/mcp.md`      | 客户端探测、追踪钩子、条件写入、失败恢复     | 钩子路径、运行时要求和解析器面向追踪。MCP 服务与 Skill 需要独立探测、适配和测试                       |
| [站点构建](../scripts/build-site.mjs)、[Pages 流程](../.github/workflows/pages.yml)                                               | 静态内容发布到 `dist/site`                   | 现有路径触发条件不含 `registry/`。目录文件复制、验证与发布触发都要补齐                                |

### 建议交付顺序

点击阶段编号查看具体任务。各阶段共用[工程验证和发布清单](#工程验证和发布清单)，安装和同步另需完成[写入保护](#s5-和-s6-共用的写入保护)。

| 阶段                                                     | 主要成果                                       | 前置条件                   | 可向用户演示的结果                             |
| -------------------------------------------------------- | ---------------------------------------------- | -------------------------- | ---------------------------------------------- |
| [S0](#s0-统一-dashboard-页面与活动视图) · Dashboard 改版 | 统一布局、手册与引导、概览和明细调整、兼容验证 | 当前工作区                 | 从概览筛到明细，按需启动引导或直达官网对应章节 |
| [S1](#s1-先让用户找到正确的源) · 社区目录与期刊列表      | 版本化目录、订阅匹配和只读页面                 | S0                         | 搜索同刊多个源，看到实际订阅状态               |
| [S2](#s2-从订阅源列表走到第一份日报) · 原生订阅          | 创建、查重、异常恢复和日报衔接                 | S1                         | 从无订阅走到第一份本地日报                     |
| [S3](#s3-用真实字段问题验证优化源服务) · RSS 适配服务    | 解决实际字段缺失，独立发布规则                 | S1 可开工，接入验收依赖 S2 | 同一篇论文的官方与优化解析结果可对照           |
| [S4](#s4-让用户先看清本机有什么) · 本地工具清单          | 跨 Agent 扫描、“我的 / 发现”、学术范围         | S0 可开工，社区联调依赖 S1 | 发现已有连接器和自建技能，零写入               |
| [S5](#s5-管理-mcp-服务并保留活动追踪) · 连接器管理       | 精选、安装、验证、维护与可选追踪               | S1、S4、W1 至 W4           | 安装一个受支持的 MCP 服务并独立检验连接和追踪  |
| [S6](#s6-学术技能安装与跨-agent-同步) · 技能管理         | 精选安装、单向同步、冲突与批量处理             | S1、S4、W1 至 W4           | 自建技能从一个 Agent 同步到另一个              |
| [S7](#s7-按试点反馈扩展关联入口) · 关联入口与扩展        | 试点复盘、跨页跳转、可控动态和适配扩展         | 相关功能先稳定             | 从期刊排行查源，从故障消息回到具体目标         |

建议优先完成 S0 → S1 → S2。S3 解决上游字段问题，S4 可在另一条开发线上推进。S5 与 S6 先共用一套经测试的写入保护，再分别开放。单人开发可按表中顺序进行。S7 的个性化和 AI 探索不影响 S0 至 S6 的交付。

**变更边界。** 以下路径中注明“新增”的是建议文件。一个阶段可拆成若干独立 PR，每个 PR 包含对应测试、文案和使用说明。仅将为该改动准备好的文件纳入提交。已有未提交修订需单独确认归属，特别是尚未跟踪的 MCP 文件和测试，不要顺带提交或清理。

## S0 统一 Dashboard 页面与活动视图

**交付范围。** 在 S0 完成[统一布局与操作规则](product-design-zhCN.md#11-dashboard-页面一致性)、[操作手册与页面引导](product-design-zhCN.md#13-操作手册与页面引导)、[活动概览](product-design-zhCN.md#32-活动概览)和[活动明细](product-design-zhCN.md#33-活动明细)改版。先用活动明细和文献雷达验证列表、阅读与表单场景，再推广到所有现有页面。新增期刊订阅、第三方工具安装和技能同步仍按后续阶段交付。

**本地进度**　页面实现与自动化回归已完成，S0.4 仍需补齐其他客户端的实测。以下勾选表示在当前工作区完成开发验证，官网和插件均未发布。

- Node.js 24.13.1 下 `npm test` 通过 960 项，TypeScript 无诊断，插件和站点构建通过。两份手册共享 18 个固定章节标识，构建测试同时检查旧链接、子页回退和锚点唯一性。
- 将打包的样式和脚本加载到浏览器测试页，使用模拟数据走查八种语言、浅色与深色主题，窗口从 900 × 640 到 1350 × 865。检查九个页面的页头和操作区、五个页面的引导步骤、手册目标及雷达设置往返。
- 在 macOS arm64、Zotero 10.0.11 的隔离配置中加载打包后的面板。用模拟活动复核 20 条活动涉及 6 篇文献、分类跳转、刷新保留条件、重置、失败重试、页面引导和雷达草稿往返。未访问用户文库。
- [原生 Feed 兼容性实测](feed-compatibility-zhCN.md)记录了独立空文库中的成功、重复、失败和恢复路径。其他版本在验证前只规划手动订阅入口。

### 基线与兼容验证

**涉及文件**　`addon/locale/*/dashboard.ftl`、`addon/content/activityLog.xhtml`、`src/dashboard/activity-log.mjs`、`tests/dashboard-l10n.test.cjs`、`tests/discovery-navigation.test.cjs`、`doc/guide-zhCN.md`、`doc/guide.md`。

- [x] **S0.1** 在预定开发分支复现上面的测试、类型检查和构建结果。核对 MCP、Skill 占位、动态、数据库模块及测试，包含 `scripts/zotero_skill.py`、`addon/content/icons/clients/` 与图标许可。保存可复现的测试配置，不保存真实用户配置。
- [x] **S0.2** 为活动分组、概览和明细的导航与页面标题补断言。先验证旧文案会使新断言失败，再修改各语言对应文案和英文回退。中文采用“活动 / 活动概览 / 活动明细”，普通说明里的“活动记录”按语义保留。
- [x] **S0.3** 保留内部视图 ID、筛选偏好和路由。验证概览按当前文库统计，高频关注按独立时段跨非 RSS 文库排行，两页均不受明细的 AI 操作和 Agent 选择影响。保留无全局来源开关的测试。回归活动定位、月报年报、日报直达、追踪钩子及两个独立记录开关。
- [ ] **S0.4** 已验证 macOS 上的 Zotero 10.0.11，其他版本和系统待测。在隔离的 Zotero 开发配置中，分别验证目标版本原生 Feed 的枚举、创建、首次刷新、重复地址处理和移除。记录实际调用方式、可检测错误和必要权限。将不同版本的结果作为 S2 支持矩阵，无法直接创建的版本先保留手动入口。

### 统一页面框架与帮助入口

- [x] **S0.5 页面结构。** 在 `addon/content/activityLog.xhtml`、`src/dashboard/activity-log.mjs` 和 `src/styles/` 中统一标题、操作、内容三个区域。去掉标题上方的分组名。标题和一句说明靠左，右侧依次为按需出现的“页面引导”和固定的“操作手册 ↗”。标题与操作区在滚动时可见。窄窗口验证换行与折叠，避免遮挡正文。
- [x] **S0.6 操作和设置。** 按[各页面操作表](product-design-zhCN.md#12-操作区与设置归属)统一页签、范围、筛选、搜索、刷新、主要操作、键盘焦点及加载和错误反馈。概览、明细和高频关注共用左侧日期与右侧切换器。群组选择和搜索在切换器左侧，最右侧依次为重置和刷新图标。刷新保留时段、文库、筛选与排序。切页、展开群组或切换自定义日期时，检查操作栏位置和高度。更新 `src/dashboard/radar.mjs`、`settings.mjs`、`recaps.mjs` 和连接器页面。将排行摘要与徽章进度移入内容，报告操作移入操作区，版本号归入通用设置，更新时间归入刷新提示。验证从雷达直达 AI 设置并返回，模型配置只有一处入口，雷达选源与频率留在本页。
- [x] **S0.7 手册直达。** 为已开放页面及适用子页建立稳定章节映射。建议新增 `src/dashboard/page-help.mjs`，按面板语言解析目标。更新中英文指南和 `scripts/build-site.mjs`，为同一功能输出相同标识，保留旧标题锚点。分别为概览、明细和高频关注补章节，确保连接器说明在官网可达。核对中文、英文回退、子页缺失和无法启动浏览器的处理。
- [x] **S0.8 页面引导。** 建议新增 `src/dashboard/page-tour.mjs`，与 `onboarding.mjs` 分开。在活动明细实作“找回批注”，在文献雷达实作“生成第一份日报”，并覆盖概览的分类跳转。每个任务用 3–5 步高亮控件，支持退回、继续、退出、重播、Esc 和焦点恢复。测试数据为空、控件重绘、切换页签和关闭窗口。不能自动触发补录、标记已读、保存、授权、联网分析或安装操作。
- [x] **S0.9 推广与本地化。** 在已有高频关注、里程碑、报告、连接器和偏好设置等页面复用框架。按任务需要启用引导，没有适用任务时只显示手册。技能占位页只介绍当前状态。更新八种语言、`scripts/build-dashboard.mjs`、`src/styles/dashboard.css` 及 `tests/dashboard-bundle.test.cjs` 的模块顺序，保留首次使用向导的启动顺序。同步更新 `doc/dashboard.md` 中的入口和操作说明。

### 活动概览与活动明细

- [x] **S0.10 移动统计。** 在概览左上卡片用统计替换“最关注的文献”。删除 `activity-log.mjs` 内旧榜单渲染和清空逻辑、`src/dashboard/interactions.mjs` 中对 `top-articles` 的二次处理及对应专用样式。保留高频关注的排行、收藏夹 / 每日明细、热力图和趋势。调整 `src/styles/overview.css`、`activity.css` 和 `workspace.css` 中依赖旧页头位置的选择器。
- [x] **S0.11 统计文案。** 保留顶部四项指标和底部历史信息。中间用整句本地化模板 `{ $activities } 条活动涉及 { $articles } 篇文献` 动态呈现两个数。下方的矩形树图按各分类的非零活动条数分配面积，显示分类名称、完整数量和百分比，空间不足时在图下用同色标注。删除可见的“活动构成”和重复时段标签，保留图表的可访问说明。复用 `src/dashboard/model.mjs` 的统计结果，有 AI 调用时汇总为一项“AI 科研”。覆盖零记录、日期无效、同文多次活动和一次调用关联多篇文献。
- [x] **S0.12 分类跳转。** 点击矩形或图下标注可打开分类明细，也可通过键盘进入。复用 `openActivityDetails()` 清除旧 Agent 和 AI 子类型，带入日期、文库与适用筛选，在明细第一页选中目标类型。点击“AI 科研”后在明细展开七种操作，保留“全部”和 AI 小计。单纯通过侧栏往返时恢复明细选择。回归日期、小时、收藏夹、排行和连接器页的历史入口。
- [x] **S0.13 明细去重。** 移除共享页头统计、单独的结果总数行、侧栏 `nav-activity-count` 及其更新逻辑。保留类型、AI 来源、颜色和标签的选项计数。验证来源前五项与“更多”、多选、零结果取消、AI 模式隐藏颜色，以及定位、CSV 导出与分享。分页保留页码、排序、每页组数、翻页控件和组内记录数。
- [x] **S0.14 回归。** 更新 `tests/activity-view.test.cjs` 中共用摘要、静态分类、页头统计和刷新重置的旧断言。在 `tests/activity-selection.test.cjs` 中用筛选条件、类型按钮和实际记录验证切页及 AI 选择，移除对侧栏计数和明细隐藏摘要的依赖。新增 `tests/dashboard-page-help.test.cjs`、`tests/dashboard-page-tour.test.cjs` 和 `tests/site-guide.test.cjs`。检查移除节点后无失效引用，验证站点目标锚点唯一且新旧链接均可达。

### 验证与回退

以下命令在对应实现和测试就绪后执行，另完成[各阶段共同检查](#每个阶段的共同检查)。

```sh
node --test tests/dashboard-l10n.test.cjs tests/dashboard-bundle.test.cjs tests/dashboard-settings.test.cjs tests/dashboard-onboarding.test.cjs
node --test tests/activity-view.test.cjs tests/activity-selection.test.cjs tests/activity-filters.test.cjs tests/activity-groups.test.cjs tests/dashboard-interactions.test.cjs tests/dashboard-share.test.cjs
node --test tests/dashboard-model.test.cjs tests/mcp-connector-view.test.cjs tests/local-api-activity.test.cjs tests/mcp-receiver.test.cjs tests/mcp-database.test.cjs
node --test tests/discovery-navigation.test.cjs tests/discovery-ui.test.cjs tests/mcp-dashboard.test.cjs tests/status-widget.test.cjs tests/dashboard-reports.test.cjs
npm run build:site
node --test tests/site-guide.test.cjs tests/dashboard-page-help.test.cjs tests/dashboard-page-tour.test.cjs
```

**验收。** S0 页面改版本身无需额外迁移。保留现有数据库对可空 `agent` 字段的升级处理，旧记录与文献关联不丢失，无法识别的 Agent 保持未知。

| 场景                                             | 通过条件                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| 切换页面并缩小窗口                               | 标题和帮助入口位置一致，操作区不遮挡内容，统计、更新状态与版本号不占用页头                                       |
| 打开手册、体验和退出引导                         | 官网章节与当前页面匹配，改标题后旧链接仍可用。退出或切页无残留浮层，不丢筛选、草稿或阅读位置，不改变首次向导状态 |
| 选定本周并查看 20 条有效活动、6 篇去重文献的样例 | 概览只显示一句“20 条活动涉及 6 篇文献”，换时段后同步重算。原榜单与重复小标题消失，排行仍能在高频关注中查看       |
| 明细筛选 Codex 检索，切到概览再从侧栏返回        | 概览统计不受影响，返回时恢复 Codex 和检索条件。手动刷新和收到新记录都保留条件，显式重置才恢复默认值              |
| 从概览点击“批注”、展开侧栏并翻页                 | 明细沿用时间和文库，旧 Agent 条件已清除。类型按钮显示计数，侧栏和列表不重复显示总数，仍按活动组翻页              |
| 从概览点击“AI 科研”，选择 Codex                  | 一次独立 MCP 调用与一次标注 Codex 的本地请求合计两次。未识别来源单列，连接器接收状态分开，导出与分享匹配筛选     |
| 验证升级兼容性                                   | 旧日报、报告与追踪入口可用，原生 Feed 支持矩阵列明已验证能力和手动路径                                           |

**回退。** 布局、手册映射与引导按独立变更交付。引导异常时停用对应任务，保留手册。手册链接失效时回到所属功能章节。若统计迁移影响活动浏览，成套回退视图与事件绑定，保留选项、数据和已发布的兼容锚点。

## S1 先让用户找到正确的源

**新增**　`registry/journals/`、`registry/connectors/`、`registry/skills/`、`registry/schemas/`、`scripts/build-registry.mjs`、`src/modules/registry.ts`、`src/modules/journalSources.ts`、`src/dashboard/journal-radar.mjs`、`src/styles/journal-radar.css`。修改现有站点发布流程、面板和[前端构建入口](../scripts/build-dashboard.mjs)。

- [ ] **S1.1 目录约定。** 以产品设计第 8 节为起点，定义稳定 ID、语言与领域、来源别名、适配方式、状态、验证日期和最低客户端能力。先建立同刊两个独立源、官方与优化等价源、已停用源三组测试数据。连接器和技能先允许空集合。
- [ ] **S1.2 校验与发布。** 新增 `tests/registry-build.test.cjs`，覆盖重复 ID、冲突别名、不合法 URL、缺失资源、不兼容版本和越界路径。构建脚本产出带版本的索引和数据文件。修改 `scripts/build-site.mjs` 和 `.github/workflows/pages.yml`，检查仅改目录时也能触发构建，旧索引引用的有效分片在过渡期仍可用。补 `registry/README.md` 贡献模板。
- [ ] **S1.3 更新与缓存。** 用注入的网络、时钟、文件接口测试首次启动、已经最新、离线、过期、手动刷新、检查并发、下载中断和校验失败。先验证全部相关文件，再替换本地有效版本。用户可在设置中关闭定期检查。关闭插件后取消未完成任务。
- [ ] **S1.4 本地状态。** 调用 `readSubscriptionSources()`，在本地按 `sourceId`、URL 和明确的等价关系计算状态。原生 URL 仅用于匹配，不把私人源暴露在目录或日志里。只有可靠的未匹配结果才标记“未订阅”。用 `tests/journal-sources.test.cjs` 验证同刊不同源、官方版已订、双版本共存、改名、未知和歧义。
- [ ] **S1.5 列表与路由。** 新增 `journal-radar` 视图，接入 S0 的标题、操作区和手册映射，拆开“发现分组”和“加载文献雷达”的判断。检查初始化、切页、返回、工具栏、窗口关闭和异步结果过期。更新 `tests/discovery-navigation.test.cjs` 原有“仅文献雷达”的假设，保持旧 `subscriptions`、`wander` 和 `rediscover` 页面退役。
- [ ] **S1.6 试点目录。** 先上可复核的官方兼容源。完成领域、状态与搜索交集、计数、详情、按需预览、复制地址、失效提示。补 `tests/journal-radar.test.cjs` 和 `tests/registry.test.cjs`，在缓存不可用、网络离线和长列表情形下走查。

```sh
node --test tests/registry-build.test.cjs tests/registry.test.cjs tests/journal-sources.test.cjs tests/journal-radar.test.cjs tests/discovery-navigation.test.cjs tests/discovery-ui.test.cjs
npm run build:site
```

**验收。** 同一期刊的在线优先和最新一期可分别查找。已订官方版不被误报为未订。切到期刊雷达不会标记日报已读。发布一份测试目录后，旧插件可以刷新展示。破坏新版目录后仍能使用上一版。**回退。** 恢复上一份有效目录，必要时隐藏新视图，保留原生订阅和文献雷达。

## S2 从订阅源列表走到第一份日报

**新增**　`src/modules/journalSubscriptions.ts`、`tests/journal-subscriptions.test.cjs`。修改 `src/dashboard/journal-radar.mjs`、`src/dashboard/radar.mjs`、`src/modules/subscriptions.ts` 和必要的插件服务注册。沿用现有 `radarService.ts`、`radarSources.ts` 和 `radarEngine.ts` 的选源、游标和论文去重规则。

- [ ] **S2.1** 用可注入的原生 Feed 接口模拟创建前已存在、双击、两个窗口同时提交、超时后实际已创建、权限不足、无效源和首次刷新失败。断言对同一来源最多产生一个原生订阅。另测“初查未订，提交前重查失败、元数据缺失或别名冲突”，断言创建调用数为零。
- [ ] **S2.2** 根据 S0 验证记录实现原生写入。按等价来源共享进行中的操作，提交前重查。检查 `readSubscriptionSources()` 返回的 `issues` 和 URL，无法排除重复时停止创建，显示“状态未知”并允许重查。创建后回读，区分“未创建”“无法确认”“已创建但更新失败”。在 `await feed.updateFeed()` 后检查 `feed.lastCheckError`，HTTP 503 时该调用仍可能正常返回。刷新失败只重试拉取，不能再次创建。
- [ ] **S2.3** 增加“订阅到 Zotero”“在 Zotero 查看”、已有官方源对比，以及文献雷达空态的“查找期刊”。原生接口受限时提供复制与手动操作说明。重新进入列表应反映用户在 Zotero 中的编辑与退订。 随订阅功能补齐“按领域找到并订阅期刊”的引导。
- [ ] **S2.4** 验证 `feedIds === null` 与指定 ID 数组两条路径。订阅不得调用雷达设置保存、触发付费请求或改写待确认预览。首扫以本地加入时间回看七天，后续保留两小时重叠，失败的来源不推进扫描进度。日报保存和通知沿用既有事务。

```sh
node --test tests/journal-subscriptions.test.cjs tests/journal-radar.test.cjs tests/subscriptions.test.cjs tests/radar-sources.test.cjs tests/radar-service.test.cjs tests/radar-engine.test.cjs tests/radar-store.test.cjs
```

**验收。** 在无订阅的开发配置中完成“找源 → 订阅 → Zotero 刷新 → 本地生成日报”。试点源须包含能进入筛选的样例文章。另用限定来源的配置复测，新源未经选择不会进入日报。**回退。** 停用创建按钮，保留复制地址和原生订阅，禁止删除新建 Feed 作为插件回退手段。

## S3 用真实字段问题验证优化源服务

**新增**　`services/feeds/README.md`、`services/feeds/adapters/`、`services/feeds/normalize.mjs`、`services/feeds/fixtures/`、`tests/feed-adapters.test.cjs`、`tests/feed-service.test.cjs`。服务部署与静态站点、统计服务分别管理。

- [ ] **S3.1** 选择有确切字段问题且允许使用的公开源。保存脱敏样例、目标 Zotero 版本和适配前字段。至少保留一个原生兼容源作对照，覆盖作者拆分、日期、缺摘要、缺 DOI 和同文修订。
- [ ] **S3.2** 先完成一个出版社适配器。固定对外源标识和文章 ID，输出可解析的 Feed。记录预期字段、缺失原因和原文 URL。在测试中比较相同内容连续生成及元数据修正后的 ID。
- [ ] **S3.3** 根据服务运行成本、缓存持久性和维护能力选定试点部署方式，记录部署与回退步骤。限定已登记来源、响应大小、超时、并发、重试和缓存有效期。模拟上游限流、格式改变、缓存过期和服务重启。健康检查与目录审核分开。
- [ ] **S3.4** 用隔离的 Zotero 配置分别订阅官方源和适配源，对照同一批论文的 Feed 条目以及文献雷达实际读到的值。连续刷新两次，按稳定标识核对原生条目数量和字段修正，另加一篇新文验证增量更新。
- [ ] **S3.5** 在 `tests/radar-engine.test.cjs`、`tests/radar-service.test.cjs` 和 `tests/radar-store.test.cjs` 中补跨日用例。让一篇无 DOI 的文章进入日报，次日在两小时重叠窗口内更正标题，保持同一条目标识。分别确认 Zotero 无重复条目、日报无重复推荐。若出现重复，先补充兼容处理或暂缓推荐该源。两项均通过后发布适配地址、字段覆盖、验证时间与反馈入口。

**已知风险。** 现有 `radarIdentity()` 优先使用 DOI 或题名组合。内存样例中，无 DOI 的同一条目修改题名后再次进入候选，说明稳定的 Feed GUID 只能解决部分去重问题。这个结果尚未在真实 Zotero 的跨日流程中验证。

```sh
node --test tests/feed-adapters.test.cjs tests/feed-service.test.cjs tests/journal-sources.test.cjs tests/radar-sources.test.cjs tests/radar-engine.test.cjs tests/radar-service.test.cjs tests/radar-store.test.cjs
```

**验收。** 试点中已复现的字段问题得到纠正，未提供字段不造值。连续刷新无重复，适配器更新不要求重新订阅。上游异常能定位到来源，过期后有明确错误。**回退。** 回滚适配器并保留原服务地址，暂停推荐故障源，引导用户查看官方替代方案。

## S4 让用户先看清本机有什么

**新增**　`src/modules/agents/clients.ts`、`src/modules/agents/inventory.ts`、`src/modules/agents/skills.ts`、`src/dashboard/tool-list.mjs`、`src/dashboard/skills.mjs`、`src/styles/tool-list.css`。复用 `src/modules/mcpConnectors.ts` 的客户端线索与 `src/modules/mcpFiles.ts` 的可注入文件访问方式。调整 `src/dashboard/mcp-connectors.mjs`，保留既有活动接收和手动接入。

- [ ] **S4.1 兼容清单。** 复用现有 Agent 标识、名称和图标。为每个 Agent 分开记录客户端发现、MCP 读取、MCP 写入、握手测试、技能读取、技能写入、活动追踪七项能力，以及验证过的系统和版本。优先试验 Codex 与 Claude Code，保留七种现有客户端和通用代理的追踪能力。通用代理、本地 API 和“未识别的 Agent”不列作安装目标。未验证的操作显示限制原因。
- [ ] **S4.2 只读扫描。** 以临时主目录测试环境变量、自定义路径、共享目录、残留配置、无权限、格式损坏、运行时缺失和结果取消。按 Agent 实际配置格式分别读取 MCP 服务与技能元数据。扫描不得运行外部命令、写文件、读取密钥库或发送清单。只复用客户端探测逻辑，避开 `mcpReceiver.ts` 中可能同步端口和追踪脚本的 `clientStates()`。权限、配置解析和路径错误按 Agent 隔离。
- [ ] **S4.3 合并与范围。** 按可验证来源区分同名不同项目，保留同一客户端的多个实例和本地自建项。先匹配社区技能，再在本机用名称、说明和学术关键词筛选。增加待确认、手动纳入、排除、恢复和扫描范围设置。单独保存人工偏好，缓存重建后仍有效。
- [ ] **S4.4 工具页面。** 复用 S0 的操作区和帮助入口，实现“我的 / 发现”、搜索、列表计数、Agent 状态列、详情和重扫。在“我的”中保留社区未收录的本地连接器和相关技能，在“发现”中展示推荐依据和已有状态。未开放写入前只显示可用操作。将现有追踪设置归入独立区域。
- [ ] **S4.5 回归与脱敏。** 新增 `tests/agent-inventory.test.cjs`、`tests/skill-inventory.test.cjs`、`tests/tool-list.test.cjs`。注入伪凭据，断言界面数据、日志、诊断和网络请求均不含凭据。关闭一个客户端目录权限后，其余结果、已有记录开关和修复功能继续可用。
- [x] **S4.6 真实环境验收改进。** 对照本机 Codex 与 Claude Code 的主配置和插件缓存，补扫插件托管的 MCP 声明。分开显示插件开关、服务配置和活动追踪状态。排除投资论点等学术误判，允许从空列表查看待确认项。标记不同位置的同文本技能，保留独立实例及人工选择。核对首次进入、重扫和筛选的耗时，验证文件未变。

```sh
node --test tests/agent-inventory.test.cjs tests/agent-plugins.test.cjs tests/plugin-mcp.test.cjs tests/skill-inventory.test.cjs tests/local-tools.test.cjs tests/tool-list.test.cjs tests/mcp-clients.test.cjs tests/mcp-installer.test.cjs tests/mcp-connector-view.test.cjs tests/local-api-activity.test.cjs
```

**验收。** 准备两个 Agent、一个自建连接器、一个共享技能、一个无关技能和两份同名不同来源的技能。核对筛选、归类和人工修正，比较扫描前后客户端文件，内容必须不变。**回退。** 关闭新扫描与目录页，恢复既有追踪界面，不改任何客户端配置。

## S5 和 S6 共用的写入保护

首次开放工具写入前，先单独交付 `src/modules/agents/changes.ts` 与 `tests/agent-changes.test.cjs`。S5 与 S6 都依赖这组测试，不相互依赖。

- [ ] **W1** 生成仅含必要信息的变更预览，确认来源、版本、目标、权限、依赖、重启要求及恢复方法。用户取消后不产生任何配置变更。区分可自动安装、需要人工授权和仅可手动操作。
- [ ] **W2** 为受支持的安装包确定可信发布来源、固定版本、完整性校验和撤回规则。不允许目录声明任意脚本或任意目标路径。模拟来源不可验证、包被替换、版本撤回、断网和依赖缺失，校验不通过时不写入。
- [ ] **W3** 复用条件写入和临时文件策略，针对目录补充路径边界、所有权、符号链接和并发变更检查。保留恢复所需的最少本地信息。注入中途失败、回退失败和并发用户编辑，确认不会破坏用户后来写入的内容。
- [ ] **W4** 在临时配置中验证安装、重扫、再次执行、取消、移除和恢复。写入仅针对用户明确选择的资源及 Agent。已有文件冲突、共享目录、手动或插件托管项目进入适当的受限流程。

```sh
node --test tests/agent-changes.test.cjs
```

**验收。** 在取消、文件被并发修改、下载不完整和写入失败四种情况下，原有数据均得到保护。**回退。** 写入保护失效时暂停新增写入，保留 S4 只读能力。

## S5 管理 MCP 服务并保留活动追踪

**新增**　`src/modules/agents/mcpServers.ts`、`src/modules/agents/mcpProbe.ts`、`tests/mcp-servers.test.cjs`、`tests/mcp-probe.test.cjs`。修改 `src/dashboard/mcp-connectors.mjs`、`registry/connectors/` 和 `doc/mcp.md`。

- [ ] **S5.1** 选取一个可验证的科研 MCP 服务和一个需要外部授权的场景。提供项目来源、版本、权限、适用任务、推荐理由、评价出处和最近验证记录。核对每个客户端的配置写入方式、测试能力和撤销方式。
- [ ] **S5.2** 在“发现”完成目标选择、依赖检查、配置差异预览、明确确认、安装或注册、配置回读。先验证一个客户端，再加入第二个。对未收录的自定义配置保留受支持的查看、测试和管理入口，不自动运行未知命令。 用 S0 引导展示安装与验证步骤，由用户主动执行操作。
- [ ] **S5.3** 实现用户触发的连接测试和诊断。测试成功带时间，配置变化后结果失效。覆盖超时、授权缺失、客户端尚未重载和不支持。检查连接时不得生成科研记录，活动追踪关闭时仍可测试。
- [ ] **S5.4** 支持向另一个 Agent 重新配置同一服务，秘密参数单独授权。覆盖更新、修复、停用、重新启用、按实例移除及失败恢复。断开活动追踪与卸载服务分别验证，不能互相替代。
- [ ] **S5.5** 保留独立的最近接收、投递诊断和“AI 科研”入口。按 `src/modules/db/mcp.ts` 的 `client` 和 `call_id` 去重，按客户端分别显示回执。来自本地 API 的 `agent` 只用于活动展示与筛选，不能更新对应 MCP 客户端的接收时间，也不能证明某个服务实例在线。

```sh
node --test tests/agent-changes.test.cjs tests/mcp-servers.test.cjs tests/mcp-probe.test.cjs tests/mcp-installer.test.cjs tests/mcp-activity-hook.test.cjs tests/mcp-receiver.test.cjs tests/mcp-database.test.cjs tests/mcp-dashboard.test.cjs tests/local-api-activity.test.cjs
```

**验收。** 在两份隔离配置中分别验证“已有服务导入清单”和“从发现安装”。关闭追踪时测试连接不会留下科研活动，用户另行开启追踪后，一次受支持的调用产生一条记录。移除一个实例后，另一个实例和历史记录不受影响。**回退。** 关闭安装与变更动作，保留只读清单、手动接入和原有追踪。提供按实例恢复说明。

## S6 学术技能安装与跨 Agent 同步

**新增**　`src/modules/agents/skillSync.ts`、`tests/skill-sync.test.cjs`、`tests/skill-management.test.cjs`。扩展 `src/modules/agents/skills.ts`、`src/dashboard/skills.mjs` 和 `registry/skills/`。补充用户指南中的学术范围、依赖和同步说明。

- [ ] **S6.1** 从社区安装一项纯指令技能和一项带配套资源的技能。核对项目来源、允许分发的目录、许可、版本及完整性。列出缺少的连接器或运行时，保留用户自行安装依赖的选择。
- [ ] **S6.2** 实现“单一来源、目标缺失”的一键单向同步。使用包含 `SKILL.md`、嵌套引用、脚本和资源的样例。校验目的目录、完整性和排除项。复制后重扫，能够区分写入成功、等待客户端识别和依赖不满足。 用 S0 引导说明同步方向，选择目标和确认替换由用户完成。
- [ ] **S6.3** 对共享真实目录、完全一致的副本、同名不同源、多版本、目标修改、插件托管和越界链接分别建立用例。差异出现时展示源与目标，支持选来源和取消，保留本地修改。无权修改时仅展示管理说明。
- [ ] **S6.4** 加入多选和“同步到指定 Agent”。按项记录结果，保留已有文件，跳过冲突，失败可单项重试。切换筛选或目标不能误操作隐藏项目。完成后刷新跨 Agent 状态。
- [ ] **S6.5** 验证更新、按目标移除、从列表隐藏与恢复。阻止将共享目录删除误当成单 Agent 卸载。技能同步不建立后台覆盖任务，不自动运行脚本。用带 Agent 标识的本地 API 请求验证，仅凭来源无法判定具体技能已安装、已就绪或被调用。

```sh
node --test tests/agent-changes.test.cjs tests/skill-inventory.test.cjs tests/skill-sync.test.cjs tests/skill-management.test.cjs tests/tool-list.test.cjs tests/local-api-activity.test.cjs
```

**验收。** 将自建学术写作技能从 Agent A 同步到 B，原文件不变，重复同步无额外副本。再测试混合批次，至少包含一个成功项、一个相同项、一个本地修改项和一个写入失败项。核对汇总、单项重试和回退。**回退。** 关闭写操作，保留清单、隐藏偏好和已安装的技能，不自动清理用户目录。

## S7 按试点反馈扩展关联入口

**涉及文件**　`src/dashboard/model.mjs`、`src/dashboard/activity-log.mjs`、`src/modules/ui.ts`、`src/modules/statusWidget.ts`、`src/modules/researchNavigation.ts`、`doc/notifications.md`。新增动态类型前先确定触发条件和失效策略。

- [ ] **S7.1** 高频关注的期刊详情增加“查找订阅源”，保留查看活动原操作。按可用期刊信息预填搜索，遇到同名冲突展示候选，不自动订阅。
- [ ] **S7.2** 根据试用反馈选择是否开启故障类动态。每类提供独立开关、去重、忽略、已读和对象失效处理。测试跳转在面板未打开、已打开和多个 Zotero 窗口中的结果。避免未获授权的后台连接测试。
- [ ] **S7.3** 将通过完整实测的客户端和出版社逐批加入兼容清单。保留未支持范围、最后验证版本与已知限制。统计试点样例中的重复订阅、误合并、字段缺失和本地修改丢失问题，优先修复数据风险。
- [ ] **S7.4** 仅在有明确使用需求时，另行评估研究画像匹配、期刊 AI 分析和趋势。说明数据来源、发送字段、费用和退出方式，单独评审，不作为 S1 至 S6 的验收条件。

```sh
node --test tests/dashboard-model.test.cjs tests/discovery-navigation.test.cjs tests/status-widget.test.cjs tests/notifications.test.cjs tests/research-navigation.test.cjs tests/rediscover-updates.test.cjs tests/ui-entry.test.cjs
```

**验收。** 旧日报、批注和月报入口仍准确，新入口只跳到相关对象。用户关闭新增提醒后不再收到同类消息。**回退。** 单独关闭新增入口或提醒，保留用户已完成的订阅、安装和同步。

## 工程验证和发布清单

前文命令在对应测试文件落地后执行。新增测试先覆盖用户可观察的结果，确认旧实现会失败，再改实现并复测。自动化测试使用假网络、临时 Agent 主目录和隔离的数据库。真实订阅、安装、授权和卸载仅在专用试验配置中验收。

### 每个阶段的共同检查

- [ ] 使用 Node.js 24 或更高版本。按 [CONTRIBUTING.md](../CONTRIBUTING.md) 准备环境。记录变更前后的结果，已有诊断和新增诊断分列，失败的整体验证不可标为通过。
- [ ] 新界面配套更新八个 `addon/locale/*/dashboard.ftl`，执行 `npm run l10n` 并核对 `src/dashboard/l10n.mjs`。在 `scripts/build-dashboard.mjs` 注册需要挂载的视图，新增样式从 `src/styles/dashboard.css` 引入。检查窄窗口、键盘焦点、深浅主题、长刊名和多语言。
- [ ] 如果改动数据库，遵循 [数据库说明](database.md) 和 [仓库指引](../AGENTS.md)。`SELECT ` / `PRAGMA ` 必须从第 0 列开始且关键字后紧跟一个普通空格。模拟连接使用与 Zotero 相同的 `/^[^a-z]*[^ ]+/i` 语句分类。验证老库升级、历史记录与关闭时释放资源。
- [ ] 开发实例用连接器页实际监听地址设置 `ZOTERO_LOCAL_BASE_URL`，包含 `status --json` 检查。按[接入说明](mcp.md#zotero-skill-与本地-api)用 `scripts/zotero_skill.py` 标注实际 Agent，另测无标识请求与旧记录。已由 MCP 钩子记录的同一次底层请求使用 `X-ZoTracer-Skip: 1` 验证不重复计数。直接读 SQLite 无法验证活动记录。升级、重启、离线和撤回操作各走查一次。
- [ ] 变更功能时同步更新中英文指南、相关技术说明及必要的站点内容。按阶段记录验证过的系统、Zotero 版本、Agent 版本、失败用例和可用回退路径。未实测组合明确标为未验证。

```sh
node --version
npm test
./node_modules/.bin/tsc --noEmit --pretty false
npm run build
git diff --check
```

涉及目录发布或站点的阶段另运行 `npm run build:site`，检查生成物含所需索引与分片，不含临时配置、密钥和用户数据。独立 RSS 服务另做部署前样例回放和健康检查。通过测试不等于已经发布，发行时遵循[现有发布流程](../CONTRIBUTING.md#releases)。

### 发布决策

以下任一问题仍可复现时，暂缓开放对应写入或推荐能力。其余已验证的只读能力可以独立交付。

| 风险                   | 最小复现                                     | 发布前要求                                           |
| ---------------------- | -------------------------------------------- | ---------------------------------------------------- |
| 重复订阅或改变选源     | 两个窗口同时订阅，另有手动选源               | 仅一条原生记录，选源和 AI 授权不变                   |
| 适配源丢失或重复文章   | 相同样例刷新两次，再修正标题                 | 标识稳定，已验证字段正确，故障有明确状态             |
| 扫描改变环境或泄露信息 | 使用带伪密钥、损坏配置和不可读目录的测试环境 | 外部文件无变化，界面、日志与网络无秘密值             |
| 误覆盖或误删           | 安装期间编辑目标，或两个 Agent 共用目录      | 保留并发修改和共享资源，失败时能恢复或明确提示       |
| 活动误记               | 连接测试、目录刷新、独立调用各执行一次       | 前两项不记科研活动，最后一项按原有授权和去重规则计数 |

**下一步。** 发布 S0 前先部署双语手册，逐页核对官网链接，再发布对应插件。S1 从目录约定、同刊多源样例和本地只读匹配开始。S0.4 继续补充支持矩阵，S2 仅在已经验证的环境中启用原生写入。
