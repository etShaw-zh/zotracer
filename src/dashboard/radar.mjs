import l10n from "./l10n.mjs";
import { renderRadarOptions } from "./radar-options.mjs";

const tr = (key, args) => l10n.t(key, args);
const label = (key, args) => tr("radar-" + key, args);
const errorKey = {
  feeds: "feeds-tip",
  approval: "ai-change",
  settings: "invalid",
  busy: "busy",
  unavailable: "unavailable",
};
const updates = "extensions.zotero.zotracer.updates.revision";
function dateText(day, full = false) {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const locale = l10n.locale();
  if (locale === "zh-CN") {
    const caption = date.toLocaleDateString(locale, {
      year: full ? "numeric" : undefined,
      month: "long",
      day: "numeric",
    });
    return (
      caption +
      "  " +
      date.toLocaleDateString(locale, { weekday: full ? "long" : "short" })
    );
  }
  return date.toLocaleDateString(
    locale,
    full
      ? { year: "numeric", month: "long", day: "numeric", weekday: "long" }
      : { month: "short", day: "numeric", weekday: "short" },
  );
}

export function attach(ui, zotero, win) {
  const node = (tag, cls, text) => ui.node(tag, cls, text);
  const div = (cls, text) => node("div", cls, text);
  const service = () => ui.manager.radar;
  const findJournals = () => ui.switchView("journal-radar");
  const host = () => ui.byId("discovery-insights");
  const toolbar = () => ui.byId("discovery-toolbar");
  let data,
    issue,
    panel = "latest",
    busy = false,
    disposed = false,
    more = false;
  let sequence = 0,
    revision = 0,
    observer,
    list,
    status,
    reader;
  const active = () => !disposed && ui.view === "insights";
  let suspended,
    updateDestination,
    visit = 0;
  ui.radarTab = () => panel;
  ui.radarTourState = () => ({
    panel,
    hasSources: data && data.sources.length > 0,
    hasModel: data && !!data.target,
  });
  function reset() {
    sequence++;
    revision++;
    suspended = updateDestination = null;
    panel = "latest";
    data = issue = list = reader = status = null;
  }
  function dispose() {
    reset();
    disposed = true;
    if (observer != null) zotero.Prefs.unregisterObserver(observer);
  }
  function message(text = "", error = false) {
    if (!status) return;
    status.hidden = !text;
    status.textContent = text;
    status.className = "radar-notice" + (error ? " is-error" : "");
  }
  function failed(error, fallback = "failed") {
    if (active())
      message(
        error?.message === "model"
          ? tr("ai-not-configured")
          : label(errorKey[error?.message] || fallback),
        true,
      );
  }
  function button(text, action, cls = "radar-link", icon) {
    const el = node("button", cls);
    el.type = "button";
    if (icon) el.append(ui.icon(icon));
    if (text) el.append(node("span", "", text));
    el.addEventListener("click", async () => {
      if (el.disabled) return;
      try {
        await action(el);
      } catch (error) {
        failed(error);
      }
    });
    return el;
  }
  function buildToolbar(actions) {
    const tools = div("radar-tools");
    const tabs = div("radar-tabs");
    for (const key of ["latest", "profile", "settings"]) {
      const tab = button(
        label(key),
        () => navigate(key),
        "radar-tab",
        { latest: "calendar", profile: "insights", settings: "settings" }[key],
      );
      tab.setAttribute("aria-pressed", String(panel === key));
      tab.setAttribute("data-radar-tab", key);
      tabs.append(tab);
    }
    tools.append(tabs);
    if (actions) tools.append(actions);
    if (
      panel === "latest" &&
      !reader?.querySelector(".radar-preview") &&
      data?.history.length
    ) {
      if (data.sources.length) {
        const scan = button(
          label(busy || data.busy ? "running" : "run"),
          scanNow,
          "radar-primary",
          "refresh",
        );
        scan.disabled = busy || data.busy;
        tools.append(scan);
      } else if (!data.issues) {
        tools.append(
          button(label("find-journals"), findJournals, "radar-primary"),
        );
      }
    }
    toolbar().hidden = false;
    toolbar().replaceChildren(tools);
    ui.updatePageTour?.();
  }
  function shell(actions) {
    list = reader = null;
    buildToolbar(actions);
    const container = node("section", "discovery-content-shell radar-shell");
    status = div("radar-notice");
    status.hidden = true;
    status.setAttribute("role", "status");
    container.append(status);
    host().replaceChildren(container);
    return container;
  }
  async function open(focus) {
    const ticket = ++sequence;
    const started = visit;
    const current = () => active() && ticket === sequence && started === visit;
    revision++;
    panel = "latest";
    try {
      const info = await service().overview();
      if (!current()) return;
      data = info;
      more = data.history.length === 30;
      const id = focus || data.history[0]?.id;
      // Notification links can refer to an issue outside the first page.
      if (focus && !data.history.some((row) => row.id === focus)) {
        while (more && data.history.at(-1).id > focus) {
          const rows = await service().list(data.history.length);
          if (!current()) return;
          more = rows.length === 30;
          data.history.push(...rows);
        }
      }
      const run = id ? await service().get(id) : null;
      if (!current()) return;
      issue = run;
      render();
      if (id && !issue) message(label("unavailable"), true);
      else if (data.error) failed(new Error(data.error));
      if (issue) await markRead(issue.id);
      if (!data?.busy) return;
      win.setTimeout?.(() => {
        if (current()) void open(focus);
      }, 2000);
    } catch (error) {
      if (!current()) return;
      data = null;
      shell().append(
        empty("failed", "feeds-tip", tr("discovery-retry"), () => open(focus)),
      );
    }
  }
  async function navigate(key, refreshProfile = false) {
    if (busy) return;
    if (key === "latest" || !data) return open(issue?.id);
    const ticket = ++sequence;
    const info = await service().overview();
    const profile =
      key === "profile" ? await service().profile(refreshProfile) : null;
    if (!active() || ticket !== sequence) return;
    data = info;
    panel = key;
    const controls = div("radar-option-actions");
    const container = shell(controls);
    updateDestination = renderRadarOptions(
      {
        ui,
        div,
        node,
        button,
        data,
        panel,
        controls,
        profile,
        refreshProfile: () => navigate("profile", true),
        save: async (settings, approval) => {
          const value = await service().configure(settings, approval);
          if (!active() || ticket !== sequence) return;
          data.settings = value;
          message(label("saved"));
        },
      },
      container,
    );
  }
  async function scanNow(btn) {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    const ticket = ++sequence;
    message(label("running"));
    try {
      const result = await service().refresh(true);
      if (active() && ticket === sequence) {
        busy = false;
        await open(result.id);
        if (
          active() &&
          issue?.id === result.id &&
          panel === "latest" &&
          data.target &&
          issue.aiStatus === "pending" &&
          data.settings.mode === "confirm"
        )
          await showPreview(issue, result.preview);
      }
    } catch (error) {
      if (ticket === sequence) failed(error);
    } finally {
      busy = false;
      btn.disabled = false;
      if (active() && panel === "latest") buildToolbar();
    }
  }
  function empty(title, copy, action, run) {
    const box = div("radar-empty");
    const ring = div("radar-ring");
    ring.setAttribute("aria-hidden", "true");
    ring.append(ui.icon("insights"));
    box.append(ring, node("h2", "", label(title)), node("p", "", label(copy)));
    if (action) box.append(button(action, run, "radar-primary"));
    return box;
  }
  function render() {
    const container = shell();
    if (!data.history.length) {
      const hasSources = !!data.sources.length;
      const box = hasSources
        ? empty(
            "start",
            "start-copy",
            label(data.busy ? "running" : "run"),
            scanNow,
          )
        : data.issues
          ? empty("failed", "feeds-tip", label("check"), () => open())
          : empty(
              "no-feeds",
              "feeds-tip",
              label("find-journals"),
              findJournals,
            );
      if (!hasSources && !data.issues)
        box.append(
          button(label("check"), () => open(), "radar-link", "refresh"),
        );
      if (hasSources && data.busy)
        box.querySelector(".radar-primary").disabled = true;
      container.append(box);
      return;
    }
    const spread = div("radar-spread");
    list = node("nav", "radar-dates");
    list.setAttribute("aria-label", label("latest"));
    reader = node("section", "radar-reader");
    reader.setAttribute("tabindex", "0");
    reader.setAttribute("aria-label", label("daily-title"));
    spread.append(list, reader);
    container.append(spread);
    drawDates(true);
    drawIssue();
  }
  async function markRead(id) {
    const row = data.history.find((row) => row.id === id);
    if (!row?.unread) return;
    try {
      await service().markRead(id);
    } catch (error) {
      ui.debug?.("radar mark read", error);
      return;
    }
    row.unread = false;
    if (active() && list) drawDates();
  }
  async function select(id) {
    const ticket = ++sequence;
    const run = await service().get(id);
    if (!active() || ticket !== sequence) return;
    if (!run) throw new Error("unavailable");
    issue = run;
    message();
    drawDates();
    drawIssue();
    await markRead(id);
  }
  function drawDates(reveal = false) {
    const scroll = list.scrollTop;
    const left = list.scrollLeft;
    const focused = win.document?.activeElement?.getAttribute?.("data-day");
    list.replaceChildren();
    let year, current;
    for (const row of data.history) {
      if (year !== row.day.slice(0, 4)) {
        year = row.day.slice(0, 4);
        list.append(node("h3", "radar-year", year));
      }
      const day = button(
        dateText(row.day),
        () => select(row.id),
        "radar-day" + (row.unread ? " is-unread" : ""),
      );
      const read = label(row.unread ? "unread-state" : "read-state");
      day.setAttribute("aria-label", dateText(row.day, true) + " · " + read);
      day.setAttribute("data-day", row.day);
      day.title = read;
      day.append(node("i", "radar-dot"));
      if (issue?.id === row.id) {
        day.setAttribute("aria-current", "date");
        current = day;
      }
      list.append(day);
      if (focused === row.day) day.focus?.({ preventScroll: true });
    }
    if (more)
      list.append(
        button(
          label("more"),
          async (el) => {
            el.disabled = true;
            const ticket = ++revision;
            try {
              const page = await service().list(data.history.length);
              if (!active() || !list || ticket !== revision) return;
              data.history.push(...page);
              more = page.length === 30;
              drawDates();
            } finally {
              el.disabled = false;
            }
          },
          "radar-link radar-more",
        ),
      );
    list.scrollTop = scroll;
    list.scrollLeft = left;
    if (reveal)
      current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
  // Keep a reader's place when the background task delivers a new issue.
  async function syncDates(firstPage) {
    if (!active() || panel !== "latest" || !data || busy) return;
    const ticket = ++revision;
    try {
      const rows = [];
      const previousLength = data.history.length;
      let hasMore;
      do {
        const page =
          !rows.length && Array.isArray(firstPage)
            ? firstPage
            : await service().list(rows.length);
        if (ticket !== revision || !active() || panel !== "latest") return;
        rows.push(...page);
        hasMore = page.length === 30;
      } while (
        hasMore &&
        (rows.length < previousLength || (issue && rows.at(-1).id > issue.id))
      );
      data.history = rows;
      more = hasMore;
      if (!list && rows.length) {
        issue = null;
        render();
      } else if (list) drawDates();
    } catch (error) {
      ui.debug?.("radar dates", error);
    }
  }
  try {
    observer = zotero.Prefs.registerObserver(updates, syncDates, true);
  } catch {
    /* Refreshed on the next visit. */
  }

  function canReview(run) {
    return (run.candidateIds || run.shortlist.map((e) => e.id)).some(
      (id) => data.feedback[id] !== "dismiss",
    );
  }
  function drawIssue() {
    reader.replaceChildren();
    buildToolbar();
    reader.scrollTop = 0;
    if (!issue) {
      const next = data.history[0];
      if (next)
        reader.append(
          empty("daily-title", "empty-history", dateText(next.day, true), () =>
            select(next.id),
          ),
        );
      return;
    }
    const run = issue;
    const page = div("radar-page");
    const heading = node("header", "radar-heading");
    const masthead = div("radar-row");
    const stamp = div("radar-stamp");
    const date = node("time", "radar-date", dateText(run.day, true));
    date.setAttribute("datetime", run.day);
    stamp.append(
      ui.icon("insights"),
      node("h2", "", label("daily-title")),
      date,
    );
    const time = new Date(run.createdAt).toLocaleTimeString(l10n.locale(), {
      hour: "2-digit",
      minute: "2-digit",
    });
    masthead.append(
      stamp,
      node("span", "radar-time", label("scan-time") + " " + time),
    );
    const overview = div("radar-row radar-overview");
    const stats = div("radar-stats");
    stats.append(
      node("strong", "", label("overview")),
      node(
        "span",
        "",
        label("counts", {
          feeds: run.feedCount,
          total: run.total,
          eligible: run.eligible ?? run.total,
          count: run.items.length,
        }),
      ),
    );
    overview.append(stats);
    if (run.aiStatus === "done")
      overview.append(
        node("span", "radar-mode", label("guide") + " · " + run.model),
      );
    else if (data.settings.mode !== "local" && !data.target)
      overview.append(
        button(
          tr("ai-settings-title"),
          () => ui.openAISettings?.(),
          "radar-link",
          "settings",
        ),
      );
    else if (data.settings.mode !== "local" && canReview(run)) {
      overview.append(
        button(
          label("review"),
          () => showPreview(run),
          "radar-link radar-review",
          "sparkles",
        ),
      );
    }
    heading.append(masthead, overview);
    if (run.digest?.overview)
      heading.append(node("p", "radar-synthesis", run.digest.overview));
    else if (run.aiStatus !== "done" && run.items.length) {
      const mode =
        data.settings.mode !== "local" && !data.target
          ? tr("ai-not-configured")
          : "";
      heading.append(
        node(
          "p",
          "radar-local-note",
          [label("local"), mode].filter(Boolean).join(" · "),
        ),
      );
    }
    if (run.failed.length || data.issues)
      heading.append(node("p", "radar-warning", label("partial")));
    if (run.aiStatus === "failed")
      heading.append(node("p", "radar-warning", label("ai-failed")));
    if (data.approvalNeeded)
      heading.append(node("p", "radar-warning", label("ai-change")));
    page.append(heading);
    if (!run.items.length && !run.digest?.overview) {
      const pending =
        data.target &&
        run.aiStatus !== "done" &&
        data.settings.mode !== "local" &&
        canReview(run);
      page.append(
        pending
          ? empty("ready", "ready-tip", label("profile"), () =>
              navigate("profile"),
            )
          : empty(
              run.total ? "no-match" : "no-new",
              "no-match-tip",
              label("profile"),
              () => navigate("profile"),
            ),
      );
    }
    let index = 0;
    for (const tier of ["priority", "watch", "explore"]) {
      const entries = run.items.filter((entry) => entry.tier === tier);
      if (!entries.length) continue;
      const section = node("section", "radar-section");
      const title = node("h3", "radar-section-title", label(tier));
      title.append(node("span", "", entries.length));
      section.append(title);
      // Fold secondary picks into topic groups in order of first appearance.
      const groups = new Map();
      for (const entry of entries) {
        const topic = tier === "watch" ? entry.topic : "";
        if (!groups.has(topic)) groups.set(topic, []);
        groups.get(topic).push(entry);
      }
      for (const [topic, group] of groups) {
        if (topic) section.append(node("h4", "radar-topic", topic));
        for (const entry of group) {
          const story = node(
            "article",
            "radar-story" + (topic ? " radar-mention" : ""),
          );
          renderStory(story, run, entry, index++);
          section.append(story);
        }
      }
      page.append(section);
    }
    for (const field of ["methods", "actions"]) {
      if (!run.digest?.[field]) continue;
      const section = node("section", "radar-section");
      section.append(
        node("h3", "radar-section-title", label(field)),
        node("p", "radar-synthesis", run.digest[field]),
      );
      page.append(section);
    }
    const footer = div("radar-footer");
    const remove = button(
      label("delete"),
      () => {
        footer.replaceChildren(
          button(tr("common-cancel"), () => footer.replaceChildren(remove)),
          button(
            label("delete-confirm"),
            async () => {
              await service().remove(run.id);
              if (active() && issue === run) await open();
            },
            "radar-link is-danger",
          ),
        );
      },
      "radar-link",
    );
    footer.append(remove);
    page.append(footer);
    reader.append(page);
  }
  function external(text, url, cls) {
    const a = node("a", cls, text);
    a.setAttribute("href", url);
    a.setAttribute("rel", "noopener noreferrer");
    a.title = label("read");
    const launch = async (event) => {
      event.preventDefault();
      if (event.button > 1) return;
      try {
        await zotero.launchURL(url);
      } catch {
        message(label("open-failed"), true);
      }
    };
    a.addEventListener("click", launch);
    a.addEventListener("auxclick", launch);
    return a;
  }
  function renderStory(section, run, entry, index) {
    const { paper, ai, id, references, matches } = entry;
    const feedback = data.feedback[id];
    const react = async (value, el) => {
      el.disabled = true;
      try {
        await service().feedback(run.id, id, value);
        if (!active() || issue !== run) return;
        data.feedback[id] = value;
        const preview = reader.querySelector?.(".radar-review");
        if (preview) preview.disabled = !canReview(run);
        renderStory(section, run, entry, index);
        section
          .querySelector?.(".radar-feedback button")
          ?.focus({ preventScroll: true });
      } finally {
        el.disabled = false;
      }
    };
    section.replaceChildren();
    if (feedback === "dismiss") {
      const hidden = div("radar-feedback");
      hidden.append(
        node("span", "", label("hidden")),
        button(label("undo"), (el) => react(null, el)),
      );
      section.append(hidden);
      return;
    }
    const url = service().url(paper.url, paper.doi);
    const title = node(entry.topic ? "h5" : "h4", "radar-paper");
    title.append(
      node("span", "radar-index", String(index + 1).padStart(2, "0")),
      url
        ? external(paper.title, url, "radar-title-link")
        : node("span", "", paper.title),
    );
    const byline = node("p", "radar-byline");
    const authors =
      paper.authors.slice(0, 5).join(l10n.locale() === "zh-CN" ? "、" : ", ") +
      (paper.authors.length > 5 ? " …" : "");
    const journal = paper.journal || paper.sources[0];
    if (journal) byline.append(node("span", "radar-journal", journal));
    if (paper.date) byline.append(node("span", "", paper.date));
    if (authors) byline.append(node("span", "radar-authors", authors));
    byline.title = [paper.sources.join(" · "), paper.authors.join(", ")]
      .filter(Boolean)
      .join(" · ");
    section.append(title, byline);
    const { supplement } = paper;
    if (supplement?.fields.length) {
      const fields = supplement.fields.map((key) => {
        if (key === "doi" || key === "issn") return key.toUpperCase();
        const name = tr("journal-" + key);
        return key === "date" && supplement.dateMeaning
          ? name + " (" + tr("journal-" + supplement.dateMeaning) + ")"
          : name;
      });
      const note = [tr("journal-supplemented"), ...fields];
      if (supplement.stale)
        note.push(
          tr("journal-cached", {
            date: new Date(supplement.verifiedAt).toLocaleString(l10n.locale()),
          }),
        );
      section.append(
        node("p", "radar-hint radar-supplement", note.join(" · ")),
      );
    }
    const brief = div("radar-brief");
    if (
      run.aiStatus !== "done" ? matches.length || !references.length : ai?.why
    ) {
      const why = briefLine(
        "why",
        ai?.why || (!matches.length ? label("cold") : ""),
      );
      if (matches.length && !ai?.why)
        why.append(node("span", "radar-keywords", matches.join(" · ")));
      brief.append(why);
    }
    if (ai && entry.topic) brief.append(node("p", "", ai.summary));
    else if (ai) {
      brief.append(
        briefLine("summary", ai.summary),
        briefLine("focus", ai.focus),
      );
    } else if (paper.abstract && run.aiStatus !== "done") {
      brief.append(abstractLine(paper.abstract));
    } else brief.append(node("p", "radar-hint", label("no-abstract")));
    section.append(brief);
    const row = div("radar-actions");
    if (!url) row.append(node("span", "radar-hint", label("no-link")));
    if (ai && paper.abstract) {
      const details = node("details", "radar-abstract");
      details.append(
        node("summary", "", label("abstract")),
        node("p", "", paper.abstract),
      );
      row.append(details);
    }
    if (references.length) row.append(related(references));
    const feedbackRow = div("radar-feedback");
    const useful = button(
      label("helpful"),
      (el) => react(feedback === "useful" ? null : "useful", el),
      "radar-link",
      feedback === "useful" ? "check" : null,
    );
    useful.setAttribute("aria-pressed", String(feedback === "useful"));
    feedbackRow.append(
      useful,
      button(label("dismiss"), (el) => react("dismiss", el)),
    );
    row.append(feedbackRow);
    section.append(row);
  }
  function briefLine(key, text) {
    const line = node("p", "radar-line");
    line.append(node("strong", "", label(key)));
    if (text) line.append(node("span", "", text));
    return line;
  }

  // A literal excerpt keeps local reports readable without guessing findings.
  function abstractLine(text) {
    const limit = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(text)
      ? 100
      : 220;
    const chars = Array.from(text);
    if (chars.length <= limit + 20) return briefLine("abstract", text);
    // Prefer a complete sentence. Do not split a word when the feed is in
    // a language that uses spaces.
    const head = chars.slice(0, limit).join("");
    const sentence = head.match(/^.*(?:[。！？]|[.!?](?=\s))/su)?.[0];
    const cut =
      sentence && sentence.length >= head.length / 2
        ? sentence
        : head.replace(/\s+[\p{Script=Latin}\p{N}-]+$/u, "").trimEnd();
    const details = node("details", "radar-excerpt");
    const summary = node("summary", "radar-line");
    const teaser = node("span", "radar-teaser");
    teaser.append(
      node("span", "", cut === sentence ? cut : cut + "…"),
      node("span", "radar-expand", label("expand")),
    );
    summary.append(
      node("strong", "", label("abstract")),
      teaser,
      node("span", "radar-collapse", label("collapse")),
    );
    details.append(summary, node("p", "", text));
    return details;
  }

  function related(references) {
    const links = node("details", "radar-related");
    links.append(
      node("summary", "", label("related") + " · " + references.length),
    );
    for (const ref of references) {
      const go = button(
        ref.title,
        async () => {
          try {
            const item = await zotero.Items.getByLibraryAndKeyAsync(
              ref.libraryId,
              ref.key,
            );
            if (!item || item.deleted) throw new Error();
            await ui.openArticle({ articleId: item.id });
          } catch {
            message(label("open-failed"), true);
          }
        },
        "radar-link",
        "book",
      );
      go.title = label("item");
      links.append(
        go,
        node(
          "p",
          "radar-hint",
          ref.relation ||
            label("visits", {
              days: ref.days,
              marks: ref.comments + ref.highlights,
              notes: ref.notes,
            }),
        ),
      );
    }
    return links;
  }
  async function showPreview(run, ready) {
    if (busy) return;
    const ticket = ++sequence;
    busy = true;
    let preview;
    message(label("running"));
    try {
      preview = ready || (await service().prepare(run.id));
    } finally {
      busy = false;
      if (active() && ticket === sequence) message();
    }
    if (!active() || ticket !== sequence) return;
    const body = JSON.parse(preview.content);
    const box = div("radar-page radar-preview");
    const controls = div("radar-row");
    controls.append(
      button("← " + label("back"), () => {
        if (!busy) drawIssue();
      }),
      button(
        label("send"),
        async (el) => {
          el.disabled = true;
          busy = true;
          message(label("generating"));
          try {
            const result = await service().confirm(run.id, preview.token);
            if (active() && ticket === sequence) await open(result.id);
          } catch (error) {
            if (ticket === sequence) {
              drawIssue();
              failed(error, "ai-failed");
            }
          } finally {
            busy = false;
            if (active()) buildToolbar();
          }
        },
        "radar-primary",
        "sparkles",
      ),
    );
    box.append(
      controls,
      node("h2", "", label("review")),
      node(
        "strong",
        "",
        preview.target.model + " · " + preview.target.endpoint,
      ),
      node("p", "", label("ai-data")),
    );
    box.append(
      node(
        "p",
        "radar-request-count",
        label("requests", {
          count: preview.requests,
          total: body.papers.length,
        }),
      ),
    );
    const profile = div("radar-preview-profile");
    profile.append(node("h3", "", label("profile")));
    for (const [field, values] of Object.entries({
      ...body.profile,
      pinned: body.pinned,
      muted: body.muted,
    })) {
      if (!values?.length) continue;
      const key =
        field === "representatives" || field === "methods"
          ? "profile-" + field
          : field;
      profile.append(
        briefLine(key, values.join(field === "representatives" ? "\n" : " · ")),
      );
    }
    box.append(profile);
    for (const paper of body.papers) {
      const details = node("details", "radar-preview-entry");
      const title = node("summary", "", paper.id + ". " + paper.title);
      if (paper.journal)
        title.append(node("span", "radar-hint", " · " + paper.journal));
      details.append(
        title,
        node("p", "", paper.abstract || label("no-abstract")),
      );
      if (paper.references?.length)
        details.append(briefLine("related", paper.references.join("\n")));
      box.append(details);
    }
    reader.replaceChildren(box);
    buildToolbar();
    reader.scrollTop = 0;
  }
  // The hidden Radar panel owns the draft. Keep its inputs and selection alive
  // during a visit to Settings or Journal Radar, without replaying user actions.
  ui.suspendRadar = () => {
    if (!data || busy) return reset();
    // Retire polls that would otherwise open the newest issue on our return.
    visit++;
    revision++;
    const send = reader
      ?.querySelector(".radar-preview")
      ?.querySelector(".radar-primary");
    if (send) send.disabled = true;
    suspended = {
      send,
      options: host().querySelector(".radar-options")?.scrollTop,
      article: reader?.scrollTop,
      dates: list?.scrollTop,
      dateOffset: list?.scrollLeft,
    };
  };
  ui.hasSuspendedRadar = () => !!suspended;
  async function resume() {
    const saved = suspended;
    suspended = null;
    const started = visit;
    const original = data;
    const current = () => active() && started === visit && original === data;
    try {
      const {
        target,
        approvalNeeded,
        busy: scanning,
        history,
        sources,
        issues,
      } = await service().overview();
      if (!current()) return;
      const changed =
        data.target?.model !== target?.model ||
        data.target?.endpoint !== target?.endpoint ||
        data.target?.provider !== target?.provider;
      data.target = target;
      data.approvalNeeded = approvalNeeded;
      data.issues = issues;
      // Never prune a draft selection based on a partial enumeration.
      if (panel === "latest" || !issues) data.sources = sources;
      if (panel === "latest") {
        data.busy = scanning;
        if (reader && changed) {
          drawIssue();
          if (saved?.send)
            message(
              target
                ? target.model + " · " + label("review")
                : tr("ai-not-configured"),
              true,
            );
        } else if (saved?.send) saved.send.disabled = false;
        else if (reader) buildToolbar();
        else if (!history.length) render();
        if (saved && reader) reader.scrollTop = saved.article;
        if (saved && list) {
          list.scrollTop = saved.dates;
          list.scrollLeft = saved.dateOffset;
        }
        // Resume the date list and busy indicator without opening or marking
        // a new issue read. The user may still be reading an older issue.
        await syncDates(history);
        if (!current()) return;
        if (scanning)
          win.setTimeout?.(() => {
            if (current() && !busy) void resume();
          }, 2000);
      } else {
        updateDestination?.(changed);
        const options = host().querySelector(".radar-options");
        if (options) options.scrollTop = saved.options;
      }
      ui.updatePageTour?.();
    } catch (error) {
      if (current()) failed(error);
    }
  }
  ui.resetRadar = reset;
  ui.renderRadar = () => {
    if (!active()) return;
    const focus = ui.radarFocus;
    delete ui.radarFocus;
    if (suspended && !focus) return resume();
    suspended = updateDestination = null;
    return open(focus);
  };
  win.addEventListener?.("unload", dispose, { once: true });
}

export default { attach };
