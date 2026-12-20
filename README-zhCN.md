[English](README.md) | 简体中文

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview-zhCN.jpg" width="760" alt="ZoTracer 在本地记录阅读、批注和笔记，用 AI 从订阅中生成文献日报，还能从状态栏查看活动和定位批注。">
</p>

ZoTracer 是一款开源 Zotero 插件，自动记录阅读、批注和笔记。你可以找回曾经划过的段落，从 RSS 订阅里挑选下一篇要读的论文，也可以回顾一整年的研究进展。

**[下载插件](https://github.com/etShaw-zh/zotracer/releases)** · [安装说明](#安装与使用) · [官网](https://zotracer.xiaojianjun.cn/zh.html) · [使用指南](doc/guide-zhCN.md)

> 截图使用 `main` 分支和示例数据。文献雷达、年报新章节和内置 MP4 编码器均在 [v2.2.0](https://github.com/etShaw-zh/zotracer/releases/tag/v2.2.0) 发布后加入。

## 功能一览

点击截图查看原图，点击功能名称查看用法。

<table>
  <tr>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/status-widget-zhCN.png"><img src="doc/imgs/readme/status-widget-zhCN.png" width="220" alt="Zotero 阅读器右侧的批注导航，选中的「对话中的知识共建」对应左侧黄色高亮"></a><br>
      <a href="doc/guide-zhCN.md#找回一条批注"><small><strong>批注导航</strong></small></a>
    </td>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/activity-zhCN.png"><img src="doc/imgs/readme/activity-zhCN.png" width="220" alt="按文献分组的活动记录，以及活动类型、批注颜色和标签筛选"></a><br>
      <a href="doc/guide-zhCN.md#查看阅读记录"><small><strong>活动记录</strong></small></a>
    </td>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/overview-zhCN.png"><img src="doc/imgs/readme/overview-zhCN.png" width="220" alt="研究概览中的活动热力图、趋势图和常读文献"></a><br>
      <a href="doc/guide-zhCN.md#查看阅读记录"><small><strong>研究概览</strong></small></a>
    </td>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/rankings-zhCN.png"><img src="doc/imgs/readme/rankings-zhCN.png" width="220" alt="高频关注中的文献排行，以及切换到作者和期刊的选项"></a><br>
      <a href="doc/guide-zhCN.md#查看阅读记录"><small><strong>高频关注</strong></small></a>
    </td>
  </tr>
  <tr>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/radar-zhCN.png"><img src="doc/imgs/readme/radar-zhCN.png" width="220" alt="文献雷达左栏按日期显示日报和已读状态，右栏展示今日概览和重点文献"></a><br>
      <a href="doc/guide-zhCN.md#生成文献日报"><small><strong>文献雷达</strong></small></a>
    </td>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/profile-zhCN.png"><img src="doc/imgs/readme/profile-zhCN.png" width="220" alt="可编辑的研究画像，包括长期方向、近期重点、研究方法、新兴趣和代表性文献"></a><br>
      <a href="doc/guide-zhCN.md#生成文献日报"><small><strong>研究画像</strong></small></a>
    </td>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/milestones-zhCN.png"><img src="doc/imgs/readme/milestones-zhCN.png" width="220" alt="里程碑页面中的年度纪念章、月报与年报入口以及累计解锁的徽章"></a><br>
      <a href="doc/guide-zhCN.md#回顾与分享"><small><strong>里程碑</strong></small></a>
    </td>
    <td width="25%" align="center" valign="bottom">
      <a href="doc/imgs/readme/share-zhCN.png"><img src="doc/imgs/readme/share-zhCN.png" width="220" alt="包含活动统计、热力图和徽章的分享卡片"></a><br>
      <a href="doc/guide-zhCN.md#回顾与分享"><small><strong>分享卡片</strong></small></a>
    </td>
  </tr>
</table>

- **找回批注**　从 Zotero 右上角的 ZoTracer 打开「导航」，点击批注标题跳回原文。记不清是哪篇论文时，在「活动记录」中按日期、标签或颜色筛选。
- **挑选论文**　文献雷达根据研究画像，从 Zotero 的 RSS 订阅生成日报。AI 会说明推荐理由，并列出文库里的相关论文。你也可以选择仅在本机筛选。
- **回顾研究**　在「里程碑」翻开月报和年报，查看年度纪念章。年报会告诉你何时最活跃、哪些论文跨年重读过、哪篇陪伴你最久。[体验示例年报](https://zotracer.xiaojianjun.cn/zh.html#year-in-review)
- **分享报告**　在本机将月报或年报保存为 PNG 卡片或竖屏 MP4 短片。播放和导出可分别开关配乐。

## 安装与使用

1. 从 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 `.xpi` 文件。
2. 打开 Zotero 的 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**。
3. 点击 Zotero 右上角的 **ZoTracer**，在侧栏底部选择 **打开研究面板**。也可从 **最近阅读** 下方的 **阅读历史** 进入。

## 数据与隐私

阅读记录保存在本地，匿名统计默认关闭。

- **文献雷达** 默认逐期确认。模型会收到研究画像（含代表性文献题名、关注词和排除词）、候选文献的题名和期刊，以及入围文献的摘要节选和文库中相关文献的题名。雷达不会发送笔记、批注或 PDF。每期可能多次调用模型并产生费用。如需在定时和手动生成时自动发送，请在「推荐设置」里核对模型并授权「AI 自动推荐」。
- **批注短标题** 单独运行。配置模型后，ZoTracer 默认自动发送划线原文和评论，有时还会附上同页相邻的划线。可在 **偏好设置 → AI** 中关闭自动生成。

[使用指南](doc/guide-zhCN.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues) · [邮件联系](mailto:et_shaw@126.com) · [参与开发](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
