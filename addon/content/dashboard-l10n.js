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
    "window-title": "ZoTracer · Research dashboard",
    "sidebar-tagline": "YOUR RESEARCH, IN VIEW",
    "sidebar-nav-label": "Primary navigation",
    "sidebar-expand": "Expand sidebar",
    "sidebar-collapse": "Collapse sidebar",
    "nav-caption-workspace": "WORKSPACE",
    "nav-caption-discovery": "DISCOVERY",
    "nav-caption-account": "ACCOUNT",
    "nav-overview": "Overview",
    "nav-activity": "Activity",
    "nav-rankings": "Rankings",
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
    "view-rankings-title": "Rankings",
    "view-rankings-subtitle":
      "The articles, authors and journals you return to.",
    "view-milestones-title": "Milestones",
    "view-milestones-subtitle":
      "Small beginnings. A practice that keeps growing.",
    "view-subscriptions-title": "Subscriptions",
    "view-subscriptions-subtitle":
      "Follow new work and explore ideas beyond your current questions.",
    "view-settings-title": "Settings",
    "view-settings-subtitle": "Appearance, language, updates and local data.",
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
    "focus-milestone": "Milestone: { $label }",
    "stat-7-days": "7 days",
    "stat-30-days": "30 days",
    "stat-daily-average": "Daily avg.",
    "stat-active-days": "Active days",
    "stat-daily-average-title":
      "Activities per active day in the selected period",
    "overview-top-articles": "Most active articles",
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
    "trend-caption-day": "Activities by day · click to inspect",
    "trend-caption-week": "Activities by week · click to inspect",
    "trend-caption-month": "Activities by month · click to inspect",
    "trend-empty": "No activity in this period",
    "trend-dialog-title": "Activity trend",
    "trend-dialog-note":
      "Click a bar to inspect its activity. Empty periods are included.",
    "trend-unit-day": "Day",
    "trend-unit-week": "Week",
    "trend-unit-month": "Month",
    "trend-bar-aria": "{ $start } to { $end }: { $count } activities",
    "hero-kicker": "RESEARCH ACTIVITY",
    "hero-metric-label": "RECORDED ACTIVITIES",
    "hero-across-prefix": "Across",
    "hero-across-suffix": "distinct articles",
    "hero-note":
      "A record of interaction, annotation and thought. Activity is not a measure of reading time.",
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
    "breakdown-caption-collections":
      "Collection totals may overlap. Membership is read from Zotero when this dashboard refreshes.",
    "collections-all": "All collections",
    "collections-empty":
      "No collection activity in this period. Try another range or filter.",
    "collections-show-top": "Show top 8",
    "collections-show-all": "Show all { $count }",
    "collections-row-aria":
      "{ $path }: { $activities }, { $articles }. View activities",
    "collections-drill-aria": "Explore subcollections of { $path }",
    "collections-drill-title": "Explore subcollections",
    "collections-breadcrumbs-label": "Collection hierarchy",
    "collections-explanation":
      "Current article membership, including subcollections. Activities in multiple branches count in each branch. Open a row for activity; use › to explore subcollections.",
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
    "activity-subtitle": "Your research, one step at a time.",
    "activity-sort-label": "Sort activity",
    "activity-sort-recent": "Newest first",
    "activity-sort-oldest": "Oldest first",
    "activity-export-csv": "Export CSV",
    "activity-send-flomo": "Send to Flomo",
    "activity-previous": "Previous",
    "activity-next": "Next",
    "activity-summary": "{ $activities } · { $articles }",
    "activity-empty-title": "Nothing here just yet.",
    "activity-empty-hint": "Try a different period or clear your filters.",
    "activity-page-range": "{ $from }–{ $to } of { $total }",
    "activity-page-empty": "0 activities",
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
    "milestone-view-related": "View related activities →",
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
  };
  const ZH = {
    "window-title": "ZoTracer · 研究面板",
    "sidebar-tagline": "你的研究，一目了然",
    "sidebar-nav-label": "主导航",
    "sidebar-expand": "展开侧栏",
    "sidebar-collapse": "收起侧栏",
    "nav-caption-workspace": "工作区",
    "nav-caption-discovery": "发现",
    "nav-caption-account": "账户",
    "nav-overview": "研究概览",
    "nav-activity": "活动记录",
    "nav-rankings": "文献排行",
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
    "view-overview-title": "研究概览",
    "view-overview-subtitle": "换个视角，看看你想法背后的工作。",
    "view-activity-title": "活动记录",
    "view-activity-subtitle": "回顾一路走来的文献、批注与思考。",
    "view-rankings-title": "文献排行",
    "view-rankings-subtitle": "你反复回到的文献、作者与期刊。",
    "view-milestones-title": "个人里程碑",
    "view-milestones-subtitle": "始于微小，渐成日常。",
    "view-subscriptions-title": "文献订阅",
    "view-subscriptions-subtitle": "追踪新成果，探索当前问题之外的想法。",
    "view-settings-title": "偏好设置",
    "view-settings-subtitle": "外观、语言、更新与本地数据。",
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
    "focus-milestone": "里程碑：{ $label }",
    "stat-7-days": "7 天",
    "stat-30-days": "30 天",
    "stat-daily-average": "日均",
    "stat-active-days": "活跃天数",
    "stat-daily-average-title": "所选时间段内每个活跃日的活动数",
    "overview-top-articles": "最活跃的文献",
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
    "trend-caption-day": "按日活动 · 点击查看",
    "trend-caption-week": "按周活动 · 点击查看",
    "trend-caption-month": "按月活动 · 点击查看",
    "trend-empty": "本时间段没有活动",
    "trend-dialog-title": "活动趋势",
    "trend-dialog-note": "点击柱形查看该时间段的活动。空白时间段也会显示。",
    "trend-unit-day": "日",
    "trend-unit-week": "周",
    "trend-unit-month": "月",
    "trend-bar-aria": "{ $start } 至 { $end }：{ $count } 项活动",
    "hero-kicker": "研究活动",
    "hero-metric-label": "记录的活动",
    "hero-across-prefix": "涉及",
    "hero-across-suffix": "篇不同文献",
    "hero-note": "这里记录的是交互、批注与思考，活动数并不等于阅读时长。",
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
    "breakdown-caption-collections":
      "收藏夹合计可能重叠。归属关系在面板刷新时从 Zotero 读取。",
    "collections-all": "全部收藏夹",
    "collections-empty": "本时间段没有收藏夹活动。试试其他范围或筛选条件。",
    "collections-show-top": "显示前 8 项",
    "collections-show-all": "显示全部 { $count } 项",
    "collections-row-aria":
      "{ $path }：{ $activities }，{ $articles }。查看活动",
    "collections-drill-aria": "浏览 { $path } 的子收藏夹",
    "collections-drill-title": "浏览子收藏夹",
    "collections-breadcrumbs-label": "收藏夹层级",
    "collections-explanation":
      "当前文献归属（含子收藏夹）。跨多个分支的活动会在各分支分别计数。点击行查看活动；点击 › 浏览子收藏夹。",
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
    "activity-subtitle": "你的研究，一步一步来。",
    "activity-sort-label": "活动排序",
    "activity-sort-recent": "最新优先",
    "activity-sort-oldest": "最早优先",
    "activity-export-csv": "导出 CSV",
    "activity-send-flomo": "发送到 Flomo",
    "activity-previous": "上一页",
    "activity-next": "下一页",
    "activity-summary": "{ $activities } · { $articles }",
    "activity-empty-title": "这里还什么都没有。",
    "activity-empty-hint": "换个时间段，或清除筛选条件。",
    "activity-page-range": "第 { $from }–{ $to } 项，共 { $total } 项",
    "activity-page-empty": "0 项活动",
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
    "milestone-view-related": "查看相关活动 →",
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
