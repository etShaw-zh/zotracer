const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
function make() {
  return new (loadTS("src/modules/diagnostics.ts").DiagnosticLog)();
}
test("diagnostics retain only known technical events and numeric error codes", () => {
  const log = make();
  log.record("storage.ready", {
    schemaVersion: 3,
    apiKey: "sk-secret",
    path: "/Users/private",
    title: "private paper",
  });
  log.record("update.failed", { code: -3, message: "Bearer secret-key" });
  log.record("private paper", { code: 4 });
  log.record("dashboard.load", {
    code: "sk-secret",
    arbitrary: { token: "private" },
  });
  const snapshot = log.snapshot();
  const text = JSON.stringify(snapshot);
  assert.equal(snapshot.length, 3);
  assert.ok(text.includes("storage.ready"));
  assert.ok(text.includes("-3"));
  for (const secret of [
    "private",
    "sk-secret",
    "Bearer",
    "/Users",
    "apiKey",
    "title",
  ])
    assert.ok(!text.includes(secret));
});
test("diagnostic fragments are bounded, chronological, and isolated from callers", () => {
  const log = make();
  for (let i = 0; i < 120; i++) log.record("update.downloading", { code: i });
  assert.equal(log.snapshot().length, 20);
  const snapshot = log.snapshot();
  assert.equal(snapshot[0].code, 100);
  assert.equal(snapshot.at(-1).code, 119);
  snapshot[0].event = "private";
  snapshot.length = 0;
  assert.equal(log.snapshot().length, 20);
  assert.equal(log.snapshot()[0].event, "update.downloading");
});
