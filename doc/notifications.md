# Research updates

Click ZoTracer in the upper-right corner of Zotero and open **Updates** in the sidebar. Click a **Review** reminder to open the paper directly in Zotero. Literature Radar digests, monthly and annual reports and badge unlocks open in the dashboard.

## Goals and non-goals

The design has four goals:

- make the dashboard discoverable from the Zotero window;
- give each message one clear destination, not just "open the dashboard";
- keep the feature local and quiet by default;
- keep generation idempotent, so a restart or a second window cannot duplicate an issue.

Non-goals: OS notifications, a public feed, leaderboards, AI-generated messages, and automatically opening a share dialog from a notification.

## Surfaces

| Surface               | Purpose                                                                 |
| --------------------- | ----------------------------------------------------------------------- |
| Title-bar status icon | Shows the current metric, the unread state, and opens the updates panel |
| Updates panel         | Headline stats and heatmap first, then a guided message list            |
| Dashboard             | Literature Radar, Milestones and Settings                               |
| Settings → Status bar | Title-bar controls and notification preferences                         |

The status icon is drawn as a 16px brand mark. The unread indicator sits on that mark, not on the far edge of the whole pill.

## Message model

There are five message kinds.

| Kind                      | Trigger                                       | Frequency                   | Default | Primary action           |
| ------------------------- | --------------------------------------------- | --------------------------- | ------- | ------------------------ |
| `badge`                   | A milestone tier is reached                   | Once per badge tier         | On      | Open Milestones          |
| `report` (`month`/`year`) | A completed month or year has activity        | Once per period             | Both on | Open that month or year  |
| `radar`                   | A scheduled digest has recommendations        | Once per scheduled date     | Manual  | Open that daily digest   |
| `rediscover`              | An old annotation or note is worth revisiting | At most one every four days | On      | Open the paper in Zotero |
| `system`                  | Update, storage or one-time introduction      | Rare                        | On      | Open Settings            |

All messages appear inside ZoTracer. Monthly and annual reports have separate switches in **Settings → Status bar**. Choose when to scan feeds and whether to receive digest alerts under **Literature Radar → Schedule**.

## Read state and the dot

- A message is unread until it is opened or **Mark all read** is used.
- Opening the dashboard by itself does not mark anything read.
- One unread message shows a small dot; more than one shows a count badge, capped at `9+`. The accessible label always contains the exact number.
- All unread kinds raise the dot, including research reviews and the one-time introduction.
- A gold star beside **Milestones** indicates unread monthly or annual reports, including those outside the current inbox page. Opening a personal report marks that issue read. Viewing the badge gallery, a group report or a different period leaves the issue unread.
- Opening a row marks it read before navigating. A failed read update is logged and does not prevent navigation.
- A research-review row also offers a hover/focus **Not interested** action. It records the article in `rediscover_dismissals`, marks the current message read, and hides every dismissed article from the inbox while preventing it from being offered again.
- Multiple Zotero windows refresh from the same revision preference; a second window sees the same read state on its next refresh.

## Generation

All generation is idempotent and uses stable IDs:

```text
badge:<badge-id>:<tier>
report:month:<YYYY-MM>
report:year:<YYYY>
radar:daily-<YYYY-MM-DD>
rediscover:<article-key>:<period>
system:updates-intro
```

Literature Radar has its own optional schedule. For other updates, ZoTracer checks at startup, after each batch of recorded activity and hourly while Zotero stays open. It checks full-history badge progress at most once every ten minutes.

1. Check badge progress when due.
2. Check the previous complete year, then the previous complete month.
3. Look for a research review.
4. Check the one-time introduction.

### Badge events

Badges are calculated from the same all-time data as Milestones. The first run records the current tiers as a baseline and does not notify historical unlocks. A later tier increase inserts one message. If an import or history recovery unlocks several badges at once, a single message gives the number of badges that advanced. Each badge counts once even if it skipped several levels.

### Periodic reports

The scheduler checks the personal library for activity during the previous complete local calendar month and year. It skips empty periods. Switching a review on also checks the last completed period. A stable ID prevents repeat messages, even after a restart.

The notification shows the number of visible activities when it was generated. A later import can change the rebuilt report. A year with only eligible bibliographic edits receives a library curation reminder even when its visible activity count is zero. Opening an annual notification takes you to the year in review. A monthly notification opens that month. A period with only library changes has a summary. **Milestones → Past recaps** rebuilds [earlier reports](dashboard.md#periodic-reports) from local activity, so they remain available after a message expires or if notifications are off.

ZoTracer no longer schedules weekly reports and ignores the old `updates.weeklyReview` preference. The inbox filters existing `report:week:` rows before applying its limit, counting unread messages or checking the daily delivery allowance. This change requires no database migration.

### Literature Radar

[Literature Radar](dashboard.md#literature-radar) defaults to a daily scan at 08:30 local time on new installations. Scheduling starts after the first successful scan or when you save Radar settings. Choose **Generate digest** to update today's report without sending an alert or canceling that date’s scheduled scan. A missed schedule catches up once for the most recent eligible local date.

Each scheduled report with recommendations gets one unread alert by default, even if the usual daily allowance for other updates is full. In confirmation mode, the alert reflects local matches. Open the issue and choose **Preview AI digest** to review the data before sending. For a scheduled AI digest, authorize **Automatic AI recommendations** in **Schedule**. This approval also covers on-demand scans.

The alert contains only the report ID and the number of recommendations. Opening it selects that date in **Daily reports**. Opening a report in the dashboard also marks its alert read. Scanning again on the same date updates the report and the count on any existing alert, keeping its read state. Deleting a report also removes its alert. Removing an old read alert during inbox cleanup leaves the report available in the dashboard.

With digest alerts off, scheduled reports with picks still appear as unread in the date list. Open the report to clear its indicator. Manual reports and empty scans start as read.

### Research review

ZoTracer groups personal annotations and notes by article. It skips articles active in the last 30 days, recent suggestions, dismissed articles and excluded or removed material. The ranking considers comments, the number of distinct annotations and notes, days with activity and recency. An optional preference gives priority to articles that share tags with recent reading.

Click a **Review** reminder to open the paper in Zotero. The built-in reader jumps to the annotation behind the excerpt when available. External PDF readers may only jump to the page. For older reminders without an annotation key, ZoTracer looks for a unique match on that paper. If there is no match, ZoTracer opens the preferred attachment or selects the library item when there is no attachment. If the paper is gone, the reminder shows an error.

## Deep-link contract

| Message      | Destination                                        |
| ------------ | -------------------------------------------------- |
| `report`     | `view=reports`, `reportKind`, `reportAnchor`       |
| `radar`      | `view=insights`, `radarRun=daily-YYYY-MM-DD`       |
| `badge`      | `view=milestones`                                  |
| `rediscover` | Zotero item or annotation, bypassing the dashboard |
| `system`     | `view=settings`, `settingsTab=status`              |

For dashboard destinations, a new window receives every parameter in its URL. If the dashboard is already open, the same request goes through the window bridge `ZoTracerDashboardView` instead of opening a second window. Report anchors are local `YYYY-MM-DD` dates. Both routes interpret an older `reportKind=week` link as the month containing its anchor date.

## Storage

A single additive feature migration creates:

```sql
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  period_start TEXT,
  period_end TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX notifications_unread ON notifications(read_at, created_at DESC);
```

The payload stores a short summary and the fields needed to open the destination. Review reminders include the title, excerpt, reason, `libraryID`, `articleKey` and, when available, `annotationKey`.

Dismissed articles live in a separate `rediscover_dismissals` table, so the exclusion outlives the retention pruning below.

### Retention

- Read report notifications expire after two years.
- Other read updates expire after 90 days.
- Unread updates never expire.
- The inbox requests up to 50 messages. **Past recaps** has no message limit.

## Settings

Preferences live in the dashboard's **Settings → Status bar** category, separated from General so the controls have room and a clear place.

**Status bar**

- show/hide the pill;
- primary metric;
- secondary metric, including None.

**Messages**

**Badge alerts** and **Review reminder** are on by default.

**Report reminders**

Monthly and annual reviews are enabled by default. Turning one off stops future reminders for that period and leaves the reports available in the dashboard.

Each switch uses the standard settings row with a visible label; labels are translated into all eight dashboard locales. **Mark all read** stays in the title-bar inbox, not in Settings. Changes apply immediately to open windows.

## Privacy

Notifications stay in the plugin’s SQLite database. Delivery needs no OS notification permission or network request. Literature Radar asks for approval before sharing a research profile, candidate titles and journals, shortlisted abstract excerpts and related library titles with a model. [Radar privacy settings](dashboard.md#scheduling-and-privacy) control that choice independently of inbox alerts.

## Edge cases

- New install: no badge flood; only a one-time introduction, a review when available, and reports after a complete period.
- History import or recovery: baseline the tiers and use one batch badge summary.
- Empty months and years produce no reminder. A successful Radar scan with no recommendations creates a read report without an alert.
- Restarts and multiple windows: stable IDs deduplicate; the revision preference keeps read state in sync.
- Time zones and DST: local calendar boundaries, never fixed 7×24h offsets.
- Old or unknown payloads/kinds: ignored rather than breaking the panel.
- Zotero 10 query validation: `DBConnection` rejects unbound `LIKE` patterns, so summary queries use `instr(lower(...))`; a regression test guards this.
- Stale development builds: use the isolated dev profile described in `doc/dashboard.md`; otherwise an installed add-on can mask the working tree.

## Current status and open questions

Implemented and tested:

- local store, read state, archive retention and deduplication;
- Literature Radar, badge, periodic report, research review and introduction messages;
- dot/count, panel, mark-all, multi-window revision refresh;
- per-kind deep links and exact report periods;
- Settings → Status bar with visible labels and eight locales.

Validated with 563 Node tests and a production build, plus a clean-profile Zotero run where the annual report was generated and the red dot was visible. Click-through navigation is covered by tests but has not yet been exercised with a real mouse in this environment.

Open design questions:

- Whether **Messages / Notifications** should eventually mean delivery channels rather than event vs periodic content.
- Whether research reviews should stay unread (current) or return to a quieter read-at-creation state.
- Whether a notification should offer **Share** directly instead of opening the existing report or badge share surface.
