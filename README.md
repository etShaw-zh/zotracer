English | [简体中文](README-zhCN.md)

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview.jpg" width="760" alt="ZoTracer for Zotero tracks reading locally, offers daily AI picks from RSS feeds and lets you jump to highlights from the status bar.">
</p>

ZoTracer is an open-source Zotero plugin that tracks your reading, annotations and notes. Find a passage you highlighted, pick your next paper from your RSS feeds or look back on a year of research.

**[Download ZoTracer](https://github.com/etShaw-zh/zotracer/releases)** · [Installation](#install-and-get-started) · [Website](https://zotracer.xiaojianjun.cn/) · [User guide](doc/dashboard.md)

> This guide follows the `main` branch and uses sample data. Literature Radar, the new annual chapters and the built-in MP4 encoder were added after [v2.2.0](https://github.com/etShaw-zh/zotracer/releases/tag/v2.2.0).

## Find your next paper with Literature Radar

[**Literature Radar**](doc/dashboard.md#literature-radar) turns your Zotero RSS feeds into one digest per day. With your approval, AI screens new titles against your research profile, then reviews shortlisted abstracts and related titles from your library. Each key paper comes with a reason to read it, a key point and a way to use it in your research.

<img src="doc/imgs/readme/radar.png" width="840" alt="Literature Radar with dates and unread indicators on the left and the daily overview and key papers on the right">

1. Subscribe to feeds in Zotero. Open **Literature Radar → Research profile** to review your topics, methods and representative papers.
2. Configure a model in **Settings → AI**, then return to Radar and select **Generate digest**. Review the data before sending it. For offline screening, select **Schedule → Local only**.
3. Pick a date to read the issue. Expand an abstract or check a related paper in Zotero. Click a linked title to open the article in your browser.

<details>
<summary>Edit your profile and schedule daily scans</summary>

ZoTracer suggests topics locally from the past year of library activity. Suggestions refresh weekly. Fields you edit stay as you left them until you restore automatic updates. Pin topics or exclude terms to refine future picks.

<img src="doc/imgs/readme/profile.png" width="840" alt="Research profile with editable topics, recent focus, methods, emerging interests and representative papers">

Daily scans start when you generate your first digest or save your Radar settings. Zotero must be running. Change the default time of 08:30 local time in **Schedule**. When a scheduled issue has recommendations, open it from **Updates** in the upper-right corner of Zotero. Running the scan again that day updates the same issue.

</details>

## Jump back to a passage

The ZoTracer status bar in the upper-right corner of Zotero can show today’s activity and your current streak. Click it to browse annotations by document. Expand a highlight to preview the passage and your comment. Click its title to jump to the original page. The sidebar stays open as you switch tabs.

<img src="doc/imgs/readme/status-widget.png" width="840" alt="ZoTracer in the Zotero reader with Building shared knowledge selected in the sidebar and the matching passage highlighted in yellow">

An optional AI model can give new and existing highlights short, searchable titles and suggest a brief note when a comment is missing. Your original annotations stay intact.

## Revisit your work

Use **Records** to find an annotation by date, tag or color. Open **Review** for papers you’ve returned to, or **Wander** to rediscover a note or highlight.

<img src="doc/imgs/readme/activity.png" width="840" alt="Zotero activity grouped by article with filters for activity type, annotation color and tags">

<details>
<summary>Explore reading trends and Top Focus</summary>

Use **Overview** to see how your activity changed over time. In **Top Focus**, switch between papers, authors and journals to see which ones you return to most.

<img src="doc/imgs/readme/overview.png" width="840" alt="Research overview with an activity heatmap, trends and frequently visited papers">

<img src="doc/imgs/readme/rankings.png" width="840" alt="Top Focus ranking papers by activity with tabs for authors and journals">

</details>

## Look back on a month or year

Open [**Milestones**](doc/dashboard.md#periodic-reports) and choose a year. See your most active hour, which papers you revisited from earlier years and which one you kept returning to over the longest span. Pick a book spine in the calendar to open that month’s report.

<img src="doc/imgs/readme/milestones.png" width="840" alt="Milestones with an annual medal, links to monthly and annual reports, and all-time badges">

[**Try the interactive year in review**](https://zotracer.xiaojianjun.cn/#year-in-review) with sample data. Expand **Annual collection** in the plugin and select any of the five medals to see its requirements and the years you earned it.

Save a monthly or annual recap as a PNG card or a vertical MP4. You can switch music on or off separately for playback and export. ZoTracer compresses clips on your device and leaves out titles, names, tags and excerpts. Annual clips also omit specific dates.

<details>
<summary>See the dashboard share card</summary>

Use the share icon in the lower-left corner of the dashboard to combine your heatmap and selected badges on a single card.

<img src="doc/imgs/readme/share.png" width="760" alt="Share card with activity stats, heatmap and badges">

</details>

## Install and get started

1. Download the latest `.xpi` file from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear, and choose **Install Plugin From File…**.

Open the dashboard from **Reading History** below **Recently Read**, or from the bottom of the sidebar.

## Privacy

Reading history stays on your device. Anonymous usage statistics are off by default.

- **Literature Radar** asks for confirmation per issue by default. The model receives your profile, including representative titles and pinned and excluded terms, plus candidate titles and journals. For shortlisted papers it also receives abstract excerpts and related library titles. Radar keeps notes, annotations and PDFs local. Each issue can involve several paid requests. You can authorize automatic sending for scheduled and on-demand scans in **Schedule**.
- **Annotation titles** run separately. Once you configure a model, ZoTracer sends highlights and comments automatically and may include nearby highlights on the same page. Disable automatic generation in **Settings → AI**.

[User guide](doc/dashboard.md) · [Report an issue](https://github.com/etShaw-zh/zotracer/issues) · [Email](mailto:et_shaw@126.com) · [Contribute](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
