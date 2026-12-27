const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let model;
before(async () => {
  model = (await import("../src/dashboard/model.mjs")).default;
});
const fs = require("node:fs");
const path = require("node:path");
const day = (d) => model.dayKey(d);
const event = (
  date,
  articleId = 1,
  activityType = "select_tab",
  libraryId = 1,
) => ({
  id: date + articleId + activityType + libraryId,
  timestamp: date + " 10:00:00",
  articleId,
  libraryId,
  activityType,
});
test("calendar weeks start Monday and historical months have complete boundaries", () => {
  const now = new Date(2026, 11, 5, 12);
  const week = model.periodRange("week", now, "", "", new Date(2026, 11, 5));
  assert.equal(day(week.start), "2026-11-30");
  assert.equal(day(week.end), "2026-12-06");
  const month = model.periodRange("month", now, "", "", new Date(2024, 1, 29));
  assert.equal(day(month.start), "2024-02-01");
  assert.equal(day(month.end), "2024-02-29");
});
test("period shifts cross years without month overflow and clamp the current interval", () => {
  const now = new Date(2026, 11, 5);
  assert.equal(
    day(model.shiftPeriod("month", new Date(2026, 0, 31), -1, now)),
    "2025-12-31",
  );
  assert.equal(
    day(model.shiftPeriod("month", new Date(2024, 0, 31), 1, now)),
    "2024-02-29",
  );
  assert.equal(day(model.shiftPeriod("today", now, 1, now)), "2026-12-05");
  assert.equal(
    day(model.shiftPeriod("week", new Date(2026, 2, 9), -1, now)),
    "2026-03-02",
  );
  assert.equal(day(model.periodRange("rolling-week", now).start), "2026-11-29");
});
test("nine badges have four increasing levels and no single reading operation unlocks them", () => {
  const badges = model.milestones([event("2026-12-01")]);
  assert.equal(badges.length, 9);
  assert.ok(badges.every((b) => b.tier === 0 && b.levels.length === 4));
  assert.deepEqual(
    badges.map((b) => b.id),
    [
      "rhythm",
      "papers",
      "return",
      "reading",
      "ink",
      "practice",
      "publications",
      "formats",
      "coauthors",
    ],
  );
  assert.ok(badges.every((b) => !b.featured));
});

test("publications, formats, and coauthors track output counts, types, and deduplicated collaborators", () => {
  const makePub = (
    id,
    timestamp,
    itemType = "journalArticle",
    creators = [],
  ) => ({
    id,
    key: `P${id}`,
    title: `Work ${id}`,
    itemType,
    creators,
    timestamp,
  });
  const self = { firstName: "明", lastName: "王" };
  const coA = { firstName: "Alice", lastName: "Chen" };
  const coB = { firstName: "小伟", lastName: "李" };
  const coBVariant = { name: "李小伟" };

  const pubs = [
    makePub(2, "2024-06-01 00:00:00", "conferencePaper", [self, coA]),
    makePub(1, "2023-02-10 00:00:00", "journalArticle", [self]),
    makePub(3, "2025-01-20 00:00:00", "bookSection", [coB, self, coA]),
    makePub(4, "2025-06-15 00:00:00", "bookSection", [self, coBVariant]),
    makePub(2, "2024-06-01 00:00:00", "conferencePaper", [self, coA]),
  ];

  const byId = new Map(
    model.milestones([], { publications: pubs }).map((b) => [b.id, b]),
  );

  const pubBadge = byId.get("publications");
  assert.equal(pubBadge.metric, 4);
  assert.equal(pubBadge.tier, 2);
  assert.equal(pubBadge.tierName, "Silver");
  assert.equal(pubBadge.levels[0].reachedAt, "2023-02-10 00:00:00");
  assert.equal(pubBadge.levels[1].reachedAt, "2025-01-20 00:00:00");
  assert.equal(pubBadge.levels[2].reachedAt, null);

  const formatsBadge = byId.get("formats");
  assert.equal(formatsBadge.metric, 3);
  assert.equal(formatsBadge.tier, 2);
  assert.equal(formatsBadge.levels[0].reachedAt, "2024-06-01 00:00:00");
  assert.equal(formatsBadge.levels[1].reachedAt, "2025-01-20 00:00:00");

  // Solo paper adds 0 coauthors; self ("王明") is excluded across all papers; coB == coBVariant
  const coauthorsBadge = byId.get("coauthors");
  assert.equal(coauthorsBadge.metric, 2);
  assert.equal(coauthorsBadge.tier, 1);
  assert.equal(coauthorsBadge.tierName, "Bronze");
  assert.equal(coauthorsBadge.levels[0].reachedAt, "2025-01-20 00:00:00");

  // Single multi-authored publication falls back to excluding creatorKeys[0]
  const singleCo = model
    .milestones([], {
      publications: [
        makePub(9, "2026-01-01 00:00:00", "preprint", [self, coA, coB]),
      ],
    })
    .find((b) => b.id === "coauthors");
  assert.equal(singleCo.metric, 2);
  assert.equal(singleCo.tier, 1);

  const afterRemove = model
    .milestones([], {
      publications: [
        makePub(1, "2023-02-10 00:00:00", "journalArticle", [self]),
      ],
    })
    .find((b) => b.id === "publications");
  assert.equal(afterRemove.metric, 1);
  assert.equal(afterRemove.tier, 1);
  assert.equal(afterRemove.tierName, "Bronze");
});
test("positive evidence deduplicates dates and articles and ignores noise and deletion", () => {
  const rows = [
    ...Array.from({ length: 100 }, () => event("2026-12-01")),
    event("2026-12-01", 1, "highlight_annotation"),
    event("2026-12-01", 1, "modify_annotation"),
    event("2026-12-01", 2, "modify_note"),
    event("2026-12-01", 2, "modify_note"),
    event("2026-12-01", 1, "select_tab", 2),
    ...[
      "download_file",
      "redraw_item",
      "index_item",
      "add_item",
      "delete_annotation",
      "trash_note",
      "close_tab",
      "modify_tags",
    ].map((type) => event("2026-12-02", 3, type)),
  ];
  const badges = new Map(model.milestones(rows).map((b) => [b.id, b]));
  assert.equal(badges.get("rhythm").metric, 1);
  assert.equal(badges.get("papers").metric, 3);
  assert.equal(badges.get("reading").metric, 1);
  assert.equal(badges.get("ink").metric, 1);
});
test("return visits require three distinct days and practice weeks need not be consecutive", () => {
  const rows = [
    "2026-11-02",
    "2026-11-03",
    "2026-11-04",
    "2026-11-16",
    "2026-11-17",
    "2026-11-18",
  ].map((d) => event(d));
  const badges = new Map(model.milestones(rows).map((b) => [b.id, b]));
  assert.equal(badges.get("return").metric, 1);
  assert.equal(badges.get("practice").metric, 2);
  assert.equal(badges.get("practice").tier, 1);
  assert.equal(
    badges.get("practice").levels[0].reachedAt,
    rows.at(-1).timestamp,
  );
});
test("upgrades preserve reached dates and measure progress against the full target", () => {
  const rows = Array.from({ length: 62 }, (_, i) => {
    const date = new Date(2025, 0, 1 + i);
    return event(day(date));
  }).reverse();
  const badge = model.milestones(rows).find((b) => b.id === "rhythm");
  assert.equal(badge.tier, 2);
  assert.equal(badge.target, 100);
  assert.equal(badge.remaining, 38);
  assert.equal(badge.progress, 62 / 100);
  assert.equal(badge.levels[0].reachedAt, "2025-01-07 10:00:00");
  assert.equal(badge.levels[1].reachedAt, "2025-01-30 10:00:00");
  const full = model
    .milestones(
      Array.from({ length: 366 }, (_, i) =>
        event(day(new Date(2024, 0, 1 + i))),
      ),
    )
    .find((b) => b.id === "rhythm");
  assert.equal(full.tier, 4);
  assert.equal(full.progress, 1);
  assert.equal(full.remaining, 0);
});

test("badge progress matches the displayed record and goal, including newly earned tiers", () => {
  const rows = Array.from({ length: 85 }, (_, i) =>
    event(day(new Date(2025, 0, i + 1)), null, "add_note"),
  );
  const publications = Array.from({ length: 19 }, (_, id) => ({
    id,
    itemType: "type" + (id % 4),
  }));
  const badges = new Map(
    model.milestones(rows, { publications }).map((b) => [b.id, b]),
  );
  assert.equal(badges.get("ink").progress, 85 / 180);
  assert.equal(badges.get("publications").progress, 19 / 25);
  assert.equal(badges.get("formats").progress, 4 / 6);
  assert.equal(badges.get("formats").remaining, 2);
  assert.equal(badges.get("formats").tier, 3);
  const locked = model.milestones(rows.slice(0, 2)).find((b) => b.id === "ink");
  assert.equal(locked.progress, 2 / 3);
});

test("milestone evidence shows qualifying activity for each metric, preserving single-call IDs", () => {
  const batch = {
    ...event("2025-01-06", null, "mcp_search"),
    actor: "ai",
    linkedArticles: [1, 2].map((articleId) => ({ articleId, libraryId: 1 })),
  };
  const rows = [
    batch,
    event("2025-01-07", 1, "modify_annotation"),
    event("2025-01-08", 1, "open_file"),
    event("2025-01-09", null, "modify_note"),
    event("2025-01-14", 2, "mcp_annotations"),
    event("2025-01-15", 1, "delete_annotation"),
  ];
  const badges = new Map(model.milestones(rows).map((b) => [b.id, b]));
  const evidence = (id) =>
    model.milestoneEvidence(rows, badges.get(id)).evidence;
  assert.deepEqual(evidence("return"), rows.slice(0, 3));
  assert.deepEqual(evidence("practice"), rows.slice(0, 4));
  assert.deepEqual(evidence("reading"), [rows[1]]);
  assert.deepEqual(evidence("ink"), [rows[3]]);
  assert.deepEqual(evidence("papers"), [batch, rows[1], rows[2], rows[4]]);
  assert.deepEqual(evidence("rhythm"), rows.slice(0, 5));
});

test("standalone notes count toward note days and activity but not article badges", () => {
  const rows = ["2025-01-01", "2025-01-02", "2025-01-03"].map((d) =>
    event(d, null, "modify_note"),
  );
  const badges = new Map(model.milestones(rows).map((b) => [b.id, b]));
  assert.equal(badges.get("ink").tier, 1);
  assert.equal(badges.get("rhythm").metric, 3);
  assert.equal(badges.get("papers").metric, 0);
  assert.equal(badges.get("reading").metric, 0);
});
test("recorded positive evidence survives later deletion, retagging and invalid timestamps", () => {
  const rows = Array.from({ length: 10 }, (_, i) => event("2025-01-01", i + 1));
  const before = model.milestones(rows).find((b) => b.id === "papers");
  const after = model
    .milestones([
      ...rows,
      event("2025-01-02", 1, "delete_item"),
      event("2025-01-02", 2, "trash_item"),
      event("2025-01-03", 3, "modify_tags"),
      { ...event("2025-01-04", 11), timestamp: "invalid" },
    ])
    .find((b) => b.id === "papers");
  assert.equal(before.tier, 1);
  assert.equal(after.metric, before.metric);
  assert.equal(after.levels[0].reachedAt, before.levels[0].reachedAt);
});
test("calendar week identities stay distinct across year boundaries", () => {
  const rows = [
    "2025-12-29",
    "2025-12-30",
    "2025-12-31",
    "2026-01-05",
    "2026-01-06",
    "2026-01-07",
  ].map((d) => event(d));
  const badge = model.milestones(rows).find((b) => b.id === "practice");
  assert.equal(badge.metric, 2);
  assert.equal(badge.levels[0].reachedAt, rows.at(-1).timestamp);
});
test("every milestone maps to an existing 256px transparent PNG medallion", () => {
  const badges = model.milestones([]);
  for (const badge of badges) {
    assert.equal(badge.art, `badges/${badge.id}.png`);
    const filePath = path.join(__dirname, "..", "addon", "content", badge.art);
    const png = fs.readFileSync(filePath);
    assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
    assert.equal(png.readUInt32BE(16), 256);
    assert.equal(png.readUInt32BE(20), 256);
    // Color type 6 (RGBA) or tRNS chunk guarantees circular alpha transparency
    assert.ok(png[25] === 6 || png.includes(Buffer.from("tRNS")));
  }
});
test("seven dated annual medals have independent artwork and do not extend the nine milestone tiers", async () => {
  const { emblems, loadArt } = await import("../src/dashboard/recap-art.mjs");
  const badges = model.milestones([]);
  const catalog = badges.map((badge) =>
    fs.readFileSync(path.join("addon/content", badge.art)),
  );
  assert.equal(badges.length, 9);
  assert.deepEqual(Object.keys(emblems).sort(), [
    "collector",
    "curator",
    "deep",
    "explorer",
    "ink",
    "return",
    "steady",
  ]);
  const doc = { createElementNS: () => ({}) };
  for (const id of Object.keys(emblems)) {
    const image = loadArt({}, doc, id);
    assert.equal(image.src, "badges/annual-" + id + ".png");
    const bytes = fs.readFileSync(path.join("addon/content", image.src));
    assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG");
    assert.equal(bytes.readUInt32BE(16), 256);
    assert.equal(bytes.readUInt32BE(20), 256);
    assert.equal(bytes[25], 6);
    assert.equal(
      catalog.some((other) => bytes.equals(other)),
      false,
    );
    catalog.push(bytes);
  }
  assert.equal(loadArt({}, doc, null), null);
  assert.equal(loadArt({}, doc, "constructor"), null);
});

test("sortMilestones places earned badges by highest tier first and preserves catalog order", () => {
  const sorted = model.sortMilestones([
    { id: "rhythm", tier: 0 },
    { id: "papers", tier: 2 },
    { id: "return", tier: 4 },
    { id: "reading", tier: 0 },
    { id: "ink", tier: 2 },
    { id: "practice", tier: 1 },
  ]);
  assert.deepEqual(
    sorted.map((b) => b.id),
    ["return", "papers", "ink", "practice", "rhythm", "reading"],
  );
});
test("next-up ordering puts the largest cumulative ratios first and keeps maxed badges last", () => {
  const badges = [
    { id: "papers", tier: 4, progress: 1 },
    { id: "ink", tier: 3, progress: 85 / 180 },
    { id: "reading", tier: 0, progress: 4 / 5 },
    { id: "rhythm", tier: 4, progress: 1 },
    { id: "publications", tier: 3, progress: 19 / 25 },
    { id: "coauthors", tier: 3, progress: 27 / 35 },
  ];
  const sorted = model.sortMilestones(badges, "next");
  assert.deepEqual(
    sorted.map((b) => b.id),
    ["reading", "coauthors", "publications", "ink", "rhythm", "papers"],
  );
  assert.equal(badges[0].id, "papers");
  assert.deepEqual(
    model.sortMilestones(badges, "all"),
    model.sortMilestones(badges),
  );
});

test("recent milestones use the date of the earned tier and keep undated or locked badges last", () => {
  const badge = (id, tier, ...dates) => ({
    id,
    tier,
    levels: dates.map((reachedAt) => ({ reachedAt })),
  });
  const badges = [
    badge("papers", 0),
    badge("publications", 3, "2024-01-01", "2026-01-01", null),
    badge("ink", 1, "2024-03-18 09:30:00"),
    badge("practice", 1, "2024-03-18 09:30:00"),
    badge("rhythm", 2, "2022-02-01", "2025-03-18 09:30:00"),
    badge("reading", 1, "2026-01-01"),
  ];
  const sorted = model.sortMilestones(badges, "recent");
  assert.deepEqual(
    sorted.map((b) => b.id),
    ["reading", "rhythm", "ink", "practice", "publications", "papers"],
  );
});

test("personal recovered annotations (all Zotero types) and notes advance milestones while shared-unattributed records do not", () => {
  const personal = [
    {
      ...event("2026-01-01", 1, "highlight_annotation", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-02", 2, "underline_annotation", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-03", 3, "note_annotation", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-04", 4, "text_annotation", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-05", 5, "ink_annotation", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-06", 5, "add_note", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-07", 5, "add_note", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
    {
      ...event("2026-01-08", 5, "add_note", 1),
      origin: "zotero-date-added",
      attribution: "personal",
    },
  ];
  const shared = [
    {
      ...event("2026-02-01", 10, "highlight_annotation", 2),
      origin: "zotero-date-added",
      attribution: "shared-unattributed",
    },
    {
      ...event("2026-02-02", 11, "add_note", 2),
      origin: "zotero-date-added",
      attribution: "shared-unattributed",
    },
  ];
  const byId = new Map(
    model.milestones([...personal, ...shared]).map((b) => [b.id, b]),
  );
  assert.equal(byId.get("reading").metric, 5);
  assert.equal(byId.get("reading").tier, 1);
  assert.equal(byId.get("ink").metric, 3);
  assert.equal(byId.get("ink").tier, 1);
  assert.equal(byId.get("rhythm").metric, 8);
  assert.equal(byId.get("papers").metric, 5);
});
