const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");

const aliases = {
  "guide.md": [
    "install-and-open-the-dashboard",
    "find-a-highlight",
    "explore-your-reading-history",
    "generate-a-daily-digest",
    "view-and-share-recaps",
    "data-and-privacy",
  ],
  "guide-zhCN.md": [
    "安装并打开面板",
    "找回一条批注",
    "查看阅读记录",
    "生成文献日报",
    "回顾与分享",
    "数据与隐私",
  ],
};

for (const [name, legacy] of Object.entries(aliases)) {
  test(name + " keeps published links and every dashboard destination", () => {
    const source = readFileSync("doc/" + name, "utf8");
    // README links also use GitHub's heading slugs in the raw Markdown files.
    assert.doesNotMatch(source, /^#{2,3} .*<!--/m);
    const { renderGuideBody } = require("../site/scripts/guide.mjs");
    const { body, nav } = renderGuideBody(source);
    assert.equal(body.split("<!-- agent-prompts -->").length, 2);
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    const { shots } = require("../site/content/media.json");
    for (const [key, shot] of Object.entries(shots)) {
      assert.ok(
        ids.includes(shot.chapter),
        name + " missing chapter for " + key,
      );
    }
    for (const id of [
      ...legacy,
      "dashboard",
      "navigation",
      "overview",
      "activity",
      "rankings",
      "milestones",
      "reports",
      "share",
      "feedback",
      "connectors",
      "builtin-mcp",
      "agent-setup",
      "skills",
      "skills-try",
      "skills-manage",
      "radar",
      "radar-profile",
      "radar-settings",
      "settings",
      "settings-general",
      "settings-status",
      "settings-data",
      "settings-ai",
      "settings-advanced",
    ])
      assert.ok(ids.includes(id), name + " missing #" + id);
    assert.match(
      body,
      /https:\/\/github.com\/etShaw-zh\/zotracer\/blob\/main\/doc\/mcp\.md#/,
    );
    assert.doesNotMatch(body, /href="mcp.md|<!-- guide:/);
    assert.match(nav, /href="#activity"/);
    const { zh, fallback } = require("../src/dashboard/l10n.mjs").default;
    const labels = name === "guide-zhCN.md" ? zh : fallback;
    assert.ok(
      nav.includes(`href="#skills">${labels["view-skills-title"]}</a>`),
    );
    for (const [group, page] of [
      ["workspace", "overview"],
      ["workspace", "activity"],
      ["discovery", "profile"],
      ["discovery", "insights"],
      ["tools", "connectors"],
      ["tools", "skills"],
    ]) {
      const path =
        labels["nav-caption-" + group] + " → " + labels["nav-" + page];
      assert.ok(body.toLowerCase().includes(path.toLowerCase()), path);
    }
    const connectors = body.slice(
      body.indexOf('<h2 id="connectors"'),
      body.indexOf('<h2 id="skills"'),
    );
    assert.doesNotMatch(connectors, /\bbeta\b/i);
    for (const [, id] of nav.matchAll(/href="#([^"]+)"/g))
      assert.ok(ids.includes(id));
  });
}

test("language switching and dashboard links share the same chapter IDs", () => {
  const { renderGuideBody } = require("../site/scripts/guide.mjs");
  const { guideURL } = require("../src/dashboard/page-help.mjs");
  const chapters = Object.keys(aliases).map((name) => {
    const { body } = renderGuideBody(readFileSync("doc/" + name, "utf8"));
    return [...body.matchAll(/<h[23] id="([^"]+)"/g)].map((m) => m[1]);
  });
  assert.deepEqual(chapters[0], chapters[1]);
  for (const [view, tabs] of Object.entries({
    overview: [null],
    activity: [null],
    rankings: [null],
    milestones: [null],
    reports: [null],
    connectors: [null],
    skills: [null],
    profile: [null],
    share: [null],
    feedback: [null],
    insights: ["latest", "settings"],
    settings: ["personal", "status", "app", "ai", "developer"],
  })) {
    for (const tab of tabs) {
      const id = new URL(guideURL(view, tab, "en-US")).hash.slice(1);
      assert.ok(
        id !== "dashboard" && chapters[0].includes(id),
        view + "/" + tab,
      );
    }
  }
});

test("each managed client has a separate ready-to-copy prompt in both guides", () => {
  const { loadTS } = require("./helpers/sqlite.cjs");
  const { MCP_CLIENTS } = loadTS("src/modules/db/mcp.ts");
  const { agentPrompts } = require("../site/scripts/guide.mjs");
  const source = readFileSync("doc/mcp.md", "utf8");
  const clients = Array.from(MCP_CLIENTS).filter((id) => id !== "proxy");
  for (const lang of ["zh", "en"]) {
    const prompts = agentPrompts(source, lang);
    assert.deepEqual(
      prompts.map(({ id }) => id),
      clients,
    );
    for (const { id, name, text } of prompts) {
      assert.ok(text.includes(name), id);
      assert.match(text, /ZoTracer/);
      assert.match(text, /list_items/);
      assert.ok(text.endsWith("doc/mcp.md#" + id), id);
      assert.match(text, lang === "zh" ? /查看活动/ : /View activity/);
      assert.match(text, lang === "zh" ? /令牌/ : /token/i);
      assert.doesNotMatch(text, /23119|23124|\/Users\/|\/absolute\/path/);
      const section = source.split("### " + name + "\n")[1].split("\n### ")[0];
      assert.ok(
        section.includes(text),
        id + " must use the same prompt as GitHub",
      );
    }
    const deepseek = prompts.find(({ id }) => id === "deepseek-harness").text;
    assert.match(deepseek, /@deepseek-ai\/dsh-hooks-claude-code/);
    assert.match(deepseek, /@deepseek-ai\/dsh-hook-protocol/);
    assert.doesNotMatch(deepseek, /\d+\.\d+\.\d+-rc/);
  }
});

test("a translated heading may change without changing either ID", () => {
  const { renderGuideBody } = require("../site/scripts/guide.mjs");
  const source =
    "<!-- guide:activity #explore-your-reading-history -->\n\n## A new title\n";
  const { body, nav } = renderGuideBody(source);
  assert.match(body, /id="activity"/);
  assert.match(body, /id="explore-your-reading-history"/);
  assert.match(nav, /href="#activity">A new title<\/a>/);
  assert.throws(() => renderGuideBody(source + source), /duplicate/i);
  assert.throws(() => renderGuideBody("## Missing stable ID"), /chapter/i);
});
