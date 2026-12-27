const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  renderReportSections,
} = require("../src/dashboard/report-sections.mjs");
const { t: tr } = require("../src/dashboard/l10n.mjs").default;

function element(tag, className = "", textContent = "") {
  return {
    tag,
    className,
    textContent,
    children: [],
    dataset: {},
    style: {},
    append(...items) {
      this.children.push(...items);
    },
    setAttribute(key, value) {
      this[key] = String(value);
    },
    addEventListener(event, fn) {
      this[event] = fn;
    },
    find(cls) {
      return this.children.flatMap((child) =>
        child.className.split(" ").includes(cls) ? [child] : child.find(cls),
      );
    },
  };
}

function render(data) {
  const root = element("main");
  const report = {
    kind: "year",
    focus: {},
    focusedArticles: [],
    periodMilestones: [],
    periodPublications: [],
    ...data,
  };
  const opened = [];
  const ui = {
    number: String,
    reportIncludeExcerpts: false,
    libraries: [{ type: "user", id: 8 }],
    openArticle: (article) => opened.push(article),
    openReportActivities: (source, filter) => {
      assert.equal(source, report);
      opened.push(filter);
    },
  };
  const articleLink = (article) => {
    const link = element("button", "article-link", article.title);
    link.click = () => ui.openArticle(article);
    return link;
  };
  root.append(
    ...renderReportSections({
      ui,
      doc: { createElementNS: (_, tag) => element(tag) },
      report,
      tr,
      articleLink,
    }),
  );
  return { root, opened, ui };
}

test("rankings show exact activity counts and keep original drilldown targets", () => {
  const focus = {
    collections: [{ name: "Lab", path: "Group / Lab", total: 4, delta: -2 }],
    tags: [
      { name: "x".repeat(120), count: 2 },
      { name: "second", count: 1 },
    ],
    authors: [{ title: "Lee", count: 12, articleIDs: ["3:PAPER"] }],
    journals: [{ title: "SCI", count: 1, unresolved: true }],
  };
  const { root, opened } = render({ focus });
  const buttons = root.find("report-source");
  assert.equal(buttons.length, 5);
  assert.match(buttons[0].title, /Group \/ Lab/);
  assert.ok(buttons[1].title.includes(focus.tags[0].name));
  assert.equal(buttons[1].dataset.prominent, "true");
  assert.equal(buttons[2].dataset.prominent, "false");
  assert.equal(buttons[3].find("report-source-fill")[0].style.width, "100%");
  assert.equal(
    buttons[3].find("report-source-count")[0].textContent,
    tr("count-activities-other", { count: "12" }),
  );
  assert.equal(
    buttons[4].find("report-source-name")[0].textContent,
    tr("journal-unresolved", { name: "SCI" }),
  );
  for (const button of buttons) button.click();
  for (const [dimension, entries] of Object.entries(focus)) {
    for (const entry of entries) {
      const target = opened.shift();
      assert.equal(target.dimension, dimension);
      assert.equal(target.entry, entry);
    }
  }
});

const paper = {
  id: "8:P",
  title: "Paper",
  articleId: 33,
  articleKey: "P",
  libraryId: 8,
  activeDays: 2,
  annotations: 1,
  notes: 0,
  authors: ["Lee"],
  journal: "Journal",
  excerpts: [
    {
      kind: "annotation",
      color: "#2255ff",
      annotationTitle: "A title",
      text: "Evidence",
      comment: "Comment",
      annotationKey: "A",
      attachmentId: 87,
    },
  ],
};

test("excerpts expand locally, keep annotation navigation, and leave export settings alone", () => {
  const { root, ui, opened } = render({
    focusedArticles: [
      paper,
      {
        ...paper,
        articleId: 34,
        title: "Other",
        excerpts: [
          { kind: "note", noteId: 98, text: "Note" },
          { kind: "note", text: "No link" },
        ],
      },
      { ...paper, articleId: 35, title: "No excerpts", excerpts: [] },
    ],
  });
  const toggles = root.find("report-toggle-excerpts");
  const [first, second] = root.find("report-excerpts");
  const [all] = root.find("report-toggle-all");
  assert.equal(toggles.length, 2);
  assert.equal(toggles[0]["aria-controls"], first.id);
  assert.ok(first.hidden && second.hidden);
  assert.ok(
    !root
      .find("report-article-meta")[0]
      .textContent.includes(tr("report-kpi-notes")),
  );
  toggles[0].click();
  assert.equal(toggles[0]["aria-expanded"], "true");
  assert.ok(!first.hidden && second.hidden);
  assert.equal(first.find("report-color-dot")[0].style.background, "#2255ff");
  assert.match(first.find("annotation-heading")[0].textContent, /A title/);
  assert.match(
    first.find("annotation-original")[0].textContent,
    /Comment.*Evidence/,
  );
  first.find("operation-excerpt-link")[0].click();
  assert.equal(opened[0].articleId, 33);
  assert.equal(opened[0].annotationKey, "A");
  assert.equal(opened[0].attachmentId, 87);
  all.click();
  assert.ok(!first.hidden && !second.hidden);
  const noteLinks = second.find("operation-excerpt-link");
  assert.equal(noteLinks.length, 1);
  noteLinks[0].click();
  assert.equal(opened[1].articleId, 98);
  assert.equal(all.textContent, tr("report-excerpts-collapse-all"));
  all.click();
  assert.ok(first.hidden && second.hidden);
  assert.equal(all.textContent, tr("report-excerpts-expand-all"));
  assert.equal(toggles[0]["aria-expanded"], "false");
  assert.equal(ui.reportIncludeExcerpts, false);
});

test("annual badges retain chronological tiers and publications preserve date precision and links", () => {
  const badge = { id: "rhythm", art: "badges/rhythm.png" };
  const { root, opened } = render({
    focusedArticles: [paper],
    focus: { authors: [{ title: "Lee", count: 1 }] },
    periodMilestones: [
      { ...badge, tier: 2, tierName: "Silver", reachedDate: "2025-07-04" },
      { ...badge, tier: 1, tierName: "Bronze", reachedDate: "2025-04-27" },
    ],
    periodPublications: [
      { id: 14, key: "NEW", title: "Study", date: "2025-03" },
      { key: "OLDER", title: "Paper", date: "2025" },
    ],
  });
  const [grid, articles, badges, publications] = root.children;
  assert.equal(grid.find("report-source").length, 1);
  assert.equal(articles.find("report-article-item").length, 1);
  assert.equal(badges.find("report-badge").length, 1);
  assert.deepEqual(
    badges.find("report-tier-date").map((e) => e.textContent),
    ["2025-04-27", "2025-07-04"],
  );
  assert.equal(publications.find("report-section-count")[0].textContent, "2");
  assert.deepEqual(
    publications.find("report-publication-date").map((e) => e.textContent),
    ["2025-03", "2025"],
  );
  for (const link of publications.find("article-link")) link.click();
  assert.equal(opened[0].articleId, 14);
  assert.equal(opened[1].articleKey, "OLDER");
  assert.equal(opened[1].libraryId, 8);
});

test("revisit leaders appear once, with a separate link only outside the focus list", () => {
  const inList = render({
    focusedArticles: [paper],
    mostRevisitedArticle: paper,
  });
  assert.equal(inList.root.find("report-revisit-leader").length, 1);
  assert.equal(inList.root.find("article-link").length, 1);
  assert.equal(inList.root.find("report-toggle-all").length, 0);
  const other = { ...paper, id: "8:Q", articleId: 78, title: "Different" };
  const outOfList = render({
    focusedArticles: [paper],
    mostRevisitedArticle: other,
  });
  const links = outOfList.root.find("article-link");
  assert.equal(links.length, 2);
  links[0].click();
  assert.equal(outOfList.opened[0].articleId, 78);
  assert.equal(render({}).root.children.length, 0);
});
