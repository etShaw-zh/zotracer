# ZoTracer Telemetry Service (Cloudflare Workers + D1)

A minimal, privacy-preserving telemetry receiver that aggregates strictly allowlisted, bucketed plugin environment and database-scale metrics by ISO week into Cloudflare D1.

- **No per-user identifiers or IP logging**: reports are aggregated immediately into weekly rollup counters (`weekly_environment_rollups`, `weekly_scale_rollups`, `weekly_feature_rollups`).
- **Strict opt-in**: disabled by default in ZoTracer (`extensions.zotero.zotracer.telemetry.enabled = false`).

## Endpoints

- `GET /health` — health check (`200 { "ok": true }`).
- `POST /v1/telemetry` — accepts bounded (`<= 4 KB`) allowlisted JSON payloads and returns `204 No Content`.
- `GET /v1/stats?weeks=8` — protected by `Authorization: Bearer <STATS_TOKEN>`; returns aggregated rollups across recent ISO weeks.

## Local Development & Tests

From the repository root (Node.js 24+):

```bash
node --test services/telemetry/test/telemetry-worker.test.mjs
```

To run locally with Wrangler + local D1:

```bash
cd services/telemetry
npm install
npm run types
npm run db:migrate:local
npx wrangler dev
```

Create a local secret file `services/telemetry/.dev.vars` (git-ignored) to test `GET /v1/stats` locally:

```ini
STATS_TOKEN=dev-local-token
```

## Deploying to Cloudflare D1

1. Authenticate Wrangler and create the D1 database:

   ```bash
   cd services/telemetry
   npx wrangler login
   npx wrangler d1 create zotracer-telemetry
   ```

2. Paste the returned `database_id` into `services/telemetry/wrangler.jsonc`, then refresh types:

   ```bash
   npm run types
   npm run typecheck
   ```

3. Apply D1 migrations to the remote database, set the read token secret, and deploy:

   ```bash
   npm run db:migrate:remote
   npx wrangler secret put STATS_TOKEN
   npm run deploy
   ```

4. Inspect aggregated rollups:

   ```bash
   curl -H "Authorization: Bearer <YOUR_STATS_TOKEN>" \
     "https://<your-worker>.workers.dev/v1/stats?weeks=8"
   ```
