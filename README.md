<div align="center">

<img src="addon/content/icons/zotracer-mark.svg" width="64" height="64" alt="ZoTracer" />

# ZoTracer

**English** · [简体中文](doc/README-zhCN.md)

### Your Zotero research activity, in view

A local-first research dashboard for **Zotero 7–10** — featuring a 26-week activity heatmap, collection breakdowns, personal rankings, **6 tiered 3D milestone badges**, RSS subscription tracking, and CSV / [Flomo](https://flomoapp.com/) exports. Everything stays on your device.

[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-078866?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![Latest Release](https://img.shields.io/github/v/release/etShaw-zh/zotracer?style=flat-square&color=078866)](https://github.com/etShaw-zh/zotracer/releases)
[![Downloads](https://img.shields.io/github/downloads/etShaw-zh/zotracer/total?style=flat-square&logo=github&color=2E75B6)](https://github.com/etShaw-zh/zotracer/releases)
[![License](https://img.shields.io/github/license/etShaw-zh/zotracer?style=flat-square&color=555555)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/etShaw-zh/zotracer?style=social)](https://github.com/etShaw-zh/zotracer/stargazers)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/imgs/overview-dark.jpg" />
  <source media="(prefers-color-scheme: light)" srcset="doc/imgs/overview-light.jpg" />
  <img src="doc/imgs/overview-light.jpg" alt="ZoTracer Overview dashboard" width="900" />
</picture>

<br /><br />

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="doc/imgs/milestones-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="doc/imgs/milestones-light.jpg" />
        <img src="doc/imgs/milestones-light.jpg" alt="ZoTracer Milestones wall" />
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="doc/imgs/milestone-detail-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="doc/imgs/milestone-detail-light.jpg" />
        <img src="doc/imgs/milestone-detail-light.jpg" alt="ZoTracer 3D milestone detail dialog" />
      </picture>
    </td>
  </tr>
  <tr>
    <td><strong>Six Tiered Milestones</strong><br />Bronze, Silver, Gold, and Diamond badges computed from all-time local activity.</td>
    <td><strong>Interactive 3D Medallions</strong><br />Drag to spin, click to flip, inspect tier dates, and jump straight to related activities.</td>
  </tr>
</table>

<p>
  <img src="addon/content/badges/rhythm.png" alt="Research Rhythm" width="64" />&nbsp;
  <img src="addon/content/badges/papers.png" alt="Paper Trail" width="64" />&nbsp;
  <img src="addon/content/badges/return.png" alt="Return to Ideas" width="64" />&nbsp;
  <img src="addon/content/badges/reading.png" alt="Close Reading" width="64" />&nbsp;
  <img src="addon/content/badges/ink.png" alt="Thinking in Ink" width="64" />&nbsp;
  <img src="addon/content/badges/practice.png" alt="Steady Practice" width="64" />
</p>

**Earn badges from the way you actually research — no streak resets, no competition.**

<br />

<details>
  <summary>Compare Light and Dark themes side by side</summary>
  <br />
  <table>
    <tr>
      <td><img src="doc/imgs/overview-light.jpg" alt="Overview (Light)" /></td>
      <td><img src="doc/imgs/overview-dark.jpg" alt="Overview (Dark)" /></td>
    </tr>
    <tr>
      <td><img src="doc/imgs/milestones-light.jpg" alt="Milestones (Light)" /></td>
      <td><img src="doc/imgs/milestones-dark.jpg" alt="Milestones (Dark)" /></td>
    </tr>
    <tr>
      <td><img src="doc/imgs/milestone-detail-light.jpg" alt="3D Milestone Detail (Light)" /></td>
      <td><img src="doc/imgs/milestone-detail-dark.jpg" alt="3D Milestone Detail (Dark)" /></td>
    </tr>
  </table>
</details>

</div>

---

## Quick Start

> [!TIP]
> ZoTracer supports **Zotero 7–10** and is also listed in the [Zotero Add-ons](https://github.com/syt2/zotero-addons) market.

1. Download the latest `.xpi` file from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear icon, and select **Install Plugin From File…**.
3. Continue reading, annotating, and taking notes as usual—ZoTracer records activities automatically in the background.
4. Click **Reading History** directly beneath **Recently Read** in your personal library's collection tree to open the dashboard.
5. _(Optional)_ Add your Flomo Webhook URL in Zotero **Settings → ZoTracer**, or customize theme, language, update checks, and local database backups inside the dashboard **Settings** view.

---

## What's Inside

| View              | Highlights                                                                                                                                                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**      | 7-day / 30-day / daily average stats, 26-week clickable activity heatmap, expandable day/week/month trend chart, category split (_Opening and paging_, _Annotations_, _Notes_, _Library activity_), daily table, and drillable **Collections** stacked chart.               |
| **Activity**      | Chronological interaction log filtered by period (Day / Week / Month / All time / Custom), library scope (_All_ / _Personal Study_ / _Collaborative Research_), activity type, annotation color, and tags. One-click open in Zotero, **Export CSV**, and **Send to Flomo**. |
| **Rankings**      | Personal rankings by **Articles**, **Authors**, and **Journals** with activity share and instant drilldown to underlying records.                                                                                                                                           |
| **Milestones**    | Six four-tier minted medallions with an interactive 3D coin dialog, tier timeline, and evidence links.                                                                                                                                                                      |
| **Subscriptions** | Read-only view of recorded Zotero RSS feed articles with multi-select source chips, DOI-merged provenance, search, sorting, and open in browser or Zotero.                                                                                                                  |
| **Settings**      | **Light / Dark / System** theme, **Follow Zotero / English / 简体中文** language override, automatic update checks, debug logging, SQLite statistics, and **Export / Import** database backups.                                                                             |

---

## Milestones at a Glance

Every badge advances monotonically through four tiers using positive workspace activity recorded on this device:

| Badge               | What it tracks                           | Bronze | Silver | Gold | Diamond |
| ------------------- | ---------------------------------------- | -----: | -----: | ---: | ------: |
| **Research Rhythm** | Distinct active dates                    |      7 |     30 |  100 |     365 |
| **Paper Trail**     | Distinct articles interacted with        |     10 |     50 |  200 |     800 |
| **Return to Ideas** | Articles revisited on ≥ 3 distinct dates |      3 |     15 |   50 |     150 |
| **Close Reading**   | Distinct annotated articles              |      5 |     25 |  100 |     300 |
| **Thinking in Ink** | Distinct dates with note activity        |      3 |     15 |   60 |     180 |
| **Steady Practice** | Calendar weeks with ≥ 3 active days      |      2 |      8 |   26 |      78 |

---

## Privacy & Local Storage

- **100% local database**: All recorded history lives in `zotracer.sqlite` inside your Zotero profile directory and can be exported or merged across devices from **Settings**.
- **No telemetry**: ZoTracer never uploads your library items, annotations, or notes—data only leaves your machine when you explicitly click **Send to Flomo**.
- **Minimal optional requests**: Anonymous checks against GitHub Releases for plugin updates (can be turned off in Settings) and the public repository star count (cached for 6 hours).

---

## Documentation & Development

- [Dashboard guide](doc/dashboard.md) — calendar navigation, badge rules, collection rollups, and subscriptions
- [Database architecture](doc/database.md) — normalized SQLite schema, migrations, and storage model
- [Contributing](CONTRIBUTING.md) — commit conventions and verification guidelines

Local tests and builds require **Node.js 24+** (for `node:sqlite`):

```bash
npm install
npm test
npm run build
```

---

## Acknowledgments & License

Built for [Zotero](https://www.zotero.org/) with [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template), distributed alongside [zotero-addons](https://github.com/syt2/zotero-addons) and [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins).

Licensed under [AGPL-3.0-or-later](LICENSE). No warranties are provided. For alternative licensing inquiries, contact <et_shaw@126.com>.

<p align="center">
  <sub>If ZoTracer helps you stay in touch with your research, consider starring the repository on GitHub.</sub>
</p>
