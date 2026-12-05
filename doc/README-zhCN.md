<p align="center">
  <img src="../addon/content/imgs/static_logo.png" width="45%" alt="ZoTracer" />
</p>

<p align="center">
  <img src="https://img.shields.io/github/license/etShaw-zh/zotracer?color=2E75B6" alt="License" />
  <img src="https://img.shields.io/badge/Zotero-7--10-green?style=flat-square&logo=zotero&logoColor=CC2936" alt="Zotero 7–10" />
  <img src="https://img.shields.io/github/stars/etShaw-zh/zotracer" alt="Stars" />
  <img src="https://img.shields.io/github/issues/etShaw-zh/zotracer" alt="Issues" />
  <img src="https://img.shields.io/github/issues-pr/etShaw-zh/zotracer" alt="Pull Requests" />
  <br />
  <img src="https://img.shields.io/github/downloads/etShaw-zh/zotracer/total?logo=github&color=2E75B6" alt="总下载量" />
  <img src="https://img.shields.io/github/downloads/etShaw-zh/zotracer/latest/total?color=2E75B6" alt="最新版本下载量" />
</p>

<p align="center">
  <a href="../README.md">English</a> | 简体中文
</p>

## 简介

**ZoTracer** 是一款本地优先的 [Zotero](https://www.zotero.org/) 研究活动面板插件（支持 Zotero 7–10）。它会在本机 SQLite 数据库中持续记录你的文献打开、翻页、批注、笔记与文库管理操作，并通过独立研究面板提供活跃热力图、分类目录统计、活跃排行、3D 里程碑徽章、RSS 文献订阅聚合，以及 CSV 和 [Flomo](https://flomoapp.com/) 导出能力。

> [!TIP]
>
> - 关注（Watch）本仓库即可第一时间接收修复与版本更新通知。
> - 也可以直接通过 [Zotero 插件市场](https://github.com/syt2/zotero-addons) 安装和更新 ZoTracer。

## 界面预览

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="imgs/overview-dark.jpg" />
    <source media="(prefers-color-scheme: light)" srcset="imgs/overview-light.jpg" />
    <img src="imgs/overview-light.jpg" alt="ZoTracer 研究概览" width="100%" />
  </picture>
</p>

<table>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="imgs/milestones-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="imgs/milestones-light.jpg" />
        <img src="imgs/milestones-light.jpg" alt="ZoTracer 个人里程碑" />
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="imgs/milestone-detail-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="imgs/milestone-detail-light.jpg" />
        <img src="imgs/milestone-detail-light.jpg" alt="ZoTracer 3D 里程碑徽章详情" />
      </picture>
    </td>
  </tr>
</table>

<details>
  <summary>展开对比浅色与深色主题</summary>
  <table>
    <tr>
      <td><img src="imgs/overview-light.jpg" alt="研究概览（浅色）" /></td>
      <td><img src="imgs/overview-dark.jpg" alt="研究概览（深色）" /></td>
    </tr>
    <tr>
      <td><img src="imgs/milestones-light.jpg" alt="个人里程碑（浅色）" /></td>
      <td><img src="imgs/milestones-dark.jpg" alt="个人里程碑（深色）" /></td>
    </tr>
    <tr>
      <td><img src="imgs/milestone-detail-light.jpg" alt="3D 徽章详情（浅色）" /></td>
      <td><img src="imgs/milestone-detail-dark.jpg" alt="3D 徽章详情（深色）" /></td>
    </tr>
  </table>
</details>

## 功能特性

### 工作区视图

- **研究概览**：26 周活跃热力图（点击任意日期即可下钻查看）、可展开的日/周/月活动趋势图、四类活动占比（_打开与翻页_、_批注_、_笔记_、_文库操作_）、每日明细表，以及支持逐级展开的 **分类目录** 堆叠统计图。
- **日历翻页与多维筛选**：支持按日、周、月、全部时间或自定义区间浏览，并可按文库范围（全部、个人研究、协作研究及指定群组文库）、活动类型、批注颜色和标签快速筛选。
- **活动记录**：按时间顺序展示详细交互记录，支持一键回到 Zotero 原文献，并可直接 **导出 CSV** 或 **发送到 Flomo**。
- **活跃排行**：按 **文献**、**作者**、**期刊** 统计活跃次数与占比，点击即可查看对应的历史活动记录。
- **个人里程碑**：基于全部本机正向活动自动计算 6 枚四阶徽章（_铜_、_银_、_金_、_钻石_）——_研究节律_、_文献足迹_、_重回想法_、_细读_、_落笔成思_、_稳定实践_，支持点击查看 **3D 可旋转徽章**、各等级达成日期与关联活动。

### 文献发现与导出

- **文献订阅**：聚合 Zotero 中记录的 RSS 订阅文献，支持多选来源筛选、按 DOI 合并重复来源、按标题/作者/期刊/来源搜索排序，并可在浏览器或 Zotero 中打开。
- **Flomo 与 CSV 导出**：将当前筛选出的批注与笔记一键同步至 [Flomo](https://flomoapp.com/)，或导出为 CSV 文件用于进一步整理分析。

### 个性化与本地数据

- **双语与主题切换**：支持 **浅色**、**深色**、**跟随系统** 主题，以及在面板 **偏好设置** 中切换 **跟随 Zotero**、**English** 或 **简体中文**。
- **数据库备份与迁移**：在面板 **偏好设置** 中即可查看本机数据库统计信息，并支持将 ZoTracer 数据导出备份或导入合并到另一台设备。

## 快速开始

1. 前往 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 `.xpi` 安装包（或通过 [Zotero 插件市场](https://github.com/syt2/zotero-addons) 安装）。
2. 在 Zotero 中打开 **工具 → 插件**，点击右上角齿轮图标，选择 **Install Plugin From File…** 安装插件。
3. 安装完成后，ZoTracer 会在后台自动记录你的文献阅读与整理活动。
4. 在 Zotero 左侧个人文库分类树中，点击 **最近阅读** 下方的 **阅读历史** 即可打开研究面板。
5. _（可选）_ 在 Zotero **设置 → ZoTracer** 中配置 Flomo Webhook 地址；在研究面板的 **偏好设置** 中可调整主题、界面语言、自动更新检查与数据库导入导出。

## 隐私与本地存储

- 所有活动记录均保存在 Zotero 配置目录中的本地数据库 `zotracer.sqlite` 内。
- ZoTracer 不会采集遥测数据，也不会上传你的文献、批注或笔记；只有当你主动点击 **发送到 Flomo** 时，所选内容才会发送到你配置的 Webhook 地址。
- 可选的匿名网络请求仅用于检查 GitHub Releases 更新（可在偏好设置中关闭）以及获取仓库公开 Star 数（缓存 6 小时）。

## 进阶文档与开发

- [研究面板说明](dashboard.md) — 日历翻页规则、里程碑阈值、分类目录统计与订阅逻辑
- [数据库设计说明](database.md) — 规范化 SQLite 表结构、迁移与本地存储机制
- [贡献指南](../CONTRIBUTING.md) — 提交规范与本地验证要求

本地构建与运行测试需要 **Node.js 24 及以上版本**（数据库测试使用内置 `node:sqlite`）：

```bash
npm install
npm test
npm run build
```

## 致谢

- [Zotero](https://www.zotero.org/)：开源文献管理软件
- [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template)：Zotero 插件开发模板与工具链
- [zotero-addons](https://github.com/syt2/zotero-addons)：社区 Zotero 插件市场
- [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins)：Zotero 插件中文社区

## 许可协议

本项目基于 [AGPL-3.0-or-later](../LICENSE) 开源协议发布，不提供任何形式的担保。

如需商业授权或其他许可形式，请联系 <et_shaw@126.com>。
