const { test, before } = require("node:test");
const assert = require("node:assert/strict");

let recaps, reports, movie, model, tr;
before(async () => {
  recaps = await import("../src/dashboard/recaps.mjs");
  reports = await import("../src/dashboard/report-model.mjs");
  movie = await import("../src/dashboard/recap-movie.mjs");
  model = (await import("../src/dashboard/model.mjs")).default;
  tr = (await import("../src/dashboard/l10n.mjs")).default.t;
});

function read(timestamp, extra) {
  return {
    libraryId: 1,
    articleId: 1,
    activityType: "open_file",
    timestamp,
    ...extra,
  };
}

function annual(allRows, options) {
  return reports.buildPeriodicReport({
    kind: "year",
    now: new Date(2024, 10, 30),
    allRows,
    milestones: [],
    ...options,
  });
}

test("the milestone cover promotes the latest completed active month except during year-end and January", () => {
  const rows = [
    read("2023-11-15"),
    read("2023-12-04"),
    read("2024-01-01"),
    read("2024-02-01", { activityType: "add_item" }),
    read("2024-03-01"),
  ];
  const choose = (now, allRows = rows) =>
    recaps.chooseCovers(reports.reportCovers({ now, allRows }), now);
  const december = choose(new Date(2023, 11, 31));
  assert.equal(december.primary, "year");
  assert.equal(december.year.startKey, "2023-01-01");
  assert.equal(december.month.startKey, "2023-11-01");

  const january = choose(new Date(2024, 0, 15));
  assert.equal(january.primary, "year");
  assert.equal(january.year.startKey, "2023-01-01");
  assert.equal(january.month.startKey, "2023-12-01");

  const march = choose(new Date(2024, 2, 15));
  assert.equal(march.primary, "month");
  assert.equal(march.year.startKey, "2024-01-01");
  assert.equal(march.month.startKey, "2024-01-01");
  assert.equal(choose(new Date(2024, 2, 15), [rows[4]]).month.current, true);
  const empty = choose(new Date(2024, 2, 15), [rows[3]]);
  assert.equal(empty.year, undefined);
  assert.equal(empty.month, undefined);
});

test("yearbook chapters follow evidence, including a standalone note and an edited excerpt without a new annotation", () => {
  const pages = (...rows) => recaps.chapters(annual(rows));
  assert.deepEqual(pages(read("2024-01-10", { activityType: "add_item" })), []);
  assert.deepEqual(
    pages(
      read("2024-01-10", {
        articleId: null,
        activityType: "add_note",
        noteKey: "N",
      }),
    ),
    ["intro", "calendar", "ink", "seal"],
  );
  const first = read("2024-02-01");
  const second = read("2024-03-01");
  assert.deepEqual(pages(first, second), [
    "intro",
    "calendar",
    "network",
    "seal",
  ]);
  const edit = read("2024-04-01", {
    activityType: "modify_annotation",
    annotationComment: "Changed claim",
  });
  const report = annual([first, second, edit], {
    publications: [{ id: 1, date: "2024" }],
  });
  assert.equal(report.metrics.annotations, 0);
  assert.deepEqual(recaps.chapters(report), [
    "intro",
    "calendar",
    "network",
    "revisit",
    "ink",
    "growth",
    "seal",
  ]);
});

// Two libraries can have the same totals yet completely different excerpts,
// titles, daily activity and metadata. Their shareable inputs must match.
function privateReport(day) {
  const secret = "PRIVATE-" + day;
  const rows = Array.from({ length: 7 }, (_, month) =>
    read(new Date(2024, month, day), {
      articleKey: secret + "-key",
      articleTitle: secret + "-title",
      topicTags: [secret + "-tag"],
    }),
  );
  Object.assign(rows[0], {
    activityType: "highlight_annotation",
    annotationKey: secret + "-mark",
    annotationText: secret + "-quote",
    annotationComment: secret + "-comment",
  });
  Object.assign(rows[1], {
    activityType: "add_note",
    noteKey: secret + "-note-key",
    noteText: secret + "-note",
  });
  return annual(rows, {
    relations: [
      {
        articleId: 1,
        libraryId: 1,
        collectionIDs: [8],
        authors: [{ name: secret + "-author" }],
        journal: { id: 3, name: secret + "-journal" },
      },
    ],
    collections: [{ id: 8, libraryId: 1, name: secret + "-collection" }],
    publications: [
      { id: 1, title: secret + "-publication", date: "2024-03-01" },
    ],
  });
}

test("publicRecap explicitly limits movie input to aggregates, coverage flags and known personal emblems", () => {
  const report = privateReport(7);
  assert.equal(report.coverage.firstDate, "2024-01-07");
  assert.ok(report.story.revisit.moments.some((m) => m.comment));
  assert.ok(
    report.focus.authors.length &&
      report.focus.tags.length &&
      report.focus.collections.length,
  );
  const data = movie.publicRecap(report);
  assert.deepEqual(data, {
    year: 2024,
    month: 0,
    through: [11, 30],
    partialCoverage: true,
    months: [1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
    days: 7,
    articles: 1,
    authors: 1,
    journals: 1,
    annotations: 1,
    notes: 1,
    revisits: 1,
    emblem: "deep",
  });
  assert.deepEqual(data, movie.publicRecap(privateReport(19)));
  for (const scope of ["all", "collaborative"])
    assert.equal(movie.publicRecap({ ...report, scope }).emblem, null);
  for (const id of ["PRIVATE-custom-title", "__proto__", "constructor"])
    assert.equal(
      movie.publicRecap({
        ...report,
        story: { ...report.story, identity: { id } },
      }).emblem,
      null,
    );
});

function renderMovie(data) {
  const texts = [],
    images = [];
  const checkCoords = (...args) =>
    assert.ok(args.every(Number.isFinite), "finite canvas coordinates");
  const gradient = (...args) => {
    checkCoords(...args);
    return { addColorStop() {} };
  };
  const record = (value, _x, y) => {
    assert.ok(y < 1140, "the footer below the progress line stays clear");
    texts.push(String(value));
  };
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      lineTo: checkCoords,
      arc: checkCoords,
      fillRect: checkCoords,
      createRadialGradient: gradient,
      createLinearGradient: gradient,
      measureText: (value) => ({ width: value.length * 10 }),
      fillText: record,
      strokeText: record,
      drawImage: (image) => images.push(image),
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  const canvas = { width: 720, height: 1280, getContext: () => ctx };
  const medal = { naturalWidth: 256 };
  const { draw, durationMs } = movie.movieFor(data, canvas, medal, tr, "en-US");
  draw(0);
  for (let ms = 2000; ms < durationMs; ms += 4000) draw(ms / durationMs);
  draw(1);
  assert.ok(images.every((image) => image === medal));
  return { texts, durationMs, medalDrawn: images.length > 0 };
}

test("rendered annual scenes expose no private strings, daily dates, item links or screenshots", () => {
  const data = movie.publicRecap(privateReport(7));
  const { texts, durationMs, medalDrawn } = renderMovie(data);
  assert.equal(durationMs, 24000);
  assert.equal(medalDrawn, true);
  for (const key of ["articles", "authors", "journals"])
    assert.ok(texts.includes(tr("ranking-dimension-" + key)));
  for (const key of ["active-days", "revisited", "annotations", "notes"])
    assert.ok(texts.includes(tr("report-kpi-" + key)));
  assert.ok(texts.includes(tr("recap-name-deep")));
  assert.ok(texts.some((text) => text.includes(tr("recap-partial"))));
  assert.ok(texts.some((text) => /Jan.*Nov/.test(text)));
  assert.ok(texts.every((text) => !text.includes(tr("report-to-date"))));
  assert.doesNotMatch(
    texts.join("\n"),
    /PRIVATE|zotero:\/\/|https?:\/\/|\d{4}-\d{2}-\d{2}/i,
  );
});

test("a sparse month skips zero-count scenes and still ends with the summary", () => {
  const data = movie.publicRecap(
    reports.buildPeriodicReport({
      kind: "month",
      now: new Date(2024, 1, 29),
      allRows: [
        read("2024-02-28", {
          articleId: null,
          activityType: "modify_note",
          noteText: "PRIVATE",
        }),
      ],
    }),
  );
  assert.equal(data.month, 2);
  assert.equal(data.months[1], 1);
  const { texts, durationMs, medalDrawn } = renderMovie(data);
  assert.equal(durationMs, 8000);
  assert.equal(medalDrawn, false);
  assert.ok(texts.includes(tr("report-kpi-active-days")));
  assert.ok(texts.includes(tr("recap-summary")));
  for (const key of ["articles", "revisited", "annotations", "notes"])
    assert.equal(texts.includes(tr("report-kpi-" + key)), false);
  assert.doesNotMatch(texts.join("\n"), /PRIVATE|2024-02-28/);
});

function annualCover(rows) {
  function element(_ns, tag) {
    return {
      tag,
      children: [],
      listeners: {},
      get textContent() {
        return this.children
          .map((child) =>
            typeof child === "string" ? child : child.textContent,
          )
          .join("");
      },
      set textContent(value) {
        this.children = [String(value)];
      },
      append(...children) {
        this.children.push(...children);
      },
      replaceChildren(...children) {
        this.children = children;
      },
      setAttribute(key, value) {
        this[key] = String(value);
      },
      addEventListener(name, handler) {
        this.listeners[name] = handler;
      },
      click() {
        assert.equal(this.tag, "button");
        assert.ok(!this.disabled);
        this.listeners.click();
      },
      focus() {
        doc.activeElement = this;
      },
      find(cls) {
        if (this.className?.split(" ").includes(cls)) return this;
        for (const child of this.children) {
          const found = child.find?.(cls);
          if (found) return found;
        }
      },
    };
  }
  const cover = element();
  const ui = {
    model,
    view: "milestones",
    reportScope: "collaborative",
    reportGroupId: 2,
    libraries: [
      { id: 1, type: "user" },
      { id: 2, type: "group" },
    ],
    byId: (id) => (id === "recap-cover" ? cover : null),
    workspaceRows: () => rows,
    switchView(view) {
      this.view = view;
    },
  };
  const doc = { createElementNS: element };
  recaps.createRecaps(ui, { document: doc }, {});
  ui.renderRecapCover();
  return { ui, cover, doc };
}

function medalHistory() {
  return [
    ...[2019, 2021].flatMap((year) =>
      Array.from({ length: 7 }, (_, i) => read(new Date(year, 5, i + 1))),
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      read(new Date(2020, 3, i + 1), { articleId: i + 1 }),
    ),
    read("2022-08-01", { libraryId: 2 }),
    read("2023-05-03", { activityType: "add_item" }),
  ];
}

const medalIds = ["deep", "return", "steady", "ink", "explorer"];
const rule = (id) => tr("recap-rule-" + id, reports.medalThresholds);
const pressed = (buttons) =>
  buttons.filter((b) => b["aria-pressed"] === "true");

function toggleCollection(cover) {
  const gallery = cover.find("rc-gallery");
  gallery.open = !gallery.open;
  gallery.listeners.toggle();
}

test("the collection starts collapsed with its count visible and switches every rule in place", () => {
  const { ui, cover } = annualCover(medalHistory());
  const gallery = cover.find("rc-gallery");
  assert.equal(gallery.open, false);
  assert.match(cover.find("rc-gallery-label").textContent, /2\s*\/\s*5/);
  toggleCollection(cover);
  assert.match(cover.find("rc-album-hint").textContent, /3/);
  const medals = cover.find("rc-collection").children;
  assert.equal(medals.length, 5);
  assert.deepEqual(
    medals.map((b) => b["data-earned"]),
    ["true", "false", "false", "false", "true"],
  );
  assert.deepEqual(pressed(medals), [medals[0]]);
  assert.deepEqual(cover.find("rc-earned").textContent.match(/\d{4}/g), [
    "2021",
    "2019",
  ]);

  for (const [index, id] of medalIds.entries()) {
    const medal = medals[index];
    assert.ok(medal.textContent.includes(tr("recap-name-" + id)));
    medal.click();
    assert.deepEqual(pressed(medals), [medal]);
    assert.equal(
      cover.find("rc-rule-name").textContent,
      tr("recap-name-" + id),
    );
    assert.equal(cover.find("rc-rule").textContent, rule(id));
    const status = cover.find("rc-earned").textContent;
    assert.ok(status.trim());
    if (id === "explorer") assert.deepEqual(status.match(/\d{4}/g), ["2020"]);
    else if (id !== "deep") assert.equal(status, tr("milestone-tier-locked"));
    assert.equal(ui.view, "milestones");
  }

  // The large medal selects the award of the displayed year, even when
  // the viewer collapsed the collection while inspecting a different rule.
  toggleCollection(cover);
  cover.find("rc-crest").click();
  assert.equal(gallery.open, true);
  assert.deepEqual(pressed(medals), [medals[0]]);
  assert.equal(cover.find("rc-rule").textContent, rule("deep"));
  assert.equal(ui.view, "milestones");
  assert.equal(ui.reportScope, "collaborative");
  assert.equal(ui.reportGroupId, 2);
});

test("default year and medal follow newly loaded activity until a selection is made", () => {
  const rows = medalHistory();
  const { ui, cover } = annualCover(
    rows.filter((row) => model.dayKey(row.timestamp) < "2021-01-01"),
  );
  const year = () => pressed(cover.find("rc-years").children)[0].textContent;
  assert.equal(year(), "2020");
  assert.equal(cover.find("rc-rule").textContent, rule("explorer"));

  ui.workspaceRows = () => rows;
  ui.renderRecapCover();
  assert.equal(year(), "2021");
  assert.equal(cover.find("rc-title").textContent, tr("recap-name-deep"));
  assert.equal(cover.find("rc-rule").textContent, rule("deep"));
});

test("a redraw preserves an explicitly selected year and the separate medal under inspection", () => {
  const { ui, cover } = annualCover(medalHistory());
  cover.find("rc-years").children[1].click();
  assert.equal(cover.find("rc-gallery").open, false);
  toggleCollection(cover);
  cover.find("rc-collection").children[3].click();
  ui.renderRecapCover();
  assert.equal(cover.find("rc-gallery").open, true);
  assert.equal(pressed(cover.find("rc-years").children)[0].textContent, "2020");
  assert.equal(cover.find("rc-title").textContent, tr("recap-name-explorer"));
  assert.equal(cover.find("rc-rule").textContent, rule("ink"));
  assert.equal(
    cover.find("rc-earned").textContent,
    tr("milestone-tier-locked"),
  );
  assert.equal(ui.view, "milestones");
  toggleCollection(cover);
  ui.renderRecapCover();
  assert.equal(cover.find("rc-gallery").open, false);
});

test("switching award years only changes the cover until a report action is used", () => {
  for (const kind of ["month", "year"]) {
    const { ui, cover } = annualCover(medalHistory());
    const years = cover.find("rc-years").children;
    assert.deepEqual(
      years.map((b) => b.textContent),
      ["2021", "2020", "2019"],
    );
    assert.deepEqual(pressed(years), [years[0]]);
    years[1].click();
    assert.deepEqual(
      pressed(cover.find("rc-years").children).map((b) => b.textContent),
      ["2020"],
    );
    assert.equal(cover.find("rc-rule").textContent, rule("explorer"));
    assert.equal(ui.view, "milestones");
    // Choosing another medal for inspection must not change the year.
    toggleCollection(cover);
    cover.find("rc-collection").children[0].click();
    assert.equal(ui.view, "milestones");
    assert.equal(cover.find("rc-rule").textContent, rule("deep"));
    assert.equal(cover.find("rc-title").textContent, tr("recap-name-explorer"));
    const actions = cover.find("rc-actions").children;
    assert.equal(actions.length, 3);
    const button = actions.find((b) =>
      b.textContent.includes(kind === "year" ? tr("recap-open") : "2020"),
    );
    button.click();
    assert.equal(ui.view, "reports");
    assert.equal(ui.reportKind, kind);
    assert.equal(
      model.dayKey(ui.reportAnchor),
      kind === "month" ? "2020-04-01" : "2020-01-01",
    );
    assert.equal(ui.reportScope, "personal");
    assert.equal(ui.reportGroupId, null);
    assert.equal(ui.reportArchive, false);
  }
});

test("keyboard navigation follows the selected medal and year without leaving milestones", () => {
  const { ui, cover, doc } = annualCover(medalHistory());
  toggleCollection(cover);
  function move(cls, key, target) {
    let prevented = false;
    const [selected] = pressed(cover.find(cls).children);
    selected.listeners.keydown({
      key,
      currentTarget: selected,
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    const buttons = cover.find(cls).children;
    assert.deepEqual(pressed(buttons), [buttons[target]]);
    assert.deepEqual(
      buttons.filter((b) => b.tabIndex === 0),
      [buttons[target]],
    );
    assert.equal(doc.activeElement, buttons[target]);
    assert.equal(ui.view, "milestones");
  }
  move("rc-collection", "ArrowLeft", 4);
  assert.equal(cover.find("rc-rule").textContent, rule("explorer"));
  move("rc-collection", "ArrowRight", 0);
  move("rc-years", "End", 2);
  move("rc-years", "Home", 0);
  move("rc-years", "ArrowRight", 1);
  assert.equal(cover.find("rc-rule").textContent, rule("explorer"));
});

test("before the first award, all five rules are still available without opening reports", () => {
  for (const rows of [[], [read("2021-06-01")]]) {
    const { ui, cover } = annualCover(rows);
    assert.match(cover.find("rc-collected").textContent, /0\s*\/\s*5/);
    toggleCollection(cover);
    const medals = cover.find("rc-collection").children;
    assert.equal(medals.length, 5);
    for (const [index, medal] of medals.entries()) {
      assert.equal(medal["data-earned"], "false");
      medal.click();
      assert.equal(cover.find("rc-rule").textContent, rule(medalIds[index]));
    }
    assert.equal(ui.view, "milestones");
    const actions = cover.find("rc-actions").children;
    if (!rows.length) assert.equal(actions.length, 1);
    actions.find((b) => b.textContent.includes(tr("recap-shelf"))).click();
    assert.equal(ui.reportArchive, true);
    assert.equal(ui.view, "reports");
  }
});
