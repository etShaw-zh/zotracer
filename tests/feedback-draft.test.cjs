const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let draftBody, issueURL;
before(async () => {
  ({ draftBody, issueURL } = await import("../src/dashboard/feedback.mjs"));
});
test("feedback renders each structured form as its GitHub template without losing the third answer", () => {
  for (const [kind, sections] of [
    ["bug", ["What happened", "Steps to reproduce", "Expected behavior"]],
    ["feature", ["Use case", "Proposed behavior", "Additional information"]],
    [
      "migration",
      [
        "Source and previous version",
        "Migration steps and failure stage",
        "Expected and actual result",
      ],
    ],
  ]) {
    const values = ["Title & 中文", "1. Step\n2. Second", "A\n\nB"];
    const body = draftBody(kind, null, values);
    const parts = body.split(/^## /m).slice(1);
    assert.equal(parts.length, 3);
    for (const [index, heading] of sections.entries()) {
      assert.ok(parts[index].startsWith(heading));
      assert.ok(parts[index].includes(values[index]));
    }
    assert.doesNotMatch(body, /Diagnostics|诊断信息|null/);
    assert.equal(
      new URL(issueURL(kind, "test", body)).searchParams.get("body"),
      body,
    );
  }
});
test("feedback includes diagnostics only once and honors removal, even if text contains Markdown", () => {
  const fields = ["## User heading\n\n**bold**", "", ""];
  const generated = draftBody("feature", "Schema: 42", fields);
  assert.match(generated, /## User heading\n\n\*\*bold\*\*/);
  assert.equal(generated.split("Schema: 42").length, 2);
  assert.ok(!generated.includes("Additional information"));
  assert.doesNotMatch(draftBody("bug", "", fields), /## Diagnostics/);
});
