// Manual macOS integration check. Never imported by the plugin or run in CI.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import process from "node:process";
import console from "node:console";
import { buildSync } from "esbuild";
import { safeFeedURL } from "../../src/dashboard/journal-preview.mjs";
import { maxFeedBytes } from "../../src/modules/feeds/rss.ts";
import { readCatalog } from "./catalog.mjs";
import { radarSourceIds } from "./radar-adapter-probe.mjs";
import { approvedRadarBindings } from "./radar-review-bindings.mjs";

const [mode, ...args] = process.argv.slice(2);
const subscriptions = mode === "--subscriptions";
const duplicates = mode === "--subscription-duplicates";
const adapters = mode === "--adapters";
const local = mode === "--local-adapters";
const radar = mode === "--radar-adapters";
const windows = mode === "--journal-windows";
if (subscriptions && (args.length !== 2 || args[0] === args[1]))
  throw Error(
    "Provide two public source IDs to exercise all and selected feeds",
  );
if (mode === "--catalog" || subscriptions || radar) {
  const requested = args.splice(0);
  const selected = radar
    ? radarSourceIds(requested, {
        approved: [...approvedRadarBindings({ root: "registry" }).keys()],
      })
    : requested;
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
  adapters || local || windows || duplicates
    ? args.length
    : ![
        "--live",
        "--discovery",
        "--replay",
        "--catalog",
        "--subscriptions",
        "--radar-adapters",
      ].includes(mode) ||
      !args.length ||
      args.length % 2
)
  throw Error(
    "Usage: node scripts/registry/pilot-zotero.mjs --journal-windows OR --local-adapters OR --adapters OR --radar-adapters [sourceId ...] OR --catalog [sourceId ...] OR --subscriptions firstId secondId OR --subscription-duplicates OR --live id https://… [id url ...] OR --discovery id https://… [id url ...] OR --replay id path.xml [id file ...]",
  );
const inputs = new Map();
const fixtures = new Map();
if (duplicates)
  inputs.set("springer", readFileSync("services/feeds/fixtures/springer.xml"));
if (adapters || local) {
  // No paths or URLs from the command line. Only these synthetic fixtures
  // may include actual item metadata in the diagnostic output.
  const { pilotCases } = await import(
    "../../services/feeds/fixtures/pilot.mjs"
  );
  for (const sample of pilotCases({ fillAbstract: true })) {
    if (local) {
      inputs.set(sample.id, sample.official);
      fixtures.set(sample.id, {
        expected: sample.expected.official,
        optimized: sample.expected.adapted,
        revision: sample.expected.revised,
        revisedOfficial: sample.expected.revisedOfficial,
        xml: sample.revisedOfficial,
      });
      continue;
    }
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
    if (!value.endsWith(".xml") || !stat.isFile() || stat.size > maxFeedBytes)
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
const cache = profile + "/zotracer-registry";
const released = new Set();
function releaseRules(dir) {
  const manifest = JSON.parse(readFileSync(dir + "/rss/manifest.json", "utf8"));
  return {
    manifest,
    text: readFileSync(dir + "/" + manifest.file.path, "utf8"),
  };
}
function seedRules({ manifest, text }) {
  writeFileSync(
    cache + "/rules.json",
    JSON.stringify({ manifest, text, checkedAt: new Date().toISOString() }),
  );
}
if (radar || windows) {
  // Only the explicit radar trial may load held-back rules. The offline
  // dashboard probe starts with the actual release and the XPI's v1 catalog.
  const { buildRegistry, buildPilotRules } = await import(
    "../build-registry.mjs"
  );
  const outDir = root + "/release";
  const catalog = buildRegistry({ outDir, history: root + "/history.json" });
  const release = releaseRules(outDir);
  for (const rule of JSON.parse(release.text).rules)
    for (const binding of rule.bindings) released.add(binding.sourceId);
  const pack = radar
    ? buildPilotRules(
        "registry",
        JSON.parse(
          readFileSync(outDir + "/" + catalog.files.journals.path, "utf8"),
        ),
        catalog.files.journals.sha256,
      )
    : release;
  mkdirSync(cache);
  writeFileSync(
    cache + "/rule-withdrawals.json",
    JSON.stringify({ adapters: pack.manifest.withdrawn, sources: [] }),
  );
  seedRules(pack);
}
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
const counts = Object.create(null);
const replay = mode === "--replay" || adapters || local || duplicates;
if (replay || windows) {
  Object.assign(prefs, {
    "network.proxy.type": 1,
    "network.proxy.http": "127.0.0.1",
    "network.proxy.http_port": 1,
    "network.proxy.ssl": "127.0.0.1",
    "network.proxy.ssl_port": 1,
    "network.proxy.failover_direct": false,
    "network.proxy.no_proxies_on": "127.0.0.1,localhost",
  });
}
if (replay) {
  server = createServer((req, res) => {
    const id = req.url.slice(1);
    const content =
      ((adapters || local) &&
        existsSync(root + "/revised") &&
        fixtures.get(id)?.xml) ||
      inputs.get(id);
    if (!content) {
      res.writeHead(404).end();
      return;
    }
    if (local || duplicates) counts[id] = (counts[id] || 0) + 1;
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
    ...(local && {
      optimized: fixtures.get(id)?.optimized,
      revisedOfficial: fixtures.get(id)?.revisedOfficial,
    }),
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
          strict_min_version: "6.999",
          strict_max_version: "99.0.*",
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
 ${local ? 'import {checkLocalAdapters} from "./scripts/registry/local-adapter-probe.mjs";' : ""}
 import {checkSubscriptions} from "./scripts/registry/subscription-probe.mjs";
 import {scanRadarSources} from "./src/modules/radarSources.ts";
 import {previewFeed} from "./src/dashboard/journal-preview.mjs";
 import {journalDetails} from "./src/dashboard/journal-details.mjs";
 import {matchJournalSources} from "./src/modules/journalSources.ts";
 import {readSubscriptionSources} from "./src/modules/subscriptions.ts";
 export function start(){return run(` +
        JSON.stringify({
          root,
          marker,
          mode,
          sources,
          endpointXML: local ? inputs.get("npj") : undefined,
        }) +
        `,{${local ? "checkLocalAdapters," : ""}scanRadarSources,matchJournalSources,readSubscriptionSources,previewFeed,journalDetails,checkSubscriptions})}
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
  async function launch(restart, phase = "client") {
    const log = openSync(
      root + (restart ? "/restart.log" : "/" + phase + ".log"),
      "wx",
    );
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
    return JSON.parse(
      readFileSync(root + (restart ? "/restart.json" : "/report.json"), "utf8"),
    );
  }
  async function runWindows() {
    // Simulate already-downloaded snapshots between separate offline
    // processes. Never write to the working registry or a normal profile.
    const dir = root + "/candidate";
    cpSync("registry", dir, { recursive: true });
    const file = dir + "/adapters/frontiers-rss.json";
    const template = JSON.parse(readFileSync(file, "utf8"));
    for (const phase of ["release", "upgrade", "withdrawal"]) {
      if (phase === "upgrade") {
        template.version++;
        template.fields = { date: template.fields.date };
        writeFileSync(file, JSON.stringify(template));
        const { buildRegistry } = await import("../build-registry.mjs");
        const outDir = root + "/v2";
        buildRegistry({
          root: dir,
          outDir,
          history: root + "/v2.json",
          previous: root + "/history.json",
        });
        seedRules(releaseRules(outDir));
      }
      if (phase === "withdrawal") {
        const ledger = cache + "/rule-withdrawals.json";
        const state = JSON.parse(readFileSync(ledger, "utf8"));
        state.adapters.push(template.id);
        writeFileSync(ledger, JSON.stringify(state));
      }
      writeFileSync(
        root + "/phase.json",
        JSON.stringify({ phase, version: template.version }),
      );
      const result = await launch(false, phase);
      if (
        !result.complete ||
        result.windows?.stage !== "verified" ||
        result.windows.phase !== phase
      )
        throw Error("Journal windows: " + (result.windows?.stage ?? "startup"));
      console.log(result.version, result.windows);
      if (phase !== "withdrawal")
        renameSync(root + "/report.json", root + "/" + phase + ".json");
    }
  }
  const report = windows ? undefined : await launch(false);
  if (windows) await runWindows();
  else if (duplicates) {
    if (
      !report.complete ||
      report.xpi?.origin !== "bundled" ||
      report.duplicates?.stage !== "verified" ||
      counts.springer !== 2
    )
      throw Error(
        "Subscription duplicates: " + (report.duplicates?.stage ?? "startup"),
      );
    console.log(report.version, report.duplicates);
  } else if (local) {
    const { verifyRequests } = await import("./local-adapter-probe.mjs");
    function verify(run, restart) {
      if (!run.complete || run.localAdapters?.stage !== "verified")
        throw Error(
          (run.localAdapters?.stage ?? "startup") +
            " " +
            (run.failure ?? "Incomplete local adapter trial"),
        );
      verifyRequests(counts, restart);
      run.localAdapters.requests = { ...counts };
      writeFileSync(
        root + (restart ? "/restart.json" : "/report.json"),
        JSON.stringify(run, null, 2),
      );
    }
    verify(report, false);
    // Remove only the copy in the private fixture profile. A separate
    // headless process reuses these synthetic subscriptions without ZoTracer.
    renameSync(
      profile + "/extensions/zotracer@euclpts.com.xpi",
      root + "/disabled.xpi",
    );
    const restart = await launch(true);
    verify(restart, true);
    console.log(
      "Local adapter trial verified",
      report.version,
      counts,
      report.localAdapters.endpoint,
    );
  } else if (radar) {
    if (
      !report.complete ||
      report.xpi?.origin !== "bundled" ||
      report.feeds.length !== sources.length
    )
      throw Error("Incomplete radar pilot");
    for (const row of report.feeds) {
      console.log(JSON.stringify(row));
      if (
        row.failed ||
        row.stage !== "verified" ||
        (released.has(row.id) && row.outcome !== "supplemented")
      )
        process.exitCode = 1;
    }
  } else {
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
  }
} finally {
  server?.close();
}
