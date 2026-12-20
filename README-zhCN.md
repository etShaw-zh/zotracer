[English](README.md) | 简体中文

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview.jpg" width="880" alt="左侧为 ZoTracer 研究面板的活动热力图和趋势图，右侧为从 Zotero 状态栏展开的批注导航，选中的 AI 短标题对应高亮原文">
</p>

ZoTracer 是一款开源 Zotero 插件。它自动记录阅读、批注和笔记，帮你回顾一段时间的研究进展，也能带你回到曾经划过的段落。

**[前往下载](https://github.com/etShaw-zh/zotracer/releases)** · [安装说明](#安装与使用) · [使用指南](doc/dashboard.md)

## 从批注回到原文

Zotero 右上角的状态栏显示今日活动数和连续活跃天数。点击状态栏，侧栏会按文献列出各个标签页中的批注。切换标签页时，侧栏会保持打开。

<img src="doc/imgs/readme/status-widget-zhCN.png" width="840" alt="Zotero 右上角的 ZoTracer 状态栏和展开的批注导航，选中的「对话中的知识共建」对应左侧黄色高亮">

展开批注可预览原文和评论，点击短标题即可跳到对应段落。

配置 AI 模型后，ZoTracer 可以为新旧批注生成短标题，方便浏览和搜索。没有评论的批注还可以配上 AI 简评。原批注保持不变。

## 在研究面板回顾进展

- **用热力图查看阅读趋势**，在[「里程碑」](doc/dashboard.md#periodic-reports)翻开年报，或点书脊查看月报。
- **找回阅读记录**：按时间、标签或批注颜色筛选，查看反复阅读的文献。
- **用[文献雷达](doc/dashboard.md#literature-radar)追踪新文献**。在「研究画像」里调整近期重点、研究方法和代表性文献。配置模型并确认后，AI 从 Zotero 的 RSS 订阅中挑选重点文献，说明每篇与你的研究有何关联、有哪些要点、可以怎么用。点击标题即可在浏览器打开原文。
- **按日期阅读文献日报**。点击「生成日报」查看当天的推荐。左栏显示日期和已读状态，右栏展示整期内容。同一天再次生成会更新原报告。首次生成日报或保存设置后，默认每天 08:30 运行，可在「推荐设置」中调整。定时生成的日报有推荐时，点击 Zotero 右上角「研究动态」中的通知即可阅读。
- **重读旧想法**。用「文献回顾」找回曾经反复翻阅的文献，或用「随机漫步」翻看过去的批注和笔记。
- **将月报或年报保存为分享卡片或 MP4 短视频**。阅读和导出时可分别开关配乐。年报短片用表盘、沙漏和树展示活跃时段、跨年回读和最长陪伴，不显示具体日期。视频在本机压缩，不含文献标题、姓名、标签或摘录。

<img src="doc/imgs/readme/activity-zhCN.png" width="840" alt="按文献分组的活动记录，以及活动类型、批注颜色和标签筛选">

<details>
<summary>查看里程碑和分享卡片</summary>

<img src="doc/imgs/readme/milestones-zhCN.png" width="840" alt="研究里程碑与等级进度">

<img src="doc/imgs/readme/share-zhCN.png" width="760" alt="包含活动统计、热力图和徽章的分享卡片">

</details>

## 安装与使用

1. 从 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 `.xpi` 文件。
2. 打开 Zotero 的 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**。

点击 **最近阅读** 下方的 **阅读历史**，或从侧栏底部打开研究面板。

## 数据与隐私

阅读记录保存在本地。匿名统计默认关闭。

文献雷达默认在发送前逐期确认。模型会收到研究画像（含代表性文献题名、关注词和排除词）、候选文献的题名和期刊，以及入围文献的摘要节选和文库中相关文献的题名。笔记、批注和全文留在本机。每期可能多次调用模型并产生费用。

如需定时和手动生成时都自动发送，请在「推荐设置」里核对模型并授权「AI 自动推荐」。也可以选择「仅本地筛选」，无需配置模型。

批注短标题是独立的 AI 功能，配置模型后默认自动生成。模型会收到划线原文、评论，有时还会收到同页相邻的划线。可在 **偏好设置 → AI** 中关闭自动生成。

[使用指南](doc/dashboard.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues) · [邮件联系](mailto:et_shaw@126.com) · [参与开发](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
