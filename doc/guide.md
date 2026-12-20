# ZoTracer user guide

ZoTracer records your reading, annotations and notes on your device. You can find highlights, explore your history and open recaps without an AI model.

## Install and open the dashboard

1. Download the `.xpi` file from the [latest release](https://github.com/etShaw-zh/zotracer/releases/latest). Keep it zipped.
2. In Zotero 7 or later, open **Tools → Plugins**, click the gear, choose **Install Plugin From File…** and select the file.
3. Click **ZoTracer** in the upper-right corner of Zotero and select **Open dashboard** at the bottom of the sidebar. You can also click **Reading History** under **Recently Read** in your personal library.

## Find a highlight

Open a PDF, highlight a passage, then click **ZoTracer → Navigation**. Expand the highlight to preview the passage and your comment. Click its title to jump back to the original text. If several papers are open, choose **Current document** to narrow the list.

## Explore your reading history

- **Records** helps you find a highlight when you forget which paper it came from. Select an approximate date and filter by tag or color.
- **Overview** shows daily, weekly, monthly and yearly trends. Click a day on the heatmap to see its records.
- **Top Focus** ranks papers, authors and journals. Select an entry to see the activity behind it.
- **Review** brings back papers you revisited. Open **Wander** to rediscover past highlights and notes.

**Recorded days** include reading, annotations, notes, attachments and library work. **Research days** include only the first three. Adding a PDF on Monday and reading and annotating it on Tuesday gives you two recorded days and one research day.

Missing older records? In **Settings → Data → History recovery**, recheck your library to recover the dates you added items, annotations and notes. You can import past reading times from Chartero.

## Generate a daily digest

> Literature Radar replaces Insights in v2.3.0. Earlier AI analyses remain in your local database. The dashboard no longer opens or creates them.

1. Add or refresh RSS feeds in Zotero. The first scan covers items added to your feeds in the past seven days.
2. Open **Literature Radar → Research profile**. Review your topics, methods and representative papers. Select **Save changes** after editing. Weekly updates run locally and preserve fields you edit.
3. Choose how to screen papers.
   - For **AI picks**, open **Settings → AI**, choose a provider, enter your API key and select a model. To use AI only for Radar, turn off **Automatic annotation titles** before clicking **Save configuration**.
   - For **local screening**, choose **Literature Radar → Schedule → Local only** and save.
4. Return to **Literature Radar → Daily reports** and select **Generate digest**. For AI picks, review the preview and select **Send and analyze**.

Select a date on the left and click a linked title to open the paper in your browser. Scanning again updates the same day’s issue.

**Scheduled scans** start after you generate your first digest or save your Radar settings. Scans run daily at 08:30 local time by default. Adjust the time in **Schedule**. Zotero catches up on missed scans at the next launch. Find new picks in **ZoTracer → Updates**.

## View and share recaps

In **Milestones**, choose a year and select **Open year in review**. Click a book spine in **Calendar** for a monthly recap or browse **Past recaps**. Expand **Annual collection** and select a medal to see how to earn it and the years you earned it.

- **Library growth** shows new papers and attachments. Gold spines show the share of new papers you read, annotated or took notes on that year.
- **Curation** counts papers with changes to tags, collections or item details. Each paper counts once in the total.
- **Research rings** appear before the closing scene when research activity or paper additions are on record for both the selected year and an earlier year. A gold star marks a new cumulative milestone in the chapter where you reached it.
- **Research over the years** appears under **Recording rhythm** in **Report details**. Switch between active days, papers with activity, annotations, notes and papers added to see totals and yearly gains. Revisiting a paper in another year keeps the cumulative paper count unchanged.
- To **save a video**, open a recap, select **Save video**, choose the soundtrack setting and click **Create and save**. Videos are made on your device and omit titles, names, tags and excerpts. Annual clips also omit specific dates.
- To **share an image**, select **Share PNG card** in the report toolbar. During annual playback, open **Report details** first. To share your heatmap and badges, use the share icon at the bottom left of the dashboard.

## Data and privacy

Reading history stays on your device. Anonymous statistics are off by default. Back up your records with **Settings → Data → Export**.

- **Literature Radar** asks before sending each issue, including scheduled ones, unless you authorize **Automatic AI recommendations** in **Schedule**. The model receives your profile, candidate titles and journals, shortlisted abstract excerpts and related library titles. Radar keeps notes, annotations and PDFs local. Each issue may involve several paid requests.
- **Annotation titles** have a separate setting. Once configured, the model automatically receives highlights and comments, sometimes with nearby highlights on the same page. Turn this off in **Settings → AI**.
