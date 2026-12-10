# Dashboard frontend

The research dashboard is a separate Chrome window (`addon/content/activityLog.xhtml`). Its scripts run outside the plugin's TypeScript bundle, so it has its own build step; this page describes the current split and the migration path.

## Bundles

`addon/content/activityLog.xhtml` loads two generated assets:

| Asset                         | Built from                                 | Build step                                       |
| ----------------------------- | ------------------------------------------ | ------------------------------------------------ |
| `content/dashboard.bundle.js` | `scripts/build-dashboard.mjs`              | `build:bundle` hook in `zotero-plugin.config.ts` |
| `content/dashboard.css`       | `src/styles/dashboard.css` and its imports | esbuild entry in `build.esbuildOptions`          |

The build strips the individual dashboard scripts from the packaged plugin, so only the bundle ships. Editing a dashboard source under `addon/` triggers a full rebuild under `zotero-plugin serve`; editing an ESM module under `src/dashboard/` or a style fragment under `src/styles/` does the same.

## Script sources

`scripts/build-dashboard.mjs` keeps two ordered lists:

- `DASHBOARD_SCRIPTS`: classic scripts under `addon/content/`, concatenated in window load order inside one IIFE. They share top-level scope, so a later script can still resolve an earlier `const`.
- `DASHBOARD_MODULES`: converted ES modules under `src/dashboard/`, imported before the classic scripts. Each module must also publish its API on `globalThis` while classic consumers remain.

The generated legacy section starts with `const module = undefined;` so each UMD wrapper takes its browser branch even though esbuild recognises the CommonJS syntax. The bundle test (`tests/dashboard-bundle.test.cjs`) checks that the manifest matches the files on disk, that the window only loads the bundle, that load order is preserved, and that the bundle executes in a stub window with the expected globals.

### Converting a module

1. Move the file to `src/dashboard/<name>.mjs` and replace the UMD wrapper with named exports.
2. Keep `globalThis.ZoTracer<Name> = api;` until every classic consumer has moved.
3. Remove the file from `DASHBOARD_SCRIPTS`, add it to `DASHBOARD_MODULES`, and delete the old file.
4. Update the tests that imported it (the suite uses dynamic `import()` from CommonJS tests).
5. Modules that attach to the controller at load time cannot move yet: they need the legacy activity controller to exist first. Pure modules and modules that only publish a global move first.

## Styles

`src/styles/dashboard.css` is the only entry and imports the fragments in cascade order: `base`, `workspace`, `overlays`, `calendar`, `collections`, `navigation`, `filters`, `overview`, `settings`, `activity`, `discovery`, `insight`, `onboarding`. Add new fragments to the entry; a test checks that every fragment is imported. The generated stylesheet is not committed.

## Data flow

The window loads a bounded activity window, not the whole history:

- `getDashboardActivitiesPage({ from, to, limit, offset })` applies visibility and timestamp bounds in SQL; `countActivities` returns the exact total.
- The window starts at the earlier of the selected period, the ranking period, and 190 days ago (the heatmap span). Navigating before it refetches.
- Milestones need all-time evidence; that view loads the full timeline once. Share cards, reports and their period milestones call `ensureAllActivities()` first.
- `getDashboardSummary({ from, to })` returns totals, category counts, distinct articles and active days, plus daily buckets and the earliest/latest timestamp, without transferring rows. Telemetry uses the all-time summary so its buckets stay correct while a window is loaded.

Type, tag, colour and free-text filters still run in the browser over the loaded window; moving them into SQL also requires moving the grouped activity pagination, which remains a follow-up.

## Related

- [Database migrations and recovery](database.md)
- [Dashboard rules](dashboard.md)
