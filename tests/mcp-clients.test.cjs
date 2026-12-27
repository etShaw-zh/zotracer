const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { activityForHook, runHook } = require("../scripts/mcp-activity.cjs");
const { loadTS } = require("./helpers/sqlite.cjs");

const server = "beaver_zotero";
const tool = "read_attachment";
const args = { attachment_id: "g21-PAPER123", start_page: 3 };
const output = { content: [{ type: "text", text: "private book" }] };
const call = {
  hook_event_name: "PostToolUse",
  session_id: "private session",
  tool_use_id: "private call",
  tool_name: "mcp__beaver_zotero__read_attachment",
  tool_input: args,
  tool_response: output,
};
const cursor = {
  conversation_id: call.session_id,
  generation_id: "turn",
  hook_event_name: "afterMCPExecution",
  mcp_server_name: server,
  tool_name: tool,
  tool_input: JSON.stringify(args),
  result_json: JSON.stringify(output),
};
const antigravity = {
  hookEventName: "PostToolUse",
  conversationId: call.session_id,
  toolCall: {
    id: call.tool_use_id,
    name: "call_mcp_tool",
    args: {
      ServerName: server,
      ToolName: tool,
      Arguments: JSON.stringify(args),
    },
  },
  result: "private book",
  error: "",
};
const gemini = {
  hook_event_name: "AfterTool",
  session_id: call.session_id,
  timestamp: "2026-12-01T12:30:00.123Z",
  tool_name: "mcp_beaver_zotero_read_attachment",
  tool_input: args,
  tool_response: { llmContent: "private book" },
};
const grok = {
  hookEventName: "post_tool_use",
  sessionId: call.session_id,
  toolUseId: call.tool_use_id,
  toolName: server + "__" + tool,
  toolInput: args,
  toolResult: output,
};
const proxy = {
  server,
  sessionId: call.session_id,
  request: {
    jsonrpc: "2.0",
    method: "tools/call",
    id: 0,
    params: { name: tool, arguments: args },
  },
  response: { jsonrpc: "2.0", id: 0, result: output },
};
const trae = {
  ...call,
  workspace_roots: ["/private/project"],
  llm_tool_name: "private tool alias",
};
const samples = {
  codex: call,
  "claude-code": call,
  "minimax-code": {
    ...call,
    tool_response: { ...output, details: { mcp: output } },
  },
  workbuddy: { ...call, tool_response: output.content },
  trae,
  cursor: { ...cursor, tool_use_id: call.tool_use_id },
  antigravity,
  "grok-build": grok,
  "deepseek-harness": { ...call, tool_response: "private book" },
  "gemini-cli": { ...gemini, tool_use_id: call.tool_use_id },
  proxy,
};

test("all ten clients and a JSON-RPC proxy produce signed-receiver-compatible, minimal events", async () => {
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  const ids = new Set();
  for (const [client, sample] of Object.entries(samples)) {
    const event = activityForHook(client, sample);
    assert.ok(event, client);
    assert.deepEqual(event, {
      client,
      service: "beaver",
      tool,
      action: "pages",
      itemKey: "PAPER123",
      groupId: 21,
      callId: event.callId,
    });
    assert.doesNotMatch(JSON.stringify(event), /private/);
    assert.ok(validMcpActivity(event), client);
    assert.deepEqual(activityForHook(client, sample), event);
    ids.add(event.callId);
  }
  assert.equal(ids.size, Object.keys(samples).length);
});

test("ZotSeek page hits keep the service separate from all agents and the proxy", () => {
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  const input = { query: "private", granularity: "passages" };
  const hits = [1, 2].map((page) => ({
    itemKey: "PAPER123",
    libraryKey: "group:21",
    matchedChunk: { page, snippet: "private" },
  }));
  const text = JSON.stringify({ results: hits });
  const result = { content: [{ type: "text", text }] };
  const post = {
    ...call,
    tool_name: "mcp__zotseek__search",
    tool_input: input,
    tool_response: result,
  };
  const calls = {
    codex: post,
    "claude-code": post,
    "minimax-code": {
      ...post,
      tool_response: { ...result, details: { mcp: result } },
    },
    workbuddy: { ...post, tool_response: result.content },
    trae: { ...trae, ...post },
    "deepseek-harness": { ...post, tool_response: text },
    cursor: {
      ...samples.cursor,
      mcp_server_name: "zotseek",
      tool_name: "search",
      tool_input: JSON.stringify(input),
      result_json: JSON.stringify(result),
    },
    antigravity: {
      ...antigravity,
      toolCall: { id: "c", name: "mcp_zotseek_search", args: input },
      result: text,
    },
    "gemini-cli": {
      ...samples["gemini-cli"],
      tool_name: "mcp_zotseek_search",
      tool_input: input,
      tool_response: { llmContent: text },
    },
    "grok-build": {
      ...grok,
      toolName: "zotseek__search",
      toolInput: input,
      toolResult: result,
    },
    proxy: {
      ...proxy,
      server: "zotseek",
      request: {
        ...proxy.request,
        params: { name: "search", arguments: input },
      },
      response: { ...proxy.response, result },
    },
  };
  for (const [client, sample] of Object.entries(calls)) {
    const event = activityForHook(client, sample);
    assert.ok(validMcpActivity(event), client);
    assert.equal(event.client, client);
    assert.equal(event.service, "zotseek");
    assert.equal(event.action, "search");
    assert.deepEqual(event.targets, [{ itemKey: "PAPER123", groupId: 21 }]);
    assert.doesNotMatch(JSON.stringify(event), /private/);
  }
});

test("multi-library searches count one call and one hit per distinct paper per library", () => {
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  const name = "search_by_topic";
  const query = { topic_query: "private query" };
  const results = [
    { item_id: "u-FIRST123", title: "private title" },
    { item_id: "g9-FIRST123" },
    { item_id: "1-FIRST123" },
  ];
  const result = {
    content: [{ type: "text", text: JSON.stringify({ results }) }],
  };
  const post = {
    ...call,
    tool_name: "mcp__beaver_zotero__" + name,
    tool_input: query,
    tool_response: result,
  };
  const calls = {
    codex: post,
    "minimax-code": {
      ...post,
      tool_response: {
        content: [{ type: "text", text: "private display text" }],
        details: { mcp: { structuredContent: { results }, ...result } },
      },
    },
    workbuddy: { ...post, tool_response: result.content },
    trae: { ...trae, ...post },
    proxy: {
      ...proxy,
      request: { ...proxy.request, params: { name, arguments: query } },
      response: { ...proxy.response, result },
    },
  };
  for (const [client, input] of Object.entries(calls)) {
    const event = activityForHook(client, input);
    assert.ok(validMcpActivity(event), client);
    assert.equal(event.resultCount, 3);
    assert.deepEqual(event.targets, [
      { itemKey: "FIRST123", personal: true },
      { itemKey: "FIRST123", groupId: 9 },
    ]);
    assert.doesNotMatch(JSON.stringify(event), /private/);
  }
});

test("all adapters sign only the compact activity and post it to Zotero locally", async (t) => {
  const { Readable } = require("node:stream");
  const { createHmac } = require("node:crypto");
  const token = "1".repeat(32);
  const sent = [];
  t.mock.method(require("node:http"), "request", (options) => ({
    on() {},
    end(body) {
      assert.equal(options.hostname, "127.0.0.1");
      assert.equal(options.path, "/zotracer/mcp");
      assert.equal(
        options.headers["X-ZoTracer-Signature"],
        createHmac("sha256", token).update(body).digest("hex"),
      );
      assert.doesNotMatch(body, /private/);
      sent.push(JSON.parse(body));
    },
  }));
  for (const [client, sample] of Object.entries(samples)) {
    await runHook(
      client,
      Readable.from([Buffer.from(JSON.stringify(sample))]),
      {
        ZOTRACER_MCP_TOKEN: token,
      },
    );
  }
  assert.deepEqual(
    sent,
    Object.entries(samples).map(([client, sample]) =>
      activityForHook(client, sample),
    ),
  );
});

test("native events handle eager calls, multiple Cursor calls in a turn, and structured Gemini errors", () => {
  const eager = {
    ...antigravity,
    toolCall: { id: "c", name: gemini.tool_name, args },
  };
  assert.equal(activityForHook("antigravity", eager)?.itemKey, "PAPER123");
  for (const name of [gemini.tool_name, call.tool_name]) {
    assert.equal(
      activityForHook("cursor", { ...cursor, tool_name: name })?.itemKey,
      "PAPER123",
    );
  }
  assert.notEqual(
    activityForHook("gemini-cli", gemini)?.callId,
    activityForHook("gemini-cli", gemini)?.callId,
  );
  assert.notEqual(
    activityForHook("cursor", cursor)?.callId,
    activityForHook("cursor", cursor)?.callId,
  );
  assert.equal(
    activityForHook("gemini-cli", {
      ...gemini,
      tool_response: { llmContent: "Error fetching item" },
    }),
    undefined,
  );
  const search = {
    ...gemini,
    tool_name: "mcp_zotero_zotero_search_items",
    tool_input: { query: "private query" },
    tool_response: { llmContent: [{ text: '{"items":[1,2]}' }] },
  };
  assert.equal(activityForHook("gemini-cli", search)?.resultCount, 2);
});

test("alternate tool call IDs deduplicate replays without collapsing parallel calls", () => {
  for (const [client, hook] of Object.entries({
    codex: call,
    "claude-code": call,
    "minimax-code": samples["minimax-code"],
    workbuddy: samples.workbuddy,
    trae,
    "deepseek-harness": call,
    cursor,
    antigravity: {
      ...antigravity,
      toolCall: { ...antigravity.toolCall, id: undefined },
    },
    "grok-build": { ...grok, toolUseId: undefined },
    "gemini-cli": gemini,
  })) {
    const alternate = {
      ...hook,
      tool_use_id: undefined,
      tool_call_id: call.tool_use_id,
    };
    const first = activityForHook(client, alternate);
    assert.ok(first, client);
    assert.equal(first.callId, activityForHook(client, samples[client]).callId);
    assert.equal(first.callId, activityForHook(client, alternate).callId);
    assert.notEqual(
      first.callId,
      activityForHook(client, {
        ...alternate,
        tool_call_id: "another call",
      }).callId,
    );
    assert.equal(
      first.callId,
      activityForHook(client, {
        ...samples[client],
        tool_call_id: "ignore when native ID exists",
      }).callId,
    );
    assert.doesNotMatch(JSON.stringify(first), /private/);
  }
});

test("an unusable alternate ID does not drop calls or group them under one placeholder", () => {
  for (const [client, input] of [
    ["cursor", cursor],
    ["gemini-cli", gemini],
  ]) {
    for (const tool_call_id of [0, 27, "", "   ", {}]) {
      const event = { ...input, tool_call_id };
      const first = activityForHook(client, event);
      assert.equal(first?.action, "pages", client);
      assert.notEqual(first.callId, activityForHook(client, event)?.callId);
    }
  }
});

test("empty native IDs fall back to the stable per-call ID", () => {
  for (const [client, make] of [
    [
      "antigravity",
      (id) => ({ ...antigravity, toolCall: { ...antigravity.toolCall, id } }),
    ],
    ["grok-build", (id) => ({ ...grok, toolUseId: id })],
  ]) {
    const canonical = activityForHook(client, samples[client]);
    for (const id of ["", "   ", 0]) {
      const event = make(id);
      assert.deepEqual(
        activityForHook(client, { ...event, tool_call_id: call.tool_use_id }),
        canonical,
      );
      assert.equal(activityForHook(client, event), undefined);
    }
  }
});

test("WorkBuddy replays use the per-call ID even when only call_id is present", () => {
  const native = samples.workbuddy;
  const other = {
    ...native,
    tool_use_id: undefined,
    call_id: call.tool_use_id,
  };
  const first = activityForHook("workbuddy", native);
  assert.ok(first);
  assert.deepEqual(activityForHook("workbuddy", other), first);
  assert.notEqual(
    activityForHook("workbuddy", { ...other, call_id: "parallel" })?.callId,
    first.callId,
  );
  assert.equal(
    activityForHook("workbuddy", { ...other, call_id: "   " }),
    undefined,
  );
});

test("WorkBuddy rejects stripped Beaver input errors and incomplete calls, preserving empty searches", () => {
  const query = {
    ...samples.workbuddy,
    tool_name: "mcp__beaver-zotero__search_by_metadata",
    tool_input: { collections_filter: ["PRIVATE"], limit: 1 },
  };
  const message =
    "At least one search field must be provided: author_query, title_query, or publication_query.";
  const blocks = [{ type: "text", text: message }];
  const report = (tool_response, fields = {}) =>
    activityForHook("workbuddy", { ...query, tool_response, ...fields });
  for (const response of [message, blocks, { content: blocks }]) {
    assert.equal(report(response), undefined);
  }
  assert.equal(report(output, { status: "incomplete" }), undefined);
  assert.equal(report({ status: "incomplete", ...output }), undefined);
  for (const value of [
    { structuredContent: { status: "incomplete" } },
    [{ type: "text", text: '{"status":"incomplete"}' }],
    [{ status: "incomplete", type: "text", text: "incomplete result" }],
  ])
    assert.equal(report(value), undefined);
  const empty = report([{ type: "text", text: '{"results":[]}' }]);
  assert.equal(empty?.resultCount, 0);
  assert.equal(
    report({ structuredContent: { results: [] }, content: blocks })
      ?.resultCount,
    0,
  );
  const valid = report({
    structuredContent: { results: [{ item_id: "u-PAPER123", title: message }] },
  });
  assert.equal(valid?.resultCount, 1);
  assert.doesNotMatch(JSON.stringify(valid), /PRIVATE|author_query/);
});

test("Beaver partial receipts survive direct and wrapped client results", () => {
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  const receipt = {
    attachment_id: args.attachment_id,
    total_created: 1,
    total_failed: 2,
    created: [{ annotation_id: "g21-SECRET11" }],
  };
  const text = JSON.stringify(receipt);
  for (const [client, tool_response] of [
    ["minimax-code", receipt],
    [
      "minimax-code",
      {
        content: [{ type: "text", text }],
        details: { mcp: { structuredContent: receipt } },
      },
    ],
    ["workbuddy", [{ type: "text", text }]],
    ["deepseek-harness", text],
  ]) {
    const result = activityForHook(client, {
      ...call,
      tool_name: "mcp__beaver_zotero__create_note_annotations",
      tool_response,
    });
    assert.equal(result?.resultCount, 1, client);
    assert.ok(validMcpActivity(result));
    assert.doesNotMatch(JSON.stringify(result), /SECRET/);
  }
});

test("an empty MCP envelope cannot hide an explicit Beaver batch receipt", () => {
  const none = { total_created: 0, total_failed: 1, created: [] };
  const some = {
    total_created: 1,
    total_failed: 1,
    created: [{ annotation_id: "g21-SECRET11" }],
  };
  const empty = { content: [] };
  for (const [client, wrap] of [
    ["workbuddy", (receipt) => [receipt]],
    ["workbuddy", (receipt) => ({ content: [receipt] })],
    ["workbuddy", (receipt) => ({ ...receipt, structuredContent: {} })],
    ["minimax-code", (receipt) => ({ details: { ...receipt, mcp: empty } })],
    ["minimax-code", (receipt) => ({ output: { ...receipt, mcp: empty } })],
    ["minimax-code", (receipt) => ({ ...receipt, details: { mcp: empty } })],
  ]) {
    const report = (receipt) =>
      activityForHook(client, {
        ...call,
        tool_name: "mcp__beaver_zotero__create_note_annotations",
        tool_response: wrap(receipt),
      });
    assert.equal(report(none), undefined, client);
    assert.equal(report({ total_failed: 1 }), undefined, client);
    assert.equal(report(some)?.resultCount, 1, client);
  }
});

test("serialized MCP results keep Beaver receipts, errors and search pages across six clients", () => {
  const report = (client, tool, result) => {
    const text = JSON.stringify(result);
    const input = tool === "list_items" ? {} : args;
    const common = {
      ...call,
      tool_name: "mcp__beaver_zotero__" + tool,
      tool_input: input,
      tool_response: text,
    };
    if (client === "cursor")
      return activityForHook(client, {
        ...samples.cursor,
        tool_name: tool,
        tool_input: JSON.stringify(input),
        result_json: JSON.stringify(text),
      });
    if (client === "antigravity")
      return activityForHook(client, {
        ...antigravity,
        toolCall: {
          id: call.tool_use_id,
          name: "mcp_beaver_zotero_" + tool,
          args: input,
        },
        result: text,
      });
    if (client === "minimax-code")
      common.tool_response = { details: { mcp: text } };
    return activityForHook(client, common);
  };
  const tool = "create_highlight_annotations";
  const block = (value) => ({ type: "text", text: JSON.stringify(value) });
  const batch = { total_created: 2, total_failed: 1 };
  for (const client of [
    "codex",
    "workbuddy",
    "deepseek-harness",
    "minimax-code",
    "cursor",
    "antigravity",
  ]) {
    for (const value of [
      { structuredContent: batch },
      { content: [block(batch)] },
      [block(batch)],
    ]) {
      const found = report(client, tool, value);
      assert.equal(found?.resultCount, 2, client);
      assert.equal(found.itemKey, "PAPER123");
    }
    for (const value of [
      { structuredContent: { total_created: 0 } },
      { content: [block({ created: [] })] },
      { content: [block({ isError: true })] },
      [block({ total_failed: 1 })],
    ])
      assert.equal(report(client, tool, value), undefined, client);
    const page = { items: [{ item_id: "u-PAPER001", title: "PRIVATE" }] };
    const search = report(client, "list_items", {
      structuredContent: page,
      content: [block(page)],
    });
    assert.equal(search?.resultCount, 1, client);
    assert.deepEqual(search.targets, [{ itemKey: "PAPER001", personal: true }]);
    assert.doesNotMatch(JSON.stringify(search), /PRIVATE/);
    // A document's own fields are not additional MCP envelopes.
    for (const body of [
      { data: batch },
      { text: JSON.stringify(batch) },
      { content: [{ type: "paragraph", text: JSON.stringify(batch) }] },
    ]) {
      const legacy = report(client, tool, body);
      assert.equal(legacy?.action, "write", client);
      assert.equal(legacy.resultCount, undefined);
    }
  }
});

test("native client mirrors cannot hide conflicting or failed Beaver results", () => {
  const some = { content: [{ type: "text", text: '{"total_created":1}' }] };
  const none = { structuredContent: { total_created: 0 } };
  const empty = { content: [] };
  const failed = { isError: true, content: [] };
  for (const [client, wrap] of [
    [
      "minimax-code",
      (left, right) => ({ details: { mcp: left }, output: { mcp: right } }),
    ],
    ["minimax-code", (left, right) => ({ ...right, details: { mcp: left } })],
    [
      "deepseek-harness",
      (left, right) => ({ ...left, isError: false, value: right }),
    ],
  ]) {
    const report = (left, right) =>
      activityForHook(client, {
        ...call,
        tool_name: "mcp__beaver_zotero__create_note_annotations",
        tool_response: wrap(left, right),
      });
    assert.equal(report(some, none), undefined, client);
    assert.equal(report(some, failed), undefined, client);
    assert.equal(report(empty, some)?.resultCount, 1, client);
    assert.equal(report(some, some)?.resultCount, 1, client);
  }
});

test("WorkBuddy does not infer attachment reads from oversized placeholders or writes from validation errors", () => {
  const text =
    "Error: result (300,547 characters) exceeds maximum allowed tokens. Output saved to /PRIVATE/tool-results/file.txt";
  for (const tool_response of [
    text,
    [{ type: "text", text }],
    { isError: false, content: [{ type: "text", text }] },
  ]) {
    assert.equal(
      activityForHook("workbuddy", {
        ...call,
        status: "completed",
        tool_response,
      }),
      undefined,
    );
  }
  assert.equal(
    activityForHook("workbuddy", {
      ...call,
      tool_name: "mcp__beaver-zotero__create_highlight_annotations",
      tool_response: [
        {
          type: "text",
          text: 'Parameter validation failed for tool "create_highlight_annotations": /items/0/color: invalid value',
        },
      ],
    }),
    undefined,
  );
});

test("WorkBuddy validation messages also reject a later content block", () => {
  for (const [tool, message] of [
    [
      "create_note_annotations",
      "Parameter validation failed for tool create_note_annotations",
    ],
    ["search_by_metadata", "At least one search field must be provided."],
  ]) {
    const result = activityForHook("workbuddy", {
      ...call,
      tool_name: "mcp__beaver-zotero__" + tool,
      tool_response: [
        { type: "text", text: "Request details" },
        { type: "text", text: message },
      ],
    });
    assert.equal(result, undefined);
  }
});

test("TRAE merging Claude Code hooks cannot duplicate a native call", () => {
  assert.equal(activityForHook("trae", trae)?.client, "trae");
  assert.equal(activityForHook("claude-code", trae), undefined);
  for (const sample of [
    call,
    { ...call, workspace_roots: trae.workspace_roots },
    { ...call, llm_tool_name: trae.llm_tool_name },
  ])
    assert.equal(activityForHook("claude-code", sample)?.client, "claude-code");
  const single = {
    ...call,
    cwd: "/private/project",
    llm_tool_name: trae.llm_tool_name,
  };
  assert.equal(activityForHook("claude-code", single, single.cwd), undefined);
  // An embedded terminal can pass TRAE_PROJECT_DIR to a real Claude process.
  assert.equal(
    activityForHook("claude-code", { ...call, cwd: single.cwd }, single.cwd)
      ?.client,
    "claude-code",
  );
  assert.equal(
    activityForHook("claude-code", single, "/private/other")?.client,
    "claude-code",
  );
});

test("MiniMax Code, WorkBuddy and TRAE each add one call to the same paper", async () => {
  const { agentBreakdown } = await import("../src/dashboard/overview.mjs");
  const { rankArticles, summarize } = await import(
    "../src/dashboard/model.mjs"
  );
  const clients = ["minimax-code", "workbuddy", "trae"];
  const rows = clients.map((client) => {
    const event = activityForHook(client, samples[client]);
    return {
      client: event.client,
      type: "mcp",
      timestamp: "2026-12-01 12:30:00",
      activityType: "mcp_" + event.action,
      service: event.service,
      libraryId: event.groupId,
      articleKey: event.itemKey,
    };
  });
  const { total, articles, sources } = agentBreakdown(rows);
  assert.equal(total, 3);
  assert.equal(articles, 1);
  assert.deepEqual(
    sources.map(({ client, calls, articles }) => [client, calls, articles]),
    clients.sort().map((client) => [client, 1, 1]),
  );
  assert.equal(summarize(rows).ai, 3);
  assert.deepEqual(
    rankArticles(rows).map((r) => [r.articleKey, r.ai]),
    [["PAPER123", 3]],
  );
});

test("MiniMax Code, WorkBuddy and TRAE reject failures, partial inputs and unrelated tools", () => {
  for (const client of ["minimax-code", "workbuddy", "trae"]) {
    for (const invalid of [
      { hook_event_name: "PostToolUseFailure" },
      { hook_event_name: "PreToolUse" },
      { tool_name: "mcp__unrelated__read_attachment" },
      { tool_name: "mcp__beaver_zotero__unknown" },
      { tool_name: "Bash" },
      { tool_input: { run_in_background: true } },
      { is_error: true },
      { tool_response: { isError: true, ...output } },
      { tool_response: { is_error: true, ...output } },
      {
        tool_response: [
          {
            type: "text",
            text: "Error: result exceeds maximum allowed tokens.",
          },
        ],
      },
      { tool_response: null },
      { tool_use_id: undefined, turn_id: "private turn" },
    ])
      assert.equal(
        activityForHook(client, { ...samples[client], ...invalid }),
        undefined,
        client,
      );
  }
  for (const invalid of [
    { tool_response: { ...output, details: { mcp: { isError: true } } } },
    { tool_response: { ...output, details: { ok: false } } },
    { tool_response: { ...output, output: { mcp: { isError: true } } } },
    { tool_response_truncated: true },
    { tool_input_truncated: true },
  ])
    assert.equal(
      activityForHook("minimax-code", { ...call, ...invalid }),
      undefined,
    );
});

test("clients ignore errors, unrelated MCP servers and mismatched proxy replies", () => {
  for (const [client, input] of [
    ["cursor", { ...cursor, tool_input: "broken" }],
    ["cursor", { ...cursor, mcp_server_name: "other" }],
    [
      "cursor",
      { ...cursor, mcp_server_name: "other", tool_name: call.tool_name },
    ],
    ["cursor", { ...cursor, result_json: '{"isError":true}' }],
    ["antigravity", { ...antigravity, error: "failed" }],
    ["antigravity", { ...antigravity, hookEventName: "PreToolUse" }],
    ["grok-build", { ...grok, hookEventName: "post_tool_use_failure" }],
    ["grok-build", { ...grok, toolResultTruncated: true }],
    ["deepseek-harness", { ...call, tool_response: "Error fetching item" }],
    ["gemini-cli", { ...gemini, tool_response: { error: "private" } }],
    ["proxy", { ...proxy, response: { ...proxy.response, id: 2 } }],
    [
      "proxy",
      { ...proxy, response: { ...proxy.response, error: { code: -1 } } },
    ],
    [
      "proxy",
      { ...proxy, request: { ...proxy.request, method: "tools/list" } },
    ],
    ["proxy", { ...proxy, server: "not-zotero" }],
    ["proxy", call],
    ["unknown", call],
  ])
    assert.equal(activityForHook(client, input), undefined, client);
});

test("each connector has a matching setup anchor and a usable JSON example", () => {
  const guide = fs.readFileSync("doc/mcp.md", "utf8");
  const sections = guide.split(/^### /m).slice(1);
  const { MCP_CLIENTS } = loadTS("src/modules/db/mcp.ts");
  const { hookConfig } = loadTS("src/modules/mcpConfig.ts");
  for (const client of MCP_CLIENTS) {
    const section = sections.find(
      (s) => s.split("\n")[0].toLowerCase().replaceAll(" ", "-") === client,
    );
    assert.ok(section, client);
    const example = JSON.parse(section.split("```json\n")[1].split("```")[0]);
    if (client === "proxy") {
      assert.equal(activityForHook(client, example)?.itemKey, "ABCD1234");
      continue;
    }
    const sample = samples[client];
    const event =
      client === "grok-build"
        ? "PostToolUse"
        : (sample.hook_event_name ?? sample.hookEventName);
    const rule = (example.hooks ?? example.zotracer)[event][0];
    const generated = JSON.parse(
      hookConfig(client, undefined, "/mcp-activity.cjs").change(true, "/node"),
    );
    const [managed] = (generated.hooks ?? generated.zotracer)[event];
    assert.equal(rule.matcher, managed.matcher, client);
    if (rule.matcher) {
      const matcher = new RegExp(rule.matcher);
      assert.match(
        sample.tool_name ?? sample.toolName ?? sample.toolCall.name,
        matcher,
      );
      if (client === "antigravity") assert.match(gemini.tool_name, matcher);
    }
    assert.ok(
      (rule.hooks?.[0] ?? rule).command.endsWith('mcp-activity.cjs" ' + client),
      client,
    );
  }
});
