const { test } = require("node:test");
const assert = require("node:assert/strict");
const { researchSkill } = require("../scripts/build-research.mjs");
const { instructions, tools } = require("../components/mcp.json");

test("MCP guidance works without the optional skill and respects access boundaries", () => {
  assert.match(instructions, /zotracer-research.{0,30}optional/i);
  assert.match(instructions, /do not install/i);
  assert.match(instructions, /supplied material/i);
  assert.match(instructions, /user and workspace preferences/i);
  assert.match(instructions, /one service per lookup/i);
  assert.match(instructions, /draft.*ask.*recent items/i);
  assert.match(instructions, /explicit approval.*destination/i);
  assert.match(instructions, /bypass.*direct/i);
  assert.match(instructions, /never retry/i);
  for (const [name, definition] of Object.entries(tools)) {
    if (name.startsWith("save_"))
      assert.match(definition.description, /approval/i, name);
  }
});

test("tool descriptions distinguish additions, reading, PDF text and annotations", () => {
  assert.match(tools.search_papers.description, /dateAdded.*limit=1/);
  assert.match(tools.get_recent_reading.description, /opened by the user/i);
  assert.match(tools.read_pdf.description, /character.*nextOffset/i);
  assert.match(tools.read_pdf.description, /coordinates/i);
  assert.match(tools.get_annotations.description, /read-only/i);
  assert.match(tools.save_note.description, /PDF highlight/i);
});

test("PDF and context descriptions identify selection, scope and reuse", () => {
  assert.match(tools.read_pdf.description, /attachmentKey.*first PDF/i);
  assert.match(
    tools.get_research_activity.description,
    /visible personal library/i,
  );
  assert.match(
    tools.get_research_context.description,
    /reuse.*profile.*reading/i,
  );
});

test("activity guidance distinguishes visible papers from confirmed annotation counts", () => {
  const { description } = tools.get_research_activity;
  assert.match(description, /paperCount.*up to three/i);
  assert.match(description, /service.*tool.*createdCount.*annotation/i);
  assert.match(description, /auxiliary.*research (?:events|activity)/i);
  assert.doesNotMatch(description, /does not record activity/i);
});

test("skill examples select only the requested slice of the library or history", async () => {
  const { files } = await researchSkill();
  const examples = {};
  for (const [, name, args] of files[0].text.matchAll(
    /`(\w+)\((\{[^{}]*\})\)`/g,
  )) {
    examples[name] = JSON.parse(args);
  }
  assert.deepEqual(examples.search_papers, { limit: 1 });
  assert.deepEqual(examples.get_recent_reading, { limit: 1 });
  assert.deepEqual(examples.get_research_activity, { actor: "ai", days: 1 });
  assert.deepEqual(examples.get_research_profile, {});
  assert.match(files[0].text, /list_items.*dateAdded.*desc/);
});

test("collection browsing needs no query and ambiguous PDF targets need clarification", async () => {
  const { files } = await researchSkill();
  const guide = files[0].text;
  assert.match(guide, /list_items.*`collection`/);
  assert.match(
    guide,
    /search_by_metadata.*至少.*title_query.*author_query.*publication_query/,
  );
  assert.match(guide, /只传 `collections_filter`.*无效/);
  assert.match(guide, /不明确.*先问.*attachmentKey/);
});

test("skill distinguishes a missing tool from a denied operation", async () => {
  const { files } = await researchSkill();
  const guide = files[0].text;
  assert.match(guide, /同一查询只走一个服务/);
  assert.match(guide, /先在对话中给出简短草稿/);
  assert.match(guide, /不为找保存位置先查库/);
  assert.match(guide, /权限不足.*不绕过授权直连/);
  assert.match(guide, /配对验证.*不.*直连/);
});

test("annotation guidance covers locating, approving and reconciling one batch", async () => {
  const { files } = await researchSkill();
  const guide = files[0].text;
  assert.match(guide, /find_annotations.*read_attachment/s);
  assert.match(guide, /include_annotation_locations.*true/);
  assert.match(guide, /截断.*补读/);
  assert.match(guide, /颜色.*省略/);
  assert.match(guide, /授权.*create_highlight_annotations/);
  assert.match(guide, /total_created.*total_failed.*不自动重试/);
});
