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

Remember the highlight color but not the paper? Open **Activity → Details**, choose a period and library, then select **Annotations**. Filter by **Colors** or **Tags**. Expand a record and select the annotation to jump to the passage in Zotero.

If you select several colors, any one of them can match. Add a tag to narrow the results to annotations with that tag. **Refresh** on the far right keeps your filters. **Reset** beside it restores the default period, filters and sort order.

**See which papers your assistant found.** Select **AI research** to filter by one of seven actions, including search and full-text retrieval. Expand **Linked articles** and select a title to find it in Zotero.

- Under **AI sources**, select one or more assistants. The five with the most calls appear first. Select **More** for the rest. Codex calls through MCP and local requests marked as coming from Codex appear together. ZoTracer lists calls it can’t attribute under **Unknown agent**.
- When available, **Auxiliary** shows actions such as listing collections, exporting bibliographies and reviewing research history. These appear in details and CSV exports. ZoTracer excludes them from statistics, rankings, research profiles and shared cards. Select **All calls** to see both research and auxiliary calls.
- Select **All sources** to clear just the assistant filter. Select **All** in the activity types to clear both the action and assistant filters. Returning via the sidebar keeps your assistant selection. Opening a category from Activity Overview clears both filters.

If your assistant checks Top Focus eight times in a row, you may see one group. It still counts as eight calls. Expand **Details** to see the time and tool name for each call.

<details>
<summary>Which calls appear together?</summary>

ZoTracer groups consecutive AI calls without a linked paper or note when the source, service, library, action type and tool match. The calls must fall on the same day, with no more than 30 minutes between one call and the next. Page size is measured in groups. The page controls show record and group counts, including auxiliary records when present.

</details>

**Export or share.** CSV exports use your filters. To use the same filters on a research card, choose **Current selection**.

**Send to Flomo.** Set up your webhook under **Settings → Data → Send to Flomo**. ZoTracer sends matching annotation text, comments and notes from every page, along with paper titles and activity dates. Check your filters before choosing **More actions → Send to Flomo**.

<!-- guide:rankings -->

## Top Focus

To see which papers you read most often this month, choose the month on the left, select **Articles** on the right and sort by **Reads**. Select a paper to see your activity for that period. You can also switch to **Authors** or **Journals**.

The list starts with the highest **Focus score**. Select **Records**, **Notes** or **AI calls** to change the order and update the ranks. Hover over a score or record count for a breakdown. The bar shows the share of activity covered by the top three entries.

<details>
<summary>How do scores and activity counts work?</summary>

If you turn a page every minute for five minutes, you can earn 1.5 points in a single read. Each record earns 1 point. Turning a page at least 60 seconds after you start reading or earn the last bonus adds 0.1 points, up to 0.5 extra points per session.

Top Focus has its own date range. It includes ordinary Zotero activity and AI research calls across personal and group libraries, excluding RSS feeds. **Records** includes attachment and library activity. Activity shares and top-three coverage use counts, with each activity counted once.

Each search or batch request counts as one AI call. Each paper in the results receives one hit, even if the results also include its attachments.

</details>

If an author uses several names, select **Link author names** beside their name in **Authors**. Search by name, alias, initials or ORCID. Check the sample papers, select the names used by the same author, choose a display name and save. An activity involving several of those names counts once. Different ORCID iDs and ambiguous names cannot be linked. To undo, open **Manage links**, deselect individual names or choose **Unlink all names**, then save.

If journals share a name, open **Pending journals** in **Journals** to review all unresolved titles for the selected period, or select **Confirm journal** on one row. ZoTracer groups papers without a usable ISSN when the journal title, abbreviation and candidate ISSNs match. Expand **Review papers** to deselect exceptions. Conflicting ISSNs on a paper require individual review.

**Use suggestion** fills in the proposed ISSN based on the abbreviation, primary title or distribution of identified papers in the included libraries. When several groups have suggestions, you can fill undecided groups together. Review your choices and select **Save**. Unconfirmed entries retain their activities and are excluded from the journal count. Counting papers separately gives each its own journal entry.

**Save a rule** is off by default. Select a candidate for the whole group to enable it. A rule covers matching existing and future papers across included libraries and periods. Open **Journal rules** to change or delete a rule and save. Rules pause when candidate ISSNs change. Individual decisions take priority. Use **Change selection** to revise an exception or resume following a rule.

These choices are stored in the local Zotero profile and apply across all libraries and periods included in Top Focus. Zotero metadata, other dashboard statistics and Literature Radar recommendations stay unchanged.

<!-- guide:milestones -->

## Milestones

Choose a year on the **Annual medal** cover and select **Open year in review**. Click a book spine in **Calendar** for a monthly recap or browse **Past recaps**. Expand **Annual collection** and select a medal to see how to earn it and the years you earned it.

**Lifetime badges** use your full history regardless of the year or temporary filters. Select **Closest to next tier** to see which badges are closest to an upgrade. **Recently earned** shows when you reached each current tier. Select a badge to see its thresholds and dates, then choose **View records** to check the activities behind it. Publication badges open Zotero’s **My Publications**.

A day with a recorded AI research call counts as an active day. Auxiliary calls don’t count. When a research call identifies a paper, it can also advance paper and revisit badges. A call alone adds no reading session, annotation or note.

<!-- guide:radar-profile -->

## Research profile

Open **Explore → Research profile** to see which topics you’ve followed for months and which have caught your attention lately. Select a suggested topic, method or paper title to see the papers and activity behind it. You can do this without RSS feeds or an AI model.

To help Literature Radar find more papers on a topic, edit your profile.

1. Select **Edit** to change a suggestion. Use **Add** or **×** to add or remove entries. For several changes, select **Bulk edit** and enter one item per line. You can edit a custom tag or title with no supporting evidence by clicking it directly.
2. Under **Preferences**, set the time window for recent interests, pin topics or exclude terms.
3. **Done** closes the editor. Select **Save changes** to apply your edits. Fields you edit keep your changes until you select **Restore automatic updates** and save.

Choose **Go to Literature Radar** to view your digests and **Edit research profile** to return. Switching pages keeps your draft. Radar refreshes your profile on each scan and uses your saved edits. Saving a profile does not turn on scheduled scans or authorize sending data to a model.

Select **Refresh suggestions** for an immediate update. Select the **Agent reads** count to see how often assistants read full texts, annotations and notes, along with up to five of the papers they accessed most. Activity details, counts and scores stay on your device. If you use AI recommendations, the topics and representative paper titles sent to the model may reflect what your assistants read.

<details>
<summary>What shapes my research profile?</summary>

ZoTracer generates suggestions on your device as needed, using the past year of activity in your personal library. It skips group libraries and excluded collections and keeps suggestions for up to 7 days. You can also find these rules under **How suggestions work → How counts work**.

- **Interests.** Core topics reflect sustained interest across months. Recent focus shows where you’ve spent time lately. Emerging topics are new or gaining attention quickly. ZoTracer identifies methods in titles and selects representative papers based on your engagement and the range of topics they cover.
- **Page turns.** For each paper, ZoTracer takes the highest page-turn bonus each day and uses up to three days with the largest bonuses. A session spanning midnight belongs to the day it began. Page turns do not add reading days.
- **Agent reads.** For each paper, ZoTracer counts reads of the full text, annotations and notes separately, at most once a day per action. It excludes searches, unattributed local API requests and batches linking more than 10 papers. Topics based only on what assistants read carry less weight.

</details>

<!-- guide:radar #generate-a-daily-digest -->

## Literature Radar

Open **Explore → Literature Radar** to screen papers from your Zotero feeds. You can match papers against your profile locally or use AI recommendations.

1. Add or refresh RSS feeds in Zotero. The first scan covers items added to your feeds in the past seven days.
2. Open **Explore → Research profile** and check your topics. Save any changes, then select **Go to Literature Radar**.
3. For a first try without an AI model, choose **Literature Radar → Schedule → Local only**.
4. Save the schedule, return to **Literature Radar → Daily reports** and select **Generate digest**. Scanning again on the same day updates that issue.

To try AI recommendations, open **Settings → AI**, choose a provider and model, and enter an API key if required. **Automatic annotation titles** is on by default and sends highlights and comments to the model. If you only want AI recommendations, turn it off before selecting **Save configuration**. Under **Literature Radar → Schedule**, choose **AI with confirmation per issue**, save and generate a digest.

**Check what you send.** By default, you review each issue before sending it. Search by title or journal, or filter by **Has abstract** and **Related papers in library**. Filters only change the list on screen. **Send and analyze** still sends your profile, titles and journals for all candidates, plus abstract excerpts and related library titles for shortlisted papers.

**Read a digest.** The date list shows recommendation counts and unread markers. With **Unread only** enabled, opening an issue removes its date from the list while keeping the issue open. Use the chapter links to jump to **Key papers**, **Worth watching** or **Research suggestions** when available.

The default **Compact** view helps you skim. Choose **Detailed** to see more authors, research ideas or longer abstracts, or expand individual papers. If the feed provides only publication details or lacks a usable abstract, follow the linked title to check the article.

Open **Profile for this issue** to see the profile used for that digest. New reports show matching topics, research methods and feedback beside the paper. A method match alone usually places a paper in **Worth watching**. Older reports keep their original reasons.

**Helpful** raises the priority of similar work. **More like this** gives it a larger boost. Click the same choice again to clear it. **Not interested** hides only that paper. **Fewer like this** also lowers the priority of similar work. Choose **Undo** to restore a hidden paper. The influence of feedback fades with time. Use excluded terms to block a topic.

**Feeds scanned successfully** shows how many feeds Radar could read for that issue. Expand a failure notice to identify feeds to refresh in Zotero. Each feed resumes from its last successful scan.

<!-- guide:radar-settings -->

### Schedule

Under **Schedule**, check feed sources, recommendation mode and local time. Clear **All subscriptions** to search and select feeds. During a search, **Select matches** and **Clear matches** affect only matching feeds. Save profile and schedule edits separately.

To skip confirmation for both scheduled and manual scans, choose **Automatic AI recommendations**. Review the model and the data you’ll send, tick the consent box and select **Save changes**.

Daily scans start at 08:30 local time by default after you generate your first digest or save your Radar settings. Check **Last report** and **Next run (saved schedule)** for timing. Select **Manual only** and save to stop scheduled scans. Zotero combines missed scans at the next launch. Enable alerts to see new scheduled picks in **ZoTracer → Updates**.

<details>
<summary>How many abstracts will the model analyze?</summary>

Set **AI shortlist** to 20–40 papers. With the default limit of 30 and more than 30 candidates, Radar reserves up to seven places for strong local matches and three for emerging interests or other topics. The other twenty go to the model’s top choices. Radar can reassign unused places or ones taken by duplicates. The final digest can have fewer recommendations.

</details>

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
3. The card counts AI research calls in your selection and excludes auxiliary calls. If there are research calls, **AI collaboration** shows how many there were, how many papers they involved and, when known, how many assistants made them. Icons are hidden each time you open the card. If available, choose **Show agent icons** to include up to three identified clients with the most calls.
4. Select **Zoom in** to check your card, then choose **Save PNG**, **Copy image** or **Copy caption**. Client icons appear only on the image. Captions omit client names.

<!-- guide:connectors -->

## Connectors

Open **Tools → MCP**. Choose **ZoTracer MCP** to give your assistant access to your personal library. If it already finds papers through another service, use **Third-party MCP tracking** or **Zotero local API** tracking to record those searches. You can select a different assistant on each MCP card. Clicking an icon only changes the selection.

<a name="connect-to-zotracer-mcp"></a>

<!-- guide:builtin-mcp -->

### Give your AI assistant access to your library

Once paired, your assistant can search visible papers in your personal library and read PDF text, annotations and notes. That’s all it needs to look up a paper by title.

1. Turn on **ZoTracer MCP** at the top of its card. To see these calls in the dashboard, turn on **Track built-in calls**. You can leave third-party tracking off.
2. Choose your assistant.
   - **Codex or WorkBuddy.** Choose **Preview setup**. Review the Zotero port and proposed changes to your personal settings before applying them. For a custom configuration directory, choose **⋯ → Copy manual setup prompt**.
   - **Other assistants.** Choose **Pair and copy setup prompt**, or **Copy setup prompt** if already paired. Send the prompt to that assistant. Keep pairing files and tokens out of chat.
3. Reopen the client and approve access when prompted. For Codex or WorkBuddy, choose **Copy verification prompt** next to **Preview setup** after pairing. Send it to that assistant.
4. Look for tools from `zotracer` in the client’s tool list. **If you still can’t connect**, open the client’s MCP settings. Make sure `zotracer` is enabled, approve any trust or access prompts and verify again.

To test the connection, separately authorize one read-only search by title. With tracking on, check **Details → AI research** for that search.

**When do I need extra permissions?** Both settings below are off by default. You can enable them separately. Each applies to all paired assistants.

- To find papers you’ve read recently, enable **Read profile, activity and radar**.
- To save a draft to Zotero, enable **Add papers and notes**. You still approve each write in Zotero.

**Undo setup or revoke access.** For Codex and WorkBuddy, **⋯ → Undo setup** restores the settings from before the latest setup for that client in this Zotero session and revokes any pairing that setup created. Reopen the client afterward. To invalidate just one assistant’s credential, choose **⋯ → Revoke access**.

<a name="track-third-party-mcp-and-local-api-calls"></a>

<!-- guide:external-tracking -->

### Track activity from an existing connection

Choose the option that matches how your assistant searches your library.

- **Third-party MCP tracking.** If your assistant already finds papers through a service such as Beaver, select the assistant, choose **Connect** or **Enable and connect**, and follow the authorization prompts. In Codex, review and trust the ZoTracer hook in Settings or `/hooks`. Run a search and check the last report time.
- **Zotero local API.** Allow local API access in Zotero, then expand **Zotero local API** below the cards and enable **Local API tracking**. Expand **Setup details** to copy the address. Check **Last local call** after a successful item query. Queries from other apps may also count as AI research. ZoTracer does not store search terms or document contents from these requests.

<a name="ask-your-agent-to-set-up-tracking"></a>

<!-- guide:agent-setup -->

### Ask your assistant to set up third-party MCP tracking

The tracking prompt asks your assistant to check your existing Zotero MCP service, set up tracking and run one read-only search after you approve access and reopen the client. Review hook commands yourself before approving them. Keep tokens and API keys out of chat.

Open the Zotero instance where you want to record activity. Select your client on the **Third-party MCP tracking** card or in the list below. Choose **Copy tracking prompt** and paste it into that client’s chat.

<!-- agent-prompts -->

[All client prompts and manual examples](mcp.md#client-configuration). On GitHub, select your client, expand the setup prompt and copy the English block.

**Check the result.** Make sure third-party tracking and tracking for your service are both on. When the search returns, choose **View activity** beside the client and check the time and source. One search should add one entry even if it returns several papers.

If you still see **Waiting for a call**, check that the assistant is connected to the right Zotero instance and that you’ve approved the hook. After a [DeepSeek Harness](mcp.md#deepseek-harness) update, also check compatibility of the bridge and protocol packages.

In [MiniMax Code](mcp.md#minimax-code), review the global hooks and the ZoTracer command before enabling them. [WorkBuddy desktop](mcp.md#workbuddy) and its alias WorkBd share one connection. [TRAE AI](mcp.md#trae) has one entry for both IDE editions. ZoTracer keeps an existing connection or prefers TRAE CN when detected.

<a name="check-tracked-actions-and-sources"></a>

<!-- guide:mcp-tracking -->

### See which actions ZoTracer records

Select the feature count beside a service. Filter by **Research**, **Auxiliary** or **Not recorded** to see what each tool does and how it counts. Connect each assistant once to track Beaver, ZotSeek and the Zotero MCP implementations by 54yyyu, cookjohn and kujenga.

Service totals include research and auxiliary calls across all libraries. Select **All calls** to review calls within the current period and filters, or **View activity** to see just the selected assistant’s MCP and local API calls. **More actions → Disconnect** keeps previous records.

- **Pause one service** — Turn off the switch beside a service to stop tracking new calls to it from all agents. Past activity stays visible. Agents can still call the service with the same MCP configuration and permissions.
- **Pause all third-party tracking** — The switch at the top overrides individual switches. Turning it back on restores your choices. The tracking total includes detected, enabled services with tracking turned on. Built-in MCP tracking and independent local API tracking are unaffected.
- **Older hooks** — If a report omits the service name and a paused service is among the possible sources, ZoTracer skips that report. If a client shows **Update rules**, use it and reopen the client to approve the updated hook if prompted.

**kujenga deduplication**　When Codex uses kujenga with both local API and third-party MCP tracking enabled, expand **Manual setup and advanced settings** and choose **Copy Codex configuration**. Follow the [setup guide](mcp.md#kujenga-with-codex) to replace the existing service entry and restart Codex. With kujenga tracking on, each tool call counts once. Standalone Python scripts still count per request.

Direct local API clients can identify themselves with a request header. For example, Codex can send `X-ZoTracer-Agent: codex`. On supported versions of Zotero 11 for macOS, you can enable local tracking and select **Identify curl sources (experimental)**. This option is off by default. ZoTracer checks local program names and, when needed, whether curl is attached to a terminal. It skips command-line arguments. Unclear sources remain under **Unknown agent**.

For manual setup or a proxy, expand **Manual setup and advanced settings** and follow the [detailed setup instructions](mcp.md#english-setup). Clients connected above need no additional setup.

<!-- guide:skills -->

## Academic Skills

<!-- guide:skills-try -->

### Try Research Notes

1. Open **Tools → Skills** and find **Research Notes**. A green dot on your assistant’s icon means the skill is ready to try. If the icon says **Not installed** when you hover over it, click to install.
2. Check that this assistant can find papers in your library. If it can’t, choose **Configure connectors**. Installing a skill doesn’t connect the assistant to Zotero.
3. Choose **Copy sample prompt** and send it to the same assistant. The prompt asks for a read-only review of three papers you’ve read recently and one follow-up question. If reading history is unavailable, it asks the assistant to use recently added papers and say so.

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

Choose a provider and model. Enter an API key if required. Before saving, check what you’ll share with the model.

- The **Automatic annotation titles** setting is on by default. Once you set up a model, ZoTracer automatically sends it highlights and comments, sometimes with nearby highlights on the same page. **If you only want AI recommendations, turn this setting off first.**
- **Literature Radar** asks before sending each issue unless you authorize **Automatic AI recommendations** in **Schedule**. This applies to both scheduled and manual scans. The model receives your profile, titles and journals for all candidates, abstract excerpts for shortlisted papers and titles of related papers in your library. Radar keeps notes, annotations and PDFs local. Each issue may involve several paid requests.

When you see **Unsaved changes**, check your settings and select **Save configuration**. If you arrived from Radar, choose **Return to Literature Radar** to resume.

To generate annotation titles manually, choose **Generate now**. ZoTracer uses your saved model to fill in missing titles for annotations in open documents and in the queue.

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
