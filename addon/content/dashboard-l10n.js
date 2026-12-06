/* global module, Localization */
// Dashboard localization. Fluent messages are used when they are available and
// the interface follows Zotero; the embedded en-US and zh-CN tables keep the
// dashboard readable when Fluent is unavailable (tests, a locale file that
// failed to load) and when the user overrides the interface language.
(function (root, factory) {
  const api = factory(root);
  // Exposed as a global for the dashboard scripts and as a module for Node tests.
  root.ZoTracerL10n = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const NAMESPACE = "zotracer";
  const RESOURCE = NAMESPACE + "-dashboard.ftl";
  const LANGUAGE_PREF = "extensions.zotero.zotracer.dashboard.language";
  const FALLBACK = {
    "nav-caption-subscriptions": "SUBSCRIPTIONS",
    "eyebrow-subscriptions": "SUBSCRIPTIONS",
    "discovery-material-source": "Material source",
    "discovery-source-personal": "Personal study",
    "discovery-source-collaborative": "Collaborative research",
    "discovery-source-subscriptions": "Subscription discoveries",
    "discovery-group-library": "Group library",
    "discovery-feed-source": "Subscription source",
    "discovery-all-groups": "All group libraries",
    "discovery-all-feeds": "All subscriptions",
    "discovery-find-source": "Find a source",
    "discovery-shared-material":
      "Group-library notes and annotations are shared material. They do not establish your personal reading or views.",
    "discovery-title-only-material":
      "Based on titles recorded in subscription history. No abstract or full text is inferred; insights can suggest topics, not paper findings.",
    "discovery-subscription-title": "Recorded subscription title",
    "discovery-open-publication": "Open publication ↗",
    "discovery-empty-personal":
      "Add notes or text annotations in your personal library, then refresh. Reading clicks and RSS imports do not become thoughts.",
    "discovery-empty-collaborative":
      "No eligible text notes or annotations were recorded in these group libraries. Try another group or refresh records.",
    "discovery-empty-subscriptions":
      "No literature titles were recorded for this subscription selection. Check Subscriptions or choose another source.",
    "discovery-rss-count":
      "{ $count } recorded titles · Subscription history · Title-only evidence",
    "discovery-rss-count-capped":
      "{ $count } titles · Showing up to { $limit } recent subscription records · Title-only evidence",
    "discovery-wander-subscriptions":
      "Wander through recorded literature titles",
    "discovery-reason-older-article": "A previously recorded paper",
    "discovery-reason-recorded-article": "A subscription lead",
    "discovery-model-configured": "Configured · { $model }",
    "discovery-all-history": "All recorded history",
    "discovery-period-count":
      "{ $count } of { $total } fragments in this period · Latest record: { $date }",
    "discovery-date-unknown": "Unknown date",
    "discovery-no-period-evidence":
      "The AI configuration is available, but this period has no recorded material from the selected source. Choose a longer period or All recorded history, then preview again.",
    "discovery-preview-config-failed":
      "The saved model configuration is invalid. Check the endpoint and model in AI settings.",
    "discovery-preview-data-failed":
      "Unable to prepare the selected fragments. Refresh records and try again; no model request was sent.",
    "ai-key-persistent":
      "Saved API keys are kept in the local password manager, separately for each provider and endpoint. Switching restores the corresponding key. Blank the key and save to remove it.",
    "ai-key-placeholder": "Enter API key, then choose a model",
    "ai-key-load-failed":
      "Unable to read the saved API key. Check access to the local password manager.",
    "ai-model-manual": "Enter a custom model…",
    "ai-models-fetch": "Fetch available models",
    "ai-models-loading": "Loading models…",
    "ai-models-failed":
      "Unable to fetch models. Check the key and endpoint; you can still choose a preset or enter a model manually.",
    "ai-models-help":
      "Enter a key to enable model selection. Fetch queries the provider’s model-list API; it does not generate content. Suggested models remain available if listing is unsupported. Local HTTP services may omit a key.",
    "ai-saving": "Saving…",
    "ai-usage-title": "Model usage",
    "ai-usage-description":
      "Local cumulative request counts and provider-reported tokens. Failed requests count as attempts; missing token fields remain unknown. These are usage records, not a provider billing statement.",
    "ai-usage-calls": "Calls",
    "ai-usage-failed": "Failed requests",
    "ai-usage-total": "Total tokens",
    "ai-usage-input": "Input tokens",
    "ai-usage-output": "Output tokens",
    "ai-usage-unknown": "Unknown",
    "ai-usage-failed-load":
      "Unable to load saved usage records. Please refresh.",
    "ai-usage-refresh": "Refresh usage",
    "ai-model-list-calls":
      "Model-list requests: { $count } (counted separately, no token estimate).",
    "settings-tab-ai": "AI settings",
    "ai-settings-title": "AI provider and model",
    "ai-settings-description":
      "Choose a preset or a custom OpenAI-compatible Chat Completions service. Models and endpoints remain editable. Fetching models sends no research content.",
    "ai-provider": "Provider",
    "ai-provider-local": "Local compatible service",
    "ai-provider-custom": "Custom compatible service",
    "ai-endpoint": "Chat Completions endpoint",
    "ai-model": "Model ID",
    "ai-api-key": "API key",
    "ai-key-window-only":
      "Keys are saved per provider and endpoint in the local password manager.",
    "ai-qwen-region":
      "The preset uses the Beijing endpoint. For another region or a workspace-specific domain, replace the endpoint with the one from your Alibaba Cloud console; regional keys may differ.",
    "ai-save": "Save configuration",
    "ai-saved": "Profile and API key saved locally.",
    "ai-save-failed":
      "Unable to save. Check the endpoint, model and access to the local password manager.",
    "ai-provider-docs": "Provider documentation ↗",
    "ai-not-configured":
      "Configure a model and API key in AI settings first. Local HTTP services may omit the key.",
    "nav-rediscover": "Rediscover",
    "nav-insights": "Insights",
    "nav-wander": "Wander",
    "view-rediscover-title": "Rediscover",
    "view-rediscover-subtitle":
      "Revisit recorded research materials and let research threads grow.",
    "view-insights-title": "Insights",
    "view-insights-subtitle":
      "Find connections in your selected research materials, with evidence you can revisit.",
    "view-wander-title": "Wander",
    "view-wander-subtitle":
      "Step off the familiar path and meet a research lead.",
    "discovery-note": "Note",
    "discovery-annotation": "Annotation",
    "discovery-open-source": "Open in Zotero ↗",
    "discovery-context": "Revisit context",
    "discovery-loading": "Finding your recorded thoughts…",
    "discovery-load-failed": "Unable to load local evidence. Please retry.",
    "discovery-retry": "Retry",
    "discovery-empty-title": "No recorded material here yet",
    "discovery-empty-description":
      "Add notes or text annotations in your personal library, then refresh. Reading clicks and RSS imports do not become thoughts.",
    "discovery-data-source":
      "{ $count } distinct fragments · { $source } · Local activity history",
    "discovery-data-capped":
      "{ $count } fragments from up to { $limit } recent events · { $source }",
    "discovery-today": "Today’s research threads",
    "discovery-refresh": "Refresh records",
    "discovery-reason-older-note": "An earlier thought",
    "discovery-reason-older-annotation": "A passage worth revisiting",
    "discovery-reason-recorded-thought": "A recorded thought",
    "discovery-wander-source": "Wander through notes and annotations",
    "discovery-topic": "Topic",
    "discovery-all-topics": "All topics",
    "discovery-no-topic": "No fragments match this topic.",
    "discovery-encounter": "Encounter { $count }",
    "discovery-next": "Take another step",
    "discovery-single-record": "Only one fragment is available in this topic.",
    "discovery-model-title": "Generate from your recorded thoughts",
    "discovery-model-description":
      "Configure the model in Preferences → AI settings. Preview records here before explicitly sending them.",
    "discovery-endpoint": "Endpoint",
    "discovery-model": "Model",
    "discovery-api-key": "API key (optional for local services)",
    "discovery-model-placeholder": "Provider’s model ID",
    "discovery-key-placeholder": "Kept in this window only",
    "discovery-time-range": "Evidence period",
    "discovery-last-days": "Last { $days } days",
    "discovery-preview": "Preview records",
    "discovery-generating": "Generating…",
    "discovery-generate": "Send these records and generate",
    "discovery-send-summary":
      "{ $count } fragments will be sent to { $endpoint }",
    "discovery-send-disclosure":
      "Sends only the previewed records, including their source and evidence type. No attachments or full-text files are sent. Group material is included only when that source is selected. The provider may charge for this request.",
    "discovery-payload-truncated":
      "The preview is limited to 20 fragments and 16 KB; some text or metadata was shortened.",
    "discovery-exact-payload": "Inspect the exact records to be sent",
    "discovery-preview-failed":
      "Check the endpoint and model, and make sure the selected period contains evidence.",
    "discovery-generation-failed":
      "Generation failed. Check your service, model, API key and connection. The response must include valid evidence references.",
    "discovery-ai-label": "AI generated · Verify against sources",
    "discovery-evidence-count": "View evidence · { $count } fragments",
    "window-title": "ZoTracer · Research dashboard",
    "sidebar-tagline": "YOUR RESEARCH JOURNEY, AT A GLANCE",
    "sidebar-nav-label": "Primary navigation",
    "sidebar-expand": "Expand sidebar",
    "sidebar-collapse": "Collapse sidebar",
    "nav-caption-workspace": "WORKSPACE",
    "nav-caption-discovery": "DISCOVERY",
    "nav-caption-account": "ACCOUNT",
    "nav-overview": "Overview",
    "nav-activity": "Activity",
    "nav-rankings": "Top Focus",
    "nav-milestones": "Milestones",
    "nav-subscriptions": "Subscriptions",
    "nav-open-zotero": "Open Zotero",
    "nav-settings": "Settings",
    "sidebar-star": "Star",
    "sidebar-github-unavailable":
      "Open ZoTracer on GitHub. Star count unavailable.",
    "sidebar-github-stars": "Open ZoTracer on GitHub. { $count } stars.",
    "sidebar-github-stars-cached":
      "Open ZoTracer on GitHub. { $count } stars (cached).",
    "eyebrow-workspace": "YOUR RESEARCH WORKSPACE",
    "eyebrow-discovery": "DISCOVERY",
    "eyebrow-settings": "SETTINGS",
    "view-overview-title": "Overview",
    "view-overview-subtitle":
      "A little perspective on the work behind your ideas.",
    "view-activity-title": "Activity",
    "view-activity-subtitle":
      "Revisit the articles, annotations and thoughts along the way.",
    "view-rankings-title": "Top Focus",
    "view-rankings-subtitle":
      "The articles, authors and journals you return to.",
    "view-milestones-title": "Milestones",
    "view-milestones-subtitle":
      "Small beginnings. A practice that keeps growing.",
    "view-subscriptions-title": "Subscriptions",
    "view-subscriptions-subtitle":
      "Follow new work and explore ideas beyond your current questions.",
    "view-settings-title": "Settings",
    "view-settings-subtitle":
      "Appearance, language, AI, updates and local data.",
    "status-ready": "Ready when you are",
    "status-updated": "Updated { $time }",
    "status-loading": "Loading your research activity…",
    "status-load-failed": "Unable to load your activity. { $error }",
    "status-refresh-failed": "Unable to load activity. { $error }",
    "footer-tagline": "A trace of your research. A space for perspective.",
    "period-control-label": "Time period",
    "period-day": "Day",
    "period-week": "Week",
    "period-month": "Month",
    "period-all": "All time",
    "period-custom": "Custom",
    "period-nav-label": "Navigate selected period",
    "period-previous": "Previous { $unit }",
    "period-next": "Next { $unit }",
    "unit-day": "day",
    "unit-week": "week",
    "unit-month": "month",
    "period-current-today": "Today",
    "period-current-week": "This week",
    "period-current-month": "This month",
    "period-return-today": "Return to today",
    "period-return-week": "Return to this week",
    "period-return-month": "Return to this month",
    "period-partial-today": "Today so far",
    "period-partial-week": "Week to date",
    "period-partial-month": "Month to date",
    "period-caption-today": "Selected day",
    "period-caption-week": "Selected week",
    "period-caption-month": "Selected month",
    "period-caption-all": "All recorded time",
    "period-caption-custom": "Custom period",
    "range-caption-today": "{ $date } — today",
    "range-caption-empty": "No recorded activity yet",
    "custom-from": "From",
    "custom-to": "To",
    "toolbar-filters": "Filters",
    "toolbar-refresh": "Refresh data",
    "filter-panel-label": "Activity filters",
    "filter-scope-label": "Research scope",
    "filter-scope-group-label": "Research activity scope",
    "scope-all": "All",
    "scope-personal-short": "Personal",
    "scope-collaborative-short": "Group",
    "scope-personal": "Personal Study",
    "scope-collaborative": "Collaborative Research",
    "filter-type-label": "Activity type",
    "filter-type-all": "All activities",
    "filter-type-reading": "Opening and paging",
    "filter-type-annotations": "Annotations",
    "filter-type-notes": "Notes",
    "filter-type-library": "Library activity",
    "filter-colors-label": "Annotation colors",
    "filter-colors-empty": "No annotation colors yet",
    "filter-color-aria": "Filter annotation color { $color }",
    "filter-reset": "Reset",
    "group-search-placeholder": "Find a group library",
    "group-select-label": "Group library",
    "group-all": "All group libraries",
    "group-count-one": "{ $count } group library",
    "group-count-other": "{ $count } group libraries",
    "filter-tags-label": "Tags",
    "filter-tags-placeholder": "Search tags…",
    "filter-tags-aria": "Search tags",
    "filter-selected-tags-aria": "Selected tags",
    "filter-remove-tag": "Remove tag { $tag }",
    "filter-tags-none-match": "No matching tags",
    "filter-tags-all-selected": "All tags selected",
    "filter-tags-empty": "No recorded tags yet",
    "filter-show-more": "Show more",
    "filter-show-fewer": "Show fewer",
    "filter-available-tags-one": "{ $count } available tag",
    "filter-available-tags-other": "{ $count } available tags",
    "focus-clear": "Clear focus",
    "focus-exploring": "Exploring { $label }",
    "focus-collection": "Collection: { $label }",
    "stat-7-days": "7 days",
    "stat-30-days": "30 days",
    "stat-daily-average": "Daily avg.",
    "stat-active-days": "Active days",
    "stat-daily-average-title":
      "Activities per active day in the selected period",
    "overview-top-articles": "Most focused articles",
    "overview-this-period": "This period",
    "overview-first-activity": "First activity",
    "overview-not-yet": "Not yet",
    "overview-all-active-days": "{ $count } all-time active days",
    "overview-top-articles-empty": "Your next article starts a new trail.",
    "heatmap-title": "Activity map",
    "heatmap-weeks": "26 WEEKS",
    "heatmap-description": "Small steps, a growing body of work.",
    "heatmap-aria": "Daily activity over the past 26 weeks",
    "heatmap-footer": "Local time · click a day to explore",
    "heatmap-less": "Less",
    "heatmap-more": "More",
    "heatmap-cell-title": "{ $date } · { $count } activities",
    "trend-title": "Activity trend",
    "trend-expand": "Expand activity trend",
    "trend-caption-hour": "Activities by hour · click to inspect",
    "trend-caption-day": "Activities by day · click to inspect",
    "trend-caption-week": "Activities by week · click to inspect",
    "trend-caption-month": "Activities by month · click to inspect",
    "trend-empty": "No activity in this period",
    "trend-dialog-title": "Activity trend",
    "trend-dialog-note":
      "Click a bar to inspect its activity. Empty periods are included.",
    "trend-unit-hour": "Hour",
    "trend-unit-day": "Day",
    "trend-unit-week": "Week",
    "trend-unit-month": "Month",
    "trend-bar-aria": "{ $start } to { $end }: { $count } activities",
    "hero-kicker": "RESEARCH ACTIVITY",
    "hero-metric-label": "RECORDED ACTIVITIES",
    "hero-across-prefix": "Across",
    "hero-across-suffix": "distinct articles",
    "category-meter-aria": "Activity distribution",
    "category-share": "{ $percent }% of activities",
    "category-card-aria": "{ $name }: { $count } activities, { $percent }%",
    "breakdown-category": "{ $name }: { $count } · { $percent }%",
    "count-activities-one": "{ $count } activity",
    "count-activities-other": "{ $count } activities",
    "count-articles-one": "{ $count } article",
    "count-articles-other": "{ $count } articles",
    "category-reading": "Opening and paging",
    "category-annotations": "Annotations",
    "category-notes": "Notes",
    "category-library": "Library activity",
    "breakdown-tabs-label": "Activity breakdown",
    "tab-daily": "Daily breakdown",
    "tab-collections": "Collections",
    "breakdown-view-activity": "View activity",
    "table-date": "Date",
    "table-activities": "Activities",
    "table-articles": "Articles",
    "table-annotations": "Annotations",
    "table-notes": "Notes",
    "daily-empty": "No activity in this period. Try another range.",
    "breakdown-caption-daily": "Select a date to revisit its activity.",
    "breakdown-caption-collections": "Collection totals may overlap.",
    "collections-all": "All collections",
    "collections-empty":
      "No collection activity in this period. Try another range or filter.",
    "collections-row-aria":
      "{ $path }: { $activities }, { $articles }. View activities",
    "collections-drill-aria": "Explore subcollections of { $path }",
    "collections-drill-title": "Explore subcollections",
    "collections-breadcrumbs-label": "Collection hierarchy",
    "collection-name-unfiled": "Unfiled",
    "collection-name-other": "Other activity",
    "collection-name-unavailable": "Unavailable collections",
    "collection-name-direct": "Directly in this collection",
    "collection-path-direct": "Direct items",
    "library-unresolved": "Unresolved library",
    "library-fallback": "Library { $id }",
    "article-untitled": "Untitled article",
    "article-standalone": "Standalone { $type }",
    "tooltip-view-activities": "View activities →",
    "tooltip-close": "Close tooltip",
    "dialog-close": "Close dialog",
    "open-in-zotero": "Open in Zotero",
    "open-article-aria": "Open { $title } in Zotero",
    "activity-title": "Activity details",
    "activity-group-page-range": "{ $from }–{ $to } of { $total } groups",
    "activity-group-details": "Show { $count } operations",
    "activity-subtitle": "Your research, one step at a time.",
    "activity-sort-label": "Sort activity",
    "activity-sort-recent": "Newest first",
    "activity-sort-oldest": "Oldest first",
    "activity-export-csv": "Export CSV",
    "activity-send-flomo": "Send to Flomo",
    "activity-more-actions": "More actions",
    "activity-previous": "Previous",
    "activity-next": "Next",
    "activity-summary": "{ $activities } · { $articles }",
    "activity-empty-title": "Nothing here just yet.",
    "activity-empty-hint": "Try a different period or clear your filters.",
    "activity-page-range": "{ $from }–{ $to } of { $total }",
    "activity-page-empty": "0 activities",
    "activity-page-size-label": "Per page",
    "activity-page-size-aria": "Groups per page",
    "activity-page-size-custom": "Custom",
    "activity-page-size-custom-aria": "Custom groups per page",
    "action-highlight-annotation": "Highlighted a passage",
    "action-underline-annotation": "Underlined a passage",
    "action-image-annotation": "Created an image annotation",
    "action-modify-annotation": "Updated an annotation",
    "action-delete-annotation": "Deleted an annotation",
    "action-add-note": "Added a note",
    "action-modify-note": "Updated a note",
    "action-trash-note": "Moved a note to trash",
    "action-delete-note": "Deleted a note",
    "action-select-tab": "Viewed an article",
    "action-open-file": "Opened an attachment",
    "action-close-tab": "Closed an article tab",
    "action-close-file": "Closed an attachment",
    "action-page-change-file": "Changed page",
    "action-add-item": "Added to the library",
    "action-modify-item": "Updated article details",
    "action-trash-item": "Moved an item to trash",
    "action-delete-item": "Deleted an item",
    "action-modify-tags": "Updated tags",
    "action-modify-collections": "Updated collections",
    "action-fallback": "Research activity",
    "flomo-preparing": "Preparing { $count } activities for Flomo…",
    "flomo-sent": "Sent { $count } activities to Flomo.",
    "flomo-failed": "Unable to send to Flomo. { $error }",
    "flomo-note-title": "Research note",
    "csv-date": "Date",
    "csv-activity": "Activity",
    "csv-article": "Article",
    "csv-library": "Library",
    "csv-article-key": "Article key",
    "csv-annotation": "Annotation",
    "csv-comment": "Comment",
    "csv-note": "Note",
    "csv-picker-title": "Export research activity",
    "csv-exported": "Exported { $count } activities.",
    "csv-failed": "Unable to export activity. { $error }",
    "csv-picker-unavailable":
      "The file picker is unavailable. Reopen the dashboard after Zotero finishes starting.",
    "error-invalid-range": "Choose a valid start and end date.",
    "rankings-by-label": "Rank by",
    "rankings-articles": "Articles",
    "rankings-authors": "Authors",
    "rankings-journals": "Journals",
    "rankings-basis": "Based on your recorded activity",
    "ranking-col-rank": "Rank",
    "ranking-col-articles": "Articles",
    "ranking-col-activities": "Activities",
    "ranking-col-annotations": "Annotations",
    "ranking-col-notes": "Notes",
    "ranking-col-last-activity": "Last activity",
    "ranking-col-share": "Share",
    "ranking-title-articles": "Article",
    "ranking-title-authors": "Author",
    "ranking-title-journals": "Journal",
    "ranking-caption-articles":
      "Articles with the most recorded interactions in this period.",
    "ranking-caption-authors":
      "Activity associated with articles by each author. Coauthors may share the same activity evidence.",
    "ranking-caption-journals":
      "Activity associated with articles published in each journal. Based on tracked articles only.",
    "ranking-last-activity": "Last activity { $date }",
    "ranking-tracked-one": "{ $count } tracked article",
    "ranking-tracked-other": "{ $count } tracked articles",
    "ranking-empty-articles": "No articles to rank in this period.",
    "ranking-empty-authors": "No authors to rank in this period.",
    "ranking-empty-journals": "No journals to rank in this period.",
    "share-of-filtered": "{ $percent }% of filtered activity",
    "milestones-none-earned": "0 badges earned",
    "milestones-summary-prefix": "Unlocked",
    "milestones-suggest-prefix": "Have a milestone idea?",
    "milestones-suggest-link": "Suggest it on GitHub.",
    "milestone-tier-bronze": "Bronze",
    "milestone-tier-silver": "Silver",
    "milestone-tier-gold": "Gold",
    "milestone-tier-diamond": "Diamond",
    "milestone-tier-locked": "Locked",
    "milestone-rhythm-title": "Research Rhythm",
    "milestone-rhythm-description":
      "Days with positive reading, annotation or note activity.",
    "milestone-rhythm-unit": "active days",
    "milestone-papers-title": "Paper Trail",
    "milestone-papers-description":
      "Distinct articles with positive reading, annotation or note activity.",
    "milestone-papers-unit": "articles",
    "milestone-return-title": "Return to Ideas",
    "milestone-return-description":
      "Articles revisited on at least three distinct dates.",
    "milestone-return-unit": "revisited articles",
    "milestone-reading-title": "Close Reading",
    "milestone-reading-description":
      "Distinct articles where you created or updated annotations.",
    "milestone-reading-unit": "annotated articles",
    "milestone-ink-title": "Thinking in Ink",
    "milestone-ink-description":
      "Distinct dates when you created or updated a note.",
    "milestone-ink-unit": "note days",
    "milestone-practice-title": "Steady Practice",
    "milestone-practice-description":
      "Calendar weeks with at least three active days. Weeks need not be consecutive.",
    "milestone-practice-unit": "active weeks",
    "milestone-publications-title": "In Print",
    "milestone-publications-description":
      "Works listed in your Zotero My Publications.",
    "milestone-publications-unit": "publications",
    "milestone-formats-title": "Across Forms",
    "milestone-formats-description":
      "Distinct work types listed in your Zotero My Publications.",
    "milestone-formats-unit": "work types",
    "milestone-coauthors-title": "Co-Authors",
    "milestone-coauthors-description":
      "Distinct collaborators across your Zotero My Publications.",
    "milestone-coauthors-unit": "coauthors",
    "milestone-publications-note":
      "Calculated from items currently in Zotero My Publications; additions and removals update on refresh.",
    "milestone-rotate": "Rotate badge. Use left and right arrow keys.",
    "milestone-recorded": "Recorded milestone: { $date }",
    "milestone-recorded-label": "Recorded",
    "milestone-tier-history": "Tier history",
    "milestone-in-progress": "In progress",
    "milestone-instruction": "Drag to rotate · click to flip · ← → to turn",
    "milestone-progress-to": "Progress to { $tier }",
    "milestone-highest-tier": "Highest tier reached",
    "milestone-more-to": "{ $count } more to { $tier }",
    "milestone-not-reached": "Not reached",
    "milestone-detail-note":
      "Calculated from positive activity recorded on this device; earlier history may be unavailable. Deleting an item does not erase its recorded activity.",
    "milestone-share-badge": "Share this badge",
    "milestone-share-locked": "Unlock to share",
    "milestone-card-aria":
      "{ $title }. { $tier }. { $metric } { $unit }. { $next }. View details",
    "theme-title": "Theme: { $theme }",
    "theme-aria": "Theme: { $theme }. Choose theme",
    "theme-menu-label": "Theme",
    "theme-light": "Light",
    "theme-dark": "Dark",
    "theme-system": "System",
    "subs-sources": "Sources",
    "subs-refresh": "Refresh",
    "subs-refreshing": "Refreshing…",
    "subs-error": "Unable to refresh subscriptions. { $error }",
    "subs-retry": "Retry",
    "subs-loading": "Loading recorded subscription activity…",
    "subs-find-source": "Find a source",
    "subs-all-chip": "All · { $count }",
    "subs-show-fewer-sources": "Show fewer sources",
    "subs-show-all-sources": "Show all { $count } sources",
    "subs-literature": "Literature",
    "subs-search-placeholder": "Search title, author, journal or source",
    "subs-search-label": "Search literature",
    "subs-sort-label": "Sort literature",
    "subs-sort-date": "Newest publication",
    "subs-sort-title": "Title",
    "subs-sort-journal": "Journal",
    "subs-count-one": "{ $count } article",
    "subs-count-other": "{ $count } articles",
    "subs-empty-filtered": "No articles match your filters.",
    "subs-empty-none":
      "No subscription articles recorded yet. New RSS items received while ZoTracer is running will appear here.",
    "subs-th-title": "Title",
    "subs-th-published": "Published",
    "subs-th-sources": "Sources",
    "subs-untitled": "Untitled article",
    "subs-open-in-zotero": "Open in Zotero",
    "subs-archived-source": "Archived source",
    "subs-previous": "Previous",
    "subs-next": "Next",
    "subs-page": "Page { $page } of { $pages }",
    "settings-nav-label": "Settings categories",
    "settings-tab-personal": "Personal",
    "settings-tab-app": "Application",
    "settings-tab-developer": "Developer",
    "settings-appearance-title": "Appearance",
    "settings-appearance-description": "Choose how the dashboard looks.",
    "settings-language-title": "Language",
    "settings-language-description":
      "Interface language for ZoTracer. Reload the dashboard to apply a change.",
    "settings-language-auto": "Follow Zotero",
    "settings-language-en": "English",
    "settings-language-zh": "简体中文",
    "settings-language-reload": "Reload dashboard",
    "settings-language-pending":
      "Language saved. Reload the dashboard to apply it.",
    "settings-update-title": "Updates",
    "settings-update-auto": "Check for updates automatically",
    "settings-update-auto-description":
      "Looks for a newer release on GitHub when the dashboard opens.",
    "settings-update-check": "Check for updates",
    "settings-update-checking": "Checking…",
    "settings-update-current": "ZoTracer { $version } is up to date.",
    "settings-update-available": "ZoTracer { $version } is available.",
    "settings-update-download": "Download",
    "settings-update-failed": "Update check failed. { $error }",
    "settings-update-last": "Last checked { $time }",
    "settings-data-title": "Local data",
    "settings-history-title": "Library history",
    "settings-history-description":
      "Recover document additions from Zotero’s stored added dates. Personal and group libraries only; reading, notes and annotations are not reconstructed.",
    "settings-history-check": "Recheck library history",
    "settings-history-running":
      "Recovering library history: { $processed } / { $total } items checked.",
    "settings-history-complete":
      "History checked: { $imported } additions recovered; { $skipped } items skipped.",
    "settings-history-pending": "Library history has not been checked yet.",
    "settings-history-failed":
      "History recovery failed: { $error }. Recheck to resume safely.",
    "activity-origin-date-added": "Recovered from Zotero’s added date",
    "settings-chartero-title": "Chartero reading history",
    "settings-chartero-description":
      "Import reading records stored by Chartero. Group library records are shared and are not attributed to you.",
    "settings-chartero-check": "Recheck Chartero reading history",
    "settings-chartero-running":
      "Importing Chartero history: { $processed } / { $total } records checked.",
    "settings-chartero-complete":
      "Chartero history checked: { $imported } reading records imported; { $skipped } records skipped.",
    "settings-chartero-pending":
      "Chartero reading history has not been checked yet.",
    "settings-chartero-failed":
      "Chartero import failed: { $error }. Recheck to resume safely.",
    "action-import-reading": "Imported Chartero reading",
    "activity-origin-chartero": "Imported from Chartero",
    "activity-origin-chartero-shared":
      "Imported from Chartero · group shared / not attributed to you",
    "activity-reading-seconds": "{ $seconds } s",
    "activity-reading-pages": "{ $pages } pages",

    "settings-data-description":
      "Everything stays on this device. Export a copy, or merge data from another computer.",
    "settings-data-export": "Export local data",
    "settings-data-import": "Import data from another computer",
    "settings-data-exporting": "Exporting…",
    "settings-data-importing": "Importing…",
    "settings-data-exported": "Exported { $size } to { $path }",
    "settings-data-imported":
      "Merged { $activities } activities and { $items } items. { $skipped } duplicates skipped.",
    "settings-data-nothing":
      "Nothing new to import. { $skipped } duplicates skipped.",
    "settings-data-failed": "Data operation failed. { $error }",
    "settings-data-cancelled": "Cancelled.",
    "settings-debug-title": "Debug logging",
    "settings-debug-enable": "Write verbose ZoTracer logs",
    "settings-debug-description": "Logs go to Zotero's debug output.",
    "settings-stats-title": "Database statistics",
    "settings-stats-refresh": "Refresh statistics",
    "settings-stats-loading": "Loading…",
    "settings-stats-activities": "Activities",
    "settings-stats-items": "Items",
    "settings-stats-articles": "Articles",
    "settings-stats-journals": "Journals",
    "settings-stats-authors": "Authors",
    "settings-stats-contents": "Stored contents",
    "settings-stats-schema": "Schema version",
    "settings-stats-size": "Database size",
    "settings-stats-path": "Database file",
    "settings-stats-unknown": "Unknown",
    "settings-stats-failed": "Unable to read statistics. { $error }",
    "settings-size-bytes": "{ $size } B",
    "settings-size-kb": "{ $size } KB",
    "settings-size-mb": "{ $size } MB",
    "share-button": "Share card",
    "share-button-aria": "Share research card",
    "share-modal-title": "Share research card",
    "share-modal-subtitle":
      "Export a snapshot of your reading activity and milestones.",
    "share-preview-aria": "Shareable research card preview",
    "share-style-label": "Card style",
    "share-style-editorial": "Editorial Light",
    "share-style-forest": "Forest Dark",
    "share-scope-label": "Time scope",
    "share-scope-all": "All time",
    "share-scope-current": "Current period",
    "share-name-label": "Display name",
    "share-name-placeholder": "Optional name or handle",
    "share-include-collection": "Show most active collection",
    "share-save-png": "Save PNG",
    "share-copy-image": "Copy image",
    "share-copy-text": "Copy caption",
    "share-qr-hint":
      "The QR code links to ZoTracer on GitHub so others can download it easily.",
    "share-save-picker-title": "Save research card",
    "share-feedback-saved": "Saved PNG card.",
    "share-feedback-image-copied": "Copied card image to clipboard.",
    "share-feedback-image-unsupported":
      "Image clipboard is unavailable here. Use Save PNG instead.",
    "share-feedback-text-copied": "Copied share caption to clipboard.",
    "share-feedback-error": "Could not complete share action. { $error }",
    "share-card-kicker": "Research Chronicle",
    "share-card-hero-label": "Recorded research activities",
    "share-card-hero-sub": "{ $articles } articles · { $days } active days",
    "share-card-top-collection": "Focus: { $name } ({ $count })",
    "share-period-all-since": "Since { $date }",
    "share-stat-articles": "Articles",
    "share-stat-days": "Active days",
    "share-stat-annotations": "Annotations",
    "share-stat-notes": "Notes",
    "share-milestones-unlocked": "{ $unlocked }/{ $total } unlocked",
    "share-tier-count": "{ $count } { $tier }",
    "share-footer-tagline": "Open-source research activity tracker for Zotero.",
    "share-footer-local": "100% local · Stored on your device",
    "share-qr-caption": "Scan to get ZoTracer",
    "share-quote-revisited":
      "Returned to { $count } papers across multiple days — ideas deepen on the second read.",
    "share-quote-annotations":
      "Left { $annotations } annotations across { $articles } papers along the way.",
    "share-quote-rhythm":
      "Showed up across { $days } active days of steady reading and note-taking.",
    "share-quote-steady":
      "Logged { $count } research traces — every reading session leaves a path worth revisiting.",
    "share-quote-empty": "A quiet desk, ready for the next paper.",
    "share-text-summary":
      "My Zotero research trace with ZoTracer: { $activities } activities across { $articles } papers over { $days } active days.",
    "share-text-milestones": "Milestones unlocked: { $unlocked }/{ $total }.",
    "share-text-empty":
      "Tracking my Zotero reading and research rhythm with ZoTracer.",
    "share-text-cta": "Get ZoTracer (open-source Zotero plugin): { $url }",
    "share-badge-modal-title": "Share milestone badge",
    "share-badge-modal-subtitle":
      "Create a shareable milestone card generated locally on your device.",
    "share-badge-kicker": "Personal milestone",
    "share-badge-reached-on": "Reached { $date }",
    "share-badge-text":
      'Unlocked { $tier } "{ $title }" ({ $metric } { $unit }) in ZoTracer!',
    "share-badges-label": "Featured badges",
    "share-badges-auto": "Auto top 6",
    "share-badges-count": "{ $count }/6 selected",
    "share-badges-reset": "Reset",
    "share-badges-hint":
      "Pick up to 6; remaining slots fill with your highest tiers.",
  };
  const ZH = {
    "nav-caption-subscriptions": "订阅",
    "eyebrow-subscriptions": "订阅",
    "discovery-material-source": "材料来源",
    "discovery-source-personal": "个人积累",
    "discovery-source-collaborative": "协作积累",
    "discovery-source-subscriptions": "订阅新知",
    "discovery-group-library": "协作文库",
    "discovery-feed-source": "订阅源",
    "discovery-all-groups": "全部协作文库",
    "discovery-all-feeds": "全部订阅源",
    "discovery-find-source": "查找来源",
    "discovery-shared-material":
      "这里展示群组文库中的共享笔记与批注，不代表你的个人阅读或观点。",
    "discovery-title-only-material":
      "依据订阅历史中记录的文献标题，不推断摘要或全文；洞察可提示主题线索，不代表论文研究结论。",
    "discovery-subscription-title": "订阅文献标题",
    "discovery-open-publication": "打开文献链接 ↗",
    "discovery-empty-personal":
      "在个人文库中留下笔记或文字批注后，点击刷新。阅读点击不会作为思考片段展示。",
    "discovery-empty-collaborative":
      "这些协作文库中暂无已记录的文字批注或笔记。可切换群组或刷新记录。",
    "discovery-empty-subscriptions":
      "所选订阅源暂无已记录的文献标题，可查看文献订阅页面或切换来源。",
    "discovery-rss-count": "{ $count } 篇已记录文献 · 订阅历史 · 仅标题依据",
    "discovery-rss-count-capped":
      "{ $count } 篇文献 · 最多展示最近 { $limit } 条订阅记录 · 仅标题依据",
    "discovery-wander-subscriptions": "在已记录的订阅文献中漫步",
    "discovery-reason-older-article": "曾记录的文献",
    "discovery-reason-recorded-article": "一条订阅线索",
    "discovery-model-configured": "已配置 · { $model }",
    "discovery-all-history": "全部历史记录",
    "discovery-period-count":
      "所选范围 { $count } 条／全部 { $total } 条片段 · 最近记录：{ $date }",
    "discovery-date-unknown": "日期未知",
    "discovery-no-period-evidence":
      "AI 配置已就绪，但所选来源在该时段没有已记录的材料。请选择更长时段或“全部历史记录”后再次预览。",
    "discovery-preview-config-failed":
      "已保存的模型配置无效，请在 AI 设置中检查接口地址与模型。",
    "discovery-preview-data-failed":
      "无法整理所选片段，请刷新记录后重试；尚未发送模型请求。",
    "ai-key-persistent":
      "保存的 API Key 存放在本机密码管理器中，按提供方与接口地址分别保存，切换时会恢复对应密钥。清空密钥并保存可删除。",
    "ai-key-placeholder": "先填写 API Key，再选择模型",
    "ai-key-load-failed":
      "无法读取已保存的 API Key，请检查本机密码管理器的访问状态。",
    "ai-model-manual": "手动填写模型…",
    "ai-models-fetch": "获取可用模型",
    "ai-models-loading": "正在获取模型…",
    "ai-models-failed":
      "获取模型失败，请检查密钥与地址；仍可选择建议模型或手动填写。",
    "ai-models-help":
      "填写密钥后即可选择模型。“获取可用模型”查询提供方的模型列表，不生成内容；接口不支持列表时，仍可选择建议模型或手动填写。本地 HTTP 服务可不填密钥。",
    "ai-saving": "正在保存…",
    "ai-usage-title": "模型调用与用量",
    "ai-usage-description":
      "本机累计的请求次数与服务返回的 token 用量。失败请求也计入调用次数，未返回的 token 字段显示未知；此处不是服务商账单。",
    "ai-usage-calls": "调用次数",
    "ai-usage-failed": "失败请求",
    "ai-usage-total": "总 token",
    "ai-usage-input": "输入 token",
    "ai-usage-output": "输出 token",
    "ai-usage-unknown": "未知",
    "ai-usage-failed-load": "无法读取已保存的用量记录，请刷新重试。",
    "ai-usage-refresh": "刷新用量",
    "ai-model-list-calls":
      "模型列表请求：{ $count } 次（单独统计，不估算 token）。",
    "settings-tab-ai": "AI 设置",
    "ai-settings-title": "AI 提供方与模型",
    "ai-settings-description":
      "选择预设提供方或自定义兼容 OpenAI Chat Completions 的服务。模型名称和接口地址均可修改，获取模型列表不会发送研究内容。",
    "ai-provider": "AI 提供方",
    "ai-provider-local": "本地兼容服务",
    "ai-provider-custom": "自定义兼容服务",
    "ai-endpoint": "接口地址（Chat Completions）",
    "ai-model": "模型名称",
    "ai-api-key": "API Key",
    "ai-key-window-only": "密钥按提供方和地址保存在本机密码管理器中。",
    "ai-qwen-region":
      "预设使用北京地域接口。如使用其他地域或业务空间专属域名，请按百炼控制台修改地址；不同地域的密钥可能不通用。",
    "ai-save": "保存配置",
    "ai-saved": "配置与 API Key 已保存在本机。",
    "ai-save-failed":
      "保存失败，请检查接口地址、模型名称及本机密码管理器的访问状态。",
    "ai-provider-docs": "提供方文档 ↗",
    "ai-not-configured":
      "请先在 AI 设置中配置模型与 API Key；本地 HTTP 服务可不填密钥。",
    "nav-rediscover": "研究回顾",
    "nav-insights": "研究洞察",
    "nav-wander": "随机漫步",
    "view-rediscover-title": "研究回顾",
    "view-rediscover-subtitle": "重访记录中的研究材料，让线索继续生长。",
    "view-insights-title": "研究洞察",
    "view-insights-subtitle":
      "从所选研究材料中寻找联系，回到原始记录核对依据。",
    "view-wander-title": "随机漫步",
    "view-wander-subtitle": "离开熟悉的路径，偶遇一条值得探索的研究线索。",
    "discovery-note": "笔记",
    "discovery-annotation": "批注",
    "discovery-open-source": "在 Zotero 中打开 ↗",
    "discovery-context": "看看上下文",
    "discovery-loading": "正在整理你的思考片段…",
    "discovery-load-failed": "暂时无法读取本地记录，请重试。",
    "discovery-retry": "重试",
    "discovery-empty-title": "暂无可探索的记录",
    "discovery-empty-description":
      "在个人文库中留下笔记或文字批注后，点击刷新。阅读点击和 RSS 入库记录不会作为思考片段展示。",
    "discovery-data-source":
      "{ $count } 条独立片段 · { $source } · 来自本地活动记录",
    "discovery-data-capped":
      "{ $count } 条独立片段 · 最多检查最近 { $limit } 条候选记录 · { $source }",
    "discovery-today": "今天，回看这些研究线索",
    "discovery-refresh": "刷新记录",
    "discovery-reason-older-note": "过去留下的思考",
    "discovery-reason-older-annotation": "值得再读的片段",
    "discovery-reason-recorded-thought": "最近留下的思考",
    "discovery-wander-source": "从批注与笔记中漫步",
    "discovery-topic": "漫步范围",
    "discovery-all-topics": "全部主题",
    "discovery-no-topic": "这个主题下暂无片段。",
    "discovery-encounter": "第 { $count } 次偶遇",
    "discovery-next": "再走一步",
    "discovery-single-record": "当前主题只有一条片段。",
    "discovery-model-title": "从你的研究片段中寻找联系",
    "discovery-model-description":
      "在偏好设置 → AI 设置中配置模型。在此预览记录后，再主动发送生成。",
    "discovery-endpoint": "服务地址",
    "discovery-model": "模型名称",
    "discovery-api-key": "API Key（本地服务可留空）",
    "discovery-model-placeholder": "填写服务商的模型 ID",
    "discovery-key-placeholder": "仅保留在当前窗口",
    "discovery-time-range": "记录范围",
    "discovery-last-days": "近 { $days } 天",
    "discovery-preview": "预览将发送的记录",
    "discovery-generating": "正在生成…",
    "discovery-generate": "发送这些记录并生成",
    "discovery-send-summary": "将向 { $endpoint } 发送 { $count } 条片段",
    "discovery-send-disclosure":
      "仅发送预览所示记录及其来源、材料类型，不发送附件或全文文件。只有选择协作来源时才包含群组材料；模型服务可能收取费用。",
    "discovery-payload-truncated":
      "预览最多包含 20 条片段、16 KB 内容，部分文字或元数据已截短。",
    "discovery-exact-payload": "查看将发送的完整记录",
    "discovery-preview-failed":
      "请检查服务地址、模型名称，以及所选时段是否有记录。",
    "discovery-generation-failed":
      "生成失败，请检查服务、模型、API Key 和网络；返回内容必须包含有效的证据引用。",
    "discovery-ai-label": "AI 生成 · 请核对原始记录",
    "discovery-evidence-count": "查看依据 · { $count } 条片段",
    "window-title": "ZoTracer · 研究面板",
    "sidebar-tagline": "你的研究轨迹，一目了然",
    "sidebar-nav-label": "主导航",
    "sidebar-expand": "展开侧栏",
    "sidebar-collapse": "收起侧栏",
    "nav-caption-workspace": "工作区",
    "nav-caption-discovery": "发现",
    "nav-caption-account": "账户",
    "nav-overview": "活动概览",
    "nav-activity": "活动明细",
    "nav-rankings": "高频关注",
    "nav-milestones": "个人里程碑",
    "nav-subscriptions": "文献订阅",
    "nav-open-zotero": "打开 Zotero",
    "nav-settings": "偏好设置",
    "sidebar-star": "Star",
    "sidebar-github-unavailable": "在 GitHub 上打开 ZoTracer。星标数不可用。",
    "sidebar-github-stars": "在 GitHub 上打开 ZoTracer。{ $count } 个星标。",
    "sidebar-github-stars-cached":
      "在 GitHub 上打开 ZoTracer。{ $count } 个星标（缓存）。",
    "eyebrow-workspace": "你的研究工作区",
    "eyebrow-discovery": "发现",
    "eyebrow-settings": "设置",
    "view-overview-title": "活动概览",
    "view-overview-subtitle": "换个视角，看看你想法背后的工作。",
    "view-activity-title": "活动明细",
    "view-activity-subtitle": "回顾一路走来的文献、批注与思考。",
    "view-rankings-title": "高频关注",
    "view-rankings-subtitle": "你反复回到的文献、作者与期刊。",
    "view-milestones-title": "个人里程碑",
    "view-milestones-subtitle": "始于微小，渐成日常。",
    "view-subscriptions-title": "文献订阅",
    "view-subscriptions-subtitle": "追踪新成果，探索当前问题之外的想法。",
    "view-settings-title": "偏好设置",
    "view-settings-subtitle": "外观、语言、AI、更新与本地数据。",
    "status-ready": "随时可用",
    "status-updated": "更新于 { $time }",
    "status-loading": "正在加载你的研究活动…",
    "status-load-failed": "无法加载你的活动。{ $error }",
    "status-refresh-failed": "无法加载活动。{ $error }",
    "footer-tagline": "你的研究轨迹，审视全局的空间。",
    "period-control-label": "时间范围",
    "period-day": "日",
    "period-week": "周",
    "period-month": "月",
    "period-all": "全部时间",
    "period-custom": "自定义",
    "period-nav-label": "浏览所选时间段",
    "period-previous": "上一个{ $unit }",
    "period-next": "下一个{ $unit }",
    "unit-day": "日",
    "unit-week": "周",
    "unit-month": "月",
    "period-current-today": "今天",
    "period-current-week": "本周",
    "period-current-month": "本月",
    "period-return-today": "回到今天",
    "period-return-week": "回到本周",
    "period-return-month": "回到本月",
    "period-partial-today": "今天至今",
    "period-partial-week": "本周至今",
    "period-partial-month": "本月至今",
    "period-caption-today": "所选日期",
    "period-caption-week": "所选周",
    "period-caption-month": "所选月份",
    "period-caption-all": "全部记录时间",
    "period-caption-custom": "自定义时间段",
    "range-caption-today": "{ $date } — 今天",
    "range-caption-empty": "尚无记录的活动",
    "custom-from": "从",
    "custom-to": "到",
    "toolbar-filters": "筛选",
    "toolbar-refresh": "刷新数据",
    "filter-panel-label": "活动筛选",
    "filter-scope-label": "研究范围",
    "filter-scope-group-label": "研究活动范围",
    "scope-all": "全部",
    "scope-personal-short": "个人",
    "scope-collaborative-short": "协作",
    "scope-personal": "个人研究",
    "scope-collaborative": "协作研究",
    "filter-type-label": "活动类型",
    "filter-type-all": "全部活动",
    "filter-type-reading": "打开与翻页",
    "filter-type-annotations": "批注",
    "filter-type-notes": "笔记",
    "filter-type-library": "文库活动",
    "filter-colors-label": "批注颜色",
    "filter-colors-empty": "暂无批注颜色",
    "filter-color-aria": "筛选批注颜色 { $color }",
    "filter-reset": "重置",
    "group-search-placeholder": "查找群组文库",
    "group-select-label": "群组文库",
    "group-all": "全部群组文库",
    "group-count-one": "{ $count } 个群组文库",
    "group-count-other": "{ $count } 个群组文库",
    "filter-tags-label": "标签",
    "filter-tags-placeholder": "搜索标签…",
    "filter-tags-aria": "搜索标签",
    "filter-selected-tags-aria": "已选标签",
    "filter-remove-tag": "移除标签 { $tag }",
    "filter-tags-none-match": "没有匹配的标签",
    "filter-tags-all-selected": "已选择全部标签",
    "filter-tags-empty": "暂无记录的标签",
    "filter-show-more": "显示更多",
    "filter-show-fewer": "显示更少",
    "filter-available-tags-one": "{ $count } 个可用标签",
    "filter-available-tags-other": "{ $count } 个可用标签",
    "focus-clear": "清除聚焦",
    "focus-exploring": "正在浏览 { $label }",
    "focus-collection": "收藏夹：{ $label }",
    "stat-7-days": "7 天",
    "stat-30-days": "30 天",
    "stat-daily-average": "日均",
    "stat-active-days": "活跃天数",
    "stat-daily-average-title": "所选时间段内每个活跃日的活动数",
    "overview-top-articles": "最关注的文献",
    "overview-this-period": "本时间段",
    "overview-first-activity": "首次活动",
    "overview-not-yet": "暂无",
    "overview-all-active-days": "累计活跃 { $count } 天",
    "overview-top-articles-empty": "下一篇文献将开启新的轨迹。",
    "heatmap-title": "活动热力图",
    "heatmap-weeks": "26 周",
    "heatmap-description": "积少成多，渐成体系。",
    "heatmap-aria": "过去 26 周的每日活动",
    "heatmap-footer": "本地时间 · 点击某天查看详情",
    "heatmap-less": "少",
    "heatmap-more": "多",
    "heatmap-cell-title": "{ $date } · { $count } 项活动",
    "trend-title": "活动趋势",
    "trend-expand": "展开活动趋势",
    "trend-caption-hour": "按小时活动 · 点击查看",
    "trend-caption-day": "按日活动 · 点击查看",
    "trend-caption-week": "按周活动 · 点击查看",
    "trend-caption-month": "按月活动 · 点击查看",
    "trend-empty": "本时间段没有活动",
    "trend-dialog-title": "活动趋势",
    "trend-dialog-note": "点击柱形查看该时间段的活动。空白时间段也会显示。",
    "trend-unit-hour": "小时",
    "trend-unit-day": "日",
    "trend-unit-week": "周",
    "trend-unit-month": "月",
    "trend-bar-aria": "{ $start } 至 { $end }：{ $count } 项活动",
    "hero-kicker": "研究活动",
    "hero-metric-label": "记录的活动",
    "hero-across-prefix": "涉及",
    "hero-across-suffix": "篇不同文献",
    "category-meter-aria": "活动分布",
    "category-share": "占活动的 { $percent }%",
    "category-card-aria": "{ $name }：{ $count } 项活动，{ $percent }%",
    "breakdown-category": "{ $name }：{ $count } · { $percent }%",
    "count-activities-one": "{ $count } 项活动",
    "count-activities-other": "{ $count } 项活动",
    "count-articles-one": "{ $count } 篇文献",
    "count-articles-other": "{ $count } 篇文献",
    "category-reading": "打开与翻页",
    "category-annotations": "批注",
    "category-notes": "笔记",
    "category-library": "文库活动",
    "breakdown-tabs-label": "活动明细",
    "tab-daily": "每日明细",
    "tab-collections": "收藏夹",
    "breakdown-view-activity": "查看活动",
    "table-date": "日期",
    "table-activities": "活动",
    "table-articles": "文献",
    "table-annotations": "批注",
    "table-notes": "笔记",
    "daily-empty": "本时间段没有活动。试试其他时间范围。",
    "breakdown-caption-daily": "选择日期可回看当天的活动。",
    "breakdown-caption-collections": "收藏夹合计可能重叠。",
    "collections-all": "全部收藏夹",
    "collections-empty": "本时间段没有收藏夹活动。试试其他范围或筛选条件。",
    "collections-row-aria":
      "{ $path }：{ $activities }，{ $articles }。查看活动",
    "collections-drill-aria": "浏览 { $path } 的子收藏夹",
    "collections-drill-title": "浏览子收藏夹",
    "collections-breadcrumbs-label": "收藏夹层级",
    "collection-name-unfiled": "未归档",
    "collection-name-other": "其他活动",
    "collection-name-unavailable": "不可用的收藏夹",
    "collection-name-direct": "直接位于此收藏夹",
    "collection-path-direct": "直接条目",
    "library-unresolved": "未解析的文库",
    "library-fallback": "文库 { $id }",
    "article-untitled": "未命名文献",
    "article-standalone": "独立{ $type }",
    "tooltip-view-activities": "查看活动 →",
    "tooltip-close": "关闭提示",
    "dialog-close": "关闭对话框",
    "open-in-zotero": "在 Zotero 中打开",
    "open-article-aria": "在 Zotero 中打开 { $title }",
    "activity-title": "活动详情",
    "activity-group-page-range": "第 { $from }–{ $to } 组，共 { $total } 组",
    "activity-group-details": "查看 { $count } 条操作",
    "activity-subtitle": "你的研究，一步一步来。",
    "activity-sort-label": "活动排序",
    "activity-sort-recent": "最新优先",
    "activity-sort-oldest": "最早优先",
    "activity-export-csv": "导出 CSV",
    "activity-send-flomo": "发送到 Flomo",
    "activity-more-actions": "更多操作",
    "activity-previous": "上一页",
    "activity-next": "下一页",
    "activity-summary": "{ $activities } · { $articles }",
    "activity-empty-title": "这里还什么都没有。",
    "activity-empty-hint": "换个时间段，或清除筛选条件。",
    "activity-page-range": "第 { $from }–{ $to } 项，共 { $total } 项",
    "activity-page-empty": "0 项活动",
    "activity-page-size-label": "每页显示",
    "activity-page-size-aria": "每页显示组数",
    "activity-page-size-custom": "自定义",
    "activity-page-size-custom-aria": "自定义每页显示组数",
    "action-highlight-annotation": "高亮了一段文字",
    "action-underline-annotation": "给一段文字加了下划线",
    "action-image-annotation": "创建了图片批注",
    "action-modify-annotation": "更新了批注",
    "action-delete-annotation": "删除了批注",
    "action-add-note": "添加了笔记",
    "action-modify-note": "更新了笔记",
    "action-trash-note": "将笔记移入回收站",
    "action-delete-note": "删除了笔记",
    "action-select-tab": "查看了文献",
    "action-open-file": "打开了附件",
    "action-close-tab": "关闭了文献标签页",
    "action-close-file": "关闭了附件",
    "action-page-change-file": "翻页",
    "action-add-item": "添加到文库",
    "action-modify-item": "更新了文献信息",
    "action-trash-item": "将条目移入回收站",
    "action-delete-item": "删除了条目",
    "action-modify-tags": "更新了标签",
    "action-modify-collections": "更新了收藏夹",
    "action-fallback": "研究活动",
    "flomo-preparing": "正在为 Flomo 准备 { $count } 项活动…",
    "flomo-sent": "已发送 { $count } 项活动到 Flomo。",
    "flomo-failed": "无法发送到 Flomo。{ $error }",
    "flomo-note-title": "研究笔记",
    "csv-date": "日期",
    "csv-activity": "活动",
    "csv-article": "文献",
    "csv-library": "文库",
    "csv-article-key": "文献键",
    "csv-annotation": "批注",
    "csv-comment": "评论",
    "csv-note": "笔记",
    "csv-picker-title": "导出研究活动",
    "csv-exported": "已导出 { $count } 项活动。",
    "csv-failed": "无法导出活动。{ $error }",
    "csv-picker-unavailable":
      "文件选择器不可用。请在 Zotero 启动完成后重新打开面板。",
    "error-invalid-range": "请选择有效的起止日期。",
    "rankings-by-label": "排行依据",
    "rankings-articles": "文献",
    "rankings-authors": "作者",
    "rankings-journals": "期刊",
    "rankings-basis": "基于你记录的活动",
    "ranking-col-rank": "排名",
    "ranking-col-articles": "文献",
    "ranking-col-activities": "活动",
    "ranking-col-annotations": "批注",
    "ranking-col-notes": "笔记",
    "ranking-col-last-activity": "最近活动",
    "ranking-col-share": "占比",
    "ranking-title-articles": "文献",
    "ranking-title-authors": "作者",
    "ranking-title-journals": "期刊",
    "ranking-caption-articles": "本时间段内记录交互最多的文献。",
    "ranking-caption-authors":
      "与各作者文献相关的活动。合作者可能共享同一条活动证据。",
    "ranking-caption-journals":
      "与各期刊所载文献相关的活动。仅基于已追踪的文献。",
    "ranking-last-activity": "最近活动 { $date }",
    "ranking-tracked-one": "{ $count } 篇已追踪文献",
    "ranking-tracked-other": "{ $count } 篇已追踪文献",
    "ranking-empty-articles": "本时间段没有可排行的文献。",
    "ranking-empty-authors": "本时间段没有可排行的作者。",
    "ranking-empty-journals": "本时间段没有可排行的期刊。",
    "share-of-filtered": "占筛选后活动的 { $percent }%",
    "milestones-none-earned": "尚未获得徽章",
    "milestones-summary-prefix": "已解锁",
    "milestones-suggest-prefix": "有新的里程碑想法？",
    "milestones-suggest-link": "在 GitHub 上提出。",
    "milestone-tier-bronze": "铜",
    "milestone-tier-silver": "银",
    "milestone-tier-gold": "金",
    "milestone-tier-diamond": "钻石",
    "milestone-tier-locked": "未解锁",
    "milestone-rhythm-title": "研究节律",
    "milestone-rhythm-description": "有阅读、批注或笔记活动的天数。",
    "milestone-rhythm-unit": "活跃天数",
    "milestone-papers-title": "文献足迹",
    "milestone-papers-description": "有阅读、批注或笔记活动的不同文献数。",
    "milestone-papers-unit": "篇文献",
    "milestone-return-title": "重回想法",
    "milestone-return-description": "至少在三个不同日期重访过的文献。",
    "milestone-return-unit": "篇重访文献",
    "milestone-reading-title": "细读",
    "milestone-reading-description": "你创建或更新过批注的不同文献数。",
    "milestone-reading-unit": "篇批注文献",
    "milestone-ink-title": "落笔成思",
    "milestone-ink-description": "你创建或更新笔记的不同日期数。",
    "milestone-ink-unit": "笔记天数",
    "milestone-practice-title": "稳定实践",
    "milestone-practice-description":
      "至少有三个活跃日的自然周。周与周无需连续。",
    "milestone-practice-unit": "活跃周数",
    "milestone-publications-title": "成果印记",
    "milestone-publications-description":
      "记录在 Zotero「我的出版物」中的学术成果。",
    "milestone-publications-unit": "项成果",
    "milestone-formats-title": "多元著述",
    "milestone-formats-description":
      "Zotero「我的出版物」涵盖的不同成果类型数。",
    "milestone-formats-unit": "种类型",
    "milestone-coauthors-title": "学术同行",
    "milestone-coauthors-description":
      "Zotero「我的出版物」中合作发表的不同合作者数。",
    "milestone-coauthors-unit": "位合作者",
    "milestone-publications-note":
      "基于 Zotero「我的出版物」当前条目统计，增删条目将在刷新面板后同步更新。",
    "milestone-rotate": "旋转徽章。可使用左右方向键。",
    "milestone-recorded": "记录于：{ $date }",
    "milestone-recorded-label": "当前记录",
    "milestone-tier-history": "等级历程",
    "milestone-in-progress": "进行中",
    "milestone-instruction": "拖动旋转 · 点击翻转 · ← → 转动",
    "milestone-progress-to": "距离 { $tier } 的进度",
    "milestone-highest-tier": "已达最高等级",
    "milestone-more-to": "还差 { $count } 达到 { $tier }",
    "milestone-not-reached": "未达成",
    "milestone-detail-note":
      "基于本机记录的正向活动计算；更早的历史可能不可用。删除条目不会抹去已记录的活动。",
    "milestone-share-badge": "分享这枚徽章",
    "milestone-share-locked": "解锁后可分享",
    "milestone-card-aria":
      "{ $title }。{ $tier }。{ $metric } { $unit }。{ $next }。查看详情",
    "theme-title": "主题：{ $theme }",
    "theme-aria": "主题：{ $theme }。选择主题",
    "theme-menu-label": "主题",
    "theme-light": "浅色",
    "theme-dark": "深色",
    "theme-system": "跟随系统",
    "subs-sources": "来源",
    "subs-refresh": "刷新",
    "subs-refreshing": "正在刷新…",
    "subs-error": "无法刷新订阅。{ $error }",
    "subs-retry": "重试",
    "subs-loading": "正在加载已记录的订阅活动…",
    "subs-find-source": "查找来源",
    "subs-all-chip": "全部 · { $count }",
    "subs-show-fewer-sources": "显示更少来源",
    "subs-show-all-sources": "显示全部 { $count } 个来源",
    "subs-literature": "文献",
    "subs-search-placeholder": "搜索标题、作者、期刊或来源",
    "subs-search-label": "搜索文献",
    "subs-sort-label": "文献排序",
    "subs-sort-date": "最新发表",
    "subs-sort-title": "标题",
    "subs-sort-journal": "期刊",
    "subs-count-one": "{ $count } 篇文献",
    "subs-count-other": "{ $count } 篇文献",
    "subs-empty-filtered": "没有符合筛选条件的文献。",
    "subs-empty-none":
      "尚未记录任何订阅文献。ZoTracer 运行时收到的新 RSS 条目会出现在这里。",
    "subs-th-title": "标题",
    "subs-th-published": "发表时间",
    "subs-th-sources": "来源",
    "subs-untitled": "未命名文献",
    "subs-open-in-zotero": "在 Zotero 中打开",
    "subs-archived-source": "已归档来源",
    "subs-previous": "上一页",
    "subs-next": "下一页",
    "subs-page": "第 { $page } 页，共 { $pages } 页",
    "settings-nav-label": "设置分类",
    "settings-tab-personal": "个人",
    "settings-tab-app": "应用",
    "settings-tab-developer": "开发者",
    "settings-appearance-title": "外观",
    "settings-appearance-description": "选择面板的外观。",
    "settings-language-title": "多语言",
    "settings-language-description":
      "ZoTracer 界面语言。修改后重新载入面板生效。",
    "settings-language-auto": "跟随 Zotero",
    "settings-language-en": "English",
    "settings-language-zh": "简体中文",
    "settings-language-reload": "重新载入面板",
    "settings-language-pending": "语言已保存，重新载入面板后生效。",
    "settings-update-title": "更新",
    "settings-update-auto": "自动检查更新",
    "settings-update-auto-description":
      "面板打开时到 GitHub 查看是否有新版本。",
    "settings-update-check": "检查更新",
    "settings-update-checking": "检查中…",
    "settings-update-current": "ZoTracer { $version } 已是最新版本。",
    "settings-update-available": "发现新版本 ZoTracer { $version }。",
    "settings-update-download": "下载",
    "settings-update-failed": "检查更新失败：{ $error }",
    "settings-update-last": "上次检查：{ $time }",
    "settings-data-title": "本地数据",
    "settings-history-title": "文库历史",
    "settings-history-description":
      "根据 Zotero 保存的添加日期补录文献入库历史。仅包含个人与协作文库，不重建阅读、笔记或批注活动。",
    "settings-history-check": "重新检查文库历史",
    "settings-history-running":
      "正在补录文库历史：已检查 { $processed } / { $total } 个条目。",
    "settings-history-complete":
      "历史检查完成：补录 { $imported } 条添加活动，跳过 { $skipped } 个条目。",
    "settings-history-pending": "尚未检查文库历史。",
    "settings-history-failed":
      "历史补录失败：{ $error }。可重新检查以安全继续。",
    "activity-origin-date-added": "根据 Zotero 添加日期补录",
    "settings-chartero-title": "Chartero 阅读历史",
    "settings-chartero-description":
      "导入 Chartero 保存的阅读记录。协作文库记录由群组共享，不归属于你的个人阅读。",
    "settings-chartero-check": "重新检查 Chartero 阅读历史",
    "settings-chartero-running":
      "正在导入 Chartero 历史：已检查 { $processed } / { $total } 条记录。",
    "settings-chartero-complete":
      "Chartero 历史检查完成：导入 { $imported } 条阅读记录，跳过 { $skipped } 条记录。",
    "settings-chartero-pending": "尚未检查 Chartero 阅读历史。",
    "settings-chartero-failed":
      "Chartero 导入失败：{ $error }。可重新检查以安全继续。",
    "action-import-reading": "导入的 Chartero 阅读",
    "activity-origin-chartero": "从 Chartero 导入",
    "activity-origin-chartero-shared":
      "从 Chartero 导入 · 群组共享 / 不归属于你",
    "activity-reading-seconds": "{ $seconds } 秒",
    "activity-reading-pages": "{ $pages } 页",

    "settings-data-description":
      "所有数据都保存在本机。可以导出一份副本，或合并其它电脑的数据。",
    "settings-data-export": "导出本地数据",
    "settings-data-import": "导入其它电脑数据",
    "settings-data-exporting": "导出中…",
    "settings-data-importing": "导入中…",
    "settings-data-exported": "已导出 { $size } 到 { $path }",
    "settings-data-imported":
      "已合并 { $activities } 条活动、{ $items } 个条目，跳过 { $skipped } 条重复记录。",
    "settings-data-nothing":
      "没有可导入的新数据，跳过 { $skipped } 条重复记录。",
    "settings-data-failed": "数据操作失败：{ $error }",
    "settings-data-cancelled": "已取消。",
    "settings-debug-title": "调试日志",
    "settings-debug-enable": "输出 ZoTracer 详细日志",
    "settings-debug-description": "日志输出到 Zotero 的调试输出。",
    "settings-stats-title": "数据库统计",
    "settings-stats-refresh": "刷新统计",
    "settings-stats-loading": "读取中…",
    "settings-stats-activities": "活动",
    "settings-stats-items": "条目",
    "settings-stats-articles": "文献",
    "settings-stats-journals": "期刊",
    "settings-stats-authors": "作者",
    "settings-stats-contents": "内容片段",
    "settings-stats-schema": "表结构版本",
    "settings-stats-size": "数据库大小",
    "settings-stats-path": "数据库文件",
    "settings-stats-unknown": "未知",
    "settings-stats-failed": "读取统计失败：{ $error }",
    "settings-size-bytes": "{ $size } B",
    "settings-size-kb": "{ $size } KB",
    "settings-size-mb": "{ $size } MB",
    "share-button": "分享卡片",
    "share-button-aria": "生成并分享研究卡片",
    "share-modal-title": "分享研究卡片",
    "share-modal-subtitle": "导出你的阅读轨迹与里程碑卡片。",
    "share-preview-aria": "研究分享卡片预览",
    "share-style-label": "卡片风格",
    "share-style-editorial": "典雅浅色",
    "share-style-forest": "深邃暗色",
    "share-scope-label": "统计范围",
    "share-scope-all": "全部记录",
    "share-scope-current": "当前时段",
    "share-name-label": "卡片署名",
    "share-name-placeholder": "可选，显示在卡片右上角",
    "share-include-collection": "展示最活跃分类",
    "share-save-png": "保存图片",
    "share-copy-image": "复制图片",
    "share-copy-text": "复制文案",
    "share-qr-hint": "卡片右下角附带下载二维码，扫码即可获取 ZoTracer。",
    "share-save-picker-title": "保存研究分享卡片",
    "share-feedback-saved": "已保存分享卡片图片。",
    "share-feedback-image-copied": "已复制卡片图片到剪贴板。",
    "share-feedback-image-unsupported":
      "当前环境暂不支持复制图片，请直接点击保存图片。",
    "share-feedback-text-copied": "已复制分享文案到剪贴板。",
    "share-feedback-error": "操作失败：{ $error }",
    "share-card-kicker": "研究轨迹档案",
    "share-card-hero-label": "累计记录研究活动",
    "share-card-hero-sub": "{ $articles } 篇文献 · { $days } 个活跃日",
    "share-card-top-collection": "最常研究：{ $name }（{ $count }）",
    "share-period-all-since": "{ $date } 至今",
    "share-stat-articles": "阅读文献",
    "share-stat-days": "活跃天数",
    "share-stat-annotations": "批注",
    "share-stat-notes": "笔记",
    "share-milestones-unlocked": "已解锁 { $unlocked }/{ $total }",
    "share-tier-count": "{ $count } { $tier }",
    "share-footer-tagline": "开源的 Zotero 研究活动追踪插件。",
    "share-footer-local": "本地运行 · 数据仅存于本机",
    "share-qr-caption": "扫码获取 ZoTracer",
    "share-quote-revisited":
      "对 { $count } 篇文献反复回读，好想法往往在重读时浮现。",
    "share-quote-annotations":
      "在 { $articles } 篇文献中留下了 { $annotations } 条阅读批注。",
    "share-quote-rhythm": "在 { $days } 个活跃日里，持续记录自己的阅读与思考。",
    "share-quote-steady":
      "已记录 { $count } 次研究活动，每一次阅读都留下可回溯的痕迹。",
    "share-quote-empty": "安静的书桌，等待翻开下一篇文献。",
    "share-text-summary":
      "用 ZoTracer 记录的 Zotero 研究轨迹：在 { $days } 个活跃日里阅读了 { $articles } 篇文献，共记录 { $activities } 次活动。",
    "share-text-milestones": "已解锁里程碑徽章：{ $unlocked }/{ $total }。",
    "share-text-empty": "正在使用 ZoTracer 记录我的 Zotero 阅读与研究轨迹。",
    "share-text-cta": "开源 Zotero 插件 ZoTracer 下载地址：{ $url }",
    "share-badge-modal-title": "分享里程碑徽章",
    "share-badge-modal-subtitle": "本地生成单枚徽章成就海报，适合保存或分享。",
    "share-badge-kicker": "个人里程碑",
    "share-badge-reached-on": "达成于 { $date }",
    "share-badge-text":
      "我在 ZoTracer 解锁了「{ $title }」{ $tier }章（{ $metric } { $unit }）！",
    "share-badges-label": "展示徽章",
    "share-badges-auto": "自动按等级",
    "share-badges-count": "已选 { $count }/6",
    "share-badges-reset": "重置",
    "share-badges-hint": "最多选 6 枚，不足 6 枚自动按最高等级递补。",
  };
  const TABLES = { "en-US": FALLBACK, "zh-CN": ZH };
  const stripNamespace = (id) => String(id || "").replace(/^zotracer-/, "");
  // null means "follow Zotero", which keeps Fluent the source of truth.
  function overrideLanguage() {
    try {
      const value = root.Zotero?.Prefs?.get(LANGUAGE_PREF, true);
      return value === "en-US" || value === "zh-CN" ? value : null;
    } catch {
      return null;
    }
  }
  function table() {
    const language = overrideLanguage();
    return language ? TABLES[language] : null;
  }
  let instance = null;
  let attempted = false;
  function fluent() {
    if (attempted) return instance;
    attempted = true;
    try {
      const Ctor = root.Localization;
      if (typeof Ctor === "function") instance = new Ctor([RESOURCE], true);
    } catch {
      instance = null;
    }
    return instance;
  }
  function interpolate(pattern, args) {
    return String(pattern).replace(
      /\{\s*\$([a-zA-Z0-9_]+)\s*\}/g,
      (match, name) => (args && name in args ? String(args[name]) : match),
    );
  }
  function format(id, args) {
    const l10n = fluent();
    if (!l10n) return null;
    try {
      const messages = l10n.formatMessagesSync([
        { id: NAMESPACE + "-" + id, args },
      ]);
      const message = messages && messages[0];
      return message && message.value ? message.value : null;
    } catch {
      return null;
    }
  }
  function t(id, args) {
    const own = table();
    if (own) {
      const pattern = own[id] === undefined ? FALLBACK[id] : own[id];
      return pattern === undefined ? id : interpolate(pattern, args);
    }
    const value = format(id, args);
    if (value) return value;
    const fallback = FALLBACK[id];
    return fallback === undefined ? id : interpolate(fallback, args);
  }
  let cachedLocale = null;
  function locale() {
    const language = overrideLanguage();
    if (language) return language;
    if (cachedLocale) return cachedLocale;
    const candidates = [];
    try {
      if (root.Zotero && typeof root.Zotero.locale === "string")
        candidates.push(root.Zotero.locale);
    } catch {
      /* fall through */
    }
    try {
      if (root.Services && root.Services.locale)
        candidates.push(root.Services.locale.appLocaleAsBCP47);
    } catch {
      /* fall through */
    }
    try {
      if (root.navigator && root.navigator.language)
        candidates.push(root.navigator.language);
    } catch {
      /* fall through */
    }
    cachedLocale =
      candidates.find((value) => typeof value === "string" && value) || "en-US";
    return cachedLocale;
  }
  // Attribute-only localization for containers that keep their own children.
  const ATTRIBUTES = [
    ["data-l10n-aria-label", "aria-label"],
    ["data-l10n-title", "title"],
    ["data-l10n-placeholder", "placeholder"],
  ];
  function applyLocaleTag(scope) {
    const doc = scope || root.document;
    const el = doc && doc.documentElement;
    if (!el || !el.setAttribute) return;
    const current = locale();
    el.setAttribute("lang", current);
    if (el.dataset)
      el.dataset.locale = current.toLowerCase().startsWith("zh") ? "zh" : "en";
  }
  function applyAttributes(scope) {
    const doc = scope || root.document;
    applyLocaleTag(doc);
    if (!doc || !doc.querySelectorAll) return;
    for (const [attribute, property] of ATTRIBUTES) {
      for (const element of doc.querySelectorAll("[" + attribute + "]")) {
        const value = t(stripNamespace(element.getAttribute(attribute)));
        if (property === "title") element.title = value;
        else element.setAttribute(property, value);
      }
    }
  }
  // Repaints data-l10n-id markup from the embedded tables. Only needed when
  // Fluent is not the source of truth: an override, or no Fluent at all.
  function applyMarkup(scope) {
    if (!table() && fluent()) return;
    const doc = scope || root.document;
    if (!doc || !doc.querySelectorAll) return;
    const paint = () => {
      for (const element of doc.querySelectorAll("[data-l10n-id]")) {
        // Containers keep their own children; only leaf text is replaced.
        if (element.children && element.children.length) continue;
        element.textContent = t(stripNamespace(element.dataset.l10nId));
      }
      applyAttributes(doc);
    };
    paint();
    // Fluent applies its own translations asynchronously, so an override has to
    // be repainted once those settle.
    try {
      const ready = doc.l10n && doc.l10n.ready;
      if (ready && typeof ready.then === "function")
        ready.then(paint, () => {});
    } catch {
      /* nothing to wait for */
    }
  }
  return {
    t,
    locale,
    applyAttributes,
    applyMarkup,
    overrideLanguage,
    languagePref: LANGUAGE_PREF,
    fallback: FALLBACK,
    zh: ZH,
  };
});
