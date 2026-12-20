English | [简体中文](README-zhCN.md)

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7+](https://img.shields.io/badge/Zotero-7%2B-green)](https://www.zotero.org)

<p align="center">
  <img src="doc/imgs/social-preview.jpg" width="880" alt="ZoTracer dashboard with an activity heatmap and trends alongside the Zotero reader, where the status bar opens a sidebar linking AI-generated titles to highlighted passages">
</p>

ZoTracer is an open-source Zotero plugin that tracks your reading, annotations, and notes. Review your progress over time or jump back to a passage you highlighted.

**[Download ZoTracer](https://github.com/etShaw-zh/zotracer/releases)** · [Installation](#install-and-get-started) · [User guide](doc/dashboard.md)

## Jump back to a passage

The status bar in the upper right shows today’s activity and your current streak. Click it to browse annotations grouped by document. The sidebar stays open as you switch tabs.

<img src="doc/imgs/readme/status-widget.png" width="840" alt="ZoTracer in the Zotero reader with Building shared knowledge selected in the sidebar and the matching passage highlighted in yellow">

Expand an annotation to preview the passage and your comment. Click its title to jump to the highlight.

An optional AI model can give new and existing annotations short, searchable titles. It can also suggest a brief note when a comment is missing. Your original annotations stay intact.

## Review your research in the dashboard

- **Track reading habits** — explore the activity heatmap, then open [**Milestones**](doc/dashboard.md#periodic-reports) to play your year in review or pick a month from the bookshelf.
- **Find past work** — filter by date, tag, or highlight color and see which papers you revisit.
- **Find new papers with [Literature Radar](doc/dashboard.md#literature-radar)** — edit your research profile to highlight current questions, methods and representative papers. With your approval, AI selects papers from your Zotero RSS feeds and explains how each relates to your work, what it found and how you could use it. Click a title to open the article in your browser.
- **Read your daily digest** — select **Generate digest** to see today's picks. Choose a date in the left column to read the report on the right. Generating it again updates the same issue. Daily scans default to 08:30 local time after setup. Open scheduled reports with recommendations from **Updates** in the upper-right corner of Zotero.
- **Reconnect with ideas** — use Review to find papers you've returned to or Wander to revisit notes and highlights.
- **Share your progress** — save a PNG card or a short MP4 video of your month or year. Music is optional for both playback and export. Annual videos can show your most active hour, papers revisited from earlier years and longest reading span without revealing specific dates. ZoTracer compresses the video on your device and leaves out paper titles, names, tags and excerpts.

<img src="doc/imgs/readme/activity.png" width="840" alt="Activity grouped by article with type, color, and tag filters">

<details>
<summary>See milestones and a share card</summary>

<img src="doc/imgs/readme/milestones.png" width="840" alt="Milestone badges with tier progress">

<img src="doc/imgs/readme/share.png" width="760" alt="Share card with activity stats, heatmap, and badges">

</details>

## Install and get started

1. Download the latest `.xpi` file from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear, and choose **Install Plugin From File…**.

Open the dashboard from **Reading History** below **Recently Read**, or from the bottom of the sidebar.

## Privacy

Reading history stays on your device. Anonymous usage statistics are off by default.

Literature Radar asks for confirmation per issue by default. The model receives your research profile (including representative titles and pinned and excluded terms), candidate titles and journals, plus abstract excerpts and related library titles for shortlisted papers. Notes, annotations and full texts stay on your device. An issue can involve multiple paid requests.

In **Schedule**, you can authorize automatic AI recommendations for both scheduled and on-demand scans. Choose **Local only** to use Radar without a model.

Automatic annotation titles are a separate feature. Once configured, ZoTracer automatically sends highlights and comments to your model for short titles. It may include nearby highlights on the same page. Turn off automatic generation in **Settings → AI**.

[User guide](doc/dashboard.md) · [Report an issue](https://github.com/etShaw-zh/zotracer/issues) · [Email](mailto:et_shaw@126.com) · [Contribute](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
