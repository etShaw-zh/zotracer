/* global Zotero, Services, Components, setTimeout */
// Manual acceptance test inside the disposable profile. Do not export this
// from the product or install it in a normal profile.
export async function checkSubscriptions(sources, result, guard, save) {
  const check = (condition, label) => {
    if (!condition) throw Error(label);
  };
  const until = async (predicate, label) => {
    for (let i = 0; i < 450; i++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error(label);
  };
  const [first, second] = sources;
  const plugin = Zotero.ZoTracer;
  const api = plugin.JournalSubscriptions;
  const radar = plugin.DatabaseManager.getInstance().radar;
  const win = Zotero.getMainWindow();
  const windows = [];
  const count = () => Zotero.Feeds.getAll().length;
  const step = async (stage) => {
    guard();
    result.stage = stage;
    await save();
  };
  const action = (dashboard, id) =>
    dashboard.document.getElementById("journal-action-" + id);
  const ready = (dashboard, id, kind) => {
    const button = action(dashboard, id);
    return button?.classList.contains("journal-" + kind) && !button.disabled;
  };
  const settings = async () =>
    JSON.stringify((await radar.overview()).settings);
  try {
    await step("local settings");
    check(
      first && second && api?.supported() && !count(),
      "Expected a supported empty test profile",
    );
    const before = await radar.overview();
    guard();
    await radar.configure({
      ...before.settings,
      frequency: "manual",
      mode: "local",
      notify: false,
      feedIds: null,
    });
    const all = await settings();
    await step("two dashboards");
    for (let i = 0; i < 2; i++) {
      const dashboard = win.open(
        "chrome://zotracer/content/activityLog.xhtml",
        "zotracer-pilot-" + i,
        "chrome,centerscreen,resizable",
      );
      windows.push(dashboard);
      const find = (selector) => dashboard.document.querySelector(selector);
      await until(() => find(".nav-button.selected"), "Dashboard startup");
      if (i === 0) {
        find('.nav-button[data-view="insights"]').click();
        await until(
          () => find(".radar-empty .radar-primary"),
          "Find journals action",
        );
        find(".radar-empty .radar-primary").click();
      } else find('.nav-button[data-view="journal-radar"]').click();
      await until(
        () => ready(dashboard, first.id, "subscribe"),
        "Subscribe action",
      );
    }
    await step("concurrent subscribe");
    for (const w of windows) {
      guard();
      action(w, first.id).click();
    }
    await until(
      () => windows.every((w) => ready(w, first.id, "open")),
      "Subscription state",
    );
    const feed = Zotero.Feeds.getByURL(first.url);
    check(
      count() === 1 && feed?.libraryID,
      "Expected one matching subscription",
    );
    result.oneNativeFeed = true;
    check(!feed.lastCheckError && feed.lastCheck, "First refresh");
    check(
      all === (await settings()) && !(await radar.overview()).history.length,
      "Unexpected automatic scan or settings change",
    );
    await step("open native feed");
    guard();
    action(windows[0], first.id).click();
    await until(
      () => win.ZoteroPane.getSelectedLibraryID() === feed.libraryID,
      "Native feed selection",
    );
    result.opened = true;
    await step("local digest");
    guard();
    const run = await radar.refresh();
    result.first = {
      sources: run.feedCount,
      scanned: run.total,
      eligible: run.eligible,
      items: run.items.length,
    };
    check(
      run.aiStatus === "local" &&
        run.feedCount === 1 &&
        run.eligible > 0 &&
        run.items.length > 0,
      "Expected a local digest",
    );
    await step("explicit source selection");
    guard();
    await radar.configure({
      ...(await radar.overview()).settings,
      feedIds: [feed.libraryID],
    });
    const chosen = await settings();
    // Cancel only the chosen publisher's first refresh in the isolated
    // process. Exercise the real FeedReader error path without waiting
    // for an outage or changing network settings.
    await step("interrupted first refresh");
    const topic = "http-on-modify-request";
    const interrupt = (subject) => {
      const channel = subject.QueryInterface(
        Components.interfaces.nsIHttpChannel,
      );
      if (channel.URI.spec !== second.url) return;
      guard();
      result.interrupted = true;
      channel.cancel(Components.results.NS_BINDING_ABORTED);
    };
    let added;
    Services.obs.addObserver(interrupt, topic);
    try {
      added = await api.subscribe(second.id, second.url);
    } finally {
      Services.obs.removeObserver(interrupt, topic);
    }
    result.afterSave = {
      status: added.status,
      selection: added.selection,
      feeds: count(),
    };
    check(
      result.interrupted &&
        added.status === "refresh-failed" &&
        added.selection === "excluded" &&
        count() === 2,
      "Persisted subscription after failed refresh",
    );
    await until(() => ready(windows[0], second.id, "retry"), "Retry action");
    await step("retry subscription");
    action(windows[0], second.id).click();
    await until(
      () => windows.every((w) => ready(w, second.id, "open")),
      "Recovery",
    );
    const recovered = Zotero.Feeds.getByURL(second.url);
    check(
      recovered?.libraryID === added.libraryId &&
        !recovered.lastCheckError &&
        recovered.lastCheck &&
        count() === 2,
      "Retry must retain the same native feed",
    );
    result.retryPreservedId = true;
    check(chosen === (await settings()), "Subscription changed settings");
    guard();
    const next = await radar.refresh();
    result.selected = {
      sources: next.feedCount,
      scanned: next.total,
      excluded: added.selection === "excluded",
    };
    check(
      next.feedCount === 1 &&
        next.aiStatus === "local" &&
        next.items.every((item) => item.paper.libraryId === feed.libraryID),
      "Unexpected source in local digest",
    );
    await step("verified");
  } finally {
    guard();
    for (const dashboard of windows) dashboard?.close();
  }
}
