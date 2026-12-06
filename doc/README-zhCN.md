[English](/README.md) | 简体中文

# ZoTracer

[![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=logo=github)](https://github.com/windingwind/zotero-plugin-template)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](../LICENSE)
[![zotero target version](https://img.shields.io/badge/Zotero-7|8|9|10-green?style=&logo=zotero&logoColor=CC2936)](https://www.zotero.org)
<br />
[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![CI](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml/badge.svg)](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml)
[![Issues](https://img.shields.io/github/issues/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/issues)
[![Pulls](https://img.shields.io/github/issues-pr/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/pulls)

<img src="imgs/social-preview.jpg" alt="ZoTracer 活动概览，展示研究趋势与日历热力图" width="1000" />

## 看见研究如何展开

阅读、批注、笔记和文库整理都会留下足迹。ZoTracer 用日历热力图、活动趋势和分类统计串起这些时刻，隔一天、一个月或更久，都能找回研究的线索。

## 回到一个想法

在**日、周、月、全部时间或自定义区间**之间切换，用日期导航翻阅相邻时段；在工具栏切换**全部、个人、协作**三种范围。活动明细可按类型或批注颜色筛选，展开**标签**即可搜索，并按活动次数从高到低查看。需要继续阅读时，可直接打开 Zotero 中的原文献。

<img src="imgs/readme/activity.png" alt="连续文献活动分组，包含内嵌类型、颜色筛选及标签计数" width="1000" />

将筛选后的历史**导出为 CSV**，或手动**发送到 [Flomo](https://flomoapp.com/)**，把一段记录整理成自己的思考。

## 发现反复关注的主题与人

在**分类目录**中查看活动分布，逐层展开，定位某个分支下的具体记录。在**高频关注**中切换**文献、作者、期刊**排行，换个角度发现长期关注的议题和熟悉的作者。

<img src="imgs/readme/rankings.png" alt="高频关注页面中的作者排行，可切换文献、作者与期刊" width="1000" />

<details>
<summary>展开分类目录分支</summary>

<img src="imgs/readme/collections.png" alt="展开分支后的分类目录活动分布" width="1000" />

</details>

## 发现新的文献

**文献订阅**分两栏显示已收录的 Zotero RSS 文献：左侧浏览来源，右侧搜索、排序并打开。

<img src="imgs/readme/subscriptions.png" alt="文献订阅双栏页面，左侧来源列表与右侧可搜索文献" width="1000" />

## 看见日常积累

里程碑记录活跃天数、接触文献、重访想法、批注文献、记笔记天数、稳定活跃周数，以及 Zotero「我的出版物」中的成果数量、类型与合作者。每枚徽章分**铜、银、金、钻石**四阶，点开可查看可交互 3D 圆章、达成日期，并生成单枚徽章分享卡。

<img src="imgs/readme/milestones.png" alt="研究里程碑及其等级进度与 3D 圆章" width="1000" />

[查看徽章规则与阈值](dashboard.md#tiered-badges)。

## 留下一张研究快照

从侧栏生成带二维码的 **PNG 分享卡片**，可自选最多 6 枚徽章展示（不足时按最高等级自动递补），保存或复制后分享研究中的一个片段。

<img src="imgs/readme/share.png" alt="本地生成的研究分享卡片，带有二维码" width="1000" />

## 快速开始

1. 前往 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 **`.xpi`**。
2. 在 Zotero 中打开**工具 → 插件**，点击齿轮图标，选择 **Install Plugin From File…**。
3. 照常阅读、批注与记笔记，ZoTracer 会在后台记录活动。
4. 在个人文库分类树中，点击**最近阅读**下方的**阅读历史**，打开研究面板。

ZoTracer 也收录于 [Zotero 插件市场](https://github.com/syt2/zotero-addons)。如需使用 Flomo，请在 Zotero **设置 → ZoTracer** 中填写 Webhook 地址。

<details>
<summary><strong>更多功能与个性化设置</strong></summary>

- **界面外观：** 选择浅色、深色或跟随系统主题；语言跟随 Zotero，或手动选择 English / 简体中文。
- **本地数据工具：** 查看 SQLite 统计、导出备份，或导入并合并记录；设置中还提供更新检查与调试日志。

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

本项目以 [AGPL-3.0-or-later](../LICENSE) 开源，不提供任何担保。如需其他授权方式，请联系 <et_shaw@126.com>。
