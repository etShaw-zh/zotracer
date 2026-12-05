<div align="center">

<img src="../addon/content/icons/zotracer-mark.svg" width="64" height="64" alt="ZoTracer" />

# ZoTracer

[English](../README.md) · **简体中文**

### 你的 Zotero 研究轨迹，一目了然

专为 **Zotero 7–10** 打造的本地优先研究活动面板 —— 提供 26 周活跃热力图、分类目录统计、活跃排行、**6 枚四阶 3D 里程碑徽章**、RSS 文献订阅聚合，以及 CSV / [Flomo](https://flomoapp.com/) 导出。所有记录完全留在本地。

[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-078866?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![最新版本](https://img.shields.io/github/v/release/etShaw-zh/zotracer?style=flat-square&color=078866)](https://github.com/etShaw-zh/zotracer/releases)
[![下载量](https://img.shields.io/github/downloads/etShaw-zh/zotracer/total?style=flat-square&logo=github&color=2E75B6)](https://github.com/etShaw-zh/zotracer/releases)
[![License](https://img.shields.io/github/license/etShaw-zh/zotracer?style=flat-square&color=555555)](../LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/etShaw-zh/zotracer?style=social)](https://github.com/etShaw-zh/zotracer/stargazers)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="imgs/overview-dark.jpg" />
  <source media="(prefers-color-scheme: light)" srcset="imgs/overview-light.jpg" />
  <img src="imgs/overview-light.jpg" alt="ZoTracer 研究概览" width="900" />
</picture>

<br /><br />

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="imgs/milestones-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="imgs/milestones-light.jpg" />
        <img src="imgs/milestones-light.jpg" alt="ZoTracer 个人里程碑" />
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="imgs/milestone-detail-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="imgs/milestone-detail-light.jpg" />
        <img src="imgs/milestone-detail-light.jpg" alt="ZoTracer 3D 里程碑徽章详情" />
      </picture>
    </td>
  </tr>
  <tr>
    <td><strong>六枚四阶里程碑徽章</strong><br />基于全部本机正向活动自动计算铜、银、金、钻石四阶品级。</td>
    <td><strong>交互式 3D 铸造圆章</strong><br />支持拖拽旋转、点击翻转背面铭文、查看各阶达成日期并直达关联活动。</td>
  </tr>
</table>

<p>
  <img src="../addon/content/badges/rhythm.png" alt="研究节律" width="64" />&nbsp;
  <img src="../addon/content/badges/papers.png" alt="文献足迹" width="64" />&nbsp;
  <img src="../addon/content/badges/return.png" alt="重回想法" width="64" />&nbsp;
  <img src="../addon/content/badges/reading.png" alt="细读" width="64" />&nbsp;
  <img src="../addon/content/badges/ink.png" alt="落笔成思" width="64" />&nbsp;
  <img src="../addon/content/badges/practice.png" alt="稳定实践" width="64" />
</p>

**徽章记录你真实的日常研究实践 —— 没有连续打卡焦虑，仅保存在本机。**

<br />

<details>
  <summary>展开并排对比浅色与深色主题</summary>
  <br />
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

</div>

---

## 快速开始

> [!TIP]
> ZoTracer 支持 **Zotero 7–10**，也可以直接通过 [Zotero 插件市场](https://github.com/syt2/zotero-addons) 安装和更新。

1. 前往 [Releases](https://github.com/etShaw-zh/zotracer/releases) 下载最新的 `.xpi` 安装包。
2. 在 Zotero 中打开 **工具 → 插件**，点击右上角齿轮图标，选择 **Install Plugin From File…** 完成安装。
3. 正常阅读、批注与记笔记即可，ZoTracer 会在后台自动记录活动。
4. 在 Zotero 左侧个人文库分类树中，点击 **最近阅读** 下方的 **阅读历史** 打开研究面板。
5. _（可选）_ 在 Zotero **设置 → ZoTracer** 中填写 Flomo Webhook 地址；在面板的 **偏好设置** 中可切换主题、界面语言、自动更新检查以及导入/导出本地数据库。

---

## 功能一览

| 页面           | 核心能力                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **研究概览**   | 7 天 / 30 天 / 日均活动统计、26 周可点击活跃热力图、可展开日/周/月趋势图、四类活动分布（_打开与翻页_、_批注_、_笔记_、_文库操作_）、每日明细表，以及支持逐级展开的 **分类目录** 堆叠图。          |
| **活动记录**   | 按日 / 周 / 月 / 全部时间 / 自定义区间翻页，支持按文库范围（全部 / 个人研究 / 协作研究及指定群组）、活动类型、批注颜色和标签筛选；一键回到 Zotero 原文献，支持 **导出 CSV** 与 **发送到 Flomo**。 |
| **活跃排行**   | 按 **文献**、**作者**、**期刊** 统计活跃度与占比，点击即可下钻查看对应活动记录。                                                                                                                  |
| **个人里程碑** | 6 枚四阶铸造金属圆章，点击打开 3D 可旋转详情弹窗、等级历程轨道与贡献活动列表。                                                                                                                    |
| **文献订阅**   | 汇总 Zotero RSS 订阅记录，支持多选来源筛选、按 DOI 合并重复来源、关键词检索排序，并可在浏览器或 Zotero 中打开。                                                                                   |
| **偏好设置**   | **浅色 / 深色 / 跟随系统** 主题、**跟随 Zotero / English / 简体中文** 界面语言、自动检查更新、调试日志、SQLite 数据库统计与 **导出 / 导入** 备份合并。                                            |

---

## 里程碑一览

所有徽章均基于本机记录的非 RSS 正向活动单调递进（不会因断签清零）：

| 徽章         | 统计指标                        |  铜 |  银 |  金 | 钻石 |
| ------------ | ------------------------------- | --: | --: | --: | ---: |
| **研究节律** | 活跃天数                        |   7 |  30 | 100 |  365 |
| **文献足迹** | 交互过的不同文献数              |  10 |  50 | 200 |  800 |
| **重回想法** | 至少在 3 个不同日期重访的文献数 |   3 |  15 |  50 |  150 |
| **细读**     | 创建或修改过批注的文献数        |   5 |  25 | 100 |  300 |
| **落笔成思** | 创建或修改过笔记的日期数        |   3 |  15 |  60 |  180 |
| **稳定实践** | 至少有 3 个活跃日的自然周数     |   2 |   8 |  26 |   78 |

---

## 隐私与本地存储

- **完全本地数据库**：全部活动记录保存在 Zotero 配置目录中的 `zotracer.sqlite`，可通过 **偏好设置** 随时导出备份或导入合并到其他设备。
- **零遥测上报**：不上传任何文献、批注或笔记；只有当你主动点击 **发送到 Flomo** 时，所选内容才会发送到你配置的 Webhook 地址。
- **最小化可选网络请求**：仅用于检查 GitHub Releases 更新（可在偏好设置中关闭）以及拉取仓库公开 Star 数（缓存 6 小时）。

---

## 文档与开发

- [研究面板说明](dashboard.md) — 日历翻页规则、里程碑阈值、分类目录统计与订阅逻辑
- [数据库设计说明](database.md) — 规范化 SQLite 表结构、迁移与存储机制
- [贡献指南](../CONTRIBUTING.md) — 提交规范与验证要求

本地运行测试与构建需要 **Node.js 24+**（数据库测试使用 `node:sqlite`）：

```bash
npm install
npm test
npm run build
```

---

## 致谢与协议

基于 [Zotero](https://www.zotero.org/) 与 [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template) 构建，感谢 [zotero-addons](https://github.com/syt2/zotero-addons) 与 [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins) 社区的支持。

本项目采用 [AGPL-3.0-or-later](../LICENSE) 开源协议发布，不提供任何形式的担保。如需商业授权或其他许可形式，请联系 <et_shaw@126.com>。

<p align="center">
  <sub>如果 ZoTracer 让你的研究过程更有条理，欢迎在 GitHub 点一个 Star。</sub>
</p>
