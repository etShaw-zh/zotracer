const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let api;
before(async () => {
  api = await import("../src/dashboard/insights.mjs");
});
test("the retired manual insights module can no longer send research fragments", () => {
  assert.equal(api.default.validateEndpoint, api.validateEndpoint);
  for (const name of ["buildPayload", "parseResponse", "generate"]) {
    assert.equal(api.default[name], undefined);
    assert.equal(api[name], undefined);
  }
});
test("endpoint permits HTTPS and loopback HTTP only with explicit completion path", () => {
  assert.equal(
    api.validateEndpoint("https://example.org/v1"),
    "https://example.org/v1/chat/completions",
  );
  assert.equal(
    api.validateEndpoint("http://localhost:1234/v1/"),
    "http://localhost:1234/v1/chat/completions",
  );
  assert.equal(
    api.validateEndpoint("http://[::1]:1234/chat/completions"),
    "http://[::1]:1234/chat/completions",
  );
  for (const url of [
    "http://remote.org/v1",
    "https://u:p@example.org/v1",
    "https://example.org/v1?q=secret",
    "https://example.org/v1#secret",
    "http://localhost.example.org/v1",
    "https://example.org/other",
    "file:///v1",
  ])
    assert.throws(() => api.validateEndpoint(url));
});
