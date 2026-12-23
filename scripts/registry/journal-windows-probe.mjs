/* global Zotero, setTimeout */
// Only called after the disposable home, profile, data and marker checks.
// All three processes use the same synthetic library and a disabled network.
export async function checkJournalWindows(
  { phase, version },
  result,
  guard,
  save,
) {
  const plugin = Zotero.ZoTracer;
  const id = "frontiers-in-computer-science-all";
  const url = "https://www.frontiersin.org/journals/computer-science/rss";
  const pref = "extensions.zotero.zotracer.dashboard.journalRecommendations";
  const unlistedTitle = "Synthetic Journal of Local Recommendations";
  const windows = [];
  const initial = phase === "release";
  const retired = phase === "withdrawal";
  const check = (ok) => {
    if (!ok) throw Error("Journal window check failed");
  };
  const until = async (ok) => {
    for (let i = 0; i < 100; i++) {
      if (ok()) return;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    check(false);
  };
  const step = async (stage) => {
    guard();
    result.stage = stage;
    await save();
  };
  result.phase = phase;
  await step("binding");
  const rule = await plugin.Registry.feedRule(id, url);
  check(retired ? rule === null : rule?.version === version);
  const status = () => plugin.JournalSources.adaptation(id, url, "status");
  const state = await status();
  check(retired ? !state : state?.enabled === !initial);
  if (phase === "upgrade") check(state.fields.join() === "date");
  result.version = rule?.version ?? null;
  if (initial) {
    await step("synthetic articles");
    for (const n of [1, 1, 2, 3, 4]) {
      guard();
      const item = new Zotero.Item("journalArticle");
      item.setField("title", "Synthetic pilot " + n);
      if (n <= 2) {
        item.setField("publicationTitle", "Frontiers in Computer Science");
        item.setField("ISSN", "2624-9898");
      } else item.setField("publicationTitle", unlistedTitle);
      item.setField("DOI", "10.9999/zotracer-pilot-" + n);
      await item.saveTx();
    }
  }
  await step("deduplication");
  const { rows: matches, unlisted } = (
    await plugin.JournalSources.read()
  ).filter({
    recommendedOnly: true,
  });
  check(
    matches.length === 1 &&
      matches[0].source.sourceId === id &&
      matches[0].recommendation?.collected === 2,
  );
  result.collected = 2;
  check(
    unlisted.length === 1 &&
      unlisted[0].title === unlistedTitle &&
      unlisted[0].collected === 2,
  );
  result.unlisted = unlisted.length;
  try {
    await step("two dashboards");
    const find = (win, selector) => win.document.querySelector(selector);
    const summary = "#journal-summary-" + id;
    const only = "#journal-recommended-only";
    const control = ".journal-optimize";
    for (const width of [830, 1050]) {
      guard();
      const w = Zotero.getMainWindow().open(
        "chrome://zotracer/content/activityLog.xhtml",
        "zotracer-s314-" + width,
        "chrome,resizable,width=" + width + ",height=700",
      );
      windows.push(w);
      await until(() => find(w, ".nav-button.selected"));
      find(w, '.nav-button[data-view="journal-radar"]').click();
      await until(() => find(w, summary + " .journal-recommended"));
      const domains = find(w, "#journal-domains");
      domains.click();
      find(w, "#journal-find-field").dispatchEvent(
        new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      check(w.document.activeElement === domains);
      find(w, only).click();
      await until(
        () => w.document.querySelectorAll(".journal-summary").length === 1,
      );
      const local = find(w, ".journal-unlisted");
      check(
        local?.textContent.includes(unlistedTitle) &&
          local.querySelectorAll("button").length === 1 &&
          local.querySelector(".journal-request") &&
          find(w, "#journal-request-note"),
      );
      find(w, summary).click();
      await until(
        () =>
          find(w, ".journal-reason") &&
          find(w, ".journal-preview")?.disabled === false,
      );
      check(find(w, ".journal-verify-source"));
      const verify = find(w, "#journal-verify");
      check(verify);
      verify.click();
      await until(
        () =>
          find(w, ".journal-verification") &&
          !find(w, ".journal-verification").hidden &&
          find(w, ".journal-verify-manual"),
      );
      find(w, ".journal-verify-close").click();
      check(find(w, ".journal-verification").hidden);
      check(
        retired ? !find(w, control) : find(w, control)?.checked === !initial,
      );
      const list = find(w, "#journal-list");
      check(list.clientWidth > 0 && list.scrollWidth <= list.clientWidth + 1);
    }
    result.widths = windows.map((w) => w.innerWidth);
    const first = windows[0];
    if (initial) {
      await step("per-feed opt-in");
      const input = find(first, control);
      input.focus();
      input.click();
      await until(() => input.checked && !input.disabled);
      check((await status()).enabled);
      check(first.document.activeElement === input);
      await step("choice in the other window");
      await until(() => find(windows[1], control)?.checked);
    }
    await step("tool rescans");
    const open = windows.map((w) => find(w, ".journal-reason"));
    const tools = await Promise.all(
      ["skills", "connectors"].map((kind) => plugin.Tools.scan(kind)),
    );
    check(
      tools.every(
        (scan) => scan?.scannedAt && !scan.unavailable && !scan.local.length,
      ),
    );
    check(windows.every((w, i) => find(w, ".journal-reason") === open[i]));
    result.tools = tools.length;
    await step("opt-out");
    Zotero.Prefs.set(pref, false, true);
    await until(() =>
      windows.every(
        (w) =>
          find(w, only)?.disabled &&
          !find(w, only).checked &&
          !find(w, ".journal-recommended") &&
          !find(w, ".journal-unlisted") &&
          !find(w, ".journal-reason"),
      ),
    );
    check(retired ? !(await status()) : (await status()).enabled);
    await step("restore");
    Zotero.Prefs.set(pref, true, true);
    await until(() =>
      windows.every(
        (w) =>
          find(w, summary + " .journal-recommended") &&
          find(w, ".journal-request"),
      ),
    );
    check(!Zotero.Feeds.getAll().length);
    await step("verified");
  } finally {
    guard();
    for (const w of windows) w?.close();
  }
}
