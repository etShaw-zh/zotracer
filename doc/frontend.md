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

`scripts/build-dashboard.mjs` keeps `DASHBOARD_ENTRIES`, the window load order:

- `{ script }`: classic files under `addon/content/`. Neighbouring entries are concatenated into one IIFE per contiguous run, so they keep the shared top-level scope.
- `{ module }`: converted ES modules under `src/dashboard/`, imported at that position in the sequence.
- `{ module, attach: true }`: a generated shim imports the module and the controller and calls `api.attach(controller, globalThis.Zotero, globalThis.window)` at the same point, so mounting order does not change.
- `{ module, install: true }`: a generated shim calls the module's `install(controller)` export; `{ start: true }` registers the controller's window load hook last.

`DASHBOARD_SCRIPTS` and `DASHBOARD_MODULES` are derived from that list; the build strips the classic files and ships only the bundle. The generated legacy runs start with `const module = undefined;` so each UMD wrapper takes its browser branch even though esbuild recognises the CommonJS syntax. The bundle test checks the manifest matches the files on disk, that the window only loads the bundle, the sequence, and that the bundle executes in a stub window.

### Converting a module

1. Move the file to `src/dashboard/<name>.mjs` and replace the UMD wrapper with named exports plus a default API object.
2. Remove the self-attach call; add `{ module: "src/dashboard/<name>.mjs", attach: true }` at the file's original position in `DASHBOARD_ENTRIES` when it mounts on load.
3. Keep `globalThis` reads only for dependencies that are still classic; converted modules publish their API on `globalThis` while classic consumers remain.
4. Update the tests that imported the file (the suite uses dynamic `import()` from CommonJS tests) and delete the old file.

Current split: `l10n` and `model` are still classic; everything else, including the controller and interactions, is an ES module.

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
