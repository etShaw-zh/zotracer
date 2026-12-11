# Research updates

ZoTracer's dashboard is useful when it is opened, but a static reports page gives no reason to return. Research updates are a small, local inbox of meaningful events behind the title-bar status icon. They turn periodic reports into issues, badge unlocks into moments, and rediscovery into a gentle prompt without becoming a notification feed.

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
| Dashboard             | Reports, Milestones, Rediscover and Settings                            |
| Settings → Status bar | Title-bar controls and notification preferences                         |

The status icon is drawn as a 16px brand mark. The unread indicator sits on that mark, not on the far edge of the whole pill.

## Message model

There are four message kinds.

| Kind                             | Trigger                                       | Frequency              | Default                   | Primary action              |
| -------------------------------- | --------------------------------------------- | ---------------------- | ------------------------- | --------------------------- |
| `badge`                          | A milestone tier is reached                   | Once per badge tier    | On                        | Open Milestones             |
| `report` (`week`/`month`/`year`) | A complete local period has activity          | At most one per period | Annual on; week/month off | Open Reports at that period |
| `rediscover`                     | An old annotation or note is worth revisiting | At most one per week   | On                        | Open the source item        |
| `system`                         | Update, storage or one-time introduction      | Rare                   | On                        | Open Settings               |

The settings UI groups the first two event kinds under **Messages** and the three report cadences under **Notifications**. This is a UI grouping, not a delivery channel: every item is an in-app message.

## Read state and the dot

- A message is unread until it is opened or **Mark all read** is used.
- Opening the dashboard by itself does not mark anything read.
- One unread message shows a small dot; more than one shows a count badge, capped at `9+`. The accessible label always contains the exact number.
- All unread kinds raise the dot, including research reviews and the one-time introduction.
- Opening a row marks it read before navigating. A failed read update is logged and does not prevent navigation.
- A research-review row also offers a hover/focus **Not interested** action. It records the article in `rediscover_dismissals`, marks the current message read, and hides every dismissed article from the inbox while preventing it from being offered again.
- Multiple Zotero windows refresh from the same revision preference; a second window sees the same read state on its next refresh.

## Generation

All generation is idempotent and uses stable IDs:

```text
badge:<badge-id>:<tier>
report:week:<ISO-year>-W<ISO-week>
report:month:<YYYY-MM>
report:year:<YYYY>
rediscover:<article-key>:<period>
system:updates-intro
```

Generation runs at startup in the background, and again from activity: a debounced check after each batch of written activity, plus an hourly tick that catches a period ending while Zotero stays open. The full-history badge pass is throttled to once every ten minutes; the other checks are aggregate queries.

1. one-time introduction;
2. badge calculation and badge events;
3. one research review;
4. the previous complete week, month and year reports.

### Badge events

Badges are calculated from the same all-time data as Milestones. The first run records the current tiers as a baseline and does not notify historical unlocks. A later tier increase inserts one message. If an import or history recovery unlocks several badges at once, one batch message replaces the individual flood.

### Periodic reports

- A week is Monday 00:00 through Sunday 23:59 in the local time zone; a month and a year are local calendar periods.
- Only the previous complete period is considered. Empty periods create nothing.
- The annual review is enabled by default; weekly and monthly reviews are opt-in.
- The message stores a compact snapshot. The full report and share card are rendered from the activity database on demand.
- **Reports → All reports** groups every period with activity by year. Selecting a row returns to the current-report view at that exact period. Empty periods are omitted; the archive is computed from activity data, not from the notification table.

### Research review

One old annotation or note is selected from roughly 90 to 365 days ago. Candidates are grouped by article and ranked: the reader's own comments weigh most, then how much was annotated or noted, then how many separate days they came back, with recency as a small tiebreaker. Articles already surfaced in recent reviews are skipped, and an article dismissed from the panel is never offered again. The message stores the title and a short excerpt, and opens the source item directly; if the item cannot be resolved, the dashboard's Rediscover view is the fallback.

## Deep-link contract

| Message      | Destination                                  |
| ------------ | -------------------------------------------- |
| `report`     | `view=reports`, `reportKind`, `reportAnchor` |
| `badge`      | `view=milestones`                            |
| `rediscover` | The Zotero item; fallback `view=rediscover`  |
| `system`     | `view=settings`, `settingsTab=status`        |

A new dashboard window receives every parameter in its URL. If the dashboard is already open, the same request goes through the window bridge `ZoTracerDashboardView` instead of opening a second window. Report anchors are local `YYYY-MM-DD` dates and are parsed in local time.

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

The payload is small and display-only: badge id/tier, period, article key, title and excerpt. Message bodies are never duplicated from the activity database.

Dismissed articles live in a separate `rediscover_dismissals` table, so the exclusion outlives the retention pruning below.

Retention:

- read reports: two years as a local archive;
- other read updates: 90 days;
- unread updates: never pruned;
- list queries are capped at 50; the panel shows the latest 10, while Reports → All reports exposes the full history.

## Settings

Preferences live in the dashboard's **Settings → Status bar** category, separated from General so the controls have room and a clear place.

**Status bar**

- show/hide the pill;
- primary metric;
- secondary metric, including None.

**Messages**

- Badge alerts: on by default;
- Research review: on by default.

**Notifications**

- Weekly review: off by default;
- Monthly review: off by default;
- Annual review: on by default.

Each switch uses the standard settings row with a visible label; labels are translated into all eight dashboard locales. **Mark all read** stays in the title-bar inbox, not in Settings. Changes apply immediately to open windows.

## Privacy

Everything is local in the plugin's SQLite database. No activity text, article title, badge state or notification leaves the device for this feature. Share actions remain explicit and user-initiated. There is no OS notification permission and no background network request.

## Edge cases

- New install: no badge flood; only a one-time introduction, a review when available, and reports after a complete period.
- History import or recovery: baseline the tiers and use one batch badge summary.
- Empty periods: no issue and no dot.
- Restarts and multiple windows: stable IDs deduplicate; the revision preference keeps read state in sync.
- Time zones and DST: local calendar boundaries, never fixed 7×24h offsets.
- Old or unknown payloads/kinds: ignored rather than breaking the panel.
- Zotero 10 query validation: `DBConnection` rejects unbound `LIKE` patterns, so summary queries use `instr(lower(...))`; a regression test guards this.
- Stale development builds: use the isolated dev profile described in `doc/dashboard.md`; otherwise an installed add-on can mask the working tree.

## Current status and open questions

Implemented and tested:

- local store, read state, archive retention and deduplication;
- badge, periodic report, research review and introduction messages;
- dot/count, panel, mark-all, multi-window revision refresh;
- per-kind deep links and exact report periods;
- Settings → Status bar with visible labels and eight locales.

Validated with 563 Node tests and a production build, plus a clean-profile Zotero run where the annual report was generated and the red dot was visible. Click-through navigation is covered by tests but has not yet been exercised with a real mouse in this environment.

Open design questions:

- Whether **Messages / Notifications** should eventually mean delivery channels rather than event vs periodic content.
- Whether research reviews should stay unread (current) or return to a quieter read-at-creation state.
- Whether the archive should default to months/years instead of the selected kind when it contains many weekly entries.
- Whether a notification should offer **Share** directly instead of opening the existing report or badge share surface.
