[English](README.md) | 简体中文

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview-zhCN.jpg" width="760" alt="ZoTracer 在本地记录阅读、批注和笔记，用 AI 从订阅中生成文献日报，还能从状态栏查看活动和定位批注。">
</p>

ZoTracer 是一款开源 Zotero 插件，自动记录阅读、批注和笔记。你可以找回曾经划过的段落，从 RSS 订阅里挑选下一篇要读的论文，也可以回顾一整年的研究进展。

**[下载插件](https://github.com/etShaw-zh/zotracer/releases)** · [安装说明](#安装与使用) · [官网](https://zotracer.xiaojianjun.cn/zh.html) · [使用指南](doc/dashboard.md)

> 本文介绍 `main` 分支，截图使用示例数据。文献雷达、年报新章节和内置 MP4 编码器均在 [v2.2.0](https://github.com/etShaw-zh/zotracer/releases/tag/v2.2.0) 发布后加入。

## 用文献雷达挑选下一篇论文

[**文献雷达**](doc/dashboard.md#literature-radar) 将 Zotero 的 RSS 订阅整理成每天一期的文献日报。经你授权后，AI 先根据研究画像筛选新论文，再结合入围文献的摘要和文库中的相关题名，逐篇说明重点文献与你的研究有何关联、有哪些要点、可以怎么用。

<img src="doc/imgs/readme/radar-zhCN.png" width="840" alt="文献雷达左栏按日期显示日报和已读状态，右栏展示今日概览和重点文献">

1. 在 Zotero 中添加 RSS 订阅。打开 **文献雷达 → 研究画像**，核对近期重点、研究方法和代表性文献。
2. 在 **偏好设置 → AI** 中配置模型，回到文献雷达点击 **生成日报**，预览并确认要发送的内容。也可在 **推荐设置** 中选择 **仅本地筛选**，无需配置模型。
3. 在左栏选择日期，阅读当天的报告。展开摘要或查看文库里的关联文献，点击带箭头的标题即可在浏览器打开原文。

<details>
<summary>编辑研究画像，设置定时筛选</summary>

ZoTracer 根据近一年的个人文库活动，每周在本机更新画像建议。手动编辑过的栏目会保留，直到你选择「恢复自动更新」。还可以填写优先关注和排除的主题，调整推荐范围。

<img src="doc/imgs/readme/profile-zhCN.png" width="840" alt="可编辑的研究画像，包括长期方向、近期重点、研究方法、新兴趣和代表性文献">

首次生成日报或保存雷达设置后，ZoTracer 默认每天按本地时间 08:30 筛选文献。筛选时需要保持 Zotero 运行，可在「推荐设置」中调整时间和频率。定时筛选有推荐时，点击 Zotero 右上角的 ZoTracer，在「动态」中打开日报。同一天再次生成会更新原来的日报。

</details>

## 从批注回到原文

Zotero 右上角的 ZoTracer 状态栏可以显示今日活动数和连续活跃天数。点击状态栏，侧栏会按文献列出各个标签页中的批注。展开批注可预览原文和评论，点击标题即可跳回对应段落。切换标签页时，侧栏会保持打开。

<img src="doc/imgs/readme/status-widget-zhCN.png" width="840" alt="Zotero 阅读器右侧的批注导航，选中的「对话中的知识共建」对应左侧黄色高亮">

配置 AI 模型后，ZoTracer 可以为新旧批注生成便于搜索的短标题。没有评论的划线还可以配上 AI 简评。原批注保持不变。

## 重读过去的想法

在 **活动记录** 中按日期、标签或批注颜色查找记录。用 **文献回顾** 找回反复翻阅的论文，或用 **随机漫步** 重温过去的批注和笔记。

<img src="doc/imgs/readme/activity-zhCN.png" width="840" alt="按文献分组的活动记录，以及活动类型、批注颜色和标签筛选">

<details>
<summary>查看阅读趋势和高频关注</summary>

在 **研究概览** 中按时间段查看活动分布。切到 **高频关注**，可以按文献、作者或期刊查看排行。

<img src="doc/imgs/readme/overview-zhCN.png" width="840" alt="研究概览中的活动热力图、趋势图和常读文献">

<img src="doc/imgs/readme/rankings-zhCN.png" width="840" alt="高频关注中的文献排行，以及切换到作者和期刊的选项">

</details>

## 翻开月报和年报

在 [**里程碑**](doc/dashboard.md#periodic-reports) 中选择年份。年报会告诉你哪个时段最活跃、哪些论文隔年又翻开过、哪篇文献陪伴了你最久。点击年报日历里的书脊，还能翻开对应月份的报告。

<img src="doc/imgs/readme/milestones-zhCN.png" width="840" alt="里程碑页面中的年度纪念章、月报与年报入口以及累计解锁的徽章">

[**在官网体验示例年报**](https://zotracer.xiaojianjun.cn/zh.html#year-in-review)。在插件中展开「年度图鉴」，点击五款纪念章中的任意一款，即可查看获得条件和已解锁的年份。

月报和年报都可以保存为 PNG 分享卡片或竖屏 MP4 短片。播放年报和导出视频时可以分别开关配乐。视频在本机压缩，不含文献标题、姓名、标签或摘录。年报短片还会隐去具体日期。

<details>
<summary>查看研究面板的分享卡片</summary>

点击研究面板左下角的分享图标，还可以把热力图和选中的徽章放在一张卡片上。

<img src="doc/imgs/readme/share-zhCN.png" width="760" alt="包含活动统计、热力图和徽章的分享卡片">

</details>

## 安装与使用

1. 从 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 `.xpi` 文件。
2. 打开 Zotero 的 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**。

点击 **最近阅读** 下方的 **阅读历史**，或从侧栏底部打开研究面板。

## 数据与隐私

阅读记录保存在本地，匿名统计默认关闭。

- **文献雷达** 默认逐期确认。模型会收到研究画像（含代表性文献题名、关注词和排除词）、候选文献的题名和期刊，以及入围文献的摘要节选和文库中相关文献的题名。雷达不会发送笔记、批注或 PDF。每期可能多次调用模型并产生费用。如需在定时和手动生成时自动发送，请在「推荐设置」里核对模型并授权「AI 自动推荐」。
- **批注短标题** 单独运行。配置模型后，ZoTracer 默认自动发送划线原文和评论，有时还会附上同页相邻的划线。可在 **偏好设置 → AI** 中关闭自动生成。

[使用指南](doc/dashboard.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues) · [邮件联系](mailto:et_shaw@126.com) · [参与开发](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
