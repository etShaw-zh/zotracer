# ZoTracer user guide

ZoTracer records your reading, annotations and notes on your device. You can find highlights, explore your history and open recaps without an AI model.

<!-- guide:dashboard #install-and-open-the-dashboard -->

## Install and open the dashboard

1. Download the `.xpi` file from the [latest release](https://github.com/etShaw-zh/zotracer/releases/latest). Keep it zipped.
2. In Zotero 7 or later, open **Tools → Plugins**, click the gear, choose **Install Plugin From File…** and select the file.
3. Click **ZoTracer** in the upper-right corner of Zotero and select **Open dashboard** at the bottom of the sidebar. You can also click **Reading History** under **Recently Read** in your personal library.

Select **User guide** at the top right to open the section for the current page. Where available, select **Page tour** to follow a task step by step. Press Esc to exit. You can replay a tour at any time.

<!-- guide:navigation #find-a-highlight -->

## Find a highlight

Open a PDF, highlight a passage, then click **ZoTracer → Navigation**. Expand the highlight to preview the passage and your comment. Click its title to jump back to the original text. If several papers are open, choose **Current document** to narrow the list.

In **ZoTracer → Updates**, click a **Review** reminder to open the paper in Zotero. If the excerpt comes from an annotation, the reader jumps to it.

<!-- guide:overview -->

## Activity Overview

In **Activity → Activity Overview**, choose dates on the left and **All**, **Personal** or **Group** on the right. Choosing **Group** reveals a library selector to the left of the switch. The upper-left card counts activities and distinct papers in that selection. For example, three highlights in one paper count as three activities involving one paper. The rolling 7-day and 30-day totals always end today.

The treemap shows categories with activity. Larger rectangles represent a greater share of the total. Each label shows the category name, exact count and percentage. If a rectangle is too small for its label, look for the matching color below the chart.

Click a rectangle or its label to see the records for a category such as **Annotations**. You can also use Tab to focus a category and press Enter or Space to open it. Select a day on the heatmap or a time interval on the chart to see activity during that period. The overview combines ordinary Zotero activity, MCP calls and recorded local API requests.

<!-- guide:activity #explore-your-reading-history -->

## Explore your reading history

In **Activity → Activity Details**, choose a period and library. Select **Annotations**, then expand **Colors** or **Tags**. Multiple colors match any selected color. Adding a tag narrows those results to records with that tag. Expand a record and select the annotation to find the passage in Zotero. The **Refresh** icon at the far right keeps your filters. The **Reset** icon beside it restores the default period, filters and sort order.

- **AI research** shows seven actions, including search and full-text retrieval. Select **All** to return to the full set of activity types.
- **AI sources** groups calls by agent. For example, Codex calls through MCP and tagged local requests from Codex share one count. Calls without an identifiable agent appear under **Unknown agent**. The first five sources appear in order of call count. Select **More** for the remaining sources. You can select several agents.
- Expand **Linked articles** and select a title to locate the paper in Zotero. CSV exports and sharing use your current selection.

Returning via the sidebar keeps your agent filters. Selecting a category in Activity Overview opens that category in Activity Details and clears the previous agent and AI action filters.

<!-- guide:rankings -->

## Top Focus

Choose dates on the left and switch between **Articles**, **Authors** and **Journals** on the right. The ranking period is independent of Activity Details. Rankings combine ordinary and AI activity across personal and group libraries, excluding RSS feeds. Select an entry to see the activity behind it for that period.

Each search or batch counts as one AI call. Each distinct parent paper receives one hit, even if the results also include its attachments.

<!-- guide:milestones -->

## Milestones

Badges use your full history regardless of temporary filters. A day with an AI call counts as an active day. When a call identifies a paper, it can also advance paper and revisit badges. A call alone adds no reading session, annotation or note.

Choose a year and select **Open year in review**. Click a book spine in **Calendar** for a monthly recap or browse **Past recaps**. Expand **Annual collection** and select a medal to see how to earn it and the years you earned it.

<!-- guide:radar #generate-a-daily-digest -->

## Generate a daily digest

> Literature Radar replaces Insights in v2.3.0. Earlier AI analyses remain in your local database. The dashboard no longer opens or creates them.

1. If you have no feeds, select **Find journals** in Literature Radar to open Journal Radar. Subscribe to a feed and let Zotero refresh it. If you already subscribe, select **Check again**. The first scan covers items added to your feeds in the past seven days.
2. Open **Literature Radar → Research profile**. Review your topics, methods and representative papers. Select **Save changes** after editing. Weekly updates run locally and preserve fields you edit.
3. Choose how to screen papers.
   - For **AI picks**, open **Settings → AI**, choose a provider, enter your API key and select a model. To use AI only for Radar, turn off **Automatic annotation titles** before clicking **Save configuration**.
   - For **local screening**, choose **Literature Radar → Schedule → Local only** and save.
4. Return to **Literature Radar → Daily reports** and select **Generate digest**. For AI picks, review the preview and select **Send and analyze**.

Select a date on the left and click a linked title to open the paper in your browser. Scanning again updates the same day’s issue.

<!-- guide:radar-profile -->

### Research profile

Under **Research profile**, enter one topic, method or representative paper per line and select **Save changes**. ZoTracer refreshes suggestions locally each week using the past year of library activity. Fields you edit stay as you left them until you restore automatic updates.

<!-- guide:radar-settings -->

### Schedule

Under **Schedule**, check your feed sources, recommendation mode and local time. **Local only** works without a model. For AI recommendations, you can confirm each issue or review the model and data before allowing automatic recommendations. Select **Save changes** to apply.

**Scheduled scans** start after you generate your first digest or save your Radar settings. Scans run daily at 08:30 local time by default. Adjust the time in **Schedule**. Zotero catches up on missed scans at the next launch. Find new picks in **ZoTracer → Updates**.

<!-- guide:journal-radar -->

## Journal Radar

Open **Discovery → Journal Radar** to browse community-maintained RSS and Atom feeds. Each feed covers one part of a journal. For example, articles published online first and the current issue can have separate rows.

**Recommend journals based on my library.** Journal Radar prioritizes eligible feeds you haven’t subscribed to. A journal can qualify if your personal library contains at least two of its articles or you’ve read at least one in the past 90 days. Select **Recommended only** to narrow the list or expand a journal to see why it appears. All counts stay on your device. Turning off recommendations under **Settings → Updates → Community catalog** clears the results and keeps your subscriptions and field settings.

**Suggest a missing journal.** Journals that qualify but have no catalog entry appear just below recommended feeds. Select **Not in catalog** to see them separately, or search by title or ISSN. These journals have no verified subject classification yet, so clear field, discipline and topic filters to see them.

Select **Suggest to the community** to send the journal title and ISSN (if available) to GitHub. Review the prefilled form before posting publicly. Only the title is required. Your counts and reading history stay on your device. Once the community verifies a feed and adds it to the catalog, you can subscribe after refreshing the catalog.

**Subscribe to a listed feed**

1. Open **All fields** to select fields and disciplines. Narrow the list by research topic or subscription status, or search by journal name, alias, ISSN or publisher.
2. Expand a journal to check its scope, address, verification date and metadata coverage. **Preview articles** requests up to five articles from a public HTTPS feed. Previewing leaves your library and read status unchanged and uses no AI. Some publishers redirect requests, so a feed may work in Zotero even when its preview fails.
3. Check whether the row shows an official or community feed. Select **Subscribe in Zotero** to create the subscription and fetch its first items. Select **View in Zotero** to open the feed. Articles stay in the feed until you choose to save them to your library.

**Fill missing fields in Literature Radar only.** Expand a journal with an available rule to see this option. It starts off. When you enable it, generating a digest may send an anonymous request to the selected official feed. Radar checks article identities and labels the fields it adds. Zotero items, read status and subscription addresses stay unchanged. Turn it off to stop future checks. Earlier digests keep their results.

**On this device.** Use the preview to check a public feed. Requests for missing fields omit login credentials and reject redirects. Zotero may still update the subscription when a preview fails. Visit the journal website to check your access rights. Radar usually reuses verified results for one hour. If an update fails, it shows the last verification time and stops using that copy after 24 hours.

**Rule updates and withdrawals.** The option appears when a compatible rule is available for that official feed. Select **Refresh catalog** to check manually. When the plugin receives a withdrawal, it clears the affected preview and returns to Zotero’s original fields. You can turn off the option while offline without resubscribing.

**Choose feeds for your digest.** With **All subscriptions** enabled, Literature Radar includes the feed in the next regular scan. If you select individual feeds, open **Literature Radar → Schedule → Feed sources**, select the new feed and save. Subscribing leaves your selection, schedule, AI permissions and pending previews unchanged. It does not start a scan.

- **Subscribe in Zotero** adds a verified public HTTPS feed on macOS with Zotero 10.0.11 or a stable 11.x release when the native feed interface is available. **Equivalent address** means you already subscribe through another URL.
- **Possible duplicate** appears when several subscriptions match the same feed. Select **Compare feeds** to see each subscription ID and item count. Zotero may skip articles that another subscription already holds. If one feed is empty, open the one with articles first. ZoTracer keeps both subscriptions.
- **No items** means the last check succeeded but the feed has no local items. Counts include read articles. Refresh the feed in Zotero, then select **Recheck subscriptions** in Journal Radar.
- **Add manually** explains which platform, version, interface or address restriction applies. Hover over the button or expand the row to see the reason. Choose **Copy address**, select **File → New Feed → From URL** in Zotero, paste the address and finish adding the feed. Return and select **Recheck subscriptions**.
- **Retry update** refreshes an existing subscription when a fetch fails. If the status is unknown, check Zotero and select **Recheck subscriptions** before adding the feed.
- **Compare feeds** shows the variants for the same coverage. An existing official subscription counts as subscribed. Comparing addresses leaves it in place.

When you preview or refresh a community feed, the service sees the requested feed ID and your IP address. ZoTracer does not send your other subscriptions, library contents or research profile with that request. Literature Radar uses the local feed item key to recognize previously recommended papers without a DOI after title corrections.

**Refresh catalog** checks for community updates and keeps valid filters. You can keep using a previously saved catalog when an update fails. Searches and subscription matching stay on your device. Remove private links and account information before submitting public feedback.

You can browse feeds, connectors and skills, search journals and find reviewed community tasks on the [community resources page](https://zotracer.xiaojianjun.cn/resources.html) without installing the plugin. Contribution options, task conventions and minimal examples are in the [registry contribution guide](https://github.com/etShaw-zh/zotracer/blob/main/registry/CONTRIBUTING.md).

**Help verify a task.** Select **Help verify** in Journal Radar, or **Help verify** beside a listed official feed. The panel loads the reviewed verification list on demand (no cache). Paste a task ID copied from the website, or let an exact source match find the task. Review the problem, steps, check method, full target address and the notice that the target can see your IP address before selecting **Check on this device**. The panel re-reads the list first; if the task changed, expired or cannot be confirmed it stops without contacting the target. A check makes one anonymous request with no cookies or credentials, rejects redirects and is limited to 10 seconds and 1 MiB. Up to five sample items are parsed: the result shows whether the sample was truncated and valid counts for title, authors, date, DOI and article link. A failed check names a category such as timeout, rate limit, login page or invalid XML and does not mean the journal is empty. You can cancel a check. The report stays on this device until you copy it, and opening the original Issue sends only the repository and issue number. **Native Zotero retesting is manual:** the panel does not create or change subscriptions; if you test in Zotero, follow the steps and reply on the original Issue.

<!-- guide:reports #view-and-share-recaps -->

## View and share recaps

Monthly and yearly reports use ordinary Zotero activity. Their **recorded days** include reading, annotations, notes, attachments and library work. **Research days** include only the first three. Adding a PDF on Monday and reading and annotating it on Tuesday gives you two recorded days and one research day.

- **Library growth** shows new papers and attachments. Gold spines show the share of new papers you read, annotated or took notes on that year.
- **Curation** counts papers with changes to tags, collections or item details. Each paper counts once in the total.
- **Research rings** appear before the closing scene when research activity or paper additions are on record for both the selected year and an earlier year. A gold star marks a new cumulative milestone in the chapter where you reached it.
- **Research over the years** appears under **Recording rhythm** in **Report details**. Switch between active days, papers with activity, annotations, notes and papers added to see totals and yearly gains. Revisiting a paper in another year keeps the cumulative paper count unchanged.
- To **save a video**, open a recap, select **Save video**, choose the soundtrack setting and click **Create and save**. Videos are made on your device and omit titles, names, tags and excerpts. Annual clips also omit specific dates.
- To **share an image**, select **Share PNG card** in the report toolbar. During annual playback, open **Report details** first. To share your heatmap and badges, use the share icon at the bottom left of the dashboard.

<!-- guide:connectors -->

## MCP and local API

Open **Tools → MCP → Mine** to see which agents have an MCP service configured. Select an agent and enter a search term to narrow the list. Open a row or select an agent icon to check each instance, including its local name and scope. **Configured · untested** means ZoTracer found a configuration. It has not contacted the service.

For Codex and Claude Code, ZoTracer looks for **Plugin-managed** services in a limited set of declarations in the local plugin cache. Search by plugin or marketplace name to find them. **Plugin enabled**, **Plugin disabled** and **Plugin status unknown** refer only to the plugin setting. They do not tell you whether the service is enabled or running, or whether activity tracking is on.

In **Scan scope**, choose the agents to check on both tool pages. For an extra MCP configuration file, enter its absolute path under the corresponding agent. Use **Rescan** after changing a client’s settings. If one file is unreadable, check its permissions or format and rescan. You can still view results from other agents.

Opening the list and rescanning leave client files untouched. ZoTracer keeps the inventory on this device and never runs the configured commands. Installation, removal and connection tests are unavailable.

Open **Discover** to browse community recommendations. Use **Refresh catalog** to check for updates without rescanning your agents. **No recommendations yet** means the catalog is available but has no connectors to recommend. If the update fails, you can still browse a saved copy. **Mine** works even without a catalog.

Expand **Activity tracking and local API** in **Mine** to see Zotero’s listening address and manage the two recording options independently.

- **Zotero Skill and the local API** Allow local API access in Zotero’s settings, enable **Record Zotero Skill / Local API activity**, and point the Skill to the address shown here. Other applications using these endpoints may also generate records.
- **MCP** First verify that your client can already search via Zotero MCP or Beaver. Select **Connect tracking** beside the client to add a reporting hook. Complete any authorization steps and try another search. The latest receipt shows when ZoTracer last received a call. Disconnecting tracking leaves the MCP service in place.

Select **AI research** to review calls. For manual setup, a custom port or a proxy, expand **Advanced settings** and follow the [detailed setup instructions](mcp.md#english-setup).

<!-- guide:skills -->

## Skills

Open **Tools → Skill → Mine** to find skills for Zotero, literature reviews, academic writing and research analysis. Search by skill name, description, plugin or marketplace and filter by agent. Open a row to compare sources and versions. Two skills with the same name can come from different projects. **Shared** means agents use the same files. Finding files alone cannot confirm that the client loaded a skill or that its dependencies are available.

**Matching SKILL.md** means the text matches at different locations. ZoTracer compares only complete `SKILL.md` files up to 16 KiB. Other files may differ, so each entry keeps its own display preference.

If **Mine** shows no results, select **View items needing review** when available to see pending skills that match your current filters.

Open **Manage scope** to review the agents included on both tool pages or enter the absolute path of an extra skills folder. If a skill is missing from the list, check **Needs review** and **Other**. Choose **Include** to show it or **Exclude** to hide it. To undo a manual choice, find the skill under **Included manually** or **Excluded**. Choose **Restore automatic classification** to let ZoTracer use the skill’s source, name and description again.

These choices stay in ZoTracer after a **Rescan** and leave skill files unchanged.

In **Discover**, filter recommended skills by task or agent. **Refresh catalog** checks the community catalog and leaves your skills and choices unchanged. Withdrawing a recommendation leaves local files intact. ZoTracer shows the reason alongside a matched skill in the inventory. This page does not install, update or sync skills. To record Zotero Skill requests, go to **Tools → MCP → Mine → Activity tracking and local API**.

<!-- guide:settings #data-and-privacy -->

## Data and privacy

Reading history stays on your device. Anonymous statistics are off by default. Open **Settings** and choose a category below.

<!-- guide:settings-general -->

### General

Choose your appearance and interface language. Reload the dashboard to apply a new language. This tab also shows your version and lets you check for updates.

**Community catalog** checks the ZoTracer website for journals, connectors and skills every 24 hours by default. If you turn off **Check for community catalog updates automatically**, you can still use the local copy and select **Refresh catalog** in Journal Radar or either tool’s **Discover** tab. ZoTracer saves verified updates in your Zotero profile. Catalog checks are independent of plugin updates. They never refresh subscriptions, scan local tools or upload your library or tool inventory.

<!-- guide:settings-status -->

### Status bar

Choose the metrics shown at the top right of Zotero and adjust badge, report and review reminders. The records summary combines human and AI activity regardless of temporary dashboard filters, counting each successfully recorded call once and each active day once.

<!-- guide:settings-data -->

### Data

Select **Export** to back up records. Missing older records? Select **Recheck library history** to recover the dates you added items, annotations and notes. You can import past reading times from Chartero.

<!-- guide:settings-ai -->

### AI

Select a provider, enter an API key if required, and choose a model. Review what you will share before choosing **Save configuration**. If you arrived from Radar, select **Return to Literature Radar** to resume.

- **Literature Radar** asks before sending each issue, including scheduled ones, unless you authorize **Automatic AI recommendations** in **Schedule**. The model receives your profile, candidate titles and journals, shortlisted abstract excerpts and related library titles. Radar keeps notes, annotations and PDFs local. Each issue may involve several paid requests.
- **Annotation titles** have a separate setting. Once configured, the model automatically receives highlights and comments, sometimes with nearby highlights on the same page. Turn this off in **Settings → AI**.

<!-- guide:settings-advanced -->

### Advanced

Enable debug logging when troubleshooting, inspect database details or reopen the initial setup guide.
