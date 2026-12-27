import l10n from "./l10n.mjs";
import {
  createRadarStories,
  hidesPaper,
  profileLabels,
} from "./radar-story.mjs";
import { previewPapers, scanSummary, sectionBar } from "./radar-reader.mjs";
import { renderRadarOptions } from "./radar-options.mjs";
import { attachProfile } from "./profile.mjs";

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
  const number = (value) => ui.number(value);
  const service = () => ui.manager.radar;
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
  // Keep only presentation state while the reader is in Radar, never article
  // text, prepared AI requests, user credentials or a model grant.
  const readings = new Map();
  let leadObserver,
    drafts = {},
    unreadOnly = false,
    reading;
  function rememberPosition() {
    leadObserver?.disconnect();
    leadObserver = null;
    if (reader && reading) reading.scrollTop = reader.scrollTop;
    reading = null;
  }
  function reset() {
    rememberPosition();
    readings.clear();
    reading = null;
    drafts = {};
    unreadOnly = false;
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
  function button(text, action, cls = "radar-link", icon, onError = failed) {
    const el = node("button", cls);
    el.type = "button";
    if (icon) el.append(ui.icon(icon));
    if (text) el.append(node("span", "", text));
    el.addEventListener("click", async () => {
      if (el.disabled) return;
      try {
        await action(el);
      } catch (error) {
        onError(error);
      }
    });
    return el;
  }
  const openProfile = () => ui.switchView("profile");
  attachProfile(ui, {
    node,
    div,
    button,
    service,
    active: () => !disposed && ui.view === "profile",
    changed() {
      // A fresh profile invalidates the content prepared for AI confirmation.
      if (suspended?.send) suspended.profileChanged = true;
      if (active() && reader?.querySelector(".radar-preview")) {
        drawIssue();
        message(label("profile-refresh-needed"));
      }
    },
  });
  function buildToolbar(actions) {
    const tools = div("radar-tools");
    const tabs = div("radar-tabs");
    for (const key of ["latest", "settings"]) {
      const tab = button(
        label(key),
        () => navigate(key),
        "radar-tab",
        key === "latest" ? "calendar" : "settings",
      );
      tab.setAttribute("aria-pressed", String(panel === key));
      tab.setAttribute("data-radar-tab", key);
      tabs.append(tab);
    }
    const profileLink = button(
      label("open-profile"),
      openProfile,
      "radar-link",
      "profile",
    );
    profileLink.id = "radar-open-profile";
    tools.append(tabs, profileLink);
    if (actions) tools.append(actions);
    if (
      panel === "latest" &&
      !reader?.querySelector(".radar-preview") &&
      data?.sources.length &&
      data.history.length
    ) {
      const scan = button(
        label(busy || data.busy ? "running" : "run"),
        scanNow,
        "radar-primary",
        "refresh",
      );
      scan.disabled = busy || data.busy;
      tools.append(scan);
    }
    toolbar().hidden = false;
    toolbar().replaceChildren(tools);
    ui.updatePageTour?.();
  }
  function shell(actions) {
    rememberPosition();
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
  async function navigate(key) {
    if (busy) return;
    if (key === panel && key !== "latest") return;
    if (key === "latest" || !data) return open(issue?.id);
    const ticket = ++sequence;
    const info = await service().overview({ schedule: true });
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
        drafts,
        save: async (settings, approval) => {
          const value = await service().configureSchedule(settings, approval);
          if (disposed || ticket !== sequence) return;
          data.settings = value;
          message(label("saved"));
          try {
            const info = await service().overview();
            if (!disposed && ticket === sequence) data.nextRun = info.nextRun;
          } catch (error) {
            ui.debug?.("radar schedule", error);
          }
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
        : empty("no-feeds", "feeds-tip", label("check"), () => open());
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
    const hadFilterFocus = win.document?.activeElement?.id === "radar-unread";
    const unread = button(
      label("unread-only"),
      () => {
        unreadOnly = !unreadOnly;
        list.scrollTop = list.scrollLeft = 0;
        drawDates(!unreadOnly);
      },
      "radar-unread",
    );
    unread.id = "radar-unread";
    unread.setAttribute("aria-pressed", String(unreadOnly));
    list.replaceChildren(unread);
    let year, current;
    for (const row of data.history) {
      if (unreadOnly && !row.unread) continue;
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
      const picks = row.count
        ? tr("report-change-articles", { count: number(row.count) })
        : label("no-picks");
      const accessibleCount = row.count
        ? tr(row.count === 1 ? "count-articles-one" : "count-articles-other", {
            count: number(row.count),
          })
        : picks;
      day.setAttribute(
        "aria-label",
        [dateText(row.day, true), accessibleCount, read].join(" · "),
      );
      day.setAttribute("data-day", row.day);
      day.title = read;
      day.append(node("span", "radar-count", picks), node("i", "radar-dot"));
      if (issue?.id === row.id) {
        day.setAttribute("aria-current", "date");
        current = day;
      }
      list.append(day);
      if (focused === row.day) day.focus?.({ preventScroll: true });
    }
    if (
      hadFilterFocus ||
      (unreadOnly &&
        focused &&
        !data.history.some((row) => row.day === focused && row.unread))
    )
      unread.focus?.({ preventScroll: true });
    if (unreadOnly && !year && !more)
      list.append(node("p", "radar-unread-empty", label("unread-empty")));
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

  function reviewIds(run) {
    return run.candidateIds ?? (run.shortlist ?? run.items).map((e) => e.id);
  }
  function canReview(run) {
    return reviewIds(run).some((id) => !hidesPaper(data.feedback[id]));
  }
  function profileFields(profile) {
    const fields = node("dl", "radar-profile-fields");
    for (const [field, key] of Object.entries(profileLabels)) {
      const values = profile?.[field];
      if (!Array.isArray(values) || !values.length) continue;
      fields.append(
        node("dt", "", label(key)),
        node("dd", "", values.join(field === "representatives" ? "\n" : " · ")),
      );
    }
    return fields;
  }
  function drawIssue() {
    rememberPosition();
    reader.onscroll = null;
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
    const revisionKey = [run.createdAt, run.aiStatus].join("/");
    if (readings.get(run.id)?.revisionKey !== revisionKey)
      readings.set(run.id, { revisionKey, scrollTop: 0 });
    const state = (reading = readings.get(run.id));
    const page = div("radar-page");
    const heading = node("header", "radar-heading");
    const masthead = div("radar-row");
    const stamp = div("radar-stamp");
    const date = node("time", "radar-date", dateText(run.day, true));
    date.setAttribute("datetime", run.day);
    const title = node("h2", "radar-daily-title", label("daily-title"));
    title.append(date);
    stamp.append(ui.icon("insights"), title);
    const time = new Date(run.createdAt).toLocaleTimeString(l10n.locale(), {
      hour: "2-digit",
      minute: "2-digit",
    });
    masthead.append(
      stamp,
      node("span", "radar-time", label("scan-time") + " " + time),
    );
    const overview = div("radar-mode-summary");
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
    else if (data.settings.mode !== "local" && reviewIds(run).length) {
      const review = button(
        label("review"),
        () => showPreview(run),
        "radar-link radar-review",
        "sparkles",
      );
      review.disabled = !canReview(run);
      overview.append(review);
    }
    masthead.append(overview);
    heading.append(
      masthead,
      ...scanSummary({ run, data, node, div, label, number, state }),
    );
    // Always use the saved issue, never today's settings, for a past profile.
    const fields = profileFields(run.profile);
    if (fields.children.length) {
      const snapshot = node("details", "radar-issue-profile");
      snapshot.open = !!state.showProfile;
      snapshot.addEventListener("toggle", () => {
        state.showProfile = snapshot.open;
      });
      snapshot.append(node("summary", "", label("issue-profile")), fields);
      heading.append(snapshot);
    }
    if (run.digest?.overview) {
      const lead = node("p", "radar-synthesis", run.digest.overview);
      const summary = div("radar-lead");
      lead.id = "radar-lead-text";
      const toggle = button(
        "",
        () => {
          state.fullLead = !state.fullLead;
          updateLead();
        },
        "radar-link radar-lead-toggle",
      );
      toggle.setAttribute("aria-controls", lead.id);
      function updateLead() {
        lead.setAttribute("data-compact", String(!state.fullLead));
        toggle.setAttribute("aria-expanded", String(!!state.fullLead));
        toggle.textContent = label(
          state.fullLead ? "collapse-story" : "expand-story",
        );
      }
      updateLead();
      summary.append(lead, toggle);
      heading.append(summary);
    } else if (run.aiStatus !== "done" && run.items.length) {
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
      if (pending)
        page.append(
          empty("ready", "ready-tip", label("open-profile"), openProfile),
        );
      else if (!run.total)
        page.append(
          empty("no-new", "no-new-tip", label("settings"), () =>
            navigate("settings"),
          ),
        );
      else if (!run.eligible)
        page.append(
          empty("no-match", "no-match-tip", label("open-profile"), openProfile),
        );
      else
        page.append(
          empty("no-picks", "no-picks-tip", label("open-profile"), openProfile),
        );
    }
    const { renderStory, controls } = createRadarStories({
      ui,
      service,
      node,
      div,
      button,
      label,
      reader,
      data,
      state,
      current: () => active() && issue === run && panel === "latest",
      canReview,
      briefLine,
      zotero,
      message,
    });
    const navigation = sectionBar({
      node,
      div,
      button,
      label,
      controls,
      reader,
    });
    if (run.digest?.overview && run.items.length)
      navigation.link(title, "overview");
    page.append(navigation.bar);
    let index = 0;
    for (const tier of ["priority", "watch", "explore"]) {
      const entries = run.items.filter((entry) => entry.tier === tier);
      if (!entries.length) continue;
      const section = node("section", "radar-section");
      const title = node("h3", "radar-section-title", label(tier));
      title.append(node("span", "", entries.length));
      section.append(title);
      navigation.link(title, tier, entries.length);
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
      const heading = node("h3", "radar-section-title", label(field));
      navigation.link(heading, field);
      section.append(heading, node("p", "radar-synthesis", run.digest[field]));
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
              readings.delete(run.id);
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
    const lead = heading.querySelector(".radar-lead");
    if (lead) {
      const text = lead.querySelector(".radar-synthesis");
      const toggle = lead.querySelector(".radar-lead-toggle");
      if (win.ResizeObserver) {
        const layout = () => {
          toggle.hidden =
            !state.fullLead && text.scrollHeight <= text.clientHeight + 1;
        };
        layout();
        leadObserver = new win.ResizeObserver(layout);
        leadObserver.observe(text);
      } else toggle.hidden = false;
    }
    reader.scrollTop = state.scrollTop;
    navigation.mount();
  }
  function briefLine(key, text) {
    const line = node("p", "radar-line");
    line.append(node("strong", "", label(key)));
    if (text) line.append(node("span", "", text));
    return line;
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
    profile.append(
      node("h3", "", label("profile")),
      profileFields({
        ...body.profile,
        pinned: body.pinned,
        muted: body.muted,
      }),
    );
    box.append(profile);
    rememberPosition();
    reader.onscroll = null;
    previewPapers({
      box,
      controls,
      papers: body.papers,
      button,
      node,
      div,
      briefLine,
      label,
      tr,
      reader,
      number,
    });
    reader.replaceChildren(box);
    buildToolbar();
    reader.scrollTop = 0;
  }
  // The hidden Radar panel owns the draft. Keep its inputs and selection alive
  // across dashboard navigation, without saving or replaying any user actions.
  ui.suspendRadar = (destination = "settings") => {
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
      destination,
      options: host().querySelector(".radar-options")?.scrollTop,
      article: reader?.scrollTop,
      dates: list?.scrollTop,
      dateOffset: list?.scrollLeft,
    };
  };
  ui.hasSuspendedRadar = () => suspended?.destination === "settings";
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
        feedback,
        history,
      } = await service().overview();
      if (!current()) return;
      const changed =
        data.target?.model !== target?.model ||
        data.target?.endpoint !== target?.endpoint ||
        data.target?.provider !== target?.provider;
      data.target = target;
      data.approvalNeeded = approvalNeeded;
      if (panel === "latest") {
        data.busy = scanning;
        // Feedback can change a paper's visibility and the input for a staged
        // digest, even when the configured model hasn't changed.
        const feedbackChanged =
          feedback &&
          (Object.keys(feedback).length !== Object.keys(data.feedback).length ||
            Object.keys(feedback).some(
              (id) => feedback[id] !== data.feedback[id],
            ));
        if (feedback) data.feedback = feedback;
        const refresh = changed || saved?.profileChanged || feedbackChanged;
        if (reader && refresh) {
          drawIssue();
          if (saved?.profileChanged || (saved?.send && feedbackChanged))
            message(label("profile-refresh-needed"));
          else if (saved?.send)
            message(
              target
                ? target.model + " · " + label("review")
                : tr("ai-not-configured"),
              true,
            );
        } else if (saved?.send) saved.send.disabled = false;
        else if (reader) buildToolbar();
        else if (!history.length) render();
        if (saved && reader && !(saved.send && refresh))
          reader.scrollTop = saved.article;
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
        if (options && saved) options.scrollTop = saved.options;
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
    if (!focus && data && panel === "settings") return;
    suspended = updateDestination = null;
    return open(focus);
  };
  win.addEventListener?.("unload", dispose, { once: true });
}

export default { attach };
