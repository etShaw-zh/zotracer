import { reportJournalTitle } from "./report-model.mjs";

export function renderReportSections({ ui, doc, report, tr, articleLink }) {
  const sections = [];

  function el(tag, cls, text) {
    const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function card(key, count) {
    const section = el("section", "card report-card report-section");
    const head = el("div", "card-heading");
    const title = el("h2", "", tr(key));
    if (count)
      title.append(el("span", "report-section-count", ui.number(count)));
    head.append(title);
    section.append(head);
    return { section, head };
  }

  function renderFocusGrid() {
    const grid = el("div", "report-focus-grid report-sources");
    for (const dimension of ["collections", "tags", "authors", "journals"]) {
      const entries = report.focus[dimension];
      if (!entries?.length) continue;
      const { section } = card(
        "report-focus-" + dimension,
        report.metrics?.[dimension],
      );
      const tags = dimension === "tags";
      const list = el("ol", tags ? "report-tag-cloud" : "report-source-list");
      const max = Math.max(
        ...entries.map((entry) => entry.total ?? entry.count),
      );
      for (const entry of entries) {
        const row = el("li");
        const button = el("button", "report-source");
        button.type = "button";
        const name =
          dimension === "journals"
            ? reportJournalTitle(entry, tr)
            : (entry.name ?? entry.title);
        const total = entry.total ?? entry.count;
        const count = tr(
          total === 1 ? "count-activities-one" : "count-activities-other",
          { count: ui.number(total) },
        );
        const label = [entry.path || name, count];
        const stats = el("span", "report-source-stats");
        stats.append(el("strong", "report-source-count", count));
        if (entry.delta) {
          const change = (entry.delta > 0 ? "+" : "") + ui.number(entry.delta);
          const compare = tr(
            report.previousRange?.equalElapsed
              ? "report-compare-to-date"
              : "report-compare-previous",
          );
          label.push(compare + " " + change);
          stats.append(
            el(
              "span",
              "report-delta-inline " + (entry.delta > 0 ? "up" : "down"),
              change,
            ),
          );
        }
        button.append(el("span", "report-source-name", name), stats);
        if (tags) {
          button.dataset.prominent = String(total === max);
        } else {
          const track = el("span", "report-source-track");
          const fill = el("span", "report-source-fill");
          fill.style.width = (total / max) * 100 + "%";
          track.append(fill);
          button.append(track);
        }
        button.title = [...label, tr("breakdown-view-activity")].join(" · ");
        button.setAttribute("aria-label", button.title);
        button.addEventListener("click", () =>
          ui.openReportActivities(report, { dimension, entry }),
        );
        row.append(button);
        list.append(row);
      }
      section.append(list);
      grid.append(section);
    }
    if (grid.children.length) sections.push(grid);
  }

  function excerptRow(article, ex) {
    const row = el("div", "report-excerpt");
    if (ex.color) {
      const dot = el("span", "report-color-dot");
      dot.style.background = ex.color;
      row.append(dot);
    }
    const body =
      ex.comment && ex.text
        ? `${ex.comment} — “${ex.text}”`
        : ex.comment || ex.text;
    const annotation =
      ex.kind === "annotation" && (ex.annotationKey || ex.annotationId);
    const note =
      ex.kind === "note" && (ex.noteId || (ex.noteKey && article.libraryId));
    const text =
      annotation || note
        ? el("button", "operation-excerpt operation-excerpt-link")
        : el("p", "operation-excerpt");
    if (ex.annotationTitle)
      text.append(
        el("strong", "annotation-heading", "AI · " + ex.annotationTitle),
      );
    text.append(el("span", "annotation-original", body));
    if (annotation || note) {
      text.type = "button";
      text.title = tr(annotation ? "open-annotation-title" : "open-in-zotero");
      text.addEventListener("click", () =>
        ui.openArticle(
          note
            ? {
                articleId: ex.noteId,
                articleKey: ex.noteKey,
                libraryId: article.libraryId,
              }
            : {
                articleId: article.articleId,
                articleKey: article.articleKey,
                libraryId: article.libraryId,
                attachmentId: ex.attachmentId,
                attachmentKey: ex.attachmentKey,
                annotationId: ex.annotationId,
                annotationKey: ex.annotationKey,
              },
        ),
      );
    }
    row.append(text);
    return row;
  }

  function renderFocusedArticlesCard() {
    const articles = report.focusedArticles;
    if (!articles.length) return;
    const { section, head } = card("report-section-articles");
    const list = el("div", "report-article-list");
    const leader = report.mostRevisitedArticle;
    const groups = [];
    const all = el("button", "text-button report-toggle-all");
    const allExpanded = () => groups.every(({ box }) => !box.hidden);
    function updateAll() {
      all.textContent = tr(
        allExpanded()
          ? "report-excerpts-collapse-all"
          : "report-excerpts-expand-all",
      );
    }
    function setExpanded({ toggle, box }, expanded) {
      toggle.setAttribute("aria-expanded", String(expanded));
      box.hidden = !expanded;
    }

    for (const [index, article] of articles.entries()) {
      const row = el("article", "report-article-item");
      const summary = el("div", "report-article-summary");
      const info = el("div", "report-article-info");
      const meta = [article.authors.slice(0, 2).join(", "), article.journal];
      for (const [key, count] of [
        ["active-days", article.activeDays],
        ["annotations", article.annotations],
        ["notes", article.notes],
      ]) {
        if (count) meta.push(tr("report-kpi-" + key) + " " + ui.number(count));
      }
      const line = el(
        "p",
        "report-article-meta",
        meta.filter(Boolean).join(" · "),
      );
      if (leader && article.id === leader.id)
        line.append(
          el("span", "report-revisit-leader", tr("report-revisit-leader")),
        );
      info.append(articleLink(article), line);
      summary.append(info);
      row.append(summary);
      if (article.excerpts.length) {
        const box = el("div", "report-excerpts");
        box.id = "report-excerpts-" + index;
        for (const ex of article.excerpts) box.append(excerptRow(article, ex));
        const label =
          tr("report-excerpts") + " " + ui.number(article.excerpts.length);
        const toggle = el(
          "button",
          "text-button report-toggle-excerpts",
          label,
        );
        toggle.type = "button";
        toggle.setAttribute("aria-controls", box.id);
        toggle.setAttribute("aria-label", label + " · " + article.title);
        const group = { toggle, box };
        groups.push(group);
        setExpanded(group, false);
        toggle.addEventListener("click", () => {
          setExpanded(group, box.hidden);
          updateAll();
        });
        summary.append(toggle);
        row.append(box);
      }
      list.append(row);
    }
    if (groups.length > 1) {
      all.type = "button";
      all.setAttribute(
        "aria-controls",
        groups.map(({ box }) => box.id).join(" "),
      );
      all.addEventListener("click", () => {
        const expand = !allExpanded();
        for (const group of groups) setExpanded(group, expand);
        updateAll();
      });
      updateAll();
      head.append(all);
    }
    // A paper can lead in active days without ranking in the top five by score.
    if (leader && !articles.some((article) => article.id === leader.id)) {
      const title = tr("report-most-revisited", {
        title: leader.title,
        days: ui.number(leader.activeDays),
      });
      section.append(articleLink({ ...leader, title }));
    }
    section.append(list);
    sections.push(section);
  }

  function renderMilestonesAndPublications() {
    const badges = new Map();
    for (const badge of report.periodMilestones) {
      if (!badges.has(badge.id)) badges.set(badge.id, []);
      badges.get(badge.id).push(badge);
    }
    if (badges.size) {
      const { section } = card("report-section-milestones", badges.size);
      const list = el("ul", "report-badges");
      for (const [id, levels] of badges) {
        levels.sort((a, b) => a.tier - b.tier);
        const highest = levels.at(-1);
        const item = el("li", "report-badge");
        const image = el("img", "report-badge-art");
        image.src = ui.badgeArtUrl?.(highest) || highest.art;
        image.alt = "";
        image.width = image.height = 44;
        image.dataset.tier = String(highest.tier);
        const trail = el("ol", "report-badge-trail");
        for (const { tier, tierName, reachedDate } of levels) {
          const step = el("li");
          step.dataset.tier = String(tier);
          step.append(
            el("span", "tier-count-dot"),
            el("span", "", tr("milestone-tier-" + tierName.toLowerCase())),
            el("time", "report-tier-date", reachedDate),
          );
          trail.append(step);
        }
        item.append(
          image,
          el("strong", "", tr("milestone-" + id + "-title")),
          trail,
        );
        list.append(item);
      }
      section.append(
        list,
        el("p", "report-article-meta", tr("report-milestone-scope")),
      );
      sections.push(section);
    }

    const publications = report.periodPublications;
    if (report.kind !== "year" || !publications.length) return;
    const { section } = card(
      "report-section-publications",
      publications.length,
    );
    const libraryId = ui.libraries?.find((lib) => lib.type === "user")?.id;
    const list = el("ul", "report-publications");
    for (const pub of publications) {
      const row = el("li");
      const title =
        pub.id || (pub.key && libraryId)
          ? articleLink({
              title: pub.title,
              articleId: pub.id,
              articleKey: pub.key,
              libraryId,
            })
          : el("span", "", pub.title);
      row.append(title, el("time", "report-publication-date", pub.date));
      list.append(row);
    }
    section.append(list);
    sections.push(section);
  }

  renderFocusGrid();
  renderFocusedArticlesCard();
  renderMilestonesAndPublications();
  return sections;
}
