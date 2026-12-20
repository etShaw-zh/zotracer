const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");

function isReadQuery(sql) {
  return ["select", "pragma"].includes(
    sql.match(/^[^a-z]*[^ ]+/i)?.[0].toLowerCase(),
  );
}

test("normalizePublicationTimestamp handles Zotero date formats and dateAdded fallback", () => {
  const { normalizePublicationTimestamp } = loadTS(
    "src/modules/dashboardPublications.ts",
    { Zotero: {} },
  );

  assert.equal(
    normalizePublicationTimestamp(
      "2024-05-12 2024-05-12",
      "2026-01-01 10:00:00",
    ),
    "2024-05-12 00:00:00",
  );
  assert.equal(
    normalizePublicationTimestamp("2024", ""),
    "2024-01-01 00:00:00",
  );
  assert.equal(
    normalizePublicationTimestamp("2024-00-00 2024", "2026-01-01 10:00:00"),
    "2024-01-01 00:00:00",
  );
  assert.equal(
    normalizePublicationTimestamp("2024-05-00 May 2024", "2026-01-01 10:00:00"),
    "2024-05-01 00:00:00",
  );
  assert.equal(
    normalizePublicationTimestamp("2023/9/3", "2026-01-01 10:00:00"),
    "2023-09-03 00:00:00",
  );
  assert.equal(
    normalizePublicationTimestamp("", "2025-11-18 09:30:15"),
    "2025-11-18 09:30:15",
  );
  assert.equal(
    normalizePublicationTimestamp("in preparation", "2026-02-04 14:20:00"),
    "2026-02-04 14:20:00",
  );
});

test("readDashboardPublications reads, deduplicates, attaches creators, and keeps missing-date works", async () => {
  const sqlCalls = [];
  let capturedParams = null;

  const { readDashboardPublications } = loadTS(
    "src/modules/dashboardPublications.ts",
    {
      Zotero: {
        Libraries: { userLibraryID: 1 },
        DB: {
          queryAsync: async (sql, params) => {
            sqlCalls.push(sql);
            capturedParams = params;
            if (!isReadQuery(sql)) return undefined;
            if (sql.includes("itemCreators")) {
              return [
                {
                  itemId: 11,
                  firstName: "明",
                  lastName: "王",
                  fieldMode: 0,
                  creatorType: "author",
                },
                {
                  itemId: 11,
                  firstName: "Alice",
                  lastName: "Chen",
                  fieldMode: 0,
                  creatorType: "author",
                },
                {
                  itemId: 22,
                  firstName: "明",
                  lastName: "王",
                  fieldMode: 0,
                  creatorType: "author",
                },
              ];
            }
            return [
              {
                id: 22,
                key: "PUB22",
                libraryId: 1,
                itemType: "bookSection",
                title: "Recent Chapter",
                date: "2025-08-00 August 2025",
                dateAdded: "2025-09-01 12:00:00",
              },
              {
                id: 11,
                key: "PUB11",
                libraryId: 1,
                itemType: "journalArticle",
                title: "First Article",
                date: "2022-03-15 2022-03-15",
                dateAdded: "2025-08-01 08:00:00",
              },
              {
                id: 11,
                key: "PUB11",
                libraryId: 1,
                itemType: "journalArticle",
                title: "Duplicate Row",
                date: "2022-03-15",
                dateAdded: "2025-08-01 08:00:00",
              },
              {
                id: 33,
                key: "PUB33",
                libraryId: 1,
                itemType: "report",
                title: "Undated Report",
                date: "",
                dateAdded: "2024-01-10 10:15:00",
              },
            ];
          },
        },
      },
    },
  );

  const items = await readDashboardPublications();
  assert.deepEqual([...capturedParams], [1]);
  assert.match(sqlCalls[0], /publicationsItems/);
  assert.match(sqlCalls[0], /deletedItems/);
  assert.match(sqlCalls[0], /LEFT JOIN itemData d_date/);
  assert.equal(sqlCalls.length, 2);
  for (const sql of sqlCalls) {
    assert.equal(
      sql
        .match(/^[^a-z]*[^ ]+/i)
        ?.toString()
        .toLowerCase(),
      "select",
    );
  }
  assert.equal(items.length, 3);
  assert.equal(items[0].id, 11);
  assert.equal(items[0].creators.length, 2);
  assert.equal(items[0].creators[1].firstName, "Alice");
  assert.equal(items[1].id, 33);
  assert.equal(items[1].creators.length, 0);
  assert.equal(items[2].id, 22);
  assert.equal(items[2].creators.length, 1);
  assert.equal(items[1].timestamp, "2024-01-10 10:15:00");
  assert.equal(items[2].timestamp, "2025-08-01 00:00:00");
  assert.equal(items[0].dateSource, "publication");
  assert.equal(items[1].dateSource, "dateAdded");
  assert.equal(items[2].dateSource, "publication");

  const { default: reports } = await import(
    "../src/dashboard/report-model.mjs"
  );
  const { default: model } = await import("../src/dashboard/model.mjs");
  const report = (year) =>
    reports.buildPeriodicReport({
      now: new Date(2026, 0, 1),
      kind: "year",
      anchor: new Date(year, 0, 1),
      publications: items,
    });
  assert.equal(report(2024).periodPublications.length, 0);
  assert.equal(report(2025).periodPublications[0].date, "2025-08");
  assert.equal(
    model
      .milestones([], { publications: items })
      .find((badge) => badge.id === "publications").metric,
    3,
  );
});

test("readDashboardPublications degrades gracefully when creators query fails", async () => {
  const { readDashboardPublications } = loadTS(
    "src/modules/dashboardPublications.ts",
    {
      Zotero: {
        Libraries: { userLibraryID: 1 },
        DB: {
          queryAsync: async (sql) => {
            if (!isReadQuery(sql)) return undefined;
            if (sql.includes("itemCreators")) {
              throw new Error("missing creator column");
            }
            return [
              {
                id: 7,
                key: "PUB7",
                libraryId: 1,
                itemType: "journalArticle",
                title: "Paper",
                date: "2024-02-01",
                dateAdded: "2024-02-02 00:00:00",
              },
            ];
          },
        },
      },
    },
  );
  const items = await readDashboardPublications();
  assert.equal(items.length, 1);
  assert.equal(items[0].creators.length, 0);
});

test("readDashboardPublications returns an empty array when Zotero.DB errors or is absent", async () => {
  const missing = loadTS("src/modules/dashboardPublications.ts", {
    Zotero: {},
  });
  const missingResult = await missing.readDashboardPublications();
  assert.equal(missingResult.length, 0);

  const errored = loadTS("src/modules/dashboardPublications.ts", {
    Zotero: {
      Libraries: { userLibraryID: 1 },
      DB: {
        queryAsync: async (sql) => {
          if (!isReadQuery(sql)) return undefined;
          throw new Error("DB locked");
        },
      },
    },
  });
  const erroredResult = await errored.readDashboardPublications();
  assert.equal(erroredResult.length, 0);
});
