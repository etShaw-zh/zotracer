import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { handleRequest } from "../src/index.ts";
import { isoWeekKey } from "../src/schema.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_SQL = fs.readFileSync(
  path.join(__dirname, "..", "migrations", "0001_init.sql"),
  "utf8",
);

function createMockD1Database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(MIGRATION_SQL);

  class Statement {
    constructor(sql, params = []) {
      this.sql = sql;
      this.params = params;
    }
    bind(...values) {
      return new Statement(this.sql, values);
    }
    async all() {
      const rows = sqlite.prepare(this.sql).all(...this.params);
      return { results: rows };
    }
    async run() {
      sqlite.prepare(this.sql).run(...this.params);
      return { success: true };
    }
  }

  return {
    prepare(sql) {
      return new Statement(sql);
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const stmt of statements) {
          results.push(await stmt.run());
        }
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function makeSamplePayload(now = new Date("2026-12-09T12:00:00Z")) {
  return {
    schema: 1,
    bucketWeek: isoWeekKey(now),
    pluginVersion: "2.0.7",
    zoteroMajor: "7",
    os: "mac",
    locale: "zh-CN",
    theme: "light",
    dbSchemaVersion: 4,
    historyRuleVersion: 4,
    activityBucket: "1k-10k",
    articleBucket: "200-1k",
    contentBucket: "500-2k",
    dbSizeBucket: "5-20mb",
    activeDaysBucket: "90-365",
    spanMonthsBucket: "6-24",
    libraryCountBucket: "2-5",
    hasGroupLibraries: true,
    hasRssFeeds: false,
    hasCharteroImport: true,
    hasZoteroSync: true,
    zoteroSyncStorage: "zotero",
    hasAiConfigured: false,
    hasFlomoConfigured: true,
    hasPublications: true,
    autoUpdateEnabled: false,
    featuresUsed: ["overview", "reports", "milestones"],
  };
}

test("telemetry worker accepts valid payloads, increments rollups, and enforces stats bearer auth", async () => {
  const db = createMockD1Database();
  const env = { DB: db, STATS_TOKEN: "top-secret-token" };
  const now = new Date("2026-12-09T12:00:00Z");

  const health = await handleRequest(
    new Request("https://telemetry.example.com/health"),
    env,
    now,
  );
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const payload = makeSamplePayload(now);
  for (let i = 0; i < 2; i++) {
    const res = await handleRequest(
      new Request("https://telemetry.example.com/v1/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
      env,
      now,
    );
    assert.equal(res.status, 204);
  }

  const unauthorized = await handleRequest(
    new Request("https://telemetry.example.com/v1/stats"),
    env,
    now,
  );
  assert.equal(unauthorized.status, 401);

  const wrongToken = await handleRequest(
    new Request("https://telemetry.example.com/v1/stats", {
      headers: { Authorization: "Bearer wrong-token" },
    }),
    env,
    now,
  );
  assert.equal(wrongToken.status, 401);

  const statsRes = await handleRequest(
    new Request("https://telemetry.example.com/v1/stats?weeks=4", {
      headers: { Authorization: "Bearer top-secret-token" },
    }),
    env,
    now,
  );
  assert.equal(statsRes.status, 200);
  const stats = await statsRes.json();
  assert.equal(stats.totalReports, 2);
  assert.equal(stats.byPluginVersion["2.0.7"], 2);
  assert.equal(stats.byOs.mac, 2);
  assert.equal(stats.byDbSizeBucket["5-20mb"], 2);
  assert.equal(stats.booleans.hasGroupLibraries, 2);
  assert.equal(stats.booleans.hasCharteroImport, 2);
  assert.equal(stats.booleans.hasRssFeeds, undefined);
  assert.equal(stats.features.overview, 2);
  assert.equal(stats.features.reports, 2);
  assert.equal(stats.features.milestones, 2);
});

test("telemetry worker rejects unknown keys, out-of-window weeks, wrong content-type, and oversized bodies", async () => {
  const db = createMockD1Database();
  const env = { DB: db, STATS_TOKEN: "top-secret-token" };
  const now = new Date("2026-12-09T12:00:00Z");

  const wrongMime = await handleRequest(
    new Request("https://telemetry.example.com/v1/telemetry", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(makeSamplePayload(now)),
    }),
    env,
    now,
  );
  assert.equal(wrongMime.status, 415);

  const withExtraField = {
    ...makeSamplePayload(now),
    userEmail: "secret@example.com",
  };
  const extraRes = await handleRequest(
    new Request("https://telemetry.example.com/v1/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExtraField),
    }),
    env,
    now,
  );
  assert.equal(extraRes.status, 400);

  const staleWeek = {
    ...makeSamplePayload(now),
    bucketWeek: "2020-W01",
  };
  const staleRes = await handleRequest(
    new Request("https://telemetry.example.com/v1/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(staleWeek),
    }),
    env,
    now,
  );
  assert.equal(staleRes.status, 400);

  const oversized = JSON.stringify({
    ...makeSamplePayload(now),
    padding: "x".repeat(5000),
  });
  const bigRes = await handleRequest(
    new Request("https://telemetry.example.com/v1/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    }),
    env,
    now,
  );
  assert.equal(bigRes.status, 413);

  const unconfiguredStats = await handleRequest(
    new Request("https://telemetry.example.com/v1/stats"),
    { DB: db },
    now,
  );
  assert.equal(unconfiguredStats.status, 503);
});
