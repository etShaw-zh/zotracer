/* global URL */
import { safeFeedURL } from "../../src/dashboard/journal-preview.mjs";

const doi = /^\/10\.\d{4,9}\/[-._;():a-z0-9]+(?:\/[-._;():a-z0-9]+)*$/i;
const ojs =
  /^(\/(?:ojs\/)?index\.php\/[a-zA-Z0-9_-]+|\/red)(?:\/[a-z]{2}(?:[-_][A-Za-z]{2})?)?(\/.*)$/;

function article(feed, link) {
  const path = link.pathname;
  if (link.hostname === "doi.org") return doi.test(path);
  if (link.hostname !== feed.hostname) return false;
  if (feed.hostname === "link.springer.com")
    return (
      path.startsWith("/article/") && doi.test(path.slice("/article".length))
    );
  if (feed.hostname === "www.frontiersin.org") {
    const journal = /^\/journals\/([a-z0-9-]+)\/rss$/.exec(feed.pathname);
    const paper =
      /^(?:\/journals\/([a-z0-9-]+))?\/articles\/10\.3389\/[a-z0-9]+\.\d{4}\.\d+(?:\/full)?$/.exec(
        path,
      );
    return journal && paper && (!paper[1] || journal[1] === paper[1]);
  }
  // OJS can insert a locale on either URL. Keep the journal prefix exact.
  const source = ojs.exec(feed.pathname);
  const paper = ojs.exec(path);
  return (
    source &&
    paper &&
    source[1] === paper[1] &&
    /^\/gateway\/plugin\/WebFeedGatewayPlugin\/(?:rss2|atom)$/.test(
      source[2],
    ) &&
    /^\/article\/view\/[1-9]\d*$/.test(paper[2])
  );
}

// Report one public link for manual inspection. Never open article URLs here.
export function discoverySample(feedUrl, items) {
  const feed = safeFeedURL(feedUrl);
  if (!feed) return null;
  const source = new URL(feed);
  for (const item of items) {
    const link = safeFeedURL(item?.url);
    if (!link || link === feed || link.includes("?")) continue;
    if (article(source, new URL(link))) return link;
  }
  return null;
}
