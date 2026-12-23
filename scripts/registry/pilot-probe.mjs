/* global Zotero, Services, Components, IOUtils, setTimeout */
// Runs only in the temporary test extension created by pilot-zotero.mjs.
import { checkAdapters } from "./adapter-probe.mjs";
import {
  discoverySample,
  nativeFields,
  radarFields,
} from "./discovery-sample.mjs";
import { previewFeedDetails } from "../../src/dashboard/journal-preview.mjs";
import { checkRadarAdapters } from "./radar-adapter-probe.mjs";
import { checkJournalWindows } from "./journal-windows-probe.mjs";
import { checkSubscriptionDuplicates } from "./subscription-probe.mjs";

export function verifyIsolation({ root, marker }, actual) {
  if (
    !/^\/(?:private\/)?tmp\/zotracer-pilot-[a-zA-Z0-9]+$/.test(root) ||
    !marker ||
    actual.marker !== marker ||
    actual.profile !== root + "/profile" ||
    actual.nativeProfile !== actual.profile ||
    actual.data !== root + "/data" ||
    actual.forced !== actual.data ||
    actual.home !== root + "/home"
  )
    throw Error("Pilot isolation check failed");
}

export function compareRefreshes(first, second) {
  const byGuid = new Map(first.map((item) => [item.guid, item.id]));
  const stableIds =
    first.length > 0 &&
    first.length === second.length &&
    byGuid.size === first.length &&
    new Set(second.map((item) => item.guid)).size === second.length &&
    second.every(
      (item) =>
        Boolean(item.guid) && item.id > 0 && byGuid.get(item.guid) === item.id,
    );
  const deduplicated = [first, second].every(
    (items) =>
      items.length > 0 &&
      ["id", "guid", "url"].every(
        (key) => new Set(items.map((item) => item[key])).size === items.length,
      ),
  );
  return { stableIds, deduplicated };
}

const present = (value) =>
  Array.isArray(value)
    ? value.length > 0
    : !/^\s*(?:null)?\s*$/i.test(value ?? "");

export function sameTitlesAndLinks(items, candidates) {
  const papers = new Map(candidates.map((p) => [p.key, p]));
  return (
    items.length > 0 &&
    items.length === candidates.length &&
    items.every((item) => {
      const paper = papers.get(item.key);
      return (
        !!paper &&
        present(item.title) &&
        paper.title === item.title.replace(/\s+/g, " ").trim() &&
        paper.url === item.url &&
        /^https?:\/\//.test(paper.url)
      );
    })
  );
}

export function coverage(items, keys) {
  return Object.fromEntries(
    keys.map((k) => [k, items.filter((item) => present(item[k])).length]),
  );
}

// Use the real details action with an in-memory clipboard. Never touch the OS
// clipboard, open a browser or attach test UI to a Zotero window.
async function checkCopy(details, row) {
  const doc = Zotero.getMainWindow().document;
  const node = (tag) =>
    doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
  let action, value;
  details({
    node,
    button(label, click, classes) {
      if (!action && classes.includes("journal-copy")) action = click;
      return node("button");
    },
    win: {
      navigator: {
        clipboard: {
          writeText(text) {
            value = text;
          },
        },
      },
    },
    zotero: {},
  }).render(row);
  await action();
  return value === row.source.officialUrl;
}

export async function run(config, api) {
  await Zotero.initializationPromise;
  const guard = () =>
    verifyIsolation(config, {
      profile: Zotero.Profile.dir,
      nativeProfile: Services.dirsvc.get("ProfD", Components.interfaces.nsIFile)
        .path,
      home: Services.dirsvc.get("Home", Components.interfaces.nsIFile).path,
      data: Zotero.DataDirectory.dir,
      forced: Zotero.forceDataDir,
      marker: Services.prefs.getStringPref("zotracer.pilot.marker", ""),
    });
  guard();
  const local = config.mode === "--local-adapters";
  const radarAdapters = config.mode === "--radar-adapters";
  const restart =
    local && (await IOUtils.exists(config.root + "/disabled.xpi"));
  const report = {
    mode: config.mode,
    version: Zotero.version,
    system: Services.appinfo.OS,
    started: new Date().toISOString(),
    feeds: [],
  };
  const save = () =>
    IOUtils.writeUTF8(
      config.root + (restart ? "/restart.json" : "/report.json"),
      JSON.stringify(report, null, 2),
    );
  async function refresh(feed) {
    guard();
    await feed.updateFeed();
    if (!feed.lastCheck || feed.lastCheckError) throw Error("refresh");
    return inspect(feed);
  }
  async function inspect(feed) {
    guard();
    const ids = await Zotero.FeedItems.getAll(
      feed.libraryID,
      true,
      false,
      true,
    );
    const items = [];
    for (const id of ids) {
      const item = await Zotero.Items.getAsync(id);
      const field = (key) => item.getField(key);
      items.push({
        id,
        ...((local || radarAdapters) && { read: item.isRead }),
        guid: item.guid,
        key: item.key,
        title: field("title"),
        url: field("url"),
        date: field("date"),
        authors: item.getCreators(),
        abstract: field("abstractNote"),
        doi: field("DOI"),
        journal: field("publicationTitle"),
        issn: field("ISSN"),
        volume: field("volume"),
        issue: field("issue"),
        pages: field("pages"),
      });
    }
    return items;
  }
  try {
    await Zotero.uiReadyPromise;
    guard();
    if (!restart && Zotero.Feeds.getAll().length)
      throw Error("Expected an empty profile");
    // The first save can schedule a global check, racing the two manual
    // updates. Keep the scheduler paused for this disposable process only.
    await Zotero.Feeds.pause();
    if (restart) {
      const prior = JSON.parse(
        await IOUtils.readUTF8(config.root + "/report.json"),
      );
      if (!prior.complete || prior.localAdapters?.stage !== "verified")
        throw Error("Missing isolated baseline");
      report.localAdapters = {};
      await api.checkLocalAdapters(
        config,
        report.localAdapters,
        { ...api, guard, save, refresh },
        prior.localAdapters,
      );
      report.complete = true;
      return;
    }
    for (
      let attempt = 0;
      attempt < 100 && !Zotero.ZoTracer?.JournalSources;
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    const plugin = Zotero.ZoTracer;
    if (!plugin?.JournalSources) throw Error("XPI startup");
    const view = await plugin.JournalSources.read();
    report.xpi = { origin: view.origin, rows: view.filter().counts.all };
    if (config.mode === "--subscription-duplicates") {
      if (view.origin !== "bundled") throw Error("Unexpected catalog");
      report.duplicates = {};
      await checkSubscriptionDuplicates(
        config.sources[0]?.url,
        report.duplicates,
        {
          guard,
          save,
          refresh,
        },
      );
      report.complete = true;
      return;
    }
    if (config.mode === "--journal-windows") {
      if (view.origin !== "bundled") throw Error("Unexpected catalog");
      const phase = JSON.parse(
        await IOUtils.readUTF8(config.root + "/phase.json"),
      );
      report.windows = {};
      await checkJournalWindows(phase, report.windows, guard, save);
      report.complete = true;
      return;
    }
    if (radarAdapters) {
      if (view.origin !== "bundled") throw Error("Unexpected catalog");
      await checkRadarAdapters(config.sources, report.feeds, {
        ...api,
        zotero: Zotero,
        guard,
        save,
        refresh,
        inspect,
        coverage,
        compareRefreshes,
        sameTitlesAndLinks,
      });
      report.complete = true;
      return;
    }
    if (local) {
      report.localAdapters = {};
      await api.checkLocalAdapters(config, report.localAdapters, {
        ...api,
        guard,
        save,
        refresh,
      });
      report.complete = true;
      return;
    }
    if (config.mode === "--adapters") {
      report.adapters = {};
      await checkAdapters(config, report.adapters, {
        guard,
        save,
        refresh,
        compareRefreshes,
        scanRadarSources: api.scanRadarSources,
        readSubscriptionSources: api.readSubscriptionSources,
      });
      report.complete = true;
      return;
    }
    if (config.mode === "--subscriptions") {
      report.subscriptions = {};
      await api.checkSubscriptions(
        config.sources,
        report.subscriptions,
        guard,
        save,
      );
      report.complete = true;
      return;
    }
    for (const { id, url } of config.sources) {
      const row = { id, stage: "create" };
      if (config.mode === "--discovery") {
        row.feedUrl = url;
        row.sampleUrl = null;
      }
      report.feeds.push(row);
      await save();
      guard();
      try {
        const feed = new Zotero.Feed({ name: id, url });
        await feed.saveTx();
        const libraryId = feed.libraryID;
        row.stage = "first";
        await save();
        const first = await refresh(feed);
        row.first = first.length;
        row.stage = "second";
        await save();
        const second = await refresh(feed);
        row.second = second.length;
        if (config.mode === "--discovery")
          row.sampleUrl = discoverySample(url, second);
        Object.assign(row, compareRefreshes(first, second));
        row.native = coverage(second, nativeFields);
        const before = feed.unreadCount;
        row.stage = "match";
        const metadata = await api.readSubscriptionSources();
        const sample = {
          origin: "cache",
          entries: [
            {
              title: id,
              publisher: "pilot",
              sources: [
                {
                  sourceId: id,
                  officialUrl: url,
                  status: "active",
                  preferred: "official",
                },
              ],
            },
          ],
        };
        const hit = api
          .matchJournalSources(sample, metadata)
          .filter({ status: "subscribed" }).rows[0];
        row.matched = hit?.matches?.[0]?.libraryId === libraryId;
        if (config.mode === "--catalog") {
          const packaged = (await plugin.JournalSources.read()).filter({
            status: "subscribed",
          });
          const found = packaged.rows.find(
            (r) =>
              r.source.sourceId === id &&
              r.source.officialUrl === url &&
              r.matches.some((m) => m.libraryId === libraryId),
          );
          row.bundledMatch = !!found;
          row.stage = "copy";
          row.copied = !!found && (await checkCopy(api.journalDetails, found));
        }
        row.stage = "radar";
        const scan = await api.scanRadarSources(
          metadata.sources.filter((entry) => entry.libraryId === libraryId),
          {},
          Date.now(),
          () => false,
        );
        if (scan.failed.length) throw Error("radar read");
        row.radar = coverage(scan.candidates, radarFields);
        row.candidates = scan.candidates.length;
        row.sameTitlesAndLinks = sameTitlesAndLinks(second, scan.candidates);
        row.creators = second.reduce((n, item) => n + item.authors.length, 0);
        row.radarAuthors = scan.candidates.reduce(
          (n, p) => n + p.authors.length,
          0,
        );
        if (config.mode !== "--replay") {
          row.stage = "preview";
          try {
            const { items: papers, truncated } = await previewFeedDetails(url, {
              win: Zotero.getMainWindow(),
            });
            row.preview = papers.filter((p) => p.title && p.url).length;
            row.previewDates = papers.filter((p) => p.date).length;
            row.previewSampleSize = papers.length;
            row.previewTruncated = truncated;
            row.previewFields = coverage(papers, [
              "title",
              "url",
              "authors",
              "date",
              "abstract",
              "doi",
            ]);
          } catch (error) {
            row.preview = 0;
            row.previewError = [
              "login-page",
              "redirect",
              "rate-limited",
              "timeout",
              "network",
              "invalid-xml",
              "too-large",
            ].includes(error?.code)
              ? error.code
              : "other";
          }
        }
        row.unreadPreserved = feed.unreadCount === before;
        row.checkedAt = new Date().toISOString();
        row.stage = "review";
      } catch {
        // Only the failed stage is recorded. Do not copy feed data or exceptions.
        row.failed = true;
      }
      await save();
    }
    report.complete = true;
  } catch (error) {
    report.failure =
      radarAdapters || config.mode === "--journal-windows"
        ? "Radar pilot failed"
        : String(error.message).slice(0, 120);
  } finally {
    guard();
    await save();
    setTimeout(() => {
      guard();
      Services.startup.quit(Components.interfaces.nsIAppStartup.eAttemptQuit);
    }, 600);
  }
}
