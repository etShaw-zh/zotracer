import l10n from "./l10n.mjs";

export const hidesPaper = (feedback) =>
  feedback === "dismiss" || feedback === "less";

export const profileLabels = {
  core: "core",
  recent: "recent",
  emerging: "emerging",
  methods: "profile-methods",
  representatives: "profile-representatives",
  pinned: "pinned",
  muted: "muted",
};

// Some RSS descriptions contain only a citation. Classify them for display
// without touching the stored abstract, ranking, or AI request payload.
export function isMetadataOnly(text) {
  const value = String(text ?? "")
    .trim()
    .replace(/\s+/gu, " ");
  if (!value || /\babstract\b|摘要|研究方法|研究结果|研究表明/iu.test(value))
    return false;
  // ScienceDirect places all three fields on one line. Accept initials in
  // the last field, but keep descriptions with sentences after the byline.
  const byline = value.match(
    /^(?:publication date|出版日期)\s*[:：].{1,120}?(?:source|来源)\s*[:：].{1,240}?(?:authors?|author\(s\)|作者)\s*[:：](.+)$/iu,
  );
  if (byline) {
    const names = byline[1].replace(/\b\p{L}\./gu, "");
    return !/[.!?。！？]\s*\p{L}/u.test(names);
  }
  const citation = value
    .replace(
      /(?:doi\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?10\.\d{4,9}\/\S+/giu,
      "",
    )
    .replace(
      /\b(?:vol(?:ume)?\.?|issue|no\.|pages?|pp?\.|article)\s*\d+\b/giu,
      "",
    )
    .replace(/第?\d+\s*[卷期页]/gu, "")
    .replace(
      /\b(?:publication date|available online|first published|published online|online first)\b|出版日期|在线发表/giu,
      "",
    )
    .replace(
      /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/giu,
      "",
    );
  return citation !== value && /\d/.test(value) && !/\p{L}/u.test(citation);
}

export function createRadarStories({
  ui,
  service,
  node,
  div,
  button,
  label,
  reader,
  data,
  state,
  current,
  canReview,
  briefLine,
  zotero,
  message,
}) {
  const stories = new Map();
  state.stories ??= Object.create(null);
  state.readingMode ??= "compact";
  const controls = div("radar-reading");
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", label("reading-mode"));
  const mode = div("radar-reading-mode");
  const modes = ["compact", "detailed"].map((key) => {
    const item = button(
      label(key),
      () => {
        state.readingMode = key;
        for (const story of stories.values()) {
          story.state.expanded = key === "detailed";
          story.update();
        }
        syncControls();
      },
      "radar-reading-button",
    );
    mode.append(item);
    return { item, key };
  });
  const all = button(
    "",
    () => {
      const rows = visible();
      const expand = rows.some((story) => !story.state.expanded);
      for (const story of rows) {
        story.state.expanded = expand;
        story.update();
      }
      syncControls();
    },
    "radar-link radar-reading-all",
  );
  controls.append(mode, all);
  function visible() {
    return [...stories.values()].filter(
      (story) => !story.dismissed && story.expandable,
    );
  }
  function syncControls() {
    const rows = visible();
    controls.hidden = !rows.length;
    all.hidden = rows.length < 2;
    const expanded = rows.every((story) => story.state.expanded);
    all.textContent = label(expanded ? "collapse-all" : "expand-all");
    for (const { item, key } of modes)
      item.setAttribute("aria-pressed", String(state.readingMode === key));
  }
  syncControls();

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
    const { paper, id, references, matches = [], reasons = [] } = entry;
    const saved = (state.stories[id] ??= {
      expanded: state.readingMode === "detailed",
    });
    const story = { state: saved, update };
    stories.set(id, story);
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
    const authorLine = node("span", "radar-authors", authors);
    if (authors) byline.append(authorLine);
    byline.title = [
      journal,
      paper.date,
      paper.sources.filter((name) => name !== journal).join(" · "),
      paper.authors.join(", "),
    ]
      .filter(Boolean)
      .join(" · ");

    const brief = div("radar-brief");
    brief.id = "radar-brief-" + index;
    const text = paper.abstract?.trim() || "";
    const citation = isMetadataOnly(text);
    const abstract = citation ? "" : text;
    const ai = abstract && entry.ai;
    // A local match is evidence for a recommendation, not a model's rationale.
    // Older issues only have an unclassified list of matching terms.
    if (reasons.length) {
      const cues = node("ul", "radar-matches");
      cues.setAttribute("aria-label", label("local-matches"));
      for (const reason of reasons) {
        const chip = node("li", "radar-match");
        const key =
          reason.kind === "feedback"
            ? "feedback-match"
            : profileLabels[reason.kind];
        chip.setAttribute("data-kind", reason.kind);
        chip.append(
          node("span", "", label(key)),
          node("strong", "", reason.label),
        );
        cues.append(chip);
      }
      brief.append(cues);
    }
    if (
      ai?.why ||
      (run.aiStatus !== "done" &&
        !reasons.length &&
        (matches.length || !references.length))
    ) {
      const why = briefLine(
        "why",
        ai?.why || (!matches.length ? label("cold") : ""),
      );
      if (matches.length && !ai?.why)
        why.append(node("span", "radar-keywords", matches.join(" · ")));
      why.setAttribute("data-part", "why");
      brief.append(why);
    }
    let application, excerpt;
    if (ai) {
      if (ai.summary)
        brief.append(
          entry.topic
            ? node("p", "radar-mention-summary", ai.summary)
            : briefLine("summary", ai.summary),
        );
      if (ai.focus) {
        application = briefLine("focus", ai.focus);
        brief.append(application);
      }
    } else if (abstract) {
      const local = abstractLine(abstract);
      if (local.className === "radar-excerpt") {
        // The original local teaser already has a keyboard-operable disclosure.
        // Treat it as the per-story switch instead of adding a second button.
        excerpt = local;
        local.addEventListener("toggle", () => {
          saved.expanded = local.open;
          update();
          syncControls();
        });
      }
      brief.append(local);
    } else {
      brief.append(
        node(
          "p",
          "radar-hint",
          label(citation ? "publication-only" : "no-abstract"),
        ),
      );
      // Older editions may contain AI notes written from citation fields.
      // Keep these separate from the original abstract.
      if (entry.ai) {
        const guide = node("details", "radar-saved-guide");
        guide.append(node("summary", "", label("guide")));
        for (const key of ["why", "summary", "focus"])
          if (entry.ai[key]) guide.append(briefLine(key, entry.ai[key]));
        brief.append(remember(guide, "guide"));
      }
    }

    function remember(details, key) {
      details.open = !!saved[key];
      details.addEventListener("toggle", () => {
        saved[key] = details.open;
      });
      return details;
    }
    const row = div("radar-actions");
    if (!url) row.append(node("span", "radar-hint", label("no-link")));
    story.expandable = !!(
      application ||
      excerpt ||
      (abstract &&
        (paper.authors.length > 1 || ai?.summary || abstract.length > 80))
    );
    const toggle = button(
      "",
      () => {
        saved.expanded = !saved.expanded;
        update();
        syncControls();
      },
      "radar-link radar-story-toggle",
    );
    toggle.setAttribute("aria-controls", brief.id);
    if (story.expandable && !excerpt) row.append(toggle);
    if (ai) {
      const details = node("details", "radar-abstract");
      details.append(
        node("summary", "", label("abstract")),
        node("p", "", abstract),
      );
      row.append(remember(details, "abstract"));
    }
    if (references.length) row.append(remember(related(references), "related"));

    function update() {
      const expanded = saved.expanded;
      section.setAttribute("data-reading", state.readingMode);
      section.setAttribute(
        "data-condensed",
        String(story.expandable && !expanded),
      );
      if (authors)
        authorLine.textContent =
          !expanded && story.expandable && paper.authors.length > 1
            ? paper.authors[0] + " …"
            : authors;
      if (application) application.hidden = !expanded;
      if (excerpt && excerpt.open !== expanded) excerpt.open = expanded;
      const caption = label(expanded ? "collapse-story" : "expand-story");
      toggle.textContent = caption;
      toggle.setAttribute("aria-label", caption + " · " + paper.title);
      toggle.setAttribute("aria-expanded", String(expanded));
    }

    const feedback = div("radar-feedback");
    const useful = button(label("helpful"), () => react("useful", useful));
    const dismiss = button(label("dismiss"), () => react("dismiss", dismiss));
    const more = button(label("more-like"), () => react("more", more));
    const less = button(label("less-like"), () => react("less", less));
    const undo = button(label("undo"), () => react(null, undo));
    const hidden = div("radar-feedback");
    const status = node("span", "");
    hidden.append(status, undo);
    feedback.append(useful, dismiss, more, less);
    row.append(feedback);

    function paint() {
      const value = data.feedback[id];
      story.dismissed = hidesPaper(value);
      useful.setAttribute("aria-pressed", String(value === "useful"));
      more.setAttribute("aria-pressed", String(value === "more"));
      if (story.dismissed) {
        status.textContent = label(value === "less" ? "hidden-less" : "hidden");
        section.replaceChildren(hidden);
      } else if (section.children[0] !== title) {
        section.replaceChildren(title, byline, brief, row);
      }
      update();
      syncControls();
    }
    async function react(value, origin) {
      if (data.feedback[id] === value) value = null;
      const buttons = [useful, dismiss, more, less, undo];
      for (const b of buttons) b.disabled = true;
      try {
        await service().feedback(run.id, id, value);
        if (!current()) return;
        if (value === null) delete data.feedback[id];
        else data.feedback[id] = value;
        const preview = reader.querySelector?.(".radar-review");
        if (preview) preview.disabled = !canReview(run);
        paint();
      } finally {
        for (const b of buttons) b.disabled = false;
        if (current()) {
          const target = story.dismissed
            ? undo
            : origin === undo
              ? useful
              : origin;
          target.focus?.({ preventScroll: true });
        }
      }
    }
    paint();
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

  return { controls, renderStory };
}
