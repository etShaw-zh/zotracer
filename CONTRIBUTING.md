# Contributing

## Commit messages

Use Conventional Commits, consistent with this repository's existing history:

```text
<type>[(scope)][!]: <summary> [(#number)]

<optional body>

<optional footer>
```

### Subject

- Write the subject in English, using the imperative form: `add`, `fix`, `remove`, `bump`.
- Keep it specific and preferably within 72 characters. Do not end it with a period.
- Describe the final change or resulting behavior. Avoid subjects such as `update code` or `fix bug`.
- Use a scope when it helps identify the affected area, for example `db`, `activity`, `ui`, `deps`, or `deps-dev`. A scope is optional.
- Add `(#number)` only when the commit is actually associated with that issue or PR. Never invent a number or treat an issue as a PR.

### Types

| Type       | Use                                                                       |
| ---------- | ------------------------------------------------------------------------- |
| `feat`     | A new user-facing capability                                              |
| `fix`      | Incorrect behavior, data loss, unnecessary data growth, or another defect |
| `perf`     | A performance improvement without changing intended behavior              |
| `refactor` | Restructuring without changing intended behavior                          |
| `docs`     | Documentation or contributor instructions                                 |
| `test`     | Tests and test fixtures                                                   |
| `build`    | Build configuration and tooling                                           |
| `ci`       | CI and release workflow configuration                                     |
| `chore`    | Maintenance, including dependency updates                                 |
| `revert`   | Reverting an earlier change                                               |

Choose the type for the main purpose of the commit. Tests, documentation and necessary CI changes can accompany the implementation they verify; they do not need separate commits merely because their file types differ.

Examples:

```text
fix(db): close database connections before shutdown
perf(db): reuse repeated metadata during legacy migration
refactor(activity): resolve item ancestry without shared state
docs: define commit message conventions
chore: support Zotero 10
chore(deps): bump zotero-plugin-toolkit from 5.0.0 to 6.0.0 (#158)
chore(deps-dev): bump typescript-eslint from 8.30.1 to 8.32.0 (#95)
```

### Body and footers

A small, obvious change may have only a subject. For a substantial change, use an English body that explains:

1. The concrete problem or trigger.
2. The resulting behavior and any design tradeoff needed to understand it.
3. Verification actually performed and any remaining limitation.
4. Migration, backup, compatibility or runtime requirements, when applicable.

Describe the final implementation, not the conversation or abandoned attempts. Keep unrelated work out of the commit.

Use `Fixes #number` only when the commit fully resolves that issue and closing it is intended. Use `Refs #number` for a related issue that should remain open. Reserve `!` and a `BREAKING CHANGE:` footer for an intentional incompatible change to a supported contract; an internal schema change with supported automatic migration is not automatically a breaking change. Document downgrade limitations in the body when relevant.

Example body:

```text
fix(db): reduce redundant activity storage and startup overhead

Repeated object snapshots inflated the activity database, and first-start
migration repeatedly synchronized the same entities.

Normalize current entities and relationships, deduplicate operation text,
and migrate legacy activities after a verified SQLite backup. Reuse metadata
within migration batches and synchronize tracked items after the UI is ready.

Validation: 46 tests pass; plugin build and targeted ESLint checks pass.
Existing TypeScript errors remain, with no new diagnostics. Live migration
performance still requires validation against a real Zotero history.
```

## Before committing

- Review the staged diff and include only the intended changes.
- Run checks appropriate to the change. For database changes, run `npm test` and `npm run build`; the tests require Node.js 24 or newer.
- Report existing failures accurately. Do not claim a check passed when only a baseline comparison or a narrower check passed.
- Exclude build outputs, local configuration, credentials and generated files unless the repository intentionally tracks them. In particular, do not add an untracked generated `typings/i10n.d.ts` merely because a build created it.
- Keep internal agent planning documents such as `docs/superpowers/plans/` local; do not commit them. The `docs/superpowers/` directory is ignored.
- Creating a local commit does not imply permission to push or publish it.

## Dashboard frontend

The dashboard stylesheet is split by view under `src/styles/`. `src/styles/dashboard.css` is the only entry: it imports the fragments in cascade order, and the esbuild build bundles them into `content/dashboard.css` inside the XPI. Edit the fragments and add any new fragment to the import list; a test checks that every fragment is imported and that the entry stays in sync. The bundled stylesheet is generated, not committed.

The dashboard scripts are bundled: `addon/content/activityLog.xhtml` loads only `content/dashboard.bundle.js`, which the build hook in `zotero-plugin.config.ts` produces from `scripts/build-dashboard.mjs`. The remaining classic scripts are listed in `DASHBOARD_SCRIPTS` and concatenated in load order; edit them under `addon/content/` and keep the list in order. Converted ES modules live under `src/dashboard/`, are listed in `DASHBOARD_MODULES`, are imported before the classic scripts, and must also publish their API on `globalThis` for the scripts that still expect it. The build strips the individual classic scripts from the package and the module sources are outside it. See [doc/frontend.md](doc/frontend.md) for the bundle, style and data-flow details.

## Adding a milestone badge

To add a new milestone badge consistently across artwork, calculation logic, localization, and tests, follow the checklist in [doc/dashboard.md](doc/dashboard.md#adding-a-badge).
