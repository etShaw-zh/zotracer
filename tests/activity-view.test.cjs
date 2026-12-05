const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
test("timeline and export grouping distinguish articles across libraries", () => {
  const context = { window: { addEventListener() {} }, console };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync("addon/content/activityLog.js", "utf8") +
      "\nglobalThis.view=ZoTracerActivityLog;",
    context,
  );
  assert.notEqual(
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", libraryId: 1 }),
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", libraryId: 2 }),
  );
  assert.notEqual(
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", articleId: 10 }),
    context.view.articleGroupKey({ articleKey: "SAMEKEY1", articleId: 20 }),
  );
});

test("each effective operation counts once even when it contains body and comment", () => {
  const context = { window: { addEventListener() {} }, console };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync("addon/content/activityLog.js", "utf8") +
      "\nglobalThis.view=ZoTracerActivityLog;",
    context,
  );
  assert.equal(
    context.view.getActivityCount({
      activityType: "modify_note",
      noteText: "body",
    }),
    1,
  );
  assert.equal(
    context.view.getActivityCount({
      activityType: "modify_annotation",
      annotationText: "quote",
      annotationComment: "comment",
    }),
    1,
  );
  assert.match(
    context.view.formatActivityDescription({
      activityType: "modify_note",
      itemType: "note",
      noteText: "<p>Changed content</p>",
    }),
    /Changed content/,
  );
});
