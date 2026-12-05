/* global module, Localization */
// Dashboard localization. Fluent messages are used when available; the embedded
// en-US table keeps the dashboard readable when Fluent is unavailable (tests,
// or a locale file that failed to load).
(function (root, factory) {
  const api = factory(root);
  // Exposed as a global for the dashboard scripts and as a module for Node tests.
  root.ZoTracerL10n = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const NAMESPACE = "zotracer";
  const RESOURCE = NAMESPACE + "-dashboard.ftl";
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
    "sidebar-local-status": "Stored on this device",
    "sidebar-star": "Star",
    "sidebar-github-unavailable":
      "Open ZoTracer on GitHub. Star count unavailable.",
    "sidebar-github-stars": "Open ZoTracer on GitHub. { $count } stars.",
    "sidebar-github-stars-cached":
      "Open ZoTracer on GitHub. { $count } stars (cached).",
    "eyebrow-workspace": "YOUR RESEARCH WORKSPACE",
    "eyebrow-discovery": "DISCOVERY",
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
    "filter-type-reading": "Reading signals",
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
    "category-reading": "Reading signals",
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
    "milestones-heading": "A practice worth noticing.",
    "milestones-intro":
      "Personal milestones from your all-time recorded activity.",
    "milestones-badges-earned": "badges earned",
    "milestones-none-earned": "0 badges earned",
    "milestones-footnote":
      "Kept on this device. A reflection of your practice, never a competition.",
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
  };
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
    const value = format(id, args);
    if (value) return value;
    const fallback = FALLBACK[id];
    return fallback === undefined ? id : interpolate(fallback, args);
  }
  let cachedLocale = null;
  function locale() {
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
  function applyAttributes(scope) {
    const doc = scope || root.document;
    if (!doc || !doc.querySelectorAll) return;
    for (const [attribute, property] of ATTRIBUTES) {
      for (const element of doc.querySelectorAll("[" + attribute + "]")) {
        const value = t(element.getAttribute(attribute));
        if (property === "title") element.title = value;
        else element.setAttribute(property, value);
      }
    }
  }
  return { t, locale, applyAttributes, fallback: FALLBACK };
});
