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
const samples = {
  codex: call,
  "claude-code": call,
  cursor: { ...cursor, tool_use_id: call.tool_use_id },
  antigravity,
  "grok-build": grok,
  "deepseek-harness": { ...call, tool_response: "private book" },
  "gemini-cli": { ...gemini, tool_use_id: call.tool_use_id },
  proxy,
};

test("all seven clients and a JSON-RPC proxy produce signed-receiver-compatible, minimal events", async () => {
  const { validMcpActivity } = loadTS("src/modules/mcpReceiver.ts");
  const ids = new Set();
  for (const [client, sample] of Object.entries(samples)) {
    const event = activityForHook(client, sample);
    assert.ok(event, client);
    assert.deepEqual(event, {
      client,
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
  assert.equal(ids.size, 8);
});

test("Codex and proxy submit each multi-library search as one receiver-compatible event", () => {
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
  const calls = {
    codex: {
      ...call,
      tool_name: "mcp__beaver_zotero__" + name,
      tool_input: query,
      tool_response: result,
    },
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
