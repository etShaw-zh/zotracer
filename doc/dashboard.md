# Research dashboard

Open the dashboard through **Reading History**, directly beneath **Recently Read** in the personal library’s collection tree. Clicking or pressing Enter/Space opens the existing dashboard window; repeated activation focuses it. The action preserves the current document-source selection and does not accept item drops. It follows the native library’s collapse and Recently Read visibility/filter state. The previous toolbar entry is removed.

The dashboard (localized in English and Simplified Chinese) summarizes recorded interactions. It does not infer reading duration, completion or research quality. Activity-based badge calculations use non-RSS workspace activity stored on this device, independently of the dashboard filters, while publication badges read Zotero's built-in My Publications collection without modifying Zotero data.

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

Positive evidence includes `select_tab`, `open_file`, `pageChange_file`, `add_annotation`, `modify_annotation`, `highlight_annotation`, `image_annotation`, `add_note` and `modify_note`. Download, redraw, indexing, library-only changes, closing, tagging, trashing and deletion do not advance badges.

Repeated operations on the same date do not multiply day metrics. Articles are distinguished by library plus their recorded identity. Standalone notes count toward active dates and note dates but do not invent an associated article. A qualifying week can reach three days before it ends; qualifying weeks need not be consecutive.

Deleting an item in Zotero does not erase its earlier positive activity evidence. Purging or replacing the plugin's recorded history can change computed levels; levels are derived rather than permanently stored in a separate achievement table.

All badges render uniformly left-to-right with automatic wrapping in a responsive 1-, 2-, or 3-column grid, sorted with earned tiers ahead of locked ones. Each badge renders as a 256×256 transparent PNG medallion framed by a metallic Bronze/Silver/Gold/Diamond ring (falling back to its SVG icon if artwork fails to load). The shared page header displays the unlocked ratio, progress bar, and earned tier counts. Cards show the current tier or locked progress bar and metric; progress bars measure advancement within the current tier interval (for example, 62 active days is Silver, 38 more to Gold, and `(62 - 30) / (100 - 30)` progress). Clicking any badge opens a detail dialog with an interactive 3D coin, metallic tier pill, four-step tier track, all four thresholds and reached dates, and a single-badge **Share** button. The full research share card always showcases 6 badges: users can choose up to 6 badges in the share dialog (persisted in `shareBadges`), with remaining slots auto-filled by the highest-tier unlocked badges. Return-to-Ideas evidence includes articles that have met the three-date requirement; Steady-Practice evidence includes weeks that have met the three-day requirement.

### Adding a badge

To add a new milestone badge, update these four places:

1. **Artwork**: Place a `256×256` RGBA transparent PNG medallion at `addon/content/badges/<id>.png` (`tests/dashboard-growth.test.cjs` validates dimensions and alpha channel).
2. **Data model**: Register the badge ID and thresholds in `milestoneDefinitions`, compute its metric and tier-reached dates in `milestones`, and keep `milestoneEvidence` consistent in [addon/content/dashboard-model.js](../addon/content/dashboard-model.js). If the badge reads from My Publications, include its ID in `milestone-publications-note` handling inside [addon/content/dashboard-interactions.js](../addon/content/dashboard-interactions.js).
3. **Localization (all 4 tables)**: Add matching keys in [addon/locale/en-US/dashboard.ftl](../addon/locale/en-US/dashboard.ftl), [addon/locale/zh-CN/dashboard.ftl](../addon/locale/zh-CN/dashboard.ftl), and both the `en-US` and `zh-CN` tables in [addon/content/dashboard-l10n.js](../addon/content/dashboard-l10n.js).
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

The sidebar contains WORKSPACE (Overview, Activity, Rankings, Milestones), DISCOVERY (Subscriptions), and ACCOUNT (Settings, Open Zotero) grouped directly below Discovery, with the theme switcher and GitHub star pill at the bottom of the rail. In the collapsed rail, the brand icon is the expand hit area; hover or keyboard focus reveals the expand chevron in the same location. The expanded header chevron switches between an expanded sidebar and a compact icon rail; the choice persists in `extensions.zotero.zotracer.dashboard.sidebarCollapsed`. Settings provides appearance (Light/Dark/System), interface language (Follow Zotero / English / 简体中文), automatic update checks, debug logging, and local SQLite database statistics plus export/import.

Overview and Activity share compact All / Personal Study / Collaborative Research icon buttons inside Filters, with accessible names, hover labels and selected-state highlighting. A non-All scope contributes one to the Filters count. Classification uses Zotero's native library type, never its display name. Personal Study covers the personal library; Collaborative Research covers group libraries and offers a specific-group selector, with name search for larger lists. Scope changes preserve date, category, tag and color filters while clearing article, milestone-evidence and collection drilldowns. All excludes known RSS libraries but retains unresolved historical library records so that old activity is not silently lost.

The Filters panel has two levels: scope, activity type, annotation colors and Reset above; searchable tags below. Selected tags stay visible above the choices and can be removed individually. Choices initially occupy about two rows, with Show more/fewer and a bounded scroll area for larger lists. Long names are truncated with full-name hover labels. Tag search only narrows available choices and does not change the active activity filter. Reset also clears tag search and collapses the choices.

Rankings use all non-RSS workspace activity with the selected date/content filters, independently of the Personal/Collaborative selection. Ranking links return to Activity with All selected so cross-library evidence stays visible. Milestones use all-time positive non-RSS workspace activity, independent of the selected filters.

Subscriptions is independent of workspace filters. Its tag cloud shows current RSS sources with distinct recorded article counts. All selects the union of recorded articles; selecting multiple source chips combines them with OR. Repeated add/modify events do not multiply literature counts. Shared DOI identities can combine source provenance. Searching literature does not change chip counts. Source-name search, Show all/fewer and a bounded scroll area support many subscriptions; selected chips remain visible in filtered/collapsed results.

The literature list supports title/author/journal/source search, publication-date/title/journal sorting and pages of 25 articles. Author and journal metadata appear together as subdued text beneath the title, without forcing potentially mixed RSS metadata into separately labelled columns. Long metadata is limited to two lines with the full value available on hover. Existing DOI links open externally; otherwise recorded native item IDs can open the item in Zotero. Journal names come from existing bibliographic relationships, not feed titles. A removed native item may no longer be openable even though its activity remains recorded.

Subscriptions is a read-only projection of `activities` joined to existing item/article/author/journal data. Current feed names and library types come from Zotero metadata. There is no RSS item scan, backfill, separate subscription archive or plugin-initiated feed update. Zotero owns RSS fetching and item storage; new/changed item notifications supply ZoTracer's usual activity pipeline. Items received before recording began or while the plugin was inactive are not automatically added. Opening or refreshing this view only re-queries recorded history and source metadata. Known current feed libraries identify RSS records; unresolved removed-library types are not guessed from their names. Future trend analysis can use the same history, with no model analysis running now.

The theme control uses SVG sun/moon/system icons. The GitHub pill opens the ZoTracer repository and displays its public star count. An anonymous GitHub API request runs independently of dashboard loading, has a five-second timeout and caches successful counts for six hours in `extensions.zotero.zotracer.dashboard.githubStars`. Failure retains a labelled cached count or displays an em dash; it never substitutes a fabricated zero. No library or activity data is sent with this request. A valid zero-star response is displayed as zero.

## Library history recovery

ZoTracer can recover document additions from the added dates already stored in Zotero, including for existing users after upgrading. Recovery runs in the background, resumes after interruption and skips items with an existing addition record. It covers personal and group document items; RSS, trashed items, attachments, notes and annotations are excluded.

Recovered events are labelled **Recovered from Zotero’s added date** in Activity. They provide an initial library timeline without inventing past reading or annotation activity. Item metadata reflects its current state. See **Settings → Application → Library history** for status or to recheck missing history safely. Rechecking does not clear existing activities.

### Chartero history

Application settings includes a Chartero history card with progress, status and a recheck action. Startup automatically checks for changed source notes. Imported reading appears with a separate Chartero label, recorded duration and page count. Shared group-library history carries an attribution warning. Source data is read only; aggregate totals without dates are not presented as historical reading activity.
