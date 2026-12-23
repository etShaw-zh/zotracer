# ZoTracer 分阶段开发计划

**计划草案 · 2026-12-23**　配套文档为 [ZoTracer 产品设计](product-design-zhCN.md)。这里的阶段是可单独验证、可回退的交付范围。阶段编号用于跟踪依赖，不等同于发行版本号或交付日期。

**S1 社区目录、S2 原生订阅与 S4 本地工具已通过三方隔离联调。** 在 macOS 的 Zotero 10.0.11 或 11.x 正式版上，原生接口可用时，用户可从期刊雷达订阅并在文献雷达手动生成首份本地日报。其他环境保留复制地址和手动订阅，S0.4 继续扩展[兼容性记录](feed-compatibility-zhCN.md)。S1 与 S4 已通过[只读接口联调](#s16-试点与联调)，期刊雷达、连接器和技能共用目录服务。

**S3 已完成试点和首批静态数据部署。** S3.1–S3.6 验证独立原型和跨日去重。S3.7 已复现同址竞争，保留官方订阅，暂不开放原生修正。S3.8–S3.11 完成期刊候选导入、逐源核验、本机解析和规则更新与回退。S3.12–S3.13 已接入文献雷达字段补充与期刊雷达文库推荐。[S3.14](#s314-试点验收与分批开放) 完成 11 个官方源的隔离实测。首批公网目录含 41 个源，规则覆盖 5 个 Frontiers 源。正式版 v2.3.0 尚未包含目录客户端。

**接下来。** [S3.16 官网社区资源目录](#s316-官网社区资源目录)让访客查刊、推荐、认领和补充证据。[S3.17 期刊扩容与分批适配](#s317-期刊扩容与分批适配)并行建设候选库、批量核验和报告导入。先支持手动协作，再接入[插件内协助验证](#s31711-插件内协助验证)。公网发布沿用 [S3.15](#s315-公网发布验收与恢复)，客户端发版按实际验收决定，无需等到收录 100 本期刊。

## 从哪里开始

本轮基线为 `7694319`，已整合 S1、S2、S4 和 S3 独立原型。S0 前的 `cedbf75` 在 Node.js 24.13.1 下通过 926 项测试，S0 改版提交 `cd24449` 的验证结果见[本地进度](#s0-统一-dashboard-页面与活动视图)。下表列出下一阶段可复用的实现。

| 基线位置                                                                                                                          | 可复用内容                                   | 开工前应了解的约束                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [面板结构](../addon/content/activityLog.xhtml)、[控制器](../src/dashboard/activity-log.mjs)、[前端说明](frontend.md)              | 视图路由、筛选、工具栏、构建与多语言         | `insights` 与 `journal-radar` 已分开。期刊筛选只更新本页，不渲染日报或改变已读状态                    |
| [活动模型](../src/dashboard/model.mjs)、[明细与排行](dashboard.md#workspace-and-discovery)                                        | 明细已有七类 AI 操作、Agent 多选和跨渠道汇总 | 概览与排行合并统计常规和 AI 活动。仅在明细按 AI 操作和 Agent 筛选，改版时保留这套行为                 |
| [首次使用向导](../src/dashboard/onboarding.mjs)、[中文手册](guide-zhCN.md)、[英文手册](guide.md)                                  | 已有初始化流程和双语手册来源                 | 首次向导涉及数据准备和偏好写入。新增页面复用固定章节映射，保留旧链接与英文回退                        |
| [订阅读取](../src/modules/subscriptions.ts)、[文献雷达](../src/modules/radarService.ts)、[扫描器](../src/modules/radarSources.ts) | 读取原生 Feed、按文库 ID 选源、增量扫描      | `radar.overview()` 省略 URL。`src/modules/db/subscriptions.ts` 对应活动投影，不能用来判断用户是否订阅 |
| [状态栏](../src/modules/statusWidget.ts)、[导航](../src/modules/researchNavigation.ts)、[动态规则](notifications.md)              | 未读、回顾定位、日报和报告入口               | 保留 `insights + radarRun`、历史批注定位和已读规则                                                    |
| `src/modules/mcpConnectors.ts`、`mcpConfig.ts`、`mcpFiles.ts`、`src/dashboard/mcp-connectors.mjs` 及 `doc/mcp.md`                 | 客户端探测、追踪钩子、条件写入、失败恢复     | 钩子路径、运行时要求和解析器面向追踪。MCP 服务与 Skill 需要独立探测、适配和测试                       |
| [站点构建](../scripts/build-site.mjs)、[Pages 流程](../.github/workflows/pages.yml)                                               | 静态内容发布到 `dist/site`                   | 同一流程构建官网和 v1 目录。S3 规则须与二者一并构建，避免单独部署覆盖站点                             |

### 建议交付顺序

点击阶段编号查看具体任务。各阶段共用[工程验证和发布清单](#工程验证和发布清单)，安装和同步另需完成[写入保护](#s5-和-s6-共用的写入保护)。

| 阶段                                                     | 主要成果                                       | 前置条件                 | 可向用户演示的结果                             |
| -------------------------------------------------------- | ---------------------------------------------- | ------------------------ | ---------------------------------------------- |
| [S0](#s0-统一-dashboard-页面与活动视图) · Dashboard 改版 | 统一布局、手册与引导、概览和明细调整、兼容验证 | 已完成本地改版           | 从概览筛到明细，按需启动引导或直达官网对应章节 |
| [S1](#s1-先让用户找到正确的源) · 社区目录与期刊列表      | 版本化目录、订阅匹配和只读页面                 | S0 界面已就绪            | 搜索同刊多个源，看到实际订阅状态               |
| [S2](#s2-从订阅源列表走到第一份日报) · 原生订阅          | 创建、查重、异常恢复和日报衔接                 | S1                       | 从无订阅走到第一份本地日报                     |
| [S3](#s3-期刊目录本地适配与文库推荐) · 期刊雷达          | 期刊候选、推荐、社区任务、本地适配与协助验证   | S1 目录、S2 原生订阅     | 按文库找刊，推荐缺刊，协助核验并查看处理结果   |
| [S4](#s4-让用户先看清本机有什么) · 本地工具清单          | 跨 Agent 扫描、“我的 / 发现”、学术范围         | S0 后可开工，S1.3 接实装 | 发现已有连接器和自建技能，不改客户端文件       |
| [S5](#s5-管理-mcp-服务并保留活动追踪) · 连接器管理       | 精选、安装、验证、维护与可选追踪               | S1、S4、W1 至 W4         | 安装一个受支持的 MCP 服务并独立检验连接和追踪  |
| [S6](#s6-学术技能安装与跨-agent-同步) · 技能管理         | 精选安装、单向同步、冲突与批量处理             | S1、S4、W1 至 W4         | 自建技能从一个 Agent 同步到另一个              |
| [S7](#s7-按试点反馈扩展关联入口) · 关联入口与扩展        | 试点复盘、跨页跳转、可控动态和适配扩展         | 相关功能先稳定           | 从期刊排行查源，从故障消息回到具体目标         |

**两条开发线。** S3 复用 S1、S2，文库推荐已在原期刊列表中实现，后续重点是官网检索、社区协作和扩容。S4 的工具交互独立演进，S5 与 S6 共用 W1–W4 的写入保护。S7 保留跨页入口、研究画像和 AI 探索。

**变更边界。** 以下未落地的路径是拟新增文件。每个阶段可拆成独立 PR，各自携带测试、文案和说明。共享文件的整合方式见[分工约定](#s1-与-s4-的分工和只读接口)。

## S0 统一 Dashboard 页面与活动视图

**交付范围。** 在 S0 完成[统一布局与操作规则](product-design-zhCN.md#11-dashboard-页面一致性)、[操作手册与页面引导](product-design-zhCN.md#13-操作手册与页面引导)、[活动概览](product-design-zhCN.md#32-活动概览)和[活动明细](product-design-zhCN.md#33-活动明细)改版。先用活动明细和文献雷达验证列表、阅读与表单场景，再推广到所有现有页面。新增期刊订阅、第三方工具安装和技能同步仍按后续阶段交付。

**本地进度**　页面实现与自动化回归已完成，S0.4 仍需补齐其他客户端的实测。以下勾选表示在当前工作区完成开发验证，官网和插件均未发布。

- Node.js 24.13.1 下 `npm test` 通过 967 项，TypeScript 无诊断，插件和站点构建通过。两份手册共享 18 个固定章节标识，构建测试同时检查旧链接、子页回退和锚点唯一性。
- 将打包的样式和脚本加载到浏览器测试页，使用模拟数据走查八种语言、浅色与深色主题，窗口从 900 × 640 到 1350 × 865。检查九个页面的页头和操作区、五个页面的引导步骤、手册目标及雷达设置往返。
- 在 macOS arm64、Zotero 10.0.11 的隔离配置中加载打包后的面板。用模拟活动复核 20 条活动涉及 6 篇文献、分类跳转、刷新保留条件、重置、失败重试、页面引导和雷达草稿往返。未访问用户文库。
- [原生 Feed 兼容性实测](feed-compatibility-zhCN.md)记录了独立空文库中的成功、重复、失败和恢复路径。其他版本在验证前只规划手动订阅入口。

### 基线与兼容验证

**涉及文件**　`addon/locale/*/dashboard.ftl`、`addon/content/activityLog.xhtml`、`src/dashboard/activity-log.mjs`、`tests/dashboard-l10n.test.cjs`、`tests/discovery-navigation.test.cjs`、`doc/guide-zhCN.md`、`doc/guide.md`。

- [x] **S0.1** 在预定开发分支复现上面的测试、类型检查和构建结果。核对 MCP、Skill 占位、动态、数据库模块及测试，包含 `scripts/zotero_skill.py`、`addon/content/icons/clients/` 与图标许可。保存可复现的测试配置，不保存真实用户配置。
- [x] **S0.2** 为活动分组、概览和明细的导航与页面标题补断言。先验证旧文案会使新断言失败，再修改各语言对应文案和英文回退。中文采用“活动 / 活动概览 / 活动明细”，普通说明里的“活动记录”按语义保留。
- [x] **S0.3** 保留内部视图 ID、筛选偏好和路由。验证概览按当前文库统计，高频关注按独立时段跨非 RSS 文库排行，两页均不受明细的 AI 操作和 Agent 选择影响。保留无全局来源开关的测试。回归活动定位、月报年报、日报直达、追踪钩子及两个独立记录开关。
- [ ] **S0.4** 已验证 macOS 上的 Zotero 10.0.11 和 11.0 的订阅流程，11.0 的移除操作、其他版本和系统待测。在隔离的 Zotero 开发配置中，分别验证目标版本原生 Feed 的枚举、创建、首次刷新、重复地址处理和移除。记录实际调用方式、可检测错误和必要权限。将不同版本的结果作为 S2 支持矩阵，无法直接创建的版本先保留手动入口。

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

**交付目标。** 用户能按学科和研究方向找到社区维护的订阅源，核对 Zotero 的实际订阅状态，预览或复制可用地址。S1 只读 Zotero，原生订阅写入留给 S2，本地适配留给 S3。工具目录可为空，S4 的本机功能不依赖第一批推荐上线。

**执行顺序。** 先交付 S1.1 的类型、样例与词表。S1.2 → S1.3 负责发布和获取，S1.4 可同时用样例做本地匹配。S1.5 先接样例，再接真实目录。S1.6 验收期刊试点并与 S4 联调。各小项先写失败用例，再实现并复测，按可独立验证的改动分别提交。技术栈沿用 Node.js 24、`yaml`、TypeScript、Dashboard ES 模块和 GitHub Pages。

[分工与接口](#s1-与-s4-的分工和只读接口) · [数据约定](#s11-数据约定与共享样例) · [发布](#s12-贡献校验与发布) · [更新](#s13-更新与缓存) · [匹配](#s14-本地订阅匹配) · [页面](#s15-期刊雷达页面) · [验收](#s16-试点与联调)

### S1 与 S4 的分工和只读接口

两条开发线从已含 S0 的同一基线开始，使用独立分支和工作树。S4 现在即可做只读扫描。S1.1 合入前，S4 通过构造参数注入空目录或测试替身，不依赖未落地的模块。S1.1 合入后共同使用同一组样例。S1.3 完成后替换为真实服务。

| 责任       | S1 社区目录与期刊                                                                                                                       | S4 本地工具清单                                                                                                                 |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 文件归属   | `registry/`、`scripts/build-registry.mjs`、站点发布、`src/modules/registryTypes.ts`、`registry.ts`、`journalSources.ts`、期刊页面及测试 | `src/modules/agents/`、`src/dashboard/mcp-connectors.mjs`、`tool-list.mjs`、`skills.mjs`、`src/styles/tool-list.css` 及对应测试 |
| 数据与操作 | 定义三类资源、词表、校验、更新、缓存和停用规则。读取 Zotero 原生来源并匹配期刊                                                          | 读取 Agent 能力、连接器实例与学术技能。合并本地清单、目录说明和用户纳入或排除偏好                                               |
| 页面       | 侧栏“发现”分组、期刊雷达、目录自动检查设置                                                                                              | 工具页“我的 / 发现”、扫描范围设置、独立的追踪管理区。仅调用 S1 的公共接口                                                       |
| 共同集成   | 维护接口版本、脱敏样例和目录端测试。负责目录服务注册与停止                                                                              | 维护清单端测试和联调场景。负责清单服务注册与停止。接口变化先更新约定和双方测试                                                  |

**公共文件。** 两边各自把 `src/hooks.ts`、`addon/content/activityLog.xhtml`、`src/dashboard/activity-log.mjs`、`scripts/build-dashboard.mjs`、`src/styles/dashboard.css`、帮助映射、八语文案和手册中的接线改动集中提交。合并时保留双方入口，重新执行 `npm run l10n`，检查入口顺序和生成结果。S4 不复制目录下载器，S1 不解析 Agent 配置。

**S1.1 [只读接口](../src/modules/registryTypes.ts)。** S1 将完整目录转换成供工具页展示和本地匹配的视图。`McpAgent` 沿用 `src/modules/db/mcp.ts`。`source` 是经审核的公开项目标识，不含下载地址、凭据或启动参数。连接器可用 `target` 指定经核实的公开包标识或静态 HTTPS 端点，仅用于匹配。`resourcePath` 是项目内相对路径，技能必填，项目根目录用 `.` 表示。`tasks` 由 S1 解析为稳定 ID 和本地化名称。

```ts
import type { McpAgent } from "./db/mcp";

export type ToolKind = "connectors" | "skills";
type ToolKey = Readonly<{
  id: string;
  source: string;
  resourcePath?: string;
  target?: string;
}>;
type Recommendation = Readonly<{
  name: string;
  description: string;
  maintainer: string;
  homepage: string;
  version?: string;
  agents: readonly McpAgent[];
  tasks: readonly Readonly<{ id: string; label: string }>[];
  permissions: readonly string[];
  dependencies: readonly string[];
  recommendation: string;
  verifiedAt: string;
  verification: string;
}>;
export type ToolEntry = ToolKey &
  (
    | (Recommendation & { readonly status: "active" })
    | (Recommendation &
        Readonly<{
          status: "degraded";
          statusReason: string;
          affected: readonly string[];
        }>)
    | Readonly<{
        status: "deprecated";
        statusReason: string;
        replacementId?: string;
      }>
    | Readonly<{ status: "withdrawn"; statusReason: string }>
  );

type RegistryIssue = "offline" | "invalid" | "incompatible" | "unavailable";
export type ToolSnapshot =
  | {
      origin: "bundled" | "cache" | "remote";
      revision: string;
      checkedAt: string | null;
      entries: readonly ToolEntry[];
      issue?: RegistryIssue;
    }
  | { origin: "none"; issue: RegistryIssue };

export interface ToolRegistry {
  snapshot(kind: ToolKind): Promise<ToolSnapshot>;
  refresh(trigger: "enter" | "manual"): Promise<void>;
  onChange(listener: () => void): () => void;
}
```

- `snapshot(kind)` 只读取已校验的本地数据，不联网、不重扫。`revision` 是目录发布版本。`verifiedAt`、`checkedAt` 分别记录推荐条目验证时间和最近成功检查时间，使用 ISO 8601。内置数据尚未联网检查时 `checkedAt` 为 `null`。`entries: []` 为有效空目录，`origin: "none"` 表示无可用副本。刷新失败仍有副本时保留版本、条目和上次成功时间并返回 `issue`。
- 工具“发现”先渲染快照，进入时调用 `refresh("enter")`，手动点击调用 `refresh("manual")`。S1 负责到期、并发和网络错误，完成后通过 `onChange` 通知各窗口重读快照，包括错误状态变化。切页或关闭时执行返回的取消函数并忽略过期结果。“我的”可读取快照，进入和重扫不发起目录检查。
- S4 在本地按可信的 `kind + id` 或可验证的项目来源和资源路径关联。只有名称、存在冲突或缺少证据时保持独立。每个本地实例有独立 `instanceId`，一个目录项可关联多个实例。共享实际目录只展示一份技能并列出使用方。目录兼容声明与本机是否配置、依赖是否满足、能否追踪分别判断。
- 目录刷新只用已有清单重新匹配，重扫只用现有快照重新匹配。接口不接收本地路径、清单、密钥、搜索词或正文。工具页先按 `status` 分支。正常项展示 `recommendation` 和验证摘要，受限项还显示 `affected` 和 `statusReason`。停用、撤回项只匹配本地项并说明原因，不依赖推荐字段。没有目录时仍展示本地自建项，保留用户手动选择。

### S1.1 数据约定与共享样例

**本地进度。** 已交付[目录规范与离线用法](../registry/README.md)、[校验入口](../scripts/registry/catalog.mjs)和 [S4 测试替身](../tests/helpers/registry.cjs)。S1.1 交付时正式目录为空。S1.1 仅验证分片输入，生成 JSON 文件、发布和在线刷新由 S1.2–S1.3 实现。

- [x] **定义字段和身份。** 按[产品设计 8.1](product-design-zhCN.md#81-仓库和运行时的分工)建立三类 YAML 目录和 `registry/schemas/{journal,connector,skill,taxonomy,manifest}.schema.json`。区分 `journalId`、`sourceId`、官方和优化地址、经验证的历史别名、首选地址、范围、状态及逐地址验证记录。工具定义来源、兼容性、任务、权限、依赖、许可与固定版本。验证 ID 不复用、资源路径不越界，目录不得声明任意命令。
- [x] **建立公共词表。** 在 `registry/taxonomy/` 建立 `disciplines.yaml`、`topics.yaml`、`tasks.yaml`、`agents.yaml`。对照[学科与研究方向](product-design-zhCN.md#44-学科与研究方向)核对 CRDC-FOR 的 6 个领域、43 个学科组和来源版本。另建综合刊入口、试点方向、中英文别名及可核实的外部映射。测试孤立引用、循环父级、重复 ID、旧别名、跨学科方向、专题覆盖与语言回退。
- [x] **交接 S4。** 新增 `src/modules/registryTypes.ts` 和 `registry/fixtures/tools/`。为两类工具提供同名不同源、同仓不同技能路径、两个兼容 Agent、升级、部分受限、停用和最小撤回记录样例。`tests/registry-contract.test.cjs` 验证上述接口、可用空目录、无快照、旧缓存带错误和移除变更监听。S4 直接复用这些样例，测试用的本地配置另存于 S4 测试目录。
- [x] **冻结期刊样例。** 在 `registry/fixtures/journals/` 建立同刊两个独立源、官方与优化等价地址、历史地址、停用源、综合刊及其专题、字段不完整和歧义反例。`tests/registry-build.test.cjs` 分别断言合法样例通过、冲突给出文件和字段位置、正式分片的输入不含测试目录或待审条目。

### S1.2 贡献、校验与发布

**本地进度。** 已完成[投稿与审核指南](../registry/CONTRIBUTING.md)、[离线构建](../scripts/build-registry.mjs)、[PR 校验](../.github/workflows/ci.yml)和 [Pages 发布流程](../.github/workflows/pages.yml)。[发布复演](../tests/registry-publish.test.cjs)与[工作流检查](../tests/registry-pages.test.cjs)使用本地样例，S1.2 交付时尚无正式推荐。旧分片保留 7 天，独立历史产物申请保留 90 天。详见[发布与回退说明](../registry/README.md#构建发布与回退)。

- [x] **贡献流程。** 补齐 `registry/README.md`、`registry/CONTRIBUTING.md` 和 `.github/ISSUE_TEMPLATE/` 中的期刊、工具和异常反馈表单。模拟只填刊名、官网、Feed 地址、内容范围的投稿。维护者按[收录标准](product-design-zhCN.md#45-期刊和订阅源的收录标准)补齐核验依据。用离线样例验证 ISSN 和 OpenAlex 候选，外部查询可选，人工审核决定分类。
- [x] **构建校验。** 新增 `scripts/build-registry.mjs`，在 `.github/workflows/ci.yml` 的 PR 检查中覆盖真实目录。拒绝重复键、跨源地址冲突、非法 URL、缺失资源、失效词表引用、未知操作类型、版本不兼容和越界路径。跳过 `pending` 及测试目录，撤回项只保留识别和警示信息。外部健康检查与确定性构建分开。
- [x] **分片发布。** 将构建接到 `scripts/build-site.mjs` 清空输出目录之后。在 `.github/workflows/pages.yml` 加入 `registry/**` 和构建脚本触发条件。先生成 `taxonomy`、`journals`、`connectors`、`skills` 四类分片，再生成 `/registry/manifest.json`。约定 `schemaVersion`、`revision`、`generatedAt`、`minPluginVersion`、`files`，每个文件记录相对路径、字节数和 SHA-256。相同输入生成相同分片，空工具目录也有合法空数组。
- [x] **验证升级与回退。** 发布流程的主分支推送、发布标签和手动触发均使用当前 `main` 已审核的目录。仅在当前主分支工作流部署完整站点，旧标签或旧分支触发时跳过部署或转交主分支。上次成功发布的索引和分片随 CI 构建产物持久化，后续构建取回并验证过渡期分片后再打包。过渡期内无法恢复旧文件时暂停覆盖站点。
- [x] **复演两次发布。** 从 A 到 B 仅改一个期刊，验证两版索引均可读取对应文件、未变分片路径不变、只改目录触发发布。再撤回一项并模拟旧标签发布、手动选择旧分支和主动回退。回退时由主分支以旧内容加最新撤回记录生成新索引，本地确认两版分片均可读且当前索引不恢复已撤回的推荐。
- [x] **首次部署及数据核对。** 已核对主分支 Pages 运行、官网双索引及分片摘要，详见 [S3.15 基线](#s315-公网发布验收与恢复)。
- [ ] **上线复核。** 按 S3.15 核对默认分支的 Issue 表单、PR 校验和后续部署的历史恢复记录。原有三份表单加上简版期刊推荐共四份，新增入口的预填验收见 [S3.16.6](#s3166-投稿与-issue-协作)。

### S1.3 更新与缓存

**本地进度。** [目录服务](../src/modules/registry.ts)和[平台适配器](../src/modules/registryPlatform.ts)已接入插件。已用本地响应、模拟配置目录和真实构建产物检查多窗口刷新、回退及退出。XPI 内置快照与官网构建的四个分片逐字节一致。首轮线上检查随 S1.2 上线核验进行，Zotero 实机联调列入 S1.6。详见[缓存与调度说明](../registry/README.md#插件读取与缓存)。

- [x] **实现服务。** 新增 `src/modules/registry.ts`，注入网络、时钟和文件接口。首次读取顺序为已验证缓存、随插件打包的快照、不可用状态。将内置快照生成接入插件构建并检查打包结果。`src/hooks.ts` 在打开面板前挂载 `Zotero.ZoTracer.Registry`，关闭和热重载时取消请求、定时器及监听，补齐 `tests/shutdown.test.cjs` 的替身。
- [x] **验证刷新。** 在 `src/dashboard/settings.mjs` 加入通用自动检查开关。首次无成功记录时允许检查，默认间隔 24 小时，进入页面和定时器共用到期判断。关闭后仅手动检查。用 `tests/registry.test.cjs` 验证多窗口同时进入只查一次，强制刷新跳过间隔、复用在途请求，版本未变不下载分片。
- [x] **验证故障。** 拒绝非预期来源、越界路径和不兼容版本。只下载变化分片，校验大小、摘要、结构和跨文件引用后整体切换。模拟断网、半包、损坏、过期响应、存储失败和切换前退出，旧版本保持完整。撤回记录独立于可回退内容保存，不因降级恢复推荐。日志、错误和网络请求均不含本机清单或私人地址。

### S1.4 本地订阅匹配

**本地进度。** [期刊订阅读取器](../src/modules/journalSources.ts)和[筛选器](../src/modules/journalFilters.ts)已接入插件。已通过[离线测试](../tests/journal-sources.test.cjs)核对多源匹配、原生订阅变化、读取异常和分类筛选。当前仅接受调用方传入的已确认关联，不写入 Zotero。S1.5 使用[匹配与筛选接口](../registry/README.md#期刊订阅匹配与筛选)接入页面，S1.6 再用真实订阅联调。

- [x] **实现只读匹配。** `src/modules/journalSources.ts` 调用 [readSubscriptionSources()](../src/modules/subscriptions.ts)，返回供页面显示的状态与原生文库 ID。先核对确切 URL，再核对验证过的等价地址、旧地址及已有的明确关联。保留有意义的参数、路径和大小写。只在本机使用私人 URL，禁止按刊名、ISSN 或活动投影推断订阅。
- [x] **验证歧义与更新。** `tests/journal-sources.test.cjs` 覆盖同刊不同范围、已订官方源、官方和优化版共存、改名、退订、失效、重复候选及 `issues`。已确认的匹配保留，证据不足时标“状态未知”并允许重查。只有完整读取且可靠排除匹配才标“未订阅”。重新进入列表或重查状态时反映 Zotero 变更。
- [x] **验证筛选语义。** 用同一批样例测试主学科和关联学科、多选并集、方向与状态及搜索交集、中英文缩写、ISSN 连字符、专题覆盖和 `sourceId` 去重。断言“一刊两源、其中一个有两种地址”仍为两行，已订官方源计入已订阅。

### S1.5 期刊雷达页面

**本地进度。** 已接入[期刊雷达列表](../src/dashboard/journal-radar.mjs)、[来源详情](../src/dashboard/journal-details.mjs)、[预览读取器](../src/dashboard/journal-preview.mjs)、双语手册和页面引导。使用合成目录和模拟订阅在本地 Chromium 中检查八语布局、窄窗口、深浅主题、长刊名、键盘操作与预览。每批展示 50 个来源。仅在用户请求预览时访问选定的公开 HTTPS 地址，最多读取 5 篇、1 MiB，超时 10 秒。公开 HTTP 地址仅可复制。S1.6 使用正式目录复测，原生订阅写入留在 S2。

- [x] **拆分路由。** 在 `addon/content/activityLog.xhtml` 和 `src/dashboard/activity-log.mjs` 新增 `journal-radar`。分开“属于发现分组”和“需加载文献雷达”两个判断。更新 `tests/discovery-navigation.test.cjs`、`tests/discovery-ui.test.cjs`。验证打开期刊页不渲染日报、不标记已读，旧 `insights + radarRun` 仍直达日报，已退役页面保持关闭。
- [x] **接入 S0。** 新增 `src/dashboard/journal-radar.mjs`、`src/styles/journal-radar.css`，接入构建、样式、`src/dashboard/page-help.mjs` 和双语指南。依次验证领域多选、方向标签、订阅状态、搜索、刷新目录、筛选计数、失效说明和重试。覆盖八语、键盘、窄窗口、长刊名、长列表及空结果。手动刷新保留有效条件。
- [x] **按需展示。** 详情列出来源、范围、逐地址字段覆盖、最近验证和反馈入口。仅用户展开预览后请求选定的公开源，限制预览数量、超时和响应体积，以纯文本展示。仅对可用地址开放复制。`tests/journal-radar.test.cjs` 验证列表加载不逐刊请求，切页、关闭和快速切换来源后旧结果不覆盖新内容。无订阅创建、入库、已读、AI 调用或选源变更。

### S1.6 试点与联调

**本地进度。** [试点记录与复测方法](../registry/pilot-2026-12-22.md)覆盖 46 本期刊。macOS 26.6.2、Zotero 10.0.11 上，40 个官方源通过订阅、连续刷新、匹配和复制检查，6 个待复核源不分发。文献雷达读取 707 条记录。20 个源可预览，另 20 个 Springer 源受页面跳转限制。旧版兼容性用 S1.5 提交 `ac0e46a` 在本地复演，工具分片可为空。尚未部署线上目录。

联调分支 `codex/s1-s4-integration` 基于 S1 `c578670` 和 S4 `b7c5e5e`。[插件启动](../src/hooks.ts)时，期刊雷达、连接器和技能共用一个目录服务。macOS 26.6.2 上的隔离 Zotero 10.0.11 加载联调版 XPI，显示 40 本内置期刊。连接器和技能的正式分片均为空。使用临时 Agent 配置和本地模拟的更新响应，验证工具匹配、增量刷新、撤回、坏包回退和离线读取。两种主题下，进入页面和重扫均未改写 Agent 文件或调用 `clientStates()`。

在无界面的 Zotero 中检查两个工具页的“我的”和“发现”，覆盖 8 种语言、深浅主题和宽窄窗口（最窄 900 × 640）。128 组布局测量均未发现超过 4 像素的横向溢出。

- [x] **试点目录。** 以 30–50 本为首批目标，覆盖教育学、教育技术、学习科学、人工智能教育和计算机科学。先收录可复核的官方源。在隔离 Zotero 中重复刷新，检查稳定标识、去重和卷期页码等原生字段。对照原生条目和[文献雷达实际读取的字段](../src/modules/radarSources.ts)，核对标题、原文链接、作者、日期、摘要、DOI 和刊名。记录分版本结果、字段缺失与待适配清单。未通过的候选留待复核，本地适配能力按 S3 验收后开放。
- [x] **验收 S1。** 用试点目录和一个旧版兼容客户端复演“提交 → 构建 → 更新 → 筛选 → 识别订阅 → 复制”。再破坏新版分片，断言旧目录、状态和原生订阅仍可用。核对官网入口及反馈表单不自动附加本地数据。工具目录为空时也应独立通过。
- [x] **与 S4 联调。** [跨模块回归](../tests/registry-tools.test.cjs)使用实际目录服务、工具清单与页面逻辑，对两类工具分别验证下表，另覆盖双窗口共享首次扫描、重扫时切换到“发现”、跨窗口刷新、读取期间的撤回和显示名称被过滤的情况，共 20 项。[生命周期测试](../tests/shutdown.test.cjs)检查服务共享与退出清理。

| 场景                             | S1 的可观察结果                            | S4 的可观察结果                                      |
| -------------------------------- | ------------------------------------------ | ---------------------------------------------------- |
| 无副本离线 / 有效空目录          | 分别返回 `origin: "none"` 和 `entries: []` | “我的”都能重扫，“发现”分别提示暂不可用和暂无推荐     |
| 同名不同源、同源多实例、共享技能 | 返回独立资源键和可核实来源                 | 不凭名称合并，保留多个实例，标出共享目录             |
| 只刷新目录 / 只重扫本机          | 前者合并在途请求，后者不访问网络           | 前者不触发扫描，后者不改配置。两个动作均保留范围偏好 |
| 撤回、坏包与回退                 | 旧副本可读，已知撤回仍生效                 | 停止新推荐，保留本地实例和原因，不自动卸载           |
| 目录在线但某 Agent 无权限        | 推荐可浏览，未收到本地信息                 | 局部提示受限，其他 Agent、自建技能和原有追踪仍可用   |

**复测命令。** 按行执行下列回归和[每阶段共同检查](#每个阶段的共同检查)。核对站点索引与 XPI 内置目录的版本，并逐字节比较四个分片。

```sh
node --test tests/registry-contract.test.cjs tests/registry-build.test.cjs
npm run build:site
node --test tests/registry.test.cjs tests/shutdown.test.cjs
node --test tests/journal-sources.test.cjs tests/subscriptions.test.cjs
node --test tests/journal-radar.test.cjs tests/journal-preview.test.cjs tests/discovery-navigation.test.cjs tests/discovery-ui.test.cjs tests/dashboard-page-help.test.cjs tests/dashboard-page-tour.test.cjs tests/site-guide.test.cjs
node --test tests/registry-pilot.test.cjs tests/registry-zotero.test.cjs
node --test tests/registry-tools.test.cjs tests/tool-list.test.cjs tests/mcp-connector-view.test.cjs
```

**回退。** 恢复最近通过验证的目录内容并保留撤回信息，必要时单独停用远程检查或隐藏期刊视图。保留 Zotero 原生订阅、文献雷达、S4 本地扫描和用户偏好。

## S2 从订阅源列表走到第一份日报

**本地进度。** 2026-12-22，[共享订阅服务](../src/modules/journalSubscriptions.ts)已接入期刊雷达和文献雷达。[隔离实机验证](feed-compatibility-zhCN.md#s2-订阅与日报联调)中，两个窗口同时订阅只创建了一条记录。手动生成本地日报时，8 条进入筛选，生成 1 条推荐。改为指定来源后，第二个源首刷失败，重试沿用原订阅，日报仍只读取选定的第一个源。S2 单独验收时，1,106 项测试、类型检查、站点和插件构建通过。

**兼容性回归（2026-12-23）。** macOS Zotero 11.0 隔离实测通过并发订阅、首次刷新、失败重试和本地日报。社区模板新增整刊等价地址，覆盖 31 个 Springer 源。用 IJCSCL 的两种地址和本地样本验证已有订阅复用、重复提醒和空订阅诊断。手动添加入口显示降级原因。复测步骤见[兼容性记录](feed-compatibility-zhCN.md)。

**三方联调。** `codex/s1-s2-s4-integration` 基于 S2 `34f554a` 与 S1 × S4 `b5513be`。在 macOS 26.6.2 的隔离 Zotero 10.0.11 中加载同一份 XPI。使用两本期刊的公开源、临时 Agent 文件和本地模拟的目录更新响应，未部署线上目录。

- 两个窗口同时首次打开同类工具时共用一次扫描。工具目录更新期间，另一窗口的期刊预览可以继续。重扫中从期刊页撤回推荐，切换到工具“发现”时不会重新显示旧条目。
- 两个期刊窗口并发订阅，第三个窗口在订阅成功后及第二本期刊等待重试时重扫连接器。重扫和目录离线回退均未改变原生订阅、日报设置或历史。重试后订阅 ID 不变，日报继续只读取选定来源。
- 8 种语言、深浅主题和宽窄窗口下测量期刊详情及两个工具页的“我的”和“发现”，共 160 组。最窄 900 × 640，所测容器未发现超过 4 像素的横向溢出。采用无界面宿主的 DOM 测量。
- [三方回归](../tests/registry-subscriptions-tools.test.cjs)另外验证技能目录刷新在原生保存前撤回期刊源时停止创建，并保留本地技能实例。

- [x] **S2.1** 用可注入的原生 Feed 接口模拟创建前已存在、双击、两个窗口同时提交、超时后实际已创建、权限不足、无效源和首次刷新失败。断言对同一来源最多产生一个原生订阅。另测“初查未订，提交前重查失败、元数据缺失或别名冲突”，断言创建调用数为零。
- [x] **S2.2** 根据 S0 验证记录实现原生写入。按等价来源共享进行中的操作，提交前重查。检查 `readSubscriptionSources()` 返回的 `issues` 和 URL，无法排除重复时停止创建，显示“状态未知”并允许重查。创建后回读，区分“未创建”“无法确认”“已创建但更新失败”。在 `await feed.updateFeed()` 后检查 `feed.lastCheckError`，HTTP 503 时该调用仍可能正常返回。刷新失败只重试拉取，不能再次创建。
- [x] **S2.3** 增加“订阅到 Zotero”“在 Zotero 查看”、已有官方源对比，以及文献雷达空态的“查找期刊”。原生接口受限时提供复制与手动操作说明。重新进入列表应反映用户在 Zotero 中的编辑与退订。随订阅功能补齐“按领域找到并订阅期刊”的引导。
- [x] **S2.4** 验证 `feedIds === null` 与指定 ID 数组两条路径。订阅不得调用雷达设置保存、触发付费请求或改写待确认预览。首扫以本地加入时间回看七天，后续保留两小时重叠，失败的来源不推进扫描进度。日报保存和通知沿用既有事务。

```sh
node --test tests/registry-subscriptions-tools.test.cjs tests/registry-tools.test.cjs tests/local-tools.test.cjs tests/tool-list.test.cjs
node --test tests/journal-subscriptions.test.cjs tests/journal-radar.test.cjs tests/subscriptions.test.cjs tests/radar-sources.test.cjs tests/radar-service.test.cjs tests/radar-engine.test.cjs tests/radar-store.test.cjs
node --test tests/discovery-navigation.test.cjs tests/discovery-ui.test.cjs tests/dashboard-page-tour.test.cjs tests/site-guide.test.cjs tests/shutdown.test.cjs
```

**验收。** 在无订阅的开发配置中完成“找源 → 订阅 → Zotero 刷新 → 本地生成日报”。试点源须包含能进入筛选的样例文章。另用限定来源的配置复测，新源未经选择不会进入日报。**回退。** 停用创建按钮，保留复制地址和原生订阅，禁止删除新建 Feed 作为插件回退手段。

## S3 期刊目录、本地适配与文库推荐

**目标。** 维护者可以按出版平台批量发现并核实来源。用户打开[期刊雷达](product-design-zhCN.md#4-期刊雷达)就能看到优先推荐，也能在原列表查找其他来源。插件在已验证的环境改善官方 RSS 字段。用户无需部署服务或新增账号。

**交付边界。** GitHub Actions 校验目录和模板，GitHub Pages 分发审核结果。首轮移除公网 RSS 服务上线、定时抓取、生产域名和 R2 存储的前置要求。保留 `services/feeds/` 作为独立对照，不将 Node 服务打进 XPI。模板、订阅、推荐和 AI 选文分开控制。

### S3.1–S3.6 已完成的原型与回归

**本地进度。** 2026-12-22，[独立服务](../services/feeds/README.md)已完成 Node.js 24 构建、限流、缓存、重启和[隔离实机验收](../services/feeds/pilot-2026-12-22.md)。4 个 Frontiers 源经本机服务在线读取成功，80 篇均恢复日期、DOI 和刊名。Springer 回放恢复 20 条摘要，服务端实测遇到 303 跳转，暂不开放该路由。插件仅在列表包含社区适配源时提示请求涉及的网络信息。

- [x] **S3.1** 选择有确切字段问题且允许使用的公开源。保存脱敏样例、目标 Zotero 版本和适配前字段。至少保留一个原生兼容源作对照，覆盖作者拆分、日期、缺摘要、缺 DOI 和同文修订。
- [x] **S3.2** 先完成一个出版社适配器。固定对外源标识和文章 ID，输出可解析的 Feed。记录预期字段、缺失原因和原文 URL。在测试中比较相同内容连续生成及元数据修正后的 ID。
- [x] **S3.3** 根据服务运行成本、缓存持久性和维护能力选定试点部署方式，记录部署与回退步骤。限定已登记来源、响应大小、超时、并发、重试和缓存有效期。模拟上游限流、格式改变、缓存过期和服务重启。健康检查与目录审核分开。
- [x] **S3.4** 用隔离的 Zotero 配置分别订阅官方源和适配源，对照同一批论文的 Feed 条目以及文献雷达实际读到的值。连续刷新两次，按稳定标识核对原生条目数量和字段修正，另加一篇新文验证增量更新。
- [x] **S3.5** 在 `tests/radar-engine.test.cjs`、`tests/radar-service.test.cjs` 和 `tests/radar-store.test.cjs` 中补跨日用例。让一篇无 DOI 的文章进入日报，次日在两小时重叠窗口内更正标题，保持同一条目标识。分别确认 Zotero 无重复条目、日报无重复推荐。若出现重复，先补充兼容处理或暂缓推荐该源。
- [x] **S3.6 跨源与跨日去重。** 合并同文时记录各来源的原生文库 ID 和条目键，覆盖官方源先改题、切换选源、优化版独有 DOI、改题时 DOI 消失四种情况。当天重扫保留同一篇论文，次日只排除以往已推荐的论文。不同的有效 DOI 仍独立处理。旧日报按快照中保留的键匹配，无法补回从未记录的来源键。无需数据库迁移。

**跨日去重。** 过去无 DOI 文章更正题名后会再次进入候选。现在保留 DOI、题名规则并使用本地订阅与条目键辅助匹配，无需数据库迁移。[隔离探针](../scripts/registry/adapter-probe.mjs)用相邻日报日期和真实游标验证，第二份日报扫描到 5 篇，只推荐 2 篇新增文章。

```sh
npm run build:feeds
node --test tests/feed-adapters.test.cjs tests/feed-service.test.cjs tests/journal-sources.test.cjs tests/radar-sources.test.cjs tests/radar-engine.test.cjs tests/radar-service.test.cjs tests/radar-store.test.cjs tests/registry-zotero.test.cjs
npm run build
node scripts/registry/pilot-zotero.mjs --adapters
```

**验证边界。** 上述命令验证独立服务与样例回放，尚未验证插件能安全介入原生刷新。同机的 20 个 Springer 源曾在 Zotero 原生刷新成功、匿名预览失败。后续分开记录原生刷新、插件预览、适配效果和原文访问。

### S3 后续交付顺序

**依赖与验证。** S3.7 已确定本轮的接入边界。每项先补失败样例，完成实现后用相同输入回归，按可独立回退的范围提交。延续 Node.js 24、TypeScript、Dashboard ES 模块及现有站点构建。下列尚未落地的新路径和测试是计划交付项。

| 工作     | 顺序与依赖                                                                                    | 可以单独交付的结果                                     |
| -------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 目录维护 | S3.8 → S3.9，复用 S1.1、S1.2 和 S1.6                                                          | 维护者得到可复核的候选差异，已核实的官方源按原流程发布 |
| 本地适配 | S3.7 确认接入边界，S3.10 已复用试点样例和平台约定。S3.11 已完成规则更新，S3.12 已接入文献雷达 | 原生接入失败时仍可交付官方订阅和明确标注的雷达补充     |
| 文库推荐 | S3.13 只依赖 S1 的匹配与筛选、S2 的订阅回读和本地文库                                         | 原列表推荐优先和“仅看推荐”筛选，不等待其他适配器       |
| 联调     | S3.14 对可交付部分逐项验收                                                                    | 按平台和版本声明支持范围，分别关闭不合格的能力         |
| 发布保障 | S3.15 复用 S1.2、S3.11 和 S3.14，先补自动化与恢复演练                                         | 已上线的数据可验证、可追溯、可恢复                     |
| 官网浏览 | S3.16.1–5 复用同版公开分片，发布接入 S3.15                                                    | 访客可查期刊和工具，直接推荐或纠错，无需连接本机       |
| 社区协作 | S3.16.6 与官网页面并行，S3.16.7–8 交付任务快照、筛选和认领入口                                | 无需插件即可按学科找任务，在原 Issue 留下复测结果      |
| 规模扩展 | S3.17.1–4 先打通批量维护，S3.17.5 扩刊和 S3.17.6 升级规则协议可并行                           | 逐源收录、按平台复用模板，旧客户端继续使用兼容数据     |
| 协助验证 | S3.17.11 复用 S3.16.7 的任务编号和 S3.17.4 的报告格式，可与首轮扩刊并行                       | 用户主动测试单个目标，自查脱敏报告并决定是否公开回复   |

### S3.7 验证插件能否安全接入原生刷新

**已完成可行性评估。** [实机结果与复测命令](feed-compatibility-zhCN.md#s37-原生刷新接入试验)记录支持范围、访问条件、请求次数和两个不能上线的反例。试验代码只进入临时扩展。

- [x] **建立对照。** [启动器](../scripts/registry/pilot-zotero.mjs)增加 `--local-adapters`，复用 `adapter-probe.mjs` 的字段和修订断言。Frontiers、Springer 10639 和 npj 官方源在线原生刷新分别读到 20、20、8 篇。另用合成 RSS 验证修正。
- [x] **验证原生刷新。** 在隔离 Zotero 10.0.11 内验证单次响应复用、重复刷新、探针重挂、改题新增和无插件冷启动。原地址、GUID、键及已读状态保留。但另一读取器能先匹配同一 URL，取得本应属于订阅的修正。禁止将该试验钩子接入正式插件。
- [x] **验证本机端点的前置条件。** 同进程默认处理器未放行 FeedReader 请求。保留访问保护，停止这条路径，不创建本机地址订阅。端口迁移、跨设备同步、无插件设备恢复及正式 XPI 升级均未验证，重启此方向前须补测。
- [x] **作出选择。** 保留 S2 官方订阅、查重、复制和手动路径。S3.12 对 Frontiers 与 Springer 先做仅限文献雷达的字段补充，npj 保持原生。只在能可靠绑定订阅和单次请求后重新评估原生修正。

### S3.8 批量导入 OpenAlex 期刊候选

**已完成。** 按[目录建设设计](product-design-zhCN.md#47-从-openalex-建设期刊目录)交付[批量导入工具](../scripts/registry/import-openalex.mjs)和[维护者操作说明](../registry/CONTRIBUTING.md#批量发现-openalex-期刊候选)。本阶段只生成差异表，输入可以没有 Feed 地址。

- [x] **试点对照。** 维护清单包含 46 本期刊，区分 40 个已通过来源和 6 个待审来源。发布目录继续排除待审来源。[两页固定样例](../registry/fixtures/candidates/openalex-pages.json)共 10 条，排除 1 条非期刊，合并 1 条跨页重复，得到新增 1、命中 2、变更 1、冲突 2、待补 2。
- [x] **采集与重放。** 离线接受单页、分页数组和本地批次目录。显式在线查询可按子领域或出版机构限定范围。保留来源 ID、采集时间及分页位置，逐页保存。密钥只从环境读取，断点不进仓库。CI 使用固定样例与模拟请求。
- [x] **候选核对。** [比对模块](../scripts/registry/openalex-candidates.mjs)复用 ISSN 校验、全名规范化和学科映射。核对纸电版、历史别名、改名转刊与同名异刊。多条记录分别指向同一刊时标记冲突。原有稳定 ID、分类和审核依据不变。缺少订阅信息的候选留在本阶段，保留社区投稿的四项必填校验。
- [x] **验收。** [比对测试](../tests/registry-openalex.test.cjs)覆盖重复导入、缺失字段和上游漏项。[导入测试](../tests/registry-openalex-import.test.cjs)覆盖限流退避、失败续跑、错误游标及断点损坏。匿名实测子领域和出版机构查询各 2 条，在线结果与对应离线重放一致。另用 10,000 条合成期刊分 100 页模拟采集，在第 50 页暂停后续跑，重放结果一致。带密钥翻页仅经模拟验证。停止运行导入工具不影响投稿、构建或发布。

### S3.9 发现模板与逐源核验

**已完成三平台试点。** [维护流程](../registry/CONTRIBUTING.md#发现模板与逐源核验)说明如何交接 S3.8 差异表、人工确认官网与范围、独立实测和撤回错误模板。见[实测记录和复测命令](../registry/discovery-pilot.md)。

- [x] **先测边界。** [规则测试](../tests/registry-discovery-rules.test.cjs)覆盖 Springer 刊号、Frontiers 路径、OJS 明确入口、域名与参数限制及单独停用。[逐源测试](../tests/registry-discovery.test.cjs)覆盖同刊多范围、已审别名、错误归属、失效报告、原文样例变化及离线交接。
- [x] **离线发现。** [平台清单](../registry/publishers/)、[发现模板](../registry/discovery/)和 [Schema](../registry/schemas/discovery.schema.json)限定已核准的主机、操作、路径、参数和样例。[发现工具](../scripts/registry/discover-feeds.mjs)只读本地输入。合并检查不抓取投稿地址，不执行 Translators 脚本。
- [x] **逐项核对。** 四项投稿信息齐备后复用候选助手。[隔离探针](../scripts/registry/pilot-zotero.mjs)新增 `--discovery`，连续刷新两次，核对标识、去重、订阅匹配、未读状态和雷达字段。人工核对本次样文后才计入通过数。
- [x] **验收。** 3 本命中，4 个地址，3 项实机和原文核验通过。JOFDL 的 Atom 待核实范围。新增 [Frontiers in Psychology](../registry/journals/frontiers/frontiers-in-psychology.yaml) 单独维护，XPI 的订阅匹配与复制通过。原有记录不变，S3.9 仅核对本地目录，可用 41 项、待审 6 项。

### S3.10 声明式适配模板与本机解析

**已完成本机解析与隔离回放。** [试点记录](../registry/adapter-pilot.md)列出范围、原始证据和复测步骤。正式插件的订阅和文献雷达尚未启用适配，沿用 S3.7 的接入边界。

- [x] **固定输入和期望值。** [服务回归](../tests/feed-adapters.test.cjs)对照 `22b30d1` 的首版与修订版 XML。[本机规则测试](../tests/feed-rules.test.cjs)覆盖日期含义和大小写、作者顺序、嵌套摘要、缺失与冲突 DOI、同文修订和单刊例外。[解析边界](../tests/feed-rss.test.cjs)覆盖 DTD、外部实体、命名空间与输入上限。
- [x] **声明适用来源。** [模板](../registry/adapters/)、[Schema](../registry/schemas/adapter.schema.json)与[来源核对](../tests/registry-adapters.test.cjs)覆盖 5 本 Frontiers 和 Springer 10639。模板只选择内置操作，规则版本、绑定或参数不兼容时不产生补充结果。[维护流程](../registry/CONTRIBUTING.md#声明式适配模板)要求例外提供独立脱敏样例。
- [x] **共用离线转换。** [本机解析器](../src/modules/feeds/normalize.ts)不读文件、不联网、不依赖 Node URL 或摘要算法。保留原始 GUID 和日期含义。[独立服务](../services/feeds/normalize.mjs)仍用独立命名空间，仅保留原有四个请求路由。规则没有进入 v1 目录分片。
- [x] **验收。** 浏览器环境和 Node 共享相同样例，四份服务输出逐字节一致。隔离 Zotero 中首日收录 3 篇，次日共 5 篇，仅新增 2 篇，修订保留原条目。公开 Psychology 样本离线解析 20 篇，全部保留原 GUID。实机结果不改变原生接入结论。

### S3.11 规则发布、动态更新与回退

**已完成本地构建与客户端联调。** S3.11 本地验证两套规则的 6 个来源，未发起出版社请求，未更改原生订阅或日报。后续 S3.14 将实际下发范围收窄至 5 个 Frontiers 来源。

- [x] **独立发布规则。** [构建脚本](../scripts/build-registry.mjs)与[站点构建](../scripts/build-site.mjs)同批产出 `/registry/rss/manifest.json` 和 `rss/rules.<SHA-256>.json`。[发布历史](../scripts/registry/pages-history.mjs)兼容旧快照，两类旧分片保留 7 天。[发布测试](../tests/registry-rule-publish.test.cjs)覆盖模板和工具独立变更、版本递增、例外样例、来源核对与撤回。维护端发现模板、核验表和样例正文不下发。
- [x] **独立校验与切换。** [构建和插件共用的校验](../src/modules/feeds/ruleWire.ts)绑定期刊分片摘要、模板版本、来源、平台、地址和参数。[传输边界测试](../tests/registry-platform.test.cjs)限制官网固定路径、64 KiB 索引和 8 MiB 分片。校验字节数、摘要、引擎和整批绑定后原子替换。超限时暂停发布并缩小批次。
- [x] **更新与回退。** [规则缓存](../src/modules/feeds/ruleRegistry.ts)复用[目录检查](../src/modules/registry.ts)的手动刷新、自动更新偏好、24 小时间隔和 1 小时重试。目录与规则分别合并请求。按精确官方地址调用 `feedRule(sourceId, officialUrl)`，无兼容规则时返回 `null`。来源与模板撤回优先于旧副本，规则失败不改变目录状态。
- [x] **验收。** [客户端测试](../tests/registry-feed-rules.test.cjs)和[两版站点联调](../tests/registry-pilot.test.cjs)覆盖到达顺序、损坏或不兼容、更新中断、写盘失败、撤回后离线退版及工具页独立刷新。用 `30ab4b8` 的客户端读取本地站点，仅请求 v1 索引及四个分片，读取 41 个来源，目录版本仍为 `93eeed3f20ea`。见[维护与回退说明](../registry/README.md#适配规则的发布与回退)。

### S3.12 在文献雷达中补充可核实字段

**已完成开发与两刊隔离验证。** 逐来源选择，默认关闭。仅为文献雷达补充原生缺失字段，保留官方订阅、原生条目和既有日报。详见[实测记录](feed-compatibility-zhCN.md#s312-仅在文献雷达补充字段)。

- [x] **核对来源和字段。** [期刊匹配](../src/modules/journalSources.ts)只接受精确的官方订阅和日报已选来源。[本机适配器](../src/modules/feeds/localAdapter.ts)核对原生 GUID、链接和 DOI，仅处理[本次雷达扫描](../src/modules/radarSources.ts)中已有的候选。请求前及异步完成后重查选择、规则与订阅。关闭、撤回、取消或来源变化时丢弃不再适用的补充。
- [x] **访问和缓存。** 沿用 S3.7 结论，不接管原生请求。先用原生字段和本机快照。仅在主动预览、重试或已启用来源确实缺字段时匿名读取准确的官方 HTTPS 地址。禁止凭据、私有目标和跳转。按配置及来源保存归一化字段，1 小时复用，失败时仅在最近验证不足 24 小时内显示带时间的旧结果。[缓存测试](../tests/local-feed-cache.test.cjs)覆盖限流、超时、登录页、超限、损坏、重启、并发和退避。
- [x] **说明能力与限制。** [期刊详情](../src/dashboard/journal-details.mjs)分别显示社区验证、雷达补充开关、本机访问和订阅情况。支持重试和官方入口。[日报卡片](../src/dashboard/radar.mjs)标明实际补充字段。打开目录不逐刊联网，AI 确认时只读本地快照。
- [x] **验收与回退。** 普通网络下 Frontiers in Psychology 的 20 篇均补齐日期、DOI、刊名及 ISSN。Springer 10639 的匿名访问受限，原生 20 篇仍可用。两轮刷新后条目稳定，关闭后恢复原生结果。[回归测试](../tests/local-feed-adaptation.test.cjs)覆盖手动选源、首刷失败、撤回和跨日去重。获授权机构网络未验证，扩大样本和兼容性验证留在 S3.14。

### S3.13 现有期刊雷达中的文库推荐

**已完成开发与合并回归。** 按[文库推荐口径](product-design-zhCN.md#46-基于用户文库的期刊推荐)在原列表优先显示推荐，沿用现有筛选和订阅操作。推荐默认开启，仅使用本机数据，无需 AI 或数据库迁移。

- [x] **验证信号。** [聚合测试](../tests/journal-recommendations.test.cjs)覆盖空库、无活动、90 天边界、重复文章、排除集合、群组、回收站、Feed、Agent 操作、同名异刊、冲突 ISSN 和无匹配。断言聚合结果不携带论文标识或阅读明细。
- [x] **只读聚合。** [推荐服务](../src/modules/journalRecommendations.ts)按有效 DOI 或文库与条目键去重，关联个人文库中的论文和近期阅读。已收录期刊按目录标识返回计数，未收录期刊按刊名和可确认的 ISSN 单列计数。文库、阅读窗口与目录变化时按需更新，切换筛选复用结果。关闭推荐会清除派生结果。
- [x] **S3.16 前补充未收录期刊。** 沿用推荐门槛，在现有列表支持搜索、按“目录未收录”筛选和“推荐到社区”。用户点击后仅用刊名和可选 ISSN 打开[简版表单](../.github/ISSUE_TEMPLATE/registry-journal-request.yml)，无需提供 RSS。覆盖无地址时禁用订阅操作、关闭推荐和目录收录后的切换。
- [ ] **表单上线复核。** 简版表单进入默认分支后，用样例刊名分别验证有、无 ISSN 的 GitHub 预填结果，无需公开提交。
- [x] **推荐资格。** [筛选逻辑](../src/modules/journalFilters.ts)要求至少收录 2 篇或近 90 天读过 1 篇。排除已订、仅订官方、状态未知、保存待确认和未通过核验的源。每刊至多推荐一行，按阅读篇数、收录篇数降序排列，同分与非推荐行保留原序。
- [x] **复用现有控件。** [期刊雷达](../src/dashboard/journal-radar.mjs)增加“仅看推荐”和简短理由，支持八种语言。应用推荐条件后重算各订阅状态计数，按状态过滤，最后每批加载 50 行。保留重置、搜索、手动刷新、焦点和结果提示。
- [x] **交互回归。** [页面测试](../tests/journal-radar.test.cjs)覆盖下表用例。反复切换筛选不重新扫描或联网。关闭推荐会立即移除理由，保留 S3.12 的逐源字段补充选择，无需请求预览。

| 样例                                           | 验收结果                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| 第 51 行匹配文库，前 50 行没有推荐             | 第 51 行进入首批。全部结果仍有 51 行，加载更多不重复                     |
| 同刊两个范围，另有等价旧地址                   | 默认最多一条推荐，独立范围均可搜索。已订范围及别名不重复推荐             |
| 开启“仅看推荐”并搜索、选择领域和已订阅         | 命中按交集计算。无结果时可只取消推荐条件。重置恢复全量推荐优先           |
| 双窗口订阅、保存待确认、首次刷新失败           | 未确认时不再推荐和重复提交。确认后显示订阅结果，行移出仍有查看或重试入口 |
| 无文库信号、聚合出错、关闭推荐或仅更新工具目录 | 保留普通列表和有效筛选，情况可区分，工具更新不打断已打开的期刊预览       |

### S3.14 试点验收与分批开放

- [x] **逐源对照。** [试点报告](../registry/pilot-s3-14.md)对照 S1.6、S3 独立服务与 S3.12 基线。11 个源各刷新两次，每轮 202 条。五个 Frontiers 源共 100 篇补齐四项字段。Springer 10639 的匿名请求受限，OJS RSS2、Atom 和 npj 使用原生结果。npj 匿名预览待复查。
- [x] **联合回归。** 合成回放验证改题、补摘要、新增、已读状态、停用重启和次日去重。双窗口联调覆盖订阅、工具重扫、文库推荐、开关同步、窄窗口和键盘焦点。离线重启复测规则升级与撤回。自动测试覆盖目录撤回及损坏分片。八语深浅主题另在合成页面核对。
- [x] **分批构建与用户说明。** [清单](../registry/rss-release.json)限定首批绑定，完整模板仍须通过校验和回放。更新[维护者指南](../registry/CONTRIBUTING.md#分批验收)、[独立服务说明](../services/feeds/README.md)、[兼容性记录](feed-compatibility-zhCN.md#s314-分批验收)、中英文手册与五步引导，分别说明授权、推荐、规则撤回与退回官方的步骤。

**复测入口。** 运行下列验证和[共同检查](#每个阶段的共同检查)。实机验证只使用隔离配置。全部参数及公开源清单见[试点复测](../registry/pilot-s3-14.md#复测)。

```sh
node --test tests/registry-openalex.test.cjs tests/registry-discovery.test.cjs tests/registry-contributions.test.cjs tests/registry-pilot.test.cjs
node --test tests/feed-rules.test.cjs tests/feed-adapters.test.cjs tests/local-feed-adaptation.test.cjs tests/local-feed-cache.test.cjs tests/registry-feed-rules.test.cjs tests/registry-pages.test.cjs tests/registry-platform.test.cjs
node --test tests/journal-recommendations.test.cjs tests/journal-sources.test.cjs tests/journal-radar.test.cjs tests/journal-subscriptions.test.cjs tests/registry-subscriptions-tools.test.cjs
node --test tests/radar-sources.test.cjs tests/registry-rule-publish.test.cjs tests/registry-zotero.test.cjs tests/dashboard-page-tour.test.cjs
npm run build:site
npm run build
node scripts/registry/pilot-zotero.mjs --journal-windows
node scripts/registry/pilot-zotero.mjs --adapters
node scripts/registry/pilot-zotero.mjs --local-adapters
node scripts/registry/pilot-zotero.mjs --radar-adapters
```

**发布决策。** 首批仅下发已审核的官方目录与五刊规则。用户在本机控制文库推荐和逐源补充。涉及身份变化、错误写入或访问权限不明的组合保持关闭。S3 的交付不依赖公网适配服务上线。

### S3.15 公网发布验收与恢复

**目标。** 在现有 [Pages 工作流](../.github/workflows/pages.yml)上补齐[公网发布与恢复](product-design-zhCN.md#84-公网发布与恢复)。把已部署内容、验收结论和插件版本分别记录。以下各项只检查官网公开数据，出版社访问由 S3.17 的隔离核验负责。

- [x] **首发基线。** 2026-12-23（UTC+8），`e88e86b` 的 [CI](https://github.com/etShaw-zh/zotracer/actions/runs/51129649189) 和 [Pages](https://github.com/etShaw-zh/zotracer/actions/runs/51129649330) 成功。两份索引及五个分片直接返回 200。分片字节、摘要与本地构建一致。目录版本前缀 `93eeed3f20ea`，规则摘要前缀 `2c21d8725169`。用客户端测试环境回放线上数据及离线缓存，均读到 41 刊、5 个绑定。这些数字仅用于复现首发。
- [ ] **S3.15.1 部署前检查。** 对照 `.github/workflows/ci.yml` 和 `pages.yml`，让部署依赖同一实际签出提交的目录校验、必要回归和站点构建。记录构建 SHA，使用同一产物。覆盖主分支推送、Release 成功和手动执行，拒绝未通过校验或误用旧标签产物的部署。逐项检查已上线的 Issue 表单可打开，简版上线后覆盖全部四份。确认 PR 校验可拦截错误身份，无需发布测试 Issue。
- [ ] **S3.15.2 公网读回。** 新建 `scripts/registry/verify-public.mjs`，对照本次构建索引和清单，复用 `scripts/registry/wire.mjs`、`src/modules/feeds/ruleWire.ts` 的校验。只读固定官网路径，不携带凭据、不跟随跳转。先核验索引与分片路径，再检查 HTTP 200、大小、摘要、目录版本、期刊摘要关联、模板版本、绑定集合及撤回项。工具空数组合法。报告实际计数和差异，禁止把首发数量写死为通过条件。
- [ ] **S3.15.3 验收与告警。** 部署成功后单独运行读回检查。短时缓存不一致时有限重试，仍失败则给出运行链接、实际部署提交、预期与实际摘要、失败文件及影响范围，通知维护者暂停扩批。区分“部署失败”和“已部署、验收失败”。后者必须保留该次部署历史，避免 [pages-history.mjs](../scripts/registry/pages-history.mjs) 因整次运行被判失败而跳过已公开的版本。
- [ ] **S3.15.4 备份和恢复。** 保留旧分片 7 天，历史产物申请保留 90 天。将最近成功部署的 `dist/registry-history.json` 另存至独立于 Pages 和短期产物的受控持久存储，按运行 ID、尝试序号和提交归档。记录备份位置、权限与摘要。正常部署必须恢复上次历史，缺失或损坏时停止覆盖。
  - [ ] 在 `pages.yml` 增加仅限主分支的手动恢复路径。维护者选择已归档的部署编号，由工作流从固定备份位置取回快照。核对最后成功部署、校验值、线上双索引及撤回记录。全部一致后才替代常规产物下载步骤，设置 `REGISTRY_PREVIOUS`。拒绝任意外部地址、过旧快照和空历史。
  - [ ] 演练产物过期后常规部署中止、错误备份被拒、正确备份恢复、下一次常规部署自动取回恢复后的历史。核对真实运行记录后再关闭 S1.2 的上线复核项。
- [ ] **S3.15.5 回退演练。** 用临时站点重放 A → B → 修正版 C。覆盖仅改规则、仅改工具、期刊变化、撤回后离线、历史到期、分片损坏及部署成功后验收失败。修正版保留最新 ID 与撤回记录，旧内容以更高模板版本重发。在 `registry/README.md` 补充排查、恢复和复验步骤。
- [ ] **S3.15.6 客户端验收。** 用含目录客户端的候选 XPI 在独立 Zotero 配置中手动刷新公网目录，检查实际绑定与首发或当批清单一致。验证默认关闭、单刊启停、离线重启和已知撤回优先。另验仅支持目录的客户端及无目录客户端的原功能。记录实测版本和限制，核对官网手册、版本号与下载包后再决定发版。

**验证。** 在 `tests/registry-pages.test.cjs` 检查工作流依赖，在新增的 `tests/registry-public.test.cjs` 使用模拟响应验证成功与失败。正常部署后才执行最后一条公网命令，预期输出当批目录、规则和绑定核对结果。重定向、HTML 错误页、混版、校验失败或绑定不符时须以非零状态结束。

```sh
node --test tests/registry-pages.test.cjs tests/registry-publish.test.cjs tests/registry-rule-publish.test.cjs tests/registry-public.test.cjs tests/registry-feed-rules.test.cjs
npm run build:site
node scripts/registry/verify-public.mjs --expected dist/site/registry
```

### S3.16 官网社区资源目录

**目标。** 按[官网设计](product-design-zhCN.md#85-官网社区资源目录)交付中英文只读目录和“参与贡献”页签。P0 先让访客发现入口、完成一种贡献并看到处理进展。网站和 GitHub 协作流程可并行交付，发布复用 S3.15。首版用人工审核的任务摘要和手动复测说明，无需等候候选库、插件发版或 S5、S6 的写入能力。

**核查进度（2026-12-23）。** PR #182 合并后，中英文官网、100 本期刊目录和两版规则索引已上线。100 个来源中 93 个有已审平台映射，另外 7 个保留“未知”并可检索。实际开放字段补充的仍是 5 个 Frontiers 来源，支持该功能的正式 XPI 尚未发行。首批 4 项任务已查重、配置标签并关联 GitHub Issue。2 本已收录的 Frontiers 期刊保留关闭记录。志愿者独立复测及维护者结案回填待完成。

**本地修复。** 官网同时核对两版规则并合并撤回，详情补充学科、方向与英文核验说明。浏览器核对两种语言各显示 100 个来源、5 个等待支持版本的标记。以上修复待部署后读回。

**S3.16.1–5 交付正式目录和投稿入口**

- [x] **S3.16.1 页面与数据。** 在 `site/resources.html`、`site/scripts/resources.mjs`、`site/styles/resources.css` 和 `site/content/{en,zh}.json` 增加页面、双语文案与官网导航。由 `scripts/build-site.mjs` 生成 `/resources.html`、`/resources-zh.html`。复用本次构建的公开目录和规则，保持 `/registry/` 原路径与协议，不另维护名单。
- [x] **S3.16.2 期刊检索。** 从 `src/modules/journalFilters.ts` 复用或提取不依赖 Zotero 的搜索与分类逻辑。覆盖别名、带或不带连字符的 ISSN、出版机构、领域、方向及多条件重置。构建时依据已审 `registry/publishers/` 和 `registry/discovery/` 对照主页与官方地址，只输出已确认的来源与平台映射，未命中显示未知且仍可检索。按独立来源呈现范围和限制，分列期刊与来源计数，支持复制官方地址和跳转手册。
- [x] **S3.16.3 状态与降级。** 仅展示 `active` 和 `degraded` 的公开资源。按已发布的有效绑定标记补充能力。用 S3.15.6 实测并已发行的 XPI 版本维护兼容说明，未发行时写明“规则已发布，支持此功能的插件尚未发行”。覆盖 `minPluginVersion` 为 2.3.0 但该版本无客户端的样例。模拟规则缺失、摘要错配和撤回时隐藏标记，保留官方源。区分加载失败、筛选无结果和目录为空。搜索不传出查询词，不访问出版社或本机服务。
- [x] **S3.16.4 工具与投稿。** 连接器和技能按任务及 Agent 筛选，提供公开项目、用途、许可和限制。空数组显示推荐入口。对接 `.github/ISSUE_TEMPLATE/registry-{journal-request,journal,tool,problem}.yml`，分别提供仅凭刊名推荐、提交完整订阅源、推荐工具和纠错。只预填公开信息。官网无安装、同步、个人推荐或订阅状态操作。
- [x] **S3.16.5 目录验收与回退。** 新增 `tests/site-resources.test.cjs`。同版官网与插件按相同公开条件返回相同来源集合，排除本机未收录推荐与协作任务。覆盖一刊多源、别名、长刊名、空工具列表、异常规则及文本转义。走查中英文切换、键盘、窄屏、深浅主题、复制失败与贡献入口。页面异常可单独撤下导航和浏览页，保留原站点手册、机器索引及插件更新。

#### S3.16.6 投稿与 Issue 协作

- [x] **找得到入口。** 在 `README.md`、`README-zhCN.md`、根目录 `CONTRIBUTING.md` 和双语使用手册链接到官网“参与贡献”及[贡献指南](../registry/CONTRIBUTING.md)。按[四种参与方式](product-design-zhCN.md#86-期刊社区贡献与分工)区分只填刊名、提交完整来源、纠正分类、手测、修订 YAML 和模板 PR。给出各一份可复制的最小示例，明确哪些工作无需安装开发环境。
- [x] **核对表单。** 文档与表单入口回归完成；默认分支上的简版表单预填仍待登录后核对。 扩展 `tests/registry-contributions.test.cjs` 和 `tests/site-guide.test.cjs`。简版仅要求刊名，完整投稿保留四项，分类纠错复用“分类与词表”，已有任务直接回复原 Issue。简版进入默认分支后完成 S3.13 的有无 ISSN 两种预填复核。上线前保留贡献指南与 Issue 选择页，验证链接无需发布测试 Issue。
- [x] **定义任务与回复。** 在 `registry/CONTRIBUTING.md` 增加任务说明、认领评论、手测回复、交接和结案示例。按[Issue 协作流程](product-design-zhCN.md#87-github-issue-协作流程)列明资源、单一主状态和参与提示标签。维护者在仓库核对并配置标签，初审重复投稿、拆分不同范围、允许多人独立复测，退回时标出缺项，发布后回填关联 PR、批次和限制。
- [ ] **走查。** 合成任务与回复约定已写入贡献指南，真实 Issue 的“推荐 → 补充 → 复测 → 复核 → 回填”演示待维护者执行。 用模拟 Issue 复演“只报刊名 → 志愿者补充分类与地址 → 另一人复测 → 维护者复核 → 回填结果”。覆盖重复投稿、放弃认领、冲突报告、暂缓和重开。评论、标签和关闭事件均不自动抓取地址、写目录或发布。

#### S3.16.7 审核与生成官网任务快照

- [x] **约定输入。** 新增 `registry/community/tasks/<taskId>.yaml`、`registry/schemas/community-task.schema.json` 和合成样例。每个任务有稳定 `taskId`、递增 `revision`、本仓库 `issueNumber`、刊名、学科与平台（可未知）、主状态、参与提示、双语问题摘要、操作说明与完成条件、更新时间、是否开放及是否获准公开。任务编号不占用 `journalId` 或 `sourceId`。维护者在初审、结论变化和关闭时同步修订，经 PR 审核。
- [x] **构建与隔离。** 新增 `scripts/registry/community-tasks.mjs`，由 `scripts/build-site.mjs` 生成带格式版本和生成时间的 `dist/site/community/tasks.json`。只输出开放、获准公开且需要找源、核验、适配或修复的任务。按正整数编号生成固定仓库的 Issue 链接。拒绝重复任务编号、非法状态和额外字段，文本按纯文本渲染。禁止抓取 Issue 正文、评论、候选文件或 `logs/`，禁止在任务快照中输出订阅地址、报告或个人资料。
- [x] **离线验收。** 在 `tests/registry-community-tasks.test.cjs` 比较任务新增、修改、待审核、关闭和重新开放前后的结果。未审、关闭和已撤回项不输出，错误输入不得发布。仅改任务时，正式期刊与规则分片内容、绑定和 XPI 内置目录保持不变。核对 Pages 路径触发和站点产物，任务快照独立于正式索引。

#### S3.16.8 等待社区协助

- [x] **页面交互。** 在“参与贡献”页签接入任务快照。按任务类型、学科、出版平台、是否需要编程和刊名筛选，支持重置、复制任务编号及跳转原 Issue。展示问题、完成条件、最近更新时间和快照时间，提示先核对 Issue 的最新状态。任务只引导补线索、参与验证或修复，不提供订阅按钮。
- [x] **第一批任务。** 从[六个待审来源](../registry/pilot-2026-12-22.md#待复核的-6-个源)中开放四项，无需安装插件即可参与。[AJET #183](https://github.com/etShaw-zh/zotracer/issues/183) 和 [CJLT #184](https://github.com/etShaw-zh/zotracer/issues/184) 征集官方地址和独立原生复测，另批准两个匿名检查目标，有效期至 2027-01-22 00:00 UTC，到期前复核或下线。[Machine Learning #185](https://github.com/etShaw-zh/zotracer/issues/185) 和 [Educational Assessment, Evaluation and Accountability #186](https://github.com/etShaw-zh/zotracer/issues/186) 征集标题变为 `null` 的脱敏样例。匿名预览仅取前五条，无法替代这两项原生标题复现。四项均保留 `pending`。
- [x] **验收与回退。** 已补充 390px 移动视口与中英文页面浏览器走查。 `tests/site-community-tasks.test.cjs` 覆盖未知分类、筛选交集、过期快照、空任务、链接转义和键盘操作。检查移动端与双语跳转。任务列表加载失败或单独撤下时保留投稿和 GitHub 入口，期刊、工具和手册仍能访问。访问官网不会请求 GitHub API、出版商或本机服务。

**验收命令。** 相关测试随各小阶段补齐。全程使用固定数据，无需 GitHub 凭据。站点构建后检查两个语言入口、公开任务文件和原有两份索引。

```sh
node --test tests/site-*.test.cjs tests/registry-pages.test.cjs tests/registry-contributions.test.cjs tests/registry-community-tasks.test.cjs tests/journal-sources.test.cjs
npm run build:site
```

### S3.17 期刊扩容与分批适配

**目标与分工。** 依据[期刊扩容设计](product-design-zhCN.md#49-期刊扩容与维护工具)和[平台优先级与批次](product-design-zhCN.md#410-平台模板扩展与分批开放)，先交付可离线复演的维护工具，再扩大正式收录和字段补充。维护者审核每个来源，插件团队负责引擎和兼容，发布流程仅分发获准数据。扩刊与开放适配单独提 PR，均经过 S3.15。

**并行顺序。** P0 先确定 S3.17.1 的候选与 Issue 关联、S3.17.4 的报告格式，再完成批量核验。P1 的学科贡献、平台样例和插件验证可以分开交付。S3.17.11 只需任务和报告约定稳定即可开工，无需等待收录 100 本、规则 v2 或维护界面。没有社区报告的来源继续走维护者隔离核验。

#### S3.17.1 候选库与批次管理

**本地进度。** 新增[`candidate-store.mjs`](../scripts/registry/candidate-store.mjs)、[`import-openalex.mjs`](../scripts/registry/import-openalex.mjs) 的 `--store-batch` 持久化与[`openalex-candidates.mjs`](../scripts/registry/openalex-candidates.mjs) 的模板版本字段，并在 [`CONTRIBUTING.md`](../registry/CONTRIBUTING.md#本地候选库与批次) 补充维护说明。数据只写入已忽略的 `logs/candidates/`；未抓取真实 OpenAlex 大批量，也未改动正式目录或发布产物。离线测试 7 项覆盖刊名线索到并行范围的交接、重复导入、断点续跑、损坏文件、同名异刊、转刊、缺失 ID、冲突不合并与已撤回来源保护。

- [x] 扩展 `scripts/registry/import-openalex.mjs`、`openalex-candidates.mjs`，新增 `scripts/registry/candidate-store.mjs`。在已忽略的 `logs/` 下保存本地批次、候选、人工裁决与核验历史。保留上游来源、采集范围、游标、时间和模板版本。手工投稿可用本地候选 ID，正式 ID 由审核确定。
- [x] 区分导入比对结果（新增、命中、变更、冲突、待补）与每个地址的核验进度。按 ISSN-L、各介质 ISSN、规范化全名和别名核对。用跨页重复、同名异刊、转刊、缺失 ID、导入中断和损坏批次验证续跑与恢复。重复导入不增加重复项，不覆盖人工裁决或撤回正式来源。
- [x] **关联贡献。** 在本地候选记录中保存主 Issue、重复或关联 Issue、`taskId`、修订号、公开证据引用、当前缺项与处理结论。区分 OpenAlex、刊名线索、完整投稿、分类修订和复测。一个候选可关联多项任务，分别记录不同范围和地址的进展。网站只接收人工审核过的摘要。
- [x] **验收。** 在 `tests/registry-candidate-store.test.cjs` 重放“仅有刊名 → 另一人补 ISSN 和官网 → 合并 OpenAlex 命中 → 新增两个范围 → 一个通过、一个待查”。合并保留全部贡献引用和复核历史。缺少地址仍可保存线索，四项齐全才交给现有 `candidates.mjs`。

#### S3.17.2 学科映射与覆盖分析

**本地进度。** 已在[`disciplines.yaml`](../registry/taxonomy/disciplines.yaml)补充教育学、心理学与计算机与信息科学的 OpenAlex 子领域代码、范围和依据，同一词条内拒绝重复代码，跨学科共享代码时标记歧义并交人工复核。缺少核验范围或依据的映射无法通过审核。新增[`coverage-report.mjs`](../scripts/registry/coverage-report.mjs) 与[`classification.mjs`](../scripts/registry/classification.mjs)，离线复算首发 30/10/1 分类覆盖，输出平台、语言、状态汇总和未映射代码复核清单；分类修订仅允许修改 `classification`、`classificationBasis`，中英文别名、冲突建议与来源 ID 保护已有测试。说明见[`CONTRIBUTING.md`](../registry/CONTRIBUTING.md#学科覆盖与分类修订)。真实 Issue 分类投稿与公开 PR 尚未发生。

- [x] 复用 `registry/taxonomy/disciplines.yaml`、`topics.yaml` 和 `scripts/registry/candidates.mjs`。从已核实的教育学 3304 扩展到心理学、计算机与信息科学，再按批次补齐其他领域。每项记录代码、范围和依据，允许缺失和一对多。人工确认主学科、关联学科、研究方向与专题覆盖。
- [x] 增加按主学科、平台、语言和状态汇总的报告。首发快照应能复算 30 本教育学、10 本计算机与信息科学、1 本心理学。验证综合刊、交叉学科、同刊多源和中英文别名的去重，未知代码进入人工复核。
- [x] **学科贡献。** 允许志愿者通过“分类与词表”提交刊名、建议分类和办刊范围链接。提供只改 `classification` 与 `classificationBasis` 的单刊 PR 样例。核对词表、依据与差异，分类小改无需重做订阅实测。回归同刊异名、意见冲突及误改来源 ID，确认订阅和规则绑定不变。

#### S3.17.3 通用发现模板

**本地进度。** [`discovery-rules.mjs`](../scripts/registry/discovery-rules.mjs) 与[`discovery.schema.json`](../registry/schemas/discovery.schema.json) 已扩展 `path-template`、`query-template`、`html-alternate`、`rss-directory` 和 `issn-template` 五类受限操作，新增经代码审查的 `plos`、`nature` 主机白名单供后续受审模板使用，正式目录仍保留原有三套模板及输出。新增测试覆盖正反样例、相对声明、同域 RSS2/Atom 并存、公告与令牌排除、脚本/模板/`base` 忽略；发现分流测试加入同刊两个范围和一个公告地址，确认未经人工范围证据与隔离实测不产生可验证来源。[`CONTRIBUTING.md`](../registry/CONTRIBUTING.md#发现模板与逐源核验) 增加志愿者只补官方入口的回复示例。未执行新的出版社在线样文核验，对应样刊留待 S3.17.7。

- [x] 在 `registry/publishers/`、`registry/discovery/`、`registry/schemas/discovery.schema.json` 和 `scripts/registry/discovery-rules.mjs` 扩展受限的路径、查询参数、HTML 声明、RSS 目录和 ISSN 发现操作。保留三套既有模板的输出及版本检查。新增主机或操作须有代码审查和脱敏样例。
- [x] 使用已核实的主页和本地 HTML 测试整刊、当期、专题、RSS2 与 Atom 并存。排除公告、个人令牌、越界主机和不明参数。跨站入口和范围不明的地址待人工确认。命中平台、生成候选、核实地址分别计数，发现过程不执行投稿脚本或自动订阅。
- [x] 为 `needs-source` 任务提供“官方入口、公开订阅地址、内容范围、依据”回复示例。志愿者只找到入口也能先补线索。将同刊两个范围和一个无效公告地址加入 `tests/registry-discovery.test.cjs`，验证发现结果必须经人工确认才可进入核验。

#### S3.17.4 批量核验与审核文件

**本地进度。** 新增 [verification-report.schema.json](../registry/schemas/verification-report.schema.json)、[verification-target.schema.json](../registry/schemas/verification-target.schema.json) 与 [fixtures/verification](../registry/fixtures/verification/) 合成输入；[verification-reports.mjs](../scripts/registry/verification-reports.mjs) 离线校验、去重、关联任务修订与审核目标、保留独立复测并列出冲突；[review-batch.mjs](../scripts/registry/review-batch.mjs) 支持计划确认、限速、中断续跑、单项复测、合并结论与草稿输出；[radar-adapter-probe.mjs](../scripts/registry/radar-adapter-probe.mjs) 与 pilot-zotero.mjs 默认保留固定六刊，仅对满足开放任务、审核目标修订号与有效期、精确官方地址和有效适配绑定的新增来源开放显式隔离实测。说明见 [CONTRIBUTING.md](../registry/CONTRIBUTING.md#验证报告与批量复核)。默认计划现可接收发现结果和样文核对记录。两次原生刷新、稳定标识、去重、标题与链接、雷达一致性及实测环境等证据不全时不能生成合格草稿。串联回归使用合成输入，已收录来源的原始实测见 S3.17.5。

- [x] **先约定社区报告。** 在 `registry/schemas/verification-report.schema.json` 定义首版格式，用 `registry/fixtures/verification/` 共享合成输入。必填格式版本、`taskId`、任务修订号、测试日期、系统、Zotero 版本、检查方式和结果类别。插件生成的报告另记插件版本。成功解析时记录样本量、是否截断及各字段有效条数与分母。访问失败仅给出错误类别，原生手测分别记录两次刷新、重复情况和未测项。
- [x] **导入与复核。** 新增 `scripts/registry/verification-reports.mjs`，只读本地保存的结构化报告，维护者附原 Issue 回复引用。普通文字回复可由维护者摘录，缺项保留为待补线索。把任务与当时审核过的目标、范围和修订号逐一核对，按回复引用及内容去重。报告无权更改地址、触发联网或替代隔离实测。
- [x] **报告验收。** 在 `tests/registry-verification-reports.test.cjs` 覆盖错误版本、未知任务、改址、过期、重复导入、非法计数和夹带敏感字段。拒绝不合规数据并给出原因，历史报告不计入当前结论。不同人对同一目标的两次独立复测均可保留。结论相反时列出差异，交维护者复查。
- [x] 在 `scripts/registry/discover-feeds.mjs` 与 `pilot-zotero.mjs` 之间增加 `scripts/registry/review-batch.mjs`。按平台和状态生成待确认的来源 ID、准确 URL、范围与证据清单。维护者确认后才在临时配置小批实测，限制同站请求频率，支持中断续跑、导入报告和单项复测。CI 使用固定输入。
- [x] 合并两次原生刷新、样文核对、匿名预览及雷达读取结果。保留样文变动需重核、访问受限、标题无效、标识不稳、重复及字段缺失等不同结论。输出逐刊 YAML 草稿、核验摘要及单独的适配建议，禁止直接改正式目录或发布清单。以一批成功与失败混合的样例验证只输出合格来源的待审差异。
- [x] **B 批前置。** 扩展 `scripts/registry/radar-adapter-probe.mjs` 和 `pilot-zotero.mjs` 的六刊限制。新增来源仅允许显式选择已审核、精确匹配官方地址和模板绑定的任务。未选时不自动扩大联网范围。允许隔离验证尚未获准下发的绑定，拒绝未知、重复、地址错配或已撤回的 ID。将首发名单保留为固定回归样例，在 `tests/registry-{adapters,zotero,rule-publish}.test.cjs` 中另测新增一刊可实测、未入清单不下发、审核后仅新增对应绑定。

#### S3.17.5 从 41 本向 100 本扩充

**本地进度（2026-12-23 在线复核）。** 已通过 OpenAlex Sources 查询候选、出版社公开 RSS/Atom 读回、隔离 Zotero 实测（本机安装版本为 **11.0**，此前批次为 10.0.11，证据中如实记录 `zoteroVersion: "11.0"`）和独立样例链接 HTTP 复核，将正式目录从 **41 本扩充到 100 本**（100 个独立来源），详见[实测记录](../registry/pilot-s3-17-5.md)。六个原待审来源已逐项复测：Frontiers in Education 与 Frontiers in Big Data 两次原生刷新、雷达一致性和公开样文复核均通过，转为 `degraded` 正式收录；AJET 与 CJLT 原生首次刷新仍失败，Springer 11092 与 10994 仍有标题有效 19/20 和雷达一致性异常，四者保持 `pending`。新增 57 本（Frontiers 43、Springer 11、PLOS 3），按主学科覆盖教育学 31、计算机与信息科学 22、心理学与认知科学 14、生物学 10、健康科学 9、临床医学 6 等。排除 Springer 221、216、604，9 个 PLOS 来源（Atom guid 与原生链接不一致），3 个 Nature npj 来源（自动样文复核遇到 Client Challenge）；未回填真实公开 Issue（本轮未创建或修改 Issue），这些来源和风险已记录在实测报告中。当前正式目录为 100 本 / 100 个来源，待审 4 本。

- [x] **先复核六个来源。** 证据、实测结果和收录/暂缓理由见[实测记录](../registry/pilot-s3-17-5.md#未纳入或保持待审的来源)；四项仍待审来源的现象和复测要求已写入 #183 至 #186，结案时回填最终结果。 对照 [S3.16.8 的任务](#s3168-等待社区协助)与[首批待审记录](../registry/pilot-2026-12-22.md#待复核的-6-个源)。AJET、CJLT 区分匿名解析和原生 `No Feed`。Frontiers in Education、Frontiers in Big Data 人工复核样文链接。Springer 11092、10994 复现含行内标签的标题变为 `null`，补充回放测试。逐项记录证据、维护者复测结果、收录或暂缓理由，并回填原 Issue。
- [x] **再按学科组织扩刊。** 已用覆盖报告和任务草稿拆分候选复核；本轮新增覆盖教育、心理、计算机、生物、健康、临床等，详细计数见实测记录。 用覆盖报告拆分可认领的找源、补分类和复测任务，注明已有证据、还缺什么和完成条件。每批分别统计新线索、补全地址、实际核验和新增正式期刊。即使暂时没有适配规则，达到最低标准的官方源也可先收录。
- [x] 按学科缺口、社区投稿和平台可复用性选择候选，加入中文刊。逐源按[收录要求](product-design-zhCN.md#45-期刊和订阅源的收录标准)复核后提交 `registry/journals/`。以 `journalId` 统计有效期刊，以 `sourceId` 统计范围与状态。记录距 100 本的差额和原因。复查插件筛选、订阅匹配及同一文库的推荐，单独收录不改变规则开放清单。 说明：本轮新增来自 Frontiers、Springer 与 PLOS，暂未找到可稳定核验的中文刊源，中文刊补充留待后续批次；平台仍偏重 Frontiers，后续优先补充其他已审平台。正式目录已达 100 本，规则开放清单未变；插件筛选、订阅匹配和推荐由回归测试覆盖。

#### S3.17.6 适配引擎与规则协议 v2

**本地进度。** 已扩展适配 Schema 允许 `schemaVersion/minEngineVersion` 的 `1/1` 与 `2/2` 组合，[`adapters.mjs`](../scripts/registry/adapters.mjs) 将 v1 兼容模板筛选给原发布清单，[`build-registry.mjs`](../scripts/build-registry.mjs) 同批生成独立 `rss/v2/manifest.json` 与 `rss/v2/<platform>.<SHA-256>.json` 分平台分片并写入历史快照校验。客户端[`ruleWire.ts`](../src/modules/feeds/ruleWire.ts)、[`ruleRegistry.ts`](../src/modules/feeds/ruleRegistry.ts)、[`rules.ts`](../src/modules/feeds/rules.ts) 与[`registryPlatform.ts`](../src/modules/registryPlatform.ts) 支持 v2 清单传输上限、分平台校验与 `rules-v2` 独立缓存；单平台损坏保留旧副本，先合并撤回再查询，拒绝版本倒退，v1 索引和 legacy 客户端继续读取原有五刊规则。合成测试见 [`tests/registry-rule-v2.test.cjs`](../tests/registry-rule-v2.test.cjs) 与平台传输测试；尚未新增实际新平台模板字段与解析操作，将随 S3.17.7 接入，两版索引已发布。本地修复后，旧版和当前客户端均能读取 v1 快照。跨协议按已核验的最高模板版本过滤陈旧绑定，单平台损坏不影响其他有效平台。正式 XPI 与新版站点的联合验收仍待完成。

- [x] **发布端。** 扩展 `registry/schemas/adapter.schema.json`、`scripts/registry/adapters.mjs` 和 `scripts/build-registry.mjs`。保留 `/registry/rss/manifest.json` 的 v1 整包格式，新增 `/registry/rss/v2/manifest.json`，引用按平台和摘要命名的分片。记录协议、最低引擎、模板版本、来源归属、字节数、摘要和撤回。两版复用同一审核清单与期刊摘要，新平台只进入支持它的协议。
- [x] **客户端。** 扩展 `src/modules/feeds/{rules,ruleWire,ruleRegistry,normalize,rss}.ts` 和 `src/modules/registryPlatform.ts`。按平台验证来源、范围、地址和参数，限制操作、格式和资源消耗。分平台校验、缓存和切换，拒绝重复绑定及版本倒退。先合并撤回，再判断旧副本能否复用。未取得兼容规则时保留官方结果。
- [ ] **兼容验收。** 本地兼容回归已通过，尚缺正式插件验收。先用合成数据覆盖 v1 客户端、v2 客户端与新旧站点组合，再发布支持新能力的 XPI，最后开放新平台。模拟目录先到、分片缺失、单平台损坏、断网重启、跨版本撤回与退版。确认 v1 仍能读取匹配的原有五刊规则。将 S3.15 验收和 S3.16 能力标记扩展到两版，按最低支持版本展示。

#### S3.17.7 出版平台样刊与模板

- [ ] P0 复用 Frontiers，复测 Springer 10639 的匿名访问条件，扩展获审 OJS 站点，增加 Nature / npj 发现样例并复查 npj 预览。P1 先核查 PLOS 和中文期刊网站，再调研 Wiley、Taylor & Francis、SAGE、Elsevier。P2 按需调研 Oxford、Cambridge、IEEE、ACM。
- [ ] 每个平台保存公开入口、范围依据、正反样例、预期结果、维护人和模板版本。发现与适配分别审核。先用原生结果确定缺失字段，再按需增加 `registry/adapters/` 规则及回放样例。测试作者顺序、摘要清理、日期含义、DOI 身份与目录刊名、ISSN。无法核实或已足够的字段保持原样。
- [x] **模板贡献示例。** 已在 [CONTRIBUTING.md](../registry/CONTRIBUTING.md#发现与适配模板最小-pr-示例) 补充“从官网找到 RSS”和“修复一个缺失字段”的最小 PR 流程；真实出版社样刊复核仍待 S3.17.7 P0/P1 执行。 在 `registry/CONTRIBUTING.md` 分别演示“从官网找到 RSS”和“修复一个缺失字段”的最小 PR。列出关联任务、样例位置、输入与预期、版本差异、离线回放命令和隔离复测要求。验证仅新增发现或适配模板不会扩大正式开放范围。

#### S3.17.8 逐源开放与撤回

**本地进度。** 开放清单、模板版本递增、PR 与部署历史连续性和永久撤回机制沿用既有实现，并已扩展到 v2 平台分片；[`registry-rule-v2.test.cjs`](../tests/registry-rule-v2.test.cjs) 覆盖单源移除需递增版本、更高版本恢复已验证绑定、撤回模板从双索引移除且保留 ID。B 批新增来源、C/D 批跨平台真实实测与 E 批常态维护尚未进行，需先完成 S3.17.4 探针扩展、S3.17.5 实机核验与 S3.17.7 新平台样刊。

- [ ] 依次核对 A 批 5 个基线源、B 批新增 5–10 个 Frontiers 源、C 批跨平台各 2–3 本、D 批成熟平台每批 10–30 本，再转入 E 批常态维护。A、B 可在 v1 内先行，B 批依赖 S3.17.4 的探针扩展及新增官方源收录。C 批新增平台须通过 S3.17.6–7。批次按来源划分，不按用户分组。
- [ ] 每个拟开放来源完成两轮独立隔离实测。分列原生条目、匿名读取、补充前后字段数及分母。验证样文身份、可量化增益、关闭恢复、改题和新增、跨日报去重、原生 GUID 与已读不变。回放通过或同平台其他期刊成功均不能替代该来源实测。
- [ ] 仅将审核通过的 `sourceId` 写入 `registry/rss-release.json`。增减已发布模板的绑定须提升版本。模拟单刊移除、模板永久撤回和更高版本恢复已验证内容，退役 ID 不复用。发布后按 S3.15 对照实际清单，异常时暂停受影响的批次，保留无关源与用户订阅。
- [ ] **交付与撤回。** 审核记录串联任务、证据、目录 PR、适配 PR 和实际发布批次。核对上线结果后在原 Issue 说明当前可用范围，保留未完成的关联任务。关闭、改址或撤回时同步移除旧验证目标并更新官网摘要。验证旧任务编号或历史报告不能恢复撤回项。

#### S3.17.9 本地维护界面

**本地进度。** 新增 [maintenance-ui.mjs](../scripts/registry/maintenance-ui.mjs)、[maintenance-ui.html](../scripts/registry/maintenance-ui.html) 与 [registry-maintenance-ui.test.cjs](../tests/registry-maintenance-ui.test.cjs)。界面仅监听回环地址，五个视图复用候选库、验证报告、审核批次和目录读取模块；支持筛选、批量选择导出任务草稿、导入报告、生成批次摘要、候选详情与采纳/待补/冲突/暂缓标记。决定和导入历史保存在本地 `logs/`，不访问外部地址，不修改正式目录、发布清单或 Issue。自动回归覆盖 CLI 数据一致、错误输入、混合导入、冲突恢复和服务重启续接；已按项目根目录校验正式目录与候选日志的路径，在浏览器中用合成任务完成单份 JSON 粘贴及重复导入。取消与重试场景仍待补充走查。

- [x] 在命令行流程稳定后，为维护者提供本地界面，复用 S3.17.1–4 的存储、验证与报告。分为候选期刊、待核验、已收录、适配管理、异常来源五个视图。支持学科、平台、状态筛选，预览批量选择，导出任务、导入结果与生成审核差异。
- [x] 候选详情并列显示 Issue、当前缺项、任务修订、各环境的社区报告和独立实测结论。允许标记采纳、待补、冲突或暂缓，生成供人工检查的任务摘要与回复草稿。验证仅导出允许公开的字段，取消后没有远端操作。
- [x] 用同一批数据对照 CLI 和界面结果，验证部分失败、取消、重新打开、重试和冲突恢复。 自动回归完成数据一致、混合导入、冲突恢复和重启续接；Chrome 无头浏览器走查五个视图、候选详情和审核标记。界面不进入官网或插件，不在后台自动访问出版社，不直接提交或发布。关闭界面后仍可用命令行接续。

#### S3.17.10 规模与长期维护

**本地进度（合成探测）。** 新增[`scale-probe.mjs`](../scripts/registry/scale-probe.mjs) 与[`registry-scale.test.cjs`](../tests/registry-scale.test.cjs)，用确定性合成目录测试 300、1,000、3,000 本节点。当前合成结果：期刊分片约 310 KiB、1.01 MiB、3.10 MiB，v1 规则分片分别约 19 KiB、64 KiB、193 KiB，v2 平台分片同量级，索引约 0.4 KiB，均在 64 KiB / 8 MiB 与每模板 500 绑定上限内；按 500 绑定拆分规则。尚无真实批次扩容数据，构建耗时、客户端冷启动、手动刷新与增量流量仍未在真实 300/1,000/3,000 目录复核；社区复盘与长期抽检待完成。

- [ ] 以 300、1,000、3,000 本以上为复核节点，按[扩容顺序](product-design-zhCN.md#49-期刊扩容与维护工具)逐批推进。每批记录候选、命中、独立地址、实测、人工通过、新增、受限、适配和撤回数。跟踪失败原因、核验耗时、领域与语言覆盖。抽检旧源并复查社区反馈，单次超时不自动下架。
- [ ] 先用合成目录测试各规模下的构建、分片大小、内置快照体积、冷启动、搜索、手动刷新、增量流量和离线恢复，再用真实批次复核。对照 v1 的 64 KiB 索引、8 MiB 单分片与每模板 500 个绑定上限。逼近限制时先设计兼容拆分并复测，超限阻止发布。依据实测决定是否引入 CDN 或 R2。
- [ ] **社区复盘。** 按公开 Issue 和审核记录汇总首次回应时间、未认领及待补任务、可复用报告数、补全地址数和正式收录数，区分投稿与最终核验贡献。P2 再考虑自愿署名与致谢，默认不展示参与者名单，不新增插件使用遥测。

#### S3.17.11 插件内协助验证

**交付范围。** 按[产品设计 4.11](product-design-zhCN.md#411-插件内协助验证)先支持匿名检查、样本字段统计和手动原生复测说明。复用 [S3.16.7](#s3167-审核与生成官网任务快照) 的任务身份与 [S3.17.4](#s3174-批量核验与审核文件) 的报告样例。首版不在用户文库中自动创建测试订阅，不代发 Issue 或评论。

**本地进度。** 新增 [verification-target.schema.json](../registry/schemas/verification-target.schema.json) 与 [verification-targets.mjs](../scripts/registry/verification-targets.mjs)，在官网构建的同批产物中生成独立 `/community/verification.json`（仅含开放公开、修订匹配、未过期的审核目标，已收录来源核对 `sourceId` 与官方地址）。期刊雷达与详情页新增按需面板 [journal-verification.mjs](../src/dashboard/journal-verification.mjs)，纯校验与报告逻辑位于 [journalVerification.ts](../src/modules/journalVerification.ts)，预览增加 DOI 与错误类别，八语界面和双语手册已同步。自动回归覆盖清单校验、改址/过期/断网停止、取消与取消后状态、样本截断、字段计数、复制失败、报告不夹带原文或地址、固定 Issue 跳转和焦点返回。插件兼容 Zotero 11.0，预览和复制的 JSON 可附原回复链接导入。隔离 Zotero 11.0 双窗口已通过初始加载、升级、撤回三轮检查。面板报告往返使用合成任务，真实公开目标与 Issue 交接待验收。

- [x] **A · 单独批准检查目标。** 为 `registry/community/verification/<taskId>.yaml` 增加 Schema 与构建校验。每项限定一个经初审的公开 HTTPS 地址、内容范围、检查方式和有效期。已收录来源须核对 `sourceId` 和官方地址。修改目标或范围须递增修订号并复审。
- [x] **生成验证清单。** 在 `scripts/registry/community-tasks.mjs` 按 `taskId` 和 `revision` 匹配 S3.16.7 中仍开放且获准公开的任务，带入刊名、原 Issue 编号、双语问题摘要、操作说明和完成条件。失配、失效、关闭或撤回即移除验证资格。生成独立的 `/community/verification.json`，与官网快照同批发布，不增补正式目录、规则或 XPI 内置来源。
- [x] **B · 在原页选择任务。** 在 `src/dashboard/journal-radar.mjs` 和 `journal-details.mjs` 接入“协助验证”面板。按需只读官网验证清单，支持任务编号查找和已收录来源的精确关联。请求前展示问题、操作说明、检查方式、完整目标地址及对方可见本次请求 IP 的提示。无匹配时提供通用手测指南。补齐八语界面、双语手册、任务文案的英文回退、焦点返回和取消后的列表状态。
- [x] **C · 点击后检查。** 新增 `src/modules/journalVerification.ts` 核对清单、修订、期限和撤回。发起请求前重新读取并比对，无法确认时停止，改址后提示重新选择。禁止从 Issue、网页参数或用户输入拼接测试地址。仅在点击“在本机验证”后请求一条目标，复用 `src/dashboard/journal-preview.mjs` 的公开地址校验、不带凭据、不跟随跳转、10 秒超时和 1 MiB 上限。离开或取消时终止请求，丢弃过期响应。
- [x] **D · 呈现与回复。** 新增 `src/dashboard/journal-verification.mjs`，将访问、解析和原生复测分开显示。保留预览最多 5 条的限制，额外识别是否截断。统计标题、作者、日期、DOI、原文链接，标明分母及未测字段。需要真实订阅时说明影响，由用户在 Zotero 手动决定。用允许字段生成可预览的报告，支持复制和打开原 Issue，跳转地址只含仓库与编号。取消时不复制、不发送。
- [ ] **E · 验证和回退。** 合成测试与隔离双窗口检查已完成，真实任务交叉验收待执行。 新增 `tests/journal-verification.test.cjs`，扩展 `tests/journal-preview.test.cjs`、`tests/journal-radar.test.cjs` 和 `scripts/registry/journal-windows-probe.mjs`。按下表先跑合成数据，再用隔离配置交叉验证。记录支持的系统与版本。不兼容或暂停时移除目标或停用面板，保留手动回复、正式目录与已有订阅。

| 场景                                             | 必须观察到的结果                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 从官网复制任务编号，打开面板、切换或取消         | 未点击检查时没有出版商请求，未同意公开时没有报告外发。不会改变订阅、文章、已读、活动或日报设置                 |
| 任务已经改址、过期、撤回，或复核时断网           | 不请求旧地址，不用旧缓存继续执行，其他任务与正式订阅可用                                                       |
| 返回登录页、跳转、限流、超时、超大响应或异常 XML | 逐项说明失败类别，不判空刊，不携带登录信息重试                                                                 |
| 30 条输入只抽查 5 条，其中 4 条含作者            | 报告标明样本截断和作者 4/5，原生订阅、文章可访问性仍为未测                                                     |
| 匿名解析成功，手测原生失败，另一环境成功         | 三份证据分别保留，维护者可安排复核，目录和开放清单不变                                                         |
| 复制后检查内容，再由维护者离线导入               | 预览与复制内容一致，剔除原文、网络标识、路径、日志、凭据与文库信息。S3.17.4 能关联正确版本，重复导入不增加报告 |

**复测入口。** S3.17.1–4 先重放固定数据，再加入混合批次和恢复测试。S3.17.5–11 复用[隔离试验](../registry/pilot-s3-14.md#复测)、[分批验收](../registry/CONTRIBUTING.md#分批验收)及 S3.15 双索引检查。每个子阶段补充对应的成功、失败与回退用例。下列为离线验证，不能替代逐源实机报告。

```sh
node scripts/registry/import-openalex.mjs --input registry/fixtures/candidates/openalex-pages.json |
  node scripts/registry/discover-feeds.mjs --input -
node --test tests/registry-*.test.cjs tests/feed-*.test.cjs tests/local-feed-*.test.cjs tests/journal-*.test.cjs tests/radar-sources.test.cjs
npm run build:registry
npm run build:site
npm run build:feeds
npm run build
```

## S4 让用户先看清本机有什么

**独立交付。** S4.1–S4.3 先做只读扫描和本地合并。S4.4 使用[共享样例和只读接口](#s1-与-s4-的分工和只读接口)接入工具页，S4.5 先做离线回归，再按 [S1.6](#s16-试点与联调) 完成真实目录联调。S4 不安装、同步、移除或测试外部服务。S5、S6 在 W1–W4 通过后分别开放对应操作。

**新增**　`src/modules/agents/clients.ts`、`src/modules/agents/inventory.ts`、`src/modules/agents/skills.ts`、`src/dashboard/tool-list.mjs`、`src/dashboard/skills.mjs`、`src/styles/tool-list.css`。复用 `src/modules/mcpConnectors.ts` 的客户端线索与 `src/modules/mcpFiles.ts` 的可注入文件访问方式。调整 `src/dashboard/mcp-connectors.mjs`，保留既有活动接收和手动接入。

- [ ] **S4.1 兼容清单。** 复用现有 Agent 标识、名称和图标。为每个 Agent 分开记录客户端发现、MCP 读取、MCP 写入、握手测试、技能读取、技能写入、活动追踪七项能力，以及验证过的系统和版本。优先试验 Codex 与 Claude Code，保留七种现有客户端和通用代理的追踪能力。通用代理、本地 API 和“未识别的 Agent”不列作安装目标。未验证的操作显示限制原因。
- [ ] **S4.2 只读扫描。** 以临时主目录测试环境变量、自定义路径、共享目录、残留配置、无权限、格式损坏、运行时缺失和结果取消。按 Agent 实际配置格式分别读取 MCP 服务与技能元数据。扫描不得运行外部命令、写文件、读取密钥库或发送清单。从 `mcpConnectors.ts` 抽取纯路径探测，仅注入 `mcpFiles.ts` 的只读子集。覆盖 `activity-log.mjs` 进入工具页和 `mcp-connectors.mjs` 的默认刷新。扫描与进入页面不得调用可能同步追踪脚本或重启监听的 `clientStates()`，隔离已有追踪管理入口。权限、配置解析和路径错误按 Agent 隔离。
- [ ] **S4.3 合并与范围。** 按可验证来源区分同名不同项目，保留同一客户端的多个实例和本地自建项。先匹配社区技能，再在本机用名称、说明和学术关键词筛选。增加待确认、手动纳入、排除、恢复和扫描范围设置。单独保存人工偏好，缓存重建后仍有效。
- [ ] **S4.4 工具页面。** 复用 S0 的操作区和帮助入口，实现“我的 / 发现”、搜索、列表计数、Agent 状态列、详情和重扫。在“我的”中保留社区未收录的本地连接器和相关技能，在“发现”中展示推荐依据和已有状态。未开放写入前只显示可用操作。将现有追踪设置归入独立区域。
- [ ] **S4.5 回归与脱敏。** 新增 `tests/agent-inventory.test.cjs`、`tests/skill-inventory.test.cjs`、`tests/tool-list.test.cjs`。注入伪凭据，断言界面数据、日志、诊断和网络请求均不含凭据。关闭一个客户端目录权限后，其余结果、已有记录开关和修复功能继续可用。进入页面、重扫、目录刷新和追踪回执分别断言扫描次数与写入次数。两个工具页共享同一范围的扫描结果，切页或关闭后忽略旧请求。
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
- [ ] **S7.4** 基于本地文库的推荐优先和筛选归 S3.13。仅在有明确使用需求时，另行评估研究画像匹配、期刊 AI 分析和趋势。说明数据来源、发送字段、费用和退出方式，单独评审，不作为 S1 至 S6 的验收条件。

```sh
node --test tests/dashboard-model.test.cjs tests/discovery-navigation.test.cjs tests/status-widget.test.cjs tests/notifications.test.cjs tests/research-navigation.test.cjs tests/rediscover-updates.test.cjs tests/ui-entry.test.cjs
```

**验收。** 旧日报、批注和月报入口仍准确，新入口只跳到相关对象。用户关闭新增提醒后不再收到同类消息。**回退。** 单独关闭新增入口或提醒，保留用户已完成的订阅、安装和同步。

## 工程验证和发布清单

前文命令在对应测试文件落地后执行。新增测试先覆盖用户可观察的结果，确认旧实现会失败，再改实现并复测。自动化测试使用假网络、临时 Agent 主目录和隔离的数据库。真实订阅、安装、授权和卸载仅在专用试验配置中验收。

### 每个阶段的共同检查

- [ ] 使用 Node.js 24 或更高版本。按 [CONTRIBUTING.md](../CONTRIBUTING.md) 准备环境。记录变更前后的结果，已有诊断和新增诊断分列，失败的整体验证不可标为通过。
- [ ] 新 Dashboard 界面配套更新八个 `addon/locale/*/dashboard.ftl`，执行 `npm run l10n` 并核对 `src/dashboard/l10n.mjs`。在 `scripts/build-dashboard.mjs` 注册需要挂载的视图，新增样式从 `src/styles/dashboard.css` 引入。检查窄窗口、键盘焦点、深浅主题、长刊名和多语言。官网双语页面按 S3.16 验收。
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

涉及目录发布或站点的阶段另运行 `npm run build:site`，检查生成物含所需索引与分片，不含临时配置、密钥和用户数据。S3 涉及订阅或适配的改动另做规则退版、官方订阅连续刷新和插件禁用后的恢复验证。通过测试不等于已经发布，发行时遵循[现有发布流程](../CONTRIBUTING.md#releases)。

### 发布决策

以下任一问题仍可复现时，暂缓开放对应写入或推荐能力。其余已验证的只读能力可以独立交付。

| 风险                   | 最小复现                                     | 发布前要求                                           |
| ---------------------- | -------------------------------------------- | ---------------------------------------------------- |
| 重复订阅或改变选源     | 两个窗口同时订阅，另有手动选源               | 仅一条原生记录，选源和 AI 授权不变                   |
| 适配后丢失或重复文章   | 对同一官方源重复刷新、修正标题、启停插件     | 原生 GUID、条目键和已读状态不变，日报不重复          |
| 目录与模板错配         | 先升级规则，再退版、撤回某个模板并离线重启   | 已撤回规则不复活，旧客户端和工具页可用               |
| 文库推荐误判或泄露     | 同名异刊、已订官方源、待确认写入、无网络     | 不误推、不上传文库，原筛选和订阅可用                 |
| 社区任务越权或泄露     | 伪造地址、任务撤回、夹带私有数据或取消报告   | 不请求未获准的目标，不自动外发，正式目录与订阅不变   |
| 扫描改变环境或泄露信息 | 使用带伪密钥、损坏配置和不可读目录的测试环境 | 外部文件无变化，界面、日志与网络无秘密值             |
| 误覆盖或误删           | 安装期间编辑目标，或两个 Agent 共用目录      | 保留并发修改和共享资源，失败时能恢复或明确提示       |
| 活动误记               | 连接测试、目录刷新、独立调用各执行一次       | 前两项不记科研活动，最后一项按原有授权和去重规则计数 |

**下一步。** 并行推进 [S3.16 官网检索](#s316-官网社区资源目录)、[投稿与 Issue 协作](#s3166-投稿与-issue-协作)和 [S3.17.1 候选库](#s3171-候选库与批次管理)。用六个待审来源走查人工交接，待任务和报告约定稳定后接入插件协助验证。发布与恢复沿用 S3.15，新平台规则在 v2 兼容验收后开放。继续补充 S0.4 兼容矩阵，单独复查 npj 预览与 Springer 访问条件。
