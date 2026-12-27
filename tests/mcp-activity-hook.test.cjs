const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { spawnSync } = require("node:child_process");
const { activityForHook, runHook } = require("../scripts/mcp-activity.cjs");

const call = {
  session_id: "private-session",
  tool_use_id: "private-use",
  hook_event_name: "PostToolUse",
  tool_name: "mcp__beaver_zotero__search_by_topic",
  tool_input: { topic_query: "private topic" },
  tool_response: {
    content: [{ type: "text", text: "private results" }],
    structuredContent: { results: [{ title: "private paper" }], total: 400 },
  },
  transcript_path: "/private/session",
};

function event(tool_name, tool_input, tool_response = { content: [] }) {
  return activityForHook("codex", {
    ...call,
    tool_name,
    tool_input,
    tool_response,
  });
}

test("search redacts every payload and scopes retry IDs by session and client", () => {
  const result = activityForHook("codex", call);
  assert.match(result.callId, /^[0-9a-f]{32}$/);
  assert.deepEqual(result, {
    client: "codex",
    service: "beaver",
    callId: result.callId,
    tool: "search_by_topic",
    action: "search",
    resultCount: 1,
  });
  assert.deepEqual(activityForHook("codex", call), result);
  for (const field of ["session_id", "tool_use_id"]) {
    assert.notEqual(
      activityForHook("codex", { ...call, [field]: "other" }).callId,
      result.callId,
    );
  }
  assert.notEqual(activityForHook("claude-code", call).callId, result.callId);
});

test("Beaver target IDs distinguish personal, group, ambiguous and batch input", () => {
  const read = (attachment_id) =>
    event("mcp__beaver-zotero__read_attachment", { attachment_id });
  assert.equal(read("u-ABCD1234").action, "pages");
  assert.equal(read("u-ABCD1234").itemKey, "ABCD1234");
  assert.equal(read("1-ABCD1234").itemKey, "ABCD1234");
  assert.equal(read("g42-ABCD1234").groupId, 42);
  assert.equal(read("g42-ABCD1234").itemKey, "ABCD1234");
  for (const id of [
    "9-ABCD1234",
    "g0-ABCD1234",
    "u-abcdefgh",
    "u-ABCD1234/private",
  ]) {
    assert.equal(read(id).itemKey, undefined);
    assert.equal(read(id).groupId, undefined);
  }
  const details = (item_ids) =>
    event("mcp__beaver__get_item_details", { item_ids });
  assert.equal(details(["u-1234ABCD"]).itemKey, "1234ABCD");
  assert.equal(details(["u-1234ABCD", "g42-ABCD1234"]).itemKey, undefined);
  assert.equal(
    event("mcp__beaver__read_note", { note_id: "u-ABCD1234" }).action,
    "notes",
  );
  assert.equal(
    event("mcp__beaver__create_note", {
      parent_id: "u-ABCD1234",
      content: "private text",
    }).itemKey,
    "ABCD1234",
  );
  assert.equal(
    event("mcp__beaver__find_annotations", {
      attachment_id: "u-ABCD1234",
      library: "g42",
    }).itemKey,
    undefined,
  );
});

test("Beaver JSON text results count this page and preserve only a single explicit group", () => {
  const result = (data) => ({
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  });
  const page = result({
    has_more: true,
    next_offset: 12,
    results: [
      { item_id: "g42-ABCD1234", title: "private" },
      { item_id: "g42-ABCD1235" },
    ],
  });
  for (const name of ["search_by_topic", "search_by_metadata"]) {
    const search = (libraries_filter) =>
      event("mcp__beaver_zotero__" + name, { libraries_filter }, page);
    const oneGroup = search(["g42"]);
    assert.equal(oneGroup.groupId, 42);
    assert.equal(oneGroup.itemKey, undefined);
    assert.equal(oneGroup.resultCount, 2);
    assert.deepEqual(oneGroup.targets, [
      { itemKey: "ABCD1234", groupId: 42 },
      { itemKey: "ABCD1235", groupId: 42 },
    ]);
    assert.doesNotMatch(JSON.stringify(oneGroup), /private|title|item_id/);
    for (const scope of [
      undefined,
      ["u", "g42"],
      ["42"],
      ["g0"],
      ["g9007199254740992"],
      ["private"],
    ]) {
      assert.equal(search(scope).groupId, undefined);
    }
  }
  const list = event(
    "mcp__beaver-zotero__list_items",
    { library: "g42" },
    result({ total_count: 77, has_more: false, next_offset: null, items: [] }),
  );
  assert.equal(list.groupId, 42);
  assert.equal(list.resultCount, 0);
  assert.equal(
    event(
      "mcp__beaver__get_item_details",
      { item_ids: ["u-ABCD1234"] },
      result({ items: [], not_found: ["u-ABCD1234"] }),
    ),
    undefined,
  );
  assert.equal(
    event(
      "mcp__beaver__create_note_annotations",
      { attachment_id: "g42-ABCD1234" },
      result({
        created: [],
        failed: [{ error: "private" }],
        total_created: 0,
        total_failed: 1,
      }),
    ),
    undefined,
  );
});

test("a partially successful Beaver annotation batch counts once against the attachment", () => {
  const input = { attachment_id: "g42-PAPER123" };
  const response = {
    created: [{ annotation_id: "g42-SECRET11" }],
    total_created: 1,
    failed: [{ error: "PRIVATE" }],
    total_failed: 1,
  };
  for (const tool of [
    "create_note_annotations",
    "create_highlight_annotations",
  ]) {
    const report = (result) =>
      event("mcp__beaver_zotero__" + tool, input, result);
    const content = [{ type: "text", text: JSON.stringify(response) }];
    const result = report({ structuredContent: response });
    assert.ok(result, tool);
    assert.deepEqual(result, {
      client: "codex",
      service: "beaver",
      callId: result.callId,
      tool,
      action: "write",
      resultCount: 1,
      groupId: 42,
      itemKey: "PAPER123",
    });
    assert.deepEqual(report({ content }), result);
    assert.deepEqual(report({ structuredContent: response, content }), result);
    assert.equal(
      report({ ...response, total_created: 0, created: [] }),
      undefined,
    );
    assert.equal(report({ ...response, created: [] }), undefined);
    assert.equal(report({ ...response, success: false }), undefined);
    assert.equal(
      report({ isError: true, structuredContent: response }),
      undefined,
    );
  }
  assert.equal(event("mcp__beaver__list_items", {}, response), undefined);
});

test("Beaver counts created annotations once across receipt formats, never requested items", () => {
  const input = {
    attachment_id: "u-PAPER123",
    items: [{ text: "PRIVATE" }, {}, {}],
  };
  const created = [
    { annotation_id: "u-SECRET11", comment: "PRIVATE" },
    { zotero_key: "SECRET22" },
  ];
  const receipt = { created, total_created: 2, total_failed: 1 };
  const block = { type: "text", text: JSON.stringify(receipt) };
  for (const tool of [
    "create_highlight_annotations",
    "create_note_annotations",
  ]) {
    const report = (response) => event("mcp__beaver__" + tool, input, response);
    for (const response of [
      { created },
      { total_created: 2 },
      { created, failed: [{ error: "PRIVATE" }], total_failed: 1 },
      { total_created: 2, total_failed: 1 },
      { structuredContent: receipt, content: [block] },
      { content: [block, block] },
      [block],
      block.text,
    ]) {
      const result = report(response);
      assert.equal(result?.resultCount, 2);
      assert.equal(result.itemKey, "PAPER123");
      assert.equal(result.targets, undefined);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE|SECRET/);
    }
    for (const response of [
      { content: [] },
      "OK",
      { success: true, data: receipt },
    ]) {
      const legacy = report(response);
      assert.equal(legacy?.action, "write");
      assert.equal(Object.hasOwn(legacy, "resultCount"), false);
    }
  }
  assert.equal(
    event("mcp__beaver__create_note", {}, { total_created: 2 }).resultCount,
    undefined,
  );
});

test("Beaver rejects zero, failed, malformed and inconsistent annotation receipts", () => {
  const created = [{ annotation_id: "u-SECRET11" }];
  const block = (data) => ({ type: "text", text: JSON.stringify(data) });
  for (const response of [
    { created: [] },
    { total_created: 0 },
    { total_created: 0, created },
    { total_created: -1 },
    { total_created: "1" },
    { total_created: 1.5 },
    { total_created: Number.MAX_SAFE_INTEGER + 1 },
    { total_created: 2, created },
    { total_created: 1, created: null },
    { failed: [{ error: "PRIVATE" }] },
    { total_failed: 2 },
    { failed: true },
    { created: [null] },
    { created: [{}] },
    { created: [{ annotation_id: "invalid" }] },
    { created: [{ annotation_id: "g4-SECRET11" }] },
    { created, attachment_id: "u-OTHER123" },
    { created: [{ ...created[0], error: "PRIVATE" }] },
    { created: [{ ...created[0], failed: true }] },
    { created: [{ ...created[0], zotero_key: "SECRET22" }] },
    { created: [...created, ...created] },
    { created: [...created, { zotero_key: "SECRET11" }] },
    { structuredContent: { created }, content: [block({ total_created: 0 })] },
    {
      structuredContent: { created },
      content: [block({ created: [{ zotero_key: "OTHER123" }] })],
    },
    { content: [block({ created }), block({ total_created: 2 })] },
    { isError: true, content: [block({ created })] },
  ]) {
    assert.equal(
      event(
        "mcp__beaver__create_highlight_annotations",
        { attachment_id: "u-PAPER123" },
        response,
      ),
      undefined,
    );
  }
});

test("Zotero fulltext reports truncated text, skipping missing items or failed extraction", () => {
  const fulltext = (text) =>
    event(
      "mcp__zotero__zotero_get_item_fulltext",
      { item_key: "ABCD1234" },
      { content: [{ type: "text", text }] },
    );
  const ok = fulltext(
    "# Private\n\n---\n\n## Full Text (pages 1-10 of 15 — TRUNCATED)\n\nprivate fulltext",
  );
  assert.equal(ok.itemKey, "ABCD1234");
  assert.equal(ok.action, "fulltext");
  assert.doesNotMatch(JSON.stringify(ok), /private/i);
  for (const text of [
    "No item found with key: ABCD1234",
    "Error: File download failed.\n\n---\n\n# Private",
    "# Private\n\n---\n\nNo suitable attachment found for this item.",
  ]) {
    assert.equal(fulltext(text), undefined);
  }
});

test("Zotero MCP reports the input target only for a single unambiguous item", () => {
  const item = { item_key: "ABCD1234" };
  for (const [tool, action] of [
    ["zotero_get_item_metadata", "metadata"],
    ["zotero_get_item_fulltext", "fulltext"],
    ["zotero_read_pdf_pages", "pages"],
    ["zotero_get_annotations", "annotations"],
    ["zotero_get_notes", "notes"],
    ["zotero_manage_note", "write"],
  ]) {
    const result = event("mcp__zotero__" + tool, item);
    assert.equal(result.action, action);
    assert.equal(result.itemKey, item.item_key);
  }
  const details = (args) =>
    event("mcp__zotero-mcp__zotero_get_item_children", args);
  assert.equal(
    details({ item_keys: ["ABCD1234", "ZZZZ1234"] }).itemKey,
    undefined,
  );
  assert.equal(details({ ...item, library_id: 9 }).itemKey, undefined);
  assert.equal(
    details({ ...item, library_type: "group", library_id: "42" }).groupId,
    42,
  );
  assert.equal(details({ ...item, library_type: "group" }).itemKey, undefined);
  assert.equal(
    details({ ...item, library_type: "group", library_id: [42] }).itemKey,
    undefined,
  );
  assert.equal(
    details({ item_key: ["ABCD1234", "ZZZZ1234"] }).itemKey,
    undefined,
  );
});

test("counts returned hits, never a search input key, limit, or total matches", () => {
  const search = (result) =>
    event(
      "mcp__zotero_mcp__zotero_search_items",
      { item_key: "ZZZZ1234", limit: 25 },
      result,
    );
  const result = search([
    {
      type: "text",
      text: "# Search Results for 'private'\n\n## 1. Private\n**Item Key:** ABCD1234\n\n## 2. Private\n**Item Key:** ABCD1235",
    },
  ]);
  assert.equal(result.resultCount, 2);
  assert.equal(result.itemKey, undefined);
  assert.deepEqual(result.targets, [
    { itemKey: "ABCD1234" },
    { itemKey: "ABCD1235" },
  ]);
  assert.equal(
    search("No items found matching query: 'private'").resultCount,
    0,
  );
  assert.equal(
    search({ content: [{ type: "text", text: '{"items":[],"total":55}' }] })
      .resultCount,
    0,
  );
  assert.equal(
    search({ structuredContent: { count: -1, total: 50 } }).resultCount,
    undefined,
  );
  assert.equal(
    search({ structuredContent: { count: 2.5 } }).resultCount,
    undefined,
  );
});

test("Beaver scopes each returned hit and never includes nested references or missing batch items", () => {
  const items = [
    {
      item_id: "u-FIRST123",
      title: "PRIVATE",
      attachments: [{ attachment_id: "u-SECRET22" }],
    },
    { item_id: "1-FIRST123" },
    { item_id: "g7-FIRST123" },
    { item_id: "g7-OTHER123", status: "failed" },
    { item_id: "g7-BADGROUP", error: "PRIVATE" },
    { item_id: "9-BADLOCAL" },
    { item_id: "g0-BADGROUP" },
    { item_id: "u-lowerkey" },
    { item_id: "g3-THIRD123", notes: [{ item_id: "u-SECRET11" }] },
  ];
  const expected = [
    { itemKey: "FIRST123", personal: true },
    { itemKey: "FIRST123", groupId: 7 },
    { itemKey: "THIRD123", groupId: 3 },
  ];
  const list = event(
    "mcp__beaver__list_items",
    { library: "Private Library" },
    {
      structuredContent: { items, total_count: 200 },
      content: [{ type: "text", text: JSON.stringify({ items }) }],
    },
  );
  assert.equal(list.resultCount, items.length);
  assert.deepEqual(list.targets, expected);
  assert.doesNotMatch(JSON.stringify(list), /PRIVATE|SECRET|OTHER|BAD/);
  const details = event(
    "mcp__beaver__get_item_details",
    {
      item_ids: [
        "u-FIRST123",
        "g7-FIRST123",
        "g7-OTHER123",
        "g3-THIRD123",
        "g4-ABSENT12",
      ],
    },
    {
      content: [
        {
          type: "text",
          text: JSON.stringify({ items, not_found: ["g4-ABSENT12"] }),
        },
      ],
    },
  );
  assert.equal(details.itemKey, undefined);
  assert.deepEqual(details.targets, expected);
});

test("Beaver detail calls with only failed rows never credit the requested paper", () => {
  const missing = { item_id: "u-PAPER001", status: "not_found" };
  const failed = { item_id: "u-PAPER002", error: "PRIVATE" };
  const success = { item_id: "u-PAPER003", title: "PRIVATE" };
  const report = (items) =>
    event(
      "mcp__beaver__get_item_details",
      { item_ids: items.map((row) => row.item_id) },
      { structuredContent: { items } },
    );
  assert.equal(report([missing]), undefined);
  assert.equal(report([missing, failed]), undefined);
  assert.deepEqual(report([missing, success, failed]).targets, [
    { itemKey: "PAPER003", personal: true },
  ]);
});

test("Zotero search accepts only returned item fields, with library and stable deduplication", () => {
  const search = (data) =>
    event(
      "mcp__zotero__zotero_search_items",
      { query: "PRIVATE", item_keys: ["SECRET11"], search_all_libraries: true },
      { structuredContent: data },
    );
  const items = [
    {
      key: "FIRST123",
      library: { type: "user", id: 55 },
      data: { title: "PRIVATE" },
    },
    { key: "FIRST123", library: { type: "group", id: "55" } },
    { key: "FIRST123", library: { type: "group", id: 55 } },
    { item_key: "SECOND12" },
    { itemKey: "THIRD123" },
    { data: { key: "FOURTH12" } },
    {
      title: "SECRET22",
      citation_key: "SECRET33",
      abstract: "**Item Key:** SECRET44",
    },
    { key: "SECRET55", library: { type: "group", id: "invalid" } },
    { item_key: "SECRET66", status: "not_found" },
    { item_key: "SECRET77", success: false },
    { item_key: "private1" },
  ];
  const result = search({ results: items, total: 600 });
  assert.equal(result.resultCount, items.length);
  assert.deepEqual(result.targets, [
    { itemKey: "FIRST123", personal: true },
    { itemKey: "FIRST123", groupId: 55 },
    { itemKey: "SECOND12" },
    { itemKey: "THIRD123" },
    { itemKey: "FOURTH12" },
  ]);
  assert.equal(search({ items: [] }).targets, undefined);
  assert.doesNotMatch(JSON.stringify(result), /SECRET|PRIVATE/);
  assert.deepEqual(search([{ key: "FIRST123" }]).targets, [
    { itemKey: "FIRST123" },
  ]);
});

test("Zotero Markdown results support mixed libraries, quoted keys and content split across blocks", () => {
  const result = event(
    "mcp__zotero__zotero_get_recent",
    {},
    {
      content: [
        {
          type: "text",
          text: "## 1. PRIVATE\n**Item Key:** FIRST123\n**Library:** Group (groupID=21)\n**Abstract:** SECRET11",
        },
        {
          type: "text",
          text: "## 2. PRIVATE\n**Item Key:** `FIRST123`\n**Library:** Library (personal)\n**Citation Key:** SECRET22\n**Item Key:** SECRET33more",
        },
      ],
    },
  );
  assert.deepEqual(result.targets, [
    { itemKey: "FIRST123", groupId: 21 },
    { itemKey: "FIRST123", personal: true },
  ]);
  assert.equal(result.resultCount, 2);
  assert.doesNotMatch(JSON.stringify(result), /SECRET|PRIVATE/);
});

test("batch keys preserve order and skip missing children, rejected updates and unrelated data", () => {
  const keys = ["FIRST123", "SECOND12", "THIRD123"];
  const children = event(
    "mcp__zotero__zotero_get_item_children",
    { item_key: keys, library_type: "group", library_id: 42 },
    "## First (`FIRST123`)\n  - [SECRET11] Attachment: PRIVATE\n## Second (`SECOND12`)\n  Error fetching children for this key.\n## Third (`THIRD123`)\n  No child items.",
  );
  assert.deepEqual(children.targets, [
    { itemKey: "FIRST123", groupId: 42 },
    { itemKey: "THIRD123", groupId: 42 },
  ]);
  const update = (text) =>
    event(
      "mcp__zotero__zotero_batch_update",
      { item_keys: keys, add_tags: ["PRIVATE"] },
      text,
    );
  assert.deepEqual(
    update("Items processed: 3\nItems updated: 3\nItems skipped: 0").targets,
    keys.map((itemKey) => ({ itemKey })),
  );
  assert.equal(
    update("Items processed: 3\nItems updated: 2\nItems skipped: 1").targets,
    undefined,
  );
  assert.deepEqual(
    update({
      structuredContent: {
        items: [{ key: "SECOND12", error: "PRIVATE" }, { key: "THIRD123" }],
      },
    }).targets,
    [{ itemKey: "THIRD123" }],
  );
  const single = event(
    "mcp__zotero__zotero_get_item_fulltext",
    { item_key: "FIRST123" },
    "**Item Key:** SECRET11",
  );
  assert.equal(single.itemKey, "FIRST123");
  assert.equal(single.targets, undefined);
});

test("Zotero batches use returned IDs or verifiable successes, excluding failed entries", () => {
  const add = (response) =>
    event("mcp__zotero__zotero_add_item", { source: "PRIVATE" }, response);
  const rows = [
    { key: "FIRST123" },
    { key: "SECRET11", error: "PRIVATE" },
    { key: "THIRD123" },
  ];
  const expected = [{ itemKey: "FIRST123" }, { itemKey: "THIRD123" }];
  assert.deepEqual(add(rows).targets, expected);
  assert.deepEqual(
    add(
      "# zotero_add_item\nAdded 2/3 items.\n1. `FIRST123` — PRIVATE\n2. ❌ SECRET11\n3. `THIRD123` — PRIVATE",
    ).targets,
    expected,
  );
  const batch = (response) =>
    event(
      "mcp__zotero__zotero_batch_update",
      { item_keys: '["FIRST123","SECRET11","THIRD123"]' },
      response,
    );
  assert.deepEqual(
    batch(
      "Items processed: 3\nItems updated: 2\nItems skipped: 0\nItems failed: 1\n\n## Failed\n- SECRET11: PRIVATE",
    ).targets,
    expected,
  );
  assert.equal(
    batch("Items processed: 2\nItems updated: 2\nItems skipped: 0").targets,
    undefined,
  );
  assert.deepEqual(batch({ results: rows, total_failed: 1 }).targets, expected);
  assert.deepEqual(batch({ not_found: ["SECRET11"] }).targets, expected);
  assert.equal(batch({ items: [] }).targets, undefined);
  assert.equal(batch({ returned_count: 1 }).targets, undefined);
});

test("all-failed writes are not calls, but empty searches and partial writes are", () => {
  const failedRows = [
    { key: "FIRST123", status: "failed" },
    { key: "SECOND12", error: "PRIVATE" },
  ];
  const args = { item_keys: ["FIRST123", "SECOND12"] };
  const update = (report) =>
    event("mcp__zotero__zotero_batch_update", args, report);
  const none = "Items processed: 2\nItems updated: 0\nItems failed: 2";
  for (const report of [
    none,
    failedRows,
    { structuredContent: { results: failedRows, total_failed: 2 } },
    {
      content: [{ type: "text", text: JSON.stringify({ items: failedRows }) }],
    },
  ])
    assert.equal(update(report), undefined);
  assert.equal(
    event(
      "mcp__zotero__zotero_add_item",
      {},
      "# zotero_add_item\nAdded 0/2 items.\n1. ❌ PRIVATE",
    ),
    undefined,
  );
  assert.equal(update(none + "\n# Batch 2\nItems updated: 1").action, "write");
  assert.equal(
    event("mcp__zotero__zotero_search_items", {}, { items: [] }).resultCount,
    0,
  );
});

test("scoped searches reject mismatched libraries and isolate JSON content blocks", () => {
  const beaver = event(
    "mcp__beaver__search_by_topic",
    { libraries_filter: ["g42"] },
    {
      results: [
        { item_id: "u-SECRET11" },
        { item_id: "g7-SECRET22" },
        { item_id: "g42-FIRST123" },
      ],
    },
  );
  assert.deepEqual(beaver.targets, [{ itemKey: "FIRST123", groupId: 42 }]);
  const zotero = event(
    "mcp__zotero__zotero_advanced_search",
    {},
    {
      content: [
        { type: "text", text: '{"item_key":"FIRST123","title":"PRIVATE"}' },
        { type: "text", text: '{"item_key":"SECOND12"}' },
      ],
    },
  );
  assert.deepEqual(zotero.targets, [
    { itemKey: "FIRST123" },
    { itemKey: "SECOND12" },
  ]);
  assert.equal(zotero.resultCount, 2);
});

test("ignores non-MCP, background, unsuccessful, malformed and unknown calls", () => {
  for (const tool_name of [
    "read_attachment",
    "mcp__other__read_attachment",
    "mcp__zotero__zotero_update_search_database",
    "mcp__zotero__toString",
    "mcp__beaver__list_servers",
    "mcp__beaver__search_by_topic__spoof",
  ])
    assert.equal(event(tool_name, {}), undefined);
  assert.equal(activityForHook("unknown", call), undefined);
  for (const change of [
    { hook_event_name: "PreToolUse" },
    { hook_event_name: "PostToolUseFailure" },
    { tool_use_id: "" },
    { session_id: null },
    { tool_input: "secret" },
    { tool_response: null },
    { tool_response: 42 },
    { tool_response: true },
    { tool_response: { isError: true } },
    { tool_response: { is_error: true } },
    { tool_response: { error: "private" } },
    { tool_response: { structuredContent: { success: false } } },
    { tool_response: [{ type: "text", text: '{"error":"secret"}' }] },
    { tool_response: "Error fetching item full text: secret" },
    { tool_response: "Input error: secret" },
    { tool_response: "MCP error -32603: secret" },
    { tool_response: "Search failed: secret" },
    { tool_response: "MCP access unavailable" },
    { tool_response: "Invalid arguments for search_by_topic: secret" },
    {
      tool_response: {
        content: [
          {
            type: "text",
            text: "# Title\n\n---\n\nNo suitable attachment found for this item.",
          },
        ],
      },
    },
    {
      tool_response: {
        content: [{ type: "text", text: "No item found with key: ABCD1234" }],
      },
    },
    { tool_response: { status: "async_launched" } },
    { tool_input: { run_in_background: true } },
  ])
    assert.equal(activityForHook("codex", { ...call, ...change }), undefined);
});

test("navigation and export receipts never retain content, counts or paper references", () => {
  const { SERVICE_TOOLS } = require("../scripts/mcp-activity.cjs");
  for (const [service, tools] of Object.entries(SERVICE_TOOLS)) {
    const alias = service === "beaver" ? "beaver-zotero" : service + "-zotero";
    for (const [tool, action] of Object.entries(tools)) {
      if (action !== "auxiliary") continue;
      const name = `mcp__${alias}__${tool}`;
      const input = {
        attachment_id: "g123-PAPER001",
        item_key: "PAPER001",
        itemKeys: ["PAPER001"],
        collectionKey: "SECRET12",
        library: "g123",
        action: "create",
      };
      const payload = {
        success: true,
        key: "SECRET12",
        items: [{ item_id: "u-PAPER001" }],
        results: [{ name: "private", key: "SECRET12" }],
        count: 8,
        content: "private",
        exportedCount: 1,
      };
      const output = {
        zotero_manage_collection: "Successfully created collection private",
        zotero_create_collection: "Successfully created collection private",
        zotero_update_collection: "Updated collection private",
        zotero_delete_collection: "Deleted collection private",
        zotero_export_bibliography: "# Bibliography (apa)\n1. private",
      }[tool] ?? { structuredContent: payload };
      const result = event(name, input, output);
      assert.deepEqual(
        result,
        { client: "codex", service, tool, action, callId: result?.callId },
        tool,
      );
      assert.equal(event(name, input, { isError: true }), undefined, tool);
      assert.equal(
        event(name, input, { structuredContent: { success: false } }),
        undefined,
        tool,
      );
    }
  }
  assert.equal(event("mcp__beaver__list_libraries", {}).action, "auxiliary");
  assert.equal(event("mcp__zotero__get_collections", {}).action, "auxiliary");
  assert.equal(
    event(
      "mcp__zotero__zotero_manage_collection",
      { action: "update" },
      "No change: collection already matches.",
    ),
    undefined,
  );
  assert.equal(
    event(
      "mcp__zotero__zotero_export_bibliography",
      {},
      "No bibliography entries produced.",
    ),
    undefined,
  );
  assert.equal(
    event(
      "mcp__cookjohn-zotero__create_collection",
      { name: "private" },
      { data: { error: "denied" } },
    ),
    undefined,
  );
  assert.equal(
    event(
      "mcp__cookjohn-zotero__delete_collection",
      { dryRun: true },
      { success: true },
    ),
    undefined,
  );
  assert.equal(
    event(
      "mcp__cookjohn-zotero__export_bibliography",
      {},
      { exportedCount: 0 },
    ),
    undefined,
  );
});

test("54yyyu collection error headings do not turn failures into navigation events", () => {
  const run = (tool, text) =>
    event(
      "mcp__54yyyu-zotero__" + tool,
      {},
      {
        content: [{ type: "text", text }],
      },
    );
  for (const newline of ["\n", "\r\n"]) {
    const heading = "# Zotero Collections" + newline + newline;
    assert.equal(
      run(
        "zotero_get_collections",
        heading + "Error fetching collections: offline",
      ),
      undefined,
    );
    for (const body of [
      "No collections found in your Zotero library.",
      "- **Error fetching collections: offline** (Key: SECRET12)",
    ])
      assert.equal(
        run("zotero_get_collections", heading + body).action,
        "auxiliary",
      );
  }
  assert.equal(
    run("zotero_get_tags", "Error fetching tags: offline"),
    undefined,
  );
  assert.equal(
    run(
      "zotero_list_feeds",
      "# RSS Feeds\n\n- **Last checked:** yesterday (error: offline)",
    ).action,
    "auxiliary",
  );
  const hit = run(
    "zotero_search_items",
    "# Search Results\n\n## 1. Error fetching collections: offline\n**Item Key:** PAPER001",
  );
  assert.deepEqual(hit.targets, [{ itemKey: "PAPER001" }]);
});

test("duplicate discovery and merge distinguish a plan from a committed change", () => {
  const name = "mcp__zotero__zotero_find_duplicates";
  const hits = event(
    name,
    {},
    "# Found 1 duplicate groups (1 by DOI, 0 by title)\n## Group: PRIVATE1\n- `PAPER001` — title 1\n- `PAPER002` — title 2",
  );
  assert.equal(hits.action, "search");
  assert.equal(hits.resultCount, 2);
  assert.deepEqual(hits.targets, [
    { itemKey: "PAPER001" },
    { itemKey: "PAPER002" },
  ]);
  assert.equal(event(name, {}, "No duplicates found.").resultCount, 0);
  const merge = (args, text) =>
    event("mcp__zotero__zotero_merge_duplicates", args, text);
  const args = {
    keeper_key: "PAPER001",
    duplicate_keys: ["PAPER002"],
    confirm: true,
  };
  for (const text of [
    "# Merge Preview (dry run)",
    "Merge partially completed.",
    "Nothing to merge",
    "# Auto-merge complete\n\n- Groups merged: **0** of 2 planned",
  ]) {
    assert.equal(merge(args, text), undefined);
  }
  assert.equal(merge({ confirm: false }, "Merge complete."), undefined);
  assert.equal(
    merge(
      { confirm: true, auto: true },
      "# Auto-merge complete\n\n- Groups merged: **0** of 2 planned",
    ),
    undefined,
  );
  const one = merge(
    args,
    "Merge complete.\n\n- Duplicates trashed: `PAPER002`",
  );
  assert.equal(one.action, "write");
  assert.equal(one.itemKey, "PAPER001");
  assert.doesNotMatch(JSON.stringify(one), /PAPER002/);
  const auto = merge(
    { auto: true, confirm: true },
    "# Auto-merge complete\n\n- Groups merged: **1** of 2 planned",
  );
  assert.equal(auto.action, "write");
  assert.equal(auto.targets, undefined);
});

test("cross-library copy links only confirmed creations in their destination", () => {
  const copy = (status, target = "ID=123 (type=group)", extra = {}) =>
    event(
      "mcp__54yyyu-zotero__zotero_copy_items_between_libraries",
      { item_keys: ["SOURCE01", "SOURCE02"], ...extra },
      "# zotero_copy_items_between_libraries\n\n- **Source library:** ID=0 (type=user)\n- **Target library:** " +
        target +
        "\n\n### ✅ private\n- **Status:** " +
        status +
        "\n- **Source Key:** `SOURCE01`\n- **Target Key:** `NEWITEM1`\n### ✅ private\n- **Status:** Skipped\n- **Source Key:** `SOURCE02`\n- **Target Key:** `PRIVATE1`",
    );
  assert.equal(copy("Skipped"), undefined);
  assert.equal(copy("Reused"), undefined);
  assert.equal(
    copy("Copied", undefined, { item_keys: ["SOURCE02"] }),
    undefined,
  );
  assert.equal(
    copy("Copied", undefined, { target_library_id: 456 }).targets,
    undefined,
  );
  const result = copy("Copied");
  assert.equal(result.action, "write");
  assert.deepEqual(result.targets, [{ itemKey: "NEWITEM1", groupId: 123 }]);
  assert.doesNotMatch(JSON.stringify(result), /SOURCE|PRIVATE|private/);
  assert.deepEqual(copy("Copied", "ID=0 (type=user)").targets, [
    { itemKey: "NEWITEM1", personal: true },
  ]);
});

test("feed, related-paper and Scite results exclude external identifiers and failures", () => {
  const run = (tool, response, args = {}) =>
    event("mcp__54yyyu-zotero__" + tool, args, response);
  const feed = run(
    "zotero_get_feed_items",
    "# Feed: private\n### article\n- **Status:** Unread\n**Item Key:** EXTERNAL",
  );
  assert.equal(feed.resultCount, 1);
  assert.equal(feed.targets, undefined);
  assert.equal(
    run("zotero_get_feed_items", "No feed found with libraryID=1."),
    undefined,
  );
  const related = run(
    "zotero_find_related_papers",
    "# Related Papers for: private\n\nSource DOI: PRIVATE1\nFound 2 references, 1 citations, 1 already in library.\n**Item Key:** EXTERNAL",
  );
  assert.equal(related.resultCount, 3);
  assert.equal(related.targets, undefined);
  for (const text of [
    "OpenAlex has no record for DOI",
    "Could not resolve a DOI",
    "# Related Papers for: private\nFound 0 references (INCOMPLETE: an OpenAlex lookup failed), 0 already in library.",
    "# Related Papers for: private\nFound citations lookup FAILED (this is not a zero), 0 already in library.",
  ])
    assert.equal(run("zotero_find_related_papers", text), undefined);
  assert.equal(
    run("scite_enrich_item", "No Scite data found for DOI: private"),
    undefined,
  );
  assert.equal(
    run(
      "scite_check_retractions",
      "Could not reach Scite API — try again later.",
    ),
    undefined,
  );
  const notice = run(
    "scite_check_retractions",
    "# Editorial Notice Alerts\n**Item Key:** EXTERNAL",
    { item_keys: ["PAPER001", "PAPER002"] },
  );
  assert.equal(notice.action, "metadata");
  assert.equal(notice.targets, undefined);
  assert.equal(
    run("scite_enrich_item", "# Scite Report: private", {
      item_key: "PAPER001",
    }).itemKey,
    "PAPER001",
  );
  assert.equal(
    run("scite_enrich_item", "# Scite Report: private", {
      doi: "external",
      item_key: "PAPER001",
    }).itemKey,
    undefined,
  );
  assert.deepEqual(
    run(
      "scite_enrich_search",
      "# Search Results for 'abc' (Scite-enriched)\n**Item Key:** PAPER002",
    ).targets,
    [{ itemKey: "PAPER002" }],
  );
});

test("ChatGPT envelopes need the specific server alias and validated Zotero links", () => {
  const query = { query: "private" };
  const output = JSON.stringify({
    results: [
      { id: "PAPER001", url: "zotero://select/items/PAPER001" },
      { id: "PRIVATE1", url: "" },
    ],
  });
  assert.equal(event("mcp__zotero__search", query, output), undefined);
  assert.equal(
    event("mcp__zotero__fetch", { id: "PAPER001" }, output),
    undefined,
  );
  const hit = event("mcp__54yyyu-zotero__search", query, output);
  assert.equal(hit.service, "54yyyu");
  assert.equal(hit.resultCount, 2);
  assert.deepEqual(hit.targets, [{ itemKey: "PAPER001" }]);
  const fetch = (doc) =>
    event("mcp__54yyyu_zotero__fetch", { id: "PAPER001" }, JSON.stringify(doc));
  assert.equal(
    fetch({ id: "PAPER001", metadata: { error: "private" } }),
    undefined,
  );
  assert.equal(fetch({ id: "OTHER001", text: "private" }), undefined);
  assert.equal(
    fetch({ id: "PAPER001", text: "private", metadata: { key: "OTHER001" } }),
    undefined,
  );
  const item = fetch({
    id: "PAPER001",
    text: "private",
    metadata: { key: "PAPER001" },
  });
  assert.equal(item.itemKey, "PAPER001");
  assert.equal(item.action, "metadata");
});

test("cookjohn CSL links only cited items, ignoring missing and skipped inputs", () => {
  const cite = (data) =>
    event(
      "mcp__cookjohn-zotero__get_citation",
      { itemKeys: '["PAPER001","PAPER002","OTHER001"]' },
      { content: [{ type: "text", text: JSON.stringify(data) }] },
    );
  const hit = cite({
    itemCount: 1,
    content: "private",
    missingKeys: ["OTHER001"],
    skippedKeys: ["PAPER002"],
  });
  assert.equal(hit.action, "metadata");
  assert.deepEqual(hit.targets, [{ itemKey: "PAPER001" }]);
  assert.doesNotMatch(JSON.stringify(hit), /private|PAPER002|OTHER001/);
  assert.equal(cite({ itemCount: 0, content: "" }), undefined);
  assert.equal(cite({ itemCount: 1, content: "private" }).targets, undefined);
});

test("stdin posts only the signed, compact activity to the fixed loopback endpoint", async (t) => {
  const token = "0123456789abcdef".repeat(2);
  const sent = [];
  t.mock.method(http, "request", (options) => ({
    on() {
      return this;
    },
    end(body) {
      sent.push({ options, body });
    },
  }));
  const home = os.homedir();
  t.mock.method(fs, "readFileSync", (file) => {
    assert.equal(file, path.join(home, ".zotracer-mcp-token"));
    return token + "\n";
  });
  const run = (env) =>
    runHook(
      "claude-code",
      Readable.from([Buffer.from(JSON.stringify(call))]),
      env,
    );
  await run({});
  await run({ ZOTRACER_MCP_TOKEN: token });
  await run({ ZOTRACER_MCP_TOKEN: "bad token" });
  await runHook(
    "codex",
    Readable.from([
      Buffer.from(JSON.stringify(call)),
      Buffer.alloc(8 * 1024 * 1024, 32),
    ]),
    { ZOTRACER_MCP_TOKEN: token },
  );
  assert.equal(sent.length, 2);
  for (const { options, body } of sent) {
    assert.equal(body, JSON.stringify(activityForHook("claude-code", call)));
    assert.equal(options.method, "POST");
    assert.equal(options.hostname, "127.0.0.1");
    assert.equal(options.port, 23119);
    assert.equal(options.path, "/zotracer/mcp");
    assert.equal(options.agent, false);
    assert.ok(options.signal);
    assert.deepEqual(options.headers, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      "X-ZoTracer-Signature": createHmac("sha256", token)
        .update(body)
        .digest("hex"),
    });
    assert.doesNotMatch(
      JSON.stringify({ options, body }),
      /private|0123456789abcdef/,
    );
  }
});

test("the CLI consumes invalid input quietly and cannot block the client on errors", () => {
  for (const input of ["{broken", JSON.stringify(call)]) {
    const result = spawnSync(
      process.execPath,
      [require.resolve("../scripts/mcp-activity.cjs"), "claude-code"],
      {
        input,
        encoding: "utf8",
        timeout: 3000,
        env: { ...process.env, ZOTRACER_MCP_TOKEN: "invalid" },
      },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stdout + result.stderr, "");
  }
});

test("manual loopback port overrides accept only valid decimal ports", async (t) => {
  const sent = [];
  t.mock.method(http, "request", (options) => ({
    on() {},
    end() {
      sent.push([options.hostname, options.port]);
    },
  }));
  for (const port of [
    "23124",
    "0",
    "-1",
    "2e4",
    "80/path",
    "65536",
    "localhost:23124",
    "",
  ]) {
    await runHook("codex", Readable.from([Buffer.from(JSON.stringify(call))]), {
      ZOTRACER_MCP_TOKEN: "a".repeat(32),
      ZOTRACER_MCP_PORT: port,
    });
  }
  assert.deepEqual(sent, [["127.0.0.1", 23124]]);
});

test("managed failures persist only the time, port and a redacted reason", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-managed-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, "mcp-activity.cjs");
  fs.copyFileSync(require.resolve("../scripts/mcp-activity.cjs"), script);
  const { runHook } = require(script);
  const port = path.join(root, "port");
  const token = path.join(root, "codex.token");
  const diagnostic = path.join(root, "codex.failure.json");
  let code,
    attempts = 0;
  t.mock.method(http, "request", (options) => {
    attempts++;
    assert.equal(options.hostname, "127.0.0.1");
    assert.equal(options.port, 23124);
    const listeners = {};
    return {
      on(type, fn) {
        listeners[type] = fn;
      },
      end() {
        if (typeof code === "number")
          listeners.response({ statusCode: code, resume() {} });
        else listeners.error({ code, message: "private" });
      },
    };
  });
  const check = async (expected, port = 23124) => {
    await runHook(
      "codex",
      Readable.from([Buffer.from(JSON.stringify(call))]),
      {},
      true,
    );
    t.mock.timers.tick(3000);
    if (!expected) return assert.equal(fs.existsSync(diagnostic), false);
    const record = JSON.parse(fs.readFileSync(diagnostic, "utf8"));
    assert.ok(record.at > 0 && record.at <= Date.now());
    assert.deepEqual(record, { at: record.at, port, error: expected });
    if (process.platform !== "win32")
      assert.equal(fs.statSync(diagnostic).mode & 0o777, 0o600);
    fs.unlinkSync(diagnostic);
  };
  await check("port", 0);
  fs.writeFileSync(port, "65536");
  await check("port", 0);
  fs.writeFileSync(port, "23124");
  await check("token");
  fs.writeFileSync(token, "not-a-token");
  await check("token");
  assert.equal(attempts, 0);
  fs.writeFileSync(token, "b".repeat(32));
  for (const [status, error] of [
    [403, "auth"],
    [400, "rejected"],
    [404, "unavailable"],
    [503, "unavailable"],
    ["ABORT_ERR", "timeout"],
    ["ECONNREFUSED", "network"],
    [204, undefined],
  ]) {
    code = status;
    await check(error);
  }
  assert.deepEqual(fs.readdirSync(root).sort(), [
    "codex.token",
    "mcp-activity.cjs",
    "port",
  ]);
});

function delivery(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zotracer-delivery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, "mcp-activity.cjs");
  fs.copyFileSync(require.resolve("../scripts/mcp-activity.cjs"), script);
  const { runHook } = require(script);
  const token = path.join(root, "workbuddy.token");
  const port = path.join(root, "port");
  const diagnostic = path.join(root, "workbuddy.failure.json");
  const skip = path.join(root, "workbuddy.skip.json");
  fs.writeFileSync(port, "23124");
  fs.writeFileSync(token, "b".repeat(32));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = [];
  const outcomes = [];
  t.mock.method(http, "request", (options) => {
    const listeners = {};
    return {
      on(type, fn) {
        listeners[type] = fn;
      },
      end(body) {
        sent.push({ options, body });
        const code = outcomes.shift();
        if (typeof code === "number")
          listeners.response({ statusCode: code, resume() {} });
        else listeners.error({ code, message: "PRIVATE" });
        // A late socket error must not create a second retry or diagnostic.
        listeners.error({ code: "ECONNRESET", message: "PRIVATE" });
      },
    };
  });
  const send = (hook = call, env, client = "workbuddy") =>
    runHook(
      client,
      Readable.from([Buffer.from(JSON.stringify(hook))]),
      env ?? {},
      env === undefined,
    );
  return { sent, outcomes, send, root, token, port, diagnostic, skip };
}

test("retry only transient receipt failures once and retain the signed body and port", async (t) => {
  const { send, sent, outcomes, diagnostic, root } = delivery(t);
  const batch = {
    ...call,
    tool_name: "mcp__beaver_zotero__create_highlight_annotations",
    tool_input: { attachment_id: "u-PAPER123", items: [{ text: "PRIVATE" }] },
    tool_response: { total_created: 1 },
  };
  for (const code of [
    500,
    503,
    "ABORT_ERR",
    "ETIMEDOUT",
    "ECONNREFUSED",
    "ECONNRESET",
    "EPIPE",
  ]) {
    sent.length = 0;
    outcomes.push(code, 204);
    await send(batch);
    assert.equal(sent.length, 1);
    t.mock.timers.tick(3000);
    assert.equal(sent.length, 2, code);
    assert.equal(
      sent[1].body,
      JSON.stringify(activityForHook("workbuddy", batch)),
    );
    assert.equal(sent[1].body, sent[0].body);
    assert.deepEqual(sent[1].options.headers, sent[0].options.headers);
    assert.notEqual(sent[1].options.signal, sent[0].options.signal);
    for (const { options } of sent) {
      assert.equal(options.hostname, "127.0.0.1");
      assert.equal(options.port, 23124);
      assert.equal(options.path, "/zotracer/mcp");
    }
    assert.doesNotMatch(JSON.stringify(sent), /PRIVATE|private|bbbbbbbbbbbb/);
    assert.equal(fs.existsSync(diagnostic), false);
  }
  sent.length = 0;
  outcomes.push("ETIMEDOUT", 503);
  await send();
  t.mock.timers.tick(3000);
  assert.equal(sent.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(diagnostic)).error, "unavailable");
  assert.deepEqual(fs.readdirSync(root).sort(), [
    "mcp-activity.cjs",
    "port",
    "workbuddy.failure.json",
    "workbuddy.token",
  ]);
});

test("no second delivery after permanent status, re-pair, revocation, port change or expired budget", async (t) => {
  const { send, sent, outcomes, token, port } = delivery(t);
  let now = 0;
  t.mock.method(globalThis.performance, "now", () => now);
  for (const [code, change] of [
    ...[204, 302, 400, 401, 403, 404, 408, 429, "EACCES"].map((code) => [code]),
    [503, () => fs.writeFileSync(token, "a".repeat(32))],
    ["ETIMEDOUT", () => fs.unlinkSync(token)],
    ["ECONNREFUSED", () => fs.writeFileSync(port, "23119")],
    [500, () => fs.unlinkSync(port)],
    [
      503,
      () => {
        now += 3000;
      },
    ],
  ]) {
    fs.writeFileSync(token, "b".repeat(32));
    fs.writeFileSync(port, "23124");
    sent.length = 0;
    outcomes.push(code);
    await send();
    change?.();
    t.mock.timers.tick(3000);
    assert.equal(sent.length, 1, code);
  }
});

test("a cancelled retry keeps the original port failure only for the same pairing", async (t) => {
  const { send, sent, outcomes, token, port, diagnostic } = delivery(t);
  outcomes.push("ECONNREFUSED");
  await send();
  fs.writeFileSync(port, "23119");
  t.mock.timers.tick(3000);
  assert.equal(sent.length, 1);
  const failure = JSON.parse(fs.readFileSync(diagnostic));
  assert.deepEqual(failure, { at: failure.at, port: 23124, error: "network" });
  fs.unlinkSync(diagnostic);
  outcomes.push(503);
  await send();
  fs.writeFileSync(token, "c".repeat(32));
  t.mock.timers.tick(3000);
  assert.equal(sent.length, 2);
  assert.equal(fs.existsSync(diagnostic), false);
});

test("an in-flight delivery cannot replace a new pairing's diagnostic", async (t) => {
  const { send, token, diagnostic } = delivery(t);
  let response;
  t.mock.method(http, "request", () => ({
    on(type, fn) {
      if (type === "response") response = fn;
    },
    end() {},
  }));
  await send();
  fs.writeFileSync(token, "d".repeat(32));
  fs.writeFileSync(diagnostic, "new pairing");
  response({ statusCode: 403, resume() {} });
  assert.equal(fs.readFileSync(diagnostic, "utf8"), "new pairing");
});

test("manual retries fit the remaining budget and stop if the supplied credential disappears", async (t) => {
  const { send, sent, outcomes } = delivery(t);
  const env = {
    ZOTRACER_MCP_TOKEN: "a".repeat(32),
    ZOTRACER_MCP_PORT: "23119",
  };
  const timeouts = [];
  let now = 0;
  t.mock.method(globalThis.performance, "now", () => now);
  t.mock.method(globalThis.AbortSignal, "timeout", (ms) => {
    timeouts.push(ms);
    return {};
  });
  outcomes.push(503, 204);
  await send(call, env);
  now = 1800;
  t.mock.timers.tick(3000);
  assert.deepEqual(timeouts, [750, 200]);
  assert.equal(sent[0].body, sent[1].body);
  outcomes.push("ECONNRESET");
  await send(call, env);
  delete env.ZOTRACER_MCP_TOKEN;
  t.mock.method(fs, "readFileSync", () => "a".repeat(32));
  t.mock.timers.tick(3000);
  assert.equal(sent.length, 3);
  assert.equal(fs.readFileSync.mock.callCount(), 0);
});

test("managed WorkBuddy skips are local, redacted and independent from delivery failures", async (t) => {
  const { send, sent, skip, diagnostic, token } = delivery(t);
  fs.writeFileSync(diagnostic, "unchanged");
  const run = (tool, text, env) =>
    send(
      {
        ...call,
        tool_name: "mcp__beaver-zotero__" + tool,
        tool_response: [{ type: "text", text }],
      },
      env,
    );
  const large =
    "Error: result (300,547 characters) exceeds maximum allowed tokens. Output saved to /PRIVATE/tool-results/file.txt";
  await run("read_attachment", large, { ZOTRACER_MCP_TOKEN: "a".repeat(32) });
  await run("read_attachment", "Error: PRIVATE");
  await run("unknown", large);
  assert.equal(fs.existsSync(skip), false);
  for (const [tool, text, reason] of [
    ["read_attachment", large, "oversize"],
    [
      "search_by_metadata",
      "At least one search field must be provided: PRIVATE",
      "validation",
    ],
    [
      "create_highlight_annotations",
      'Parameter validation failed for tool "PRIVATE": invalid color',
      "validation",
    ],
  ]) {
    await run(tool, text);
    const stored = JSON.parse(fs.readFileSync(skip));
    assert.ok(stored.at > 0 && stored.at <= Date.now());
    assert.deepEqual(stored, { at: stored.at, reason });
  }
  if (process.platform !== "win32")
    assert.equal(fs.statSync(skip).mode & 0o777, 0o600);
  fs.unlinkSync(skip);
  fs.unlinkSync(token);
  await run("read_attachment", large);
  assert.equal(fs.existsSync(skip), false);
  assert.equal(fs.readFileSync(diagnostic, "utf8"), "unchanged");
  assert.equal(sent.length, 0);
});

const loginMessage =
  "Error: User is not logged into Beaver. Please open Zotero and sign in to Beaver before using this tool.";
const loginResult = {
  isError: true,
  content: [{ type: "text", text: loginMessage }],
};

test("serialized and mirrored Beaver sign-in failures stay out of managed deliveries", async (t) => {
  const { root, send, sent } = delivery(t);
  for (const [client, tool_response] of [
    ["workbuddy", JSON.stringify(loginResult.content)],
    ["deepseek-harness", JSON.stringify({ content: loginResult.content })],
    ["deepseek-harness", { content: [], value: loginResult }],
    [
      "minimax-code",
      { details: { mcp: { content: [] } }, output: { mcp: loginResult } },
    ],
    ["minimax-code", JSON.stringify({ details: { mcp: loginResult } })],
  ]) {
    const hook = { ...call, tool_response };
    const skip = path.join(root, client + ".skip.json");
    fs.writeFileSync(path.join(root, client + ".token"), "a".repeat(32));
    assert.equal(activityForHook(client, hook), undefined, client);
    await send(hook, undefined, client);
    assert.equal(
      JSON.parse(fs.readFileSync(skip)).reason,
      "beaver-login",
      client,
    );
    fs.unlinkSync(skip);
  }
  assert.equal(sent.length, 0);
});

test("six managed clients diagnose Beaver sign-in errors without sending a receipt", async (t) => {
  const { root, send, sent } = delivery(t);
  const direct = { ...call, tool_response: loginResult };
  for (const [client, input] of [
    ["codex", direct],
    ["codex", { ...call, tool_response: { structuredContent: loginResult } }],
    [
      "codex",
      { ...call, tool_response: { ...loginResult, structuredContent: {} } },
    ],
    ["workbuddy", { ...call, tool_response: loginResult.content }],
    ["deepseek-harness", { ...call, tool_response: loginMessage }],
    [
      "deepseek-harness",
      { ...call, tool_response: JSON.stringify(loginResult) },
    ],
    [
      "deepseek-harness",
      {
        ...call,
        tool_response: {
          isError: true,
          error: { message: loginMessage },
          content: [{ type: "text", text: "Error: " + loginMessage }],
        },
      },
    ],
    ["deepseek-harness", { ...call, tool_response: "Error: " + loginMessage }],
    [
      "deepseek-harness",
      {
        ...call,
        tool_response: { isError: true, error: { message: loginMessage } },
      },
    ],
    [
      "minimax-code",
      { ...call, tool_response: { details: { mcp: loginResult } } },
    ],
    [
      "minimax-code",
      { ...call, tool_response: { output: { mcp: loginResult } } },
    ],
    [
      "cursor",
      {
        hook_event_name: "afterMCPExecution",
        conversation_id: call.session_id,
        tool_name: "list_items",
        mcp_server_name: "beaver-zotero",
        tool_input: "{}",
        result_json: JSON.stringify(loginResult),
      },
    ],
    [
      "antigravity",
      {
        hookEventName: "PostToolUse",
        conversationId: call.session_id,
        toolCall: {
          id: call.tool_use_id,
          name: "call_mcp_tool",
          args: {
            ServerName: "beaver-zotero",
            ToolName: "list_items",
            Arguments: "{}",
          },
        },
        result: loginResult,
      },
    ],
  ]) {
    const file = path.join(root, client + ".skip.json");
    const failure = path.join(root, client + ".failure.json");
    fs.writeFileSync(path.join(root, client + ".token"), "a".repeat(32));
    fs.writeFileSync(failure, "previous");
    assert.equal(activityForHook(client, input), undefined, client);
    await send(input, undefined, client);
    assert.ok(fs.existsSync(file), client);
    const stored = JSON.parse(fs.readFileSync(file));
    assert.ok(stored.at > 0 && stored.at <= Date.now());
    assert.deepEqual(stored, { at: stored.at, reason: "beaver-login" });
    assert.equal(fs.readFileSync(failure, "utf8"), "previous");
    fs.unlinkSync(file);
  }
  assert.equal(sent.length, 0);
});

test("a zero-exit managed hook still records the native Beaver login failure", (t) => {
  const { root, port, skip, diagnostic } = delivery(t);
  fs.unlinkSync(port); // A regression must never reach a live port.
  const result = spawnSync(
    process.execPath,
    [path.join(root, "mcp-activity.cjs"), "workbuddy", "--managed"],
    {
      input: JSON.stringify({
        ...call,
        exit_code: 0,
        tool_response: loginResult,
      }),
      encoding: "utf8",
      timeout: 3000,
    },
  );
  assert.equal(result.status, 0);
  assert.equal(result.stdout + result.stderr, "");
  assert.equal(fs.existsSync(diagnostic), false);
  assert.equal(JSON.parse(fs.readFileSync(skip)).reason, "beaver-login");
});

test("Beaver login notices require a known tool, exact error and current managed client", async (t) => {
  const { root, send, token, sent, outcomes } = delivery(t);
  const direct = { ...call, tool_response: loginResult };
  for (const fields of [
    { tool_name: "mcp__cookjohn-zotero__get_item_details" },
    { tool_name: "mcp__beaver__unknown" },
    { hook_event_name: "PreToolUse" },
    { tool_response: loginMessage + " PRIVATE" },
    { tool_response: { type: "image", text: loginMessage } },
    { tool_response: { item_id: "u-PAPER123", text: loginMessage } },
    {
      tool_response: {
        isError: true,
        content: [...loginResult.content, { type: "text", text: "PRIVATE" }],
      },
    },
    { tool_response: { isError: false, content: loginResult.content } },
  ])
    await send({ ...direct, ...fields });
  fs.writeFileSync(path.join(root, "claude-code.token"), "a".repeat(32));
  await send(direct, undefined, "claude-code");
  await send(direct, { ZOTRACER_MCP_TOKEN: "b".repeat(32) });
  assert.equal(sent.length, 0);
  outcomes.push(204);
  await send({
    ...call,
    tool_response: {
      structuredContent: { results: [{ title: loginMessage }] },
      content: [{ type: "text", text: "Abstract quotes " + loginMessage }],
    },
  });
  assert.equal(sent.length, 1);
  assert.equal(JSON.parse(sent[0].body).resultCount, 1);
  fs.unlinkSync(token);
  await send(direct);
  assert.deepEqual(
    fs.readdirSync(root).filter((name) => name.endsWith(".skip.json")),
    [],
  );
});

test("one call collects JSON lists split between content blocks without duplicating a structured page", () => {
  const search = (response) =>
    event("mcp__zotero__zotero_search_items", {}, response);
  const content = [
    { type: "text", text: '{"items":[{"key":"PAPER001"}]}' },
    { type: "text", text: '[{"key":"PAPER002"},{"key":"PAPER001"}]' },
  ];
  const call = search({ content });
  assert.equal(call.resultCount, 3);
  assert.deepEqual(call.targets, [
    { itemKey: "PAPER001" },
    { itemKey: "PAPER002" },
  ]);
  const structuredContent = {
    items: [{ key: "PAPER001" }, { key: "PAPER002" }, { key: "PAPER001" }],
  };
  assert.deepEqual(search({ content, structuredContent }), call);
});

test("service detection uses aliases, per-server tools and the shape of shared searches", () => {
  const search = (name, result) =>
    event(
      "mcp__" + name + "__zotero_search_items",
      { query: "PRIVATE" },
      result,
    );
  assert.equal(search("zotero", { items: [] }).service, undefined);
  assert.equal(search("54yyyu-zotero", { items: [] }).service, "54yyyu");
  assert.equal(search("kujenga_zotero_mcp", { items: [] }).service, "kujenga");
  assert.equal(
    search("zotero", "## 1. First\n**Item Key:** FIRST123").service,
    "54yyyu",
  );
  assert.equal(
    search("zotero", "No items found matching query: 'PRIVATE'").service,
    "54yyyu",
  );
  for (const name of ["beaver", "cookjohn-zotero", "not-zotero", "zotseek"])
    assert.equal(search(name, { items: [] }), undefined);
  for (const name of [
    "zotero__search",
    "zotero__get_item_details",
    "zotero__find_similar",
    "zotseek__search_library",
    "zotseek__index_status",
    "cookjohn-zotero__search",
    "zotero__semantic_status",
    "zotero__fulltext_database",
  ])
    assert.equal(event("mcp__" + name, { action: "stats" }), undefined);
  assert.equal(
    event("mcp__beaver__get_item_details", { item_ids: ["u-FIRST123"] })
      .service,
    "beaver",
  );
  assert.equal(
    event("mcp__zotero__get_item_details", { itemKey: "FIRST123" }).service,
    "cookjohn",
  );
  assert.equal(
    event("mcp__zotero__get_item_details", { item_ids: ["u-FIRST123"] }),
    undefined,
  );
});

test("kujenga formatted search entries and notes count without collecting citation or attachment keys", () => {
  const search = (text) =>
    event("mcp__zotero__zotero_search_items", { query: "PRIVATE" }, text);
  const result = search(
    [
      "# Search Results for: 'PRIVATE'",
      "## 1. PRIVATE",
      "**Type**: journalArticle | **Date**: 2026 | **Key**: `FIRST123` | **Citation Key**: `SECRET11`",
      "**Abstract**: PRIVATE",
      "## 2. 📝 PRIVATE",
      "**Type**: Note | **Key**: `SECOND12`",
      "Parent: `SECRET22`",
      "**Type**: Note | **Key**: `SECRET33`",
      "- **Key**: `SECRET44`",
    ].join("\r\n"),
  );
  assert.equal(result.service, "kujenga");
  assert.equal(result.resultCount, 2);
  assert.deepEqual(result.targets, [
    { itemKey: "FIRST123" },
    { itemKey: "SECOND12" },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|SECRET/);
  const empty = search("No items found matching your query.");
  assert.equal(empty.service, "kujenga");
  assert.equal(empty.resultCount, 0);
  for (const [tool, action] of [
    ["zotero_item_metadata", "metadata"],
    ["zotero_item_fulltext", "fulltext"],
  ]) {
    const read = event(
      "mcp__zotero-mcp__" + tool,
      { item_key: "FIRST123" },
      "## Paper\nItem Key: `FIRST123`\n## Attachment Information\n- **Key**: `SECRET11`",
    );
    assert.equal(read.action, action);
    assert.equal(read.service, "kujenga");
    assert.equal(read.itemKey, "FIRST123");
  }
  for (const problem of [
    "❌ No suitable attachment found for full text extraction.",
    "⚠️ Attachment is available but text extraction is not possible.",
  ])
    assert.equal(
      event(
        "mcp__zotero__zotero_item_fulltext",
        { item_key: "FIRST123" },
        "## PRIVATE\n\n## Document Content\n\n[" + problem + "]",
      ),
      undefined,
    );
});

test("ZotSeek scopes the hit, not the seed, and deduplicates linked passages", () => {
  const data = {
    results: [
      {
        itemKey: "SAMEKEY1",
        libraryKey: "user",
        matchedChunk: { snippet: "PRIVATE" },
      },
      {
        itemKey: "SAMEKEY1",
        libraryKey: "user",
        matchedChunk: { snippet: "PRIVATE" },
      },
      { itemKey: "SAMEKEY1", libraryKey: "group:21" },
      { itemKey: "SECRET11", libraryKey: null },
      { itemKey: "SECRET22", libraryKey: "group:0" },
      { itemKey: "SECRET33" },
    ],
  };
  const similar = event(
    "mcp__zotseek__find_similar",
    { item_key: "SECRET44", library_key: "group:21" },
    { content: [{ type: "text", text: JSON.stringify(data) }] },
  );
  assert.equal(similar.service, "zotseek");
  assert.equal(similar.groupId, undefined);
  assert.deepEqual(similar.targets, [
    { itemKey: "SAMEKEY1", personal: true },
    { itemKey: "SAMEKEY1", groupId: 21 },
  ]);
  assert.doesNotMatch(JSON.stringify(similar), /PRIVATE|SECRET/);
  const group = event(
    "mcp__zotseek__search",
    { query: "PRIVATE", library_key: "group:21" },
    data,
  );
  assert.equal(group.groupId, 21);
  assert.deepEqual(group.targets, [{ itemKey: "SAMEKEY1", groupId: 21 }]);
  assert.equal(
    event("mcp__zotseek__search", { query: "PRIVATE" }, { results: [] })
      .resultCount,
    0,
  );
  assert.equal(
    event("mcp__zotseek__search", { query: "PRIVATE" }, { isError: true }),
    undefined,
  );
});

test("cookjohn 1.9 and 1.10 search, cache and annotations link only returned papers", () => {
  const rows = [
    { key: "FIRST123", attachments: [{ key: "SECRET11" }] },
    { itemKey: "SECOND12", id: "SECRET22" },
  ];
  const read = (tool, args, data) =>
    event("mcp__zotero__" + tool, args, {
      content: [{ type: "text", text: JSON.stringify(data) }],
    });
  const expected = [{ itemKey: "FIRST123" }, { itemKey: "SECOND12" }];
  for (const [tool, args, data] of [
    ["search_library", { q: "PRIVATE" }, { results: rows }],
    ["get_collection_items", { collectionKey: "SECRET44" }, { results: rows }],
    ["semantic_search", { query: "PRIVATE" }, { data: rows }],
    ["search_fulltext", { q: "PRIVATE" }, { results: rows }],
    [
      "find_similar",
      { itemKey: "SECRET44" },
      { sourceItemKey: "SECRET44", data: rows },
    ],
    [
      "fulltext_database",
      { action: "search", query: "PRIVATE" },
      { data: rows },
    ],
  ]) {
    const result = read(tool, args, data);
    assert.equal(result.service, "cookjohn");
    assert.equal(result.resultCount, 2);
    assert.deepEqual(result.targets, expected);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|SECRET/);
  }
  for (const data of [{ data: rows }, { results: rows }]) {
    assert.deepEqual(
      read("search_annotations", { q: "PRIVATE" }, data).targets,
      expected,
    );
    assert.equal(
      read("search_annotations", { types: ["note"] }, data).action,
      "notes",
    );
    assert.equal(
      read("get_annotations", { itemKey: "FIRST123" }, data).action,
      "annotations",
    );
  }
  const cache = (items) =>
    read(
      "fulltext_database",
      { action: "get", itemKeys: ["FIRST123", "SECRET11"] },
      { data: items },
    );
  const missing = { itemKey: "SECRET11", content: null };
  assert.equal(cache([missing]), undefined);
  const page = cache([missing, { itemKey: "FIRST123", content: "PRIVATE" }]);
  assert.equal(page.action, "fulltext");
  assert.deepEqual(page.targets, [{ itemKey: "FIRST123" }]);
  assert.equal(
    read(
      "get_annotations",
      { annotationIds: ["SECRET11"] },
      { metadata: { notFound: ["SECRET11"] }, data: [] },
    ),
    undefined,
  );
});

test("cookjohn single-item reading selects one action and keeps local library IDs out of group IDs", () => {
  const read = (args, result = "PRIVATE") =>
    event(
      "mcp__cookjohn-zotero-mcp__get_content",
      { libraryID: 21, attachmentKey: "FIRST123", ...args },
      result,
    );
  const pages = read({ pages: "3-7" });
  assert.equal(pages.action, "pages");
  assert.equal(pages.itemKey, "FIRST123");
  assert.equal(pages.groupId, undefined);
  assert.equal(read({ include: { notes: true, pdf: false } }).action, "notes");
  assert.equal(read({ include: ["abstract"] }).action, "metadata");
  assert.equal(
    read({}, { metadata: { sources: ["notes"], totalLength: 20 } }).action,
    "notes",
  );
  assert.equal(
    read({}, { metadata: { sources: ["notes", "attachments"] } }).action,
    "fulltext",
  );
  for (const failed of [
    "[No text: PDF unreadable]",
    "ATTACHMENT (file.pdf): [No text: PDF unreadable]",
    { metadata: { sources: [], totalLength: 0 } },
    { content: [{ text: '{"error":"PRIVATE"}' }] },
  ])
    assert.equal(read({}, failed), undefined);
  const detail = event(
    "mcp__zotero__get_item_details",
    { itemKey: "FIRST123", libraryID: 5 },
    { key: "FIRST123", zoteroUrl: "zotero://select/groups/42/items/FIRST123" },
  );
  assert.equal(detail.groupId, 42);
  assert.equal(detail.itemKey, "FIRST123");
  const linked = (key) =>
    event(
      "mcp__zotero__get_item_details",
      { itemKey: "FIRST123" },
      {
        key,
        zoteroUrl: "zotero://select/library/items/" + key,
        notes: [{ key: "SECRET22" }],
      },
    );
  assert.deepEqual(linked("FIRST123").targets, [
    { itemKey: "FIRST123", personal: true },
  ]);
  assert.equal(linked("SECRET11").targets, undefined);
  assert.equal(event("mcp__zotero__get_content", { id: "PRIVATE" }), undefined);
});

test("cookjohn writes require a successful outcome, excluding dry runs and background status calls", () => {
  const run = (tool, args, data) =>
    event("mcp__zotero__" + tool, args, { structuredContent: data });
  for (const result of [
    { success: false },
    { data: { success: false } },
    { data: { results: [{ itemKey: "FIRST123", status: "failed" }] } },
  ])
    assert.equal(
      run("write_metadata", { itemKey: "FIRST123" }, result),
      undefined,
    );
  assert.equal(
    run(
      "write_note",
      { parentKey: "FIRST123" },
      { success: true, data: { noteKey: "SECRET11", parentKey: "FIRST123" } },
    ).itemKey,
    "FIRST123",
  );
  const update = run(
    "write_item",
    { action: "create" },
    { success: true, data: { itemKey: "FIRST123" } },
  );
  assert.deepEqual(update.targets, [{ itemKey: "FIRST123" }]);
  const add = (args, data) =>
    run("add_by_identifier", args, { success: true, data });
  const results = [
    { status: "imported", item: { itemKey: "FIRST123" } },
    { status: "exists", item: { itemKey: "SECRET11" } },
    { status: "error" },
  ];
  assert.equal(add({ dryRun: true }, { results }), undefined);
  assert.equal(
    run("trash_item", { itemKeys: ["FIRST123"] }, { trashedCount: 0 }),
    undefined,
  );
  assert.equal(add({ jobID: "batch1" }, { results }), undefined);
  assert.equal(add({}, { state: "running" }), undefined);
  assert.equal(add({}, { results: results.slice(1) }), undefined);
  assert.deepEqual(add({}, { results }).targets, [{ itemKey: "FIRST123" }]);
  for (const [tool, field] of [
    ["add_items_to_collection", "added"],
    ["remove_items_from_collection", "removed"],
  ]) {
    const args = { itemKeys: ["FIRST123", "SECRET11"] };
    assert.deepEqual(
      run(tool, args, { [field]: ["FIRST123"], notFound: ["SECRET11"] })
        .targets,
      [{ itemKey: "FIRST123" }],
    );
    assert.equal(run(tool, args, { [field]: [] }), undefined);
  }
});

test("54yyyu related items, layout and collection writes exclude failed and unchanged items", () => {
  const args = { item_key: "FIRST123", related_item_key: "SECOND12" };
  for (const tool of [
    "zotero_add_item_relation",
    "zotero_remove_item_relation",
  ]) {
    const related = event(
      "mcp__zotero__" + tool,
      args,
      "Successfully updated relation",
    );
    assert.equal(related.service, "54yyyu");
    assert.deepEqual(related.targets, [
      { itemKey: "FIRST123" },
      { itemKey: "SECOND12" },
    ]);
  }
  assert.equal(
    event(
      "mcp__zotero__zotero_add_item_relation",
      args,
      "Relation already exists: PRIVATE",
    ),
    undefined,
  );
  const move = (text) =>
    event(
      "mcp__zotero__zotero_set_item_collections",
      { item_keys: ["BADKEY11", "FIRST123", "SECRET11"] },
      text,
    );
  assert.deepEqual(
    move(
      "Failed: item BADKEY11 not found\nAdded FIRST123 to FOLDER12\nRemoved FIRST123 from FOLDER34\nSECRET11 already in FOLDER12",
    ).targets,
    [{ itemKey: "FIRST123" }],
  );
  assert.equal(
    move("Failed: item BADKEY11 not found\nSECRET11 already in FOLDER12"),
    undefined,
  );
  for (const [tool, key, action] of [
    ["zotero_get_item_related", "item_key", "metadata"],
    ["zotero_get_page_layout", "attachment_key", "pages"],
    ["zotero_set_item_parent", "item_key", "write"],
  ]) {
    const result = event("mcp__zotero_mcp__" + tool, { [key]: "FIRST123" });
    assert.equal(result.service, "54yyyu");
    assert.equal(result.action, action);
    assert.equal(result.itemKey, "FIRST123");
  }
});
