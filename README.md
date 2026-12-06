English | [简体中文](doc/README-zhCN.md)

# ZoTracer

[![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=logo=github)](https://github.com/windingwind/zotero-plugin-template)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![zotero target version](https://img.shields.io/badge/Zotero-7+-green?style=&logo=zotero&logoColor=CC2936)](https://www.zotero.org)
[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![CI](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml/badge.svg)](https://github.com/etShaw-zh/zotracer/actions/workflows/ci.yml)
[![Issues](https://img.shields.io/github/issues/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/issues)
[![Pulls](https://img.shields.io/github/issues-pr/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/pulls)
[![Zotero Plugins grade](https://zoteroplugins.org/badge/zotracer.svg)](https://zoteroplugins.org/p/zotracer)

<img src="doc/imgs/social-preview.jpg" alt="ZoTracer overview with research activity trends and calendar heatmap" width="1000" />

## See how your research unfolds

Reading, annotations, notes, and library edits leave a trail. ZoTracer gathers them into a calendar heatmap, activity trends, and category breakdowns, so you can pick up the thread after a day, a month, or longer.

## Return to an idea

Choose **Day, Week, Month, All time, or a Custom range**. Step through days, weeks, and months without leaving the view. Switch between **All, Personal, and Group** in the toolbar. Consecutive operations on the same article appear together. Filter Activity by category or annotation color; expand **Tags** to search tags, each showing its activity count from most to least frequent. Open the original item in Zotero to keep reading.

<img src="doc/imgs/readme/activity.png" alt="Grouped article activity with inline category and color filters and tag activity counts" width="1000" />

Export the selected history as **CSV**, or send it to your [Flomo](https://flomoapp.com/) webhook when you choose to turn a record into a reflection.

## Follow the subjects and people you return to

Explore activity across your **collections**, then drill into the records under a branch. **Top Focus** ranks **Articles, Authors, and Journals**, surfacing recurring interests and familiar voices.

<img src="doc/imgs/readme/rankings.png" alt="Top Focus author rankings with compact article, author and journal switches" width="1000" />

<details>
<summary>Explore collection branches</summary>

<img src="doc/imgs/readme/collections.png" alt="Collection activity breakdown with a branch expanded" width="1000" />

</details>

## Revisit ideas and discover connections

**Rediscover** brings earlier notes and annotations back into view. **Wander** presents one fragment at a time in a reading card, with a next step and expandable activity context. Jump back to the original item or annotation in Zotero.

<img src="doc/imgs/readme/wander.png" alt="Wander reading card with a recorded annotation, source article and context actions" width="1000" />

Choose personal study, shared group-library materials, or recorded subscription titles as the source. RSS subscriptions are managed in Zotero; subscription discoveries use recorded titles rather than full-text findings.

**Insights** uses an optional OpenAI-compatible service to explore connections between selected materials. Open **New insight**, choose a time range and source, and review the exact records before sending. Generated insights include source evidence and are saved in a local history for later review. Configure the provider, model and API key in **Settings → AI**; the key is stored in the local credential vault.

<details>
<summary>Preview materials for an insight</summary>

<img src="doc/imgs/readme/insights.png" alt="New insight drawer with date and source controls and individually selectable evidence" width="1000" />

Only the previewed records are sent after confirmation; attachments and full-text PDFs are excluded. Your chosen provider's pricing and data policies apply.

</details>

## Recognize the practice behind the work

Milestones track active days, articles explored, ideas revisited, annotated papers, note-taking days, steady weeks, and your Zotero My Publications (works, formats, and co-authors). Each badge moves through **Bronze, Silver, Gold, and Diamond**, with an interactive 3D medallion, the date you reached each tier, and a single-badge share card.

<img src="doc/imgs/readme/milestones.png" alt="Research milestones with tier progress and 3D medallions" width="1000" />

[See the badge rules and thresholds](doc/dashboard.md#tiered-badges).

## Keep a snapshot of your journey

Create a **PNG share card with a QR code** from the sidebar, choosing up to six badges to showcase (with any open slots filled by your highest tiers). Save or copy the image to share a moment from your research on your own terms.

<img src="doc/imgs/readme/share.png" alt="Locally generated research share card with a QR code" width="1000" />

Screenshots use invented demonstration data.

## Get started

1. Download the latest **`.xpi`** from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear icon, and choose **Install Plugin From File…**.
3. Read, annotate, and take notes as usual. ZoTracer records your activity in the background.
4. Open **Reading History**, directly below **Recently Read** in your personal library's collection tree.

ZoTracer is also listed in [Zotero Add-ons](https://github.com/syt2/zotero-addons). To enable Flomo, add your webhook URL in Zotero **Settings → ZoTracer**.

<details>
<summary><strong>More ways to make it yours</strong></summary>

- **Appearance:** choose Light, Dark, or System, and match Zotero's language or select English / 简体中文.
- **History recovery:** recover document-addition records from Zotero’s existing added dates, or import available Chartero reading history. Recovered additions do not imply past reading; Chartero records retain their source, duration and page count when available.
- **Local data tools:** inspect SQLite statistics, export a database backup, or import and merge one. Settings organize General, Data, AI and Advanced options, including update checks, request/token usage and debug logging.

[Explore the dashboard guide](doc/dashboard.md) for navigation, filters, collection rules, milestones, and discovery.

</details>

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
