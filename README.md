<div align="center">

<img src="addon/content/icons/zotracer-mark.svg" width="64" height="64" alt="ZoTracer" />

# ZoTracer

### Your research journey, at a glance

A local-first research history for **Zotero 7–10**. See the patterns in your work, return to ideas, and follow your connections to articles, authors, and journals.

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer?style=flat-square&color=078866)](https://github.com/etShaw-zh/zotracer/releases)
[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-078866?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![License](https://img.shields.io/github/license/etShaw-zh/zotracer?style=flat-square&color=555555)](LICENSE)

**[Download ZoTracer](https://github.com/etShaw-zh/zotracer/releases)** · [Get started](#get-started) · [简体中文](doc/README-zhCN.md)

<br />

<img src="doc/imgs/readme/overview.png" alt="ZoTracer overview with research activity trends and calendar heatmap" width="1000" />

<sub>All screenshots show sample data rendered in the current interface, not private research history.</sub>

</div>

## See how your research unfolds

Reading, annotations, notes, and library changes leave a trail. ZoTracer brings those moments together in a calendar heatmap, activity trends, and category breakdowns, so you can pick up a thread after a day, a month, or a longer pause.

These are **activity signals**, not measurements of reading time, completion, or productivity.

## Return to an idea

Choose **Day, Week, Month, All time, or a Custom range**. Navigate adjacent days, weeks, and months inline. Narrow the activity log by personal or group library, activity category, tags, and annotation colors, then open the original item in Zotero.

<img src="doc/imgs/readme/activity.png" alt="Activity timeline with date navigation and research filters" width="1000" />

Export the selected history as **CSV**, or explicitly send it to your configured [Flomo](https://flomoapp.com/) webhook when you want to turn a record into a reflection.

## Follow the subjects and people you return to

Explore activity across your **collections**, then drill into the records behind a branch. Rankings by **article, author, and journal** offer another way to find recurring interests and familiar voices.

<img src="doc/imgs/readme/collections.png" alt="Collection activity breakdown showing where research attention gathers" width="1000" />

Collection rollups use the items' **current collection membership**; they do not reconstruct where an item lived when an activity happened.

## Recognize the practice behind the work

Six milestones recognize active days, articles explored, ideas revisited, annotated papers, note-taking days, and steady weeks. Each advances through **Bronze, Silver, Gold, and Diamond**, with an interactive 3D medallion, tier dates, and links to the contributing activities.

<img src="doc/imgs/readme/milestones.png" alt="Six research milestones with tier progress and medallions" width="1000" />

There is no streak reset. Milestones are calculated from all-time positive local workspace activity; deleting or replacing that history can change the result. [See the badge rules and thresholds](doc/dashboard.md#tiered-badges).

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

- **Subscriptions:** revisit recorded Zotero RSS articles, filter by source, search, sort, and open in Zotero or your browser. Source counts represent distinct recorded papers; repeated events are deduplicated and matching DOIs can combine source provenance. This view does not scan or backfill your feeds, maintain a separate RSS archive, or run AI analysis.
- **Appearance:** choose Light, Dark, or System and follow Zotero's language or select English / 简体中文.
- **Local data tools:** inspect SQLite statistics, export a database backup, or import and merge one. Settings also includes update checks and debug logging.

[Explore the dashboard guide](doc/dashboard.md) for navigation, filters, collection rules, milestones, and subscriptions.

</details>

## Your history stays with you

**No account. No telemetry. Local history.** ZoTracer stores its own `ZoTracer.sqlite` in your **Zotero data directory**, separate from Zotero's library database. Export and import backups from dashboard Settings to move or merge recorded history.

Network requests support GitHub update checks (which you can disable), the public repository star count, and **Send to Flomo** when you explicitly use it. Share cards are generated and exported locally, without a cloud upload.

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
