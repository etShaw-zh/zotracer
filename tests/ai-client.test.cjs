const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let modelsURL, listModels, usageOf, createTrackedRequest;
before(async () => {
  ({ modelsURL, listModels, usageOf, createTrackedRequest } = await import(
    "../src/dashboard/ai-client.mjs"
  ));
});
test("model URLs preserve compatible provider prefixes and validate destinations", () => {
  for (const prefix of [
    "https://api.deepseek.com",
    "https://api.openai.com/v1",
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "https://api.moonshot.cn/v1",
    "https://api.minimax.cn/v1",
    "https://open.bigmodel.cn/api/paas/v4",
    "https://tokenhub.tencentmaas.com/v1",
    "https://generativelanguage.googleapis.com/v1beta/openai",
  ])
    assert.equal(modelsURL(prefix + "/chat/completions"), prefix + "/models");
  assert.equal(
    modelsURL("http://localhost:11434/v1"),
    "http://localhost:11434/v1/models",
  );
  for (const url of [
    "http://example.com/v1",
    "https://u:p@example.com/v1",
    "https://example.com/v1?q=secret",
    "https://example.com/models",
  ])
    assert.throws(() => modelsURL(url));
});
test("models are explicit bounded sorted unique IDs and transport does not log credentials", async () => {
  let calls = 0;
  const ids = await listModels({
    endpoint: "https://example.com/v1",
    apiKey: "secret",
    request: async (method, url, options) => {
      calls++;
      assert.equal(method, "GET");
      assert.equal(url, "https://example.com/v1/models");
      assert.deepEqual(options, {
        headers: { Authorization: "Bearer secret" },
        responseType: "json",
        timeout: 15000,
        errorDelayMax: 0,
        debug: false,
        logBodyLength: 0,
      });
      return {
        status: 200,
        response: {
          data: [
            { id: "z" },
            { id: "a" },
            { id: "z" },
            { id: "" },
            { id: "x".repeat(201) },
            {},
          ],
        },
      };
    },
  });
  assert.deepEqual(ids, ["a", "z"]);
  assert.equal(calls, 1);
  await assert.rejects(
    listModels({
      endpoint: "https://example.com/v1",
      apiKey: "x\r\ny",
      request: async () => {
        throw Error("must not dispatch");
      },
    }),
    /configuration/,
  );
});
test("empty malformed and transport failures return sanitized errors", async () => {
  for (const response of [{ data: [] }, { models: [{ name: "gemini" }] }, null])
    await assert.rejects(
      listModels({
        endpoint: "https://example.com/v1",
        request: async () => ({ status: 200, response }),
      }),
      /models/i,
    );
  await assert.rejects(
    listModels({
      endpoint: "https://example.com/v1",
      request: async () => {
        throw Error("secret");
      },
    }),
    (error) => !error.message.includes("secret"),
  );
});
test("usage preserves zero and unknown fields without estimating totals", () => {
  assert.deepEqual(
    usageOf({
      usage: { prompt_tokens: 0, completion_tokens: 3, total_tokens: 3 },
    }),
    { input: 0, output: 3, total: 3 },
  );
  assert.deepEqual(usageOf({ usage: { input_tokens: 4, output_tokens: 2 } }), {
    input: 4,
    output: 2,
    total: null,
  });
  for (const invalid of [-1, 1.5, "3", Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.deepEqual(usageOf({ usage: { prompt_tokens: invalid } }), {
      input: null,
      output: null,
      total: null,
    });
});
test("tracking snapshots whitelisted identity and records before dispatch and after response", async () => {
  const events = [];
  const identity = {
    provider: "openai",
    endpoint: "https://example.com/v1/chat/completions",
    model: "a",
    kind: "generation",
    apiKey: "secret",
  };
  const response = {
    status: 200,
    response: { choices: [], usage: { prompt_tokens: 0 } },
  };
  const request = createTrackedRequest(
    async () => {
      assert.equal(events.length, 1);
      return response;
    },
    async (event) => events.push(event),
    identity,
  );
  identity.model = "changed";
  assert.equal(await request("POST", "url", {}), response);
  assert.equal(events.length, 2);
  assert.equal(events[0].model, "a");
  assert.equal(events[1].success, true);
  assert.equal(events[1].usage.input, 0);
  assert.ok(!JSON.stringify(events).includes("secret"));
});
test("failed HTTP and thrown requests record reported usage without raw error content", async () => {
  for (const throws of [false, true]) {
    const events = [];
    const response = { status: 429, response: { usage: { total_tokens: 2 } } };
    const request = createTrackedRequest(
      async () => {
        if (throws) throw Object.assign(Error("secret"), { xmlhttp: response });
        return response;
      },
      (e) => events.push(e),
      { kind: "models" },
    );
    if (throws)
      await assert.rejects(request("GET", "url", {}), /request failed/i);
    else await request("GET", "url", {});
    assert.equal(events[1].success, false);
    assert.equal(events[1].usage.total, 2);
    assert.ok(!JSON.stringify(events).includes("secret"));
  }
});
test("failed start accounting prevents dispatch and failed finish accounting is explicit", async () => {
  let dispatched = false;
  await assert.rejects(
    createTrackedRequest(
      async () => {
        dispatched = true;
      },
      () => {
        throw Error("secret");
      },
      {},
    )("POST", "url", {}),
    /accounting/i,
  );
  assert.equal(dispatched, false);
  await assert.rejects(
    createTrackedRequest(
      async () => ({ status: 200 }),
      (e) => {
        if (e.phase === "finish") throw Error("secret");
      },
      {},
    )("POST", "url", {}),
    /accounting/i,
  );
});

test("HTTP usage is recorded even when the radar parser rejects the content", async () => {
  const { loadTS } = require("./helpers/sqlite.cjs");
  const { runRadarAI } = loadTS("src/modules/radarAI.ts");
  const events = [];
  const request = createTrackedRequest(
    async () => ({
      status: 200,
      response: {
        usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
        choices: [{ message: { content: "not JSON" } }],
      },
    }),
    async (e) => events.push(e),
    {
      provider: "custom",
      endpoint: "https://example.test/v1/chat/completions",
      model: "m",
      kind: "generation",
    },
  );
  const { response } = await request(
    "POST",
    "https://example.test/v1/chat/completions",
    {},
  );
  await assert.rejects(
    runRadarAI(
      {
        candidates: [
          {
            paper: { title: "Paper", journal: "", abstract: "" },
            references: [],
          },
        ],
        profile: { core: [], recent: [], emerging: [] },
        pinned: [],
        muted: [],
        locale: "en",
        limit: 5,
        aiLimit: 30,
      },
      async () => response.choices[0].message.content,
    ),
    /Invalid radar response/,
  );
  assert.equal(events.length, 2);
  assert.equal(events[1].success, true);
  assert.deepEqual(events[1].usage, { input: 10, output: 3, total: 13 });
});

test("request accounting preserves only safe status codes for title diagnostics", async () => {
  const request = createTrackedRequest(
    async () => {
      throw {
        status: 429,
        message: "private-key and provider payload",
        xmlhttp: { response: { private: "body" } },
      };
    },
    async () => {},
    {
      provider: "custom",
      endpoint: "https://example.test/v1/chat/completions",
      model: "m",
      kind: "generation",
    },
  );
  await assert.rejects(
    request("POST", "https://example.test/v1/chat/completions", {}),
    (error) =>
      error.status === 429 &&
      !/private-key|provider payload/.test(error.message),
  );
});
