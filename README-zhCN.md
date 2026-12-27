[English](README.md) | 简体中文

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7–11](https://img.shields.io/badge/Zotero-7%E2%80%9311-green)](https://www.zotero.org)

在 Zotero 中记录研究轨迹，洞察研究兴趣，发现相关文献，并与 AI 助手协同开展研究。

ZoTracer 是一款开源 Zotero 插件，自动记录你的阅读、批注和笔记。**3.0 新增[内置 MCP 服务](doc/guide-zhCN.md#接入-zotracer-mcp)和[学术技能](doc/guide-zhCN.md#学术技能)**，让 AI 助手结合你读过的论文和批注，帮你比较研究方法、起草笔记。

<p align="center">
  <a href="https://zotracer.xiaojianjun.cn/media/promo-landscape.mp4" title="播放有声演示（28 秒）">
    <picture>
      <source media="(prefers-reduced-motion: no-preference)" type="image/webp" srcset="doc/imgs/readme/promo-preview-zhCN.webp">
      <img src="doc/imgs/readme/promo-cover-zhCN.jpg" width="760" alt="观看 ZoTracer 有声演示（28 秒），了解阅读与 Agent 活动、文献雷达和批注导航。">
    </picture>
  </a>
  <br>
  28 秒演示 · <a href="https://zotracer.xiaojianjun.cn/media/promo-landscape.mp4">横屏</a> · <a href="https://zotracer.xiaojianjun.cn/media/promo-portrait.mp4">竖屏</a>
</p>

**[下载插件](https://github.com/etShaw-zh/zotracer/releases)** · [安装说明](#安装与使用) · [官网](https://zotracer.xiaojianjun.cn/zh.html) · [使用指南](doc/guide-zhCN.md)

> 使用指南和截图以当前开发版为准，截图使用示例数据。正式版的部分功能和入口可能有所不同。

## 用 ZoTracer 3.0 比较两篇论文

1. **连接文库**　在研究面板的 **工具 → 连接器** 中开启 **ZoTracer MCP**，与 AI 助手配对。助手就能检索个人文库，查阅 PDF 文本、批注和笔记。要按最近阅读的顺序找论文，还需开启 **读取研究画像、活动和文献雷达**。
2. **安装学术技能**　在 **工具 → 学术技能** 中为同一个助手安装 **文献随记**。它会引导助手区分论文原文、你的批注和自己的推断。你也可以为多个助手批量安装或更新技能。

把下面的请求发给助手即可试用，无需开启写入权限。

> 我最近读的两篇论文在样本选择和研究方法上有什么差异？请结合我的批注，起草一条对照笔记，分别标明出处。先在对话里给我看草稿。

## 功能一览

点击截图查看原图，点击功能名称查看用法。

<table>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/status-widget-zhCN.png"><img src="doc/imgs/readme/status-widget-zhCN.png" width="100%" alt="Zotero 阅读器右侧的批注导航，选中的「对话中的知识共建」对应左侧黄色高亮"></a><br>
      <a href="doc/guide-zhCN.md#状态栏导航与动态"><strong>批注导航</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/activity-zhCN.png"><img src="doc/imgs/readme/activity-zhCN.png" width="100%" alt="按文献分组的活动明细及类型、颜色和标签筛选"></a><br>
      <a href="doc/guide-zhCN.md#活动明细"><strong>活动明细</strong></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/overview-zhCN.png"><img src="doc/imgs/readme/overview-zhCN.png" width="100%" alt="活动概览中的矩形树图、收藏夹统计和 Agent 活动"></a><br>
      <a href="doc/guide-zhCN.md#活动概览"><strong>活动概览</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/rankings-zhCN.png"><img src="doc/imgs/readme/rankings-zhCN.png" width="100%" alt="高频关注中的文献排行，以及切换到作者和期刊的选项"></a><br>
      <a href="doc/guide-zhCN.md#高频关注"><strong>高频关注</strong></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/radar-zhCN.png"><img src="doc/imgs/readme/radar-zhCN.png" width="100%" alt="文献雷达左栏按日期显示日报和已读状态，右栏展示今日概览和重点文献"></a><br>
      <a href="doc/guide-zhCN.md#文献雷达"><strong>文献雷达</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/profile-zhCN.png"><img src="doc/imgs/readme/profile-zhCN.png" width="100%" alt="可编辑的研究画像，包括长期方向、近期重点、研究方法、新兴趣和代表性文献"></a><br>
      <a href="doc/guide-zhCN.md#研究画像"><strong>研究画像</strong></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/milestones-zhCN.png"><img src="doc/imgs/readme/milestones-zhCN.png" width="100%" alt="里程碑页面中的年度纪念章、月报与年报入口以及累计解锁的徽章"></a><br>
      <a href="doc/guide-zhCN.md#里程碑"><strong>里程碑</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/share-zhCN.png"><img src="doc/imgs/readme/share-zhCN.png" width="100%" alt="研究卡片预览中的活动统计、Agent 图标、热力图和累计徽章"></a><br>
      <a href="doc/guide-zhCN.md#分享研究卡片"><strong>分享卡片</strong></a>
    </td>
  </tr>
</table>

- **找回批注**　从 Zotero 右上角的 ZoTracer 打开「导航」，点击批注标题跳回原文。记不清是哪篇论文时，在「活动明细」中按日期、标签或颜色筛选。
- **核对 Agent 活动**　开启 [MCP 或本地 API 追踪](doc/guide-zhCN.md#连接器)后，可在「活动概览」按客户端查看调用。点击客户端可核对每次调用和关联文献。
- **挑选论文**　文献雷达根据研究画像，从 Zotero 的 RSS 订阅生成日报。AI 会说明推荐理由，并列出文库里的相关论文。你也可以选择仅在本机筛选。
- **回顾研究**　在「里程碑」翻开月报和年报，查看年度纪念章。年报会告诉你何时最活跃、哪些论文跨年重读过、哪篇陪伴你最久。[体验示例年报](https://zotracer.xiaojianjun.cn/zh.html#year-in-review)
- **分享报告**　在本机将月报或年报保存为 PNG 卡片或竖屏 MP4 短片。播放和导出可分别开关配乐。要分享 Agent 活动，请使用面板左下角的[研究卡片](doc/guide-zhCN.md#分享研究卡片)。

## 安装与使用

1. 从 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 `.xpi` 文件。
2. 打开 Zotero 的 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**。
3. 点击 Zotero 右上角的 **ZoTracer**，在侧栏底部选择 **打开研究面板**。也可从 **最近阅读** 下方的 **阅读历史** 进入。

## 数据与隐私

ZoTracer 将阅读记录保存在本机的 Zotero 数据目录中。

- **ZoTracer MCP** 默认关闭。安装技能不会自动连接 Zotero。配对后，助手会收到查询结果。「读取研究画像、活动和文献雷达」和「新增文献和笔记」两项权限默认关闭，分别设置，对所有已配对的助手生效。每次写入还需你在 Zotero 中确认。
- **Agent 追踪** 可单独设置。启用本地 API 追踪后，其他应用成功查询文献也可能计入 AI 科研。ZoTracer 不在这些本地 API 调用记录中保存搜索词和文献内容。
- **文献雷达** 默认逐期确认。模型会收到研究画像（含代表性文献题名、关注词和排除词）、候选文献的题名和期刊，以及入围文献的摘要节选和文库中相关文献的题名。雷达不会发送笔记、批注或 PDF。每期可能多次调用模型并产生费用。如需在定时和手动生成时自动发送，请在「推荐设置」里核对模型并授权「AI 自动推荐」。
- **批注短标题** 单独运行。配置模型后，ZoTracer 默认自动发送划线原文和评论，有时还会附上同页相邻的划线。可在 **偏好设置 → AI** 中关闭自动生成。

[使用指南](doc/guide-zhCN.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues) · [邮件联系](mailto:et_shaw@126.com) · [参与开发](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
