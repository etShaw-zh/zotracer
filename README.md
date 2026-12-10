English | [简体中文](doc/README-zhCN.md)

# ZoTracer

[![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=logo=github)](https://github.com/windingwind/zotero-plugin-template)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![zotero target version](https://img.shields.io/badge/Zotero-7+-green?style=&logo=zotero&logoColor=CC2936)](https://www.zotero.org)
[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![CI](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml/badge.svg)](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml)
[![Issues](https://img.shields.io/github/issues/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/issues)
[![Pulls](https://img.shields.io/github/issues-pr/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/pulls)

<img src="doc/imgs/social-preview.jpg" alt="ZoTracer overview with research activity trends and calendar heatmap" width="1000" />

## Review your research activity

ZoTracer records reading, annotations, notes, and library edits in Zotero. A calendar heatmap, trend charts, and category breakdowns help you review your research activity and find earlier records.

## Check your activity at a glance

A compact summary sits in the title bar, left of the sync button. It shows the two metrics you choose — today's count, the rolling week, your streak, the lifetime total or active days — and updates as you read. Click it for a popover with today, 7 days and 30 days, a half-year heatmap, a 14-day trend, your three most recent articles with their activity mix, and the busiest collections.

<img src="doc/imgs/readme/status-widget.png" alt="Title-bar activity summary with its popover: totals, activity heatmap, trend chart, recent articles and top collections" width="520" />

Show it, hide it, and pick both metrics in the dashboard's **Settings → Status bar** section.

## Find activity records

Choose **Day, Week, Month, All time, or a Custom range**, and use date navigation to move between adjacent periods. Select **All, Personal, or Group** in the toolbar to choose which libraries to include.

Consecutive operations on the same article appear together. Filter Activity by category or annotation color. Expand **Tags** to search a list ordered by activity count. Open the original item in Zotero to continue reading.

<img src="doc/imgs/readme/activity.png" alt="Grouped article activity with inline category and color filters and tag activity counts" width="1000" />

Export the filtered activity records as **CSV**, or manually send them to your [Flomo](https://flomoapp.com/) webhook for later review.

## Explore your research interests

View activity by **collection**, expand subcollections, and open their activity records. **Top Focus** ranks **Articles, Authors, and Journals** to show which papers and sources you return to most often.

<img src="doc/imgs/readme/rankings.png" alt="Top Focus author rankings with compact article, author and journal switches" width="1000" />

<details>
<summary>Explore collection branches</summary>

<img src="doc/imgs/readme/collections.png" alt="Collection activity breakdown with a branch expanded" width="1000" />

</details>

## Revisit ideas and discover connections

**Rediscover** shows earlier notes and annotations. **Wander** presents one random fragment at a time, alongside its article and tags. Move to the next fragment, expand related activity records, or open the original item or annotation in Zotero.

<img src="doc/imgs/readme/wander.png" alt="Wander reading card with a recorded annotation, source article and context actions" width="1000" />

Choose notes and annotations from your personal library, shared group-library materials, or recorded subscription titles. RSS subscriptions are managed in Zotero; subscription materials contain title information only.

**Insights** uses an AI service you configure to explore connections between selected materials. The service must support an OpenAI-compatible API. Configure the provider, model, and API key in **Settings → AI**; the key is stored in Zotero’s local credential vault.

Open **New insight**, choose a time range, source, and records, then review the preview before sending. Results include the supporting records and are saved locally for later review.

<details>
<summary>Preview materials for an insight</summary>

<img src="doc/imgs/readme/insights.png" alt="New insight drawer with date and source controls and individually selectable evidence" width="1000" />

Only the previewed records are sent after confirmation; attachments and full-text PDFs are excluded. The selected provider’s data policies apply, and requests may incur charges.

</details>

## Track milestones

Milestones use active days, articles with recorded interactions, revisited articles, annotated papers, note-taking days, and weekly activity to calculate badge tiers. They also track works, item types, and co-authors in Zotero’s My Publications.

Each badge has **Bronze, Silver, Gold, and Diamond** tiers. Click a badge to view its 3D medallion, tier requirements and reached dates, or create a single-badge share card.

<img src="doc/imgs/readme/milestones.png" alt="Research milestones with tier progress and 3D medallions" width="1000" />

[See the badge rules and thresholds](doc/dashboard.md#tiered-badges).

## Share your research activity

Create a **PNG share card** from the sidebar to show activity statistics, a heatmap, and milestones. Choose up to six badges; remaining slots are filled by badge tier. The card contains no QR codes or links and can be saved or copied for sharing.

<img src="doc/imgs/readme/share.png" alt="Locally generated research share card with a simple branded footer" width="1000" />

Screenshots use sample data; the title-bar illustration is rendered from the extension's own stylesheet.

## Get started

1. Download the latest **`.xpi`** from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear icon, and choose **Install Plugin From File…**.
3. Read, annotate, and take notes as usual. ZoTracer records your activity in the background.
4. Click the activity pill in the title bar's top-right corner for a quick popover: today, 7 days and 30 days, a half-year heatmap, a 14-day trend chart, your three most recent articles with their activity mix, and the busiest collections — with an **Open dashboard** button at the bottom. The pill itself shows two metrics of your choosing, for example today's record count and the lifetime total, and updates as you read. Show it, hide it, and pick both metrics in the dashboard's **Settings → Status bar** section. **Reading History**, directly below **Recently Read** in your personal library's collection tree, opens the same dashboard.

ZoTracer is also listed in [Zotero Add-ons](https://github.com/syt2/zotero-addons). To enable Flomo, add your webhook URL in Zotero **Settings → ZoTracer**.

<details>
<summary><strong>More ways to make it yours</strong></summary>

- **Appearance:** choose Light, Dark, or System, and match Zotero's language or select English / 简体中文.
- **History recovery:** recover library-addition records from Zotero’s item added dates, or import available Chartero reading history. The former records when documents joined the library; the latter retains source, reading duration, and page count where available.
- **Data and settings:** view local database statistics, export a backup, or import and merge records. Settings is organized into General, Data, AI, and Advanced sections, with update checks, AI request and token usage, and debug logging.

[Explore the dashboard guide](doc/dashboard.md) for navigation, filters, collection rules, milestones, and discovery.

</details>

## Privacy and network requests

All reading logs, notes, annotations, and database backups stay locally on your device. ZoTracer makes outbound network requests only when you use specific features:

- **GitHub release & star checks:** optional update checks and the sidebar star badge query GitHub's public API.
- **Insights (AI):** sends only the fragments you preview and approve to the provider endpoint you configure.
- **Anonymous usage statistics (opt-in, off by default):** when explicitly enabled under **Settings → Advanced**, sends a weekly bucketed environment and database-scale snapshot to the configured collector (or the built-in Cloudflare Worker by default, without user IDs, IPs, paths, or library/paper content), visible in full before sending.

## Documentation and development

[Dashboard guide](doc/dashboard.md) · [Database architecture](doc/database.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/etShaw-zh/zotracer/issues)

Tests and builds require **Node.js 24+**; database tests use `node:sqlite`.

```bash
npm ci
npm test
npm run build
```

## Acknowledgments and license

Built for [Zotero](https://www.zotero.org/) with [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template). Thanks to the [zotero-addons](https://github.com/syt2/zotero-addons) and [zotero-plugins](https://github.com/zotero-chinese/zotero-plugins) communities.

Licensed under [AGPL-3.0-or-later](LICENSE), without warranty. For other licensing options, contact <et_shaw@126.com>.
