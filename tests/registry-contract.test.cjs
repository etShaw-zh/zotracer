const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");

const kinds = ["connectors", "skills"];
const fixture = (kind) =>
  fs
    .readFileSync(
      path.resolve(__dirname, "../registry/fixtures/tools", kind + ".json"),
      "utf8",
    )
    .trimEnd();

test("S4 tool snapshots and the fixture provider satisfy the TypeScript contract", () => {
  // Compile the actual fixture literals so unexpected fields and mismatched
  // discriminants fail without introducing a runtime schema in the plugin.
  const file = path.resolve(__dirname, "registry-consumer.ts");
  const source = `
    import type { ToolEntry, ToolRegistry, ToolSnapshot } from "../src/modules/registryTypes";
    import { fixtureRegistry } from "./helpers/registry.cjs";
    const connectors = ${fixture("connectors")} satisfies readonly ToolEntry[];
    const skills = ${fixture("skills")} satisfies readonly ToolEntry[];
    const registry: ToolRegistry = fixtureRegistry("previous", "offline");
    const current: Promise<ToolSnapshot> = registry.snapshot("skills");
    const stop: () => void = registry.onChange(() => {});
    const refresh: Promise<void> = registry.refresh("manual");
    // @ts-expect-error refresh cannot transmit local inventory
    registry.refresh("manual", { inventory: [] });
    // @ts-expect-error the unavailable state requires an issue
    const missing: ToolSnapshot = { origin: "none" };
    declare const live: Extract<ToolEntry, { status: "active" }>;
    // @ts-expect-error a generic proxy is not an installation target
    const proxy: ToolEntry = { ...live, agents: ["proxy"] };
    // @ts-expect-error partial availability needs an affected scope
    const partial: ToolEntry = { ...live, status: "degraded", statusReason: "offline" };
    // @ts-expect-error consumers cannot mutate recommended clients
    live.agents.push("codex");
  `;
  const options = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
    allowJs: true,
    checkJs: true,
    resolveJsonModule: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile;
  host.readFile = (name) => (path.resolve(name) === file ? source : read(name));
  const program = ts.createProgram([file], options, host);
  assert.equal(
    ts.formatDiagnostics(ts.getPreEmitDiagnostics(program), host),
    "",
  );
});

test("tool fixtures cover distinct identities, shared repositories and restricted states", () => {
  for (const kind of kinds) {
    const entries = JSON.parse(fixture(kind));
    const [primary, namesake] = entries;
    assert.equal(primary.name, namesake.name);
    assert.notEqual(primary.source, namesake.source);
    assert.deepEqual(primary.agents, ["codex", "claude-code"]);
    assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
    if (kind === "skills") {
      assert.ok(
        entries.some(
          (e) =>
            e.source === primary.source &&
            e.resourcePath !== primary.resourcePath,
        ),
      );
    }
    const restricted = entries.find((e) => e.status === "degraded");
    assert.ok(restricted.affected.length);
    const retired = entries.find((e) => e.status === "deprecated");
    assert.equal(retired.replacementId, primary.id);
    for (const entry of entries) {
      assert.match(
        entry.source,
        /^https:\/\/[\w.-]+\.example\/[\w-]+\/[\w-]+$/,
      );
      if (kind === "skills")
        assert.match(entry.resourcePath, /^skills\/[\w-]+$/);
      if (entry.status === "withdrawn") {
        const keys = ["id", "source", "status", "statusReason"];
        if (kind === "skills") keys.push("resourcePath");
        assert.deepEqual(Object.keys(entry).sort(), keys.sort());
      }
    }
    assert.ok(entries.some((e) => e.status === "withdrawn"));
  }
});

test("a verified empty catalog and a missing snapshot have distinct states", async () => {
  const { fixtureRegistry } = require("./helpers/registry.cjs");
  for (const kind of kinds) {
    const empty = await fixtureRegistry("empty").snapshot(kind);
    assert.deepEqual(empty.entries, []);
    assert.equal(empty.checkedAt, null);
    const absent = await fixtureRegistry("none").snapshot(kind);
    assert.deepEqual(absent, { origin: "none", issue: "unavailable" });
  }
});

test("refresh can fail against old data and later publish new versions to active listeners", async () => {
  const { fixtureRegistry } = require("./helpers/registry.cjs");
  const registry = fixtureRegistry("previous", "offline", "remote");
  const read = () => Promise.all(kinds.map((kind) => registry.snapshot(kind)));
  const calls = [];
  const stop = registry.onChange(() => calls.push("one"));
  registry.onChange(() => calls.push("two"));
  const old = await read();
  assert.deepEqual(calls, []);
  await registry.refresh("enter");
  assert.deepEqual(
    await read(),
    old.map((snapshot) => ({ ...snapshot, issue: "offline" })),
  );
  assert.deepEqual(calls, ["one", "two"]);
  stop();
  await registry.refresh("manual");
  assert.deepEqual(calls, ["one", "two", "two"]);
  const now = await read();
  for (const [i, before] of old.entries()) {
    const after = now[i];
    assert.equal(after.issue, undefined);
    assert.equal(before.entries[0].id, after.entries[0].id);
    assert.notEqual(before.entries[0].version, after.entries[0].version);
    assert.notEqual(before.revision, after.revision);
    assert.equal(after.origin, "remote");
  }
});
