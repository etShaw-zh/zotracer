# ZoTracer user guide

ZoTracer records your reading, annotations and notes on your device. You can find highlights, explore your history and open recaps without an AI model.

This guide covers the development version. The latest release may have different features and menus.

<!-- guide:dashboard #install-and-open-the-dashboard -->

## Install and open the dashboard

1. Download the `.xpi` file from the [latest release](https://github.com/etShaw-zh/zotracer/releases/latest). Keep it zipped.
2. In Zotero 7–11, open **Tools → Plugins**, click the gear, choose **Install Plugin From File…** and select the file.
3. Click **ZoTracer** in the upper-right corner of Zotero and select **Open dashboard** at the bottom of the sidebar. You can also click **Reading History** under **Recently Read** in your personal library.

The first time you open the dashboard, a guide walks you through three steps.

1. In **Welcome to ZoTracer**, wait for the results or select **Continue in background**. ZoTracer uses Zotero’s **Date Added** field to recover when you added papers, annotations and notes. It also imports any available Chartero reading history. Totals may be incomplete until recovery finishes.
2. In **Personalize ZoTracer**, choose a language and theme, preview the records summary at the top right of Zotero and decide whether to check for updates automatically. The guide switches languages immediately and stays on this step. Showing the summary leaves agent tracking unchanged.
3. In **Privacy and getting started**, learn about your research profile, Literature Radar and agent tracking. Select **Open dashboard** to finish setup.

If recovery fails, retry now or finish setup first. To resume later, open **Settings → Data** and select **Recheck** beside the affected task.

Select **User guide** at the top right to open the section for the current page. Choose **Page tour** for a walkthrough. Press Esc or switch pages or tabs to exit. You can start a new tour on any page. In a sharing or feedback dialog, select the book icon to open the relevant instructions.

<!-- guide:navigation #find-a-highlight -->

## Status bar, navigation and updates

Click the records summary at the top right of Zotero to open or close the sidebar. Right-click the summary to choose the two metrics. To show just one, select **Secondary metric → None**.

Open a PDF, highlight a passage, then select **Navigation** in the sidebar. Expand the highlight to preview the passage and your comment. Click its title to return to the original text. If several papers are open, choose **Current document** to narrow the list.

When no reader is open, Navigation shows up to five recent documents with their cached titles. The number beside **Generate AI titles** counts all pending annotations. Clicking it uses your saved model to process open documents first, then the rest of the queue. The navigation filter does not change this scope.

In **Updates**, browse by date or choose **Unread only** and **Load more**. Select a **Review** reminder to open the paper in Zotero. If the excerpt comes from an annotation, the reader jumps to it. Adjust reminders under **Settings → Status & alerts**.

<!-- guide:overview -->

## Activity Overview

In **Activity → Overview**, choose dates on the left and **All**, **Personal** or **Group** on the right. Choose **Group** to select a group library. The overview counts ordinary Zotero activity and research calls recorded through MCP or the local API. Open **Activity Details** to review auxiliary calls.

Three highlights in one paper count as three activities involving one paper. **Per active day** divides total activity by the number of days with records. The figures beside the totals show the change from the previous period. For a period still in progress, ZoTracer compares the same portion of the previous period.

The treemap sizes each rectangle by its share of activity. Labels that do not fit appear below the chart. Select a rectangle or its matching label to see records for that category. You can also focus a category with Tab and press Enter or Space.

- **Agent activity** shows calls, share, top action and distinct papers by client. Hover over **Unknown agent** to check the request channels and actions. Select a row to inspect that source’s calls.
- **Activity trend** shows all categories matching the current filters by default. Select a category in the legend to hide it or show it again. **Log scale** turns on automatically when peaks make smaller bars hard to see. You can switch it manually. Counts and category shares stay the same. Select a bar to see the records for that interval.
- The heatmap always covers the 26 weeks ending today. Select a day to see its records. For dates in your selected period, use **Daily breakdown**. Select a date for all activity that day or the AI research count for just those calls.
- In **Collections**, select a bar to view the activity behind it. Expand a collection to explore its subcollections.

<!-- guide:activity #explore-your-reading-history -->

## Activity Details

In **Activity → Details**, choose a period and library. Select **Annotations**, then expand **Colors** or **Tags**. Multiple colors match any selected color. Adding a tag narrows those results to records with that tag. Expand a record and select the annotation to find the passage in Zotero. The **Refresh** icon at the far right keeps your filters. The **Reset** icon beside it restores the default period, filters and sort order.

The page controls show record and group counts, including the number of auxiliary records when present. Page size is measured in groups. Consecutive AI calls without a linked paper or note share a group when the source, service, library, action type and tool match. Calls must fall on the same day with at most 30 minutes between them. For example, eight consecutive Top Focus lookups appear as one group and still count as eight calls. Expand **Details** to see the time and tool name for each call.

- When auxiliary records are present, select **All calls** to see both research and auxiliary calls. **Auxiliary** shows only actions such as listing collections, exporting bibliographies and reviewing research history. These appear in details and CSV exports and stay out of statistics, rankings, research profiles and shared cards.
- **AI research** shows seven actions, including search and full-text retrieval. Select **All sources** to clear the agent filter and keep your action selection. Select **All** in the activity types to clear both filters.
- **AI sources** groups calls by agent. For example, Codex calls through MCP and tagged local requests from Codex share one count. Calls without an identifiable agent appear under **Unknown agent**. The first five sources appear in order of call count. Select **More** for the remaining sources. You can select several agents.
- Expand **Linked articles** and select a title to locate the paper in Zotero. CSV exports use your filters. When sharing a research card, choose **Current selection** to use the same filters.
- Set up your webhook under **Settings → Data → Send to Flomo**. Review your filters, then choose **More actions → Send to Flomo**. ZoTracer sends matching annotation text, comments and notes across all pages, along with article titles and activity dates.

Returning via the sidebar keeps your agent filters. Selecting a category in Activity Overview opens that category in Activity Details and clears the previous agent and AI action filters.

<!-- guide:rankings -->

## Top Focus

Choose dates on the left and switch between **Articles**, **Authors** and **Journals** on the right. The ranking period is independent of Activity Details. Rankings combine ordinary and AI activity across personal and group libraries, excluding RSS feeds. Select an entry to see the activity behind it for that period.

Rankings default to **Focus score**, highest first. Each record earns 1 point. Turning a page at least 60 seconds after starting or earning the last bonus adds 0.1 points, up to 0.5 per session. Hover over a score to see the breakdown. Five page turns a minute apart can earn 1.5 points in a single read. Select **Records** to sort by count. Activity shares and top-three coverage always use counts.

Select a column heading such as **Reads**, **Notes** or **AI calls** to change the order and update the ranks. The bar shows the share of activity for the period covered by the first three entries. Each activity counts once. Hover over a number in **Records** for a breakdown that includes attachment and library activity.

Each search or batch counts as one AI call. Each distinct parent paper receives one hit, even if the results also include its attachments.

**Link author names** in the **Authors** ranking. Search by name, alias, initials or ORCID. Check the sample papers, select the names used by the same author, choose a display name and save. A shared activity counts once. Different ORCID iDs and ambiguous names cannot be linked. To undo, open **Manage links**, deselect individual names or choose **Unlink all names**, then save.

In **Journals**, open **Pending journals** to review all unresolved titles for the selected period, or choose **Confirm journal** on one row. Papers without a usable ISSN are grouped when their titles, abbreviations and candidate ISSNs match. Expand **Review papers** to deselect exceptions. Conflicting ISSNs on a paper require individual review.

**Use suggestion** fills in the proposed ISSN based on the abbreviation, primary title or distribution of identified papers in the included libraries. When several groups have suggestions, you can fill undecided groups together. Review your choices and select **Save**. Unconfirmed entries retain their activities and are excluded from the journal count. Counting papers separately gives each its own journal entry.

**Save a rule** is off by default. Select a candidate for the whole group to enable it. A rule covers matching existing and future papers across included libraries and periods. Open **Journal rules** to change or delete a rule and save. Rules pause when candidate ISSNs change. Individual decisions take priority. Use **Change selection** to revise an exception or resume following a rule.

These choices are stored in the local Zotero profile and apply across all libraries and periods included in Top Focus. Zotero metadata, other dashboard statistics and Literature Radar recommendations stay unchanged.

<!-- guide:milestones -->

## Milestones

Choose a year on the **Annual medal** cover and select **Open year in review**. Click a book spine in **Calendar** for a monthly recap or browse **Past recaps**. Expand **Annual collection** and select a medal to see how to earn it and the years you earned it.

**Lifetime badges** use your full history regardless of the year or temporary filters. Select **Closest to next tier** to see which badges are closest to an upgrade. **Recently earned** shows when you reached each current tier. Select a badge to see its thresholds and dates, then choose **View records** to check the activities behind it. Publication badges open Zotero’s **My Publications**.

A day with an AI call counts as an active day. When a call identifies a paper, it can also advance paper and revisit badges. A call alone adds no reading session, annotation or note.

<!-- guide:radar-profile -->

## Research profile

Open **Explore → Research profile** to review your core topics, recent focus, emerging topics, research methods and representative papers. You can use this page without RSS feeds or an AI model.

ZoTracer generates suggestions on your device as needed, using the past year of activity in your personal library. It skips group libraries and excluded collections. Suggestions are cached for up to 7 days. Select **Refresh suggestions** to update them sooner.

Core topics reflect sustained interest across months. Recent focus shows where you’ve spent time lately. Emerging topics are new or gaining attention quickly. ZoTracer identifies methods in titles and selects representative papers based on your engagement and the range of topics they cover.

For each paper, the profile uses the highest page turn bonus per day from up to three days with the largest bonuses. A session spanning midnight belongs to the day it began. Page turns do not add reading days.

Select a suggested topic, method or paper title to see the activity counts and papers behind it. Under **How suggestions work**, open **How counts work** for details. For each paper, ZoTracer counts agent reads of full text, annotations and notes once per day for each type of action. Searches do not count. Activity details, counts and local scores stay on your device. Agent reading can suggest interests, with less weight than personal engagement.

Select the **Agent reads** count to see the breakdown by action and up to five of the most frequently accessed papers. Unattributed local API requests and batches linking more than 10 papers are excluded. Each Radar scan refreshes the profile and applies your saved overrides. With AI recommendations enabled, the topics and representative titles in your profile can reflect agent reading.

Select **Edit** to change a suggestion. Click a custom tag or title with no supporting evidence to edit it directly. Use **Add** or **×** to add or remove entries. **Bulk edit** accepts one entry per line. Select **Done** to close the editor. Under **Preferences**, set the recent activity window, pin topics or exclude terms.

Select **Save changes** to apply your edits. Manually edited fields stay as you set them until you select **Restore automatic updates** and save. Saving a profile does not turn on scheduled scans or authorize sending data to a model.

Select **Go to Literature Radar** to see your digests. Use **Edit research profile** to return. Switching between these pages keeps your draft. Radar applies your saved edits on its next scan.

<!-- guide:radar #generate-a-daily-digest -->

## Literature Radar

Open **Explore → Literature Radar** to screen papers from your Zotero feeds. You can match papers against your profile locally or use AI recommendations.

1. Add or refresh RSS feeds in Zotero. The first scan covers items added to your feeds in the past seven days.
2. Open **Explore → Research profile** and check your topics. Save any changes, then select **Go to Literature Radar**.
3. Choose how to screen papers.
   - For AI recommendations, open **Settings → AI**, choose a provider, enter an API key if required and select a model. To use AI only for Radar, turn off **Automatic annotation titles** before choosing **Save configuration**. Under **Literature Radar → Schedule**, choose **AI with confirmation per issue**.
   - For local screening, choose **Literature Radar → Schedule → Local only**.
4. Save any changes, return to **Literature Radar → Daily reports** and select **Generate digest**. Scanning again on the same day updates that issue.

**Check what you send.** By default, you review each issue before sending it. Search by title or journal, or filter by **Has abstract** and **Related papers in library**. Filters only change the list on screen. **Send and analyze** still sends your profile, titles and journals for all candidates, plus abstract excerpts and related library titles for shortlisted papers.

**Read a digest.** The date list shows recommendation counts and unread markers. With **Unread only** enabled, opening an issue removes its date from the list while keeping the issue open. Use the chapter links to jump to **Key papers**, **Worth watching** or **Research suggestions** when available.

The default **Compact** view helps you skim. Choose **Detailed** to see more authors, research ideas or longer abstracts, or expand individual papers. If the feed provides only publication details or lacks a usable abstract, follow the linked title to check the article.

Open **Profile for this issue** to see the profile used for that digest. New reports show matching topics, research methods and feedback beside the paper. A method match alone usually places a paper in **Worth watching**. Older reports keep their original reasons.

**Helpful** raises the priority of similar work. **More like this** gives it a larger boost. Click the same choice again to clear it. **Not interested** hides only that paper. **Fewer like this** also lowers the priority of similar work. Choose **Undo** to restore a hidden paper. The influence of feedback fades with time. Use excluded terms to block a topic.

For AI recommendations, set **AI shortlist** to 20–40 papers. With the default limit of 30 and more than 30 candidates, Radar reserves up to seven places for strong local matches and three for exploration. The other twenty go to the model’s top choices. Overlap and unused places can be reassigned. The final digest can have fewer recommendations.

**Feeds scanned successfully** shows how many feeds Radar could read for that issue. Expand a failure notice to identify feeds to refresh in Zotero. Each feed resumes from its last successful scan.

<!-- guide:radar-settings -->

### Schedule

Under **Schedule**, check feed sources, recommendation mode and local time. Clear **All subscriptions** to search and select feeds. During a search, **Select matches** and **Clear matches** affect only matching feeds. For **Automatic AI recommendations**, review the model and data, tick the consent box and select **Save changes**. Save profile and schedule edits separately.

Daily scans start at 08:30 local time by default after you generate your first digest or save your Radar settings. Check **Last report** and **Next run (saved schedule)** for timing. Select **Manual only** and save to stop scheduled scans. Zotero combines missed scans at the next launch. Enable alerts to see new scheduled picks in **ZoTracer → Updates**.

<!-- guide:reports #view-and-share-recaps -->

## Report details

Monthly reports open directly in the details view. During the year in review, choose **Report details**, then **Monthly** to open a month in that year. To pick a specific month, select its book spine in **Calendar**. **Back to year in review** returns to that chapter.

Reports exclude Agent calls. **Active days** count reading, annotations and notes. **Recording rhythm** also includes attachment and library activity. Adding a PDF on Monday and reading and annotating it on Tuesday gives you two recorded days and one active day. Open **About these figures** for counting rules.

- **Recording rhythm** lets you filter categories in the legend. **Log scale** turns on automatically when peaks make small bars hard to see. You can also switch scales manually. Counts and category shares stay the same. Select a day with records or a bar to open **Activity Details** for the selected categories. **Back to report** returns you to the same spot.
- In **Focused articles**, expand excerpts for one paper or choose **Expand all excerpts**. Follow a linked annotation to read it in Zotero.
- **Research over the years** appears below **Recording rhythm** in annual reports. Choose active days, papers with activity, annotations, notes or papers added, then switch between **Total** and **Added that year**. Each paper counts once in the cumulative total across years.

In the year in review, **Library growth** shows new papers and attachments. Gold spines show the share of new papers you read, annotated or took notes on that year. **Curation** counts each paper with changes to tags, collections or item details once. **Research rings** appear before the closing scene when research activity or paper additions are on record for both the selected year and an earlier year. A gold star marks each new cumulative milestone.

Open **Share & export** in report details. Exports cover the full report period regardless of chart filters.

- **Save video** lets you choose a separate soundtrack setting. Select **Create and save** to generate the video on your device. Videos omit titles, names, tags and excerpts. Annual clips also omit specific dates.
- **Share PNG card** lets you save or copy a report image and optionally include collections and tags.
- **Open HTML** opens a printable offline report in your browser. Set **Include excerpts in HTML** first. This option affects only HTML, regardless of which excerpts you expanded on screen. Review paper titles, links and excerpts before sharing.

<!-- guide:share -->

## Share a research card

1. Select the share icon at the bottom left of the dashboard. The card defaults to **All records**. To share a specific period or agent, set your filters in Activity Details first, then open the card and choose **Current selection**.
2. Choose a card style. Optionally enter a **Display name** or select **Show most active collection**. Choose **Edit badges** to pick up to six unlocked lifetime badges. ZoTracer fills any remaining slots with your highest tiers. Changing the time scope leaves lifetime badges unchanged.
3. AI calls in the selected scope count toward total activity. When there are calls, **AI collaboration** shows calls and papers, plus an agent count if any were identified. When icons are available, select **Show agent icons** to display up to three identified clients with the most calls. This option starts off each time you open the card.
4. Select **Zoom in** to check your card, then choose **Save PNG**, **Copy image** or **Copy caption**. Client icons appear only on the image. Captions omit client names.

<!-- guide:connectors -->

## Connectors

Open **Tools → MCP** to reach **Connectors**. Enable **ZoTracer MCP** to give an agent access to your personal library. If your agent already uses another service, you can enable **Third-party MCP tracking** or **Zotero local API** tracking. Each MCP card starts with one agent selected. Clicking a logo only changes the selection.

<!-- guide:builtin-mcp -->

### Connect to ZoTracer MCP

1. Enable the service at the top of the **ZoTracer MCP** card. Turn on **Track built-in calls** if you want the service to log calls directly. Built-in calls need no third-party tracking.
2. Select your agent.
   - **Codex or WorkBuddy** — Choose **Preview setup**. Review the Zotero port and proposed changes to your personal settings before applying them. For a custom configuration directory, choose **⋯ → Copy manual setup prompt**.
   - **Other agents** — Choose **Pair and copy setup prompt** and send the prompt to that agent. For an existing pairing, choose **Copy setup prompt**. Keep pairing files and tokens out of chat.
3. Reopen the client and approve access when prompted. If you paired Codex or WorkBuddy, choose **Copy verification prompt** next to **Preview setup** and send the prompt to that client.
4. Check the client’s tool list for tools from `zotracer`. If the connection fails, open the client’s MCP settings. Confirm that `zotracer` is enabled and that the client trusts it or has authorized access, then verify again.
5. To test a search, authorize one read-only query separately. With tracking on, check **Details → AI research** for the result.

**Permissions** — Paired agents can read visible papers, PDF text, annotations and notes in your personal library. **Read profile, activity and radar** and **Add papers and notes** are off by default. Set each permission separately for all paired agents. Each write still requires confirmation in Zotero.

**Undo setup or revoke access** — For Codex and WorkBuddy, **⋯ → Undo setup** restores the settings from before the latest setup for that client in this Zotero session and revokes any pairing that setup created. Reopen the client afterward. To invalidate just an agent’s credential, choose **⋯ → Revoke access**.

<!-- guide:external-tracking -->

### Track third-party MCP and local API calls

- **Third-party MCP tracking** — Check that your agent can already search through a supported MCP service. Select the agent, choose **Connect** or **Enable and connect**, and follow the authorization prompts. In Codex, review and trust the ZoTracer hook in Settings or `/hooks`. Run a search and check the last report time.
- **Zotero local API** — Allow local API access in Zotero, then expand **Zotero local API** below the cards and enable **Local API tracking**. Expand **Setup details** to copy the address. Check **Last local call** after a successful item query. Queries from other apps may also count as AI research. ZoTracer does not store search terms or document contents from these requests.

<!-- guide:agent-setup -->

### Ask your agent to set up tracking

Open the Zotero instance you want to track. On the **Third-party MCP tracking** card, select your client, choose **Copy tracking prompt** and paste it into that client’s chat. The agent will check your existing Zotero MCP service and help configure tracking. Review hook commands yourself before approving them. Keep tokens and API keys out of chat.

<!-- agent-prompts -->

[All client prompts and manual examples](mcp.md#client-configuration). On GitHub, select your client, expand the setup prompt and copy the English block.

**Verify the connection.** Check that third-party tracking and tracking for the service you use are both on. The prompt includes one read-only search. When it returns, choose **View activity** beside the client. Check the time and source. One search should add one entry even if it returns several papers. If you still see **Waiting for a call**, check the Zotero instance and hook permissions. After a [DeepSeek Harness](mcp.md#deepseek-harness) update, also check compatibility of the bridge and protocol packages.

In [MiniMax Code](mcp.md#minimax-code), review the global hooks and the ZoTracer command before enabling them. [WorkBuddy desktop](mcp.md#workbuddy) and its alias WorkBd share one connection. [TRAE AI](mcp.md#trae) has one entry for both IDE editions. ZoTracer keeps an existing connection or prefers TRAE CN when detected.

<!-- guide:mcp-tracking -->

### Check tracked actions and sources

Connect each agent once to track Beaver, ZotSeek and the Zotero MCP implementations by 54yyyu, cookjohn and kujenga. Expand the feature count for a service to filter by **Research**, **Auxiliary** or **Not recorded** and see how each tool is counted.

- **Pause one service** — Turn off the switch beside a service to stop tracking new calls to it from all agents. Past activity stays visible. Agents can still call the service with the same MCP configuration and permissions.
- **Pause all third-party tracking** — The switch at the top overrides individual switches. Turning it back on restores your choices. The tracking total includes detected, enabled services with tracking turned on. Built-in MCP tracking and independent local API tracking are unaffected.
- **Older hooks** — If a report omits the service name and a paused service is among the possible sources, ZoTracer skips that report. If a client shows **Update rules**, use it and reopen the client to approve the updated hook if prompted.

**kujenga deduplication**　When Codex uses kujenga with both local API and third-party MCP tracking enabled, expand **Manual setup and advanced settings** and choose **Copy Codex configuration**. Follow the [setup guide](mcp.md#kujenga-with-codex) to replace the existing service entry and restart Codex. With kujenga tracking on, each tool call counts once. Standalone Python scripts still count per request.

Service totals include research and auxiliary calls across all libraries. Select **All calls** to review calls within the current period and filters, or **View activity** to see just the selected agent’s MCP and local API calls. **More actions → Disconnect** keeps previous records.

Direct local API clients can identify themselves with a request header. For example, Codex can send `X-ZoTracer-Agent: codex`. On supported versions of Zotero 11 for macOS, you can enable local tracking and select **Identify curl sources (experimental)**. This option is off by default. ZoTracer checks local program names and, when needed, whether curl is attached to a terminal. It skips command-line arguments. Unclear sources remain under **Unknown agent**.

For manual setup or a proxy, expand **Manual setup and advanced settings** and follow the [detailed setup instructions](mcp.md#english-setup). Clients connected above need no additional setup.

<!-- guide:skills -->

## Academic Skills

<!-- guide:skills-try -->

### Try Research Notes

1. Open **Tools → Skills**. On the **Research Notes** card, click your assistant’s icon to install the skill. A green dot means it’s already installed.
2. Choose **Copy sample prompt** and send it in your assistant’s chat. The prompt asks for a read-only review of three papers you’ve read recently and one follow-up question. If reading history is unavailable, it asks the assistant to use recently added papers and say so.
3. If the assistant can’t access your library, choose **Configure connectors**. Installing a skill doesn’t connect the assistant to Zotero.

Reading history through ZoTracer MCP requires **Read profile, activity and radar**. This permission applies to all paired assistants. With built-in tracking on, you can check the history lookup under **Details → Auxiliary**.

<!-- guide:skills-manage -->

### Manage skills

**Refresh** scans for agents again and fetches the skill catalog from GitHub without installing anything. **Component updates** opens the update settings.

- Click an agent’s logo to install a missing copy. For managed copies, clicking asks you to confirm removal, even when an update is available. Right-click the logo to **Update** just that copy or **Show installation folder**.
- **Install on all**, **Update on all** and **Remove from all** apply only to eligible agents on that skill card.
- Choose **Bulk actions** and select agent logos across cards. Each card’s checkbox selects all eligible agents on that card. Use the top bar to **Select all** or apply actions. Choose **Done** to exit.
- For verified manual installations, including older versions, choose **Manage with ZoTracer** first. This keeps the installed version. Choose **Update** separately to upgrade it. Local edits are preserved.
- Choose **Retry failed items** or **Retry download** after a failure. **Install local version** is available only if a new installation fails during download or verification and a local package is available.

**Existing Zotero Skill** — In the connector’s **Setup details**, select **Copy variable** and set `ZOTERO_LOCAL_BASE_URL` to the address of the Zotero instance you are using. Check it again after switching instances or ports.

<!-- guide:settings #data-and-privacy -->

## Settings

Open **Settings** in the dashboard sidebar, or go to **Zotero Settings → ZoTracer** and choose a section to open it in the dashboard. Select [**Plugin homepage**](https://zotracer.xiaojianjun.cn/) at the bottom of the Zotero pane to visit the ZoTracer website.

<!-- guide:settings-general -->

### General

Appearance changes take effect immediately. After changing the language, select **Reload dashboard**. Under **Version updates**, review the installed version and last check time or select **Check for updates**.

Under **Version updates → Component updates**, choose **Manual**, **Check daily** or **Update automatically** separately for ZoTracer MCP and each skill. Automatic updates and updates from Settings sync every unmodified copy managed by ZoTracer. To update only some agents, set the skill to **Manual**, go to **Tools → Skills → Bulk actions**, select the agents and choose **Update**.

Under **Statistics scope**, expand **Excluded collections**, select collections and click **Apply**. The dashboard and status bar exclude activity for items in these collections and their subcollections. **Selected only** lists just the collections you checked directly. Before applying changes, use **Restore selection** to undo your edits. Clear an exclusion and click **Apply** to include past activity again.

<!-- guide:settings-status -->

### Status & alerts

Enable **Show the records summary**, choose one or two metrics and check the preview. The summary combines human and AI activity regardless of temporary dashboard filters. It counts each research call once and each active day once. Auxiliary calls are excluded. The rolling 7-day and 30-day totals end today.

Under **Alerts**, choose badge, report and review reminders. With **Review reminder** on, you can also choose to prioritize papers that share tags with your recent reading.

<!-- guide:settings-data -->

### Data

In **Data overview**, **Raw activity records** counts rows in the local activity database. The dashboard may group several records together, so its totals can differ. Expand **Database details** to check the database size.

Choose **Export backup** to save a copy. **Import and merge** adds records from a backup and skips duplicates.

For missing records, select **Recheck** next to **Library history** to recover the dates you added items, annotations and notes. You can import past reading times from Chartero. “Check complete. No new records.” means the check succeeded and found nothing to add.

**Send to Flomo** keeps using any webhook URL you previously saved in Zotero settings. If you try to send without a URL, the dashboard takes you here. Select **Get webhook URL**, paste the full HTTPS URL and save it. The URL is masked by default. Keep it private. Return to **Activity Details** to send manually. To remove the saved URL from this device, choose **Clear** and confirm.

<!-- guide:settings-ai -->

### AI

Select a provider, enter an API key if required and choose a model. When you see **Unsaved changes**, review the configuration and what you will share, then select **Save configuration**. If you arrived from Radar, select **Return to Literature Radar** to resume.

- **Literature Radar** asks before sending each issue, including scheduled ones, unless you authorize **Automatic AI recommendations** in **Schedule**. The model receives your profile, candidate titles and journals, shortlisted abstract excerpts and related library titles. Radar keeps notes, annotations and PDFs local. Each issue may involve several paid requests.
- **Annotation titles** have a separate setting. Once configured, the model automatically receives highlights and comments, sometimes with nearby highlights on the same page. You can turn off **Automatic annotation titles**. **Generate now** uses the saved model to fill in missing titles for annotations in open documents and in the queue.

**Model usage** shows lifetime totals for this device. The success rate includes only completed generation requests. A **≥** before the token count means some requests did not report usage. Hover over the count to see the full known total.

<!-- guide:settings-advanced -->

### Advanced

Under **Debugging and diagnostics**, enable debug logging or review **Technical information** when troubleshooting. In **Setup and help**, choose **Reopen the setup guide** to revisit the initial settings. If you already completed setup, you can close the guide at any step without seeing it again on your next visit.

<!-- guide:feedback -->

## Feedback

Open **Feedback** in the dashboard sidebar. Choose **Report a bug**, **Suggest a feature** or **Migration issue** and fill in the title and details. Review the retained text if you switch categories. Expand **Diagnostics** to check version information and technical events from this session. These exclude library contents. Uncheck **Include diagnostics** to omit them.

Select **Preview draft** to review or edit the text. If you edit the preview, ZoTracer uses your revision when you copy or open the draft. To edit the form again, select **Restore automatic generation**. Confirming replaces your revision with the form contents.

If you close the dialog accidentally, reopen it in the same dashboard window to recover the draft. Confirming **Clear draft** or closing the dashboard window discards it.

**Open GitHub draft** passes the title and body to GitHub through a link. The issue becomes public only after you submit it on GitHub. If the link is too long, select **Copy full draft**, then **Open blank issue** and paste the text. You can also paste the draft into an email. **Open email app** fills in only the recipient and subject.
