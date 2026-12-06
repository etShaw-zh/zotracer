const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const modulePath = "../addon/content/dashboard-insights.js";
const api = fs.existsSync(require("node:path").resolve(__dirname, modulePath))
  ? require(modulePath)
  : {};
const evidence = [
  {
    id: "e1",
    title: "Paper",
    text: "A personal fragment",
    date: "2026-01-01",
    tags: ["research"],
    secret: "never send",
    fullText: "private",
  },
];
test("payload whitelists evidence and keeps exact bounded serialized preview", () => {
  assert.equal(typeof api.buildPayload, "function");
  const p = api.buildPayload(evidence, { language: "en-US" });
  assert.deepEqual(JSON.parse(p.serialized), { records: p.records });
  assert.equal(p.count, 1);
  assert.equal(p.serialized.includes("private"), false);
  assert.deepEqual(Object.keys(p.records[0]), [
    "id",
    "title",
    "text",
    "date",
    "tags",
  ]);
  const bounded = api.buildPayload(
    [{ ...evidence[0], text: "中".repeat(20000) }],
    { maxChars: 300 },
  );
  assert.ok(Buffer.byteLength(bounded.serialized) <= 300);
  assert.equal(bounded.truncated, true);
  assert.throws(() => api.buildPayload([{ text: "missing id" }]), /evidence/i);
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
    "https://example.org/other",
    "file:///v1",
  ])
    assert.throws(() => api.validateEndpoint(url));
});
test("response accepts structured fenced JSON and rejects fabricated references", () => {
  const valid = {
    insights: [
      { title: "Connection", text: "Shared idea", evidenceIds: ["e1", "e1"] },
    ],
  };
  assert.deepEqual(
    api.parseResponse("```json\n" + JSON.stringify(valid) + "\n```", evidence),
    [{ title: "Connection", text: "Shared idea", evidenceIds: ["e1"] }],
  );
  for (const bad of [
    { insights: [{ title: "x", text: "y", evidenceIds: ["unknown"] }] },
    { insights: [] },
    { insights: [{ title: "x", text: "y", evidenceIds: [] }] },
  ])
    assert.throws(() => api.parseResponse(JSON.stringify(bad), evidence));
});
test("explicit generation sends exactly preview and sanitizes transport errors", async () => {
  const payload = api.buildPayload(evidence);
  let sent;
  const result = await api.generate({
    request: async (...args) => {
      sent = args;
      return {
        status: 200,
        response: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  insights: [{ title: "x", text: "y", evidenceIds: ["e1"] }],
                }),
              },
            },
          ],
        },
      };
    },
    endpoint: "https://example.org/v1",
    model: "test-model",
    apiKey: "secret-key",
    payload,
    language: "en-US",
  });
  assert.equal(result.length, 1);
  assert.equal(sent[0], "POST");
  assert.equal(sent[2].timeout, 45000);
  assert.equal(JSON.parse(sent[2].body).temperature, undefined);
  assert.equal(sent[2].logBodyLength, 0);
  assert.equal(sent[2].debug, false);
  assert.equal(sent[2].errorDelayMax, 0);
  assert.equal(
    JSON.parse(sent[2].body).messages[1].content,
    payload.serialized,
  );
  assert.equal(sent[2].headers.Authorization, "Bearer secret-key");
  await assert.rejects(
    api.generate({
      request: async () => {
        throw Error("secret-key server body");
      },
      endpoint: "https://example.org/v1",
      model: "m",
      apiKey: "secret-key",
      payload,
    }),
    (err) =>
      !err.message.includes("secret-key") &&
      !err.message.includes("server body"),
  );
  await assert.rejects(
    api.generate({
      request: async () => {
        throw Error("must not run");
      },
      endpoint: "https://example.org/v1",
      model: "m",
      payload: { ...payload, serialized: "{}" },
    }),
    /payload/i,
  );
});
test("UTF-8 budget handles emoji and malformed Unicode without URI failures", () => {
  const p = api.buildPayload(
    [{ ...evidence[0], text: "😀".repeat(500) + "\ud800" }],
    { maxChars: 301 },
  );
  assert.ok(Buffer.byteLength(p.serialized) <= 301);
  assert.equal(p.truncated, true);
});
test("payload reports truncation when metadata is shortened", () => {
  const p = api.buildPayload([{ ...evidence[0], tags: ["x".repeat(100)] }]);
  assert.equal(p.truncated, true);
});

test("preview and sent records preserve explicit shared/title-only provenance", () => {
  const payload = api.buildPayload([
    {
      id: "rss:1",
      title: "Paper title",
      text: "Paper title",
      sourceType: "subscriptions",
      evidenceType: "title-only",
      attribution: "source",
    },
    {
      id: "group:2",
      text: "Group note",
      sourceType: "collaborative",
      evidenceType: "note",
      attribution: "shared-unattributed",
    },
  ]);
  assert.equal(payload.records[0].evidenceType, "title-only");
  assert.equal(payload.records[1].attribution, "shared-unattributed");
  assert.equal(
    JSON.parse(payload.serialized).records[0].sourceType,
    "subscriptions",
  );
});

test("supports configurable batches up to 100 records / 64 KB and scales request timeout", async () => {
  const items = Array.from({ length: 60 }, (_, i) => ({
    id: `e-${i + 1}`,
    title: `Paper ${i + 1}`,
    text: `Fragment text ${i + 1}`,
    date: "2026-01-01",
    tags: ["topic"],
  }));
  const fifty = api.buildPayload(items, { maxRecords: 50 });
  assert.equal(fifty.count, 50);
  assert.equal(fifty.truncated, true);
  assert.equal(fifty.bytes, Buffer.byteLength(fifty.serialized));

  const large = api.buildPayload([
    { id: "e-big", title: "Big", text: "a".repeat(20000), date: "2026-01-01" },
  ]);
  assert.equal(large.count, 1);
  assert.ok(large.bytes > 16000 && large.bytes <= 64000);

  let sentTimeout = 0;
  await api.generate({
    request: async (_method, _url, opts) => {
      sentTimeout = opts.timeout;
      return {
        status: 200,
        response: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  insights: [
                    {
                      title: "Summary",
                      text: "Across 50 records",
                      evidenceIds: ["e-1"],
                    },
                  ],
                }),
              },
            },
          ],
        },
      };
    },
    endpoint: "https://example.org/v1",
    model: "test-model",
    payload: fifty,
    language: "en-US",
  });
  assert.equal(sentTimeout, 90000);
});
