const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");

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

test("readDashboardPublications reads, deduplicates, sorts, and keeps missing-date works", async () => {
  let capturedSql = "";
  let capturedParams = null;

  const { readDashboardPublications } = loadTS(
    "src/modules/dashboardPublications.ts",
    {
      Zotero: {
        Libraries: { userLibraryID: 1 },
        DB: {
          queryAsync: async (sql, params) => {
            capturedSql = sql;
            capturedParams = params;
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
  assert.match(capturedSql, /publicationsItems/);
  assert.match(capturedSql, /deletedItems/);
  assert.match(capturedSql, /LEFT JOIN itemData d_date/);
  assert.equal(items.length, 3);
  assert.equal(items[0].id, 11);
  assert.equal(items[1].id, 33);
  assert.equal(items[2].id, 22);
  assert.equal(items[1].timestamp, "2024-01-10 10:15:00");
  assert.equal(items[2].timestamp, "2025-08-01 00:00:00");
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
        queryAsync: async () => {
          throw new Error("DB locked");
        },
      },
    },
  });
  const erroredResult = await errored.readDashboardPublications();
  assert.equal(erroredResult.length, 0);
});
