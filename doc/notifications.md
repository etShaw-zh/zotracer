# Research updates

ZoTracer's dashboard is useful when it is opened, but a static reports page gives no reason to return. Research updates are a small, local inbox of meaningful events behind the title-bar status icon. They turn periodic reports into issues, badge unlocks into moments, and rediscovery into a gentle prompt without turning the plugin into a notification feed.

## Scope

Ships:

- a local notification store with read state, two-year report archive and deduplication;
- an unread dot and an updates inbox in the status-widget panel;
- badge-unlock notifications, including background calculation at startup;
- weekly, monthly and annual report issues with exact period deep links;
- quiet research-review messages for old annotations and notes;
- settings for badges, weekly/monthly/annual reports and research reviews.

Not implemented: OS notifications, a public feed, leaderboards, AI-generated messages, and share-dialog auto-open from a notification (reports and badges open their existing share surfaces).

## Message model

| Kind         | Trigger                                       | Frequency            | Dot             | Primary action          |
| ------------ | --------------------------------------------- | -------------------- | --------------- | ----------------------- |
| `badge`      | A milestone tier is reached                   | Once per badge tier  | Yes             | Open badge / share      |
| `report`     | A complete week ends and has activity         | At most one per week | Yes when unread | Open the issue / share  |
| `rediscover` | A note or annotation is old enough to revisit | At most one per week | No              | Continue reading / next |
| `system`     | Update, storage, or settings notice           | Rare                 | No              | Open details            |

All unread messages raise the dot; opening one or choosing **Mark all read** clears it. Opening the dashboard does not mark anything read; opening an item or choosing **Mark all read** does.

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

`id` is the stable deduplication key:

- `badge:<badge-id>:<tier>`
- `report:week:<ISO-year>-W<ISO-week>`
- `rediscover:<article-key>:<bucket>`
- `system:<event>`

`payload_json` is small and display-only (badge id/tier, period label, article key). Full reports and share cards are rendered from the activity database on demand, not stored as message bodies. Read notifications older than 90 days are pruned; at most 50 messages are kept.

## Badge events

- Compute milestones from the same all-time data as the Milestones view.
- On the first run after this feature ships, record the current tiers as a baseline and do not notify historical unlocks.
- When a tier rises, insert `badge:<id>:<tier>` once. If one batch (an import or history recovery) unlocks several badges, insert one summary message keyed by the batch instead of one per badge.
- The badge message links to the badge and offers **Share badge**.

## Weekly report issues

- A week is Monday 00:00 through Sunday 23:59 in the local time zone.
- On startup and after activity synchronisation, check the previous complete week. Create `report:week:<period>` only when that week has activity; never notify an empty week.
- The message carries the period label and a small snapshot (activity count, active days, top category). The dashboard renders the full issue with the existing report model.
- Opening the issue marks it read. The issue footer offers **Share this week** using the existing share-card pipeline.
- The weekly review is opt-in in Phase 1. When off, no weekly message is created; existing issues stay readable.

## Monthly, annual and review updates

- The previous complete calendar month becomes `report:month:YYYY-MM`; the previous year becomes `report:year:YYYY`. The annual review is enabled by default and uses the existing year report and share card.
- Report notifications carry their period so clicking one opens Reports with that exact week, month or year selected.
- A research review is created at most once a week from an annotation or note at least 90 days old, skipping recently surfaced articles. It is unread like other updates and opens the source item directly.
- Read reports are retained for two years; other read updates expire after 90 days.

## Status widget

The existing status mark gets three stable states:

1. normal;
2. a small unread dot; with more than one unread it becomes a count badge (capped at `9+`), also exposed through the accessible label;
3. a short-lived celebration treatment after a badge unlock.

The left-click panel keeps the current digest and adds an **Updates** section above it:

```text
Updates                              2 unread   Mark all read
[badge] Reading · Gold               2m ago    View · Share
[report] Week 49 · 1,284 activities  Mon       Open issue
[rediscover] A note from March       Earlier   Continue
Open dashboard
```

- Empty state explains that updates appear after the first full week.
- The right-click menu gains **Updates**, **Mark all read**, and **Notification settings**.
- The panel is rendered from the local store; opening it does not mark messages read.

## Settings

Preferences under the dashboard's **Settings → Status bar** category:

- Badge updates: on by default.
- Weekly review: off by default in Phase 1.
- Mark all read.

No API keys, activity text, or article titles leave the device; updates are generated locally. Share actions remain explicit.

## Localization

All message templates ship in the eight existing dashboard locales: title, one-line summary, relative time, actions, empty state, and settings labels. Badge and category names reuse existing translations.

## Edge cases

- New install: no messages until the first badge unlock or a complete week with activity.
- History recovery/import: suppress the badge flood with a baseline and one batch summary.
- Empty weeks: no issue and no dot.
- Multiple Zotero windows: read state is refreshed through the existing notification/subscription path.
- Version updates: notification rows survive; unknown kinds/payloads are ignored rather than breaking the panel.
- Time zones and DST: week boundaries use local calendar dates, not fixed 7×24h offsets.

## Implementation phases

1. Notification table, repository, database-manager methods, tests.
2. Status-widget unread dot, updates panel, mark-read actions, prefs.
3. Badge event generation and batch suppression, including background calculation.
4. Weekly/monthly/annual issues, exact report deep links, archive retention.
5. Research-review selection and direct item opening.
6. Localization, settings, documentation, and end-to-end checks.
