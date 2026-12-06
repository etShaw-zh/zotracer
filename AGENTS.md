# Repository instructions

## Commits

Follow the commit message conventions in [CONTRIBUTING.md](CONTRIBUTING.md).

Use an English Conventional Commit subject, with an optional scope and a real issue/PR reference when applicable. For substantial changes, describe the problem, final behavior, verification and relevant migration/compatibility implications in the body. Keep unrelated or generated files out of the staged diff.

## Verification

Database tests use `node:sqlite`; use Node.js 24 or newer. Run `npm test` and `npm run build` for database changes. Distinguish existing TypeScript failures from new diagnostics and do not describe a failing full check as passing.

## Milestones

When adding or modifying milestone badges, follow the four-part checklist (256×256 RGBA PNG artwork, `dashboard-model.js`, all four l10n tables, and unit tests) in [doc/dashboard.md](doc/dashboard.md#adding-a-badge).
