<p align="center">
  <img src="addon/content/imgs/static_logo.png" width="45%" alt="ZoTracer" />
</p>

<p align="center">
  <img src="https://img.shields.io/github/license/etShaw-zh/zotracer?color=2E75B6" alt="License" />
  <img src="https://img.shields.io/badge/Zotero-7--10-green?style=flat-square&logo=zotero&logoColor=CC2936" alt="Zotero 7–10" />
  <img src="https://img.shields.io/github/stars/etShaw-zh/zotracer" alt="Stars" />
  <img src="https://img.shields.io/github/issues/etShaw-zh/zotracer" alt="Issues" />
  <img src="https://img.shields.io/github/issues-pr/etShaw-zh/zotracer" alt="Pull Requests" />
  <br />
  <img src="https://img.shields.io/github/downloads/etShaw-zh/zotracer/total?logo=github&color=2E75B6" alt="Total downloads" />
  <img src="https://img.shields.io/github/downloads/etShaw-zh/zotracer/latest/total?color=2E75B6" alt="Latest release downloads" />
</p>

<p align="center">
  English | <a href="doc/README-zhCN.md">简体中文</a>
</p>

## Overview

**ZoTracer** is a local-first research activity dashboard for [Zotero](https://www.zotero.org/) (Zotero 7–10). It records your everyday reading, annotation, note-taking, and library interactions in a local SQLite database and turns them into a dedicated workspace with activity heatmaps, collection breakdowns, rankings, tiered milestone badges, RSS subscription tracking, and exports to CSV or [Flomo](https://flomoapp.com/).

> [!TIP]
>
> - Watch this repository to follow fixes and releases.
> - You can also install ZoTracer through the [Zotero Add-ons](https://github.com/syt2/zotero-addons) market.

## Screenshots

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="doc/imgs/overview-dark.jpg" />
    <source media="(prefers-color-scheme: light)" srcset="doc/imgs/overview-light.jpg" />
    <img src="doc/imgs/overview-light.jpg" alt="ZoTracer Overview dashboard" width="100%" />
  </picture>
</p>

<table>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="doc/imgs/milestones-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="doc/imgs/milestones-light.jpg" />
        <img src="doc/imgs/milestones-light.jpg" alt="ZoTracer Milestones view" />
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="doc/imgs/milestone-detail-dark.jpg" />
        <source media="(prefers-color-scheme: light)" srcset="doc/imgs/milestone-detail-light.jpg" />
        <img src="doc/imgs/milestone-detail-light.jpg" alt="ZoTracer 3D milestone badge detail" />
      </picture>
    </td>
  </tr>
</table>

<details>
  <summary>View both Light and Dark themes</summary>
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

## Features

### Workspace Views

- **Overview**: 26-week activity heatmap (click any day to inspect), expandable daily/weekly/monthly trend chart, category distribution (_Opening and paging_, _Annotations_, _Notes_, _Library activity_), daily breakdown table, and hierarchical **Collections** activity chart.
- **Calendar & Multi-Dimensional Filtering**: Navigate by Day, Week, Month, All time, or Custom date range, and filter by library scope (_All_, _Personal Study_, _Collaborative Research_ / specific group libraries), activity type, annotation color, and searchable tags.
- **Activity**: Chronological interaction log with one-click jump back to the original item in Zotero, plus **Export CSV** and **Send to Flomo**.
- **Rankings**: Personal rankings by **Articles**, **Authors**, and **Journals** with activity share and drilldown to underlying records.
- **Milestones**: Six four-tier badges (_Bronze_, _Silver_, _Gold_, _Diamond_) derived from all-time local activity (_Research Rhythm_, _Paper Trail_, _Return to Ideas_, _Close Reading_, _Thinking in Ink_, _Steady Practice_), complete with an interactive 3D coin detail view, tier dates, and contributing activity records.

### Discovery & Workflow

- **Subscriptions**: Read-only view of recorded Zotero RSS feed articles with multi-select source chips, DOI-based source deduplication, keyword search (title, author, journal, source), and direct links to open in the browser or Zotero.
- **Flomo & CSV Export**: Send filtered annotations and notes to [Flomo](https://flomoapp.com/) via webhook, or export filtered activity logs to CSV.

### Personalization & Local Data

- **Bilingual & Themed UI**: Switch between **Light**, **Dark**, and **System** themes, and choose **Follow Zotero**, **English**, or **简体中文** inside the dashboard **Settings** view.
- **Database Backup & Migration**: Inspect local SQLite statistics and export or import (merge) your ZoTracer database across devices directly from **Settings**.

## Quick Start

1. Download the latest `.xpi` package from [Releases](https://github.com/etShaw-zh/zotracer/releases) (or install via [Zotero Add-ons](https://github.com/syt2/zotero-addons)).
2. In Zotero, open **Tools → Plugins**, click the gear icon, and choose **Install Plugin From File…**.
3. Once installed, ZoTracer automatically records your Zotero research activities in the background.
4. Open the dashboard by clicking **Reading History** directly beneath **Recently Read** in your personal library's collection tree.
5. _(Optional)_ Configure your Flomo Webhook URL under Zotero **Settings → ZoTracer**, or adjust theme, language, update checks, and data backups inside the dashboard **Settings** view.

## Privacy & Local Storage

- All activity history is stored locally in `zotracer.sqlite` inside your Zotero profile directory.
- ZoTracer does not collect telemetry or upload your library, annotations, or notes—data only leaves your device if you explicitly trigger **Send to Flomo**.
- Optional anonymous network requests are limited to checking GitHub Releases for plugin updates (can be disabled in Settings) and fetching the public GitHub star count (cached for 6 hours).

## Documentation & Development

- [Dashboard guide](doc/dashboard.md) — calendar rules, milestone thresholds, collections rollup, and subscriptions behavior
- [Database architecture](doc/database.md) — normalized SQLite schema, migration, and local storage details
- [Contributing](CONTRIBUTING.md) — commit conventions and verification guidelines

Building and running tests locally requires **Node.js 24 or newer** (used for `node:sqlite` tests):

```bash
npm install
npm test
npm run build
```

## Acknowledgments

- [Zotero](https://www.zotero.org/): Open-source reference management software
- [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template): Zotero plugin scaffold and toolkit ecosystem
- [zotero-addons](https://github.com/syt2/zotero-addons): Community Zotero plugin market
- [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins): Chinese community for Zotero plugins

## License

Licensed under [AGPL-3.0-or-later](LICENSE). No warranties are provided.

For alternative licensing inquiries, contact <et_shaw@126.com>.
