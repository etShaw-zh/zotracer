/* global Zotero, IOUtils, setTimeout */
// Only synthetic local fixtures enter this probe. Never record field values
// when checking the catalog, live feeds or user-supplied replay files.
function check(condition, stage) {
  if (!condition) throw Error(stage);
}

function field(row, key) {
  if (key === "authors")
    return row.authors.map((a) =>
      typeof a === "string"
        ? a
        : [a.firstName, a.lastName].filter(Boolean).join(" "),
    );
  const value = String(row[key] ?? "").trim();
  if (key === "date") return value.slice(0, 10);
  if (key === "abstract" && value === "null") return "";
  return value;
}

// Match by article URL, independent of publisher order and Zotero's item sort.
export function verifySnapshot(expected, { native, radar }) {
  check(
    expected.length &&
      native.length === expected.length &&
      radar.length === expected.length &&
      new Set(expected.map((row) => row.url)).size === expected.length,
    "Article count",
  );
  const mismatches = new Set();
  for (const article of expected) {
    const item = native.find((i) => i.url === article.url);
    const paper = radar.find((p) => p.url === article.url);
    check(
      item && paper && paper.itemId === item.id && paper.key === item.key,
      "Radar mapping",
    );
    for (const [key, value] of Object.entries(article)) {
      if (key === "radar") continue;
      if (JSON.stringify(field(item, key)) !== JSON.stringify(value))
        mismatches.add("native." + key);
      if (["issn", "volume", "issue", "pages"].includes(key)) continue;
      if (
        JSON.stringify(field(paper, key)) !==
        JSON.stringify(article.radar?.[key] ?? value)
      )
        mismatches.add("radar." + key);
    }
  }
  check(!mismatches.size, [...mismatches].join(", "));
}

export function verifyRevision(before, after) {
  check(after.length === before.length + 1, "Expected one addition");
  for (const key of ["id", "key", "guid", "url"])
    check(
      new Set(after.map((item) => item[key])).size === after.length,
      "Duplicate " + key,
    );
  let corrected = false;
  for (const old of before) {
    const item = after.find((entry) => entry.url === old.url);
    check(
      item &&
        item.id === old.id &&
        item.key === old.key &&
        item.guid === old.guid,
      "Changed ID",
    );
    if (item.title !== old.title) corrected = true;
  }
  check(corrected, "Missing title correction");
}

function digest(run, total, expected) {
  const urls = run.items.map((entry) => entry.paper.url);
  check(
    run.aiStatus === "local" &&
      run.total === total &&
      !run.failed.length &&
      run.eligible === expected.length &&
      urls.length === expected.length &&
      expected.every((paper) => urls.includes(paper.url)),
    "Unexpected recommendations on " + run.day,
  );
  return { day: run.day, total, eligible: run.eligible, urls };
}

export async function checkAdapters(
  config,
  result,
  {
    guard,
    save,
    refresh,
    compareRefreshes,
    scanRadarSources,
    readSubscriptionSources,
  },
) {
  const radar = Zotero.ZoTracer.DatabaseManager.getInstance().radar;
  const adapted = [];
  result.feeds = [];
  async function snapshot(feed, native, expected) {
    const sources = (await readSubscriptionSources()).sources.filter(
      (s) => s.libraryId === feed.libraryID,
    );
    const before = feed.unreadCount;
    const scan = await scanRadarSources(sources, {}, Date.now(), () => false);
    check(
      scan.scanned === 1 && !scan.failed.length && feed.unreadCount === before,
      "Radar scan",
    );
    const data = { native, radar: scan.candidates };
    // Keep all publisher diagnostics in one report even if a field is wrong.
    try {
      verifySnapshot(expected, data);
    } catch (error) {
      data.mismatch = error.message;
    }
    return data;
  }

  for (const source of config.sources) {
    guard();
    const { id, url, expected, revision } = source;
    check(/^http:\/\/127\.0\.0\.1:\d+\/[a-z0-9-]+$/.test(url), "Nonlocal feed");
    const row = { id };
    result.feeds.push(row);
    result.stage = id;
    const feed = new Zotero.Feed({ name: id, url });
    await feed.saveTx();
    const first = await refresh(feed);
    const second = await refresh(feed);
    row.initial = await snapshot(feed, second, expected);
    const { stableIds, deduplicated } = compareRefreshes(first, second);
    check(stableIds && deduplicated, "Repeat refresh");
    row.stableIds = true;
    if (revision) adapted.push({ row, feed, expected, revision });
    await save();
  }

  result.stage = "first digest";
  const original = adapted.flatMap((s) => s.expected);
  const revised = adapted.flatMap((s) => s.revision);
  const arrivals = revised.filter(
    (p) => !original.some((old) => old.url === p.url),
  );
  guard();
  const settings = await radar.configure({
    ...(await radar.overview()).settings,
    mode: "local",
    frequency: "manual",
    notify: false,
    feedIds: adapted.map((s) => s.feed.libraryID),
    // Include all fixtures, even on a cold profile with no reading history.
    pinned: [...original, ...revised].map((paper) => paper.title),
  });
  // Backdate only the first issue label. The bundled plugin reads real local
  // timestamps, persists its cursors and recommends again within the overlap.
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const day = [
    yesterday.getFullYear(),
    yesterday.getMonth() + 1,
    yesterday.getDate(),
  ]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  // SQLite stores dateAdded to whole seconds. Ensure a scan starting exactly
  // at the previous cursor would miss the originals without the overlap.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  guard();
  const { run, cursors } = await radar.collect(settings, day, null);
  guard();
  await radar.store((repository) => repository.save(run, cursors, false));
  result.first = digest(await radar.get(run.id), original.length, original);

  guard();
  await IOUtils.writeUTF8(config.root + "/revised", "1");
  result.changedWithoutDOI = false;
  for (const { row, feed, revision } of adapted) {
    result.stage = row.id + " revision";
    const updated = await refresh(feed);
    row.updated = await snapshot(feed, updated, revision);
    verifyRevision(row.initial.native, updated);
    result.changedWithoutDOI ||= row.initial.radar.some(
      (old) =>
        !old.doi &&
        run.items.some(
          ({ paper, id }) =>
            paper.itemId === old.itemId && /^(title|year):/.test(id),
        ) &&
        row.updated.radar.some(
          (next) =>
            next.key === old.key && !next.doi && next.title !== old.title,
        ),
    );
  }
  check(result.changedWithoutDOI, "Expected a corrected article without DOI");

  result.stage = "second digest";
  guard();
  const second = await radar.refresh();
  check(
    second.day !== day &&
      adapted.every(({ feed, row }) => {
        const cutoff = second.initialCursors[feed.libraryID];
        return (
          cutoff === cursors[feed.libraryID] &&
          row.initial.radar.every(
            ({ addedAt }) => addedAt < cutoff && addedAt >= cutoff - 7200000,
          )
        );
      }),
    "Daily cursor",
  );
  result.second = digest(await radar.get(second.id), revised.length, arrivals);
  for (const row of result.feeds) {
    const mismatch = row.initial.mismatch || row.updated?.mismatch;
    check(!mismatch, row.id + " " + mismatch);
  }
  result.stage = "verified";
}
