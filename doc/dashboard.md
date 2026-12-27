# Research dashboard

Open the dashboard through the research navigation sidebar footer or through **Reading History**, directly beneath **Recently Read** in the personal library’s collection tree. Activating either Dashboard action opens the existing dashboard window; repeated activation focuses it. The tree action preserves the current document-source selection and does not accept item drops. It follows the native library’s collapse and Recently Read visibility/filter state. The previous toolbar entry is removed.

## Research navigation sidebar

The title-bar ZoTracer button retains its two configured activity indicators and toggles research navigation in Zotero’s existing right-side detail region. It opens Navigation first and remembers the selected tab, open state and width. Clicking the document, selecting text or following an annotation keeps the sidebar open. Drag its left boundary, or use the focused separator's arrow keys, to adjust its width from 280 to 480 pixels. Navigation temporarily covers the native details in the same region. Closing navigation restores the original pane state, and switching between the library and reader moves navigation to the matching native region.

Navigation groups annotations by open document, with the active document first. Switch the scope to the current document to narrow the list. With no open readers, the sidebar offers up to five recently visited attachments. Each row shows a short title, original page label and one line of comment or highlighted text. Annotation colours stay visible. Click a row to select the matching annotation in the reader; expand its separate preview control to read the full highlight and comment. Current annotations come from Zotero, including annotations made before ZoTracer was installed.

In **Updates**, click a [review reminder](notifications.md#research-review) to open the paper directly in Zotero. When the excerpt comes from an available annotation, the reader jumps to that annotation. Opening Navigation never marks notifications read. New updates change the badge without changing the active sidebar tab. The footer opens Dashboard while preserving the sidebar state. Dashboard is also available through Reading History.

### Automatic annotation titles

When an AI provider is configured, titles are generated in the background for new or edited text annotations. Historical annotations are queued when their documents are viewed. Settings → AI → Automatic annotation titles disables the background generation. Navigation remains usable with an excerpt when a title is unavailable. The Generate titles button at the left of the sidebar footer and Generate now in AI settings share one task queue. They immediately process missing titles for open documents, then the remaining queued annotations, in batches. It uses the saved provider, works with automatic generation disabled, shows progress and preserves valid cached titles.

When a highlight has no comment, a placeholder or a duplicate of the quote, the same request can add a short AI note. The model receives up to 320 characters from each adjacent highlight on the same page when available. Notes appear with an AI label in navigation and stay in ZoTracer. A manual run also fills gaps in older cached titles without replacing them.

The activity log, review reminders and report excerpts reuse cached AI headings. Activity rows match the library, annotation key and full text and comment before preview truncation. The dashboard keeps the source title and original excerpt alongside the AI heading. Literature Radar excludes AI headings and generated notes from its requests.

Each annotation waits at least 20 seconds after its text or comment changes. The worker processes up to eight records per batch, sending up to 3,000 characters each of highlighted text and comment to the configured model. Titles and resumable work are stored in an additive `annotation_titles` table, keyed by library and annotation key. Content fingerprints prevent repeated generation and stale responses from replacing changed content. Incomplete or truncated batches retain valid titles and retry missing records individually once. Numeric string IDs and common JSON response wrappers are accepted. Connection, HTTP, output-limit and response-format failures are shown with the generation result. Errors back off automatically. Colour-only changes reuse the cached title. The base schema remains v6.

The title bar displays the selected activity metrics, with exact values in its hover tooltip. Their preferences remain under Settings → Status bar and the button's context menu. The title bar and settings preview combine human and AI activity across all eligible libraries, independent of the dashboard's temporary filters. Each recorded MCP or local API call counts once, regardless of result count. Both sources contribute to the same active days and streak. File and tab reading events follow the dashboard's 30-minute session rules. The navigation list shows current Zotero annotations.

## Calendar navigation

The period buttons and dates stay on the left. Activity Overview and Activity Details show the library switch on the right. In Group mode, the group selector and optional search appear to its left. Top Focus puts Articles / Authors / Journals in the same space and uses an independent date range. The Reset and Refresh icons stay together at the right edge. **Refresh** reloads data while preserving the current period, scope, filters, sort order and current page when possible. The refresh button reports the last successful update in its tooltip and accessible name. **Reset** restores the defaults. When a reload fails, the error and **Retry** stay visible above the affected content until a successful reload. They disappear when you switch to unrelated tools or settings.

Day selects a local calendar date. Week runs Monday through Sunday. Month selects a complete calendar month. Previous/next controls move one interval and preserve category, tag, color and article/evidence filters. Forward navigation stops at the current interval. Today / This week / This month returns to the current interval. Current periods show a “to date” label; future activity timestamps are excluded from the displayed results.

Switching a historical month to Day restores the last day viewed in that month, or its first day. Switching a week or custom range to Day retains its anchor date. All time and Custom hide the navigation controls. Clicking the heatmap selects a custom single-day range; selecting Day then enables adjacent-date navigation.

The four Overview metrics count activities, distinct articles, active days and activities per active day within the selection. Changes use the same filters for the previous period. A period in progress compares through the same local time, with dates clamped to the last day of a shorter month. Custom ranges compare with the preceding span of the same length. Averages have no comparison if either period has no active days. All time and individual hours omit the comparison.

The heatmap covers the last 182 local dates through today. Its five levels represent 0, 1, 2–4, 5–19 and 20 or more activities. Use the arrow keys to move by day or week and Enter to inspect the selected date. In the daily table, select a nonzero AI count to see that day's calls and their sources in the selected library scope.

The first date and cumulative days in the Overview footer cover the entire selected library scope, including history outside the loaded page. All follows the same feed and collection exclusions as the status bar.

Click an hourly bar to open Activity Details at that local hour. Choosing a new period clears the hour. Invalid custom dates clear the affected totals and disable sharing that selection until both dates are valid.

The Overview trend shows the selected week after three lighter weeks, or the selected year after the previous calendar year. A dashed line separates the two sections. The comparison uses the same filters and scale as the selected period. Click a bar on either side to inspect its records. Only the selected period contributes to the activity breakdown. The chart initially includes every category matching the current filters. Toggling a category in the legend affects only the chart and the records opened from it. When a nonzero bar would be shorter than 1% of the plot, **Log scale** turns on automatically. Toggle it to switch between linear and logarithmic heights. The choice applies to both the compact chart and its expanded view until you reset the filters. Log scale uses `log(1 + count)` for bar heights. Zero stays at zero. The axis labels, tooltips, totals and category shares use the original counts.

## Agent activity

The Overview ring shows each agent’s share of AI calls in the current selection. A search counts once even when it returns several papers. The card counts each paper once per library across all agents, so individual paper counts may overlap. Unlabelled local and proxy calls appear under **Unknown agent**. Hover over that row to see the request channels and action counts. Local clients can [declare the calling agent](mcp.md) for future requests. Select a source to see its calls, or choose **View activity** to inspect all AI calls in the selection.

## Tiered badges

Every badge progresses through Bronze, Silver, Gold and Diamond. There is no requirement to unlock another badge first and no streak reset. Historical evidence can immediately grant several tiers. Reached dates reflect the earliest qualifying event in the available local history, rather than an assertion about activity before recording began.

| Badge           | Metric                                                          | Bronze | Silver | Gold | Diamond |
| --------------- | --------------------------------------------------------------- | -----: | -----: | ---: | ------: |
| Research Rhythm | Distinct active dates                                           |      7 |     30 |  100 |     365 |
| Paper Trail     | Distinct positively interacted articles                         |     10 |     50 |  200 |     800 |
| Return to Ideas | Articles interacted with on at least three distinct dates       |      3 |     15 |   50 |     150 |
| Close Reading   | Distinct articles with annotation creation or modification      |      5 |     25 |  100 |     300 |
| Thinking in Ink | Distinct dates with note creation or modification               |      3 |     15 |   60 |     180 |
| Steady Practice | Calendar weeks with at least three active dates                 |      2 |      8 |   26 |      78 |
| In Print        | Items in Zotero's My Publications                               |      1 |      3 |   10 |      25 |
| Across Forms    | Distinct item types in Zotero's My Publications                 |      2 |      3 |    4 |       6 |
| Co-Authors      | Distinct collaborators in My Publications (auto-excluding self) |      2 |      6 |   15 |      35 |

The three My Publications badges (`In Print`, `Across Forms`, and `Co-Authors`) query Zotero's `publicationsItems` and creator metadata read-only when opening the dashboard, pressing Refresh, completing settings sync/import, and silently when switching to **Milestones**. For `Co-Authors`, normalized creator names automatically exclude the user's own name detected across My Publications.

Positive evidence includes `select_tab`, `open_file`, `pageChange_file`, `add_annotation`, `modify_annotation`, `highlight_annotation`, `image_annotation`, `underline_annotation`, `note_annotation`, `text_annotation`, `ink_annotation`, `add_note`, `modify_note` and personal `import_reading`. Records marked `shared-unattributed` (such as group-library Chartero imports or group-library recovered notes/annotations) do not advance personal badges. Download, redraw, indexing, library-only changes, closing, tagging, trashing and deletion do not advance badges.

Milestones use the full history regardless of the activity source filter. A recorded MCP call can contribute to active days and qualifying weeks. If the call identifies a paper, it can also contribute to Paper Trail and Return to Ideas. Reading a note or an annotation through MCP does not advance Thinking in Ink or Close Reading.

Repeated operations on the same date do not multiply day metrics. Articles are distinguished by library plus their recorded identity. Standalone notes count toward active dates and note dates but do not invent an associated article. A qualifying week can reach three days before it ends; qualifying weeks need not be consecutive.

Deleting an item in Zotero does not erase its earlier positive activity evidence. Purging or replacing the plugin's recorded history can change computed levels; levels are derived rather than permanently stored in a separate achievement table.

The year selector on the annual medal cover changes the featured medal and report links. **Lifetime badges** always uses the full history. Its summary shows the unlocked count, a segmented meter for the tiers earned and the number of unlocked badges below Diamond.

The grid fits one to three columns. Each medallion uses a 256×256 transparent PNG with a metallic ring and an SVG fallback. **All badges** lists earned badges by tier, then locked badges. **Closest to next tier** sorts by the fraction of the next threshold reached and places Diamond badges last. **Recently earned** shows the date the current tier was reached and puts badges with missing dates and locked badges last. Both the card and the detail dialog use the cumulative count divided by the next threshold. At 62 active days, for example, the bar is 62% full and shows 38 days to Gold.

Select a badge to rotate or flip the 3D medal, review the four thresholds and dates, or share an earned badge. **View records** opens Activity Details with the matching events across all dates. Return to Ideas includes papers with activity on at least three dates. Steady Practice includes weeks with at least three active days. The three publication badges open **My Publications** in Zotero.

The full research share card keeps six slots. Users can choose up to six badges in the share dialog (saved in `shareBadges`). The highest-tier unlocked badges fill the remaining slots regardless of the current grid order.

Single-badge sharing uses a 900 × 1350 portrait card. The central 424-pixel medal sits above a four-tier timeline with thresholds and dates.

### Adding a badge

To add a new milestone badge, update these four places:

1. **Artwork**: Place a `256×256` RGBA transparent PNG medallion at `addon/content/badges/<id>.png` (`tests/dashboard-growth.test.cjs` validates dimensions and alpha channel).
2. **Data model**: Register the badge ID and thresholds in `milestoneDefinitions`, compute its metric and tier-reached dates in `milestones`, and keep `milestoneEvidence` consistent in [addon/content/dashboard-model.js](../addon/content/dashboard-model.js). If the badge reads from My Publications, include its ID in `milestone-publications-note` handling inside [addon/content/dashboard-interactions.js](../addon/content/dashboard-interactions.js).
3. **Localization (every locale)**: Add matching keys to `dashboard.ftl` in every directory under `addon/locale/` (`en-US`, `zh-CN`, `ja-JP`, `de-DE`, `es-ES`, `ko-KR`, `fr-FR`, `pt-BR`), then run `npm run l10n` to regenerate the embedded tables in [addon/content/dashboard-l10n.js](../addon/content/dashboard-l10n.js). `tests/dashboard-l10n.test.cjs` fails when a locale misses a key or changes a placeholder. The collection-tree entry strings in [src/modules/ui.ts](../src/modules/ui.ts) (`LANGUAGE_OVERRIDES`) must mirror `addon.ftl` for every locale, which `tests/ui-entry.test.cjs` enforces.
4. **Markup fallback and tests**: Update the initial `/<total>` fallback in `#milestones-total` in [addon/content/activityLog.xhtml](../addon/content/activityLog.xhtml) and update badge counts, enumerations, and artwork assertions in [tests/dashboard-growth.test.cjs](../tests/dashboard-growth.test.cjs) and [tests/activity-view.test.cjs](../tests/activity-view.test.cjs), then run `npm test`.

`.milestone-grid` wraps automatically across 1/2/3 columns and `#milestones-total` updates dynamically from the computed array. The full research share card keeps a fixed 6-badge showcase slot (`selectShareMilestones`, `maxCount = 6`), and new badges appear automatically in the share dialog's badge picker.

## Collection activity chart

The Collections tab beside Daily breakdown shows category-stacked activity bars, sorted by count, for the top eight collections. Show all expands the remaining results. Hover or focus a row for the library/path, distinct article count, category counts and percentages. The row opens matching Activity records; its separate chevron explores subcollections. Breadcrumbs return to higher levels.

Root collections include descendant membership. Each operation counts once within a displayed branch even if its article is filed in both parent and child. Articles filed in multiple branches count in each, so totals may overlap. Inside a collection, “Directly in this collection” contains parent-filed articles without membership in any of its known descendant branches.

For articles identified only by AI calls, ZoTracer resolves current collection membership in memory using the library, local item ID and key. A single batch call adds one activity to each matching branch, even when several hits are in that branch.

The chart follows the current date, category, tag, color and focused-activity filters. Its Activity link applies a membership-based collection filter, so changing dates continues to show matching records from the newly selected period. Clear focus removes it. Milestone and article drilldowns replace the collection focus.

The chart hides the synthetic Unfiled, Other activity and Unavailable collections groups, including from the top-eight limit and Show all count. Their activities remain in the overall dashboard totals and Activity view. Directly filed items within an actual collection remain visible when drilling down.

Internally, “Unfiled” means the associated article has a known empty current membership. “Other activity” has no associated article, including standalone notes even if the note itself is filed in a collection. “Unavailable collections” identifies articles or collection metadata that cannot currently be resolved; missing data is not treated as Unfiled.

Names, hierarchy and article memberships are read from Zotero on opening/refreshing the dashboard. The chart describes current article membership rather than historical filing at the event date. Native item collection data is loaded in batches; no new collection-history table or database migration is needed.

The collection-tree entry uses isolated instance hooks verified against installed Zotero 10.0.9 source. Hooks, listeners and styles are removed on window/plugin unload; late initialization is cancellable. React-facing hooks explicitly retain the collection-tree receiver. Native ordering recognizes the entry as a leading virtual row while its custom identity and non-selectable action prevent it from supplying Recently Read search results.

<a id="workspace-and-discovery"></a>

## Activity, Explore and Tools

The sidebar contains ACTIVITY (Activity Overview, Activity Details, Top Focus, **Milestones**), EXPLORE ([Research profile](#research-profile), [Literature Radar](#literature-radar)), TOOLS ([MCP](mcp.md), [Academic Skills](guide.md#academic-skills)), and account actions (Settings, Feedback, Open Zotero), with share and GitHub star controls at the bottom of the rail. In the collapsed rail, hover or focus the brand icon to reveal the expand chevron. The expanded header chevron switches between an expanded sidebar and a compact icon rail. The choice persists in `extensions.zotero.zotracer.dashboard.sidebarCollapsed`. Settings provides appearance (Light/Dark/System), interface language (Follow Zotero / English / 简体中文), automatic update checks, debug logging, and local SQLite database statistics plus export/import.

**Connectors** detects ten local clients and offers per-client setup, repair and removal. These include [MiniMax Code](mcp.md#minimax-code), [WorkBuddy desktop](mcp.md#workbuddy) and [TRAE AI](mcp.md#trae). WorkBd shares the WorkBuddy entry. For TRAE, managed setup selects one IDE edition and keeps its existing connection when possible.

**Last MCP report** tracks successful deliveries by client and marks reports that predate pairing or resuming receipt. **Last local call** covers local API requests across all agents. **View activity** opens all recorded calls for the selected agent across both channels, retaining the period and library filters. **Manual setup and advanced settings** contains the manual token and proxy instructions.

The page title stays above the controls as the content scrolls. The toolbar wraps groups on narrow windows. Top Focus displays totals in its dimension buttons. The first three rows in the current sort order determine coverage. Each matching event counts once, even for coauthors and multi-paper calls. The bar is hidden for fewer than three entries. Milestones puts year selection and sharing above the gallery and shows progress with the badges. Report navigation and sharing stay together in the report toolbar.

**User guide** opens the corresponding section in the Chinese or English handbook. Other locales indicate the English fallback. If the browser fails to open, users can copy the link. Keep the fragment identifiers in `page-help.mjs` and both guides in sync. The site builder also preserves older heading links. See [the English guide](guide.md) and [the Chinese guide](guide-zhCN.md).

**Page tour** is available in Activity Overview, Activity Details, Top Focus, Milestones, Reports, Research Profile, Literature Radar, Connectors, Academic Skills and Preferences. Each tour highlights controls in the current view. Advancing can reveal an offscreen section. Only the user can activate a control. Esc or Exit returns focus to the trigger. Changing the view or a Radar or Preferences tab ends the tour. Share and feedback dialogs have their own guide links. Keep these steps in `page-tour.mjs` separate from first-run data preparation in `onboarding.mjs`.

In **Activity Overview**, the summary card shows rolling metrics, the selected activity count, the distinct paper count and a treemap. Each category with activity gets a rectangle sized in proportion to its count. Labels show the category name, exact count and percentage. When a label does not fit, it appears below the treemap in the matching color. An empty selection shows zero totals and an empty state.

Click a rectangle or its label, or focus the category and press Enter or Space, to open the first matching page in **Activity Details**. This carries over the date and library and clears prior agent and AI action choices. Returning through the sidebar preserves those choices. Counts appear on the filter options. Pagination shows both records and groups and uses groups for page size.

Activity Overview and Activity Details share compact All / Personal Study / Collaborative Research icon buttons with accessible names, hover labels and selected-state highlighting. Classification uses Zotero's native library type, never its display name. Personal Study covers the personal library; Collaborative Research covers group libraries and offers a specific-group selector, with name search for larger lists. Scope changes preserve date, category, tag and color filters while clearing article, milestone-evidence and collection drilldowns. All excludes known RSS libraries but retains unresolved historical library records so that old activity is not silently lost.

In **Activity Details**, expand **Colors** to choose annotation colors or **Tags** to search for tags. Selecting several values in the same filter matches any of them. Different filters apply together. For example, selecting one tag and two colors shows records with that tag and either color. Selected tags stay visible above the choices and can be removed individually. Choices initially occupy about two rows, with Show more/fewer and a bounded scroll area for larger lists. Long names are truncated with full-name hover labels. Tag search only narrows available choices and does not change the active activity filter. Reset also clears tag search and collapses the choices. Counts for each filter reflect the other active filters.

In **Activity Details**, **All calls** includes both research and auxiliary records. Filter by **AI research** for seven research actions or **Auxiliary** for supporting operations. **All** also includes human activity. Auxiliary calls stay out of research totals, active days, agent charts, paper rankings, milestones and research profiles.

The **AI sources** filter appears for all calls, auxiliary records and individual research actions. **All sources** clears the agent selection, while **All** also clears the action selection. The filter groups calls by agent. For example, Codex calls through MCP and tagged local requests from Codex share one count. Calls without an identifiable agent appear under **Unknown agent**. The first five sources appear in order of call count. Choose **More** for the remaining sources. Selecting several agents includes calls from any of them. CSV exports include selected auxiliary calls. Shared research statistics exclude them. The CSV includes the agent in the **Activity source** column. Manage [recording](mcp.md) under **Tools → MCP**.

The seven actions cover searches, paper details, full text, pages or sections, annotations, notes and library updates. Each search or batch contributes one call to the timeline, activity totals and CSV. In Activity Details, expand **Linked articles** to see titles in result order and open a paper in Zotero. The list shows 20 papers at a time. Each distinct parent paper receives one hit in Top Focus, including papers beyond the first 20. Filters keep only matching papers within a call and preserve a single timeline entry. The returned result count can exceed the number of linked papers when several results share a parent or a result has no identifiable parent. Calls without a known library appear only when the library scope is **All**. **Opened later** indicates a subsequent file open or reader tab selection for the same paper through the end of the selected period. Neither a tool call nor this indicator establishes reading duration or who opened the paper.

Top Focus has its own period and ranks papers across non-RSS libraries. A call without an associated paper adds no ranking entry. Opening a ranked item shows the matching articles and dates in Activity Details. Activity Details keeps its selection when you browse rankings from the sidebar.

Top Focus applies local author links and per-item journal decisions through `ranking-identities.mjs`. The `dashboard.rankingIdentities` preference stores author grouping keys and journal choices scoped to the library, item and source evidence. The journal review groups papers by normalized title, abbreviation and candidate ISSN sets. Conflicting numbers remain individual. Explicit choices take priority over opt-in rules. Rules cover eligible existing and future items and pause if the candidate sets change. Suggestions prefer a unique abbreviation, then a unique primary title, then a strict majority of identified items. They never write choices on their own. The base entity index stays independent for reports and other views. A single activity counts once per linked identity, including multi-paper AI results.

Settings uses General / Status bar / Data / AI / Advanced categories in a fixed icon-and-label toolbar, with one full-width internally scrolling panel. General contains appearance, language and version checks; Status bar contains the title-bar pill controls and the badge/report/research-review switches; Data contains import/export, library and Chartero recovery, and expandable database statistics. Advanced contains debug logging and technical database metadata. Appearance uses icon-and-label segments, boolean options use native switches, and refresh/recheck actions use labelled icon buttons. Language reload controls appear only after changing the language.

From Literature Radar, open **Settings → AI** to configure the model. Use the return button to resume the same Radar tab, scroll position and unsaved edits. A change to the AI destination requires a new preview before sending. Manage sources and scheduling in Radar.

AI settings keeps provider, API key and model selection visible. Connection options and explanations are expandable; local/custom providers initially expand their endpoint field. Keys remain masked unless explicitly revealed, and are still saved through the provider/endpoint-scoped native vault. Request/token summaries remain visible, with detailed usage and accounting explanations collapsed. Asynchronous updates preserve the active settings panel's scroll position.

Manage and refresh RSS subscriptions in Zotero. [Literature Radar](#literature-radar) scans the feed items Zotero has already downloaded without changing them.

The theme control uses SVG sun/moon/system icons. The GitHub pill opens the ZoTracer repository and displays its public star count. An anonymous GitHub API request runs independently of dashboard loading, has a five-second timeout and caches successful counts for six hours in `extensions.zotero.zotracer.dashboard.githubStars`. Failure retains a labelled cached count or displays an em dash; it never substitutes a fabricated zero. No library or activity data is sent with this request. A valid zero-star response is displayed as zero.

## Library history recovery

ZoTracer can recover document additions as well as annotation and note creation records from the `dateAdded` timestamps already stored in Zotero, including for existing users after upgrading. Recovery runs in the background, resumes after interruption and skips items with an existing addition/creation record. It covers undeleted personal and group library documents, annotations and notes (excluding RSS feeds, attachments, trashed/deleted ancestors, recognized plugin storage containers such as Chartero, Zotero Style and Career Tracker, and importer-generated metadata child notes such as Scopus citation counts, WoS conference dates/locations, Wayback Machine version URLs and arXiv import comments; user notes and web-clipped notes remain included). Modification dates (`dateModified`) are not converted into edit events.

Recovered events are labelled **Recovered from Zotero’s added date** in Activity (with a shared-library notice for group-library notes and annotations). They restore an initial library, annotation and note timeline without inventing reading sessions or historical edits. Item metadata and text reflect their current state. Recovered annotations and notes in your personal library count toward Milestones and can trigger review reminders. Group-library records marked `shared-unattributed` are excluded from both. See **Settings → Data → Library history** for status or to recheck missing history safely. Rechecking does not clear existing activities.

### Plugin updates

Update checks only notify; **Update now** starts a user-requested update through Zotero's native add-on manager. The dashboard shows download progress, then an installing state. Once the new plugin has initialized its database and window entry, it reopens the dashboard and confirms the installed version. Closing the dashboard during download does not cancel the update. Failed downloads or installations offer retry and a manual release-page fallback. The native update manifest determines compatible versions and verifies the package. A version-specific local restoration request expires after ten minutes, refreshed when installation begins, and is consumed once by the matching new version.

### Chartero history

Application settings includes a Chartero history card with progress, status and a recheck action. Startup automatically checks for changed source notes. Imported reading appears with a separate Chartero label, recorded duration and page count. Shared group-library history carries an attribution warning. Source data is read only; aggregate totals without dates are not presented as historical reading activity.

### Research profile

Open **Explore → Research profile** to review core topics, recent focus, emerging topics, research methods and representative papers. This page works without an RSS subscription or an AI model.

ZoTracer generates suggestions locally on demand and caches them for up to 7 days. Choose **Refresh suggestions** to update them sooner. The profile uses the past year of personal library activity and excludes group libraries and excluded collections. Core topics reflect sustained interest across months. Recent focus reflects recent engagement. Emerging topics are new or gaining attention quickly. ZoTracer identifies methods in titles and selects representative papers based on engagement and topic coverage.

Select a suggested topic, method or paper title to inspect the activity counts and supporting papers. **How suggestions work → How counts work** explains the metrics. Reading days follow the start of each session. Turning a page after midnight during the same session adds no extra day. Each note and annotation counts once. Agent reads of full texts, annotations and notes count once per linked paper, day and type of action. Searches do not count. The supporting events, counts and scores stay on this device. Agent reading can suggest interests, with less weight than personal engagement.

Select the **Agent reads** count to see the breakdown by action and up to five of the most frequently accessed papers. Unattributed local API requests and batches linking more than 10 papers are excluded. Each Radar scan refreshes the profile and applies your saved overrides. With AI recommendations enabled, the topics and representative titles in your profile can reflect agent reading.

Select **Edit** to change the suggestion, or click a custom tag or title with no supporting evidence to edit it directly. Use **Add** or **×** to add or remove entries. **Bulk edit** accepts one entry per line. Pinned and excluded terms also accept commas or semicolons. Set the recent activity window from 7 to 90 days. **Done** closes the editor. Select **Restore automatic updates** for a manually edited field and save to resume automatic suggestions.

Use **Go to Literature Radar** and **Edit research profile** to switch between pages while keeping your drafts and place in a digest. Save the profile and schedule separately. **Save changes** on the profile page applies your edits to the next scan without enabling scheduled scans or changing permission to send data to a model. If you change your profile after previewing an AI request, review the updated data before sending.

### Literature Radar

Open **Explore → Literature Radar** and choose **Daily reports** to read or generate a digest, or **Schedule** to manage feeds, screening and timing. **Edit research profile** opens the separate [Research profile](#research-profile) page. For AI recommendations, configure a model in [AI settings](#ai-settings) and choose **Generate digest**. By default, you can review the data before sending it to your model. You can also use **Local only** without a model.

Open **Daily reports** to see each date, recommendation count and unread status. **Unread only** hides a date as soon as you open its issue. The issue stays open. Use **Load more** to check older dates. When there are several sections, the chapter bar lets you jump to **Key papers**, **Worth watching**, **Explore**, **Methods and data** or **Research suggestions**. **Worth watching** groups papers by topic.

Issues start in **Compact** mode. Select **Detailed** to see more authors, research ideas or longer feed excerpts. Expand individual entries or use **Expand all** and **Collapse all**. Returning to the same unchanged issue during a Radar visit restores the reading mode, expanded entries and scroll position.

Click a linked title to open the article in your browser using the feed link or DOI. Expand the original abstract or related library papers separately to verify the evidence. Radar flags missing abstracts and descriptions that contain only publication details. These labels leave the stored feed text and AI request unchanged. Opening a recommendation leaves the feed and library unchanged.

The four figures at the top show feeds successfully scanned for this issue, papers scanned, eligible candidates and recommendations. Expand a failure notice to see affected feed names or IDs. Check and refresh these feeds in Zotero.

The first scan looks at items added to each selected feed in the past seven days. Later scans resume from each feed’s last successful scan, with a two-hour overlap for late arrivals. An unavailable feed keeps its place. Generating again on the same local date updates that issue with new arrivals and changes to your profile. ZoTracer can reuse an unchanged AI digest.

#### Recommendations and feedback

ZoTracer removes duplicates, papers already in your library, previous days’ picks and papers containing excluded terms. When a later feed entry lacks a DOI, Radar can match an earlier recommendation by normalized title and first author, or by a sufficiently long title and year. Different known DOIs stay separate. AI considers every remaining title against your profile. It reviews abstract excerpts and related library titles for up to 30 candidates by default. You can set the shortlist size from 20 to 40 in **Schedule**.

The model can select up to five key papers and ten additional papers to watch. It may recommend none. Each key paper can link to up to three related works from your library, with a reason for each connection. Check the source before using an AI interpretation.

Open **Profile for this issue** to see the profile used for that digest. New reports show matching topics, research methods and feedback beside the paper. A method match alone usually places a paper in **Worth watching**. Older reports keep their original reasons.

**Helpful** raises the priority of similar work. **More like this** gives it a larger boost. Click the same choice again to clear it. **Not interested** hides only that paper. **Fewer like this** also lowers the priority of similar work. Choose **Undo** to restore a hidden paper. The influence of feedback fades with time. Use excluded terms to block a topic.

When more than 30 candidates qualify at the default review depth, Radar reserves up to seven places for strong local matches and three for exploration. The other twenty go to the model’s top choices. Overlap and unused places can be reassigned. The final digest can have fewer recommendations.

Local ranking caps each category at 30 points for recent focus, 25 for core topics, 15 for similarity to representative titles, 10 for methods, 10 for emerging topics and 10 for feedback. Title matches generally carry more weight than abstract mentions. Known aliases include SAOM, its English expansions and corresponding Chinese names. Pinned terms take precedence and excluded terms still block a match. Repeated imports cannot accumulate points for the same word. Feedback uses the selected recent window as its half-life and expires from scoring after a year. Each additional selection from the same topic or feed gets a smaller boost.

#### Scheduling and privacy

In **Schedule**, clear **All subscriptions** to search for individual feeds. **Select all** and **Clear selection** affect only visible search results. Select at least one feed. The source list flags failures from the last scan. Set a limit of one to five key papers, a frequency and a local time, then select **Save changes**.

New installations default to daily scans at 08:30 local time. Scheduling starts when you generate your first report or save your Radar settings. **Last report** shows the last generation time. **Next run (saved schedule)** reflects the saved settings, so draft changes leave this estimate unchanged. Choose **Manual only** and save to turn off scheduling. Zotero must be running to scan. After missed runs, ZoTracer catches up once for the most recent scheduled date. A scheduled report with picks can send [an alert in Updates](notifications.md#literature-radar).

- **AI with confirmation per issue** is the default. **Generate digest** opens a preview when a model and candidates are available. For a scheduled report, choose **Preview AI digest**. Review the destination, data and maximum request count before confirming. Until then, the report shows available local matches.
- **Automatic AI recommendations** requires explicit approval for both scheduled and on-demand scans. Check the provider, endpoint and model, tick the consent box and save. Changing the destination pauses automatic sharing. Upgrades preserve your saved schedule and mode. The expanded sharing scope requires fresh approval.
- **Local only** uses local matches and feed excerpts without sending Radar data to a model.

In the preview, search by title or journal and filter by **Has abstract** or **Related papers in library**. Expand a title to inspect available text and related titles. The preview shows both the visible count and the full candidate count. Filters change only what you see. **Send and analyze** still covers the entire candidate pool.

For AI recommendations, the model receives your profile, including representative titles and pinned and excluded terms, and the titles and journals of all eligible candidates. If the pool exceeds the shortlist size, Radar screens titles in batches of up to 80. A final request includes abstract excerpts and related library titles for shortlisted papers. Smaller pools take one request. For example, screening 426 titles can take six requests and a seventh for the final digest. Provider fees and retention policies may apply.

Radar uses numbered identifiers for papers. Your reading history, notes, annotations, library abstracts and PDFs stay local. If AI analysis fails, you can still review the local matches.

ZoTracer keeps reports, feedback, feed progress and settings in its local SQLite database. Removing one report removes its alert and preserves your feedback and scan progress. A full database export includes these records, so keep it private. Merging an export into another installation leaves that installation’s Radar data and automatic sharing permissions unchanged.

If you upgrade from an earlier version, your saved analyses remain in the local database. The dashboard no longer opens or creates those analyses.

### AI settings

Preferences → AI settings configures OpenAI-compatible Chat Completions endpoints and models. Presets cover OpenAI, DeepSeek, Qwen, Kimi, MiniMax, GLM, Hunyuan Hy4, Gemini, local and custom compatible services. Provider profiles remember their endpoint and selected model independently. API keys are saved on explicit Save in Zotero/Gecko's local encrypted login manager, scoped to the provider and exact endpoint, and never in ordinary preferences or research database exports. Switching providers restores the matching key. Changing destinations cannot send another endpoint’s key. Clearing a key and saving explicitly removes that destination's credential. Locked/unavailable vault errors remain visible.

After key entry, the model selector offers suggested models and an explicit Fetch available models action, using the provider's compatible `/models` API. Unsupported or failed listing leaves suggestions and manual model entry available. Listing never sends research fragments or creates a paid completion. Late responses cannot replace another provider's models. Automatic annotation titles use the same provider in the background when enabled. Only HTTPS or loopback HTTP endpoints are allowed. Highlights and comments can contain private text. Provider pricing and retention policies apply to sent records.

AI settings displays persistent local call and token totals per provider, endpoint and model. Generation attempts and model-list requests are counted separately. Failed HTTP requests count as attempts. Input/output/total tokens are stored independently from the service's `usage` fields, even if ZoTracer cannot parse the generated text afterward. Missing fields remain unknown (shown as `?` for partially known totals), never estimated by adding fields or counting text. Use the local totals to monitor usage. Check your provider's statement for charges. Writes are serialized across dashboard windows. No API key, prompt or result text is included in usage metadata.

Each Radar request times out after 90 seconds. ZoTracer checks candidate IDs against the supplied batch and library references against the titles supplied for that specific paper. If the response fails validation, the report keeps the local picks. The API key goes only in the Authorization header. See [Scheduling and privacy](#scheduling-and-privacy) for the information sent to the model.

Provider presets are editable suggestions, not availability or pricing guarantees. Official references checked on 2026-12-11: [OpenAI](https://developers.openai.com/api/docs/models/gpt-5.4-mini), [DeepSeek](https://api-docs.deepseek.com/), [Qwen](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope), [Kimi](https://platform.kimi.com/docs/get-api-key), [MiniMax](https://platform.minimaxi.com/docs/guides/text-generation), [GLM](https://docs.bigmodel.cn/cn/guide/develop/http/introduction), [Hunyuan Hy4](https://cloud.tencent.com/document/product/1823/130078), [Gemini](https://ai.google.dev/gemini-api/docs/openai). Kimi, MiniMax and Hunyuan use the mainland endpoints by default; use the matching international endpoint (for example `api.moonshot.ai`, `api.minimax.io` or `tokenhub-intl.tencentcloudmaas.com`) when your account requires it. Hunyuan needs a TokenHub API key, not a Tencent Cloud CAM SecretId/SecretKey. Qwen uses the existing Beijing endpoint by default; other regions and workspace-specific domains require the matching endpoint and API key from the user's console. Optional sampling parameters are omitted for compatibility across models.

### Feedback and community support

**Feedback** opens a local form for bug reports, feature suggestions and migration issues. The three localized prompts generate the bilingual Markdown used by the GitHub Issue templates. Changing category keeps the answers in order. Editing the final preview makes its exact text authoritative for copying and opening a draft. The form stays read-only until the user confirms restoration of the generated version. Closing the dialog retains edits in the current dashboard window's memory. Clearing the draft requires confirmation.

The optional diagnostics section starts checked and collapsed. It includes the ZoTracer version, Zotero version, applied database schema version and up to 20 recent technical events from this session. The 50-entry memory buffer contains allowlisted event names, timestamps and numeric codes. The generated summary excludes raw Zotero debug output, API keys, request payloads, file paths and library content. This buffer is separate from verbose debug logging. If storage is unavailable or takes longer than three seconds, the schema is marked unavailable. Users can edit, copy or exclude the diagnostics independently.

**Open GitHub draft** passes the title and reviewed body to GitHub in a URL. Publication requires confirmation on GitHub. The plugin stores no GitHub credentials. Above the 7,500-character encoded URL limit, **Copy full draft** and **Open blank issue** allow manual transfer without truncation. The email link pre-fills only the address and a versioned subject. [Community discussions](https://github.com/etShaw-zh/zotracer/discussions) opens without draft content.

## Periodic reports

Open **Milestones** in the dashboard. A gold star next to **Milestones** indicates unread monthly or annual reports. Choose a year on the cover to see the medal, its supporting evidence and the report links for that year. Use **Open year in review**, the dated monthly link or **Past recaps** to read reports. The cover highlights the year in December and January, and usually the latest completed month with activity the rest of the year. A [report notification](notifications.md#periodic-reports) opens its month or year directly.

Monthly and annual reports replace the old weekly reports. The **Week** filter in Overview and Activity, the weekday distribution and weekly streaks are still available. An old weekly link opens the month containing its start date.

### Reading a recap

- **Year in review** follows your reading calendar, authors and journals, a paper you returned to, annotations and milestones. Chapters adapt to the records available. The opening scene starts playback unless your system requests reduced motion. Use **Pause** to linger, **Play** to resume, or the arrow keys and chapter controls to move at your own pace. Press **Esc** to return to the badges.
- **Library growth** counts distinct new papers and attachments separately. The golden share of the shelf shows how many new papers had a reading, annotation or note record between the day they were added and the end of the report. The share is omitted if only attachments were added.
- **Curation** counts distinct papers with changes to tags, collection membership or bibliographic details. One paper can appear in several categories and counts once in the total. Recorded metadata changes can include synced edits. Recovered history may lack attachment or curation events. Both chapters use only recorded changes and skip missing categories.
- In **Calendar**, each book spine represents one month and each gold line marks one active day. Select a spine to open its monthly report. **Back to year in review** returns you to the chapter you left.
- **Hours** shows the local hour when you were active on the most distinct days. The 24 bars on the dial count days of reading, annotating or taking notes. Repeated activity within an hour on one day counts once. Ties favor the hour with more records, then the earlier hour. The chapter needs at least three dates with timed activity and at least two dates in the same hour. Date-only records and daily Chartero totals have no reliable hour and are skipped here.
- **Returns** counts papers with activity both this year and in any earlier year. The hourglass highlights the longest gap from a paper’s last recorded visit before January to its first visit in the selected year.
- **Companion** finds the paper with the longest span from its earliest recorded visit to its last visit in the selected year. It needs visits on at least two different dates. The stars below the tree mark the years with activity on that paper.
- Both spans measure elapsed calendar days in the selected library scope. They use available local history, including years before the previous year. Choose a linked title to pause and return to Zotero. These three chapters also appear in report details and private HTML and Markdown exports. The share card omits them. The annual video uses only their aggregate statistics.
- **Monthly reports** show your activity calendar and how many articles also appeared the previous month. Browse excerpts and follow a paper or linked annotation back to Zotero.
- Both reports open with music off. Use the sound wave in the header to play the score. During the year in review, **M** also toggles music and a soft bell marks each new chapter when music is on. Pausing the story pauses the music. Hiding the window suspends playback, and leaving the report stops it.
- During the year in review, select **Report details** to compare periods and browse papers, excerpts, collections, tags, authors, journals and badge upgrades. Select **Monthly** to switch to the current month for this year or the latest month with records for an earlier year. The annual report also lists matching entries from Zotero’s **My Publications**. A badge can advance several levels in the same period. The poster shows up to three upgrades and gives the full count, including upgrades earned through work in group libraries.

### Exploring report details

In **Recording rhythm**, toggle reading, annotation, note, attachment and library activity in the legend. Keep at least one category selected. The heatmap shows daily totals and the stacked bars show days in a monthly report or months in an annual report. The filters apply to the chart. Summary figures and exports still cover the full period.

**Log scale** makes small bars easier to see alongside peaks. It turns on automatically if a nonzero bar would occupy less than 1% of the chart height on a linear scale. Scaling uses `log(1 + count)` for bar heights and preserves counts and category shares. **Reset** restores all categories and automatic scaling.

Select a date with records or a bar to open **Activity Details** for that date range, library scope and selected categories. Choose **Back to report** to restore your place and chart settings. Select a collection, tag, author or journal to inspect related research records. In **Focused articles**, expand excerpts by paper or choose **Expand all excerpts**.

### What the numbers mean

ZoTracer rebuilds reports from local history when you open them. Recovered records and edits to metadata or excerpts can change what you see when revisiting a period. A coverage notice shows when local history starts partway through a period. Current periods run through today and compare with the same number of elapsed days in the previous period, up to its end. Completed months and years compare with the full preceding period.

Monthly and annual reports exclude Agent calls regardless of the activity source filter. Open **About these figures** to review counting rules. A week with only library activity contributes to the recording streak.

A **recorded day** is a local date with at least one of the five activity types in **Recording rhythm**. Overview and report posters divide the activity count by recorded days for the daily average. A day with only library work contributes to both the numerator and the denominator.

A **research active day** is a local date with reading, annotation or note activity. Adding an item to the library alone does not count. A year with only additions or curation can still have a year in review and video. Its library days are separate from research activity. A standalone note can make a day active without adding an article. An article counts as revisited after activity on at least two dates in a month or three dates in a year. Carryover checks the full previous period. An article absent then may have been read earlier.

**Articles, authors and journals** cover articles with reading, annotation or note activity during the period. Reports use the same grouping as Top Focus and count all distinct authors and journals before showing the top five of each in the details. Journal grouping uses validated ISSNs and electronic ISSNs. Papers without an identifier share one group per normalized title. A title matching a single identified journal joins that journal. Conflicting identifiers and ambiguous matches are labeled as unconfirmed and excluded from counts and medal thresholds. When the metadata is missing for an entire category, the recap and video omit that count.

**New annotations** and **new notes** count each identifiable annotation or note once when created. Edits contribute to activity but do not count as new creations. Reading duration appears only when Chartero supplied recorded seconds.

### Research rings and cumulative milestones

**Research rings** count calendar years from the first recorded research activity or paper addition in the selected library scope. The scene appears before the epilogue when both the report year and an earlier year have qualifying records. Years with no records keep the previous totals. The current year runs through today. An older report stops at the end of its year.

In annual report details, find **Research over the years** below **Recording rhythm**. Choose active days, papers with activity, annotations, notes or papers added. Switch between **Total** and **Added that year** to compare cumulative totals or yearly gains. A paper can enter the library in one year and first attract research activity in another. Each total counts it once. HTML and Markdown exports show all five series. The reader also highlights papers and authors with activity in the report year and at least two other calendar years.

A star marks the highest new threshold reached for each measure during the report year. Notes start at 10, 20 and 50. All five measures continue at 100, 200, 500, 1,000 and so on. These markers do not affect badge levels or annual medal eligibility.

### Annual medals

With at least three active days in your personal library in a year, you can earn one commemorative medal for that year. ZoTracer checks the following conditions in order and shows the first match with its supporting count. If none apply, the year has no title.

**Annual collection** starts collapsed and shows how many designs you have collected. Expand it to see all seven designs in award order. Select any medal, including a grey one, to see its requirements and every year you earned it. Repeated awards of one design count once. Selecting the large medal opens the collection at that design. Use the left and right arrow keys to switch designs or years. Browsing the collection leaves reports unread.

Choose **Save commemorative medal** in the closing scene of a year in review to save a PNG. ZoTracer recalculates the collection from personal records on this device. These medals are separate from the nine all-time milestone badges. Each uses its own 256 × 256 RGBA artwork in `addon/content/badges/annual-*.png`. The cover, closing scene, PNG and video add the [dated bezel](../src/dashboard/recap-art.mjs).

| Annual medal         | Evidence within that year                                                      |
| -------------------- | ------------------------------------------------------------------------------ |
| The Close Reader     | One article on at least 7 different days                                       |
| The Returning Reader | At least 3 articles on at least 3 different days each                          |
| The Steady Reader    | Activity in at least 9 different months                                        |
| The Ink Collector    | At least 20 new annotations                                                    |
| The Curator          | At least 100 distinct papers organized                                         |
| The Book Collector   | At least 300 distinct papers added, excluding attachments                      |
| The Explorer         | At least 10 articles, or at least 5 articles covering 5 journals or 20 authors |

The Explorer uses distinct articles, authors and journals. Qualifying through multiple routes still earns a single medal. The closing scene gives the journal count when it qualifies, then considers the author count, then the article count. The ten-article route remains available even if metadata is incomplete.

### Saving and sharing

Open **Share & export** in report details. **Save video** is also available directly during the year in review.

- **Save video** creates a vertical 720 × 1280 MP4 of a month or year. The video runs 8–28 seconds. Up to twelve scenes change on the beat, skipping any with insufficient data. Annual clips show the report year, aggregate statistics and an annual medal when earned. The shelf and file cards show library growth and curation totals without file names, tag names or collection names. The clock shows the most active hour and the number of days with activity in that hour. The hourglass highlights the longest gap between visits across years. The tree shows the longest reading span and the number of active days for that paper. Research rings add four seconds and share the number of years, final totals and new milestones. The annual video omits specific dates and the year-by-year breakdown. An ongoing monthly video shows the calendar range covered so far. All videos exclude paper titles, names, tags and excerpts.
- ZoTracer encodes H.264 video at 24 fps with optional AAC music on your device. The target is about 4 MB for a 24-second clip. Actual file sizes vary. The plugin includes an offline encoder for systems without native MP4 recording, so no upload or extra installation is needed.
- **Video soundtrack** starts with the reader’s current setting. Change it in the preview without changing the reader. A silent export has no audio track. A musical export contains only the bundled score, with a closing phrase for each supported duration. The plugin never records the microphone or system audio. The [score generator](../scripts/render-recap-music.mjs) uses FFmpeg only when a developer regenerates the packaged music.
- **Share PNG card** lets you save or copy a 1080 × 1540 poster. Collections and tags are hidden unless you opt in. The card is also available if video encoding is unavailable.
- **Open HTML** opens a printable offline report in your browser. Set **Include excerpts in HTML** before opening the report. This setting applies only to HTML and is independent of which excerpts you expand on screen. Review paper titles, links to Zotero items and any excerpts before sharing or printing to PDF.

## Update notice

After an upgrade, the dashboard shows a dismissible banner once per version and offers the same notes from **Settings → General → Current version → See update history**. The dialog opens the current version and keeps older versions collapsed. The notes are curated, user-facing highlights bundled in `src/dashboard/release-notes.mjs`; they do not depend on the GitHub release body. A fresh install is seeded silently, and a version without notes never opens the notice.
