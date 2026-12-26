#!/usr/bin/env node
// Standalone MCP activity hook and proxy adapter. Only the compact
// allowlisted event below is signed or sent. No transcript or spool files.
const { createHash, createHmac, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const MAX_INPUT_BYTES = 8 * 1024 * 1024;

const TOOL_ACTIONS = Object.freeze({
  search_by_topic: "search",
  search_by_metadata: "search",
  list_items: "search",
  get_item_details: "metadata",
  read_attachment: "pages",
  find_annotations: "annotations",
  read_note: "notes",
  create_highlight_annotations: "write",
  create_note: "write",
  create_note_annotations: "write",
  zotero_search_items: "search",
  zotero_advanced_search: "search",
  zotero_search_by_tag: "search",
  zotero_search_by_citation_key: "search",
  zotero_semantic_search: "search",
  zotero_get_recent: "search",
  zotero_get_collection_items: "search",
  zotero_get_item_metadata: "metadata",
  zotero_get_item_children: "metadata",
  zotero_get_pdf_outline: "metadata",
  zotero_get_item_fulltext: "fulltext",
  zotero_read_pdf_pages: "pages",
  zotero_get_annotations: "annotations",
  zotero_synthesize_annotations: "annotations",
  zotero_get_notes: "notes",
  zotero_create_annotation: "write",
  zotero_update_annotation: "write",
  zotero_delete_annotation: "write",
  zotero_manage_note: "write",
  zotero_add_item: "write",
  zotero_update_item: "write",
  zotero_delete_item: "write",
  zotero_attach_file: "write",
  zotero_batch_update: "write",
});

function single(value) {
  if (!Array.isArray(value)) return value;
  return value.length === 1 ? value[0] : undefined;
}

function groupIdFor(value) {
  if (
    (typeof value === "number" || typeof value === "string") &&
    /^[1-9]\d*$/.test(String(value)) &&
    Number.isSafeInteger(Number(value))
  )
    return Number(value);
}

// Only the legacy personal library ID is portable across devices.
function beaverRef(id, library) {
  const match =
    typeof id === "string" && /^(u|1|g[1-9]\d*)-([A-Z0-9]{8})$/.exec(id);
  if (!match || (library != null && library !== match[1])) return;
  const [, scope, itemKey] = match;
  if (scope[0] !== "g") return { itemKey, personal: true };
  const groupId = groupIdFor(scope.slice(1));
  if (groupId) return { itemKey, groupId };
}

function target(tool, args) {
  if (TOOL_ACTIONS[tool] === "search") {
    // A returned hit never identifies the library scope of an entire search.
    if (tool.startsWith("zotero_")) return;
    const scope =
      tool === "list_items" ? args.library : single(args.libraries_filter);
    if (typeof scope === "string" && scope.startsWith("g")) {
      const groupId = groupIdFor(scope.slice(1));
      if (groupId) return { groupId };
    }
    return;
  }
  let key, group;
  if (tool.startsWith("zotero_")) {
    // A Zotero key by itself identifies an item only within one library.
    const keys = [
      args.item_key,
      args.item_keys,
      args.attachment_key,
      args.annotation_key,
    ].filter((value) => value != null);
    if (keys.length !== 1 || args.library != null || args.all_libraries) return;
    key = single(keys[0]);
    if (args.library_type === "group") {
      if (args.library_id == null) return;
      group = args.library_id;
    } else if (args.library_id != null || args.library_type != null) return;
  } else {
    const id =
      tool === "get_item_details"
        ? single(args.item_ids)
        : tool === "create_note"
          ? args.parent_id
          : tool === "read_note"
            ? args.note_id
            : args.attachment_id;
    const ref = beaverRef(id, args.library);
    if (ref) return ref.personal ? { itemKey: ref.itemKey } : ref;
    return;
  }
  if (typeof key !== "string" || !/^[A-Z0-9]{8}$/.test(key)) return;
  if (group === undefined) return { itemKey: key };
  const groupId = groupIdFor(group);
  if (groupId) return { itemKey: key, groupId };
}

function failed(value, tool) {
  // Beaver reports successful annotations in created, outside the usual
  // result lists. They belong to one write against the input attachment.
  const partialWrite =
    (tool === "create_note_annotations" ||
      tool === "create_highlight_annotations") &&
    Number.isSafeInteger(value?.total_created) &&
    value.total_created > 0 &&
    Array.isArray(value.created) &&
    value.created.length > 0;
  return (
    value?.isError ||
    value?.is_error ||
    value?.error ||
    value?.success === false ||
    value?.ok === false ||
    (value?.total_failed > 0 && !partialWrite && !pageRows(value)?.length) ||
    (value?.items?.length === 0 && value?.not_found?.length > 0) ||
    ["error", "failed", "cancelled", "async_launched"].includes(value?.status)
  );
}

// Read only top-level hit lists. Attachments, related references, citations
// and nested notes in a hit are not additional papers returned by a search.
function pageRows(result) {
  if (Array.isArray(result)) return result;
  for (const list of [
    result?.items,
    result?.results,
    result?.annotations,
    result?.notes,
    result?.item_keys,
    result?.item_ids,
    result?.updated,
  ]) {
    if (Array.isArray(list)) return list;
  }
}

function resultCount(result) {
  const rows = pageRows(result);
  if (rows) return rows.length;
  for (const count of [
    result?.returned_count,
    result?.result_count,
    result?.count,
  ]) {
    if (Number.isSafeInteger(count) && count >= 0) return count;
  }
}

function unavailable(row) {
  return (
    !row ||
    failed(row) ||
    row.deleted ||
    row.data?.deleted ||
    row.not_found === true ||
    ["not_found", "missing", "skipped"].includes(row.status)
  );
}

function rowRef(tool, row, args) {
  if (unavailable(row)) return;
  if (!tool.startsWith("zotero_")) {
    const id =
      typeof row === "string"
        ? row
        : (row.item_id ?? row.attachment_id ?? row.annotation_id);
    // list_items also accepts a library display name. The returned portable
    // identifier supplies the actual library even when that name is used.
    return beaverRef(id, tool === "list_items" ? undefined : args.library);
  }
  const itemKey =
    typeof row === "string"
      ? row
      : (row.item_key ?? row.itemKey ?? row.key ?? row.data?.key);
  if (typeof itemKey !== "string" || !/^[A-Z0-9]{8}$/.test(itemKey)) return;
  const group = row.group_id ?? row.groupId;
  const type =
    row.library?.type ??
    row.library_type ??
    (group == null ? args.library_type : "group");
  const id = group ?? row.library?.id ?? row.library_id ?? args.library_id;
  if (
    ["user", "users", "personal"].includes(type) ||
    (type == null && [0, "0", "user"].includes(id))
  )
    return { itemKey, personal: true };
  if (
    ["group", "groups"].includes(type) ||
    (type == null && id != null && tool === "zotero_semantic_search")
  ) {
    const groupId = groupIdFor(id);
    if (groupId) return { itemKey, groupId };
    return;
  }
  if (type == null && id == null && row.library == null) return { itemKey };
}

function batchInput(tool, args) {
  const input =
    tool === "get_item_details"
      ? args.item_ids
      : (args.item_keys ?? args.item_key);
  if (Array.isArray(input)) return input;
  if (typeof input !== "string") return [];
  const list = decode(input);
  if (Array.isArray(list)) return list;
  return input.split(",").map((k) => k.trim());
}

// Zotero MCP puts the library label immediately after the key in a
// multi-library search. Restrict matching to the tool's field lines.
function markdownHits(text) {
  const rows = [];
  const pattern =
    /^\*\*Item Key:\*\*[ \t]+(`?)([A-Z0-9]{8})\1[ \t]*(?:\r?\n\*\*Library:\*\*[ \t]+(.+))?$/gm;
  for (const [, , key, library] of text.matchAll(pattern)) {
    if (!library) rows.push({ key });
    else if (/\(personal\)$/.test(library))
      rows.push({ key, library_type: "user" });
    else
      rows.push({
        key,
        library_type: "group",
        library_id: /\(groupID=(\d+)\)$/.exec(library)?.[1],
      });
  }
  return rows;
}

function batchRows(tool, args, text, documents) {
  if (tool === "zotero_add_item") {
    // The add report numbers successes and failures, but only successful
    // additions have a key next to their row number.
    return [...text.matchAll(/^\d+\. `([A-Z0-9]{8})` — /gm)].map(
      ([, key]) => key,
    );
  }
  const ids = batchInput(tool, args);
  if (ids.length < 2) return [];
  if (tool === "zotero_get_item_children") {
    // These headings identify parents. The following lines contain child
    // IDs, snippets, or per-parent failures and must not supply more hits.
    const headings = [
      ...text.matchAll(/^## .+ \(`([A-Z0-9]{8})`\)\r?\n([^\n]*)/gm),
    ];
    if (headings.length) {
      const wanted = new Set(ids);
      return headings
        .filter(([, key, line]) => wanted.has(key) && !/^\s*Error/i.test(line))
        .map(([, key]) => key);
    }
  }
  // Fall back to explicit batch inputs only for a successful call where
  // no result list or ambiguous partial failure contradicts those IDs.
  if (/^No items? found/im.test(text)) return [];
  if (tool === "zotero_batch_update" && /^Items updated:/m.test(text)) {
    const updated = new Set();
    for (const report of text.split(/^# Batch /m)) {
      const count = /^Items updated: (\d+)$/m.exec(report)?.[1];
      if (!count) continue;
      const errors =
        report.split(/^## Failed\r?\n/m)[1]?.split(/^## /m)[0] ?? "";
      const rejected = new Set(
        [...errors.matchAll(/^- ([A-Z0-9]{8}):/gm)].map(([, key]) => key),
      );
      const accepted = ids.filter((key) => !rejected.has(key));
      if (accepted.length === Number(count))
        for (const key of accepted) updated.add(key);
    }
    return [...updated];
  }
  if (/^(?:Items (?:skipped|failed): [1-9]|## Failed)/im.test(text)) return [];
  const missing = new Set();
  for (const doc of documents) {
    if (doc?.total_failed || doc?.failed?.length || doc?.skipped?.length)
      return [];
    if (Array.isArray(doc?.not_found))
      for (const id of doc.not_found) missing.add(id);
  }
  const accepted = ids.filter(
    (id) => typeof id === "string" && !missing.has(id),
  );
  for (const doc of documents) {
    const count = resultCount(doc);
    if (count != null && count !== accepted.length) return [];
  }
  return accepted;
}

function hasItemIdentifier(row) {
  return (
    row?.item_id || row?.key || row?.item_key || row?.itemKey || row?.data?.key
  );
}

function linkedResults(tool, args, documents, text, scope) {
  const search = TOOL_ACTIONS[tool] === "search";
  let rows, count;
  for (const doc of documents) {
    const page = pageRows(doc);
    if (page) {
      rows ??= [];
      for (const hit of page) rows.push(hit);
    } else if (hasItemIdentifier(doc)) {
      (rows ??= []).push(doc);
    } else count ??= resultCount(doc);
  }
  if (rows) count = rows.length;
  if (search && !rows && count !== 0) {
    if (/^No items? found\b/.test(text)) count = 0;
    else if (tool.startsWith("zotero_")) rows = markdownHits(text);
  }
  if (!search && !rows) rows = batchRows(tool, args, text, documents);
  const result = {};
  if (search) result.resultCount = count ?? (rows?.length || undefined);
  const unique = new Map();
  for (const row of rows || []) {
    const ref = rowRef(tool, row, args);
    if (!ref || (scope?.groupId && ref.groupId !== scope.groupId)) continue;
    unique.set(
      (ref.groupId ?? (ref.personal ? "u" : "?")) + ":" + ref.itemKey,
      ref,
    );
    if (unique.size === 100000) break;
  }
  if (unique.size) result.targets = [...unique.values()];
  return result;
}

// Some write tools report a completed call even when every item failed.
// Check explicit per-row outcomes or counts across all batches. Missing
// item keys alone say nothing about whether a write actually happened.
function verifiedResult(tool, args, scope, documents, text) {
  if (tool === "zotero_batch_update" || tool === "zotero_add_item") {
    let rejected = false;
    let accepted = false;
    for (const doc of documents) {
      const rows = pageRows(doc) ?? (hasItemIdentifier(doc) ? [doc] : []);
      for (const row of rows) {
        if (unavailable(row)) rejected = true;
        else accepted = true;
      }
    }
    const summary =
      tool === "zotero_batch_update"
        ? /^Items updated: (\d+)\r?$/gm
        : /^Added (\d+)\/[1-9]\d* items?\.?\r?$/gm;
    for (const [, count] of text.matchAll(summary)) {
      if (Number(count) > 0) accepted = true;
      else rejected = true;
    }
    if (rejected && !accepted) return;
  }
  if (scope?.itemKey) return {};
  return linkedResults(tool, args, documents, text, scope);
}

// Codex passes CallToolResult. Claude Code may pass its content blocks, or
// text directly. Some Zotero tools return a text error as a successful result.
function inspectResult(response, tool, args, scope) {
  if (
    !response ||
    !["object", "string"].includes(typeof response) ||
    failed(response, tool) ||
    failed(response.structuredContent, tool)
  )
    return;
  const documents = [],
    texts = [];
  // Some clients already unwrapped the JSON array. In that case per-row
  // errors belong to individual items, not to MCP content blocks.
  if (Array.isArray(response) && response.some(hasItemIdentifier))
    return verifiedResult(tool, args, scope, [response], "");
  const primary = Array.isArray(response)
    ? null
    : (response.structuredContent ?? response);
  if (primary) documents.push(primary);
  // Structured results can also appear as one or more serialized content
  // blocks. Prefer the structured page, otherwise collect every block.
  const hasPage = pageRows(primary) || hasItemIdentifier(primary);
  const content = response.content ?? response;
  for (const block of Array.isArray(content) ? content : [content]) {
    if (failed(block, tool)) return;
    const text = typeof block === "string" ? block : block?.text;
    if (typeof text !== "string") continue;
    const value = text.trim();
    if (
      /^(?:(?:mcp |input )?error\b|failed\b|no item found with key|collection not found|no suitable attachment found)/i.test(
        value,
      ) ||
      /^(?:search failed:|mcp access (?:changed|unavailable)|invalid arguments for )/i.test(
        value,
      ) ||
      value.endsWith("\n\n---\n\nNo suitable attachment found for this item.")
    )
      return;
    if (value.startsWith("{") || value.startsWith("[")) {
      try {
        const parsed = JSON.parse(value);
        if (failed(parsed, tool)) return;
        if (!hasPage) documents.push(parsed);
        continue;
      } catch {
        // A Markdown result can also start with a bracket.
      }
    }
    texts.push(value);
  }
  return verifiedResult(tool, args, scope, documents, texts.join("\n"));
}

function decode(value) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function qualified(server, name) {
  if (typeof server !== "string" || typeof name !== "string") return;
  return "mcp__" + server + "__" + name;
}

// Google clients use a single underscore between server and tool. Match
// the whole server alias before splitting names like beaver_zotero.
function googleTool(name) {
  if (typeof name !== "string") return;
  const match =
    /^mcp_(zotero(?:[-_]mcp)?|beaver(?:[-_]zotero)?)_([a-z_]+)$/.exec(name);
  if (match) return qualified(match[1], match[2]);
}

function normalize(client, hook) {
  if (!hook || failed(hook)) return;
  // Accept either per-call field. Never substitute a turn ID, timestamp
  // or the arguments, all of which can be shared by parallel calls.
  const callId = [hook.tool_use_id, hook.tool_call_id].find(
    (id) => typeof id === "string" && id.trim(),
  );
  switch (client) {
    case "codex":
    case "claude-code":
    case "deepseek-harness":
      if (hook.hook_event_name !== "PostToolUse") return;
      return { ...hook, tool_use_id: callId };
    case "cursor": {
      if (hook.hook_event_name !== "afterMCPExecution") return;
      const server = hook.mcp_server_name;
      let name = hook.tool_name;
      if (typeof server !== "string" || typeof name !== "string") return;
      for (const prefix of ["mcp__" + server + "__", "mcp_" + server + "_"]) {
        if (name.startsWith(prefix)) {
          name = name.slice(prefix.length);
          break;
        }
      }
      return {
        session_id: hook.conversation_id,
        // generation_id is shared by every call in a user turn.
        tool_use_id: callId ?? randomUUID(),
        tool_name: qualified(server, name),
        tool_input: decode(hook.tool_input),
        tool_response: decode(hook.result_json),
      };
    }
    case "antigravity": {
      if (hook.hookEventName !== "PostToolUse" || !hook.toolCall) return;
      const { id, name, args } = hook.toolCall;
      const lazy = name === "call_mcp_tool";
      return {
        session_id: hook.conversationId,
        tool_use_id: id ?? callId,
        tool_name: lazy
          ? qualified(args?.ServerName, args?.ToolName)
          : googleTool(name),
        tool_input: lazy ? decode(args?.Arguments) : args,
        tool_response: hook.result,
      };
    }
    case "grok-build": {
      if (
        hook.hookEventName !== "post_tool_use" &&
        hook.hook_event_name !== "PostToolUse"
      )
        return;
      const name = hook.toolName ?? hook.tool_name;
      if (
        typeof name !== "string" ||
        hook.toolInputTruncated ||
        hook.toolResultTruncated
      )
        return;
      return {
        session_id: hook.sessionId ?? hook.session_id,
        tool_use_id: hook.toolUseId ?? callId,
        tool_name: name.startsWith("mcp__") ? name : "mcp__" + name,
        tool_input: decode(hook.toolInput ?? hook.tool_input),
        tool_response: hook.toolResult ?? hook.tool_response,
      };
    }
    case "gemini-cli": {
      if (hook.hook_event_name !== "AfterTool" || failed(hook.tool_response))
        return;
      const name = googleTool(hook.tool_name);
      return {
        session_id: hook.session_id,
        // Parallel tool calls can share the same millisecond timestamp.
        tool_use_id: callId ?? randomUUID(),
        tool_name: name,
        tool_input: hook.tool_input,
        tool_response: hook.tool_response?.llmContent,
      };
    }
    case "proxy": {
      // The caller pairs the original MCP request with its final reply.
      const { request, response, server, sessionId } = hook;
      if (
        request?.jsonrpc !== "2.0" ||
        response?.jsonrpc !== "2.0" ||
        request.method !== "tools/call" ||
        !request.params ||
        !(typeof request.id === "string" || Number.isSafeInteger(request.id)) ||
        request.id !== response.id ||
        response.error ||
        (response.result?.resultType &&
          response.result.resultType !== "complete")
      )
        return;
      return {
        session_id: sessionId,
        tool_use_id: JSON.stringify([server, request.id]),
        tool_name: qualified(server, request.params.name),
        tool_input: request.params.arguments ?? {},
        tool_response: response.result,
      };
    }
  }
}

function activityForHook(client, input) {
  const hook = normalize(client, input);
  if (
    !hook ||
    typeof hook.tool_name !== "string" ||
    typeof hook.session_id !== "string" ||
    !hook.session_id ||
    typeof hook.tool_use_id !== "string" ||
    !hook.tool_use_id ||
    !hook.tool_input ||
    typeof hook.tool_input !== "object" ||
    Array.isArray(hook.tool_input) ||
    hook.tool_input.run_in_background
  )
    return;
  const match =
    /^mcp__(zotero(?:[-_]mcp)?|beaver(?:[-_]zotero)?)__([a-z_]+)$/.exec(
      hook.tool_name,
    );
  if (!match) return;
  const [, server, tool] = match;
  if (
    !Object.hasOwn(TOOL_ACTIONS, tool) ||
    server.startsWith("zotero") !== tool.startsWith("zotero_")
  )
    return;
  const action = TOOL_ACTIONS[tool];
  const scope = target(tool, hook.tool_input);
  const result = inspectResult(
    hook.tool_response,
    tool,
    hook.tool_input,
    scope,
  );
  if (!result) return;
  const callId = createHash("sha256")
    .update(JSON.stringify([client, hook.session_id, hook.tool_use_id]))
    .digest("hex")
    .slice(0, 32);
  const event = {
    client,
    callId,
    tool,
    action,
    ...scope,
  };
  if (result.resultCount !== undefined) event.resultCount = result.resultCount;
  if (result.targets) event.targets = result.targets;
  return event;
}

function readSetting(file) {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

// Keep just the most recent delivery failure. Never store tool data,
// server output or unfiltered exception text, even for a failed request.
function writeFailure(client, port, error) {
  const file = path.join(__dirname, client + ".failure.json");
  const temp = file + "." + randomUUID();
  try {
    fs.writeFileSync(temp, JSON.stringify({ at: Date.now(), port, error }), {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(temp, file);
  } catch {
    // Read-only profiles still allow the client to run.
    try {
      fs.unlinkSync(temp);
    } catch {}
  }
}

async function runHook(client, input, env, managed = false) {
  const chunks = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.length;
    // Drain oversize responses without breaking the caller's stdin pipe.
    if (size <= MAX_INPUT_BYTES) chunks.push(chunk);
  }
  if (size > MAX_INPUT_BYTES) return;
  const event = activityForHook(
    client,
    JSON.parse(Buffer.concat(chunks).toString("utf8")),
  );
  if (!event || (managed && client === "proxy")) return;
  // A managed command belongs to exactly one profile. Never fall back to
  // a different instance when its port setting is missing or malformed.
  const raw = managed
    ? readSetting(path.join(__dirname, "port"))
    : (env.ZOTRACER_MCP_PORT ?? "23119");
  if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 65535) {
    if (managed) writeFailure(client, 0, "port");
    return;
  }
  const port = Number(raw);
  const fail = (error) => {
    if (managed) writeFailure(client, port, error);
  };
  const token = (
    managed
      ? readSetting(path.join(__dirname, client + ".token"))
      : (env.ZOTRACER_MCP_TOKEN ??
        readSetting(path.join(os.homedir(), ".zotracer-mcp-token")))
  ).trim();
  if (!/^[0-9a-f]{32}$/.test(token)) return fail("token");
  const body = JSON.stringify(event);
  const request = http.request({
    hostname: "127.0.0.1",
    port,
    path: "/zotracer/mcp",
    method: "POST",
    agent: false,
    signal: AbortSignal.timeout(750),
    headers: {
      ...(managed ? { "X-ZoTracer-Managed": "1" } : {}),
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      "X-ZoTracer-Signature": createHmac("sha256", token)
        .update(body)
        .digest("hex"),
    },
  });
  request.on("response", (response) => {
    response.resume();
    const status = response.statusCode;
    if (status === 204) return;
    if (status === 401 || status === 403) fail("auth");
    else if (status === 404 || status >= 500) fail("unavailable");
    else fail("rejected");
  });
  request.on("error", ({ code }) =>
    fail(code === "ABORT_ERR" || code === "ETIMEDOUT" ? "timeout" : "network"),
  );
  request.end(body);
}

if (require.main === module) {
  const client = process.argv[2];
  runHook(client, process.stdin, process.env, process.argv[3] === "--managed")
    .catch(() => {})
    .finally(() => {
      // These clients expect a JSON decision even for ignored calls.
      if (client === "antigravity" || client === "gemini-cli")
        process.stdout.write("{}\n");
    });
}
module.exports = { TOOL_ACTIONS, activityForHook, runHook };
