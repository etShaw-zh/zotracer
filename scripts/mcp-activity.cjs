#!/usr/bin/env node
// Standalone MCP activity hook and proxy adapter. Only the compact
// allowlisted event below is signed or sent. No transcript or spool files.
const { createHash, createHmac, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_TARGETS = 100_000;
const RETRY_DELAY_MS = 75;
const missingSearchField =
  /^At least one search field must be provided(?:[.:]|$)/i;
const invalidParameters = /^Parameter validation failed for tool\b/i;
const beaverLoginError =
  "Error: User is not logged into Beaver. Please open Zotero and sign in to Beaver before using this tool.";
const skipClients = new Set([
  "codex",
  "workbuddy",
  "cursor",
  "antigravity",
  "minimax-code",
  "deepseek-harness",
]);

const SERVICE_TOOLS = Object.freeze({
  beaver: Object.freeze({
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
    list_libraries: "auxiliary",
    list_collections: "auxiliary",
    list_tags: "auxiliary",
  }),
  "54yyyu": Object.freeze({
    zotero_search_items: "search",
    zotero_advanced_search: "search",
    zotero_search_by_tag: "search",
    zotero_search_by_citation_key: "search",
    zotero_semantic_search: "search",
    zotero_get_recent: "search",
    zotero_get_collection_items: "search",
    zotero_find_duplicates: "search",
    zotero_find_related_papers: "search",
    zotero_get_feed_items: "search",
    scite_enrich_search: "search",
    search: "search",
    fetch: "metadata",
    scite_enrich_item: "metadata",
    scite_check_retractions: "metadata",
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
    zotero_get_item_related: "metadata",
    zotero_get_page_layout: "pages",
    zotero_set_item_parent: "write",
    zotero_set_item_collections: "write",
    zotero_add_item_relation: "write",
    zotero_remove_item_relation: "write",
    zotero_merge_duplicates: "write",
    zotero_copy_items_between_libraries: "write",
    zotero_library_coverage: "auxiliary",
    zotero_list_feeds: "auxiliary",
    zotero_get_attachment_path: "auxiliary",
    zotero_list_libraries: "auxiliary",
    zotero_get_tags: "auxiliary",
    zotero_get_collections: "auxiliary",
    zotero_search_collections: "auxiliary",
    zotero_manage_collection: "auxiliary",
    zotero_create_collection: "auxiliary",
    zotero_update_collection: "auxiliary",
    zotero_delete_collection: "auxiliary",
    zotero_export_bibliography: "auxiliary",
  }),
  kujenga: Object.freeze({
    zotero_search_items: "search",
    zotero_item_metadata: "metadata",
    zotero_item_fulltext: "fulltext",
  }),
  zotseek: Object.freeze({
    search: "search",
    find_similar: "search",
  }),
  cookjohn: Object.freeze({
    search_library: "search",
    search_fulltext: "search",
    semantic_search: "search",
    find_similar: "search",
    get_collection_items: "search",
    fulltext_database: "search",
    get_item_details: "metadata",
    get_item_abstract: "metadata",
    get_citation: "metadata",
    get_content: "fulltext",
    search_annotations: "annotations",
    get_annotations: "annotations",
    write_note: "write",
    write_tag: "write",
    write_metadata: "write",
    write_item: "write",
    add_items_to_collection: "write",
    remove_items_from_collection: "write",
    add_by_identifier: "write",
    trash_item: "write",
    get_libraries: "auxiliary",
    search_libraries: "auxiliary",
    get_collections: "auxiliary",
    search_collections: "auxiliary",
    get_collection_details: "auxiliary",
    get_subcollections: "auxiliary",
    create_collection: "auxiliary",
    update_collection: "auxiliary",
    delete_collection: "auxiliary",
    export_bibliography: "auxiliary",
    list_citation_styles: "auxiliary",
  }),
});
const TOOL_ACTIONS = Object.freeze(
  Object.assign({}, ...Object.values(SERVICE_TOOLS)),
);

// Use the exact same aliases for the standard and Google tool name formats.
const aliases =
  "zotero(?:[-_]mcp)?|beaver(?:[-_]zotero)?|zotseek|(?:54yyyu|cookjohn|kujenga)[-_]zotero(?:[-_]mcp)?";
const qualifiedName = new RegExp("^mcp__(" + aliases + ")__([a-z_]+)$");
const googleName = new RegExp("^mcp_(" + aliases + ")_([a-z_]+)$");

// The three servers commonly named "zotero" have overlapping names. Never
// treat an arbitrary server's search or get_item_details as a Zotero call.
function serviceFor(server, tool, args) {
  const alias = server.split(/[-_]/)[0];
  if (alias !== "zotero")
    return Object.hasOwn(SERVICE_TOOLS[alias], tool) ? alias : undefined;
  // These generic connector names are shared by unrelated MCP servers.
  if (tool === "search" || tool === "fetch") return;
  if (tool === "zotero_search_items") return "shared";
  if (Object.hasOwn(SERVICE_TOOLS["54yyyu"], tool)) return "54yyyu";
  if (Object.hasOwn(SERVICE_TOOLS.kujenga, tool)) return "kujenga";
  if (!Object.hasOwn(SERVICE_TOOLS.cookjohn, tool)) return;
  if (
    ["get_item_details", "find_similar"].includes(tool) &&
    !validKey(args.itemKey)
  )
    return;
  if (tool === "get_collection_items" && !validKey(args.collectionKey)) return;
  if (tool === "get_content" && !validKey(args.itemKey ?? args.attachmentKey))
    return;
  if (tool === "search_library" && args.query != null && args.q == null) return;
  return "cookjohn";
}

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

function target(service, tool, args, documents) {
  // Never treat collection keys, exported references, attachment paths or
  // the source side of a cross-library copy as the paper read or changed.
  if (
    TOOL_ACTIONS[tool] === "auxiliary" ||
    tool === "get_citation" ||
    tool === "zotero_copy_items_between_libraries"
  )
    return;
  if (service === "54yyyu") {
    if (TOOL_ACTIONS[tool] === "search" || tool === "scite_check_retractions")
      return;
    if (tool === "fetch")
      return validKey(args.id) ? { itemKey: args.id } : undefined;
    if (tool === "scite_enrich_item") {
      if (!args.doi && validKey(args.item_key))
        return { itemKey: args.item_key };
      return;
    }
    if (tool === "zotero_merge_duplicates") {
      if (!args.auto && validKey(args.keeper_key))
        return { itemKey: args.keeper_key };
      return;
    }
  }
  if (service === "zotseek") {
    // find_similar's library_key scopes the source paper only.
    if (tool === "search" && typeof args.library_key === "string") {
      const groupId = groupIdFor(/^group:(\d+)$/.exec(args.library_key)?.[1]);
      if (groupId) return { groupId };
    }
    return;
  }
  if (service === "cookjohn") {
    if (TOOL_ACTIONS[tool] === "search" || tool === "search_annotations")
      return;
    const itemKey =
      tool === "write_note"
        ? (args.parentKey ?? args.noteKey)
        : tool === "write_item"
          ? (args.parentKey ?? args.parentItemKey)
          : (args.itemKey ?? args.attachmentKey);
    if (!validKey(itemKey)) return;
    if (tool === "get_item_details") {
      const detail = documents.find((doc) => doc.zoteroUrl != null);
      if (detail) {
        const ref = rowRef(service, tool, detail, args);
        if (ref?.groupId && ref.itemKey === itemKey)
          return { itemKey, groupId: ref.groupId };
        // Keep an explicit personal link in targets[]. A bare itemKey
        // alone cannot distinguish a same-key paper in a group library.
        return;
      }
    }
    return { itemKey };
  }
  if (
    [
      "zotero_set_item_collections",
      "zotero_add_item_relation",
      "zotero_remove_item_relation",
    ].includes(tool)
  )
    return;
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
  if (!validKey(key)) return;
  if (group === undefined) return { itemKey: key };
  const groupId = groupIdFor(group);
  if (groupId) return { itemKey: key, groupId };
}

function annotationBatch(tool) {
  return (
    tool === "create_note_annotations" ||
    tool === "create_highlight_annotations"
  );
}

function failed(value, tool) {
  return (
    value?.isError ||
    value?.is_error ||
    value?.error ||
    value?.success === false ||
    value?.ok === false ||
    // Beaver reports successful annotations separately in created. Check
    // the entire receipt below before classifying a batch as a failure.
    (value?.total_failed > 0 &&
      !annotationBatch(tool) &&
      !pageRows(value)?.length) ||
    (value?.items?.length === 0 && value?.not_found?.length > 0) ||
    ["error", "failed", "cancelled", "async_launched"].includes(value?.status)
  );
}

// Beaver can mirror one receipt in structuredContent and text. Only trust
// matching top-level counts or created records. Never send annotation IDs.
function annotationResult(documents, scope) {
  let count, keys;
  let failures = false;
  for (const doc of documents) {
    const { created, total_created: total } = doc;
    if (doc.failed === true) return;
    if (doc.total_failed > 0 || doc.failed?.length) failures = true;
    if (created === undefined && total === undefined) continue;
    if (doc.attachment_id !== undefined && scope) {
      const ref = beaverRef(doc.attachment_id);
      if (
        !ref ||
        ref.itemKey !== scope.itemKey ||
        ref.groupId !== scope.groupId
      )
        return;
    }
    if (created !== undefined && !Array.isArray(created)) return;
    const n = total === undefined ? created.length : total;
    if (
      !Number.isSafeInteger(n) ||
      n <= 0 ||
      (count !== undefined && n !== count)
    )
      return;
    if (created) {
      if (created.length !== n) return;
      const current = new Set();
      for (const row of created) {
        if (unavailable(row) || row.failed === true) return;
        let key = row.zotero_key;
        if (row.annotation_id !== undefined) {
          const ref = beaverRef(row.annotation_id);
          if (
            !ref ||
            (scope && ref.groupId !== scope.groupId) ||
            (key !== undefined && key !== ref.itemKey)
          )
            return;
          key = ref.itemKey;
        }
        if (!validKey(key) || (keys && !keys.has(key))) return;
        current.add(key);
      }
      if (current.size !== n) return;
      keys = current;
    }
    count = n;
  }
  if (count !== undefined) return { resultCount: count };
  // Older clients can send a successful call without any count.
  if (!failures) return {};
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

function validKey(key) {
  return typeof key === "string" && /^[A-Z0-9]{8}$/.test(key);
}

function rowRef(service, tool, row, args) {
  if (unavailable(row)) return;
  if (service === "zotseek") {
    const { itemKey, libraryKey } = row;
    if (!validKey(itemKey) || typeof libraryKey !== "string") return;
    if (
      tool === "search" &&
      args.library_key &&
      args.library_key !== libraryKey
    )
      return;
    if (libraryKey === "user") return { itemKey, personal: true };
    const groupId = groupIdFor(/^group:(\d+)$/.exec(libraryKey)?.[1]);
    if (groupId) return { itemKey, groupId };
    return;
  }
  if (service === "beaver") {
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
  if (!validKey(itemKey)) return;
  if (
    service === "cookjohn" &&
    tool === "get_item_details" &&
    args.itemKey !== itemKey
  )
    return;
  if (service === "cookjohn" && row.zoteroUrl != null) {
    if (typeof row.zoteroUrl !== "string") return;
    const selected =
      /^zotero:\/\/select\/(library|groups\/(\d+))\/items\/([A-Z0-9]{8})$/.exec(
        row.zoteroUrl,
      );
    if (selected?.[3] !== itemKey) return;
    if (selected[1] === "library") return { itemKey, personal: true };
    const groupId = groupIdFor(selected[2]);
    if (groupId) return { itemKey, groupId };
    return;
  }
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
  // cookjohn's libraryID is a local database ID, not a portable group ID.
  // The receiver will resolve bare keys only when unique across libraries.
  if (type == null && id == null && row.library == null) return { itemKey };
}

function batchInput(tool, args) {
  const input =
    tool === "get_item_details"
      ? args.item_ids
      : tool === "get_citation"
        ? args.itemKeys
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

// kujenga puts type, date and key on the same line directly below a
// numbered title. Never match Key fields in an attachment or note body.
const kujengaEntry =
  /^## \d+\. [^\r\n]*\r?\n\*\*Type\*\*: [^|\r\n]+ \| (?:\*\*Date\*\*: [^|\r\n]* \| )?\*\*Key\*\*: `([A-Z0-9]{8})`(?: \| \*\*Citation Key\*\*: [^\r\n]*)?\r?$/m;

function searchService(text) {
  if (
    kujengaEntry.test(text) ||
    /^No items found matching your query\./.test(text)
  )
    return "kujenga";
  if (/^\*\*Item Key:\*\* |^No items found matching query:/m.test(text))
    return "54yyyu";
}

// cookjohn 1.9 and 1.10 use both { results } and { data } envelopes.
// Keep the action-specific top-level records, never all nested keys.
function cookjohnRows(tool, doc) {
  const payload = doc.data ?? doc;
  if (tool === "add_items_to_collection") return payload.added;
  if (tool === "remove_items_from_collection") return payload.removed;
  if (tool === "add_by_identifier" && Array.isArray(payload.results)) {
    return payload.results.flatMap((row) =>
      row?.status === "imported" ||
      (row?.status === "exists" && row.addedToCollection)
        ? [row.item, ...(Array.isArray(row.extraItems) ? row.extraItems : [])]
        : [],
    );
  }
  if (Array.isArray(payload)) return payload;
  if (hasItemIdentifier(payload)) return [payload];
  return pageRows(payload);
}

function cookjohnAction(tool, args, docs, text) {
  if (tool === "fulltext_database") {
    if (args.action === "get") return "fulltext";
    if (!["search", "list"].includes(args.action)) return;
  }
  if (tool === "get_content") {
    if (
      docs.some((d) => d.metadata?.totalLength === 0 || d.length === 0) ||
      /^(?:ATTACHMENT \([^\r\n]*\): )?\[No text:/i.test(text)
    )
      return;
    if (args.pages) return "pages";
    const actual = docs.find((d) => Array.isArray(d.metadata?.sources))
      ?.metadata.sources;
    const include = args.include;
    const requested =
      typeof include === "string" || Array.isArray(include)
        ? include
        : Object.keys(include ?? {}).filter((k) => include[k] === true);
    const source = single(actual ?? requested);
    if (
      source === "notes" ||
      (/^NOTE \(/.test(text) && !/^(ATTACHMENT |WEBPAGE:)/m.test(text))
    )
      return "notes";
    if (source === "abstract") return "metadata";
  }
  if (
    ["search_annotations", "get_annotations"].includes(tool) &&
    single(args.types) === "note"
  )
    return "notes";
  return TOOL_ACTIONS[tool];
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

function linkedResults(service, tool, action, args, documents, text, scope) {
  const search = action === "search";
  let rows, count;
  for (const doc of documents) {
    const page =
      service === "cookjohn" ? cookjohnRows(tool, doc) : pageRows(doc);
    if (Array.isArray(page)) {
      rows ??= [];
      for (const hit of page) rows.push(hit);
    } else if (hasItemIdentifier(doc)) {
      (rows ??= []).push(doc);
    } else count ??= resultCount(doc);
  }
  if (rows) count = rows.length;
  if (search && !rows && count !== 0) {
    if (/^No items? found\b/.test(text)) count = 0;
    else if (service === "kujenga")
      rows = [...text.matchAll(new RegExp(kujengaEntry, "gm"))].map(
        ([, key]) => key,
      );
    else if (tool.startsWith("zotero_")) rows = markdownHits(text);
  }
  if (service === "cookjohn") {
    if (tool === "fulltext_database" && action === "fulltext")
      rows = rows?.filter((row) => row?.content !== null);
    if (
      rows &&
      (action === "write" || action === "fulltext") &&
      !rows.some((row) => !unavailable(row))
    )
      return;
  } else if (!search && !rows) rows = batchRows(tool, args, text, documents);
  const result = {};
  if (search) result.resultCount = count ?? (rows?.length || undefined);
  const unique = new Map();
  for (const row of rows || []) {
    const ref = rowRef(service, tool, row, args);
    if (!ref || (scope?.groupId && ref.groupId !== scope.groupId)) continue;
    unique.set(
      (ref.groupId ?? (ref.personal ? "u" : "?")) + ":" + ref.itemKey,
      ref,
    );
    if (unique.size === MAX_TARGETS) break;
  }
  if (unique.size) result.targets = [...unique.values()];
  return result;
}

function auxiliaryResult(service, tool, args, documents, text) {
  // Do not pass auxiliary output to the generic paper parser. Collection
  // keys use the same syntax as item keys and exports may contain full text.
  if (args.dryRun || args.dry_run) return;
  if (service === "54yyyu") {
    if (
      /^zotero_(?:manage|create|delete|update)_collection$/.test(tool) &&
      !/^(?:Successfully created|Deleted|Updated) collection\b/.test(text)
    )
      return;
    if (
      tool === "zotero_export_bibliography" &&
      !/^# (?:Bibliography|Citations|BibTeX)\b/m.test(text)
    )
      return;
  }
  if (service === "cookjohn") {
    const payloads = documents.map((d) => d.data ?? d);
    if (
      /^(?:create|update|delete)_collection$/.test(tool) &&
      !payloads.some((d) => d.success === true || validKey(d.key))
    )
      return;
    if (
      tool === "export_bibliography" &&
      !payloads.some(
        (d) =>
          Number.isSafeInteger(d.exportedCount) &&
          d.exportedCount > 0 &&
          typeof d.content === "string" &&
          d.content.trim(),
      )
    )
      return;
  }
  return {};
}

// cookjohn reports the count but lists only rejected keys. If the counts
// disagree, the call is still known to have succeeded but its targets aren't.
function citationResult(args, documents) {
  const receipt = documents
    .map((d) => d.data ?? d)
    .find((d) => d.itemCount !== undefined);
  if (
    !Number.isSafeInteger(receipt?.itemCount) ||
    receipt.itemCount < 1 ||
    typeof receipt.content !== "string" ||
    !receipt.content.trim()
  )
    return;
  const { missingKeys = [], skippedKeys = [] } = receipt;
  if (!Array.isArray(missingKeys) || !Array.isArray(skippedKeys)) return {};
  const rejected = new Set([...missingKeys, ...skippedKeys]);
  const keys = batchInput("get_citation", args).filter(
    (k) => validKey(k) && !rejected.has(k),
  );
  if (keys.length !== receipt.itemCount) return {};
  return {
    targets: [...new Set(keys)]
      .slice(0, MAX_TARGETS)
      .map((itemKey) => ({ itemKey })),
  };
}

// The 54yyyu copy report includes two libraries and a source and
// destination for every match, even when the source was skipped. Only a
// fresh copy identifies a confirmed change and its portable destination.
function copiedItems(args, text) {
  if (!text.startsWith("# zotero_copy_items_between_libraries")) return;
  const destination =
    /^- \*\*Target library:\*\* ID=(\d+) \(type=(user|group)\)\r?$/m.exec(text);
  const groupId = groupIdFor(destination?.[1]);
  const requested = new Set(
    batchInput("zotero_copy_items_between_libraries", args),
  );
  const targets = new Set();
  for (const [, source, itemKey] of text.matchAll(
    /^- \*\*Status:\*\* Copied\r?\n- \*\*Source Key:\*\* `([A-Z0-9]{8})`\r?\n- \*\*Target Key:\*\* `([A-Z0-9]{8})`\r?$/gm,
  )) {
    if (requested.size && !requested.has(source)) continue;
    targets.add(itemKey);
    if (targets.size === MAX_TARGETS) break;
  }
  if (!targets.size) return;
  if (
    !destination ||
    (args.target_library_type && args.target_library_type !== destination[2]) ||
    (destination[2] === "group" &&
      (!groupId ||
        (args.target_library_id != null &&
          groupIdFor(args.target_library_id) !== groupId)))
  )
    return {};
  const library = destination[2] === "user" ? { personal: true } : { groupId };
  return {
    targets: [...targets].map((itemKey) => ({ itemKey, ...library })),
  };
}

// Accept only confirmed discovery results. An OpenAlex/Scite identifier
// or a feed item is not a Zotero key, even if it happens to look like one.
function relatedPapers(text) {
  if (!text.startsWith("# Related Papers for:")) return;
  const summary = /^Found (.+)$/m.exec(text)?.[1];
  if (!summary) return;
  let count = 0;
  let complete = false;
  for (const [, n, partial] of summary.matchAll(
    /(?:^|, )(\d{1,6}) (?:references|citations)( \(INCOMPLETE)?/g,
  )) {
    count += Number(n);
    if (!partial) complete = true;
  }
  if (!complete && !count) return;
  return { resultCount: count };
}

function connectorSearch(documents) {
  const rows = documents.find((d) => Array.isArray(d.results))?.results;
  if (!rows) return;
  const keys = new Set();
  for (const row of rows) {
    if (validKey(row?.id) && row.url === "zotero://select/items/" + row.id)
      keys.add(row.id);
    if (keys.size === MAX_TARGETS) break;
  }
  return {
    resultCount: rows.length,
    ...(keys.size && { targets: [...keys].map((itemKey) => ({ itemKey })) }),
  };
}

// Some write tools report a completed call even when every item failed.
// Check explicit per-row outcomes or counts across all batches. Missing
// item keys alone say nothing about whether a write actually happened.
function verifiedResult(service, tool, action, args, scope, documents, text) {
  if (service === "beaver" && annotationBatch(tool))
    return annotationResult(documents, scope);
  if (service === "beaver" && tool === "get_item_details") {
    // Check explicit per-item failures before the single-target shortcut.
    // Older replies may omit the rows entirely.
    const rows = documents.flatMap((doc) => {
      if (Array.isArray(doc)) return doc;
      if (Array.isArray(doc.items)) return doc.items;
      if (Array.isArray(doc.results)) return doc.results;
      return hasItemIdentifier(doc) ? [doc] : [];
    });
    if (rows.length && rows.every(unavailable)) return;
  }
  if (tool === "zotero_set_item_collections" && text) {
    const asked = new Set(batchInput(tool, args));
    const keys = [
      ...text.matchAll(
        /^(?:Added|Removed) ([A-Z0-9]{8}) (?:to|from) [A-Z0-9]{8}\r?$/gm,
      ),
    ]
      .map(([, key]) => key)
      .filter((key) => asked.has(key));
    if (!keys.length) return;
    documents = [keys];
  }
  if (
    tool === "zotero_add_item_relation" ||
    tool === "zotero_remove_item_relation"
  ) {
    if (
      /^(?:Relation (?:already exists|not found)|Item '[^']+' has no relations)/.test(
        text,
      )
    )
      return;
    documents = [[args.item_key, args.related_item_key]];
  }
  if (
    tool === "zotero_item_fulltext" &&
    /^\[(?:⚠️ Attachment is available but text extraction is not possible|❌ No suitable attachment found)/m.test(
      text,
    )
  )
    return;
  if (service === "cookjohn") {
    if (
      args.dryRun ||
      args.jobID ||
      documents.some((d) => failed(d.data) || d.data?.state === "running")
    )
      return;
    if (
      tool === "get_annotations" &&
      documents.some((d) => d.metadata?.notFound?.length && !d.data?.length)
    )
      return;
    if (tool === "trash_item" && documents.some((d) => d.trashedCount === 0))
      return;
    if (scope?.itemKey && action === "write") {
      const rows = documents.flatMap((d) => pageRows(d.data ?? d) ?? []);
      if (rows.length && rows.every(unavailable)) return;
    }
  }

  if (action === "auxiliary")
    return auxiliaryResult(service, tool, args, documents, text);
  if (tool === "get_citation") return citationResult(args, documents);
  if (service === "54yyyu") {
    switch (tool) {
      case "zotero_merge_duplicates":
        if (args.confirm !== true || args.dry_run || args.dryRun) return;
        if (
          args.auto
            ? /^# Auto-merge complete\s+- Groups merged: \*\*[1-9]\d*\*\*/.test(
                text,
              )
            : /^Merge complete\./.test(text)
        )
          return {};
        return;
      case "zotero_copy_items_between_libraries":
        if (args.dry_run || args.dryRun) return;
        return copiedItems(args, text);
      case "zotero_find_duplicates":
        if (/^No duplicates found\./.test(text)) return { resultCount: 0 };
        if (!/^# Found \d+ duplicate groups\b/.test(text)) return;
        documents = [
          [...text.matchAll(/^- `([A-Z0-9]{8})` — /gm)].map(([, key]) => key),
        ];
        break;
      case "zotero_find_related_papers":
        return relatedPapers(text);
      case "zotero_get_feed_items":
        if (/^No items found in feed /.test(text)) return { resultCount: 0 };
        if (!text.startsWith("# Feed:")) return;
        return {
          resultCount: (
            text.match(/^- \*\*Status:\*\* (?:Read|Unread)\r?$/gm) ?? []
          ).length,
        };
      case "scite_enrich_search":
        if (/^No items found matching query:/.test(text))
          return { resultCount: 0 };
        if (!/^# Search Results for .+ \(Scite-enriched\)/.test(text)) return;
        documents = [markdownHits(text)];
        break;
      case "scite_enrich_item":
        if (text.startsWith("# Scite Report:")) return {};
        return;
      case "scite_check_retractions":
        if (
          /^(?:# Editorial Notice Alerts|All clear! Checked \d+ items)/.test(
            text,
          )
        )
          return {};
        return;
      case "search":
        return connectorSearch(documents);
      case "fetch":
        if (
          scope?.itemKey &&
          documents.some(
            (d) =>
              d.id === scope.itemKey &&
              !d.metadata?.error &&
              d.metadata?.key === scope.itemKey &&
              typeof d.text === "string" &&
              d.text.trim(),
          )
        )
          return {};
        return;
    }
  }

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
  return linkedResults(service, tool, action, args, documents, text, scope);
}

function mcpEnvelope(value) {
  return (
    (Array.isArray(value?.content) &&
      value.content.every((block) =>
        ["text", "image", "audio", "resource", "resource_link"].includes(
          block?.type,
        ),
      )) ||
    (value?.structuredContent && typeof value.structuredContent === "object")
  );
}

// Unwrap a serialized MCP result only at a client boundary. A paper or
// note can itself contain JSON, including fields named "text" or "value".
function clientResult(raw, client) {
  if (typeof raw !== "string" || !/^\s*(?:\{|\[)/.test(raw)) return raw;
  const value = decode(raw);
  if (
    mcpEnvelope(value) ||
    value?.error ||
    (client === "minimax-code" &&
      (value?.details?.mcp || value?.output?.mcp)) ||
    (Array.isArray(value) &&
      value.length &&
      value.every((row) => row?.type === "text"))
  )
    return value;
  return raw;
}

function clientResults(raw, client) {
  const value = clientResult(raw, client);
  const results = [];
  if (client === "minimax-code") {
    for (const nested of [value?.details?.mcp, value?.output?.mcp]) {
      if (nested != null) results.push(clientResult(nested, client));
    }
  } else if (
    client === "deepseek-harness" &&
    mcpEnvelope(value) &&
    mcpEnvelope(value.value)
  )
    results.push(value.value);
  results.push(value);
  return results;
}

// Codex passes CallToolResult. Claude Code may pass its content blocks, or
// text directly. Some Zotero tools return a text error as a successful result.
function inspectResult(response, tool, client) {
  let result;
  for (const value of clientResults(response, client)) {
    const receipt = inspectEnvelope(value, tool, client);
    if (!receipt) return;
    if (!result) result = receipt;
    else if (annotationBatch(tool)) {
      // Agreement across wrappers is checked by annotationResult.
      for (const doc of receipt.documents) result.documents.push(doc);
    } else if (
      !result.text &&
      !result.documents.some(pageRows) &&
      receipt.documents.some(pageRows)
    )
      result = receipt;
  }
  return result;
}

function inspectEnvelope(response, tool, client) {
  const documents = [],
    texts = [];
  const batch = annotationBatch(tool);
  function accept(value) {
    if (
      failed(value, tool) ||
      (client === "workbuddy" && value?.status === "incomplete")
    )
      return false;
    // Counts (including an explicit zero) may be on a wrapper or on the
    // payload. Check every reported receipt together in annotationResult.
    if (batch && value && typeof value === "object" && !Array.isArray(value))
      documents.push(value);
    return true;
  }
  if (client === "minimax-code") {
    if (!accept(response?.details) || !accept(response?.output)) return;
  }
  if (
    !response ||
    !["object", "string"].includes(typeof response) ||
    !accept(response) ||
    !accept(response.structuredContent)
  )
    return;
  // Some clients already unwrapped the JSON array. In that case per-row
  // errors belong to individual items, not to MCP content blocks.
  if (!batch && Array.isArray(response) && response.some(hasItemIdentifier))
    return { documents: [response], text: "" };
  const primary = Array.isArray(response)
    ? null
    : (response.structuredContent ?? response);
  if (!batch && primary && typeof primary === "object") documents.push(primary);
  // Structured results can also appear as one or more serialized content
  // blocks. Prefer the structured page, otherwise collect every block.
  const hasPage =
    pageRows(primary) || hasItemIdentifier(primary) || primary?.data != null;
  const content = response.content ?? response;
  for (const block of Array.isArray(content) ? content : [content]) {
    if (block !== response && !accept(block)) return;
    const text = typeof block === "string" ? block : block?.text;
    if (typeof text !== "string") continue;
    const value = text.trim();
    // WorkBuddy can forward the validation message without isError.
    if (client === "workbuddy" && invalidParameters.test(value)) return;
    // 54yyyu keeps the collections heading on failure. A collection
    // title further down the list can contain the same error text.
    if (
      tool === "zotero_get_collections" &&
      /^# Zotero Collections\s+Error fetching collections:/i.test(value)
    )
      return;
    if (tool === "zotero_set_item_collections" && /^Failed\b/.test(value)) {
      texts.push(value);
      continue;
    }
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
        if (!accept(parsed)) return;
        if (!batch && !hasPage) documents.push(parsed);
        continue;
      } catch {
        // A Markdown result can also start with a bracket.
      }
    }
    texts.push(value);
  }
  if (
    tool === "search_by_metadata" &&
    texts.some((value) => missingSearchField.test(value)) &&
    !documents.some(pageRows)
  )
    return;
  return { documents, text: texts.join("\n") };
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
  const match = googleName.exec(name);
  if (match) return qualified(match[1], match[2]);
}

function normalize(client, hook, traeProjectDir) {
  if (!hook) return;
  // TRAE can execute imported Claude hooks alongside its native hooks.
  // Match two TRAE signals. A Claude subprocess can inherit the directory.
  if (
    client === "claude-code" &&
    typeof hook.llm_tool_name === "string" &&
    hook.llm_tool_name.trim() &&
    (Array.isArray(hook.workspace_roots) ||
      (traeProjectDir && hook.cwd === traeProjectDir))
  )
    return;
  // Never substitute a turn ID, timestamp or arguments shared by parallel calls.
  const usableId = (id) => typeof id === "string" && id.trim();
  const callId = [
    hook.tool_use_id,
    hook.tool_call_id,
    client === "workbuddy" ? hook.call_id : undefined,
  ].find(usableId);
  switch (client) {
    case "codex":
    case "claude-code":
    case "deepseek-harness":
    case "workbuddy":
    case "trae":
    case "minimax-code": {
      if (hook.hook_event_name !== "PostToolUse") return;
      if (
        client === "minimax-code" &&
        (hook.tool_input_truncated || hook.tool_response_truncated)
      )
        return;
      return { ...hook, tool_use_id: callId };
    }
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
        tool_use_id: usableId(id) ? id : callId,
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
        tool_use_id: usableId(hook.toolUseId) ? hook.toolUseId : callId,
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

function activityForHook(client, input, traeProjectDir) {
  if (
    failed(input) ||
    (client === "workbuddy" && input?.status === "incomplete")
  )
    return;
  const hook = normalize(client, input, traeProjectDir);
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
  const match = qualifiedName.exec(hook.tool_name);
  if (!match) return;
  const [, server, tool] = match;
  const args = hook.tool_input;
  let service = serviceFor(server, tool, args);
  if (!service) return;
  const inspected = inspectResult(hook.tool_response, tool, client);
  if (!inspected) return;
  const { documents, text } = inspected;
  if (service === "shared") service = searchService(text);
  const action =
    service === "cookjohn"
      ? cookjohnAction(tool, args, documents, text)
      : TOOL_ACTIONS[tool];
  if (!action) return;
  const scope = target(service, tool, args, documents);
  const result = verifiedResult(
    service,
    tool,
    action,
    args,
    scope,
    documents,
    text,
  );
  if (!result) return;
  const callId = createHash("sha256")
    .update(JSON.stringify([client, hook.session_id, hook.tool_use_id]))
    .digest("hex")
    .slice(0, 32);
  const event = {
    client,
    ...(service && { service }),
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

function loginError(text) {
  if (typeof text !== "string") return false;
  const value = text.trim();
  // DeepSeek Harness can prepend its own error label to Beaver's message.
  return value === beaverLoginError || value === "Error: " + beaverLoginError;
}

function beaverLoginFailure(response) {
  if (response?.isError === false || response?.is_error === false) return false;
  const structured = response?.structuredContent;
  if (structured?.isError === true || structured?.is_error === true)
    response = structured;
  if (loginError(response?.error?.message ?? response?.error)) return true;
  if (structured && !response?.isError && !response?.is_error) return false;
  const block = single(response?.content ?? response);
  return loginError(
    typeof block === "string" ? block : block?.type === "text" && block.text,
  );
}

// Inspect only an already rejected receipt. Never search papers, notes or
// arbitrary nested fields for error text, or follow a WorkBuddy file notice.
function skipReason(client, input) {
  if (!skipClients.has(client)) return;
  const hook = normalize(client, input);
  if (!hook || typeof hook.tool_name !== "string") return;
  const match = qualifiedName.exec(hook.tool_name);
  if (
    !match ||
    serviceFor(match[1], match[2], hook.tool_input ?? {}) !== "beaver"
  )
    return;
  const tool = match[2];
  const results = clientResults(
    hook.tool_response ?? (failed(input) ? input : undefined),
    client,
  );
  if (results.some(beaverLoginFailure)) return "beaver-login";
  if (client !== "workbuddy") return;
  const [response] = results;
  const content = response?.content ?? response;
  for (const block of Array.isArray(content) ? content : [content]) {
    const text = typeof block === "string" ? block : block?.text;
    if (typeof text !== "string") continue;
    const value = text.trim();
    if (
      tool === "read_attachment" &&
      /^Error: result(?: \([\d,]+ characters\))? exceeds maximum allowed tokens\b/i.test(
        value,
      )
    )
      return "oversize";
    if (
      invalidParameters.test(value) ||
      (tool === "search_by_metadata" && missingSearchField.test(value))
    )
      return "validation";
  }
}

// Keep the latest delivery failure separate from a deliberately skipped
// call. Only locally selected fields and fixed reason codes are written.
function writeDiagnostic(name, fields) {
  const file = path.join(__dirname, name);
  const temp = file + "." + randomUUID();
  try {
    fs.writeFileSync(temp, JSON.stringify({ at: Date.now(), ...fields }), {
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
  // Managed commands have a three-second timeout, including process startup.
  const { performance } = globalThis;
  const deadline = performance.now() + 2000;
  const chunks = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.length;
    // Drain oversize responses without breaking the caller's stdin pipe.
    if (size <= MAX_INPUT_BYTES) chunks.push(chunk);
  }
  if (size > MAX_INPUT_BYTES) return;
  const hook = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const event = activityForHook(client, hook, env.TRAE_PROJECT_DIR);
  const managedToken = managed && path.join(__dirname, client + ".token");
  if (!event) {
    const reason = managed && skipReason(client, hook);
    if (reason && fs.existsSync(managedToken))
      writeDiagnostic(client + ".skip.json", { reason });
    return;
  }
  if (managed && client === "proxy") return;
  // A managed command belongs to exactly one profile. Never fall back to
  // a different instance when its port setting is missing or malformed.
  const readPort = () =>
    managed
      ? readSetting(path.join(__dirname, "port"))
      : (env.ZOTRACER_MCP_PORT ?? "23119");
  const raw = readPort();
  if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 65535) {
    if (managed)
      writeDiagnostic(client + ".failure.json", { port: 0, error: "port" });
    return;
  }
  const port = Number(raw);
  const fromEnv = !managed && env.ZOTRACER_MCP_TOKEN != null;
  const readToken = () => {
    if (managed) return readSetting(managedToken);
    // Never switch to a different credential source between attempts.
    if (fromEnv !== (env.ZOTRACER_MCP_TOKEN != null)) return "";
    return fromEnv
      ? env.ZOTRACER_MCP_TOKEN.trim()
      : readSetting(path.join(os.homedir(), ".zotracer-mcp-token"));
  };
  const token = readToken();
  const fail = (error) => {
    // An old, in-flight request must not overwrite a new pairing's notice.
    if (managed && readToken() === token)
      writeDiagnostic(client + ".failure.json", { port, error });
  };
  if (!/^[0-9a-f]{32}$/.test(token)) return fail("token");
  const body = JSON.stringify(event);
  const options = {
    hostname: "127.0.0.1",
    port,
    path: "/zotracer/mcp",
    method: "POST",
    agent: false,
    headers: {
      ...(managed ? { "X-ZoTracer-Managed": "1" } : {}),
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      "X-ZoTracer-Signature": createHmac("sha256", token)
        .update(body)
        .digest("hex"),
    },
  };
  // Only retry the identical signed receipt. The receiver deduplicates on
  // (client, callId), including when the original acknowledgement was lost.
  function deliver(retryError) {
    if (retryError && readToken() !== token) return;
    if (retryError && readPort() !== raw) return fail(retryError);
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) return fail("timeout");
    const request = http.request({
      ...options,
      signal: AbortSignal.timeout(Math.min(750, remaining)),
    });
    let settled = false;
    function finish(error, transient = false) {
      if (settled) return;
      settled = true;
      if (!error) return;
      if (
        !retryError &&
        transient &&
        performance.now() + RETRY_DELAY_MS < deadline
      )
        globalThis.setTimeout(() => deliver(error), RETRY_DELAY_MS);
      else fail(error);
    }
    request.on("response", (response) => {
      response.resume();
      const status = response.statusCode;
      if (status === 204) finish();
      else if (status === 401 || status === 403) finish("auth");
      else if (status === 404) finish("unavailable");
      else if (status >= 500 && status < 600) finish("unavailable", true);
      else finish("rejected");
    });
    request.on("error", ({ code }) => {
      if (code === "ABORT_ERR" || code === "ETIMEDOUT") finish("timeout", true);
      else
        finish(
          "network",
          [
            "ECONNREFUSED",
            "ECONNRESET",
            "EPIPE",
            "EHOSTUNREACH",
            "ENETUNREACH",
          ].includes(code),
        );
    });
    request.end(body);
  }
  deliver();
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
module.exports = { SERVICE_TOOLS, TOOL_ACTIONS, activityForHook, runHook };
