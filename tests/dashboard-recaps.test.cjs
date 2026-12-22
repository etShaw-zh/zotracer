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
  const growth = choose(new Date(2024, 2, 15), [rows[3]]);
  assert.equal(growth.year.startKey, "2024-01-01");
  assert.equal(growth.month, undefined);
  assert.equal(growth.primary, "year");
  const empty = choose(new Date(2024, 2, 15), []);
  assert.equal(empty.year, undefined);
  assert.equal(empty.month, undefined);
});

test("yearbook chapters follow evidence, including a standalone note and an edited excerpt without a new annotation", () => {
  const pages = (...rows) => recaps.chapters(annual(rows));
  assert.deepEqual(pages(read("2024-01-10", { activityType: "add_item" })), [
    "library",
    "seal",
  ]);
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
    "companion",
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
    "companion",
    "ink",
    "growth",
    "seal",
  ]);
});

test("annual movies receive only numeric summaries for each available time chapter", () => {
  const rows = [
    read("2020-02-29"),
    read("2024-01-02 21:30:00"),
    read("2024-01-03 21:15:00"),
    read("2024-02-04 16:45:00"),
  ].map((row) => ({ ...row, articleTitle: "Private manuscript" }));
  const report = annual(rows);
  assert.deepEqual(recaps.chapters(report), [
    "intro",
    "calendar",
    "hours",
    "network",
    "revisit",
    "cross-year",
    "companion",
    "rings",
    "seal",
  ]);
  assert.equal(
    recaps.chapters(annual(rows.slice(1))).includes("cross-year"),
    false,
  );
  assert.deepEqual(recaps.chapters(annual([read("2024-01-02")])), [
    "intro",
    "calendar",
    "network",
    "seal",
  ]);
  const alternate = annual(
    rows.map((row, i) => ({
      ...row,
      articleTitle: "Another title",
      timestamp: i ? row.timestamp.replace("21:", "11:") : "2017-01-01",
    })),
  );
  assert.notEqual(
    report.story.timePreference.hour,
    alternate.story.timePreference.hour,
  );
  assert.notEqual(
    report.story.crossYear.spanDays,
    alternate.story.crossYear.spanDays,
  );
  const data = movie.publicRecap(report);
  assert.equal(data.timePreference.hour, 21);
  assert.equal(data.timePreference.days, 2);
  assert.equal(data.timePreference.daysByHour.length, 24);
  assert.equal(data.timePreference.daysByHour[16], 1);
  assert.equal(data.companion.yearCount, 2);
  assert.equal(data.companion.activeDays, 4);
  assert.equal(data.crossYear.count, 1);
  assert.notEqual(
    data.crossYear.spanDays,
    movie.publicRecap(alternate).crossYear.spanDays,
  );
  assert.doesNotMatch(
    JSON.stringify(data),
    /manuscript|2020|firstDate|lastDate|articleId|years|21:30|\d{4}-\d\d-\d\d/i,
  );
  const other = annual(rows);
  for (const item of [other.story.crossYear, other.story.companion]) {
    item.article.title = "PRIVATE TITLE";
    item.firstDate = "2018-09-23";
    item.lastDate = "2024-01-12";
  }
  other.story.companion.years = [2018, 2024];
  other.story.timePreference.privateLog = "PRIVATE";
  assert.deepEqual(data, movie.publicRecap(other));
  const sparse = movie.publicRecap(annual([read("2024-02-01")]));
  const month = movie.publicRecap({ ...report, kind: "month" });
  for (const key of ["timePreference", "crossYear", "companion"]) {
    assert.ok(!(key in sparse));
    assert.ok(!(key in month));
  }
});

test("the clock, hourglass and tree draw in both directions and at rest", async () => {
  const { createSculpture } = await import("../src/dashboard/recap-art.mjs");
  const { timeScenes } = await import("../src/dashboard/recap-time-art.mjs");
  const numeric = (...args) => assert.ok(args.every(Number.isFinite));
  const gradient = () => ({ addColorStop() {} });
  const labels = [];
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      arc: (x, y, r, start, end) => numeric(x, y, r, start, end),
      ellipse: numeric,
      moveTo: numeric,
      lineTo: numeric,
      bezierCurveTo: numeric,
      quadraticCurveTo: numeric,
      fillRect: numeric,
      createLinearGradient: gradient,
      createRadialGradient: gradient,
      fillText: (label) => labels.push(label),
    },
    { get: (target, key) => target[key] ?? numeric },
  );
  for (const hour of [0, 10, 23]) {
    const stamp = (day) => day + " " + String(hour).padStart(2, "0") + ":12";
    const report = annual(
      ["2023-08-03", "2024-01-02", "2024-03-04", "2024-06-07"].map((day) =>
        read(stamp(day)),
      ),
    );
    const data = movie.publicRecap(report);
    const draw = createSculpture(data, 48, timeScenes(data));
    const route = ["calendar", "hours", "cross-year", "companion", "seal"];
    for (const [i, id] of route.entries()) {
      if (!i) continue;
      const previous = route[i - 1];
      for (const progress of [0, 0.45, 0.85, 1]) {
        draw(ctx, { id, previous, progress, time: progress * 2 });
        draw(ctx, { id: previous, previous: id, progress });
      }
    }
    assert.ok(labels.includes(String(hour).padStart(2, "0")));
    labels.length = 0;
  }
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
    through: null,
    partialCoverage: true,
    months: [1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
    days: 7,
    articles: 1,
    authors: 1,
    journals: 1,
    annotations: 1,
    notes: 1,
    revisits: 1,
    timePreference: { hour: 0, days: 7, daysByHour: [7, ...Array(23).fill(0)] },
    companion: { spanDays: 182, activeDays: 7, yearCount: 1 },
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
      arc: (x, y, r, start, end) => checkCoords(x, y, r, start, end),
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
  for (let ms = 500; ms < durationMs; ms += 1000) draw(ms / durationMs);
  draw(1);
  assert.ok(images.every((image) => image === medal));
  return { texts, durationMs, medalDrawn: images.length > 0 };
}

test("annual library chapters share only aggregate numbers and stay out of monthly movies", () => {
  const rows = [
    read("2024-10-10", { activityType: "add_item" }),
    read("2024-10-11", {
      activityType: "add_item",
      itemType: "attachment",
      attachmentKey: "PRIVATE-FILE",
    }),
    read("2024-10-12", {
      activityType: "modify_tags",
      topicTags: ["PRIVATE-TAG"],
    }),
    read("2024-10-13", {
      activityType: "modify_collections",
      collectionIds: [42],
    }),
    read("2024-10-14"),
  ];
  const report = annual(rows);
  assert.deepEqual(recaps.chapters(report), [
    "intro",
    "library",
    "curation",
    "calendar",
    "network",
    "seal",
  ]);
  report.story.libraryGrowth.filename = "PRIVATE-file.pdf";
  report.story.curation.collection = "PRIVATE-collection";
  const data = movie.publicRecap(report);
  assert.deepEqual(data.libraryGrowth, {
    added: 1,
    engaged: 1,
    attachments: 1,
  });
  assert.deepEqual(data.curation, {
    articles: 1,
    tagged: 1,
    filed: 1,
    updated: 0,
  });
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE|2024-10/);
  const { texts } = renderMovie(data);
  assert.ok(texts.includes(tr("recap-library")));
  assert.ok(texts.some((s) => s.includes("100%")));
  assert.ok(!texts.includes(tr("recap-curation-updated")));
  const month = { ...report, kind: "month" };
  assert.ok(!recaps.chapters(month).includes("library"));
  assert.ok(!recaps.chapters(month).includes("curation"));
  const monthly = movie.publicRecap(month);
  assert.ok(!("libraryGrowth" in monthly || "curation" in monthly));
  assert.ok(
    !renderMovie({ ...data, month: 10 }).texts.includes(tr("recap-library")),
  );
});

test("a file alone produces an eight-second recap without a reading count or percentage", () => {
  const report = annual([
    read("2024-07-01", {
      activityType: "add_item",
      itemType: "attachment",
      attachmentId: 127,
    }),
  ]);
  assert.deepEqual(recaps.chapters(report), ["library", "seal"]);
  const { texts, durationMs } = renderMovie(movie.publicRecap(report));
  assert.equal(durationMs, 8000);
  assert.ok(texts.includes(tr("recap-library-attachments")));
  assert.ok(texts.includes(tr("recap-library-days", { count: 1 })));
  assert.ok(!texts.includes(tr("report-kpi-active-days")));
  assert.doesNotMatch(texts.join(" "), /%|NaN|undefined/);
});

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
  assert.ok(!texts.some((text) => /Jan.*Nov/.test(text)));
  assert.ok(texts.every((text) => !text.includes(tr("report-to-date"))));
  assert.doesNotMatch(
    texts.join("\n"),
    /PRIVATE|zotero:\/\/|https?:\/\/|\d{4}-\d{2}-\d{2}/i,
  );
});

test("all eleven shots fit the existing music, include both spans and avoid private dates", () => {
  const data = movie.publicRecap(privateReport(7));
  data.articles = 12;
  data.libraryGrowth = { added: 36, engaged: 9, attachments: 27 };
  data.curation = { articles: 118, tagged: 68, filed: 76, updated: 33 };
  data.crossYear = { count: 12, spanDays: 683 };
  data.companion = { spanDays: 1286, activeDays: 18, yearCount: 4 };
  const { texts, durationMs, medalDrawn } = renderMovie(data);
  assert.equal(durationMs, 24000);
  assert.ok(medalDrawn);
  const words = texts.join("\n");
  for (const value of [
    tr("recap-library"),
    tr("recap-library-added"),
    tr("recap-library-attachments"),
    tr("recap-library-engaged"),
    "25%",
    tr("recap-curation"),
    tr("recap-curation-articles"),
    tr("recap-curation-tagged"),
    tr("recap-curation-filed"),
    tr("recap-curation-updated"),
    "00:00–01:00",
    tr("recap-days", { count: 7 }),
    tr("recap-film-returns", { count: 12 }),
    tr("recap-film-span", { count: 683 }),
    tr("recap-film-span", { count: "1,286" }),
    tr("recap-days", { count: 18 }),
    tr("recap-film-return-gap"),
    tr("recap-film-companion"),
    tr("report-kpi-notes"),
    tr("recap-name-deep"),
  ])
    assert.ok(words.includes(value), value);
  assert.doesNotMatch(words, /\d{4}-\d\d-\d\d|PRIVATE|zotero:|recap-/i);
});

test("the longer annual cut handles midnight, a one-day return and rings without a medal", () => {
  const report = annual(
    [
      read("2023-12-31 23:45:00"),
      read("2024-01-01 23:30:00"),
      read("2024-01-02 23:55:00"),
      read("2024-01-03 04:20:00"),
    ],
    { scope: "all" },
  );
  const { texts, durationMs, medalDrawn } = renderMovie(
    movie.publicRecap(report),
  );
  assert.equal(durationMs, 28000);
  assert.equal(medalDrawn, false);
  assert.ok(
    texts.some((s) => s.includes(tr("recap-rings-span", { count: 2 }))),
  );
  assert.ok(texts.includes("23:00–00:00"));
  assert.ok(
    texts.some((text) =>
      text.includes(tr("recap-film-returns-one", { count: 1 })),
    ),
  );
  assert.ok(texts.includes(tr("recap-film-span-one", { count: 1 })));
  assert.ok(texts.includes(tr("recap-film-span", { count: 3 })));
  assert.ok(texts.includes(tr("recap-summary")));
  assert.doesNotMatch(texts.join("\n"), /2023|23:45|23:30|23:55|04:20|Jan|Dec/);
});

test("rings precede the seal and only share aggregate totals and this year's milestones", () => {
  const report = privateReport(7);
  const totals = {
    activeDays: 321,
    articles: 157,
    annotations: 1000,
    notes: 200,
    addedArticles: 891,
  };
  const milestones = { annotations: 1000, notes: 200 };
  const history = {
    years: [
      { year: 2023, notes: 199, annotations: 999, private: "PRIVATE" },
      { year: 2024, ...totals, date: "2024-10-04", title: "PRIVATE" },
    ],
    milestones: { ...milestones, secret: 12345 },
    hasBackfill: true,
  };
  report.story.history = history;
  assert.deepEqual(recaps.chapters(report).slice(-2), ["rings", "seal"]);
  const data = movie.publicRecap(report);
  assert.deepEqual(data.rings, { count: 2, totals, milestones });
  assert.doesNotMatch(JSON.stringify(data), /2023|2024-10|PRIVATE|12345/);
  const { texts, durationMs, medalDrawn } = renderMovie(data);
  assert.equal(durationMs, 28000);
  assert.ok(medalDrawn);
  assert.ok(
    texts.includes(
      tr("recap-rings") + " · " + tr("recap-rings-span", { count: 2 }),
    ),
  );
  for (const n of Object.values(totals))
    assert.ok(texts.includes(n.toLocaleString("en-US")), String(n));
  for (const [key, count] of Object.entries(milestones))
    assert.ok(
      texts.includes(
        tr("recap-milestone-" + key, { count: count.toLocaleString("en-US") }),
      ),
    );
  assert.doesNotMatch(texts.join(" "), /PRIVATE|recap-|NaN|undefined/);
  const monthly = { ...report, kind: "month" };
  assert.ok(!recaps.chapters(monthly).includes("rings"));
  assert.ok(!movie.publicRecap(monthly).rings);
});

test("a collection-only year can gain a new ring without claiming research days", () => {
  const report = annual([read("2024-02-19", { activityType: "add_item" })]);
  report.story.history = {
    years: [
      { year: 2023, addedArticles: 99 },
      { year: 2024, addedArticles: 100 },
    ],
    milestones: { addedArticles: 100 },
  };
  assert.deepEqual(recaps.chapters(report), ["library", "rings", "seal"]);
  const { texts, durationMs } = renderMovie(movie.publicRecap(report));
  assert.equal(durationMs, 12000);
  assert.ok(texts.includes(tr("recap-milestone-added", { count: 100 })));
  assert.ok(!texts.includes(tr("report-kpi-active-days")));
});

test("a single active date skips all three time chapters", () => {
  const data = movie.publicRecap(annual([read("2024-02-29 21:15:00")]));
  const { texts, durationMs } = renderMovie(data);
  assert.equal(durationMs, 12000);
  assert.ok(texts.includes(tr("recap-summary")));
  for (const key of ["hours-label", "film-return-gap", "film-companion"])
    assert.ok(!texts.some((word) => word.includes(tr("recap-" + key))));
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
  const toolbar = element();
  const album = element();
  cover.append(toolbar, album);
  const ui = {
    model,
    view: "milestones",
    reportScope: "collaborative",
    reportGroupId: 2,
    libraries: [
      { id: 1, type: "user" },
      { id: 2, type: "group" },
    ],
    byId: (id) =>
      ({ "recap-cover": album, "milestone-years": toolbar })[id] || null,
    workspaceRows: () => rows,
    switchView(view) {
      this.view = view;
    },
  };
  const doc = { createElementNS: element };
  recaps.createRecaps(ui, { document: doc }, {});
  ui.renderRecapCover();
  return { ui, cover, doc, toolbar, album };
}

test("milestone years live in the pinned toolbar and are rebuilt only once per refresh", () => {
  const { toolbar, album, ui } = annualCover(medalHistory());
  assert.ok(toolbar.find("rc-years"));
  assert.equal(album.find("rc-years"), undefined);
  ui.renderRecapCover();
  assert.equal(toolbar.children.length, 1);
});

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

const medalIds = [
  "deep",
  "return",
  "steady",
  "ink",
  "curator",
  "collector",
  "explorer",
];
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
  // The most recent year has only a new paper. Inspect an awarded year.
  cover.find("rc-years").children[1].click();
  const gallery = cover.find("rc-gallery");
  assert.equal(gallery.open, false);
  assert.match(cover.find("rc-gallery-label").textContent, /2\s*\/\s*7/);
  toggleCollection(cover);
  assert.match(cover.find("rc-album-hint").textContent, /3/);
  const medals = cover.find("rc-collection").children;
  assert.equal(medals.length, medalIds.length);
  assert.deepEqual(
    medals.map((b) => b["data-earned"]),
    ["true", "false", "false", "false", "false", "false", "true"],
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

  ui.workspaceRows = () =>
    rows.filter((row) => model.dayKey(row.timestamp) < "2022-01-01");
  ui.renderRecapCover();
  assert.equal(year(), "2021");
  assert.equal(cover.find("rc-title").textContent, tr("recap-name-deep"));
  assert.equal(cover.find("rc-rule").textContent, rule("deep"));
  ui.workspaceRows = () => rows;
  ui.renderRecapCover();
  assert.equal(year(), "2023");
  assert.ok(cover.textContent.includes(tr("recap-library-days", { count: 1 })));
});

test("a redraw preserves an explicitly selected year and the separate medal under inspection", () => {
  const { ui, cover } = annualCover(medalHistory());
  cover.find("rc-years").children[2].click();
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
      ["2023", "2021", "2020", "2019"],
    );
    assert.deepEqual(pressed(years), [years[0]]);
    years[2].click();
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
  move("rc-collection", "ArrowLeft", medalIds.length - 1);
  assert.equal(cover.find("rc-rule").textContent, rule("explorer"));
  move("rc-collection", "ArrowRight", 0);
  move("rc-years", "End", 3);
  move("rc-years", "Home", 0);
  move("rc-years", "ArrowRight", 1);
  assert.equal(cover.find("rc-rule").textContent, rule("deep"));
  move("rc-years", "ArrowRight", 2);
  assert.equal(cover.find("rc-rule").textContent, rule("explorer"));
});

test("before the first award, all seven rules are still available without opening reports", () => {
  for (const rows of [[], [read("2021-06-01")]]) {
    const { ui, cover } = annualCover(rows);
    assert.match(cover.find("rc-collected").textContent, /0\s*\/\s*7/);
    toggleCollection(cover);
    const medals = cover.find("rc-collection").children;
    assert.equal(medals.length, medalIds.length);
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
