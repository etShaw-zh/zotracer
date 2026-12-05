# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer?style=flat-square&color=078866)](https://github.com/etShaw-zh/zotracer/releases)
[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-078866?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![License](https://img.shields.io/github/license/etShaw-zh/zotracer?style=flat-square&color=555555)](LICENSE)
**[Download ZoTracer](https://github.com/etShaw-zh/zotracer/releases)** · [Get started](#get-started) · [简体中文](doc/README-zhCN.md)

<br />

<img src="doc/imgs/social-preview.jpg" alt="ZoTracer overview with research activity trends and calendar heatmap" width="1000" />

</div>

> **[v2.0.3](https://github.com/etShaw-zh/zotracer/releases/tag/v2.0.3)** brings a more compact dashboard, grouped activity history, inline filters, and refreshed discovery views.

## See how your research unfolds

Reading, annotations, notes, and library changes leave a trail. ZoTracer brings those moments together in a calendar heatmap, activity trends, and category breakdowns, so you can pick up a thread after a day, a month, or a longer pause.

## Return to an idea

Choose **Day, Week, Month, All time, or a Custom range**. Navigate adjacent days, weeks, and months inline. Switch between **All, Personal, and Group** in the toolbar. Filter directly in Activity by category or annotation color; expand **Tags** to search labels with activity counts, ordered from most frequent to least frequent. Open the original item in Zotero when you want to pick up the thread.

Consecutive operations on the same article share one title, with action types and counts above it. Expand a group to inspect individual timestamps, annotations, comments, and notes. Switching articles, crossing a day boundary, or leaving a gap of more than 30 minutes starts a new group.

<img src="doc/imgs/readme/activity.png" alt="Grouped article activity with inline category and color filters and tag activity counts" width="1000" />

Export the selected history as **CSV**, or explicitly send it to your configured [Flomo](https://flomoapp.com/) webhook when you want to turn a record into a reflection.

## Follow the subjects and people you return to

Explore activity across your **collections**, then drill into the records behind a branch. **Top Focus** switches between **Articles, Authors, and Journals** with compact icon-and-text controls, offering another way to find recurring interests and familiar voices.

<img src="doc/imgs/readme/rankings.png" alt="Top Focus author rankings with compact article, author and journal switches" width="1000" />

<details>
<summary>Explore collection branches</summary>

<img src="doc/imgs/readme/collections.png" alt="Collection activity breakdown with a branch expanded" width="1000" />

</details>

## Discover new work

**Subscriptions** brings recorded Zotero RSS literature into a two-column view: browse sources on the left and search or sort articles on the right.

<img src="doc/imgs/readme/subscriptions.png" alt="Subscriptions with a source list beside searchable recorded literature" width="1000" />

## Recognize the practice behind the work

Six milestones recognize active days, articles explored, ideas revisited, annotated papers, note-taking days, and steady weeks. Each advances through **Bronze, Silver, Gold, and Diamond**, with an interactive 3D medallion, tier dates, and links to the contributing activities.

<img src="doc/imgs/readme/milestones.png" alt="Six research milestones with tier progress and medallions" width="1000" />

[See the badge rules and thresholds](doc/dashboard.md#tiered-badges).

## Keep a snapshot of your journey

Create a **PNG share card with a QR code** from the sidebar. Save the image locally, or use the copy option where supported, to share a moment from your research on your own terms.

<img src="doc/imgs/readme/share.png" alt="Locally generated research share card with a QR code" width="1000" />

## Get started

1. Download the latest **`.xpi`** from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear icon, and choose **Install Plugin From File…**.
3. Read, annotate, and take notes as usual. ZoTracer records activities in the background.
4. Open **Reading History**, directly below **Recently Read** in your personal library's collection tree.

ZoTracer is also listed in [Zotero Add-ons](https://github.com/syt2/zotero-addons). To enable Flomo, add your webhook URL in Zotero **Settings → ZoTracer**.

<details>
<summary><strong>More ways to make it yours</strong></summary>

- **Appearance:** choose Light, Dark, or System and follow Zotero's language or select English / 简体中文.
- **Local data tools:** inspect SQLite statistics, export a database backup, or import and merge one. Settings also includes update checks and debug logging.

[Explore the dashboard guide](doc/dashboard.md) for navigation, filters, collection rules, milestones, and subscriptions.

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

Licensed under [AGPL-3.0-or-later](LICENSE), without warranties. For alternative licensing inquiries, contact <et_shaw@126.com>.
