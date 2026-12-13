English | [简体中文](README-zhCN.md)

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview.jpg" width="880" alt="ZoTracer dashboard with activity overview, heatmap, and trend">
</p>

ZoTracer turns your Zotero activity into a private research dashboard: what you read, annotate, and note, where your attention goes, and how your work adds up over time.

**[Install from Releases →](https://github.com/etShaw-zh/zotracer/releases)** · [Dashboard guide](doc/dashboard.md) · [Privacy](#your-data-stays-local)

## What you can do

- **Review any period** — day, week, month, all time, or custom; filter by type, color, or tag.
- **Navigate annotations** — browse open documents in a persistent sidebar, preview comments, and jump straight to the original highlight.
- **Find your focus** — collection activity plus article, author, and journal rankings.
- **Mark progress** — tiered reading, annotation, note, and publication milestones.
- **Rediscover ideas** — revisit earlier notes and annotations, or try optional AI insights.
- **Make it yours** — Zotero theme and language, history recovery, and backup tools.

<img src="doc/imgs/readme/activity.png" width="840" alt="Activity grouped by article with type, color, and tag filters">

<img src="doc/imgs/readme/milestones.png" width="840" alt="Milestone badges with tier progress">

<img src="doc/imgs/readme/share.png" width="760" alt="Share card with activity stats, heatmap, and badges">

<sub>Screenshots use sample data.</sub>

## Install

1. Download the latest **`.xpi`** from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear, and choose **Install Plugin From File…**.
3. Read, annotate, and take notes as usual; ZoTracer records in the background.
4. Click the title-bar ZoTracer button for research navigation. Open Dashboard from its footer or **Reading History** below **Recently Read**.

Also available in [Zotero Add-ons](https://github.com/syt2/zotero-addons). To send activity to [Flomo](https://flomoapp.com/), add your webhook URL in **Zotero Settings → ZoTracer**.

## Your data stays local

Reading history, annotations, notes, and backups stay on your device. ZoTracer goes online only when you use a feature that needs it:

- **Updates and stars** — optional release checks and the sidebar star count use GitHub's public API.
- **AI features** — Insights sends the records you preview and approve. Automatic annotation titles send highlighted text and comments to your configured model in the background; turn this off in Settings → AI. Attachments and full PDFs are excluded.
- **Anonymous usage stats** — opt-in and off by default; you can preview the payload before enabling.

## Development

Node.js 24+; database tests use `node:sqlite`.

```bash
npm ci
npm test
npm run build
```

[Dashboard guide](doc/dashboard.md) · [Badge rules](doc/dashboard.md#tiered-badges) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/etShaw-zh/zotracer/issues)

Set `AI_TEST_ENDPOINT`, `AI_TEST_MODEL`, and `AI_TEST_API_KEY` in `.env` before running `npm start`. The AI settings, research insights, and annotation titles share this configuration. Changes saved in the AI panel apply only to this development session. Restart `npm start` to reload `.env`.

## Contact

Questions, problems, or feedback? Email [et_shaw@126.com](mailto:et_shaw@126.com).

## License

[AGPL-3.0-or-later](LICENSE). Built with [Zotero](https://www.zotero.org/) and [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template); thanks to the [zotero-addons](https://github.com/syt2/zotero-addons) and [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins) communities.
