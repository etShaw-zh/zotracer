<div align="center">

<img src="../addon/content/icons/zotracer-mark.svg" width="64" height="64" alt="ZoTracer" />

# ZoTracer

### 你的研究轨迹，一目了然

为 **Zotero 7–10** 打造的本地优先研究历史工具。看见日常研究的节律，重拾曾经的想法，沿着文献、作者与期刊发现自己持续关注的线索。

[![最新版本](https://img.shields.io/github/v/release/etShaw-zh/zotracer?style=flat-square&color=078866)](https://github.com/etShaw-zh/zotracer/releases)
[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-078866?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![License](https://img.shields.io/github/license/etShaw-zh/zotracer?style=flat-square&color=555555)](../LICENSE)

**[下载 ZoTracer](https://github.com/etShaw-zh/zotracer/releases)** · [快速开始](#快速开始) · [English](../README.md)

<br />

<img src="imgs/readme/overview.png" alt="ZoTracer 活动概览，展示研究趋势与日历热力图" width="1000" />

<sub>所有截图均由当前界面渲染示例数据，不包含用户的私人研究记录。</sub>

</div>

## 看见研究如何展开

阅读、批注、笔记和文库整理，都留下值得回顾的足迹。ZoTracer 用日历热力图、活动趋势和分类统计串起这些时刻，让你在一天、一个月，或更长的间隔后，找回研究的线索。

这些是**活动信号**，不代表阅读时长、完成程度或研究效率。

## 回到一个想法

在**日、周、月、全部时间或自定义区间**之间切换，并通过日期导航翻阅相邻的日、周、月。按个人或群组文库、活动类别、标签和批注颜色筛选记录，再直接回到 Zotero 中的原文献。

<img src="imgs/readme/activity.png" alt="活动时间线，包含日期导航与研究活动筛选" width="1000" />

将筛选后的历史**导出为 CSV**，或主动**发送到 [Flomo](https://flomoapp.com/)**，把一段研究记录整理成自己的思考。

## 发现反复关注的主题与人

从**分类目录**查看活动分布，逐层展开，找到一个分支背后的具体记录。按**文献、作者、期刊**查看活跃排行，从另一个角度发现持续关注的议题和熟悉的声音。

<img src="imgs/readme/collections.png" alt="分类目录活动分布，展示研究关注点" width="1000" />

分类统计依据文献**当前所属的分类目录**，不会还原活动发生时文献所在的位置。

## 看见日常积累

六枚里程碑分别记录活跃日期、接触的文献、重访的想法、批注文献、记笔记的日期，以及稳定活跃的周数。每枚徽章都有**铜、银、金、钻石**四阶，可打开交互式 3D 圆章，查看达成日期与贡献活动。

<img src="imgs/readme/milestones.png" alt="六枚研究里程碑及其等级进度与圆章" width="1000" />

没有断签清零。里程碑基于本地全部时间的正向工作区活动计算；删除或替换历史后，结果也可能变化。[查看徽章规则与阈值](dashboard.md#tiered-badges)。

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

- **文献订阅：** 回顾已记录的 Zotero RSS 文献，按来源筛选、搜索、排序，并在 Zotero 或浏览器中打开。来源数量统计的是已记录的不同文献，重复事件不会重复计数，相同 DOI 可合并来源信息。此页面不会扫描或补录订阅，不维护独立 RSS 档案，也不运行 AI 分析。
- **界面外观：** 选择浅色、深色或跟随系统主题；语言可跟随 Zotero，或指定 English / 简体中文。
- **本地数据工具：** 查看 SQLite 统计、导出数据库备份，或导入并合并记录。偏好设置中也提供更新检查与调试日志开关。

[阅读研究面板说明](dashboard.md)，了解日期导航、筛选、分类统计规则、里程碑与订阅。

</details>

## 研究历史，留在自己手中

**无需账号，无遥测，历史保存在本地。** ZoTracer 将记录存入 **Zotero 数据目录**中的独立 `ZoTracer.sqlite`，与 Zotero 文库数据库分开。可在面板偏好设置中导出、导入备份，用于迁移或合并历史。

网络请求用于 GitHub 更新检查（可关闭）、获取仓库公开 Star 数，以及你主动使用的**发送到 Flomo**。分享卡片在本地生成和导出，不上传到云端。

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
