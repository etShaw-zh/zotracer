[English](/README.md) | 简体中文
# ZoTracer

[![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=logo=github)](https://github.com/windingwind/zotero-plugin-template)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![zotero target version](https://img.shields.io/badge/Zotero-7|8|9|10-green?style=&logo=zotero&logoColor=CC2936)](https://www.zotero.org)
</br>
[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![CI](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml/badge.svg)](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml)
[![Issues](https://img.shields.io/github/issues/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/issues)
[![Pulls](https://img.shields.io/github/issues-pr/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/pulls)

<img src="imgs/social-preview.jpg" alt="ZoTracer 活动概览，展示研究趋势与日历热力图" width="1000" />

## 看见研究如何展开

阅读、批注、笔记和文库整理，都留下值得回顾的足迹。ZoTracer 用日历热力图、活动趋势和分类统计串起这些时刻，让你在一天、一个月，或更长的间隔后，找回研究的线索。

## 回到一个想法

在**日、周、月、全部时间或自定义区间**之间切换，并通过日期导航翻阅相邻的日、周、月。在工具栏切换**全部、个人、协作**三种范围。活动明细页可直接按活动类型和批注颜色筛选；展开**标签**后，可搜索标签，并查看各标签对应的活动数，标签按次数从高到低排列。需要继续阅读时，可以直接回到 Zotero 中的原文献。

<img src="imgs/readme/activity.png" alt="连续文献活动分组，包含内嵌类型、颜色筛选及标签计数" width="1000" />

将筛选后的历史**导出为 CSV**，或主动**发送到 [Flomo](https://flomoapp.com/)**，把一段研究记录整理成自己的思考。

## 发现反复关注的主题与人

从**分类目录**查看活动分布，逐层展开，找到一个分支背后的具体记录。在**高频关注**页面切换**文献、作者、期刊**三类排行，从另一个角度发现持续关注的议题和熟悉的作者。

<img src="imgs/readme/rankings.png" alt="高频关注页面中的作者排行，可切换文献、作者与期刊" width="1000" />

<details>
<summary>展开分类目录分支</summary>

<img src="imgs/readme/collections.png" alt="展开分支后的分类目录活动分布" width="1000" />

</details>

## 发现新的文献

**文献订阅**以双栏展示已记录的 Zotero RSS 文献：左侧选择订阅来源，右侧搜索、排序并打开文献。

<img src="imgs/readme/subscriptions.png" alt="文献订阅双栏页面，左侧来源列表与右侧可搜索文献" width="1000" />

## 看见日常积累

六枚里程碑分别记录活跃日期、接触的文献、重访的想法、批注文献、记笔记的日期，以及稳定活跃的周数。每枚徽章都有**铜、银、金、钻石**四阶，可打开交互式 3D 圆章，查看达成日期与贡献活动。

<img src="imgs/readme/milestones.png" alt="六枚研究里程碑及其等级进度与圆章" width="1000" />

[查看徽章规则与阈值](dashboard.md#tiered-badges)。

## 留下一张研究快照

从侧栏生成带二维码的 **PNG 分享卡片**，保存到本地，或在支持的环境中使用复制功能，按自己的意愿分享研究中的一个片段。

<img src="imgs/readme/share.png" alt="本地生成的研究分享卡片，带有二维码" width="1000" />

## 快速开始

1. 前往 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 **`.xpi`** 安装包。
2. 在 Zotero 中打开**工具 → 插件**，点击齿轮图标，选择 **Install Plugin From File…** 完成安装。
3. 正常阅读、批注与记笔记，ZoTracer 会在后台自动记录活动。
4. 在个人文库的分类树中，点击**最近阅读**下方的**阅读历史**，打开研究面板。

ZoTracer 也收录于 [Zotero 插件市场](https://github.com/syt2/zotero-addons)。如需使用 Flomo，请在 Zotero **设置 → ZoTracer** 中填写 Webhook 地址。

<details>
<summary><strong>更多功能与个性化设置</strong></summary>

- **界面外观：** 选择浅色、深色或跟随系统主题；语言可跟随 Zotero，或指定 English / 简体中文。
- **本地数据工具：** 查看 SQLite 统计、导出数据库备份，或导入并合并记录。偏好设置中也提供更新检查与调试日志开关。

[阅读研究面板说明](dashboard.md)，了解日期导航、筛选、分类统计规则、里程碑与订阅。

</details>

## 文档与开发

[研究面板说明](dashboard.md) · [数据库设计](database.md) · [贡献指南](../CONTRIBUTING.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues)

测试与构建需要 **Node.js 24+**；数据库测试使用 `node:sqlite`。

```bash
npm ci
npm test
npm run build
```

## 致谢与协议

基于 [Zotero](https://www.zotero.org/) 与 [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template) 构建。感谢 [zotero-addons](https://github.com/syt2/zotero-addons) 与 [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins) 社区。

本项目采用 [AGPL-3.0-or-later](../LICENSE) 开源协议，不提供任何形式的担保。如需其他许可形式，请联系 <et_shaw@126.com>。
