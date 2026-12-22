/* global Zotero, IOUtils, ChromeUtils, setTimeout, clearTimeout */
// Only bundled into the disposable pilot extension. This relies on private
// processor internals, and must never be loaded into a user's profile.
import { sources, springerReplay } from "../../services/feeds/sources.mjs";
import { renderFeed } from "../../services/feeds/render.mjs";
import { verifyRevision, verifySnapshot } from "./adapter-probe.mjs";

function check(condition, stage) {
  if (!condition) throw Error(stage);
}

const publishers = new Map([
  [
    "frontiers",
    sources.find((s) => s.sourceId === "frontiers-in-computer-science-all"),
  ],
  ["springer", springerReplay],
]);

export function adaptReplay(id, raw) {
  const publisher = publishers.get(id);
  check(publisher, "Not an adaptation fixture");
  return renderFeed(publisher, raw, (guid) => guid).xml;
}

// Arm just for the synchronous creation of a *single* FeedProcessor. Restore
// the prototype before any network response arrives. Only this instance may
// consume the clone. Errors must leave the original response readable.
export function armProcessor(proto, url, active, adapt) {
  check(
    /^http:\/\/127\.0\.0\.1:\d+\/(frontiers|springer)$/.test(url),
    "Nonlocal trial",
  );
  const parse = proto.parseAsync;
  let stopped = false;
  function restore() {
    if (proto.parseAsync === intercept) proto.parseAsync = parse;
  }
  function intercept(observer, uri) {
    if (uri.href !== url || stopped || !active())
      return parse.apply(this, arguments);
    restore();
    const result = parse.apply(this, arguments);
    const deliver = this.onResponseAvailable;
    this.onResponseAvailable = async function (response) {
      delete this.onResponseAvailable;
      let replacement;
      try {
        if (!stopped && active()) replacement = await adapt(response);
      } catch {
        // A malformed fixture or failed conversion must not break native RSS.
      }
      return deliver.call(
        this,
        replacement && !stopped && active() ? replacement : response,
      );
    };
    return result;
  }
  proto.parseAsync = intercept;
  return () => {
    stopped = true;
    restore();
  };
}

export function verifyContinuity(before, after) {
  check(
    before.libraryID === after.libraryID && before.url === after.url,
    "Subscription changed",
  );
  check(
    before.items.length && before.items.length === after.items.length,
    "Item count changed",
  );
  for (const old of before.items) {
    const item = after.items.find((entry) => entry.guid === old.guid);
    check(
      item &&
        item.id === old.id &&
        item.key === old.key &&
        item.url === old.url &&
        item.read === old.read,
      "Item identity or read flag changed",
    );
  }
}

export function verifyRequests(counts, restarted) {
  // One separate preview + baseline, optimized, repeat, revised, disabled
  // and, in the second process, one native refresh without the XPI.
  // The Frontiers negative control deliberately adds two same-URL readers.
  const regular = restarted ? 7 : 6;
  check(
    Object.keys(counts).length === 3 &&
      counts.frontiers === regular + 2 &&
      counts.springer === regular &&
      counts.npj === regular,
    "Unexpected upstream request count",
  );
}

// Probe the real notification boundary. An overlapping request with the same
// URL is indistinguishable here, so this is not a production integration API.
function watch(feed, source, stats, win, proto, competingReader) {
  const initial = proto.parseAsync;
  let stop, timer;
  const active = () => feed.updating && feed.url === source.url;
  const cleanup = () => {
    if (timer) clearTimeout(timer);
    stop?.();
  };
  const token = Zotero.Notifier.registerObserver(
    {
      notify(event, type, ids) {
        if (
          event !== "statusChanged" ||
          type !== "feed" ||
          !ids.includes(feed.libraryID)
        )
          return;
        if (!active()) return cleanup();
        stats.starts++;
        stop = armProcessor(proto, source.url, active, async (response) => {
          check(
            response.url === source.url &&
              !response.redirected &&
              response.status === 200,
            "Unexpected response",
          );
          const xml = adaptReplay(source.id, await response.clone().text());
          const result = new win.Response(xml, {
            headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
          });
          stats.responses++;
          return result;
        });
        // Never leave a shared prototype armed across event-loop turns if
        // Zotero does not construct the expected reader during this update.
        timer = setTimeout(() => {
          if (proto.parseAsync !== initial) cleanup();
        }, 0);
        return competingReader?.();
      },
    },
    ["feed"],
    "zotracer-local-adapter-pilot",
  );
  return () => {
    Zotero.Notifier.unregisterObserver(token);
    cleanup();
    check(proto.parseAsync === initial, "Failed to detach processor");
  };
}

// Pass the unaltered anonymous preview options to a loopback-only transport.
// This does not change the dashboard's production public-URL checks.
async function preview(source, win, previewFeed) {
  const url = "https://fixture.example/" + source.id;
  const papers = await previewFeed(url, {
    win: {
      AbortController: win.AbortController,
      TextDecoder: win.TextDecoder,
      DOMParser: win.DOMParser,
      setTimeout: win.setTimeout.bind(win),
      clearTimeout: win.clearTimeout.bind(win),
      async fetch(target, options) {
        check(
          target === url &&
            options.credentials === "omit" &&
            options.redirect === "error",
          "Preview options",
        );
        const res = await win.fetch(source.url, options);
        check(res.url === source.url && res.ok, "Local preview");
        return new win.Response(res.body, { headers: res.headers });
      },
    },
  });
  check(papers.length === source.expected.length, "Preview count");
  return {
    count: papers.length,
    dates: papers.filter((row) => row.date).length,
    abstracts: papers.filter((row) => row.abstract).length,
  };
}

// Exercise only a single synthetic resource. Do not enable the Connector,
// expose Local API routes or change Zotero's browser-request checks.
async function checkEndpoint(xml) {
  const { HttpServer } = ChromeUtils.importESModule(
    "chrome://remote/content/server/httpd.sys.mjs",
  );
  const server = new HttpServer();
  const path = "/zotracer-pilot/fixture.xml";
  const stats = { requests: 0, constructed: 0, served: 0, parsed: false };
  check(!(path in Zotero.Server.Endpoints), "Endpoint collision");
  class Endpoint {
    constructor() {
      stats.constructed++;
      this.supportedMethods = ["GET"];
    }
    init({ searchParams }) {
      if (searchParams.toString()) return 400;
      stats.served++;
      return [200, "application/rss+xml; charset=utf-8", xml];
    }
  }
  server.registerPathHandler(path, (request, response) => {
    stats.requests++;
    return Zotero.Server.handleRequest(request, response);
  });
  server.start(-1);
  Zotero.Server.Endpoints[path] = Endpoint;
  try {
    const reader = new Zotero.FeedReader(
      "http://127.0.0.1:" + server.identity.primaryPort + path,
    );
    try {
      await reader.process();
      const iterator = new reader.ItemIterator();
      stats.parsed = !!(await iterator.next().value);
    } catch {
      // The default server can reject the browser request before init.
      check(
        stats.constructed > 0 && !stats.served,
        "Unexpected endpoint failure",
      );
    }
    check(
      stats.requests && stats.constructed && (stats.parsed || !stats.served),
      "Endpoint result",
    );
    return stats;
  } finally {
    delete Zotero.Server.Endpoints[path];
    await server.stop();
  }
}

export async function checkLocalAdapters(
  config,
  result,
  {
    guard,
    save,
    refresh,
    previewFeed,
    scanRadarSources,
    readSubscriptionSources,
  },
  prior,
) {
  const win = Zotero.getMainWindow();
  const feeds = new Map();
  const { FeedProcessor } = ChromeUtils.importESModule(
    "resource://zotero/feeds/FeedProcessor.mjs",
  );
  const proto = FeedProcessor.prototype;
  const original = proto.parseAsync;
  result.feeds = {};
  check(config.sources.length === 3, "Fixture count");
  if (prior)
    check(
      !Zotero.ZoTracer?.JournalSources && Zotero.Feeds.getAll().length === 3,
      "Unexpected restart profile",
    );

  async function snapshot(feed, expected) {
    const native = await refresh(feed);
    const before = feed.unreadCount;
    const sources = (await readSubscriptionSources()).sources.filter(
      (s) => s.libraryId === feed.libraryID,
    );
    const scan = await scanRadarSources(sources, {}, Date.now(), () => false);
    check(
      scan.scanned === 1 && !scan.failed.length && before === feed.unreadCount,
      "Radar scan",
    );
    verifySnapshot(expected, { native, radar: scan.candidates });
    check(
      feed.unreadCount === native.filter((item) => !item.read).length,
      "Unread count",
    );
    return { libraryID: feed.libraryID, url: feed.url, items: native };
  }
  for (const source of config.sources) {
    guard();
    const { id, url, expected } = source;
    check(
      ["springer", "frontiers", "npj"].includes(id) &&
        /^http:\/\/127\.0\.0\.1:\d+\/[a-z]+$/.test(url) &&
        url.endsWith("/" + id) &&
        !feeds.has(id),
      "Unexpected local URL",
    );
    const row = (result.feeds[id] = {});
    if (prior) {
      result.stage = id + " restart";
      const feed = Zotero.Feeds.getByURL(url);
      check(feed, "Missing subscription");
      // Match Zotero.Feeds.updateFeeds: on a cold start the item cache
      // has not necessarily loaded when the test extension starts.
      await feed.waitForDataLoad("item");
      row.restarted = await snapshot(feed, source.revisedOfficial ?? expected);
      verifyContinuity(prior.feeds[id].disabled, row.restarted);
      continue;
    }
    result.stage = id + " preview";
    row.preview = await preview(source, win, previewFeed);
    result.stage = id + " baseline";
    const feed = new Zotero.Feed({ name: id, url });
    await feed.saveTx();
    feeds.set(id, feed);
    row.baseline = await snapshot(feed, expected);
    const first = row.baseline.items[0];
    const item = await Zotero.Items.getAsync(first.id);
    await item.toggleRead(true);
    check(item.isRead, "Failed to mark fixture read");
    first.read = true;
    row.stats = { starts: 0, responses: 0 };
  }
  if (!prior) {
    const targets = config.sources.filter((source) =>
      publishers.has(source.id),
    );
    const stops = [];
    function attach() {
      for (const source of targets) {
        stops.push(
          watch(
            feeds.get(source.id),
            source,
            result.feeds[source.id].stats,
            win,
            proto,
          ),
        );
      }
    }
    function detach() {
      for (const stop of stops.splice(0)) stop();
    }
    try {
      attach();
      for (const stage of ["optimized", "repeat", "revised"]) {
        guard();
        if (stage === "revised") {
          detach();
          // Force a second reader to request this exact URL between the
          // notification and the subscription's own reader. This counterexample
          // rules out shipping a URL-only shared hook.
          result.stage = "same URL control";
          const source = targets.find((s) => s.id === "frontiers");
          const feed = feeds.get(source.id);
          const race = (result.sameURL = { starts: 0, responses: 0 });
          const stop = watch(feed, source, race, win, proto, async () => {
            const competing = new Zotero.FeedReader(feed.url);
            await competing.process();
            const item = await new competing.ItemIterator().next().value;
            race.competitorAdapted = item.DOI === source.optimized[0].doi;
          });
          try {
            const raw = await snapshot(feed, source.expected);
            verifyContinuity(result.feeds.frontiers.baseline, raw);
            check(
              race.competitorAdapted && race.responses === 1,
              "Missing competing reader",
            );
            race.subscriptionStayedRaw = true;
          } finally {
            stop();
          }
          await IOUtils.writeUTF8(config.root + "/revised", "1");
          attach();
        }
        for (const source of config.sources) {
          const row = result.feeds[source.id],
            feed = feeds.get(source.id);
          result.stage = source.id + " " + stage;
          await save();
          const revised = stage === "revised" && source.revision;
          const after = (row[stage] = await snapshot(
            feed,
            revised || source.optimized || source.expected,
          ));
          if (revised) {
            verifyRevision(row.repeat.items, after.items);
            verifyContinuity(row.repeat, {
              ...after,
              items: after.items.filter((item) =>
                row.repeat.items.some((old) => old.guid === item.guid),
              ),
            });
            check(
              feed.unreadCount ===
                row.repeat.items.filter((x) => !x.read).length + 1,
              "Arrival unread",
            );
          } else verifyContinuity(row.baseline, after);
          check(proto.parseAsync === original, "Hook still armed");
        }
      }
    } finally {
      detach();
    }
    for (const source of config.sources) {
      const row = result.feeds[source.id];
      result.stage = source.id + " disabled";
      const count = publishers.has(source.id) ? 3 : 0;
      check(
        row.stats.starts === count && row.stats.responses === count,
        "Unexpected processing count",
      );
      row.disabled = await snapshot(
        feeds.get(source.id),
        source.revisedOfficial ?? source.expected,
      );
      verifyContinuity(row.revised, row.disabled);
    }
    guard();
    result.stage = "endpoint";
    result.endpoint = await checkEndpoint(config.endpointXML);
  }
  result.stage = "verified";
}
