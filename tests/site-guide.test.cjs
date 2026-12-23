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
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of [
      ...legacy,
      "dashboard",
      "navigation",
      "overview",
      "activity",
      "rankings",
      "milestones",
      "reports",
      "connectors",
      "skills",
      "radar",
      "radar-profile",
      "radar-settings",
      "journal-radar",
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
    for (const [, id] of nav.matchAll(/href="#([^"]+)"/g))
      assert.ok(ids.includes(id));
  });

  test(
    name + " connects feed setup with screening and explains manual recovery",
    () => {
      const { renderGuideBody } = require("../site/scripts/guide.mjs");
      const { body } = renderGuideBody(readFileSync("doc/" + name, "utf8"));
      const radar = body.split('id="radar"')[1].split('id="journal-radar"')[0];
      const journal = body
        .split('id="journal-radar"')[1]
        .split('id="reports"')[0];
      const zh = name === "guide-zhCN.md";
      assert.ok(radar.includes(zh ? "查找期刊" : "Find journals"));
      for (const label of zh
        ? [
            "订阅到 Zotero",
            "目录未收录",
            "推荐到社区",
            "在 Zotero 查看",
            "文件 → 新建订阅 → 从网址",
            "重试更新",
            "推荐设置",
          ]
        : [
            "Subscribe in Zotero",
            "Not in catalog",
            "Suggest to the community",
            "View in Zotero",
            "File → New Feed → From URL",
            "Retry update",
            "Schedule",
          ]) {
        assert.ok(journal.includes(label), label);
      }
    },
  );
}

test("published docs link to the community resources page and contribution workflow", () => {
  const checks = {
    "README.md": [
      "https://zotracer.xiaojianjun.cn/resources.html",
      "registry/CONTRIBUTING.md",
    ],
    "README-zhCN.md": [
      "https://zotracer.xiaojianjun.cn/resources-zh.html",
      "registry/CONTRIBUTING.md",
    ],
    "CONTRIBUTING.md": [
      "community resources page",
      "registry-journal-request.yml",
      "registry-journal.yml",
      "registry-problem.yml",
      "registry-tool.yml",
      "registry/CONTRIBUTING.md",
      "no development environment",
    ],
    "doc/guide.md": [
      "community resources page",
      "https://zotracer.xiaojianjun.cn/resources.html",
      "registry/CONTRIBUTING.md",
    ],
    "doc/guide-zhCN.md": [
      "官网社区资源页",
      "https://zotracer.xiaojianjun.cn/resources-zh.html",
      "registry/CONTRIBUTING.md",
    ],
    "registry/CONTRIBUTING.md": [
      "任务、认领与回复",
      "needs-source",
      "needs-triage",
      "good first issue",
      "no-code",
      "认领",
      "交接",
      "community/tasks.json",
      "registry-journal-request.yml",
    ],
  };
  for (const [file, needles] of Object.entries(checks)) {
    const source = readFileSync(file, "utf8");
    for (const needle of needles)
      assert.ok(source.includes(needle), file + " missing " + needle);
  }
  const template = readFileSync("site/resources.html", "utf8");
  for (const form of [
    "registry-journal-request.yml",
    "registry-journal.yml",
    "registry-problem.yml",
    "registry-tool.yml",
  ])
    assert.ok(template.includes(form), form);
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
