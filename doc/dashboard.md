# Research dashboard

Open the dashboard through the activity pill in the title bar’s top-right corner or through **Reading History**, directly beneath **Recently Read** in the personal library’s collection tree. Clicking or pressing Enter/Space on either entry opens the existing dashboard window; repeated activation focuses it. The tree action preserves the current document-source selection and does not accept item drops. It follows the native library’s collapse and Recently Read visibility/filter state. The previous toolbar entry is removed.

## Title-bar activity pill

A compact pill sits in the title bar, immediately left of the sync button, so the numbers are visible without opening anything. It opens with the ZoTracer mark at 16px, using the original artwork with the brand green plate recoloured to toolbar grey (`#8a8f98`); the white book is unchanged. Fixed colours are intentional here, unlike Zotero's own context-fill icons: the plate has to stay grey and the glyph white in both themes. It holds two slots, each stacking a value above its metric name: the primary metric on the left and an optional secondary metric on the right, separated by a thin divider. Values are tabular so they do not jitter as they change, and they use the same compact notation as the dashboard cards (`2.8万`, `27.6K`), so a five-digit total never stretches the pill; the exact figure is kept for the hover tooltip. While ZoTracer is still recovering library history, the pill shows an ellipsis instead of zeroes and refreshes every few seconds until the counts are complete.

Five metrics are available in either slot:

| Metric      | Shows                                                                  |
| ----------- | ---------------------------------------------------------------------- |
| Today       | Activities recorded today                                              |
| 7 days      | Activities across today and the six preceding days                     |
| Streak      | Consecutive days with at least one activity, ending today or yesterday |
| Total       | Every recorded activity in the retained history                        |
| Active days | Distinct calendar days with at least one recorded activity             |

Reading statistics collapse raw `select_tab`/`open_file`/`pageChange`/`close` events into one reading session per attachment within 30 minutes; page turns and closes do not add a second activity. The dashboard Activity list and the status popover use the same session view, while the raw events remain untouched in the database.

All five values use the same visible, feed-excluded activity set as the dashboard's **All** scope: Today matches the Day period, 7 days and 30 days match the Overview rolling mini-stats, and Total/Active days match **All time**.

The defaults are **Today** for the primary slot and **Total** for the secondary slot. Right-clicking the pill opens a menu with a submenu per slot; the secondary submenu also offers **None**, which hides the right slot and its divider. The primary slot cannot be hidden. The same three controls live in the dashboard's **Settings → Status bar** category, together with badge, weekly/monthly/annual and research-review preferences: a switch that shows or hides the pill, a menu per slot, and the update switches. Changes apply immediately to every open Zotero window, without a restart. Choices are stored in `extensions.zotero.zotracer.statusWidget.enabled`, `.primary` and `.secondary`. Hovering shows both visible metrics as a tooltip.

### The left-click popover

Clicking the pill, or pressing Enter/Space on it, opens a popover instead of the dashboard. It is laid out like a compact dashboard page:

1. **Headline numbers** — today, the last seven days and the last thirty days.
2. **Activity heatmap** — 26 week columns with Monday on top, using the dashboard's green ramp. Month labels run above the grid where the month changes, and a less-to-more legend sits underneath. Days still in the future are left blank; hovering a cell shows its date and count.
3. **Updates** — a short guidance line, then badge, report, research-review and system messages with a colour-coded type label, summary and time. Unread rows carry a subtle tint. The list is the only scrolling area and gets the space freed by removing the old trend chart; **Mark all read** appears while anything is unread and the section links to the dashboard's notification settings. An empty inbox explains what will appear and where to change the cadence.
4. **Actions** — **Open dashboard** and a gear button for **Settings → Status bar**, both at the bottom so they stay reachable regardless of the unread list.

On the first launch after an install or version update, a small hint anchored below the pill explains the click, right-click and settings actions. It is shown once per version, can be disabled permanently, and shares a single window claim with the Reading History hint so only one onboarding panel appears at a time.

The popover is filled when it opens, not on the 30-second pill refresh, because the digest costs extra queries. While it stays open, a newly recorded activity still updates the headline numbers. The card has a fixed 340 × 560 px footprint (capped at 78% of the window height); the updates list scrolls inside it. The old daily trend chart was removed from this compact surface so the inbox has more room; the full trend remains in the dashboard. Clicking the pill again, pressing Escape, or clicking elsewhere closes it without opening anything.

## Calendar navigation

Time period buttons and compact date navigation share one toolbar, with Filters and Refresh on the right. The former global article/tag text search is removed; tag search inside Filters and literature search inside Subscriptions remain available.

Day selects a local calendar date. Week runs Monday through Sunday. Month selects a complete calendar month. Previous/next controls move one interval and preserve category, tag, color and article/evidence filters. Forward navigation stops at the current interval. Today / This week / This month returns to the current interval. Current periods show a “to date” label; future activity timestamps are excluded from the displayed results.

Switching a historical month to Day restores the last day viewed in that month, or its first day. Switching a week or custom range to Day retains its anchor date. All time and Custom hide the navigation controls. Clicking the heatmap selects a custom single-day range; selecting Day then enables adjacent-date navigation.

The overview's 7-day and 30-day summary cards remain rolling windows relative to today; they apply the other active filters. They do not become historical calendar windows when the selected period changes.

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

The three My Publications badges (`In Print`, `Across Forms`, and `Co-Authors`) query Zotero's `publicationsItems` and creator metadata read-only when opening the dashboard, pressing Refresh, completing settings sync/import, and silently when switching to the Milestones view. For `Co-Authors`, normalized creator names automatically exclude the user's own name detected across My Publications.

Positive evidence includes `select_tab`, `open_file`, `pageChange_file`, `add_annotation`, `modify_annotation`, `highlight_annotation`, `image_annotation`, `underline_annotation`, `note_annotation`, `text_annotation`, `ink_annotation`, `add_note`, `modify_note` and personal `import_reading`. Records marked `shared-unattributed` (such as group-library Chartero imports or group-library recovered notes/annotations) do not advance personal badges. Download, redraw, indexing, library-only changes, closing, tagging, trashing and deletion do not advance badges.

Repeated operations on the same date do not multiply day metrics. Articles are distinguished by library plus their recorded identity. Standalone notes count toward active dates and note dates but do not invent an associated article. A qualifying week can reach three days before it ends; qualifying weeks need not be consecutive.

Deleting an item in Zotero does not erase its earlier positive activity evidence. Purging or replacing the plugin's recorded history can change computed levels; levels are derived rather than permanently stored in a separate achievement table.

All badges render uniformly left-to-right with automatic wrapping in a responsive 1-, 2-, or 3-column grid, sorted with earned tiers ahead of locked ones. Each badge renders as a 256×256 transparent PNG medallion framed by a metallic Bronze/Silver/Gold/Diamond ring (falling back to its SVG icon if artwork fails to load). The shared page header displays the unlocked ratio, progress bar, and earned tier counts. Cards show the current tier or locked progress bar and metric; progress bars measure advancement within the current tier interval (for example, 62 active days is Silver, 38 more to Gold, and `(62 - 30) / (100 - 30)` progress). Clicking any badge opens a detail dialog with an interactive 3D coin, metallic tier pill, four-step tier track, all four thresholds and reached dates, and a single-badge **Share** button. The full research share card always showcases 6 badges: users can choose up to 6 badges in the share dialog (persisted in `shareBadges`), with remaining slots auto-filled by the highest-tier unlocked badges. Return-to-Ideas evidence includes articles that have met the three-date requirement; Steady-Practice evidence includes weeks that have met the three-day requirement.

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

The chart follows the current date, category, tag, color and focused-activity filters. Its Activity link applies a membership-based collection filter, so changing dates continues to show matching records from the newly selected period. Clear focus removes it. Milestone and article drilldowns replace the collection focus.

The chart hides the synthetic Unfiled, Other activity and Unavailable collections groups, including from the top-eight limit and Show all count. Their activities remain in the overall dashboard totals and Activity view. Directly filed items within an actual collection remain visible when drilling down.

Internally, “Unfiled” means the associated article has a known empty current membership. “Other activity” has no associated article, including standalone notes even if the note itself is filed in a collection. “Unavailable collections” identifies articles or collection metadata that cannot currently be resolved; missing data is not treated as Unfiled.

Names, hierarchy and article memberships are read from Zotero on opening/refreshing the dashboard. The chart describes current article membership rather than historical filing at the event date. Native item collection data is loaded in batches; no new collection-history table or database migration is needed.

The collection-tree entry uses isolated instance hooks verified against installed Zotero 10.0.9 source. Hooks, listeners and styles are removed on window/plugin unload; late initialization is cancellable. React-facing hooks explicitly retain the collection-tree receiver. Native ordering recognizes the entry as a leading virtual row while its custom identity and non-selectable action prevent it from supplying Recently Read search results.

## Workspace and Discovery

The sidebar contains WORKSPACE (Overview, Activity, Top Focus, Milestones, Reports), DISCOVERY (Rediscover, Wander, Insights), and ACCOUNT (Settings, Open Zotero), with share and GitHub star controls at the bottom of the rail. In the collapsed rail, the brand icon is the expand hit area; hover or keyboard focus reveals the expand chevron in the same location. The expanded header chevron switches between an expanded sidebar and a compact icon rail; the choice persists in `extensions.zotero.zotracer.dashboard.sidebarCollapsed`. Settings provides appearance (Light/Dark/System), interface language (Follow Zotero / English / 简体中文), automatic update checks, debug logging, and local SQLite database statistics plus export/import.

Overview and Activity share compact All / Personal Study / Collaborative Research icon buttons inside Filters, with accessible names, hover labels and selected-state highlighting. A non-All scope contributes one to the Filters count. Classification uses Zotero's native library type, never its display name. Personal Study covers the personal library; Collaborative Research covers group libraries and offers a specific-group selector, with name search for larger lists. Scope changes preserve date, category, tag and color filters while clearing article, milestone-evidence and collection drilldowns. All excludes known RSS libraries but retains unresolved historical library records so that old activity is not silently lost.

The Filters panel has two levels: scope, activity type, annotation colors and Reset above; searchable tags below. Selected tags stay visible above the choices and can be removed individually. Choices initially occupy about two rows, with Show more/fewer and a bounded scroll area for larger lists. Long names are truncated with full-name hover labels. Tag search only narrows available choices and does not change the active activity filter. Reset also clears tag search and collapses the choices.

Rankings use all non-RSS workspace activity with the selected date/content filters, independently of the Personal/Collaborative selection. Ranking links return to Activity with All selected so cross-library evidence stays visible. Milestones use all-time positive non-RSS workspace activity, independent of the selected filters.

Preferences uses General / Status bar / Data / AI / Advanced categories in a fixed icon-and-label toolbar, with one full-width internally scrolling panel. General contains appearance, language and version checks; Status bar contains the title-bar pill controls and the badge/report/research-review switches; Data contains import/export, library and Chartero recovery, and expandable database statistics. Advanced contains debug logging and technical database metadata. Appearance uses icon-and-label segments, boolean options use native switches, and refresh/recheck actions use labelled icon buttons. Language reload controls appear only after changing the language.

AI settings keeps provider, API key and model selection visible. Connection options and explanations are expandable; local/custom providers initially expand their endpoint field. Keys remain masked unless explicitly revealed, and are still saved through the provider/endpoint-scoped native vault. Request/token summaries remain visible, with detailed usage and accounting explanations collapsed. Asynchronous updates preserve the active settings panel's scroll position.

RSS subscriptions are managed in Zotero. ZoTracer does not provide a separate subscription browser. Discovery can still use recorded subscription titles as material, through a read-only projection of recorded activity and current source metadata. It does not scan RSS items, backfill missing records, fetch feeds or create a separate subscription archive. Removing the browser does not delete recorded data.

The theme control uses SVG sun/moon/system icons. The GitHub pill opens the ZoTracer repository and displays its public star count. An anonymous GitHub API request runs independently of dashboard loading, has a five-second timeout and caches successful counts for six hours in `extensions.zotero.zotracer.dashboard.githubStars`. Failure retains a labelled cached count or displays an em dash; it never substitutes a fabricated zero. No library or activity data is sent with this request. A valid zero-star response is displayed as zero.

## Library history recovery

ZoTracer can recover document additions as well as annotation and note creation records from the `dateAdded` timestamps already stored in Zotero, including for existing users after upgrading. Recovery runs in the background, resumes after interruption and skips items with an existing addition/creation record. It covers undeleted personal and group library documents, annotations and notes (excluding RSS feeds, attachments, trashed/deleted ancestors, recognized plugin storage containers such as Chartero, Zotero Style and Career Tracker, and importer-generated metadata child notes such as Scopus citation counts, WoS conference dates/locations, Wayback Machine version URLs and arXiv import comments; user notes and web-clipped notes remain included). Modification dates (`dateModified`) are not converted into edit events.

Recovered events are labelled **Recovered from Zotero’s added date** in Activity (with a shared-library notice for group-library notes and annotations). They restore an initial library, annotation and note timeline without inventing reading sessions or historical edits. Item metadata and text reflect their current state. Personal-library recovered annotations and notes count as positive evidence for Milestones and feed personal Discovery; group-library recovered annotations and notes are marked `shared-unattributed` and remain excluded from personal milestones. See **Settings → Data → Library history** for status or to recheck missing history safely. Rechecking does not clear existing activities.

### Plugin updates

Update checks only notify; **Update now** starts a user-requested update through Zotero's native add-on manager. The dashboard shows download progress, then an installing state. Once the new plugin has initialized its database and window entry, it reopens the dashboard and confirms the installed version. Closing the dashboard during download does not cancel the update. Failed downloads or installations offer retry and a manual release-page fallback. The native update manifest determines compatible versions and verifies the package. A version-specific local restoration request expires after ten minutes, refreshed when installation begins, and is consumed once by the matching new version.

### Chartero history

Application settings includes a Chartero history card with progress, status and a recheck action. Startup automatically checks for changed source notes. Imported reading appears with a separate Chartero label, recorded duration and page count. Shared group-library history carries an attribution warning. Source data is read only; aggregate totals without dates are not presented as historical reading activity.

### Rediscover, Insights and Wander

Discovery also offers Rediscover (ranked earlier notes and annotations, each card explaining why it was surfaced), Wander (random note/annotation fragments with no immediate repeat) and Insights. These views default to personal-library activity evidence. A shared source selector switches between personal study, collaborative research (all or multiple selected authoritative group libraries), and subscription titles (all or multiple selected feeds). Personal selection excludes shared/unattributed material; group selection explicitly marks records shared. Hidden plugin storage events and currently trashed/deleted note/annotation ancestry remain excluded. Identical normalized fragments from one article are deduplicated; standalone notes keep separate identities. Dates describe recorded activity, not inferred thinking or reading time. Original activity context can be expanded and the current item selected in Zotero.

Discovery uses a fixed toolbar above the workspace content area, matching the workspace control sizes and spacing. All three pages share a full-width bounded information container with a compact material count header and an independently scrolling body. Wander keeps its next/context actions in the container footer. At narrower widths the toolbar reserves the same two-row height across all three pages; date navigation can scroll within its slot.

Rediscover uses the same 90–365 day window and ranking signals as the weekly research-review message: the reader's own comment, annotation/note volume, distinct return days and recency. Each card states the reason and, when available, how long ago the latest recorded interaction was. Article-only subscription evidence is kept in a separate **Saved papers** section rather than being ranked as a review. Shared group material and title-only subscription evidence use short badges with source details available on hover. Candidate-cap details appear only when the limit is reached. Insights starts with a compact empty prompt instead of a configuration card; its generation action opens a preview inside the content area, and sending still requires explicit confirmation. Successful generation replaces the preview with results. The original preview disclosure and truncation notice remain available at the point of sending.

Evidence is loaded on demand and bounds both scanning and content size: at most 2,000 recent eligible candidate events, with a visible cap notice. Older evidence beyond the scan window may not appear. No new source-library writes or database schema are introduced. Refresh re-reads local evidence and invalidates old previews/results. Reading clicks never become thought fragments. RSS evidence remains title-only bibliography, recorded from the existing subscription activity projection; no feed scan or new archive is added. Unknown record dates stay unknown, independent from publication dates.

Preferences → AI settings configures OpenAI-compatible Chat Completions endpoints and models. Presets cover OpenAI, DeepSeek, Qwen, Kimi, MiniMax, GLM, Hunyuan Hy4, Gemini, local and custom compatible services. Provider profiles remember their endpoint and selected model independently. API keys are saved on explicit Save in Zotero/Gecko's local encrypted login manager, scoped to the provider and exact endpoint, and never in ordinary preferences or research database exports. Switching providers restores the matching key; changing destinations cannot send another endpoint's key. Clearing a key and saving explicitly removes that destination's credential. Locked/unavailable vault errors remain visible. Previews and results are window-local.

After key entry, the model selector offers suggested models and an explicit Fetch available models action, using the provider's compatible `/models` API. Unsupported or failed listing leaves suggestions and manual model entry available. Listing never sends research fragments or creates a paid completion. Late responses cannot replace another provider's models. No completion service is contacted automatically: the user previews up to 20 fragments within a 16 KB budget, then explicitly sends them to the displayed endpoint. Only HTTPS or loopback HTTP endpoints are allowed. Notes/annotations can contain private text; provider pricing and retention apply to sent records.

AI settings displays persistent local call and token totals per provider, endpoint and model. Generation attempts and model-list requests are counted separately; failed HTTP requests count as attempts. Input/output/total tokens are stored independently from the service's `usage` fields, even if the generated insight cannot be parsed afterward. Missing fields remain unknown (shown as `?` for partially known totals), never estimated by adding fields or counting text. Request counters and token sums are local aggregates, not a billing statement. Writes are serialized across dashboard windows. No API key, prompt or result text is included in usage metadata.

Requests suppress Zotero body/response debug logging and automatic 5xx retries, with a 45-second timeout. Returned structured insights must cite known evidence IDs; invalid output fails visibly. Output is rendered as plain text with expandable source evidence. Citations establish traceability, not correctness. The API key is sent only in the Authorization header and saved only in the local credential vault when requested. File attachments and full-text PDFs are not sent; record content is limited to the preview.

Provider presets are editable suggestions, not availability or pricing guarantees. Official references checked on 2026-12-11: [OpenAI](https://developers.openai.com/api/docs/models/gpt-5.4-mini), [DeepSeek](https://api-docs.deepseek.com/), [Qwen](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope), [Kimi](https://platform.kimi.com/docs/get-api-key), [MiniMax](https://platform.minimaxi.com/docs/guides/text-generation), [GLM](https://docs.bigmodel.cn/cn/guide/develop/http/introduction), [Hunyuan Hy4](https://cloud.tencent.com/document/product/1823/130078), [Gemini](https://ai.google.dev/gemini-api/docs/openai). Kimi, MiniMax and Hunyuan use the mainland endpoints by default; use the matching international endpoint (for example `api.moonshot.ai`, `api.minimax.io` or `tokenhub-intl.tencentcloudmaas.com`) when your account requires it. Hunyuan needs a TokenHub API key, not a Tencent Cloud CAM SecretId/SecretKey. Qwen uses the existing Beijing endpoint by default; other regions and workspace-specific domains require the matching endpoint and API key from the user's console. Optional sampling parameters are omitted for compatibility across models.

Navigation separates purpose from source: Workspace contains Overview, Activity, Top Focus and Milestones; Discovery contains Rediscover, Insights and Wander; Subscriptions has its own group. Source changes clear selected tags, current wander, previews and generated results; late requests cannot overwrite another selection. Group/feed selectors are searchable when many sources exist. Context grouping includes library identity to avoid same-key cross-library collisions. RSS cards show bibliographic titles rather than repeated thought quotes, and AI previews carry explicit source type, evidence type and attribution. Title-only inputs can suggest topics, never establish full-text findings. Automatic cross-source AI comparison remains a future step.

RSS Discovery uses a separate bounded projection of the same tables: authoritative feed IDs are applied before grouping, with a global newest-2,000 article limit. The existing full Subscriptions browser retains its previous query behavior.

### Feedback and community support

**Feedback** in the Dashboard sidebar opens a local, editable draft for Bug, Feature request or Migration problem reports. It includes the ZoTracer version, Zotero version, applied database schema version and up to 20 recent technical events from the current plugin session. The event buffer is memory-only and bounded to 50 entries; it records allowlisted event names and integer codes, never raw Zotero debug output, API keys, request payloads, file paths or library content. This small diagnostic buffer is separate from optional verbose debug logging. If storage is unavailable or does not respond within three seconds, feedback still opens with the schema marked unavailable.

Users can edit or remove the diagnostics before opening a prefilled GitHub draft. Nothing is submitted automatically, and no GitHub credentials are stored by the plugin. Drafts that exceed the URL budget remain editable and prompt the user to shorten them. General questions and workflow discussions go to [GitHub Discussions](https://github.com/etShaw-zh/zotracer/discussions); the Issue chooser offers Bug, Feature request and Migration problem templates. Repository templates become available after the changes reach the default branch.

## Periodic reports

**Reports** under WORKSPACE provides **Weekly**, **Monthly**, and **Annual** summaries derived purely from local recorded activity, without introducing any database schema changes. Reports default to **Personal Study** scope (excluding `shared-unattributed` group records) and also support **All** and **Collaborative Research** scopes. The toolbar switches between the **current report** and **All reports**, a year-grouped archive of every period with recorded activity; selecting an archive row opens that exact period.

- **Equal-elapsed comparisons**: Completed historical periods compare against the full preceding period, while an in-progress period compares only against the matching elapsed calendar days of the preceding period so partial periods are not artificially skewed.
- **Partial local coverage**: When the selected period starts before the earliest local record date, a banner indicates the actual local start date.
- **Metrics and rhythm**: Core cards highlight active days, engaged articles (excluding library-only additions), annotations, and notes, alongside new-vs-continued article counts, revisited articles, and Chartero reading duration when real imported seconds exist for that period. Weekly reports show a 7-day stacked breakdown; Monthly reports add weekday distribution; Annual reports show a full-year calendar heatmap, 12-month trend, longest active week streak, most-revisited article, and matching `My Publications` entries.
- **Focused articles and milestones**: Lists top engaged articles with deduplicated annotation/note excerpts (clickable to open the item or annotation in Zotero), top collections with period-over-period deltas, tags, authors/journals (for Monthly and Annual), and milestone tiers reached within the selected interval.
- **Open HTML report**: Generates a self-contained offline HTML report (with embedded styles, printable/PDF `@media print` layout, matching light/dark theme, optional annotation/note excerpts, and clickable `zotero://select/...` item links) and opens it directly in the system default browser.
- **Share PNG card**: Generates a local `1080×1540` poster snapshot from the active report (showing the 52-week heatmap and 12-month trend for Annual reports, daily trend and weekday distribution for Monthly reports, Light/Dark themes, privacy-by-default collection/tag opt-in, and period milestone medallions) for saving as PNG or copying to the clipboard.

## Update notice

After an upgrade, the dashboard shows a dismissible banner once per version and offers the same notes from **Settings → General → Current version → See update history**. The dialog opens the current version and keeps older versions collapsed. The notes are curated, user-facing highlights bundled in `src/dashboard/release-notes.mjs`; they do not depend on the GitHub release body. A fresh install is seeded silently, and a version without notes never opens the notice.
