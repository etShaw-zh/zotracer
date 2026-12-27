import {
  applyEdits,
  modify,
  parseTree,
  findNodeAtLocation,
  createScanner,
  SyntaxKind,
  getNodeValue,
  type Node as JsonNode,
  type ParseError,
} from "jsonc-parser";
import { isSeq, parseDocument } from "yaml";
import type { MCP_CLIENTS } from "./db/mcp";

export type Client = Exclude<(typeof MCP_CLIENTS)[number], "proxy">;
const legacyAliases = "(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)";
// Persist regular capturing groups for clients with different regex engines.
const aliases =
  "(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero([-_]mcp)?)";
const dshPackage = "@deepseek-ai/dsh-hooks-claude-code";

// These strings are persisted in Codex's hooks.json. Recognize the names
// we issued in other languages without claiming user-defined labels.
const codexNames: Record<string, string> = {
  en: "ZoTracer · Record Zotero library activity",
  zh: "ZoTracer · 记录 Zotero 文献操作",
  de: "ZoTracer · Aktivitäten in Zotero erfassen",
  es: "ZoTracer · Registrar actividad en Zotero",
  fr: "ZoTracer · Enregistrer l’activité dans Zotero",
  ja: "ZoTracer · Zotero の文献操作を記録",
  ko: "ZoTracer · Zotero 문헌 활동 기록",
  pt: "ZoTracer · Registrar atividades no Zotero",
};

function object(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function validate(node: JsonNode) {
  if (node.type === "object") {
    const names = new Set<string>();
    for (const child of node.children || []) {
      const key = child.children![0].value;
      if (names.has(key)) throw new Error("Ambiguous settings");
      names.add(key);
    }
  }
  node.children?.forEach(validate);
}

export function settings(source: string) {
  const errors: ParseError[] = [];
  const tree = parseTree(source, errors, { allowTrailingComma: true });
  if (!tree || tree.type !== "object" || errors.length)
    throw new Error("Invalid settings");
  validate(tree);
  return getNodeValue(tree);
}

// Remove just the array or object member and one adjacent comma. The generic edit
// helper also removes surrounding comments and can leave a trailing brace.
export function removeMember(source: string, path: (string | number)[]) {
  const node = findNodeAtLocation(parseTree(source)!, path)!;
  const item = node.parent?.type === "property" ? node.parent : node;
  const edits = [{ offset: item.offset, length: item.length, content: "" }];
  const scan = createScanner(source, true);
  scan.setPosition(item.offset + item.length);
  if (scan.scan() === SyntaxKind.CommaToken) {
    edits.push({ offset: scan.getTokenOffset(), length: 1, content: "" });
  } else {
    const siblings = item.parent!.children!;
    const previous = siblings[siblings.indexOf(item) - 1];
    if (previous) {
      scan.setPosition(previous.offset + previous.length);
      if (scan.scan() !== SyntaxKind.CommaToken)
        throw new Error("Invalid delimiter");
      edits.push({ offset: scan.getTokenOffset(), length: 1, content: "" });
    }
  }
  return applyEdits(source, edits);
}

function matcherFor(client: Client, servers = aliases) {
  // MiniMax rejects quantified groups. Its regex search only needs the
  // server prefix; the activity hook still checks the full tool allowlist.
  if (client === "minimax-code")
    return "^mcp__(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero|zotseek|(54yyyu|cookjohn|kujenga)[-_]zotero|(54yyyu|cookjohn|kujenga)[-_]zotero[-_]mcp)__";
  if (client === "antigravity")
    return "^(call_mcp_tool|mcp_" + servers + "_.*)$";
  if (client === "gemini-cli") return "^mcp_" + servers + "_.*$";
  return (client === "grok-build" ? "^" : "^mcp__") + servers + "__.*$";
}

function ruleFor(client: Client, command: string, statusMessage?: string) {
  if (client === "cursor") return { command };
  return {
    matcher: matcherFor(client),
    hooks: [
      {
        type: "command",
        command,
        ...(statusMessage ? { statusMessage } : {}),
        timeout: client === "gemini-cli" ? 3000 : 3,
        ...(client === "gemini-cli" ? { name: "zotracer" } : {}),
        ...(["codex", "claude-code"].includes(client) ? { async: true } : {}),
      },
    ],
  };
}

// MiniMax reads strict JSON and stops loading commands after 64 handlers.
// Validate before installing so an edit cannot displace an unrelated hook.
function checkMiniMax(text: string) {
  const doc = JSON.parse(text);
  if (
    !object(doc.hooks) ||
    ("enabled" in doc && typeof doc.enabled !== "boolean")
  )
    throw new Error("Unsupported MiniMax settings");
  let count = 0;
  for (const groups of Object.values(doc.hooks)) {
    if (!Array.isArray(groups)) throw new Error("Invalid MiniMax event");
    for (const group of groups) {
      if (!Array.isArray(group?.hooks)) throw new Error("Invalid MiniMax hook");
      count += group.hooks.length;
    }
  }
  if (
    count > 64 ||
    encodeURIComponent(text).replace(/%../g, "_").length > 256 * 1024
  )
    throw new Error("MiniMax hook limit exceeded");
}

// A different profile is a switch candidate only when its entire rule
// matches one we generate today. Treat paths as data, never open or execute
// anything from the other profile. In particular, do not adopt an old token.
function otherProfileRule(client: Client, script: string, entry: any) {
  if (client === "deepseek-harness") return false;
  const handler = client === "cursor" ? entry : entry?.hooks?.[0];
  const command = handler?.command;
  if (typeof command !== "string") return false;
  const fields = /^"([^"]+)" "([^"]+)" ([a-z-]+) --managed$/.exec(command);
  if (!fields || fields[3] !== client) return false;
  const [, node, other] = fields;
  const win = /^[A-Za-z]:\\/.test(script);
  const sep = win ? "\\" : "/";
  const absolute = win ? /^[A-Za-z]:\\/ : /^\//;
  if (
    !absolute.test(node) ||
    !absolute.test(other) ||
    !node.endsWith(sep + (win ? "node.exe" : "node")) ||
    !other.endsWith(sep + "zotracer-mcp" + sep + "mcp-activity.cjs") ||
    other.split(sep).length < 4 ||
    other.toLowerCase() === script.toLowerCase() ||
    /[`$%!]/.test(command) ||
    Array.from(command).some((c) => c.charCodeAt(0) < 32)
  )
    return false;
  for (const p of [node, other]) {
    if (
      p.includes(win ? "/" : "\\") ||
      p
        .split(sep)
        .slice(1)
        .some((part) => !part || part === "." || part === "..")
    )
      return false;
  }
  const name = client === "codex" ? handler.statusMessage : undefined;
  if (client === "codex" && !Object.values(codexNames).includes(name))
    return false;
  return same(entry, ruleFor(client, command, name));
}

export function hookConfig(
  client: Client,
  original: string | undefined,
  script: string,
  language = "en",
) {
  const minimax = client === "minimax-code";
  const versioned = client === "cursor" || client === "trae";
  const source = original ?? (minimax ? '{"enabled":true,"hooks":{}}' : "{}");
  if (minimax) checkMiniMax(source);
  const doc = settings(source);
  const group = client === "antigravity" ? "zotracer" : "hooks";
  const event =
    client === "cursor"
      ? "afterMCPExecution"
      : client === "gemini-cli"
        ? "AfterTool"
        : "PostToolUse";
  const rules = doc[group]?.[event] ?? [];
  if (
    (group in doc && !object(doc[group])) ||
    !Array.isArray(rules) ||
    doc[group]?.[event] === null ||
    (versioned && "version" in doc && doc.version !== 1)
  )
    throw new Error("Unsupported settings");
  const suffix = ' "' + script + '" ' + client + " --managed";
  const name =
    client === "codex"
      ? codexNames[language.slice(0, 2).toLowerCase()] || codexNames.en
      : undefined;
  const owned = rules.flatMap((entry: any, i: number) => {
    const command =
      client === "cursor" ? entry?.command : entry?.hooks?.[0]?.command;
    if (typeof command !== "string" || !command.endsWith(suffix)) return [];
    // Never delete a group after a user has added another command or option.
    if (!/^"[^"]+"$/.test(command.slice(0, -suffix.length)))
      throw new Error("Customized command");
    const label = entry?.hooks?.[0]?.statusMessage;
    const legacy =
      !["cursor", "trae", "minimax-code", "workbuddy"].includes(client) &&
      entry.matcher === matcherFor(client, legacyAliases);
    const expected = ruleFor(
      client,
      command,
      name && Object.values(codexNames).includes(label) ? label : undefined,
    );
    if (legacy) expected.matcher = entry.matcher;
    const enabled = entry.hooks?.[0]?.enabled;
    // MiniMax can toggle one handler without changing ownership. Disconnect
    // must still remove that handler, but pairing must never reactivate it.
    if (minimax && typeof enabled === "boolean" && expected.hooks)
      Object.assign(expected.hooks[0], { enabled });
    if (!same(entry, expected)) throw new Error("Customized configuration");
    return [{ i, command, label, legacy, enabled }];
  });
  if (owned.length > 1) throw new Error("Duplicate hooks");
  const current = owned[0];
  const disabled =
    minimax && (doc.enabled !== true || current?.enabled === false);
  const nameUpdate = !!(current && name && current.label !== name);
  const matcherUpdate = !!current?.legacy;
  function updateMatcher(text = source) {
    if (!current) throw new Error("Missing managed hook");
    if (!matcherUpdate) return text;
    const path = [group, event, current.i, "matcher"];
    const next = applyEdits(text, modify(text, path, matcherFor(client), {}));
    settings(next);
    return next;
  }
  function rename() {
    if (!current || !name) throw new Error("Missing Codex hook");
    if (!nameUpdate) return source;
    const path = [group, event, current.i, "hooks", 0, "statusMessage"];
    const next = applyEdits(source, modify(source, path, name, {}));
    settings(next);
    return next;
  }
  const references =
    JSON.stringify([doc.hooks, doc.zotracer]).match(/mcp-activity[.]cjs/gi)
      ?.length ?? 0;
  if (references > 1) throw new Error("Duplicate hooks");
  const otherIndex =
    !current && references === 1 && (!versioned || doc.version === 1)
      ? rules.findIndex((entry: any) => otherProfileRule(client, script, entry))
      : -1;
  const otherProfile = otherIndex >= 0;
  const manual = !current && !otherProfile && references > 0;
  function change(connect: boolean, node: string, switchProfile = false) {
    if (connect && disabled) throw new Error("MiniMax hooks disabled");
    if (manual) throw new Error("Manual configuration");
    if (switchProfile !== otherProfile || (switchProfile && !connect))
      throw new Error("Check the target profile");
    if (!connect && !current) return original;
    const command = '"' + node + '"' + suffix;
    if (connect && current?.command === command)
      return updateMatcher(nameUpdate ? rename() : source);
    const edit = (s: string, keys: (string | number)[], value: unknown) =>
      applyEdits(s, modify(s, keys, value, {}));
    if (switchProfile) {
      // Preserve the existing matcher, language, comments and every other hook.
      const path = [group, event, otherIndex];
      if (client !== "cursor") path.push("hooks", 0);
      const next = edit(source, [...path, "command"], command);
      settings(next);
      if (minimax) checkMiniMax(next);
      return next;
    }
    let next = source;
    if (connect && versioned && !("version" in doc))
      next = edit(next, ["version"], 1);
    const item = connect ? ruleFor(client, command, name) : undefined;
    if (doc[group]?.[event] === undefined)
      next = edit(next, [group, event], [item]);
    else if (!connect) next = removeMember(next, [group, event, current.i]);
    else next = edit(next, [group, event, current?.i ?? -1], item);
    const result = settings(next);
    if (!connect && !result[group][event].length && !/\/\*|\/\//.test(next)) {
      next = edit(next, [group, event], undefined);
      if (!minimax && Object.keys(result[group]).length === 1)
        next = edit(next, [group], undefined);
    }
    if (!original) next = JSON.stringify(settings(next), null, 2) + "\n";
    if (minimax) checkMiniMax(next);
    return next;
  }
  return {
    manual,
    otherProfile,
    disabled,
    installed: !!current,
    command: current?.command,
    change,
    nameUpdate,
    rename,
    matcherUpdate,
    updateMatcher,
  };
}

// Compare parsed values independently of key order and indentation.
export function same(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  // TOML dates have no enumerable fields.
  if (
    Object.prototype.toString.call(a) === "[object Date]" ||
    Object.prototype.toString.call(b) === "[object Date]"
  )
    return (
      Object.prototype.toString.call(a) === Object.prototype.toString.call(b) &&
      a.toISOString() === b.toISOString()
    );
  return !!(
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(b).every((k) => Object.hasOwn(a, k) && same(a[k], b[k]))
  );
}

// Cordis home patches are YAML sequences. Keep existing bytes, comments and
// custom tags intact. Only append or remove our own standalone insert.
export function deepSeekPatch(
  original: string | undefined,
  configPath: string,
) {
  const source = original ?? "";
  const doc = parseDocument(source, { schema: "failsafe" });
  const items = isSeq(doc.contents) ? doc.contents : null;
  if (
    doc.errors.length ||
    (doc.contents && !items) ||
    /^(?:\.\.\.|---)\s*$/m.test(source)
  )
    throw new Error("Unsupported patch");
  const row = {
    insert: [{ id: "zotracer-mcp", name: dshPackage, config: { configPath } }],
  };
  const block =
    "- insert:\n    - id: zotracer-mcp\n      name: '" +
    dshPackage +
    "'\n      config:\n        configPath: " +
    JSON.stringify(configPath) +
    "\n";
  const matching =
    items?.items.filter((item: any) => same(item?.toJSON(), row)) ?? [];
  if (matching.length > 1 || (matching.length && !source.includes(block)))
    throw new Error("Edited patch");
  const installed = matching.length === 1;
  const manual =
    !installed &&
    (source.includes(dshPackage) || source.includes("zotracer-mcp"));
  if (items?.flow && items.items.length) throw new Error("Flow patch");
  function change(connect: boolean) {
    if (manual) throw new Error("Manual bridge");
    if (connect === installed) return original;
    if (!connect) return source.replace(block, "") || undefined;
    const base = items?.flow ? source.replace("[]", "") : source;
    const next = base + (base && !base.endsWith("\n") ? "\n" : "") + block;
    const check = parseDocument(next, { schema: "failsafe" });
    if (
      check.errors.length ||
      !isSeq(check.contents) ||
      check.contents.items.length !== (items?.items.length ?? 0) + 1
    )
      throw new Error("Invalid patch");
    return next;
  }
  return { installed, manual, change };
}
