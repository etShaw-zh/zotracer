[English](README.md) | 简体中文

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview.jpg" width="880" alt="ZoTracer 研究面板：活动概览、热力图与趋势">
</p>

ZoTracer 把你的 Zotero 阅读、批注和笔记整理成一份本地研究面板：回顾任何时段的活动，看到注意力去向，也看见长期积累。

**[从 Releases 安装 →](https://github.com/etShaw-zh/zotracer/releases)** · [面板说明](doc/dashboard.md) · [数据与隐私](#数据与隐私)

## 可以做什么

- **回顾任意时段** — 按日、周、月、全部或自定义查看，并按类型、颜色或标签筛选。
- **在标题栏快速查看** — 今日、近 7 天、连续或累计指标一眼可见，点开可看详情。
- **找到关注重点** — 按收藏夹查看记录，并查看常回文献、作者和期刊。
- **记录积累** — 阅读、批注、笔记与成果的等级徽章。
- **重遇旧想法** — 回顾旧笔记与批注，或使用可选的 AI 洞察。
- **按自己的方式使用** — 跟随 Zotero 主题与语言，恢复历史，导入导出备份。

<img src="doc/imgs/readme/activity-zhCN.png" width="840" alt="按文献分组的活动记录，以及活动类型、批注颜色和标签筛选">

<img src="doc/imgs/readme/milestones-zhCN.png" width="840" alt="研究里程碑与等级进度">

<img src="doc/imgs/readme/share-zhCN.png" width="760" alt="包含活动统计、热力图和徽章的分享卡片">

<sub>截图使用演示数据。</sub>

## 安装

1. 到 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 **`.xpi`**。
2. 在 Zotero 中打开**工具 → 插件**，点击齿轮图标，选择 **Install Plugin From File…**。
3. 照常阅读、批注和记笔记，ZoTracer 会在后台记录。
4. 点击标题栏 ZoTracer 按钮展开研究导航；从侧栏底部进入研究面板，也可以点击**最近阅读**下方的**阅读历史**。

也收录于 [Zotero 插件市场](https://github.com/syt2/zotero-addons)。如需发送到 [Flomo](https://flomoapp.com/)，在 **Zotero 设置 → ZoTracer** 中填写 Webhook 地址。

## 数据与隐私

阅读轨迹、批注、笔记和备份都保存在本地。只有使用需要联网的功能时才会发起请求：

- **更新与星标** — 可选的版本检查与侧栏 Star 数使用 GitHub 公开接口。
- **AI 功能** — 研究洞察发送经你预览确认的材料。自动批注短标题会在后台将高亮原文和评论发送给已配置的模型，可在「偏好设置 → AI」关闭。不发送附件或 PDF 全文。
- **匿名使用统计** — 默认关闭，需主动开启；开启前可以预览发送内容。

## 开发

需要 Node.js 24+；数据库测试使用 `node:sqlite`。

```bash
npm ci
npm test
npm run build
```

[面板说明](doc/dashboard.md) · [徽章规则](doc/dashboard.md#tiered-badges) · [贡献指南](CONTRIBUTING.md) · [反馈问题](https://github.com/etShaw-zh/zotracer/issues)

在 `.env` 中填写 `AI_TEST_ENDPOINT`、`AI_TEST_MODEL` 和 `AI_TEST_API_KEY`，运行 `npm start` 后即可在「偏好设置 → AI」中查看配置。研究洞察和批注短标题共用这套配置。此时在 AI 面板保存的模型配置仅在本次开发会话中生效。修改 `.env` 后，请重新运行 `npm start`。

## 联系方式

有问题或建议，欢迎发邮件到 [et_shaw@126.com](mailto:et_shaw@126.com)。

## 协议

[AGPL-3.0-or-later](LICENSE)。基于 [Zotero](https://www.zotero.org/) 与 [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template) 构建；感谢 [zotero-addons](https://github.com/syt2/zotero-addons) 与 [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins) 社区。
