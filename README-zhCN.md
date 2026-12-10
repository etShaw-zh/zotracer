[English](README.md) | 简体中文

# ZoTracer

[![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=logo=github)](https://github.com/windingwind/zotero-plugin-template)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![zotero target version](https://img.shields.io/badge/Zotero-7+-green?style=&logo=zotero&logoColor=CC2936)](https://www.zotero.org)
[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![CI](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml/badge.svg)](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml)
[![Issues](https://img.shields.io/github/issues/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/issues)
[![Pulls](https://img.shields.io/github/issues-pr/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/pulls)

<img src="doc/imgs/social-preview.jpg" alt="ZoTracer 活动概览，展示研究趋势与日历热力图" width="1000" />

## 查看研究活动

ZoTracer 记录你在 Zotero 中的阅读、批注、笔记和文库整理活动，通过日历热力图、趋势图和分类统计，帮助你回顾研究过程、查找以往记录。

## 从标题栏查看活动小结

标题栏同步按钮左侧有一个活动小结，分主、副两栏，每栏上方显示数值，下方显示指标名，副栏可以隐藏。指标可选今日、近 7 天、连续天数、累计和活跃天数，阅读时数值随之更新。左键点击小结会展开面板，显示今日 / 7 天 / 30 天的统计、半年热力图、近 14 天趋势、最近三篇文献及其活动构成，以及最活跃的收藏夹。

<img src="doc/imgs/readme/status-widget.png" alt="标题栏活动小结及其面板：今日、7 天与 30 天统计、半年热力图、近 14 天趋势、最近文献与最活跃的收藏夹" width="520" />

可在研究面板的**设置 → 状态栏**中显示或隐藏小结，并设置主、副指标。

## 查找活动记录

按**日、周、月、全部时间或自定义区间**查看活动，用日期导航切换相邻时段。在工具栏选择**全部、个人或协作**，查看不同文库范围的记录。

同一文献的连续操作会分组展示，方便浏览。活动明细可按活动类型或批注颜色筛选；展开**标签**可搜索标签，并查看按活动次数排序的标签列表。也可直接在 Zotero 中打开关联文献，继续阅读。

<img src="doc/imgs/readme/activity-zhCN.png" alt="按文献分组的活动记录，以及活动类型、批注颜色和标签筛选" width="1000" />

将筛选后的活动记录**导出为 CSV**，或手动**发送到 [Flomo](https://flomoapp.com/)**，便于整理和回顾。

## 了解关注重点

按**收藏夹**查看活动分布，逐层展开子收藏夹，并查看其中的活动记录。在**高频关注**中切换**文献、作者、期刊**排行，了解自己经常阅读和互动的文献及其来源。

<img src="doc/imgs/readme/rankings-zhCN.png" alt="高频关注页面中的作者排行，可切换文献、作者与期刊" width="1000" />

<details>
<summary>展开子收藏夹</summary>

<img src="doc/imgs/readme/collections-zhCN.png" alt="展开子收藏夹后的活动分布" width="1000" />

</details>

## 回顾材料，发现联系

**研究回顾**展示以往记录的笔记与批注。**随机漫步**每次随机呈现一个片段，同时显示关联文献与标签。你可以继续查看下一个片段、展开相关活动记录，或直接打开 Zotero 中的文献或批注。

<img src="doc/imgs/readme/wander-zhCN.png" alt="随机漫步中的批注片段、关联文献和相关活动入口" width="1000" />

材料来源可选个人文库中的笔记与批注、群组文库中的共享材料，或已记录的订阅文献标题。RSS 订阅在 Zotero 中管理，订阅材料仅包含标题信息。

**研究洞察**通过你配置的 AI 服务分析所选材料，帮助寻找其中的联系。服务需支持 OpenAI 兼容接口，可在**偏好设置 → AI** 中配置服务商、模型和 API 密钥；密钥保存在 Zotero 的本地凭据库。

点击**新建洞察**，选择日期、来源和材料，核对预览后再发送给 AI 服务生成洞察。生成结果附有对应的材料记录，并保存在本地，便于日后查看和核对。

<details>
<summary>预览洞察材料</summary>

<img src="doc/imgs/readme/insights-zhCN.png" alt="新建洞察面板中的日期、来源和材料选择" width="1000" />

确认后仅发送预览中的记录，不发送附件或 PDF 全文。发送的内容按所选服务商的数据政策处理，调用可能产生费用。

</details>

## 看见日常积累

里程碑根据活跃天数、涉及的文献数、多次访问的文献数、批注过的文献数、记笔记天数和每周活跃情况计算徽章等级，也统计 Zotero「我的出版物」中的成果数量、类型与合作者。

每枚徽章设有**铜、银、金、钻石**四个等级。点击徽章可查看 3D 圆章、各等级的达成条件与日期，并生成单枚徽章分享卡。

<img src="doc/imgs/readme/milestones-zhCN.png" alt="研究里程碑及其等级进度与 3D 圆章" width="1000" />

[查看徽章规则与阈值](doc/dashboard.md#tiered-badges)。

## 分享研究记录

从侧栏生成 **PNG 分享卡片**，展示活动统计、热力图和里程碑。可自选最多 6 枚徽章，其余位置按徽章等级自动补齐。卡片不含二维码和网址，可保存或复制后分享。

<img src="doc/imgs/readme/share-zhCN.png" alt="本地生成的研究分享卡片，底部为简洁品牌落款" width="1000" />

截图中的数值均为演示数据。标题栏示意图由插件自身的样式表渲染，并非取自 Zotero 窗口截图。

## 快速开始

1. 前往 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 **`.xpi`**。
2. 在 Zotero 中打开**工具 → 插件**，点击齿轮图标，选择 **Install Plugin From File…**。
3. 照常阅读、批注与记笔记，ZoTracer 会在后台记录活动。
4. 标题栏的活动小结会实时显示所选指标；左键点击展开小结面板，点击底部的**打开研究面板**按钮可进入完整面板。在个人文库的分类树中点击**最近阅读**下方的**阅读历史**，也能打开该面板。

ZoTracer 也收录于 [Zotero 插件市场](https://github.com/syt2/zotero-addons)。如需使用 Flomo，请在 Zotero **设置 → ZoTracer** 中填写 Webhook 地址。

<details>
<summary><strong>更多功能与个性化设置</strong></summary>

- **界面外观：** 选择浅色、深色或跟随系统主题；语言跟随 Zotero，或手动选择 English / 简体中文。
- **历史恢复：** 根据 Zotero 中的文献添加日期补入入库记录，或导入可用的 Chartero 阅读历史。前者记录文献何时加入文库；后者保留来源及可用的阅读时长、页数信息。
- **数据与设置：** 查看本地数据库统计、导出备份，或导入并合并记录。偏好设置分为常规、数据、AI 和高级四类，还可检查更新、查看 AI 请求次数与 Token 用量，以及开启调试日志。

[阅读研究面板说明](doc/dashboard.md)，了解日期导航、筛选、收藏夹统计规则、里程碑与发现功能。

</details>

## 网络请求与隐私说明

所有阅读轨迹、批注、笔记和数据库备份均仅保存于本地设备，ZoTracer 仅在以下明确场景才会发起网络请求：

- **GitHub 更新与星标显示**：手动或开启自动检查更新、以及侧栏 Star 计数会请求 GitHub 公开接口。
- **研究洞察（AI）**：仅将你手动勾选并在预览中确认的内容发送至你自己配置的服务端点。
- **匿名使用统计（默认关闭）**：进入面板时的初始化引导会询问一次，未主动开启则保持关闭；也可随时在**偏好设置 → 高级**中开启或关闭。开启后每周向接收端点（默认使用官方托管的 Cloudflare Worker，也可自定义）发送一次经分桶处理的环境与数据库规模快照（不含任何个人标识、文件路径、API 密钥或文献/标签内容，发送前可完整预览载荷）。

## 文档与开发

[研究面板说明](doc/dashboard.md) · [数据库设计](doc/database.md) · [贡献指南](CONTRIBUTING.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues)

测试与构建需要 **Node.js 24+**；数据库测试使用 `node:sqlite`。

```bash
npm ci
npm test
npm run build
```

## 致谢与协议

基于 [Zotero](https://www.zotero.org/) 与 [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template) 构建。感谢 [zotero-addons](https://github.com/syt2/zotero-addons) 与 [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins) 社区。

本项目以 [AGPL-3.0-or-later](LICENSE) 开源，不提供任何担保。如需其他授权方式，请联系 <et_shaw@126.com>。
