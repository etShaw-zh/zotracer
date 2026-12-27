English | [简体中文](README-zhCN.md)

# ZoTracer

[![Latest release](https://img.shields.io/github/v/release/etShaw-zh/zotracer)](https://github.com/etShaw-zh/zotracer/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Zotero 7–11](https://img.shields.io/badge/Zotero-7%E2%80%9311-green)](https://www.zotero.org)

<p align="center">
  <a href="https://zotracer.xiaojianjun.cn/media/promo-landscape-en.mp4" title="Play the 28-second demo with sound">
    <picture>
      <source media="(prefers-reduced-motion: no-preference)" type="image/webp" srcset="doc/imgs/readme/promo-preview.webp">
      <img src="doc/imgs/readme/promo-cover.jpg" width="760" alt="Watch the 28-second ZoTracer demo with sound, featuring reading and agent activity, Literature Radar and annotation navigation.">
    </picture>
  </a>
  <br>
  28-second demo · <a href="https://zotracer.xiaojianjun.cn/media/promo-landscape-en.mp4">Landscape</a> · <a href="https://zotracer.xiaojianjun.cn/media/promo-portrait-en.mp4">Portrait</a>
</p>

ZoTracer is an open-source Zotero plugin that tracks your reading, annotations and notes. Find a passage you highlighted, pick your next paper from your RSS feeds or look back on a year of research.

**[Download ZoTracer](https://github.com/etShaw-zh/zotracer/releases)** · [Installation](#install-and-get-started) · [Website](https://zotracer.xiaojianjun.cn/) · [User guide](doc/guide.md)

> The guide and screenshots cover the development version and use sample data. The latest release may have different features and menus.

## Features at a glance

Select a screenshot to enlarge it or a feature name to see how it works.

<table>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/status-widget.png"><img src="doc/imgs/readme/status-widget.png" width="100%" alt="ZoTracer in the Zotero reader with Building shared knowledge selected in the sidebar and the matching passage highlighted in yellow"></a><br>
      <a href="doc/guide.md#status-bar-navigation-and-updates"><strong>Annotations</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/activity.png"><img src="doc/imgs/readme/activity.png" width="100%" alt="Activity Details grouped by paper with activity, color and tag filters"></a><br>
      <a href="doc/guide.md#activity-details"><strong>Activity Details</strong></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/overview.png"><img src="doc/imgs/readme/overview.png" width="100%" alt="Activity Overview showing a treemap, collections and agent activity"></a><br>
      <a href="doc/guide.md#activity-overview"><strong>Activity Overview</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/rankings.png"><img src="doc/imgs/readme/rankings.png" width="100%" alt="Top Focus ranking papers by activity with tabs for authors and journals"></a><br>
      <a href="doc/guide.md#top-focus"><strong>Top Focus</strong></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/radar.png"><img src="doc/imgs/readme/radar.png" width="100%" alt="Literature Radar with dates and unread indicators on the left and the daily overview and key papers on the right"></a><br>
      <a href="doc/guide.md#literature-radar"><strong>Literature Radar</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/profile.png"><img src="doc/imgs/readme/profile.png" width="100%" alt="Research profile with editable topics, recent focus, methods, emerging interests and representative papers"></a><br>
      <a href="doc/guide.md#research-profile"><strong>Research profile</strong></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/milestones.png"><img src="doc/imgs/readme/milestones.png" width="100%" alt="Milestones with an annual medal, links to monthly and annual reports, and all-time badges"></a><br>
      <a href="doc/guide.md#milestones"><strong>Milestones</strong></a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="doc/imgs/readme/share.png"><img src="doc/imgs/readme/share.png" width="100%" alt="Research card preview with activity totals, agent icons, a heatmap and badges"></a><br>
      <a href="doc/guide.md#share-a-research-card"><strong>Share cards</strong></a>
    </td>
  </tr>
</table>

- **Find a highlight.** Open **ZoTracer → Navigation** in the upper-right corner of Zotero. Click a title to jump to the passage, or search **Activity Details** by date, tag or color.
- **Review agent activity.** Enable [MCP or local API tracking](doc/guide.md#connectors) to see calls by client in Activity Overview. Select a client to inspect its calls and linked papers.
- **Pick a paper.** Literature Radar uses your research profile to turn Zotero RSS feeds into a daily digest. Get AI explanations and links to related papers in your library, or screen locally.
- **Look back.** Open **Milestones** for monthly and annual recaps and medals. See your most active hour, papers you revisited from earlier years and the one you kept returning to longest. [Try the interactive year in review](https://zotracer.xiaojianjun.cn/#year-in-review)
- **Share a recap.** Save a monthly or annual report as a PNG card or vertical MP4. Choose music separately for playback and export. To include agent activity, use the dashboard’s [research card](doc/guide.md#share-a-research-card).

## Install and get started

1. Download the latest `.xpi` file from [Releases](https://github.com/etShaw-zh/zotracer/releases).
2. In Zotero, open **Tools → Plugins**, click the gear, and choose **Install Plugin From File…**.
3. Click **ZoTracer** in the upper-right corner of Zotero and select **Open dashboard** at the bottom of the sidebar. You can also use **Reading History** below **Recently Read**.

## Privacy

ZoTracer stores your reading history in the Zotero data folder on your device.

- **Agent tracking** is optional. Local API tracking can also count successful item queries from other apps. ZoTracer keeps search terms and document contents out of these activity records.
- **Literature Radar** asks for confirmation per issue by default. The model receives your profile, including representative titles and pinned and excluded terms, plus candidate titles and journals. For shortlisted papers it also receives abstract excerpts and related library titles. Radar keeps notes, annotations and PDFs local. Each issue can involve several paid requests. You can authorize automatic sending for scheduled and on-demand scans in **Schedule**.
- **Annotation titles** run separately. Once you configure a model, ZoTracer sends highlights and comments automatically and may include nearby highlights on the same page. Disable automatic generation in **Settings → AI**.

[User guide](doc/guide.md) · [Report an issue](https://github.com/etShaw-zh/zotracer/issues) · [Email](mailto:et_shaw@126.com) · [Contribute](CONTRIBUTING.md) · [AGPL-3.0-or-later](LICENSE)
