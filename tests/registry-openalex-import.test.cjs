const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const {
  readOpenAlexPages,
} = require("../scripts/registry/import-openalex.mjs");
const {
  compareSources,
} = require("../scripts/registry/openalex-candidates.mjs");

const script = "scripts/registry/import-openalex.mjs";
const sample = "registry/fixtures/candidates/openalex-pages.json";
const pages = JSON.parse(readFileSync(sample, "utf8"));
const query = [
  "--online",
  "--batch",
  "pilot",
  "--subfield",
  "3304",
  "--publisher",
  "P123",
  "--per-page",
  "5",
];
function setup(t, replies = [], apiKey = "test-key") {
  const root = mkdtempSync(join(tmpdir(), "zotracer-openalex-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const requests = [],
    delays = [];
  const directory = join(root, "logs/openalex/pilot");
  const file = join(directory, "000001.json");
  function run(args) {
    return readOpenAlexPages(args, {
      root,
      apiKey,
      wait: async (ms) => delays.push(ms),
      fetch: async (url, options) => {
        requests.push({ url: new URL(url), ...options });
        const reply = replies.shift();
        if (reply instanceof Error) throw reply;
        return reply instanceof global.Response
          ? reply
          : global.Response.json(reply);
      },
    });
  }
  return { run, file, directory, root, requests, delays };
}

test("offline CLI replays a single response and arrays without collection", async (t) => {
  const { run, root, requests } = setup(t);
  const path = join(root, "sample.json");
  writeFileSync(path, JSON.stringify(pages[0]));
  assert.deepEqual(await run(["--input", path]), [pages[0]]);
  assert.deepEqual(await run(["--input", sample]), pages);
  assert.equal(requests.length, 0);
  const stdout = execFileSync(process.execPath, [script, "--input", sample], {
    encoding: "utf8",
  });
  assert.deepEqual(
    JSON.parse(stdout),
    JSON.parse(JSON.stringify(compareSources(pages))),
  );
});

test("collection requires explicit, bounded and scoped arguments", async (t) => {
  const { run, requests } = setup(t);
  for (const args of [
    [],
    query.slice(1),
    ["--online", "--batch", "pilot"],
    [...query, "--input", sample],
    ["--input", sample, "--resume"],
    ["--online", "--publisher", "P123", "--batch", "../out"],
    ["--online", "--subfield", "1,foo", "--batch", "x"],
    ["--online", "--publisher", "I123", "--batch", "x"],
    [...query.slice(0, -1), "101"],
    [...query, "--max-pages", "0"],
    [...query, "--resume"],
  ])
    await assert.rejects(run(args));
  assert.equal(requests.length, 0);
});

test("checkpoints retain topic identifiers and omit unrelated nested fields", async (t) => {
  const topic = {
    id: "https://openalex.org/T123",
    display_name: "Learning Analytics",
    subfield: { id: "3304", extra: "unused" },
    field: { notes: "unused" },
  };
  const source = {
    ...pages[0].results[0],
    topics: [topic],
    topic_share: [topic],
    extra: "unused",
  };
  const { run, file, directory } = setup(t, [
    { meta: { next_cursor: null }, results: [source] },
  ]);
  const batch = await run(query);
  assert.doesNotMatch(readFileSync(file, "utf8"), /unused/);
  assert.deepEqual(await run(["--input", directory]), batch);
  assert.deepEqual(batch[0].results[0].topics, [
    {
      id: topic.id,
      display_name: topic.display_name,
      subfield: { id: "3304" },
    },
  ]);
});

test("429 and 5xx back off, then resume the exact page after an interrupted run", async (t) => {
  const replies = [
    new global.Response(null, { status: 429, headers: { "retry-after": "3" } }),
    new global.Response(null, { status: 503 }),
    { ...pages[0], meta: { ...pages[0].meta, notice: "private notice" } },
    new Error("simulated failure containing test-key"),
    pages[1],
  ];
  const { run, requests, delays, file, directory } = setup(t, replies);
  await assert.rejects(
    run([...query, "--max-pages", "2"]),
    (e) => !e.message.includes("test-key") && /request/i.test(e.message),
  );
  assert.deepEqual(delays, [3000, 2000]);
  assert.equal(requests.length, 4);
  const first = requests[0];
  assert.equal(
    first.url.origin + first.url.pathname,
    "https://api.openalex.org/sources",
  );
  assert.equal(
    first.url.searchParams.get("filter"),
    "type:journal,topics.subfield.id:3304,host_organization_lineage:P123",
  );
  assert.equal(first.url.searchParams.get("per_page"), "5");
  assert.equal(first.url.searchParams.get("cursor"), "*");
  assert.equal(first.headers.Authorization, "Bearer test-key");
  assert.equal(first.redirect, "error");
  assert.ok(first.signal);
  assert.ok(requests.every((r) => !r.url.href.includes("test-key")));
  const partial = readFileSync(file, "utf8");
  assert.doesNotMatch(partial, /test-key|private notice/);
  const saved = await run(["--input", directory]);
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].results, pages[0].results);
  assert.ok(Number.isFinite(Date.parse(saved[0].meta.collectedAt)));
  assert.equal(saved[0].meta.filter, first.url.searchParams.get("filter"));
  await assert.rejects(run(query));
  await assert.rejects(run([...query.slice(0, -1), "10", "--resume"]));
  await assert.rejects(run([...query.slice(0, 5), "--resume"]));
  assert.equal(readFileSync(file, "utf8"), partial);
  const result = await run([...query, "--resume"]);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], saved[0]);
  assert.equal(result[1].meta.cursor, "page-two");
  assert.equal(requests[4].url.searchParams.get("cursor"), "page-two");
  assert.deepEqual(await run([...query, "--resume"]), result);
  assert.deepEqual(await run(["--input", directory]), result);
  assert.equal(readFileSync(file, "utf8"), partial);
  assert.equal(requests.length, 5);
  rmSync(file);
  await assert.rejects(run([...query, "--resume"]), /checkpoint/);
  assert.equal(requests.length, 5);
});

test("anonymous first page only, capped retries, invalid or looping cursors are not persisted", async (t) => {
  const args = ["--online", "--batch", "pilot", "--publisher", "P123"];
  const anon = setup(t, [pages[0]], "");
  const result = await anon.run(args);
  assert.equal(result.length, 1);
  assert.equal(anon.requests[0].headers.Authorization, undefined);
  await assert.rejects(anon.run([...args, "--resume"]), /OPENALEX_API_KEY/);
  assert.equal(anon.requests.length, 1);
  const busy = setup(
    t,
    Array.from({ length: 3 }, () => new global.Response(null, { status: 429 })),
  );
  await assert.rejects(busy.run(args), /429/);
  assert.equal(busy.requests.length, 3);
  assert.equal(existsSync(busy.file), false);
  const invalid = setup(t, [
    { results: [] },
    { results: [], meta: { next_cursor: "*" } },
  ]);
  await assert.rejects(invalid.run(args), /cursor/);
  await assert.rejects(invalid.run(args), /cursor/);
  assert.equal(existsSync(invalid.file), false);
});

test("defer long throttles and reject corrupt checkpoints without exposing payloads or advancing", async (t) => {
  const { run, file, directory, requests, delays } = setup(t, [
    pages[0],
    new global.Response("test-key", {
      status: 429,
      headers: { "retry-after": "3600" },
    }),
  ]);
  await run(query);
  const original = readFileSync(file, "utf8");
  await assert.rejects(
    run([...query, "--resume"]),
    (e) => /429/.test(e.message) && !e.message.includes("test-key"),
  );
  assert.equal(delays.length, 0);
  assert.equal(readFileSync(file, "utf8"), original);
  const broken = JSON.parse(original);
  broken.meta.cursor = "wrong";
  writeFileSync(file, JSON.stringify(broken));
  await assert.rejects(run([...query, "--resume"]), /checkpoint/);
  await assert.rejects(run(["--input", directory]), /checkpoint/);
  assert.equal(requests.length, 2);
});
