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
const aliases = "(zotero|zotero[-_]mcp|beaver|beaver[-_]zotero)";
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

export { settings as parseClientSettings };
function settings(source: string) {
  const errors: ParseError[] = [];
  const tree = parseTree(source, errors, { allowTrailingComma: true });
  if (!tree || tree.type !== "object" || errors.length)
    throw new Error("Invalid settings");
  validate(tree);
  return getNodeValue(tree);
}

// Remove just the array member and one adjacent comma. The generic edit
// helper also removes surrounding comments and can leave a trailing brace.
function removeRule(source: string, path: (string | number)[]) {
  const item = findNodeAtLocation(parseTree(source)!, path)!;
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

function ruleFor(client: Client, command: string, statusMessage?: string) {
  if (client === "cursor") return { command };
  const matcher =
    client === "antigravity"
      ? "^(call_mcp_tool|mcp_" + aliases + "_.*)$"
      : client === "gemini-cli"
        ? "^mcp_" + aliases + "_.*$"
        : (client === "grok-build" ? "^" : "^mcp__") + aliases + "__.*$";
  return {
    matcher,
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

export function hookConfig(
  client: Client,
  original: string | undefined,
  script: string,
  language = "en",
) {
  const source = original ?? "{}";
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
    (client === "cursor" && "version" in doc && doc.version !== 1)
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
    const label = entry?.hooks?.[0]?.statusMessage;
    const expected = ruleFor(
      client,
      command,
      name && Object.values(codexNames).includes(label) ? label : undefined,
    );
    if (!same(entry, expected)) throw new Error("Customized configuration");
    return [{ i, command, label }];
  });
  if (owned.length > 1) throw new Error("Duplicate hooks");
  const current = owned[0];
  const nameUpdate = !!(current && name && current.label !== name);
  function rename() {
    if (!current || !name) throw new Error("Missing Codex hook");
    if (!nameUpdate) return source;
    const path = [group, event, current.i, "hooks", 0, "statusMessage"];
    const next = applyEdits(source, modify(source, path, name, {}));
    settings(next);
    return next;
  }
  const manual =
    !current && JSON.stringify(doc[group] ?? {}).includes("mcp-activity.cjs");
  function change(connect: boolean, node: string) {
    if (manual) throw new Error("Manual configuration");
    if (!connect && !current) return original;
    const command = '"' + node + '"' + suffix;
    if (connect && current?.command === command)
      return nameUpdate ? rename() : original;
    const edit = (s: string, keys: (string | number)[], value: unknown) =>
      applyEdits(s, modify(s, keys, value, {}));
    let next = source;
    if (connect && client === "cursor" && !("version" in doc))
      next = edit(next, ["version"], 1);
    const item = connect ? ruleFor(client, command, name) : undefined;
    if (doc[group]?.[event] === undefined)
      next = edit(next, [group, event], [item]);
    else if (!connect) next = removeRule(next, [group, event, current.i]);
    else next = edit(next, [group, event, current?.i ?? -1], item);
    const result = settings(next);
    if (!connect && !result[group][event].length && !/\/\*|\/\//.test(next)) {
      next = edit(next, [group, event], undefined);
      if (Object.keys(result[group]).length === 1)
        next = edit(next, [group], undefined);
    }
    if (!original) return JSON.stringify(settings(next), null, 2) + "\n";
    return next;
  }
  return {
    manual,
    installed: !!current,
    command: current?.command,
    change,
    nameUpdate,
    rename,
  };
}

// Compare parsed values independently of key order and indentation.
function same(a: any, b: any): boolean {
  if (a === b) return true;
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
