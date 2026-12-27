const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { agentPrompt } = require("../src/dashboard/agent-prompts.mjs");
const { agentPrompts } = require("../site/scripts/guide.mjs");
const { loadTS } = require("./helpers/sqlite.cjs");

test("offline setup prompts match the website for every supported agent", () => {
  const guide = fs.readFileSync("doc/mcp.md", "utf8");
  const { MCP_CLIENTS } = loadTS("src/modules/db/mcp.ts");
  for (const [lang, locales] of [
    ["zh", ["zh", "zh-CN", "zh-Hant", "ZH_tw"]],
    ["en", ["en", "en-US", "de-DE", "ja-JP", undefined]],
  ]) {
    const expected = new Map(
      agentPrompts(guide, lang).map(({ id, text }) => [id, text]),
    );
    for (const client of MCP_CLIENTS) {
      if (client === "proxy") continue;
      assert.ok(expected.has(client), client);
      for (const locale of locales)
        assert.equal(agentPrompt(client, locale), expected.get(client));
    }
  }
});

test("dashboard builds refresh changed instructions without restarting a watch loop", (t) => {
  const { syncAgentPrompts } = require("../scripts/build-dashboard.mjs");
  const root = fs.mkdtempSync(join(tmpdir(), "zt-prompts-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(join(root, "doc"));
  fs.mkdirSync(join(root, "src/dashboard"), { recursive: true });
  const guide = join(root, "doc/mcp.md");
  const data = join(root, "src/dashboard/agent-prompts.json");
  const source =
    "### Codex\n\n```text en\nHello\n```\n\n```text zh\n你好\n```\n";
  fs.writeFileSync(guide, source);
  syncAgentPrompts(root);
  fs.utimesSync(data, 1, 1);
  syncAgentPrompts(root);
  assert.equal(fs.statSync(data).mtimeMs, 1000);
  fs.writeFileSync(guide, source.replace("Hello", "Welcome"));
  syncAgentPrompts(root);
  assert.deepEqual(JSON.parse(fs.readFileSync(data, "utf8")), {
    en: { codex: "Welcome" },
    zh: { codex: "你好" },
  });
});

test("generic transports and unknown clients have no setup prompt", () => {
  for (const id of [
    "proxy",
    "local-api",
    "unknown",
    "__proto__",
    "toString",
    null,
  ])
    assert.equal(agentPrompt(id, "en"), "");
});
