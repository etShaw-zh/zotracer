// Manual macOS integration check. Never imported by the plugin or run in CI.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import process from "node:process";
import console from "node:console";
import { buildSync } from "esbuild";
import { safeFeedURL } from "../../src/dashboard/journal-preview.mjs";
import { readCatalog } from "./catalog.mjs";

const [mode, ...args] = process.argv.slice(2);
const subscriptions = mode === "--subscriptions";
const adapters = mode === "--adapters";
if (subscriptions && (args.length !== 2 || args[0] === args[1]))
  throw Error(
    "Provide two public source IDs to exercise all and selected feeds",
  );
if (mode === "--catalog" || subscriptions) {
  const selected = args.splice(0);
  const urls = new Map();
  for (const journal of readCatalog().journals) {
    for (const source of journal.sources) {
      if (!["active", "degraded"].includes(source.status)) continue;
      if (subscriptions && source.preferred !== "official") continue;
      urls.set(source.sourceId, source.officialUrl);
    }
  }
  for (const id of selected.length ? selected : urls.keys()) {
    if (!urls.has(id)) throw Error("Unknown or unavailable source");
    args.push(id, urls.get(id));
  }
}
if (
  adapters
    ? args.length
    : !["--live", "--replay", "--catalog", "--subscriptions"].includes(mode) ||
      !args.length ||
      args.length % 2
)
  throw Error(
    "Usage: node scripts/registry/pilot-zotero.mjs --adapters OR --catalog [sourceId ...] OR --subscriptions firstId secondId OR --live id https://… [id url ...] OR --replay id path.xml [id file ...]",
  );
const inputs = new Map();
const fixtures = new Map();
if (adapters) {
  // No paths or URLs from the command line. Only these synthetic fixtures
  // may include actual item metadata in the diagnostic output.
  const { pilotCases } = await import(
    "../../services/feeds/fixtures/pilot.mjs"
  );
  for (const sample of pilotCases()) {
    for (const kind of sample.adapted
      ? ["official", "adapted"]
      : ["official"]) {
      const id = sample.id + "-" + kind;
      if (inputs.has(id) || !/^[a-z0-9-]+$/.test(id))
        throw Error("Invalid fixture ID");
      inputs.set(id, sample[kind]);
      fixtures.set(id, {
        expected: sample.expected[kind],
        ...(kind === "adapted"
          ? { revision: sample.expected.revised, xml: sample.revised }
          : {}),
      });
    }
  }
}
for (let i = 0; i < args.length; i += 2) {
  const [id, value] = args.slice(i, i + 2);
  if (!/^[a-z0-9-]+$/.test(id) || inputs.has(id))
    throw Error("Invalid or repeated source ID");
  if (mode !== "--replay") {
    const url = safeFeedURL(value);
    if (!url) throw Error("Expected a public HTTPS feed URL");
    inputs.set(id, url);
  } else {
    const stat = statSync(value);
    if (!value.endsWith(".xml") || !stat.isFile() || stat.size > 4000000)
      throw Error("Expected a small local XML file");
    inputs.set(id, readFileSync(value));
  }
}

const root = mkdtempSync("/private/tmp/zotracer-pilot-");
const profile = root + "/profile",
  home = root + "/home",
  data = root + "/data",
  plugin = root + "/probe";
console.log("Isolated report", root + "/report.json");
for (const dir of [
  profile,
  home,
  data,
  plugin,
  profile + "/extensions",
  root + "/tmp",
])
  mkdirSync(dir);
const marker = randomUUID();
const prefs = {
  "zotracer.pilot.marker": marker,
  "extensions.autoDisableScopes": 0,
  "extensions.experiments.enabled": true,
  "app.update.enabled": false,
  "extensions.update.enabled": false,
  "extensions.zotero.firstRun.skipFirefoxProfileAccessCheck": true,
  "extensions.zotero.firstRunGuidance": false,
  "extensions.zotero.firstRun2": false,
  "extensions.zotero.automaticScraperUpdates": false,
  "extensions.zotero.triggerProxyAuthentication": false,
  "extensions.zotero.reportTranslationFailure": false,
  "extensions.zotero.httpServer.enabled": false,
  "extensions.zotero.httpServer.localAPI.enabled": false,
  "extensions.zotero.sync.autoSync": false,
  "extensions.zotero.streaming.enabled": false,
  "extensions.zotero.retractions.enabled": false,
  "extensions.zoteroMacWordIntegration.installed": true,
  "extensions.zoteroMacWordIntegration.skipInstallation": true,
  "extensions.zoteroWinWordIntegration.skipInstallation": true,
  "extensions.zoteroOpenOfficeIntegration.skipInstallation": true,
  "extensions.zotero.useDataDir": true,
  "extensions.zotero.dataDir": data,
  "extensions.zotero.zotracer.dashboard.registryAutoUpdate": false,
  "extensions.zotero.zotracer.dashboard.onboardingCompleted": true,
  "extensions.zotero.zotracer.mcp.enabled": false,
};
let server;
if (mode === "--replay" || adapters) {
  Object.assign(prefs, {
    "network.proxy.type": 1,
    "network.proxy.http": "127.0.0.1",
    "network.proxy.http_port": 1,
    "network.proxy.ssl": "127.0.0.1",
    "network.proxy.ssl_port": 1,
    "network.proxy.failover_direct": false,
    "network.proxy.no_proxies_on": "127.0.0.1,localhost",
  });
  server = createServer((req, res) => {
    const id = req.url.slice(1);
    const content =
      (adapters && existsSync(root + "/revised") && fixtures.get(id)?.xml) ||
      inputs.get(id);
    if (!content) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "no-store",
      })
      .end(content);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
}
try {
  const sources = Array.from(inputs, ([id, value]) => ({
    id,
    expected: fixtures.get(id)?.expected,
    revision: fixtures.get(id)?.revision,
    url: server
      ? "http://127.0.0.1:" + server.address().port + "/" + id
      : value,
  }));
  writeFileSync(
    profile + "/user.js",
    Object.entries(prefs)
      .map(
        ([key, value]) =>
          "user_pref(" +
          JSON.stringify(key) +
          ", " +
          JSON.stringify(value) +
          ");\n",
      )
      .join(""),
  );
  copyFileSync(
    "build/zo-tracer.xpi",
    profile + "/extensions/zotracer@euclpts.com.xpi",
  );
  const id = "zotracer-pilot@zotracer.invalid";
  writeFileSync(profile + "/extensions/" + id, plugin);
  writeFileSync(
    plugin + "/manifest.json",
    JSON.stringify({
      manifest_version: 2,
      name: "ZoTracer pilot",
      description: "Temporary isolated test",
      version: "1.0",
      applications: {
        zotero: {
          id,
          update_url: "https://zotracer.invalid/update.json",
          strict_min_version: "10.0",
          strict_max_version: "10.0.*",
        },
      },
    }),
  );
  const bundle = buildSync({
    stdin: {
      resolveDir: process.cwd(),
      contents:
        `
 import {run} from "./scripts/registry/pilot-probe.mjs";
 import {checkSubscriptions} from "./scripts/registry/subscription-probe.mjs";
 import {scanRadarSources} from "./src/modules/radarSources.ts";
 import {previewFeed} from "./src/dashboard/journal-preview.mjs";
 import {journalDetails} from "./src/dashboard/journal-details.mjs";
 import {matchJournalSources} from "./src/modules/journalSources.ts";
 import {readSubscriptionSources} from "./src/modules/subscriptions.ts";
 export function start(){return run(` +
        JSON.stringify({ root, marker, mode, sources }) +
        `,{scanRadarSources,matchJournalSources,readSubscriptionSources,previewFeed,journalDetails,checkSubscriptions})}
 `,
    },
    bundle: true,
    format: "iife",
    globalName: "Pilot",
    platform: "browser",
    target: "firefox115",
    write: false,
  });
  writeFileSync(
    plugin + "/bootstrap.js",
    bundle.outputFiles[0].text +
      "\nfunction install(){}\nfunction uninstall(){}\nfunction shutdown(){}\nasync function startup(){await Pilot.start()}\n",
  );
  const log = openSync(root + "/client.log", "wx");
  const child = spawn(
    "/Applications/Zotero.app/Contents/MacOS/zotero",
    ["-headless", "-no-remote", "-profile", profile, "-datadir", data],
    {
      cwd: root,
      env: {
        HOME: home,
        CFFIXED_USER_HOME: home,
        TMPDIR: root + "/tmp/",
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        MOZ_HEADLESS: "1",
        MOZ_NO_REMOTE: "1",
        MOZ_CRASHREPORTER_DISABLE: "1",
      },
      stdio: ["ignore", log, log],
      timeout: 45000 + sources.length * 45000,
    },
  );
  closeSync(log);
  const [code, signal] = await once(child, "exit");
  if (code !== 0) throw Error("Isolated Zotero exited: " + (signal || code));
  const report = JSON.parse(readFileSync(root + "/report.json", "utf8"));
  if (
    !report.complete ||
    (adapters
      ? report.adapters?.stage !== "verified" ||
        report.adapters.feeds.length !== sources.length
      : !subscriptions && report.feeds.length !== sources.length)
  )
    throw Error(report.failure || "Incomplete pilot");
  if (subscriptions) console.log(report.subscriptions);
  if (adapters) console.log(report.adapters.first, report.adapters.second);
  if (
    (mode === "--catalog" || subscriptions) &&
    report.xpi.origin !== "bundled"
  )
    throw Error("Expected an offline XPI catalog");
  for (const row of report.feeds)
    console.log(
      row.id,
      row.stage,
      row.first,
      row.second,
      row.candidates,
      row.preview,
    );
  if (
    report.feeds.some(
      (row) =>
        row.failed ||
        !row.stableIds ||
        !row.deduplicated ||
        !row.matched ||
        !row.unreadPreserved ||
        !row.sameTitlesAndLinks ||
        row.candidates !== row.second ||
        (mode === "--catalog" && (!row.bundledMatch || !row.copied)),
    )
  )
    process.exitCode = 1;
} finally {
  server?.close();
}
