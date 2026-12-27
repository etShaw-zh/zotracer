# Repository instructions

## Commits

Follow the commit message conventions in [CONTRIBUTING.md](CONTRIBUTING.md).

Use an English Conventional Commit subject, with an optional scope and a real issue/PR reference when applicable. For substantial changes, describe the problem, final behavior, verification and relevant migration/compatibility implications in the body. Keep unrelated or generated files out of the staged diff.

## Verification

Database tests use `node:sqlite`; use Node.js 24 or newer. Run `npm test` and `npm run build` for database changes. Distinguish existing TypeScript failures from new diagnostics and do not describe a failing full check as passing.

When preparing a release, use the [pre-release usability checklist](doc/release-checklist-zhCN.md) alongside the [release steps](CONTRIBUTING.md#releases). Report automated checks, simulated layouts and live Zotero verification separately.

## Local Zotero integration tests

For `npm start` or plugin integration tests, read the local `Agent.md` in the repository root if present. It describes the development profile, shared data directory and installed plugins.

## Zotero Skill in development

When querying the running development instance, use its listening address for the Zotero Skill's `ZOTERO_LOCAL_BASE_URL`, including for `status --json`. The scaffold normally uses `http://127.0.0.1:23124`. The connector page shows the current address, and managed hooks keep the port in the development profile's `zotracer-mcp/port`. A refusal on the Skill's default port `23119` can mean the development instance is using a different port. Direct SQLite reads bypass activity recording.

For agent attribution, invoke the installed Skill with `python3 -B scripts/zotero_skill.py --agent codex /path/to/zotero.py <command>` when using Codex. Use the actual calling agent for other clients. For custom queries, `from scripts.zotero_skill import load_skill` and use `load_skill(helper_path, "codex").api_get(...)`. Direct local HTTP requests by Codex can send `X-ZoTracer-Agent: codex`. Use only the agent name, never a session ID. Keep `X-ZoTracer-Skip: 1` for requests already tracked by an MCP hook.

## Zotero SQLite queries

Zotero's `DBConnection.prototype.queryAsync` classifies statements with `sql.match(/^[^a-z]*[^ ]+/i)` and returns `undefined` unless the matched token lowercases to `select` or `pragma`. Start every `SELECT` / `PRAGMA` query at column 0 with `SELECT ` or `PRAGMA ` (no leading whitespace or newline before the keyword, and a literal space—never a newline—immediately after it). When unit-testing code that calls `Zotero.DB.queryAsync` or a custom `DBConnection.queryAsync`, enforce the same `/^[^a-z]*[^ ]+/i` check in the mock or test connection.

## Milestones

When adding or modifying milestone badges, follow the four-part checklist (256×256 RGBA PNG artwork, `dashboard-model.js`, all four l10n tables, and unit tests) in [doc/dashboard.md](doc/dashboard.md#adding-a-badge).
