# Contributing

## Local development

Use Node.js 24 or newer. Run `npm ci`, then copy [.env.example](.env.example) to `.env` and set the paths for your Zotero development profile. Run `npm start` to launch Zotero, `npm test` to run the tests, and `npm run build` to package the plugin.

To try AI features in Zotero, set `AI_TEST_ENDPOINT`, `AI_TEST_MODEL`, and `AI_TEST_API_KEY` in `.env`. Insights and annotation titles share these settings. With this configuration, changes saved in the AI panel apply only to the current development session. Restart `npm start` to reload `.env`.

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

## Releases

The release workflow (`.github/workflows/release.yml`) publishes a tagged build, but it does not write user-facing release notes. Before tagging:

1. Add the current version at the top of `RELEASE_NOTES` in `src/dashboard/release-notes.mjs` with at most five concise, user-facing points. Keep older versions below it.
2. Bump `version` in `package.json` and `package-lock.json`.
3. Run `npm test` and `npm run build`. The release-notes test fails when the package version is missing from the notes or is not the first entry.
4. Commit the version bump and notes together as `chore(release): bump version to X.Y.Z`.
5. Tag the release as `vX.Y.Z`, push `main` and the tag, then verify the one-time update notice and the version history dialog from an upgrade.

The notes are bundled with the plugin, so they remain available offline. Do not rely on the GitHub release body for the in-app notice.

## Community resources and issues

You can browse reviewed journal feeds, connectors and skills, search journals and find community tasks on the [community resources page](https://zotracer.xiaojianjun.cn/resources.html) (Chinese: [社区资源](https://zotracer.xiaojianjun.cn/resources-zh.html)) without installing the plugin. The page only reads this build's public catalog and task snapshot; searches stay in your browser.

Most contributions need no development environment:

- **Recommend a journal:** open the [journal request form](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal-request.yml) and provide the journal title; ISSN is optional.
- **Submit a feed:** open the [feed form](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal.yml) with journal title, homepage, public feed URL and content scope.
- **Report a problem or recommend a tool:** use the [problem form](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-problem.yml) or the [tool form](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-tool.yml).

Maintainers and template developers can follow the [registry contribution guide](registry/CONTRIBUTING.md) for review steps, task replies, classification-only pull requests, discovery templates and declarative adapter templates. Do not include secret links, credentials, private library contents or local configuration in public issues.

## Product direction

The [product design](doc/product-design-zhCN.md) and [phased development plan](doc/development-plan-zhCN.md) describe the proposed journal feed directory, MCP connector management, and academic skill sync. Both documents are in Simplified Chinese and distinguish planned features from the current development baseline.

## Dashboard frontend

The dashboard stylesheet is split by view under `src/styles/`. `src/styles/dashboard.css` is the only entry: it imports the fragments in cascade order, and the esbuild build bundles them into `content/dashboard.css` inside the XPI. Edit the fragments and add any new fragment to the import list; a test checks that every fragment is imported and that the entry stays in sync. The bundled stylesheet is generated, not committed.

The dashboard is one bundle: `addon/content/activityLog.xhtml` loads only `content/dashboard.bundle.js`, which the build hook in `zotero-plugin.config.ts` produces from `scripts/build-dashboard.mjs`. Every dashboard source is an ES module under `src/dashboard/`; `DASHBOARD_ENTRIES` is the window order, and generated shims call `attach`/`install`/`start` where a module needs the controller to exist first. Add a new view to that list and export its `attach`, without adding new `globalThis` shims. See [doc/frontend.md](doc/frontend.md) for the bundle, style and data-flow details.

## Adding a milestone badge

To add a new milestone badge consistently across artwork, calculation logic, localization, and tests, follow the checklist in [doc/dashboard.md](doc/dashboard.md#adding-a-badge).
